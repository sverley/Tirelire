/** Se passer de protection (#983), pour les tests sans navigateur : choisir, protéger et retirer par les écrans, des verrous partagés entre pages. Données inventées (D84). */
import { expect, vi } from 'vitest';
import { contenu } from './baseEnMemoire';
import { app, attendre, codeDeSecours, ecran, rendu, saisir, t, tous } from './ecran';
import { suivreLeProfil } from './garde';
import { presser } from './jeuxDEssai';
import { fenetre } from './passkeyDEssai';
import { appuyer, h1, instantane, leCode, ouverte } from './protectionDEssai';

export const SANS = 'Sans chiffrement sur cet appareil';
export const EN_CLAIR = 'Vos données ne sont pas chiffrées sur cet appareil';
export const section = () => t(document.querySelector('[data-reglage="protection"]'));

/** Du premier écran, ou de celui du code, jusqu'à l'application, sans chiffrement. */
export async function choisirSans(): Promise<void> {
  await appuyer('Continuer sans chiffrement…');
  expect(h1()).toBe(SANS);
  await appuyer('Ouvrir sans chiffrement');
  await ouverte();
  await suivreLeProfil();
}
/** Protège depuis Réglages, par un code seul ou avec une passkey ; rend le code. */
export async function protegerDansReglages({ passkey = false } = {}): Promise<string> {
  await ecran('Réglages');
  await appuyer('Chiffrer mes données…');
  if (passkey) await appuyer('Créer ma passkey');
  else app.verrou.montrerLeCode();
  await rendu();
  const code = leCode();
  await appuyer('J’ai gardé ce code');
  await appuyer('Protéger mes données');
  await ouverte();
  await suivreLeProfil({ code });
  await attendre(() => section().includes('Cet appareil est protégé.'), 'le compte rendu');
  return code;
}
/** Le stockage entier, sans son ordre : une transaction annulée remet les clés, pas leur rang. */
export const stockage = () => {
  const { base, ...reste } = instantane();
  return { ...reste, base: Object.fromEntries(base) as Record<string, unknown> };
};
/** Mène à la confirmation de « Retirer le chiffrement », annule la fenêtre de la passkey et donne ce code ; rend ce qui est refusé, s'il l'est. */
export async function demanderLeRetrait(code = codeDeSecours): Promise<string> {
  if (!section()) await ecran('Réglages');
  fenetre.donner = 'annule';
  if (!document.querySelector('[aria-label="Confirmer"]')) {
    await presser('Retirer le chiffrement…');
    await presser('Continuer');
  }
  await attendre(() => !document.querySelector('[aria-label="Confirmer"] button:disabled'), 'la fenêtre annulée');
  await saisir(document.querySelector<HTMLInputElement>('[aria-label="Confirmer"] input[autocomplete="current-password"]')!, code);
  await presser('Confirmer avec le code');
  fenetre.donner = 'secret';
  const refus = () => t(document.querySelector('[aria-label="Confirmer"] [role="alert"]'));
  await attendre(() => app.sansChiffrement || (!!refus() && !document.querySelector('[aria-label="Confirmer"] button:disabled')), 'le retrait ou son refus');
  return refus();
}
export async function retirer(code = codeDeSecours): Promise<void> {
  expect(await demanderLeRetrait(code)).toBe('');
  await ouverte();
  await suivreLeProfil();
  await attendre(() => section().includes('Le chiffrement est retiré'), 'le compte rendu');
}
export const cles = () => [...contenu().keys()].map(String);
export const duProfil = () => [...cles(), ...Object.keys({ ...localStorage })].filter((c) => c.includes('profil/'));

/** Des verrous partagés par toutes les pages du test ; rend les noms tenus. */
export function installerLesVerrous(): Set<string> {
  const tenus = new Map<string, Promise<unknown>>();
  const noms = new Set<string>();
  const request = async (nom: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) => {
    if (tenus.has(nom) && o.ifAvailable) return tenir(null);
    while (tenus.has(nom)) await Promise.race([tenus.get(nom), new Promise((_r, non) => o.signal?.addEventListener('abort', () => non(new DOMException('délai', 'AbortError'))))]);
    const tenue = Promise.resolve(tenir({}));
    tenus.set(nom, tenue);
    noms.add(nom);
    return tenue.finally(() => (tenus.delete(nom), noms.delete(nom)));
  };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  return noms;
}
export const sansVerrous = () => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
/** Une seconde page entière du même navigateur, sans écran. */
export async function secondePage() {
  vi.resetModules();
  const { app: b } = await import('../src/lib/state.svelte');
  await b.init();
  return b;
}
