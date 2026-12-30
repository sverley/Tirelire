/**
 * Harnais d'audit de #1045 (3/4), au cœur et par la ligne de commande : ce que chaque ligne de « Dépenses de la période en
 * cours » sait et conclut, sur le fichier inventé du point 14 et sur l'exemple. L'écran : `apps/web/test/…-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REVIEW_HORIZON,
  JOUR_DE_L_EXEMPLE,
  LEDGER_KEYS,
  LedgerStore,
  durationPeriods,
  emptyLedger,
  exampleLedger,
  isTirelireLine,
  readAlerts,
  readBudgetComparison,
  readCurrentSpending,
  readDurationTotals,
  type Ledger,
  type Need,
  type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { NOM_LONG, enCours1045 } from './depenses-periode-1045-donnees.js';

const JOUR = '2026-09-20';
const ligne = (l: Ledger, id: string) => readCurrentSpending(l, JOUR)!.rows.find((r) => r.tirelireId === id);
/** Les lignes « Budget » de « Ce qui a été dépensé », à la même date de lecture. */
const budget = (l: Ledger, jour: string) => {
  const periods = durationPeriods(l, jour, { periods: DEFAULT_REVIEW_HORIZON });
  return readBudgetComparison(l, periods, periods.length, jour).lines.filter((x) => isTirelireLine(x.review));
};

describe('[niveau 2] #1045 · les lignes au cœur', () => {
  it('2 — une ligne par tirelire aux seuls besoins récurrents, reliée ou rattachée, dans l’ordre des lignes « Budget »', () => {
    const l = enCours1045();
    const ids = readCurrentSpending(l, JOUR)!.rows.map((r) => r.tirelireId);
    expect([...ids].sort()).toEqual(['cadeaux', 'courses', 'habits', 'jardin', 'loisirs', 'maison', 'sante', 'sorties', 'train', 'transport']);
    expect(ids).toEqual(budget(l, JOUR).map((x) => x.review.tirelireId).filter((id) => ids.includes(id!)));
    expect(ligne(l, 'cadeaux')!.name).toBe(NOM_LONG);
  });

  it('3 — ce que chaque ligne sait et conclut', () => {
    const l = enCours1045();
    expect(ligne(l, 'courses')).toMatchObject({ perPeriod: 40000, knownUntil: '2026-09-18', reading: { spent: 15000, oneOff: 0, remaining: 25000 } });
    expect(ligne(l, 'sorties')!.reading).toEqual({ spent: 18000, oneOff: 0, exceeded: 8000 });
    expect(ligne(l, 'sante')!.reading).toEqual({ spent: 0, oneOff: 0, remaining: 5000 });
    expect(ligne(l, 'maison')!.reading).toEqual({ spent: 5000, oneOff: 30000, remaining: 15000 });
    expect(ligne(l, 'habits')!.reading).toEqual({ spent: -3000, oneOff: 0, remaining: 11000 });
    expect(ligne(l, 'loisirs')).toMatchObject({ reading: { spent: 4000, oneOff: 0 }, unattached: { count: 1, total: 2500 } });
    expect(ligne(l, 'loisirs')!.reading).not.toHaveProperty('remaining');
    expect(ligne(l, 'jardin')).toEqual({ tirelireId: 'jardin', name: 'Jardin', perPeriod: 6000, knownUntil: '2026-08-20' });
    expect(ligne(l, 'transport')!.knownUntil).toBe('2026-09-05');
  });

  it('2 et 3 — un besoin qui ne recouvre qu’un jour de la période compte ; sans opération sur le compte principal, « K » manque', () => {
    const l = enCours1045();
    l.needs.push({ id: 'b-x', tirelireId: 'courses', kind: 'dueDate', amount: 100, periodicity: { interval: 12, unit: 'month', anchorDate: '2027-01-01' }, priority: 10, activeFrom: '2026-09-30' } as Need);
    expect(ligne(l, 'courses')).toBeUndefined();
    // Toutes les dépenses payées ailleurs : une tirelire qui n'en a jamais eu lit le compte principal, qui n'en a aucune.
    const m = enCours1045();
    m.categories.push({ id: 'c-rien', name: 'Divers', nature: 'expense', tirelireId: 'rien' });
    for (const o of m.operations) o.accountId = 'vieux';
    expect(ligne(m, 'rien')).toEqual({ tirelireId: 'rien', name: 'Rien encore', perPeriod: 3000 });
  });

  it('5 — une dépense à classer tait « il reste », pas « dépassé »', () => {
    const l = enCours1045({ aClasser: true });
    const lu = readCurrentSpending(l, JOUR)!;
    const periode = durationPeriods(l, JOUR, { periods: 1 });
    expect(lu.toClassify).toEqual(readDurationTotals(l, periode, JOUR).total.unclassifiedExpense);
    expect(lu.toClassify).toEqual({ count: 1, total: 3300 });
    expect(lu.rows.filter((r) => r.reading?.remaining !== undefined)).toEqual([]);
    expect(ligne(l, 'sorties')!.reading!.exceeded).toBe(8000);
    expect(readCurrentSpending(enCours1045(), JOUR)!.toClassify).toBeUndefined();
  });

  it('6 — le chiffre et l’échelle : les lignes sans barre comptent à part', () => {
    const lu = readCurrentSpending(enCours1045(), JOUR)!;
    const avecBarre = lu.rows.filter((r) => r.reading);
    expect(lu.figure).toMatchObject({ count: 10, withoutAmount: 1, long: true, spent: avecBarre.reduce((s, r) => s + r.reading!.spent, 0), budget: avecBarre.reduce((s, r) => s + r.perPeriod, 0) });
    expect(lu.scale).toBe(123456);
  });

  it('8 — M, D, P, le nombre et le total à rattacher sont ceux de la ligne « Budget »', () => {
    for (const [l, jour] of [[enCours1045(), JOUR], [exampleLedger(), JOUR_DE_L_EXEMPLE]] as const) {
      const lignes = budget(l, jour);
      for (const r of readCurrentSpending(l, jour)!.rows) {
        const b = lignes.find((x) => x.review.tirelireId === r.tirelireId)!;
        const p = b.review.periods.at(-1)!;
        expect(r.perPeriod).toBe(b.review.target);
        if (r.reading) expect([r.reading.spent, r.reading.oneOff]).toEqual([p.spent - p.oneOff, p.oneOff]);
      }
    }
    const l = enCours1045();
    const seule = readBudgetComparison(l, durationPeriods(l, JOUR, { periods: 1 }), 1, JOUR).lines.find((x) => x.review.tirelireId === 'loisirs' && isTirelireLine(x.review))!;
    expect(seule.attachment).toMatchObject({ reason: 'unattached', ...ligne(l, 'loisirs')!.unattached });
  });

  it('9 — le dépensé, la date et le reste sont ceux de « Train de vie à tenir »', () => {
    const l = enCours1045();
    const train = readAlerts(l, { today: JOUR }, ['lifestyle']).find((a) => a.tirelireId === 'train')!;
    const r = ligne(l, 'train')!;
    expect(train.current).toMatchObject({ spent: r.reading!.spent, knownUntil: r.knownUntil, remaining: r.reading!.remaining });

    // La même, dépassée : « la dotation est dépassée de » et « budget dépassé de » disent le même montant.
    const id = `op-${l.operations.length}`;
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-09-19', label: id, normalizedLabel: id, amount: -15000, state: 'untreated' } as Operation);
    l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, categoryId: 'c-train', tirelireId: 'train' });
    const apres = ligne(l, 'train')!;
    expect(apres.reading!.exceeded).toBe(7000);
    expect(readAlerts(l, { today: JOUR }, ['lifestyle']).find((x) => x.tirelireId === 'train')!.current).toMatchObject({ spent: apres.reading!.spent, knownUntil: apres.knownUntil, remaining: -7000 });
  });

  it('13 — sans budget, sans opération ou sans ligne, rien', () => {
    expect(readCurrentSpending(emptyLedger(), JOUR)).toBeUndefined();
    const l = enCours1045();
    expect(readCurrentSpending({ ...l, needs: [] }, JOUR)).toBeUndefined();
    expect(readCurrentSpending({ ...l, operations: [], subOperations: [] }, JOUR)).toBeUndefined();
    expect(readCurrentSpending({ ...l, needs: l.needs.map((n) => ({ ...n, kind: 'goal' as const })) }, JOUR)).toBeUndefined();
  });

  it('10 et 15 — « situation » rend les mêmes valeurs, quelle que soit la période, et n’écrit rien', async () => {
    const SQL = await initSqlJs();
    const l = enCours1045({ aClasser: true });
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const fichier = join(mkdtempSync(join(tmpdir(), 'tirelire-1045-')), 'f.sqlite');
    writeFileSync(fichier, store.export());
    const avant = readFileSync(fichier);
    for (const periode of [[], ['--periode', '2026-11-05']]) {
      let sortie = '';
      const code = await executer(['situation', fichier, '--date', JOUR, ...periode], { cwd: tmpdir(), sortie: (t) => (sortie += t + '\n'), erreur: () => {} });
      expect(code).toBe(0);
      expect(JSON.parse(sortie).currentSpending).toMatchObject(JSON.parse(JSON.stringify(readCurrentSpending(l, JOUR))));
    }
    expect(readFileSync(fichier).equals(avant)).toBe(true);
  });
});
