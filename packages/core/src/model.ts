/**
 * Modèle de données de Tirelire.
 *
 * Conventions :
 *  - les montants sont des entiers en centimes (`Cents`), signés ;
 *  - les dates sont des chaînes ISO `AAAA-MM-JJ` (`ISODate`), sans heure ni fuseau ;
 *  - toute entité porte un `id` (UUID v7 pour ce que l'utilisateur crée,
 *    clé déterministe pour ce qui vient de la banque) et un `deletedAt`
 *    facultatif : on ne supprime jamais physiquement, on marque.
 */

import type { ImportProfile } from './importer.js';
import { addDays, diffDays } from './dates.js';
import { occurrencesBetween } from './periods.js';

export type Cents = number;
export type ISODate = string;
export type Id = string;

/** Unité d'un rythme. Le mois reste la plus courante ; la semaine sert aux revenus non mensuels. */
export type PeriodUnit = 'day' | 'week' | 'month' | 'year';

export interface Periodicity {
  /** Nombre d'unités entre deux occurrences (D47). */
  interval: number;
  unit: PeriodUnit;
  anchorDate: ISODate;
  /**
   * Les mois (1 à 12) qui portent une occurrence, en ordre croissant (#513) : seulement sur le rythme d'un
   * flux prévu, mensuel d'intervalle 1. De 1 à 11 mois ; absente, tous les mois. Elle ne fait que
   * retirer des dates au calendrier de l'ancrage, qui n'est une occurrence que si son mois y est.
   */
  months?: number[];
}

/**
 * Équivalent en mois d'un rythme, pour les calculs de croisière. Approché pour les jours et les
 * semaines — un mois ne fait pas un nombre entier de semaines — ce qui suffit à répartir une
 * dotation, jamais à dater une occurrence (`nextOccurrence` fait, lui, du calendrier exact). Un rythme
 * mensuel qui ne porte que `n` mois compte `n` occurrences par an, soit 12 ÷ n mois entre deux (#513).
 */
export function monthsOf(p: Periodicity): number {
  const { interval, unit } = p;
  const JOURS_PAR_MOIS = 365.2425 / 12;
  if (unit === 'day') return interval / JOURS_PAR_MOIS;
  if (unit === 'week') return (interval * 7) / JOURS_PAR_MOIS;
  if (unit === 'year') return interval * 12;
  return p.months ? 12 / p.months.length : interval;
}

// ---------------------------------------------------------------------------
// Comptes
// ---------------------------------------------------------------------------

/**
 * Nature du compte, et rien d'autre (D45) : la façon dont les opérations y entrent — import d'un
 * relevé ou saisie à la main — n'en fait pas partie. Tout compte peut être importé dès lors que
 * l'import sait attribuer chaque ligne à un compte (par son numéro, D18, ou par le compte choisi
 * pour le fichier entier).
 *
 * - `principal` : le compte par lequel tout transite ; il n'y en a qu'un.
 * - `courant`   : un autre compte courant (compte joint, compte d'un membre du foyer).
 * - `epargne`   : livret, PEL, assurance-vie… il héberge des tirelires.
 */
export const ACCOUNT_KINDS = ['principal', 'courant', 'epargne'] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const SETTLEMENT_DIRECTIONS = ['both', 'toThird', 'fromThird'] as const;
export type SettlementDirection = (typeof SETTLEMENT_DIRECTIONS)[number];

export interface Account {
  id: Id;
  name: string;
  kind: AccountKind;
  bank?: string;
  /** Numéro de compte ou IBAN, saisi ou mémorisé depuis un import (voir `matchAccountByNumber`). */
  accountNumber?: string;
  /**
   * Le solde initial du compte, au début du jour `openingDate` (glossaire, « Solde initial »), et ce
   * jour : saisis ensemble, ou absents ensemble (#535). Absent, le solde n'est pas saisi : tant que
   * le compte ne porte pas non plus d'opération importée vivante, son solde est inconnu
   * (`hasKnownBalance`). Un 0 saisi est un solde saisi de 0.
   */
  openingBalance?: Cents;
  openingDate?: ISODate;
  /**
   * Suivre un **solde à régler** avec le compte principal (D04, D45). Utile quand les dépenses
   * faites depuis ce compte sont réellement à la charge du foyer : elles créent une dette d'un
   * compte envers l'autre, que le plan propose de solder. Indépendant de la nature du compte et de
   * la façon dont ses opérations y sont entrées.
   */
  tracksSettlement?: boolean;
  /** En dessous de ce montant, on ne propose pas de virement de règlement. */
  settlementThreshold?: Cents;
  /** Sens autorisé des virements de règlement. */
  settlementDirection?: SettlementDirection;
  /**
   * Ouverture et clôture réelles du compte (D56), les mêmes deux dates que les flux (D23) et les
   * besoins (D50), lues par le même `activeAt`. À ne pas confondre avec `openingDate`, qui date le
   * solde initial : on peut commencer à suivre un compte ouvert depuis dix ans.
   *
   * Clore n'est pas supprimer : un compte clos garde ses opérations, donc son passé dans les
   * soldes et les bilans. Il sort seulement des listes et des menus du jour.
   */
  activeFrom?: ISODate;
  activeTo?: ISODate;
  deletedAt?: string;
}

/**
 * Le compte principal existe dans toute base, même vide, avant tout assistant (D40), et il a la
 * même identité sur toutes les instances (D58) : deux bases nées séparément n'en ont qu'un après
 * synchronisation. Son identifiant est fixe ; c'est aussi celui de l'exemple.
 */
export const MAIN_ACCOUNT_ID: Id = 'acc-principal';

/**
 * Le compte principal tel qu'il naît avec la base : un nom, sans solde saisi (D40, #535) — son solde
 * initial est « à renseigner ». L'assistant et l'écran Comptes en renseignent les informations ; ils
 * ne le créent pas.
 */
export const DEFAULT_MAIN_ACCOUNT: Readonly<Account> = Object.freeze({
  id: MAIN_ACCOUNT_ID,
  name: 'Compte principal',
  kind: 'principal' as const,
});

/**
 * Le solde initial d'un compte est saisi (#535) : un montant, 0 compris, à une date. Sans lui, le
 * solde se lit depuis la première opération, en partant de zéro.
 */
export function hasOpeningBalance(a: Pick<Account, 'openingBalance' | 'openingDate'>): a is { openingBalance: Cents; openingDate: ISODate } {
  return a.openingBalance !== undefined && a.openingDate !== undefined;
}

/** Une copie du compte principal par défaut, à écrire ou à modifier. */
export function defaultMainAccount(): Account {
  return { ...DEFAULT_MAIN_ACCOUNT };
}

// ---------------------------------------------------------------------------
// Tirelires et besoins
// ---------------------------------------------------------------------------

export type Rollover = { mode: 'none' } | { mode: 'unlimited' } | { mode: 'capped'; months: number };

/** Un report de la liste d'une tirelire (#680) : le premier vaut depuis l'ouverture, sans date ; chacun des suivants à partir de `from`. */
export type DatedRollover = Rollover & { from?: ISODate };

/**
 * Une tirelire est un pot à solde unique (D28), réparti sur plusieurs comptes (D19) : sa
 * position réelle est un vecteur « compte → composante », reconstruit et jamais stocké
 * (`tirelireComponents`). Elle déclare où son argent devrait dormir (`placementAccountId`,
 * D20) ; l'écart entre position et placement nourrit le plan. Le report (D05, D29) porte sur
 * la tirelire : en fin de période, l'excédent au-delà de la réserve des besoins non récurrents
 * est libéré (`none`) ou plafonné (`capped`).
 */
/**
 * Composante voulue du placement (D38) : la part du solde de la tirelire qui devrait se trouver
 * sur ce compte. `variable` désigne le reste ; il n'y en a qu'une.
 */
export interface PlacementPart {
  accountId: Id;
  share: Share;
}

/** Le solde initial d'une tirelire : la somme de ses montants, un par compte (#483). */
export function openingTotal(t: Pick<Tirelire, 'openingBalances'>): Cents {
  return t.openingBalances.reduce((s, p) => s + p.amount, 0);
}

/**
 * Le compte par défaut d'un solde initial de tirelire (#483) : le seul compte de son placement quand
 * le placement n'en compte qu'un ; le compte principal sinon (placement vide, ou sur plusieurs
 * comptes). Il ne sert qu'à la saisie : aucun calcul ne le lit.
 */
export function defaultOpeningAccount(placement: PlacementPart[], principalId: Id): Id {
  const comptes = new Set(placement.map((p) => p.accountId));
  return comptes.size === 1 ? placement[0]!.accountId : principalId;
}

/**
 * Le solde initial d'une tirelire, ramené à un seul montant `amount` (#483, point 4) : sur le compte
 * qu'il porte déjà, ou sur le compte par défaut s'il n'en porte aucun ; nul, aucun montant.
 * `undefined` quand il porte sur plusieurs comptes : il ne se ramène pas à un montant.
 */
export function singleOpening(t: Pick<Tirelire, 'openingBalances' | 'placement'>, amount: Cents, principalId: Id): OpeningPart[] | undefined {
  if (t.openingBalances.length > 1) return undefined;
  const accountId = t.openingBalances[0]?.accountId ?? defaultOpeningAccount(t.placement, principalId);
  return amount === 0 ? [] : [{ accountId, amount }];
}

/**
 * Le solde initial d'une tirelire que l'assistant crée, dont le placement devient `placement` : un
 * montant unique posé sur le compte par défaut de l'ancien placement suit le compte par défaut du
 * nouveau ; un montant posé ailleurs, ou un solde initial sur plusieurs comptes, reste tel quel (#483,
 * point 5). Une tirelire enregistrée n'y passe pas : son solde initial reste sur ses comptes (D38).
 */
export function openingFollowingPlacement(t: Pick<Tirelire, 'openingBalances' | 'placement'>, placement: PlacementPart[], principalId: Id): OpeningPart[] {
  const [seul, ...autres] = t.openingBalances;
  if (!seul || autres.length || seul.accountId !== defaultOpeningAccount(t.placement, principalId)) return t.openingBalances;
  return [{ accountId: defaultOpeningAccount(placement, principalId), amount: seul.amount }];
}

/**
 * Un montant du solde initial d'une tirelire (D19, #483) : ce qui est déjà de côté sur ce compte au
 * début du jour d'ouverture, une composante sur ce compte. Jamais nul : un solde initial nul n'a aucun
 * montant.
 */
export interface OpeningPart {
  accountId: Id;
  amount: Cents;
}

export interface Tirelire {
  id: Id;
  name: string;
  /**
   * Où l'argent de la tirelire devrait dormir (D20, D38) : une répartition, pas un compte. Vide,
   * elle ne produit aucun écart — l'argent est bien là où il est.
   */
  placement: PlacementPart[];
  /**
   * Le solde à `openingDate`, par compte (D19, #483) : au plus un montant par compte, chacun une
   * composante sur son compte. Le solde initial de la tirelire est leur somme (`openingTotal`).
   */
  openingBalances: OpeningPart[];
  openingDate: ISODate;
  /** Sort de l'excédent en fin de période, par dates croissantes, jamais vide ; absent, `unlimited`. Se lit par `report.ts`. */
  rollover?: DatedRollover[];
  deletedAt?: string;
}

/**
 * Un besoin de financement porté par une tirelire (D28) :
 * - `recurring` : `amount` par période (lissé sur `periodicity`, une période par défaut) ;
 * - `dueDate`   : `amount` pour chaque échéance de `periodicity`, doté de sa croisière ; ce qui ne sera
 *   pas réuni à temps s'annonce comme un manque, et ne se lisse que sur décision de l'utilisateur
 *   (`ShortfallAnswer`, D88) — rien ne se lisse d'office ;
 * - `goal`      : `monthlyAmount` par période jusqu'à `amount` (cible facultative).
 * Les priorités et planchers de D06 se posent sur les besoins ; le solde de la tirelire leur est
 * attribué dans l'ordre des priorités (D29).
 */
/**
 * `payout` (D48) est une tirelire à l'envers : au lieu de réclamer une dotation, elle en verse une
 * au budget. Sert aux revenus concentrés sur quelques mois — une saison touristique, une récolte —
 * dont on veut vivre toute l'année. Le montant se déclare pour la périodicité (typiquement l'année)
 * et se répartit sur les périodes ; la tirelire se vide d'autant.
 *
 * `buffer` (D98) est le matelas : `amount`, le montant pour l'année, est aussi son plafond ; il est
 * mis de côté en douze parts (`periodicity`, douze mois), et absorbe les aléas des charges de sa
 * tirelire. Sa part s'arrête par `monthlyAmount` à 0, sans changer le montant.
 */
export const NEED_KINDS = ['recurring', 'dueDate', 'goal', 'payout', 'buffer'] as const;
export type NeedKind = (typeof NEED_KINDS)[number];

export interface Need {
  id: Id;
  tirelireId: Id;
  kind: NeedKind;
  /** Libellé facultatif (« Taxe foncière ») ; sinon le nom de la tirelire. */
  name?: string;
  /** recurring : montant par période ; dueDate : montant de l'échéance ; goal : cible facultative ; buffer : montant pour l'année, qui est aussi le plafond. */
  amount?: Cents;
  /** recurring : 1 (mensuel) ou 12 (annuel) avec ancrage ; dueDate : échéance (intervalle + ancrage) ; buffer : douze mois. */
  periodicity?: Periodicity;
  /** goal : mensualité ; buffer : absente, la part est le douzième du montant, ou 0, la part est arrêtée (D98). */
  monthlyAmount?: Cents;
  /** Ordre de financement : plus petit = servi en premier. */
  priority: number;
  /**
   * Période de validité du besoin (D50). Un budget change au fil de la vie (D25) : la provision
   * pour charges passe de 535 à 512 €, un enfant commence le piano, un crédit se termine. Modifier
   * le montant en place réécrirait le passé — les dotations des périodes déjà écoulées seraient
   * recalculées au montant d'aujourd'hui, et le Bilan comparerait des périodes à une cible qui
   * n'était pas la leur. On clôt donc l'ancien besoin et on en ouvre un nouveau, comme un flux le
   * fait déjà avec `activeFrom` / `activeTo`.
   *
   * Un besoin s'applique à une période s'il est en vigueur **le premier jour** de celle-ci, jour où
   * la dotation est acquise (D29) ; les bornes sont incluses.
   */
  activeFrom?: ISODate;
  activeTo?: ISODate;
  deletedAt?: string;
}

/** Le besoin est-il en vigueur à cette date ? Bornes incluses (D50). */
export function needActive(n: Need, date: ISODate): boolean {
  return activeAt(n, date);
}

/**
 * Une entité est-elle en vigueur à cette date ? Bornes incluses. Besoins (D50), flux (D23, D24) et
 * comptes (D56) portent les mêmes deux dates et la même règle : les lire au même endroit évite
 * qu'elles divergent.
 * Le plan, lui, raisonne par période (`isActive`) et non par date : une occurrence peut tomber dans
 * une période sans que le flux soit en vigueur toute la période.
 */
export function activeAt(x: { activeFrom?: ISODate; activeTo?: ISODate }, date: ISODate): boolean {
  return validityState(x, date) === 'active';
}

/**
 * État d'une ligne datée à une date donnée (D56). `activeAt` répondait par oui ou non, ce qui
 * suffit au calcul mais pas à l'affichage : « non » recouvre deux situations opposées, ce qui est
 * fini et ce qui n'a pas commencé. Les distinguer une fois ici évite que chaque écran refasse la
 * comparaison de dates à sa façon.
 */
export type ValidityState = 'upcoming' | 'active' | 'closed';

export function validityState(x: { activeFrom?: ISODate; activeTo?: ISODate }, date: ISODate): ValidityState {
  if (x.activeTo && date > x.activeTo) return 'closed';
  if (x.activeFrom && date < x.activeFrom) return 'upcoming';
  return 'active';
}

/** Ordre d'affichage : le présent d'abord, puis ce qui l'entoure. */
export const VALIDITY_STATES: readonly ValidityState[] = ['active', 'upcoming', 'closed'] as const;

/**
 * Visibilité par état (D56) : un interrupteur par état, indépendants les uns des autres. Un choix
 * unique aurait obligé à passer par « tout » pour voir deux états sur trois, alors que la lecture
 * courante en demande justement deux — ce qui vit et ce qui vient.
 */
export type StateVisibility = Record<ValidityState, boolean>;

/** Ce qui vit et ce qui vient se lisent ; ce qui est fini est rangé, sans disparaître du filtre. */
export const DEFAULT_VISIBILITY: StateVisibility = { active: true, upcoming: true, closed: false };

/** Cet état est-il allumé ? */
export function stateShown(visibility: StateVisibility, state: ValidityState): boolean {
  return visibility[state];
}

/**
 * Combien d'éléments porte chaque état. Le filtre s'en sert pour ne proposer que ce qui existe et
 * pour annoncer ce qu'il cache : un écran qui se vide sans rien dire se lit comme un écran cassé.
 */
export function countStates<T>(items: readonly T[], stateOf: (x: T) => ValidityState): Record<ValidityState, number> {
  const counts: Record<ValidityState, number> = { active: 0, upcoming: 0, closed: 0 };
  for (const item of items) counts[stateOf(item)]++;
  return counts;
}

/** Priorités par défaut ; les échéances passent avant, les objectifs après. */
export const DEFAULT_PRIORITY: Record<NeedKind, number> = {
  // Le versement passe avant tout : il fournit les fonds que les autres se partagent.
  payout: 0,
  dueDate: 10,
  // Le matelas (D98) protège des charges, mais rien n'est dû : après les échéances, avant les budgets.
  buffer: 15,
  recurring: 20,
  goal: 30,
};

/** Nom affiché d'un besoin : le sien, sinon celui de sa tirelire ; un matelas sans nom s'appelle « Matelas » (#756). */
export function needName(n: Need, e: Tirelire | undefined): string {
  return n.name ?? (n.kind === 'buffer' ? 'Matelas' : e?.name) ?? '';
}

/**
 * Une échéance a deux faces : le **besoin** qui la provisionne, porté par une tirelire, et le
 * **flux** qui la paiera le jour venu, porté par un compte. Le lien existe déjà dans le modèle —
 * un flux d'échéance désigne sa tirelire par son action (`flowTirelire`) — mais rien ne le rendait
 * lisible : l'écran Flux taisait la tirelire, l'écran Tirelires ignorait le flux, et une échéance
 * sans provision se lisait comme une échéance provisionnée.
 *
 * Le rattachement passe par la tirelire, jamais par un identifiant de plus : une tirelire porte
 * plusieurs besoins (D28) et plusieurs versions datées du même (D50). On retient donc, parmi les
 * besoins d'échéance de la tirelire, celui qui est en vigueur à la date lue ; à défaut le premier,
 * pour que l'interface montre quelque chose plutôt que rien.
 */
export function needForDueDateFlow(flow: PlannedFlow, needs: Need[], date: ISODate): Need | undefined {
  const tirelireId = flowTirelire(flow);
  if (flow.kind !== 'dueDate' || !tirelireId) return undefined;
  const candidats = alive(needs).filter((n) => n.tirelireId === tirelireId && n.kind === 'dueDate');
  return candidats.find((n) => activeAt(n, date)) ?? candidats[0];
}

/**
 * L'autre sens : le flux qui paiera ce besoin d'échéance, s'il en existe un. Une tirelire peut porter
 * plusieurs échéances, donc plusieurs flux : on retient, parmi ceux en vigueur, celui dont une
 * occurrence tombe le plus près de `date` ; à défaut de flux en vigueur, le plus proche.
 */
export function dueDateFlowForNeed(need: Need, flows: PlannedFlow[], date: ISODate): PlannedFlow | undefined {
  if (need.kind !== 'dueDate') return undefined;
  const candidats = alive(flows).filter((f) => f.kind === 'dueDate' && flowTirelire(f) === need.tirelireId);
  const ecart = (f: PlannedFlow): number =>
    Math.min(15 + 1, ...occurrencesBetween(f.periodicity, addDays(date, -15), addDays(date, 15)).map((o) => Math.abs(diffDays(o, date))));
  const enVigueur = candidats.filter((f) => activeAt(f, date));
  const proches = (enVigueur.length ? enVigueur : candidats).slice().sort((a, b) => ecart(a) - ecart(b));
  return proches[0];
}

// ---------------------------------------------------------------------------
// Catégories
// ---------------------------------------------------------------------------

export const CATEGORY_NATURES = ['expense', 'income'] as const;
export type CategoryNature = (typeof CATEGORY_NATURES)[number];

export interface Category {
  id: Id;
  name: string;
  parentId?: Id;
  /** Tirelire par défaut de la catégorie (D32) : proposée quand une règle ou une saisie n'en fixe pas. */
  tirelireId?: Id;
  /** `income` pour les catégories de revenus. */
  nature: CategoryNature;
  deletedAt?: string;
}

/** Un nom tel qu'il se compare (D61) : sans tenir compte de la casse, des accents ni des blancs autour. */
export function foldName(s: string): string {
  return s
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Compare deux noms de catégorie sans tenir compte de la casse ni des accents. */
function sameCategoryName(a: string, b: string): boolean {
  return foldName(a) === foldName(b) && foldName(a) !== '';
}

/**
 * Cherche, parmi les catégories vivantes de même nature, celle qui porte déjà ce nom
 * (insensible à la casse et aux accents). Sert à éviter les doublons quand une catégorie
 * est créée à la volée depuis une opération.
 */
export function findCategoryByName(categories: Category[], name: string, nature: CategoryNature): Category | undefined {
  return categories.find((c) => !c.deletedAt && c.nature === nature && sameCategoryName(c.name, name));
}

/**
 * La catégorie vivante que nomme un relevé, pour une opération de ce montant (#487) : la seule de ce nom,
 * quelle que soit sa nature ; entre homonymes, la seule de la nature de l'opération, dépense pour un
 * débit, revenu pour un crédit (D61). Aucune sinon : le nom est inconnu. Le couple d'un relevé, catégorie et
 * sous-catégorie, se reconnaît par `recognizedCouple` (#1097).
 */
export function recognizedCategory(categories: Category[], name: string, amount: Cents): Category | undefined {
  const homonymes = categories.filter((c) => !c.deletedAt && sameCategoryName(c.name, name));
  if (homonymes.length === 1) return homonymes[0];
  const nature: CategoryNature = amount < 0 ? 'expense' : 'income';
  const deLaNature = homonymes.filter((c) => c.nature === nature);
  return deLaNature.length === 1 ? deLaNature[0] : undefined;
}

/** La catégorie de la source, telle qu'elle se montre : la catégorie puis la sous-catégorie, la vide omise (#487). */
export function sourceCategoryText(o: { suggestedCategory?: string; suggestedSubcategory?: string }): string {
  return [o.suggestedCategory, o.suggestedSubcategory].filter(Boolean).join(' / ');
}

// ---------------------------------------------------------------------------
// Flux prévus
// ---------------------------------------------------------------------------

/**
 * - `income`      : revenu attendu (salaire, loyer, aides).
 * - `fixedCharge` : prélèvement ou virement fixe payé depuis le compte, non couvert par une tirelire.
 * - `dueDate`     : échéance payée depuis une tirelire (la tirelire se vide à la date).
 * - `transfer`    : virement interne attendu entre deux comptes suivis.
 */
export const PLANNED_FLOW_KINDS = ['income', 'fixedCharge', 'dueDate', 'transfer'] as const;
export type PlannedFlowKind = (typeof PLANNED_FLOW_KINDS)[number];

export interface AmountTolerance {
  abs?: Cents;
  pct?: number;
}

export interface PlannedFlow {
  id: Id;
  name: string;
  kind: PlannedFlowKind;
  /**
   * Signé : positif = crédit sur `accountId`, négatif = débit.
   *
   * Sur un ordre permanent (D57, D60, `standingOrderTarget`), c'est ce que l'**ordre exécute chez la
   * banque** : un fait du monde réel, que seul l'utilisateur peut apprendre à l'application, et qui
   * sert à reconnaître la ligne à l'import. Ce que le budget demande, lui, ne se stocke pas : c'est
   * `PlanTransfer.permanent`, recalculé à chaque lecture du plan.
   */
  amount: Cents;
  accountId: Id;
  /** transfer : le compte de contrepartie. */
  counterpartAccountId?: Id;
  periodicity: Periodicity;
  /*
   * La sélection du flux, la seule (D24) : son compte (`accountId`), son motif de libellé, sa
   * tolérance de montant et la fenêtre de ses occurrences. Elle seule reconnaît l'opération bancaire
   * qui réalise une occurrence, automatiquement selon D12, en proposition sinon (`proposeMatches`).
   */
  /** Fenêtre de ses occurrences, en jours autour de la date attendue (D12). */
  dateWindowDays: number;
  amountTolerance?: AmountTolerance;
  /** Motif de libellé (expression régulière, insensible à la casse) : sans lui, aucun libellé n'est reconnu. */
  labelPattern?: string;
  /** Montant variable : tolérance large, jamais repris automatiquement sans confirmation (D12). */
  variable?: boolean;
  activeFrom?: ISODate;
  activeTo?: ISODate;
  /**
   * L'action du flux sur l'opération qui reprend une de ses occurrences (D23, D24) : la forme de
   * celle d'un automatisme — catégorie, tirelire, ventilation en parts, état —, chaque champ
   * facultatif. L'opération la prend par le même calcul (`actionAllocation`) ; absente, elle ne
   * classe rien, et l'opération reprise est rapprochée.
   */
  action?: FlowAction;
  /**
   * Sur un ordre permanent, le choix de le garder tel quel (#205, D20, I10) : ce que le budget
   * demandait au moment du geste — le montant, et la part de chaque tirelire qui a une part fixe dans
   * l'ordre. L'écart se lit alors « à surveiller », sans avertissement, tant que ce que le budget
   * demande reste dans le pas d'arrondi de ces valeurs (`computePlan`). Absent : l'écart est à faire.
   */
  kept?: KeptOrder;
  /**
   * La tirelire dont le matelas couvre cette charge fixe (D98, #756) : le montant prévu reste payé par le
   * budget, ce qui le dépasse se prend sur la tirelire. Seulement sur une charge fixe qui compte
   * directement au budget (`attachCharge`).
   */
  bufferTirelireId?: Id;
  deletedAt?: string;
}

/** Ce que le budget demandait quand l'utilisateur a gardé son ordre tel quel (#205). */
export interface KeptOrder {
  /** Le montant mensuel demandé ; 0 pour un ordre que le budget ne demandait plus. */
  amount: Cents;
  /** Par tirelire qui a une part fixe dans l'ordre, ou une part de genre quelconque quand elle est retirée (#407) : la part demandée. */
  parts?: Array<{ tirelireId: Id; amount: Cents }>;
}

/**
 * L'état que l'action d'un flux donne à ce qu'il reprend (D22, D23) : *Rapprocher*, le défaut, ou
 * *Verrouiller*. *Ne rien faire* et *Déverrouiller* n'existent pas pour un flux.
 */
export const FLOW_STATE_ACTIONS = ['reconcile', 'lock'] as const;
export type FlowStateAction = (typeof FLOW_STATE_ACTIONS)[number];

/** L'action d'un flux (D24) : celle d'un automatisme, sans `oneOff` ni `userLabel`, et d'un état restreint. */
export interface FlowAction {
  categoryId?: Id;
  tirelireId?: Id;
  allocation?: AllocationLine[];
  state?: FlowStateAction;
}

/**
 * Un ordre permanent (D57, D60) : un flux de virement dont l'argent va du compte principal vers un
 * autre compte — décrit sur le principal, de montant négatif, avec ce compte pour contrepartie, ou
 * décrit sur ce compte, de montant positif, avec le principal pour contrepartie —, quelle que soit
 * la façon dont il a été créé. Rend le compte d'accueil, `undefined` si ce n'en est pas un.
 */
export function standingOrderTarget(f: PlannedFlow, principalId: Id): Id | undefined {
  if (f.kind !== 'transfer' || !f.counterpartAccountId) return undefined;
  if (f.accountId === principalId && f.amount < 0 && f.counterpartAccountId !== principalId) return f.counterpartAccountId;
  if (f.counterpartAccountId === principalId && f.amount > 0 && f.accountId !== principalId) return f.accountId;
  return undefined;
}

/** Les tirelires que nomme l'action d'un flux : la sienne et celles de ses parts, sans doublon. */
export function flowTirelireIds(f: PlannedFlow): Id[] {
  const a = f.action;
  if (!a) return [];
  return [...new Set([a.tirelireId, ...(a.allocation ?? []).map((l) => l.tirelireId)].filter((x): x is Id => !!x))];
}

/**
 * La tirelire d'un flux, quand son action en nomme exactement une (D53) : celle qu'une échéance
 * vide, celle à laquelle les écrans Flux et Tirelires la relient. Aucune, ou plusieurs : aucune.
 */
export function flowTirelire(f: PlannedFlow): Id | undefined {
  const ids = flowTirelireIds(f);
  return ids.length === 1 ? ids[0] : undefined;
}

// ---------------------------------------------------------------------------
// Opérations et affectations
// ---------------------------------------------------------------------------

export const OPERATION_ORIGINS = ['imported', 'manual'] as const;
export type OperationOrigin = (typeof OPERATION_ORIGINS)[number];

/**
 * État d'une opération (D22). La vérité est ce qui est verrouillé :
 *  - `untreated` : aucune règle ne l'a vue ; elle peut porter une classification proposée
 *    par une règle « Ne rien faire », qui n'est donc pas une décision ;
 *  - `reconciled` : classée par une règle, reprise à chaque passage, malléable ;
 *  - `locked` : plus aucune règle ne l'atteint ; toute modification manuelle verrouille.
 * Seul l'utilisateur déverrouille, à l'unité ou par action groupée (D26).
 */
export const OPERATION_STATES = ['untreated', 'reconciled', 'locked'] as const;
export type OperationState = (typeof OPERATION_STATES)[number];

/**
 * Une opération se divise en sous-opérations (`SubOperation`, D88), sur autant de niveaux qu'on
 * veut, à parts (D27). Sans aucune sous-opération, elle vaut une sous-opération variable sans
 * classement : tout son montant pèse sur le « non affecté » du compte.
 */
export interface Operation {
  id: Id;
  accountId: Id;
  origin: OperationOrigin;
  date: ISODate;
  /** La date de comptabilisation que donne le relevé, quand elle diffère de `date` (#577) ; elle n'entre pas dans l'identité (D09). */
  postingDate?: ISODate;
  /** Le libellé que la source donne — celui de la saisie, pour une saisie : ce que lit tout ce qui compare. Pour nommer l'opération, `shownLabel`. */
  label: string;
  /** Le libellé que l'utilisateur donne à une opération importée (#1026) : il ne sert qu'à la nommer (`shownLabel`), et rien ne se compare avec lui (D58). */
  userLabel?: string;
  /**
   * Dérivé du libellé (`normalizeLabel`) : jamais stocké, recalculé à la lecture du fichier (D58,
   * D89). Tenu en mémoire parce que la recherche, les automatismes et le rapprochement le lisent.
   */
  normalizedLabel: string;
  /** Libellé complet fourni par la banque (références, motifs). */
  details?: string;
  /** Signé : négatif = débit du compte. */
  amount: Cents;
  /** État de traitement (D22) ; la nature (virement, ponctuelle) est portée à part. */
  state: OperationState;
  /** Dépense exceptionnelle : comptée dans les soldes, exclue des moyennes du bilan. */
  oneOff?: boolean;
  /** Catégorie et sous-catégorie proposées par la source (banque, Linxo), telles que lues, à confirmer (#487). */
  suggestedCategory?: string;
  suggestedSubcategory?: string;
  /** Les étiquettes que donne la source, telles que lues, sans doublon (#1098) : elles se montrent, et rien d'autre ne les lit. */
  suggestedTags?: string[];
  /** Le numéro de chèque que donne la source, tel que lu (#1098) : il se montre, et rien d'autre ne le lit. */
  checkNumber?: string;
  /**
   * La reprise (D88) : l'opération en reprend au plus une autre, qui désigne le même mouvement et ne
   * compte plus — celle-ci compte à sa place, pour son propre montant (`countedOperations`).
   *
   * - Une opération prévue, désignée par son flux et sa date (`plannedFlowId`, `plannedDate`) : le
   *   rapprochement de flux de D12 et D22, ou la saisie qui la corrige ou la masque. Les deux vont
   *   ensemble.
   * - Une saisie (`resumedOperationId`) : l'opération bancaire qui réalise ce qu'elle annonçait.
   * - Une opération importée d'une autre source (`resumedOperationId`), le même mouvement (#577) : elle garde
   *   ce qu'elle rapprochait, qui se lit de proche en proche (`realizedOccurrence`, `lectureUnie`).
   *
   * La reprise ne change aucun état à elle seule (D22).
   */
  plannedFlowId?: Id;
  plannedDate?: ISODate;
  resumedOperationId?: Id;
  /**
   * En mémoire seulement, jamais stocké : dans le grand livre uni (`lectureUnie`), l'opération a pris de sa
   * copie d'une autre source un classement établi, qu'un passage des automatismes garde (#577, D33).
   */
  takenOver?: boolean;
  /** Transfert interne : compte de contrepartie. */
  transferAccountId?: Id;
  /** Opération de contrepartie appariée (si les deux relevés sont importés). */
  transferOperationId?: Id;
  deletedAt?: string;
}

/** Le libellé montré d'une opération (#1026, D58) : celui que l'utilisateur lui donne, sinon celui de sa source. */
export function shownLabel(op: Pick<Operation, 'label' | 'userLabel'>): string {
  return op.userLabel ?? op.label;
}

/** Le libellé de la banque d'une opération renommée, à lire à côté du libellé montré (#1026) ; rien pour une autre. */
export function bankLabelOf(op: Pick<Operation, 'label' | 'userLabel'>): { bankLabel?: string } {
  return op.userLabel === undefined ? {} : { bankLabel: op.label };
}

/** Un retour à la ligne ou une tabulation, qu'un libellé de l'utilisateur ne porte pas (#1026). */
export const LINE_BREAK_OR_TAB = /[\t\n\v\f\r\u0085\u2028\u2029]/;

/** Un libellé de l'utilisateur, tel qu'il s'enregistre : non vide, sans espace en tête ni en fin, sur une ligne (#1026, #1052). */
export function isUserLabel(v: unknown): v is string {
  return typeof v === 'string' && v !== '' && v === v.trim() && !LINE_BREAK_OR_TAB.test(v);
}

/** L'opération nommée par ce libellé ; `null`, ou celui de sa source : sans libellé de l'utilisateur (#1026). */
export function withUserLabel({ userLabel: _before, ...op }: Operation, label: string | null): Operation {
  return label === null || label === op.label ? op : { ...op, userLabel: label };
}

/** Une opération verrouillée est de la vérité : aucune règle ne la réécrit (D22). */
export function isLocked(op: Operation): boolean {
  return op.state === 'locked';
}

/** Des opérations importées qui se rapprochent en rond (#578, point 6) : acceptées dans des sens opposés sur deux instances. */
export interface CrossedResumption {
  /** Celle qui compte : la même sur toutes les instances, d'après sa date puis son identifiant. */
  counted: Operation;
  /** Toutes, `counted` d'abord, puis dans l'ordre où chacune rapproche la suivante. */
  operations: Operation[];
  /** Celle dont le rapprochement ne se lit pas : elle désigne `counted`. */
  ignoredId: Id;
}

export function crossedResumptions(operations: Operation[]): CrossedResumption[] {
  const suivante = new Map<Id, Operation>();
  for (const o of operations) if (o.resumedOperationId && !o.deletedAt && o.origin === 'imported') suivante.set(o.id, o);
  const out: CrossedResumption[] = [];
  const lues = new Set<Id>();
  for (const depart of suivante.values()) {
    const chemin: Operation[] = [];
    let o: Operation | undefined = depart;
    while (o && !lues.has(o.id)) {
      lues.add(o.id);
      chemin.push(o);
      o = suivante.get(o.resumedOperationId!);
    }
    const i = o ? chemin.indexOf(o) : -1;
    if (i < 0) continue;
    const rond = chemin.slice(i);
    const counted = rond.reduce((a, b) => (b.date < a.date || (b.date === a.date && b.id < a.id) ? b : a));
    const k = rond.indexOf(counted);
    const ranges = [...rond.slice(k), ...rond.slice(0, k)];
    out.push({ counted, operations: ranges, ignoredId: ranges[ranges.length - 1]!.id });
  }
  return out;
}

/** Les opérations reprises par une opération vivante (D88) : elles ne comptent plus. */
export function resumedOperationIds(operations: Operation[]): Set<Id> {
  const out = new Set<Id>();
  const ignorees = new Set(crossedResumptions(operations).map((c) => c.ignoredId));
  for (const o of operations) if (!o.deletedAt && o.resumedOperationId && !ignorees.has(o.id)) out.add(o.resumedOperationId);
  return out;
}

/**
 * Les opérations qui comptent (D88) : les vivantes, sauf celles qu'une autre reprend — l'opération
 * qui reprend compte à sa place, pour son propre montant. Un seul filtre pour les soldes, réels et
 * prévus, et les totaux.
 */
export function countedOperations(operations: Operation[]): Operation[] {
  const resumed = resumedOperationIds(operations);
  return withCountedOtherSides(operations, operations.filter((o) => !o.deletedAt && !resumed.has(o.id)));
}

/**
 * `lues`, des opérations de `operations`, où l'autre côté d'un virement interne se lit à travers les copies
 * d'autres sources (#578) : quand l'opération désignée est rapprochée par une opération importée, l'autre côté
 * est celle qui compte à sa place. Le lien écrit, lui, ne change pas : défaire le rapprochement le retrouve.
 */
export function withCountedOtherSides(operations: Operation[], lues: Operation[]): Operation[] {
  const importees = new Set<Id>();
  for (const o of operations) if (!o.deletedAt && o.origin === 'imported') importees.add(o.id);
  const ignorees = new Set(crossedResumptions(operations).map((c) => c.ignoredId));
  const par = new Map<Id, Id>();
  for (const o of operations) {
    const copie = importees.has(o.id) && !ignorees.has(o.id) ? o.resumedOperationId : undefined;
    if (copie && importees.has(copie) && !par.has(copie)) par.set(copie, o.id);
  }
  if (!par.size) return lues;
  return lues.map((o) => {
    if (!o.transferOperationId || !par.has(o.transferOperationId)) return o;
    let id = o.transferOperationId;
    for (const vues = new Set<Id>(); par.has(id) && !vues.has(id); id = par.get(id)!) vues.add(id);
    return { ...o, transferOperationId: id };
  });
}

/**
 * L'occurrence d'un flux qu'une opération réalise, en suivant ses reprises (D88) : la sienne, ou celle
 * de la saisie qu'elle reprend, de proche en proche. `byId` porte les opérations vivantes ; `dates`, la date
 * d'aujourd'hui de chaque occurrence reprise (`occurrenceDatesById`, #681) : qui lit la date la donne.
 */
export function realizedOccurrence(op: Operation, byId: Map<Id, Operation>, dates?: Map<Id, ISODate>): { flowId: Id; date: ISODate } | undefined {
  const vues = new Set<Id>();
  for (let o: Operation | undefined = op; o && !vues.has(o.id); o = o.resumedOperationId ? byId.get(o.resumedOperationId) : undefined) {
    vues.add(o.id);
    if (o.plannedFlowId && o.plannedDate) return { flowId: o.plannedFlowId, date: dates?.get(o.id) ?? o.plannedDate };
  }
  return undefined;
}

/**
 * Part d'une sous-opération dans le niveau qui la contient (D27) : un montant fixe, un pourcentage
 * du montant de ce niveau, ou la part variable — le reste, bornée à zéro, jamais négative. Une
 * seule part variable par division.
 */
export type Share =
  | { kind: 'fixed'; amount: Cents }
  | { kind: 'percent'; pct: number }
  | { kind: 'variable' };

/**
 * Origine d'un renflouement (D49). Un renflouement est par définition ce que le plan sert à éviter :
 * si tout est correctement provisionné, l'argent n'a pas besoin d'être ramené. Le distinguer sert
 * donc moins à le ranger qu'à le compter — c'est la mesure directe d'une dotation sous-évaluée.
 *
 * - `internal` : l'argent était déjà chez nous et change de tirelire ou de compte. À somme nulle
 *   sur le patrimoine : la répartition était mauvaise.
 * - `external` : un cadeau, un remboursement, une vente. Le foyer a été sauvé du dehors ; le budget
 *   permanent ne peut pas compter dessus.
 */
export const REPLENISHMENT_KINDS = ['internal', 'external'] as const;
export type ReplenishmentKind = (typeof REPLENISHMENT_KINDS)[number];

/**
 * Sous-opération (D88) : une part du niveau qui la contient — l'opération, ou une autre
 * sous-opération (`parentId`) —, dans le signe de l'opération, qui peut à son tour se diviser.
 * Une ligne de ventilation de D10 et D27 en est une. Ce qu'elle ne porte pas (catégorie, tirelire,
 * renflouement), elle le prend du niveau qui la contient, de proche en proche ; ne comptent que
 * les sous-opérations qui ne se divisent plus (`countedLines`).
 *
 * Effet sur la tirelire (D19) : le montant sur le compte de l'opération ; pour un virement
 * interne, aussi son opposé sur le compte de contrepartie, ce qui déplace une composante sans
 * changer le solde.
 */
export interface SubOperation {
  id: Id;
  /** L'opération dont elle fait partie, à tout niveau. */
  operationId: Id;
  /** La sous-opération qui la contient ; absente, c'est l'opération elle-même. */
  parentId?: Id;
  categoryId?: Id;
  tirelireId?: Id;
  share: Share;
  /**
   * Cette sous-opération renfloue la tirelire au lieu de la faire vivre normalement (D49). Exclue des
   * moyennes du bilan, et comptée à part pour proposer un réajustement de la dotation.
   */
  replenishment?: ReplenishmentKind;
  /**
   * Date propre de la sous-opération (D88, #184) : elle compte à cette date dans la tirelire et la
   * catégorie qui valent pour elle, alors que le compte réel bouge à la date de l'opération. Absente,
   * elle prend celle du niveau qui la contient, de proche en proche, jusqu'à celle de l'opération.
   * Seul un lissage en écrit.
   */
  date?: ISODate;
  deletedAt?: string;
  /**
   * Ce que cette part porte et que seule une version plus récente comprend, tel que le fichier le garde : la
   * ventilation de son opération ne se redécoupe pas ici (D100, `protection.ts`). Rien d'autre que le dépôt n'en lit le
   * contenu ; une part neuve qui recopie celle-ci le garde.
   */
  fromNewer?: Record<string, string | number | null>;
}

/** Ligne fixe (raccourci de lecture). */
export function fixedShare(amount: Cents): Share {
  return { kind: 'fixed', amount };
}

// ---------------------------------------------------------------------------
// Réponse à un manque (D88, #184)
// ---------------------------------------------------------------------------

/**
 * La réponse de l'utilisateur au manque d'une échéance (principe 1.4, D88) : le lissage qu'il a
 * retenu, ou son refus. Une par échéance : elle désigne son échéance par le besoin et la date de
 * l'échéance, et son identifiant s'en tire (`shortfallAnswerId`), si bien que deux instances qui
 * répondent à la même échéance écrivent la même ligne — la synchronisation garde la plus récente et
 * montre l'autre comme un conflit (D58).
 *
 * - Lissage retenu : `operationId` désigne la saisie divisée en sous-opérations datées, qui comptent
 *   comme des dotations (`smoothingPatch`).
 * - Refus : pas d'`operationId`. Un refus n'est pas une opération : il ne paraît ni dans les
 *   opérations, ni dans le bilan, ni dans un solde.
 *
 * Tant qu'elle existe, la proposition de lisser ne revient pas. Un lissage dont la saisie est retirée
 * ne répond plus : la proposition revient.
 */
export interface ShortfallAnswer {
  id: Id;
  needId: Id;
  /** Date de l'échéance à laquelle elle répond. */
  dueDate: ISODate;
  /** La saisie du lissage retenu ; absente pour un refus. */
  operationId?: Id;
  deletedAt?: string;
}

/** Identifiant de la réponse à une échéance : le même sur toutes les instances. */
export function shortfallAnswerId(needId: Id, dueDate: ISODate): Id {
  return `reponse:${needId}:${dueDate}`;
}

// ---------------------------------------------------------------------------
// Paire dite distincte (D88, #578)
// ---------------------------------------------------------------------------

/**
 * Deux opérations importées qui se ressemblent et que l'utilisateur a dites différentes, ou que l'import sait
 * l'être : la paire ne se propose plus au rapprochement, sur aucune instance. Son identifiant se tire des deux
 * (`distinctPair`), si bien que deux instances qui répondent de même écrivent la même ligne (D58).
 */
export interface DistinctPair {
  id: Id;
  /** La plus petite des deux dans l'ordre du texte. */
  firstOperationId: Id;
  secondOperationId: Id;
  deletedAt?: string;
}

/** La paire que forment ces deux opérations, dans l'ordre et sous l'identifiant du format. */
export function distinctPair(a: Id, b: Id): DistinctPair {
  const [firstOperationId, secondOperationId] = a < b ? [a, b] : [b, a];
  return { id: `distinctes:${firstOperationId}:${secondOperationId}`, firstOperationId, secondOperationId };
}

// ---------------------------------------------------------------------------
// Réponse à une proposition d'ajustement (D96, #547)
// ---------------------------------------------------------------------------

/** Les propositions d'ajustement qui ont une réponse (D96, D98, #478, #748, #756), chacune par son code d'alerte. */
export const ADJUSTMENT_KINDS = ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut', 'recurringAdjustment', 'dueDateAdjustment', 'placementAdjustment', 'bufferFull', 'bufferSpent'] as const;
/** Celles dont la réponse se désigne par la tirelire (#748) ; la marge sous le coussin, par la période ; les autres, par le besoin. */
export const TIRELIRE_ADJUSTMENT_KINDS: readonly string[] = ['deficitCatchUp', 'recurringAdjustment', 'placementAdjustment'] satisfies AdjustmentKind[];
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];
/** Ce qu'une réponse dit de sa proposition : acceptée ou refusée. */
export const ADJUSTMENT_RESPONSES = ['accepted', 'refused'] as const;
export type AdjustmentResponse = (typeof ADJUSTMENT_RESPONSES)[number];

/**
 * La réponse de l'utilisateur à une proposition d'ajustement (D96, #547) : la première forme de la
 * réponse (glossaire), étendue. Une par proposition et par ce qu'elle concerne — le besoin pour la
 * provision à sa cible, l'objectif atteint, le versement, l'échéance payée à un autre montant et le matelas plein ou entamé ; la
 * tirelire pour le déficit, le besoin récurrent et le placement que le réel contredit ; la période
 * lue pour la marge sous le coussin —, d'identifiant tiré de là (`adjustmentAnswerId`), si bien que
 * deux instances qui répondent à la même proposition écrivent la même ligne (D58). Elle garde, comme
 * l'ordre gardé tel quel (D60), l'ampleur de la proposition au geste.
 *
 * Une acceptation écrite comme un lissage (D88) désigne sa saisie (`operationId`) ; une acceptation
 * écrite comme une nouvelle version d'un besoin (D50) n'en a pas ; un refus n'est pas une opération.
 */
export interface AdjustmentAnswer {
  id: Id;
  kind: AdjustmentKind;
  /** Le besoin concerné : provision, objectif, versement, échéance, matelas ; pour un déficit, le besoin qui le porte, s'il y en a un. */
  needId?: Id;
  /** La tirelire en déficit, ou celle dont le réel contredit la dotation ou le placement. */
  tirelireId?: Id;
  /** Le premier jour de la période lue, pour la marge sous le coussin. */
  periodStart?: ISODate;
  response: AdjustmentResponse;
  /** L'ampleur de la proposition au geste ; négative quand un refus porte sur une baisse (#748). */
  magnitude: Cents;
  /** La date de lecture au geste (D52). */
  date: ISODate;
  /** La saisie d'une acceptation écrite comme un lissage. */
  operationId?: Id;
  deletedAt?: string;
}

/** Identifiant de la réponse à une proposition d'ajustement : le même sur toutes les instances. */
export function adjustmentAnswerId(kind: AdjustmentKind, subject: Id | ISODate): Id {
  return `ajustement:${kind}:${subject}`;
}

// ---------------------------------------------------------------------------
// Règles (D23)
// ---------------------------------------------------------------------------

/**
 * Sélection d'une règle ou d'une action groupée : tous les critères renseignés doivent être
 * remplis. `labelPattern` est une expression régulière insensible à la casse, éprouvée sur le
 * libellé, le libellé normalisé et le détail.
 */
export interface AutomationSelection {
  labelPattern?: string;
  accountId?: Id;
  /** Bornes de montant, dans le signe de l'opération (−5000 à −1000 pour de grosses dépenses). */
  amountMin?: Cents;
  amountMax?: Cents;
  dateFrom?: ISODate;
  dateTo?: ISODate;
}

/**
 * Effet d'une règle sur l'état d'une opération (D23) :
 *  - `lock`      : verrouille, l'opération devient de la vérité ;
 *  - `reconcile` : la marque rapprochée, donc reprise à chaque passage ;
 *  - `none`      : ne touche pas à l'état — l'opération peut porter une classification tout en
 *                  restant non traitée, ce que l'interface doit savoir distinguer de « rien dessus » ;
 *  - `unlock`    : réservé aux actions groupées (D26), indisponible dans une règle.
 */
export type AutomationStateAction = 'lock' | 'reconcile' | 'none' | 'unlock';

/**
 * Action d'une règle : chaque champ est facultatif, et seuls les champs renseignés écrasent ce
 * qu'une règle moins prioritaire a posé. `allocation` remplace la ventilation entière, à tous ses
 * niveaux, par une seule division ; une part
 * variable la rend rejouable à montant inconnu d'avance (D27).
 */
/** Une part de la ventilation d'une action (D27) : une sous-opération sans identifiant. */
export interface AllocationLine {
  categoryId?: Id;
  tirelireId?: Id;
  share: Share;
}

export interface AutomationAction {
  categoryId?: Id;
  tirelireId?: Id;
  allocation?: AllocationLine[];
  oneOff?: boolean;
  /** Le libellé de l'utilisateur donné aux opérations importées (#1052, D23) : il les nomme, sans rien classer (D22). */
  userLabel?: string;
  state?: AutomationStateAction;
}

/**
 * Une règle est un automatisme, pas de la vérité : elle se rejoue à chaque passage sur les
 * opérations non verrouillées. Le `rank` tranche les désaccords — les règles s'appliquent du rang
 * le plus élevé au rang 1, la plus prioritaire écrivant en dernier. Il est stocké comme clé
 * triable (D31) plutôt que comme index, pour que deux appareils qui réordonnent en même temps
 * convergent au lieu de produire des doublons.
 *
 * Les périodes de validité rendent les règles rejouables dans l'ordre chronologique sur un
 * historique importé : une règle archivée (`validTo`) ne sélectionne plus rien après sa fin.
 */
export interface Automation {
  id: Id;
  name?: string;
  selection: AutomationSelection;
  action: AutomationAction;
  /** Clé de rang triable ; comparée en ordre lexicographique, l'identifiant tranche les égalités. */
  rank: string;
  /** Validité : bornes sur la date de l'opération, pas sur l'horloge. */
  validFrom?: ISODate;
  validTo?: ISODate;
  deletedAt?: string;
}

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

export interface Settings {
  /**
   * Jour du mois où commence la période budgétaire (1-31), D44. C'est un choix du foyer, pas une
   * propriété d'un compte : un compte vit avec ou sans paie. L'assistant propose de le caler sur le
   * jour du principal revenu, mais rien n'y oblige — `1` redonne le mois calendaire.
   */
  periodStartDay: number;
  /** Coussin minimum à laisser en non affecté sur le compte principal. */
  principalCushion: Cents;
  /** En dessous de ce montant, un écart de placement (D20) est « à surveiller » plutôt qu'« à faire ». */
  transferThreshold: Cents;
  /**
   * Pas d'arrondi d'un ordre permanent (D60) : on pose chez sa banque un montant rond, pas
   * 683,50 €. Le plan propose le multiple au-dessus de ce que le budget demande, et un ordre
   * arrondi au-dessus dans ce pas ne se signale pas — il couvre ce qui est demandé. `0` propose
   * le montant au centime près et signale alors tout écart.
   */
  orderRounding: Cents;
  /** Identifiant de cette instance, pour l'horloge logique : jamais écrit dans le fichier (D58). */
  siteId: string;
}

export const DEFAULT_SETTINGS: Settings = {
  periodStartDay: 1,
  principalCushion: 0,
  transferThreshold: 1000,
  orderRounding: 1000,
  siteId: 'local',
};

/** L'ensemble des données d'un foyer, tel que chargé en mémoire. */
/**
 * Un patron de rapport de l'utilisateur (#630, D101) : **lié**, il suit un patron de l'application
 * (`follows`) et ne garde que son nom et son périmètre ; **personnel**, il porte sa phrase et ses blocs.
 */
export interface ReportTemplate {
  id: Id;
  name: string;
  /** L'identifiant du patron de l'application qu'il suit ; il ne désigne pas une ligne du fichier. */
  follows?: string;
  description?: string;
  blocks?: Array<{ block: string; options?: Record<string, unknown> }>;
  /** Ce que le rapport lit ; absent, tout le projet. */
  scope?: { categories?: Id[]; tirelires?: Id[]; accounts?: Id[]; flows?: Id[] };
  deletedAt?: string;
}

export interface Ledger {
  accounts: Account[];
  tirelires: Tirelire[];
  needs: Need[];
  categories: Category[];
  plannedFlows: PlannedFlow[];
  operations: Operation[];
  subOperations: SubOperation[];
  /** Réponses aux manques des échéances (D88, #184). */
  shortfallAnswers: ShortfallAnswer[];
  /** Réponses aux propositions d'ajustement (D96, #547). */
  adjustmentAnswers: AdjustmentAnswer[];
  /** Paires d'opérations importées dites distinctes (D88, #578). */
  distinctPairs: DistinctPair[];
  automations: Automation[];
  importProfiles: ImportProfile[];
  reportTemplates: ReportTemplate[];
  settings: Settings;
  /** Ce que la banque annonce, lu sur cet appareil et gardé à côté du fichier (#1099) ; absent quand il n'y a rien. Jamais une ligne du fichier. */
  pending?: PendingReading[];
}

/** Une opération que la banque annonce sans l'avoir comptabilisée (D88, #1099) : elle compte dans le solde prévu, et nulle part ailleurs. */
export interface PendingOperation {
  date: ISODate;
  postingDate?: ISODate;
  label: string;
  details?: string;
  amount: Cents;
}

/** Les opérations en attente d'un compte, telles que sa dernière lecture les a rendues. */
export interface PendingReading {
  accountId: Id;
  /** Le jour de cette lecture, sur l'appareil qui l'a faite. */
  readOn: ISODate;
  operations: PendingOperation[];
}

export function emptyLedger(settings: Partial<Settings> = {}): Ledger {
  return {
    accounts: [],
    tirelires: [],
    needs: [],
    categories: [],
    plannedFlows: [],
    operations: [],
    subOperations: [],
    shortfallAnswers: [],
    adjustmentAnswers: [],
    distinctPairs: [],
    automations: [],
    importProfiles: [],
    reportTemplates: [],
    settings: { ...DEFAULT_SETTINGS, ...settings },
  };
}

/** Filtre les entités non supprimées. */
export function alive<T extends { deletedAt?: string }>(items: T[]): T[] {
  return items.filter((i) => !i.deletedAt);
}
