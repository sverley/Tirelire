/** Tests du codeur de #1043, au cœur : ce que chaque échéance a réuni, ce qui lui manquera, et le besoin que l'accueil montre. */
import { describe, expect, it } from 'vitest';
import {
  budgetPeriodContaining, dueDateShortfalls, emptyLedger, euros, exampleLedger, indexLedger, JOUR_DE_L_EXEMPLE, needActive, needSnapshots, readGoalProgress, readHome, readReport,
  readToAdjust, readUpcomingDueDates, reportPatterns, tirelireBalance, type Ledger,
} from '../src/index.js';
import { figureOfAmounts } from '../src/chiffre-de-liste.js';
import { enDessin } from './tirelires-en-dessin-1043-donnees.js';

const JOUR = JOUR_DE_L_EXEMPLE;
const bloc = (l: Ledger, jour: string) => {
  const b = readReport(l, reportPatterns(l).find((p) => p.id === 'general')!, jour).blocks.find((x) => x.block === 'upcomingDueDates');
  return b?.block === 'upcomingDueDates' && b.status === 'read' ? b : undefined;
};
const objectifs = (l: Ledger, jour: string) => {
  const g = readGoalProgress(l, jour);
  return g?.status === 'read' ? g.values.goals : [];
};

for (const [nom, faire] of [['l’exemple', exampleLedger], ['le fichier inventé', enDessin]] as const) {
  for (const jour of [JOUR, '2026-11-18']) {
    describe(`[niveau 4] #1043 · ${nom} au ${jour}`, () => {
      const l = faire();
      const lues = readUpcomingDueDates(l, jour);
      it('4 et 12 — le retenu est le partage du solde réel à la date de lecture ; le manque, celui que « À ajuster » annonce', () => {
        expect(lues.length).toBeGreaterThan(0);
        const idx = indexLedger(l);
        for (const d of lues) {
          const t = idx.tireliresById.get(d.tirelireId)!;
          const actifs = idx.needsByTirelire.get(t.id)!.filter((n) => needActive(n, jour));
          const parts = needSnapshots(t, actifs, tirelireBalance(t, idx, jour), budgetPeriodContaining(jour, idx.startDay), idx.startDay);
          expect(d.held, d.name).toBe((parts.find((x) => x.needId === d.needId) ?? parts.find((x) => x.needId === 'b-noel'))!.held);
          expect(d.shortfall, d.name).toBe(dueDateShortfalls(l, jour).find((s) => s.needId === d.needId)?.amount ?? 0);
        }
        for (const a of readToAdjust(l, jour).dueDates) expect(lues.find((d) => d.needId === a.needId)).toMatchObject({ shortfall: a.amount, dueDate: a.dueDate });
      });
      it('5 et 6 — le bloc du rapport a les mêmes lignes, dans le même ordre, sans aucun point ; son chiffre ne change pas', () => {
        expect(bloc(l, jour)).toMatchObject({ values: { dueDates: lues }, part: 'observed', actions: 0, figure: figureOfAmounts(lues.map((d) => d.amount)) });
      });
      it('7 et 9 — l’accueil montre un besoin par tirelire, avec les valeurs de sa ligne', () => {
        const goals = objectifs(l, jour);
        for (const t of readHome(l, jour).tirelires) {
          const d = lues.filter((x) => x.tirelireId === t.id && x.amount > 0);
          const g = goals.filter((x) => x.tirelireId === t.id && x.target);
          const voulu = d.find((x) => x.shortfall > 0) ?? d[0];
          if (voulu) expect(t.gauge, t.name).toMatchObject({ needId: voulu.needId, name: voulu.name, held: voulu.held, amount: voulu.amount, dueDate: voulu.dueDate, shortfall: voulu.shortfall });
          else if (g[0]) expect(t.gauge, t.name).toMatchObject({ needId: g[0].needId, name: g[0].name, held: g[0].held, amount: g[0].target, shortfall: 0 });
          else expect(t.gauge, t.name).toBeUndefined();
        }
      });
      it('17 — lire n’écrit rien', () => {
        const avant = structuredClone(l);
        readHome(l, jour);
        readUpcomingDueDates(l, jour);
        expect(l).toEqual(avant);
      });
    });
  }
}

describe('[niveau 4] #1043 · 7, 8 et 15 — chaque cas du fichier inventé', () => {
  const l = enDessin();
  const home = readHome(l, JOUR);
  const jauge = (id: string) => home.tirelires.find((t) => t.id === id)!.gauge;
  it('une échéance en manque, sans manque, au retenu plus grand que le montant', () => {
    expect(jauge('impots')).toMatchObject({ needId: 'b-impots', held: euros(600), others: 0, alreadySaid: false });
    expect(jauge('impots')!.shortfall).toBeGreaterThan(0);
    expect(jauge('assurance')).toMatchObject({ held: euros(600), amount: euros(600), shortfall: 0 });
    expect(jauge('noel')).toMatchObject({ needId: 'b-noel-2', held: euros(800), amount: euros(500) });
  });
  it('deux échéances et un objectif : celle en manque passe devant une date plus proche ; les autres se comptent', () => {
    expect(readUpcomingDueDates(l, JOUR).find((d) => d.needId === 'b-hiver')!.shortfall).toBe(0);
    expect(jauge('voyages')).toMatchObject({ needId: 'b-ete', name: 'Printemps', others: 2 });
  });
  it('une tirelire en manque dans la période en cours, à la même date et du même montant : dit une fois', () => {
    expect(home.tirelires[0]).toMatchObject({ id: 'toiture', shortfall: { date: '2026-09-20' }, gauge: { dueDate: '2026-09-20', alreadySaid: true } });
  });
  it('un besoin récurrent, un objectif sans montant : pas de barre ; une dépense unique compte une fois', () => {
    expect(jauge('courses')).toBeUndefined();
    expect(jauge('reves')).toBeUndefined();
    expect(jauge('velo')).toMatchObject({ needId: 'b-velo', others: 0 });
    expect(jauge('velo')).not.toHaveProperty('dueDate');
    expect(objectifs(l, JOUR).map((g) => g.needId)).toContain('b-mariage');
    expect(jauge('mariage')).toMatchObject({ dueDate: '2027-09-01', others: 0 });
    expect(jauge('maison')!.others).toBe(1);
  });
  it('16 — sans tirelire, rien', () => {
    expect(readUpcomingDueDates(emptyLedger(), JOUR)).toEqual([]);
    expect(bloc(emptyLedger(), JOUR)).toBeUndefined();
  });
});
