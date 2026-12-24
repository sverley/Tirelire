/**
 * Harnais d'audit de #475 (1/3) — au cœur et à la ligne de commande : le solde prévu jour par jour d'un compte et son point le
 * plus bas (points 3 et 14), l'avancement des objectifs au Bilan (points 4, 5 et 15), les mêmes valeurs par la commande
 * `situation` (point 10). L'exemple et des données inventées (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, REPORT_PATTERNS, bilanPeriods, emptyLedger, exampleLedger, readGoalProgress, readReport, readSituation, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { JOUR, comptes, foyer, operation } from './rapport-628-foyer.js';

const LECTURE = '2026-09-06';
const SQL = await initSqlJs();

/** Un compte à 1 000,00 € et des saisies à venir. */
function compte(...saisies: Array<[date: string, montant: number]>): Ledger {
  const l = comptes();
  l.operations = saisies.map(([date, montant], i) => operation(`s${i}`, date, montant, { origin: 'manual' }));
  return l;
}
const chemin = (l: Ledger, i = 0, jour = JOUR) => readSituation(l, bilanPeriods(l, jour)[i]!, jour).paths.find((p) => p.accountId === 'acc-principal');

describe('[niveau 2] #475 · point 3 — le solde prévu d’un compte, jour par jour', () => {
  it.each([['l’exemple', exampleLedger, LECTURE], ['un foyer inventé', foyer, JOUR]] as const)('%s, aux quatre périodes : il finit au solde prévu, et son point le plus bas, négatif, est le manque', (_, faire, jour) => {
    const l = faire();
    let lus = 0;
    for (const p of bilanPeriods(l, jour)) {
      const s = readSituation(l, p, jour);
      const from = p.start > jour ? p.start : jour;
      for (const a of s.forecast.accounts) {
        const c = s.paths.find((x) => x.accountId === a.id);
        expect(!!c, `${a.name}, ${p.label}`).toBe(!a.unknownBalance && a.movements.some((m) => m.date >= from));
        if (!c) continue;
        lus++;
        expect([c.from, c.to, c.points[0]!.date]).toEqual([from, p.end, from]);
        expect(c.points.at(-1)!.amount).toBe(a.end);
        expect(c.points.map((x) => x.date)).toEqual([...new Set(c.points.map((x) => x.date))].sort());
        expect(c.lowest.amount).toBe(Math.min(...c.points.map((x) => x.amount)));
        expect(c.lowest.amount < 0 ? c.lowest : undefined).toEqual(a.shortfall);
      }
    }
    expect(lus).toBeGreaterThan(3);
  });
  it('un creux au milieu, daté de son premier jour ; deux mouvements le même jour font un point', () => {
    const c = chemin(compte(['2031-05-18', -120000], ['2031-05-20', -5000], ['2031-05-20', 5000], ['2031-05-25', 90000]))!;
    expect(c.points).toEqual([
      { date: JOUR, amount: 100000 },
      { date: '2031-05-18', amount: -20000 },
      { date: '2031-05-20', amount: -20000 },
      { date: '2031-05-25', amount: 70000 },
    ]);
    expect(c.lowest).toEqual({ date: '2031-05-18', amount: -20000 });
  });
  it('rien ne bouge sur ces jours : pas de courbe ; un seul mouvement, le premier ou le dernier jour : une courbe', () => {
    expect(chemin(compte())).toBeUndefined();
    expect(chemin(compte(['2031-05-31', -1]))!.points).toHaveLength(2);
    expect(chemin(compte(['2031-06-01', -100]))).toBeUndefined();
    expect(chemin(compte(['2031-06-01', -100]), 1)!.points).toEqual([{ date: '2031-06-01', amount: 99900 }]);
  });
  it('un solde inconnu : pas de courbe', () => {
    const l = compte(['2031-05-20', -100]);
    delete l.accounts[0]!.openingBalance;
    delete l.accounts[0]!.openingDate;
    expect(chemin(l)).toBeUndefined();
  });
});

describe('[niveau 2] #475 · points 4, 5 et 15 — les objectifs', () => {
  const duRapport = (l: Ledger, jour: string) => readReport(l, { ...REPORT_PATTERNS[0]!, blocks: [{ block: 'goalProgress' }] }, jour).blocks[0];
  it('les valeurs du rapport, au centime ; sur l’exemple, « Épargne de précaution » retient 3 500 €, et 3 200 € au début de la période', () => {
    for (const [l, jour] of [[exampleLedger(), LECTURE], [foyer(), JOUR]] as const) {
      const lu = readGoalProgress(l, jour)!;
      const bloc = duRapport(l, jour)!;
      if (lu.status !== 'read' || bloc.block !== 'goalProgress' || bloc.status !== 'read') throw new Error('non lu');
      expect([lu.values, lu.missing]).toEqual([bloc.values, bloc.missing]);
    }
    const l = exampleLedger();
    const lu = readGoalProgress(l, LECTURE)!;
    if (lu.status !== 'read') throw new Error(lu.status);
    const precaution = lu.values.goals.find((g) => g.name === 'Épargne de précaution')!;
    expect(precaution.held).toBe(350000);
    const debut = readSituation(l, bilanPeriods(l, LECTURE)[0]!, LECTURE).plan.lines.find((x) => x.needId === precaution.needId)!;
    expect(debut.held).toBe(320000);
  });
  it('sans objectif, rien ; aucun n’a de montant, ce qui manque ; sans opération, il se lit', () => {
    expect(readGoalProgress(emptyLedger(), JOUR)).toBeUndefined();
    const l = foyer();
    l.operations = [];
    l.subOperations = [];
    expect(readGoalProgress(l, JOUR)?.status).toBe('read');
    delete l.needs.find((n) => n.kind === 'goal')!.amount;
    expect(readGoalProgress(l, JOUR)).toMatchObject({ status: 'inconclusive', missing: [{ reason: 'noTarget' }] });
  });
});

describe('[niveau 2] #475 · point 10 — la commande situation rend les mêmes valeurs', () => {
  it('le solde prévu jour par jour, et les objectifs, à chaque période', async () => {
    const l = exampleLedger();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-475-'));
    writeFileSync(join(dossier, 'budget.sqlite'), store.export());
    const lu = store.load();
    store.close();
    for (const p of bilanPeriods(lu, LECTURE)) {
      let sortie = '';
      const jour = p.start > LECTURE ? p.start : LECTURE;
      expect(await executer(['situation', 'budget.sqlite', '--date', LECTURE, '--periode', jour], { cwd: dossier, sortie: (x) => (sortie += x), erreur: (x) => (sortie += x) }), sortie).toBe(0);
      const rendu = JSON.parse(sortie);
      expect(rendu.paths).toMatchObject(readSituation(lu, p, LECTURE).paths);
      const { status, values, missing } = readGoalProgress(lu, LECTURE) as Record<string, unknown>;
      expect(rendu.goals).toMatchObject({ status, values, missing });
    }
  });
});
