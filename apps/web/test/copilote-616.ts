/** Ce que partagent les fichiers du harnais de #616 : l'application sur l'exemple, un copilote prêt, et un service inventé qui répond ce qu'on lui dit. */
import { vi } from 'vitest';
import { acceptCopilot, saveCopilot } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, t, tous } from './ecran';

export const CLE = 'cle-inventee-616';
export const ADRESSE = 'https://service.exemple.fr/v1';

export interface Envoi {
  url: string;
  init: RequestInit;
  corps: { model?: string; messages: Array<{ role: string; content: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>; tool_call_id?: string }>; tools: unknown[] };
}
export const envois: Envoi[] = [];
export const dernier = (): Envoi => envois.at(-1)!;

/** Une réponse du service : du texte, des appels, ou les deux. */
export const dire = (content: string | null, appels: Array<[string, unknown]> = [], finish_reason = 'stop') =>
  new Response(JSON.stringify({ choices: [{ finish_reason, message: { content, ...(appels.length ? { tool_calls: appels.map(([name, args], i) => ({ id: `s${i}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } })) } : {}) } }] }));
export const commande = (nom: string, ...args: unknown[]): [string, unknown] => ['commande', { commande: nom, arguments: args }];

type Reponse = Response | (() => Response | Promise<Response>);
let file: Reponse[] = [];
/** Ce que le service répondra, échange après échange ; au-delà, « Bien. ». */
export const leServiceRepond = (...r: Reponse[]) => void (file = r);

export async function ouvrir({ exemple = true, pret = true } = {}): Promise<void> {
  envois.length = 0;
  file = [];
  localStorage.clear();
  window.confirm = () => true;
  await ouvrirLApplication();
  if (exemple) await app.loadExample();
  if (pret) await preparer();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    envois.push({ url, init, corps: JSON.parse(String(init.body)) as Envoi['corps'] });
    const r = file.shift() ?? dire('Bien.');
    return typeof r === 'function' ? r() : r;
  });
  await rendu();
}
export async function preparer(adresse = ADRESSE, model?: string): Promise<void> {
  saveCopilot(app.store, { address: adresse, key: CLE, ...(model ? { model } : {}) });
  acceptCopilot(app.store);
  await app.garderLeCopilote();
  await rendu();
}

export const ici = () => t(document.querySelector('main'));
export const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte));
export async function converser(): Promise<void> {
  bouton('Copilote', document.querySelector('.bas')!)!.click();
  await rendu();
}
export async function ecrire(texte: string): Promise<void> {
  const champ = document.querySelector<HTMLTextAreaElement>('main textarea')!;
  champ.value = texte;
  champ.dispatchEvent(new Event('input', { bubbles: true }));
  await rendu();
  bouton('Envoyer')!.click();
  await rendu();
}
export const finie = () => attendre(() => !app.conversation.enCours, 'la fin de la réponse');
export async function demander(texte: string, ...r: Reponse[]): Promise<void> {
  leServiceRepond(...r);
  await ecrire(texte);
  await finie();
  await rendu();
}
export async function toucher(texte: string): Promise<void> {
  const b = bouton(texte, document.querySelector('main')!);
  if (!b) throw new Error(`pas de bouton « ${texte} » : ${ici().slice(-600)}`);
  b.click();
  await rendu();
}
