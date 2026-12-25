// @vitest-environment jsdom
/**
 * #224, point 15 — cesser de se servir du relais arrête aussi l'échange qui n'en a pas encore lu la réponse, et celui
 * d'un premier relais, dont l'adresse n'est pas encore enregistrée. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { createInvitation, joinWithInvitation, readInvitation, setRelayAddress } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, pause, rendu, t, tous } from './ecran';
import { ecrire, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';

const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom);
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}

async function enConflit() {
  await ouvrirLApplication();
  const a = await neuf('aaaaaaaaaaaa');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  joinWithInvitation(app.store, readInvitation(createInvitation(a)));
  setRelayAddress(app.store, RELAIS.url);
  for (const s of [a, app.store, a, app.store]) await sync(s);
  ecrire(a, 'un', 'vu par A');
  vi.setSystemTime(Date.now() + 60_000);
  ecrire(app.store, 'un', 'vu ici');
  await sync(a);
  app.reload();
  app.go('sync');
  await rendu();
}
async function quitterEtRevenir() {
  app.switchTab('plan');
  await rendu();
  app.go('sync');
  await rendu();
}

describe('[niveau 4] #224 · arrêter le relais', () => {
  it('15. avant que le relais ait répondu : l’échange s’arrête, rien ne se montre ni ne part, le relais ne revient pas', async () => {
    await enConflit();
    const [avant, depots] = [lignes(app.store), relais.depots.length];
    const repondre = globalThis.fetch;
    let lacher!: () => void;
    const porte = new Promise<void>((ok) => (lacher = ok));
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      await porte;
      args[1]?.signal?.throwIfAborted();
      return repondre(...args);
    });
    await presser('Synchroniser maintenant');
    await quitterEtRevenir();
    await presser('Arrêter le relais');
    lacher();
    for (let i = 0; i < 20; i++) await pause();
    expect([app.aLire, app.relais, app.sansRelais, relais.depots.length]).toEqual([undefined, undefined, true, depots]);
    expect(lignes(app.store)).toEqual(avant);
    expect(t(document.body)).not.toMatch(/abort/i);
  });

  it('15. au premier relais, pas encore enregistré : le refuser arrête l’échange qui attend', async () => {
    await enConflit();
    app.refuserLeRelais();
    await rendu();
    const [avant, depots] = [lignes(app.store), relais.depots.length];
    await presser('Activer un relais');
    const champ = document.querySelector<HTMLInputElement>('input[type=url], input[inputmode=url]');
    if (champ) {
      champ.value = RELAIS.url;
      champ.dispatchEvent(new Event('input', { bubbles: true }));
      await rendu();
    }
    await presser('Activer ce relais');
    await attendre(() => !!app.aLire, 'le conflit à voir');
    await quitterEtRevenir();
    app.refuserLeRelais(); // « Relier sans relais »
    for (let i = 0; i < 20; i++) await pause();
    expect([app.aLire, app.relais, app.sansRelais, relais.depots.length]).toEqual([undefined, undefined, true, depots]);
    expect(lignes(app.store)).toEqual(avant);
  });
});
