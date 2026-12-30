/**
 * Harnais d'audit de #1050 (2/3) — la ligne de libération de la liste, ce qui ne change pas, et le jour où une libération
 * compte dans un solde jour par jour (points 2 à 7). Fichiers inventés (D84), et l'exemple.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, addDays, bilanPeriods, euros, exampleLedger, indexLedger, readSituation, tirelireBalance, withPlannedOperations, type BalancePoint, type ForecastBalance, type Ledger } from '../src/index.js';
import { tirelirePath } from '../src/forecast.js';
import { executer } from '../bin/commandes.js';
import { AVRIL, JOUR, attendue, cas } from './solde-au-livre-1050-donnees.js';

const SQL = await initSqlJs();
const lire = (l: Ledger, i = 0, jour = JOUR) => readSituation(l, bilanPeriods(l, jour)[i]!, jour);
const a = (points: readonly BalancePoint[], jour: string) => points.filter((p) => p.date <= jour).at(-1)!.amount;
/** Le cas de l'issue : une charge de 400 € de plus, le 20 mai. */
function casDeLIssue(): Ledger {
  const l = cas({ mode: 'none' });
  attendue(l, '2031-05-20', -400);
  return l;
}
/** Le solde prévu à la fin d'un jour, refait de la liste : une libération, datée du dernier jour de sa période, le lendemain. */
const deLaListe = (b: ForecastBalance, jour: string) => b.start + b.movements.filter((m) => (m.origin === 'liberation' ? addDays(m.date, 1) : m.date) <= jour).reduce((s, m) => s + m.amount, 0);

describe('[niveau 2] #1050 · points 2 à 4 — la liste, ce qui ne change pas, et le tracé réel', () => {
  it('le cas de l’issue : 300 € au 1er mai, une ligne de +40 € au 30 avril, et le solde prévu et le manque d’avant', () => {
    const s = lire(casDeLIssue());
    expect(s.forecast.tirelires).toEqual([
      {
        id: 't',
        name: 'Dotée',
        start: euros(300),
        end: euros(-100),
        shortfall: { date: '2031-05-20', amount: euros(-100) },
        movements: [
          { date: '2031-04-28', label: 'Attendue', amount: euros(-40), origin: 'flux', flowId: 'f-2031-04-28' },
          { date: AVRIL, label: 'Libération recalculée avec ce qui est attendu (avril 2031)', amount: euros(40), origin: 'recalcul' },
          { date: '2031-05-20', label: 'Attendue', amount: euros(-400), origin: 'flux', flowId: 'f-2031-05-20' },
        ],
      },
    ]);
    // Le compte et ce qu'il héberge : le prévu, l'attendu d'avril compris.
    expect(s.forecast.accounts[0]).toMatchObject({ start: euros(1990), end: euros(1550), hosted: [{ tirelireId: 't', amount: euros(-100) }], unallocated: euros(1650) });
    // Point 4 : l'attendu et sa libération se compensent, aucune marche à la date de lecture.
    const c = s.curves.find((x) => x.id === 't')!;
    expect(c.real.at(-1)).toEqual({ date: JOUR, amount: euros(300) });
    expect(c.planned).toEqual([{ date: JOUR, amount: euros(300) }, { date: '2031-05-20', amount: euros(-100) }]);
    expect(c.lowest).toEqual({ date: '2031-05-20', amount: euros(-100) });
  });
  it('un report illimité : pas de ligne, et la marche de l’attendu reste au prévu', () => {
    const c = lire(cas({ mode: 'unlimited' })).curves.find((x) => x.id === 't')!;
    expect(c.real.at(-1)!.amount).toBe(euros(1490));
    expect(c.planned).toEqual([{ date: JOUR, amount: euros(1450) }]);
  });
  it('la commande situation rend la ligne et le départ de l’écran', async () => {
    const l = casDeLIssue();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1050-'));
    writeFileSync(join(dossier, 'budget.sqlite'), store.export());
    store.close();
    let sortie = '';
    const io = { cwd: dossier, sortie: (x: string) => (sortie += x), erreur: (x: string) => (sortie += x) };
    expect(await executer(['situation', 'budget.sqlite', '--date', JOUR], io), sortie).toBe(0);
    expect(JSON.parse(sortie).forecast.tirelires).toMatchObject(lire(l).forecast.tirelires);
    // Point 6 : l'aide dit le jour où une libération compte.
    sortie = '';
    await executer(['aide', 'situation'], io);
    expect(sortie).toMatch(/libération, datée du dernier jour de sa période, compte dans le solde à partir du lendemain/);
  });
});

describe('[niveau 2] #1050 · points 5 à 7 — une libération compte au lendemain de sa période', () => {
  it.each([
    ['l’exemple', exampleLedger, '2026-09-06'],
    ['l’exemple, au dernier jour de sa période', exampleLedger, '2026-09-27'],
    ['le cas de l’issue', casDeLIssue, JOUR],
    ['le cas de l’issue, au dernier jour d’avril', casDeLIssue, AVRIL],
  ] as const)('%s : le tracé prévu suit la liste, et le solde du dernier jour ne dépend pas de la période choisie', (_, faire, jour) => {
    const l = faire();
    const periodes = bilanPeriods(l, jour);
    let vus = 0;
    for (const t of l.tirelires) {
      for (const [i, p] of periodes.entries()) {
        const s = lire(l, i, jour);
        const c = s.curves.find((x) => x.id === t.id);
        const b = s.forecast.tirelires.find((x) => x.id === t.id);
        if (!c || !b) continue;
        for (let j: string = jour; j <= p.end; j = addDays(j, 1)) expect(a(c.planned, j), `${t.name}, ${j}`).toBe(deLaListe(b, j));
        for (const [k, avant] of periodes.slice(0, i).entries()) {
          vus++;
          expect(a(c.planned, avant.end), `${t.name}, ${avant.end}`).toBe(lire(l, k, jour).forecast.tirelires.find((x) => x.id === t.id)!.end);
        }
      }
    }
    expect(vus).toBeGreaterThan(3);
  });
  it('« Alimentation », dans l’exemple : son reliquat au 27 septembre, sa dotation le 28 ; lu le 27, le prévu part du réel', () => {
    const l = exampleLedger();
    const [enCours, suivante] = bilanPeriods(l, '2026-09-06');
    const c = lire(l, 1, '2026-09-06').curves.find((x) => x.id === 'env-alim')!;
    const reliquat = lire(l, 0, '2026-09-06').forecast.tirelires.find((x) => x.id === 'env-alim')!.end;
    expect(enCours!.end).toBe('2026-09-27');
    expect(reliquat).not.toBe(0);
    expect(a(c.planned, '2026-09-27')).toBe(reliquat);
    const dotation = lire(l, 1, '2026-09-06').forecast.tirelires.find((x) => x.id === 'env-alim')!.movements.find((m) => m.origin === 'dotation' && m.date === suivante!.start)!;
    expect(a(c.planned, '2026-09-28')).toBe(dotation.amount);
    const lu27 = lire(l, 1, '2026-09-27').curves.find((x) => x.id === 'env-alim')!;
    expect(lu27.planned[0]!.amount).toBe(lu27.real.at(-1)!.amount);
    expect(lu27.real.at(-1)!.amount).toBe(tirelireBalance(l.tirelires.find((t) => t.id === 'env-alim')!, indexLedger(l), '2026-09-27'));
  });
  it('le chemin où se cherche un passage sous zéro : une dépense du dernier jour s’y lit sous zéro, comme celle de la veille', () => {
    const chemin = (jour: string) => {
      const l = cas({ mode: 'none' });
      attendue(l, jour, -400);
      const { ledger } = withPlannedOperations(l, JOUR, '2031-06-30');
      return tirelirePath(l.tirelires[0]!, indexLedger(ledger), JOUR, '2031-06-30').map(({ date, amount }) => [date, amount]);
    };
    expect(chemin('2031-05-30')).toEqual([[JOUR, euros(300)], ['2031-05-30', euros(-100)], ['2031-06-01', euros(300)]]);
    expect(chemin('2031-05-31')).toEqual([[JOUR, euros(300)], ['2031-05-31', euros(-100)], ['2031-06-01', euros(300)]]);
  });
});
