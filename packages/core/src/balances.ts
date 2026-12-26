/**
 * Soldes reconstruits : jamais stockés, toujours recalculés.
 *
 * Une tirelire a une position par compte (D19) : ses **composantes**. Elles viennent
 *  - du solde initial, saisi par compte (#483) : chaque montant est une composante sur son compte, dès le
 *    début du jour d'ouverture (glossaire, « Solde initial ») ;
 *  - des sous-opérations qui ne se divisent plus (`countedLines`, D88) : une dépense ou un revenu pèse sur le compte de l'opération,
 *    un virement interne déplace une composante d'un compte vers l'autre sans changer le solde ;
 *  - des **dotations** calculées (D29) : au début de chaque période, chaque besoin reçoit ce
 *    qu'il demande, sur le compte principal (ou sur le compte de placement sans principal) ;
 *  - des parts d'un **lissage décidé** (D88, #184) : des sous-opérations datées d'une saisie, qui
 *    comptent comme des dotations, chacune à sa date ;
 *  - des **libérations** calculées (D05, D29) : en fin de période, l'excédent au-delà de la
 *    réserve des besoins non récurrents retourne au non affecté des comptes où sont les composantes
 *    (#482).
 *
 * Deux invariants : la somme des composantes d'une tirelire fait son solde ; pour un compte,
 * la somme des composantes qu'il porte plus son non affecté fait son solde bancaire.
 */
import type { Account, SubOperation, Cents, Tirelire, Id, ISODate, Ledger, Need, NeedKind, Operation, PlacementPart, ValidityState } from './model.js';
import {
  monthsOf, alive, openingTotal, countedOperations, needActive, validityState } from './model.js';
import { nextOccurrence, occurrencesBetween, budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import { divideCents, formatCents } from './money.js';
import { addDays } from './dates.js';
import { rolloverOn } from './report.js';
import { countedLines, liveSubOperations, type CountedLine } from './suboperations.js';
import { operationsAsRead } from './retours-virement.js';
import { estRepartie, retainedSide, sharedLines, transferPairs } from './repartition-virement.js';
import { tracksOperations, unknownBalanceAccounts } from './matching.js';
// En dernier : il lit, à son chargement, des modules que `matching.js` doit avoir chargés avant lui.
import { expectedReserves } from './reserve-attendue.js';
import { gardePendantLaLecture } from './lecture-gardee.js';

/** Position d'une tirelire : compte → composante (centimes signés). */
export type Components = Map<Id, Cents>;

export interface ComponentEffect {
  accountId: Id;
  amount: Cents;
}

export interface TirelireEntry {
  operation: Operation;
  /** La ligne comptée (`countedLines`) qui porte cette tirelire. */
  line: CountedLine;
  /** Date à laquelle elle compte dans la tirelire : celle de la ligne (#184). */
  date: ISODate;
  /** Effets par compte (un pour une dépense, deux pour un virement interne). */
  effects: ComponentEffect[];
  /** Effet net sur le solde de la tirelire. */
  effect: Cents;
}

/** Ce qu'un besoin retient et demande au début d'une période (D29). */
export interface NeedSnapshot {
  needId: Id;
  /**
   * Part du solde de la tirelire attribuée à ce besoin (dans l'ordre des priorités) : une lecture,
   * qui ne change pas la dotation (D29). Négative du montant du déficit sur le besoin qui le porte.
   */
  held: Cents;
  /** Mensualité de croisière. */
  cruise: Cents;
  /**
   * Ce que le besoin demande : sa dotation, comme `requested`, et 0 pour un versement. Un déficit ne
   * s'y ajoute plus (D29, D96) : il reste dans le solde, et se lit sur `held`.
   */
  catchUp: Cents;
  /**
   * Dotation de la période, déclarée, quel que soit le solde de la tirelire (D29, D96) : la croisière
   * du besoin, plus son reste d'arrondi dans la période d'une occurrence (#496), plus la part d'un
   * lissage décidé datée dans la période (D88) ; pour un versement, moins sa part déclarée (D48),
   * reste d'arrondi compris.
   */
  requested: Cents;
  /** Plancher en cas de marge négative (D06) : ce qu'une échéance demande, lissage décidé compris ; 0 pour les autres genres. */
  floor: Cents;
  /** Part d'un lissage décidé datée dans la période (D88, #184), que ce besoin porte (#666) ; comprise dans `requested`. */
  smoothing: Cents;
  dueDate?: ISODate;
  target?: Cents;
}

export interface PeriodSnapshot {
  period: Period;
  /** Solde de la tirelire au début de la période, avant dotation. */
  balanceBefore: Cents;
  needs: NeedSnapshot[];
  /**
   * Somme des dotations calculées de la période, hors lissage décidé : celui-ci est une saisie, qui
   * compte par ses sous-opérations datées (`smoothing`).
   */
  dotation: Cents;
  /** Parts d'un lissage décidé datées dans la période (D88, #184) : celles des besoins et la part propre. */
  smoothing: Cents;
  /**
   * Les parts d'un lissage décidé qu'aucun besoin ne porte (D96, #666) : la ligne propre à la
   * tirelire ; négative, elle rend son montant au budget.
   */
  ownSmoothing: Cents;
  /** Libération en fin de période (positif = rendu au non affecté ; négatif = remise à zéro d'un déficit). */
  release: Cents;
  /**
   * Part de la libération prise sur chaque composante de la tirelire au dernier jour de la période
   * (D29, #482) : la somme de ses valeurs fait `release`.
   */
  releaseParts: Components;
}

/** Une part d'un lissage décidé, telle que le solde de sa tirelire la compte. */
export interface DecidedSmoothingPart {
  date: ISODate;
  amount: Cents;
  /** Le besoin que désigne la réponse, s'il y en a un. */
  needId?: Id;
  /** Son genre, même s'il est retiré : un autre besoin du même genre peut porter la part. */
  kind?: NeedKind;
}

export interface LedgerIndex {
  accountsById: Map<Id, Account>;
  tireliresById: Map<Id, Tirelire>;
  needsByTirelire: Map<Id, Need[]>;
  /** Les opérations qui comptent (`countedOperations`) : vivantes, et non reprises (D88). */
  operationsById: Map<Id, Operation>;
  /** Sous-opérations vivantes par opération, tous niveaux (`liveSubOperations`). */
  subOperationsByOperation: Map<Id, SubOperation[]>;
  /**
   * Lignes comptées par opération (`countedLines`), une pour une opération sans sous-opération. Un virement
   * apparié n'a qu'une répartition (#857) : la ligne qui ne la porte pas la lit de l'autre, dans son signe.
   */
  linesByOperation: Map<Id, CountedLine[]>;
  /** Écritures vivantes par tirelire, effets déjà calculés, triées par date. */
  entriesByTirelire: Map<Id, TirelireEntry[]>;
  principal: Account | undefined;
  /** Les comptes au solde inconnu (#535) : aucun écart ne s'y propose, et l'argent s'y prend en dernier (D38). */
  unknownBalances: Set<Id>;
  /** Les comptes clos à la date que lit l'index (#12, `closedAccountIds`) ; vide quand il n'en reçoit pas. */
  closedAccounts: ReadonlySet<Id>;
  startDay: number;
  /** Mémo des chronologies par tirelire (dotations et libérations), étendues à la demande. */
  timelines: Map<Id, PeriodSnapshot[]>;
  /**
   * Parts des lissages décidés, par tirelire (D88, D96, #666) : les écritures que son solde compte et
   * qui viennent de la saisie que désigne une réponse vivante, une fois chacune.
   */
  smoothingByTirelire: Map<Id, DecidedSmoothingPart[]>;
  /** Les saisies de lissage que désigne une réponse vivante. */
  smoothingOperations: Set<Id>;
  /** Le grand livre indexé : les flux et les reprises qui disent quelle échéance est payée (`expectedReserves`). */
  ledger: Ledger;
}

/**
 * Les comptes clos à `date` (#12, D56) : vivants, autres que le compte principal, dont la clôture est avant
 * ce jour ; le jour de la clôture, un compte est encore ouvert.
 */
export function closedAccountIds(ledger: Ledger, date: ISODate): Set<Id> {
  return new Set(alive(ledger.accounts).filter((a) => a.kind !== 'principal' && validityState(a, date) === 'closed').map((a) => a.id));
}

/**
 * Le grand livre indexé. `placementDate` : la date à laquelle se lisent les placements — une part qui vise un
 * compte clos ce jour-là ne place rien (#12) ; sans elle, chaque part compte. Les soldes et les
 * composantes n'en dépendent pas.
 */
export function indexLedger(ledger: Ledger, placementDate?: ISODate): LedgerIndex {
  const idx = indexSansDate(ledger);
  const closedAccounts = placementDate === undefined ? undefined : closedAccountIds(ledger, placementDate);
  // Aucun compte clos ce jour-là : le même index. Sinon, le même contenu, et ses propres chronologies.
  return closedAccounts?.size ? { ...idx, closedAccounts, timelines: new Map() } : idx;
}

/** Le grand livre indexé, une fois par lecture ; personne n'en modifie rien, sauf ses chronologies, qui s'étendent. */
const indexSansDate = gardePendantLaLecture(construireIndex);

function construireIndex(ledger: Ledger): LedgerIndex {
  const accountsById = new Map(alive(ledger.accounts).map((a) => [a.id, a]));
  const tireliresById = new Map(alive(ledger.tirelires).map((e) => [e.id, e]));
  const needsByTirelire = new Map<Id, Need[]>();
  for (const n of alive(ledger.needs)) {
    if (!tireliresById.has(n.tirelireId)) continue;
    const arr = needsByTirelire.get(n.tirelireId);
    if (arr) arr.push(n);
    else needsByTirelire.set(n.tirelireId, [n]);
  }
  for (const arr of needsByTirelire.values()) arr.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  // Ce qui compte : une opération reprise ne compte plus, celle qui la reprend compte à sa place (D88) ;
  // un retour proposé se lit comme virement avec le compte que les calculs retiennent (#533, point 6).
  const operationsById = new Map(countedOperations(operationsAsRead(ledger)).map((o) => [o.id, o]));
  const subOperationsByOperation = new Map<Id, SubOperation[]>();
  for (const sub of liveSubOperations(ledger.subOperations, new Set(operationsById.keys()))) {
    const arr = subOperationsByOperation.get(sub.operationId);
    if (arr) arr.push(sub);
    else subOperationsByOperation.set(sub.operationId, [sub]);
  }
  const linesByOperation = new Map<Id, CountedLine[]>();
  for (const op of operationsById.values()) linesByOperation.set(op.id, countedLines(op, subOperationsByOperation.get(op.id) ?? []));
  const lisentLAutre = readTransfersOnce(operationsById, linesByOperation, tireliresById);
  const principal = [...accountsById.values()].find((a) => a.kind === 'principal');
  const idx: LedgerIndex = {
    accountsById,
    tireliresById,
    needsByTirelire,
    operationsById,
    subOperationsByOperation,
    linesByOperation,
    entriesByTirelire: new Map(),
    principal,
    unknownBalances: new Set(unknownBalanceAccounts(ledger).map((a) => a.id)),
    closedAccounts: new Set(),
    startDay: ledger.settings.periodStartDay,
    timelines: new Map(),
    smoothingByTirelire: new Map(),
    smoothingOperations: new Set(),
    ledger,
  };
  // Le besoin que désigne la réponse de chaque lissage décidé, retiré ou non : la réponse au manque
  // d'une échéance (#184), ou une proposition d'ajustement acceptée comme un lissage (#547).
  const needsById = new Map(ledger.needs.map((n) => [n.id, n]));
  const designations = new Map<Id, Pick<DecidedSmoothingPart, 'needId' | 'kind'>>();
  for (const answer of [...alive(ledger.shortfallAnswers ?? []), ...alive(ledger.adjustmentAnswers ?? [])]) {
    if (!answer.operationId || !operationsById.has(answer.operationId) || designations.has(answer.operationId)) continue;
    idx.smoothingOperations.add(answer.operationId);
    const need = answer.needId ? needsById.get(answer.needId) : undefined;
    designations.set(answer.operationId, need ? { needId: need.id, kind: need.kind } : {});
  }
  for (const [opId, lines] of linesByOperation) {
    if (lisentLAutre.has(opId)) continue;
    const op = operationsById.get(opId)!;
    for (const line of lines) {
      const env = line.tirelireId ? tireliresById.get(line.tirelireId) : undefined;
      if (!env) continue;
      const effects = lineEffects(op, line);
      const entry: TirelireEntry = { operation: op, line, date: line.date, effects, effect: effects.reduce((s, x) => s + x.amount, 0) };
      const arr = idx.entriesByTirelire.get(env.id);
      if (arr) arr.push(entry);
      else idx.entriesByTirelire.set(env.id, [entry]);
    }
  }
  for (const arr of idx.entriesByTirelire.values()) arr.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const [tirelireId, entries] of idx.entriesByTirelire) {
    const { openingDate } = tireliresById.get(tirelireId)!;
    const parts = entries.flatMap((x) => {
      const designation = designations.get(x.operation.id);
      return designation && x.date >= openingDate ? [{ date: x.date, amount: x.effect, ...designation }] : [];
    });
    if (parts.length) idx.smoothingByTirelire.set(tirelireId, parts);
  }
  return idx;
}

/**
 * Un virement apparié ne compte qu'une fois dans les tirelires (#857, points 1 à 3) : par la ligne qui porte
 * sa répartition (`retainedSide`), pour les deux comptes, à la date de cette ligne. Les deux lignes se lisent
 * virement l'une de l'autre, même quand une seule désigne l'autre. Rend celles qui ne comptent pas elles-mêmes.
 */
function readTransfersOnce(operationsById: Map<Id, Operation>, linesByOperation: Map<Id, CountedLine[]>, tirelires: Map<Id, Tirelire>): Set<Id> {
  const lisentLAutre = new Set<Id>();
  const paires = transferPairs(operationsById.values());
  for (const [id, autreId] of paires) {
    const op = operationsById.get(id)!;
    const compte = operationsById.get(autreId)!.accountId;
    if (op.transferOperationId !== autreId || op.transferAccountId !== compte) operationsById.set(id, { ...op, transferAccountId: compte, transferOperationId: autreId });
  }
  const cote = (id: Id) => ({ operation: operationsById.get(id)!, repartie: estRepartie(linesByOperation.get(id)!, tirelires) });
  for (const [id, autreId] of paires) {
    const porteuse = retainedSide(cote(id), cote(autreId));
    if (!porteuse || porteuse.id === id || lisentLAutre.has(autreId)) continue;
    linesByOperation.set(id, sharedLines(operationsById.get(id)!, linesByOperation.get(id)!, linesByOperation.get(autreId)!));
    lisentLAutre.add(id);
  }
  return lisentLAutre;
}

/**
 * Effets par compte d'une ligne comptée (D19).
 *  - dépense ou revenu : `amount` sur le compte de l'opération ;
 *  - virement interne : `amount` sur le compte de départ et `−amount` sur le compte d'arrivée, que son autre
 *    côté soit importé ou non : une seule de ses deux lignes compte (#857).
 */
export function lineEffects(op: Operation, line: CountedLine): ComponentEffect[] {
  const own: ComponentEffect = { accountId: op.accountId, amount: line.amount };
  return op.transferAccountId ? [own, { accountId: op.transferAccountId, amount: -line.amount }] : [own];
}

/** Effet net d'une ligne comptée sur le solde de sa tirelire (0 pour un virement interne). */
export function lineEffect(op: Operation, line: CountedLine): Cents {
  return lineEffects(op, line).reduce((s, x) => s + x.amount, 0);
}

function entriesUpTo(e: Tirelire, idx: LedgerIndex, asOf: ISODate): TirelireEntry[] {
  return (idx.entriesByTirelire.get(e.id) ?? []).filter(({ date }) => date <= asOf && date >= e.openingDate);
}

function entriesEffect(e: Tirelire, idx: LedgerIndex, from: ISODate, to: ISODate): Cents {
  return (idx.entriesByTirelire.get(e.id) ?? []).reduce((s, x) => (x.date >= from && x.date <= to && x.date >= e.openingDate ? s + x.effect : s), 0);
}

/** Parts d'un lissage décidé que le solde de la tirelire compte dans la période `p` (D88, D96, #666). */
export function smoothingPartsIn(idx: LedgerIndex, tirelireId: Id, p: Period): DecidedSmoothingPart[] {
  return (idx.smoothingByTirelire.get(tirelireId) ?? []).filter((x) => x.date >= p.start && x.date <= p.end);
}

/**
 * Qui porte chaque part (D96, #666) : le besoin que désigne la réponse, s'il est parmi `needs`, les
 * besoins en vigueur dans la période, dans l'ordre des priorités ; sinon, le premier du même genre ;
 * sinon, et toujours pour un versement, la ligne propre à la tirelire (`own`).
 */
function shareSmoothing(parts: DecidedSmoothingPart[], needs: Need[]): { byNeed: Map<Id, Cents>; own: Cents } {
  const byNeed = new Map<Id, Cents>();
  let own = 0;
  for (const part of parts) {
    const bearer = part.kind === undefined || part.kind === 'payout' ? undefined : (needs.find((n) => n.id === part.needId) ?? needs.find((n) => n.kind === part.kind));
    if (bearer) byNeed.set(bearer.id, (byNeed.get(bearer.id) ?? 0) + part.amount);
    else own += part.amount;
  }
  return { byNeed, own };
}

/** Les besoins en vigueur dans la période : ceux de son premier jour, seuls dotés (D50), puis ceux qui commencent ensuite. */
function needsWithin(needs: Need[], from: ISODate, p: Period): Need[] {
  const actifs = needs.filter((n) => needActive(n, from));
  return [...actifs, ...needs.filter((n) => !actifs.includes(n) && n.activeFrom !== undefined && n.activeFrom > from && n.activeFrom <= p.end)];
}

/** Ce qu'un besoin demande dans une période qui ne le dote pas : la seule part d'un lissage décidé, sans croisière. */
function smoothingOnly(s: NeedSnapshot, kind: NeedKind, smoothing: Cents): NeedSnapshot {
  return { ...s, cruise: 0, catchUp: smoothing, requested: smoothing, floor: kind === 'dueDate' ? smoothing : 0, smoothing };
}

// ---------------------------------------------------------------------------
// Chronologie : dotations et libérations par période (D29)
// ---------------------------------------------------------------------------

/** Compte de repli d'une tirelire : le premier compte de son placement voulu (D38). */
export function homeAccount(e: Tirelire): Id | undefined {
  return e.placement[0]?.accountId;
}

/** Le placement voulu, sans les parts qui visent un compte clos (D38, D56, #12) : elles ne placent rien. */
export function placementInForce(e: Tirelire, idx: Pick<LedgerIndex, 'closedAccounts'>): PlacementPart[] {
  return idx.closedAccounts.size ? e.placement.filter((p) => !idx.closedAccounts.has(p.accountId)) : e.placement;
}

/** Compte qui reçoit les dotations : le compte principal, sinon le premier compte du placement. */
export function dotationAccount(e: Tirelire, idx: LedgerIndex): Id {
  return idx.principal?.id ?? homeAccount(e) ?? '';
}

/** Croisière d'un besoin par période de paie. */
export function needCruise(n: Need): Cents {
  switch (n.kind) {
    case 'recurring':
      return divideCents(n.amount ?? 0, n.periodicity ? monthsOf(n.periodicity) : 1);
    case 'dueDate':
      return divideCents(n.amount ?? 0, n.periodicity ? monthsOf(n.periodicity) : 12);
    case 'goal':
      return n.monthlyAmount ?? 0;
    case 'payout':
      // Montant déclaré pour la périodicité (l'année, en général), réparti sur les périodes.
      return divideCents(n.amount ?? 0, n.periodicity ? monthsOf(n.periodicity) : 12);
    case 'buffer':
      // La part du matelas (D98) : le douzième de son montant pour l'année, ou 0 quand elle est arrêtée.
      return n.monthlyAmount === 0 ? 0 : divideCents(n.amount ?? 0, 12);
  }
}

/**
 * Reste d'arrondi d'un besoin dans la période `p` (D29, #496) : son montant moins `N` fois sa
 * croisière, quand `p` contient une occurrence de sa périodicité de `N` mois (mois, années), 0
 * sinon. Porté par la dotation de cette période, il fait les dotations d'un cycle exactement égales
 * au montant ; l'ordre permanent, somme des croisières, ne le compte pas (D60). Un besoin sans
 * périodicité, un objectif, un matelas à la part arrêtée (D98) et une périodicité en jours ou en
 * semaines n'en ont pas.
 */
export function needRoundingIn(n: Need, p: Period): Cents {
  if (n.kind === 'goal' || !n.periodicity || (n.kind === 'buffer' && n.monthlyAmount === 0)) return 0;
  const { unit } = n.periodicity;
  if (unit !== 'month' && unit !== 'year') return 0;
  const mois = monthsOf(n.periodicity);
  if (!Number.isInteger(mois)) return 0;
  const reste = (n.amount ?? 0) - mois * needCruise(n);
  if (reste === 0) return 0;
  return occurrencesBetween(n.periodicity, p.start, p.end).length > 0 ? reste : 0;
}

/**
 * Répartit une libération sur les composantes de la tirelire au dernier jour de la période (D29,
 * #482) : si elle est le solde entier, chaque composante est libérée entière, négative comprise ;
 * sinon, au prorata des composantes positives, chaque part arrondie au centime inférieur, le reste
 * d'arrondi à la plus grande composante positive (à égalité, l'identifiant le premier alphabétique).
 */
function releaseParts(components: Components, release: Cents): Components {
  const out: Components = new Map();
  if (release === 0) return out;
  const total = [...components.values()].reduce((s, v) => s + v, 0);
  if (release === total) {
    for (const [k, v] of components) add(out, k, v);
    return out;
  }
  const positives = [...components].filter(([, v]) => v > 0).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
  const sumPos = positives.reduce((s, [, v]) => s + v, 0);
  let given = 0;
  for (const [k, v] of positives) {
    const part = Number((BigInt(release) * BigInt(v)) / BigInt(sumPos));
    add(out, k, part);
    given += part;
  }
  if (positives.length > 0) add(out, positives[0]![0], release - given);
  return out;
}

/** Réserve des besoins non récurrents : ce que la libération de fin de période ne touche pas. */
function reserveOf(needs: Need[]): Cents {
  return needs.reduce((s, n) => (n.kind === 'recurring' || n.kind === 'payout' ? s : s + (n.amount ?? 0)), 0);
}

/**
 * Ce que chaque besoin demande pour la période `p`, et la part du solde qui lui revient.
 *
 * La dotation est déclarée, quel que soit le solde de la tirelire (D29, D96) : la croisière du
 * besoin, plus son reste d'arrondi dans la période d'une occurrence (`needRoundingIn`, #496), plus
 * la part d'un lissage décidé datée dans la période (`smoothingOf`, D88) ; pour un versement, sa
 * part déclarée (D48), reste d'arrondi compris, sans aucun lissage (#666). Une provision qui a déjà sa cible, un objectif atteint, un
 * déficit, une réserve qui ne tient pas ne la changent pas.
 *
 * L'attribution du solde aux besoins, dans l'ordre des priorités, est une lecture (D29) : une
 * échéance retient jusqu'à sa cible, un objectif jusqu'à la sienne, le reste va aux suivants ; un
 * déficit se lit sur le premier besoin récurrent si la tirelire reporte, sinon sur le premier
 * besoin, dont la part retenue est négative de son montant.
 *
 * Avec un matelas (D98), chaque échéance ne retient d'abord que ce qu'elle devrait avoir à la date lue
 * (`expected`) : au-delà, c'est l'argent du matelas, jusqu'à son plafond ; le reste va aux autres, à
 * commencer par les échéances, jusqu'à leur cible. Un déficit ne se lit jamais sur le matelas (`attribution`).
 */
export function needSnapshots(
  e: Tirelire,
  needs: Need[],
  balance: Cents,
  p: Period,
  startDay: number,
  smoothingOf: (needId: Id) => Cents = () => 0,
  expected?: ReadonlyMap<Id, Cents>,
): NeedSnapshot[] {
  if (needs.some((n) => n.kind === 'buffer')) return snapshotsWithBuffer(e, needs, balance, p, startDay, smoothingOf, expected);
  let remaining = balance;
  const out: NeedSnapshot[] = [];
  for (const n of needs) {
    const cruise = needCruise(n);
    switch (n.kind) {
      case 'dueDate': {
        const target = n.amount ?? 0;
        const per = n.periodicity ?? { interval: 12, unit: 'month' as const, anchorDate: p.start };
        const dueDate = nextOccurrence(per, p.start);
        const held = Math.min(Math.max(remaining, 0), target);
        remaining -= held;
        const smoothing = smoothingOf(n.id);
        const requested = cruise + needRoundingIn(n, p) + smoothing;
        out.push({ needId: n.id, held, cruise, catchUp: requested, requested, floor: requested, smoothing, dueDate, target });
        break;
      }
      case 'goal': {
        const target = n.amount;
        const held = target === undefined ? Math.max(remaining, 0) : Math.min(Math.max(remaining, 0), target);
        remaining -= held;
        const smoothing = smoothingOf(n.id);
        const requested = cruise + smoothing;
        out.push({ needId: n.id, held, cruise, catchUp: requested, requested, floor: 0, smoothing, ...(target !== undefined ? { target } : {}) });
        break;
      }
      case 'payout': {
        const held = Math.max(remaining, 0);
        remaining -= held;
        out.push({ needId: n.id, held, cruise, catchUp: 0, requested: -(cruise + needRoundingIn(n, p)) || 0, floor: 0, smoothing: 0, target: n.amount ?? 0 });
        break;
      }
      case 'recurring': {
        const held = Math.max(remaining, 0);
        remaining -= held;
        const smoothing = smoothingOf(n.id);
        const requested = cruise + needRoundingIn(n, p) + smoothing;
        out.push({ needId: n.id, held, cruise, catchUp: requested, requested, floor: 0, smoothing, target: n.amount ?? 0 });
        break;
      }
      case 'buffer':
        // Un matelas se lit par `snapshotsWithBuffer`, ci-dessus.
        break;
    }
  }
  if (remaining < 0 && out.length > 0) {
    const rollover = rolloverOn(e, p.start);
    const bearer =
      (rollover.mode !== 'none' ? out.find((s) => needs.find((n) => n.id === s.needId)?.kind === 'recurring') : undefined) ?? out[0]!;
    bearer.held += remaining;
  }
  return out;
}

/** Les instantanés d'une tirelire qui porte un matelas (D98) : ce que chaque besoin demande ne change pas ; ce qu'il retient se lit par `attribution`. */
function snapshotsWithBuffer(
  e: Tirelire,
  needs: Need[],
  balance: Cents,
  p: Period,
  startDay: number,
  smoothingOf: (needId: Id) => Cents,
  expected: ReadonlyMap<Id, Cents> | undefined,
): NeedSnapshot[] {
  const held = attribution(e, needs, balance, p.start, expected);
  return needs.map((n) => {
    if (n.kind !== 'buffer') return { ...needSnapshots(e, [n], 0, p, startDay, smoothingOf)[0]!, held: held.get(n.id)! };
    const cruise = needCruise(n);
    const smoothing = smoothingOf(n.id);
    const requested = cruise + needRoundingIn(n, p) + smoothing;
    return { needId: n.id, held: held.get(n.id)!, cruise, catchUp: requested, requested, floor: 0, smoothing, target: n.amount ?? 0 };
  });
}

/**
 * À qui est l'argent d'une tirelire qui porte un matelas (D98) : à ses échéances d'abord, dans l'ordre
 * des priorités, chacune jusqu'à ce qu'elle devrait avoir à cette date (`expectedReserves`) ; au
 * matelas ensuite, jusqu'à son plafond ; puis à tous, dans l'ordre des priorités, comme sans matelas.
 * Un déficit se lit comme sans matelas (D29), mais jamais sur le matelas, qui retient entre zéro et son
 * plafond. La somme de ce que les besoins retiennent est ce solde, sauf un excédent qu'aucun ne garde, et
 * un déficit quand le matelas est seul : celui-là ne se lit que sur le solde.
 */
export function attribution(e: Tirelire, needs: readonly Need[], balance: Cents, date: ISODate, expected?: ReadonlyMap<Id, Cents>): Map<Id, Cents> {
  const held = new Map<Id, Cents>(needs.map((n) => [n.id, 0]));
  let remaining = balance;
  const prendre = (n: Need, jusqua: number): void => {
    const part = Math.min(Math.max(remaining, 0), Math.max(0, jusqua - held.get(n.id)!));
    held.set(n.id, held.get(n.id)! + part);
    remaining -= part;
  };
  for (const n of needs) if (n.kind === 'dueDate') prendre(n, expected?.get(n.id) ?? n.amount ?? 0);
  for (const n of needs) if (n.kind === 'buffer') prendre(n, n.amount ?? 0);
  for (const n of needs) {
    if (n.kind === 'dueDate') prendre(n, n.amount ?? 0);
    else if (n.kind === 'goal') prendre(n, n.amount ?? Infinity);
    else if (n.kind !== 'buffer') prendre(n, Infinity);
  }
  if (remaining < 0) {
    const autres = needs.filter((n) => n.kind !== 'buffer');
    const bearer = (rolloverOn(e, date).mode !== 'none' ? autres.find((n) => n.kind === 'recurring') : undefined) ?? autres[0];
    if (bearer) held.set(bearer.id, held.get(bearer.id)! + remaining);
  }
  return held;
}

/** Libération en fin de la période qui commence à `start`, selon le report de cette période (D29, #680) : excédent au-delà de la réserve (et du plafond), ou remise à zéro d'un déficit. */
function releaseOf(e: Tirelire, needs: Need[], balanceEnd: Cents, start: ISODate): Cents {
  const rollover = rolloverOn(e, start);
  if (rollover.mode === 'unlimited') return 0;
  const reserve = reserveOf(needs);
  if (rollover.mode === 'none') {
    if (balanceEnd < 0) return balanceEnd;
    return Math.max(0, balanceEnd - reserve);
  }
  const cap = reserve + rollover.months * needs.reduce((s, n) => (n.kind === 'recurring' ? s + needCruise(n) : s), 0);
  return Math.max(0, balanceEnd - cap);
}

/**
 * Chronologie d'une tirelire jusqu'à la période contenant `until` (incluse) : pour chaque
 * période depuis l'ouverture, solde avant dotation, dotations par besoin, libération. La
 * période qui contient la date d'ouverture est réputée déjà comprise dans le solde initial,
 * sauf si l'ouverture tombe le premier jour. Mémorisée dans l'index.
 */
export function tirelireTimeline(e: Tirelire, idx: LedgerIndex, until: ISODate): PeriodSnapshot[] {
  const needs = idx.needsByTirelire.get(e.id) ?? [];
  let tl = idx.timelines.get(e.id);
  if (!tl) {
    tl = [];
    idx.timelines.set(e.id, tl);
  }
  const target = budgetPeriodContaining(until, idx.startDay);
  let p: Period;
  if (tl.length) p = nextPeriod(tl[tl.length - 1]!.period, idx.startDay);
  else {
    p = budgetPeriodContaining(e.openingDate, idx.startDay);
    if (p.start < e.openingDate) p = nextPeriod(p, idx.startDay);
  }
  while (p.start <= target.start) {
    const prior = tl.reduce((s, x) => s + x.dotation - x.release, 0);
    const balanceBefore = openingTotal(e) + prior + entriesEffect(e, idx, e.openingDate, addDays(p.start, -1));
    // Seuls les besoins en vigueur le premier jour de la période sont dotés (D50) : un budget
    // clos en juin ne réclame plus rien en juillet, et un budget ouvert en juin ne rétroagit pas.
    const actifs = needs.filter((n) => needActive(n, p.start));
    const presents = needsWithin(needs, p.start, p);
    const { byNeed, own } = shareSmoothing(smoothingPartsIn(idx, e.id, p), presents);
    const attendu = expectedReserves(e, actifs, idx, p.start, false);
    const snaps = needSnapshots(e, actifs, balanceBefore, p, idx.startDay, (needId) => byNeed.get(needId) ?? 0, attendu);
    // Un besoin qui commence dans la période n'y est pas doté (D50) : il n'y porte que sa part, s'il en a une.
    for (const n of presents.slice(actifs.length)) {
      const part = byNeed.get(n.id);
      if (part) snaps.push(smoothingOnly(needSnapshots(e, [n], 0, p, idx.startDay)[0]!, n.kind, part));
    }
    // Le lissage décidé compte par les sous-opérations de sa saisie (`entriesEffect`) : la dotation
    // calculée ne le compte pas une seconde fois.
    const portees = snaps.reduce((s, x) => s + x.smoothing, 0);
    const dotation = snaps.reduce((s, x) => s + x.requested, 0) - portees;
    const balanceEnd = balanceBefore + dotation + entriesEffect(e, idx, p.start, p.end);
    const snap: PeriodSnapshot = { period: p, balanceBefore, needs: snaps, dotation, smoothing: portees + own, ownSmoothing: own, release: 0, releaseParts: new Map() };
    tl.push(snap);
    // La libération se prend sur les composantes du dernier jour de la période (D29, #482).
    snap.release = releaseOf(e, actifs, balanceEnd, p.start);
    snap.releaseParts = releaseParts(composeComponents(e, idx, tl, p.end), snap.release);
    p = nextPeriod(p, idx.startDay);
  }
  return tl;
}

/**
 * La période où la tirelire s'ouvre après le premier jour (D96, #666) : elle n'est pas dotée, sa
 * chronologie n'en porte rien, mais le budget compte la part d'un lissage décidé que le solde y
 * compte. Undefined sans une telle part.
 */
function openingSnapshot(e: Tirelire, idx: LedgerIndex, p: Period): PeriodSnapshot | undefined {
  if (e.openingDate <= p.start || e.openingDate > p.end) return undefined;
  const parts = smoothingPartsIn(idx, e.id, p);
  if (parts.length === 0) return undefined;
  const presents = needsWithin(idx.needsByTirelire.get(e.id) ?? [], e.openingDate, p);
  const { byNeed, own } = shareSmoothing(parts, presents);
  const kinds = new Map(presents.map((n) => [n.id, n.kind]));
  const balanceBefore = openingTotal(e);
  const needs = needSnapshots(e, presents, balanceBefore, p, idx.startDay).flatMap((s) => {
    const part = byNeed.get(s.needId);
    return part ? [smoothingOnly(s, kinds.get(s.needId)!, part)] : [];
  });
  const smoothing = parts.reduce((s, x) => s + x.amount, 0);
  return { period: p, balanceBefore, needs, dotation: 0, smoothing, ownSmoothing: own, release: 0, releaseParts: new Map() };
}

/**
 * Instantané de la période contenant `asOf` (undefined si la tirelire n'est pas encore ouverte, ou
 * s'ouvre dans cette période sans qu'un lissage décidé y compte).
 */
export function periodSnapshot(e: Tirelire, idx: LedgerIndex, asOf: ISODate): PeriodSnapshot | undefined {
  const p = budgetPeriodContaining(asOf, idx.startDay);
  return tirelireTimeline(e, idx, asOf).find((s) => s.period.start === p.start) ?? openingSnapshot(e, idx, p);
}

// ---------------------------------------------------------------------------
// Positions et soldes
// ---------------------------------------------------------------------------

function add(c: Components, accountId: Id, amount: Cents): void {
  if (amount === 0) return;
  c.set(accountId, (c.get(accountId) ?? 0) + amount);
}

/**
 * Position d'une tirelire au `asOf` : composantes par compte, dotations (datées du début de
 * période, comptées si ≤ `asOf`) et libérations (datées de la fin de période, comptées si
 * < `asOf`) comprises. Les composantes nulles sont omises.
 */
export function tirelireComponents(e: Tirelire, idx: LedgerIndex, asOf: ISODate): Components {
  return composeComponents(e, idx, tirelireTimeline(e, idx, asOf), asOf);
}

/** Les composantes au `asOf`, sur les périodes `tl` de la chronologie : celles dont la libération n'est pas encore calculée y sont comptées sans elle. */
function composeComponents(e: Tirelire, idx: LedgerIndex, tl: PeriodSnapshot[], asOf: ISODate): Components {
  const c: Components = new Map();
  if (e.openingDate <= asOf) for (const o of e.openingBalances) add(c, o.accountId, o.amount);
  for (const entry of entriesUpTo(e, idx, asOf)) for (const eff of entry.effects) add(c, eff.accountId, eff.amount);
  const dot = dotationAccount(e, idx);
  for (const s of tl) {
    if (s.period.start <= asOf) add(c, dot, s.dotation);
    if (s.period.end < asOf) for (const [k, v] of s.releaseParts) add(c, k, -v);
  }
  for (const [k, v] of c) if (v === 0) c.delete(k);
  return c;
}

/**
 * Position d'une tirelire au début de la période `p`, avant sa dotation (#574) : ce que la période d'avant
 * a laissé, sa libération faite ; le solde initial quand la tirelire s'ouvre ce jour-là. Rien si elle s'ouvre après.
 */
export function componentsBeforeDotation(e: Tirelire, idx: LedgerIndex, p: Period): Components | undefined {
  if (e.openingDate > p.start) return undefined;
  const veille = addDays(p.start, -1);
  const c = tirelireComponents(e, idx, veille);
  if (e.openingDate === p.start) for (const o of e.openingBalances) add(c, o.accountId, o.amount);
  const ended = tirelireTimeline(e, idx, veille).find((s) => s.period.end === veille);
  if (ended) for (const [k, v] of ended.releaseParts) add(c, k, -v);
  for (const [k, v] of c) if (v === 0) c.delete(k);
  return c;
}

/**
 * La position réelle d'une tirelire au `asOf`, telle que l'écran Tirelires la montre (« réel : … ») :
 * ses composantes non nulles, compte par compte, dans l'ordre de `tirelireComponents` (#464).
 */
export function tirelireRealPosition(e: Tirelire, idx: LedgerIndex, asOf: ISODate): Array<{ accountId: Id; amount: Cents }> {
  return [...tirelireComponents(e, idx, asOf)].filter(([, amount]) => amount !== 0).map(([accountId, amount]) => ({ accountId, amount }));
}

/** Solde d'une tirelire = somme de ses composantes. */
export function tirelireBalance(e: Tirelire, idx: LedgerIndex, asOf: ISODate): Cents {
  let s = 0;
  for (const v of tirelireComponents(e, idx, asOf).values()) s += v;
  return s;
}

/**
 * État d'une tirelire (D56). Elle ne porte pas de dates : ce sont ses besoins qui en ont (D50), et
 * son état se lit sur eux — en vigueur dès qu'un seul l'est, à venir si tous attendent, close si
 * tous sont finis.
 *
 * Deux réserves, qui toutes deux protègent contre l'oubli d'argent :
 *  - une tirelire qui porte encore un solde reste en vigueur, quels que soient ses besoins. Le
 *    dernier besoin d'une tirelire s'éteint souvent avant qu'elle soit vidée ; la ranger dans les
 *    closes ferait disparaître de l'écran de l'argent qui existe.
 *  - une tirelire sans aucun besoin est en vigueur : elle ne demande rien au plan (l'écran le dit
 *    déjà), mais rien ne permet de la dire terminée.
 */
export function tirelireValidityState(e: Tirelire, idx: LedgerIndex, asOf: ISODate): ValidityState {
  if (tirelireBalance(e, idx, asOf) !== 0) return 'active';
  const needs = idx.needsByTirelire.get(e.id) ?? [];
  if (needs.length === 0) return 'active';
  const states = needs.map((n) => validityState(n, asOf));
  if (states.includes('active')) return 'active';
  return states.includes('upcoming') ? 'upcoming' : 'closed';
}

/** Un placement voulu (D38), en clair : chaque part et son compte. */
export function placementText(placement: PlacementPart[], accountName: (id: Id) => string): string {
  return placement
    .map(({ accountId, share }) => {
      const ou = accountName(accountId);
      if (share.kind === 'fixed') return `${formatCents(share.amount)} sur ${ou}`;
      if (share.kind === 'percent') return `${share.pct} % sur ${ou}`;
      return `le reste sur ${ou}`;
    })
    .join(', ');
}

/**
 * Position voulue d'une tirelire (D38, #586) : le placement, résolu sur sa position réelle du moment.
 * Sa somme est toujours le solde de la tirelire. Sans placement déclaré, la position voulue est la
 * position réelle : l'argent est bien là où il est.
 */
export function wantedComponents(e: Tirelire, idx: LedgerIndex, asOf: ISODate): Components {
  return resolvePlacement(e, tirelireComponents(e, idx, asOf), idx);
}

/**
 * Ce que demande une tirelire au solde `balance` qui reçoit `amount`, compte par compte (D38, D52, D60) :
 * la position voulue après, moins celle d'avant — une part fixe est un plafond de position, pas une
 * part du flux du mois. Un déficit y compte comme zéro, et un montant repris (D48) ne se prend que sur
 * ce que la tirelire contient (#586). `fromAccountId` garde ce qu'aucune part ne réclame : l'argent naît
 * sur le compte principal et y reste tant que rien ne le place ailleurs.
 */
export function placementShares(e: Tirelire, balance: Cents, amount: Cents, fromAccountId: Id, idx: LedgerIndex): Components {
  const held = Math.max(0, balance);
  const before = resolvePlacement(e, new Map([[fromAccountId, held]]), idx);
  const after = resolvePlacement(e, new Map([[fromAccountId, Math.max(0, held + amount)]]), idx);
  const out: Components = new Map();
  for (const accountId of new Set([...before.keys(), ...after.keys()])) add(out, accountId, (after.get(accountId) ?? 0) - (before.get(accountId) ?? 0));
  return out;
}

/**
 * Le règlement d'un compte tiers couvre-t-il ce que la tirelire y a (D04, #701) ? Oui si son placement
 * ne comprend pas ce compte : aucun écart de placement ne s'y propose alors.
 */
export function settledForTirelire(e: Tirelire, a: Account | undefined): boolean {
  return !!a?.tracksSettlement && !e.placement.some((p) => p.accountId === a.id);
}

/** Aucun écart de placement ne se propose avec ce compte pour cette tirelire : il est clos (#12), ou son règlement couvre tout (`settledForTirelire`). */
export function withoutGap(e: Tirelire, accountId: Id, idx: LedgerIndex): boolean {
  return idx.closedAccounts.has(accountId) || settledForTirelire(e, idx.accountsById.get(accountId));
}

/**
 * Répartition voulue d'une position donnée (D38, #586), dont la somme ne change pas. Séparée de
 * `wantedComponents` pour servir aussi bien à la position réelle qu'à la demande d'une période,
 * calculée sur le seul solde de la tirelire (`placementShares`, D52).
 *
 * Solde positif ou nul : les parts fixes et les pourcentages d'abord, sans dépasser ce qui reste du
 * solde, « le reste » ensuite. Solde négatif : aucune part ne se place. Puis on ne déplace que ce qui
 * manque aux comptes sous leur part — zéro hors du placement —, pris à ceux qui ont plus que la leur ;
 * ce que rien ne réclame, et le déficit que rien ne comble, restent où ils sont.
 */
function resolvePlacement(e: Tirelire, real: Components, idx: LedgerIndex): Components {
  const placement = placementInForce(e, idx);
  if (placement.length === 0) return real;
  const total = [...real.values()].reduce((s, v) => s + v, 0);
  const out: Components = new Map();
  let used = 0;
  let rest: Id | undefined;
  for (const part of total > 0 ? placement : []) {
    if (part.share.kind === 'variable') {
      if (rest === undefined) rest = part.accountId;
      continue;
    }
    const amount = part.share.kind === 'fixed' ? part.share.amount : Math.round((total * part.share.pct) / 100);
    // On ne veut pas placer plus que ce que la tirelire contient : la dernière part absorbe le manque.
    const capped = Math.min(amount, Math.max(0, total - used));
    add(out, part.accountId, capped);
    used += capped;
  }
  if (rest !== undefined) add(out, rest, total - used);

  // Le plus grand écart d'abord, l'identifiant ensuite ; un compte où le plan ne propose aucun écart passe en dernier.
  const silent = (id: Id) => idx.unknownBalances.has(id) || withoutGap(e, id, idx);
  const ecarts = [...new Set([...real.keys(), ...out.keys()])]
    .map((accountId) => ({ accountId, amount: (real.get(accountId) ?? 0) - (out.get(accountId) ?? 0), last: silent(accountId) }))
    .sort((x, y) => Number(x.last) - Number(y.last) || Math.abs(y.amount) - Math.abs(x.amount) || (x.accountId < y.accountId ? -1 : 1));
  const surplus = ecarts.filter((g) => g.amount > 0);
  const missing = ecarts.filter((g) => g.amount < 0);
  const sum = (gs: typeof ecarts) => gs.reduce((s, g) => s + Math.abs(g.amount), 0);
  const moved = Math.min(sum(surplus), sum(missing));
  // Ce qui ne bouge pas s'ajoute à la part : le surplus au-delà de ce qui est pris, le manque au-delà de ce qui est comblé.
  for (const side of [surplus, missing]) {
    let left = moved;
    for (const g of side) {
      const part = Math.min(Math.abs(g.amount), left);
      left -= part;
      add(out, g.accountId, g.amount - Math.sign(g.amount) * part);
    }
  }
  for (const [k, v] of out) if (v === 0) out.delete(k);
  return out;
}

/**
 * Écarts de placement (D20, D38), lus sur le réel : par compte, ce qui s'y trouve de trop (positif)
 * ou y manque (négatif) au regard du placement voulu, à `asOf`. Ne sert qu'à la période où l'on lit :
 * pour une période à venir, ce qu'il faut virer est ce que les tirelires demandent (`periodDemand`),
 * et les positions des comptes se lisent en solde prévu (`computeForecast`, D52, D88).
 */
export function placementGaps(e: Tirelire, idx: LedgerIndex, asOf: ISODate): ComponentEffect[] {
  return placementGapsAt(e, tirelireComponents(e, idx, asOf), idx);
}

/** Les mêmes écarts, pour une position donnée : la position prévue d'une tirelire qui a un paiement à venir (#590). */
export function placementGapsAt(e: Tirelire, real: Components, idx: LedgerIndex): ComponentEffect[] {
  const wanted = resolvePlacement(e, real, idx);
  const out: ComponentEffect[] = [];
  for (const accountId of new Set([...real.keys(), ...wanted.keys()])) {
    const amount = (real.get(accountId) ?? 0) - (wanted.get(accountId) ?? 0);
    if (amount !== 0) out.push({ accountId, amount });
  }
  return out;
}

/**
 * Ce que la tirelire demande pour la période contenant `asOf`, compte par compte (D52, #183) : sa
 * dotation, répartie comme son placement la veut (`placementShares`), sur le solde de la tirelire
 * (D29), jamais sur une position de compte. Rien n'y suppose qu'un virement a eu lieu : c'est ce qu'il faut virer pour elle.
 * Le compte de dotation garde ce qu'aucune part ne réclame.
 */
export function periodDemand(e: Tirelire, idx: LedgerIndex, asOf: ISODate): Components {
  const snap = periodSnapshot(e, idx, asOf);
  // Ce que la tirelire demande : sa dotation, et la part d'un lissage décidé de la période (D88).
  return snap ? placementShares(e, snap.balanceBefore, snap.dotation + snap.smoothing, dotationAccount(e, idx), idx) : new Map();
}

/** Dépensé sur une tirelire pendant une période (effets négatifs, en positif). */
export function spentInPeriod(e: Tirelire, idx: LedgerIndex, period: Period): Cents {
  return entriesUpTo(e, idx, period.end).reduce((s, { date, effect }) => {
    if (date < period.start || date > period.end) return s;
    return effect < 0 ? s - effect : s;
  }, 0);
}

/**
 * Solde bancaire reconstruit d'un compte réel (principal, accueil) : les opérations qui comptent (D88).
 * Le solde initial se lit au début du jour d'ouverture (glossaire, « Solde initial ») : une
 * opération de ce jour-là compte, comme dans les écritures d'une tirelire (`entriesUpTo`). Sans solde
 * saisi (#535), chaque opération compte, en partant de zéro : ce n'est un fait que si le compte
 * porte une opération importée (`hasKnownBalance`) ; sinon, le solde est inconnu, et rien ne s'en
 * tire. Un virement
 * interne d'un autre compte qui n'a pas d'opération de ce côté-ci compte l'opposé de son montant, à sa
 * date, sur un compte dont le relevé n'est pas importé (D88 ; `transferEffectOn`) ; un retour proposé
 * se lit comme virement avec le compte que les calculs retiennent (#533, point 6).
 */
export function accountBalance(a: Account, ledger: Ledger, asOf: ISODate): Cents {
  const imported = tracksOperations(ledger, a.id);
  const from = accountBalanceStart(a);
  let s = a.openingBalance ?? 0;
  for (const o of countedOperations(operationsAsRead(ledger))) if (o.date >= from && o.date <= asOf) s += transferEffectOn(o, a.id, imported);
  return s;
}

/** Le premier jour dont les opérations comptent dans le solde d'un compte : celui de son solde saisi, sinon aucun. */
export function accountBalanceStart(a: Pick<Account, 'openingDate'>): ISODate {
  return a.openingDate ?? '1970-01-01';
}

/**
 * Ce qu'une opération fait au solde bancaire d'un compte (D88) : son montant sur son propre compte ;
 * l'opposé de son montant sur le compte de l'autre côté d'un virement interne qui n'y a pas
 * d'opération (`transferOperationId` absent), si le relevé de ce compte n'est pas importé
 * (`imported`, `tracksOperations`) ; rien ailleurs. Le solde d'un compte importé ne bouge que par ses
 * propres lignes, et reste celui de la banque : sa ligne du virement, si elle n'est pas reliée, ne
 * compte pas deux fois (#533, hypothèse tranchée).
 */
export function transferEffectOn(o: Operation, accountId: Id, imported: boolean): Cents {
  if (o.accountId === accountId) return o.amount;
  if (!imported && o.transferAccountId === accountId && !o.transferOperationId) return -o.amount;
  return 0;
}

/** Composantes portées par un compte, toutes tirelires confondues. */
export function componentsOnAccount(a: Account, idx: LedgerIndex, asOf: ISODate): Cents {
  let s = 0;
  for (const e of idx.tireliresById.values()) s += tirelireComponents(e, idx, asOf).get(a.id) ?? 0;
  return s;
}

/** Non affecté d'un compte = solde bancaire − composantes qu'il porte (second invariant de D19). */
export function unallocated(a: Account, ledger: Ledger, idx: LedgerIndex, asOf: ISODate): Cents {
  return accountBalance(a, ledger, asOf) - componentsOnAccount(a, idx, asOf);
}

/**
 * Part d'une opération sans tirelire, à tous les niveaux (dans le signe de l'opération) : ce qui
 * reste sur son compte réel, le non affecté (D29, D88).
 */
export function unallocatedAmount(op: Operation, idx: LedgerIndex): Cents {
  return (idx.linesByOperation.get(op.id) ?? []).reduce((s, l) => (l.tirelireId && idx.tireliresById.has(l.tirelireId) ? s : s + l.amount), 0);
}

/**
 * Solde à régler avec un compte tiers (D04) : ce que le compte principal lui doit (positif) ou ce qu'il
 * doit au compte principal (négatif).
 *
 * - Opération saisie sur le tiers : le compte principal lui doit le montant (une dépense de 80 € → +80 ;
 *   un revenu reçu là de 100 € → −100), sauf la part ventilée sur une tirelire dont le placement
 *   comprend ce tiers (l'argent y est déjà, ou doit y être).
 * - Virement d'un autre compte vers le tiers : règle la dette (−200 sortant du compte principal → −200),
 *   sauf la part qui alimente une tirelire dont le placement comprend le tiers (dotation, pas règlement).
 * Les virements sont enregistrés côté principal ; une saisie du même virement côté tiers est ignorée.
 * Les écarts de placement (D20) se proposent avec un tiers pour les seules tirelires dont le placement le comprend,
 * c'est-à-dire pour ce que ce solde laisse de côté ; des autres, ce solde couvre tout (#701).
 */
export function settlementBalance(third: Account, ledger: Ledger, idx: LedgerIndex, asOf: ISODate): Cents {
  let owes = 0;
  for (const op of idx.operationsById.values()) {
    if (op.date > asOf) continue;
    const isOnThird = op.accountId === third.id;
    const isTransferToThird = op.transferAccountId === third.id;
    if (!isOnThird && !isTransferToThird) continue;
    if (isOnThird && op.transferAccountId) continue;
    const placedHere = (idx.linesByOperation.get(op.id) ?? []).reduce((s, line) => {
      const env = line.tirelireId ? idx.tireliresById.get(line.tirelireId) : undefined;
      return env && env.placement.some((p) => p.accountId === third.id) ? s + line.amount : s;
    }, 0);
    const outside = op.amount - placedHere;
    owes += isOnThird ? -outside : outside;
  }
  return owes;
}
