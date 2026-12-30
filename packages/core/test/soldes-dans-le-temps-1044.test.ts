/**
 * #1044, au cœur et à la ligne de commande : la courbe du solde d'un compte et d'une tirelire, réel puis prévu
 * (points 1 à 4, 6, 7, 9, 10, 13 à 15). L'exemple et le fichier inventé du point 14 (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, addDays, bilanPeriods, euros, exampleLedger, previousPeriod, readSituation, type BalanceCurve, type BalancePoint, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { JOUR, foyer } from './rapport-628-foyer.js';
import { LECTURE, dansLeTemps } from './soldes-1044-donnees.js';

const SQL = await initSqlJs();
const FICHIERS = [['l’exemple', exampleLedger, '2026-09-06'], ['un foyer', foyer, JOUR], ['le fichier inventé', dansLeTemps, LECTURE]] as const;
/** Le solde d'un tracé en escalier à la fin d'un jour. */
const a = (points: BalancePoint[], jour: string) => points.filter((p) => p.date <= jour).at(-1)!.amount;
const lire = (l: Ledger, i = 0, jour = LECTURE) => readSituation(l, bilanPeriods(l, jour)[i]!, jour);
const courbe = (l: Ledger, id: string, i = 0) => lire(l, i).curves.find((c) => c.id === id);
const ligne = (s: ReturnType<typeof lire>, c: Pick<BalanceCurve, 'kind' | 'id'>) => (c.kind === 'account' ? s.forecast.accounts : s.forecast.tirelires).find((b) => b.id === c.id);
const jours = (de: string, a: string) => {
  const out = [];
  for (let j = de; j <= a; j = addDays(j, 1)) out.push(j);
  return out;
};

describe('[niveau 4] #1044 · points 1 à 4 et 7 — les tracés d’une courbe', () => {
  it.each(FICHIERS)('%s, aux quatre périodes : l’étendue, le réel qui finit à la ligne, le prévu qui finit au solde prévu, le plus bas', (_, faire, jour) => {
    const l = faire();
    const remonte = previousPeriod(bilanPeriods(l, jour)[0]!, l.settings.periodStartDay).start;
    const premiers = new Map<string, string>();
    for (const [i, p] of bilanPeriods(l, jour).entries()) {
      const s = lire(l, i, jour);
      for (const c of s.curves) {
        const b = ligne(s, c)!;
        expect(c.to).toBe(p.end);
        if (c.real.length) {
          expect(c.real[0]!.date).toBe(c.from);
          expect(c.from >= remonte && c.from < jour).toBe(true);
          expect(premiers.get(c.id) ?? c.from, 'le premier jour ne change pas avec la période').toBe(c.from);
          premiers.set(c.id, c.from);
          expect(c.real.at(-1)!.amount, b.name).toBe(b.start);
        }
        expect(c.planned[0]!.date).toBe(jour);
        expect(c.planned.at(-1)!.amount).toBe(b.end);
        for (const t of [c.real, c.planned]) t.forEach((x, k) => k && (expect(x.date > t[k - 1]!.date).toBe(true), expect(x.amount).not.toBe(t[k - 1]!.amount)));
        expect(c.searched).toEqual({ from: p.start > jour ? p.start : jour, to: p.end });
        const cherches = jours(c.searched.from, c.searched.to).map((j) => a(c.planned, j));
        expect(c.lowest.amount).toBe(Math.min(...cherches));
        expect(c.lowest.date).toBe(jours(c.searched.from, c.searched.to)[cherches.indexOf(c.lowest.amount)]);
        expect(c.lowest.amount < 0 ? c.lowest : undefined).toEqual(b.shortfall);
      }
      for (const x of s.paths) for (const pt of x.points) expect(a(s.curves.find((c) => c.id === x.accountId)!.planned, pt.date)).toBe(pt.amount);
    }
    expect(premiers.size).toBeGreaterThan(2);
  });
  it('une opération encore attendue : la marche est au prévu, à la date de lecture', () => {
    const c = courbe(dansLeTemps(), 'acc-principal')!;
    expect(c.planned[0]!.amount - c.real.at(-1)!.amount).toBe(euros(-55));
  });
  it('une dotation tombe le premier jour de sa période, une libération le lendemain de la sienne', () => {
    const c = courbe(dansLeTemps(), 'courses')!;
    expect(c.real).toEqual([
      { date: '2031-04-01', amount: euros(300) },
      { date: '2031-04-12', amount: euros(179.5) },
      { date: '2031-05-01', amount: euros(300) },
      { date: '2031-05-10', amount: euros(254.75) },
    ]);
  });
  it('l’ouverture au jour de lecture ou après : pas de partie réelle', () => {
    for (const d of [LECTURE, '2031-05-18']) {
      const l = dansLeTemps();
      l.accounts.find((x) => x.id === 'juste')!.openingDate = d;
      expect(courbe(l, 'juste')).toMatchObject({ from: LECTURE, real: [], planned: [{ date: LECTURE, amount: euros(200) }, { date: '2031-05-25', amount: euros(-100) }] });
    }
  });
});

describe('[niveau 4] #1044 · points 6 et 14 — chaque cas se dessine, ou non', () => {
  it.each([0, 1])('à la période %i', (i) => {
    const s = lire(dansLeTemps(), i);
    const par = new Map(s.curves.map((c) => [c.id, c]));
    expect([...par.keys()]).toEqual(['acc-principal', 'juste', 'rouge', 'neuf', 'releve', 'reel', 'livret', 'courses', 'voyage', 'panne', 'neuve']);
    expect(par.get('juste')!.lowest.amount).toBeLessThan(0);
    expect(par.get('panne')!.lowest.amount).toBeLessThan(0);
    expect(Math.min(...par.get('rouge')!.real.map((p) => p.amount))).toBe(euros(-150));
    expect(['neuf', 'releve', 'neuve', 'acc-principal'].map((id) => par.get(id)!.from)).toEqual(['2031-04-20', '2031-04-07', '2031-05-08', '2031-04-01']);
    // Deux opérations du même jour qui s'annulent ne font pas un point.
    expect(par.get('reel')).toMatchObject({ real: [{ date: '2031-04-01', amount: euros(300) }, { date: '2031-04-22', amount: euros(290) }], planned: [{ date: LECTURE, amount: euros(290) }] });
  });
});

describe('[niveau 4] #1044 · point 9 — le réel d’un jour est celui qu’on lirait ce jour-là', () => {
  it.each(FICHIERS)('%s', (_, faire, jour) => {
    const l = faire();
    const remonte = previousPeriod(bilanPeriods(l, jour)[0]!, l.settings.periodStartDay).start;
    const { curves } = lire(l, 0, jour);
    let lus = 0;
    for (const j of jours(remonte, jour)) {
      const s = lire(l, 0, j);
      for (const c of curves) {
        if (!c.real.length || j < c.from) continue;
        lus++;
        expect(a(c.real, j), `${c.id} au ${j}`).toBe(ligne(s, c)!.start);
      }
    }
    expect(lus).toBeGreaterThan(50);
  });
});

describe('[niveau 4] #1044 · points 10, 13 et 15', () => {
  it('la commande situation rend les mêmes courbes, à chaque période, sans rien écrire', async () => {
    const l = dansLeTemps();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1044-'));
    const fichier = join(dossier, 'budget.sqlite');
    writeFileSync(fichier, store.export());
    const lu = store.load();
    store.close();
    const avant = readFileSync(fichier);
    for (const [i, p] of bilanPeriods(lu, LECTURE).entries()) {
      let sortie = '';
      const io = { cwd: dossier, sortie: (x: string) => (sortie += x), erreur: (x: string) => (sortie += x) };
      expect(await executer(['situation', 'budget.sqlite', '--date', LECTURE, '--periode', p.start > LECTURE ? p.start : LECTURE], io), sortie).toBe(0);
      expect(JSON.parse(sortie).curves).toEqual(lire(lu, i).curves);
    }
    expect(readFileSync(fichier).equals(avant)).toBe(true);
  });
  it('sans tirelire, un compte importé a sa courbe réelle ; sans opération, une courbe n’a pas besoin d’import', () => {
    const l = dansLeTemps();
    l.tirelires = [];
    l.needs = [];
    l.plannedFlows = [];
    l.subOperations = [];
    const { curves } = lire(l);
    expect(curves.every((c) => c.kind === 'account')).toBe(true);
    expect(curves.find((c) => c.id === 'releve')!.real).toHaveLength(2);
    const m = dansLeTemps();
    m.operations = [];
    m.subOperations = [];
    expect(courbe(m, 'juste')!.planned).toHaveLength(2);
    expect(courbe(m, 'releve')).toBeUndefined();
  });
});
