/**
 * Celles des opérations en attente qui comptent dans un solde prévu (D88, #1099). Une opération en attente cesse de
 * compter quand le même calcul compte déjà le mouvement qu'elle annonce : une opération importée, une saisie, ou une
 * occurrence prévue. Chacune n'en écarte qu'une par compte où elle compte, toutes se répartissent ensemble pour en écarter
 * le plus possible, et rien ne se lie. L'ordre de la liste n'y change rien. Interne au cœur.
 */
import { accountBalanceStart, transferEffectOn } from './balances.js';
import { copiesByOperation, lectureUnie } from './copies.js';
import { occurrenceDateOf } from './correspondance.js';
import { addDays, diffDays } from './dates.js';
import { normalizeLabel } from './ids.js';
import { datesDe, ECART_MEME_OPERATION, resemblanceOf } from './importer.js';
import { gardePendantLaLecture } from './lecture-gardee.js';
import { amountWithinTolerance, occurrenceKey, occurrenceProposals, proposalsByOccurrence, proposeMatches, resumesSomething, tracksOperations, type MatchProposal } from './matching.js';
import { alive, countedOperations, type Id, type ISODate, type Ledger, type Operation, type PlannedFlow } from './model.js';

/** Une liste vaut du jour de sa lecture à celui-ci, compris : au-delà, sans nouvelle lecture, elle ne dit plus rien. */
const JOURS_DE_VALIDITE = 7;

const EN_ATTENTE = 'attente:';

export const isPendingOperation = (op: Pick<Operation, 'id'>): boolean => op.id.startsWith(EN_ATTENTE);

/** Une occurrence qu'un solde prévu compte. */
export interface OccurrenceComptee {
  flow: PlannedFlow;
  date: ISODate;
  /** Le compte de l'autre côté, pour un virement qui y compte aussi. */
  counterpart?: Id;
}

const comparer = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

/** Les opérations en attente valables à cette date, lues comme des opérations importées. Chacune se désigne par son contenu, jamais par sa place dans la liste. */
function enAttente(ledger: Ledger, today: ISODate): Operation[] {
  const ouverts = new Map(alive(ledger.accounts).map((a) => [a.id, accountBalanceStart(a)]));
  return (ledger.pending ?? []).flatMap(({ accountId, readOn, operations }) => {
    if (today < readOn || today > addDays(readOn, JOURS_DE_VALIDITE)) return [];
    const rangees = [...operations].sort((a, b) => comparer(a.date, b.date) || comparer(a.amount, b.amount) || comparer(a.label, b.label));
    return rangees.flatMap((o, i): Operation[] =>
      o.date < (ouverts.get(accountId) ?? '9999-12-31') ? [] : [{ ...o, id: `${EN_ATTENTE}${accountId}:${i}`, accountId, origin: 'imported', normalizedLabel: normalizeLabel(o.label), state: 'untreated' }],
    );
  });
}

/** Ce qui peut écarter une opération en attente : le mouvement compté, sur le compte de celle-ci, et son rang, le plus sûr d'abord. */
interface Ecart {
  mouvement: string;
  rang: number[];
}

const parRang = (a: number[], b: number[]): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

/**
 * Les opérations en attente écartées : le plus possible, chaque mouvement n'en écartant qu'une par compte. Celles que le
 * mouvement le plus sûr écarterait se placent d'abord ; une fois placée, une opération peut changer de mouvement pour en
 * laisser écarter une autre, mais le reste toujours. Lesquelles le sont ne dépend donc que de leur contenu.
 */
function ecarter(attente: readonly Operation[], ecarts: (p: Operation) => Ecart[]): Set<Id> {
  const choix = attente
    .map((p) => ({ id: p.id, possibles: ecarts(p).map((e) => ({ place: `${p.accountId}|${e.mouvement}`, rang: e.rang })).sort((a, b) => parRang(a.rang, b.rang) || comparer(a.place, b.place)) }))
    .filter((c) => c.possibles.length)
    .sort((a, b) => parRang(a.possibles[0]!.rang, b.possibles[0]!.rang) || comparer(a.id, b.id));
  type Choix = (typeof choix)[number];
  const prise = new Map<string, Choix>();
  const placer = (c: Choix, vues: Set<string>): boolean => {
    for (const { place } of c.possibles) {
      if (vues.has(place)) continue;
      vues.add(place);
      const occupant = prise.get(place);
      if (occupant && !placer(occupant, vues)) continue;
      prise.set(place, c);
      return true;
    }
    return false;
  };
  for (const c of choix) placer(c, new Set());
  return new Set([...prise.values()].map((c) => c.id));
}

/** Le mouvement d'une opération : les deux côtés d'un virement n'en font qu'un. */
const mouvementDe = (o: Operation): string => (o.transferOperationId && o.transferOperationId < o.id ? o.transferOperationId : o.id);

/**
 * Les opérations en attente qui comptent dans le solde prévu à `until`, lu à `today`. `lues` : les opérations du grand
 * livre, telles que ce calcul les lit ; `comptees` : les occurrences qu'il compte. Rien de ce qui est daté d'après
 * `until` n'y compte, ni n'en écarte aucune.
 */
export function pendingThatCount(ledger: Ledger, today: ISODate, until: ISODate, lues: Operation[], comptees: readonly OccurrenceComptee[]): Operation[] {
  const attente = enAttente(ledger, today).filter((p) => p.date <= until);
  if (!attente.length) return [];

  const ouverture = new Map(alive(ledger.accounts).map((a) => [a.id, accountBalanceStart(a)]));
  const suivis = new Map([...new Set(attente.map((p) => p.accountId))].map((id) => [id, tracksOperations(ledger, id)]));
  const lissages = new Set([...alive(ledger.shortfallAnswers ?? []), ...alive(ledger.adjustmentAnswers ?? [])].map((a) => a.operationId));
  const comptent = countedOperations(lues).filter((o) => o.date <= until && !lissages.has(o.id));
  const copies = copiesByOperation(ledger);
  const effet = (o: Operation, p: Operation) => (o.date < ouverture.get(p.accountId)! ? 0 : transferEffectOn(o, p.accountId, suivis.get(p.accountId)!));

  const parOccurrence = ecartsDesOccurrences(ledger, today, attente, comptees, comptent, effet);
  const ecartees = ecarter(attente, (p) => [
    ...comptent.flatMap((o): Ecart[] => {
      if (!p.amount || effet(o, p) !== p.amount) return [];
      // Une opération importée qui lui ressemble (#577) ; une saisie du même montant, ou l'autre côté d'un virement, sur un compte sans relevé importé.
      if (o.origin === 'imported' && o.accountId === p.accountId) {
        const r = resemblanceOf([o, ...(copies.get(o.id) ?? [])], [p]);
        return r ? [{ mouvement: mouvementDe(o), rang: [0, Number(!r.recognized), -r.score, r.gap] }] : [];
      }
      const ecart = Math.min(...datesDe(p).map((d) => Math.abs(diffDays(d, o.date))));
      return ecart <= ECART_MEME_OPERATION ? [{ mouvement: mouvementDe(o), rang: [1, ecart] }] : [];
    }),
    ...parOccurrence(p),
  ]);
  // Saisie aux yeux du calcul : elle ne rend suivi aucun compte, et ne dit pas jusqu'où un compte est connu.
  return attente.filter((p) => !ecartees.has(p.id)).map((p) => ({ ...p, origin: 'manual', state: 'locked' }));
}

/** Ce que le rapprochement lit du grand livre avec ces opérations en attente, importées : les opérations réelles déjà retenues pour une occurrence ne se disputent pas, seules restent celles qui tiennent lieu d'une occurrence. */
function propositionsAvec(ledger: Ledger, attente: readonly Operation[]): { livre: Ledger; propositions: MatchProposal[] } {
  const livre = { ...ledger, operations: [...lectureUnie(ledger).operations.filter((o) => o.origin === 'manual' || resumesSomething(o)), ...attente] };
  return { livre, propositions: proposeMatches(livre, '0000-01-01', '9999-12-31') };
}

/** Pour chaque opération en attente, les occurrences qui se proposeraient à elle si elle était seule importée : ce que les autres lui disputent se tranche ensuite. */
const propositionsSeules = gardePendantLaLecture((ledger: Ledger, today: ISODate): Map<Id, MatchProposal[]> => new Map(enAttente(ledger, today).map((p) => [p.id, propositionsAvec(ledger, [p]).propositions])));

/** Les occurrences, prévues ou corrigées par une saisie, qui comptent déjà pour une opération en attente : importée, elle serait celle que les calculs retiennent pour l'une d'elles (D12, #539). */
function ecartsDesOccurrences(
  ledger: Ledger, today: ISODate, attente: readonly Operation[], comptees: readonly OccurrenceComptee[], comptent: readonly Operation[], effet: (o: Operation, p: Operation) => number,
): (p: Operation) => Ecart[] {
  const flux = new Map(alive(ledger.plannedFlows).map((f) => [f.id, f]));
  const servies = new Set([...occurrenceProposals(ledger)].flatMap(([cle, ps]) => (ps.some((p) => p.retained && !p.season) ? [cle] : [])));
  const parId = new Map(comptent.map((o) => [o.id, o]));
  const cles = new Set(comptees.map((c) => occurrenceKey(c.flow.id, c.date)));
  const seules = propositionsSeules(ledger, today);
  // Celles que les calculs retiendraient, toutes importées ensemble, passent d'abord.
  const { livre, propositions } = propositionsAvec(ledger, attente);
  const ensemble = proposalsByOccurrence(livre, propositions.filter((m) => !servies.has(occurrenceKey(m.flowId, m.expectedDate))).map(({ resumedOperationId: _, ...m }) => m));
  const retenues = new Set([...ensemble].flatMap(([cle, ps]) => ps.filter((p) => p.retained).map((p) => `${p.operationId}|${cle}`)));

  // Un virement prévu compte aussi sur le compte d'arrivée, que son flux ne reconnaît pas ; la saisie qui le corrige, de même.
  const arrivees: Array<{ flow: PlannedFlow; date: ISODate; mouvement: string; compteSur: (p: Operation) => boolean }> = comptees
    .filter((c) => c.counterpart)
    .map(({ flow, date, counterpart }) => ({ flow, date, mouvement: occurrenceKey(flow.id, date), compteSur: (p) => p.accountId === counterpart }));
  for (const o of comptent) {
    const flow = o.origin === 'manual' && o.plannedFlowId ? flux.get(o.plannedFlowId) : undefined;
    if (flow?.kind !== 'transfer') continue;
    const jumelle = o.transferOperationId ? parId.get(o.transferOperationId) : undefined;
    arrivees.push({ flow, date: occurrenceDateOf(ledger, o)!, mouvement: mouvementDe(o), compteSur: (p) => p.accountId === flow.counterpartAccountId && [o, jumelle].some((x) => x && effet(x, p) !== 0) });
  }

  return (p) => [
    ...(seules.get(p.id) ?? []).flatMap((m): Ecart[] => {
      const { season } = m;
      // Une saison se lit d'un bloc : tous ses versements lui reviennent (#626).
      if (season) return comptees.some((c) => c.flow.id === m.flowId && c.date >= season.start && c.date <= season.end) ? [{ mouvement: `${m.flowId}|${p.id}`, rang: [2] }] : [];
      const cle = occurrenceKey(m.flowId, m.expectedDate);
      if (servies.has(cle)) return [];
      const rang = [2, Number(!retenues.has(`${p.id}|${cle}`)), -m.score];
      // Une saisie corrige l'occurrence, et compte à sa place.
      const saisie = m.resumedOperationId ? parId.get(m.resumedOperationId) : undefined;
      if (m.resumedOperationId) return saisie && effet(saisie, p) !== 0 ? [{ mouvement: mouvementDe(saisie), rang }] : [];
      return cles.has(cle) ? [{ mouvement: cle, rang }] : [];
    }),
    ...arrivees.flatMap(({ flow, date, mouvement, compteSur }): Ecart[] => {
      const ecart = Math.abs(diffDays(p.date, date));
      const montant = amountWithinTolerance(flow, -p.amount);
      return montant.ok && ecart <= flow.dateWindowDays && compteSur(p) ? [{ mouvement, rang: [3, Number(!montant.exact), ecart] }] : [];
    }),
  ];
}
