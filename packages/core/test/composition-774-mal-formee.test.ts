import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LedgerStore } from '../src/index.js';

let dossier: string;

async function jouer(...argv: string[]) {
  let erreur = '';
  const code = await executer(argv, { cwd: dossier, sortie: () => {}, erreur: (t) => (erreur += t) });
  return { code, erreur };
}

beforeEach(async () => {
  dossier = mkdtempSync(join(tmpdir(), 'patrons-774-'));
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
  writeFileSync(join(dossier, 'foyer.sqlite'), store.export());
  store.close();
});

describe('[niveau 4] #774 · --depuis avec une composition mal formée', () => {
  const malFormees: unknown[] = [null, 3, [], {}, { description: 3, blocks: [] }, { description: null, blocks: [] }, { blocks: null }, { blocks: [null] }, { blocks: [{ block: 'inconnu' }] }, { blocks: [], autre: 1 }];
  it.each(malFormees)('%j : même code et même message que --composition seule, rien ne s’écrit', async (c) => {
    writeFileSync(join(dossier, 'c.json'), JSON.stringify(c));
    const avant = readFileSync(join(dossier, 'foyer.sqlite'));
    const seule = await jouer('creer-patron-rapport', 'foyer.sqlite', '--composition', 'c.json', '--nom', 'X');
    const depuis = await jouer('creer-patron-rapport', 'foyer.sqlite', '--depuis', 'general', '--composition', 'c.json', '--nom', 'X');
    expect(seule.code).toBe(1);
    expect(depuis).toEqual(seule);
    expect(readFileSync(join(dossier, 'foyer.sqlite')).equals(avant)).toBe(true);
  });
});
