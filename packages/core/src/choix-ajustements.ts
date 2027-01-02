/**
 * Répondre aux propositions d'ajustement, une à une ou plusieurs ensemble (D96, #570, #632) : le geste offert
 * qu'on choisit, ce qu'un ensemble de choix donnerait avant de l'accepter, et son acceptation.
 *
 * Un seul calcul (principe 13) : `acceptAdjustments` applique les choix à une copie du grand livre, dans l'ordre de
 * l'écran, chacun par son propre geste (`acceptAdjustment`, `writeAdjustment`) sur ce que les précédents ont changé ;
 * `simulateAdjustments` lit le Plan de cette copie, et l'écriture enregistre les mêmes gestes. Rien ne s'écrit
 * avant (I10), et aucun calcul du plan n'est refait ici : chaque valeur vient de `readBudgetPeriod`.
 */
import { needName, type Cents, type Id, type ISODate, type Ledger } from './model.js';
import { shortDate } from './dates.js';
import { formatCents } from './money.js';
import { budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import { emptyPatch } from './matching.js';
import { EditError } from './edit.js';
import { bilanPeriods } from './reserves.js';
import { readBudgetPeriod } from './lecture-budget.js';
import { type CushionCut } from './propositions.js';
import { upcomingCushionProposal } from './ajustements.js';
import { takeFlowOnce } from './flux-contredits.js';
import { draft } from './flux-contredits.js';
import { keepPlacement, type CorrectionSubject, type CorrectionWrite } from './contredits.js';
import {
  acceptAdjustment,
  cutNeeds,
  prepareAdjustment,
  refuseAdjustment,
  withdrawnAdjustmentAnswer,
  type AdjustmentGesture,
  type AdjustmentOption,
  type AdjustmentSubject,
  type AdjustmentWrite,
  type RefusableSubject,
} from './ajustements.js';
import type { CushionCutAlert, PlacementAdjustmentAlert } from './alertes.js';
import { readRealProposals, type RealProposal } from './ecran-bilan.js';
import { writeAdjustment, writeWithdrawnAdjustment } from './ecran-plan.js';
import type { LedgerStore } from './store.js';
import { enLecture } from './lecture-gardee.js';

/** Ce qui désigne une proposition, tant qu'elle se lit : son genre, et ce qu'elle concerne. */
export function proposalKey(s: AdjustmentSubject | CorrectionSubject): string {
  return `${s.kind}:${'needId' in s ? s.needId : 'tirelireId' in s ? s.tirelireId : 'flowId' in s ? s.flowId : s.periodStart}`;
}

// ── Un geste ──────────────────────────────────────────────────────────────────────────────────

/** Ce qu'un geste écrit, et la phrase qui le dit après une acceptation. */
export interface AdjustmentReply {
  gesture: AdjustmentGesture;
  write?: AdjustmentWrite | CorrectionWrite;
  withdrawn?: ReturnType<typeof withdrawnAdjustmentAnswer>;
  message?: string;
}

const introuvable = () => new EditError('Cette proposition ne se lit pas à cette date : rien n’a été écrit.');

/** Répond à une proposition par l'un des gestes qu'elle offre ; `target`, la nouvelle cible de « Relever la cible » ; `destination`, où va l'argent de « À autre chose » (nul : le non affecté). Refusé sinon, sans rien rendre à écrire. */
export function answerAdjustment(ledger: Ledger, today: ISODate, key: string, gesture: AdjustmentGesture, target?: Cents, destination?: Id | null): AdjustmentReply {
  const p = readRealProposals(ledger, today).find((x) => proposalKey(x.subject) === key);
  if (!p) throw introuvable();
  if (!p.options.some((o) => o.gesture === gesture)) {
    if (gesture === 'withdraw' && !p.answer) throw new EditError('Cette proposition n’a pas de réponse à retirer : rien n’a été écrit.');
    if (gesture === 'withdraw') throw new EditError('Cette acceptation a changé le budget par une nouvelle version : elle se révise à l’écran Tirelires. Rien n’a été écrit.');
    if (p.answer) throw new EditError('Cette proposition a déjà une réponse : rien n’a été écrit.');
    throw new EditError(`Cette proposition n’offre pas ce geste ; elle offre : ${p.options.map((o) => `« ${o.label} »`).join(', ')}. Rien n’a été écrit.`);
  }
  if (gesture === 'once') {
    if (p.code !== 'flowAdjustment') throw introuvable();
    const write = takeFlowOnce(ledger, today, p.flowId)!;
    return { gesture, write, message: `L’opération « ${p.operationLabel} » du ${shortDate(p.observedDate!)} est rapprochée de « ${p.flowName} » prévu le ${shortDate(p.occurrenceDate)}, cette fois seulement : le flux ne change pas.` };
  }
  if (gesture === 'transfer' || gesture === 'elsewhere') {
    if (p.code !== 'placementAdjustment') throw introuvable();
    if (gesture === 'elsewhere' && destination === undefined) throw new EditError('Choisissez où va l’argent : rien n’a été écrit.');
    const write = keepPlacement(ledger, today, p.tirelireId, gesture === 'elsewhere' ? destination : undefined);
    return { gesture, write, message: keptText(ledger, today, p, gesture === 'elsewhere' ? destination : undefined) };
  }
  if (gesture === 'withdraw') return { gesture, withdrawn: withdrawnAdjustmentAnswer(ledger, p.answer!.answerId) };
  if (gesture === 'refuse') return { gesture, write: refuseAdjustment(ledger, today, p.subject as RefusableSubject) };
  const write = acceptAdjustment(ledger, today, p.subject, gesture === 'raiseTarget' ? { gesture, target: target ?? NaN } : { gesture });
  return { gesture, write, message: acceptedText([{ p, write, ...(gesture === 'raiseTarget' ? { target: target! } : {}) }]) };
}

/** La phrase qui suit « je vais les virer » et « à autre chose » (#930). */
function keptText(ledger: Ledger, today: ISODate, p: PlacementAdjustmentAlert, destination?: Id | null): string {
  const compte = (id: Id) => `« ${ledger.accounts.find((a) => a.id === id)!.name} »`;
  if (destination !== undefined) {
    const vers = destination === null ? 'hors tirelires' : `à « ${ledger.tirelires.find((t) => t.id === destination)!.name} »`;
    return `${formatCents(p.amount)} de « ${p.tirelireName} » vont ${vers}, sur ${compte(p.fromAccountId)}. La saisie se retire à l’écran Opérations.`;
  }
  const startDay = ledger.settings.periodStartDay;
  const revient = nextPeriod(nextPeriod(budgetPeriodContaining(today, startDay), startDay), startDay).start;
  return `${formatCents(p.amount)} restent à virer de ${compte(p.fromAccountId)} vers ${compte(p.toAccountId)}. Si rien n’est viré, la question se reposera à partir du ${shortDate(revient)}.`;
}

/** Enregistre un geste, en entier ou pas du tout. */
export function writeAdjustmentReply(store: LedgerStore, r: AdjustmentReply): void {
  store.toutOuRien(() => {
    if (r.withdrawn) writeWithdrawnAdjustment(store, r.withdrawn);
    if (r.write) writeAdjustment(store, r.write);
  });
}

// ── Ce qui se coche ───────────────────────────────────────────────────────────────────────────

/** Ce qu'une proposition offre à l'essai : le geste que vaut sa case, et celles qui ne se cochent pas avec elle. */
export interface AdjustmentChoice {
  key: string;
  /** Le geste d'acceptation que vaut la case ; absent, elle n'en porte pas. Pour un objectif atteint, « Arrêter la dotation ». */
  option?: AdjustmentOption;
  /** Les propositions qui portent sur le même besoin, avec la raison dite à l'écran. */
  conflicts: Array<{ key: string; reason: string }>;
}

/** Le geste que vaut la case : relever une cible demande un montant, et ne change ni la marge ni les ordres. */
const choiceOption = (p: RealProposal): AdjustmentOption | undefined => (p.answer ? undefined : p.options.find((o) => o.gesture === 'accept' || o.gesture === 'stop'));

/** Les propositions qui se cochent, et celles qui se contredisent : deux qui portent sur le même besoin. La marge sous le coussin n'en est pas : elle se lit après les autres. */
export function readAdjustmentChoices(ledger: Ledger, today: ISODate, proposals: readonly RealProposal[] = readRealProposals(ledger, today)): AdjustmentChoice[] {
  return enLecture(ledger, () => lireLesChoix(ledger, today, proposals));
}

function lireLesChoix(ledger: Ledger, today: ISODate, proposals: readonly RealProposal[]): AdjustmentChoice[] {
  const known = new Map(ledger.needs.map((n) => [n.id, n]));
  const tirelires = new Map(ledger.tirelires.map((t) => [t.id, t]));
  const read = proposals.map((p) => ({ key: proposalKey(p.subject), option: choiceOption(p), needs: new Set<Id>() }));
  proposals.forEach((p, i) => {
    if (!read[i]!.option || p.code === 'cushionCut') return;
    if ('needId' in p.subject) read[i]!.needs.add(p.subject.needId);
    // Corriger un flux change aussi le besoin qu'il paie, ou le versement qu'il alimente (D48, D53).
    if (p.code === 'flowAdjustment') for (const n of acceptAdjustment(ledger, today, p.subject).needs) if (known.has(n.id)) read[i]!.needs.add(n.id);
  });
  return read.map(({ key, option, needs }) => ({
    key,
    ...(option ? { option } : {}),
    conflicts: read.flatMap((other) => {
      const id = other.key === key ? undefined : [...needs].find((n) => other.needs.has(n));
      if (!id) return [];
      const n = known.get(id)!;
      return [{ key: other.key, reason: `Ne se coche pas avec l’autre proposition cochée : les deux portent sur le même objectif, « ${needName(n, tirelires.get(n.tirelireId)) || n.id} ».` }];
    }),
  }));
}

// ── L'acceptation d'ensemble ──────────────────────────────────────────────────────────────────

/** Ce que devient un choix, une fois les précédents faits. */
export interface AdjustmentOutcome {
  key: string;
  /** `written` : il écrit ; `settled` : les autres choix le règlent ; `nothingLeft` : après eux, aucune dotation ne peut plus être baissée. */
  outcome: 'written' | 'settled' | 'nothingLeft';
  /** Pour la marge sous le coussin, les baisses qu'elle ferait alors, à partir de `from`, et ce qu'elles ne couvrent pas. */
  cuts?: CushionCut[];
  from?: ISODate;
  remaining?: Cents;
  /** Ce qu'il y a à en dire ; absent quand la proposition s'écrit telle qu'elle se lit. */
  message?: string;
}

export interface AdjustmentAcceptances {
  outcomes: AdjustmentOutcome[];
  /** Ce qui s'écrit, dans l'ordre : chaque acceptation, avec sa réponse, comme son propre geste l'écrirait. */
  writes: Array<AdjustmentWrite | CorrectionWrite>;
  /** Ce qui a été écrit et où le revoir. */
  message: string;
  /** Le grand livre tel qu'il serait : une copie, en mémoire seulement. */
  ledger: Ledger;
}

/**
 * Accepte ces choix ensemble : dans l'ordre de l'écran, où la marge sous le coussin vient en dernier, période par
 * période, chacun relu sur ce que les précédents ont changé. Un choix inconnu, sans geste d'acceptation ou qui en
 * contredit un autre est refusé, et rien n'est rendu à écrire.
 */
export function acceptAdjustments(ledger: Ledger, today: ISODate, keys: readonly string[]): AdjustmentAcceptances {
  if (keys.length === 0) throw new EditError('Aucune proposition n’est choisie : rien n’a été écrit.');
  const proposals = readRealProposals(ledger, today);
  const choices = readAdjustmentChoices(ledger, today, proposals);
  for (const key of keys) {
    const c = choices.find((x) => x.key === key);
    if (!c) throw new EditError(`Aucune proposition « ${key} » ne se lit à cette date : rien n’a été écrit.`);
    if (!c.option) throw new EditError(`La proposition « ${key} » n’a pas de geste qui l’accepte, ou a déjà une réponse : rien n’a été écrit.`);
    const conflict = c.conflicts.find((x) => keys.includes(x.key));
    if (conflict) throw new EditError(`Les propositions « ${key} » et « ${conflict.key} » portent sur le même objectif : une seule s’accepte. Rien n’a été écrit.`);
  }
  let cur = ledger;
  const outcomes: AdjustmentOutcome[] = [];
  const done: Array<{ p: RealProposal; write: AdjustmentWrite | CorrectionWrite; cuts?: CushionCut[] }> = [];
  proposals.forEach((read, i) => {
    const { key } = choices[i]!;
    if (!keys.includes(key)) return;
    const step = read.code === 'cushionCut' ? cushionStep(cur, today, read) : readAgain(ledger, cur, today, read);
    outcomes.push({ key, ...step.outcome });
    if (!step.write) return;
    const { d } = draft(cur, today);
    writeAdjustment(d, step.write);
    cur = d.ledger;
    done.push({ p: step.p, write: step.write, ...(step.outcome.cuts ? { cuts: step.outcome.cuts } : {}) });
  });
  return { outcomes, writes: done.map((x) => x.write), message: acceptedText(done), ledger: cur };
}

/** Enregistre un ensemble accepté, en entier ou pas du tout. */
export function writeAdjustments(store: LedgerStore, a: Pick<AdjustmentAcceptances, 'writes'>): void {
  store.toutOuRien(() => a.writes.forEach((w) => writeAdjustment(store, w)));
}

interface Step {
  p: RealProposal;
  outcome: Omit<AdjustmentOutcome, 'key'>;
  write?: AdjustmentWrite | CorrectionWrite;
}

const REGLE = 'Vos autres choix la règlent : elle n’écrit rien.';

function readAgain(base: Ledger, cur: Ledger, today: ISODate, read: RealProposal): Step {
  const key = proposalKey(read.subject);
  const p = cur === base ? read : readRealProposals(cur, today, [read.code]).find((x) => proposalKey(x.subject) === key);
  const option = p && choiceOption(p);
  if (!p || !option) return { p: read, outcome: { outcome: 'settled', message: REGLE } };
  return { p, outcome: { outcome: 'written' }, write: acceptAdjustment(cur, today, p.subject, { gesture: option.gesture as 'accept' | 'stop' }) };
}

/** La marge sous le coussin, relue sur ce que les autres choix laissent. */
function cushionStep(cur: Ledger, today: ISODate, read: CushionCutAlert): Step {
  const now = upcomingCushionProposal(readBudgetPeriod(cur, read.period, today).plan, today);
  const cuts: CushionCut[] = now?.cuts ?? [];
  let remaining = now?.remaining ?? 0;
  if (cuts.length === 0 && remaining === 0) return { p: read, outcome: { outcome: 'settled', message: REGLE } };
  const needs = cutNeeds(cur, cuts, read.from);
  if (needs.length === 0) return { p: read, outcome: { outcome: 'nothingLeft', message: 'Après vos autres choix, aucune mise de côté ne peut plus être baissée : elle n’écrit rien.' } };
  // Un besoin qui n'est plus en vigueur à `from` ne baisse pas : sa part reste à trouver.
  const made = cuts.filter((c) => needs.some((n) => n.id === c.needId));
  remaining += cuts.reduce((s, c) => (made.includes(c) ? s : s + c.cruise - c.proposedCruise), 0);
  const { answer, retired } = prepareAdjustment(cur, today, read.subject as AdjustmentSubject, 'accepted');
  return {
    p: read,
    outcome: {
      outcome: 'written',
      cuts: made,
      from: read.from,
      remaining,
      message: `Avec vos choix, elle baisserait ${cutsText(made)} à partir du ${shortDate(read.from)}${remaining > 0 ? ` ; il resterait ${formatCents(remaining)} à trouver` : ''}.`,
    },
    write: { answer, needs, patch: emptyPatch(), ...(retired ? { retired } : {}) },
  };
}

// ── La simulation ─────────────────────────────────────────────────────────────────────────────

/** Un ordre dans une période : ce que le budget en demande, et ce qui est enregistré, avant et après les choix. */
export interface SimulatedOrder {
  period: Period;
  before: Cents;
  after: Cents;
  recordedBefore?: Cents;
  recordedAfter?: Cents;
}

/** Ce qui gênerait après les choix (point 11). */
export interface SimulatedObstacle {
  kind: 'belowCushion' | 'uncovered';
  period: Period;
  /** Le besoin, ou la ligne propre à une tirelire (#666), que les revenus ne couvrent pas. */
  needName?: string;
  tirelireId?: Id;
  tirelireName?: string;
  /** La marge sous le coussin, ou ce que les revenus ne couvrent pas du besoin. */
  amount: Cents;
  /** C'était déjà vrai sans les choix, pour ce montant. */
  already?: Cents;
  message: string;
}

export interface AdjustmentSimulation {
  outcomes: AdjustmentOutcome[];
  cushion: Cents;
  /** La marge de chaque période lue où elle change. */
  margins: Array<{ period: Period; before: Cents; after: Cents }>;
  /** Les ordres permanents, par compte, à chaque période lue où ce que le budget demande, ou l'ordre enregistré, change. */
  orders: Array<{ accountId: Id; accountName: string; periods: SimulatedOrder[] }>;
  obstacles: SimulatedObstacle[];
}

/** Ce que ces choix donnent ensemble, avant et après, sur la période en cours et les trois suivantes, lues comme le Plan les lit ; rien ne s'écrit. */
export function simulateAdjustments(ledger: Ledger, today: ISODate, keys: readonly string[]): AdjustmentSimulation {
  const accepted = acceptAdjustments(ledger, today, keys);
  const out: AdjustmentSimulation = { outcomes: accepted.outcomes, cushion: ledger.settings.principalCushion, margins: [], orders: [], obstacles: [] };
  for (const period of bilanPeriods(ledger, today)) {
    const before = readBudgetPeriod(ledger, period, today);
    const after = readBudgetPeriod(accepted.ledger, period, today);
    const [avant, apres] = [before.plan.totals.margin, after.plan.totals.margin];
    if (avant !== apres) out.margins.push({ period, before: avant, after: apres });

    for (const accountId of new Set([...before.plan.transfers, ...after.plan.transfers].map((t) => t.accountId))) {
      const [x, y] = [before, after].map((r) => r.plan.transfers.find((t) => t.accountId === accountId));
      const order: SimulatedOrder = {
        period,
        before: x?.permanent ?? 0,
        after: y?.permanent ?? 0,
        ...(x?.bankOrder ? { recordedBefore: x.bankOrder.amount } : {}),
        ...(y?.bankOrder ? { recordedAfter: y.bankOrder.amount } : {}),
      };
      if (order.before === order.after && order.recordedBefore === order.recordedAfter) continue;
      const account = out.orders.find((o) => o.accountId === accountId);
      if (account) account.periods.push(order);
      else out.orders.push({ accountId, accountName: (y ?? x)!.accountName, periods: [order] });
    }

    const dejaVrai = (already: boolean, was: Cents, is: Cents) => (already ? ` C’est déjà le cas sans ces choix${was === is ? '' : `, pour ${formatCents(was)}`}.` : '');
    if (apres < out.cushion) {
      const already = avant < out.cushion;
      out.obstacles.push({
        kind: 'belowCushion',
        period,
        amount: apres,
        ...(already ? { already: avant } : {}),
        message: `En ${period.label}, le reste disponible serait de ${formatCents(apres)}, sous le minimum à garder de ${formatCents(out.cushion)}.${dejaVrai(already, avant, apres)}`,
      });
    }
    for (const n of after.reading.uncovered) {
      // Une nouvelle version du besoin a un autre identifiant : elle se reconnaît à son nom, dans sa tirelire.
      const was = before.reading.uncovered.find((b) => (n.needId && b.needId === n.needId) || (b.tirelireId === n.tirelireId && b.name === n.name && b.kind === n.kind));
      out.obstacles.push({
        kind: 'uncovered',
        period,
        needName: n.name,
        tirelireId: n.tirelireId,
        tirelireName: n.tirelireName,
        amount: n.uncovered,
        ...(was ? { already: was.uncovered } : {}),
        message: `En ${period.label}, les revenus ne couvriraient ${n.funded > 0 ? 'qu’en partie' : 'pas'} « ${n.name} » : il manquerait ${formatCents(n.uncovered)}.${dejaVrai(!!was, was?.uncovered ?? 0, n.uncovered)}`,
      });
    }
  }
  return out;
}

// ── Ce qui se dit une fois écrit ──────────────────────────────────────────────────────────────

const cutsText = (cuts: readonly CushionCut[]) => cuts.map((c) => `« ${c.needName} » de ${formatCents(c.cruise)} à ${formatCents(c.proposedCruise)}`).join(', ');

/** Ce que ces acceptations ont écrit, puis où le revoir : ici pour un lissage, qui se retire ; à l'écran Tirelires, et à Flux prévus si un flux a changé (D51). */
function acceptedText(done: ReadonlyArray<{ p: RealProposal; write: AdjustmentWrite | CorrectionWrite; target?: Cents; cuts?: CushionCut[] }>): string {
  if (done.length === 0) return 'Rien n’a changé.';
  const changed = done.map(({ write }) => ({
    smoothing: 'answer' in write && !!write.answer.operationId,
    needs: write.needs.length > 0,
    placement: 'tirelires' in write && write.tirelires.length > 0 && write.needs.length === 0,
    flows: (write.flows ?? []).length > 0,
  }));
  const some = (k: keyof (typeof changed)[number]) => changed.some((c) => c[k]);
  const lissages = changed.filter((c) => c.smoothing).length;
  const where = [
    lissages ? (lissages > 1 ? 'Ces lissages se retirent ici.' : 'Ce lissage se retire ici, par « Retirer le lissage ».') : '',
    some('needs') ? `Aucun geste ne retire une nouvelle version : elle se révise à l’écran Tirelires${some('flows') ? ', et le flux qui a changé se revoit à l’écran Flux prévus' : ''}.` : '',
    !some('needs') && some('placement') ? 'Le placement se revoit à l’écran Tirelires.' : '',
    !some('needs') && some('flows') ? 'Le flux se revoit à l’écran Flux prévus.' : '',
  ];
  return [...done.map(({ p, target, cuts }) => writtenText(p, target, cuts)), ...where.filter(Boolean)].join(' ');
}

function writtenText(p: RealProposal, target?: Cents, cuts?: CushionCut[]): string {
  const montant = (c: Cents) => formatCents(Math.abs(c));
  switch (p.code) {
    case 'provisionAtTarget':
      return `La mise de côté pour « ${p.needName} » est suspendue pendant ${p.periods} période${p.periods > 1 ? 's' : ''}, à partir du ${shortDate(p.from)}.`;
    case 'goalReached':
      return target === undefined
        ? `La mise de côté pour « ${p.needName} » s’arrête à partir du ${shortDate(p.from)}.`
        : `La cible de « ${p.needName} » passe de ${formatCents(p.target)} à ${formatCents(target)} à partir du ${shortDate(p.from)}.`;
    case 'payoutAdjustment':
      if (p.season?.stopsOn) return `Le revenu « ${p.season.flowName} » et ce qu’il verse au budget s’arrêtent le ${shortDate(p.season.stopsOn)}.`;
      return `La part de « ${p.needName} » passe de ${formatCents(p.declaredPart)} à ${formatCents(p.proposedPart)} par période à partir du ${shortDate(p.from)}${p.season ? `, et le total de l’année de « ${p.season.flowName} » à ${formatCents(p.season.proposedAnnualTotal)}` : ''}.`;
    case 'deficitCatchUp':
      return `Un lissage de ${formatCents(p.deficit)} rattrape le déficit de « ${p.tirelireName} » le ${shortDate(p.date)}.`;
    case 'bufferFull':
      return `La part de « ${p.needName} » s’arrête à partir du ${shortDate(p.from)}.`;
    case 'bufferSpent':
      return `La part de « ${p.needName} », ${formatCents(p.part)}, reprend à partir du ${shortDate(p.from)}.`;
    case 'cushionCut':
      return `Des mises de côté baissent à partir du ${shortDate(p.from)} : ${cutsText(cuts ?? p.cuts)}.`;
    case 'recurringAdjustment':
      return `La mise de côté pour « ${p.tirelireName} » passe de ${formatCents(p.allotment)} à ${formatCents(p.proposedAllotment)} par période à partir du ${shortDate(p.from)}.`;
    case 'dueDateAdjustment':
      return `L’échéance « ${p.needName} » passe à ${formatCents(p.paidAmount)} à partir du ${shortDate(p.from)}.`;
    case 'placementAdjustment':
      return `Le placement de « ${p.tirelireName} » dit maintenant où est son argent.`;
    case 'flowAdjustment': {
      if (p.stopsOn) return `« ${p.flowName} » s’arrête le ${shortDate(p.stopsOn)}.`;
      const changes = [
        p.proposedAmount === undefined ? '' : p.standingOrder ? ` est enregistré à ${montant(p.proposedAmount)}` : ` passe à ${montant(p.proposedAmount)}`,
        p.proposedDate ? ` arrive à sa nouvelle date, la première fois le ${shortDate(p.proposedDate)}` : '',
      ];
      return `« ${p.flowName} »${changes.filter(Boolean).join(' et')}${p.standingOrder && !p.proposedDate ? '' : `${p.proposedDate ? ',' : ''} à partir du ${shortDate(p.from)}`}.`;
    }
  }
}
