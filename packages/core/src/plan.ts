/**
 * Plan de période : à partir des revenus, charges fixes, besoins et positions des tirelires,
 * dire ce que la période dote (D29), ce que les revenus couvrent (D06, lecture), et quels
 * virements ramènent chaque tirelire à son placement voulu (D20, D21).
 *
 * Rien ne s'y lisse d'office (D88, #184) : une échéance demande sa croisière, plus la part d'un
 * lissage que l'utilisateur a décidé ; une part qu'aucun besoin ne porte a sa ligne, au nom de la
 * tirelire (D96, #666) ; le manque qui resterait s'annonce (`dueDateShortfalls`).
 */
import type { Account, AllocationLine, Cents, Id, ISODate, Ledger, NeedKind, Periodicity, PlannedFlow, Tirelire } from './model.js';
import { activeAt, alive, flowTirelireIds, monthsOf, needActive, needName, realizedOccurrence, standingOrderTarget, validityState } from './model.js';
import { formatCents } from './money.js';
import {
  placementGaps,
  periodDemand,
  dotationAccount,
  tirelireBalance,
  tirelireComponents,
  indexLedger,
  needCruise,
  placementShares,
  periodSnapshot,
  placementInForce,
  closedAccountIds,
  withoutGap,
  settlementBalance,
  accountBalanceStart,
  unallocated,
  type LedgerIndex,
} from './balances.js';
import { occurrencesBetween, budgetPeriodContaining, nextOccurrence, previousPeriod, type Period } from './periods.js';
import { addDays, addMonths, diffDays, longDate, parseDate } from './dates.js';
import { isOnce } from './depense-unique.js';
import { occurrenceDatesById } from './correspondance.js';
import { flowOccurrences, flowOccurrencesThatCount, knownUntil, occurrenceProposals, readLabelPattern, tracksOperations, unknownBalanceAccounts, withOutsideWindow, type FlowOccurrence } from './matching.js';
import { computeForecast, tirelirePath, withPlannedOperations, type Forecast } from './forecast.js';
import { readReserves } from './reserves.js';
import { seasonShareDates, seasonalIncome } from './saison.js';
import { plannedOperation, plannedSubOperations } from './operation-prevue.js';
import { flowAllocation, orderAllocation as recordedAllocation } from './automations.js';
import { signedAllocation } from './ventilation-ordre.js';
import { countedLines, resolveShares } from './suboperations.js';
import { transferAdvance } from './avance-virement.js';
import { gapsWithPayments, pairGaps, readUpcomingPayments } from './retours-echeance.js';
import { budgetDeclared, closedAccountRemainders, closedAccountUses, type ClosedAccountRef, type ClosedAccountRemainder } from './comptes-clos.js';
import { gardeParEtat } from './lecture-gardee.js';

export interface PlanFlowLine {
  flowId: Id;
  name: string;
  accountId: Id;
  /** Dates d'occurrence dans la période (souvent une seule). */
  dates: ISODate[];
  /**
   * Part directe sur la période, signée : ce qui compte en revenu ou en charge fixe (D96). C'est le
   * montant du flux, moins sa part en réserve (`reserve`) ; les deux le font, au centime.
   */
  amount: Cents;
  variable: boolean;
  /**
   * Part en réserve (D96, #585) : ce que les opérations prévues du flux apportent aux tirelires ou y
   * prennent, signé comme le flux, par tirelire ; absent quand il n'y en a pas.
   */
  reserve?: PlanReservePart[];
}

/** La part en réserve d'un flux sur une tirelire (#585). */
export interface PlanReservePart {
  tirelireId: Id;
  tirelireName: string;
  amount: Cents;
}

export type LineStatus = 'ok' | 'catchUp' | 'reduced' | 'unfunded';

/**
 * Une ligne par besoin (D28), et la ligne propre à une tirelire (D96, #666) : ce qu'un lissage décidé
 * y compte et qu'aucun besoin ne porte. Elle porte le nom de la tirelire, et n'est pas un besoin :
 * ni besoin, ni genre, ni priorité, ni cible, et une croisière nulle.
 */
export interface PlanLine {
  /** Le besoin ; absent de la ligne propre à la tirelire. */
  needId?: Id;
  tirelireId: Id;
  tirelireName: string;
  name: string;
  /** Le genre du besoin ; absent de la ligne propre à la tirelire. */
  kind?: NeedKind;
  /** Compte de placement de la tirelire. */
  accountId: Id;
  /** La priorité du besoin (D06) ; absente de la ligne propre à la tirelire, servie en dernier. */
  priority?: number;
  /** Solde de la tirelire au début de la période, avant dotation. */
  balance: Cents;
  /**
   * Part de ce solde attribuée à ce besoin (« retenu ») : une lecture, qui ne change pas la dotation
   * (D29). Négative du montant du déficit sur la ligne du besoin qui le porte.
   */
  held: Cents;
  /** Mensualité de croisière (régime permanent). */
  cruise: Cents;
  /**
   * Ce que le besoin demande, comme `requested`, et 0 pour un versement. Un déficit ne s'y ajoute plus
   * (D29, D96) : il se lit sur `held`.
   */
  catchUp: Cents;
  /**
   * Dotation de la période, déclarée, quel que soit le solde de la tirelire (D29, D96) : la croisière
   * du besoin, plus la part d'un lissage décidé datée dans la période (D88) ; pour un versement, moins
   * sa part déclarée (D48).
   */
  requested: Cents;
  /** Plancher en cas de marge négative (D06) : ce qu'une échéance demande, lissage décidé compris. */
  floor: Cents;
  /** Part d'un lissage décidé datée dans la période (D88, #184), que cette ligne porte (D96), comprise dans `requested`. */
  smoothing: Cents;
  /** Ce que les revenus de la période couvrent (lecture D06 ; la dotation est acquise). */
  funded: Cents;
  dueDate?: ISODate;
  target?: Cents;
  /** Tirelire placée sur le compte principal : la dotation y reste, aucun virement. */
  virtual: boolean;
  status: LineStatus;
}

/** Écart de placement d'une tirelire (D20) : ce qui dort ailleurs qu'au placement voulu. */
export interface PlacementGap {
  tirelireId: Id;
  tirelireName: string;
  /** Compte où la composante se trouve. */
  fromAccountId: Id;
  /** Compte de placement voulu. */
  toAccountId: Id;
  /** Positif = à virer de `from` vers `to` ; négatif = l'inverse. */
  amount: Cents;
  /** `todo` : au-dessus du seuil `settings.transferThreshold` ; `watch` : petit écart, à surveiller. */
  status: 'todo' | 'watch';
  /**
   * La date limite d'un virement qu'appelle un paiement à venir (D20, #590) : le jour du premier paiement
   * que le compte `to` ne pourrait pas faire avec ce que la tirelire y tient. Absente des autres écarts.
   */
  before?: ISODate;
  /** La date limite est passée à la date de lecture : le virement est en retard. */
  late?: true;
}

/** Ligne d'un virement par compte : part de l'écart qui concerne une tirelire. */
export interface StandingOrder {
  tirelireId: Id;
  tirelireName: string;
  /** Part permanente (jusqu'à la croisière des besoins de la tirelire). */
  standing: Cents;
  /** Complément exceptionnel ce mois-ci (lissage décidé, écart ancien). */
  exceptional: Cents;
  /** Montant total signé : positif = principal → compte. */
  amount: Cents;
  status: 'todo' | 'watch';
  /**
   * Ce qui est à ramener du compte vers le compte principal, en positif (#590), compris en négatif dans
   * `exceptional` et `amount` ; absent quand rien n'est à ramener. Ce qui reste à virer dans l'autre sens
   * est `amount` plus ce montant (`remainingToTransfer`).
   */
  back?: Cents;
  /** La date limite de ce qui est à virer, ou à ramener, avant un paiement à venir (`PlacementGap`, #590). */
  before?: ISODate;
  late?: true;
}

/**
 * Ce qui a été viré en avance pour une tirelire (glossaire, « Avance » ; D20, #845) : de ce qu'elle a de trop sur ce
 * compte, la part que des virements du compte principal y ont apportée de plus que ce qu'elle avait à y mettre, et
 * que ses dotations n'ont pas encore rattrapée. À surveiller : rien à faire, il restera d'autant moins à virer.
 */
export interface TransferAdvance {
  tirelireId: Id;
  tirelireName: string;
  accountId: Id;
  accountName: string;
  /** Positif. */
  amount: Cents;
}

/**
 * Une charge fixe ou un revenu déclaré sur un compte d'accueil, dans la part des charges de ce compte
 * (D60, #588) : l'équivalent mensuel (D47) de sa part directe (D96), positif pour une charge, négatif
 * pour un revenu, qui la réduit.
 */
export interface AccountChargeLine {
  flowId: Id;
  name: string;
  amount: Cents;
}

/**
 * La part des charges d'un compte d'accueil (D60, #588) : ce que l'ordre permanent y vire pour les
 * charges fixes qui s'y paient, nettes des revenus qui y arrivent. `amount` est la somme des lignes.
 */
export interface AccountCharges {
  amount: Cents;
  lines: AccountChargeLine[];
}

export interface PlanTransfer {
  accountId: Id;
  accountName: string;
  accountKind: Account['kind'];
  /**
   * Le compte est retiré, et au moins un ordre enregistré y va encore (#407, point 6) : le budget n'y
   * demande rien, même si une tirelire y est encore placée, et l'ordre est plus demandé, à tout
   * montant — il continue de virer chez la banque tant que personne n'y a touché (D60).
   */
  accountRetired?: true;
  /**
   * La date de clôture d'un compte clos vers lequel au moins un ordre enregistré va encore (#12) : comme vers
   * un compte retiré, le budget n'y demande rien, et l'ordre est plus demandé, à tout montant.
   */
  accountClosedOn?: ISODate;
  /**
   * Les libellés du virement permanent vers ce compte (D11, D21 ; domaine plan et flux, hypothèse 3) :
   * ceux des ordres enregistrés que le plan compare, chacun une fois, dans l'ordre des ordres — un
   * ordre sans motif de libellé n'en donne aucun ; sans ordre comparé, le libellé tiré du nom actuel
   * du compte (`transferLabel`), celui que le plan propose de recopier chez la banque. Renommer le
   * compte ne change pas le libellé d'un ordre enregistré. Chacun se lit comme sa sélection le lit
   * (`readLabelPattern`) : sans blanc au début ni à la fin, ce qui se montre étant ce qui se copie (#26).
   */
  labels: string[];
  /** Détail par tirelire. */
  orders: StandingOrder[];
  /** Somme des parts permanentes restant à virer cette période. */
  standing: Cents;
  /**
   * Ce que le budget demande comme **ordre permanent** vers ce compte (D60) : la croisière des
   * tirelires qui y sont placées, plus la part des charges du compte (`charges`), indépendante de ce qui a déjà été viré. `standing`, lui, fond à
   * mesure que la période s'exécute — le comparer à l'ordre de la banque ferait crier « ordre
   * inutile » le lendemain du virement.
   */
  permanent: Cents;
  /**
   * De quoi cette somme est faite : une ligne par tirelire placée sur ce compte, avec sa dotation.
   * L'écran l'affiche sous « Détail » — la carte montre une somme, pas quatre lignes.
   */
  breakdown: Array<{ tirelireId: Id; tirelireName: string; cruise: Cents }>;
  /**
   * La part des charges du compte (D60, #588), comprise dans `permanent`, avec le détail qui la fait, et
   * `remaining`, ce qu'il en reste à virer dans la période (D52), compris dans `net` : toute la part
   * dans une période à venir ; dans celle où l'on lit, la part moins ce que les virements du compte
   * principal y ont déjà apporté sans tirelire. `status` : au seuil d'un écart de placement. Absente
   * quand elle est nulle, et pour un compte tiers, dont le règlement couvre les charges (D04).
   */
  charges?: AccountCharges & { remaining: Cents; status: 'todo' | 'watch' };
  /** Somme des compléments exceptionnels. */
  exceptional: Cents;
  /** Compte tiers : règlement de la dette. Positif = principal → tiers, négatif = tiers → principal. */
  settlement: Cents;
  /**
   * Compte d'accueil, de tout genre (D45) : argent du compte qui n'appartient à aucune tirelire. Positif =
   * à rapatrier vers le compte principal, au-delà de l'argent qui attend les charges du compte ou qu'une
   * charge échue et non vue a pris ; négatif = ce qui manque au solde, une fois compté ce qui reste à
   * virer pour les charges (D52, #588, #589). Nul pour un compte tiers (D04), et sans budget (U5). Ce qu'il
   * dit se lit par `surplusReading`.
   */
  surplus: Cents;
  /** Total net à virer ce mois-ci depuis le compte principal (négatif = vers le compte principal). */
  net: Cents;
  /**
   * Les ordres permanents enregistrés vers ce compte (D57, D60, `standingOrderFlows`), comparés à ce
   * que le budget demande — le **fait**, en regard de `permanent` qui est le **calcul** —, dès que
   * le budget a une tirelire, ou que la part des charges du compte n'est pas nulle ; absent sinon, ou
   * sans ordre. `amount` est la somme de leurs
   * équivalents mensuels (D47), `drift` ce que le budget demande moins cette somme. `parts` compare
   * les parts fixes de chaque tirelire à sa ligne du détail (`breakdown`). `flowId` et `since`
   * n'existent que pour un compte qui a exactement un ordre. Un compte dont chaque ordre se lit pour
   * lui-même (`perOrder`) n'en garde ici que la somme : l'état de chacun est dans `perOrder`.
   */
  bankOrder?: BankOrder;
  /**
   * Chaque ordre du compte, lu pour lui-même (D60, #844) : quand ses ordres, au moins deux, sont
   * rangés (`ranged`), ou que le budget ne demande plus rien vers ce compte. Absent sinon : le compte
   * se lit en somme.
   */
  perOrder?: OrderReading[];
  /**
   * Les ordres du compte sont rangés (D60, #844) : au moins deux, aucune tirelire nommée par deux
   * d'entre eux, chacun en nomme au moins une ; un seul peut n'en nommer aucune, s'il porte la part
   * des charges.
   */
  ranged?: true;
  /** Les tirelires à qui le budget demande quelque chose ici et qu'aucun des ordres rangés ne nomme ; `signaled` au-delà du pas d'arrondi (#844). */
  inNoOrder?: Array<{ tirelireId: Id; tirelireName: string; amount: Cents; signaled: boolean }>;
  /** Les tirelires que deux ordres du compte nomment : ils ne sont pas rangés, et ne se comparent pas un par un (#844). */
  inSeveralOrders?: Array<{ tirelireId: Id; tirelireName: string }>;
  /**
   * L'ordre que le plan propose (D60, D21), quand le budget en demande un vers ce compte : le
   * multiple du pas d'arrondi au-dessus de `permanent`, et sa ventilation pour ce montant
   * (`proposedOrderAllocation`) ; pour l'évolution d'un ordre qui n'est pas mensuel, au montant de son
   * occurrence (D47, #844). Rien ne s'écrit sans validation (I10).
   */
  proposal?: { amount: Cents; allocation: AllocationLine[] };
  /**
   * Les occurrences des ordres enregistrés vers ce compte dans la période, chacune lue sur son flux
   * et nommée par lui (D12, #183, #393) : pointée, attendue dans sa fenêtre, ou attendue non reçue.
   * Toutes, quel que soit le nombre d'ordres : seul l'enregistrement depuis le plan est réservé au
   * compte qui en a exactement un. Absentes sans suivi des opérations (U1) : rien ne s'y pointe, le
   * plan n'y suppose ni réception ni manquement.
   */
  occurrences?: Array<FlowOccurrence & { flowId: Id; flowName: string }>;
}

/**
 * Un ordre d'un compte qui en a plusieurs, lu pour lui-même (D60, #844) : ce que le budget lui
 * demande, par mois — les tirelires qu'il nomme, et la part des charges du compte s'il la porte —,
 * l'ordre comparé à cette demande, et son évolution proposée.
 */
export interface OrderReading {
  flowId: Id;
  flowName: string;
  permanent: Cents;
  breakdown: PlanTransfer['breakdown'];
  charges?: AccountCharges;
  bankOrder: BankOrder;
  proposal?: { amount: Cents; allocation: AllocationLine[] };
}

/** Les ordres permanents enregistrés vers un compte, comparés à ce que le budget demande (D60, I10). */
export interface BankOrder {
  /** Les flux des ordres, dans l'ordre de leur identifiant. */
  flowIds: Id[];
  /** L'ordre, quand le compte en a exactement un. */
  flowId?: Id;
  /** Son ancrage, quand le compte a exactement un ordre. */
  since?: ISODate;
  /** La somme des équivalents mensuels des ordres (D47), au centime, en positif. */
  amount: Cents;
  /** Ce que le budget demande moins `amount`. */
  drift: Cents;
  /** L'écart du montant se signale (point 6 de #393). */
  signaled: boolean;
  /**
   * Par tirelire vivante qui a au moins une part fixe dans ces ordres : leur somme mensuelle, ce que le
   * budget lui demande ici, l'écart. Par tirelire retirée qui a une part dans ces ordres, quel que soit
   * son genre — fixe, en pourcentage ou variable : ce que ses parts virent par mois, rien de demandé,
   * signalée à tout montant (`retired`, #407, point 5).
   */
  parts: Array<{ tirelireId: Id; tirelireName: string; amount: Cents; requested: Cents; drift: Cents; signaled: boolean; retired?: true; /** Ce que le budget lui demande par occurrence, pour un ordre seul qui n'est pas mensuel. */ requestedPerOccurrence?: Cents }>;
  /** Pour un ordre seul qui n'est pas mensuel (D47, #844) : le montant de son occurrence, et ce que le budget y demande. */
  occurrence?: { amount: Cents; requested: Cents };
  /**
   * L'ordre est gardé tel quel (#205) : son écart se signale encore (`signaled`, `parts`), mais à
   * surveiller, sans avertissement ni proposition, tant que le choix tient (`keptOrderHolds`).
   */
  kept?: boolean;
}

/** Les codes des avertissements du plan : un genre chacun, qui ne change pas (#463, point 3). */
export const PLAN_WARNING_CODES = [
  'negativeMargin',
  'belowCushion',
  'unfunded',
  'reduced',
  'settlementBlocked',
  'noIncome',
  'principalOverdrawn',
  'payoutShort',
  'bankOrderDrift',
  'bankOrderPartDrift',
  'tirelireInNoOrder',
  'closedAccountPlacement',
  'closedAccountFlow',
  'closedAccountBalance',
] as const;

export interface PlanWarning {
  code: (typeof PLAN_WARNING_CODES)[number];
  message: string;
  tirelireId?: Id;
  needId?: Id;
  accountId?: Id;
  flowId?: Id;
  /** Les comptes clos que désigne la ligne du budget que nomment `closedAccountPlacement` et `closedAccountFlow` (#12). */
  closedAccounts?: ClosedAccountRef[];
  /** Ce qu'il reste sur un compte clos (`closedAccountBalance`, #12) ; il se lit au Bilan. */
  remainder?: ClosedAccountRemainder;
  /**
   * Le montant que l'avertissement dit sans qu'une autre partie du plan le porte (#463, point 11) :
   * pour `negativeMargin`, ce qui manque aux revenus, charges fixes déduites, pour couvrir les
   * dotations demandées ; pour `settlementBlocked`, le règlement bloqué, signé comme `settlement` ;
   * pour `tirelireInNoOrder`, ce que le budget demande à la tirelire sur ce compte (#844).
   * Les autres avertissements se lisent sur les lignes, les totaux et les virements du plan.
   */
  amount?: Cents;
}

export interface Plan {
  period: Period;
  asOf: ISODate;
  /** Date jusqu'à laquelle les soldes bancaires sont connus (D52). */
  today: ISODate;
  /**
   * Vrai quand la période affichée commence après `today` : une période à venir (D52, #183). Le plan
   * y dit ce que chaque tirelire demande et ce qu'il faut virer pour elle, calculé sur le seul solde
   * des tirelires, et montre le solde prévu des comptes et des tirelires (`forecast`, D88) : rien n'y
   * est supposé. Le nom reste, parce que des instantanés du plan (#197, #209) le fixent.
   */
  simulated: boolean;
  /** Vrai quand la période regardée est finie à la date de lecture : ses ordres ne s'y divisent ni ne s'y regroupent (#25). */
  past?: true;
  incomes: PlanFlowLine[];
  fixedCharges: PlanFlowLine[];
  lines: PlanLine[];
  /**
   * Écarts de placement, y compris entre deux comptes hors principal. Dans la période où l'on lit,
   * aucun ne touche un compte au solde inconnu (#535, point 4). Une avance n'en est pas un (`advances`).
   */
  gaps: PlacementGap[];
  /**
   * Ce qui a été viré en avance (#845), et ne compte ni dans `gaps`, ni dans `transfers`, ni donc dans le total net à
   * sortir ; absent quand rien ne l'a été, et d'une période à venir.
   */
  advances?: TransferAdvance[];
  /**
   * Les comptes vivants au solde inconnu (#535, `unknownBalanceAccounts`), dans l'ordre du grand
   * livre ; absent quand chaque compte a un solde connu. Sur eux, rien ne se tire du réel : ni
   * complément exceptionnel, ni non affecté à rapatrier, ni écart entre deux comptes, ni manque ; le
   * total net à sortir du compte principal les laisse de côté (`principalNetOutLeftAside`).
   */
  unknownBalances?: Id[];
  transfers: PlanTransfer[];
  totals: {
    incomes: Cents;
    fixedCharges: Cents;
    /** Somme des dotations de la période, lissages décidés compris. */
    requested: Cents;
    /** Part des dotations couverte par revenus − charges fixes (lecture D06). */
    funded: Cents;
    /** revenus − charges fixes − financé. */
    margin: Cents;
    cushion: Cents;
    /** Non affecté du compte principal à la date de calcul, dotations comprises. */
    principalUnallocated: Cents;
  };
  warnings: PlanWarning[];
  /**
   * Pour une période à venir : le solde prévu de chaque compte réel et de chaque tirelire à la fin
   * de la période, avec les opérations qui le font et le manque au point le plus bas (D52, D88).
   * Absent de la période où l'on lit, qui se lit sur le réel.
   */
  forecast?: Forecast;
}

const KIND_ORDER: Record<NeedKind, number> = { payout: -1, dueDate: 0, buffer: 1, recurring: 2, goal: 3 };

/**
 * Calcule le plan de la période contenant `asOf`, avec les positions à `asOf`.
 *
 * `today` est la date jusqu'à laquelle les soldes bancaires sont connus (D52) ; par défaut `asOf`,
 * c'est-à-dire « tout est connu jusqu'à la date de calcul ». Jusqu'à la période qui la contient, les
 * virements se lisent sur les positions réelles. Au-delà, ce qu'il faut virer vers un compte est ce
 * que les tirelires placées là demandent pour la période (`periodDemand`), et la part des charges du compte (#183, #588) ;
 * le solde prévu des comptes et des tirelires s'y ajoute (`forecast`, D52, D88).
 */
export function computePlan(ledger: Ledger, asOf: ISODate, today: ISODate = asOf): Plan {
  return planDe(ledger, asOf, today);
}

/** Un même plan ne se calcule qu'une fois (#878) : ceux qui le lisent le partagent, et ne le modifient pas. */
const planDe = gardeParEtat(calculerPlan);

function calculerPlan(ledger: Ledger, asOf: ISODate, today: ISODate): Plan {
  const startDay = ledger.settings.periodStartDay;
  const period = budgetPeriodContaining(asOf, startDay);
  const upcoming = period.start > today;
  /*
   * Une période à venir se calcule sur le grand livre prévu (D88, #296, point 10) : ce que chaque
   * tirelire demande et ce que son solde prévu reçoit sont un seul calcul, prélèvements prévus de ses
   * échéances compris. La période où l'on lit se calcule sur le réel. Ce qui se lit sur le réel
   * (occurrences d'un ordre, non affecté) se lit toujours sur le grand livre reçu.
   */
  const prevu = upcoming ? withPlannedOperations(ledger, today, period.end) : undefined;
  const idx = indexLedger(prevu?.ledger ?? ledger, asOf);
  const warnings: PlanWarning[] = [];
  const principal = idx.principal;
  // Au-delà d'aujourd'hui, aucun relevé ne dit ce que les comptes portent : ce qui se lit sur le
  // réel se lit à la dernière date connue, pas à une date inventée.
  const known = upcoming ? today : asOf;
  /*
   * Les comptes au solde inconnu (#535) : rien de ce qui se lit sur le réel ne s'y propose ni ne
   * s'y compte (D52 amendée) — ni complément exceptionnel, ni non affecté à rapatrier, ni écart
   * entre deux comptes —, ni sur aucun compte quand c'est le solde du compte principal qui est
   * inconnu. Ce que le budget demande (l'ordre permanent, D60) ne change pas.
   */
  const inconnus = unknownBalanceAccounts(ledger).map((a) => a.id);
  const soldeInconnu = (id: Id) => inconnus.includes(id);
  const principalInconnu = principal !== undefined && soldeInconnu(principal.id);

  const { incomes, fixedCharges, plannedIncome, lines, smoothing: lissageParTirelire, inReserve, totals } = readPeriodBudget(ledger, idx, period, asOf);
  if (plannedIncome <= 0) warnings.push({ code: 'noIncome', message: 'Aucun revenu prévu sur la période.' });
  const reserves = lines.some((l) => l.kind === 'payout' && l.held < l.cruise) ? readReserves(ledger, today, [period]) : undefined;
  const neLaPortePlus = (tirelireId: Id) => {
    if (reserves?.reserves.get(tirelireId)?.awaiting) return false;
    // Dans la période qui contient la date de lecture, le solde prévu se lit depuis elle (D88).
    const depuis = period.start <= today && today <= period.end ? today : period.start;
    const livre = prevu ? idx : indexLedger(withPlannedOperations(ledger, today, period.end).ledger);
    return tirelirePath(idx.tireliresById.get(tirelireId)!, livre, depuis, period.end).some((x) => x.amount < 0);
  };
  for (const l of lines) {
    if (l.kind === 'payout') {
      /*
       * Le versement verse sa part déclarée, quel que soit le solde de sa tirelire (D29, D48) : sa
       * ligne ne se dit pas « réduite ». Quand la part du solde qui lui revient, au début de la
       * période, est inférieure à cette part, et que son solde prévu est négatif dans la période, la
       * réserve ne la porte plus, et le plan le dit ; sauf d'une réserve en attente, qui avance l'argent
       * qu'elle attend (D96, #665, points 4 et 9).
       */
      l.status = 'ok';
      if (l.held < l.cruise && neLaPortePlus(l.tirelireId))
        warnings.push({
          code: 'payoutShort',
          message: `La réserve de « ${l.name} » ne porte plus sa part déclarée.`,
          tirelireId: l.tirelireId,
          needId: l.needId!,
        });
      continue;
    }
    // « Réduit » et « non financé » lisent le financement par les revenus (D06), avant tout autre
    // statut. « Rattrapage » ne vient que de la part d'un lissage décidé (D88). Aucun statut ne lit le
    // solde (D96, #474) : une cible déjà réunie ou un déficit se lisent sur le « retenu », et le Bilan
    // en fait une proposition.
    if (l.requested > 0 && l.funded === 0) l.status = 'unfunded';
    else if (l.funded < l.requested) l.status = 'reduced';
    else if (l.smoothing !== 0) l.status = 'catchUp';
    else l.status = 'ok';
    if (l.status === 'unfunded')
      warnings.push({ code: 'unfunded', message: `« ${l.name} » n'est pas couverte par les revenus sur cette période.`, tirelireId: l.tirelireId, ...(l.needId ? { needId: l.needId } : {}) });
    else if (l.status === 'reduced')
      warnings.push({ code: 'reduced', message: `« ${l.name} » n'est couverte qu'en partie par les revenus.`, tirelireId: l.tirelireId, ...(l.needId ? { needId: l.needId } : {}) });
  }

  const { incomes: totalIncomes, fixedCharges: totalFixed, requested: totalRequested, funded: totalFunded, margin } = totals;
  const cushion = ledger.settings.principalCushion;
  const manqueAuxRevenus = totalRequested - (totalIncomes - totalFixed);
  if (manqueAuxRevenus > 0)
    warnings.push({
      code: 'negativeMargin',
      message: 'Les revenus ne couvrent pas toutes les mises de côté ; des lignes sont signalées selon leur priorité.',
      amount: manqueAuxRevenus,
    });
  else if (margin < cushion)
    warnings.push({ code: 'belowCushion', message: 'Le reste disponible est sous le minimum à garder que vous avez fixé.' });

  // Écarts de placement (D20), tous comptes. Avec un compte tiers, ceux des seules tirelires placées là : des autres,
  // le règlement couvre tout (D04, #701). C'est le partage de `settlementBalance` : ce qui est dans l'un n'est pas dans l'autre.
  const threshold = ledger.settings.transferThreshold ?? 0;
  const gaps: PlacementGap[] = [];
  // Un paiement à venir se lit comme fait (#590) : dans la période où l'on lit, et elle seule.
  const paiements = !upcoming && today <= period.end ? readUpcomingPayments(ledger, period, known, today) : undefined;
  const ordresAVenir = new Map<Id, Map<Id, Cents>>();
  for (const e of idx.tireliresById.values()) {
    const avecPaiements = paiements && gapsWithPayments(e, paiements, idx, threshold);
    if (avecPaiements) {
      gaps.push(...avecPaiements.gaps);
      ordresAVenir.set(e.id, avecPaiements.orders);
      continue;
    }
    // Un excédent sur un compte doit rejoindre un compte où il manque (D38) : on apparie les deux.
    const excess = (upcoming ? demandGaps(e, idx, asOf) : placementGaps(e, idx, asOf)).filter(
      (g) => !withoutGap(e, g.accountId, idx),
    );
    gaps.push(...pairGaps(e, excess, threshold));
  }

  // Ce qui serait à ramener au compte principal et a été viré en avance est à surveiller, pas à faire (D20, #845) ;
  // un retour qui a une date limite reste entier.
  const advances: TransferAdvance[] = [];
  if (!upcoming && !principalInconnu)
    for (const [i, g] of [...gaps.entries()].reverse()) {
      if (g.toAccountId !== principal?.id || g.before || soldeInconnu(g.fromAccountId)) continue;
      const amount = Math.min(g.amount, transferAdvance(idx.tireliresById.get(g.tirelireId)!, idx, g.fromAccountId, known));
      if (amount <= 0) continue;
      advances.unshift({ tirelireId: g.tirelireId, tirelireName: g.tirelireName, accountId: g.fromAccountId, accountName: idx.accountsById.get(g.fromAccountId)!.name, amount });
      const rest = g.amount - amount;
      gaps.splice(i, 1, ...(rest > 0 ? [{ ...g, amount: rest, status: rest >= threshold ? ('todo' as const) : ('watch' as const) }] : []));
    }

  // Virements par compte (vue principal ↔ compte), règlements des tiers, surplus des autres comptes d'accueil.
  /*
   * Ce que chaque tirelire demande comme **dotation permanente**, compte par compte (D60). Quatre
   * cas, qu'un simple `needCruise` par tirelire ne verrait pas :
   *
   * - un **objectif atteint** y reste : sa dotation est déclarée (D29), et ce que le réel en dit
   *   devient une proposition (D96) ;
   * - une **échéance déjà provisionnée** continue de compter : elle sera dépensée, et l'épargne
   *   reprend juste après — on ne suspend pas un ordre permanent pour un mois ;
   * - un **besoin versant** (D48) rend de l'argent au lieu d'en réclamer ;
   * - une tirelire **placée sur deux comptes** partage sa dotation entre eux (D37) au lieu de la
   *   demander deux fois.
   *
   * Le partage se lit comme une **différence de positions voulues** — celle qu'aurait la tirelire
   * après la dotation, moins celle qu'elle vise avant — et non comme un découpage du seul flux du
   * mois : une part fixe est un plafond de position (D38). Une précaution plafonnée à 1 000 € sur
   * un livret et déjà à 3 200 € n'en réclame plus rien, sans quoi le plan demanderait d'en rapatrier
   * l'excédent tout en réglant un ordre permanent qui l'y renvoie. Une tirelire en déficit y part de zéro : son
   * manque ne fait pas taire l'ordre (#586).
   *
   * Un lissage décidé n'en fait pas partie : il est exceptionnel, un ordre permanent ne s'y règle pas
   * (D60) ; le virement de la période le porte en complément exceptionnel.
   */
  const wantedByAccount = new Map<Id, PlanTransfer['breakdown']>();
  for (const e of idx.tireliresById.values()) {
    const siennes = lines.filter((l) => l.tirelireId === e.id);
    const dotation = siennes.filter((l) => l.kind !== 'payout').reduce((s, l) => s + l.cruise, 0);
    if (dotation <= 0) continue;
    const source = principal?.id ?? '';
    const solde = siennes[0]?.balance ?? 0;
    for (const [accountId, part] of placementShares(e, solde, dotation, source, idx)) {
      if (part <= 0 || accountId === source) continue;
      wantedByAccount.set(accountId, [...(wantedByAccount.get(accountId) ?? []), { tirelireId: e.id, tirelireName: e.name, cruise: part }]);
    }
  }

  // Sans aucune tirelire (U5), le budget ne parle que des comptes qui ont une part des charges : ailleurs, aucun ordre ne se compare (D60).
  const aDesTirelires = alive(ledger.tirelires).length > 0;
  // Un import seul ne fait naître aucun virement (U5, #589) : il faut une tirelire, un revenu ou une charge fixe déclarés.
  const aUnBudget = budgetDeclared(ledger);
  const transfers: PlanTransfer[] = [];
  /*
   * Ce que le budget demande vient d'être calculé ; ce que la banque exécute, lui, ne se devine
   * pas (D60). Les deux se comparent ici, dès que le budget parle du compte, et l'écart se dit
   * au-delà du pas d'arrondi, dans un sens comme dans l'autre — c'est le seul endroit du plan qui
   * demande un geste hors de l'application. Rien ne s'y réécrit (I10).
   */
  const pas = ledger.settings.orderRounding;
  const lireOrdres = (a: Account, ordres: PlannedFlow[], demande: OrderRequest, ferme?: 'retired' | 'clos') => {
    const { permanent } = demande;
    const bankOrder = (aDesTirelires || permanent > 0) && ordres.length > 0 ? compareOrders(ordres, demande, ledger, pas) : undefined;
    const rangement = bankOrder && ordres.length > 1 ? orderArrangement(ordres, demande, ledger) : undefined;
    // Chaque ordre pour lui-même (#844) : des ordres rangés, ou un compte où le budget ne demande plus rien.
    const perOrder = rangement && (rangement.ranged || permanent === 0) ? ordres.map((f) => readOrder(f, rangement.requestOf(f), lines, ledger, pas)) : undefined;
    // Un ordre gardé tel quel reste lisible, à surveiller : il ne compte plus parmi les avertissements (#205, D20).
    if (bankOrder && ordres.length === 1 && keptOrderHolds(ordres[0]!, bankOrder, permanent, pas)) bankOrder.kept = true;
    const versUnCompteFerme = `un compte ${ferme === 'clos' ? `clos le ${longDate(a.activeTo!)}` : 'retiré'}, `;
    if (perOrder) {
      bankOrder!.signaled = perOrder.some((o) => o.bankOrder.signaled);
      for (const o of perOrder) if (!o.bankOrder.kept && ecartSignale(o.bankOrder)) warnings.push({ code: 'bankOrderDrift', message: orderDriftMessage(o, a.name, ferme ? versUnCompteFerme : ''), accountId: a.id, flowId: o.flowId });
    } else {
      if (bankOrder?.signaled && !bankOrder.kept)
        warnings.push({
          code: 'bankOrderDrift',
          message: ferme
            ? `L'ordre permanent de ${formatCents(bankOrder.amount)} vers « ${a.name} », ${versUnCompteFerme}n'est plus demandé par le budget : à supprimer chez votre banque, puis ici.`
            : permanent === 0
              ? `L'ordre permanent de ${formatCents(bankOrder.amount)} vers « ${a.name} » n'est plus demandé par le budget : à supprimer chez votre banque, puis ici.`
              : `L'ordre permanent vers « ${a.name} » est enregistré à ${recordedAndRequested(bankOrder, permanent)} : à modifier chez votre banque, puis à confirmer ici.`,
          accountId: a.id,
        });
      for (const part of bankOrder?.kept ? [] : (bankOrder?.parts ?? []))
        if (part.signaled)
          warnings.push({
            code: 'bankOrderPartDrift',
            message: part.retired
              ? `La part de « ${part.tirelireName} » dans l'ordre permanent vers « ${a.name} » vire ${formatCents(part.amount)} par période, mais cette tirelire est retirée : le budget ne lui demande plus rien. L'ordre est à modifier chez votre banque, puis à confirmer ici.`
              : `La part de « ${part.tirelireName} » dans l'ordre permanent vers « ${a.name} » est enregistrée à ${formatCents(part.amount)}, le budget lui en demande ${formatCents(part.requested)} : l'ordre est à modifier chez votre banque, puis à confirmer ici.`,
            accountId: a.id,
            tirelireId: part.tirelireId,
          });
    }
    for (const t of rangement?.inNoOrder ?? [])
      if (t.signaled) warnings.push({ code: 'tirelireInNoOrder', message: `« ${t.tirelireName} » : ${formatCents(t.amount)} par période vers « ${a.name} », dans aucun ordre permanent.`, accountId: a.id, tirelireId: t.tirelireId, amount: t.amount });
    const suivis = ordres.filter((f) => tracksOperations(ledger, f.accountId));
    const occurrences = suivis.length
      ? suivis
          .flatMap((f) => withOutsideWindow(ledger, f, flowOccurrences(ledger, f, period.start, period.end, today), today).map((o) => ({ ...o, flowId: f.id, flowName: f.name })))
          .sort((x, y) => x.date.localeCompare(y.date) || x.flowName.localeCompare(y.flowName, 'fr') || x.flowId.localeCompare(y.flowId))
      : undefined;
    const parOrdre = {
      ...(perOrder ? { perOrder } : {}),
      ...(rangement?.ranged ? { ranged: true as const } : {}),
      ...(rangement?.inNoOrder.length ? { inNoOrder: rangement.inNoOrder } : {}),
      ...(rangement?.inSeveralOrders.length ? { inSeveralOrders: rangement.inSeveralOrders } : {}),
    };
    return { bankOrder, parOrdre, occurrences, labels: [...new Set(ordres.flatMap((f) => { const motif = readLabelPattern(f.labelPattern); return motif ? [motif] : []; }))] };
  };
  for (const a of idx.accountsById.values()) {
    if ((principal && a.id === principal.id) || idx.closedAccounts.has(a.id)) continue;
    const sansReel = !upcoming && (principalInconnu || soldeInconnu(a.id));
    const orders: StandingOrder[] = [];
    for (const e of idx.tireliresById.values()) {
      const gapsHere = gaps.filter(
        (g) =>
          g.tirelireId === e.id &&
          ((g.toAccountId === a.id && (!principal || g.fromAccountId === principal.id)) || (g.fromAccountId === a.id && (!principal || g.toAccountId === principal.id))),
      );
      // Un ordre enregistré que la lecture des paiements à venir a déjà compté reste à virer (#590, point 2).
      const ordre = ordresAVenir.get(e.id)?.get(a.id) ?? 0;
      if (gapsHere.length === 0 && ordre === 0) continue;
      // Positif = principal → compte.
      const ecart = gapsHere.reduce((s, g) => s + (g.toAccountId === a.id ? g.amount : -g.amount), 0);
      if (ecart === 0 && ordre === 0) continue;
      const aRamener = sansReel ? 0 : Math.max(0, -ecart);
      const aVirer = Math.max(0, ecart) + ordre;
      // Ce qu'un versement donne au budget n'est jamais une part permanente (D48, D60).
      const cruise = (idx.needsByTirelire.get(e.id) ?? []).filter((n) => n.kind !== 'payout' && needActive(n, asOf)).reduce((s, n) => s + needCruise(n), 0);
      // Un lissage décidé est exceptionnel (D60) : dans une période qui ne dote pas la tirelire, où elle s'ouvre, il ne prend pas la place de la croisière (#666).
      const dotee = lines.some((l) => l.tirelireId === e.id && l.kind !== 'payout' && l.cruise > 0);
      const permanentAVirer = dotee ? aVirer : aVirer - Math.max(0, lissageParTirelire.get(e.id) ?? 0);
      const standing = Math.max(0, Math.min(permanentAVirer, cruise));
      // Sur un solde inconnu, seule la part permanente reste à virer : le complément se lirait sur le réel (#535).
      const exceptional = sansReel ? 0 : aVirer - aRamener - standing;
      const amount = standing + exceptional;
      if (amount === 0 && aRamener === 0) continue;
      const limite = gapsHere.find((g) => g.before);
      orders.push({
        tirelireId: e.id,
        tirelireName: e.name,
        standing,
        exceptional,
        amount,
        status: gapsHere.some((g) => g.status === 'todo') || ordre >= Math.max(1, threshold) ? 'todo' : 'watch',
        ...(aRamener > 0 ? { back: aRamener } : {}),
        ...(limite?.before ? { before: limite.before } : {}),
        ...(limite?.late ? { late: limite.late } : {}),
      });
    }
    orders.sort((x, y) => Math.abs(y.amount) - Math.abs(x.amount));
    const standing = orders.reduce((s, o) => s + o.standing, 0);
    const exceptional = orders.reduce((s, o) => s + o.exceptional, 0);
    const { charges: part, waiting } = principal && !a.tracksSettlement ? accountCharges(ledger, a.id, period.start, inReserve) : { charges: undefined, waiting: 0 };
    const resteCharges = part ? Math.max(0, part.amount - (upcoming ? 0 : broughtWithoutTirelire(ledger, idx, principal!.id, a.id, period, known))) : 0;
    const charges = part ? { ...part, remaining: resteCharges, status: resteCharges > 0 && resteCharges < threshold ? ('watch' as const) : ('todo' as const) } : undefined;
    let settlement = 0;
    let surplus = 0;
    // Règlements et surplus sont des positions de compte, lues sur le réel : ils appartiennent à la
    // période où l'on lit, pas à une période à venir, qui les redemanderait (#183).
    if (!upcoming && a.tracksSettlement) {
      const owes = settlementBalance(a, ledger, idx, known);
      const thr = a.settlementThreshold ?? 0;
      const dir = a.settlementDirection ?? 'both';
      if (Math.abs(owes) > thr) {
        if (owes > 0 && dir !== 'fromThird') settlement = owes;
        else if (owes < 0 && dir !== 'toThird') settlement = owes;
        else
          warnings.push({
            code: 'settlementBlocked',
            message: `${owes > 0 ? `Le compte principal doit ${formatCents(owes)} à « ${a.name} »` : `« ${a.name} » doit ${formatCents(-owes)} au compte principal`} : ce règlement est bloqué par le sens autorisé.`,
            accountId: a.id,
            amount: owes,
          });
      }
    } else if (!upcoming && !sansReel && aUnBudget) {
      const nonAffecte = unallocated(a, ledger, idx, known) + seenOnlyElsewhere(ledger, idx, a, known);
      // Ni l'argent qui attend les charges du compte ne se rapatrie, ni ce qui reste à virer pour elles ne se demande deux fois (#588).
      surplus = nonAffecte - waiting > 0 ? Math.max(0, nonAffecte - waiting - heldForCharges(ledger, a, period.start, known, inReserve)) : Math.min(0, nonAffecte + resteCharges);
    }
    const breakdown = wantedByAccount.get(a.id) ?? [];
    const permanent = Math.max(0, breakdown.reduce((s, b) => s + b.cruise, 0)) + (part?.amount ?? 0);
    const ordres = principal ? standingOrderFlows(ledger.plannedFlows, principal.id, a.id, asOf) : [];
    const demande: OrderRequest = { permanent, breakdown, ...(part ? { charges: part } : {}) };
    const lu = lireOrdres(a, ordres, demande);
    const proposal = orderProposal(demande, lines, pas, ordres.length === 1 ? ordres[0]!.periodicity : undefined);
    const net = standing + resteCharges + exceptional + settlement - surplus;
    // Ce que le budget demande reste affiché, même quand plus rien ne reste à virer dans la période (#588).
    if (orders.length === 0 && settlement === 0 && surplus === 0 && permanent === 0 && !lu.bankOrder) continue;
    transfers.push({
      accountId: a.id,
      accountName: a.name,
      accountKind: a.kind,
      labels: lu.bankOrder ? lu.labels : [transferLabel(a.name)],
      orders,
      standing,
      permanent,
      breakdown,
      ...(charges ? { charges } : {}),
      exceptional,
      settlement,
      surplus,
      net,
      ...(lu.bankOrder ? { bankOrder: lu.bankOrder } : {}),
      ...lu.parOrdre,
      ...(proposal ? { proposal } : {}),
      ...(lu.occurrences ? { occurrences: lu.occurrences } : {}),
    });
  }
  /*
   * Un compte retiré, ou clos (#12), vers lequel un ordre enregistré est encore en vigueur (#407, point 6) : l'ordre
   * reste ce que l'utilisateur a validé (D60, I10), et le plan le montre comme un ordre plus demandé,
   * sous le nom du compte, marqué comme retiré ou clos. Le budget n'y demande rien, même si une tirelire y est
   * encore placée : aucun ordre ne s'y propose, aucune position de compte ne s'y lit.
   */
  if (principal)
    for (const a of ledger.accounts) {
      const clos = idx.closedAccounts.has(a.id);
      if (!clos && (!a.deletedAt || a.id === principal.id || idx.accountsById.has(a.id))) continue;
      const ordres = standingOrderFlows(ledger.plannedFlows, principal.id, a.id, asOf);
      const lu = lireOrdres(a, ordres, { permanent: 0, breakdown: [] }, clos ? 'clos' : 'retired');
      if (!lu.bankOrder) continue;
      transfers.push({
        accountId: a.id,
        accountName: a.name,
        accountKind: a.kind,
        ...(clos ? { accountClosedOn: a.activeTo! } : { accountRetired: true as const }),
        labels: lu.labels,
        orders: [],
        standing: 0,
        permanent: 0,
        breakdown: [],
        exceptional: 0,
        settlement: 0,
        surplus: 0,
        net: 0,
        bankOrder: lu.bankOrder,
        ...lu.parOrdre,
        ...(lu.occurrences ? { occurrences: lu.occurrences } : {}),
      });
    }
  transfers.sort((x, y) => Math.abs(y.net) - Math.abs(x.net));

  // Ce qui désigne encore un compte clos (#12, D56), sauf un ordre que sa carte dit déjà plus demandé ; puis ce qu'il
  // en reste, qui se lit sur le réel : dans la période qui contient la date de lecture.
  const dits = new Set(transfers.flatMap((t) => (t.accountClosedOn ? (t.bankOrder?.flowIds ?? []) : [])));
  for (const { accounts, ...u } of closedAccountUses(ledger, idx, asOf, dits)) warnings.push({ ...u, accountId: accounts[0]!.accountId, closedAccounts: accounts });
  if (!upcoming && today <= period.end)
    for (const r of closedAccountRemainders(ledger, known)) warnings.push({ code: 'closedAccountBalance', message: r.message, accountId: r.accountId, amount: r.balance, remainder: r });

  const principalUnallocated = principal ? unallocated(principal, ledger, upcoming ? indexLedger(ledger) : idx, known) : 0;
  if (principal && principalUnallocated < 0 && !upcoming && !principalInconnu)
    warnings.push({
      code: 'principalOverdrawn',
      message: 'Les mises de côté dépassent ce que le compte principal contient : ce qui reste hors tirelires est négatif.',
      accountId: principal.id,
    });

  return {
    period,
    asOf,
    today: known,
    simulated: upcoming,
    ...(period.end < today ? { past: true as const } : {}),
    incomes,
    fixedCharges,
    lines,
    // Un écart qui touche un compte au solde inconnu se lirait sur le réel : il ne se propose pas (#535, point 4).
    gaps: upcoming ? gaps : gaps.filter((g) => !soldeInconnu(g.fromAccountId) && !soldeInconnu(g.toAccountId)),
    ...(advances.length ? { advances } : {}),
    ...(inconnus.length ? { unknownBalances: inconnus } : {}),
    transfers,
    totals: {
      incomes: totalIncomes,
      fixedCharges: totalFixed,
      requested: totalRequested,
      funded: totalFunded,
      margin,
      cushion,
      principalUnallocated,
    },
    warnings,
    ...(prevu ? { forecast: computeForecast(ledger, period, today) } : {}),
  };
}

/**
 * La demande d'une période à venir, en écarts de placement (#183) : ce qui doit partir du compte de
 * dotation vers chaque compte où la tirelire est placée (positif sur le compte de dotation, négatif
 * sur le compte qui le reçoit), ou en revenir pour un besoin versant. Aucune position de compte
 * n'y entre.
 */
function demandGaps(e: Tirelire, idx: LedgerIndex, asOf: ISODate): Array<{ accountId: Id; amount: Cents }> {
  const source = dotationAccount(e, idx);
  const out: Array<{ accountId: Id; amount: Cents }> = [];
  let total = 0;
  for (const [accountId, part] of periodDemand(e, idx, asOf)) {
    if (accountId === source) continue;
    out.push({ accountId, amount: -part });
    total += part;
  }
  if (total !== 0) out.push({ accountId: source, amount: total });
  return out;
}

/**
 * Ordre de financement de D06 : les planchers par priorité, puis le demandé par priorité,
 * jusqu'à épuisement de `available`. Écrit `funded` sur chaque ligne ; rend le reste.
 */
export function fundByPriority<T extends { floor: Cents; requested: Cents; funded: Cents }>(lines: T[], available: Cents): Cents {
  for (const l of lines) {
    const give = Math.max(0, Math.min(l.floor, available));
    l.funded = give;
    available -= give;
  }
  for (const l of lines) {
    const want = l.requested - l.funded;
    const give = Math.max(0, Math.min(want, available));
    l.funded += give;
    available -= give;
  }
  return available;
}

/** Le budget d'une période : ce que ses revenus prévus et ses charges fixes laissent, et ce qu'ils couvrent de chaque dotation. */
export interface PeriodBudget {
  incomes: PlanFlowLine[];
  fixedCharges: PlanFlowLine[];
  /** Les revenus prévus, ce qui en est mis en réserve compris (#585, point 5). */
  plannedIncome: Cents;
  /** Dans l'ordre du Plan, chacune avec ce que les revenus en couvrent (D06) ; son statut n'est pas encore lu. */
  lines: PlanLine[];
  /** Le lissage décidé de chaque tirelire dans la période. */
  smoothing: Map<Id, Cents>;
  inReserve: ReturnType<typeof reserveReader>;
  totals: Pick<Plan['totals'], 'incomes' | 'fixedCharges' | 'requested' | 'funded' | 'margin'>;
}

/**
 * Le budget d'une période, lu à `asOf` : un seul calcul, pour le Plan (`computePlan`) et pour l'arbitrage
 * (`readArbitration`, #460). Ses montants sont déclarés (D29, D96) : aucun ne dépend d'un solde, réel ou
 * prévu, ce que seuls disent `balance` et `held` d'une ligne, d'après le grand livre que porte `idx`.
 */
export function readPeriodBudget(ledger: Ledger, idx: LedgerIndex, period: Period, asOf: ISODate): PeriodBudget {
  const flows = alive(ledger.plannedFlows).filter((f) => isActive(f, period));
  const inReserve = reserveReader(ledger, idx);
  const incomes = flowLines(ledger, flows.filter((f) => f.kind === 'income'), period, inReserve);
  const fixedCharges = flowLines(ledger, flows.filter((f) => f.kind === 'fixedCharge'), period, inReserve);
  const totalIncomes = incomes.reduce((s, l) => s + l.amount, 0);
  const totalFixed = -fixedCharges.reduce((s, l) => s + l.amount, 0);
  // Un revenu mis en réserve reste un revenu prévu (#585, point 5).
  const revenusPrevus = incomes.reduce((s, l) => s + (l.reserve ?? []).reduce((t, p) => t + p.amount, l.amount), 0);

  // Une ligne par besoin, d'après l'instantané de la période (dotations D29).
  const lines: PlanLine[] = [];
  const lissageParTirelire = new Map<Id, Cents>();
  for (const e of idx.tireliresById.values()) {
    const snap = periodSnapshot(e, idx, asOf);
    if (!snap) continue;
    lissageParTirelire.set(e.id, snap.smoothing);
    const needs = idx.needsByTirelire.get(e.id) ?? [];
    const compteVoulu = placementInForce(e, idx)[0]?.accountId;
    const commun = {
      tirelireId: e.id,
      tirelireName: e.name,
      accountId: compteVoulu ?? dotationAccount(e, idx),
      balance: snap.balanceBefore,
      funded: 0,
      virtual: idx.principal !== undefined && compteVoulu === idx.principal.id,
      status: 'ok' as const,
    };
    for (const s of snap.needs) {
      const n = needs.find((x) => x.id === s.needId)!;
      lines.push({
        ...commun,
        needId: n.id,
        name: needName(n, e),
        kind: n.kind,
        priority: n.priority,
        held: s.held,
        cruise: s.cruise,
        catchUp: s.catchUp,
        requested: s.requested,
        floor: s.floor,
        smoothing: s.smoothing,
        ...(s.dueDate ? { dueDate: s.dueDate } : {}),
        ...(s.target !== undefined ? { target: s.target } : {}),
      });
    }
    const propre = snap.ownSmoothing;
    if (propre !== 0) lines.push({ ...commun, name: e.name, held: 0, cruise: 0, catchUp: propre, requested: propre, floor: 0, smoothing: propre });
  }
  // Les lignes propres aux tirelires après tous les besoins (D06, #666).
  const rang = (l: PlanLine) => l.priority ?? 0;
  const genre = (l: PlanLine) => (l.kind ? KIND_ORDER[l.kind] : 0);
  lines.sort(
    (a, b) => Number(!a.needId) - Number(!b.needId) || rang(a) - rang(b) || genre(a) - genre(b) || a.name.localeCompare(b.name, 'fr'),
  );

  /*
   * Les versements (D48) ne se disputent pas les revenus : ils en apportent. Une tirelire de
   * saison verse sa part déclarée, ce qui augmente d'autant ce que les autres besoins peuvent se
   * partager. `fundByPriority` écrête à zéro et ne saurait pas traiter une demande négative. De même
   * une ligne qu'un lissage décidé rend négative : elle rend son montant au budget (#666).
   */
  const rend = (l: PlanLine) => l.kind === 'payout' || (l.smoothing < 0 && l.requested < 0);
  const apporteuses = lines.filter(rend);
  for (const l of apporteuses) l.funded = l.requested;
  const apport = -apporteuses.reduce((s, l) => s + l.requested, 0);
  fundByPriority(
    lines.filter((l) => !rend(l)),
    totalIncomes - totalFixed + apport,
  );
  const totalRequested = lines.reduce((s, l) => s + l.requested, 0);
  const totalFunded = lines.reduce((s, l) => s + l.funded, 0);
  const margin = totalIncomes - totalFixed - totalFunded;
  return {
    incomes,
    fixedCharges,
    plannedIncome: revenusPrevus,
    lines,
    smoothing: lissageParTirelire,
    inReserve,
    totals: { incomes: totalIncomes, fixedCharges: totalFixed, requested: totalRequested, funded: totalFunded, margin },
  };
}

function isActive(f: PlannedFlow, p: Period): boolean {
  if (f.activeFrom && f.activeFrom > p.end) return false;
  if (f.activeTo && f.activeTo < p.start) return false;
  return true;
}

/**
 * La part en réserve d'une occurrence d'un flux (D96, #585) : les lignes comptées de son opération
 * prévue, ventilée comme le solde prévu la ventile (D24, D27, D32, D88), qui visent une tirelire
 * ouverte à sa date. Une tirelire retirée, ou pas encore ouverte, ne reçoit rien : la part est directe.
 */
function reserveReader(ledger: Ledger, idx: Pick<LedgerIndex, 'accountsById' | 'tireliresById'>): (f: PlannedFlow, date: ISODate) => PlanReservePart[] {
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  return (f, date) => {
    const parts = flowAllocation(f, categories);
    if (!parts || !idx.accountsById.has(f.accountId)) return [];
    const op = plannedOperation(f, date);
    return countedLines(op, plannedSubOperations(op, parts)).flatMap((l) => {
      const t = l.tirelireId ? idx.tireliresById.get(l.tirelireId) : undefined;
      return t && date >= t.openingDate ? [{ tirelireId: t.id, tirelireName: t.name, amount: l.amount }] : [];
    });
  };
}

/** Ce qu'une occurrence d'un flux ventile sur les tirelires ouvertes à sa date (D96). */
export function reservePartsReader(ledger: Ledger): (f: PlannedFlow, date: ISODate) => PlanReservePart[] {
  const parId = <T extends { id: Id }>(lignes: T[]) => new Map(lignes.map((x) => [x.id, x]));
  return reserveReader(ledger, { accountsById: parId(alive(ledger.accounts)), tireliresById: parId(alive(ledger.tirelires)) });
}

/** La part directe d'une occurrence d'un flux, signée (D96) : son montant, moins ce qu'elle ventile sur une tirelire ouverte à sa date. */
export function directPartReader(ledger: Ledger): (f: PlannedFlow, date: ISODate) => Cents {
  const inReserve = reservePartsReader(ledger);
  return (f, date) => f.amount - inReserve(f, date).reduce((s, x) => s + x.amount, 0);
}

/**
 * La part des charges du compte `accountId` (D60, #588), lue au premier jour `start` d'une période : la
 * somme des équivalents mensuels (D47) des parts directes (D96) des charges fixes qui y sont déclarées,
 * moins celle de ses revenus ; `charges` absente quand elle est nulle, les revenus ne réduisant que les
 * charges. Un flux y entre s'il est en vigueur ce jour-là, comme un besoin, et s'il est régulier : un
 * flux « une seule fois » (D50) n'y entre pas. Sa part directe est celle de sa prochaine occurrence.
 *
 * `waiting` est l'argent qui attend ces charges sur le compte, et ne se rapatrie pas : pour chacune, la
 * part directe d'une occurrence ou son équivalent mensuel, le plus grand des deux, et douze équivalents
 * mensuels pour un rythme de certains mois.
 */
function accountCharges(ledger: Ledger, accountId: Id, start: ISODate, inReserve: ReturnType<typeof reserveReader>): { charges: AccountCharges | undefined; waiting: Cents } {
  const lines: AccountChargeLine[] = [];
  let waiting = 0;
  for (const f of alive(ledger.plannedFlows)) {
    if (f.accountId !== accountId || (f.kind !== 'income' && f.kind !== 'fixedCharge') || !activeAt(f, start) || isOnce(f)) continue;
    const direct = f.amount - inReserve(f, nextOccurrence(f.periodicity, start)).reduce((s, x) => s + x.amount, 0);
    const mensuel = monthlyEquivalent(direct, f);
    if (mensuel === 0) continue;
    lines.push({ flowId: f.id, name: f.name, amount: direct < 0 ? mensuel : -mensuel });
    if (f.kind === 'fixedCharge') waiting += f.periodicity.months ? 12 * mensuel : Math.max(Math.abs(direct), mensuel);
  }
  lines.sort((x, y) => y.amount - x.amount || x.name.localeCompare(y.name, 'fr') || x.flowId.localeCompare(y.flowId));
  const amount = lines.reduce((s, l) => s + l.amount, 0);
  return { charges: amount > 0 ? { amount, lines } : undefined, waiting };
}

/**
 * Ce que le non affecté du compte `a` garde encore pour ses charges fixes, au-delà de ce qu'en compte
 * `accountCharges` (D52, #589), en parts directes (D96) :
 * - chaque occurrence passée que le solde prévu compte à `known` (D88, `flowOccurrencesThatCount`) : la
 *   charge est échue, et l'application ne l'a pas vue payer ;
 * - la première occurrence, encore à venir, d'une charge que la part des charges ne compte pas : elle n'a
 *   pas commencé au premier jour `start` de la période, ou n'arrive qu'une fois (D50).
 */
function heldForCharges(ledger: Ledger, a: Account, start: ISODate, known: ISODate, inReserve: ReturnType<typeof reserveReader>): Cents {
  const tracked = tracksOperations(ledger, a.id);
  const proposals = occurrenceProposals(ledger);
  let held = 0;
  for (const f of alive(ledger.plannedFlows)) {
    if (f.accountId !== a.id || f.kind !== 'fixedCharge') continue;
    const count = (from: ISODate, to: ISODate) => {
      for (const { date } of flowOccurrencesThatCount(ledger, f, from, to, known, tracked, proposals).counted)
        held += Math.max(0, inReserve(f, date).reduce((s, x) => s + x.amount, 0) - f.amount);
    };
    count(accountBalanceStart(a), known);
    const premiere = nextOccurrence(f.periodicity, f.activeFrom ?? f.periodicity.anchorDate);
    if (premiere > known && (!activeAt(f, start) || isOnce(f))) count(premiere, premiere);
  }
  return held;
}

/**
 * Ce que les virements que montre le relevé d'un autre compte font au compte `a`, quand son propre relevé
 * est en retard (D52, #589) : ceux datés après ce qu'il couvre (`knownUntil`), sans opération de ce
 * côté-ci, comptent comme arrivés, ou comme partis. Le solde du compte, lui, ne change pas (#533). Un
 * compte sans opération importée les compte déjà dans son solde (`transferEffectOn`).
 */
function seenOnlyElsewhere(ledger: Ledger, idx: LedgerIndex, a: Account, known: ISODate): Cents {
  const couvert = knownUntil(ledger, a.id, known);
  if (couvert === undefined) return 0;
  const operations = [...idx.operationsById.values()];
  // L'autre côté peut être là sans être apparié : du montant opposé, à quelques jours près.
  const icis = operations.filter((o) => o.accountId === a.id && !o.transferOperationId);
  let effet = 0;
  for (const o of operations) {
    if (o.origin !== 'imported' || o.accountId === a.id || o.transferAccountId !== a.id || o.transferOperationId) continue;
    if (o.date <= couvert || o.date > known || o.date < accountBalanceStart(a)) continue;
    const i = icis.findIndex((x) => x.amount === -o.amount && (!x.transferAccountId || x.transferAccountId === o.accountId) && Math.abs(diffDays(x.date, o.date)) <= JOURS_ENTRE_COTES);
    if (i >= 0) icis.splice(i, 1);
    else effet -= o.amount;
  }
  return effet;
}

/** L'écart, en jours, au-delà duquel deux opérations du même montant ne sont plus les deux côtés d'un virement non apparié (#588). */
const JOURS_ENTRE_COTES = 5;

/**
 * Ce que les virements du compte principal vers `accountId` ont déjà apporté sans tirelire dans la
 * période (D52, #588), jusqu'à `known`. Un virement compte dans la période de l'occurrence qu'il
 * rapproche, sinon dans celle de sa date. Importé des deux côtés, il compte une seule fois : ses deux
 * côtés sont appariés, ou, s'ils ne le sont pas, du même montant à quelques jours d'écart ; la part d'une
 * tirelire est alors celle que porte l'un ou l'autre.
 */
function broughtWithoutTirelire(ledger: Ledger, idx: LedgerIndex, principalId: Id, accountId: Id, period: Period, known: ISODate): Cents {
  const vivantes = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const dates = occurrenceDatesById(ledger);
  const operations = [...idx.operationsById.values()];
  const departs = operations.filter((o) => o.accountId === principalId && o.transferAccountId === accountId && o.amount < 0);
  const arrivees = operations.filter((o) => o.accountId === accountId && o.transferAccountId === principalId && o.amount > 0);
  const cotes = new Map(departs.map((d) => [d.id, [d]]));
  const seules = arrivees.filter((a) => {
    const depart = departs.find((d) => d.transferOperationId === a.id || a.transferOperationId === d.id);
    if (depart) cotes.get(depart.id)!.push(a);
    return !depart;
  });
  const virements = [...cotes.values()];
  for (const a of seules) {
    const memes = virements.filter((v) => v.length === 1 && v[0]!.accountId === principalId && v[0]!.amount === -a.amount && Math.abs(diffDays(v[0]!.date, a.date)) <= JOURS_ENTRE_COTES);
    const proche = memes.sort((x, y) => Math.abs(diffDays(x[0]!.date, a.date)) - Math.abs(diffDays(y[0]!.date, a.date)))[0];
    if (proche) proche.push(a);
    else virements.push([a]);
  }
  let apporte = 0;
  for (const v of virements) {
    if (v.every((o) => o.date > known)) continue;
    const date = v.map((o) => realizedOccurrence(o, vivantes, dates)?.date).find((d) => d) ?? v[0]!.date;
    if (date < period.start || date > period.end) continue;
    const parTirelire = new Map<Id, Cents>();
    for (const o of v) {
      const deCeCote = new Map<Id, Cents>();
      for (const l of idx.linesByOperation.get(o.id) ?? [])
        if (l.tirelireId && idx.tireliresById.has(l.tirelireId)) deCeCote.set(l.tirelireId, (deCeCote.get(l.tirelireId) ?? 0) + Math.sign(o.amount) * l.amount);
      for (const [id, montant] of deCeCote) if (!parTirelire.has(id)) parTirelire.set(id, montant);
    }
    apporte += Math.abs(v[0]!.amount) - [...parTirelire.values()].reduce((s, x) => s + x, 0);
  }
  return apporte;
}

function flowLines(ledger: Ledger, flows: PlannedFlow[], p: Period, inReserve: ReturnType<typeof reserveReader>): PlanFlowLine[] {
  const out: PlanFlowLine[] = [];
  for (const f of flows) {
    // Un revenu saisonnier a une part par mois de saison qui compte, à son dernier jour (#626).
    const saison = seasonalIncome(ledger, f);
    const dates = saison
      ? seasonShareDates(saison, p.start, p.end)
      : occurrencesBetween(f.periodicity, p.start, p.end).filter((d) => (!f.activeFrom || d >= f.activeFrom) && (!f.activeTo || d <= f.activeTo));
    if (dates.length === 0) continue;
    // Occurrence par occurrence : une tirelire peut s'ouvrir entre deux.
    const byTirelire = new Map<Id, PlanReservePart>();
    for (const part of dates.flatMap((d) => inReserve(f, d))) {
      const sum = byTirelire.get(part.tirelireId);
      if (sum) sum.amount += part.amount;
      else byTirelire.set(part.tirelireId, { ...part });
    }
    const reserve = [...byTirelire.values()].filter((x) => x.amount !== 0);
    const amount = reserve.reduce((s, x) => s - x.amount, f.amount * dates.length);
    out.push({ flowId: f.id, name: f.name, accountId: f.accountId, dates, amount, variable: !!f.variable, ...(reserve.length ? { reserve } : {}) });
  }
  // Du plus gros flux au plus petit, part en réserve comprise.
  const whole = (l: PlanFlowLine) => Math.abs((l.reserve ?? []).reduce((s, x) => s + x.amount, l.amount));
  return out.sort((a, b) => whole(b) - whole(a));
}

/**
 * Le montant d'ordre permanent proposé pour couvrir `cents` : le multiple de `step` au-dessus
 * (`settings.orderRounding`, une dizaine d'euros par défaut). Un pas nul rend le montant tel quel.
 */
export function roundOrderUp(cents: Cents, step: Cents): Cents {
  if (step <= 0) return cents;
  return Math.ceil(cents / step) * step;
}

/**
 * Ancrage du flux de l'ordre permanent. Un ordre déjà enregistré garde le sien : corriger son
 * montant ne dit pas qu'il commence aujourd'hui, et le déplacer ferait perdre la reconnaissance
 * des virements déjà passés. Un ordre nouveau s'ancre sur la période en cours, jamais sur celle
 * qu'on regarde — le Plan se feuillette, et un ordre enregistré en lisant décembre vire dès ce
 * mois-ci. À l'enregistrement, il passe à la période suivante quand le relevé ne montre pas le
 * virement de celle-ci (#28, `proposedOrder` et `recordProposedOrder` de `ecran-plan.ts`).
 */
function standingAnchor(plan: Plan): ISODate {
  let anchor = plan.period.start;
  while (anchor > plan.today) anchor = addMonths(anchor, -1);
  return anchor;
}

/**
 * Un ordre dont le premier virement tombe dans un mois sans son jour — le 30 juin, pour le 31 — ne peut pas s'y
 * ancrer sans perdre ce jour : le début de sa validité dit alors ce que dit l'ancrage des autres (#25), et il se lit
 * au plan comme eux dès qu'il est enregistré. Un flux qui en suit un autre, clos la veille (D51), n'en est pas un.
 */
function startsAtMonthEnd(f: PlannedFlow, flows: PlannedFlow[]): boolean {
  const { periodicity: p, activeFrom } = f;
  if (!activeFrom || (p.unit !== 'month' && p.unit !== 'year')) return false;
  if (parseDate(p.anchorDate).d <= parseDate(activeFrom).d || nextOccurrence(p, activeFrom) !== activeFrom) return false;
  const veille = addDays(activeFrom, -1);
  return !alive(flows).some((x) => x.activeTo === veille && x.accountId === f.accountId && x.counterpartAccountId === f.counterpartAccountId);
}

/**
 * Les ordres permanents vers un compte (D57, D60) : les flux de virement vivants dont l'argent va du
 * compte principal vers ce compte — décrits sur le principal, de montant négatif, avec ce compte pour
 * contrepartie, ou décrits sur ce compte, de montant positif, avec le principal pour contrepartie —,
 * quelle que soit la façon dont ils ont été créés, et dont la validité couvre `date`, la date à
 * laquelle le plan lit sa période (D52), ou n'en dit que le premier virement (`startsAtMonthEnd`). Triés par
 * identifiant.
 */
export function standingOrderFlows(flows: PlannedFlow[], principalId: Id, accountId: Id, date: ISODate): PlannedFlow[] {
  return alive(flows)
    .filter((f) => (activeAt(f, date) || (validityState(f, date) === 'upcoming' && startsAtMonthEnd(f, flows))) && standingOrderTarget(f, principalId) === accountId)
    .sort((x, y) => x.id.localeCompare(y.id));
}

/**
 * L'équivalent mensuel d'un montant d'un flux (D47) : divisé par l'équivalent en mois de son rythme, au
 * centime, en positif ; pour un rythme de `n` mois sur douze, le montant × n ÷ 12 (#513).
 */
export function monthlyEquivalent(amount: Cents, f: Pick<PlannedFlow, 'periodicity'>): Cents {
  const { months } = f.periodicity;
  if (months) return Math.round((Math.abs(amount) * months.length) / 12);
  return Math.round(Math.abs(amount) / monthsOf(f.periodicity));
}

/**
 * L'écart se signale-t-il ? Au-delà du pas d'arrondi des ordres, dans un sens comme dans l'autre ;
 * un écart égal au pas ne se signale pas, un pas nul fait signaler tout écart non nul (D60, #204).
 */
function driftSignaled(drift: Cents, step: Cents): boolean {
  return Math.abs(drift) > Math.max(0, step);
}

/** L'écart de l'ordre — montant ou part fixe — se signale-t-il ? */
function ecartSignale(b: BankOrder): boolean {
  return b.signaled || b.parts.some((p) => p.signaled);
}

/**
 * Le choix de garder l'ordre `flow` tel quel tient-il encore (#205, points 6 et 7) ? Il faut un choix,
 * un écart qui se signale, et que ce que le budget demande n'ait pas bougé de plus du pas d'arrondi
 * depuis le geste, ni pour le montant ni pour une part fixe ; pour un ordre que le budget ne
 * demandait plus, qu'il n'en demande toujours aucun.
 */
export function keptOrderHolds(flow: PlannedFlow, bankOrder: BankOrder, permanent: Cents, step: Cents): boolean {
  const k = flow.kept;
  if (!k || !ecartSignale(bankOrder)) return false;
  if (k.amount === 0 || permanent === 0) return k.amount === 0 && permanent === 0;
  if (driftSignaled(permanent - k.amount, step)) return false;
  return bankOrder.parts.every((p) => !driftSignaled(p.requested - (k.parts?.find((x) => x.tirelireId === p.tirelireId)?.amount ?? 0), step));
}

/**
 * L'ordre du compte de `transfer` gardé tel quel (#205, point 1) : montant et ventilation inchangés
 * (I10), avec ce que le budget demande aujourd'hui. `undefined` si le compte n'a pas exactement cet
 * ordre, ou que son écart ne se signale pas.
 */
export function keepStandingOrder(transfer: PlanTransfer, flow: PlannedFlow): PlannedFlow | undefined {
  const b = transfer.bankOrder;
  if (!b || b.flowId !== flow.id || !ecartSignale(b)) return undefined;
  const parts = b.parts.map((p) => ({ tirelireId: p.tirelireId, amount: p.requested }));
  return { ...flow, kept: { amount: transfer.permanent, ...(b.parts.length ? { parts } : {}) } };
}

/** L'ordre rendu à sa proposition (#205, point 5) : rien d'autre ne change. */
export function resumeStandingOrderProposal(flow: PlannedFlow): PlannedFlow {
  const next = { ...flow };
  delete next.kept;
  return next;
}

/**
 * Les ordres dont le choix de les garder tel quel a cessé, lus au plan de `asOf` (#205, points 6
 * et 7) : rendus sans le choix, à enregistrer, pour qu'un écart qui reviendrait se propose de nouveau.
 */
export function lapsedKeptOrders(ledger: Ledger, asOf: ISODate): PlannedFlow[] {
  const gardes = alive(ledger.plannedFlows).filter((f) => f.kept);
  if (!gardes.length) return [];
  const plan = computePlan(ledger, asOf);
  const tenus = new Set(plan.transfers.flatMap((t) => [t.bankOrder, ...(t.perOrder ?? []).map((o) => o.bankOrder)]).filter((b) => b?.kept).map((b) => b!.flowId));
  return gardes.filter((f) => !tenus.has(f.id)).map(resumeStandingOrderProposal);
}

/**
 * Les ordres d'un compte comparés à ce que le budget y demande, montant et parts fixes (D60, I10).
 * Une part nomme sa tirelire par le grand livre, celles qui ont été retirées comprises : un ordre
 * garde ses parts quand une tirelire disparaît, et le signal la nomme encore. La part d'une tirelire
 * retirée, quel que soit son genre, se compare à rien : le budget ne lui demande plus rien, et elle se
 * signale à tout montant (#407, point 5).
 */
function compareOrders(ordres: PlannedFlow[], demande: OrderRequest, ledger: Ledger, step: Cents): BankOrder {
  const { permanent, breakdown } = demande;
  const seul = ordres.length === 1 ? ordres[0]! : undefined;
  // Un ordre seul qui n'est pas mensuel se lit aussi au montant de son occurrence (D47, #844).
  const parOccurrence = seul && monthsOf(seul.periodicity) !== 1 ? occurrenceRequest(demande, seul.periodicity) : undefined;
  const amount = ordres.reduce((s, f) => s + monthlyEquivalent(f.amount, f), 0);
  const drift = permanent - amount;
  const retirees = new Map(ledger.tirelires.filter((t) => t.deletedAt).map((t) => [t.id, t.name]));
  const fixes = new Map<Id, Cents>();
  const fixesParOccurrence = new Map<Id, Cents>();
  const deRetirees = new Map<Id, Cents>();
  for (const f of ordres) {
    // L'action d'un ordre sans parts, qui nomme une tirelire, lui donne tout le montant (`actionAllocation`).
    const lignes = f.action?.allocation ?? (f.action?.tirelireId ? [{ tirelireId: f.action.tirelireId, share: { kind: 'variable' as const } }] : []);
    const lues = signedAllocation(lignes, 1);
    const montants = resolveShares(
      Math.abs(f.amount),
      lues.map((l, i) => ({ id: `p${i}`, operationId: f.id, share: l.share })),
    );
    lues.forEach((l, i) => {
      if (!l.tirelireId) return;
      if (retirees.has(l.tirelireId)) deRetirees.set(l.tirelireId, (deRetirees.get(l.tirelireId) ?? 0) + monthlyEquivalent(montants.get(`p${i}`) ?? 0, f));
      else if (l.share.kind === 'fixed') {
        fixes.set(l.tirelireId, (fixes.get(l.tirelireId) ?? 0) + monthlyEquivalent(l.share.amount, f));
        fixesParOccurrence.set(l.tirelireId, (fixesParOccurrence.get(l.tirelireId) ?? 0) + l.share.amount);
      }
    });
  }
  const parts: BankOrder['parts'] = [...fixes].map(([tirelireId, montant]) => {
    const requested = breakdown.find((b) => b.tirelireId === tirelireId)?.cruise ?? 0;
    const d = requested - montant;
    const attendue = parOccurrence && (parOccurrence.breakdown.find((b) => b.tirelireId === tirelireId)?.cruise ?? 0);
    return {
      tirelireId,
      tirelireName: ledger.tirelires.find((t) => t.id === tirelireId)?.name ?? tirelireId,
      amount: montant,
      requested,
      drift: d,
      // Au montant même que l'occurrence demande, ce qui reste n'est que l'arrondi de l'équivalent mensuel.
      signaled: driftSignaled(d, step) && fixesParOccurrence.get(tirelireId) !== attendue,
      ...(attendue !== undefined ? { requestedPerOccurrence: attendue } : {}),
    };
  });
  for (const [tirelireId, montant] of deRetirees)
    parts.push({ tirelireId, tirelireName: retirees.get(tirelireId)!, amount: montant, requested: 0, drift: -montant, signaled: true, retired: true });
  const occurrence = parOccurrence && { amount: Math.abs(seul!.amount), requested: parOccurrence.permanent };
  return {
    flowIds: ordres.map((f) => f.id),
    ...(seul ? { flowId: seul.id, since: seul.periodicity.anchorDate } : {}),
    amount,
    drift,
    // Un ordre que le budget ne demande plus est signalé à tout montant : il continue de virer (D60).
    signaled: permanent === 0 || (driftSignaled(drift, step) && (!occurrence || occurrence.amount !== occurrence.requested)),
    parts,
    ...(occurrence ? { occurrence } : {}),
  };
}

/** Ce que le budget demande à un ordre, ou à un compte (D60) : son total, par mois, les tirelires et la part des charges qui le font. */
export interface OrderRequest {
  permanent: Cents;
  breakdown: PlanTransfer['breakdown'];
  charges?: AccountCharges;
}

/**
 * Ce que le budget demande à chaque occurrence d'un ordre de périodicité `p` (D47) : la dotation mensuelle
 * de chaque tirelire et la part des charges, multipliées par l'équivalent en mois du rythme
 * (`monthsOf`) — trois mois pour un trimestre, 12 ÷ 10 pour dix mois sur douze. Le plan compare un ordre
 * par son équivalent mensuel, parts fixes comprises : la conversion inverse de `monthlyEquivalent`.
 * Un ordre mensuel garde ce que le budget demande.
 */
export function occurrenceRequest<T extends { permanent: Cents; breakdown: PlanTransfer['breakdown']; charges?: AccountCharges }>(request: T, p: Periodicity): T {
  const mois = monthsOf(p);
  if (mois === 1) return request;
  const parOccurrence = (montant: Cents) => Math.round(montant * mois);
  const breakdown = request.breakdown.map((b) => ({ ...b, cruise: parOccurrence(b.cruise) }));
  const lignes = request.charges?.lines.map((l) => ({ ...l, amount: parOccurrence(l.amount) }));
  const charges = request.charges && lignes ? { ...request.charges, lines: lignes, amount: lignes.reduce((s, l) => s + l.amount, 0) } : undefined;
  return { ...request, permanent: breakdown.reduce((s, b) => s + b.cruise, 0) + (charges?.amount ?? 0), breakdown, ...(charges ? { charges } : {}) };
}

/**
 * L'ordre que le plan propose pour cette demande (D60, D21) : arrondi au pas au-dessus, ventilé pour ce
 * montant ; pour l'évolution d'un ordre de périodicité `p`, au montant de son occurrence (#844). Un rythme
 * plus court que le mois multiplie l'arrondi : le pas se réduit alors, pour que l'ordre confirmé n'ait
 * plus d'écart qui se signale. `undefined` si le budget ne demande rien.
 */
export function orderProposal(demande: OrderRequest, lines: PlanLine[], step: Cents, p?: Periodicity): { amount: Cents; allocation: AllocationLine[] } | undefined {
  if (demande.permanent <= 0) return undefined;
  const voulu = p ? occurrenceRequest(demande, p) : demande;
  const pasEssayes = [step, 500, 100, 10].filter((x) => x <= step);
  const tient = (montant: Cents) => !p || !driftSignaled(demande.permanent - monthlyEquivalent(montant, { periodicity: p }), step);
  const amount = pasEssayes.map((x) => roundOrderUp(voulu.permanent, x)).find(tient) ?? voulu.permanent;
  return { amount, allocation: requestAllocation(voulu, lines, amount, -1) };
}

/** Les tirelires qu'un ordre **nomme** (D60, #844) : celles que sa ventilation ou son action porte, retirées ou non (#837). */
export function namedTirelires(f: PlannedFlow, ledger: Pick<Ledger, 'categories'>): Set<Id> {
  return new Set([...flowTirelireIds(f), ...(recordedAllocation(f, ledger.categories) ?? []).flatMap((l) => (l.tirelireId ? [l.tirelireId] : []))]);
}

/** Le rangement des ordres d'un compte (`orderArrangement`). */
export interface OrderArrangement {
  ranged: boolean;
  /** L'ordre qui porte la part des charges du compte, quand il en a une. */
  bearerId?: Id;
  requestOf: (f: PlannedFlow) => OrderRequest;
  inNoOrder: NonNullable<PlanTransfer['inNoOrder']>;
  inSeveralOrders: NonNullable<PlanTransfer['inSeveralOrders']>;
}

/**
 * Le rangement des ordres d'un compte (D60, #844) : s'ils sont rangés (`PlanTransfer.ranged`), ce que le
 * budget demande à chacun — la somme de ce qu'il demande aux tirelires que l'ordre nomme, plus la part des
 * charges pour un seul —, les tirelires demandées qu'aucun ne nomme, et celles que deux nomment. Un ordre
 * nomme une tirelire quand sa ventilation ou son action la porte, retirée ou non (#837). La part des charges
 * va à l'ordre dont le reste sans part — son montant moins ses parts, par mois — est le plus grand ; à
 * égalité, au plus grand équivalent mensuel, puis au premier par identifiant.
 */
export function orderArrangement(ordres: PlannedFlow[], demande: OrderRequest, ledger: Ledger): OrderArrangement {
  const lus = ordres.map((f) => {
    const parts = recordedAllocation(f, ledger.categories) ?? [];
    const nommees = namedTirelires(f, ledger);
    const montants = resolveShares(
      Math.abs(f.amount),
      signedAllocation(parts, 1).map((l, i) => ({ id: `p${i}`, operationId: f.id, share: l.share })),
    );
    const reste = Math.abs(f.amount) - [...montants.values()].reduce((s, m) => s + m, 0);
    return { f, nommees, reste: Math.sign(reste) * monthlyEquivalent(reste, f), mensuel: monthlyEquivalent(f.amount, f) };
  });
  // `ordres` vient trié par identifiant : le tri, stable, le garde à égalité.
  const porteur = demande.charges ? [...lus].sort((x, y) => y.reste - x.reste || y.mensuel - x.mensuel)[0]!.f.id : undefined;
  const fois = new Map<Id, number>();
  for (const { nommees } of lus) for (const id of nommees) fois.set(id, (fois.get(id) ?? 0) + 1);
  const inSeveralOrders = [...fois].filter(([, n]) => n > 1).map(([tirelireId]) => ({ tirelireId, tirelireName: ledger.tirelires.find((t) => t.id === tirelireId)?.name ?? tirelireId }));
  const ranged = inSeveralOrders.length === 0 && lus.every(({ f, nommees }) => nommees.size > 0 || f.id === porteur);
  return {
    ranged,
    ...(porteur ? { bearerId: porteur } : {}),
    requestOf: (f) => {
      const { nommees } = lus.find((x) => x.f.id === f.id)!;
      const breakdown = demande.breakdown.filter((b) => nommees.has(b.tirelireId));
      const charges = f.id === porteur ? demande.charges : undefined;
      return { permanent: breakdown.reduce((s, b) => s + b.cruise, 0) + (charges?.amount ?? 0), breakdown, ...(charges ? { charges } : {}) };
    },
    inNoOrder: ranged ? demande.breakdown.filter((b) => b.cruise > 0 && !fois.has(b.tirelireId)).map((b) => ({ tirelireId: b.tirelireId, tirelireName: b.tirelireName, amount: b.cruise, signaled: driftSignaled(b.cruise, ledger.settings.orderRounding) })) : [],
    inSeveralOrders,
  };
}

/** Un ordre comparé à sa seule demande, par la règle d'un compte qui n'en a qu'un (D60, #844). */
function readOrder(f: PlannedFlow, demande: OrderRequest, lines: PlanLine[], ledger: Ledger, step: Cents): OrderReading {
  const bankOrder = compareOrders([f], demande, ledger, step);
  if (keptOrderHolds(f, bankOrder, demande.permanent, step)) bankOrder.kept = true;
  const proposal = orderProposal(demande, lines, step, f.periodicity);
  return { flowId: f.id, flowName: f.name, ...demande, bankOrder, ...(proposal ? { proposal } : {}) };
}

/** « 200,00 €, le budget en demande 300,00 € » ; pour un ordre qui n'est pas mensuel, au montant de son occurrence, l'équivalent par mois à côté. */
function recordedAndRequested(b: BankOrder, permanent: Cents): string {
  const dit = (parVirement: Cents | undefined, parMois: Cents) => (parVirement === undefined ? formatCents(parMois) : `${formatCents(parVirement)} par virement (${formatCents(parMois)} par période)`);
  return `${dit(b.occurrence?.amount, b.amount)}, le budget en demande ${dit(b.occurrence?.requested, permanent)}`;
}

/** L'avertissement d'un ordre lu pour lui-même (#844, point 2) : un seul, qui nomme l'ordre, et dit les parts que l'écart du montant ne dit pas. */
function orderDriftMessage(o: OrderReading, accountName: string, ferme: string): string {
  const b = o.bankOrder;
  if (o.permanent === 0) return `L'ordre permanent « ${o.flowName} » de ${formatCents(b.amount)} vers « ${accountName} »${ferme ? `, ${ferme}` : ' '}n'est plus demandé par le budget : à supprimer chez votre banque, puis ici.`;
  const parts = b.parts.filter((p) => p.signaled);
  const redite = b.signaled && parts.every((p) => !p.retired && p.drift === b.drift);
  const dites = parts.map((p) => (p.retired ? `« ${p.tirelireName} », retirée : ${formatCents(p.amount)} par période, plus rien de demandé` : `« ${p.tirelireName} » : ${formatCents(p.amount)} par période, le budget en demande ${formatCents(p.requested)}`));
  const quoi = b.signaled ? `est enregistré à ${recordedAndRequested(b, o.permanent)}` : `ne se répartit plus comme le budget le demande`;
  return `L'ordre permanent « ${o.flowName} » vers « ${accountName} » ${quoi}${redite ? '' : ` (${dites.join(' ; ')})`} : à modifier chez votre banque, puis à confirmer ici.`;
}

/**
 * Des tirelires dans l'ordre de financement de D06 : d'abord celles qui portent un besoin à échéance actif,
 * puis les autres ; dans chaque groupe, par la priorité de leur besoin le plus prioritaire, puis l'échéance
 * la plus proche, puis le nom. `lines` : les lignes du plan qui les lit.
 */
export function financingOrder<T extends { tirelireId: Id; tirelireName: string }>(tirelires: T[], lines: PlanLine[]): T[] {
  return tirelires
    .map((b) => {
      const siennes = lines.filter((l) => l.tirelireId === b.tirelireId);
      return {
        b,
        echeance: siennes.some((l) => l.kind === 'dueDate') ? 0 : 1,
        priority: Math.min(...siennes.map((l) => l.priority ?? Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER),
        dueDate: siennes.map((l) => l.dueDate).filter((d): d is ISODate => !!d).sort()[0] ?? '9999-12-31',
      };
    })
    .sort((x, y) => x.echeance - y.echeance || x.priority - y.priority || x.dueDate.localeCompare(y.dueDate) || x.b.tirelireName.localeCompare(y.b.tirelireName, 'fr'))
    .map((r) => r.b);
}

/**
 * La ventilation d'un ordre de `amount` (positif) vers un compte, en parts du signe `sign` : une part
 * fixe, sans catégorie, par tirelire placée sur ce compte à qui le budget y demande quelque chose
 * (`breakdown`), chacune jusqu'à sa ligne du détail, dans l'ordre de financement (`financingOrder`), jusqu'à
 * épuiser ce que le montant laisse après la part des charges du compte, servie avant elles (D06, D60,
 * #588). Une tirelire qui ne reçoit rien n'a pas de part ; la part des charges, et ce que le montant a de
 * plus que la somme demandée, restent sans part, non affectés sur le compte d'accueil (D21).
 */
export function requestAllocation({ breakdown, charges }: { breakdown: PlanTransfer['breakdown']; charges?: AccountCharges }, lines: PlanLine[], amount: Cents, sign: 1 | -1): AllocationLine[] {
  const rangs = financingOrder(
    breakdown.filter((b) => b.cruise > 0),
    lines,
  );
  const out: AllocationLine[] = [];
  let reste = Math.max(0, amount - (charges?.amount ?? 0));
  for (const r of rangs) {
    const part = Math.min(r.cruise, reste);
    if (part <= 0) continue;
    out.push({ tirelireId: r.tirelireId, share: { kind: 'fixed', amount: sign * part } });
    reste -= part;
  }
  return out;
}

/**
 * La ventilation que le plan propose pour un ordre de `amount` (positif) vers le compte de
 * `transfer` (D21, D60, point 9 de #393), dans le signe d'un ordre décrit sur le compte principal :
 * elle se recalcule pour le montant que l'utilisateur valide.
 */
export function proposedOrderAllocation(plan: Plan, transfer: PlanTransfer, amount: Cents): AllocationLine[] {
  return requestAllocation(transfer, plan.lines, amount, -1);
}

/**
 * L'ordre permanent à enregistrer vers le compte de `transfer`, pour le montant que l'utilisateur
 * valide — par défaut celui que le plan propose (`PlanTransfer.proposal`) —, avec la ventilation
 * proposée pour ce montant (`proposedOrderAllocation`) : un fait que rien ne réécrit (D57, D60).
 * Vers un compte qui a exactement un ordre, ou pour un ordre lu pour lui-même (`orderCards`), `existing`
 * est cet ordre : il en remplace le montant et la ventilation, au montant de son occurrence (#844), et garde son ancrage, son nom, sa sélection — motif de libellé, tolérance, fenêtre —
 * et son état ; un ordre décrit sur le compte d'accueil y reste décrit. Vers un compte qui a
 * plusieurs ordres, ou dont l'ordre n'est pas `existing`, le plan n'en crée ni n'en réécrit aucun :
 * `undefined`. Un ordre nouveau est mensuel, sur le compte principal.
 */
export function standingTransferFlow(
  plan: Plan,
  transfer: PlanTransfer,
  principalId: Id,
  id: Id,
  amount: Cents = transfer.proposal?.amount ?? transfer.permanent,
  existing?: PlannedFlow,
): PlannedFlow | undefined {
  if (amount <= 0) return undefined;
  const ordres = transfer.bankOrder?.flowIds ?? [];
  if (ordres.length > 1 || (ordres.length === 1 && existing?.id !== ordres[0]) || (ordres.length === 0 && existing)) return undefined;
  if (existing) {
    const sign = existing.amount > 0 ? 1 : -1;
    const allocation = requestAllocation(occurrenceRequest(transfer, existing.periodicity), plan.lines, amount, sign);
    const state = existing.action?.state;
    const action = { ...(allocation.length ? { allocation } : {}), ...(state ? { state } : {}) };
    const next: PlannedFlow = { ...existing, amount: sign * amount };
    delete next.kept; // confirmer l'ordre met fin au choix de le garder (#205, point 7)
    if (Object.keys(action).length) next.action = action;
    else delete next.action;
    return next;
  }
  const allocation = proposedOrderAllocation(plan, transfer, amount);
  // Sans ordre enregistré, le plan affiche le libellé tiré du nom : c'est celui que l'ordre prend.
  const motif = transfer.labels[0] ?? transferLabel(transfer.accountName);
  return newStandingOrder(principalId, { id: transfer.accountId, name: transfer.accountName }, id, amount, standingAnchor(plan), allocation, motif);
}

/**
 * Un ordre permanent nouveau, tel que le plan le décrit (D57, D60) : un flux de virement du compte
 * principal vers `account`, de `amount` (positif), mensuel, ancré sur `anchorDate`, nommé d'après le
 * compte, avec la fenêtre et la tolérance de montant d'un ordre que le plan propose, son motif de
 * libellé et, s'il en a une, sa ventilation `allocation`. Un seul code pour l'ordre que l'écran Plan
 * enregistre (`standingTransferFlow`) et pour celui qu'on fait d'opérations importées (#434, #456).
 */
export function newStandingOrder(principalId: Id, account: { id: Id; name: string }, id: Id, amount: Cents, anchorDate: ISODate, allocation: AllocationLine[], labelPattern: string): PlannedFlow {
  return {
    id,
    name: `Virement ${account.name}`,
    kind: 'transfer',
    amount: -amount,
    accountId: principalId,
    counterpartAccountId: account.id,
    periodicity: { interval: 1, unit: 'month' as const, anchorDate },
    dateWindowDays: 5,
    labelPattern,
    amountTolerance: { pct: 20 },
    ...(allocation.length ? { action: { allocation } } : {}),
  };
}

/**
 * La date à laquelle se lit le plan d'une période (D52) : la date de lecture `today` dans la période
 * qui la contient, le premier jour de la période ailleurs. Une seule règle pour tous les écrans qui
 * lisent une période — le Plan, le Bilan (#320) —, pour qu'ils disent la même chose au centime.
 */
export function periodReadingDate(period: Period, today: ISODate): ISODate {
  return period.start <= today && today <= period.end ? today : period.start;
}

/**
 * Le total net à sortir du compte principal sur la période du plan : la somme des virements nets de
 * chaque compte, telle que l'écran Plan la montre (#464).
 */
export function principalNetOut(plan: Plan): Cents {
  return plan.transfers.reduce((s, t) => s + t.net, 0);
}

/**
 * Les comptes au solde inconnu que le total net à sortir du compte principal laisse de côté (#535,
 * point 6), dans l'ordre des virements : chaque compte d'un virement de la période où l'on lit dont
 * le solde est inconnu — le total n'y compte que la part permanente qui reste à virer, celle des charges comprise, et le
 * règlement s'il est tiers —, et le compte principal lui-même quand c'est le sien. Vide sinon.
 */
export function principalNetOutLeftAside(ledger: Ledger, plan: Plan): Id[] {
  const inconnus = plan.unknownBalances ?? [];
  if (plan.simulated || inconnus.length === 0) return [];
  const principalId = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
  const comptes = plan.transfers.filter((t) => !t.accountClosedOn && inconnus.includes(t.accountId)).map((t) => t.accountId);
  return principalId && inconnus.includes(principalId) ? [principalId, ...comptes] : comptes;
}

/**
 * Ce qu'il reste à virer pour une tirelire vers le compte d'un virement, la dotation étant déjà
 * affichée : sa part permanente et son complément exceptionnel, avec le statut de l'ordre (#464), et la
 * date limite quand un paiement à venir l'appelle (#590). `undefined` quand rien n'est à virer pour
 * elle ; ce qui est à ramener se lit à part (`StandingOrder.back`, `transfersBack`).
 */
export function remainingToTransfer(transfer: PlanTransfer, tirelireId: Id): { amount: Cents; status: StandingOrder['status']; before?: ISODate; late?: true } | undefined {
  const o = transfer.orders.find((x) => x.tirelireId === tirelireId);
  const amount = o ? o.amount + (o.back ?? 0) : 0;
  if (!o || amount === 0) return undefined;
  const limite = o.back ? undefined : o.before;
  return { amount, status: o.status, ...(limite ? { before: limite } : {}), ...(limite && o.late ? { late: o.late } : {}) };
}

/**
 * Ce qui est à ramener, dans la période du plan (D20, #590, point 9) : chaque écart qui revient vers le
 * compte principal, et chaque écart entre deux autres comptes qu'un paiement à venir appelle.
 */
export function transfersBack(ledger: Ledger, plan: Plan): PlacementGap[] {
  const principalId = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
  return plan.gaps.filter((g) => g.toAccountId === principalId || (g.before && g.fromAccountId !== principalId));
}

/**
 * Ce que dit le non affecté d'un compte d'accueil (D52, #589). `kind` : `toReturn`, un montant à
 * rapatrier ; `uncovered`, les tirelires que le compte héberge ne sont pas couvertes par son solde ;
 * `negativeBalance`, il manque de l'argent sur un compte qui n'héberge aucune composante de tirelire.
 * `status` : `watch` sous le seuil des virements, un petit écart à surveiller (D20).
 */
export interface SurplusReading {
  kind: 'toReturn' | 'uncovered' | 'negativeBalance';
  status: 'todo' | 'watch';
}

/** Ce que dit `surplus`, d'un virement de ce plan ; `undefined` quand il est nul (#589, point 8). */
export function surplusReading(ledger: Ledger, plan: Plan, { accountId, surplus }: PlanTransfer): SurplusReading | undefined {
  if (surplus === 0) return undefined;
  const status = Math.abs(surplus) < (ledger.settings.transferThreshold ?? 0) ? 'watch' : 'todo';
  if (surplus > 0) return { kind: 'toReturn', status };
  const idx = indexLedger(ledger);
  const heberge = [...idx.tireliresById.values()].some((e) => (tirelireComponents(e, idx, plan.today).get(accountId) ?? 0) !== 0);
  return { kind: heberge ? 'uncovered' : 'negativeBalance', status };
}

/**
 * Les écarts de placement qui n'impliquent pas le compte principal : ils ne sont dans aucun virement
 * principal ↔ compte, et l'écran Plan les montre à part, « Écarts entre deux comptes » (#464).
 */
export function gapsBetweenOtherAccounts(ledger: Ledger, plan: Plan): PlacementGap[] {
  const principalId = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
  return plan.gaps.filter((g) => g.fromAccountId !== principalId && g.toAccountId !== principalId);
}

/** Fenêtre de périodes autour de `asOf`, utile pour naviguer dans l'interface. */
export function periodsAround(ledger: Ledger, asOf: ISODate, before: number, after: number): Period[] {
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal');
  const startDay = ledger.settings.periodStartDay;
  const out: Period[] = [];
  let p = budgetPeriodContaining(asOf, startDay);
  for (let i = 0; i < before; i++) p = previousPeriod(p, startDay);
  for (let i = 0; i < before + 1 + after; i++) {
    out.push(p);
    p = budgetPeriodContaining(addDays(p.end, 1), startDay);
  }
  return out;
}

/**
 * Libellé de virement (D21 : un par compte cible) : majuscules sans accents, tronqué à ce que les
 * banques acceptent, 35 caractères, sans le blanc qu'une coupe laisserait à sa fin (#26, point 1).
 */
export function transferLabel(accountName: string): string {
  const base = accountName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `TIRELIRE ${base}`.slice(0, 35).trimEnd();
}

/** Solde d'une tirelire et sa position, pour l'interface. */
export function tirelirePosition(ledger: Ledger, tirelireId: Id, asOf: ISODate): { balance: Cents; components: Array<{ accountId: Id; amount: Cents }> } | undefined {
  const idx = indexLedger(ledger);
  const e = idx.tireliresById.get(tirelireId);
  if (!e) return undefined;
  return {
    balance: tirelireBalance(e, idx, asOf),
    components: [...tirelireComponents(e, idx, asOf)].map(([accountId, amount]) => ({ accountId, amount })),
  };
}

export type { LedgerIndex };

/**
 * Les comptes au solde inconnu auxquels l'application propose de saisir le solde à une date, ou
 * d'importer les opérations (#535, point 3), dans l'ordre du grand livre, chacun une fois : ceux qui
 * hébergent une composante de tirelire à la date du plan, ou vers lesquels le plan propose un
 * virement — un ordre que le budget demande, ou un montant à virer dans la période. La proposition
 * ne bloque rien. Un compte clos n'en a pas (#12).
 */
export function unknownBalanceProposals(ledger: Ledger, plan: Plan): Id[] {
  const clos = closedAccountIds(ledger, plan.asOf);
  const inconnus = (plan.unknownBalances ?? []).filter((id) => !clos.has(id));
  if (inconnus.length === 0) return [];
  const idx = indexLedger(ledger);
  const lu = plan.simulated ? plan.today : plan.asOf;
  const vise = new Set(plan.transfers.filter((t) => t.permanent > 0 || t.net !== 0 || t.proposal).map((t) => t.accountId));
  return inconnus.filter((id) => {
    if (vise.has(id)) return true;
    const a = idx.accountsById.get(id);
    return a !== undefined && [...idx.tireliresById.values()].some((e) => (tirelireComponents(e, idx, lu).get(id) ?? 0) !== 0);
  });
}
