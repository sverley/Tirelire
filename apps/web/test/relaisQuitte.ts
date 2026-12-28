/**
 * La mise en scène du harnais de #851 : l'application reliée à un relais A qui se fait attendre à la demande,
 * et les requêtes notées au moment où elles partent. Données inventées (D84).
 */
import { expect, vi } from 'vitest';
import { changeDatasetKey, keyId, pendingCuts, relayRoom, setRelayAddress } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, pause, rendu, t, tous } from './ecran';
import { confirmer } from './groupeDEssai';
import { commencer, ecrire, faireEntrer, neuf, RELAIS, sync } from './salonDEssai';

export const A = new URL(RELAIS.url).origin;
export const B = 'https://autre.exemple.invalid';

export const page = () => t(document.body);
export const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom || b.getAttribute('aria-label') === nom);
export async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
export async function saisir(adresse: string) {
  if (!document.querySelector('input[inputmode="url"]')) await presser('Utiliser une autre adresse');
  const champ = document.querySelector<HTMLInputElement>('input[inputmode="url"]')!;
  champ.value = adresse;
  champ.dispatchEvent(new Event('input', { bubbles: true }));
  await rendu();
}
export async function quitterEtRevenir() {
  app.switchTab('plan');
  await rendu();
  app.go('sync');
  await rendu();
}
export const laisser = async () => {
  for (let i = 0; i < 20; i++) await pause(5);
  await rendu();
};

/** Les requêtes parties, dans l'ordre : « méthode adresse ». */
export let departs: string[] = [];
/** Ce qui fait attendre les requêtes qu'il vise. */
let portes: Array<{ vise: (url: URL, methode: string) => boolean; porte: Promise<boolean>; retenus: number }> = [];
/** Note chaque requête au moment où elle part, puis la retient s'il le faut. */
export function compter() {
  const enMemoire = globalThis.fetch;
  [departs, portes] = [[], []];
  vi.stubGlobal('fetch', async (entree: string, init?: RequestInit) => {
    const [url, methode] = [new URL(entree), init?.method ?? 'GET'];
    departs.push(`${methode} ${url.origin}${url.pathname}`);
    const p = portes.find((x) => x.vise(url, methode));
    if (p) {
      p.retenus++;
      if (!(await p.porte)) throw new TypeError('relais en panne');
      init?.signal?.throwIfAborted();
    }
    return enMemoire(entree, init);
  });
}
/** Retient ce qui part désormais vers les adresses que `vise` désigne ; `lacher(false)` : le relais échoue. */
export function retenir(vise: (url: URL, methode: string) => boolean) {
  let lacher!: (repond: boolean) => void;
  const p = { vise, porte: new Promise<boolean>((ok) => (lacher = ok)), retenus: 0 };
  portes.push(p);
  return { lacher: (repond = true) => lacher(repond), retenus: () => p.retenus };
}
export const vers = (origine: string, depuis: number) => departs.slice(depuis).filter((d) => d.includes(origine));

/** L'application est d'un groupe et, sauf `sansAdresse`, se synchronise par A ; l'écran Synchronisation est ouvert. */
export async function reliee(sansAdresse = false) {
  await ouvrirLApplication();
  commencer(app.store);
  ecrire(app.store, 'un');
  if (!sansAdresse) {
    setRelayAddress(app.store, A);
    await sync(app.store);
    ecrire(app.store, 'deux'); // il reste à déposer
  }
  app.reload();
  app.go('sync');
  await rendu();
  compter();
}
/** Un pair, du même groupe, qui a modifié la même ligne que l'application : le prochain échange montre un conflit. */
export async function enConflit() {
  await reliee();
  const a = await neuf('aaaaaaaaaaaa');
  await faireEntrer(app.store, a);
  for (const s of [a, app.store, a, app.store]) await sync(s);
  ecrire(a, 'un', 'vu par A');
  vi.setSystemTime(Date.now() + 60_000);
  ecrire(app.store, 'un', 'vu ici');
  await sync(a);
  app.reload();
  await rendu();
}
export async function activer(adresse: string) {
  await presser("Changer d'adresse");
  await saisir(adresse);
  await presser('Activer ce relais');
}

/** Oublie ce qui faisait attendre : le relais répond de nouveau. */
export const reprendre = () => void (portes.length = 0);

/** « Radier » un appareil, par l'écran, et le confirmer. */
export async function radierParLEcran(nom = 'Portable') {
  await presser(`Radier ${nom}`);
  await presser('Radier cet appareil');
  await confirmer();
}
/** Un appareil de plus au groupe : celui que l'on radiera. */
export async function unDePlus(nom = 'Portable') {
  const x = await neuf('zzzzzzzzzzzz');
  await faireEntrer(app.store, x, nom);
  app.reload();
  await rendu();
  return x;
}
/** « Radier », dont la coupure a `salons` anciens salons à fermer, un ou deux : l'annonce au premier attend. */
export async function changement(salons = 2) {
  await reliee();
  await unDePlus();
  await sync(app.store);
  if (salons === 2) await unDeDu();
  const porte = retenir((u, m) => u.origin === A && m !== 'GET'); // fermer l'ancien salon (#913), ou y déposer l'annonce
  await radierParLEcran();
  await attendre(() => porte.retenus() === 1, 'l’annonce');
  expect(pendingCuts(app.store)).toHaveLength(salons);
  return { porte, depuis: departs.length, cle: keyId(app.store), neuf: `${A}/r/${relayRoom(app.store)}` };
}
/** Une clé déjà changée, dont l'annonce n'est pas partie. */
async function unDeDu() {
  const premier = `${A}/r/${relayRoom(app.store)}`;
  changeDatasetKey(app.store);
  const vrai = globalThis.fetch;
  vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (u.startsWith(premier) ? Promise.reject(new TypeError('mort')) : vrai(u, i)));
  await sync(app.store);
  vi.stubGlobal('fetch', vrai);
  app.lireDates();
  await rendu();
  expect(pendingCuts(app.store)).toHaveLength(1);
}
