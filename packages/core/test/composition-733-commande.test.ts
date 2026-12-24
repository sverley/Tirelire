/** #733 (codeur) : par la ligne de commande, partir d'un patron fourni avec une composition, et les blocs sans rien à dire. Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, type ReportTemplate } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { foyer, JOUR } from './rapport-628-foyer.js';

type Doc = Record<string, any>;
let dossier: string;
async function jouer(...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, erreur, json: () => JSON.parse(sortie) as Doc };
}
/** Propose, puis valide ; rend la proposition. */
async function ecrire(...args: string[]): Promise<Doc> {
  const avant = readFileSync(join(dossier, 'foyer.sqlite'));
  const p = await jouer(...args);
  expect(p.code, p.erreur).toBe(0);
  expect(readFileSync(join(dossier, 'foyer.sqlite')).equals(avant)).toBe(true);
  const v = await jouer(...args, '--valider', p.json()['proposal']);
  expect(v.code, v.erreur).toBe(0);
  return p.json();
}
const patrons = async () => (await jouer('patrons-rapport', 'foyer.sqlite')).json()['patterns'] as Doc[];
const rapport = (id: string) => jouer('rapport', 'foyer.sqlite', '--date', JOUR, '--patron', id);
const composition = (c: unknown) => writeFileSync(join(dossier, 'c.json'), JSON.stringify(c));

async function poser(...reportTemplates: ReportTemplate[]) {
  dossier = mkdtempSync(join(tmpdir(), 'patrons-733-'));
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
  const l = { ...foyer(), reportTemplates };
  for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
  writeFileSync(join(dossier, 'foyer.sqlite'), store.export());
  store.close();
}
beforeEach(() => poser());

describe('[niveau 4] #733 · ligne de commande', () => {
  it('--depuis avec --composition : lié si la composition est la sienne, personnel sinon', async () => {
    const general = (await patrons()).find((p) => p['id'] === 'general')!;
    composition(general['composition']);
    expect((await ecrire('creer-patron-rapport', 'foyer.sqlite', '--depuis', 'general', '--composition', 'c.json', '--nom', 'Même'))['pattern']).toMatchObject({ kind: 'linked', follows: 'general' });
    composition({ ...general['composition'], blocks: [...general['composition'].blocks].reverse() });
    expect((await ecrire('creer-patron-rapport', 'foyer.sqlite', '--depuis', 'general', '--composition', 'c.json', '--nom', 'Autre'))['pattern'].kind).toBe('personal');
  });
  it('rapport nomme les blocs sans rien à dire : ceux du patron qui ne sont pas rendus', async () => {
    const r = (await rapport('general')).json();
    const rendus = new Set(r['blocks'].map((b: Doc) => b['block']));
    expect(r['silent']).toEqual(r['pattern'].blocks.filter((b: Doc) => !rendus.has(b['block'])).map((b: Doc) => ({ block: b['block'] })));
  });
});
