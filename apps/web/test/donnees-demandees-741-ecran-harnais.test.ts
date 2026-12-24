// @vitest-environment jsdom
// Harnais d'audit de #741, hors registre : l'écran et le client du relais (tests du codeur retenus). Au registre (I8),
// niveaux 0 et 1 : `packages/core/test/demande-et-lignes-741-harnais.test.ts`.
/** #741 : l'écran Synchronisation dit qu'une demande attend, par le vrai client du relais, sans navigateur (points 7, 8, 10 et 15). */
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setRelayAddress } from '@tirelire/core';
import { app, ouvrirLApplication, rendu, t } from './ecran';
import { relaySync } from '../src/lib/relay';
import { relie, relier } from './jeuDEssai';

const RELAIS = { url: 'https://relais.exemple.invalid' };
const MANQUE = 'Il manque des données à cet appareil. Synchronisez un autre appareil, puis de nouveau celui-ci.';
const page = () => t(document.body);

let depots: Array<{ id: number; site: string; iv: string; blob: string }> = [];
/** Un relais en mémoire, à la place du réseau. `accepte` : combien de dépôts il prend encore. */
function relaisEnMemoire(accepte = { encore: Infinity }) {
  depots = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      if (accepte.encore-- <= 0) return new Response('{}', { status: 500 });
      return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
    }
    const q = new URL(url).searchParams;
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== q.get('site') && d.id > Number(q.get('after'))) }));
  });
  return accepte;
}
afterEach(() => {
  vi.unstubAllGlobals();
});

async function synchroniser() {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Synchroniser maintenant')!;
  b.click();
  await rendu();
  await vi.waitFor(() => expect(page()).not.toContain('Échange…'));
  await rendu();
}

describe('[niveau 2] #741 · l’écran et le client du relais', () => {
  it('« Il manque des données » tant que la demande attend, sans erreur ; la réponse le retire ; le fichier réimporté le redit après sa synchronisation', async () => {
    relaisEnMemoire();
    await ouvrirLApplication();
    relier(app.store);
    app.reload();
    setRelayAddress(app.store, RELAIS.url);
    app.go('sync');
    await rendu();
    expect(page()).not.toContain(MANQUE);
    await synchroniser();
    expect(page()).toContain(MANQUE);
    expect(page()).toMatch(/Relais : \d+ lignes déposées, 0 paquets reçus/);
    expect(app.synchronisation?.moyen).toBe('relais');

    const autre = await relie({ sqlJs: await initSqlJs() });
    autre.setSetting('periodStartDay', 5);
    await relaySync(autre, RELAIS);
    await synchroniser();
    expect(page()).not.toContain(MANQUE);
    expect(app.store.readSettings().periodStartDay).toBe(5);

    const site = app.store.siteId;
    await app.importFile(await app.exportBytes());
    expect(app.store.siteId).not.toBe(site);
    app.go('sync');
    await rendu();
    await synchroniser();
    expect(page()).toContain(MANQUE);
    await relaySync(autre, RELAIS);
    await synchroniser();
    expect(page()).not.toContain(MANQUE);
    // Au calme, plus rien ne se dépose.
    for (let i = 0; i < 2; i++) for (const s of [app.store, autre]) await relaySync(s, RELAIS);
    const avant = depots.length;
    for (const s of [app.store, autre]) await relaySync(s, RELAIS);
    expect(depots.length).toBe(avant);
  });

  it('le relais refuse un dépôt en cours de route : la synchronisation suivante dépose ce qui restait', async () => {
    const accepte = relaisEnMemoire();
    const [a, b] = [await relie({ sqlJs: await initSqlJs() }), await relie({ sqlJs: await initSqlJs() })];
    a.setSetting('periodStartDay', 5);
    await relaySync(a, RELAIS);
    b.setSetting('orderRounding', 500);
    accepte.encore = 1; // les changements de B passent, pas sa demande
    await expect(relaySync(b, RELAIS)).rejects.toThrow('Relais : 500');
    expect(depots.length).toBe(3);
    accepte.encore = Infinity;
    const r = await relaySync(b, RELAIS);
    expect([r.pushed, r.pulledBundles, depots.length]).toEqual([0, 0, 4]); // sa demande ; ses changements répondaient déjà à celle d'A
    await relaySync(a, RELAIS);
    expect(a.readSettings().orderRounding).toBe(500);
  });
});
