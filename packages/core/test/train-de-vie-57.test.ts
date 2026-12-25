/** #57 · le train de vie à tenir après un changement de dotation, et le recalibrage qui attend. Exemple de l'issue, inventé (D84). */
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
const texte = (l: Ledger) => points(l)[0]!.message.replace(/[\u00a0\u202f]/g, ' ');

describe('[niveau 4] #57 · le tableau du « Fait quand »', () => {
  it.each([
    ['au 1er août', courses(500, 400), 80, []],
    ['au 1er juillet', courses(500, 400, '2026-07-01'), 80, []],
    ['au 1er juin', courses(500, 400, '2026-06-01'), 80, []],
    ['au 1er juin, 390 € en juin', courses(500, 400, '2026-06-01', 390), undefined, []],
    ['au 1er mai', courses(500, 400, '2026-05-01'), undefined, [euros(500)]],
    ['hausse', courses(400, 700), undefined, []],
    ['baisse du pas', courses(500, 470), undefined, []],
    ['sans changement', courses(400), undefined, [euros(500)]],
  ])('[niveau 4] %s', (_titre, l, moins, recalibrage) => {
    expect(points(l).map((x) => x.reduction)).toEqual(moins === undefined ? [] : [euros(moins)]);
    expect(recalibrages(l)).toEqual(recalibrage);
  });

  it('[niveau 4] un budget qui naît se recale comme aujourd’hui (rien avant juillet)', () => {
    const l = courses(400);
    l.needs[0]!.activeFrom = '2026-07-01';
    expect(points(l)).toEqual([]);
    expect(recalibrages(l)).toEqual([euros(500)]);
  });

  it('[niveau 4] le message, la période en cours, et le besoin à modifier', () => {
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

  it('[niveau 4] une dotation arrêtée n’a plus de budget ni de besoin à modifier', () => {
    const l = courses(500, 0);
    expect(texte(l)).toContain('il n’y a plus de budget pour cette dépense');
    expect(points(l)[0]).toMatchObject({ allotment: 0, reduction: euros(480) });
    expect(points(l)[0]!.needId).toBeUndefined();
  });

  it('[niveau 4] « À ajuster » et le rapport le comptent ; « Adopter » reste offert ; rien ne s’écrit', () => {
    const l = courses(500, 400, '2026-07-01');
    const avant = JSON.stringify(l);
    const a = readToAdjust(l, JOUR);
    expect(a.lifestyle).toHaveLength(1);
    expect(a.count).toBeGreaterThanOrEqual(1);
    const rapport = REPORT_OFFER.patterns.find((p) => p.blocks.some((b) => b.block === 'adjustments'))!;
    expect(JSON.stringify(readReport(l, rapport, JOUR))).toContain('dépensez');
    const ligne = readBudgetComparison(l, durationPeriods(l, JOUR, { periods: 6 }), 6, JOUR).lines.find((x) => x.review.tirelireId === 'c' && !x.review.categoryId);
    expect(ligne && readAdoption(l, ligne, readRealProposals(l, JOUR), JOUR)?.kind).toBe('adopt');
    expect(JSON.stringify(l)).toBe(avant);
  });
});

describe('[niveau 4] #57 · la ligne de commande (point 10)', () => {
  it('[niveau 4] a-ajuster et alertes rendent les mêmes points', async () => {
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
