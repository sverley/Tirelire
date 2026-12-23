/**
 * Harnais d'audit de #705 — quand le Bilan montre ses groupes plutôt que son accueil (cœur, points 1 à 4),
 * et `situation` qui le dit (point 6, I12). Les tests sont ceux du codeur, retenus et complétés. Exemple inventé (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, readBilanOpening, defaultMainAccount, emptyLedger, euros, readToAdjust, type Ledger, type PlannedFlow } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const PREMIER = '2027-01-01';
const LECTURE = '2027-01-03';

const flux = (id: string, amount: number, accountId: string, jour = PREMIER): PlannedFlow => ({
  id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId, periodicity: { interval: 1, unit: 'month', anchorDate: jour }, dateWindowDays: 3,
});
function cas({ solde = 700, salaire = true, loyer = false, joint = true, kind = 'courant' as 'courant' | 'epargne' } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: PREMIER });
  if (joint) l.accounts.push({ id: 'joint', name: 'Joint', kind, openingBalance: euros(solde), openingDate: PREMIER });
  if (salaire) l.plannedFlows.push(flux('Salaire', 3000, defaultMainAccount().id));
  if (loyer) l.plannedFlows.push(flux('Loyer', -900, 'joint', '2027-01-05'));
  return l;
}

describe('[niveau 2] #705 · les groupes ou l’accueil', () => {
  it('2 · l’exemple : les groupes et un point, que « Joint » soit courant ou d’épargne', () => {
    for (const kind of ['courant', 'epargne'] as const) {
      const l = cas({ kind });
      expect(readBilanOpening(l, LECTURE).showsGroups).toBe(true);
      expect(readToAdjust(l, LECTURE).count).toBe(1);
    }
  });
  it('1, 3 · un flux prévu suffit ; un point à ajuster aussi', () => {
    const loyer = cas({ solde: 0, loyer: true });
    expect([readBilanOpening(loyer, LECTURE).showsGroups, readToAdjust(loyer, LECTURE).count]).toEqual([true, 2]);
    const manque = cas({ solde: -50, salaire: false });
    expect([readBilanOpening(manque, LECTURE).showsGroups, readToAdjust(manque, LECTURE).count, readBilanOpening(manque, LECTURE).budgetStarted]).toEqual([true, 1, false]);
    const salaire = cas({ joint: false });
    expect([readBilanOpening(salaire, LECTURE).showsGroups, readToAdjust(salaire, LECTURE).count]).toEqual([true, 0]);
  });
  it('1, 4 · l’accueil sur une base vide, des soldes positifs ou inconnus, ou des flux supprimés', () => {
    expect(readBilanOpening(emptyLedger(), LECTURE).showsGroups).toBe(false);
    expect(readBilanOpening(cas({ salaire: false }), LECTURE).showsGroups).toBe(false); // des soldes positifs seuls
    const inconnu = cas({ salaire: false });
    delete inconnu.accounts[1]!.openingBalance;
    expect(readBilanOpening(inconnu, LECTURE).showsGroups).toBe(false);
    const supprime = cas({ joint: false });
    supprime.plannedFlows[0]!.deletedAt = PREMIER;
    expect(readBilanOpening(supprime, LECTURE).showsGroups).toBe(false);
  });
  it('1 · un flux prévu de chacun des quatre genres, ou une opération seule, suffit ; une opération supprimée ne compte pas', () => {
    for (const kind of ['income', 'fixedCharge', 'dueDate', 'transfer'] as const) {
      const l = cas({ salaire: false, joint: false });
      // Daté après la fenêtre du Bilan : aucun point à ajuster, seul le flux décide.
      l.plannedFlows.push({ ...flux(kind, kind === 'income' ? 10 : -10, defaultMainAccount().id, '2028-06-01'), kind });
      expect([kind, readBilanOpening(l, LECTURE).showsGroups, readToAdjust(l, LECTURE).count]).toEqual([kind, true, 0]);
    }
    const l = cas({ salaire: false });
    l.operations.push({ id: 'op', accountId: defaultMainAccount().id, origin: 'manual', date: PREMIER, label: 'PAIN', normalizedLabel: 'PAIN', amount: -300, state: 'locked' });
    expect(readBilanOpening(l, LECTURE).showsGroups).toBe(true);
    l.operations[0]!.deletedAt = PREMIER;
    expect(readBilanOpening(l, LECTURE).showsGroups).toBe(false);
  });
  it('6 · situation dit « showsGroups » ; « hasBudget » garde son sens', async () => {
    const manque = cas({ solde: -50, salaire: false });
    for (const [l, attendu] of [[cas(), true], [manque, true], [cas({ salaire: false }), false], [emptyLedger(), false]] as const) {
      const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur' });
      for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
      for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
      const dossier = mkdtempSync(join(tmpdir(), 'tirelire-705-'));
      writeFileSync(join(dossier, 'b.sqlite'), store.export());
      store.close();
      let sortie = '';
      const code = await executer(['situation', 'b.sqlite', '--date', LECTURE], { cwd: dossier, sortie: (t) => (sortie += t + '\n'), erreur: () => {} });
      expect(code).toBe(0);
      expect(JSON.parse(sortie)).toMatchObject({ showsGroups: attendu, hasBudget: false });
    }
  });
});
