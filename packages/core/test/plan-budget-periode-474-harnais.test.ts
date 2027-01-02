/**
 * Harnais d'audit de #474, au cœur, composé parmi les tests du codeur — « Le Plan devient le budget d'une période » : le statut d'une
 * ligne ne lit plus le solde (point 1), les messages du plan et des alertes disent les mots du budget
 * (point 6), le résumé de l'assistant tait les avertissements qui se lisent sur un solde. À l'écran :
 * `apps/web/test/plan-budget-periode-474-ecran-harnais.test.ts`.
 *
 * Niveaux (D83) : 2, ce que le budget lit et annonce (D96, D06) ; 3, les mots seuls. Hors registre.
 */
import { describe, expect, it } from 'vitest';
import {
  BALANCE_WARNING_CODES, computePlan, euros, exampleLedger, periodsAround, planDuResume, readAlerts,
  type Ledger,
} from '../src/index.js';

const LECTURE = '2026-09-06';

/** L'exemple, chaque tirelire ouverte avec un solde qui réunit toute cible. */
function pleines(): Ledger {
  const l = exampleLedger();
  for (const t of l.tirelires) t.openingBalances = [{ accountId: t.placement[0]?.accountId ?? 'acc-principal', amount: euros(50000) }];
  return l;
}
const statuts = (l: Ledger, d = LECTURE) => computePlan(l, d, LECTURE).lines.map((x) => [x.needId, x.status]);

describe('[niveau 2] #474 · 1 — le statut d’une ligne ne lit plus le solde', () => {
  it('[niveau 2] les mêmes statuts, cibles réunies ou non, sur quatre périodes ; « rattrapage » suit le lissage décidé', () => {
    for (const p of periodsAround(exampleLedger(), LECTURE, 0, 3)) {
      const d = p.start < LECTURE ? LECTURE : p.start;
      const plan = computePlan(pleines(), d, LECTURE);
      expect(plan.lines.some((l) => l.target !== undefined && l.held >= l.target), 'aucune cible réunie : rien ne se vérifie').toBe(true);
      expect(statuts(pleines(), d)).toEqual(statuts(exampleLedger(), d));
      for (const l of plan.lines) expect(l.status, l.name).toBe(l.smoothing !== 0 ? 'catchUp' : 'ok');
    }
  });

  it('[niveau 2] « réduit » et « non financé » passent avant, cible réunie', () => {
    const l = pleines();
    for (const f of l.plannedFlows) if (f.kind === 'income') f.amount = Math.round(f.amount / 3);
    const plan = computePlan(l, LECTURE);
    for (const x of plan.lines) expect(x.status).toBe(x.funded === 0 ? 'unfunded' : x.funded < x.requested ? 'reduced' : x.smoothing ? 'catchUp' : 'ok');
    expect(plan.lines.some((x) => x.status === 'unfunded')).toBe(true);
    const [m] = plan.warnings.filter((w) => w.code === 'unfunded');
    expect(m!.message).toMatch(/^« .+ » n'est pas couverte par les revenus sur cette période\.$/);
  });
});

describe('[niveau 3] #474 · 6 — les mots du budget dans les messages du cœur', () => {
  it('[niveau 3] la marge sous la marge minimum : l’avertissement et la proposition', () => {
    const l = exampleLedger();
    l.settings.principalCushion = euros(700);
    expect(computePlan(l, LECTURE).warnings.find((w) => w.code === 'belowCushion')!.message).toBe('Le reste disponible est sous le minimum à garder que vous avez fixé.');
    const coupe = readAlerts(l, { today: LECTURE, count: 2 }, ['cushionCut'])[0]!;
    expect(coupe.message.replace(/\s/g, ' ')).toMatch(/est sous le minimum à garder de 700,00 € : il manque /);
  });

  it('[niveau 3] la part d’un ordre dont la tirelire est retirée vire « par période »', () => {
    const l = exampleLedger();
    l.tirelires.find((t) => t.id === 'env-auto')!.deletedAt = '2026-09-02T10:00:00.000Z';
    const w = computePlan(l, LECTURE).warnings.find((x) => x.code === 'bankOrderPartDrift' && x.tirelireId === 'env-auto');
    expect(w!.message.replace(/\s/g, ' ')).toContain('vire 50,00 € par période, mais cette tirelire est retirée');
  });
});

describe('[niveau 2] #474 · 6 — le résumé de l’assistant ne dit que ce que le Plan dit', () => {
  it('[niveau 2] un avertissement tiré d’un solde ne s’y montre pas et ne compte pas dans les annonces', () => {
    const l = exampleLedger();
    const principal = l.accounts.find((a) => a.kind === 'principal')!;
    principal.openingBalance = -euros(9000);
    const plan = computePlan(l, LECTURE);
    const codes = BALANCE_WARNING_CODES as readonly string[];
    expect(plan.warnings.some((w) => codes.includes(w.code)), 'le décor n’a pas d’avertissement tiré d’un solde').toBe(true);
    const r = planDuResume(l, LECTURE);
    expect(r.avertissements).toEqual(plan.warnings.filter((w) => !codes.includes(w.code)));
    expect(r.annonces).toBe(r.avertissements.length + r.manques.length);
  });
});
