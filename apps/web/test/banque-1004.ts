/**
 * Ce que partagent les tests de #1004 : l'application montée comme dans l'APK, devant la banque simulée de #1000. Android
 * est joué par le pont que Capacitor y trouve (`androidBridge`) : l'appel natif va à la banque simulée, le
 * lien d'un bouton vient de `lien`, et la page ouverte dans le navigateur se retient dans `ouvertes`. Tout y est inventé (D84).
 */
import { expect, vi } from 'vitest';
import { surLesTransactions } from './baseEnMemoire';
import { app, attendre, cliquer, ouvrirLApplication, presser, rendu, saisir, t, tous, allerA } from './ecran';
import { APP, BanqueSimulee, CODE, op, PEM, RETOUR } from '../../../packages/core/test/banque-simulee-1000.js';

export { APP, BanqueSimulee, CODE, op, PEM, RETOUR } from '../../../packages/core/test/banque-simulee-1000.js';
export const P = 'acc-principal';
export const NOM = 'Banque inventée';

export let banque: BanqueSimulee;
/** Les demandes telles que l'application les donne à Android. */
export const natifs: Array<Record<string, unknown>> = [];
export const ouvertes: string[] = [];
/** Retient les réponses de la banque, tant qu'il est posé. */
let retenir: Promise<void> | undefined;
export function retenue(): () => void {
  let lacher!: () => void;
  retenir = new Promise((f) => (lacher = f));
  return () => {
    retenir = undefined;
    lacher();
  };
}

let refus = false;
export const refuserDEcrire = (oui: boolean) => void (refus = oui);
surLesTransactions((ouvrir, mode) => {
  if (refus && mode === 'readwrite') throw new Error('stockage plein');
  return ouvrir();
});

let ecoute: ((e: { url: string }) => void) | undefined;
let garde: { url: string } | undefined;
/** Android donne ce lien à l'application ; fermée, il le garde jusqu'à ce qu'elle écoute. */
export async function lien(url: string): Promise<void> {
  if (ecoute) ecoute({ url });
  else garde = { url };
  await rendu();
}
export const lienDe = (adresse: string) => `tirelire://banque?adresse=${encodeURIComponent(adresse)}`;

/** Capacitor ne se charge qu'une fois : c'est `platform.ts`, relu à chaque page, qui dit où l'on est. */
let natif = true;
vi.doMock('../src/lib/platform', async (reel) => ({ ...(await reel<typeof import('../src/lib/platform')>()), get isNative() { return natif; }, ouvrirDansLeNavigateur: (a: string) => void ouvertes.push(a) }));

const methode = (name: string, rtype: string) => ({ name, rtype });
Object.assign(window, {
  androidBridge: {},
  Capacitor: {
    PluginHeaders: [
      { name: 'App', methods: [methode('addListener', 'callback'), methode('removeListener', 'callback'), methode('minimizeApp', 'promise'), methode('exitApp', 'promise')] },
      { name: 'CapacitorHttp', methods: [methode('request', 'promise')] },
    ],
    nativeCallback: (_plugin: string, faire: string, o: { eventName: string }, rappel: (e: { url: string }) => void) => {
      if (faire === 'addListener' && o.eventName === 'appUrlOpen') {
        ecoute = rappel;
        if (garde) rappel(garde);
        garde = undefined;
      }
      return o.eventName;
    },
    nativePromise: async (plugin: string, _faire: string, o: { url: string; method: string; headers: Record<string, string>; data?: string; disableRedirects?: boolean }) => {
      if (plugin !== 'CapacitorHttp') return {};
      natifs.push(o as unknown as Record<string, unknown>);
      const attend = retenir;
      const r = await banque.fetch(o.url, { method: o.method, headers: o.headers, ...(o.data === undefined ? {} : { body: o.data }), redirect: o.disableRedirects ? 'manual' : 'follow' });
      await attend;
      return { status: r.status, headers: {}, url: o.url, data: JSON.parse(await r.text()) };
    },
  },
});

/** Une page neuve, l'exemple chargé, une banque neuve ; `fetch` ne sert jamais. */
export const parLaPage = vi.fn(() => Promise.reject(new Error('la page ne joint pas la banque')));
export async function ouvrir(dansLApk = true): Promise<void> {
  refus = false;
  retenir = undefined;
  ecoute = garde = undefined;
  natifs.length = ouvertes.length = 0;
  banque = new BanqueSimulee();
  banque.comptes = [{ hash: 'h-courant', iban: 'FR7600000000000000000000001', operations: [] }];
  natif = dansLApk;
  window.confirm = () => true;
  parLaPage.mockClear();
  vi.stubGlobal('fetch', parLaPage);
  await ouvrirLApplication();
  await app.loadExample();
  await rendu();
}
export { rouvrirLApplication } from './ecran';

export const ici = () => t(document.querySelector('main'));
export const bouton = (texte: string) => tous<HTMLButtonElement>('main button').find((b) => t(b).includes(texte));
export async function geste(texte: string, dit: string): Promise<void> {
  expect(await cliquer(texte), texte).toBe(true);
  await attendre(() => ici().includes(dit), `« ${dit} » après « ${texte} » : ${ici().slice(-600)}`);
}
export const champ = (etiquette: string) => tous<HTMLElement>('main label').find((l) => t(l).startsWith(etiquette))!.querySelector<HTMLInputElement>('input, select')!;
export async function donnerLeFichier(contenu = PEM, nom = `${APP}.pem`): Promise<void> {
  const input = tous<HTMLInputElement>('main input[type="file"]')[0]!;
  const f = new File([contenu], nom);
  if (!f.text) Object.assign(File.prototype, { text() { return new Promise((r) => { const l = new FileReader(); l.onload = () => r(l.result); l.readAsText(this as unknown as Blob); }); } });
  if (!Blob.prototype.text) Blob.prototype.text = File.prototype.text;
  Object.defineProperty(input, 'files', { configurable: true, value: [f] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => ici().includes(`Lu : ${nom}`) || !!document.querySelector('main [role="alert"]'), 'le fichier lu');
}

export async function allerALaBanque(): Promise<void> {
  await allerA('Import');
  await presser(bouton('Mettre en place') ?? bouton('Reprendre la mise en place') ?? bouton('Banques et accords')!);
}
export async function renseigner(): Promise<void> {
  await allerALaBanque();
  await saisir(champ('Adresse de retour'), RETOUR);
  await donnerLeFichier();
  await geste('Enregistrer', 'Vous pouvez supprimer le fichier .pem');
}
export const accepter = () => geste('J’accepte', 'Votre accord est enregistré.');
export async function demander(): Promise<void> {
  await geste('Voir les banques', 'Nom de la banque');
  await geste(NOM, 'Avant d’aller chez');
  await geste('Aller chez', 's’est ouverte dans votre navigateur');
}
/** Tout jusqu'à l'accord fini par le bouton de la page de retour, le compte rattaché au compte principal. */
export async function pret(): Promise<void> {
  await renseigner();
  await accepter();
  await demander();
  await lien(lienDe(banque.retour()));
  await attendre(() => ici().includes('Vous revenez de'), 'le retour');
  await geste('Finir l’accord', 'a donné son accord');
  await rattacher(P);
}
export async function rattacher(id: string): Promise<void> {
  await saisir(champ('M. Inventé'), id);
  await attendre(() => app.banque.reglage!.banks[0]!.links['h-courant'] === id, 'le lien');
}
