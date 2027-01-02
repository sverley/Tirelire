/**
 * Lire la banque à l'ouverture de l'APK (D109, #1011) : s'il faut lire et quels comptes, ce qui s'importe sans aperçu, et
 * ce qui se dit ensuite. L'application n'y ajoute que le moment : ses données viennent de se montrer.
 *
 * Rien ne se lit sans un accord à part, ni un compte qu'un geste n'a pas déjà lu avec le même lien. Un doublon probable
 * s'importe et sa question reste ouverte (D88) ; l'utilisateur seul y répond.
 */
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import {
  bankAccessEnded, bankAccessEndsSoon, bankAccountRead, bankFailureText, bankFileAccounts, bankReadingPlan, bankStatement, readBanking,
  type BankAccountOutcome, type BankAccountPlan, type BankAccountReading, type BankRefusal, type BankFailureReason, type BankStatement, type BankName,
} from './banque.js';
import {
  couperLOuverture, garderLOuverture, lireLOuverture, memeBanque,
  type Arrivee, type CompteLie, type CompteRendu, type DerniereLecture, type EtatDeLOuverture,
} from './banque-ouverture-etat.js';
import { longDate, shortDate } from './dates.js';
import { ecrireImport, ecritureImport, preparerReleve } from './ecran-import.js';
import type { Patch } from './matching.js';
import { alive, type ISODate, type Id, type Ledger, type Operation } from './model.js';
import { sameOperationPairs } from './paires.js';
import type { LedgerStore } from './store.js';

const HEURE = 3_600_000;
/** Entre deux lectures auxquelles le service a répondu : trois par jour au plus, sur les quatre que beaucoup de banques accordent. */
const ENTRE_DEUX_LECTURES = 8 * HEURE;
/** Après une lecture interrompue, ou restée sans réponse. */
const AVANT_DE_RETENTER = HEURE;
/** Depuis combien de temps un compte ne se lit plus, pour que l'accueil le dise. */
const SANS_LECTURE = 72 * HEURE;

const memeCompte = (c: CompteLie, p: { bank: BankAccountPlan['bank']; account: { key: string }; accountId?: Id }): boolean => c.key === p.account.key && c.accountId === p.accountId && memeBanque(c.bank, p.bank);
const lie = (p: BankAccountPlan): CompteLie => ({ bank: p.bank, key: p.account.key, accountId: p.accountId! });

// ── L'accepter, la couper ─────────────────────────────────────────────────────────────────────

/** Ce qui se dit avant que l'utilisateur accepte la lecture à l'ouverture. */
export const BANK_OPENING_TERMS: readonly string[] = [
  'Quand Tirelire s’ouvrira sur cet appareil, il demandera à Enable Banking les nouvelles opérations des comptes rattachés, sans autre geste de vous. Rien ne se lit quand Tirelire est fermé, verrouillé ou à l’arrière-plan.',
  'Il les importera sans vous en montrer l’aperçu.',
  'Il vous dira à l’accueil ce qui est arrivé. Une opération qui ressemble à une autre déjà là s’importe aussi, et les deux comptent jusqu’à votre réponse, dans Opérations.',
  'Ces lectures comptent dans la limite de votre banque, souvent quatre par jour : Tirelire en laisse passer au moins huit heures entre deux.',
  'Cela se coupe ici, d’un geste, quand vous voulez.',
];

/** Peut-elle se proposer ? L'avertissement est accepté, et une banque a un compte rattaché. */
const proposable = (store: LedgerStore, plans: readonly BankAccountPlan[]): boolean => !!readBanking(store)?.accepted && plans.some((p) => p.accountId);

/** L'utilisateur accepte la lecture à l'ouverture, sur cet appareil et pour ce jeu de données ; faux si elle ne se propose pas. */
export function acceptBankOpening(store: LedgerStore, ledger: Ledger, today: ISODate, now: number): boolean {
  if (!proposable(store, bankReadingPlan(store, ledger, today, now))) return false;
  garderLOuverture(store, { ...lireLOuverture(store), on: true });
  return true;
}

/** Il la coupe : la banque, les liens et l'accord restent. */
export const stopBankOpening = (store: LedgerStore): void => couperLOuverture(store);

// ── Quand lire, et quoi ───────────────────────────────────────────────────────────────────────

const dejaLu = (e: EtatDeLOuverture, p: BankAccountPlan) => e.read.find((c) => memeCompte(c, p));

/** À partir de quand la lecture suivante peut partir d'elle-même. */
const pasAvant = (e: EtatDeLOuverture): number => Math.max((e.answeredAt ?? -Infinity) + ENTRE_DEUX_LECTURES, (e.triedAt ?? -Infinity) + AVANT_DE_RETENTER);

/**
 * Les comptes à lire à cette ouverture ; aucun si l'utilisateur ne l'a pas accepté, si c'est trop tôt, ou si aucun compte
 * n'a eu sa première lecture. Une heure retenue qui est à venir — l'horloge a reculé — revient à maintenant : le délai
 * repart de là, et pas de plus loin.
 */
export function bankOpeningPlan(store: LedgerStore, ledger: Ledger, today: ISODate, now: number): BankAccountPlan[] {
  let e = lireLOuverture(store);
  if (!e.on || !readBanking(store)?.accepted) return [];
  const borner = (cle: 'answeredAt' | 'triedAt') => {
    if ((e[cle] ?? now) > now) e = { ...e, [cle]: now };
  };
  borner('answeredAt');
  borner('triedAt');
  garderLOuverture(store, e);
  if (now < pasAvant(e)) return [];
  return bankReadingPlan(store, ledger, today, now).filter((p) => !p.skipped && dejaLu(e, p));
}

/** Une lecture commence, à l'ouverture ou sur un geste : interrompue, ou l'application fermée, c'est ce qu'il en reste. */
export function noteBankReadingStart(store: LedgerStore, now: number): void {
  const { unreachable: _unreachable, ...e } = lireLOuverture(store);
  garderLOuverture(store, { ...e, triedAt: now });
}

/** Une lecture est finie : l'heure, ce que le service a répondu de chaque compte, et ceux qui n'ont pas pu se lire. */
export function noteBankReading(store: LedgerStore, outcomes: readonly BankAccountOutcome[], now: number, opening = false): void {
  const { triedAt, ...avant } = lireLOuverture(store);
  let missed = avant.missed;
  for (const o of outcomes) {
    const deja = missed.find((c) => memeCompte(c, o.plan));
    missed = missed.filter((c) => c !== deja);
    if ('failure' in o) missed = [...missed, { ...lie(o.plan), since: Math.min(deja?.since ?? now, now), ...pourquoi(o.failure) }];
  }
  // Sans réponse, elle se retente plus tôt.
  if (outcomes.length && outcomes.every((o) => 'failure' in o && o.failure.reason === 'unreachable'))
    return garderLOuverture(store, { ...avant, missed, triedAt: triedAt ?? now, unreachable: true });
  if (!outcomes.length) return garderLOuverture(store, avant);
  const accounts = outcomes.map((o): CompteRendu => {
    const qui = { bank: o.plan.bank, accountId: o.plan.accountId! };
    if ('failure' in o) return { ...qui, unreadable: 0, reasons: [], failure: pourquoi(o.failure) };
    const { lecture: { errors }, pending } = bankStatement([o.reading]);
    return { ...qui, ...(pending.length ? { pending: pending.length } : {}), unreadable: errors.length, reasons: [...new Set(errors.map((x) => x.message))] };
  });
  const lus = outcomes.filter((o) => 'reading' in o).map((o) => ({ ...lie(o.plan), at: now }));
  const seen = [...(avant.seen ?? []).filter((c) => !lus.some((l) => l.key === c.key && memeBanque(l.bank, c.bank))), ...lus];
  garderLOuverture(store, { ...avant, missed, seen, answeredAt: now, last: { at: now, ...(opening ? { opening: true as const } : {}), accounts } });
}

const pourquoi = ({ reason, service, refusal }: { reason: BankFailureReason; service?: string | undefined; refusal?: BankRefusal | undefined }) => ({ reason, ...(service ? { service } : {}), ...(refusal ? { refusal } : {}) });

/**
 * Une lecture faite sur un geste est importée, ou n'avait rien de nouveau : ses comptes, tant que leur lien est le même,
 * peuvent se lire à l'ouverture. `imported` : les opérations que ce geste a importées.
 */
export function noteBankImported(store: LedgerStore, read: ReadonlyArray<{ plan: BankAccountPlan; shortened?: { gapSince?: ISODate } }>, imported: readonly Operation[]): void {
  const e = lireLOuverture(store);
  const banks = readBanking(store)?.banks ?? [];
  const lus = read.filter(({ plan: p }) => p.accountId && banks.some((b) => memeBanque(b, p.bank) && b.links[p.account.key] === p.accountId));
  const vise = (c: CompteLie) => lus.some(({ plan }) => memeCompte(c, plan));
  garderLOuverture(store, {
    ...e,
    read: [...e.read.filter((c) => !vise(c)), ...lus.map(({ plan, shortened }) => ({ ...lie(plan), ...(shortened?.gapSince ? { gapSeen: shortened.gapSince } : {}) }))],
    gaps: e.gaps.filter((c) => !vise(c)),
    ...(e.last ? { last: { ...e.last, accounts: e.last.accounts.map((a) => (a.failure || !lus.some(({ plan }) => plan.accountId === a.accountId) ? a : { ...a, imported: imported.filter((o) => o.accountId === a.accountId).length })) } } : {}),
  });
}

// ── Importer sans aperçu ──────────────────────────────────────────────────────────────────────

/** L'empreinte de chaque opération illisible : relue, elle ne se compte pas deux fois. */
function illisibles(statement: BankStatement, comptes: Record<string, Id>): Arrivee['unreadable'] {
  const toutes = statement.accounts.flatMap((a) => a.transactions.map((t) => ({ t, a })));
  const rangs = new Map<string, number>();
  return statement.lecture.errors.map(({ line, message }) => {
    const { t, a } = toutes[line - 1]!;
    const contenu = JSON.stringify([a.key, t]);
    const rang = rangs.get(contenu) ?? 0;
    rangs.set(contenu, rang + 1);
    return { print: bytesToHex(sha256(new TextEncoder().encode(`${rang}|${contenu}`))).slice(0, 24), accountId: comptes[a.key] ?? '', reason: message };
  });
}

/**
 * Importe ce que la lecture à l'ouverture a rendu, par le chemin de tout import, et retient ce qu'il y a à en dire : tout
 * s'écrit, ou rien. Un doublon probable s'importe, sa question reste ouverte. Un compte où des opérations peuvent manquer
 * depuis la dernière importée n'importe rien : un geste montre le trou. Sans rien de nouveau, aucune ligne ne change.
 */
export function importBankOpening(store: LedgerStore, outcomes: readonly BankAccountOutcome[], now: number, opts: { relire?: () => Ledger; appliquer?: (p: Patch) => Ledger } = {}): { imported: Operation[] } {
  return store.toutOuRien(() => {
    noteBankReading(store, outcomes, now, true);
    if (!outcomes.some((o) => 'reading' in o)) return { imported: [] };
    const e = lireLOuverture(store);
    const readings: BankAccountReading[] = [];
    let gaps = e.gaps;
    for (const o of outcomes) {
      if (!('reading' in o)) continue;
      gaps = gaps.filter((c) => !memeCompte(c, o.plan));
      const { statement, shortened } = bankAccountRead(o);
      const gapSince = shortened?.gapSince;
      // Rien de donné, et ce trou, un geste l'a déjà montré : il n'y a rien à en redire.
      const vu = !statement.lecture.rows.length && dejaLu(e, o.plan)?.gapSeen === gapSince;
      if (gapSince && !vu) gaps = [...gaps, { ...lie(o.plan), gapSince }];
      else readings.push(o.reading);
    }
    const ledger = store.load();
    const statement = bankStatement(readings);
    const comptes = bankFileAccounts(store, ledger, readings);
    const p = preparerReleve(ledger, { ofx: statement.lecture, comptes });
    if (!p.ok) throw new Error(p.message);
    const ecriture = ecritureImport(ledger, { prep: p.prep, decisions: {}, comptes, remember: {}, openDoubts: true });
    const imported = ecriture.operations;
    if (imported.length) ecrireImport(store, ecriture, opts);
    const doutes = new Set(p.prep.candidates.filter((c) => !c.exact && c.probable).map((c) => c.operation.id));
    const troue = (accountId: Id) => gaps.find((g) => g.accountId === accountId && outcomes.some((o) => memeCompte(g, o.plan)))?.gapSince;
    const last: DerniereLecture = {
      ...e.last!,
      accounts: (e.last?.accounts ?? []).map((a) => {
        if (a.failure) return a;
        const gapSince = troue(a.accountId);
        return { ...a, imported: imported.filter((o) => o.accountId === a.accountId).length, ...(gapSince ? { gapSince } : {}) };
      }),
    };
    garderLOuverture(store, { ...e, gaps, ...(e.last ? { last } : {}), ...(imported.length ? { arrived: ajouter(e.arrived, imported, doutes, illisibles(statement, comptes), now) } : {}) });
    return { imported };
  });
}

/** Ce qui vient d'arriver, ajouté à ce qui n'est pas encore fermé. */
function ajouter(avant: Arrivee | undefined, imported: readonly Operation[], doutes: ReadonlySet<Id>, unreadable: Arrivee['unreadable'], now: number): Arrivee {
  const accounts = new Map((avant?.accounts ?? []).map((a) => [a.accountId, { ...a, doubts: [...a.doubts] }]));
  for (const o of imported) {
    const a = accounts.get(o.accountId) ?? { accountId: o.accountId, count: 0, doubts: [] };
    a.count++;
    if (doutes.has(o.id)) a.doubts.push(o.id);
    accounts.set(o.accountId, a);
  }
  const vues = new Map([...(avant?.unreadable ?? []), ...unreadable].map((u) => [u.print, u]));
  return { first: avant?.first ?? now, last: now, accounts: [...accounts.values()], unreadable: [...vues.values()] };
}

/** L'import de ce que la lecture à l'ouverture a rendu a échoué, et s'est défait : ce qui l'a empêché se dit avec la lecture. */
export function noteBankOpeningFailure(store: LedgerStore, outcomes: readonly BankAccountOutcome[], now: number, message: string): void {
  noteBankReading(store, outcomes, now, true);
  const e = lireLOuverture(store);
  if (e.last) garderLOuverture(store, { ...e, last: { ...e.last, error: message } });
}

/** L'utilisateur ferme le message de ce qui est arrivé. */
export function dismissBankArrivals(store: LedgerStore): void {
  const { arrived: _arrived, ...e } = lireLOuverture(store);
  garderLOuverture(store, e);
}

// ── Ce qui se dit ─────────────────────────────────────────────────────────────────────────────

/** Ce qui demande un geste, ou ne se lit plus depuis trois jours. */
export interface BankAttention {
  kind: 'ended' | 'endsSoon' | 'key' | 'gap' | 'missed';
  text: string;
}

export interface BankOpeningView {
  /** Elle est acceptée. */
  on: boolean;
  /** Elle peut se proposer. */
  offered: boolean;
  /** Les comptes rattachés qui attendent leur première lecture sur un geste, par le nom du compte de Tirelire. */
  waiting: string[];
  /** Quand la banque a été lue pour la dernière fois, et ce que cela a donné ; puis la tentative restée sans réponse depuis. */
  last: string[];
  /** Quand Tirelire pourra la relire de lui-même ; absent si la lecture n'est pas acceptée. */
  next?: string;
  /** Ce qui est arrivé, tant que l'utilisateur ne l'a pas fermé. */
  arrived?: { title: string; lines: string[] };
  /** Ce que l'accueil dit et qui mène à « Lire la banque » ; rien si la lecture à l'ouverture n'est pas acceptée. */
  attention: BankAttention[];
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Le jour et l'heure de cet appareil. */
function quand(ms: number): string {
  const d = new Date(ms);
  return `${longDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)} à ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const jourDe = (ms: number): string => quand(ms).split(' à ')[0]!;

const nombre = (n: number, un: string, plusieurs: string): string => (n === 1 ? un : `${n} ${plusieurs}`);
const nouvelles = (n: number): string => (n ? nombre(n, 'une opération nouvelle', 'opérations nouvelles') : 'rien de nouveau');

/** Ce que l'écran « Lire la banque » et l'accueil disent de la lecture à l'ouverture, sans que rien parte ni ne s'écrive. */
export function bankOpeningView(store: LedgerStore, ledger: Ledger, today: ISODate, now: number): BankOpeningView {
  const e = lireLOuverture(store);
  const plans = bankReadingPlan(store, ledger, today, now);
  const noms = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const nom = (id: Id) => noms.get(id) ?? 'Un compte retiré';
  const on = !!e.on && !!readBanking(store)?.accepted;
  const prochaine = pasAvant(e);
  return {
    on,
    offered: proposable(store, plans),
    waiting: plans.filter((p) => p.accountId && !dejaLu(e, p)).map((p) => nom(p.accountId!)),
    last: [...(e.last ? direLaLecture(e.last, nom) : []), ...(e.triedAt === undefined ? [] : [e.unreachable ? `Le ${quand(e.triedAt)}, Enable Banking n’a pas répondu.` : `La lecture commencée le ${quand(e.triedAt)} a été interrompue : rien n’en est importé.`])],
    ...(on ? { next: prochaine > now ? `Tirelire pourra relire la banque de lui-même si vous l’ouvrez après le ${quand(Math.min(prochaine, now + ENTRE_DEUX_LECTURES))}.` : 'Tirelire pourra relire la banque de lui-même à sa prochaine ouverture.' } : {}),
    ...(e.arrived ? { arrived: direLArrivee(e.arrived, ledger, nom) } : {}),
    attention: on ? attention(store, ledger, e, plans, nom, now) : [],
  };
}

/** Où en est la lecture de la banque. */
export interface BankReadingState {
  /** `notLinked` : aucun compte rattaché ; `never` : aucun lu encore ; `unreadable` : aucun ne peut l'être. */
  state: 'notLinked' | 'never' | 'reading' | 'read' | 'ended' | 'unreadable';
  /** Ce qui s'en dit : une phrase, et le geste à faire s'il y en a un. */
  text: string;
  /** Le geste qui précède toute lecture, et la banque où il se fait : rattacher un compte, ou renouveler l'accord. */
  action?: { kind: 'link' | 'renew'; bank: BankName };
}

/** Où en est la lecture de la banque, et ce qu'il y a à faire (#1086) ; rien tant qu'aucune banque n'a donné son accord. `reading` : elle se lit en ce moment, sur un geste ou à l'ouverture. */
export function bankReadingState(store: LedgerStore, ledger: Ledger, today: ISODate, now: number, reading?: 'gesture' | 'opening'): BankReadingState | undefined {
  const s = readBanking(store);
  if (!s?.banks.length) return undefined;
  if (reading) return { state: 'reading', text: reading === 'gesture' ? 'Lecture de la banque en cours… Elle peut prendre une minute ou deux.' : 'Tirelire lit la banque en ce moment. Vous pouvez continuer à vous en servir.' };
  const plans = bankReadingPlan(store, ledger, today, now);
  const lies = plans.filter((p) => p.accountId);
  const finies = s.banks.filter((b) => bankAccessEnded(b, now));
  const concernees = lies.length ? s.banks.filter((b) => lies.some((p) => memeBanque(p.bank, b))) : s.banks;
  const aRenouveler = concernees.filter((b) => finies.includes(b));
  if (aRenouveler.length === concernees.length) {
    const { name, country } = aRenouveler[0]!;
    const un = aRenouveler.length === 1;
    return { state: 'ended', text: `${un ? 'L’accord donné à' : 'Les accords donnés à'} ${aRenouveler.map((b) => b.name).join(', ')} ${un ? 'est fini' : 'sont finis'} : rien ne se lit plus. Renouvelez-${un ? 'le' : 'les'} ; les comptes rattachés le restent.`, action: { kind: 'renew', bank: { name, country } } };
  }
  if (!lies.length) {
    const ou = plans.find((p) => p.skipped !== 'currency' && !finies.some((b) => memeBanque(b, p.bank)));
    if (!ou) return { state: 'unreadable', text: 'Rien ne peut être lu : aucun compte que votre accord ouvre n’est en euros, et seuls ceux-là s’importent.' };
    return { state: 'notLinked', text: 'Rien n’est lu pour l’instant : choisissez à quel compte de Tirelire correspond au moins un compte de la banque.', action: { kind: 'link', bank: ou.bank } };
  }
  const lisibles = lies.filter((p) => !p.skipped);
  if (!lisibles.length) return { state: 'unreadable', text: 'Rien ne peut être lu : la banque ne laisse pas lire les opérations des comptes rattachés.' };
  const e = lireLOuverture(store);
  // Ce qui a été gardé avant que chaque compte ait son heure : celle de la dernière lecture, s'il y a été lu.
  const avant = (p: BankAccountPlan) => (e.seen || !e.last?.accounts.some((a) => !a.failure && a.accountId === p.accountId && memeBanque(a.bank, p.bank)) ? [] : [e.last.at]);
  const heures = lies.flatMap((p) => e.seen?.find((c) => memeCompte(c, p))?.at ?? avant(p));
  if (!heures.length && !lies.some((p) => dejaLu(e, p))) return { state: 'never', text: 'Rien n’est encore lu : la première lecture se fait par « Lire la banque ».' };
  const lue = `La banque a ${heures.length ? 'été lue pour la dernière fois' : 'déjà été lue'}${heures.length ? ` le ${quand(Math.max(...heures))}` : ''}`;
  const seule = !!e.on && !!s.accepted && lisibles.some((p) => dejaLu(e, p));
  if (!seule) return { state: 'read', text: `${lue} ; la lecture suivante attend un geste : « Lire la banque ».` };
  const prochaine = pasAvant(e);
  const attendent = lisibles.filter((p) => !dejaLu(e, p)).map((p) => ledger.accounts.find((a) => a.id === p.accountId)!.name);
  return {
    state: 'read',
    text: `${lue} ; la lecture suivante se fera d’elle-même ${prochaine > now ? `si vous ouvrez Tirelire après le ${quand(Math.min(prochaine, now + ENTRE_DEUX_LECTURES))}` : 'à la prochaine ouverture de Tirelire'}${attendent.length ? `, sauf celle de ${attendent.join(', ')}, qui attend un premier geste` : ''}.`,
  };
}

function direLaLecture(l: DerniereLecture, nom: (id: Id) => string): string[] {
  return [
    `Dernière lecture le ${quand(l.at)}, ${l.opening ? 'à l’ouverture de Tirelire' : 'sur un geste de vous'}.${l.error ? ` ${l.error}` : ''}`,
    ...l.accounts.map((a) => {
      const donne = a.failure
        ? `pas lu. ${bankFailureText(a.failure.reason, a.failure.service, a.failure.refusal)}`
        : a.gapSince
          ? `rien n’est importé. ${trou(a.gapSince)}`
          : a.imported === undefined
            ? 'lu, sans que rien en soit importé.'
            : `${nouvelles(a.imported)}.`;
      return `${nom(a.accountId)} (${a.bank.name}) : ${donne}${a.pending ? ` ${nombre(a.pending, 'Une opération est en attente', 'opérations sont en attente')} à la banque.` : ''}${a.unreadable ? ` ${illisible(a.unreadable, a.reasons)}` : ''}`;
    }),
  ];
}

const trou = (gapSince: ISODate): string => `La banque refuse de remonter assez loin, et des opérations peuvent manquer depuis le ${shortDate(gapSince)}, la dernière importée. Lisez ce compte d’un geste : vous verrez ce qui manque avant d’importer.`;
const illisible = (n: number, reasons: readonly string[]): string => `${nombre(n, 'Une opération n’a pas pu se lire', 'opérations n’ont pas pu se lire')} : ${[...new Set(reasons)].map((r) => r.replace(/\.$/, '')).join(' ; ')}.`;

function direLArrivee(a: Arrivee, ledger: Ledger, nom: (id: Id) => string): { title: string; lines: string[] } {
  const total = a.accounts.reduce((n, x) => n + x.count, 0);
  const suspectes = new Set(a.accounts.flatMap((x) => x.doubts));
  // Une question à laquelle l'utilisateur a répondu depuis ne se dit plus.
  const ouvertes = suspectes.size ? new Set(sameOperationPairs(ledger).flatMap((p) => [p.firstId, p.secondId])) : new Set<Id>();
  const attendent = [...suspectes].filter((id) => ouvertes.has(id)).length;
  return {
    title: `${total === 1 ? 'Une opération nouvelle' : `${total} opérations nouvelles`} de la banque`,
    lines: [
      a.first === a.last ? `Lecture du ${quand(a.last)}, à l’ouverture de Tirelire.` : `Lectures à l’ouverture de Tirelire, du ${quand(a.first)} au ${quand(a.last)}.`,
      ...a.accounts.map((x) => `${nom(x.accountId)} : ${nouvelles(x.count)}.`),
      ...(attendent ? [`${attendent === 1 ? 'Une ressemble à une opération déjà là et attend' : `${attendent} ressemblent à une opération déjà là et attendent`} votre réponse, dans Opérations : d’ici là, les deux comptent.`] : []),
      ...(a.unreadable.length ? [illisible(a.unreadable.length, a.unreadable.map((u) => u.reason))] : []),
    ],
  };
}

function attention(store: LedgerStore, ledger: Ledger, e: EtatDeLOuverture, plans: readonly BankAccountPlan[], nom: (id: Id) => string, now: number): BankAttention[] {
  const out: BankAttention[] = [];
  const lies = plans.filter((p) => p.accountId);
  for (const b of readBanking(store)?.banks ?? []) {
    if (!lies.some((p) => memeBanque(p.bank, b))) continue;
    if (bankAccessEnded(b, now)) out.push({ kind: 'ended', text: `L’accord donné à ${b.name} est fini : Tirelire ne la lit plus. Renouvelez-le ; les comptes rattachés le restent.` });
    else if (bankAccessEndsSoon(b, now)) out.push({ kind: 'endsSoon', text: `L’accord donné à ${b.name} finit le ${jourDe(Date.parse(b.validUntil))}. Renouvelez-le pour que Tirelire continue de la lire.` });
  }
  const lisibles = lies.filter((p) => p.skipped !== 'ended');
  const manques = e.missed.filter((c) => lisibles.some((p) => memeCompte(c, p)));
  const cle = manques.find((c) => c.reason === 'key');
  if (cle) out.push({ kind: 'key', text: bankFailureText('key', cle.service) });
  const importees = new Map<Id, ISODate>();
  for (const o of alive(ledger.operations)) if (o.origin === 'imported' && o.date > (importees.get(o.accountId) ?? '')) importees.set(o.accountId, o.date);
  for (const g of e.gaps) {
    // Une opération importée depuis, d'un fichier par exemple : la lecture suivante repartira de là.
    if (!lisibles.some((p) => memeCompte(g, p)) || (importees.get(g.accountId) ?? '') > g.gapSince) continue;
    out.push({ kind: 'gap', text: `${nom(g.accountId)} : rien n’a été importé à l’ouverture. ${trou(g.gapSince)}` });
  }
  const anciens = manques.filter((c) => c.reason !== 'key' && c.reason !== 'ended' && now - c.since >= SANS_LECTURE);
  if (anciens.length) {
    const dernier = anciens.at(-1)!;
    const depuis = jourDe(Math.min(...anciens.map((c) => c.since)));
    out.push({ kind: 'missed', text: `${anciens.map((c) => nom(c.accountId)).join(', ')} : pas lu depuis le ${depuis}. ${bankFailureText(dernier.reason, dernier.service, dernier.refusal)}` });
  }
  return out;
}
