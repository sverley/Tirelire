/** Harnais d'audit de #630 (2/2) — les patrons de rapport de l'utilisateur, par la ligne de commande (points 15 et 16) et face au budget JSON (point 14). Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { ecrireBudgetJson, findReportPattern, importerBudgetJson, LEDGER_KEYS, LedgerStore, readReport, type ReportTemplate } from '../src/index.js';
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
  dossier = mkdtempSync(join(tmpdir(), 'patrons-630-'));
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
  const l = { ...foyer(), reportTemplates };
  for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
  writeFileSync(join(dossier, 'foyer.sqlite'), store.export());
  store.close();
}
beforeEach(() => poser());

describe('[niveau 2] #630 · la ligne de commande (points 15 et 16)', () => {
  it('créer lié, lister, lire le rapport, délier en le disant, dupliquer, supprimer', async () => {
    const cree = await ecrire('creer-patron-rapport', 'foyer.sqlite', '--suit', 'general', '--nom', 'Zoé', '--tirelires', 'courses');
    const { id } = cree['pattern'];
    await ecrire('creer-patron-rapport', 'foyer.sqlite', '--depuis', 'works', '--nom', 'Atelier', '--tirelires', 'voyage');
    const liste = await patrons();
    expect(liste.map((p) => [p['name'], p['kind']])).toEqual([['Atelier', 'personal'], ['Zoé', 'linked'], ['Rapport général', 'provided'], ['Travaux', 'provided'], ['Gestion immobilière', 'provided'], ['Enfants', 'provided']]);
    expect(liste[1]).toMatchObject({ id, follows: 'general', scope: { tirelires: ['courses'] }, scopeNames: { tirelires: ['Courses'] }, requiresScope: false });
    const lie = (await rapport(id)).json();
    expect(lie).toMatchObject({ origin: { kind: 'linked', follows: 'general' }, pattern: { name: 'Zoé' } });

    const c = liste[1]!['composition'];
    composition({ ...c, blocks: [...c.blocks].reverse() });
    const d = await ecrire('modifier-patron-rapport', 'foyer.sqlite', '--patron', id, '--composition', 'c.json');
    expect(d).toMatchObject({ pattern: { id, kind: 'personal' }, unlinked: { follows: 'general', message: expect.stringContaining('ne suivra plus') } });
    expect((await rapport(id)).json()['blocks'].map((b: Doc) => b['block'])).toEqual(lie['blocks'].map((b: Doc) => b['block']).reverse());

    expect((await ecrire('dupliquer-patron-rapport', 'foyer.sqlite', '--patron', id))['pattern'].name).toBe('Zoé (copie)');
    await ecrire('supprimer-patron-rapport', 'foyer.sqlite', '--patron', id);
    expect((await patrons()).slice(0, 2).map((p) => p['name'])).toEqual(['Atelier', 'Zoé (copie)']);
    expect((await rapport(id)).code).toBe(2);
  });
  it('la composition de chaque patron, lue puis redonnée, aboutit', async () => {
    for (const p of await patrons()) {
      composition(p['composition']);
      const r = await ecrire('creer-patron-rapport', 'foyer.sqlite', '--composition', 'c.json', '--nom', `Copie de ${p['name']}`);
      expect(r['pattern'].composition).toEqual(p['composition']);
    }
  });
  it('personnaliser garde les blocs et les valeurs ; --sans-perimetre rend tout le projet', async () => {
    const { id } = (await ecrire('creer-patron-rapport', 'foyer.sqlite', '--suit', 'general', '--tirelires', 'courses'))['pattern'];
    const avant = (await rapport(id)).json();
    expect(await ecrire('personnaliser-patron-rapport', 'foyer.sqlite', '--patron', id)).toMatchObject({ unlinked: { follows: 'general' } });
    expect((await rapport(id)).json()['blocks']).toEqual(avant['blocks']);
    expect((await ecrire('modifier-patron-rapport', 'foyer.sqlite', '--patron', id, '--sans-perimetre'))['pattern'].scope).toBeUndefined();
  });
  it('un identifiant « general » écrit dans un fichier fabriqué ne masque pas le patron fourni', async () => {
    await poser({ id: 'general', name: 'Faux', blocks: [{ block: 'adjustments' }] });
    expect((await rapport('general')).json()).toMatchObject({ origin: { kind: 'provided' }, pattern: { name: 'Rapport général' } });
    expect((await patrons()).filter((p) => p['id'] === 'general').map((p) => p['kind'])).toEqual(['personal', 'provided']);
  });
  it('les refus : un patron fourni, une composition impossible, rien à changer', async () => {
    const r = await jouer('modifier-patron-rapport', 'foyer.sqlite', '--patron', 'works', '--nom', 'X');
    expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(/Créez un patron à partir de lui.*Rien n’a été écrit/)]);
    composition({ blocks: [{ block: 'durationTotals', options: { periods: 0 } }] });
    expect(await jouer('creer-patron-rapport', 'foyer.sqlite', '--composition', 'c.json', '--nom', 'X')).toMatchObject({ code: 1, erreur: expect.stringContaining('periods') });
    expect((await jouer('modifier-patron-rapport', 'foyer.sqlite', '--patron', 'x')).code).toBe(2);
    expect((await jouer('creer-patron-rapport', 'foyer.sqlite', '--suit', 'general', '--depuis', 'general')).code).toBe(2);
  });
});

describe('[niveau 2] #630 · le budget JSON ne touche pas aux patrons (point 14)', () => {
  it('une ligne qu’il retire et qu’un périmètre désigne se retire comme avant ; le rapport la nomme', () => {
    const l = { ...foyer(), reportTemplates: [{ id: 'mien', name: 'Le mien', follows: 'general', scope: { categories: ['maison', 'marche'] } }] };
    const budget = ecrireBudgetJson(l, ['categories']);
    expect(Object.keys(budget)).not.toContain('report_templates');
    budget['categories'] = (budget['categories'] as Array<{ id: string }>).filter((c) => c.id !== 'marche');
    const r = importerBudgetJson(budget, l);
    if (!r.ok) throw new Error(r.message);
    expect(r.application.retraits).toEqual([{ cle: 'categories', id: 'marche' }]);
    expect(r.application.ecritures.map((e) => e.cle)).not.toContain('reportTemplates');
    l.categories.find((c) => c.id === 'marche')!.deletedAt = '2031-05-15T00:00:00.000Z';
    expect(readReport(l, findReportPattern(l, 'mien')!, JOUR).leftAside).toMatchObject([{ kind: 'scopeElement', id: 'marche', reason: 'removed' }]);
  });
});
