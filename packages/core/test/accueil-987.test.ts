/** Tests du codeur de #987 : ce que l'accueil réunit, au cœur. */
import { describe, expect, it } from 'vitest';
import { bilanPeriods, exampleLedger, hasUserData, emptyLedger, JOUR_DE_L_EXEMPLE, listedOperations, readHome, readReport, readSituation, reportPatterns } from '../src/index.js';
import { fichierInvente } from './accueil-987-donnees.js';

const AUTRE_JOUR = '2026-10-20';

describe('[niveau 4] #987 · 5 à 7 — l’accueil au cœur', () => {
  for (const [nom, ledger] of [['l’exemple', exampleLedger()], ['le fichier inventé', fichierInvente()]] as const) {
    for (const jour of [JOUR_DE_L_EXEMPLE, AUTRE_JOUR]) {
      it(`7 — ${nom} au ${jour} : soldes, manques, dates et nombres des écrans d’où ils viennent`, () => {
        const home = readHome(ledger, jour);
        const f = readSituation(ledger, bilanPeriods(ledger, jour)[0]!, jour).forecast;
        expect(home.tirelires.map((t) => t.id).sort()).toEqual(f.tirelires.map((t) => t.id).sort());
        for (const t of home.tirelires) {
          const s = f.tirelires.find((x) => x.id === t.id)!;
          expect([t.balance, t.shortfall]).toEqual([s.start, s.shortfall]);
        }
        expect(home.tirelireTotal).toBe(f.tirelires.reduce((s, t) => s + t.start, 0));
        expect(home.unknownAccounts).toBe(f.accounts.filter((a) => a.unknownBalance).length);
        for (const a of home.accounts) {
          const s = f.accounts.find((x) => x.id === a.id)!;
          expect([a.balance, a.shortfall, a.knownUntil]).toEqual([s.start, s.shortfall, s.knownUntil]);
        }
        expect(home.untreated).toBe(listedOperations(ledger, { filter: 'untreated', periodOnly: false, today: jour }).length);
        const bloc = readReport(ledger, reportPatterns(ledger).find((p) => p.id === 'general')!, jour);
        const virements = bloc.blocks.find((b) => b.block === 'transfersToConfirm');
        expect(home.transfersToConfirm).toBe(virements?.actions ?? 0);
      });
    }
  }

  it('5 et 6 — les manques en tête, la date la plus proche d’abord ; les autres gardent leur ordre', () => {
    const ledger = fichierInvente();
    const home = readHome(ledger, JOUR_DE_L_EXEMPLE);
    const f = readSituation(ledger, bilanPeriods(ledger, JOUR_DE_L_EXEMPLE)[0]!, JOUR_DE_L_EXEMPLE).forecast;
    for (const [liste, source] of [[home.tirelires, f.tirelires], [home.accounts, f.accounts]] as const) {
      const dates = liste.filter((l) => l.shortfall).map((l) => l.shortfall!.date);
      expect(dates.length).toBeGreaterThan(0);
      expect(liste.slice(0, dates.length).every((l) => l.shortfall)).toBe(true);
      expect(dates).toEqual([...dates].sort());
      const autres = liste.filter((l) => !l.shortfall).map((l) => l.id);
      expect(autres).toEqual(source.map((x) => x.id).filter((id) => autres.includes(id)));
    }
    expect(home.unknownAccounts).toBe(2);
    expect(home.untreated).toBeGreaterThan(0);
    expect(home.transfersToConfirm).toBeGreaterThan(0);
  });

  it('3 — sans rien à dire, rien', () => {
    const vide = emptyLedger();
    expect(hasUserData(vide)).toBe(false);
    const home = readHome(vide, JOUR_DE_L_EXEMPLE);
    expect([home.tirelires, home.untreated, home.transfersToConfirm]).toEqual([[], 0, 0]);
  });
});
