/**
 * Harnais d'audit de #676, composé parmi les tests du codeur et complété : corriger un revenu ou une charge fixe sans
 * réécrire le passé sans le dire, au cœur, dans le brouillon de l'assistant et par la ligne de commande. L'écran :
 * `apps/web/test/corriger-flux-676-ecran-harnais.test.ts`. Données inventées (D84) : l'exemple de référence de l'issue.
 *
 * Niveaux (D83) : 1 pour la question et ses deux réponses (principe 4, I10) et la ligne de commande (I12) ; 2 pour les
 * règles des points 5 à 10.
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
  applyPatchToLedger,
  avantDeValider,
  budgetPeriodContaining,
  cibleDuBrouillon,
  computeForecast,
  computePlan,
  emptyLedger,
  euros,
  flowAdvancedFields,
  flowPanelFields,
  flowQuestionText,
  hidePlannedOperation,
  indexLedger,
  montrerLeBrouillon,
  nouveauBrouillon,
  proposeMatches,
  runPipeline,
  saveFlowPanel,
  tirelireBalance,
  validerLeBrouillon,
  type FlowAdvancedFields,
  type FlowChange,
  type Ledger,
  type Operation,
  type PastAnswer,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const P = 'acc-principal';
const mensuel = (date: string, interval = 1) => ({ interval, unit: 'month' as const, anchorDate: date });

function banc({ asOf = LE_10, debut = 1, loyer = {}, salaire = {} }: { asOf?: string; debut?: number; loyer?: Partial<PlannedFlow>; salaire?: Partial<PlannedFlow> } = {}) {
  let l = emptyLedger({ periodStartDay: debut });
  l.accounts.push(
    { id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'c2', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  );
  l.plannedFlows.push(
    { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: mensuel('2026-01-02'), dateWindowDays: 3, ...salaire },
    { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: P, periodicity: mensuel('2026-01-05'), dateWindowDays: 3, ...loyer },
  );
  let k = 0;
  const cible = {
    get ledger() {
      return l;
    },
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, debut).start,
    mainAccountId: () => P,
    upsert(key: keyof Ledger, row: { id: string }) {
      if ((row as { deletedAt?: string }).deletedAt) return; // la suite supprimée d'un arrêt (#855) ne se lit nulle part
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: keyof Ledger, id: string) {
      const t = l[key] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
  };
  const s = new IncomeChargesSection(cible as never);
  const flux = (id: string) => l.plannedFlows.find((f) => f.id === id)!;
  const versions = (nom: string) => l.plannedFlows.filter((f) => f.name === nom).sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
  const corriger = (id: string, c: FlowChange, r?: PastAnswer) => s.corriger(flux(id), c, r);
  const panneau = (id: string, v: Partial<FlowAdvancedFields>, r?: PastAnswer, genre?: 'income' | 'fixedCharge') => {
    const f = flux(id);
    const ligne = s.ligneDuPanneau(f, genre ?? (f.kind as 'income'), { ...flowAdvancedFields(f), ...v });
    if (!ligne.ok) throw new Error(ligne.message);
    return s.enregistrerLigne(f, ligne.row, r);
  };
  return { cible, s, flux, versions, corriger, panneau, l: () => l, appliquer: (p: Parameters<typeof applyPatchToLedger>[1]) => void (l = applyPatchToLedger(l, p)) };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `2026-${mois}-10`).totals.margin / 100;
const solde = (l: Ledger, fin: string) => computeForecast(l, budgetPeriodContaining(fin, 1), LE_10).accounts.find((a) => a.id === P)!.end / 100;
/** Ce que le Plan montre des périodes closes et de la période en cours. */
const passe = (l: Ledger) => ['01', '02', '03', '04', '05', '06'].map((m) => computePlan(l, `2026-${m}-10`));
/** Le banc et une prime annuelle de 1 200,00 en mars, non répartie. */
const avecPrime = (x: Partial<PlannedFlow> = {}) => {
  const b = banc();
  b.l().plannedFlows.push({ id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), accountId: P, periodicity: mensuel('2026-03-25', 12), dateWindowDays: 3, ...x });
  return b;
};
const op = (x: Partial<Operation>): Operation => ({ id: 'op', accountId: P, origin: 'imported', date: '2026-07-01', label: 'X', normalizedLabel: 'X', amount: 0, state: 'classified', ...x }) as Operation;

describe('[niveau 1] #676 — la question et ses réponses (points 1 à 4)', () => {
  it('« Loyer » à 900,00 : rien sans réponse ; la question a les mots de #591', () => {
    const b = banc();
    const avant = JSON.stringify(b.l());
    const r = b.corriger('loyer', { amount: euros(900) });
    expect(r).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
    expect(flowQuestionText({ from: '2026-07-01' })).toMatch(/^Ce flux compte déjà dans des périodes passées/);
    expect(JSON.stringify(b.l())).toBe(avant);
  });

  it('à partir de la période suivante : le passé et le mois en cours restent, juillet change', () => {
    const b = banc({ loyer: { activeTo: '2027-12-31', labelPattern: 'LOYER' } });
    const avant = passe(b.l());
    expect([marge(b.l(), '03'), solde(b.l(), '2026-06-30'), solde(b.l(), '2026-07-31')]).toEqual([2200, 18200, 20400]);
    const loyer = { ...b.flux('loyer') };
    const r = b.corriger('loyer', { amount: euros(900) }, 'suivante');
    const [vieux, neuf] = b.versions('Loyer');
    expect(r).toEqual({ ok: true, openedId: neuf!.id });
    expect(vieux).toEqual({ ...loyer, activeTo: '2026-06-30' });
    expect(neuf).toEqual({ ...loyer, id: neuf!.id, amount: euros(-900), activeFrom: '2026-07-01' });
    expect(passe(b.l())).toEqual(avant);
    expect([marge(b.l(), '07'), solde(b.l(), '2026-06-30'), solde(b.l(), '2026-07-31')]).toEqual([2100, 18200, 20300]);
  });

  it('aussi le passé : la correction en place, telle quelle', () => {
    const b = banc();
    expect(b.corriger('loyer', { amount: euros(900) }, 'aussi-le-passe')).toEqual({ ok: true });
    expect(b.versions('Loyer')).toEqual([{ ...banc().flux('loyer'), amount: euros(-900) }]);
    expect([marge(b.l(), '03'), solde(b.l(), '2026-06-30')]).toEqual([2100, 17600]);
  });

  it('le jour, le rythme, le compte, le genre et un mois déjà tombé la posent ; une autre période en cours aussi', () => {
    for (const c of [{ anchorDate: '2026-01-07' }, { interval: 2 }, { unit: 'week' }, { accountId: 'c2' }] as FlowChange[]) expect(banc().corriger('loyer', c), JSON.stringify(c)).toMatchObject({ question: { from: '2026-07-01' } });
    expect(banc().panneau('loyer', {}, undefined, 'income')).toMatchObject({ question: { from: '2026-07-01' } });
    expect(banc().panneau('loyer', { months: [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12] })).toMatchObject({ question: { from: '2026-07-01' } });
    expect(banc({ debut: 28 }).corriger('loyer', { amount: 1 })).toMatchObject({ question: { from: '2026-06-28' } });
  });

  it('une catégorie qui envoie à une tirelire retire la part du budget : la question se pose ; sans tirelire, non', () => {
    const b = banc();
    b.l().tirelires.push({ id: 't', name: 'Maison', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    b.l().categories.push({ id: 'k', name: 'Maison', nature: 'expense', tirelireId: 't' } as never, { id: 'k0', name: 'Divers', nature: 'expense' } as never);
    expect(b.panneau('loyer', { categoryId: 'k0' })).toEqual({ ok: true });
    expect(b.panneau('loyer', { categoryId: 'k' })).toMatchObject({ question: { from: '2026-07-01' } });
  });

  it('du panneau : la nouvelle porte toute la saisie ; un début plus tardif clôt l’ancienne sa veille', () => {
    const b = banc();
    expect(b.panneau('loyer', { months: [1, 3, 5, 7, 9, 11], activeFrom: '2026-09-15', activeTo: '2027-03-31', dateWindowDays: 7 }, 'suivante').ok).toBe(true);
    const [vieux, neuf] = b.versions('Loyer');
    expect(vieux).toEqual({ ...banc().flux('loyer'), activeTo: '2026-09-14' });
    expect(neuf).toMatchObject({ activeFrom: '2026-09-15', activeTo: '2027-03-31', dateWindowDays: 7, periodicity: { months: [1, 3, 5, 7, 9, 11] } });
  });
});

describe('[niveau 2] #676 — sans question (points 7, 8 et 10)', () => {
  it('un flux clos ou qui finit avant la période suivante n’offre que le passé, et dit quand il s’arrête', () => {
    for (const activeTo of ['2026-04-30', '2026-06-30']) {
      const b = banc({ loyer: { activeTo } });
      const r = b.corriger('loyer', { amount: euros(900) });
      expect(r).toMatchObject({ ok: false, question: { stops: activeTo } });
      expect(r.ok ? '' : r.message).toMatch(/30 (avril|juin) 2026/);
      expect(b.corriger('loyer', { amount: euros(900) }, 'suivante').ok).toBe(false);
      expect(b.versions('Loyer')).toHaveLength(1);
      expect(b.corriger('loyer', { amount: euros(900) }, 'aussi-le-passe')).toEqual({ ok: true });
    }
  });

  it('un flux sans passé, ou une correction sans effet sur lui, s’écrit aussitôt ; « suivante » s’y refuse', () => {
    expect(banc({ loyer: { periodicity: mensuel('2026-06-05') } }).corriger('loyer', { amount: 1 })).toEqual({ ok: true });
    expect(banc({ loyer: { activeFrom: '2026-06-01' } }).corriger('loyer', { amount: 1 })).toEqual({ ok: true });
    const b = banc();
    expect(b.panneau('loyer', { dateWindowDays: 9, toleranceAbs: 500, labelPattern: 'LOYER', variable: true, locks: true })).toEqual({ ok: true });
    expect(b.panneau('loyer', { months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] })).toEqual({ ok: true });
    expect(b.corriger('loyer', { amount: euros(800) })).toEqual({ ok: true });
    expect(b.panneau('loyer', { activeFrom: '2026-03-01', activeTo: '2027-01-31' })).toEqual({ ok: true });
    expect(b.flux('loyer')).toMatchObject({ activeFrom: '2026-03-01', activeTo: '2027-01-31', variable: true });
    expect(b.panneau('loyer', { dateWindowDays: 2 }, 'suivante').ok).toBe(false);
    expect(b.flux('loyer').dateWindowDays).toBe(9);
  });

  it('un flux unique se corrige sur place', () => {
    const b = banc({ loyer: { periodicity: mensuel('2026-03-05'), activeFrom: '2026-03-01', activeTo: '2026-03-05' } });
    expect(b.corriger('loyer', { amount: euros(900) })).toEqual({ ok: true });
  });

  it('une échéance corrigée ou dont on fait une charge fixe pose la question (#721)', () => {
    const b = banc({ loyer: { kind: 'dueDate', action: { tirelireId: 't' } } });
    b.l().tirelires.push({ id: 't', name: 'Maison', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    const ligne = (v: object) => {
      const f = b.flux('loyer');
      const r = saveFlowPanel(b.l(), LE_10, f, { ...flowPanelFields(f), ...v });
      if (!r.ok) throw new Error(r.message);
      return r.row;
    };
    expect(b.s.enregistrerLigne(b.flux('loyer'), ligne({ amount: euros(900) }))).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
    expect(b.s.enregistrerLigne(b.flux('loyer'), ligne({ amount: euros(900) }), 'aussi-le-passe')).toEqual({ ok: true });
    expect(b.s.enregistrerLigne(b.flux('loyer'), ligne({ kind: 'fixedCharge' }))).toMatchObject({ question: { from: '2026-07-01' } });
    const avant = passe(b.l());
    expect(b.s.enregistrerLigne(b.flux('loyer'), ligne({ kind: 'fixedCharge' }), 'suivante').ok).toBe(true);
    expect(b.versions('Loyer').map((f) => f.kind)).toEqual(['dueDate', 'fixedCharge']);
    expect(passe(b.l())).toEqual(avant);
  });
});

describe('[niveau 2] #676 — les opérations déjà reprises et les paiements près de la coupure (points 5 et 6)', () => {
  const masque = () => {
    const b = banc();
    b.appliquer(hidePlannedOperation(b.l(), 'loyer', '2026-08-05').patch);
    return b;
  };
  it('l’occurrence d’août masquée le reste sous la nouvelle version ; l’opération garde le reste', () => {
    const b = masque();
    const avant = { ...b.l().operations[0]! };
    const r = b.corriger('loyer', { amount: euros(900) }, 'suivante');
    expect(solde(b.l(), '2026-08-31')).toBe(23300);
    expect(b.l().operations).toEqual([{ ...avant, plannedFlowId: r.ok && r.openedId }]);
  });
  it('une reprise d’avant la coupure reste à l’ancienne ; d’après, elle suit la nouvelle, même à une autre date (#681)', () => {
    const b = masque();
    b.l().operations.push(op({ id: 'mai', date: '2026-05-05', amount: euros(-800), state: 'reconciled', plannedFlowId: 'loyer', plannedDate: '2026-05-05' }));
    const avant = structuredClone(b.l().operations);
    const r = b.corriger('loyer', { amount: euros(900), anchorDate: '2026-01-07' }, 'suivante');
    expect(b.l().operations).toEqual([{ ...avant[0]!, plannedFlowId: r.ok && r.openedId }, avant[1]]);
    // 5 000,00, quatre salaires, les loyers de mai et juin à 800,00, celui de juillet à 900,00 ; août est masqué.
    expect(solde(b.l(), '2026-08-31')).toBe(14500);
  });
  it('une occurrence d’après la coupure payée en avance ou corrigée ne se compte qu’une fois, et l’opération garde le reste', () => {
    const b = banc({ asOf: '2026-06-29', loyer: { periodicity: mensuel('2026-01-01') } });
    b.l().operations.push(
      op({ id: 'avance', date: '2026-06-29', amount: euros(-800), state: 'reconciled', plannedFlowId: 'loyer', plannedDate: '2026-07-01' }),
      op({ id: 'corrigee', origin: 'manual', date: '2026-08-03', amount: euros(-750), state: 'untreated', plannedFlowId: 'loyer', plannedDate: '2026-08-01' }),
    );
    const avant = structuredClone(b.l().operations);
    const fins = () => ['2026-07-31', '2026-08-31', '2026-09-30'].map((d) => solde(b.l(), d));
    const [juillet, aout, septembre] = fins();
    const r = b.corriger('loyer', { amount: euros(900) }, 'suivante');
    expect(b.l().operations).toEqual(avant.map((o) => ({ ...o, plannedFlowId: r.ok && r.openedId })));
    expect(fins()).toEqual([juillet, aout, septembre! - 100]);
  });
  it('dans l’assistant : le brouillon le montre, la validation l’écrit', async () => {
    const b = masque();
    const projet = b.l();
    const br = nouveauBrouillon(projet);
    let k = 0;
    const s = new IncomeChargesSection(cibleDuBrouillon(projet, br, LE_10, () => `b${++k}`));
    const loyer = () => s.flows.find((f) => f.id === 'loyer')!;
    expect(s.corriger(loyer(), { amount: euros(900) })).toMatchObject({ question: { from: '2026-07-01' } });
    expect(s.corriger(loyer(), { amount: euros(900) }, 'suivante').ok).toBe(true);
    expect(projet.plannedFlows).toHaveLength(2);
    expect(solde(montrerLeBrouillon(projet, br), '2026-08-31')).toBe(23300);
    // Un flux que le brouillon seul porte se corrige sans question, même daté du passé.
    expect(s.ajouter('fixedCharge', { name: 'Box', amount: euros(30), interval: 1, unit: 'month', day: 3, accountId: P }).ok).toBe(true);
    expect(s.corriger(s.flows.find((f) => f.name === 'Box')!, { amount: euros(40), anchorDate: '2026-01-03' })).toEqual({ ok: true });
    s.retirer(s.flows.find((f) => f.name === 'Box')!);
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const r of projet[key] as Array<{ id: string }>) store.upsert(key, r as never);
    store.setSetting('periodStartDay', 1);
    avantDeValider(projet, br, LE_10);
    validerLeBrouillon(store, store.load(), br);
    const ecrit = store.load();
    expect(solde(ecrit, '2026-08-31')).toBe(23300);
    expect(ecrit.operations[0]!.plannedFlowId).toBe(ecrit.plannedFlows.find((f) => f.activeFrom === '2026-07-01')!.id);
    store.close();
  });

  const d_office = (b: ReturnType<typeof banc>) => {
    runPipeline(b.l(), '2026-06-01', '2026-08-31', (p) => (b.appliquer(p), b.l()));
    return b.l().operations.map((o) => [o.plannedFlowId, o.plannedDate]);
  };
  it('3 200,00 reçus le 26 juillet reprennent d’office le 28 de la nouvelle version ; 800,00 du 2 juillet, le 30 juin de l’ancienne', () => {
    const a = banc({ asOf: '2026-07-10', debut: 28, salaire: { periodicity: mensuel('2026-01-28'), labelPattern: 'PAIE', dateWindowDays: 5 } });
    const r = a.corriger('salaire', { amount: euros(3200) }, 'suivante');
    a.l().operations.push(op({ date: '2026-07-26', amount: euros(3200), label: 'PAIE', normalizedLabel: 'PAIE' }));
    expect(d_office(a)).toEqual([[r.ok && r.openedId, '2026-07-28']]);
    const b = banc({ loyer: { periodicity: mensuel('2026-01-30'), labelPattern: 'LOYER', dateWindowDays: 5 } });
    b.corriger('loyer', { amount: euros(900) }, 'suivante');
    b.l().operations.push(op({ date: '2026-07-02', amount: euros(-800), label: 'LOYER', normalizedLabel: 'LOYER' }));
    expect(d_office(b)).toEqual([['loyer', '2026-06-30']]);
  });
  it('hors tolérance aussi, et pour un flux borné à la main : le paiement se propose à la version qui a l’occurrence', () => {
    const b = banc({ loyer: { periodicity: mensuel('2026-01-30'), labelPattern: 'LOYER', dateWindowDays: 5, activeTo: '2026-06-30' } });
    b.l().plannedFlows.push({ ...b.flux('loyer'), id: 'suite', amount: euros(-900), activeFrom: '2026-07-01', activeTo: undefined } as never);
    b.l().operations.push(op({ date: '2026-07-02', amount: euros(-830), label: 'LOYER', normalizedLabel: 'LOYER', state: 'untreated' }));
    expect(proposeMatches(b.l(), '2026-01-01', '2026-12-31')).toMatchObject([{ flowId: 'loyer', expectedDate: '2026-06-30', auto: false }]);
  });
  it('rien ne se reconnaît ni ne se propose pour une date hors de la validité', () => {
    const b = banc({ loyer: { labelPattern: 'LOYER', activeTo: '2026-06-30', activeFrom: '2026-03-01' } });
    for (const [date, montant] of [['2026-07-04', -800], ['2026-07-05', -900], ['2026-02-06', -800]] as const) {
      b.l().operations = [op({ date, amount: euros(montant), label: 'LOYER', normalizedLabel: 'LOYER' })];
      expect(proposeMatches(b.l(), '2026-01-01', '2026-12-31'), date).toEqual([]);
    }
  });
});

describe('[niveau 2] #676 — un revenu réparti ou saisonnier (point 9)', () => {
  const reparti = (saisie: object = {}, asOf = '2026-01-05') => {
    const b = banc({ asOf });
    expect(b.s.ajouter('income', { name: 'Prime', amount: euros(1200), accountId: P, interval: 12, unit: 'month', date: '2026-03-25', spread: true, ...saisie } as never).ok).toBe(true);
    b.cible.asOf = LE_10;
    return { ...b, id: b.l().plannedFlows.at(-1)!.id };
  };
  const reserve = (l: Ledger, d: string) => tirelireBalance(l.tirelires[0]!, indexLedger(l), d);

  it('montant et date posent la question (#721), le rythme non ; aussi le passé, la marge ne change pas', () => {
    for (const [c, demande] of [[{ amount: euros(2400) }, true], [{ anchorDate: '2026-02-20' }, true], [{ interval: 6 }, false]] as Array<[FlowChange, boolean]>) {
      const b = reparti();
      const marges = () => passe(b.l()).map((p) => p.totals);
      const avant = marges();
      if (demande) expect(b.corriger(b.id, c)).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
      expect(b.corriger(b.id, c, demande ? 'aussi-le-passe' : undefined)).toEqual({ ok: true });
      expect(marges()).toEqual(avant);
    }
    const s = reparti({ amount: undefined, seasonal: true, annualTotal: euros(9600), months: [3, 4, 5, 6], date: undefined, spread: undefined });
    expect(s.s.corrigerSaison(s.flux(s.id), { annualTotal: euros(12000) })).toBe('');
    expect(s.versions('Prime')).toHaveLength(1);
  });

  it('ne plus le répartir la pose : l’ancienne reste répartie, la nouvelle non, et le versement se clôt', () => {
    const b = reparti();
    const [avant, solde31] = [passe(b.l()), reserve(b.l(), '2026-05-31')];
    expect(b.corriger(b.id, { spread: false })).toMatchObject({ question: { from: '2026-07-01' } });
    expect(b.corriger(b.id, { spread: false }, 'suivante').ok).toBe(true);
    const [vieille, neuve] = b.versions('Prime');
    expect(vieille).toMatchObject({ activeTo: '2026-06-30', action: { tirelireId: b.l().tirelires[0]!.id } });
    expect(b.s.repartition(neuve!)?.status).toBe('offered');
    expect(b.l().needs.filter((n) => n.kind === 'payout')).toMatchObject([{ activeTo: '2026-06-30' }]);
    expect(passe(b.l())).toEqual(avant);
    expect(reserve(b.l(), '2026-05-31')).toBe(solde31);
    // Répartie de nouveau dans la même période, la nouvelle version reprend la même réserve ; le passé ne bouge pas.
    expect(b.corriger(neuve!.id, { spread: true })).toEqual({ ok: true });
    expect(b.l().tirelires).toHaveLength(1);
    expect(passe(b.l())).toEqual(avant);
    expect(marge(b.l(), '07')).toBe(2300);
  });

  it('une occurrence antérieure à la réserve la pose ; la nouvelle version reste répartie sur la même réserve', () => {
    const b = reparti({}, '2026-04-10');
    const avant = passe(b.l());
    expect(b.corriger(b.id, { amount: euros(2400) })).toMatchObject({ question: { from: '2026-07-01' } });
    expect(b.corriger(b.id, { amount: euros(2400) }, 'suivante').ok).toBe(true);
    const [vieille, neuve] = b.versions('Prime');
    expect(b.l().tirelires).toHaveLength(1);
    expect(neuve!.action).toEqual(vieille!.action);
    expect(b.s.repartition(neuve!)).toMatchObject({ status: 'spread' });
    expect(passe(b.l())).toEqual(avant);
    expect(computePlan(b.l(), '2026-07-10').totals.margin).toBe(euros(2200 + 200));
  });
});

describe('[niveau 1] #676 — répartir dans la correction même, à partir de la période suivante (point 3)', () => {
  const ouvrir = (b: ReturnType<typeof banc>, c: FlowChange) => {
    const r = b.corriger('prime', c, 'suivante');
    expect(r).toMatchObject({ ok: true });
    return b.versions('Prime').at(-1)!;
  };

  it('le montant ou le rythme avec la case : la réserve commence avec la version, le mois en cours ne change pas', () => {
    for (const [prime, c, juillet] of [
      [{}, { amount: euros(2400), spread: true }, 2400],
      [{ periodicity: mensuel('2026-01-25') }, { interval: 6, spread: true }, 2400],
    ] as const) {
      const b = avecPrime(prime);
      const avant = passe(b.l());
      const neuve = ouvrir(b, c);
      expect(passe(b.l())).toEqual(avant);
      expect(b.l().tirelires).toMatchObject([{ openingDate: '2026-07-01' }]);
      expect(marge(b.l(), '07')).toBe(juillet);
      // Corrigée encore avant de commencer, elle garde son début.
      expect(b.corriger(neuve.id, { amount: euros(3600) })).toEqual({ ok: true });
      expect(passe(b.l())).toEqual(avant);
    }
  });

  it('une réserve arrêtée dans la même période reprend à la suivante, au nouveau montant, sans toucher au mois en cours', () => {
    for (const debut of ['2026-06-05', '2026-02-05']) {
      const b = avecPrime();
      b.cible.asOf = debut;
      expect(b.corriger('prime', { spread: true }).ok).toBe(true);
      b.cible.asOf = LE_10;
      const reserve = b.l().tirelires[0]!.id;
      // Une opération y est allée : arrêtée, la réserve reste.
      b.l().operations.push(op({ date: '2026-06-06', amount: euros(10) }));
      b.l().subOperations.push({ id: 'sop', operationId: 'op', share: { kind: 'variable' }, tirelireId: reserve });
      expect(b.corriger('prime', { spread: false }, b.s.questionDe(b.flux('prime'), { spread: false }) && 'aussi-le-passe').ok).toBe(true);
      // Reprise, elle porte de nouveau sa part déclarée : l'avertissement né de l'arrêt s'en va, seul.
      const chiffres = () => passe(b.l()).map(({ warnings: _avertissements, ...p }) => p);
      const avant = chiffres();
      const neuve = ouvrir(b, { amount: euros(2400), spread: true });
      expect(chiffres()).toEqual(avant);
      expect(b.l().tirelires).toHaveLength(1);
      expect(b.s.repartition(neuve)).toMatchObject({ status: 'spread', tirelire: { id: reserve } });
      expect(marge(b.l(), '07')).toBe(2400);
    }
  });
});

describe('[niveau 2] #676 — un revenu réparti dont la nouvelle version n’a plus qu’une occurrence (point 9)', () => {
  /** Une prime valide jusqu'en avril 2027, répartie à cette date, ou pas encore. */
  const prime = (le?: string, x: Partial<PlannedFlow> = {}) => {
    const b = avecPrime({ activeTo: '2027-04-30', ...x });
    if (le) {
      b.cible.asOf = le;
      expect(b.corriger('prime', { spread: true }).ok).toBe(true);
      b.cible.asOf = LE_10;
    }
    return b;
  };
  /** Sans les avertissements : « ne porte plus sa part déclarée » lit la prime attendue (D96), que la correction change. */
  const chiffres = (l: Ledger) => passe(l).map(({ warnings: _avertissements, ...p }) => p);
  const marges = (l: Ledger, ...mois: string[]) => mois.map((m) => computePlan(l, `${m}-10`).totals.margin / 100);
  /** Répartie avant, ou par la correction même : la version ouverte, et le passé d'avant. */
  const ouvrir = (avant: boolean, c: FlowChange = {}) => {
    const b = prime(avant ? '2026-04-10' : undefined);
    const passeAvant = chiffres(b.l());
    expect(b.corriger('prime', { amount: euros(2400), ...(avant ? {} : { spread: true }), ...c }, 'suivante')).toMatchObject({ ok: true });
    return { ...b, passeAvant, neuve: () => b.versions('Prime').at(-1)! };
  };

  it('elle reste répartie sur la même réserve : le versement suit sa correction, et s’arrête quand on la retire ou la décoche', () => {
    for (const avant of [true, false]) {
      const b = ouvrir(avant);
      expect(b.s.repartition(b.neuve())).toMatchObject({ status: 'spread', tirelire: { id: b.l().tirelires[0]!.id } });
      expect(marges(b.l(), '2026-07', '2027-04', '2027-05')).toEqual([2400, 2400, 2200]);
      expect(b.corriger(b.neuve().id, { amount: euros(3600) })).toEqual({ ok: true });
      expect(marges(b.l(), '2026-07', '2027-04', '2027-05')).toEqual([2500, 2500, 2200]);
      expect(b.l().tirelires).toHaveLength(1);
      expect(chiffres(b.l())).toEqual(b.passeAvant);
      b.s.retirer(b.neuve());
      expect(marges(b.l(), '2026-07', '2027-03', '2027-04')).toEqual([2200, 2200, 2200]);
      expect(chiffres(b.l())).toEqual(b.passeAvant);

      const d = ouvrir(avant);
      expect(d.corriger(d.neuve().id, { spread: false })).toEqual({ ok: true });
      expect(d.s.repartition(d.neuve())?.status).not.toBe('spread');
      expect(marges(d.l(), '2026-07', '2027-03', '2027-04')).toEqual([2200, 4600, 2200]);
      expect(chiffres(d.l())).toEqual(d.passeAvant);
    }
  });

  it('une date avancée ou un début saisi au panneau la garde répartie ; recochée, elle reprend sa réserve', () => {
    const date = ouvrir(true, { anchorDate: '2027-03-20' });
    expect(date.s.repartition(date.neuve())?.status).toBe('spread');
    const p = prime('2026-04-10');
    expect(p.panneau('prime', { activeFrom: '2026-07-01', activeTo: '2027-03-31', months: [3, 4] }, 'suivante').ok).toBe(true);
    expect(p.s.repartition(p.versions('Prime')[1]!)?.status).toBe('spread');
    const r = ouvrir(true);
    for (const spread of [false, true]) expect(r.corriger(r.neuve().id, { spread })).toEqual({ ok: true });
    expect(r.l().tirelires).toHaveLength(1);
    expect(marges(r.l(), '2026-07', '2027-05')).toEqual([2400, 2200]);
  });

  it('plus rien à venir, ou plus répartie : le versement se clôt ; l’ancienne version, close, se lit répartie tant qu’il court', () => {
    const vide = prime('2026-04-10', { activeTo: '2027-01-31', periodicity: mensuel('2025-06-25', 12) });
    expect(vide.corriger('prime', { amount: euros(2400) }, 'suivante').ok).toBe(true);
    expect(vide.s.repartition(vide.versions('Prime')[1]!)).toBeUndefined();
    expect(marges(vide.l(), '2026-07')).toEqual([2200]);
    const fin = prime('2026-01-05');
    expect(fin.corriger('prime', { spread: false }, 'suivante').ok).toBe(true);
    expect(fin.versions('Prime').map((v) => fin.s.repartition(v)?.status)).toEqual(['spread', 'offered']);
    expect(marges(fin.l(), '2026-07', '2027-03')).toEqual([2200, 3400]);
  });

  it('une prime qui n’arrive qu’une fois, jamais répartie, ne se répartit toujours pas', () => {
    const b = prime(undefined, { activeTo: '2026-12-31' });
    expect(b.s.repartition(b.flux('prime'))).toBeUndefined();
    expect(b.s.repartir(b.flux('prime'), true)).not.toBe('');
  });
});

describe('[niveau 1] #676 — la ligne de commande (point 12)', () => {
  async function fichier() {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const l = banc().l();
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-676-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    return f;
  }
  const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
    if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
    let sortie = '';
    let erreur = '';
    const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: () => JSON.parse(sortie) };
  };
  const lire = async (f: string) => {
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
    const l = s.load();
    s.close();
    return l;
  };

  it('refuse sans réponse en nommant les réponses, puis rend le flux ouvert', async () => {
    for (const [commande, args, attendu] of [
      ['corriger-flux', ['--montant', '90000', '--jour', '7'], { amount: euros(-900), periodicity: { anchorDate: '2026-01-07' } }],
      ['panneau-flux', ['--genre', 'income'], { kind: 'income', amount: euros(800) }],
    ] as const) {
      const f = await fichier();
      const base = [commande, f, '--date', LE_10, '--flux', 'loyer', ...args];
      const sans = await jouer(...base);
      expect(sans.code).not.toBe(0);
      expect(sans.erreur).toMatch(/--vaut suivante.*1er juillet 2026.*--vaut aussi-le-passe/);
      const r = await jouer(...base, '--vaut', 'suivante', '--valider');
      expect(r.erreur).toBe('');
      const l = await lire(f);
      expect(l.plannedFlows.find((x) => x.id === r.json().openedFlowId)).toMatchObject({ ...attendu, activeFrom: '2026-07-01' });
      expect(passe(l)).toEqual(passe(banc().l()));
    }
  });
  it('« aussi le passé » corrige en place ; « suivante » se refuse là où l’écran ne l’offre pas', async () => {
    const f = await fichier();
    expect((await jouer('corriger-flux', f, '--date', LE_10, '--flux', 'loyer', '--montant', '90000', '--vaut', 'aussi-le-passe', '--valider')).erreur).toBe('');
    expect((await lire(f)).plannedFlows).toHaveLength(2);
    for (const a of [['corriger-flux', '--nom', 'Toit'], ['panneau-flux', '--fenetre', '9']] as const) {
      const r = await jouer(a[0], f, '--date', LE_10, '--flux', 'loyer', ...a.slice(1), '--vaut', 'suivante');
      expect(r.code).not.toBe(0);
      expect(r.erreur).toContain('ne s’offre pas');
    }
  });
});
