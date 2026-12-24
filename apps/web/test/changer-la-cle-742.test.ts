// @vitest-environment jsdom
// Tests du codeur de #742, point 11 : la confirmation ne promet que ce qui part. Données inventées (D84).
import { expect, it, vi } from 'vitest';
import { changeDatasetKey, createInvitation, pendingKeyNotices, readInvitation, relayRoom, setRelayAddress } from '@tirelire/core';
import { announceKeyChange } from '../src/lib/relay';
import { app, ouvrirLApplication, rendu, t } from './ecran';
import { deposes, ecrire, neuf, relais, RELAIS } from './salonDEssai';

const bouton = (nom: string) => [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === nom);
const invitationMontree = () => [...document.querySelectorAll('textarea')].find((x) => x.readOnly)?.value;
async function changer() {
  bouton('Changer la clé')!.click();
  await rendu();
  await vi.waitFor(() => expect(bouton('Changer la clé')!.disabled).toBe(false));
  await rendu();
}

it('[niveau 4] #742 · 11. la clé déjà remplacée ailleurs, la confirmation dit de réinviter, et rien ne part ; ensuite, l’annonce se promet et part', async () => {
  await ouvrirLApplication();
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  app.invitationRecue = createInvitation(a);
  app.rejoindre();
  app.go('sync');
  await rendu();
  changeDatasetKey(a);
  await announceKeyChange(a);
  bouton('Synchroniser maintenant')!.click();
  await vi.waitFor(() => expect(app.cleRemplacee).toBe(true));
  await rendu();
  relais.requetes.length = 0;

  // Depuis #31, l'écran synchronise aussitôt le nouveau salon ; l'ancien, lui, ne reçoit ni ne rend plus rien.
  const ancien = relayRoom(app.store);
  const vers = (salon: string) => relais.requetes.map((r) => `${r.methode} ${r.url.pathname.split('/').at(-1)}`).filter((r) => r.endsWith(salon));
  const demande = vi.spyOn(window, 'confirm').mockReturnValue(true);
  await changer();
  const dit = String(demande.mock.calls[0]![0]);
  expect(dit).toMatch(/n’apprendront pas d’eux-mêmes.*il faut les réinviter/);
  expect(dit).not.toMatch(/message chiffré|Aucun relais/);
  expect([vers(ancien), pendingKeyNotices(app.store)]).toEqual([[], []]);
  expect(t(document.body)).not.toContain('L’ancien relais');
  expect(readInvitation(invitationMontree()!).key).not.toBe(readInvitation(createInvitation(a)).key);

  // La clé qu'elle vient de poser est la sienne : la changer encore s'annonce.
  const salon = relayRoom(app.store);
  await vi.waitFor(() => expect(deposes(salon).length).toBeGreaterThan(0));
  const avant = deposes(salon).length;
  relais.requetes.length = 0;
  await changer();
  expect(String(demande.mock.calls[1]![0])).toMatch(/Un message chiffré le dira aux autres appareils/);
  expect([vers(salon).filter((r) => r.startsWith('POST')), deposes(salon).length]).toEqual([[`POST ${salon}`], avant + 1]);
  demande.mockRestore();
});
