/** Tests du codeur de #655 : la ligne de commande ne pose pas de date qu'on ne lui a pas donnée (point 4). */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const DATE = '2026-12-22';

async function lancer(cwd: string, ...args: string[]) {
  let sortie = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (sortie += t + '\n') });
  expect(code, sortie).toBe(0);
  return sortie;
}

async function projet(): Promise<string> {
  const dossier = mkdtempSync(join(tmpdir(), 't655-'));
  const SQL = await initSqlJs();
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai' });
  writeFileSync(join(dossier, 'f.sqlite'), store.export());
  return dossier;
}

const flux = async (d: string) => {
  const lu = JSON.parse(await lancer(d, 'flux-prevus', 'f.sqlite', '--date', DATE));
  return { help: lu.proposals.help, flows: lu.groups.flatMap((g: { flows: Array<Record<string, unknown>> }) => g.flows) };
};

describe('[niveau 4] #655 · 4 — la ligne de commande', () => {
  it('« help.advanced » rend les deux dates vides ; « ajouter-flux » n’en pose que si on les donne', async () => {
    const d = await projet();
    const { help } = await flux(d);
    for (const g of ['income', 'fixedCharge']) expect([help[g].advanced.activeFrom, help[g].advanced.activeTo]).toEqual(['', '']);
    const ajout = async (nom: string, ...plus: string[]) => {
      const args = ['ajouter-flux', 'f.sqlite', '--date', DATE, '--genre', 'fixedCharge', '--nom', nom, '--montant', '8000', ...plus];
      await lancer(d, ...args, '--valider', JSON.parse(await lancer(d, ...args)).proposal);
    };
    await ajout('Sans');
    await ajout('Aucune', '--debut', 'aucune', '--fin', 'aucune');
    await ajout('Posee', '--fin', '2027-06-30');
    const par = Object.fromEntries((await flux(d)).flows.map((f: Record<string, unknown>) => [f['name'], [f['activeFrom'] ?? null, f['activeTo'] ?? null]]));
    expect(par).toEqual({ Sans: [null, null], Aucune: [null, null], Posee: [null, '2027-06-30'] });
  });
});
