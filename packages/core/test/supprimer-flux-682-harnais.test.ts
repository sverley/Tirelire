/**
 * Harnais d'audit de #682, composé parmi les tests du codeur et complété : supprimer un flux, garder la tirelire
 * proposée ou arrêter le versement d'une réserve sans effacer le passé sans le dire, au cœur et par la ligne de
 * commande. L'écran : `apps/web/test/supprimer-flux-682-ecran-harnais.test.ts`. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  budgetPeriodContaining,
  cibleDuBrouillon,
  computeForecast,
  computePlan,
  dueDateStart,
  emptyLedger,
  euros,
  flowRemovalQuestionText,
  isOnce,
  keepTirelireProposal,
  montrerLeBrouillon,
  nouveauBrouillon,
  readTirelireProposals,
  validerLeBrouillon,
  type DueDateProposal,
  type FlowRemovalQuestion,
  type Ledger,
  type Need,
  type Operation,
  type PlannedFlow,
  type ProposalChoice,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const P = 'acc-principal';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const annuel = (anchorDate: string) => ({ interval: 1, unit: 'year' as const, anchorDate });
const LOYER: PlannedFlow = { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: P, periodicity: mensuel('2026-01-05'), dateWindowDays: 5 };
const TAXE: PlannedFlow = { id: 'taxe', name: 'Taxe', kind: 'fixedCharge', amount: euros(-1200), accountId: P, periodicity: annuel('2026-03-15'), dateWindowDays: 5 };

function banc(flux: PlannedFlow[] = [], asOf = LE_10) {
  let l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: mensuel('2026-01-02'), dateWindowDays: 5 }, ...flux.map((f) => ({ ...f })));
  let k = 0;
  const cible = {
    get ledger() {
      return l;
    },
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
    mainAccountId: () => P,
    upsert(key: keyof Ledger, row: { id: string }) {
      if ((row as { deletedAt?: string }).deletedAt) return; // la suite supprimée d'un arrêt (#855) ne se lit nulle part
      const t = (l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== row.id);
      l = { ...l, [key]: [...t, row] };
    },
    remove(key: keyof Ledger, id: string) {
      l = { ...l, [key]: (l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== id) };
    },
  };
  const s = new IncomeChargesSection(cible as never);
  const t = new TirelireSection(cible as never);
  const flux1 = (id: string) => l.plannedFlows.find((f) => f.id === id)!;
  const garder = (choix: ProposalChoice = {}, id = 'taxe') => {
    const r = keepTirelireProposal(l, cible.asOf, `echeance:${id}`, choix, cible.newId);
    if (!r.ok) throw new Error(r.message);
    for (const key of ['tirelires', 'needs', 'categories', 'plannedFlows', 'operations'] as const) for (const row of r.ecriture[key] ?? []) cible.upsert(key, row);
    return r;
  };
  return { cible, s, t, l: () => l, flux: flux1, versions: (nom: string) => l.plannedFlows.filter((f) => f.name === nom).sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? '')), garder };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `${mois}-10`).totals.margin / 100;
const prevu = (l: Ledger, fin: string, asOf = LE_10) => computeForecast(l, budgetPeriodContaining(fin, 1), asOf);
const solde = (l: Ledger, fin: string, asOf = LE_10) => prevu(l, fin, asOf).accounts.find((a) => a.id === P)!.end / 100;
const reserve = (l: Ledger, id: string, fin: string) => prevu(l, fin).tirelires.find((t) => t.id === id)!.end / 100;
const op = (x: Partial<Operation>): Operation => ({ id: 'op', accountId: P, origin: 'manual', date: '2026-07-01', label: 'X', normalizedLabel: 'X', amount: 0, state: 'untreated', ...x }) as Operation;
const impots = (b: ReturnType<typeof banc>) => {
  b.cible.upsert('tirelires', { id: 'impots', name: 'Impôts', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] } as never);
  b.cible.upsert('needs', { id: 'b', tirelireId: 'impots', kind: 'recurring', amount: euros(100), periodicity: mensuel('2026-01-01'), priority: 20 } as never);
};

describe('[niveau 1] #682 — supprimer un revenu ou une charge fixe (points 1 à 7)', () => {
  it('la question dit le nombre et le montant, et rien ne s’écrit', () => {
    const b = banc([LOYER, TAXE]);
    const avant = JSON.stringify(b.l());
    const r = b.s.retirer(b.flux('loyer'));
    expect(r).toMatchObject({ ok: false, question: { count: 5, total: euros(4000), end: '2026-06-30' } });
    expect(flowRemovalQuestionText((r as { question: FlowRemovalQuestion }).question)).toMatch(/^Ce flux compte déjà dans des périodes passées\. .*5 occurrences, pour un montant prévu de 4.000,00/);
    expect(b.s.questionDeRetrait(b.flux('taxe'))).toEqual({ count: 1, total: euros(1200), end: '2026-06-30' });
    expect(JSON.stringify(b.l())).toBe(avant);
  });

  it('arrêter pose la seule fin de validité', () => {
    const b = banc([LOYER]);
    expect(b.s.retirer(b.flux('loyer'), 'arreter')).toEqual({ ok: true });
    expect(b.flux('loyer')).toEqual({ ...LOYER, activeTo: '2026-06-30' });
    expect([marge(b.l(), '2026-03'), marge(b.l(), '2026-06'), marge(b.l(), '2026-07'), solde(b.l(), '2026-06-30'), solde(b.l(), '2026-07-31')]).toEqual([2200, 2200, 3000, 18200, 21200]);
  });

  it('supprimer, passé compris', () => {
    const b = banc([LOYER]);
    expect(b.s.retirer(b.flux('loyer'), 'supprimer')).toEqual({ ok: true });
    expect([b.versions('Loyer').length, marge(b.l(), '2026-03'), solde(b.l(), '2026-06-30')]).toEqual([0, 3000, 23000]);
  });

  it('[niveau 2] clos, ou une seule fois : « Arrêter » ne s’offre pas et se refuse', () => {
    const b = banc([{ ...LOYER, activeTo: '2026-06-20' }, { ...TAXE, activeTo: '2026-03-15' }]);
    for (const [id, stops] of [['loyer', '2026-06-20'], ['taxe', '2026-03-15']] as const) {
      const r = b.s.retirer(b.flux(id), 'arreter');
      expect(r).toMatchObject({ ok: false, question: { stops } });
      expect((r as { question: object }).question).not.toHaveProperty('end');
      expect(b.flux(id)).toBeDefined();
    }
  });

  it('[niveau 2] sans passé, ou un virement : aucune question', () => {
    const b = banc([{ ...TAXE, periodicity: annuel('2026-06-15') }, { ...LOYER, kind: 'transfer' }]);
    expect(b.s.retirer(b.flux('taxe'), 'arreter')).toMatchObject({ ok: false });
    expect([b.s.retirer(b.flux('taxe')), b.s.retirer(b.flux('loyer'))]).toEqual([{ ok: true }, { ok: true }]);
    expect(b.l().plannedFlows).toHaveLength(1);
  });

  it('un revenu réparti arrêté garde sa destination, et son versement se clôt avec lui', () => {
    const b = banc([{ ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(2400), periodicity: annuel('2026-06-15') }], '2026-01-05');
    b.s.repartir(b.flux('prime'), true);
    b.cible.asOf = '2026-08-10';
    const q = b.s.questionDeRetrait(b.flux('prime'))!;
    expect(q).toMatchObject({ count: 1, total: euros(2400), end: '2026-08-31', reserve: { name: 'Prime', removed: false, changesPeriod: false } });
    b.s.retirer(b.flux('prime'), 'arreter');
    expect(['01', '03', '06', '08', '09', '12'].map((m) => marge(b.l(), `2026-${m}`))).toEqual([3200, 3200, 3200, 3200, 3000, 3000]);
    expect(b.l().tirelires).toHaveLength(1);
    expect(b.l().needs).toMatchObject([{ activeTo: '2026-08-31' }]);
    expect(b.flux('prime').action).toEqual({ tirelireId: b.l().tirelires[0]!.id });
  });

  it('une réserve qui n’a jamais servi se retire avec l’arrêt du revenu, qui compte de nouveau directement', () => {
    // La marge de mars, de juin et de juillet, avant l'arrêt et après.
    for (const [ancrage, avant, apres] of [
      ['2026-03-15', [4200, 3100, 3100], [4200, 3000, 3000]],
      ['2025-06-15', [3000, 3100, 3100], [3000, 4200, 3000]],
    ] as const) {
      const prime: PlannedFlow = { ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), periodicity: annuel(ancrage) };
      const b = banc([prime]);
      const marges = () => ['03', '06', '07'].map((m) => marge(b.l(), `2026-${m}`));
      b.s.repartir(b.flux('prime'), true);
      expect(marges()).toEqual(avant);
      const q = b.s.questionDeRetrait(b.flux('prime'))!;
      expect(q.reserve).toEqual({ name: 'Prime', removed: true, changesPeriod: true });
      expect(flowRemovalQuestionText(q)).toMatch(/retirera aussi sa réserve « Prime », qui n’a pas encore servi : le budget de la période en cours changera/);
      b.s.retirer(b.flux('prime'), 'arreter');
      expect([b.l().tirelires, b.l().needs]).toEqual([[], []]);
      expect(b.versions('Prime')).toEqual([{ ...prime, activeTo: '2026-06-30' }]);
      expect(marges()).toEqual(apres);
    }
  });

  it('une réserve où est allée une occurrence d’une période close reste, même sans période finie versée', () => {
    const banque = () => {
      const b = banc([{ ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), periodicity: { interval: 6, unit: 'month', anchorDate: '2025-12-15' } }], '2026-06-20');
      b.cible.upsert('operations', op({ id: 'juin', date: '2026-06-15', amount: euros(1200), plannedFlowId: 'prime', plannedDate: '2026-06-15' }));
      b.s.repartir(b.flux('prime'), true);
      // Répartie avant #715, la réserve s'ouvrait dès juin, et cette occurrence y allait : l'état se monte à la main.
      b.cible.upsert('tirelires', { ...b.l().tirelires[0]!, openingDate: '2026-06-01' } as never);
      b.cible.asOf = '2026-07-05';
      return b;
    };
    const b = banque();
    const marges = () => ['06', '07', '08'].map((m) => marge(b.l(), `2026-${m}`));
    expect(b.l().needs).toMatchObject([{ activeFrom: '2026-07-01' }]);
    expect(marges()).toEqual([3000, 3200, 3200]);
    const q = b.s.questionDeRetrait(b.flux('prime'))!;
    expect(q.reserve).toEqual({ name: 'Prime', removed: false, changesPeriod: false });
    expect(flowRemovalQuestionText(q)).toMatch(/arrêtera aussi le versement de sa réserve/);
    expect(flowRemovalQuestionText(q)).not.toMatch(/retirera aussi|période en cours/);
    b.s.retirer(b.flux('prime'), 'arreter');
    expect(marges()).toEqual([3000, 3200, 3000]);
    expect(b.flux('prime')).toMatchObject({ activeTo: '2026-07-31', action: { tirelireId: b.l().tirelires[0]!.id } });
    expect(b.l().needs).toMatchObject([{ activeTo: '2026-07-31' }]);
    // « Supprimer, passé compris » ne change pas : la réserve, qui n'a pas servi, se retire (#587, point 9).
    const c = banque();
    c.s.retirer(c.flux('prime'), 'supprimer');
    expect([c.l().tirelires, c.l().needs, c.versions('Prime')]).toEqual([[], [], []]);
  });

  it('[niveau 2] un revenu saisonnier : ses mois comptés, puis plus rien n’est attendu après l’arrêt', () => {
    const b = banc([], '2026-01-05');
    expect(b.s.ajouter('income', { name: 'Gîte', amount: undefined, seasonal: true, annualTotal: euros(6000), months: [5, 6, 7, 8], waitAccountId: '' })).toMatchObject({ ok: true });
    b.cible.asOf = LE_10;
    const gite = b.versions('Gîte')[0]!;
    expect(b.s.questionDeRetrait(gite)).toMatchObject({ count: 1, total: euros(1500), end: '2026-06-30' });
    b.s.retirer(gite, 'arreter');
    expect([marge(b.l(), '2026-06'), marge(b.l(), '2026-07')]).toEqual([3500, 3000]);
    expect(solde(b.l(), '2026-08-31')).toBe(5000 + 8 * 3000 + 2 * 1500);
    // Déclaré dans la période en cours, il n'a encore aucun mois compté dans une période close.
    const c = banc();
    c.s.ajouter('income', { name: 'Gîte', amount: undefined, seasonal: true, annualTotal: euros(6000), months: [5, 6, 7, 8], waitAccountId: '' });
    expect(c.s.questionDeRetrait(c.versions('Gîte')[0]!)).toBeUndefined();
  });
});

describe('[niveau 1] #682 — garder la tirelire proposée (points 8 à 12)', () => {
  it('dans une nouvelle tirelire : le passé reste, l’échéance commence à la période en cours', () => {
    const b = banc([{ ...TAXE, activeTo: '2030-12-31' }]);
    const p = readTirelireProposals(b.l(), LE_10).proposals[0] as DueDateProposal;
    expect(p.start).toEqual({ from: '2026-06-01', pastKept: true });
    const r = b.garder();
    const [vieux, neuf] = b.versions('Taxe');
    expect(vieux).toEqual({ ...TAXE, activeTo: '2026-05-31' });
    expect(neuf).toEqual({ ...TAXE, id: neuf!.id, kind: 'dueDate', activeFrom: '2026-06-01', activeTo: '2030-12-31', action: { tirelireId: r.tirelire.id } });
    expect(r.dueDateFlow).toEqual({ from: '2026-06-01', pastKept: true, flowId: neuf!.id, closedId: 'taxe' });
    expect(['03', '06', '07'].map((m) => marge(b.l(), `2026-${m}`))).toEqual([1800, 2900, 2900]);
    expect([reserve(b.l(), r.tirelire.id, '2026-06-30'), reserve(b.l(), r.tirelire.id, '2026-07-31'), solde(b.l(), '2026-06-30')]).toEqual([100, 200, 21800]);
    expect(readTirelireProposals(b.l(), LE_10).proposals).toEqual([]);
  });

  it('dans une tirelire déjà ouverte, charge fixe ou échéance sans tirelire : elle ne paie pas l’échéance de mars', () => {
    for (const kind of ['fixedCharge', 'dueDate'] as const) {
      const b = banc([{ ...TAXE, kind }]);
      impots(b);
      const mars = marge(b.l(), '2026-03');
      expect(mars).toBe(kind === 'dueDate' ? 2900 : 1700);
      const p = readTirelireProposals(b.l(), LE_10).proposals[0] as DueDateProposal;
      expect(dueDateStart(b.l(), LE_10, p, { existingId: 'impots' }).pastKept).toBe(true);
      expect(dueDateStart(b.l(), LE_10, p).pastKept).toBe(kind === 'fixedCharge');
      b.garder({ tirelire: { existingId: 'impots' } });
      expect(b.versions('Taxe')).toHaveLength(2);
      expect(marge(b.l(), '2026-03')).toBe(mars);
      expect([reserve(b.l(), 'impots', '2026-06-30'), reserve(b.l(), 'impots', '2026-07-31')]).toEqual([700, 900]);
    }
  });

  it('[niveau 2] un seul flux sans passé, ou quand la tirelire du besoin le payait déjà tout entier', () => {
    const b = banc([{ ...TAXE, periodicity: annuel('2026-09-15') }]);
    expect(b.garder().dueDateFlow).toMatchObject({ pastKept: false, flowId: 'taxe' });
    expect(b.versions('Taxe')).toHaveLength(1);
    const c = banc([{ ...TAXE, action: { tirelireId: 'impots' } }]);
    impots(c);
    c.cible.upsert('needs', { id: 'n', tirelireId: 'impots', kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-03-15'), priority: 10 } as never);
    expect(c.garder().newNeed).toBe(false);
    expect(c.versions('Taxe')).toMatchObject([{ id: 'taxe', kind: 'dueDate' }]);
  });

  it('[niveau 2] close le jour de son ancrage, elle ne se lit pas « une seule fois »', () => {
    const b = banc([{ ...TAXE, periodicity: annuel('2026-05-31') }]);
    const avant = marge(b.l(), '2026-05');
    b.garder();
    const vieux = b.flux('taxe');
    expect([isOnce(vieux), vieux.activeTo, marge(b.l(), '2026-05'), marge(b.l(), '2025-05')]).toEqual([false, '2026-05-31', avant, 0]);
  });

  it('[niveau 2] une occurrence de la période en cours déjà reprise le reste sous la nouvelle version', () => {
    const b = banc([{ ...TAXE, periodicity: { interval: 3, unit: 'month', anchorDate: '2026-03-05' } }]);
    b.cible.upsert('operations', op({ id: 'mars', date: '2026-03-05', amount: euros(-1200), plannedFlowId: 'taxe', plannedDate: '2026-03-05' }));
    b.cible.upsert('operations', op({ id: 'juin', date: '2026-06-05', plannedFlowId: 'taxe', plannedDate: '2026-06-05' }));
    const avant = solde(b.l(), '2026-06-30');
    const r = b.garder();
    expect(b.l().operations).toMatchObject([{ id: 'mars', plannedFlowId: 'taxe' }, { id: 'juin', amount: 0, plannedFlowId: r.dueDateFlow!.flowId, plannedDate: '2026-06-05' }]);
    expect(solde(b.l(), '2026-06-30')).toBe(avant);
  });

  it('[niveau 2] un paiement proche de la coupure suit son occurrence, et lui seul change de version (ajouté par l’auditeur)', () => {
    for (const [echeance, paiement, suit] of [['2026-06-02', '2026-05-30', true], ['2026-05-30', '2026-06-02', false]] as const) {
      const b = banc([{ ...TAXE, periodicity: { interval: 6, unit: 'month', anchorDate: echeance === '2026-06-02' ? '2025-12-02' : echeance } }]);
      b.cible.upsert('accounts', { ...b.l().accounts[0]!, openingDate: '2025-11-01' } as never);
      const paye = op({ id: 'paye', date: paiement, amount: euros(-1200), plannedFlowId: 'taxe', plannedDate: echeance });
      b.cible.upsert('operations', paye);
      const avant = [solde(b.l(), '2026-05-31'), solde(b.l(), '2026-06-30')];
      const r = b.garder();
      expect(r.dueDateFlow!.pastKept).toBe(true);
      expect(b.l().operations).toEqual([{ ...paye, plannedFlowId: suit ? r.dueDateFlow!.flowId : 'taxe' }]);
      expect([solde(b.l(), '2026-05-31'), solde(b.l(), '2026-06-30')]).toEqual(avant);
    }
  });
});

describe('[niveau 1] #682 — arrêter le versement d’une réserve (point 17)', () => {
  const prime = (date: string) => {
    const b = banc([{ ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), periodicity: annuel(date) }], '2026-01-05');
    b.s.repartir(b.flux('prime'), true);
    b.cible.asOf = LE_10;
    const besoin = () => b.l().needs[0] as Need;
    return { ...b, besoin, res: b.l().tirelires[0]!.id };
  };

  it('la prime déjà passée, ou de la période en cours : une nouvelle version à partir de la période suivante', () => {
    for (const [date, mois] of [['2026-03-15', '2027-03'], ['2026-06-15', '2027-06'], ['2026-06-30', '2027-06']] as const) {
      const b = prime(date);
      const r = b.t.removeNeed(b.besoin(), 'arreter');
      const [vieux, neuf] = b.versions('Prime');
      expect(r).toEqual({ ok: true, cut: [{ closedId: 'prime', openedId: neuf!.id }] });
      expect([vieux!.activeTo, vieux!.action, neuf!.activeFrom, neuf!.action]).toEqual(['2026-06-30', { tirelireId: b.res }, '2026-07-01', undefined]);
      expect(['2026-03', '2026-06', '2026-07', mois].map((m) => marge(b.l(), m))).toEqual([3100, 3100, 3000, 4200]);
      expect([reserve(b.l(), b.res, '2026-06-30'), reserve(b.l(), b.res, '2026-07-31')]).toEqual([600, 600]);
      // Répartir de nouveau, dans la même période, reprend la réserve.
      b.s.repartir(neuf!, true);
      expect(b.l().tirelires).toHaveLength(1);
      expect(['2026-03', '2026-06', '2026-07', mois].map((m) => marge(b.l(), m))).toEqual([3100, 3100, 3100, 3100]);
    }
  });

  it('[niveau 2] une prime encore à venir : un seul flux', () => {
    const b = prime('2026-09-15');
    expect(b.t.removeNeed(b.besoin(), 'arreter')).toEqual({ ok: true });
    expect(b.versions('Prime')).toHaveLength(1);
    expect(['2026-06', '2026-07', '2026-09'].map((m) => marge(b.l(), m))).toEqual([3100, 3000, 4200]);
  });

  it('[niveau 2] plusieurs revenus dans la même réserve : chacun selon ce qu’il y a envoyé', () => {
    const b = prime('2026-03-15');
    b.cible.upsert('plannedFlows', { ...b.flux('prime'), id: 'bonus', name: 'Bonus', periodicity: annuel('2026-09-20') } as never);
    const avant = ['2026-03', '2026-06'].map((m) => computePlan(b.l(), `${m}-10`).totals);
    const r = b.t.removeNeed(b.besoin(), 'arreter');
    expect(r).toEqual({ ok: true, cut: [{ closedId: 'prime', openedId: b.versions('Prime')[1]!.id }] });
    expect(b.versions('Bonus')).toHaveLength(1);
    expect(b.flux('bonus').action).toBeUndefined();
    expect(['2026-03', '2026-06'].map((m) => computePlan(b.l(), `${m}-10`).totals)).toEqual(avant);
    expect(b.l().needs).toMatchObject([{ activeTo: '2026-06-30' }]);
    expect(['2026-07', '2026-09', '2027-03'].map((m) => marge(b.l(), m))).toEqual([3000, 4200, 4200]);
  });

  it('[niveau 2] une occurrence d’après la coupure, déjà masquée, le reste', () => {
    const b = prime('2026-03-15');
    b.cible.upsert('operations', op({ id: 'm', date: '2027-03-15', plannedFlowId: 'prime', plannedDate: '2027-03-15' }));
    b.t.removeNeed(b.besoin(), 'arreter');
    expect(b.l().operations).toMatchObject([{ plannedFlowId: b.versions('Prime')[1]!.id, plannedDate: '2027-03-15' }]);
  });
});

describe('[niveau 1] #682 — l’assistant et la ligne de commande (points 5, 13 et 14)', () => {
  async function enregistre(l: Ledger) {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
    store.setSetting('periodStartDay', 1);
    return store;
  }

  it('le brouillon pose la même question, sauf pour un flux que le projet n’enregistre pas', async () => {
    const b = banc([LOYER, { ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200) }], '2026-01-05');
    b.s.repartir(b.flux('prime'), true);
    b.cible.upsert('operations', op({ id: 'm', date: '2027-03-15', plannedFlowId: 'prime', plannedDate: '2027-03-15' }));
    const store = await enregistre(b.l());
    const projet = store.load();
    const brouillon = nouveauBrouillon(projet);
    let k = 0;
    const cible = cibleDuBrouillon(projet, brouillon, LE_10, () => `n${++k}`);
    const s = new IncomeChargesSection(cible);
    cible.upsert('plannedFlows', { ...LOYER, id: 'box', name: 'Box' });
    const flux = (id: string) => montrerLeBrouillon(projet, brouillon).plannedFlows.find((f) => f.id === id)!;
    expect(s.retirer(flux('box'))).toEqual({ ok: true });
    expect(s.retirer(flux('loyer'))).toMatchObject({ ok: false, question: { count: 5, end: '2026-06-30' } });
    expect(s.retirer(flux('loyer'), 'arreter')).toEqual({ ok: true });
    const r = new TirelireSection(cible).removeNeed(montrerLeBrouillon(projet, brouillon).needs[0]!, 'arreter');
    expect(store.load().plannedFlows).toEqual(projet.plannedFlows);
    validerLeBrouillon(store, projet, brouillon);
    const apres = store.load();
    expect(apres.plannedFlows.find((f) => f.id === 'loyer')).toMatchObject({ activeTo: '2026-06-30' });
    expect(apres.operations[0]!.plannedFlowId).toBe((r as { cut: Array<{ openedId: string }> }).cut[0]!.openedId);
    expect(marge(apres, '2026-03')).toBe(2300);
  });

  it('supprimer-ligne et garder-tirelire-proposee', async () => {
    const b = banc([LOYER, { ...LOYER, id: 'bail', name: 'Bail', activeTo: '2026-06-20' }, TAXE, { ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200) }], '2026-01-05');
    b.s.repartir(b.flux('prime'), true);
    const store = await enregistre(b.l());
    const fichier = join(mkdtempSync(join(tmpdir(), 'tirelire-682-')), 'essai.sqlite');
    writeFileSync(fichier, store.export());
    const jouer = async (...args: string[]) => {
      const sortie: string[] = [];
      const erreurs: string[] = [];
      const code = await executer([args[0]!, fichier, '--date', LE_10, ...args.slice(1)], { sortie: (x: string) => sortie.push(x), erreur: (x: string) => erreurs.push(x) } as never);
      return { code, erreurs: erreurs.join('\n'), json: () => JSON.parse(sortie.join('\n')) };
    };
    const octets = () => readFileSync(fichier).toString('base64');
    const avant = octets();
    const refus = await jouer('supprimer-ligne', '--flux', 'Loyer');
    expect(refus.code).toBe(1);
    expect(refus.erreurs).toMatch(/5 occurrences.*4.000,00.*--retrait arreter.*30 juin 2026.*--retrait supprimer/);
    expect(octets()).toBe(avant);
    expect((await jouer('supprimer-ligne', '--flux', 'Loyer', '--retrait', 'arreter')).code).toBe(0);
    // Un flux déjà arrêté n'offre que « Supprimer, passé compris » : l'autre réponse se refuse, sans rien écrire.
    const nonOfferte = await jouer('supprimer-ligne', '--flux', 'Bail', '--retrait', 'arreter');
    expect([nonOfferte.code, octets() === avant]).toEqual([1, true]);
    expect(nonOfferte.erreurs).toMatch(/s’arrête le 20 juin 2026.*Seule réponse : --retrait supprimer/);
    const proposees = (await jouer('tirelires-proposees')).json();
    expect(proposees.proposals).toMatchObject([{ key: 'echeance:taxe', start: { from: '2026-06-01', pastKept: true, text: expect.stringMatching(/à partir du 1er juin 2026 ; avant, il reste ce qu’il était/) } }]);
    const gardee = (await jouer('garder-tirelire-proposee', '--cle', 'echeance:taxe')).json();
    expect(gardee).toMatchObject({ flowId: expect.stringMatching(/^flow_/), dueDateFrom: '2026-06-01', closedFlowId: 'taxe' });
    const reserveRetiree = banc([{ ...TAXE, id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200) }]);
    reserveRetiree.s.repartir(reserveRetiree.flux('prime'), true);
    const autre = join(mkdtempSync(join(tmpdir(), 'tirelire-682-')), 'autre.sqlite');
    writeFileSync(autre, (await enregistre(reserveRetiree.l())).export());
    const dit: string[] = [];
    expect(await executer(['supprimer-ligne', autre, '--date', LE_10, '--flux', 'Prime'], { sortie: () => {}, erreur: (x: string) => dit.push(x) } as never)).toBe(1);
    expect(dit.join('\n')).toMatch(/retirera aussi sa réserve « Prime ».*le budget de la période en cours changera/);
    const arret = (await jouer('supprimer-ligne', '--besoin', b.l().needs[0]!.id, '--retrait', 'arreter')).json();
    expect(arret.cutIncomes).toMatchObject([{ closedFlowId: 'prime', openedFlowId: expect.stringMatching(/^flow_/) }]);
  });
});
