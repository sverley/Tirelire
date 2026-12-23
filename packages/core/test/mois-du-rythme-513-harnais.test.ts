/**
 * Harnais d'audit de #513 — un flux mensuel dit les mois qui portent une occurrence. Composé des tests
 * du codeur, complétés (« ajouté par l'auditeur »). Chaque titre dit le point du « Fait quand » qu'il
 * tranche ; l'exemple de référence, « Scolarité », est inventé.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 0 · l'irréparable : la liste, écrite, relue, reçue d'un paquet ou portée par un flux que l'on
 *   modifie, reste telle quelle (points 5, 7 et 11) — sinon ce que l'utilisateur a validé se perd.
 * - 1 · une promesse tombe : une autre version du format est refusée en le disant (C8, point 5) ; la
 *   ligne de commande rend la liste comme l'écran (I12, point 11).
 * - 2 · un cas est faux : les occurrences, ce qui les lit, les formes refusées, les séries (D47, D95).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  BUDGET_JSON_FORMAT,
  BUDGET_JSON_VERSION,
  IncomeChargesSection,
  LedgerStore,
  addMonths,
  applyPatchToLedger,
  computeForecast,
  computePlan,
  budgetPeriodContaining,
  detectSeries,
  ecrireBudgetJson,
  emptyLedger,
  exportBundle,
  euros,
  exceptMonths,
  flowPanelDefaults,
  flowPanelFields,
  flowFromOperations,
  importBundle,
  lireBudgetJson,
  missingFlows,
  monthlyEquivalent,
  nextOccurrence,
  normalizeLabel,
  occurrencesBetween,
  previousOccurrence,
  readFlowPanel,
  readTirelireProposals,
  recordFlowFromOperations,
  runPipeline,
  saveFlowPanel,
  seriesWeight,
  stoppedSeriesEnd,
  verifierFichier,
  type Ledger,
  type Operation,
  type Periodicity,
  type PlannedFlow,
} from '../src/index.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const LIBELLE = 'PRLV SEPA ECOLE SAINTE CLAIRE SCOLARITE';
const MOIS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const RYTHME: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-10-05', months: MOIS };
const SCOLARITE: PlannedFlow = { id: 'flow-scolarite', name: 'Scolarité', kind: 'fixedCharge', amount: euros(-440), accountId: CC, periodicity: RYTHME, dateWindowDays: 5, labelPattern: 'SCOLARITE' };

let n = 0;
const op = (date: string, amount = euros(-440), label = LIBELLE): Operation => ({ id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });
const projet = (operations: Operation[], plannedFlows: PlannedFlow[] = []): Ledger => ({
  ...emptyLedger({ periodStartDay: 1 }),
  accounts: [{ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(9000), openingDate: '2020-01-01' }],
  operations,
  plannedFlows,
});
/** Le 5 de chaque mois porté, de `de` à `a` (AAAA-MM), aux mois de `mois`. */
function dates(de: string, a: string, mois = MOIS): string[] {
  const out: string[] = [];
  for (let d = `${de}-05`; d.slice(0, 7) <= a; d = addMonths(d, 1)) if (mois.includes(Number(d.slice(5, 7)))) out.push(d);
  return out;
}
const DIX = dates('2026-10', '2027-07');
function chaine(l: Ledger, de: string, a: string): Ledger {
  let courant = l;
  runPipeline(l, de, a, (p) => (courant = applyPatchToLedger(courant, p)));
  return courant;
}

describe('[niveau 2] #513 · 1. le rythme dit ses mois', () => {
  it('dix occurrences, aucune en août ni en septembre ; la prochaine et la précédente sautent ces mois', () => {
    expect(occurrencesBetween(RYTHME, '2026-10-01', '2027-09-30')).toEqual(DIX);
    expect(DIX).toHaveLength(10);
    expect(nextOccurrence(RYTHME, '2027-07-06')).toBe('2027-10-05');
    expect(previousOccurrence(RYTHME, '2027-10-05')).toBe('2027-07-05');
    expect(previousOccurrence(RYTHME, '2027-09-20')).toBe('2027-07-05');
    expect(previousOccurrence(RYTHME, '2026-10-05')).toBeUndefined();
  });
  it('un ancrage hors de la liste n’est pas une occurrence ; le jour de l’ancrage reste, le 31 compris', () => {
    const p: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-08-31', months: [2, 3, 10] };
    expect(occurrencesBetween(p, '2026-08-01', '2027-12-31')).toEqual(['2026-10-31', '2027-02-28', '2027-03-31', '2027-10-31']);
    expect(previousOccurrence(p, '2026-10-31')).toBeUndefined();
    expect(previousOccurrence(p, '2027-02-28')).toBe('2026-10-31');
  });
  it('point 10 : sans liste, les occurrences d’avant', () => {
    const p: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-01-31' };
    expect(occurrencesBetween(p, '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(previousOccurrence(p, '2026-03-31')).toBe('2026-02-28');
  });
});

describe('[niveau 2] #513 · 2 et 5. une seule forme, vérifiée, écrite et relue', () => {
  const mauvais: Array<[string, unknown]> = [
    ['vide', { ...RYTHME, months: [] }],
    ['douze mois', { ...RYTHME, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }],
    ['doublon', { ...RYTHME, months: [1, 1, 2] }],
    ['hors de 1 à 12', { ...RYTHME, months: [1, 13] }],
    ['zéro', { ...RYTHME, months: [0, 1] }],
    ['non entier', { ...RYTHME, months: [1.5] }],
    ['hors d’ordre', { ...RYTHME, months: [10, 1] }],
    ['pas une liste', { ...RYTHME, months: 10 }],
    ['autre intervalle', { ...RYTHME, interval: 2 }],
    ['autre unité', { ...RYTHME, unit: 'year' }],
  ];
  const budget = (periodicity: unknown, version = BUDGET_JSON_VERSION) => ({
    format: BUDGET_JSON_FORMAT,
    version,
    accounts: [{ id: CC, name: 'Compte principal', kind: 'principal', opening_balance: 0, opening_date: '2026-01-01' }],
    planned_flows: [{ id: SCOLARITE.id, name: 'Scolarité', kind: 'fixedCharge', amount: -44000, account_id: CC, periodicity, date_window_days: 5 }],
  });
  async function octets(periodicity: unknown, table: 'planned_flows' | 'needs' = 'planned_flows'): Promise<Uint8Array> {
    const s = await LedgerStore.create({ sqlJs: SQL });
    s.upsert('plannedFlows', { ...SCOLARITE, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' } });
    s.upsert('tirelires', { id: 't', name: 'Vacances', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    s.upsert('needs', { id: 'n', tirelireId: 't', kind: 'recurring', amount: 100, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 1 });
    const db = new SQL.Database(s.export());
    s.close();
    db.run(`UPDATE ${table} SET periodicity = ?`, [JSON.stringify(periodicity)]);
    return db.export();
  }

  for (const [cas, p] of mauvais)
    it(`${cas} : refusé par le fichier et par le budget JSON, qui nomment la ligne`, async () => {
      const v = await verifierFichier(await octets(p), { sqlJs: SQL });
      expect(v.ouvre).toBe(false);
      if (!v.ouvre) expect(v.problemes.map((x) => JSON.stringify(x)).join()).toMatch(/flow-scolarite[\s\S]*periodicity/);
      const lu = lireBudgetJson(budget(p));
      expect(lu.ok).toBe(false);
      if (!lu.ok) expect(lu.message).toMatch(/flow-scolarite[\s\S]*periodicity/);
    });
  it('sur le rythme d’un besoin : refusé', async () => {
    expect(await verifierFichier(await octets(RYTHME, 'needs'), { sqlJs: SQL })).toMatchObject({ ouvre: false, message: expect.stringMatching(/months/) });
    expect((await verifierFichier(await octets(RYTHME), { sqlJs: SQL })).ouvre).toBe(true);
  });
  it('[niveau 0] un flux écrit puis relu garde sa liste, par le fichier et par le budget JSON ; sans liste, aucune clé', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    s.upsert('plannedFlows', SCOLARITE);
    s.upsert('plannedFlows', { ...SCOLARITE, id: 'loyer', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' } });
    const relu = (await LedgerStore.create({ sqlJs: SQL, bytes: s.export() })).load();
    expect(relu.plannedFlows.find((f) => f.id === SCOLARITE.id)!.periodicity).toEqual(RYTHME);
    expect('months' in relu.plannedFlows.find((f) => f.id === 'loyer')!.periodicity).toBe(false);
    const json = ecrireBudgetJson(relu) as { planned_flows: Array<{ id: string; periodicity: unknown }> };
    expect(json.planned_flows.find((f) => f.id === SCOLARITE.id)!.periodicity).toEqual(RYTHME);
    expect(json.planned_flows.find((f) => f.id === 'loyer')!.periodicity).not.toHaveProperty('months');
    expect(lireBudgetJson(json).ok).toBe(true);
  });
  it('[niveau 0] un paquet reçu garde la liste ; la retirer se synchronise aussi (ajouté par l’auditeur)', async () => {
    const a = await LedgerStore.create({ sqlJs: SQL });
    const b = await LedgerStore.create({ sqlJs: SQL });
    a.upsert('plannedFlows', SCOLARITE);
    importBundle(b, exportBundle(a));
    expect(b.load().plannedFlows[0]!.periodicity).toEqual(RYTHME);
    a.upsert('plannedFlows', { ...SCOLARITE, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' } });
    importBundle(b, exportBundle(a, b.getKnowledge()));
    expect(b.load().plannedFlows[0]!.periodicity).not.toHaveProperty('months');
  });
  it('un paquet reçu qui porte une liste fautive est refusé en entier, sans rien écrire, en nommant la table et la colonne (D58 ; ajouté par l’auditeur)', async () => {
    for (const [cas, p] of mauvais) {
      const a = await LedgerStore.create({ sqlJs: SQL });
      const b = await LedgerStore.create({ sqlJs: SQL });
      a.upsert('tirelires', { id: 't', name: 'Vacances', placement: [], openingBalances: [], openingDate: '2026-01-01' });
      a.upsert('plannedFlows', SCOLARITE);
      const paquet = exportBundle(a);
      const ligne = paquet.rows.find((x) => x.id === SCOLARITE.id)!;
      ligne.v = { ...ligne.v, periodicity: JSON.stringify(p) };
      expect(() => importBundle(b, paquet), cas).toThrow(/planned_flows\.periodicity[\s\S]*Rien n’a été écrit/);
      expect([b.load().plannedFlows, b.load().tirelires], cas).toEqual([[], []]);
    }
  });
  it('le budget JSON refuse la liste sur le rythme d’un besoin (ajouté par l’auditeur)', () => {
    const json = (periodicity: unknown) => ({
      ...budget({ interval: 1, unit: 'month', anchorDate: '2026-10-05' }),
      tirelires: [{ id: 't', name: 'Vacances', placement: [], opening_balances: [], opening_date: '2026-01-01' }],
      needs: [{ id: 'besoin-1', tirelire_id: 't', kind: 'recurring', amount: 100, periodicity, priority: 1 }],
    });
    expect(lireBudgetJson(json({ interval: 1, unit: 'month', anchorDate: '2026-10-05' })).ok).toBe(true);
    const lu = lireBudgetJson(json(RYTHME));
    expect(lu.ok).toBe(false);
    if (!lu.ok) expect(lu.message).toMatch(/besoin-1[\s\S]*months/);
  });
  it('[niveau 1] un fichier de la version précédente, 10, et un budget JSON de la version précédente, 7, sont refusés', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    const db = new SQL.Database(s.export());
    db.run(`UPDATE meta SET value = ? WHERE key = 'format_version'`, ['10']);
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: db.export() })).rejects.toMatchObject({ reason: 'ancien' });
    const lu = lireBudgetJson(budget(RYTHME, 7));
    expect(lu.ok).toBe(false);
    if (!lu.ok) expect(lu.message).toMatch(/version/);
  });
});

describe('[niveau 2] #513 · 3 et 4. ce qui lit les occurrences ne compte que ces mois', () => {
  it('chacun des dix prélèvements rapproche son occurrence, et rien n’est dit non reçu sur l’année', () => {
    const l = chaine(projet(DIX.map((d) => op(d)), [SCOLARITE]), '2026-10-01', '2027-09-30');
    expect(l.operations.map((o) => [o.plannedFlowId, o.plannedDate])).toEqual(DIX.map((d) => [SCOLARITE.id, d]));
    expect(missingFlows(l, '2026-10-01', '2027-09-30')).toEqual([]);
  });
  it('un prélèvement du 5 août 2027 ne rapproche aucune occurrence', () => {
    const l = chaine(projet([op('2027-08-05')], [SCOLARITE]), '2027-08-01', '2027-08-31');
    expect(l.operations[0]!.plannedFlowId).toBeUndefined();
  });
  it('les opérations et le solde prévus n’en portent aucune en août ni en septembre', () => {
    // Le relevé va jusqu'à la date de lecture : les occurrences d'avant sont « non reçues » (#600), et ne comptent plus.
    const l = projet([op('2027-06-30', euros(-1), 'CAFE')], [SCOLARITE]);
    const prevues = (date: string) => computeForecast(l, budgetPeriodContaining(date, 1), '2027-06-30').accounts[0]!;
    expect(prevues('2027-07-10').movements.filter((m) => m.flowId).map((m) => m.date)).toEqual(['2027-07-05']);
    expect(prevues('2027-09-10').movements.filter((m) => m.flowId).map((m) => m.date)).toEqual(['2027-07-05']);
    expect(prevues('2027-09-10').end).toBe(prevues('2027-07-10').end);
  });
  it('le plan : rien en août 2027, 440,00 en octobre 2027, 4 400,00 sur douze périodes', () => {
    const l = projet([], [SCOLARITE]);
    const fixes = (d: string) => computePlan(l, d).totals.fixedCharges;
    expect([fixes('2027-08-01') + 0, fixes('2027-10-01')]).toEqual([0, euros(440)]);
    let somme = 0;
    for (let k = 0; k < 12; k++) somme += fixes(addMonths('2026-10-01', k));
    expect(somme).toBe(euros(4400));
  });
  it('point 4 : l’équivalent mensuel est le montant × n ÷ 12, au centime le plus proche', () => {
    expect(monthlyEquivalent(SCOLARITE.amount, SCOLARITE)).toBe(36667);
    for (let k = 1; k <= 11; k++) {
      const f = { ...SCOLARITE, periodicity: { ...RYTHME, months: Array.from({ length: k }, (_, i) => i + 1) } };
      for (const montant of [6, 18, 30, 4401, 99999]) expect(monthlyEquivalent(-montant, f)).toBe(Math.round((montant * k) / 12));
    }
  });
  it('un flux mensuel de six mois ou moins ne se propose pas comme une échéance : un besoin ne porte pas de liste (point 2)', () => {
    const l = projet(dates('2026-01', '2026-12', [1, 7]).map((d) => op(d)), [{ ...SCOLARITE, periodicity: { ...RYTHME, anchorDate: '2026-01-05', months: [1, 7] } }]);
    expect(readTirelireProposals(l, '2026-12-15').proposals).toEqual([]);
  });
});

describe('[niveau 2] #513 · 6. une série constate les mois sautés', () => {
  const historique = [...dates('2024-06', '2024-07'), ...dates('2024-10', '2025-07'), ...dates('2025-10', '2026-07')];
  it('vingt-deux prélèvements : une série, dont le flux porte les dix mois et pèse 366,67', () => {
    const s = detectSeries(projet(historique.map((d) => op(d))), '2026-07-31');
    expect(s.map((x) => x.operations.length)).toEqual([22]);
    expect(s[0]!.flow.periodicity).toEqual({ interval: 1, unit: 'month', anchorDate: '2024-06-05', months: MOIS });
    expect(seriesWeight(s[0]!)).toBe(36667);
  });
  it('à cinq jours près, et le flux reprend tout l’historique', () => {
    const ops = historique.map((d, i) => op(`${d.slice(0, 8)}${String(5 + (i % 5)).padStart(2, '0')}`));
    const l = projet(ops);
    const s = detectSeries(l, '2026-07-31');
    expect(s.map((x) => x.operations.length)).toEqual([22]);
    const r = recordFlowFromOperations(l, { ...s[0]!.flow, id: 'neuf' }, ops.map((o) => o.id))!;
    expect(r.flow.periodicity.months).toEqual(MOIS);
    expect(r.patch.operations.map((o) => o.plannedDate).sort()).toEqual(historique);
  });
  it('août et septembre ne manquent qu’une année : deux séries de dix, sans liste', () => {
    const s = detectSeries(projet(historique.slice(2).map((d) => op(d))), '2026-07-31');
    expect(s.map((x) => [x.operations.length, x.flow.periodicity.months])).toEqual([[10, undefined], [10, undefined]]);
  });
  it('un mois porté qui manque reste un trou, qui coupe', () => {
    const s = detectSeries(projet(historique.filter((d) => d !== '2025-12-05').map((d) => op(d))), '2026-07-31');
    expect(s.every((x) => x.operations.length < 21 || x.flow.periodicity.months === undefined)).toBe(true);
    expect(s.some((x) => x.operations.length === 21)).toBe(false);
  });
  it('une série arrêtée se lit sur les mois portés : août et septembre n’arrêtent rien, octobre oui', () => {
    const s = detectSeries(projet(historique.map((d) => op(d))), '2026-07-31')[0]!;
    expect(stoppedSeriesEnd(s, '2026-10-10')).toBeUndefined();
    expect(stoppedSeriesEnd(s, '2026-10-11')).toBe('2026-07-05');
  });
  it('point 10 : une série mensuelle dont le montant varie certains mois reste une seule série, variable', () => {
    const tous = Array.from({ length: 36 }, (_, k) => addMonths('2024-01-05', k));
    const s = detectSeries(projet(tous.map((d) => op(d, [1, 7].includes(Number(d.slice(5, 7))) ? euros(-50) : euros(-40)))), '2026-12-31');
    expect(s.map((x) => [x.operations.length, !!x.flow.variable, x.flow.periodicity.months])).toEqual([[36, true, undefined]]);
  });
  it('point 10 : trimestre et an gardent leur écart', () => {
    const trimestre = Array.from({ length: 12 }, (_, k) => addMonths('2024-01-05', 3 * k));
    const an = Array.from({ length: 4 }, (_, k) => addMonths('2023-01-05', 12 * k));
    expect(detectSeries(projet(trimestre.map((d) => op(d))), '2026-12-31').map((x) => x.gap)).toEqual([{ interval: 3, unit: 'month' }]);
    expect(detectSeries(projet(an.map((d) => op(d))), '2026-12-31').map((x) => x.gap)).toEqual([{ interval: 1, unit: 'year' }]);
  });
  it('[niveau 4] deux charges du même jour, l’une toute l’année, l’autre dix mois : chacune sa série', () => {
    const s = detectSeries(projet([...Array.from({ length: 26 }, (_, k) => op(addMonths('2024-06-05', k), euros(-100))), ...historique.map((d) => op(d))]), '2026-07-31');
    expect(s.map((x) => [x.operations.length, x.flow.periodicity.months?.length]).sort()).toEqual([[22, 10], [26, undefined]]);
  });
});

describe('[niveau 0] #513 · 7. modifier un flux garde la liste, changer son rythme la retire', () => {
  it('[niveau 2] les mois sautés, en mots', () => {
    expect(exceptMonths(RYTHME)).toBe(' sauf août et septembre');
    expect(exceptMonths({ months: [1, 2, 3, 4, 5, 6, 7, 11, 12] })).toBe(' sauf août, septembre et octobre');
    expect(exceptMonths({})).toBe('');
  });
  it('la ligne de l’écran Flux, son panneau', () => {
    const l = projet([], [SCOLARITE]);
    let ecrit: PlannedFlow | undefined;
    const s = new IncomeChargesSection({ ledger: l, asOf: '2026-10-10', upsert: (_k: string, r: unknown) => void (ecrit = r as PlannedFlow), remove: () => {}, newId: () => 'x', mainAccountId: () => CC } as never);
    s.changerJour(SCOLARITE, 12);
    expect(ecrit!.periodicity).toEqual({ ...RYTHME, anchorDate: '2026-10-12' });
    s.changerRythme(SCOLARITE, 'interval', 2);
    expect(ecrit!.periodicity).toEqual({ interval: 2, unit: 'month', anchorDate: '2026-10-05' });
    s.changerRythme(SCOLARITE, 'unit', 'week');
    expect(ecrit!.periodicity).toEqual({ interval: 1, unit: 'week', anchorDate: '2026-10-05' });
    const form = flowPanelFields(SCOLARITE);
    const enregistre = (x: Partial<typeof form>) => {
      const r = saveFlowPanel(l, '2026-10-10', SCOLARITE, { ...form, ...x });
      return r.ok ? r.row.periodicity : r.message;
    };
    expect(enregistre({ name: 'École', anchorDate: '2026-11-05' })).toEqual({ ...RYTHME, anchorDate: '2026-11-05' });
    expect(enregistre({ unit: 'year' })).toEqual({ interval: 1, unit: 'year', anchorDate: '2026-10-05' });
  });
  it('le panneau d’un flux proposé', () => {
    const l = projet([...dates('2024-06', '2026-07')].map((d) => op(d)));
    const ids = [l.operations[3]!.id];
    const base = flowFromOperations(l, ids, '2026-07-31', 'neuf')!;
    const fields = flowPanelDefaults(base.flow);
    const rythme = (x: Partial<typeof fields>) => {
      const r = readFlowPanel(l, ids, '2026-07-31', { tirelire: () => '', category: () => '' } as never, { fields: { ...fields, ...x } });
      return r.ok ? r.flow.periodicity : r.message;
    };
    expect(rythme({ name: 'École' })).toMatchObject({ months: MOIS });
    expect(rythme({ rhythm: { interval: 2, unit: 'month' } })).not.toHaveProperty('months');
  });
});

describe('[niveau 1] #513 · 11. la ligne de commande dit et garde la liste', () => {
  async function dossierDe(l: Ledger): Promise<string> {
    const s = await LedgerStore.create({ sqlJs: SQL });
    for (const o of l.operations) s.upsert('operations', o);
    for (const f of l.plannedFlows) s.upsert('plannedFlows', f);
    const d = mkdtempSync(join(tmpdir(), 'tirelire-513-'));
    writeFileSync(join(d, 'budget.sqlite'), s.export());
    s.close();
    return d;
  }
  async function lance(cwd: string, ...args: string[]) {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
    expect(erreur).toBe('');
    expect(code).toBe(0);
    return JSON.parse(sortie);
  }
  /** Propose, puis valide la proposition rendue. */
  async function ecrit(cwd: string, ...args: string[]) {
    const { proposal } = await lance(cwd, ...args);
    return lance(cwd, ...args, '--valider', proposal);
  }
  const fluxDe = (doc: { groups: Array<{ flows: Array<{ flowId: string; periodicity: unknown; nextOccurrence: string }> }> }) => doc.groups.flatMap((g) => g.flows).find((f) => f.flowId === SCOLARITE.id)!;

  it('[niveau 0] flux-prevus rend la liste et les mois sautés ; corriger-flux et panneau-flux la gardent, puis la retirent', async () => {
    const d = await dossierDe(projet([], [SCOLARITE]));
    const lire = async () => fluxDe(await lance(d, 'flux-prevus', 'budget.sqlite', '--date', '2027-07-10'));
    expect(await lire()).toMatchObject({ periodicity: { ...RYTHME, exceptMonths: 'sauf août et septembre' }, nextOccurrence: '2027-10-05' });
    await ecrit(d, 'corriger-flux', 'budget.sqlite', '--date', '2027-07-10', '--flux', SCOLARITE.id, '--montant', '45000', '--jour', '7', '--vaut', 'aussi-le-passe');
    await ecrit(d, 'panneau-flux', 'budget.sqlite', '--date', '2027-07-10', '--flux', SCOLARITE.id, '--fenetre', '4');
    expect((await lire()).periodicity).toMatchObject({ anchorDate: '2026-10-07', months: MOIS });
    await ecrit(d, 'corriger-flux', 'budget.sqlite', '--date', '2027-07-10', '--flux', SCOLARITE.id, '--tous-les', '2', '--vaut', 'aussi-le-passe');
    expect((await lire()).periodicity).toEqual({ interval: 2, unit: 'month', anchorDate: '2026-10-07' });
  });
  it('series-reperees rend la liste, et faire-flux la garde', async () => {
    const l = projet(dates('2024-06', '2026-07').map((x) => op(x)));
    const d = await dossierDe(l);
    const s = await lance(d, 'series-reperees', 'budget.sqlite', '--date', '2026-07-31');
    expect(s.series[0].flow.periodicity).toMatchObject({ months: MOIS, exceptMonths: 'sauf août et septembre' });
    const r = await ecrit(d, 'faire-flux', 'budget.sqlite', '--date', '2026-07-31', '--operations', l.operations.map((o) => o.id).join(','), '--nom', 'École');
    expect(JSON.stringify(r)).toContain('"exceptMonths"');
    const f = await lance(d, 'flux-prevus', 'budget.sqlite', '--date', '2026-07-31');
    expect(f.groups.flatMap((g: { flows: Array<{ periodicity: Periodicity }> }) => g.flows)[0].periodicity.months).toEqual(MOIS);
  });
});
