/**
 * La section Tirelires (#361, D94) et ce que l'écran Tirelires calculait lui-même (#544, D89, principe
 * 13) : la carte d'une tirelire et ses lignes de besoin, leur correction sur place, l'ajout d'un besoin
 * à une carte, le formulaire d'ajout d'une tirelire et ses lignes d'aide (#214), les raccourcis de
 * l'exemple (D46), le garnissage d'un projet vierge, le retrait ; et, pour l'écran, l'ordre des besoins
 * d'une carte, le filtre d'état à deux niveaux (D56), les cartes rangées par compte de placement, les
 * lignes qu'écrivent le panneau d'une tirelire et celui d'un besoin, la révision d'un besoin (D50), et
 * le flux qui paie une échéance.
 */
import { budgetSuggestions, suggestedNeed, suggestedTirelire, type TirelireSuggestion } from './suggestions.js';
import { aideBesoin, aideCourant, aideEpargne, aidePeriodique, recopieBesoin, recopieCourant, recopieEpargne, recopiePeriodique } from './aides.js';
import { addDays, longDate, maxDate, minDate } from './dates.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';
import { indexLedger, tirelireBalance, tirelireValidityState } from './balances.js';
import { formatCents } from './money.js';
import { askedRollover, declaredRollover, rolloversWith, sameRollover, sameRollovers } from './report.js';
import { touchedPast, touchedPastText, type TouchedFlow } from './passe-flux.js';
import { flowRemovalQuestionText, type FlowRemovalQuestion, type FlowRemovalWrite } from './ecran-flux.js';
import { readAlerts, tirelireShelfAccount } from './alertes.js';
import { closeNeed, correctOnce, dueDateFlowsOf, firstPeriodFrom, isOnce, onceDueDateFlow, onceValidity, readOnce, type OnceReading } from './depense-unique.js';
import { newNeedVersionId, writeNeed } from './version-besoin.js';
import { isSeasonal } from './saison.js';
import { incomesOfReserve, returnedIncomes, stillPays, stopSpreadAfter, withoutReserve, type CutIncome, type ReturnedIncomes } from './revenu-reparti.js';
import { closeFlow } from './version-flux.js';
import { keptInTirelire } from './lien-categorie.js';
import { ANNUAL_TOTAL_REFUSAL, annualTotalOf, readAnnualTotal, variableChargeTotal } from './charge-variable.js';
import {
  DEFAULT_PRIORITY,
  MAIN_ACCOUNT_ID,
  activeAt,
  alive,
  defaultOpeningAccount,
  dueDateFlowForNeed,
  flowTirelire,
  openingFollowingPlacement,
  openingTotal,
  singleOpening,
  stateShown,
  validityState,
  type Account,
  type Category,
  type Cents,
  type Id,
  type ISODate,
  type Ledger,
  type Need,
  type NeedKind,
  type OpeningPart,
  type PlacementPart,
  type PlannedFlow,
  type Rollover,
  type StateVisibility,
  type Tirelire,
  type ValidityState,
} from './model.js';
import { attachCharge, bufferCharges, readBufferProposal, secondBufferRefusal, withoutBuffer, type BufferProposal, type CoveredCharge } from './matelas.js';
import { added, closedAccountRefusal, refused, type Added, type SectionTarget } from './ecran-configuration.js';

/** Où la section Tirelires lit et écrit. */
export interface TirelireTarget extends SectionTarget {
  readonly asOf: ISODate;
  /** La date d'ouverture d'une tirelire et l'ancrage d'un besoin par période : le début de la période en cours. */
  periodStart(): ISODate;
  /** Le compte principal, où se rattache ce que rien d'autre ne place. */
  mainAccountId(): Id;
  /** Le flux est-il porté par le projet (#676) ? Absent : la destination est le projet, où ses opérations s'écrivent. */
  fluxEnregistre?(id: Id): boolean;
}

/** Le genre d'une tirelire de la section : budget par période, dépense à échéance, objectif d'épargne. */
export type TirelireGenre = 'everyday' | 'periodic' | 'savings';
export const NEED_KIND_OF_GENRE: Record<TirelireGenre, NeedKind> = { everyday: 'recurring', periodic: 'dueDate', savings: 'goal' };

/** Le genre d'une tirelire proposée : une échéance ou un matelas d'abord, puis un objectif, sinon un budget. */
export const tirelireGenreOf = (p: TirelireSuggestion): TirelireGenre =>
  p.needs.some((n) => n.kind === 'dueDate' || n.kind === 'buffer') ? 'periodic' : p.needs.some((n) => n.kind === 'goal') ? 'savings' : 'everyday';

/** Ce que saisit l'ajout d'un budget par période ; le report, tant qu'on n'y a pas touché, est celui de la ligne d'aide. */
export interface EverydayEntry {
  name: string;
  amount: Cents | undefined;
  keep?: boolean | undefined;
}
/** Une échéance se saisit par le montant de sa facture, ou par son total de l'année (#624). */
export type AmountBy = 'bill' | 'year';
/** Ce que saisit l'ajout d'une dépense à échéance ; un champ laissé à `undefined` prend la valeur de la ligne d'aide. */
export interface PeriodicEntry {
  name: string;
  amount: Cents | undefined;
  /** Ce que la saisie donne : le montant de la facture, par défaut, ou le total de l'année, pour des factures variables (#624). */
  amountBy?: AmountBy | undefined;
  annualTotal?: Cents | undefined;
  months?: number | undefined;
  /** Elle n'arrive qu'une fois, à `dueDate` (#592) : sans rythme, elle se répartit de la période en cours à celle de sa date. */
  once?: boolean | undefined;
  dueDate?: ISODate | '' | undefined;
  withFlow?: boolean | undefined;
  accountId?: Id | undefined;
}
/** Le refus d'un rythme, d'un total de l'année ou d'une date de validité donnés avec « Une seule fois » (#592). */
const ONCE_REFUSAL = 'Une dépense qui n’arrive qu’une fois se dit par son montant et sa date : ni rythme, ni total de l’année, ni dates de validité.';
/** Ce que saisit l'ajout d'un objectif d'épargne. */
export interface SavingsEntry {
  name: string;
  monthly: Cents | undefined;
  target?: Cents | undefined;
}

/** Ce que saisit « Prévoir un matelas » (D98, #757) : son montant pour l'année, la tirelire qui le porte ou le nom de celle qu'il crée, et les charges fixes à lui rattacher. */
export interface BufferEntry {
  amount: Cents | undefined;
  tirelireId?: Id | undefined;
  name?: string | undefined;
  flowIds: readonly Id[];
}
/** Le matelas écrit ; `detached` : les charges fixes de cette tirelire non retenues, qui s'en détachent. */
export type BufferWrite = { ok: true; needId: Id; tirelireId: Id; detached: Id[] } | { ok: false; message: string };

/** La tirelire que le formulaire d'ajout crée : ouverte à cette date, sans solde initial (D19, #483) ni placement (D38), gardant ou non ce qui n'est pas dépensé. */
export function newTirelire(id: Id, name: string, openingDate: ISODate, keep: boolean): Tirelire {
  return { id, name, placement: [], openingBalances: [], openingDate, rollover: [{ mode: keep ? 'unlimited' : 'none' }] };
}

/** Le placement et le solde initial qu'avait une tirelire avant qu'une réponse de « Où dort chaque tirelire ? » ne les remplace. */
export type PlacementDOrigine = Pick<Tirelire, 'placement' | 'openingBalances'>;

/**
 * La ligne qu'écrit « Où dort chaque tirelire ? » : son placement voulu (D38), tout sur un compte, rien
 * de déclaré, ou le placement d'origine sur plusieurs comptes rendu parts comprises (#955). Le montant « Déjà de côté » d'une tirelire que l'assistant crée (`nouvelle`, avec le
 * compte principal) suit le compte par défaut du placement préparé (#483, point 5) ; celui d'une
 * tirelire enregistrée reste sur ses comptes, l'écart se lit au suivi (D38).
 */
export function tirelirePlaceeSur(e: Tirelire, choix: Id | '' | PlacementDOrigine, nouvelle?: { principalId: Id }): Tirelire {
  if (typeof choix !== 'string') {
    // Le montant d'une tirelire nouvelle avait suivi le compte choisi : il revient sur celui d'origine.
    const [avant, ...autresAvant] = choix.openingBalances;
    const [actuel, ...autres] = e.openingBalances;
    const rendu = nouvelle && avant && actuel && !autresAvant.length && !autres.length;
    return { ...e, placement: choix.placement, openingBalances: rendu ? [{ accountId: avant.accountId, amount: actuel.amount }] : e.openingBalances };
  }
  const placement = choix ? [{ accountId: choix, share: { kind: 'variable' as const } }] : [];
  const openingBalances = nouvelle ? openingFollowingPlacement(e, placement, nouvelle.principalId) : e.openingBalances;
  return { ...e, placement, openingBalances };
}

/** La réponse à la question que pose la correction d'un besoin qui a un passé (#591) : depuis quand le changement vaut. */
export type PastAnswer = 'suivante' | 'aussi-le-passe';
/** La question : `from`, le premier jour d'où « à partir de » vaudrait ; sans lui, `stops`, le jour où le besoin s'arrête. */
export interface NeedQuestion {
  from?: ISODate;
  stops?: ISODate;
}
/** La correction d'une ligne de besoin : son montant (la mensualité d'un objectif), la cible d'un objectif, sa date. */
export interface NeedChange {
  amount?: Cents;
  target?: Cents;
  dueDate?: ISODate;
}
/** Ce que rend l'écriture d'une correction : `openedId`, la version ouverte par « à partir de la période suivante ». */
export type NeedWrite = { ok: true; openedId?: Id } | { ok: false; message: string; question?: NeedQuestion };
export const SANS_QUESTION = 'Ce geste ne pose pas la question : aucune réponse ne s’y donne.';
export const SANS_SUITE = '« À partir de la période suivante » ne s’offre pas pour cette correction : elle ne pose pas la question.';
const message = (r: NeedWrite): string => (r.ok ? '' : r.message);
const nonEcrit = (texte: string): NeedWrite => ({ ok: false, message: texte });

/** Ce que la question dit à l'utilisateur (#591, points 1 et 4). */
export function needQuestionText(q: NeedQuestion, quoi = 'Cet objectif'): string {
  return q.from
    ? `${quoi} compte déjà dans des périodes passées : le changement vaut-il à partir du ${longDate(q.from)}, ou aussi pour le passé ?`
    : `${quoi} compte déjà dans des périodes passées, et il s’arrête le ${longDate(q.stops!)} : le changement ne peut que corriger aussi le passé.`;
}

/** Le besoin avec la correction de sa ligne. */
export function needWithChange(n: Need, { amount, target, dueDate }: NeedChange): Need {
  return {
    ...n,
    ...(amount === undefined ? {} : n.kind === 'goal' ? { monthlyAmount: amount } : { amount }),
    ...(target === undefined ? {} : { amount: target }),
    ...(dueDate && n.periodicity ? { periodicity: { ...n.periodicity, anchorDate: dueDate } } : {}),
  };
}

/** Le genre, les montants, le rythme et la date : ce qui change ce qu'un besoin a doté (#591, point 1). */
function samePastFields(a: Need, b: Need): boolean {
  const p = a.periodicity;
  const q = b.periodicity;
  return a.kind === b.kind && a.amount === b.amount && a.monthlyAmount === b.monthlyAmount && p?.interval === q?.interval && p?.unit === q?.unit && p?.anchorDate === q?.anchorDate;
}

/** Le début de la période qui suit celle de la date de lecture. */
export function nextPeriodStart(ledger: Ledger, asOf: ISODate): ISODate {
  const { periodStartDay } = ledger.settings;
  return nextPeriod(budgetPeriodContaining(asOf, periodStartDay), periodStartDay).start;
}

/** Le besoin finit avant la période suivante : la suite n'est pas à lui (#591, points 4 et 6). */
export function endsBeforeNextPeriod(ledger: Ledger, n: Need, asOf: ISODate): boolean {
  return !!n.activeTo && n.activeTo < nextPeriodStart(ledger, asOf);
}

/**
 * Le besoin a un passé (#591) : il était en vigueur le premier jour d'au moins une période close — finie
 * avant celle de la date de lecture — que sa tirelire a dotée (D29, D50), quel que soit son montant.
 */
export function needHasPast(ledger: Ledger, n: Need, asOf: ISODate): boolean {
  const t = alive(ledger.tirelires).find((x) => x.id === n.tirelireId);
  if (!t) return false;
  const { periodStartDay } = ledger.settings;
  const premiere = firstPeriodFrom(n.activeFrom ? maxDate(n.activeFrom, t.openingDate) : t.openingDate, periodStartDay);
  return premiere.start < budgetPeriodContaining(asOf, periodStartDay).start && activeAt(n, premiere.start);
}

/**
 * La question que pose la correction d'un besoin (#591), ou rien si elle s'écrit sans question : un besoin
 * sans passé, une dépense unique, ou une correction qui ne change ni genre, ni montant, ni rythme, ni date.
 * `proposed` est la ligne à écrire ; `base`, le besoin tel qu'il se lirait de même sans rien changer.
 */
export function needQuestion(ledger: Ledger, asOf: ISODate, n: Need, proposed: Need, base: Need = n): NeedQuestion | undefined {
  if (samePastFields(base, proposed) || isOnce(n) || !needHasPast(ledger, n, asOf)) return undefined;
  if (endsBeforeNextPeriod(ledger, n, asOf)) return { stops: n.activeTo! };
  const suivante = nextPeriodStart(ledger, asOf);
  const from = proposed.activeFrom ? maxDate(proposed.activeFrom, suivante) : suivante;
  return proposed.activeTo && proposed.activeTo < from ? { stops: proposed.activeTo } : { from };
}

/** Le premier jour de la période en cours, à la date de lecture. */
export const currentPeriodStart = (ledger: Ledger, asOf: ISODate): ISODate => budgetPeriodContaining(asOf, ledger.settings.periodStartDay).start;

/** La tirelire a un passé (#677) : le premier jour d'au moins une période close tombe à son ouverture ou après, qu'elle ait eu des besoins alors ou non. */
function tirelireHasPast(ledger: Ledger, t: Tirelire, asOf: ISODate): boolean {
  return firstPeriodFrom(t.openingDate, ledger.settings.periodStartDay).start < currentPeriodStart(ledger, asOf);
}

/** Le début de validité d'un besoin qu'on ajoute (#677) : la période en cours sur une tirelire qui a un passé, aucun sinon. */
export function addedNeedStart(ledger: Ledger, tirelireId: Id, asOf: ISODate): ISODate | '' {
  const t = alive(ledger.tirelires).find((x) => x.id === tirelireId);
  return t && tirelireHasPast(ledger, t, asOf) ? currentPeriodStart(ledger, asOf) : '';
}

/** Ce que dit l'ajout d'un besoin qui doterait des périodes closes (#677). */
export const ADDED_NEED_PAST_NOTICE = 'Cet objectif comptera aussi dans des périodes passées.';

/** Un besoin ajouté avec cette validité doterait-il au moins une période close (#677) ? */
export function addedNeedReachesPast(ledger: Ledger, asOf: ISODate, tirelireId: Id, activeFrom: ISODate | '', activeTo: ISODate | '' = ''): boolean {
  const probe: Need = { id: '', tirelireId, kind: 'recurring', priority: 0, ...(activeFrom ? { activeFrom } : {}), ...(activeTo ? { activeTo } : {}) };
  return needHasPast(ledger, probe, asOf);
}

/** La réponse à la question que pose le retrait d'un besoin qui a un passé (#677). */
export type RemovalAnswer = 'arreter' | 'supprimer';
/**
 * La question d'un retrait : le solde de la tirelire à la date de lecture, avant et après la suppression ;
 * `end`, le dernier jour de la période en cours quand « Arrêter » s'offre ; sinon `stops`, le jour où le
 * besoin s'arrête ; `last`, son dernier besoin, que la suppression fait suivre de la tirelire. `incomes` : les
 * revenus répartis que l'arrêt du dernier versement d'une réserve rend au budget, à partir de `next`, ou, d'une
 * saison, arrête à `end` (D48). `returned`, pour un versement : ce que sa suppression rendrait au budget des périodes
 * closes, de ce qui en est allé à la réserve ; `sansPasse` : le besoin lui-même n'a pas de passé, et ne pose la question
 * que pour cela (#715). `flows`, pour le dernier besoin d'une tirelire : les autres flux prévus dont supprimer la
 * tirelire changerait le passé ; lui non plus n'a pas besoin d'un passé (#721).
 */
export interface RemovalQuestion {
  asOf: ISODate;
  before: Cents;
  after: Cents;
  end?: ISODate;
  stops?: ISODate;
  last: boolean;
  incomes?: { names: string[]; seasonal: string[]; next: ISODate };
  returned?: ReturnedIncomes;
  flows?: TouchedFlow[];
  sansPasse?: true;
}
/** Ce que rend un retrait : `cut`, les revenus que l'arrêt d'une réserve a coupés (#682). */
export type RemovalWrite = { ok: true; cut?: CutIncome[] } | { ok: false; message: string; question?: RemovalQuestion };
/**
 * La question d'un changement de report qui refait un solde passé (#677) : le solde à la date de lecture, avant et
 * après « Changer aussi le passé ». `from`, le premier jour d'où « à partir de » vaudrait (#680), absent quand la
 * date du solde initial change aussi le passé d'un flux ; `releases`, le report demandé libère ou plafonne.
 */
export interface RolloverQuestion {
  asOf: ISODate;
  before: Cents;
  after: Cents;
  from?: ISODate;
  releases: boolean;
}
/**
 * La question que pose l'écriture d'une tirelire (#677, #721) : le solde que refait son report, et `flows`, les flux dont
 * la date de son solde initial change le passé, chacun avec ses occurrences touchées. L'un des deux, ou les deux.
 */
export interface TirelireQuestion extends Partial<RolloverQuestion> {
  flows?: TouchedFlow[];
}
export type TirelireWrite = { ok: true } | { ok: false; message: string; question?: TirelireQuestion };
/** La question que pose la suppression d'une tirelire (#721) : les flux dont elle change le passé, prélèvements attendus compris. */
export interface TirelireRemovalQuestion {
  flows: TouchedFlow[];
}
export type TirelireRemovalWrite = { ok: true } | { ok: false; message: string; question?: TirelireRemovalQuestion };

/** Ce que l'arrêt d'un versement fait des revenus de sa réserve. */
function stoppedIncomesText(q: RemovalQuestion): string[] {
  if (!q.incomes || !q.end) return [];
  const { names, seasonal, next } = q.incomes;
  const { end } = q;
  return [
    ...names.map((n) => `L’arrêter rendra aussi le revenu « ${n} » au budget, entier, à partir du ${longDate(next)}.`),
    ...seasonal.map((n) => `L’arrêter arrêtera aussi le revenu saisonnier « ${n} » au ${longDate(end)}.`),
  ];
}

/** Ce que la question dit des revenus arrivés dans les périodes closes, et de ce que la suppression leur en rendrait (#715). */
function returnedTexts({ returned, sansPasse }: RemovalQuestion): { allee: string; rendue: string } {
  if (!returned) return { allee: '', rendue: '' };
  const { names, count, total } = returned;
  const noms = names.map((n) => `« ${n} »`);
  const revenus = noms.length > 1 ? `des revenus ${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : `du revenu ${noms[0]}`;
  return {
    allee: `${sansPasse ? 'Ce versement n’a encore compté dans aucune période passée, mais ce' : 'Ce'} qui est arrivé ${revenus} dans des périodes passées est allé à sa réserve.`,
    rendue: `Le supprimer, passé compris, rendrait ${count} occurrence${count > 1 ? 's' : ''} au budget de ces périodes, pour un montant prévu de ${formatCents(total)}.`,
  };
}

export function removalQuestionText(q: RemovalQuestion): string {
  const { allee, rendue } = returnedTexts(q);
  return [
    !q.sansPasse ? 'Cet objectif compte déjà dans des périodes passées.' : allee || 'Cet objectif n’a encore compté dans aucune période passée, mais des flux prévus de sa tirelire, si.',
    q.stops ? `${!q.sansPasse ? 'Il' : allee ? 'Ce versement' : 'Cet objectif'} s’arrête le ${longDate(q.stops)}.` : '',
    q.sansPasse ? '' : allee,
    ...stoppedIncomesText(q),
    rendue,
    `Le supprimer, passé compris, ferait passer le solde de la tirelire au ${longDate(q.asOf)} de ${formatCents(q.before)} à ${formatCents(q.after)}.`,
    q.last ? `C’est son dernier objectif : « Supprimer » emporte la tirelire${q.flows ? `, et change ce que des flux prévus comptent dans des périodes passées : ${touchedPastText(q.flows)}` : ''}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Ce que dit l'écriture d'une tirelire qui changerait le passé : son report, la date de son solde initial, ou les deux. */
export function tirelireQuestionText(q: TirelireQuestion): string {
  const { asOf, before, after, from, releases, flows } = q;
  return [
    asOf !== undefined && before !== undefined && after !== undefined
      ? [
          'Changer le report depuis l’ouverture de la tirelire refait des soldes passés.',
          from ? `À partir du ${longDate(from)}, il les garde${releases ? ', et ce qui est déjà de côté au-delà de ce que le nouveau report garde sera libéré à la fin de la période qui commence ce jour-là' : ''}.` : '',
          `Changer aussi le passé ferait passer son solde au ${longDate(asOf)} de ${formatCents(before)} à ${formatCents(after)}.`,
          flows ? 'Le report peut se dater en l’enregistrant seul, sans la date du solde initial.' : '',
        ]
          .filter(Boolean)
          .join(' ')
      : '',
    flows ? `Changer la date du solde initial change ce que des flux prévus comptent dans des périodes passées : ${touchedPastText(flows)}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Ce que dit la suppression d'une tirelire qui changerait le passé (#721). */
export const tirelireRemovalQuestionText = ({ flows }: TirelireRemovalQuestion): string =>
  `Supprimer cette tirelire emporte ses objectifs et ses prélèvements attendus, et change ce que des flux prévus comptent dans des périodes passées : ${touchedPastText(flows)}.`;

/**
 * La question que pose l'écriture de `row` sur la tirelire `current`, ou rien (#677) : son report, tel que la ligne
 * le dit, sans date et donc depuis l'ouverture, change le solde à la fin d'au moins une période close ou à la date de lecture. Sans période close depuis son
 * ouverture, rien.
 */
export function rolloverQuestion(ledger: Ledger, asOf: ISODate, current: Tirelire, row: Tirelire): RolloverQuestion | undefined {
  if (sameRollovers(current, row)) return undefined;
  const { periodStartDay } = ledger.settings;
  const enCours = currentPeriodStart(ledger, asOf);
  let p = budgetPeriodContaining(row.openingDate, periodStartDay);
  if (p.start >= enCours) return undefined;
  const fins: ISODate[] = [];
  for (; p.start < enCours; p = nextPeriod(p, periodStartDay)) fins.push(p.end);
  // Le report seul : le reste de la ligne est le même des deux côtés.
  const { rollover: _r, ...sans } = row;
  const ancienne: Tirelire = current.rollover ? { ...sans, rollover: current.rollover } : sans;
  const lire = (t: Tirelire) => {
    const idx = indexLedger({ ...ledger, tirelires: ledger.tirelires.map((x) => (x.id === t.id ? t : x)) });
    return (d: ISODate) => tirelireBalance(t, idx, d);
  };
  const avant = lire(ancienne);
  const apres = lire(row);
  if ([...fins, asOf].every((d) => avant(d) === apres(d))) return undefined;
  return {
    asOf,
    before: tirelireBalance(current, indexLedger(ledger), asOf),
    after: apres(asOf),
    from: nextPeriodStart(ledger, asOf),
    releases: declaredRollover(row).mode !== 'unlimited',
  };
}

export class TirelireSection {
  readonly #d: TirelireTarget;
  readonly #echeance: (id: Id | undefined) => void;
  /** `echeance` : prévenu de la dernière échéance qu'un geste enregistre, pour l'endroit qui annonce un manque (#184). */
  constructor(destination: TirelireTarget, echeance: (id: Id | undefined) => void = () => {}) {
    this.#d = destination;
    this.#echeance = echeance;
  }

  get accounts(): Account[] {
    return alive(this.#d.ledger.accounts);
  }
  get tirelires(): Tirelire[] {
    return alive(this.#d.ledger.tirelires);
  }
  get needs(): Need[] {
    return alive(this.#d.ledger.needs);
  }
  get flows(): PlannedFlow[] {
    return alive(this.#d.ledger.plannedFlows);
  }
  get categories(): Category[] {
    return alive(this.#d.ledger.categories);
  }
  nomDuCompte = (id?: string) => this.accounts.find((a) => a.id === id)?.name ?? '';
  compteNomme = (nom: string) => this.accounts.find((a) => a.name === nom)?.id;
  compteNommeOuPrincipal = (nom?: string) => (nom ? this.compteNomme(nom) : undefined) ?? this.#d.mainAccountId();

  /** Les tirelires d'un genre : celles qui en ont un besoin, chacune avec ses besoins de ce genre, dans l'ordre où ils sont venus. */
  parTirelire(genre: TirelireGenre): Array<{ t: Tirelire; besoins: Need[] }> {
    const kind = NEED_KIND_OF_GENRE[genre];
    // Un matelas couvre des charges : il se montre avec les échéances (D98, #757).
    const needs = this.needs.filter((n) => n.kind === kind || (kind === 'dueDate' && n.kind === 'buffer'));
    return this.tirelires.map((t) => ({ t, besoins: needs.filter((n) => n.tirelireId === t.id) })).filter((x) => x.besoins.length > 0);
  }
  /** Le total de l'année d'une charge à montant variable (#624) ; rien pour un autre besoin. */
  annualTotalOf = (n: Need) => variableChargeTotal(this.#d.ledger, n, this.#d.asOf);
  /** Les prélèvements attendus d'une échéance (D40, #592). */
  prelevementsDuBesoin = (n: Need) => dueDateFlowsOf(this.#d.ledger, n);
  /** Ce que demanderait une dépense unique, avant d'enregistrer ; rien tant qu'elle serait refusée (#592). */
  lectureUnique = (s: { amount: Cents | undefined; date: ISODate | ''; tirelireId?: Id | undefined }): OnceReading | undefined => {
    const r = readOnce(this.#d.ledger, this.#d.asOf, s.amount, s.date, s.tirelireId);
    return r.ok ? r.reading : undefined;
  };
  /** Les prélèvements attendus pour les échéances d'une tirelire : ses flux d'échéance (D40). */
  prelevementsDe = (t: Tirelire) => this.flows.filter((f) => f.kind === 'dueDate' && flowTirelire(f) === t.id);

  // --- Raccourcis de l'exemple (D43, D46) ---
  readonly propositions = budgetSuggestions();
  dejaPris = (nom: string) => this.flows.some((f) => f.name === nom) || this.tirelires.some((t) => t.name === nom);
  toutesLesTirelires = (genre: TirelireGenre) => this.propositions.tirelires.filter((x) => tirelireGenreOf(x) === genre);
  restantes = (genre: TirelireGenre) => this.toutesLesTirelires(genre).filter((x) => !this.dejaPris(x.name));
  /** Une tirelire de l'exemple, avec tous ses besoins, son report, son solde initial, son placement si le compte est ici, et le flux de chaque échéance. */
  appliquer = (p: TirelireSuggestion) => {
    const d = this.#d;
    const cree = suggestedTirelire(p, { id: d.newId(), newId: () => d.newId(), openingDate: d.periodStart(), principalId: d.mainAccountId(), compte: this.compteNomme });
    d.upsert('tirelires', cree.tirelire);
    for (const n of cree.needs) d.upsert('needs', n);
    this.#echeance(cree.needs.filter((n) => n.kind === 'dueDate').at(-1)?.id);
    for (const f of cree.flows) d.upsert('plannedFlows', f);
    // Les charges fixes de l'exemple que son matelas couvre s'y rattachent, si elles sont ici et ne dépendent d'aucun autre (#757).
    for (const f of this.flows.filter((f) => p.bufferCharges?.includes(f.name) && !f.bufferTirelireId)) {
      const r = attachCharge(d.ledger, f.id, cree.tirelire.id);
      if (r.ok) d.upsert('plannedFlows', r.row);
    }
  };
  garnir(genre: TirelireGenre) {
    this.restantes(genre).forEach(this.appliquer);
  }

  // --- Lignes d'aide (#214) ---
  get aideBudget() {
    return aideCourant(this.restantes('everyday'), this.toutesLesTirelires('everyday'), this.#d.asOf);
  }
  get aideEcheance() {
    return aidePeriodique(this.restantes('periodic'), this.toutesLesTirelires('periodic'), this.#d.asOf);
  }
  get aideObjectif() {
    return aideEpargne(this.restantes('savings'), this.toutesLesTirelires('savings'), this.#d.asOf);
  }
  readonly aideBesoinAjoute = aideBesoin();
  gardeBudget(keep?: boolean): boolean {
    return keep ?? this.aideBudget?.keep ?? false;
  }
  evEcheance(s: Partial<PeriodicEntry> = {}): { months: number; dueDate: ISODate | ''; withFlow: boolean; accountId: Id } {
    const a = this.aideEcheance;
    return {
      months: s.months ?? a?.months ?? 12,
      dueDate: s.dueDate ?? a?.dueDate ?? '',
      withFlow: s.withFlow ?? a?.withFlow ?? true,
      accountId: s.accountId ?? this.compteNommeOuPrincipal(a?.accountName),
    };
  }

  // --- Création ---
  #nouvelleTirelire(nom: string, garde: boolean): Id {
    const id = this.#d.newId();
    this.#d.upsert('tirelires', newTirelire(id, nom, this.#d.periodStart(), garde));
    return id;
  }
  /** Ajoute un budget par période ; la saisie qui recopie sa ligne d'aide fait ce que fait son raccourci. Rend le refus, ou rien. */
  addEveryday(s: EverydayEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à ce budget.');
    if (s.amount === undefined || s.amount <= 0) return refused('Indiquez un montant par période.');
    const ligne = this.aideBudget;
    const garde = this.gardeBudget(s.keep);
    if (ligne && recopieCourant({ name, amount: s.amount, keep: garde }, ligne)) return this.appliquer(ligne.ligne), added(true);
    const tirelireId = this.#nouvelleTirelire(name, garde);
    this.#d.upsert('needs', {
      id: this.#d.newId(),
      tirelireId,
      kind: 'recurring',
      amount: s.amount,
      periodicity: { interval: 1, unit: 'month' as const, anchorDate: this.#d.periodStart() },
      priority: DEFAULT_PRIORITY.recurring,
    } satisfies Need);
    return added(false);
  }
  /**
   * Ajoute une dépense à échéance, avec ou sans son flux. Donnée par son total de l'année, son montant
   * en est la moyenne par facture, et son flux est marqué variable (#624). « Une seule fois », elle se
   * répartit jusqu'à sa date, et ne recopie jamais la ligne d'aide (#592). Rend le refus, ou rien.
   */
  addPeriodic(s: PeriodicEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à cette dépense.');
    const ev = this.evEcheance(s);
    if (s.once) return this.#addOnce(name, s, ev);
    const mois = Math.max(1, ev.months || 1);
    const parAn = s.amountBy === 'year';
    const amount = parAn ? readAnnualTotal(s.annualTotal, mois)?.amount : s.amount;
    if (amount === undefined || amount <= 0) return refused(parAn ? ANNUAL_TOTAL_REFUSAL : 'Indiquez le montant de la facture.');
    if (!ev.dueDate) return refused('Indiquez la date de la prochaine échéance.');
    if (ev.withFlow) {
      const refus = closedAccountRefusal(this.#d.ledger, this.#d.asOf, ev.accountId);
      if (refus) return refused(refus);
    }
    const ligne = this.aideEcheance;
    if (
      ligne &&
      !parAn &&
      recopiePeriodique({ name, amount, months: mois, dueDate: ev.dueDate, withFlow: ev.withFlow, accountId: ev.accountId }, ligne, this.compteNommeOuPrincipal(ligne.accountName))
    )
      return this.appliquer(ligne.ligne), added(true);
    const tirelireId = this.#nouvelleTirelire(name, true);
    const besoinId = this.#d.newId();
    this.#echeance(besoinId);
    this.#d.upsert('needs', {
      id: besoinId,
      tirelireId,
      kind: 'dueDate',
      amount,
      periodicity: { interval: mois, unit: 'month' as const, anchorDate: ev.dueDate },
      priority: DEFAULT_PRIORITY.dueDate,
    } satisfies Need);
    if (ev.withFlow) {
      this.#d.upsert('plannedFlows', {
        id: this.#d.newId(),
        name,
        kind: 'dueDate',
        amount: -amount,
        ...(parAn ? { variable: true } : {}),
        accountId: ev.accountId || this.#d.mainAccountId(),
        action: { tirelireId },
        periodicity: { interval: mois, unit: 'month' as const, anchorDate: ev.dueDate },
        dateWindowDays: 7,
      } satisfies PlannedFlow);
    }
    return added(false);
  }
  #addOnce(name: string, s: PeriodicEntry, ev: { dueDate: ISODate | ''; withFlow: boolean; accountId: Id }): Added {
    if (s.months !== undefined || s.amountBy === 'year') return refused(ONCE_REFUSAL);
    const lue = readOnce(this.#d.ledger, this.#d.asOf, s.amount, ev.dueDate);
    if (!lue.ok) return refused(lue.message);
    const refus = ev.withFlow ? closedAccountRefusal(this.#d.ledger, this.#d.asOf, ev.accountId) : '';
    if (refus) return refused(refus);
    const besoin: Need = {
      id: this.#d.newId(),
      tirelireId: this.#nouvelleTirelire(name, true),
      kind: 'dueDate',
      amount: s.amount!,
      ...onceValidity(lue.reading, ev.dueDate as ISODate),
      priority: DEFAULT_PRIORITY.dueDate,
    };
    this.#echeance(besoin.id);
    this.#d.upsert('needs', besoin);
    if (ev.withFlow) this.#d.upsert('plannedFlows', onceDueDateFlow(this.#d.ledger, besoin, this.#d.newId(), ev.accountId || this.#d.mainAccountId()));
    return added(false);
  }
  /** Ajoute un objectif d'épargne. Rend le refus, ou rien. */
  addSavings(s: SavingsEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à cet objectif.');
    if (s.monthly === undefined || s.monthly <= 0) return refused('Indiquez combien mettre de côté par période.');
    const ligne = this.aideObjectif;
    if (ligne && recopieEpargne({ name, monthly: s.monthly, target: s.target }, ligne)) return this.appliquer(ligne.ligne), added(true);
    const tirelireId = this.#nouvelleTirelire(name, true);
    this.#d.upsert('needs', {
      id: this.#d.newId(),
      tirelireId,
      kind: 'goal',
      monthlyAmount: s.monthly,
      priority: DEFAULT_PRIORITY.goal,
      ...(s.target !== undefined && s.target > 0 ? { amount: s.target } : {}),
    } satisfies Need);
    return added(false);
  }
  /**
   * Un besoin par période de plus sur une carte (D28, #344) : en vigueur dès la période en cours, avec
   * la priorité par défaut ; qui recopie sa ligne d'aide fait ce que fait le raccourci de ce besoin
   * (#214). Rend le refus, ou rien.
   */
  addNeedTo(t: Tirelire, s: { name: string; amount: Cents | undefined }): Added {
    const nom = s.name.trim();
    if (!nom) return refused('Donnez un nom à cet objectif.');
    if (s.amount === undefined || s.amount <= 0) return refused('Indiquez un montant par période, en positif.');
    const aide = this.aideBesoinAjoute;
    // Sur une tirelire qui a un passé, il compte à partir de la période en cours (#677).
    const debut = addedNeedStart(this.#d.ledger, t.id, this.#d.asOf);
    if (aide && recopieBesoin({ name: nom, amount: s.amount }, aide)) {
      const copie = suggestedNeed(aide.ligne, { id: this.#d.newId(), tirelireId: t.id });
      this.#d.upsert('needs', debut ? { ...copie, activeFrom: copie.activeFrom ? maxDate(copie.activeFrom, debut) : debut } : copie);
    } else
      this.#d.upsert('needs', {
        id: this.#d.newId(),
        tirelireId: t.id,
        kind: 'recurring',
        name: nom,
        amount: s.amount,
        periodicity: { interval: 1, unit: 'month' as const, anchorDate: this.#d.periodStart() },
        priority: DEFAULT_PRIORITY.recurring,
        ...(debut ? { activeFrom: debut } : {}),
      } satisfies Need);
    return added(false);
  }

  // --- Le matelas (D98, #757) ---
  /** Les charges qu'aucun matelas ne couvre, et celui qui se propose ; rien quand toutes en ont un. */
  matelasAPrevoir = (): BufferProposal | undefined => readBufferProposal(this.#d.ledger, this.#d.asOf);
  /** Ce que couvre un matelas : les échéances de sa tirelire et les charges fixes rattachées ; à venir, ce qu'il couvrira, clos, ce qu'il couvrait. */
  chargesCouvertes = (n: Need): CoveredCharge[] => bufferCharges(this.#d.ledger, n, this.#d.asOf);
  /**
   * « Prévoir un matelas » : le crée dans la tirelire choisie, ou dans une nouvelle, et lui rattache les
   * charges fixes retenues. Une charge proposée encore rattachée à cette tirelire, celle d'un matelas qui
   * a pris fin, s'en détache si elle n'est pas retenue : il ne couvre que ce qu'on a retenu. Un refus
   * n'écrit rien. Sur une tirelire qui a un passé, il compte à partir de la période en cours (#677).
   */
  prevoirMatelas(s: BufferEntry): BufferWrite {
    const non = (message: string): BufferWrite => ({ ok: false, message });
    const d = this.#d;
    const ici = s.tirelireId === undefined ? undefined : this.tirelires.find((t) => t.id === s.tirelireId);
    if (s.tirelireId !== undefined && !ici) return non('Tirelire introuvable.');
    const nom = (s.name ?? '').trim();
    if (!ici && !nom) return non('Donnez un nom à la tirelire qui portera le matelas.');
    if (!ici && !s.flowIds.length) return non('Retenez au moins une charge fixe : une nouvelle tirelire n’a pas d’échéance à couvrir.');
    const tirelire = ici ?? newTirelire(d.newId(), nom, d.periodStart(), true);
    const debut = ici ? addedNeedStart(d.ledger, ici.id, d.asOf) : '';
    const panneau: NeedPanel = { ...newNeedPanel(d.periodStart(), debut), ...needKindDefaults('buffer'), kind: 'buffer', amount: s.amount };
    const r = saveNeedPanel({ id: d.newId(), tirelireId: tirelire.id }, panneau, { ledger: d.ledger, asOf: d.asOf });
    if (!r.ok) return non(r.message);
    const avec = ici ? d.ledger : { ...d.ledger, tirelires: [...d.ledger.tirelires, tirelire] };
    const flux: PlannedFlow[] = [];
    for (const id of new Set(s.flowIds)) {
      const f = attachCharge(avec, id, tirelire.id);
      if (!f.ok) return non(f.message);
      flux.push(f.row);
    }
    const proposees = new Set(this.matelasAPrevoir()?.charges.map((c) => c.id));
    const aDetacher = this.flows.filter((f) => f.bufferTirelireId === tirelire.id && proposees.has(f.id) && !s.flowIds.includes(f.id));
    flux.push(...aDetacher.map(withoutBuffer));
    if (!ici) d.upsert('tirelires', tirelire);
    d.upsert('needs', r.row);
    for (const f of flux) d.upsert('plannedFlows', f);
    return { ok: true, needId: r.row.id, tirelireId: tirelire.id, detached: aDetacher.map((f) => f.id) };
  }

  // --- Correction sur place ---
  editTirelireName(t: Tirelire, v: string): void {
    if (v.trim() && v.trim() !== t.name) this.#d.upsert('tirelires', { ...t, name: v.trim() });
  }
  /** Le nom propre d'un besoin ; vidé, le besoin reprend celui de sa tirelire. */
  editNeedOwnName(n: Need, v: string): void {
    const nom = v.trim();
    if (nom === (n.name ?? '')) return;
    const { name: _ancien, ...sans } = n;
    this.#d.upsert('needs', nom ? { ...n, name: nom } : sans);
  }
  /**
   * Ce qui y est déjà mis de côté, jamais négatif (#483, point 4) : tant que le solde initial porte
   * sur un seul compte au plus, le montant s'écrit sur ce compte, ou sur le compte par défaut s'il
   * n'en porte aucun ; sur plusieurs comptes, il ne se modifie pas ici, mais par le panneau de la
   * tirelire. Rend le refus, ou rien.
   */
  editOpeningBalance(t: Tirelire, c: Cents): string {
    if (c < 0) return 'Le solde initial d’une tirelire ne peut pas être négatif.';
    if (c === openingTotal(t)) return '';
    const openingBalances = singleOpening(t, c, this.#d.mainAccountId());
    if (!openingBalances) return 'Déjà de côté sur plusieurs comptes : il se modifie par le panneau de la tirelire (« Modifier »).';
    this.#d.upsert('tirelires', { ...t, openingBalances });
    return '';
  }
  /** Le solde initial porte sur plusieurs comptes : la carte le montre sans le laisser modifier (#483, point 4). */
  openingOnSeveralAccounts(t: Tirelire): boolean {
    return t.openingBalances.length > 1;
  }
  /** Le montant ou la date d'une dépense unique : sa répartition se refait, et son prélèvement suit (#592, point 6). Rend le refus, ou rien. */
  #corrigerUnique(n: Need, change: { amount?: Cents; date?: ISODate }): string {
    const r = correctOnce(this.#d.ledger, n, change);
    if (!r.ok) return r.message;
    if (r.need !== n) this.#d.upsert('needs', r.need);
    for (const f of r.flows) this.#d.upsert('plannedFlows', f);
    return '';
  }
  /**
   * La correction d'une ligne de besoin — montant ou mensualité, cible, date —, en une fois (#591). Une
   * dépense unique se corrige sur place ; un autre besoin qui a un passé attend la réponse : sans elle, rien
   * ne s'écrit et la question est rendue.
   */
  correctNeed(n: Need, change: NeedChange, answer?: PastAnswer): NeedWrite {
    if (change.amount !== undefined && change.amount < 0) return nonEcrit('Le montant d’un objectif ne peut pas être négatif.');
    if (n.kind === 'buffer' && change.amount === 0) return nonEcrit('Le montant d’un matelas pour l’année est positif ; pour ne plus rien y mettre, arrêtez sa part.');
    if (change.target !== undefined && change.target < 0) return nonEcrit('La cible d’un objectif d’épargne ne peut pas être négative.');
    if (isOnce(n)) {
      if (answer === 'suivante') return nonEcrit(SANS_SUITE);
      let actuel = n;
      for (const c of [change.amount === undefined ? undefined : { amount: change.amount }, change.dueDate ? { date: change.dueDate } : undefined]) {
        if (!c) continue;
        const refus = this.#corrigerUnique(actuel, c);
        if (refus) return nonEcrit(refus);
        actuel = this.needs.find((x) => x.id === n.id) ?? actuel;
      }
      return { ok: true };
    }
    const proposed = needWithChange(n, change);
    if (samePastFields(n, proposed) && answer !== 'suivante') return { ok: true };
    return this.#ecrire(n, proposed, n, answer);
  }
  /** Ce besoin a-t-il un passé (#591) ? */
  hasPast = (n: Need): boolean => needHasPast(this.#d.ledger, n, this.#d.asOf);
  /** Ce que demande la correction d'une ligne avant sa réponse ; rien si elle s'écrit sans question (#591). */
  needQuestionFor(n: Need, change: NeedChange): NeedQuestion | undefined {
    return needQuestion(this.#d.ledger, this.#d.asOf, n, needWithChange(n, change));
  }
  /** Ce que demande le panneau d'un besoin à « Enregistrer », `row` étant la ligne qu'il écrirait (#591). */
  panelQuestionFor(n: Need, row: Need): NeedQuestion | undefined {
    return needQuestion(this.#d.ledger, this.#d.asOf, n, row, this.#enPanneau(n));
  }
  /** Écrit la ligne du panneau d'un besoin enregistré (hors dépense unique), avec la réponse quand la question se pose (#591). */
  saveNeedRow(n: Need, row: Need, answer?: PastAnswer): NeedWrite {
    return this.#ecrire(n, row, this.#enPanneau(n), answer);
  }
  /** Le besoin tel que son panneau l'écrirait sans rien changer : un rythme d'un an s'y écrit en douze mois. */
  #enPanneau(n: Need): Need {
    const r = saveNeedPanel(n, needPanelFields(n, this.#d.asOf));
    return r.ok ? r.row : n;
  }
  #ecrire(n: Need, proposed: Need, base: Need, answer: PastAnswer | undefined): NeedWrite {
    const question = needQuestion(this.#d.ledger, this.#d.asOf, n, proposed, base);
    const second = this.#secondMatelas(n, proposed, question, answer);
    if (second) return nonEcrit(second);
    if (!question) {
      if (answer === 'suivante') return nonEcrit(SANS_SUITE);
      writeNeed(this.#d, n, proposed);
      return { ok: true };
    }
    if (!answer) return { ok: false, message: needQuestionText(question), question };
    if (answer === 'aussi-le-passe') {
      writeNeed(this.#d, n, proposed);
      return { ok: true };
    }
    const { from } = question;
    if (!from) return { ok: false, message: needQuestionText(question), question };
    const veille = addDays(from, -1);
    const openedId = newNeedVersionId(this.#d.ledger, n.id, from);
    this.#d.upsert('needs', closeNeed(this.#d.ledger, n, n.activeTo ? minDate(n.activeTo, veille) : veille));
    this.#d.upsert('needs', { ...proposed, id: openedId, activeFrom: from });
    return { ok: true, openedId };
  }
  /**
   * Le refus d'un second matelas (D98), selon ce qui s'écrira. Deux matelas nés de deux instances se
   * chevauchent déjà : à partir de la période suivante, seule compte la version qui s'ouvre ; sans question,
   * une ligne qui n'allonge pas sa validité n'ajoute aucun chevauchement.
   */
  #secondMatelas(n: Need, proposed: Need, question: NeedQuestion | undefined, answer: PastAnswer | undefined): string {
    const { ledger } = this.#d;
    if (question?.from && answer !== 'aussi-le-passe') {
      const veille = addDays(question.from, -1);
      const needs = ledger.needs.map((x) => (x.id === n.id ? { ...x, activeTo: x.activeTo ? minDate(x.activeTo, veille) : veille } : x));
      return secondBufferRefusal({ needs, tirelires: ledger.tirelires }, { ...proposed, id: '', activeFrom: question.from });
    }
    const allonge = (!!n.activeFrom && (proposed.activeFrom ?? '') < n.activeFrom) || (!!n.activeTo && (!proposed.activeTo || proposed.activeTo > n.activeTo));
    if (!question && n.kind === 'buffer' && !allonge) return '';
    return secondBufferRefusal(ledger, proposed);
  }
  /** Le montant d'un besoin — la mensualité d'un objectif. Rend le refus, ou la question sans réponse, ou rien. */
  editNeedAmount(n: Need, c: Cents, answer?: PastAnswer): string {
    return message(this.correctNeed(n, { amount: c }, answer));
  }
  /** La cible d'un objectif. Rend le refus, ou la question sans réponse, ou rien. */
  editNeedTarget(n: Need, c: Cents, answer?: PastAnswer): string {
    return message(this.correctNeed(n, { target: c }, answer));
  }
  /** L'échéance d'un besoin. Rend le refus d'une date avant le début d'une dépense unique, la question sans réponse, ou rien. */
  editNeedDueDate(n: Need, v: ISODate, answer?: PastAnswer): string {
    if (!v || !n.periodicity || v === n.periodicity.anchorDate) return '';
    return message(this.correctNeed(n, { dueDate: v }, answer));
  }
  /**
   * Garder ou non ce qui n'est pas dépensé ; la question d'abord quand un solde passé en change (#677). Redemander
   * le dernier report déclaré n'écrit rien : un report plafonné garde son plafond.
   */
  editRollover(t: Tirelire, keep: boolean, answer?: PastAnswer): TirelireWrite {
    return this.saveTirelireRow(t, this.#gardant(t, keep), answer);
  }
  /** Ce que demande la case « garder » avant sa réponse, ou rien. */
  rolloverQuestionFor(t: Tirelire, keep: boolean): TirelireQuestion | undefined {
    return this.rowQuestionFor(t, this.#gardant(t, keep));
  }
  /** La tirelire avec le report que demande la case, sans date ; la même si elle le déclare déjà. */
  #gardant(t: Tirelire, keep: boolean): Tirelire {
    const demande = askedRollover(t, keep, currentPeriodStart(this.#d.ledger, this.#d.asOf));
    return demande ? { ...t, rollover: [demande] } : t;
  }
  /** Ce que demande l'écriture de cette ligne de tirelire avant sa réponse ; rien si elle s'écrit sans question : son report (#677), et la date de son solde initial (#721). */
  rowQuestionFor(current: Tirelire, row: Tirelire): TirelireQuestion | undefined {
    const report = rolloverQuestion(this.#d.ledger, this.#d.asOf, current, row);
    const flows = row.openingDate === current.openingDate ? [] : this.#passeTouche(this.#essai((d) => d.upsert('tirelires', row)));
    if (!flows.length) return report;
    // Avec la date du solde initial, « à partir de » ne s'offre pas (#680, point 8).
    const { from: _from, ...sansDate } = report ?? {};
    return { ...sansDate, flows };
  }
  /** Le grand livre que laisserait un geste, sans rien écrire dans le vrai. */
  #essai(geste: (d: TirelireTarget) => void): Ledger {
    const { ledger, asOf } = this.#d;
    const essai = { ...ledger } as unknown as Record<string, Array<{ id: Id }>>;
    geste({
      ...this.#d,
      ledger: essai as unknown as Ledger,
      asOf,
      upsert: (key, row) => void (essai[key] = [...essai[key]!.filter((x) => x.id !== row.id), row]),
      remove: (key, id) => void (essai[key] = essai[key]!.filter((x) => x.id !== id)),
    } as TirelireTarget);
    return essai as unknown as Ledger;
  }
  /** Les flux dont le passé changerait avec ce grand livre ; dans l'assistant, ceux que le projet porte (#676, point 8). */
  #passeTouche(apres: Ledger): TouchedFlow[] {
    return touchedPast(this.#d.ledger, apres, this.#d.asOf, (id) => this.#d.fluxEnregistre?.(id) !== false);
  }
  /**
   * Écrit la ligne d'une tirelire, avec la réponse quand la question se pose (#677, #721). « Suivante » date le report
   * demandé, à la suite de ceux d'avant ; sinon la ligne s'écrit telle quelle, son report valant aussi pour le passé (#680).
   */
  saveTirelireRow(current: Tirelire, row: Tirelire, answer?: PastAnswer): TirelireWrite {
    const question = this.rowQuestionFor(current, row);
    if (question && (!answer || (answer === 'suivante' && !question.from))) return { ok: false, message: tirelireQuestionText(question), question };
    if (answer && !question) return { ok: false, message: SANS_QUESTION };
    if (answer === 'suivante') this.#d.upsert('tirelires', { ...row, rollover: rolloversWith(current, declaredRollover(row), question!.from!) });
    else if (row !== current) this.#d.upsert('tirelires', row);
    return { ok: true };
  }
  /** La question que pose ne plus attendre le prélèvement de cette échéance : les occurrences closes qu'il emporterait, sans pouvoir l'arrêter (#721) ; ou rien. */
  prelevementQuestionFor(n: Need): FlowRemovalQuestion | undefined {
    const siens = this.prelevementsDuBesoin(n);
    const flows = this.#passeTouche(this.#essai((d) => siens.forEach((f) => d.remove('plannedFlows', f.id))));
    if (!flows.length) return undefined;
    const somme = (de: (f: TouchedFlow) => number) => flows.reduce((x, f) => x + de(f), 0);
    return { ...(flows.length > 1 ? { flows: flows.length } : {}), count: somme((f) => f.count), total: somme((f) => f.total) };
  }
  /** Attendre un prélèvement pour une échéance, ou ne plus l'attendre : le flux d'échéance se crée ou se retire ; qui a un passé attend « supprimer » (#721). */
  editPrelevement(t: Tirelire, n: Need, attendu: boolean, answer?: RemovalAnswer): FlowRemovalWrite {
    const question = attendu ? undefined : this.prelevementQuestionFor(n);
    if (question && answer !== 'supprimer') return { ok: false, message: flowRemovalQuestionText(question), question };
    if (answer && !question) return { ok: false, message: SANS_QUESTION };
    if (attendu) this.#attendre(t, n);
    else for (const f of this.prelevementsDuBesoin(n)) this.#d.remove('plannedFlows', f.id);
    return { ok: true };
  }
  #attendre(t: Tirelire, n: Need): void {
    if (this.prelevementsDuBesoin(n).length || !n.periodicity) return;
    if (isOnce(n)) return this.#d.upsert('plannedFlows', onceDueDateFlow(this.#d.ledger, n, this.#d.newId(), this.#d.mainAccountId()));
    this.#d.upsert('plannedFlows', {
      id: this.#d.newId(),
      name: t.name,
      kind: 'dueDate',
      amount: -(n.amount ?? 0),
      accountId: this.#d.mainAccountId(),
      action: { tirelireId: t.id },
      periodicity: { ...n.periodicity },
      dateWindowDays: 7,
    } satisfies PlannedFlow);
  }

  // --- Retrait ---
  /** La question que pose la suppression d'une tirelire (#721), ou rien si elle ne change le passé d'aucun flux. */
  tirelireRemovalQuestionFor(t: Tirelire): TirelireRemovalQuestion | undefined {
    const flows = this.#passeTouche(this.#essai((d) => new TirelireSection(d).#retirerTirelire(t)));
    return flows.length ? { flows } : undefined;
  }
  /** Supprime une tirelire ; si le passé d'un flux en change, elle attend « supprimer », et sans cette réponse rien ne s'écrit (#721). */
  removeTirelire(t: Tirelire, answer?: RemovalAnswer): TirelireRemovalWrite {
    const question = this.tirelireRemovalQuestionFor(t);
    if (question && answer !== 'supprimer') return { ok: false, message: tirelireRemovalQuestionText(question), question };
    if (answer && !question) return { ok: false, message: SANS_QUESTION };
    this.#retirerTirelire(t);
    return { ok: true };
  }
  /** Retire une tirelire, ses besoins et ses flux d'échéance ; les catégories qui la désignaient se gardent sans (D32, I3), et un revenu réparti qu'elle recevait ne la désigne plus (#587), ni un flux qui l'a gardée d'avant un changement de sa catégorie (#684) ; les charges fixes que couvrait son matelas s'en détachent (D98). */
  #retirerTirelire(t: Tirelire): void {
    const d = this.#d;
    this.#neRepartitPlus([...incomesOfReserve(d.ledger, t), ...keptInTirelire(d.ledger, t.id)], t.id);
    for (const f of this.prelevementsDe(t)) d.remove('plannedFlows', f.id);
    for (const n of this.needs.filter((n) => n.tirelireId === t.id)) d.remove('needs', n.id);
    for (const c of this.categories.filter((c) => c.tirelireId === t.id)) {
      const { tirelireId: _retiree, ...sans } = c;
      d.upsert('categories', sans);
    }
    for (const f of alive(d.ledger.plannedFlows).filter((f) => f.bufferTirelireId === t.id)) d.upsert('plannedFlows', withoutBuffer(f));
    d.remove('tirelires', t.id);
  }
  /** Ces flux n'envoient plus rien à cette tirelire : ils comptent de nouveau dans leur période. */
  #neRepartitPlus(revenus: PlannedFlow[], tirelireId: Id): void {
    for (const f of revenus) this.#d.upsert('plannedFlows', withoutReserve(f, tirelireId));
  }
  /**
   * La question que pose le retrait d'un besoin, ou rien : un besoin sans passé se retire comme avant (#677), sauf un
   * versement dont le retrait rendrait au budget une occurrence d'une période close allée à sa réserve (#715), et le
   * dernier d'une tirelire, qui l'emporte, si le passé d'un flux en change (#721).
   */
  removalQuestionFor(n: Need): RemovalQuestion | undefined {
    const { ledger, asOf } = this.#d;
    const t = this.tirelires.find((e) => e.id === n.tirelireId);
    const passe = needHasPast(ledger, n, asOf);
    const last = !this.needs.some((x) => x.tirelireId === n.tirelireId && x.id !== n.id);
    if (!t || (!passe && !last && n.kind !== 'payout')) return undefined;
    const essai = this.#essai((d) => new TirelireSection(d).#retirer(n));
    const returned = n.kind === 'payout' ? returnedIncomes(ledger, essai, t, asOf, (f) => this.#d.fluxEnregistre?.(f.id) !== false) : undefined;
    // Ce que la question dit déjà des revenus d'une réserve ne se redit pas.
    const flows = last ? this.#passeTouche(essai).filter((f) => !(returned && f.income)) : [];
    if (!passe && !returned && !flows.length) return undefined;
    const reste = alive(essai.tirelires).find((x) => x.id === t.id);
    const arret = !isOnce(n) && !endsBeforeNextPeriod(ledger, n, asOf);
    const periode = budgetPeriodContaining(asOf, ledger.settings.periodStartDay);
    const revenus = arret ? this.#revenusArretes(n, periode.end) : [];
    const saisons = revenus.filter((f) => isSeasonal(ledger, f));
    return {
      asOf,
      before: tirelireBalance(t, indexLedger(ledger), asOf),
      after: reste ? tirelireBalance(reste, indexLedger(essai), asOf) : 0,
      last,
      ...(arret ? { end: periode.end } : n.activeTo ? { stops: n.activeTo } : {}),
      ...(revenus.length
        ? { incomes: { names: revenus.filter((f) => !saisons.includes(f)).map((f) => f.name), seasonal: saisons.map((f) => f.name), next: nextPeriod(periode, ledger.settings.periodStartDay).start } }
        : {}),
      ...(returned ? { returned } : {}),
      ...(flows.length ? { flows } : {}),
      ...(passe ? {} : { sansPasse: true as const }),
    };
  }
  /** Les revenus répartis que l'arrêt de ce versement à `end` laisserait dans une réserve qui ne verse plus rien ; aucun si un autre versement continue. */
  #revenusArretes(n: Need, end: ISODate): PlannedFlow[] {
    const t = this.tirelires.find((e) => e.id === n.tirelireId);
    if (!t || n.kind !== 'payout' || stillPays(this.#d.ledger, n, this.#d.asOf)) return [];
    return incomesOfReserve(this.#d.ledger, t).filter((f) => !f.activeTo || f.activeTo > end);
  }
  /**
   * Retire un besoin. Qui a un passé attend sa réponse (#677) : « arreter » le clôt à la fin de la période en
   * cours — le dernier d'une tirelire clôt avec lui ses prélèvements attendus, la tirelire reste ; le dernier
   * versement d'une réserve arrête la répartition de ses revenus à partir de la période suivante (#682), et un revenu saisonnier avec lui (D48) ;
   * un versement qui n'a encore rien versé à cette date se retire, au lieu de se clore avant son début (#715) —,
   * « supprimer » l'emporte, passé compris.
   */
  removeNeed(n: Need, answer?: RemovalAnswer): RemovalWrite {
    const question = this.removalQuestionFor(n);
    if (!question) {
      if (answer) return { ok: false, message: SANS_QUESTION };
      this.#retirer(n);
      return { ok: true };
    }
    if (!answer || (answer === 'arreter' && !question.end)) return { ok: false, message: removalQuestionText(question), question };
    if (answer === 'supprimer') this.#retirer(n);
    else {
      const cut = this.#arreter(n, question.end!, question.last);
      if (cut.length) return { ok: true, cut };
    }
    return { ok: true };
  }
  #arreter(n: Need, end: ISODate, dernier: boolean): CutIncome[] {
    const t = this.tirelires.find((e) => e.id === n.tirelireId)!;
    const revenus = this.#revenusArretes(n, end);
    const coupes: CutIncome[] = [];
    const saisons = new Set(revenus.filter((f) => isSeasonal(this.#d.ledger, f)).map((f) => f.id));
    const premiere = firstPeriodFrom(n.activeFrom ? maxDate(n.activeFrom, t.openingDate) : t.openingDate, this.#d.ledger.settings.periodStartDay);
    if (premiere.start > end) this.#d.remove('needs', n.id);
    else writeNeed(this.#d, n, closeNeed(this.#d.ledger, n, n.activeTo ? minDate(n.activeTo, end) : end));
    for (const f of revenus) {
      if (saisons.has(f.id)) this.#d.upsert('plannedFlows', { ...f, activeTo: end });
      else {
        const coupe = stopSpreadAfter(this.#d, f, t.id, end);
        if (coupe) coupes.push(coupe);
      }
    }
    if (!dernier) return coupes;
    for (const f of this.prelevementsDe(t)) {
      const clos = closeFlow(f, end);
      if (clos !== f) this.#d.upsert('plannedFlows', clos);
    }
    return coupes;
  }
  /**
   * Retire un besoin, passé compris ; le dernier d'une tirelire emporte la tirelire ; une dépense unique, son prélèvement qu'aucune
   * opération n'a repris (#592) ; le versement d'une réserve, la répartition des revenus qu'elle reçoit (#587).
   */
  #retirer(n: Need): void {
    const t = this.tirelires.find((e) => e.id === n.tirelireId);
    if (t && !this.needs.some((x) => x.tirelireId === n.tirelireId && x.id !== n.id)) return this.#retirerTirelire(t);
    if (isOnce(n)) for (const f of this.prelevementsDuBesoin(n)) if (!alive(this.#d.ledger.operations).some((o) => o.plannedFlowId === f.id)) this.#d.remove('plannedFlows', f.id);
    if (t && n.kind === 'payout' && !stillPays(this.#d.ledger, n, this.#d.asOf)) this.#neRepartitPlus(incomesOfReserve(this.#d.ledger, t), t.id);
    this.#d.remove('needs', n.id);
  }
}

/** Les besoins d'une carte : en vigueur d'abord, puis à venir, puis clos, chacun dans l'ordre de ses priorités. */
export function tirelireNeeds(ledger: Ledger, t: Tirelire, asOf: ISODate): Need[] {
  const rang = (n: Need) => (activeAt(n, asOf) ? 0 : n.activeFrom && asOf < n.activeFrom ? 1 : 2);
  return alive(ledger.needs)
    .filter((n) => n.tirelireId === t.id)
    .sort((a, b) => rang(a) - rang(b) || a.priority - b.priority || (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
}

/**
 * Le filtre d'état de l'écran Tirelires (D56), à deux niveaux : une tirelire est retenue si son propre
 * état est allumé, ou si l'un de ses besoins l'est ; ses besoins, chacun par son état. Le compte d'un
 * interrupteur : les cartes qu'il fait apparaître à lui seul.
 */
export function tirelireFilter(ledger: Ledger, visibility: StateVisibility, asOf: ISODate) {
  const idx = indexLedger(ledger);
  const tirelires = alive(ledger.tirelires);
  const needsOf = (e: Tirelire) => tirelireNeeds(ledger, e, asOf);
  const porte = (e: Tirelire, s: ValidityState) => tirelireValidityState(e, idx, asOf) === s || needsOf(e).some((n) => validityState(n, asOf) === s);
  const needsShown = (e: Tirelire) => needsOf(e).filter((n) => stateShown(visibility, validityState(n, asOf)));
  const visible = (e: Tirelire) => stateShown(visibility, tirelireValidityState(e, idx, asOf)) || needsShown(e).length > 0;
  const counts: Record<ValidityState, number> = {
    active: tirelires.filter((e) => porte(e, 'active')).length,
    upcoming: tirelires.filter((e) => porte(e, 'upcoming')).length,
    closed: tirelires.filter((e) => porte(e, 'closed')).length,
  };
  return { needsOf, needsShown, visible, counts, hidden: tirelires.length - tirelires.filter(visible).length };
}

/**
 * Les cartes rangées par compte de placement : sous son premier compte de placement, à défaut le
 * compte principal (D38, D29) ; à part, celles dont le compte où elles se rangent n'existe plus
 * (#463). Seules les cartes que `visible` retient.
 */
export function tirelireShelves(ledger: Ledger, asOf: ISODate, visible: (t: Tirelire) => boolean = () => true): { byAccount: Array<{ account: Account; tirelires: Tirelire[] }>; orphans: Tirelire[] } {
  const tirelires = alive(ledger.tirelires);
  const sansCompte = new Set(readAlerts(ledger, { today: asOf }, ['orphanTirelire']).map((a) => a.tirelireId));
  return {
    byAccount: alive(ledger.accounts)
      .map((account) => ({ account, tirelires: tirelires.filter((e) => tirelireShelfAccount(ledger, e) === account.id && visible(e)) }))
      .filter((g) => g.tirelires.length > 0),
    orphans: tirelires.filter((e) => sansCompte.has(e.id) && visible(e)),
  };
}

/** Une ligne du solde initial d'une tirelire, telle qu'un panneau la saisit (D19, #483) : un compte et un montant, `undefined` s'il est illisible. */
export interface OpeningLine {
  accountId: Id | '';
  amount: Cents | undefined;
}

/**
 * Ce qu'enregistrent les lignes du solde initial, ou ce qui l'empêche, avec la ligne fautive : une
 * ligne sans compte, deux lignes sur le même compte, un montant illisible (#483). Une ligne à 0 ne
 * s'enregistre pas.
 */
export function readOpeningLines(lines: OpeningLine[]): { ok: true; parts: OpeningPart[] } | { ok: false; message: string; line: number } {
  const parts: OpeningPart[] = [];
  const vus = new Set<string>();
  for (const [line, l] of lines.entries()) {
    if (!l.accountId) return { ok: false, message: 'Chaque ligne du solde initial vise un compte.', line };
    if (vus.has(l.accountId)) return { ok: false, message: 'Deux lignes du solde initial visent le même compte : une seule par compte.', line };
    vus.add(l.accountId);
    if (l.amount === undefined) return { ok: false, message: 'Solde initial invalide.', line };
    if (l.amount !== 0) parts.push({ accountId: l.accountId, amount: l.amount });
  }
  return { ok: true, parts };
}

/** Le panneau d'une tirelire (D20, D29) : placement voulu, solde initial par compte (#483) et sa date, report. */
export interface TirelirePanel {
  placement: Array<{ accountId: Id | ''; share: PlacementPart['share'] }>;
  /** Le solde initial, une ligne par compte. */
  openingBalances: OpeningLine[];
  openingDate: ISODate;
  rollover: 'none' | 'unlimited' | 'capped';
  rolloverMonths: number;
}

/** Le panneau tel qu'il s'ouvre : sans solde initial, une ligne à 0 sur le compte par défaut (`defaultOpeningAccount`) du compte principal `principalId`. */
export function tirelirePanelFields(e: Tirelire, principalId: Id = MAIN_ACCOUNT_ID): TirelirePanel {
  const report = declaredRollover(e);
  return {
    placement: e.placement.map((p) => ({ accountId: p.accountId, share: { ...p.share } })),
    openingBalances: e.openingBalances.length ? e.openingBalances.map((p) => ({ accountId: p.accountId, amount: p.amount })) : [{ accountId: defaultOpeningAccount(e.placement, principalId), amount: 0 }],
    openingDate: e.openingDate,
    rollover: report.mode,
    rolloverMonths: report.mode === 'capped' ? report.months : 3,
  };
}

/** La ligne qu'écrit le panneau d'une tirelire, depuis la tirelire telle qu'elle est ; ou son refus. Un compte clos qu'elle ne désignait pas est refusé (D56). */
export function saveTirelirePanel(ledger: Ledger, asOf: ISODate, current: Tirelire, form: TirelirePanel): { ok: true; row: Tirelire } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  if (form.placement.filter((p) => p.share.kind === 'variable').length > 1) return non('Une seule ligne « le reste » : les autres doivent porter un montant ou un pourcentage.');
  if (form.placement.some((p) => !p.accountId)) return non('Chaque ligne de placement vise un compte.');
  const solde = readOpeningLines(form.openingBalances);
  if (!solde.ok) return non(solde.message);
  const deja = current.placement.map((p) => p.accountId);
  for (const p of form.placement) {
    const clos = closedAccountRefusal(ledger, asOf, p.accountId, ...deja);
    if (clos) return non(clos);
  }
  const dejaSolde = current.openingBalances.map((p) => p.accountId);
  for (const p of solde.parts) {
    const clos = closedAccountRefusal(ledger, asOf, p.accountId, ...dejaSolde);
    if (clos) return non(clos);
  }
  const report: Rollover = form.rollover === 'capped' ? { mode: 'capped', months: Math.max(1, form.rolloverMonths || 1) } : { mode: form.rollover };
  return {
    ok: true,
    row: {
      ...current,
      placement: form.placement.map((p) => ({ accountId: p.accountId as Id, share: p.share })),
      openingBalances: solde.parts,
      openingDate: form.openingDate,
      // Le dernier report déclaré, redemandé, laisse la liste telle qu'elle est (#680, point 9).
      ...(sameRollover(report, declaredRollover(current)) ? {} : { rollover: [report] }),
    },
  };
}

/** Le panneau d'un besoin (D28, D50) : genre, nom, montants, rythme, échéance, priorité, validité. */
export interface NeedPanel {
  name: string;
  kind: NeedKind;
  /** `undefined` : absent ou illisible. */
  amount: Cents | undefined;
  /** Pour une échéance : saisie par son montant, par défaut, ou par son total de l'année (#624). */
  amountBy?: AmountBy | undefined;
  annualTotal?: Cents | undefined;
  interval: number;
  /** Une échéance qui n'arrive qu'une fois, à `anchorDate` (#592) : le panneau ne demande alors ni rythme ni validité. Un choix de la déclaration, qui ne change pas ensuite. */
  once?: boolean | undefined;
  anchorDate: ISODate;
  monthlyAmount: Cents | undefined;
  priority: number;
  activeFrom: ISODate | '';
  activeTo: ISODate | '';
}

/** Ce que le panneau pose quand le genre change : la priorité par défaut, et le rythme du genre. */
export function needKindDefaults(kind: NeedKind): { priority: number; interval: number } {
  return { priority: DEFAULT_PRIORITY[kind], interval: kind === 'dueDate' || kind === 'payout' || kind === 'buffer' ? 12 : 1 };
}

/** Le panneau d'ajout d'un besoin sur une tirelire : un besoin par période, à la priorité de son genre, ancré à la date de lecture, à partir de `activeFrom` (`addedNeedStart`, #677). */
export function newNeedPanel(asOf: ISODate, activeFrom: ISODate | '' = ''): NeedPanel {
  return { name: '', kind: 'recurring', amount: undefined, interval: 1, anchorDate: asOf, monthlyAmount: undefined, priority: DEFAULT_PRIORITY.recurring, activeFrom, activeTo: '' };
}

export function needPanelFields(n: Need, asOf: ISODate): NeedPanel {
  const annualTotal = n.kind === 'dueDate' && !isOnce(n) && n.amount !== undefined ? annualTotalOf(n.amount, n.periodicity) : undefined;
  return {
    name: n.name ?? '',
    kind: n.kind,
    amount: n.amount,
    ...(annualTotal !== undefined ? { annualTotal } : {}),
    // Le panneau écrit un rythme en mois : une échéance d'un an s'y lit douze mois.
    interval: n.periodicity ? n.periodicity.interval * (n.periodicity.unit === 'year' ? 12 : 1) : n.kind === 'dueDate' ? 12 : 1,
    anchorDate: n.periodicity?.anchorDate ?? asOf,
    monthlyAmount: n.monthlyAmount,
    ...(isOnce(n) ? { once: true } : {}),
    priority: n.priority,
    activeFrom: n.activeFrom ?? '',
    activeTo: n.activeTo ?? '',
  };
}

/**
 * La ligne qu'écrit le panneau d'un besoin — nouveau ou corrigé —, ou son refus. Une dépense unique
 * (#592) se déclare et se corrige à une date de lecture, dans le projet `ici` : son prélèvement qui la
 * suit est rendu dans `flows`.
 */
export function saveNeedPanel(base: { id: Id; tirelireId: Id }, form: NeedPanel, ici?: { ledger: Ledger; asOf: ISODate }): { ok: true; row: Need; flows?: PlannedFlow[] } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  if (form.kind === 'dueDate' && ici) {
    const actuel = alive(ici.ledger.needs).find((n) => n.id === base.id);
    if (actuel?.kind === 'dueDate' && isOnce(actuel) !== !!form.once) return non('« Une seule fois » ne se change pas après coup : retirez cette dépense, et déclarez-la à nouveau.');
    if (form.once) return saveOncePanel(base, form, ici, actuel);
  }
  const interval = Math.max(1, form.interval || 1);
  const row: Need = { id: base.id, tirelireId: base.tirelireId, kind: form.kind, priority: form.priority || DEFAULT_PRIORITY[form.kind] };
  if (form.name.trim()) row.name = form.name.trim();
  if (form.activeFrom) row.activeFrom = form.activeFrom;
  if (form.activeTo) row.activeTo = form.activeTo;
  if (row.activeFrom && row.activeTo && row.activeFrom > row.activeTo) return non('La fin de validité est avant le début.');
  if (form.kind === 'goal') {
    if (form.monthlyAmount === undefined) return non('Montant par période invalide.');
    row.monthlyAmount = form.monthlyAmount;
    if (form.amount !== undefined) row.amount = form.amount;
    return { ok: true, row };
  }
  if (form.kind === 'buffer') {
    // D98 : le montant pour l'année est aussi le plafond ; la part en est le douzième, ou 0, arrêtée.
    if (form.amount === undefined || form.amount <= 0) return non('Indiquez le montant du matelas pour l’année, en positif.');
    if (form.monthlyAmount) return non('La part d’un matelas est le douzième de son montant, ou 0 pour l’arrêter : elle ne se choisit pas.');
    row.amount = form.amount;
    row.periodicity = { interval: 12, unit: 'month', anchorDate: form.anchorDate };
    if (form.monthlyAmount === 0) row.monthlyAmount = 0;
    // Un besoin déjà enregistré se juge à l'écriture (`saveNeedRow`), selon la date d'où vaut le changement.
    const second = ici && !ici.ledger.needs.some((n) => n.id === base.id) && secondBufferRefusal(ici.ledger, row);
    return second ? non(second) : { ok: true, row };
  }
  const parAn = form.kind === 'dueDate' && form.amountBy === 'year';
  const amount = parAn ? readAnnualTotal(form.annualTotal, interval)?.amount : form.amount;
  if (amount === undefined)
    return non(parAn ? ANNUAL_TOTAL_REFUSAL : form.kind === 'dueDate' ? 'Montant de l’échéance invalide.' : form.kind === 'recurring' ? 'Montant par période invalide.' : 'Montant à reverser invalide.');
  row.amount = amount;
  row.periodicity = { interval, unit: 'month', anchorDate: form.anchorDate };
  return { ok: true, row };
}

/** Le panneau d'une dépense unique : déclarée, elle se répartit jusqu'à sa date ; corrigée, sa répartition se refait et son prélèvement suit (#592, points 1, 2 et 6). */
function saveOncePanel(base: { id: Id; tirelireId: Id }, form: NeedPanel, { ledger, asOf }: { ledger: Ledger; asOf: ISODate }, actuel: Need | undefined): { ok: true; row: Need; flows: PlannedFlow[] } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  const unique = actuel && isOnce(actuel) ? actuel : undefined;
  const porte = unique ? needPanelFields(unique, asOf) : { interval: form.interval, activeFrom: '', activeTo: '' };
  if (form.amountBy === 'year' || form.interval !== porte.interval || form.activeFrom !== porte.activeFrom || form.activeTo !== porte.activeTo) return non(ONCE_REFUSAL);
  if (form.amount === undefined || form.amount <= 0) return non('Indiquez le montant de la dépense.');
  const nom = form.name.trim();
  const champs = { kind: form.kind, priority: form.priority || DEFAULT_PRIORITY.dueDate, ...(nom ? { name: nom } : {}) };
  if (unique) {
    const r = correctOnce(ledger, unique, { amount: form.amount, ...(form.anchorDate ? { date: form.anchorDate } : {}) });
    if (!r.ok) return non(r.message);
    const { name: _ancien, ...sans } = r.need;
    return { ok: true, row: { ...sans, ...champs }, flows: r.flows };
  }
  const lue = readOnce(ledger, asOf, form.amount, form.anchorDate, base.tirelireId);
  if (!lue.ok) return non(lue.message);
  return { ok: true, row: { id: base.id, tirelireId: base.tirelireId, amount: form.amount, ...champs, ...onceValidity(lue.reading, form.anchorDate) }, flows: [] };
}

/**
 * Le geste « Réviser » s'offre-t-il pour ce besoin ? En vigueur, qui se répète — une dépense unique se
 * corrige sur place, car la rouvrir demanderait de nouveau son montant entier (D50 amendée, #592) —, et qui
 * ne finit pas avant la période suivante, déjà révisé par exemple (#591, point 6).
 */
export function revisable(n: Need, asOf: ISODate, ledger?: Ledger): boolean {
  return activeAt(n, asOf) && !isOnce(n) && !(ledger && endsBeforeNextPeriod(ledger, n, asOf));
}

/**
 * Le geste « Réviser » (D50) : changer un budget, c'est clore l'ancien besoin à la fin de la période
 * en cours et en ouvrir un semblable au début de la suivante — qui garde sa fin de validité (#591) —,
 * jamais éditer le montant en place.
 */
export function reviseNeed(ledger: Ledger, n: Need, asOf: ISODate, id?: Id): { closed: Need; opened: Need } {
  const startDay = ledger.settings.periodStartDay;
  const courante = budgetPeriodContaining(asOf, startDay);
  const suivante = nextPeriod(courante, startDay);
  return { closed: closeNeed(ledger, n, n.activeTo ? minDate(n.activeTo, courante.end) : courante.end), opened: { ...n, id: id ?? newNeedVersionId(ledger, n.id, suivante.start), activeFrom: suivante.start } };
}

/** Le flux qui paie une échéance le jour venu ; `null` si aucun ne la paie ; rien pour un autre besoin. */
export function dueDatePaidBy(ledger: Ledger, n: Need, asOf: ISODate): PlannedFlow | null | undefined {
  if (n.kind !== 'dueDate') return undefined;
  return dueDateFlowForNeed(n, dueDateFlowsOf(ledger, n), isOnce(n) ? n.activeTo! : asOf) ?? null;
}
