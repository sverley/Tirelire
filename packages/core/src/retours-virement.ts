/**
 * Un virement importé dont le libellé désigne un compte du foyer se propose comme virement interne avec
 * ce compte (#533 ; D11) — depuis lui pour un crédit, vers lui pour un débit —, jamais d'office : seul
 * l'utilisateur lève le doute (porteur, 20/12, #539). En attendant son choix, les calculs du cœur lisent
 * l'opération comme désignée virement avec le compte le plus probable (`withRetainedTransfers`) ; rien
 * ne s'écrit (I10, D89). Ce que le libellé désigne :
 * - un numéro de compte mémorisé (D18), lu dans un mot du libellé ;
 * - une contrepartie (D95) que reconnaît, exactement ou souplement (le score de D11), celle d'une
 *   opération importée déjà reconnue comme virement avec ce compte — par le libellé d'un ordre, par un
 *   appariement ou par une désignation de l'utilisateur.
 */
import { lectureUnie } from './copies.js';
import type { Account, Id, Ledger, Operation, PlannedFlow } from './model.js';
import { alive, isLocked } from './model.js';
import { normalizeLabel } from './ids.js';
import { diffDays } from './dates.js';
import { normalizeAccountNumber } from './importer.js';
import { readCounterpart } from './contrepartie.js';
import { designateTransfer, emptyPatch, labelRecognizer, matchTirelireTransfers, resumesSomething, type LabelRecognition, type Patch } from './matching.js';

/** La fenêtre de l'autre côté d'un virement, en jours, celle de l'appariement (`pairInternalTransfers`). */
const FENETRE_AUTRE_COTE = 2;

/** Un compte du foyer que le libellé d'une opération désigne (#533, points 1 à 4). */
export interface TransferAccountProposal {
  operationId: Id;
  accountId: Id;
  /** `depuis` pour un crédit, `vers` pour un débit. */
  direction: 'depuis' | 'vers';
  /** Le numéro mémorisé du compte (D18) est reconnu dans un mot du libellé. */
  byNumber: boolean;
  /**
   * La contrepartie reconnue : la contrepartie connue du compte (`known`) qui reconnaît celle du libellé,
   * exactement ou souplement, et le sens des virements qui l'ont fait connaître.
   */
  counterpart?: { known: string; exact: boolean; knownDirections: Array<'depuis' | 'vers'> };
  /** Les opérations importées du compte qui peuvent être l'autre côté (point 3) : montant opposé, à deux jours près, sans autre côté. */
  otherSideIds: Id[];
  /** Les calculs la retiennent en attendant le choix de l'utilisateur (point 6). */
  retained: boolean;
  /** Ce qui désigne le compte, puis si les calculs la retiennent (point 4). */
  reasons: string[];
}

/** Une opération proposée comme virement avec un ou plusieurs comptes du foyer : le doute et ses options. */
export interface TransferDoubt {
  operationId: Id;
  /** Ses propositions, la plus probable d'abord (point 8). */
  proposals: TransferAccountProposal[];
  /** Le compte que les calculs retiennent, s'il y en a un (point 2). */
  retainedAccountId?: Id;
}

interface Connue {
  accountId: Id;
  texte: string;
  reconnait: (op: Operation) => LabelRecognition;
  sens: Set<'depuis' | 'vers'>;
}

const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * L'opération peut-elle se proposer (point 1) : importée, non traitée (D22), d'un montant non nul, qui
 * ne rapproche rien, n'est ni désignée ni reconnue comme virement, et n'a pas d'autre côté.
 */
function proposable(o: Operation, reconnues: Set<Id>): boolean {
  return (
    o.origin === 'imported' &&
    o.state === 'untreated' &&
    o.amount !== 0 &&
    !isLocked(o) &&
    !resumesSomething(o) &&
    !o.transferAccountId &&
    !o.transferOperationId &&
    !reconnues.has(o.id)
  );
}

/** Les comptes dont le numéro mémorisé (D18) rapproche un mot du libellé ou du libellé complet. */
function parNumero(o: Operation, comptes: Array<{ a: Account; numero: string }>): Set<Id> {
  const out = new Set<Id>();
  const mots = `${o.label} ${o.details ?? ''}`.split(/\s+/).map(normalizeAccountNumber).filter((m) => m.length >= 4);
  for (const { a, numero } of comptes) {
    if (a.id === o.accountId) continue;
    if (mots.some((m) => m === numero || m.endsWith(numero) || numero.endsWith(m))) out.add(a.id);
  }
  return out;
}

/** Les contreparties connues de chaque compte (point 1) : celles des opérations importées déjà reconnues comme virement avec lui. */
function contrepartiesConnues(ledger: Ledger, reconnuesVers: Map<Id, Id>): Connue[] {
  const parCle = new Map<string, Connue>();
  for (const o of alive(ledger.operations)) {
    if (o.origin !== 'imported') continue;
    const compte = o.transferAccountId ?? reconnuesVers.get(o.id);
    if (!compte || compte === o.accountId) continue;
    const texte = readCounterpart(o).counterpart;
    if (!texte) continue;
    const cle = `${compte}\u0000${texte}`;
    let c = parCle.get(cle);
    if (!c) parCle.set(cle, (c = { accountId: compte, texte, reconnait: labelRecognizer(echapper(texte)), sens: new Set() }));
    c.sens.add(o.amount < 0 ? 'vers' : 'depuis');
  }
  return [...parCle.values()];
}

/** Une opération qui n'a que ce texte : la même pour le même texte, pour que ce que les motifs y reconnaissent ne se relise pas. */
const auTexte = new Map<string, Operation>();
function operationAuTexte(texte: string): Operation {
  let o = auTexte.get(texte);
  if (!o) {
    if (auTexte.size >= 1024) auTexte.clear();
    auTexte.set(texte, (o = { label: texte, normalizedLabel: normalizeLabel(texte) } as Operation));
  }
  return o;
}

const cache = new WeakMap<Operation[], { accounts: Account[]; flows: PlannedFlow[]; doubts: TransferDoubt[] }>();

/** Les mêmes comptes, pour ce que lit un doute : ni leur solde de départ ni leurs dates n'y changent rien. */
const memesComptes = (a: Account[], b: Account[]): boolean =>
  a === b || (a.length === b.length && a.every((x, i) => x === b[i] || (['id', 'name', 'kind', 'accountNumber', 'deletedAt'] as const).every((k) => x[k] === b[i]![k])));

/**
 * Les opérations proposées comme virement interne avec un compte du foyer (#533, points 1 à 4), dans
 * l'ordre du grand livre, chacune avec ses propositions, la plus probable d'abord, et le compte que les
 * calculs retiennent. Le plus probable (point 2) : le compte seul désigné par son numéro ; sans numéro,
 * le compte seul désigné par sa contrepartie ; entre plusieurs comptes désignés par leur seule
 * contrepartie, la règle de D11 — toutes les reconnaissances exactes, le compte à la contrepartie
 * reconnue la plus longue, s'il est seul ; une souple parmi elles, ou une égalité, aucun. Plusieurs
 * comptes désignés par leur numéro : aucun. Quand le compte retenu a plusieurs opérations qui peuvent
 * être l'autre côté, aucun n'est retenu non plus : on ne sait pas laquelle compte déjà (point 3).
 */
export function transferDoubts(ledger: Ledger): TransferDoubt[] {
  ledger = lectureUnie(ledger);
  const vu = cache.get(ledger.operations);
  if (vu && memesComptes(vu.accounts, ledger.accounts) && vu.flows === ledger.plannedFlows) return vu.doubts;
  const doubts = computeDoubts(ledger);
  cache.set(ledger.operations, { accounts: ledger.accounts, flows: ledger.plannedFlows, doubts });
  return doubts;
}

function computeDoubts(ledger: Ledger): TransferDoubt[] {
  const comptes = alive(ledger.accounts);
  const noms = new Map(comptes.map((a) => [a.id, a.name]));
  const reconnuesVers = new Map(matchTirelireTransfers(ledger).operations.map((o) => [o.id, o.transferAccountId!]));
  const reconnues = new Set(reconnuesVers.keys());
  const ops = alive(ledger.operations);
  const candidates = ops.filter((o) => proposable(o, reconnues));
  if (!candidates.length) return [];
  const numerotes = comptes.flatMap((a) => {
    const numero = a.accountNumber ? normalizeAccountNumber(a.accountNumber) : '';
    return numero.length >= 4 ? [{ a, numero }] : [];
  });
  const connues = contrepartiesConnues(ledger, reconnuesVers);
  const lectures = new Map<string, Array<{ c: Connue; comment: 'exact' | 'souple' }>>();
  const lire = (texte: string) => {
    let l = lectures.get(texte);
    if (!l) {
      const faux = operationAuTexte(texte);
      l = connues.flatMap((c) => {
        const comment = c.reconnait(faux);
        return comment ? [{ c, comment }] : [];
      });
      lectures.set(texte, l);
    }
    return l;
  };
  const autresCotes = ops.filter((o) => o.origin === 'imported' && !o.transferOperationId && o.amount !== 0);
  const out: TransferDoubt[] = [];
  for (const o of candidates) {
    const numeros = parNumero(o, numerotes);
    const texte = readCounterpart(o).counterpart;
    const parContrepartie = new Map<Id, { known: string; exact: boolean; length: number; sens: Set<'depuis' | 'vers'> }>();
    for (const { c, comment } of texte ? lire(texte) : []) {
      if (c.accountId === o.accountId) continue;
      const exact = comment === 'exact';
      const avant = parContrepartie.get(c.accountId);
      const mieux = !avant || (exact && !avant.exact) || (exact === avant.exact && c.texte.length > avant.length);
      if (mieux) parContrepartie.set(c.accountId, { known: c.texte, exact, length: c.texte.length, sens: new Set(c.sens) });
      else if (avant.known === c.texte) for (const s of c.sens) avant.sens.add(s);
    }
    const ids = new Set([...numeros, ...parContrepartie.keys()]);
    if (!ids.size) continue;
    let retenu: Id | undefined;
    if (numeros.size === 1) retenu = [...numeros][0];
    else if (numeros.size === 0) {
      const hits = [...parContrepartie.entries()];
      if (hits.length === 1) retenu = hits[0]![0];
      else if (hits.every(([, h]) => h.exact)) {
        const max = Math.max(...hits.map(([, h]) => h.length));
        const best = hits.filter(([, h]) => h.length === max);
        if (best.length === 1) retenu = best[0]![0];
      }
    }
    const direction = o.amount > 0 ? ('depuis' as const) : ('vers' as const);
    const proposals: TransferAccountProposal[] = [...ids].map((accountId) => {
      const cp = parContrepartie.get(accountId);
      return {
        operationId: o.id,
        accountId,
        direction,
        byNumber: numeros.has(accountId),
        ...(cp ? { counterpart: { known: cp.known, exact: cp.exact, knownDirections: [...cp.sens].sort() } } : {}),
        otherSideIds: autresCotes.filter((x) => x.accountId === accountId && x.amount === -o.amount && Math.abs(diffDays(x.date, o.date)) <= FENETRE_AUTRE_COTE && (!x.transferAccountId || x.transferAccountId === o.accountId)).map((x) => x.id),
        retained: false,
        reasons: [],
      };
    });
    const autresCotesDuRetenu = proposals.find((p) => p.accountId === retenu)?.otherSideIds ?? [];
    if (autresCotesDuRetenu.length > 1) retenu = undefined;
    const rang = (p: TransferAccountProposal) => (p.accountId === retenu ? 0 : p.byNumber ? 1 : p.counterpart?.exact ? 2 : 3);
    proposals.sort(
      (a, b) =>
        rang(a) - rang(b) ||
        (b.counterpart?.known.length ?? 0) - (a.counterpart?.known.length ?? 0) ||
        (noms.get(a.accountId) ?? a.accountId).localeCompare(noms.get(b.accountId) ?? b.accountId),
    );
    for (const p of proposals) {
      p.retained = p.accountId === retenu;
      if (p.byNumber) p.reasons.push('numéro du compte reconnu');
      if (p.counterpart) {
        const sens = p.counterpart.knownDirections.length > 1 ? 'avec' : p.counterpart.knownDirections[0];
        p.reasons.push(`contrepartie ${p.counterpart.known}, comme les virements ${sens} ${noms.get(p.accountId) ?? p.accountId}${p.counterpart.exact ? '' : ' (reconnue souplement)'}`);
      }
      if (p.otherSideIds.length) p.reasons.push(p.otherSideIds.length > 1 ? `${p.otherSideIds.length} opérations de ce compte peuvent être l’autre côté` : 'l’autre côté est déjà importé sur ce compte');
      p.reasons.push(p.retained ? 'retenu dans les calculs en attendant votre choix' : 'non retenu dans les calculs');
    }
    out.push({ operationId: o.id, proposals, ...(retenu ? { retainedAccountId: retenu } : {}) });
  }
  return out;
}

const lus = new WeakSet<Operation[]>();
const lecture = new WeakMap<Operation[], { accounts: Account[]; flows: PlannedFlow[]; operations: Operation[] }>();

/**
 * Les opérations telles que les calculs du cœur les lisent (#533, point 6) : chaque opération proposée
 * dont un compte est retenu se lit comme désignée virement avec lui (`transferAccountId`), sans changer
 * d'état ; quand ce compte a déjà l'autre côté importé (point 3), les deux côtés se lisent appariés, et
 * rien ne s'ajoute sur ce compte. Rien ne s'écrit : le grand livre n'est pas modifié (I10, D89). Une
 * opération déjà lue se rend telle quelle.
 */
export function operationsAsRead(ledger: Ledger): Operation[] {
  if (lus.has(ledger.operations)) return ledger.operations;
  ledger = lectureUnie(ledger);
  const ops = ledger.operations;
  const vu = lecture.get(ops);
  if (vu && memesComptes(vu.accounts, ledger.accounts) && vu.flows === ledger.plannedFlows) return vu.operations;
  const retenus = transferDoubts(ledger).filter((d) => d.retainedAccountId);
  let operations = ops;
  if (retenus.length) {
    const changes = new Map<Id, Operation>();
    const parId = new Map(ops.map((o) => [o.id, o]));
    const pris = new Set<Id>();
    const autresPris = new Map<Id, number>();
    for (const d of retenus) for (const id of d.proposals.find((p) => p.retained)!.otherSideIds) autresPris.set(id, (autresPris.get(id) ?? 0) + 1);
    for (const d of retenus) {
      const o = parId.get(d.operationId)!;
      const p = d.proposals.find((x) => x.retained)!;
      const autreId = p.otherSideIds[0];
      if (autreId === undefined) {
        changes.set(o.id, { ...o, transferAccountId: p.accountId });
        continue;
      }
      // Deux opérations qui se disputent le même autre côté, ou un autre côté lui-même retenu ailleurs : aucune ne se lit appariée.
      if (autresPris.get(autreId)! > 1 || pris.has(autreId) || changes.has(autreId)) continue;
      const autre = parId.get(autreId)!;
      pris.add(autreId);
      changes.set(o.id, { ...o, transferAccountId: p.accountId, transferOperationId: autre.id });
      changes.set(autre.id, { ...autre, transferAccountId: o.accountId, transferOperationId: o.id });
    }
    operations = ops.map((o) => changes.get(o.id) ?? o);
    lus.add(operations);
  }
  lecture.set(ops, { accounts: ledger.accounts, flows: ledger.plannedFlows, operations });
  return operations;
}

/**
 * `partie`, une partie des opérations d'un grand livre, se lira comme lui (#823, point 15) : `lues` rend, par leur
 * identifiant, celles qu'il lit autrement (`operationsAsRead`). Les doutes s'y lisent ainsi une seule fois, et avec
 * tout ce qui les départage.
 */
export function readPartAs(partie: Ledger, lues: Map<Id, Operation>): Ledger {
  const operations = partie.operations.some((o) => lues.has(o.id)) ? markAsRead(partie.operations.map((o) => lues.get(o.id) ?? o)) : partie.operations;
  lecture.set(partie.operations, { accounts: partie.accounts, flows: partie.plannedFlows, operations });
  return partie;
}

/** Le grand livre tel que les calculs le lisent (`operationsAsRead`). */
export function withRetainedTransfers(ledger: Ledger): Ledger {
  if (!lus.has(ledger.operations)) ledger = lectureUnie(ledger);
  const operations = operationsAsRead(ledger);
  return operations === ledger.operations ? ledger : { ...ledger, operations };
}

/** Marque des opérations comme déjà lues : un grand livre dérivé d'une lecture, qui n'ajoute aucune opération importée. */
export function markAsRead(operations: Operation[]): Operation[] {
  lus.add(operations);
  return operations;
}

/**
 * L'utilisateur confirme une proposition (#533, point 5) : l'opération est désignée comme virement avec
 * ce compte (`designateTransfer`, D11), donc verrouillée (D22), et appariée à l'autre côté s'il est
 * seul candidat ; ses autres propositions disparaissent. Rien si la proposition n'existe plus.
 */
export function confirmTransferAccount(ledger: Ledger, operationId: Id, accountId: Id): Patch {
  const d = transferDoubts(ledger).find((x) => x.operationId === operationId);
  if (!d?.proposals.some((p) => p.accountId === accountId)) return emptyPatch();
  return designateTransfer(ledger, operationId, accountId);
}
