/**
 * Harnais d'audit de #57 · le train de vie à tenir après un changement de dotation, et le recalibrage qui attend
 * (principe 4.2, D96, I10). Exemple de l'issue, inventé (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { executer } from '../bin/commandes.js';
import { emptyLedger, euros, readAlerts, readAdoption, readRealProposals, readReport, readToAdjust, readBudgetComparison, durationPeriods, REPORT_OFFER, LEDGER_KEYS, LedgerStore, type Ledger, type Operation } from '../src/index.js';

const JOUR = '2026-07-10';
let n = 0;
function op(l: Ledger, date: string, amount: number, tirelireId?: string, extra: Partial<Operation> = {}): void {
  const o: Operation = { id: `op-${++n}`, accountId: 'acc-principal', origin: 'imported', date, label: 'ACHAT', normalizedLabel: 'ACHAT', amount: euros(amount), state: 'locked', ...extra };
  l.operations.push(o);
  l.subOperations.push({ id: `s-${o.id}`, operationId: o.id, share: { kind: 'variable' }, ...(tirelireId ? { tirelireId, categoryId: 'cat' } : { categoryId: 'salaire' }) });
}
/** « Courses » : 480 € dépensés de janvier à juin ; `avant` puis `apres` à partir de `depuis`. */
function courses(avant: number, apres?: number, depuis = '2026-08-01', juin = 480): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(9000), openingDate: '2025-01-01' });
  l.tirelires.push({ id: 'c', name: 'Courses', placement: [], openingBalances: [], openingDate: '2025-01-01' });
  l.categories.push({ id: 'cat', name: 'Alimentation', nature: 'expense', tirelireId: 'c' }, { id: 'salaire', name: 'Salaire', nature: 'income' });
  l.needs.push({ id: 'n', tirelireId: 'c', kind: 'recurring', priority: 20, amount: euros(avant), ...(apres === undefined ? {} : { activeTo: new Date(Date.parse(depuis) - 864e5).toISOString().slice(0, 10) }) });
  if (apres) l.needs.push({ id: 'n2', tirelireId: 'c', kind: 'recurring', priority: 20, amount: euros(apres), activeFrom: depuis });
  op(l, '2026-01-01', 100);
  for (let m = 1; m <= 6; m++) op(l, `2026-0${m}-12`, m === 6 ? -juin : -480, 'c');
  op(l, JOUR, 100);
  return l;
}
const points = (l: Ledger) => readAlerts(l, { today: JOUR }, ['lifestyle']);
const recalibrages = (l: Ledger) => readRealProposals(l, JOUR, ['recurringAdjustment']).map((x) => x.proposedAllotment);
/** Un modèle de rapport qui porte le bloc « à ajuster ». */
const rapport = () => REPORT_OFFER.patterns.find((p) => p.blocks.some((b) => b.block === 'adjustments'))!;
/** 500 €, 400 € en juin, 500 € de nouveau en août. */
function deuxChangements(): Ledger {
  const l = courses(500, 400, '2026-06-01');
  l.needs[1]!.activeTo = '2026-07-31';
  l.needs.push({ id: 'n3', tirelireId: 'c', kind: 'recurring', priority: 20, amount: euros(500), activeFrom: '2026-08-01' });
  return l;
}
const texte = (l: Ledger) => points(l)[0]!.message.replace(/[\u00a0\u202f]/g, ' ');

type Ligne = [titre: string, l: () => Ledger, moins: number | undefined, recalibrage: number[]];
const tableau = ([, faire, moins, recalibrage]: Ligne) => {
  const l = faire();
  expect(points(l).map((x) => x.reduction)).toEqual(moins === undefined ? [] : [euros(moins)]);
  expect(recalibrages(l)).toEqual(recalibrage.map(euros));
};

describe('[niveau 1] #57 · un budget changé dit le train de vie à tenir, et ne se défait pas (principe 4.2)', () => {
  it.each<Ligne>([
    ['au 1er août', () => courses(500, 400), 80, []],
    ['au 1er juillet', () => courses(500, 400, '2026-07-01'), 80, []],
    ['au 1er juin', () => courses(500, 400, '2026-06-01'), 80, []],
    ['hausse : rien à changer, rien à défaire', () => courses(400, 700), undefined, []],
  ])('%s', (...ligne) => tableau(ligne));

  it('lire « À ajuster », le rapport et les alertes n’écrit rien (I10)', () => {
    const l = courses(500, 400, '2026-07-01');
    const avant = JSON.stringify(l);
    expect(readToAdjust(l, JOUR).lifestyle).toHaveLength(1);
    expect(points(l)).toHaveLength(1);
    readReport(l, rapport(), JOUR);
    expect(JSON.stringify(l)).toBe(avant);
  });
});

describe('[niveau 2] #57 · le reste du « Fait quand »', () => {
  it.each<Ligne>([
    ['au 1er juin, 390 € en juin', () => courses(500, 400, '2026-06-01', 390), undefined, []],
    ['au 1er mai : plus récent, le recalibrage reprend', () => courses(500, 400, '2026-05-01'), undefined, [500]],
    ['baisse du pas', () => courses(500, 470), undefined, []],
    ['sans changement', () => courses(400), undefined, [500]],
    ['un effort de 5 % au plus', () => courses(500, 460), undefined, []],
    ['un changement après la période qui suit la période lue', () => courses(400, 300, '2026-09-01'), undefined, [500]],
    ['le dernier changement compte', () => deuxChangements(), undefined, []],
  ])('%s', (...ligne) => tableau(ligne));

  it('un autre genre de besoin dans la tirelire : aucun point (point 1)', () => {
    const l = courses(500, 400);
    l.needs.push({ id: 'b', tirelireId: 'c', kind: 'buffer', priority: 30, amount: euros(120) });
    expect(points(l)).toEqual([]);
  });

  it('la dépense lue est hors ponctuelles, et il faut deux périodes d’avant le changement (point 5)', () => {
    const l = courses(500, 400);
    op(l, '2026-06-20', -600, 'c', { oneOff: true });
    expect(points(l)[0]).toMatchObject({ spending: euros(480), periods: 6 });
    const court = courses(500, 400, '2026-02-01');
    court.operations = court.operations.filter((o) => o.date >= '2026-05-01');
    court.operations.push({ ...court.operations[0]!, id: 'debut', date: '2026-05-01', amount: euros(1) });
    court.needs[0]!.activeTo = '2026-05-31';
    court.needs[1]!.activeFrom = '2026-06-01';
    court.operations = court.operations.filter((o) => o.date < '2026-06-01' || o.date === JOUR);
    court.subOperations = court.subOperations.filter((x) => court.operations.some((o) => o.id === x.operationId));
    // Juin, sous le nouveau budget, sans dépense ; une seule période d'avant n'y entre pas.
    expect(points(court)).toEqual([]);
  });

  it('une dotation à venir se dit « à partir du » (point 6)', () => {
    expect(texte(courses(500, 400))).toContain('sera de 400,00 € par période, au lieu de 500,00 €, à partir du');
    expect(points(courses(500, 400))[0]!.current).toBeUndefined();
  });

  it('la période en cours : dépassée ; tue quand elle n’est pas connue ou pas rattachée (point 7)', () => {
    const l = courses(500, 400, '2026-07-01');
    op(l, '2026-07-05', -450, 'c');
    expect(texte(l)).toContain('la mise de côté est dépassée de 50,00 €');
    const ancien = courses(500, 400, '2026-07-01');
    ancien.operations = ancien.operations.filter((o) => o.date !== JOUR);
    ancien.subOperations = ancien.subOperations.filter((x) => ancien.operations.some((o) => o.id === x.operationId));
    expect(points(ancien)).toHaveLength(1);
    expect(points(ancien)[0]!.current).toBeUndefined();
    const aRattacher = courses(500, 400, '2026-07-01');
    op(aRattacher, '2026-07-05', -30);
    aRattacher.subOperations.at(-1)!.categoryId = 'cat';
    expect(points(aRattacher)).toHaveLength(1);
    expect(points(aRattacher)[0]!.current).toBeUndefined();
  });

  it('le besoin à modifier est le plus lourd de la période du changement (point 9)', () => {
    const l = courses(500, 300);
    l.needs.push({ id: 'petit', tirelireId: 'c', kind: 'recurring', priority: 10, amount: euros(100), activeFrom: '2026-08-01' });
    expect(points(l)[0]).toMatchObject({ allotment: euros(400), needId: 'n2' });
  });

  it('sans opération ou sans budget, aucun point (point 11, U1, U5)', () => {
    const sansOperation = courses(500, 400);
    sansOperation.operations = [];
    sansOperation.subOperations = [];
    expect(points(sansOperation)).toEqual([]);
    const sansBudget = courses(500, 400);
    sansBudget.needs = [];
    expect(points(sansBudget)).toEqual([]);
  });

  it('un budget qui naît se recale comme aujourd’hui (rien avant juillet)', () => {
    const l = courses(400);
    l.needs[0]!.activeFrom = '2026-07-01';
    expect(points(l)).toEqual([]);
    expect(recalibrages(l)).toEqual([euros(500)]);
  });

  it('le message, la période en cours, et le besoin à modifier', () => {
    const l = courses(500, 400, '2026-07-01');
    op(l, '2026-07-05', -120, 'c');
    expect(texte(l)).toContain('est de 400,00 € par période, au lieu de 500,00 €, depuis le');
    expect(texte(l)).toContain('480,00 € par période en moyenne sur 6 périodes');
    expect(texte(l)).toContain('dépensez 80,00 € de moins');
    expect(texte(l)).toContain('il reste 280,00 €');
    expect(points(l)[0]).toMatchObject({ needId: 'n2', from: '2026-07-01', current: { spent: euros(120), knownUntil: JOUR } });
    expect(texte(courses(500, 400, '2026-06-01'))).toContain('sur la période «');
    // Une dépense de la période reste à classer : la période en cours ne se dit plus, le point reste.
    l.operations.push({ id: 'x', accountId: 'acc-principal', origin: 'imported', date: '2026-07-06', label: 'X', normalizedLabel: 'X', amount: euros(-10), state: 'untreated' });
    expect(points(l)[0]!.current).toBeUndefined();
    expect(points(l)).toHaveLength(1);
  });

  it('une dotation arrêtée n’a plus de budget ni de besoin à modifier', () => {
    const l = courses(500, 0);
    expect(texte(l)).toContain('il n’y a plus de budget pour cette dépense');
    expect(points(l)[0]).toMatchObject({ allotment: 0, reduction: euros(480) });
    expect(points(l)[0]!.needId).toBeUndefined();
  });

  it('« À ajuster » et le rapport le comptent ; « Adopter » reste offert (points 4, 9, 10)', () => {
    const l = courses(500, 400, '2026-07-01');
    const avant = JSON.stringify(l);
    const a = readToAdjust(l, JOUR);
    expect(a.lifestyle).toHaveLength(1);
    // Compté : le même grand livre sans ce point aurait un point de moins.
    expect(a.count).toBe(a.lifestyle.length + a.proposals.length + a.transfers.accounts.length + a.shortfalls.length + a.warnings.length + a.dueDates.length + a.awaitingReserves.length + a.transfers.otherGaps.length);
    expect(JSON.stringify(readReport(l, rapport(), JOUR))).toContain('dépensez');
    const ligne = readBudgetComparison(l, durationPeriods(l, JOUR, { periods: 6 }), 6, JOUR).lines.find((x) => x.review.tirelireId === 'c' && !x.review.categoryId);
    expect(ligne && readAdoption(l, ligne, readRealProposals(l, JOUR), JOUR)?.kind).toBe('adopt');
    expect(JSON.stringify(l)).toBe(avant);
  });
});

describe('[niveau 2] #57 · la ligne de commande (point 10)', () => {
  it('a-ajuster et alertes rendent les mêmes points', async () => {
    const l = courses(500, 400);
    const s = await LedgerStore.create({ sqlJs: await initSqlJs() });
    for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
    for (const k of LEDGER_KEYS) for (const row of l[k] as Array<{ id: string }>) s.upsert(k, row as never);
    const cwd = mkdtempSync(join(tmpdir(), 't57-'));
    writeFileSync(join(cwd, 'b.sqlite'), s.export());
    const jouer = async (args: string[]) => {
      let sortie = '';
      expect(await executer(args, { cwd, sortie: (x) => (sortie += x + '\n'), erreur: () => {} })).toBe(0);
      return JSON.parse(sortie);
    };
    const attendus = JSON.parse(JSON.stringify(points(l)));
    expect((await jouer(['a-ajuster', 'b.sqlite', '--date', JOUR])).lifestyle).toMatchObject(attendus);
    expect((await jouer(['alertes', 'b.sqlite', '--date', JOUR, '--genres', 'lifestyle'])).alerts).toMatchObject(attendus);
  });
});
