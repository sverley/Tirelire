/**
 * Les écrans de la protection (#909, D107), pour les tests sans navigateur : lire où l'on en est, protéger, taper le code, et
 * ce que le navigateur garde tel quel. La passkey est remplacée par ce qu'elle rend (`passkeyDEssai.ts`). Données inventées (D84).
 */
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { contenu, pannes, surLesTransactions } from './baseEnMemoire';
import { app, attendre, pause, rendu, ouvrirLApplication, rouvrirLApplication, saisir, t, tous } from './ecran';
import { suivreLeProfil, toutGarde } from './garde';
import { categorie, deuxJeux, page, presser } from './jeuxDEssai';
import { installerLesPasskeys, retirerLesPasskeys } from './passkeyDEssai';

export const h1 = () => t(document.querySelector('main h1'));
export const avis = () => t(document.querySelector('main [role="alert"]'));
export const PASSKEY = 'Protégez Tirelire sur cet appareil';
export const CODE = 'Gardez votre code de secours';
export const COPIE = 'Protéger vos données';
export const VERROU = 'Tirelire est verrouillé';
export const primaires = () => tous<HTMLButtonElement>('main button.primary').map(t);
/** Ce que l'écran donne à remplir : un champ de texte déjà rempli, pour le gestionnaire de mots de passe (#1072), n'en est pas un. */
export const aRemplir = () => tous<HTMLInputElement>('main input, main select, main textarea').filter((c) => !(['text', 'password'].includes(c.type) && c.value)).length;
export const leCode = () => t(document.querySelector('main .code'));
export const libre = () => attendre(() => !app.verrou.occupe, 'la fin du geste');
export async function appuyer(nom: string): Promise<void> {
  await presser(nom);
  await libre();
  await rendu();
}
export const ouverte = () => attendre(() => app.page === 'active' && (app.ready || !!app.refused || !!app.aReprendre), 'l’application');
/** Tout ce que le navigateur garde, tel quel. */
export const instantane = () => ({ base: [...contenu()].map(([c, v]) => [c, v instanceof Uint8Array ? Buffer.from(v).toString('base64') : JSON.stringify(v)]), local: { ...localStorage }, page: { ...sessionStorage } });
/** L'écran verrouillé, sans rien des données dans la page. */
export const verrouillee = () => expect([h1(), app.page, app.ledger.categories]).toEqual([VERROU, 'protection', []]);
/** Le code tapé sur l'écran verrouillé, envoyé. */
export async function taper(code: string): Promise<void> {
  await saisir(tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!, code);
  await appuyer('Ouvrir avec le code');
}
/** Protège par la passkey et le code, jusqu'à l'application ; rend le code. */
export async function proteger(): Promise<string> {
  await appuyer('Créer ma passkey');
  const code = leCode();
  await appuyer('J’ai gardé ce code');
  if (h1() === COPIE) await appuyer('Protéger mes données');
  await ouverte();
  await suivreLeProfil({ code });
  return code;
}
/** Une autre page du même navigateur : un autre exemplaire des modules. */
export async function autrePage() {
  vi.resetModules();
  return { ...(await import('../src/lib/profil')), ...(await import('../src/lib/protection')) };
}
/** Ce que l'application remet : son nom, et ses octets. */
export let remis: Array<{ nom: string; octets: Promise<Uint8Array> }>;
const lireLeBlob = (b: Blob) =>
  new Promise<Uint8Array>((fin) => {
    const r = new FileReader();
    r.onload = () => fin(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(b);
  });
export const base64 = (o: Uint8Array) => Buffer.from(o).toString('base64');

/** Deux jeux en clair, « Jeu 1 » (la catégorie « foyer ») et « Jeu 2 » (« vacances », le dernier ouvert). */
export async function deuxJeuxEnClair() {
  await ouvrirLApplication('/', 'sansEcrans');
  await deuxJeux();
  categorie('vacances');
  await app.ecrireMaintenant();
  const avant = toutGarde();
  await rouvrirLApplication('/', 'auVerrou');
  return avant;
}

/** Un appareil neuf, ses passkeys et ce que l’application remet, à chaque test. À appeler en tête de fichier. */
export function chaqueTestSurUnAppareilNeuf(): void {
  beforeEach(() => {
    sessionStorage.clear();
    installerLesPasskeys();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    remis = [];
    let dernier: Blob;
    URL.createObjectURL = (b) => ((dernier = b as Blob), 'blob:essai');
    URL.revokeObjectURL = () => undefined;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      if (this.download) remis.push({ nom: this.download, octets: lireLeBlob(dernier) });
    };
    window.confirm = () => true;
  });
  afterEach(() => {
    retirerLesPasskeys();
    pannes.ecriture = undefined;
    surLesTransactions<unknown>((ouvrir) => ouvrir());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    vi.restoreAllMocks();
  });
}
