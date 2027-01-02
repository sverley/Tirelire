/**
 * Celles des opérations en attente qui comptent dans un solde prévu (D88, #1099). Une opération en attente cesse de
 * compter quand le même calcul compte déjà le mouvement qu'elle annonce : une opération importée, une saisie, ou une
 * occurrence prévue. Chacune n'en écarte qu'une, et rien ne se lie. Interne au cœur.
 */
import { accountBalanceStart, transferEffectOn } from './balances.js';
import { copiesByOperation, lectureUnie } from './copies.js';
import { addDays, diffDays } from './dates.js';
import { normalizeLabel } from './ids.js';
import { datesDe, ECART_MEME_OPERATION, resemblanceOf } from './importer.js';
import { amountWithinTolerance, occurrenceKey, occurrenceProposals, proposalsByOccurrence, proposeMatches, resumesSomething, tracksOperations } from './matching.js';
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

/** Les opérations en attente valables à cette date, lues comme des opérations importées. */
function enAttente(ledger: Ledger, today: ISODate): Operation[] {
  const ouverts = new Map(alive(ledger.accounts).map((a) => [a.id, accountBalanceStart(a)]));
  return (ledger.pending ?? []).flatMap(({ accountId, readOn, operations }) => {
    if (today < readOn || today > addDays(readOn, JOURS_DE_VALIDITE)) return [];
    return operations.flatMap((o, i): Operation[] =>
      o.date < (ouverts.get(accountId) ?? '9999-12-31') ? [] : [{ ...o, id: `${EN_ATTENTE}${accountId}:${i}`, accountId, origin: 'imported', normalizedLabel: normalizeLabel(o.label), state: 'untreated' }],
    );
  });
}

/** À chaque opération en attente, ce qui peut la remplacer, le plus sûr d'abord ; en écarte le plus possible, chacun n'en remplaçant qu'une. Rend les écartées. */
function ecarter(attente: readonly Operation[], possibles: (p: Operation) => Array<{ id: string; rang: number[] }>): Set<Id> {
  const choix = new Map(attente.map((p) => [p.id, possibles(p).sort((a, b) => a.rang.reduce((r, x, i) => r || x - b.rang[i]!, 0) || (a.id < b.id ? -1 : 1))]));
  const prise = new Map<string, Id>();
  const placer = (p: Id, vues: Set<string>): boolean => {
    for (const { id } of choix.get(p)!) {
      if (vues.has(id)) continue;
      vues.add(id);
      const occupant = prise.get(id);
      if (occupant !== undefined && !placer(occupant, vues)) continue;
      prise.set(id, p);
      return true;
    }
    return false;
  };
  for (const p of attente) placer(p.id, new Set());
  return new Set(prise.values());
}

/**
 * Les opérations en attente qui comptent dans le solde prévu à `until`, lu à `today`. `lues` : les opérations du grand
 * livre, telles que ce calcul les lit ; `comptees` : les occurrences qu'il compte. Rien de ce qui est daté d'après
 * `until` n'y compte, ni n'en écarte aucune.
 */
export function pendingThatCount(ledger: Ledger, today: ISODate, until: ISODate, lues: Operation[], comptees: readonly OccurrenceComptee[]): Operation[] {
  const attente = enAttente(ledger, today).filter((p) => p.date <= until);
  if (!attente.length) return [];

  // Une opération importée qui lui ressemble (#577), ou une saisie du même montant ; et l'autre côté d'un virement, sur un compte sans relevé importé.
  const ouverture = new Map(alive(ledger.accounts).map((a) => [a.id, accountBalanceStart(a)]));
  const suivis = new Map([...new Set(attente.map((p) => p.accountId))].map((id) => [id, tracksOperations(ledger, id)]));
  const lissages = new Set([...alive(ledger.shortfallAnswers ?? []), ...alive(ledger.adjustmentAnswers ?? [])].map((a) => a.operationId));
  const copies = copiesByOperation(ledger);
  const comptent = countedOperations(lues).filter((o) => o.date <= until && !lissages.has(o.id));
  const dejaLa = ecarter(attente, (p) =>
    comptent.flatMap((o) => {
      if (o.date < ouverture.get(p.accountId)!) return [];
      if (o.origin === 'imported' && o.accountId === p.accountId) {
        const r = resemblanceOf([o, ...(copies.get(o.id) ?? [])], [p]);
        return r ? [{ id: o.id, rang: [0, Number(!r.recognized), -r.score, r.gap] }] : [];
      }
      const ecart = Math.min(...datesDe(p).map((d) => Math.abs(diffDays(d, o.date))));
      return transferEffectOn(o, p.accountId, suivis.get(p.accountId)!) === p.amount && ecart <= ECART_MEME_OPERATION ? [{ id: o.id, rang: [1, ecart, 0, 0] }] : [];
    }),
  );
  const restent = attente.filter((p) => !dejaLa.has(p.id));
  if (!restent.length) return [];

  const servies = occurrencesQuiLaServent(ledger, restent, comptees, new Set(comptent.filter((o) => o.amount !== 0).map((o) => o.id)));
  // Saisie aux yeux du calcul : elle ne rend suivi aucun compte, et ne dit pas jusqu'où un compte est connu.
  return restent.filter((p) => !servies.has(p.id)).map((p) => ({ ...p, origin: 'manual', state: 'locked' }));
}

/** Celles pour lesquelles une occurrence compte déjà : importées, elles seraient l'opération que les calculs retiennent pour elle (D12, #539). */
function occurrencesQuiLaServent(ledger: Ledger, attente: Operation[], comptees: readonly OccurrenceComptee[], comptent: ReadonlySet<Id>): Set<Id> {
  const reelles = new Set([...occurrenceProposals(ledger)].flatMap(([cle, ps]) => (ps.some((p) => p.retained && !p.season) ? [cle] : [])));
  // Les opérations réelles déjà retenues pour une occurrence ne se disputent pas : seules restent celles qui tiennent lieu d'une occurrence.
  const livre = { ...ledger, operations: [...lectureUnie(ledger).operations.filter((o) => o.origin === 'manual' || resumesSomething(o)), ...attente] };
  const propositions = proposeMatches(livre, '0000-01-01', '9999-12-31').filter((m) => !reelles.has(occurrenceKey(m.flowId, m.expectedDate)));
  const out = new Set<Id>();
  // Une saisie corrige l'occurrence, et compte à sa place.
  const saisies = new Set<Id>();
  for (const m of propositions) {
    if (!m.resumedOperationId || saisies.has(m.resumedOperationId) || out.has(m.operationId) || !comptent.has(m.resumedOperationId)) continue;
    saisies.add(m.resumedOperationId);
    out.add(m.operationId);
  }
  const cles = new Set(comptees.map((c) => occurrenceKey(c.flow.id, c.date)));
  for (const ps of proposalsByOccurrence(livre, propositions.filter((m) => !out.has(m.operationId))).values())
    for (const p of ps) {
      if (!p.retained) continue;
      const { season } = p;
      // Une saison se lit d'un bloc : tous ses versements lui reviennent (#626).
      if (season ? comptees.some((c) => c.flow.id === p.flowId && c.date >= season.start && c.date <= season.end) : cles.has(occurrenceKey(p.flowId, p.expectedDate))) out.add(p.operationId);
    }
  // L'autre côté d'un virement prévu, que son flux ne reconnaît pas : il compte aussi sur ce compte.
  const arrivees = comptees.filter((c) => c.counterpart);
  const autres = ecarter(attente.filter((p) => !out.has(p.id)), (p) =>
    arrivees.flatMap(({ flow, date, counterpart }) => {
      const ecart = Math.abs(diffDays(p.date, date));
      const montant = amountWithinTolerance(flow, -p.amount);
      return counterpart === p.accountId && montant.ok && ecart <= flow.dateWindowDays ? [{ id: occurrenceKey(flow.id, date), rang: [Number(!montant.exact), ecart] }] : [];
    }),
  );
  for (const id of autres) out.add(id);
  return out;
}
