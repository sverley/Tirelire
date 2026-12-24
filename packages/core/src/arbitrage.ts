/**
 * L'arbitrage (#460) : ce que le budget et les tirelires proposées (#459) demanderaient, face à ce que les
 * revenus déclarés permettent. Aucun calcul propre (principe 13) : le budget de chaque période est celui que le
 * Plan lirait (`readPeriodBudget`, D06, D29, D52) si chaque proposition était gardée telle qu'elle se lit
 * (`withProposalsKept`). Rien ne s'écrit (I10), rien ne se réduit ni ne s'écarte : l'utilisateur tranche
 * (principe 4). Aucun revenu ne se tire des crédits observés (principe 1.3).
 */
import type { Cents, Id, ISODate, Ledger } from './model.js';
import { indexLedger } from './balances.js';
import { budgetLineReading, type BudgetNeedReading, type BudgetPeriodReading } from './lecture-budget.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';
import { periodReadingDate, readPeriodBudget } from './plan.js';
import { BILAN_PERIODS } from './reserves.js';
import { readDetectedSeries, seriesKey, type SeriesReading } from './series-reperees.js';
import { withProposalsKept, type TirelireProposal } from './tirelires-proposees.js';

/** Une ligne que les revenus ne couvrent pas entièrement, comme le Plan la signalerait. */
export interface ArbitratedNeed extends Omit<BudgetNeedReading, 'needId' | 'tirelireId' | 'status'> {
  /** Le besoin et la tirelire enregistrés ; absents de ce qu'une proposition ajouterait. */
  needId?: Id;
  tirelireId?: Id;
  /** La clé de la proposition qui ajoute ce besoin ; absente d'un besoin enregistré. */
  proposalKey?: string;
}

export interface ArbitratedPeriod extends Pick<BudgetPeriodReading, 'period' | 'asOf' | 'totals'> {
  uncovered: ArbitratedNeed[];
  /** La somme de ce qui n'y est pas couvert. */
  totalUncovered: Cents;
}

/**
 * Ce que l'arbitrage conclut : aucun revenu prévu dans aucune période lue (`noIncome`) ; chaque période tient,
 * aucun besoin réduit ni non couvert (`holds`) ; ou non (`short`).
 */
export interface ArbitrationVerdict {
  kind: 'noIncome' | 'holds' | 'short';
  /** Combien de périodes lues ne tiennent pas, et le plus grand total non couvert sur l'une d'elles. */
  shortPeriods: number;
  worst: Cents;
}

/** Ce qu'une proposition a de non couvert : dans combien de périodes lues, et au plus sur l'une d'elles. */
export interface UncoveredProposal {
  key: string;
  periods: number;
  worst: Cents;
}

export interface ArbitrationReading {
  verdict: ArbitrationVerdict;
  periods: ArbitratedPeriod[];
  /** Les propositions dont le besoin, ajouté ou déjà porté, n'est pas entièrement couvert, dans leur ordre. */
  proposals: UncoveredProposal[];
  /** Les séries de crédit en cours que « Séries repérées » propose, par leur clé (`seriesKey`) : en garder une en fait un revenu, qui compte alors ici. */
  creditSeries: string[];
}

/**
 * L'arbitrage lu à `today` sur `count` périodes, de celle en cours aux suivantes — par défaut, celles
 * d'« À ajuster ». `proposals` : les propositions comptées, telles que `readTirelireProposals` les rend de
 * `ledger` à cette date, sans celles qu'on laisse de côté ; sans aucune, il n'y a rien à arbitrer.
 */
export function readArbitration(ledger: Ledger, today: ISODate, proposals: readonly TirelireProposal[], count: number = BILAN_PERIODS, series: SeriesReading = readDetectedSeries(ledger, today)): ArbitrationReading | undefined {
  if (!proposals.length) return undefined;
  const garde = withProposalsKept(ledger, today, proposals);
  const idx = indexLedger(garde.ledger);
  const ajoutes = new Map([...garde.needs].flatMap(([key, { needId, added }]) => (added ? [[needId, key] as const] : [])));
  const enregistrees = new Set(ledger.tirelires.map((t) => t.id));
  const nonCouvert = new Map<Id, { periods: number; worst: Cents }>();
  const periods: ArbitratedPeriod[] = [];
  let revenu = false;
  const startDay = ledger.settings.periodStartDay;
  let p = budgetPeriodContaining(today, startDay);
  for (let i = 0; i < count; i++, p = nextPeriod(p, startDay)) {
    const asOf = periodReadingDate(p, today);
    const budget = readPeriodBudget(garde.ledger, idx, p, asOf);
    const lignes = budget.lines.map(budgetLineReading);
    const uncovered = lignes.filter((n) => n.uncovered > 0);
    // Un revenu que le Plan compte : un flux de revenu, mis en réserve ou non, ou ce que verse une tirelire de saison (D48).
    revenu ||= budget.plannedIncome > 0 || lignes.some((n) => n.kind === 'payout' && n.requested < 0);
    for (const n of uncovered) {
      if (!n.needId) continue;
      const vu = nonCouvert.get(n.needId) ?? { periods: 0, worst: 0 };
      nonCouvert.set(n.needId, { periods: vu.periods + 1, worst: Math.max(vu.worst, n.uncovered) });
    }
    periods.push({
      period: p,
      asOf,
      totals: budget.totals,
      uncovered: uncovered.map(({ needId, tirelireId, status: _status, ...n }) => {
        const proposalKey = needId ? ajoutes.get(needId) : undefined;
        return { ...(proposalKey ? { proposalKey } : needId ? { needId } : {}), ...(enregistrees.has(tirelireId) ? { tirelireId } : {}), ...n };
      }),
      totalUncovered: uncovered.reduce((s, n) => s + n.uncovered, 0),
    });
  }
  const shortPeriods = periods.filter((x) => x.uncovered.length > 0).length;
  return {
    verdict: { kind: !revenu ? 'noIncome' : shortPeriods ? 'short' : 'holds', shortPeriods, worst: Math.max(0, ...periods.map((x) => x.totalUncovered)) },
    periods,
    proposals: proposals.flatMap(({ key }) => {
      const n = nonCouvert.get(garde.needs.get(key)?.needId ?? '');
      return n ? [{ key, ...n }] : [];
    }),
    creditSeries: series.series.filter((s) => s.flow.kind === 'income').map(seriesKey),
  };
}
