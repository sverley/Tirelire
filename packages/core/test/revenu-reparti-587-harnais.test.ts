/**
 * Harnais d'audit de #587 — un revenu réparti sur l'année : le cœur et la ligne de commande. Composé des tests
 * du codeur, complétés (« ajouté par l'auditeur »). Données inventées (D84) : l'exemple de référence de l'issue.
 * L'écran : `apps/web/test/revenu-reparti-587-ecran-harnais.test.ts`.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 0 · l'irréparable : une correction après une période versée ne réécrit pas les soldes passés, et une
 *   réserve qui a servi ne se retire pas (points 8, 9 et 18) ;
 * - 1 · une promesse tombe : la ligne de commande répartit, corrige et refuse comme l'écran (I12, points 14 et 18) ;
 * - 2 · un cas est faux : ce qui se propose, se crée, se lit, et ce que le budget et le suivi en font.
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
  addMonths,
  applyMatch,
  applyPatchToLedger,
  avantDeValider,
  budgetPeriodContaining,
  cibleDuBrouillon,
  computePlan,
  appliquerBudget,
  ecrireBudgetJson,
  emptyLedger,
  euros,
  flowAdvancedFields,
  importerBudgetJson,
  indexLedger,
  montrerLeBrouillon,
  nouveauBrouillon,
  preparerValidation,
  proposeMatches,
  readAlerts,
  reglerDansLeBrouillon,
  tirelireBalance,
  tirelireValidityState,
  type ISODate,
  type IncomeChargeEntry,
  type Ledger,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_5 = '2026-01-05';

function banc(asOf: ISODate = LE_5, startDay = 1) {
  const l = emptyLedger({ periodStartDay: startDay });
  l.accounts.push(
    { id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  );
  l.plannedFlows.push({ id: 'paie', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'c', periodicity: { interval: 1, unit: 'month', anchorDate: '2025-12-02' }, dateWindowDays: 5 });
  let n = 0;
  const cible = {
    ledger: l,
    asOf,
    upsert: (k: keyof Ledger, row: { id: string }) => {
      if ((row as { deletedAt?: string }).deletedAt) return; // la suite supprimée d'un arrêt (#855) ne se lit nulle part
      const t = l[k] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove: (k: keyof Ledger, id: string) => {
      const t = l[k] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
    newId: () => `n${++n}`,
    mainAccountId: () => 'c',
    periodStart: () => budgetPeriodContaining(cible.asOf, startDay).start,
  };
  const s = new IncomeChargesSection(cible as never);
  const tirelires = new TirelireSection(cible as never);
  const prime = () => l.plannedFlows.find((f) => f.name.startsWith('Prime'))!;
  const versements = () => l.needs.filter((x) => x.kind === 'payout').sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
  const marges = (n = 12, de: ISODate = asOf) => Array.from({ length: n }, (_, i) => computePlan(l, addMonths(de, i)).totals.margin / 100);
  return { l, cible, s, tirelires, prime, versements, marges, lire: () => s.repartition(prime()) };
}
const PRIME: IncomeChargeEntry = { name: 'Prime', amount: euros(2400), interval: 1, unit: 'year', date: '2026-06-15', accountId: 'c', spread: true };
const reparti = (asOf?: ISODate, saisie: Partial<IncomeChargeEntry> = {}, startDay?: number) => {
  const b = banc(asOf, startDay);
  expect(b.s.ajouter('income', { ...PRIME, ...saisie })).toEqual({ ok: true, shortcut: false });
  return b;
};
const douze = (v: number) => Array(12).fill(v);

describe('[niveau 2] #587 — déclarer et répartir', () => {
  it('point 1 — un rythme non mensuel demande sa date, première occurrence, et la refuse vide ; un flux mensuel garde son jour', () => {
    const b = banc();
    for (const genre of ['income', 'fixedCharge'] as const) {
      expect(b.s.ajouter(genre, { ...PRIME, spread: false, date: '' })).toMatchObject({ ok: false, message: expect.stringContaining('prochaine date') });
      expect(b.s.ajouter(genre, { ...PRIME, spread: false }).ok).toBe(true);
      expect(b.l.plannedFlows.at(-1)!.periodicity).toEqual({ interval: 1, unit: 'year', anchorDate: '2026-06-15' });
    }
    expect(b.s.ajouter('income', { name: 'Loyer perçu', amount: 100, interval: 1, unit: 'month', day: 12, accountId: 'c' }).ok).toBe(true);
    expect(b.l.plannedFlows.at(-1)!.periodicity.anchorDate).toBe('2025-12-12');
  });

  it('point 2 — la case ne se propose que pour un revenu qui saute des mois, et dit la part', () => {
    const { s } = banc();
    const part = (x: Partial<IncomeChargeEntry>, avances?: object) => s.repartitionSaisie('income', { ...PRIME, ...x }, avances ? { ...s.valeursAvancees('income'), ...avances } : undefined)?.perPeriod;
    expect(part({})).toBe(euros(200));
    expect(part({ amount: euros(1200), unit: 'month', interval: 6 })).toBe(euros(200));
    expect(part({ amount: euros(1200), unit: 'month', interval: 1 }, { months: [6, 11] })).toBe(euros(200));
    expect(part({ unit: 'month', interval: 1 })).toBeUndefined();
    expect(part({ unit: 'month', interval: 1 }, { months: [] })).toBeUndefined();
    expect(part({ unit: 'week', interval: 9 })).toBeUndefined();
    expect(part({}, { activeTo: '2026-06-15' })).toBeUndefined();
    expect(part({}, { activeTo: '2027-06-14' })).toBeUndefined();
    expect(s.repartitionSaisie('fixedCharge', PRIME)).toBeUndefined();
    expect(s.ajouter('income', { ...PRIME, unit: 'month', day: 5 })).toMatchObject({ ok: false, message: expect.stringContaining('saute des mois') });
  });

  it('points 1 et 2 — une ligne d’aide annuelle propose sa date ; la recopier est son raccourci, sauf à répartir ou à une autre date (ajouté par l’auditeur)', () => {
    const { s } = banc();
    const a = s.aide('income')!;
    const annuelle = { ...a, interval: 1, unit: 'year' as const, version: { ...a.version, interval: 1, unit: 'year' as const, anchorDate: '2026-06-15' } };
    const essai = (x: Partial<IncomeChargeEntry> = {}) => {
      const b = banc();
      (b.s as { aide: unknown }).aide = () => annuelle;
      expect(b.s.valeurs('income').date).toBe('2026-06-15');
      return b.s.ajouter('income', { name: a.name, amount: a.amount, ...x });
    };
    expect(essai()).toEqual({ ok: true, shortcut: true });
    expect(essai({ spread: true })).toEqual({ ok: true, shortcut: false });
    expect(essai({ date: '2026-07-15' })).toEqual({ ok: true, shortcut: false });
    expect(essai({ date: '' }).ok).toBe(false);
  });

  it('points 3 et 4 — 3 200,00 de marge chaque mois ; sans la case, tout compte en juin', () => {
    const b = reparti();
    expect(b.marges()).toEqual(douze(3200));
    expect(computePlan(b.l, '2026-06-05').totals.incomes).toBe(euros(3000));
    expect(b.s.repartir(b.prime(), false)).toBe('');
    expect(b.marges()).toEqual([3000, 3000, 3000, 3000, 3000, 5400, 3000, 3000, 3000, 3000, 3000, 3000]);
    expect(b.s.repartir(b.prime(), true)).toBe('');
    expect(b.marges()).toEqual(douze(3200));
    const semestre = reparti(LE_5, { amount: euros(1200), unit: 'month', interval: 6 });
    expect(semestre.marges()).toEqual(douze(3200));
    expect(semestre.versements()).toMatchObject([{ amount: euros(1200), periodicity: { interval: 6 } }]);
    const deux = banc();
    expect(deux.s.ajouter('income', { ...PRIME, amount: euros(1200), unit: 'month', day: 15 }, { ...deux.s.valeursAvancees('income'), months: [6, 11] }).ok).toBe(true);
    expect(deux.marges()).toEqual(douze(3200));
    expect(deux.versements()[0]!.periodicity).toEqual({ interval: 12, unit: 'month', anchorDate: '2025-12-15' });
    // Un montant qui ne tombe pas juste : le cycle fait exactement le montant (D29).
    expect(reparti(LE_5, { amount: euros(1000) }).marges().reduce((t, m) => t + Math.round(m * 100), 0)).toBe(euros(37000));
  });

  it('point 3 — un début de période au 28', () => {
    const b = reparti(LE_5, {}, 28);
    expect(b.l.tirelires[0]!.openingDate).toBe('2025-12-28');
    expect(b.marges()).toEqual(douze(3200));
  });

  it('point 5 — ce qui se crée', () => {
    const b = banc();
    b.l.categories.push({ id: 'cat', name: 'Revenus', nature: 'income' });
    b.s.ajouter('income', PRIME, { ...b.s.valeursAvancees('income'), categoryId: 'cat', locks: true });
    expect(b.l.tirelires).toEqual([{ id: expect.any(String), name: 'Prime', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] }]);
    const [t] = b.l.tirelires;
    expect(b.l.needs).toEqual([{ id: expect.any(String), tirelireId: t!.id, kind: 'payout', amount: euros(2400), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-06-15' }, priority: 0, activeFrom: '2026-01-01' }]);
    expect(b.prime().action).toEqual({ categoryId: 'cat', state: 'lock', tirelireId: t!.id });
    b.s.repartir(b.prime(), false);
    expect(b.prime().action).toEqual({ categoryId: 'cat', state: 'lock' });
  });

  it('point 6 — le début du versement', () => {
    const debut = (asOf: ISODate, x: Partial<IncomeChargeEntry> = {}, jour?: number) => reparti(asOf, x, jour).versements()[0]!.activeFrom;
    expect(debut('2026-06-20', { date: '2027-06-15' })).toBe('2026-07-01');
    expect(debut('2026-06-20', { date: '2027-05-31' })).toBe('2026-06-01');
    expect(debut('2026-06-20', { date: '2030-06-15' })).toBe('2029-07-01');
    expect(debut('2026-06-20', { date: '2200-06-15' })).toBe('2199-07-01');
    expect(debut('2026-06-20', { date: '2020-06-10' })).toBe('2026-06-01');
    expect(debut('2026-07-20', { date: '2020-06-10' })).toBe('2026-07-01');
    expect(debut('2026-06-29', { date: '2027-06-28' }, 28)).toBe('2026-07-28');
    expect(debut('2026-06-29', { date: '2027-06-27' }, 28)).toBe('2026-06-28');
    // La prime de juin déjà reçue ailleurs : la réserve attend la suivante.
    const b = banc('2026-06-20');
    b.s.ajouter('income', { ...PRIME, spread: false });
    b.l.operations.push({ id: 'o', accountId: 'c', origin: 'imported', date: '2026-06-15', label: 'PRIME', normalizedLabel: 'PRIME', amount: euros(2400), state: 'reconciled', plannedFlowId: b.prime().id, plannedDate: '2026-06-15' });
    b.s.repartir(b.prime(), true);
    expect(b.versements()[0]!.activeFrom).toBe('2026-07-01');
  });
});

describe('[niveau 2] #587 — la ligne d’un revenu réparti', () => {
  it('point 7 — la part et le compte où l’argent attend', () => {
    const b = reparti();
    expect(b.lire()).toMatchObject({ status: 'spread', steps: [{ perPeriod: euros(200) }] });
    expect(b.s.changerCompteDAttente(b.prime(), 'livret')).toBe('');
    expect(b.l.tirelires[0]!.placement).toEqual([{ accountId: 'livret', share: { kind: 'variable' } }]);
    expect(b.s.changerCompteDAttente(b.prime(), '')).toBe('');
    expect(b.l.tirelires[0]!.placement).toEqual([]);
    const plusieurs = [{ accountId: 'livret', share: { kind: 'fixed' as const, amount: 100 } }, { accountId: 'c', share: { kind: 'variable' as const } }];
    b.l.tirelires[0] = { ...b.l.tirelires[0]!, placement: plusieurs };
    expect(b.s.attendEnUnLieu(b.l.tirelires[0]!)).toBe(false);
    expect(b.s.changerCompteDAttente(b.prime(), 'livret')).toContain('plusieurs comptes');
    expect(b.l.tirelires[0]!.placement).toEqual(plusieurs);
  });

  it('point 8 — sans période finie versée, la réserve suit sur place, début compris', () => {
    const b = reparti('2026-01-20');
    b.s.changerMontant(b.prime(), euros(3600));
    expect(b.versements()).toMatchObject([{ amount: euros(3600), activeFrom: '2026-01-01' }]);
    b.s.changerDate(b.prime(), '2027-06-15');
    expect(b.versements()).toMatchObject([{ activeFrom: '2026-07-01', periodicity: { anchorDate: '2027-06-15' } }]);
    expect(b.lire()).toMatchObject({ steps: [{ from: '2026-07-01', perPeriod: euros(300) }] });
    b.s.changerDate(b.prime(), '2026-06-15');
    b.s.poserRythme(b.prime(), 6, 'month');
    expect(b.versements()).toMatchObject([{ amount: euros(3600), activeFrom: '2026-01-01', periodicity: { interval: 6, anchorDate: '2026-06-15' } }]);
    b.s.renommer(b.prime(), 'Prime d’été');
    expect(b.l.tirelires[0]!.name).toBe('Prime');
    // Un mois retiré de sa liste, par le panneau.
    const m = banc();
    m.s.ajouter('income', { ...PRIME, amount: euros(1200), unit: 'month', day: 15 }, { ...m.s.valeursAvancees('income'), months: [6, 11] });
    expect(m.s.enregistrerPanneau(m.prime(), 'income', { ...flowAdvancedFields(m.prime()), months: [6] })).toBe('');
    expect(m.versements()).toMatchObject([{ amount: euros(1200) }]);
  });

  it('[niveau 0] point 8 — après une période versée, à partir de la suivante ; les soldes passés ne changent pas', () => {
    const b = reparti();
    b.cible.asOf = '2026-03-10';
    const soldes = () => ['2026-01-31', '2026-02-28', '2026-03-31'].map((d) => tirelireBalance(b.l.tirelires[0]!, indexLedger(b.l), d));
    const avant = soldes();
    expect(avant).toEqual([-200, -400, -600].map(euros));
    b.s.changerMontant(b.prime(), euros(3600));
    expect(b.versements()).toMatchObject([{ amount: euros(2400), activeTo: '2026-03-31' }, { amount: euros(3600), activeFrom: '2026-04-01' }]);
    expect(soldes()).toEqual(avant);
    expect(b.lire()).toMatchObject({ steps: [{ perPeriod: euros(200) }, { from: '2026-04-01', perPeriod: euros(300) }] });
    // Corrigé de nouveau dans la même période : la version à venir se corrige, sans en ajouter une.
    b.s.changerMontant(b.prime(), euros(4800));
    b.s.poserRythme(b.prime(), 6, 'month');
    expect(b.versements()).toMatchObject([{ amount: euros(2400) }, { amount: euros(4800), activeFrom: '2026-04-01', periodicity: { interval: 6 } }]);
    expect(soldes()).toEqual(avant);
    // En avril, une période finie a été versée : de nouveau à partir de la suivante.
    b.cible.asOf = '2026-04-10';
    b.s.changerMontant(b.prime(), euros(600));
    expect(b.versements()).toMatchObject([{ activeTo: '2026-03-31' }, { activeTo: '2026-04-30' }, { amount: euros(600), activeFrom: '2026-05-01' }]);
  });

  it('point 8 — corrigé à part, le versement ne bouge plus, et la ligne dit ce qu’il verse', () => {
    const b = reparti();
    b.tirelires.editNeedAmount(b.versements()[0]!, euros(1200));
    b.s.changerMontant(b.prime(), euros(3600));
    expect(b.versements()).toMatchObject([{ amount: euros(1200) }]);
    expect(b.lire()).toMatchObject({ status: 'spread', steps: [{ perPeriod: euros(100) }] });
  });

  it('[niveau 0] point 9 — la réserve qui n’a jamais servi se retire, par chacun des gestes ; servie, elle reste', () => {
    type Banc = ReturnType<typeof banc>;
    const gestes: Array<[string, (b: Banc) => void]> = [
      ['décocher', (b) => b.s.repartir(b.prime(), false)],
      ['supprimer', (b) => b.s.retirer(b.prime())],
      ['charge fixe', (b) => b.s.enregistrerPanneau(b.prime(), 'fixedCharge', flowAdvancedFields(b.prime()))],
      ['tous les mois', (b) => b.s.changerRythme(b.prime(), 'unit', 'month')],
      ['en semaines', (b) => b.s.changerRythme(b.prime(), 'unit', 'week')],
      ['une seule fois', (b) => b.s.enregistrerPanneau(b.prime(), 'income', { ...flowAdvancedFields(b.prime()), activeTo: '2026-06-15' })],
    ];
    for (const [nom, geste] of gestes) {
      const b = reparti('2026-01-20');
      geste(b);
      expect([b.l.tirelires, b.l.needs], nom).toEqual([[], []]);
      expect(b.prime()?.action, nom).toBeUndefined();
      // Servie, elle reste, son versement clos à la fin de la période en cours.
      const c = reparti('2026-01-20');
      c.cible.asOf = '2026-03-10';
      geste(c);
      expect(c.versements(), nom).toMatchObject([{ activeTo: '2026-03-31' }]);
      expect(c.l.tirelires, nom).toHaveLength(1);
      expect(c.prime()?.action, nom).toBeUndefined();
      expect(tirelireValidityState(c.l.tirelires[0]!, indexLedger(c.l), '2026-05-01'), nom).toBe('active');
    }
    const deja = reparti();
    deja.tirelires.editOpeningBalance(deja.l.tirelires[0]!, euros(50));
    deja.s.repartir(deja.prime(), false);
    expect(deja.versements()).toMatchObject([{ activeTo: '2026-01-31' }]);
    // Révisée dans la période : la version à venir n'a rien à clore.
    const r = reparti();
    r.cible.asOf = '2026-03-10';
    r.s.changerMontant(r.prime(), euros(3600));
    r.s.repartir(r.prime(), false);
    expect(r.versements()).toMatchObject([{ amount: euros(2400), activeTo: '2026-03-31' }]);
  });

  it('[niveau 0] point 9 — une seule opération ventilée sur la réserve, dès la première période, la garde (ajouté par l’auditeur)', () => {
    for (const geste of ['décocher', 'supprimer'] as const) {
      const b = reparti('2026-06-16');
      const { id } = b.l.tirelires[0]!;
      b.l.operations.push({ id: 'o', accountId: 'c', origin: 'imported', date: '2026-06-15', label: 'PRIME', normalizedLabel: 'PRIME', amount: euros(2400), state: 'reconciled', plannedFlowId: b.prime().id, plannedDate: '2026-06-15' });
      b.l.subOperations.push({ id: 'so', operationId: 'o', tirelireId: id, share: { kind: 'variable' } });
      if (geste === 'décocher') b.s.repartir(b.prime(), false);
      else b.s.retirer(b.prime());
      expect(b.versements(), geste).toMatchObject([{ tirelireId: id, activeTo: '2026-06-30' }]);
      expect(tirelireBalance(b.l.tirelires[0]!, indexLedger(b.l), '2026-07-31'), geste).toBe(euros(2200));
    }
  });

  it('point 10 — retirer la réserve ou son versement décoche la case', () => {
    const b = reparti();
    b.tirelires.removeTirelire(b.l.tirelires[0]!);
    expect(b.prime().action).toBeUndefined();
    expect(b.lire()).toEqual({ status: 'offered', perPeriod: euros(200) });
    const c = reparti();
    const t = c.l.tirelires[0]!;
    c.l.needs.push({ id: 'autre', tirelireId: t.id, kind: 'recurring', amount: 100, priority: 20 });
    c.tirelires.removeNeed(c.versements()[0]!);
    expect(c.prime().action).toBeUndefined();
    expect(c.l.tirelires).toHaveLength(1);
  });

  it('point 11 — un revenu qui va déjà ailleurs, et une réserve montée à la main', () => {
    const b = banc();
    b.s.ajouter('income', { ...PRIME, spread: false });
    b.l.tirelires.push({ id: 'v', name: 'Vacances', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    const avec = (action: PlannedFlow['action']) => (b.cible.upsert('plannedFlows', { ...b.prime(), action } as PlannedFlow), b.lire());
    const ailleurs = { status: 'elsewhere', tirelires: [{ id: 'v' }] };
    expect(avec({ tirelireId: 'v' })).toMatchObject(ailleurs);
    expect(avec({ allocation: [{ tirelireId: 'v', share: { kind: 'fixed', amount: 100 } }] })).toMatchObject(ailleurs);
    b.l.categories.push({ id: 'cat', name: 'Primes', nature: 'income', tirelireId: 'v' });
    expect(avec({ categoryId: 'cat' })).toMatchObject(ailleurs);
    expect(b.s.repartir(b.prime(), true)).toContain('Vacances');
    b.l.needs.push({ id: 'p', tirelireId: 'v', kind: 'payout', amount: euros(2400), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-06-15' }, priority: 0 });
    expect(avec({ categoryId: 'cat' })).toMatchObject(ailleurs);
    expect(avec({ allocation: [{ tirelireId: 'v', share: { kind: 'fixed', amount: 100 } }] })).toMatchObject(ailleurs);
    expect(avec({ tirelireId: 'v' })).toMatchObject({ status: 'spread', steps: [{ perPeriod: euros(200) }] });
    expect(avec({ allocation: [{ tirelireId: 'v', share: { kind: 'percent', pct: 100 } }] })).toMatchObject({ status: 'spread' });
    b.s.changerMontant(b.prime(), euros(1200));
    expect(b.versements()).toMatchObject([{ amount: euros(1200) }]);
  });
});

describe('[niveau 2] #587 — le suivi, l’assistant, le format', () => {
  it('point 12 — rien ne s’annonce avec 1 200,00 déjà de côté ; sans, le suivi annonce la réserve', () => {
    const b = reparti();
    const surLaReserve = (d: ISODate) => readAlerts(b.l, { today: d }).filter((a) => JSON.stringify(a).includes(b.l.tirelires[0]!.id));
    expect(surLaReserve(LE_5).length).toBeGreaterThan(0);
    b.tirelires.editOpeningBalance(b.l.tirelires[0]!, euros(1200));
    for (const d of [LE_5, '2026-05-05']) expect(surLaReserve(d), d).toEqual([]);
  });

  it('point 13 — la prime reçue rejoint la réserve, et les virements suivent', () => {
    const b = reparti();
    b.s.changerCompteDAttente(b.prime(), 'livret');
    b.cible.upsert('plannedFlows', { ...b.prime(), labelPattern: 'PRIME' } as PlannedFlow);
    b.l.operations.push({ id: 'o', accountId: 'c', origin: 'imported', date: '2026-06-15', label: 'PRIME JUIN', normalizedLabel: 'PRIME JUIN', amount: euros(2400), state: 'untreated' });
    const m = proposeMatches(b.l, '2026-06-01', '2026-06-30').find((x) => x.operationId === 'o')!;
    const l = applyPatchToLedger(b.l, applyMatch(b.l, m));
    expect(l.subOperations).toMatchObject([{ operationId: 'o', tirelireId: b.l.tirelires[0]!.id }]);
    const virement = (d: ISODate) => computePlan(l, d).transfers.find((t) => t.accountId === 'livret');
    expect(virement('2026-06-16')).toMatchObject({ net: euros(1200) });
    l.operations.push({ id: 'v', accountId: 'c', origin: 'manual', date: '2026-06-16', label: 'Vers livret', normalizedLabel: '', amount: -euros(1200), state: 'reconciled', transferAccountId: 'livret' });
    l.subOperations.push({ id: 'vs', operationId: 'v', tirelireId: b.l.tirelires[0]!.id, share: { kind: 'variable' } });
    expect(virement('2026-07-02')).toMatchObject({ net: -euros(200) });
  });

  it('points 3 et 7 — dans l’assistant ouvert sur la section Revenus, la réserve suit le début de période, et la validation l’écrit', () => {
    const { l } = banc();
    let n = 0;
    const b = nouveauBrouillon(l, 'revenus');
    const cible = cibleDuBrouillon(l, b, LE_5, () => `a${++n}`);
    const s = new IncomeChargesSection(cible);
    s.ajouter('income', PRIME);
    expect(s.changerCompteDAttente(s.flows.at(-1)!, 'livret')).toBe('');
    reglerDansLeBrouillon(b, 'periodStartDay', 28);
    avantDeValider(l, b, LE_5);
    const montre = montrerLeBrouillon(l, b);
    expect(montre.tirelires).toMatchObject([{ openingDate: '2025-12-28', placement: [{ accountId: 'livret' }] }]);
    expect(montre.needs).toMatchObject([{ activeFrom: '2025-12-28' }]);
    expect(computePlan(montre, LE_5).totals.margin).toBe(euros(3200));
    const { preparation, difference } = preparerValidation(l, b);
    expect(preparation.ok).toBe(true);
    expect(difference.tables.tirelires!.ajouts).toHaveLength(1);
    expect(difference.tables.needs!.ajouts).toHaveLength(1);
  });

  it('point 15 — le budget JSON emporte et reprend l’ensemble tel quel', async () => {
    const b = reparti();
    const r = importerBudgetJson(ecrireBudgetJson(b.l), emptyLedger());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const store = await LedgerStore.create({ sqlJs: SQL });
    appliquerBudget(store, r.application);
    const repris = store.load();
    store.close();
    for (const k of ['tirelires', 'needs', 'plannedFlows'] as const) expect(repris[k], k).toMatchObject(JSON.parse(JSON.stringify(b.l[k]).replaceAll('"accountId":"c"', '"accountId":"acc-principal"')));
    expect(new IncomeChargesSection({ ...b.cible, ledger: repris } as never).repartition(repris.plannedFlows.find((f) => f.name === 'Prime')!)).toMatchObject({ status: 'spread', steps: [{ perPeriod: euros(200) }] });
  });
});

/** Répartie en janvier, lue le 10 mars : deux périodes finies versées. */
const enMars = () => {
  const b = reparti();
  b.cible.asOf = '2026-03-10';
  return b;
};
const recocher = (b: ReturnType<typeof banc>) => expect(b.s.repartir(b.prime(), true)).toBe('');

describe('[niveau 2] #587, point 18 — recocher reprend la réserve d’avant', () => {
  it('décocher puis recocher dans la même période : comme si rien n’avait été fait', () => {
    const b = enMars();
    b.s.changerCompteDAttente(b.prime(), 'livret');
    const avant = structuredClone(b.l);
    for (let i = 0; i < 2; i++) {
      b.s.repartir(b.prime(), false);
      expect(b.lire()).toMatchObject({ status: 'offered', perPeriod: euros(200) });
      recocher(b);
      expect(b.l).toEqual(avant);
    }
    expect(b.marges(12, '2026-03-10')).toEqual(Array(12).fill(3200));
  });

  it('de « 1 an » à « 6 mois » par l’unité d’abord : une part en mars, le nouveau versement en avril', () => {
    const b = enMars();
    b.s.changerRythme(b.prime(), 'unit', 'month');
    b.s.changerRythme(b.prime(), 'interval', 6);
    recocher(b);
    expect(b.l.tirelires).toHaveLength(1);
    expect(b.versements()).toMatchObject([
      { amount: euros(2400), periodicity: { interval: 12 }, activeTo: '2026-03-31' },
      { amount: euros(2400), periodicity: { interval: 6 }, activeFrom: '2026-04-01' },
    ]);
    expect(b.versements()[1]!.activeTo).toBeUndefined();
    expect(b.marges(3, '2026-03-10')).toEqual([3200, 3400, 3400]);
  });

  it('[niveau 0] montant ou date changés entre-temps : les soldes passés ne changent pas ; une révision de la période se retrouve', () => {
    const b = enMars();
    const solde = () => tirelireBalance(b.l.tirelires[0]!, indexLedger(b.l), '2026-02-28');
    expect(solde()).toBe(euros(-400));
    b.s.repartir(b.prime(), false);
    b.s.changerMontant(b.prime(), euros(3600));
    recocher(b);
    expect(b.versements()).toMatchObject([{ amount: euros(2400), activeTo: '2026-03-31' }, { amount: euros(3600), activeFrom: '2026-04-01' }]);
    b.s.repartir(b.prime(), false);
    recocher(b);
    expect(b.versements()).toMatchObject([{ amount: euros(2400), activeTo: '2026-03-31' }, { amount: euros(3600), activeFrom: '2026-04-01' }]);
    expect(solde()).toBe(euros(-400));
    // La seule date, d'un montant sans reste d'arrondi : sur place, aucune part ne change.
    const d = enMars();
    d.s.repartir(d.prime(), false);
    d.s.changerDate(d.prime(), '2026-07-15');
    recocher(d);
    expect(d.versements()).toMatchObject([{ amount: euros(2400), activeFrom: '2026-01-01', periodicity: { anchorDate: '2026-07-15' } }]);
    expect(d.versements()[0]!.activeTo).toBeUndefined();
  });

  it('sans période finie versée, la réserve gardée pour son « Déjà de côté » se corrige sur place, début compris', () => {
    const b = reparti('2026-01-20');
    b.tirelires.editOpeningBalance(b.l.tirelires[0]!, euros(50));
    b.s.repartir(b.prime(), false);
    b.s.changerDate(b.prime(), '2027-06-15');
    recocher(b);
    expect(b.l.tirelires).toHaveLength(1);
    expect(b.versements()).toMatchObject([{ activeFrom: '2026-07-01', periodicity: { anchorDate: '2027-06-15' } }]);
  });

  it('un revenu supprimé puis ressaisi au même nom, réparti, reprend la réserve', () => {
    const b = enMars();
    b.s.retirer(b.prime());
    expect(b.s.ajouter('income', PRIME).ok).toBe(true);
    expect(b.l.tirelires).toHaveLength(1);
    expect(b.marges(12, '2026-03-10')).toEqual(Array(12).fill(3200));
  });

  it('un revenu qui finit garde sa fin', () => {
    const b = enMars();
    b.prime().activeTo = '2028-06-20';
    b.versements()[0]!.activeTo = '2028-06-30';
    b.s.repartir(b.prime(), false);
    recocher(b);
    expect(b.versements()).toMatchObject([{ activeFrom: '2026-01-01', activeTo: '2028-06-30' }]);
  });

  it('non reconnue, ou à une période suivante : une réserve neuve', () => {
    type Banc = ReturnType<typeof banc>;
    const cas: Array<[string, (b: Banc) => void]> = [
      ['revenu renommé', (b) => b.s.renommer(b.prime(), 'Prime d’été')],
      ['période suivante', (b) => (b.cible.asOf = '2026-04-10')],
      ['fin du versement corrigée', (b) => (b.versements()[0]!.activeTo = '2026-04-30')],
      ['un autre besoin en vigueur', (b) => b.l.needs.push({ id: 'x', tirelireId: b.l.tirelires[0]!.id, kind: 'monthly', amount: 100, priority: 2 } as never)],
      ['un autre flux y va', (b) => (b.l.plannedFlows[0]!.action = { tirelireId: b.l.tirelires[0]!.id })],
    ];
    for (const [nom, geste] of cas) {
      const b = enMars();
      const { id } = b.l.tirelires[0]!;
      b.s.repartir(b.prime(), false);
      geste(b);
      recocher(b);
      expect(b.l.tirelires, nom).toHaveLength(2);
      expect(b.lire(), nom).toMatchObject({ status: 'spread', tirelire: { id: b.l.tirelires[1]!.id } });
      expect(b.prime().action?.tirelireId, nom).not.toBe(id);
    }
  });

  it('de plusieurs réserves, celle dont le versement a commencé le plus tard', () => {
    for (const [de, attendue] of [['2026-02-01', 'autre'], ['2025-12-01', undefined]] as const) {
      const b = enMars();
      const t = b.l.tirelires[0]!;
      b.s.repartir(b.prime(), false);
      b.l.tirelires.push({ ...t, id: 'autre', openingDate: '2025-12-01' });
      b.l.needs.push({ ...b.versements()[0]!, id: 'v', tirelireId: 'autre', activeFrom: de });
      recocher(b);
      expect(b.prime().action?.tirelireId).toBe(attendue ?? t.id);
    }
  });

  it('dans l’assistant aussi : la validation n’ajoute aucune tirelire ni aucun versement (ajouté par l’auditeur)', () => {
    const { l } = enMars();
    let n = 0;
    const b = nouveauBrouillon(l, 'revenus');
    const s = new IncomeChargesSection(cibleDuBrouillon(l, b, '2026-03-10', () => `a${++n}`));
    const prime = () => s.flows.find((f) => f.name === 'Prime')!;
    s.repartir(prime(), false);
    expect(s.repartition(prime())).toMatchObject({ status: 'offered' });
    expect(s.repartir(prime(), true)).toBe('');
    avantDeValider(l, b, '2026-03-10');
    const montre = montrerLeBrouillon(l, b);
    expect(montre.tirelires).toEqual(l.tirelires);
    expect(montre.needs.filter((x) => !x.deletedAt)).toEqual(l.needs); // sans la suite supprimée de l’arrêt (#855)
    expect(computePlan(montre, '2026-03-10').totals.margin).toBe(euros(3200));
  });
});

describe('[niveau 1] #587 — la ligne de commande (I12)', () => {
  const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
    if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
    let sortie = '';
    let erreur = '';
    const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: () => JSON.parse(sortie) };
  };

  it('point 14 — répartir, lire, corriger, placer, ne plus répartir', async () => {
    const { l } = banc();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) if (r.id !== 'c') store.upsert(k, r as never);
    store.upsert('plannedFlows', { ...l.plannedFlows[0]!, accountId: 'acc-principal' });
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-587-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    const lire = async () => {
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
      const x = s.load();
      s.close();
      return x;
    };
    const base = [f, '--date', LE_5];
    const ajout = ['ajouter-flux', ...base, '--genre', 'income', '--nom', 'Prime', '--montant', '240000', '--tous-les', '1', '--unite', 'year'];
    expect((await jouer(...ajout, '--repartir', 'oui')).erreur).toContain('prochaine date');
    expect((await jouer(...ajout, '--jour', '15')).code).not.toBe(0);
    expect((await jouer(...ajout, '--le', '2026-06-15', '--attend-sur', 'Livret')).code).not.toBe(0);
    const r = await jouer(...ajout, '--le', '2026-06-15', '--repartir', 'oui', '--attend-sur', 'Livret', '--valider');
    expect(r.erreur).toBe('');
    expect(r.json()).toMatchObject({ spread: { status: 'spread', perPeriod: 20000, tirelireName: 'Prime' } });
    const lu = async () => (await jouer('flux-prevus', ...base)).json().groups[0].flows.find((x: { name: string }) => x.name === 'Prime');
    expect((await lu()).spread).toMatchObject({ status: 'spread', perPeriod: 20000, placement: [{ accountName: 'Livret' }] });
    const corriger = ['corriger-flux', ...base, '--flux', 'Prime'];
    expect((await jouer(...corriger, '--montant', '120000', '--tous-les', '6', '--unite', 'month', '--attend-sur', 'aucun', '--valider')).json()).toMatchObject({ spread: { perPeriod: 20000, placement: [] } });
    expect((await lire()).needs).toMatchObject([{ kind: 'payout', amount: 120000, periodicity: { interval: 6 } }]);
    expect((await jouer(...corriger, '--repartir', 'non', '--valider')).json()).toMatchObject({ spread: { status: 'offered', perPeriod: 20000 } });
    expect((await lire()).tirelires.filter((t) => !t.deletedAt)).toEqual([]);
    expect((await jouer('corriger-flux', ...base, '--flux', 'Salaire', '--repartir', 'oui')).erreur).toContain('saute des mois');
    expect((await jouer(...corriger, '--repartir', 'oui', '--valider')).code).toBe(0);
    expect((await jouer('supprimer-ligne', ...base, '--flux', 'Prime', '--valider')).code).toBe(0);
    expect((await lire()).tirelires.filter((t) => !t.deletedAt)).toEqual([]);
  });

  it('point 18 — la ligne de commande fait de même', async () => {
    const b = enMars();
    const store = await LedgerStore.create({ sqlJs: SQL });
    const compte = (r: object) => JSON.parse(JSON.stringify(r).replaceAll('"accountId":"c"', '"accountId":"acc-principal"'));
    for (const k of LEDGER_KEYS) for (const r of b.l[k] as Array<{ id: string }>) if (r.id !== 'c') store.upsert(k, compte(r) as never);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-587-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    const corriger = ['corriger-flux', f, '--date', '2026-03-10', '--flux', 'Prime'];
    expect((await jouer(...corriger, '--repartir', 'non', '--valider')).json()).toMatchObject({ spread: { status: 'offered' } });
    expect((await jouer(...corriger, '--repartir', 'oui', '--valider')).json()).toMatchObject({ spread: { status: 'spread', tirelireId: b.l.tirelires[0]!.id, steps: [{ perPeriod: 20000 }] } });
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
    const lu = s.load();
    s.close();
    expect(lu.tirelires.filter((t) => !t.deletedAt)).toHaveLength(1);
    expect(lu.needs.filter((n) => !n.deletedAt && !n.activeTo)).toHaveLength(1);
  });
});
