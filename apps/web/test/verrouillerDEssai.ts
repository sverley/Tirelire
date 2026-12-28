/**
 * Se verrouiller et refaire la protection (#906), pour les tests sans navigateur : le temps qui passe, ce qui se voit, et les gestes de
 * « Protection ». Données inventées (D84).
 */
import { expect, vi } from 'vitest';
import { app, attendre, ecran, rendu, t } from './ecran';
import { suivreLeProfil } from './garde';
import { presser } from './jeuxDEssai';
import { fenetre } from './passkeyDEssai';
import { h1, leCode, VERROU } from './protectionDEssai';

const MINUTE = 60_000;
/** Le temps passe, sans geste. */
export const passer = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);
export const geste = (nom = 'mousemove') => window.dispatchEvent(new Event(nom, { bubbles: true, cancelable: true }));
/** Le temps passe, et l'on revient à la page. */
export const ecouler = async (minutes = 15) => {
  passer(minutes);
  window.dispatchEvent(new Event('focus'));
  await rendu();
};
const voir = (e: Element): string => (e.hasAttribute('hidden') ? '' : [...e.childNodes].map((n) => (n.nodeType === 3 ? n.textContent : n.nodeType === 1 ? voir(n as Element) : '')).join(' ')).replace(/\s+/g, ' ');
/** Ce qui se voit : le contenu caché d'une page verrouillée n'en est pas. */
export const visible = () => voir(document.body);
export const estVerrouillee = () => [app.verrouillee, h1()];
export const FERMEE = [true, VERROU];
export const reglages = () => ecran('Réglages');
export const section = () => t(document.querySelector('[data-reglage="protection"]'));
export const delai = () => document.querySelector<HTMLSelectElement>('[data-reglage="protection"] select')!;
export const libreDeRefaire = () => attendre(() => !app.refaire.occupe, 'la fin du geste');
export const appuyerIci = async (nom: string) => {
  await presser(nom);
  await libreDeRefaire();
  await rendu();
};
/** Va jusqu'au nouveau code ; le rend. */
export async function jusquAuNouveauCode(): Promise<string> {
  await reglages();
  await appuyerIci('Refaire la protection…');
  await appuyerIci('Continuer');
  await appuyerIci('Créer ma passkey');
  return leCode();
}
/** Refait la protection avec une passkey et un code neufs ; rend le code. */
export async function refaire(): Promise<string> {
  const code = await jusquAuNouveauCode();
  await appuyerIci('J’ai gardé ce code');
  expect(app.refaire.etape).toBe('fait');
  await suivreLeProfil({ code });
  return code;
}
/** De même, par un code seul. */
export async function refaireParLeCodeSeul(): Promise<string> {
  fenetre.creer = 'annule';
  await reglages();
  await appuyerIci('Refaire la protection…');
  await appuyerIci('Continuer');
  await appuyerIci('Créer ma passkey');
  await appuyerIci('Protéger par un code seul');
  const code = leCode();
  await appuyerIci('J’ai gardé ce code');
  await suivreLeProfil({ code });
  await appuyerIci('Terminer');
  fenetre.creer = 'secret';
  return code;
}
export const profilTenu = async () => (await import('../src/lib/profil')).profilOuvert()!;
/** Une seconde page du même navigateur, qui a ouvert le même profil. */
export async function secondePage(code: string) {
  vi.resetModules();
  const { app: b } = await import('../src/lib/state.svelte');
  await b.init();
  await b.verrou.ouvrirParCode(code);
  await attendre(() => b.page === 'active' && b.ready, 'la seconde page');
  return b;
}
/** Chaque test rend l'heure au jour des tests. */
export const remettreLHeure = () => void vi.setSystemTime(new Date('2026-09-20T12:00:00+02:00'));
