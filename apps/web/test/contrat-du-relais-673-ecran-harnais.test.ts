// @vitest-environment jsdom
// Harnais d'audit de #673, hors registre : niveau 2. Test du codeur retenu ; niveaux 0 et 1, au registre :
// `contrat-du-relais-673-harnais.test.ts`, et `apps/hebergement/contrat-relais-673-harnais.test.mjs`.
/** Ce que l'écran Synchronisation dit des points 12, 13 et 15 (#673), sans navigateur. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvitation, exportBundle, LedgerStore, relayRoomAt, sealMessage, setRelayAddress } from '@tirelire/core';
import { app, ouvrirLApplication, rendu, t } from './ecran';
import { relaySync } from '../src/lib/relay';
import { RelaisEnMemoire } from './relaisEnMemoire';

const UN = 'https://relais.exemple.invalid/un';
let relais: RelaisEnMemoire;
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
afterEach(() => vi.unstubAllGlobals());
const sync = (s: LedgerStore) => relaySync(s, { url: UN });

const page = () => t(document.body);
async function synchroniser() {
  [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Synchroniser maintenant')!.click();
  await rendu();
  await vi.waitFor(() => expect(page()).not.toContain('Échange…'));
  await rendu();
}

describe('[niveau 2] #673 · l’écran Synchronisation', () => {
  it('dit les dépôts passés, la mise à jour à faire, le mauvais serveur ; et ce que la lecture a rendu, même si le dépôt échoue', async () => {
    await ouvrirLApplication();
    const a = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'aaaaaaaaaaaa' });
    a.upsert('categories', { id: 'un', name: 'un', nature: 'expense' });
    setRelayAddress(a, UN);
    app.invitationRecue = createInvitation(a);
    app.rejoindre();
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
});
