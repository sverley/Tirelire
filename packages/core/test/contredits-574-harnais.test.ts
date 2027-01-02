/**
 * Harnais d'audit de #574 — ce que le réel contredit durablement se propose à corriger (D96, D20, D38, D50, D51, D53).
 *
 * Composé après le codage (auditeur.md, étape 2) : les cas du codeur, chacun tranchant une phrase du « Fait quand », dont
 * le titre porte le numéro ; ajoutés par l'auditeur, les cas qui le disent.
 *
 * Niveaux (D83) : 1 pour ce qui tient un énoncé tel qu'il est écrit — I2 (un placement accepté ne change aucun solde),
 * I10 (rien ne s'écrit sans le geste), U1 et U5 (sans opération ou sans budget, rien) ; 2 pour les règles de D96.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS, LedgerStore, acceptAdjustment, accountBalance, adoptSuggestion, alive, dueDateShortfalls, emptyLedger, euros, indexLedger, lastPeriods, missingFlows, needCruise,
  placementGaps, readAlerts, readToAdjust, recurringPerPeriod, reviewCategories, tirelireBalance, writeAdjustment,
  type CorrectionWrite, type Ledger, type Need, type Operation, type PlannedFlow, type Tirelire,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const JOUR = '2026-07-10';
const FROM = '2026-08-01';
const NOUVELLES = ['recurringAdjustment', 'dueDateAdjustment', 'placementAdjustment'] as const;
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const annuel = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });

let n = 0;
function op(l: Ledger, date: string, amount: number, extra: Partial<Operation> = {}, vers: { tirelireId?: string; categoryId?: string } = {}): Operation {
  const o: Operation = { id: `op-${++n}`, accountId: 'acc-principal', origin: 'imported', date, label: 'Achat', normalizedLabel: 'ACHAT', amount: euros(amount), state: 'locked', ...extra };
  l.operations.push(o);
  if (vers.tirelireId || vers.categoryId) l.subOperations.push({ id: `s-${o.id}`, operationId: o.id, share: { kind: 'variable' }, ...vers });
  return o;
}
function base(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-01-01' });
  l.accounts.push({ id: 'l', name: 'Livret', kind: 'epargne', openingBalance: euros(5000), openingDate: '2025-01-01' });
  return l;
}
const tirelire = (l: Ledger, id: string, t: Partial<Tirelire> = {}) => l.tirelires.push({ id, name: id, placement: [], openingBalances: [], openingDate: '2025-01-01', ...t });
const besoin = (l: Ledger, x: Partial<Need> & { id: string; tirelireId: string; kind: Need['kind'] }) => l.needs.push({ priority: 20, ...x } as Need);
/** L'espace insécable des montants, ramené à une espace. */
const dit = (a: { message: string } | undefined) => a!.message.replace(/[\u00a0\u202f]/g, ' ');
const lire = (l: Ledger, today = JOUR) => readAlerts(l, { today }, NOUVELLES);
const recurrents = (l: Ledger, today = JOUR) => readAlerts(l, { today }, ['recurringAdjustment']);
const echeances = (l: Ledger, today = JOUR) => readAlerts(l, { today }, ['dueDateAdjustment']);
const placements = (l: Ledger, today = JOUR) => readAlerts(l, { today }, ['placementAdjustment']);
async function depot(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL });
  for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
  for (const k of LEDGER_KEYS) for (const row of l[k] as Array<{ id: string }>) s.upsert(k, row as never);
  return s;
}
async function ecrire(l: Ledger, w: CorrectionWrite): Promise<Ledger> {
  const s = await depot(l);
  writeAdjustment(s, w);
  return { ...s.load(), settings: l.settings };
}

/** Une tirelire « Courses » dotée de `d`, et ce qui y est dépensé chaque mois jusqu'à juin 2026, le dernier en dernier. */
function courses(d: number, depenses: number[], extra: Partial<Need> = {}): Ledger {
  const l = base();
  tirelire(l, 'Courses');
  l.categories.push({ id: 'cat', name: 'Alimentation', nature: 'expense', tirelireId: 'Courses' });
  besoin(l, { id: 'n', tirelireId: 'Courses', kind: 'recurring', amount: euros(d), ...extra });
  const debut = 7 - depenses.length;
  op(l, `2026-0${debut}-01`, 100, {}, { categoryId: 'salaire' });
  l.categories.push({ id: 'salaire', name: 'Salaire', nature: 'income' });
  depenses.forEach((x, i) => x && op(l, `2026-0${debut + i}-12`, -x, {}, { categoryId: 'cat', tirelireId: 'Courses' }));
  // Le relevé du compte principal est importé jusqu'au jour de lecture.
  op(l, JOUR, 100, {}, { categoryId: 'salaire' });
  return l;
}

describe('[niveau 2] #574 · un besoin récurrent que les dépenses contredisent', () => {
  it.each([
    [[500, 500, 500, 500, 500, 500], 530],
    [[250, 250, 250, 250, 250, 250], 260],
    [[400, 400, 400, 400, 400, 400], undefined],
    [[400, 400, 400, 400, 500, 500], 460],
    [[500, 500, 500, 500, 500, 380], undefined],
    [[500], undefined],
  ])('1, 2. 400 € dotés, %j dépensés : %s', (d, attendu) => {
    expect(recurrents(courses(400, d)).map((a) => a.proposedAllotment)).toEqual(attendu === undefined ? [] : [euros(attendu)]);
  });

  it('2. le message dit la tirelire, D, S, la moyenne, les périodes et la date ; sous six périodes, que c’est peu', () => {
    const [a] = recurrents(courses(400, [500, 500]));
    expect(dit(a)).toBe('Les dépenses de « Courses » dépassent sa mise de côté : 500,00 € par période en moyenne, sur les 2 dernières périodes complètes, pour 400,00 € à mettre de côté. Il vous est proposé de porter cette mise de côté de 400,00 € à 530,00 € par période à partir du 1 août 2026. 2 périodes, c’est peu pour conclure.');
    expect(recurrents(courses(400, [500, 500, 500, 500, 500, 500]))[0]!.message).not.toMatch(/peu/);
    expect(a!.options.map((o) => o.gesture)).toEqual(['accept', 'refuse']);
  });

  it('1. se tait : le pas, 5 %, un autre genre de besoin, à classer, à rattacher, les ponctuelles', () => {
    const six = [500, 500, 500, 500, 500, 500];
    expect(recurrents(courses(520, [510, 510, 510, 510, 510, 510].map((x) => x + 10)))).toEqual([]); // 550, moyenne égale à D
    expect(recurrents(courses(20, [24, 24, 24, 24, 24, 24]))).toEqual([]); // 30 : dix euros, le pas
    expect(recurrents(courses(5000, Array(6).fill(5005)))[0]).toMatchObject({ proposedAllotment: euros(5260) });
    expect(recurrents(courses(5000, Array(6).fill(4560)))).toEqual([]); // 4 790 : 210 €, moins de 5 %
    const avec = (f: (l: Ledger) => void) => {
      const l = courses(400, six);
      f(l);
      return recurrents(l);
    };
    expect(avec(() => {})).toHaveLength(1);
    expect(avec((l) => besoin(l, { id: 'o', tirelireId: 'Courses', kind: 'goal', monthlyAmount: 100 }))).toEqual([]);
    expect(avec((l) => besoin(l, { id: 'o', tirelireId: 'Courses', kind: 'goal', monthlyAmount: 100, activeTo: '2026-01-31' }))).toEqual([]);
    expect(avec((l) => besoin(l, { id: 'o', tirelireId: 'Courses', kind: 'goal', monthlyAmount: 100, activeTo: '2025-12-31' }))).toHaveLength(1);
    expect(avec((l) => op(l, '2026-05-05', -5))).toEqual([]);
    expect(avec((l) => op(l, '2026-07-05', -5))).toHaveLength(1);
    expect(avec((l) => op(l, '2026-05-05', -5, {}, { categoryId: 'autre' }) && l.categories.push({ id: 'autre', name: 'Autre', nature: 'expense' }))).toHaveLength(1);
    const ponctuelles = courses(400, [400, 400, 400, 400, 400, 400]);
    op(ponctuelles, '2026-05-20', -900, { oneOff: true }, { categoryId: 'cat', tirelireId: 'Courses' });
    op(ponctuelles, '2026-06-20', -900, { oneOff: true }, { categoryId: 'cat', tirelireId: 'Courses' });
    expect(recurrents(ponctuelles)).toEqual([]);
  });

  it('3. jamais consommé : six périodes proposent d’arrêter, cinq rien, ni sans catégorie, ni une dotation récente', () => {
    const [a] = recurrents(courses(60, [0, 0, 0, 0, 0, 0]));
    expect(a).toMatchObject({ allotment: euros(60), proposedAllotment: 0, average: 0, periods: 6, from: FROM });
    expect(dit(a)).toMatch(/^Rien n’a été dépensé sur « Courses » .* d’arrêter cette mise de côté, en la portant de 60,00 € à 0,00 €/);
    expect(recurrents(courses(60, [0, 0, 0, 0, 0]))).toEqual([]);
    const sans = courses(60, [0, 0, 0, 0, 0, 0]);
    sans.categories = [sans.categories[1]!];
    expect(recurrents(sans)).toEqual([]);
    expect(recurrents(courses(60, [0, 0, 0, 0, 0, 0], { activeFrom: '2026-02-01' }))).toEqual([]);
    const ponctuelle = courses(60, [0, 0, 0, 0, 0, 0]);
    op(ponctuelle, '2026-05-20', -900, { oneOff: true }, { categoryId: 'cat', tirelireId: 'Courses' });
    expect(recurrents(ponctuelle)).toEqual([]);
  });

  it('2, 3. à moyenne nulle, « Rien n’a été dépensé » ne se dit que sans opération lue', () => {
    const arret = /^Les dépenses de « Courses » restent sous sa mise de côté : 0,00 € par période en moyenne, hors ponctuelles, sur les 6 dernières.*d’arrêter cette mise de côté/;
    const ponctuelle = courses(400, [0, 0, 0, 0, 0, 0]);
    op(ponctuelle, '2026-01-12', -900, { oneOff: true }, { categoryId: 'cat', tirelireId: 'Courses' });
    expect(dit(recurrents(ponctuelle)[0])).toMatch(arret);
    const remboursee = courses(400, [50, 50, 50, 50, 50, 50]);
    for (let m = 1; m <= 6; m++) op(remboursee, `2026-0${m}-20`, 50, {}, { categoryId: 'cat', tirelireId: 'Courses' });
    expect(dit(recurrents(remboursee)[0])).toMatch(arret);
    expect(dit(recurrents(courses(400, [0, 0, 0, 0, 0, 0]))[0])).toMatch(/^Rien n’a été dépensé sur « Courses »/);
  });

  it('4, 5. l’accepter : le plus lourd, pour son rythme, à partir de from ; elle ne se lit plus ; Adopter écrit le même montant', async () => {
    const l = courses(100, [500, 500, 500, 500, 500, 500]);
    besoin(l, { id: 'gros', tirelireId: 'Courses', kind: 'recurring', amount: euros(900), periodicity: { interval: 3, unit: 'month', anchorDate: '2026-01-01' } });
    const avant = structuredClone(l);
    const w = acceptAdjustment(l, JOUR, recurrents(l)[0]!.subject);
    expect(l).toEqual(avant);
    expect(w.needs).toHaveLength(2);
    expect(w.needs[0]).toMatchObject({ id: 'gros', activeTo: '2026-07-31', amount: euros(900) });
    expect(w.needs[1]).toMatchObject({ activeFrom: FROM, amount: euros(430 * 3) });
    const apres = await ecrire(l, w);
    expect(recurringPerPeriod(apres, apres.tirelires[0]!, FROM)).toBe(euros(530));
    expect(recurrents(apres)).toEqual([]);
    expect(apres.adjustmentAnswers).toEqual([]);
    expect(() => acceptAdjustment(apres, JOUR, { kind: 'recurringAdjustment', tirelireId: 'Courses' })).toThrow(/ne se lit pas/);
    const ligne = reviewCategories(l, lastPeriods(l, JOUR, 7), JOUR).find((r) => r.tirelireId === 'Courses' && !r.categoryId)!;
    const adopte = adoptSuggestion(l, ligne, JOUR, 'x');
    expect(adopte).toMatchObject({ ok: true, amount: w.needs[1]!.amount, effectiveFrom: FROM });
  });

  it('5. une baisse que le plus lourd ne suffit pas à porter, et un arrêt', async () => {
    const l = courses(100, [100, 100, 100, 100, 100, 100]);
    besoin(l, { id: 'b', tirelireId: 'Courses', kind: 'recurring', amount: euros(90) });
    besoin(l, { id: 'c', tirelireId: 'Courses', kind: 'recurring', amount: euros(80) });
    const [a] = recurrents(l);
    expect(a).toMatchObject({ allotment: euros(270), proposedAllotment: euros(110) });
    const apres = await ecrire(l, acceptAdjustment(l, JOUR, a!.subject));
    expect(alive(apres.needs).filter((x) => x.activeFrom === FROM).map((x) => [x.kind, x.amount]).sort((x, y) => Number(x[1]) - Number(y[1]))).toEqual([['recurring', 0], ['recurring', euros(30)]]);
    expect(recurrents(apres)).toEqual([]);
    const vide = courses(60, [0, 0, 0, 0, 0, 0]);
    besoin(vide, { id: 'b', tirelireId: 'Courses', kind: 'recurring', amount: euros(40), activeFrom: '2026-05-01' });
    const arrete = await ecrire(vide, acceptAdjustment(vide, JOUR, recurrents(vide)[0]!.subject));
    expect(recurringPerPeriod(arrete, arrete.tirelires[0]!, FROM)).toBe(0);
    expect(recurringPerPeriod(arrete, arrete.tirelires[0]!, JOUR)).toBe(euros(100));
    expect(recurrents(arrete)).toEqual([]);
  });

  it('1. un besoin ouvert depuis peu se lit sur les dépenses d’avant ; 4. une version prévue à S fait taire', () => {
    const neuf = courses(400, [500, 500, 500], { activeFrom: '2026-07-01' });
    expect(recurrents(neuf)).toHaveLength(1);
    const prevu = courses(400, [500, 500, 500], { activeTo: '2026-07-31' });
    besoin(prevu, { id: 'n2', tirelireId: 'Courses', kind: 'recurring', amount: euros(530), activeFrom: FROM });
    expect(recurrents(prevu)).toEqual([]);
  });
});

/** Les mêmes dépenses mensuelles, de mars à août 2026, puis la dernière opération de chaque compte. */
function couverture(depense: number, derniere: string, f: (l: Ledger) => void = () => {}): Ledger {
  const l = courses(400, []);
  l.operations = [];
  l.subOperations = [];
  op(l, '2026-03-01', 100, {}, { categoryId: 'salaire' });
  for (let m = 3; m <= 8 && depense; m++) op(l, `2026-0${m}-12`, -depense, {}, { categoryId: 'cat', tirelireId: 'Courses' });
  op(l, derniere, 100, {}, { categoryId: 'salaire' });
  f(l);
  return l;
}

describe('[niveau 2] #574 · une période que l’import ne couvre pas ne se lit pas', () => {
  const sept = '2026-09-05';

  it('2. import au 5 septembre : août est la dernière période lue le 29 octobre ; le 10 novembre, rien, ni baisse ni arrêt', () => {
    expect(recurrents(couverture(250, sept), '2026-10-29')[0]).toMatchObject({ proposedAllotment: euros(260), average: euros(250), periods: 6, from: '2026-11-01' });
    expect(recurrents(couverture(0, sept), '2026-10-29')[0]).toMatchObject({ proposedAllotment: 0, periods: 6 });
    expect(recurrents(couverture(250, sept), '2026-10-31')).toHaveLength(1);
    for (const d of [250, 0]) for (const jour of ['2026-11-01', '2026-11-10', '2027-06-10']) expect(recurrents(couverture(d, sept), jour)).toEqual([]);
  });

  it('une période se lit quand elle finit le jour même où le compte est connu, pas la veille', () => {
    expect(recurrents(couverture(250, '2026-08-31'), '2026-10-29')).toHaveLength(1);
    expect(recurrents(couverture(250, '2026-08-30'), '2026-10-29')).toEqual([]);
    expect(recurrents(couverture(250, '2026-08-30'), '2026-09-10')[0]).toMatchObject({ periods: 3 });
  });

  it('un livret à jour, ou une saisie sur le compte suivi, ne couvre pas le compte courant', () => {
    expect(recurrents(couverture(0, sept, (l) => op(l, '2026-11-08', 5, { accountId: 'l' }, { categoryId: 'salaire' })), '2026-11-10')).toEqual([]);
    expect(recurrents(couverture(0, sept, (l) => op(l, '2026-11-08', 5, { origin: 'manual' }, { categoryId: 'salaire' })), '2026-11-10')).toEqual([]);
  });

  it('le moins à jour des comptes qui ont payé compte, tant que sa dépense est dans les six périodes', () => {
    const joint = (date: string) => (l: Ledger) => {
      l.accounts.push({ id: 'j', name: 'Joint', kind: 'courant', openingBalance: 0, openingDate: '2025-01-01' });
      op(l, date, -250, { accountId: 'j' }, { categoryId: 'cat', tirelireId: 'Courses' });
    };
    expect(recurrents(couverture(250, '2026-11-08', joint('2026-05-20')), '2026-11-10')).toEqual([]);
    expect(recurrents(couverture(250, '2026-11-08', joint('2026-04-20')), '2026-11-10')).toHaveLength(1);
  });

  it('à défaut de dépense récente, le compte de la dernière ; à défaut, le compte principal ; sans lui, rien', () => {
    const ancienne = (l: Ledger) => {
      op(l, '2026-03-12', -50, { accountId: 'l' }, { categoryId: 'cat', tirelireId: 'Courses' });
    };
    // Lue le 10 octobre, la dépense de mars est hors des six périodes ; le livret, lui, n'est connu que jusqu'en mars.
    expect(recurrents(couverture(0, '2026-10-08'), '2026-10-10')).toHaveLength(1);
    expect(recurrents(couverture(0, '2026-10-08', ancienne), '2026-10-10')).toEqual([]);
    expect(recurrents(couverture(0, '2026-10-08', (l) => { ancienne(l); op(l, '2026-10-08', 5, { accountId: 'l' }, { categoryId: 'salaire' }); }), '2026-10-10')).toHaveLength(1);
    expect(recurrents(couverture(0, '2026-10-08', (l) => (l.accounts[0]!.kind = 'courant')), '2026-10-10')).toEqual([]);
  });

  it('sans import, le compte est connu jusqu’à sa dernière saisie ; sans opération, il ne couvre rien', () => {
    const saisi = couverture(0, sept);
    for (const o of saisi.operations) o.origin = 'manual';
    expect(recurrents(saisi, '2026-10-29')).toHaveLength(1);
    expect(recurrents(saisi, '2026-11-10')).toEqual([]);
    for (const o of saisi.operations) o.accountId = 'l';
    expect(recurrents(saisi, '2026-10-29')).toEqual([]);
  });

  it('ce qui reste à classer ne compte que sur les périodes lues', () => {
    expect(recurrents(couverture(250, sept, (l) => op(l, '2026-09-03', -5)), '2026-10-29')).toHaveLength(1);
    expect(recurrents(couverture(250, sept, (l) => op(l, '2026-08-03', -5)), '2026-10-29')).toEqual([]);
  });

  it('4. acceptée avec un import en retard, elle ne se lit plus', async () => {
    const l = couverture(250, sept);
    const apres = await ecrire(l, acceptAdjustment(l, '2026-10-29', recurrents(l, '2026-10-29')[0]!.subject));
    expect(recurrents(apres, '2026-10-29')).toEqual([]);
  });
});

/** Une taxe de 1 200 € au 15 juin 2026, prélevée sur le compte principal, et ses paiements. */
function taxe(paiements: Array<[string, number, Partial<Operation>?]>, need: Partial<Need> = {}, flux: Partial<PlannedFlow> = {}): Ledger {
  const l = base();
  tirelire(l, 'Taxe', { openingBalances: [{ accountId: 'acc-principal', amount: euros(300) }], openingDate: '2025-06-01' });
  besoin(l, { id: 'n', tirelireId: 'Taxe', kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-06-15'), priority: 10, ...need });
  l.plannedFlows.push({ id: 'f', name: 'Taxe', kind: 'dueDate', amount: euros(-1200), accountId: 'acc-principal', periodicity: annuel('2026-06-15'), dateWindowDays: 7, action: { tirelireId: 'Taxe' }, ...flux });
  for (const [date, montant, extra] of paiements) op(l, date, -montant, { plannedFlowId: 'f', plannedDate: '2026-06-15', ...extra }, { tirelireId: 'Taxe' });
  return l;
}

describe('[niveau 2] #574 · une échéance payée à un autre montant', () => {
  it('6. 1 250 € payés : proposé dès le paiement ; 1 208 € : rien ; la tolérance du flux absorbe', () => {
    expect(echeances(taxe([['2026-06-15', 1250]]), '2026-06-15')).toHaveLength(1);
    expect(echeances(taxe([['2026-06-15', 1208]]))).toEqual([]);
    expect(echeances(taxe([['2026-06-15', 1210]]))).toEqual([]);
    expect(echeances(taxe([['2026-06-15', 1250]], {}, { amountTolerance: { abs: euros(50) } }))).toEqual([]);
    expect(echeances(taxe([['2026-06-15', 1300]], {}, { amountTolerance: { pct: 5 } }))).toHaveLength(1);
  });

  it('6. un premier acompte n’est pas une baisse : la fenêtre doit être close', () => {
    const l = taxe([['2026-06-15', 600]]);
    expect(echeances(l, '2026-06-22')).toEqual([]);
    expect(echeances(l, '2026-06-23')[0]).toMatchObject({ paidAmount: euros(600) });
    expect(echeances(taxe([['2026-06-15', 600], ['2026-06-20', 600]]))).toEqual([]);
  });

  it('6. se tait : ponctuelle, dépense unique, montant variable, version qui finit, flux d’une autre échéance', () => {
    expect(echeances(taxe([['2026-06-15', 1250, { oneOff: true }]]))).toEqual([]);
    expect(echeances(taxe([['2026-06-15', 1250]], { activeFrom: '2026-01-01', activeTo: '2026-06-15' }))).toEqual([]);
    expect(echeances(taxe([['2026-06-15', 1900]], {}, { variable: true }))).toEqual([]);
    expect(echeances(taxe([['2026-06-15', 1250]], { activeTo: '2026-07-31' }))).toEqual([]);
    const deux = taxe([['2026-06-15', 1200]]);
    besoin(deux, { id: 'autre', name: 'Autre taxe', tirelireId: 'Taxe', kind: 'dueDate', amount: euros(300), periodicity: annuel('2026-06-15'), priority: 11 });
    expect(echeances(deux)).toEqual([]);
  });

  it('7. le message, avec le manque et le lissage que le budget accepté donne', async () => {
    const l = taxe([['2026-06-15', 1320]]);
    const [a] = echeances(l);
    expect(a).toMatchObject({ declaredAmount: euros(1200), paidAmount: euros(1320), cruise: euros(100), proposedCruise: euros(110), nextDueDate: '2027-06-15', from: FROM });
    const apres = await ecrire(l, acceptAdjustment(l, JOUR, a!.subject));
    const [m] = dueDateShortfalls(apres, JOUR);
    expect(m).toBeUndefined();
    expect(a!.shortfall).toBe(0);
    expect(dit(a)).toBe('L’échéance « Taxe » du 15 juin 2026, déclarée à 1 200,00 €, a été payée 1 320,00 €. Il vous est proposé de porter son montant à 1 320,00 € à partir du 1 août 2026 : sa mise de côté passerait de 100,00 € à 110,00 € par période. ' + 'Il ne manquera rien à la prochaine échéance, le 15 juin 2027.');
  });

  it('7. ce qui manquera, avec sa part de lissage', async () => {
    const l = taxe([['2026-06-15', 1500]]);
    l.tirelires[0]!.openingBalances = [];
    const [a] = echeances(l);
    const [m] = dueDateShortfalls(await ecrire(l, acceptAdjustment(l, JOUR, a!.subject)), JOUR);
    expect(m!.amount).toBeGreaterThan(0);
    expect(a).toMatchObject({ shortfall: m!.amount, smoothing: m!.proposal });
    expect(dit(a)).toMatch(/Il manquera alors .* à la prochaine échéance, le 15 juin 2027, qu’un lissage de .* par période, sur 12 périodes, rattraperait\.$/);
  });

  it('8. l’accepter : le besoin et son flux, à partir de from ; l’occurrence payée reste rapprochée ; elle ne se lit plus', async () => {
    const l = taxe([['2026-06-15', 1250]]);
    const w = acceptAdjustment(l, JOUR, { kind: 'dueDateAdjustment', needId: 'n' });
    expect(w.needs).toMatchObject([{ id: 'n', activeTo: '2026-07-31', amount: euros(1200) }, { activeFrom: FROM, amount: euros(1250) }]);
    expect(w.flows).toMatchObject([{ id: 'f', activeTo: '2026-07-31', amount: euros(-1200) }, { activeFrom: FROM, amount: euros(-1250) }]);
    const apres = await ecrire(l, w);
    expect(echeances(apres)).toEqual([]);
    expect(missingFlows(apres, '2026-01-01', JOUR)).toEqual([]);
    expect(apres.operations.find((o) => o.plannedFlowId)).toMatchObject({ plannedFlowId: 'f', plannedDate: '2026-06-15' });
    expect(apres.adjustmentAnswers).toEqual([]);
    expect(acceptAdjustment(taxe([['2026-06-15', 1250]], {}, { amount: euros(-1190) }), JOUR, { kind: 'dueDateAdjustment', needId: 'n' }).flows).toEqual([]);
  });

  it('8. une échéance mensuelle au dernier jour, close à son ancrage, reste payée', async () => {
    const l = base();
    tirelire(l, 'Loyer', { openingDate: '2026-05-01' });
    besoin(l, { id: 'n', tirelireId: 'Loyer', kind: 'dueDate', amount: euros(800), periodicity: mensuel('2026-07-31') });
    l.plannedFlows.push({ id: 'f', name: 'Loyer', kind: 'dueDate', amount: euros(-800), accountId: 'acc-principal', periodicity: mensuel('2026-07-31'), dateWindowDays: 5, action: { tirelireId: 'Loyer' } });
    op(l, '2026-07-31', -850, { plannedFlowId: 'f', plannedDate: '2026-07-31' }, { tirelireId: 'Loyer' });
    const apres = await ecrire(l, acceptAdjustment(l, '2026-07-31', { kind: 'dueDateAdjustment', needId: 'n' }));
    expect(echeances(apres, '2026-07-31')).toEqual([]);
    expect(echeances(apres, '2026-08-20')).toEqual([]);
    expect(alive(apres.needs).map((x) => needCruise(x)).sort()).toEqual([euros(800), euros(850)]);
  });
});

/** Une tirelire voulue sur le livret, 700 € sur le compte principal et 500 € sur le livret. */
function reserve(t: Partial<Tirelire> = {}, avecBesoin = true): Ledger {
  const l = base();
  tirelire(l, 'Vacances', { placement: [{ accountId: 'l', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-principal', amount: euros(700) }, { accountId: 'l', amount: euros(500) }], openingDate: '2026-01-01', ...t });
  if (avecBesoin) besoin(l, { id: 'n', tirelireId: 'Vacances', kind: 'goal', monthlyAmount: 0 });
  op(l, '2026-07-03', 10, {}, { categoryId: 'salaire' });
  l.categories.push({ id: 'salaire', name: 'Salaire', nature: 'income' });
  return l;
}

describe('[niveau 2] #574 · un placement que l’argent ne suit pas', () => {
  it('9, 10. rien viré depuis deux périodes : le reste où il y a le plus, une part fixe ailleurs', () => {
    const [a] = placements(reserve());
    expect(a).toMatchObject({ fromAccountId: 'acc-principal', toAccountId: 'l', amount: euros(700), since: '2026-06-01' });
    expect(a!.proposedPlacement).toEqual([{ accountId: 'acc-principal', share: { kind: 'variable' } }, { accountId: 'l', share: { kind: 'fixed', amount: euros(500) } }]);
    expect(dit(a)).toBe('L’argent de « Vacances » n’est pas où son placement le veut : le reste sur « Livret ». 700,00 € sont sur « Courant » et devraient être sur « Livret », où aucun virement n’est arrivé pour elle depuis le 1 juin 2026 au moins. À quoi servent ces 700,00 € ? S’ils restent sur « Courant », le placement devient : le reste sur « Courant », 500,00 € sur « Livret ».');
    const egal = placements(reserve({ openingBalances: [{ accountId: 'acc-principal', amount: euros(500) }, { accountId: 'l', amount: euros(500) }] }))[0]!;
    expect(egal.proposedPlacement[0]!.accountId).toBe('acc-principal');
  });

  it('9. se tait : un virement, même faible ; ouverte depuis peu ; relevé trop ancien ; composante négative ; sous le seuil', () => {
    const vire = reserve();
    op(vire, '2026-06-05', -30, { transferAccountId: 'l' }, { tirelireId: 'Vacances' });
    expect(placements(vire)).toEqual([]);
    const avant = reserve();
    op(avant, '2026-05-31', -30, { transferAccountId: 'l' }, { tirelireId: 'Vacances' });
    expect(placements(avant)).toHaveLength(1);
    expect(placements(reserve({ openingDate: '2026-06-01' }))).toHaveLength(1);
    expect(placements(reserve({ openingDate: '2026-06-02' }))).toEqual([]);
    const ancien = reserve();
    ancien.operations[0]!.date = '2026-06-30';
    expect(placements(ancien)).toEqual([]);
    const negatif = reserve();
    negatif.accounts.push({ id: 'c', name: 'Joint', kind: 'courant', openingBalance: euros(100), openingDate: '2025-01-01' });
    op(negatif, '2026-03-05', -30, { accountId: 'c' }, { tirelireId: 'Vacances' });
    expect(placements(negatif)).toEqual([]);
    const sansPrincipal = reserve();
    sansPrincipal.accounts[0]!.kind = 'courant';
    expect(placements(sansPrincipal)).toEqual([]); // ajouté par l’auditeur : le corriger déplacerait les dotations (I2)
    expect(placements(reserve({ openingBalances: [{ accountId: 'acc-principal', amount: euros(15) }, { accountId: 'l', amount: euros(500) }] }))).toEqual([]);
  });

  it('9. l’argent qui vient d’être doté n’a pas encore pu être viré', () => {
    const l = reserve({ openingBalances: [{ accountId: 'l', amount: euros(500) }], openingDate: '2026-06-01' });
    l.needs[0]!.monthlyAmount = euros(100);
    // Au 1er juin avant dotation, rien ne manque ; au 1er juillet, la dotation de juin attend encore.
    expect(placements(l)).toEqual([]);
    expect(placements(l, '2026-07-31')).toEqual([]);
    op(l, '2026-08-03', 10);
    expect(placements(l, '2026-08-10')).toHaveLength(1);
  });

  it('9. le retour avant une échéance n’en fait pas naître (D20)', () => {
    const l = reserve({ placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'l', amount: euros(1200) }] });
    l.needs = [{ id: 'n', tirelireId: 'Vacances', kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-07-20'), priority: 10 }];
    l.plannedFlows.push({ id: 'f', name: 'Taxe', kind: 'dueDate', amount: euros(-1200), accountId: 'acc-principal', periodicity: annuel('2026-07-20'), dateWindowDays: 7, action: { tirelireId: 'Vacances' } });
    expect(placements(l)).toEqual([]);
  });

  it('[niveau 1] 11, 12. le virement reste proposé ; l’accepter n’écrit que le placement, aucun solde ne change, plus d’écart', async () => {
    const l = reserve();
    const { proposals, transfers, count } = readToAdjust(l, JOUR);
    expect(proposals.map((p) => p.code)).toEqual(['placementAdjustment']);
    expect(transfers.accounts.map((t) => t.accountId)).toContain('l');
    expect(count).toBeGreaterThanOrEqual(2);
    const w = acceptAdjustment(l, JOUR, proposals[0]!.subject as { kind: 'placementAdjustment'; tirelireId: string });
    expect({ ...w, tirelires: [] }).toEqual({ needs: [], flows: [], operations: [], tirelires: [] });
    const apres = await ecrire(l, w);
    for (const d of ['2026-01-01', '2026-05-31', JOUR, '2027-01-01']) {
      expect(tirelireBalance(apres.tirelires[0]!, indexLedger(apres), d)).toBe(tirelireBalance(l.tirelires[0]!, indexLedger(l), d));
      for (const a of l.accounts) expect(accountBalance(a, apres, d)).toBe(accountBalance(a, l, d));
    }
    expect(placementGaps(apres.tirelires[0]!, indexLedger(apres), JOUR)).toEqual([]);
    expect(placements(apres)).toEqual([]);
  });
});

describe('[niveau 1] #574 · pour les trois', () => {
  it('14, 15. lire n’écrit rien ; une proposition qui ne se lit pas se refuse ; aucun autre geste', () => {
    for (const l of [courses(400, [500, 500]), taxe([['2026-06-15', 1250]]), reserve()]) {
      const avant = structuredClone(l);
      const [a] = lire(l);
      expect(l).toEqual(avant);
      expect(a!.options.map((o) => o.gesture)).toEqual(a!.code === 'placementAdjustment' ? ['transfer', 'accept', 'elsewhere'] : ['accept', 'refuse']);
      expect(() => acceptAdjustment(l, JOUR, a!.subject, { gesture: 'stop' })).toThrow();
      expect(() => acceptAdjustment(l, '2025-02-01', a!.subject)).toThrow(/ne se lit pas/);
    }
  });

  it('16. sans opération (U1) ou sans budget (U5), rien', () => {
    for (const l of [courses(400, [500, 500]), taxe([['2026-06-15', 1250]]), reserve()]) expect(lire({ ...l, operations: [], subOperations: [] })).toEqual([]);
    expect(lire(reserve({}, false))).toEqual([]);
  });

  it('12, 14. ajouté par l’auditeur : l’ordre enregistré ne change pas, et son écart avec ce que le budget demande se propose (I10)', async () => {
    const l = reserve();
    l.needs[0]!.monthlyAmount = euros(100);
    l.plannedFlows.push({ id: 'ordre', name: 'Vers le livret', kind: 'transfer', amount: euros(-100), accountId: 'acc-principal', counterpartAccountId: 'l', periodicity: mensuel('2025-01-02'), dateWindowDays: 5 });
    const ordres = (x: Ledger) => readAlerts(x, { today: JOUR }, ['bankOrderDrift']);
    expect(ordres(l)).toEqual([]);
    const apres = await ecrire(l, acceptAdjustment(l, JOUR, { kind: 'placementAdjustment', tirelireId: 'Vacances' }));
    expect(apres.plannedFlows).toMatchObject([{ id: 'ordre', amount: euros(-100) }]);
    expect(ordres(apres)).toHaveLength(1);
  });
});

describe('[niveau 2] #574 · 13. ajouté par l’auditeur : « À ajuster », au cœur et par la ligne de commande', () => {
  it('les trois ensemble se montrent, se comptent, et `a-ajuster` les rend sous leur code avec leur message', async () => {
    const l = courses(400, [500, 500, 500, 500, 500, 500]);
    const t = taxe([['2026-06-15', 1250]]);
    const r = reserve();
    l.tirelires.push(...t.tirelires, ...r.tirelires);
    l.needs.push({ ...t.needs[0]!, id: 'n-taxe' }, { ...r.needs[0]!, id: 'n-vacances' });
    l.plannedFlows.push(...t.plannedFlows);
    l.operations.push(...t.operations);
    l.subOperations.push(...t.subOperations);
    const lu = readToAdjust(l, JOUR);
    const nouvelles = lu.proposals.filter((p) => (NOUVELLES as readonly string[]).includes(p.code));
    expect(nouvelles.map((p) => p.code)).toEqual([...NOUVELLES]);
    const compte = (depense: number) => readToAdjust(courses(400, Array(6).fill(depense)), JOUR).count;
    expect(compte(300)).toBe(compte(390) + 1);

    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-574-'));
    writeFileSync(join(cwd, 'budget.sqlite'), (await depot(l)).export());
    let sortie = '';
    let erreur = '';
    const jouer = (args: string[]) => executer(args, { cwd, sortie: (x) => (sortie += x + '\n'), erreur: (x) => (erreur += x + '\n') });
    expect(await jouer(['a-ajuster', 'budget.sqlite', '--date', JOUR]), erreur).toBe(0);
    const rendu = JSON.parse(sortie) as { count: number; series: unknown[]; tirelires: unknown[]; proposals: Array<{ code: string; message: string }> };
    expect(rendu.count).toBe(lu.count + rendu.series.length + rendu.tirelires.length);
    expect(rendu.proposals.map((p) => [p.code, p.message])).toEqual(lu.proposals.map((p) => [p.code, p.message]));
    sortie = '';
    await jouer(['aide']);
    for (const code of NOUVELLES) expect(sortie).toContain(code);
  });
});
