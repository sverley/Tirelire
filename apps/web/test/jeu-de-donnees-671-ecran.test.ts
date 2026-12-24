// @vitest-environment jsdom
/**
 * L'identité du jeu de données à l'écran et par le relais (#671), sans navigateur : le reste est au cœur
 * (`packages/core/test/jeu-de-donnees-671.test.ts`).
 */
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportBundle, LedgerStore, type StateBundle } from '@tirelire/core';
import { app, ouvrirLApplication, rendu, rouvrirLApplication, t } from './ecran';
import { relaySync } from '../src/lib/relay';

const RELAIS = { url: 'https://relais.exemple.invalid', room: 'salon', passphrase: 'phrase inventée' };
const DEUX_JEUX = /deux jeux de données différents.*Rien n’a été écrit.*Tout effacer.*recommencez.*un autre salon/;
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

describe('[niveau 4] #671 · 5 à 10. par le relais', () => {
  it('une instance vierge rejoint le jeu du salon, converge, puis échange ; l’identité ne paraît pas en clair', async () => {
    relaisEnMemoire();
    const [a, v] = [await garni('a'), await neuf('v')];
    await relaySync(a, RELAIS, 'A');
    expect(JSON.stringify(depots)).not.toContain(a.datasetId);
    expect(depots.map((d) => Object.keys(d).sort())).toEqual([['blob', 'id', 'iv', 'site']]);
    await relaySync(v, RELAIS);
    expect([v.datasetId, lignes(v)]).toEqual([a.datasetId, lignes(a)]);
    v.upsert('categories', { id: 'de-v', name: 'V', nature: 'expense' });
    await relaySync(v, RELAIS);
    await relaySync(a, RELAIS);
    expect(lignes(a)).toEqual(lignes(v));
  });

  it('un autre jeu est refusé sans rien écrire ni déposer ; un salon à deux jeux, une instance vierge le refuse en entier', async () => {
    relaisEnMemoire();
    const [a, b, v] = [await garni('a'), await garni('b'), await neuf('v')];
    await relaySync(a, RELAIS);
    const avant = tout(b);
    await expect(relaySync(b, RELAIS)).rejects.toThrow(DEUX_JEUX);
    expect([tout(b), depots.length]).toEqual([avant, 1]);
    // Un second jeu déposé dans le même salon par une instance qui ne le lit pas.
    const autreSalon = depots;
    relaisEnMemoire();
    await relaySync(b, RELAIS);
    depots.unshift(...autreSalon);
    depots.forEach((d, i) => (d.id = i + 1));
    const vierge = tout(v);
    await expect(relaySync(v, RELAIS)).rejects.toThrow(/dépôts de deux jeux de données différents.*Rien n’a été écrit.*autre salon/);
    expect([tout(v), depots.length]).toEqual([vierge, 2]);
  });

  it('un dépôt abîmé après un bon ne laisse rien du premier, ni son jeu', async () => {
    relaisEnMemoire();
    const [a, v] = [await garni('a'), await neuf('v')];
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
    await relaySync(app.store, RELAIS);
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
      await relaySync(app.store, RELAIS);
      const v = await neuf('v');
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

describe('[niveau 4] #671 · 6, 7, 12 et 13. à l’écran', () => {
  async function importer(b: StateBundle): Promise<void> {
    app.go('settings');
    await rendu();
    const champ = document.querySelector<HTMLInputElement>('input[type=file][accept^=".json"]')!;
    Object.defineProperty(champ, 'files', { configurable: true, value: [{ text: async () => JSON.stringify(b) }] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(page()).toMatch(/lignes mises à jour|Import impossible/));
    await rendu();
  }

  it('l’application qui vient de s’ouvrir est vierge et rejoint un jeu ; ensuite elle refuse un autre paquet, sans dater de synchronisation', async () => {
    await ouvrirLApplication();
    expect(app.store.isBlank()).toBe(true);
    const [a, b] = [await garni('a'), await garni('b')];
    await importer(exportBundle(a, undefined, 'Ordinateur'));
    expect(app.store.datasetId).toBe(a.datasetId);
    app.store.setLocal('derniere_synchronisation', undefined);
    const avant = tout(app.store);
    app.switchTab('plan');
    await rendu();
    app.go('settings');
    await rendu();
    expect(page()).toContain('Depuis le dernier échange avec Ordinateur');
    await importer(exportBundle(b));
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
