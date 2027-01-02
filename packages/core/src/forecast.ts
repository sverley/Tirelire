/**
 * Solde prévu des comptes et des tirelires (D52, D88, #296).
 *
 * Le solde prévu d'un compte ou d'une tirelire à une date est son solde réel à la date de lecture,
 * plus les opérations saisies à une date future et les opérations prévues qui comptent jusqu'à
 * cette date ; les dotations d'une tirelire (D29) y comptent comme des opérations prévues sur elle.
 *
 * Un seul calcul (principe 13) : les opérations prévues des flux s'ajoutent, en mémoire, aux
 * opérations du grand livre, et les soldes se lisent avec les fonctions de toujours
 * (`accountBalance`, `tirelireComponents`). Rien ne s'enregistre (I10) : le grand livre reçu n'est
 * pas modifié, et ce qui est rendu se recalcule à chaque lecture.
 *
 * Ce qui compte, occurrence par occurrence d'un flux enregistré (virements permanents compris), se
 * décide par `flowOccurrencesThatCount` (`matching.ts`), le calcul même du bloc « Attendus, non
 * reçus » : une occurrence reprise ne compte plus ; sur un compte suivi, une occurrence dont la
 * fenêtre se ferme sans reprise avant la date jusqu'à laquelle le compte est connu (#600) non plus ;
 * sur un compte sans suivi (U1), chaque occurrence compte à sa date, depuis l'ouverture du compte. Le détail d'un solde prévu ne liste que ce qui compte ;
 * l'occurrence non reçue se signale dans ce bloc seulement (D78).
 * Ce que la banque annonce sans l'avoir comptabilisé (`Ledger.pending`, #1099) s'y ajoute au même endroit, pour son
 * montant et à sa date, sauf ce qui compte déjà (`pendingThatCount`) ; sans tirelire, il va au non affecté (I2).
 * Un virement que le plan propose sans qu'il soit enregistré n'a pas de flux : il ne compte pas.
 *
 * Pour une période à venir, les lignes du plan se calculent sur ce même grand livre prévu
 * (`computePlan`) : la dotation qu'une tirelire reçoit dans son solde prévu est celle que sa ligne
 * demande.
 */
import type { Account, SubOperation, Cents, Id, ISODate, Ledger, Operation, PlannedFlow, Tirelire } from './model.js';
import { plannedOperation, plannedSubOperations } from './operation-prevue.js';
import { alive, openingTotal, shownLabel } from './model.js';
import { accountBalance, accountBalanceStart, indexLedger, transferEffectOn, tirelireComponents, tirelireTimeline, type LedgerIndex } from './balances.js';
import type { Period } from './periods.js';
import { addDays } from './dates.js';
import { flowOccurrencesThatCount, flowVentilation, hasKnownBalance, knownUntil, occurrenceProposals, tracksOperations } from './matching.js';
import { flowAllocation } from './automations.js';
import { markAsRead, operationsAsRead } from './retours-virement.js';
import { isPendingOperation, pendingThatCount, type OccurrenceComptee } from './operations-en-attente.js';
import { gardeParEtat, gardePendantLaLecture } from './lecture-gardee.js';

/** D'où vient un mouvement du solde prévu. */
export type ForecastOrigin = 'flux' | 'dotation' | 'liberation' | 'recalcul' | 'saisie' | 'releve' | 'ouverture' | 'attente';

export interface ForecastMovement {
  date: ISODate;
  label: string;
  /** Effet sur ce compte ou cette tirelire, signé. */
  amount: Cents;
  origin: ForecastOrigin;
  /** Le flux qui produit l'opération prévue (`origin` = `flux`). */
  flowId?: Id;
  /** L'opération enregistrée (`saisie`, `releve`). */
  operationId?: Id;
}

/** Le point le plus bas d'un solde prévu dans la période, quand il est négatif (D88). */
export interface Shortfall {
  date: ISODate;
  amount: Cents;
}

export interface ForecastBalance {
  id: Id;
  name: string;
  /** Solde à la date de lecture, sans les opérations prévues ; pour une tirelire, celui de son livre (I2). */
  start: Cents;
  /** Solde prévu à la fin de la période : `start` plus la somme des mouvements. */
  end: Cents;
  /** Ce qui fait passer de `start` à `end`, par date. */
  movements: ForecastMovement[];
  shortfall?: Shortfall;
}

export interface ForecastAccount extends ForecastBalance {
  kind: Account['kind'];
  /** Suivi des opérations : le compte porte une opération importée. */
  tracked: boolean;
  /** La date jusqu'à laquelle un compte suivi est connu (#600, `knownUntil`). */
  knownUntil?: ISODate;
  /** Sur un compte suivi, le nombre d'opérations prévues qui y comptent alors que leur fenêtre est close à la date de lecture : le relevé ne les montre pas encore (#600). */
  awaited?: number;
  /** Composantes prévues des tirelires que le compte héberge, à la fin de la période (I2). */
  hosted: Array<{ tirelireId: Id; amount: Cents }>;
  /** Non affecté prévu : `end` moins les composantes hébergées (I2). */
  unallocated: Cents;
  /**
   * Le solde du compte est inconnu (#535, `hasKnownBalance`) : ni solde saisi, ni opération importée.
   * Son solde prévu et son non affecté ne se lisent pas, et aucun manque ne s'en dit (D88).
   */
  unknownBalance?: true;
}

export interface Forecast {
  period: Period;
  /** Date de lecture : jusqu'où les soldes sont connus. */
  today: ISODate;
  accounts: ForecastAccount[];
  tirelires: ForecastBalance[];
}

/** Préfixe des identifiants des opérations prévues : elles se désignent par leur flux et leur date (D88). */
const PREVUE = 'prevue:';

/** Identifiant d'une opération prévue, d'après son flux et sa date. */
export function plannedOperationId(flowId: Id, date: ISODate): Id {
  return `${PREVUE}${flowId}:${date}`;
}

export function isPlannedOperation(op: Operation): boolean {
  return op.id.startsWith(PREVUE);
}

/** Les versements d'une saison à confirmer, ventilés dans le seul grand livre prévu (#626, point 5) : ce que leur part donne à la réserve est un mouvement, pas un solde réel. */
const versementsRetenus = new WeakSet<Operation>();

/**
 * Le grand livre prévu : les opérations prévues et les opérations en attente qui comptent jusqu'à `until`,
 * ajoutées en mémoire au grand livre. Une occurrence attendue, non reçue ne compte pas, et ne se signale que dans le bloc
 * « Attendus, non reçus » (`missingFlows`, même calcul). Le grand livre reçu n'est pas modifié.
 */
export function withPlannedOperations(ledger: Ledger, today: ISODate, until: ISODate): { ledger: Ledger } {
  return grandLivrePrevu(ledger, today, until);
}

const grandLivrePrevu = gardePendantLaLecture(prevoir);

function prevoir(ledger: Ledger, today: ISODate, until: ISODate): { ledger: Ledger } {
  const accounts = new Map(alive(ledger.accounts).map((a) => [a.id, a]));
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const tracked = new Map<Id, boolean>();
  const isTracked = (id: Id) => {
    let t = tracked.get(id);
    if (t === undefined) tracked.set(id, (t = tracksOperations(ledger, id)));
    return t;
  };

  const operations: Operation[] = [];
  const subOperations: SubOperation[] = [];
  const proposals = occurrenceProposals(ledger);
  const comptees: OccurrenceComptee[] = [];

  for (const flow of alive(ledger.plannedFlows)) {
    const account = accounts.get(flow.accountId);
    if (!account) continue;
    /*
     * L'opération prévue compte avec la ventilation que prendrait l'opération qui la reprend (D24,
     * D88) : celle de l'action du flux, calculée sur son montant (`flowAllocation`). Ce que ses
     * parts n'absorbent pas reste sans tirelire, le non affecté du compte (D21, I2) ; aucune
     * répartition ne se tire de l'état des tirelires à la date.
     */
    const parts = flowAllocation(flow, categories) ?? [];
    const counterpart = flow.kind === 'transfer' && flow.counterpartAccountId && accounts.has(flow.counterpartAccountId) ? flow.counterpartAccountId : undefined;
    // Comme le solde du compte (`accountBalance`), une opération compte dès le jour d'ouverture.
    for (const o of flowOccurrencesThatCount(ledger, flow, accountBalanceStart(account), until, today, isTracked(flow.accountId), proposals).counted) {
      const op = plannedOperation(o.amount === undefined ? flow : { ...flow, amount: o.amount }, o.date);
      operations.push(op);
      comptees.push({ flow, date: o.date, ...(counterpart ? { counterpart } : {}) });
      /*
       * Un virement prévu sort d'un compte et entre sur l'autre : deux opérations appariées, comme
       * l'import les apparie (`pairInternalTransfers`). La ventilation se pose sur le côté que décrit
       * le flux ; une ligne sur une tirelire y déplace sa composante d'un compte à l'autre (D19).
       */
      if (counterpart) {
        const entree: Operation = {
          ...op,
          id: `${op.id}:contrepartie`,
          accountId: counterpart,
          amount: -flow.amount,
          transferAccountId: flow.accountId,
          transferOperationId: op.id,
        };
        op.transferAccountId = counterpart;
        op.transferOperationId = entree.id;
        operations.push(entree);
      }
      subOperations.push(...plannedSubOperations(op, parts));
    }
  }

  // Un versement qui se propose pour une saison y compte déjà comme s'il était confirmé (`applyMatch`, #626) : dans la réserve, sauf s'il porte sa ventilation.
  const flux = new Map(alive(ledger.plannedFlows).map((f) => [f.id, f]));
  const ventilees = new Set(alive(ledger.subOperations).map((s) => s.operationId));
  const retenus = new Map([...proposals.values()].flat().flatMap((p) => (p.season && p.retained && !ventilees.has(p.operationId) ? [[p.operationId, flux.get(p.flowId)!] as const] : [])));
  const lues = operationsAsRead(ledger).map((o) => {
    const f = retenus.get(o.id);
    if (!f) return o;
    const versement = { ...o };
    versementsRetenus.add(versement);
    subOperations.push(...flowVentilation(ledger, f, o.id));
    return versement;
  });

  // Un retour proposé se lit comme virement avec le compte que les calculs retiennent (#533, point 6).
  return { ledger: { ...ledger, operations: markAsRead([...lues, ...operations, ...pendingThatCount(ledger, today, until, lues, comptees)]), subOperations: [...ledger.subOperations, ...subOperations] } };
}

/**
 * Le solde prévu de chaque compte réel et de chaque tirelire à la fin de `period`, lu à la date
 * `today` : ce qui le fait, mouvement par mouvement, et le manque au point le plus bas.
 */
export function computeForecast(
  ledger: Ledger,
  period: Period,
  today: ISODate,
): Forecast {
  return { period, ...soldesPrevus(ledger, period.start, period.end, today) };
}

const soldesPrevus = gardeParEtat(calculerSoldesPrevus);

function calculerSoldesPrevus(ledger: Ledger, start: ISODate, end: ISODate, today: ISODate): Omit<Forecast, 'period'> {
  const period = { start, end };
  const { ledger: prevu } = withPlannedOperations(ledger, today, end);
  const idx = indexLedger(prevu);
  const livre = indexLedger(ledger);
  /** Un mouvement compte s'il est daté après la date de lecture, ou s'il est une opération prévue ou en attente. */
  const compte = (op: Operation) => op.date <= end && (op.date > today || isPlannedOperation(op) || isPendingOperation(op));

  const tirelires: ForecastBalance[] = [];
  const components = new Map<Id, Map<Id, Cents>>();
  for (const e of idx.tireliresById.values()) {
    if (e.openingDate > end) continue;
    const comps = tirelireComponents(e, idx, end);
    components.set(e.id, comps);
    const movements = [...tirelireMovements(e, idx, today, end, compte), ...recalculs(e, livre, idx, today, end)];
    const total = [...comps.values()].reduce((s, v) => s + v, 0);
    tirelires.push(balance(e.id, e.name, total, movements, period));
  }

  const accounts: ForecastAccount[] = [];
  const flows = new Map(alive(ledger.plannedFlows).map((f) => [f.id, f]));
  for (const a of idx.accountsById.values()) {
    if (a.activeTo && a.activeTo < period.start) continue;
    if (a.activeFrom && a.activeFrom > end) continue;
    const movements: ForecastMovement[] = [];
    const imported = tracksOperations(ledger, a.id);
    for (const op of idx.operationsById.values()) {
      if (op.date < accountBalanceStart(a) || !compte(op)) continue;
      // Un virement d'un autre compte sans opération de ce côté-ci y compte l'opposé de son montant,
      // si le relevé de ce compte n'est pas importé (D88 ; #533).
      if (op.accountId === a.id) movements.push(movementOf(op));
      else if (transferEffectOn(op, a.id, imported) !== 0) movements.push(movementOf(op, transferEffectOn(op, a.id, imported)));
    }
    const total = accountBalance(a, prevu, end);
    const hosted: ForecastAccount['hosted'] = [];
    for (const [tirelireId, comps] of components) {
      const amount = comps.get(a.id) ?? 0;
      if (amount !== 0) hosted.push({ tirelireId, amount });
    }
    const sumHosted = hosted.reduce((s, h) => s + h.amount, 0);
    const lu = balance(a.id, a.name, total, movements, period);
    const connu = hasKnownBalance(ledger, a);
    if (!connu) delete lu.shortfall;
    accounts.push({
      ...lu,
      kind: a.kind,
      tracked: imported,
      ...(imported
        ? {
            knownUntil: knownUntil(ledger, a.id, today)!,
            awaited: movements.filter((m) => {
              const flow = m.origin === 'flux' ? flows.get(m.flowId!) : undefined;
              return !!flow && tracksOperations(ledger, flow.accountId) && addDays(m.date, flow.dateWindowDays) < today;
            }).length,
          }
        : {}),
      hosted,
      unallocated: total - sumHosted,
      ...(connu ? {} : { unknownBalance: true as const }),
    });
  }
  return { today, accounts, tirelires };
}

function movementOf(op: Operation, amount: Cents = op.amount): ForecastMovement {
  if (isPlannedOperation(op)) return { date: op.date, label: op.label, amount, origin: 'flux', ...(op.plannedFlowId ? { flowId: op.plannedFlowId } : {}) };
  if (isPendingOperation(op)) return { date: op.date, label: op.label, amount, origin: 'attente' };
  return { date: op.date, label: shownLabel(op), amount, origin: op.origin === 'imported' ? 'releve' : 'saisie', operationId: op.id };
}

/**
 * Ce qui fait passer le solde d'une tirelire de la date de lecture à `end` : les écritures qui
 * comptent, les dotations des périodes qui commencent après la date de lecture, les libérations
 * des périodes qui finissent avant `end` (mêmes bornes que `tirelireComponents`).
 */
function tirelireMovements(e: Tirelire, idx: LedgerIndex, today: ISODate, end: ISODate, compte: (op: Operation) => boolean): ForecastMovement[] {
  const out: ForecastMovement[] = [];
  if (e.openingDate > today && e.openingDate <= end && openingTotal(e) !== 0)
    out.push({ date: e.openingDate, label: 'Solde initial', amount: openingTotal(e), origin: 'ouverture' });
  for (const entry of idx.entriesByTirelire.get(e.id) ?? []) {
    // Une ligne compte dans la tirelire à sa propre date (#184), qui peut différer de celle de l'opération.
    if (entry.date < e.openingDate || !(compte({ ...entry.operation, date: entry.date }) || (versementsRetenus.has(entry.operation) && entry.date <= end)) || entry.effect === 0) continue;
    const m = movementOf(entry.operation, entry.effect);
    // Une part d'un lissage décidé compte comme une dotation, à sa date (D88, #184) : son libellé dit
    // qu'elle vient du lissage.
    out.push(idx.smoothingOperations.has(entry.operation.id) ? { ...m, date: entry.date, origin: 'dotation' } : { ...m, date: entry.date });
  }
  for (const s of tirelireTimeline(e, idx, end)) {
    if (s.period.start > today && s.period.start <= end && s.dotation !== 0)
      out.push({ date: s.period.start, label: `Dotation (${s.period.label})`, amount: s.dotation, origin: 'dotation' });
    if (s.period.end >= today && s.period.end < end && s.release !== 0)
      out.push({ date: s.period.end, label: `Libéré en fin de période (${s.period.label})`, amount: -s.release, origin: 'liberation' });
  }
  return out;
}

/**
 * Ce que l'attendu d'une période finie change à sa libération (D88, #1050) : une opération encore attendue compte
 * dans la période de sa date, et la libération de cette période se calcule avec elle ; le livre, lui, l'a calculée
 * sans. La différence, datée du dernier jour de la période, mène du solde du livre au solde prévu. Les dotations ne
 * dépendent pas du solde (D29) : elles sont les mêmes des deux côtés.
 */
function recalculs(e: Tirelire, livre: LedgerIndex, prevu: LedgerIndex, today: ISODate, end: ISODate): ForecastMovement[] {
  const rendu = new Map(tirelireTimeline(e, livre, today).map((s) => [s.period.start, s.release]));
  return tirelireTimeline(e, prevu, end).flatMap((s): ForecastMovement[] => {
    if (s.period.end >= today || s.period.end >= end) return [];
    const amount = rendu.get(s.period.start)! - s.release;
    return amount === 0 ? [] : [{ date: s.period.end, label: `Libération recalculée avec ce qui est attendu (${s.period.label})`, amount, origin: 'recalcul' }];
  });
}

/** Le solde d'une tirelire à la fin d'un jour où il bouge, et ce qui y entre ce jour-là. */
export interface DayBalance {
  date: ISODate;
  amount: Cents;
  /** La somme des mouvements positifs du jour ; zéro au premier point, qui porte tout ce qui le précède. */
  received: Cents;
}

/**
 * Le solde prévu d'une tirelire jour par jour, de `from` à `end` : à `from`, puis à la fin de chaque jour
 * où il bouge. `idx` est l'index du grand livre prévu jusqu'à `end` au moins (`withPlannedOperations`).
 */
export function tirelirePath(e: Tirelire, idx: LedgerIndex, from: ISODate, end: ISODate): DayBalance[] {
  if (e.openingDate > end) return [];
  const ms = parJour(tirelireMovements(e, idx, from, end, (op) => op.date > from && op.date <= end));
  const total = [...tirelireComponents(e, idx, end).values()].reduce((s, v) => s + v, 0);
  let amount = total - ms.reduce((s, m) => s + m.amount, 0);
  let i = 0;
  for (; i < ms.length && ms[i]!.date <= from; i++) amount += ms[i]!.amount;
  const out: DayBalance[] = [{ date: from, amount, received: 0 }];
  while (i < ms.length) {
    const date = ms[i]!.date;
    let received = 0;
    for (; i < ms.length && ms[i]!.date === date; i++) {
      amount += ms[i]!.amount;
      received += Math.max(0, ms[i]!.amount);
    }
    out.push({ date, amount, received });
  }
  return out;
}

/**
 * Le jour à partir duquel un mouvement compte dans un solde jour par jour : sa date, sauf pour une libération.
 * Datée du dernier jour de sa période, elle se prend après tout ce qui tombe ce jour-là (D29) : elle compte à partir
 * du lendemain, comme dans le livre (#1050).
 */
const jourCompte = (m: { date: ISODate; origin?: ForecastOrigin }): ISODate => (m.origin === 'liberation' ? addDays(m.date, 1) : m.date);

/** Les mouvements au jour où ils comptent, par date. */
const parJour = <M extends { date: ISODate; origin?: ForecastOrigin }>(ms: readonly M[]): M[] =>
  ms.map((m) => ({ ...m, date: jourCompte(m) })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/** Le solde à la fin d'un jour. */
export interface BalancePoint {
  date: ISODate;
  amount: Cents;
}

/**
 * Un solde prévu jour par jour depuis `from` : à la fin de `from`, tout ce qui le précède compris, puis à la fin
 * de chaque jour où un mouvement tombe. C'est sur ces points que se cherche le manque (D88).
 */
export function balancePoints(start: Cents, movements: ReadonlyArray<BalancePoint & { origin?: ForecastOrigin }>, from: ISODate): BalancePoint[] {
  const points: BalancePoint[] = [{ date: from, amount: start }];
  // Ce qu'une période finie a rendu autrement (`recalcul`) est déjà dans le solde dès `from` : avec l'attendu de
  // cette période, c'est le solde prévu de ces jours.
  for (const m of parJour(movements.map((m) => (m.origin === 'recalcul' && m.date > from ? { ...m, date: from } : m)))) {
    const last = points.at(-1)!;
    if (m.date <= last.date) last.amount += m.amount;
    else points.push({ date: m.date, amount: last.amount + m.amount });
  }
  return points;
}

/** Le point le plus bas d'un solde, à sa première date. */
export const lowestPoint = (points: readonly BalancePoint[]): BalancePoint => points.reduce((low, p) => (p.amount < low.amount ? p : low));

/** Trie les mouvements, en déduit le solde de départ et le manque au point le plus bas de la période. */
function balance(id: Id, name: string, end: Cents, movements: ForecastMovement[], period: Pick<Period, 'start'>): ForecastBalance {
  movements.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const start = end - movements.reduce((s, m) => s + m.amount, 0);
  const low = lowestPoint(balancePoints(start, movements, period.start));
  return { id, name, start, end, movements, ...(low.amount < 0 ? { shortfall: low } : {}) };
}
