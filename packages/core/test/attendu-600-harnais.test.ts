/**
 * Harnais d'audit de #600 — « attendu, non reçu » ne se dit que d'une opération que le relevé importé
 * couvre. Au cœur et par la ligne de commande (points 1 à 5 et 9), sur l'exemple de référence de
 * l'issue ; à l'écran : `apps/web/test/attendu-600-ecran-harnais.test.ts`. Composé après le codage
 * (auditeur.md, étape 2) : les tests du codeur, déplacés ici, complétés au point 5 (ordre permanent) et
 * sur le virement vu des deux comptes. Données inventées (D84).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  computeForecast,
  emptyLedger,
  euros,
  flowOccurrences,
  knownUntil,
  missingFlows,
  readAlerts,
  budgetPeriodContaining,
  computePlan,
  readSituation,
  recentOrderOccurrences,
  LedgerStore,
  LEDGER_KEYS,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const CC = 'acc-principal';
const LECTURE = '2026-03-10';

const op = (id: string, date: string, amount: number, extra: Partial<Operation> = {}): Operation => ({ id, accountId: CC, origin: 'imported', date, label: id, normalizedLabel: id, amount, state: 'untreated', ...extra });

/** 1 000,00 € au 1er février, −5,00 € le 28 février, un loyer de 900,00 € le 2 de chaque mois dès mars, fenêtre de 3 jours. */
function exemple(...plus: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-02-01' });
  l.plannedFlows.push({ id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: -euros(900), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-03-02' }, dateWindowDays: 3 });
  l.operations.push(op('fevrier', '2026-02-28', -euros(5)), ...plus);
  return l;
}

/** L'exemple, le loyer remplacé par un virement permanent de 100,00 € vers un livret, à la même date. */
function ordrePermanent(...plus: Operation[]): Ledger {
  const l = exemple(...plus);
  l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-02-01' });
  // Le plan ne lit les ordres que d'un budget qui a une tirelire.
  l.tirelires.push({ id: 'ti', name: 'Voyages', placement: [], openingBalances: [], openingDate: '2026-02-01' });
  l.plannedFlows = [{ id: 'ordre', name: 'Virement Livret', kind: 'transfer', amount: -euros(100), accountId: CC, counterpartAccountId: 'acc-livret', labelPattern: 'VIR LIVRET', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-03-02' }, dateWindowDays: 3 }];
  return l;
}

const periode = (jour: string) => budgetPeriodContaining(jour, 1);
const compte = (l: Ledger, jour: string, lecture = LECTURE) => computeForecast(l, periode(jour), lecture).accounts[0]!;
const statut = (l: Ledger, lecture = LECTURE) => flowOccurrences(l, l.plannedFlows[0]!, '2026-03-02', '2026-03-02', lecture)[0]!.status;

describe('#600 · rien n’est « non reçu » avant que le relevé puisse le dire', () => {
  it('[niveau 1] point 1 : lu le 10 mars, le loyer de mars est attendu et compte au solde prévu ; le manque d’avril s’annonce', () => {
    const l = exemple();
    expect(statut(l)).toBe('attendue');
    expect(missingFlows(l, '2026-02-01', LECTURE)).toEqual([]);
    expect(readAlerts(l, { today: LECTURE }, ['missingFlow'])).toEqual([]);
    expect(compte(l, '2026-03-15').end).toBe(euros(95));
    expect(compte(l, '2026-04-15').end).toBe(-euros(805));
    expect(compte(l, '2026-04-15').shortfall).toEqual({ date: '2026-04-02', amount: -euros(805) });
  });

  it('[niveau 1] point 2 : une opération du 6 mars tranche ; du 5, jour où la fenêtre se ferme, elle ne suffit pas', () => {
    const l = exemple(op('mars', '2026-03-06', -euros(10)));
    expect(statut(l)).toBe('nonRecue');
    expect(missingFlows(l, '2026-02-01', LECTURE).map((m) => m.expectedDate)).toEqual(['2026-03-02']);
    expect(compte(l, '2026-04-15').end).toBe(euros(85));
    expect(statut(exemple(op('mars', '2026-03-05', -euros(10))))).toBe('attendue');
  });

  it('[niveau 2] point 3 : ni un autre compte ni une saisie ne comptent ; la suppression ramène à la précédente', () => {
    const l = exemple(op('autre', '2026-03-09', -100, { accountId: 'acc-livret' }), op('saisie', '2026-03-09', -100, { origin: 'manual' }), op('retiree', '2026-03-08', -100, { deletedAt: '2026-03-09T00:00:00.000Z' }));
    l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-02-01' });
    expect(knownUntil(l, CC, LECTURE)).toBe('2026-02-28');
    expect(statut(l)).toBe('attendue');
  });

  it('[niveau 2] point 4 : sans import, rien n’est dit manquant au solde prévu ; une opération future ne presse rien', () => {
    const u1 = exemple();
    u1.operations = [];
    expect(knownUntil(u1, CC, LECTURE)).toBeUndefined();
    expect(compte(u1, '2026-03-15').end).toBe(euros(100));
    expect(compte(u1, '2026-03-15').awaited).toBeUndefined();
    const futur = exemple(op('futur', '2026-03-20', -100));
    expect(knownUntil(futur, CC, '2026-03-04')).toBe('2026-03-04');
    expect(statut(futur, '2026-03-04')).toBe('attendue');
    expect(statut(futur, '2026-03-05')).toBe('attendue');
    expect(statut(futur, '2026-03-06')).toBe('nonRecue');
  });

  it('[niveau 2] points 6 et 9 : la date et le nombre du compte, et sur l’occurrence en retard', () => {
    const l = exemple();
    expect(compte(l, '2026-03-15')).toMatchObject({ knownUntil: '2026-02-28', awaited: 1 });
    expect(compte(l, '2026-04-15').awaited).toBe(1);
    expect(compte(l, '2026-03-15', '2026-03-05').awaited).toBe(0);
    expect(flowOccurrences(l, l.plannedFlows[0]!, '2026-03-01', '2026-04-30', LECTURE).map((o) => o.knownUntil)).toEqual(['2026-02-28', undefined]);
  });

  it('[niveau 3] point 8 : l’historique en retard dit que les opérations prévues restent attendues', () => {
    const [a] = readAlerts(exemple(), { today: '2026-05-10' }, ['staleHistory']);
    expect(a!.message).toContain('les opérations prévues depuis restent attendues');
    expect(a!.message).not.toContain('rien passé');
  });

  it('[niveau 1] point 9 (I12) : les lectures situation et plan rendent la date et le nombre, et alertes suit la règle', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'attendu-600-'));
    try {
      const fichier = join(dossier, 'exemple.sqlite');
      const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
      const l = exemple();
      for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
      for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
      writeFileSync(fichier, store.export());
      store.close();
      const lire = async (nom: string, ...args: string[]) => {
        let sortie = '';
        await executer([nom, fichier, '--date', LECTURE, ...args], { cwd: dossier, sortie: (x) => (sortie += x + '\n'), erreur: (x) => { throw new Error(x); } });
        return JSON.parse(sortie) as Record<string, any>;
      };
      expect(JSON.stringify(await lire('alertes'))).not.toContain('missingFlow');
      for (const lecture of [await lire('situation'), await lire('plan', '--periode', '2026-04-15')])
        expect(lecture.forecast.accounts[0]).toMatchObject({ knownUntil: '2026-02-28', awaited: 1 });
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });

  it('[niveau 2] point 5 : un ordre permanent — Bilan, Flux prévus, solde prévu et attendus disent la même chose', () => {
    const lus = (l: Ledger) => {
      const mars = periode('2026-03-15');
      const ordre = l.plannedFlows[0]!;
      return {
        bilan: readSituation(l, mars, LECTURE).plan.transfers.flatMap((v) => v.occurrences ?? []).map((o) => [o.date, o.status, o.knownUntil]),
        plan: computePlan(l, LECTURE, LECTURE).transfers.flatMap((v) => v.occurrences ?? []).map((o) => o.status),
        flux: recentOrderOccurrences(l, ordre, CC, LECTURE).map((o) => o.status),
        attendus: missingFlows(l, '2026-02-01', LECTURE).map((m) => m.expectedDate),
        prevu: compte(l, '2026-03-15').movements.filter((m) => m.flowId === ordre.id).length,
      };
    };
    expect(lus(ordrePermanent())).toEqual({ bilan: [['2026-03-02', 'attendue', '2026-02-28']], plan: ['attendue'], flux: ['attendue'], attendus: [], prevu: 1 });
    expect(lus(ordrePermanent(op('mars', '2026-03-06', -euros(10))))).toEqual({ bilan: [['2026-03-02', 'nonRecue', undefined]], plan: ['nonRecue'], flux: ['nonRecue'], attendus: ['2026-03-02'], prevu: 0 });
  });

  it('[niveau 2] point 6 : un virement compte sur ses deux comptes suivis ; un flux d’un compte sans import n’attend aucun relevé', () => {
    const releveLivret = op('livret', '2026-02-27', 100, { accountId: 'acc-livret' });
    const nombres = (l: Ledger) => computeForecast(l, periode('2026-03-15'), LECTURE).accounts.map((a) => [a.id, a.knownUntil, a.awaited]);
    expect(nombres(ordrePermanent(releveLivret))).toEqual([[CC, '2026-02-28', 1], ['acc-livret', '2026-02-27', 1]]);
    // Le compte d'où part le virement n'a aucune opération importée : importer le Livret ne lèverait rien.
    const sansSuivi = ordrePermanent(releveLivret);
    sansSuivi.operations = [releveLivret];
    expect(nombres(sansSuivi)).toEqual([[CC, undefined, undefined], ['acc-livret', '2026-02-27', 0]]);
  });
});
