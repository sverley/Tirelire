/**
 * Ce que le réel dit du budget devient une proposition (D96, #478) : une provision qui a déjà sa cible,
 * un objectif atteint, une réserve qui ne tiendra pas, le déficit d'une tirelire, une marge déclarée
 * sous le coussin. Chacune dit ce qu'elle propose de changer, avec son montant et sa date.
 *
 * Le seuil de D96 : un écart qui gêne fait naître sa proposition dès qu'il se lit ; un écart qui ne
 * gêne pas « dure » quand il se constate au début de la période lue et au début de la précédente —
 * deux périodes de suite. Sans période précédente depuis l'ouverture de la tirelire, il ne dure pas.
 *
 * Les soldes et les retenus lus sont ceux du solde prévu (D88), au début de chaque période : le réel,
 * les saisies, et les opérations prévues qui comptent (`withPlannedOperations`) — sur un compte sans
 * suivi (U1), à leur date ; sur un compte suivi, une occurrence attendue, non reçue ne compte pas. Le
 * plan de la période où l'on lit, lui, lit ses soldes sur le seul réel : une proposition qui le lirait
 * proposerait d'arrêter une provision déjà dépensée.
 *
 * Rien ne s'écrit (I10) : le grand livre reçu n'est pas modifié, et ce qui est rendu se recalcule à
 * chaque lecture. L'accepter ou la refuser, et la réponse qui s'enregistre, sont dans `ajustements.ts`
 * (#547).
 */
import type { Cents, Id, ISODate, Ledger, Need, Tirelire } from './model.js';
import { alive, monthsOf, needActive, needName } from './model.js';
import { rolloverOn } from './report.js';
import { indexLedger, tirelireTimeline, type LedgerIndex, type PeriodSnapshot } from './balances.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod, periodsUntil, previousPeriod, type Period } from './periods.js';
import { addDays, addMonths } from './dates.js';
import { tirelirePath, withPlannedOperations } from './forecast.js';
import { passagesBelowZero, bilanPeriods, readReserves, reserveCycleEnd, reserveOutlook } from './reserves.js';
import { isVariableCharge } from './charge-variable.js';
import { isOnce } from './depense-unique.js';
import { divideCents } from './money.js';
import { payoutsAt, readSeason, seasonMonthsLabel, seasonalIncome, type SeasonRef } from './saison.js';
import type { Plan } from './plan.js';
import { gardeParEtat } from './lecture-gardee.js';

/** Ce qu'une proposition concerne : un besoin, et sa tirelire. */
export interface ProposalNeed {
  needId: Id;
  needName: string;
  tirelireId: Id;
  tirelireName: string;
}

/** Une provision qui a sa cible deux périodes de suite : suspendre sa dotation pendant `periods` périodes (point 3) ; jamais dans une tirelire qui porte une charge à montant variable (#624). */
export interface ProvisionAtTargetProposal extends ProposalNeed {
  /** Sa croisière, par période. */
  cruise: Cents;
  /** Son retenu au début de la période lue, sur le solde prévu. */
  held: Cents;
  target: Cents;
  /** La date de son échéance. */
  dueDate: ISODate;
  /** `E` : ce qu'elle aurait de trop à son échéance, retenu + croisière × périodes jusqu'à l'échéance − cible. */
  excess: Cents;
  /** `s` : le nombre de périodes de dotation suspendues, `E` divisé par la croisière, arrondi à l'entier inférieur. */
  periods: number;
  /** Le premier jour de la période suivante, où la suspension commence. */
  from: ISODate;
  /** Le premier jour de la période où la dotation reprend ; absent d'une dépense unique, que rien ne dote après sa date (#592). */
  resumesOn?: ISODate;
}

/** Un objectif atteint deux périodes de suite : l'arrêter, ou en relever la cible (point 4, D60). */
export interface GoalReachedProposal extends ProposalNeed {
  cruise: Cents;
  held: Cents;
  target: Cents;
  /** Le premier jour de la période suivante, d'où l'arrêt vaudrait. */
  from: ISODate;
}

/** Une réserve qui ne tiendra pas : ajuster la part du versement (point 5, D48). */
export interface PayoutAdjustmentProposal extends ProposalNeed {
  /** La part déclarée, par période. */
  declaredPart: Cents;
  /**
   * La part proposée, par période : la plus grande des deux qui tiennent (#665, point 7) — celle qui garde
   * le solde prévu positif ou nul jusqu'à la fin de l'horizon, et celle qui tient sur un cycle ; zéro si aucune.
   */
  proposedPart: Cents;
  /** Le nombre de mois de sa périodicité, douze sans périodicité. */
  periodicityMonths: number;
  /** Le montant déclaré que donne la part proposée pour sa périodicité : la part × le nombre de mois. */
  proposedAmount: Cents;
  /** Le premier jour de la période suivante, d'où la part proposée se verse. */
  from: ISODate;
  /** La fin de l'horizon : la veille de la prochaine occurrence de sa périodicité, ou douze mois. */
  horizonEnd: ISODate;
  /** La date où le solde prévu de la tirelire passe sous zéro. */
  shortfallDate: ISODate;
  /** Le point le plus bas de ce solde prévu dans l'horizon, et sa date. */
  lowest: { date: ISODate; amount: Cents };
  /** Aucune part ne tient, ni jusqu'à la fin de l'horizon, ni sur un cycle : le manque demeure, même à la part proposée. */
  shortfallRemains: boolean;
  /** Elle vient d'une saison finie qui a donné moins que son total déclaré (#626, point 7) : ce total se ramène à ce qu'il était moins ce qui a manqué. */
  season?: SeasonShortfall;
}

/** La saison finie dont il a manqué de l'argent, et ce que l'accepter change du revenu (#626, point 7). */
export interface SeasonShortfall extends SeasonRef {
  flowId: Id;
  flowName: string;
  /** Ses mois, en toutes lettres : « de mai à août ». */
  months: string;
  received: Cents;
  declared: Cents;
  missing: Cents;
  /** Le total de l'année déclaré, et celui qui se propose, tel que le montant d'un mois le donne. */
  annualTotal: Cents;
  proposedAnnualTotal: Cents;
  /** Le montant d'un mois qu'écrit l'acceptation, dans le revenu. */
  proposedMonth: Cents;
  /** Rien n'a été reçu : l'accepter arrête le revenu et son versement ce jour-là, la fin de la période en cours. */
  stopsOn?: ISODate;
}

/** Une tirelire « remise à zéro » dans la période qui commence ce jour-là (D05, #680) : la fin de la période efface son déficit, qui ne se rattrape pas (D96, #666). */
export function wipesDeficit(e: Tirelire, periodStart: ISODate): boolean {
  return rolloverOn(e, periodStart).mode === 'none';
}

/** Le déficit d'une tirelire, qui gêne ou qui dure : le rattraper, comme une part de lissage (point 6, D53, D88). */
export interface DeficitProposal {
  tirelireId: Id;
  tirelireName: string;
  /** Le besoin qui porte le déficit (D29) ; absent d'une tirelire sans besoin en vigueur. */
  needId?: Id;
  needName?: string;
  /** Le déficit au début de la période lue, en positif : le montant de la part proposée. */
  deficit: Cents;
  /** La date de la part : le premier jour de la période suivante. */
  date: ISODate;
  /** Pourquoi elle naît : il gêne — le solde, dotations et lissages décidés de la période compris, reste négatif —, ou il dure. */
  reason: 'hinders' | 'lasts';
}

/** Un besoin dont la croisière baisse, pour remonter la marge au coussin (point 7). */
export interface CushionCut extends ProposalNeed {
  cruise: Cents;
  proposedCruise: Cents;
}

/** La marge déclarée d'une période sous le coussin : baisser des dotations de l'écart (point 7, D06). */
export interface CushionProposal {
  period: Period;
  /** La marge déclarée : revenus − charges fixes − total des dotations. */
  margin: Cents;
  cushion: Cents;
  /** `G` : coussin − marge déclarée. */
  gap: Cents;
  /** Les besoins baissés, de la dernière priorité vers la première. */
  cuts: CushionCut[];
  /** Ce qui reste de `G` quand les croisières ne suffisent pas. */
  remaining: Cents;
}

/** Un matelas plein deux périodes de suite : arrêter sa part, son montant inchangé (D98, #756). */
export interface BufferFullProposal extends ProposalNeed {
  /** Sa part, par période. */
  cruise: Cents;
  /** Ce qu'il retient au début de la période lue, sur le solde prévu. */
  held: Cents;
  /** Son plafond : le montant pour l'année. */
  target: Cents;
  /** Le premier jour de la période suivante, d'où l'arrêt vaudrait. */
  from: ISODate;
}

/** Un matelas entamé deux périodes de suite, dont la part est arrêtée : la reprendre (D98, #756). */
export interface BufferSpentProposal extends ProposalNeed {
  /** La part à reprendre, par période : le douzième du montant. */
  part: Cents;
  held: Cents;
  target: Cents;
  /** Ce qui lui manque pour être plein, au début de la période lue. */
  missing: Cents;
  /** Le premier jour de la période suivante, d'où la part reprendrait. */
  from: ISODate;
}

export interface DateProposals {
  provisionAtTarget: ProvisionAtTargetProposal[];
  goalReached: GoalReachedProposal[];
  payoutAdjustment: PayoutAdjustmentProposal[];
  deficitCatchUp: DeficitProposal[];
  bufferFull: BufferFullProposal[];
  bufferSpent: BufferSpentProposal[];
}

/**
 * Les propositions qui se lisent à la date de lecture (points 3 à 6), une fois chacune, sur le solde
 * prévu au début de la période qui la contient et de la précédente.
 */
export function dateProposals(ledger: Ledger, today: ISODate): DateProposals {
  return propositionsAu(ledger, today);
}

const propositionsAu = gardeParEtat(lireLesPropositionsAu);

function lireLesPropositionsAu(ledger: Ledger, today: ISODate): DateProposals {
  const out: DateProposals = { provisionAtTarget: [], goalReached: [], payoutAdjustment: [], deficitCatchUp: [], bufferFull: [], bufferSpent: [] };
  const tirelires = alive(ledger.tirelires);
  if (tirelires.length === 0) return out;
  const startDay = ledger.settings.periodStartDay;
  const lue = budgetPeriodContaining(today, startDay);
  const precedente = previousPeriod(lue, startDay);
  const suivante = nextPeriod(lue, startDay);
  // Le solde prévu au début de la période lue et de la précédente : rien de ce qui suit la date de
  // lecture n'y compte, le grand livre prévu jusqu'à elle suffit.
  const idx = indexLedger(withPlannedOperations(ledger, today, today).ledger);
  const rattrapagesAcceptes = new Set(
    alive(ledger.adjustmentAnswers ?? []).flatMap((a) => (a.kind === 'deficitCatchUp' && a.operationId && idx.smoothingOperations.has(a.operationId) ? [a.tirelireId] : [])),
  );

  // Une réserve en attente ne fait naître ni la baisse de sa part, ni le rattrapage de son déficit (#665, point 4).
  const lues = readReserves(ledger, today, bilanPeriods(ledger, today));
  // Une saison finie où il a manqué de l'argent propose seule, à la place de la baisse et du rattrapage (#626, point 7).
  const saisons = seasonProposals(ledger, today, lues.idx, suivante, startDay);

  for (const e of idx.tireliresById.values()) {
    const reserve = lues.reserves.get(e.id);
    const tl = tirelireTimeline(e, idx, today);
    const cur = tl.find((s) => s.period.start === lue.start);
    if (!cur) continue;
    const prev = tl.find((s) => s.period.start === precedente.start);
    const needs = new Map((idx.needsByTirelire.get(e.id) ?? []).map((n) => [n.id, n]));
    const quoi = (n: Need): ProposalNeed => ({ needId: n.id, needName: needName(n, e), tirelireId: e.id, tirelireName: e.name });
    const atteint = (snap: PeriodSnapshot | undefined, needId: Id) => {
      const s = snap?.needs.find((x) => x.needId === needId);
      return s !== undefined && s.target !== undefined && s.held >= s.target;
    };

    // Une charge à montant variable garde dans la tirelire de quoi payer ses factures fortes : le solde
    // commun n'y est pas une avance, et aucune de ses échéances ne propose de suspendre sa dotation (#624, D96).
    const chargeVariable = cur.needs.some((s) => isVariableCharge(ledger, needs.get(s.needId)!, today));

    for (const s of cur.needs) {
      const n = needs.get(s.needId)!;
      if (n.kind === 'dueDate') {
        if (chargeVariable) continue;
        // Point 3 : une provision à sa cible, constatée deux périodes de suite ; une croisière nulle ne fait rien naître.
        if (s.cruise <= 0 || !atteint(cur, n.id) || !atteint(prev, n.id)) continue;
        const target = s.target!;
        const dueDate = s.dueDate!;
        const m = periodsUntil(lue, dueDate, startDay);
        const excess = s.held + s.cruise * m - target;
        // Une dépense unique ne se suspend que dans les périodes qui la dotent encore, après la période lue (#592, point 3).
        const unique = isOnce(n);
        const periods = Math.min(Math.floor(excess / s.cruise), unique ? m - 1 : Infinity);
        if (periods < 1) continue;
        let reprise = suivante;
        for (let i = 0; i < periods; i++) reprise = nextPeriod(reprise, startDay);
        out.provisionAtTarget.push({ ...quoi(n), cruise: s.cruise, held: s.held, target, dueDate, excess, periods, from: suivante.start, ...(unique ? {} : { resumesOn: reprise.start }) });
      } else if (n.kind === 'goal') {
        // Point 4 : un objectif à cible atteint deux périodes de suite ; sans cible, il n'est jamais atteint.
        // Une croisière nulle — sa dotation arrêtée — ne fait rien naître (#547, point 3).
        if (s.cruise <= 0 || s.target === undefined || !atteint(cur, n.id) || !atteint(prev, n.id)) continue;
        out.goalReached.push({ ...quoi(n), cruise: s.cruise, held: s.held, target: s.target, from: suivante.start });
      } else if (n.kind === 'buffer') {
        const plafond = s.target!;
        if (s.cruise > 0) {
          if (atteint(cur, n.id) && atteint(prev, n.id) && partAChanger(ledger, n, suivante.start, 'bufferFull'))
            out.bufferFull.push({ ...quoi(n), cruise: s.cruise, held: s.held, target: plafond, from: suivante.start });
          continue;
        }
        // Un manque plus petit que le pas d'arrondi des ordres ne fait rien naître (D98).
        const manque = (snap: PeriodSnapshot | undefined) => {
          const x = snap?.needs.find((y) => y.needId === n.id);
          return x ? plafond - x.held : 0;
        };
        const seuil = Math.max(1, ledger.settings.orderRounding);
        if (manque(cur) >= seuil && manque(prev) >= seuil && partAChanger(ledger, n, suivante.start, 'bufferSpent'))
          out.bufferSpent.push({ ...quoi(n), part: divideCents(plafond, 12), held: s.held, target: plafond, missing: manque(cur), from: suivante.start });
      } else if (n.kind === 'payout') {
        const saison = saisons.get(e.id);
        if (saison) {
          if (saison.payout?.id === n.id) out.payoutAdjustment.push({ ...quoi(n), ...saison.proposal! });
          continue;
        }
        const p = reserve && !reserve.awaiting && s.cruise > 0 ? payoutProposal(lues.idx!, e, n, reserve.payouts, s.cruise, today, suivante, startDay) : undefined;
        if (p) out.payoutAdjustment.push({ ...quoi(n), ...p });
      }
    }

    // Point 6 : le déficit, au début de la période lue, qui gêne ou qui dure.
    // La remise à zéro l'efface à la fin de la période (D05, D29) : rien à rattraper. Un rattrapage
    // déjà accepté se lit encore, pour pouvoir être retiré (#666, point 8).
    if (!reserve?.awaiting && !saisons.has(e.id) && cur.balanceBefore < 0 && (!wipesDeficit(e, lue.start) || rattrapagesAcceptes.has(e.id))) {
      const dotations = cur.needs.reduce((t, x) => t + x.requested, cur.ownSmoothing);
      const reason: DeficitProposal['reason'] | undefined = cur.balanceBefore + dotations < 0 ? 'hinders' : prev && prev.balanceBefore < 0 ? 'lasts' : undefined;
      if (reason) {
        const porteur = cur.needs.find((x) => x.held < 0);
        const n = porteur ? needs.get(porteur.needId) : undefined;
        out.deficitCatchUp.push({
          tirelireId: e.id,
          tirelireName: e.name,
          ...(n ? { needId: n.id, needName: needName(n, e) } : {}),
          deficit: -cur.balanceBefore,
          date: suivante.start,
          reason,
        });
      }
    }
  }
  return out;
}

/**
 * La part d'un matelas a-t-elle encore à changer le jour `from` ? Non s'il n'y vaut plus et que rien ne le
 * suit, ou si une version que l'utilisateur a écrite lui-même l'a déjà arrêtée ou reprise. Celle que
 * l'acceptation a écrite laisse la proposition se lire, avec sa réponse, jusqu'à la fin de la période (#570).
 */
function partAChanger(ledger: Ledger, n: Need, from: ISODate, kind: 'bufferFull' | 'bufferSpent'): boolean {
  if (needActive(n, from)) return true;
  const suite = alive(ledger.needs).find((x) => x.kind === 'buffer' && x.tirelireId === n.tirelireId && needActive(x, from));
  if (!suite) return false;
  const arretee = suite.monthlyAmount === 0;
  return arretee !== (kind === 'bufferFull') || alive(ledger.adjustmentAnswers ?? []).some((a) => a.kind === kind && a.needId === n.id && a.response === 'accepted');
}

/**
 * Ce qu'une saison finie propose, par réserve (#626, point 7), jusqu'au premier jour de la suivante : ramener le
 * total de l'année à ce total moins ce qui a manqué, ou, sans rien de reçu, arrêter le revenu. La proposition naît
 * si la baisse par période dépasse le pas d'arrondi des ordres (D96), si le solde prévu de la réserve passe sous
 * zéro avant la fin de la saison suivante, et si le total n'a pas changé depuis la saison.
 * Une réserve dont l'utilisateur a accepté la proposition de cette saison y est aussi, sans proposition : la
 * baisse et le rattrapage lui feraient payer deux fois la même saison.
 */
function seasonProposals(ledger: Ledger, today: ISODate, idx: LedgerIndex | undefined, suivante: Period, startDay: number): Map<Id, { payout?: Need; proposal?: Omit<PayoutAdjustmentProposal, keyof ProposalNeed> }> {
  const out = new Map<Id, { payout?: Need; proposal?: Omit<PayoutAdjustmentProposal, keyof ProposalNeed> }>();
  for (const f of alive(ledger.plannedFlows)) {
    const s = seasonalIncome(ledger, f);
    if (!s || out.has(s.reserve.id)) continue;
    const lue = readSeason(ledger, s, today);
    if (!lue?.finished) continue;
    const missing = lue.declared - lue.received;
    const alors = payoutsAt(ledger, s, lue.current.end);
    if (missing <= 0 || alors.length === 0) continue;
    const acceptee = alive(ledger.adjustmentAnswers ?? []).some((a) => a.kind === 'payoutAdjustment' && a.response === 'accepted' && a.date > lue.current.end && a.date <= today && alors.some((n) => n.id === a.needId));
    if (acceptee) {
      out.set(s.reserve.id, {});
      continue;
    }
    const [n, ...autres] = alive(ledger.needs).filter((x) => x.tirelireId === s.reserve.id && x.kind === 'payout' && (!x.activeTo || x.activeTo >= today));
    // Le total a changé depuis la saison : une autre version verse, ou versera (D50).
    if (!n || autres.length || !idx || alors.length !== 1 || alors[0]!.id !== n.id || n.activeTo) continue;
    const mois = f.periodicity.months!.length;
    const annualTotal = f.amount * mois;
    const periodicityMonths = n.periodicity ? monthsOf(n.periodicity) : 12;
    const demande = Math.round(((n.amount ?? 0) * 12) / periodicityMonths);
    const arret = lue.received === 0;
    const proposedMonth = arret ? 0 : Math.max(0, Math.round((annualTotal - missing) / mois));
    // Le versement suit le revenu ; corrigé à part, il baisse d'autant (#587, point 8).
    const nouveau = arret ? 0 : demande === annualTotal ? proposedMonth * mois : Math.max(0, demande - missing);
    const proposedAmount = Math.round((nouveau * periodicityMonths) / 12);
    const declaredPart = divideCents(n.amount ?? 0, periodicityMonths);
    const proposedPart = divideCents(proposedAmount, periodicityMonths);
    if (declaredPart - proposedPart <= ledger.settings.orderRounding) continue;
    // La saison suivante finit un an après celle-ci, ses mois entiers.
    const horizonEnd = addDays(addMonths(addDays(lue.current.end, 1), 12), -1);
    const chemin = tirelirePath(s.reserve, idx, today, horizonEnd);
    const sousZero = chemin.find((x) => x.amount < 0);
    if (!sousZero) continue;
    const bas = chemin.reduce((a, b) => (b.amount < a.amount ? b : a));
    out.set(s.reserve.id, {
      payout: n,
      proposal: {
        declaredPart,
        proposedPart,
        periodicityMonths,
        proposedAmount,
        from: suivante.start,
        horizonEnd,
        shortfallDate: sousZero.date,
        lowest: { date: bas.date, amount: bas.amount },
        shortfallRemains: false,
        season: {
          ...lue.season,
          flowId: f.id,
          flowName: f.name,
          months: seasonMonthsLabel(f.periodicity.months!),
          received: lue.received,
          declared: lue.declared,
          missing,
          annualTotal,
          proposedAnnualTotal: proposedMonth * mois,
          proposedMonth,
          ...(arret ? { stopsOn: addDays(suivante.start, -1) } : {}),
        },
      },
    });
  }
  return out;
}

/**
 * Point 5 : l'horizon d'un versement va de la date de lecture à la veille de la prochaine occurrence
 * de sa périodicité qui la suit strictement — douze mois sans périodicité. Quand le solde prévu de sa
 * tirelire y passe sous zéro, la part proposée est la plus grande, au centime, qui, versée à partir de
 * la période suivante à la place de la part déclarée, le garde positif ou nul jusqu'à la fin de
 * l'horizon ; ou, si elle est plus grande, celle qui tient sur un cycle (#665, point 7) : la réserve
 * est en attente, ou ne passe pas sous zéro, sans que son solde prévu soit plus bas au bout du cycle qu'à
 * la date de lecture. Zéro si aucune ne tient. `idx` est l'index du grand livre prévu (`readReserves`).
 */
function payoutProposal(
  idx: LedgerIndex,
  e: Tirelire,
  n: Need,
  payouts: Need[],
  declaredPart: Cents,
  today: ISODate,
  suivante: Period,
  startDay: number,
): Omit<PayoutAdjustmentProposal, keyof ProposalNeed> | undefined {
  const horizonEnd = addDays(n.periodicity ? nextOccurrence(n.periodicity, addDays(today, 1)) : addMonths(today, 12), -1);
  const chemin = tirelirePath(e, idx, today, horizonEnd);
  const sousZero = chemin.find((x) => x.amount < 0);
  if (!sousZero) return undefined;
  const bas = chemin.reduce((a, b) => (b.amount < a.amount ? b : a));
  const periodicityMonths = n.periodicity ? monthsOf(n.periodicity) : 12;

  /*
   * Verser `x` à la place de la part déclarée, à chaque début de période à partir de la suivante,
   * relève le solde prévu de (part déclarée − x) par période commencée. Le solde étant constant entre
   * deux mouvements, il suffit qu'il tienne au premier jour de chacun : x ≤ part + solde / k, où k
   * compte les périodes commencées depuis la suivante. Un solde négatif avant la période suivante, aucune
   * part ne le relève.
   */
  let x: Cents | undefined;
  for (const pt of chemin) {
    const k = pt.date < suivante.start ? 0 : periodsUntil(suivante, pt.date, startDay);
    if (k === 0) {
      if (pt.amount < 0) {
        x = -1;
        break;
      }
      continue;
    }
    const borne = declaredPart + Math.floor(pt.amount / k);
    x = x === undefined ? borne : Math.min(x, borne);
  }
  let part = x === undefined ? declaredPart : x;
  // Une libération de fin de période (D29) peut dépendre du solde : la part se vérifie sur le solde
  // prévu qu'elle donnerait, et se cherche plus bas si elle ne tient pas.
  const cheminAvec = (p: Cents, end: ISODate) => tirelirePath(e, withPart(idx, n, p, suivante, periodicityMonths), today, end);
  const tient = (p: Cents) => p >= 0 && cheminAvec(p, horizonEnd).every((y) => y.amount >= 0);
  if (part >= 0 && !tient(part)) part = largestPart(part - 1, tient);
  // Sur un cycle : plus la part est petite, plus le solde prévu est haut, et plus elle tient.
  const finDuCycle = reserveCycleEnd(payouts, today);
  const tientSurUnCycle = (p: Cents) => {
    const c = cheminAvec(p, reserveCycleEnd(payouts, finDuCycle));
    const auBout = c.filter((y) => y.date <= finDuCycle).at(-1)!;
    return auBout.amount >= c[0]!.amount && reserveOutlook(passagesBelowZero(c), payouts, today) !== 'short';
  };
  part = Math.max(part, largestPart(declaredPart, tientSurUnCycle));
  const shortfallRemains = part < 0;
  const proposedPart = Math.max(part, 0);
  // Une part proposée égale à la part déclarée ne propose rien à changer (#547, point 4).
  if (proposedPart === declaredPart) return undefined;
  return {
    declaredPart,
    proposedPart,
    periodicityMonths,
    proposedAmount: proposedPart * periodicityMonths,
    from: suivante.start,
    horizonEnd,
    shortfallDate: sousZero.date,
    lowest: { date: bas.date, amount: bas.amount },
    shortfallRemains,
  };
}

/** La plus grande part de zéro à `max`, au centime, qui tient, quand toute part plus petite qu'une qui tient tient aussi ; −1 si aucune. */
function largestPart(max: Cents, tient: (part: Cents) => boolean): Cents {
  if (max < 0 || !tient(0)) return -1;
  let lo = 0; // tient(lo)
  let hi = max;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (tient(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** L'index où le versement verse `part` à partir de la période suivante : une copie, en mémoire seulement. */
function withPart(idx: LedgerIndex, n: Need, part: Cents, suivante: Period, months: number): LedgerIndex {
  const veille = addDays(suivante.start, -1);
  const avant: Need = { ...n, activeTo: n.activeTo && n.activeTo < veille ? n.activeTo : veille };
  const apres: Need = { ...n, id: `${n.id}~proposé`, amount: part * months, activeFrom: n.activeFrom && n.activeFrom > suivante.start ? n.activeFrom : suivante.start };
  const besoins = (idx.needsByTirelire.get(n.tirelireId) ?? []).flatMap((x) => (x.id === n.id ? [avant, apres] : [x]));
  // Les chronologies dépendent des besoins : elles se recalculent.
  return { ...idx, needsByTirelire: new Map(idx.needsByTirelire).set(n.tirelireId, besoins), timelines: new Map() };
}

/**
 * Point 7 : dans une période dont le budget a au moins un besoin en vigueur et un revenu prévu, la
 * marge déclarée — revenus − charges fixes − total des dotations — sous le coussin propose de baisser
 * des dotations de l'écart. Elle baisse les croisières des besoins qui ne sont ni des échéances ni des
 * versements (D06), de la dernière priorité vers la première — à égalité, dans l'ordre inverse des
 * lignes du plan —, chacune d'au plus sa croisière et son reste d'arrondi de la période ; une part de
 * lissage décidé n'est pas baissée.
 */
export function cushionProposal(plan: Plan): CushionProposal | undefined {
  const { incomes, fixedCharges, requested, cushion } = plan.totals;
  // Un revenu mis en réserve reste un revenu prévu (#585, point 5).
  const prevus = plan.incomes.reduce((s, l) => s + (l.reserve ?? []).reduce((t, p) => t + p.amount, l.amount), 0);
  if (plan.lines.length === 0 || prevus <= 0) return undefined;
  const margin = incomes - fixedCharges - requested;
  if (margin >= cushion) return undefined;
  const gap = cushion - margin;
  return { period: plan.period, margin, cushion, gap, ...cutsFor(plan, gap) };
}

/** Les croisières que baisse un écart de `gap` dans ce plan, et ce qu'elles n'en couvrent pas (D06). */
export function cutsFor(plan: Plan, gap: Cents): Pick<CushionProposal, 'cuts' | 'remaining'> {
  let remaining = gap;
  const cuts: CushionCut[] = [];
  const candidates = plan.lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.needId && l.kind !== 'dueDate' && l.kind !== 'payout' && l.cruise > 0)
    .sort((a, b) => (b.l.priority ?? 0) - (a.l.priority ?? 0) || b.i - a.i);
  for (const { l } of candidates) {
    if (remaining <= 0) break;
    // La période demande aussi le reste d'arrondi (D29), que la nouvelle version n'a plus : il compte dans ce que la baisse rend.
    const demande = l.requested - l.smoothing;
    if (demande <= 0) continue;
    const proposedCruise = Math.min(l.cruise, Math.max(0, demande - remaining));
    remaining = Math.max(0, remaining - (demande - proposedCruise));
    cuts.push({ needId: l.needId!, needName: l.name, tirelireId: l.tirelireId, tirelireName: l.tirelireName, cruise: l.cruise, proposedCruise });
  }
  return { cuts, remaining };
}
