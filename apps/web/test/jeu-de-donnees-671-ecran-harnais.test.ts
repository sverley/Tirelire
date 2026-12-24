// @vitest-environment jsdom
// Harnais d'audit de #671, à l'écran et par le relais : niveau 2, hors registre, sans navigateur. Les niveaux 0
// et 1 sont dans jeu-de-donnees-671-harnais.test.ts, le cœur dans packages/core/test/jeu-de-donnees-671-coeur-harnais.test.ts.
/** L'identité du jeu de données à l'écran et par le relais (#671) : tests du codeur retenus. */
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LedgerStore, makeBundleFile } from '@tirelire/core';
import { app, ouvrirLApplication, rendu, rouvrirLApplication, t } from './ecran';
import { relaySync } from '../src/lib/relay';
import { dansSonJeu, rejoint } from './jeuDEssai';

const RELAIS = { url: 'https://relais.exemple.invalid' };
let depots: Array<{ id: number; site: string; iv: string; blob: string }> = [];
/** Un relais en mémoire, à la place du réseau. */
function relaisEnMemoire(): void {
  depots = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
    const q = new URL(url).searchParams;
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== q.get('site') && d.id > Number(q.get('after'))) }));
  });
}
afterEach(() => void vi.unstubAllGlobals());

const neuf = async (siteId: string) => LedgerStore.create({ sqlJs: await initSqlJs(), siteId });
const garni = async (siteId: string) => {
  const s = await neuf(siteId);
  s.upsert('categories', { id: `cat-${siteId}`, name: siteId, nature: 'expense' });
  return s;
};
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const tout = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), instance: s.instanceState() });
const page = () => t(document.body);
const bouton = (libelle: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === libelle);
const champDuNom = () => document.querySelector<HTMLInputElement>('input[placeholder="Téléphone"]')!;

describe('[niveau 2] #671 · 5 à 10. par le relais', () => {
  it('un dépôt abîmé après un bon ne laisse rien du premier, ni son jeu', async () => {
    relaisEnMemoire();
    const a = dansSonJeu(await garni('a'));
    const v = rejoint(a, await neuf('v'));
    await relaySync(a, RELAIS);
    a.upsert('categories', { id: 'plus', name: 'Plus', nature: 'expense' });
    const vraies = a.rowsNewerThan.bind(a);
    a.rowsNewerThan = (k) => vraies(k).map((r) => ({ ...r, t: 'inconnue' }));
    await relaySync(a, RELAIS);
    const avant = tout(v);
    await expect(relaySync(v, RELAIS)).rejects.toThrow(/illisible/);
    expect(tout(v)).toEqual(avant);
  });

  it('l’application qui restaure un autre jeu, charge l’exemple ou efface tout : son premier dépôt porte tout le nouveau jeu', async () => {
    relaisEnMemoire();
    await ouvrirLApplication();
    app.setSetting('periodStartDay', 5);
    const vus = [app.store.datasetId];
    await relaySync(dansSonJeu(app.store), RELAIS);
    const autre = await garni('autre');
    const gestes: Array<[string, () => Promise<unknown>]> = [
      ['restaurer', () => app.importFile(autre.export())],
      ['exemple', () => app.loadExample()],
      ['effacer', async () => { await app.eraseAll(); app.setSetting('periodStartDay', 7); }],
    ];
    for (const [nom, geste] of gestes) {
      await geste();
      vus.push(app.store.datasetId);
      relaisEnMemoire();
      expect(app.aLaCle, `${nom} : la clé du jeu d’avant est oubliée`).toBe(false);
      await relaySync(dansSonJeu(app.store), RELAIS);
      const v = rejoint(app.store, await neuf('v'));
      await relaySync(v, RELAIS);
      expect([v.datasetId, lignes(v)], nom).toEqual([app.store.datasetId, lignes(app.store)]);
    }
    expect(new Set(vus).size).toBe(4);
    expect(vus[1]).toBe(autre.datasetId);
    // Restaurer une copie du même jeu garde son identité.
    const copie = await app.exportBytes();
    await app.importFile(copie);
    expect(app.store.datasetId).toBe(vus[3]);
    await rouvrirLApplication();
    expect(app.store.datasetId).toBe(vus[3]);
  });
});

describe('[niveau 2] #671 · 6, 7, 12 et 13. à l’écran', () => {
  async function importer(texte: string): Promise<void> {
    app.go('settings');
    await rendu();
    const champ = document.querySelector<HTMLInputElement>('input[type=file][accept^=".json"]')!;
    Object.defineProperty(champ, 'files', { configurable: true, value: [{ text: async () => texte }] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(page()).toMatch(/lignes mises à jour|Import impossible/));
    await rendu();
  }

  it('l’application qui vient de s’ouvrir est vierge et, reliée, reçoit un jeu ; ensuite elle refuse un autre paquet, sans dater de synchronisation', async () => {
    await ouvrirLApplication();
    expect(app.store.isBlank()).toBe(true);
    const [a, b] = [dansSonJeu(await garni('a')), dansSonJeu(await garni('b'))];
    rejoint(a, app.store);
    app.reload();
    await importer((await makeBundleFile(a, undefined, 'Ordinateur')).text);
    expect(app.store.datasetId).toBe(a.datasetId);
    app.store.setLocal('derniere_synchronisation', undefined);
    const avant = tout(app.store);
    app.switchTab('plan');
    await rendu();
    app.go('settings');
    await rendu();
    expect(page()).toContain('Depuis le dernier échange avec Ordinateur');
    await importer((await makeBundleFile(b)).text);
    expect(page()).toMatch(/Import impossible : Ce sont deux jeux de données différents/);
    expect(tout(app.store)).toEqual(avant);
  });

  it('le nom de l’appareil est le même dans Synchronisation et Réglages, hors du fichier, et reste après effacement ; ni « Utilisé par » ni « Appareils du foyer »', async () => {
    await ouvrirLApplication();
    const avant = Buffer.from(app.store.export()).toString('base64');
    app.go('sync');
    await rendu();
    expect(page()).not.toMatch(/Utilisé par|Appareils du foyer/);
    champDuNom().value = 'Portable';
    champDuNom().dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    bouton('Enregistrer')[0]!.click();
    await rendu();
    expect(page()).toContain('Nom de l’appareil enregistré.');
    expect(Buffer.from(app.store.export()).toString('base64')).toBe(avant);
    await app.eraseAll();
    await rouvrirLApplication();
    for (const vue of ['settings', 'sync'] as const) {
      app.go(vue);
      await rendu();
      expect(champDuNom().value, vue).toBe('Portable');
    }
  });
});
