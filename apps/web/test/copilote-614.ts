/**
 * Ce que partagent les deux fichiers du harnais de #614 sans navigateur : l'application ouverte face à un
 * service inventé qui retient ce qu'on lui envoie, un stockage qui peut refuser d'écrire, et la lecture de
 * tout ce que l'application garde dans le navigateur.
 */
import { expect, vi } from 'vitest';
import { attendre, cliquer, ecran, ouvrirLApplication, saisir, t, tous } from './ecran';

export const CLE = 'cle-inventee-614';
export const ADRESSE = 'https://service.exemple.fr/v1';
export const APPELEE = `${ADRESSE}/chat/completions`;

// Le stockage refuse d'écrire tant que `refus` est vrai.
let refus = false;
export const refuserDEcrire = (oui: boolean) => void (refus = oui);
interface Base { transaction(nom: string, mode?: string): unknown }
const vraie = (globalThis as unknown as { indexedDB: { open(n: string): { result?: Base; onsuccess: (() => void) | null } } }).indexedDB;
const ouvrirLaBase = vraie.open.bind(vraie);
vraie.open = (nom) => {
  const r = ouvrirLaBase(nom);
  let base: Base | undefined;
  Object.defineProperty(r, 'result', { get: () => base, set: (b: Base) => void (base = { ...b, transaction: (n, mode) => {
    if (refus && mode === 'readwrite') throw new Error('stockage plein');
    return b.transaction(n, mode);
  } }) });
  return r;
};

/** Tout ce que l'application garde dans le navigateur, en texte. */
export async function garde(): Promise<string> {
  const lire = (cle: string) =>
    new Promise<unknown>((fin) => {
      const r = vraie.open('tirelire') as unknown as { result: { transaction(n: string): { objectStore(): { get(c: string): { result: unknown; onsuccess: () => void } } } }; onsuccess: () => void };
      r.onsuccess = () => {
        const g = r.result.transaction('files').objectStore().get(cle);
        g.onsuccess = () => fin(g.result);
      };
    });
  const fichier = (await lire('ledger.sqlite')) as Uint8Array | undefined;
  return [Buffer.from(fichier ?? []).toString('latin1'), String(await lire('instance.json')), JSON.stringify({ ...localStorage })].join('\n');
}

export const envois: Array<{ url: string; init: RequestInit }> = [];
let repondre: (init: RequestInit) => Promise<Response>;
export const leServiceRepond = (r: typeof repondre) => void (repondre = r);
export const reponse = (corps: unknown, status = 200) => async () => new Response(JSON.stringify(corps), { status });
export const PRET = reponse({ choices: [{ message: { tool_calls: [{ function: { name: 'essai_du_copilote' } }] } }] });

export const champ = (i: number) => tous<HTMLInputElement>('main input')[i]!;
export const ici = () => t(document.querySelector('main'));
export const bouton = (texte: string) => tous<HTMLButtonElement>('main button').find((b) => t(b).includes(texte));
export async function geste(texte: string, dit: string) {
  expect(await cliquer(texte), texte).toBe(true);
  await attendre(() => ici().includes(dit), `« ${dit} » après « ${texte} »`);
}
export async function renseigner(adresse = ADRESSE, cle = CLE) {
  await ecran('Copilote');
  await saisir(champ(0), adresse);
  if (cle) await saisir(champ(2), cle);
  await geste('Enregistrer', 'Réglage enregistré.');
}
export async function accepter() {
  await geste('Accepter d', 'Votre accord est enregistré.');
}

/** Une page neuve sur un stockage vide, avec le service qui répond qu'il est prêt. */
export async function ouvrir(): Promise<void> {
  refus = false;
  envois.length = 0;
  repondre = PRET;
  localStorage.clear();
  window.confirm = () => true;
  await ouvrirLApplication();
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    envois.push({ url, init });
    return repondre(init);
  });
}
