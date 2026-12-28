// @vitest-environment jsdom
// Harnais d'audit de #673, hors registre : niveau 2. Tests du codeur retenus ; niveaux 0 et 1, au registre :
// `contrat-du-relais-673-harnais.test.ts`, et `apps/hebergement/contrat-relais-673-harnais.test.mjs`.
/** Ce que l'écran Synchronisation dit des points 8 à 10, 12, 13 et 15 (#673), sans navigateur. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBundle, importBundle, LedgerStore, relayRoomAt, sealMessage, setRelayAddress } from '@tirelire/core';
import { app, ouvrirLApplication, passerLeVerrou, rendu, t } from './ecran';
import { relaySync } from '@tirelire/core';
import { RelaisEnMemoire } from './relaisEnMemoire';
import { commencer, faireEntrer } from './salonDEssai';

const UN = 'https://relais.exemple.invalid/un';
let relais: RelaisEnMemoire;
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
afterEach(() => vi.unstubAllGlobals());
const DEUX = 'https://autre.exemple.invalid';
const JOUR = 24 * 60 * 60 * 1000;
const sync = (s: LedgerStore, url = UN) => relaySync(s, { url });

const page = () => t(document.body);
async function synchroniser() {
  [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Synchroniser maintenant')!.click();
  await rendu();
  // Une ligne modifiée des deux côtés se montre avant que rien ne s'écrive (#224) : l'échange attend « Continuer ».
  await vi.waitFor(() => expect(app.aLire || !page().includes('Échange…')).toBeTruthy());
  if (app.aLire) {
    [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Continuer')!.click();
    await rendu();
  }
  await vi.waitFor(() => expect(page()).not.toContain('Échange…'));
  await rendu();
}

describe('[niveau 2] #673 · l’écran Synchronisation', () => {
  it('dit les dépôts passés, la mise à jour à faire, le mauvais serveur ; et ce que la lecture a rendu, même si le dépôt échoue', async () => {
    await ouvrirLApplication();
    const a = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'aaaaaaaaaaaa' });
    a.upsert('categories', { id: 'un', name: 'un', nature: 'expense' });
    setRelayAddress(a, UN);
    commencer(a, 'Ordinateur');
    await faireEntrer(a, app.store);
    app.reload();
    app.go('sync');
    await rendu();
    await sync(a);
    await synchroniser();
    await sync(a);
    await synchroniser();
    const url = relayRoomAt(a, UN).url;
    expect(page()).not.toContain('Il manque des données');

    relais.ranger(url, 'x', { n: 1 });
    await synchroniser();
    expect(page()).toContain('Un dépôt du relais est illisible et a été passé : rien n’en a été écrit.');
    expect(page()).toContain('Il manque des données à cet appareil. Synchronisez un autre appareil, puis de nouveau celui-ci.');
    await sync(a);
    await synchroniser();
    expect(page()).not.toMatch(/illisible|Il manque des données/);

    // Modifiée des deux côtés, et le dépôt échoue : le conflit et le nombre se montrent.
    a.upsert('categories', { id: 'un', name: 'vu par A', nature: 'expense' });
    await sync(a);
    vi.setSystemTime(Date.now() + 60_000); // l'horloge des tests ne tourne pas : la version d'ici est la plus récente
    app.upsert('categories', { id: 'un', name: 'vu ici', nature: 'expense' });
    relais.accepte = 0;
    await synchroniser();
    expect(page()).toMatch(/Relais : 1 paquets reçus, 0 lignes mises à jour, 1 modifiées des deux côtés \(ci-dessus\)\. Relais : 500\./);
    expect(app.conflicts).toHaveLength(1);
    relais.accepte = Infinity;

    relais.ranger(url, 'futur', await sealMessage(a, { ...exportBundle(a), version: 99, min: 99 }));
    await synchroniser();
    expect(page()).toContain('mettez à jour Tirelire sur cet appareil');

    vi.stubGlobal('fetch', async () => new Response('<!doctype html>'));
    await synchroniser();
    expect(page()).toContain('ne répond pas comme un relais Tirelire à jour');
  });

  for (const moyen of ['en direct', 'par un autre relais'] as const)
    it(`8 à 10. une demande satisfaite ${moyen}, puis effacée : ce qui manque ensuite se demande sans parler des 90 jours, qui se comptent de là`, async () => {
      await ouvrirLApplication();
      const a = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'aaaaaaaaaaaa' });
      const ecrire = (id: string) => a.upsert('categories', { id, name: id, nature: 'expense' });
      ecrire('un');
      setRelayAddress(a, UN);
      commencer(a, 'Ordinateur');
      await faireEntrer(a, app.store);
      app.reload();
      app.go('sync');
      await rendu();
      await synchroniser();
      const manque = () => [page().includes('Il manque des données à cet appareil.'), page().includes('Aucun autre appareil n’a répondu depuis 90 jours')];
      expect(manque()).toEqual([true, false]);

      if (moyen === 'en direct') importBundle(app.store, exportBundle(a, {}));
      else for (const s of [a, app.store, a, app.store]) await sync(s, DEUX);
      setRelayAddress(app.store, UN); // l'écran synchronise le relais retenu (#31)
      app.reload();
      await rendu();
      expect(manque()).toEqual([false, false]);

      ecrire('neuve');
      await sync(a);
      const retour = Date.now() + 100 * JOUR;
      vi.setSystemTime(retour);
      // Cent jours sans geste : l'application s'est verrouillée (#906), et s'ouvre de nouveau là où l'on en était.
      window.dispatchEvent(new Event('focus'));
      await passerLeVerrou();
      await synchroniser();
      expect(manque()).toEqual([true, false]);
      for (const [jours, dit] of [[89, false], [91, true]] as const) {
        vi.setSystemTime(retour + jours * JOUR);
        app.reload();
        await rendu();
        expect(manque(), `${jours} jours`).toEqual([true, dit]);
      }
    });
});
