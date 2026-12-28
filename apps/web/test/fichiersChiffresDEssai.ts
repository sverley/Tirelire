/**
 * Les fichiers chiffrés de l'application (#905), pour les tests sans navigateur : ce qui les ferme, celui d'un autre appareil, et la demande
 * de l'écran. Données inventées (D84).
 */
import { expect, vi } from 'vitest';
import { fileKeyFromSecret, newRescueCode, openSealedFile, readFileKind, sealFile, type FileKey } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, saisir, tous } from './ecran';
import { categorie, donner, page, presser } from './jeuxDEssai';
import { installerLesPasskeys, passkeys, retirerLesPasskeys, secretDe } from './passkeyDEssai';
import { proteger, remis } from './protectionDEssai';
import { sqlJs } from './salonDEssai';

export const VALEUR = new TextEncoder().encode('tirelire/passkey/prf/v1');
export const TITRE = 'Ce fichier est chiffré';
export const texte = (o: Uint8Array) => new TextDecoder().decode(o);
export const octets = (s: string) => new TextEncoder().encode(s);
export const parCode = (code: string): FileKey => ({ code: fileKeyFromSecret({ code }) });
export const parPasskey = (n = 0): FileKey => ({ passkey: fileKeyFromSecret({ passkey: secretDe(passkeys[n]!, VALEUR) }) });
export const ouvrirAvec = async (ferme: Uint8Array, cle: FileKey) => (await openSealedFile(ferme, [cle])).bytes;
export const serruresDe = (ferme: Uint8Array) => (readFileKind(ferme) as { openers: string[] }).openers.sort();
export const dernier = () => remis.at(-1)!.octets;
export const remisApres = async (geste: () => Promise<unknown>) => {
  const n = remis.length;
  await geste();
  await attendre(() => remis.length > n, 'le fichier');
  return dernier();
};
export const demande = () => tous('main section[aria-label="Ouvrir un fichier chiffré"]')[0];
export const attendreLaDemande = () => attendre(() => !!demande() && !(demande()!.querySelector('button') as HTMLButtonElement).disabled, 'la demande');
export const taperDansLaDemande = async (code: string) => {
  await saisir(demande()!.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!, code);
  await presser('Ouvrir avec le code');
};
export const ditLaPage = (dit: string | RegExp) => attendre(() => (typeof dit === 'string' ? page().includes(dit) : dit.test(page())), String(dit));
export const sansRequete = () => vi.spyOn(globalThis, 'fetch');

/** Le fichier d'un autre appareil : un jeu à lui, qui porte la catégorie « ailleurs », et ce qui le ferme. */
export async function dAilleurs(cles?: FileKey[]) {
  const { LedgerStore } = await import('@tirelire/core');
  const store = await LedgerStore.create({ sqlJs, siteId: 'cccccccccccc' });
  store.upsert('categories', { id: 'ailleurs', name: 'Catégorie ailleurs', nature: 'expense' });
  const code = newRescueCode();
  const clair = store.export();
  return { code, clair, ferme: octets(await sealFile(clair, cles ?? [parCode(code)])) };
}
export const donnerDansReglages = async (o: Uint8Array) => {
  await ecran('Réglages');
  await donner('Importer un fichier', o);
};
/** Ouvre l'application protégée par la passkey et le code ; rend le code. */
export const avecPasskey = async () => {
  await ouvrirLApplication('/', 'auVerrou');
  return proteger();
};
/** L'application protégée par son seul code, avec la catégorie « foyer » ; des passkeys se demandent ici. */
export async function avecLeCodeSeul() {
  retirerLesPasskeys();
  await ouvrirLApplication();
  installerLesPasskeys();
  categorie('foyer');
  await app.ecrireMaintenant();
}
/** Ce fichier est sorti chiffré, et ne laisse lire ni ces mots, ni une base. Partagée avec le témoin rouge d'I7. */
export function verifierQuIlEstChiffre(remis: Uint8Array, serrures: string[], mots: RegExp): void {
  expect(readFileKind(remis).kind).toBe('sealed');
  expect(serruresDe(remis)).toEqual(serrures);
  expect(texte(remis)).not.toMatch(/SQLite/);
  expect(texte(remis)).not.toMatch(mots);
}
