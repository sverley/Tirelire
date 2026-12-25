/**
 * Harnais d'audit de #830 — une occurrence datée d'avant l'ouverture du compte n'est jamais « attendue,
 * non reçue » (D12), au cœur et par la ligne de commande. Composé après le codage : les tests du codeur,
 * déplacés ici, complétés aux points 1 (ligne de commande), 4 et 5. Données inventées (D84).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  emptyLedger, euros, flowOccurrences, missingFlows, readAlerts, readRealProposals, readReport, readSituation,
  budgetPeriodContaining, patternRequiresScope, REPORT_OFFER, LedgerStore, LEDGER_KEYS, type ISODate, type Ledger, type Operation, type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const CC = 'acc-principal';

const op = (date: ISODate, label: string, amount: number): Operation => ({ id: `${label}-${date}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: label, amount: euros(amount), state: 'untreated' });

const JANVIER = [op('2026-01-02', 'SALAIRE', 2500), op('2026-01-05', 'LOYER', -700), op('2026-01-30', 'COURSES', -40)];
const FEVRIER = [op('2026-02-02', 'SALAIRE', 2500), op('2026-02-27', 'COURSES', -40)];

function foyer(operations: Operation[], openingDate: ISODate | null = '2026-01-01'): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Courant', kind: 'principal', ...(openingDate ? { openingBalance: euros(2000), openingDate } : {}) });
  const flux = (id: string, name: string, kind: PlannedFlow['kind'], amount: number, anchorDate: ISODate): PlannedFlow => ({ id, name, kind, amount: euros(amount), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate }, dateWindowDays: 3, labelPattern: name.toUpperCase() });
  l.plannedFlows.push(flux('loyer', 'Loyer', 'fixedCharge', -700, '2025-12-05'), flux('salaire', 'Salaire', 'income', 2500, '2025-12-02'));
  l.operations.push(...operations);
  return l;
}

/** Ce que les écrans disent des attendus non reçus, à la date `today`. */
function dits(l: Ledger, today: ISODate) {
  const periode = budgetPeriodContaining(today, 1);
  const rapport = REPORT_OFFER.patterns.filter((p) => !patternRequiresScope(p)).flatMap((p) => readReport(l, p, today).blocks).filter((b) => JSON.stringify(b).includes('expectedDate'));
  return {
    alertes: readAlerts(l, { today, from: '2025-10-01' }, ['missingFlow']).map((a) => [a.name, a.expectedDate]),
    bilan: readSituation(l, periode, today).missing.map((m) => [m.name, m.expectedDate]),
    rapport: JSON.stringify(rapport),
  };
}

describe('[niveau 2] #830 · rien ne manque avant l’ouverture du compte', () => {
  it('Fait quand 1 et 5 : aucun attendu non reçu au 31 janvier ni au 28 février', () => {
    for (const [l, today] of [[foyer(JANVIER), '2026-01-31'], [foyer([...JANVIER, ...FEVRIER, op('2026-02-05', 'LOYER', -700)]), '2026-02-28']] as const) {
      expect(missingFlows(l, '2025-10-01', today)).toEqual([]);
      const d = dits(l, today);
      expect(d.alertes).toEqual([]);
      expect(d.bilan).toEqual([]);
      expect(d.rapport).not.toContain('2025-12');
    }
  });

  it('Fait quand 2 : aucune correction d’un flux pour une occurrence d’avant l’ouverture', () => {
    const l = foyer([op('2026-01-30', 'COURSES', -40)], '2026-01-10');
    expect(readRealProposals(l, '2026-01-31', ['flowAdjustment'])).toEqual([]);
  });

  it('Fait quand 3 et 5 : un loyer absent du relevé de février se dit non reçu ; le jour d’ouverture compte', () => {
    expect(missingFlows(foyer([...JANVIER, ...FEVRIER]), '2025-10-01', '2026-02-28').map((m) => [m.name, m.expectedDate])).toEqual([['Loyer', '2026-02-05']]);
    const lus = dits(foyer([...JANVIER, ...FEVRIER]), '2026-02-28');
    expect(lus.alertes).toEqual([['Loyer', '2026-02-05']]);
    expect(lus.bilan).toEqual([['Loyer', '2026-02-05']]);
    expect(lus.rapport).toContain('2026-02-05');
    const jourMeme = foyer([op('2026-01-30', 'COURSES', -40)], '2026-01-05');
    expect(missingFlows(jourMeme, '2025-10-01', '2026-01-31').map((m) => m.expectedDate)).toEqual(['2026-01-05']);
  });

  it('Fait quand 4 : une opération d’après l’ouverture reprend encore l’occurrence d’avant ; sans ouverture, rien ne change', () => {
    const l = foyer([op('2026-01-02', 'LOYER', -700)], '2026-01-01');
    l.plannedFlows[0]!.periodicity.anchorDate = '2025-12-31';
    expect(flowOccurrences(l, l.plannedFlows[0]!, '2025-12-01', '2025-12-31', '2026-01-31')).toMatchObject([{ date: '2025-12-31', status: 'aConfirmer' }]);
    expect(missingFlows(foyer(JANVIER, null), '2025-10-01', '2026-01-31').length).toBeGreaterThan(0);
  });

  it('Fait quand 4 : avant l’ouverture, une occurrence encore « attendue » se rend, et une occurrence rapprochée le reste', () => {
    const l = foyer([], '2026-01-07');
    expect(flowOccurrences(l, l.plannedFlows[0]!, '2026-01-01', '2026-01-31', '2026-01-07')).toMatchObject([{ date: '2026-01-05', status: 'attendue' }]);
    const reprise = foyer([{ ...op('2026-01-07', 'LOYER', -700), plannedFlowId: 'loyer', plannedDate: '2026-01-05' }], '2026-01-07');
    expect(flowOccurrences(reprise, reprise.plannedFlows[0]!, '2026-01-01', '2026-01-31', '2026-01-31')).toMatchObject([{ date: '2026-01-05', status: 'pointee' }]);
  });

  it('Fait quand 1 et 5 : la ligne de commande ne dit aucun attendu non reçu, puis dit le loyer de février', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'attendu-830-'));
    const lire = async (nom: string, l: Ledger, today: ISODate) => {
      const fichier = join(dossier, 'exemple.sqlite');
      const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
      for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
      for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
      writeFileSync(fichier, store.export());
      store.close();
      let sortie = '';
      await executer([nom, fichier, '--date', today], { cwd: dossier, sortie: (x) => (sortie += x + '\n'), erreur: (x) => { throw new Error(x); } });
      return JSON.stringify(JSON.parse(sortie));
    };
    try {
      expect(await lire('alertes', foyer(JANVIER), '2026-01-31')).not.toContain('missingFlow');
      expect(await lire('situation', foyer(JANVIER), '2026-01-31')).toContain('"missing":[]');
      const fevrier = foyer([...JANVIER, ...FEVRIER]);
      for (const nom of ['alertes', 'situation']) {
        const lu = await lire(nom, fevrier, '2026-02-28');
        expect(lu).toContain('"expectedDate":"2026-02-05"');
        expect(lu).not.toContain('"expectedDate":"2025-12');
      }
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});
