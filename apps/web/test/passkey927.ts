/** Des appareils qui ont une passkey en commun, pour les tests de #927 : la passkey est remplacée par ce qu'elle rend. Données inventées (D84). */
import { expect } from 'vitest';
import { addPasskey, enterByPasskey, findByPasskey, lireSynchronisation, memberList, relaySync, setRelayAddress, updateKeyring, type LedgerStore } from '@tirelire/core';
import { app, attendre, rendu, t, tous } from './ecran';
import { bouton, page, presser } from './groupeDEssai';
import { passkeys, secretDe } from './passkeyDEssai';
import { appuyer } from './protectionDEssai';
import { commencer, ecrire, neuf, RELAIS } from './salonDEssai';

/** Le secret que Tirelire tire de cette passkey : la valeur demandée est la sienne (`lib/passkey.ts`). */
export const secretTire = (n = 0) => secretDe(passkeys[n]!, new TextEncoder().encode('tirelire/passkey/prf/v1'));
/** Une passkey faite ailleurs, que cet appareil a aussi. Rend son secret. */
export function passkeyDAilleurs(nom = 'Tirelire · ailleurs'): Uint8Array {
  passkeys.push({ id: new Uint8Array(16).fill(passkeys.length + 40), nom });
  return secretTire(passkeys.length - 1);
}
/** Un autre appareil, avec sa donnée, dans son groupe, la passkey dedans et le trousseau au relais. */
export async function ailleurs(secret: Uint8Array, nom: string, { url = RELAIS.url, passkey = 'Tirelire · ailleurs' } = {}): Promise<LedgerStore> {
  const a = await neuf(nom.padEnd(12, '0').slice(0, 12));
  ecrire(a, `chez-${nom}`);
  a.upsert('operations', { id: `op-${nom}`, date: '2026-09-01', amount: -12_34, label: `Achat ${nom}`, accountId: a.load().accounts[0]!.id, normalizedLabel: `ACHAT ${nom}`, origin: 'imported', state: 'locked' } as never);
  setRelayAddress(a, url);
  commencer(a, nom);
  addPasskey(a, secret, passkey);
  await relaySync(a, { url });
  await updateKeyring(a, secret);
  return a;
}
/** Un autre appareil entre par la passkey dans le jeu ouvert ici. */
export async function entrerDAilleurs(secret: Uint8Array, nom: string): Promise<LedgerStore> {
  const n = await neuf(nom.padEnd(12, '1').slice(0, 12));
  const { datasets } = await findByPasskey(secret, RELAIS.url, [n]);
  const t = datasets.find((d) => d.dataset === app.store.datasetId)!;
  expect(await enterByPasskey(n, secret, t, { name: nom })).toMatchObject({ entered: true });
  return n;
}
export const nature = (kind: string) => (memberList(app.store)?.members ?? []).filter((m) => m.kind === kind).map((m) => m.name).sort();
export const arrivee = () => t(document.querySelector('[aria-label="Retrouver vos données par la passkey"]'));
export const carte = () => document.querySelector('[data-passkey]')?.getAttribute('data-passkey');
export const finie = () => attendre(() => !app.arrivee.occupe && ['fait', 'rien', 'interrompue'].includes(app.arrivee.etape), 'la fin de l’arrivée');
export const prete = () => attendre(() => !!app.passkeys.statut?.upToDate, 'le trousseau');

/** Au premier lancement : « J'ai déjà Tirelire ailleurs », ce relais, la passkey, le code gardé. */
export async function arriverPar(url = RELAIS.url): Promise<string> {
  await appuyer('J’ai déjà Tirelire ailleurs');
  await adresse(url);
  await appuyer('Donner ma passkey');
  const code = t(document.querySelector('main .code'));
  await presser('J’ai gardé ce code');
  await attendre(() => app.page === 'active' && app.ready, 'l’application');
  return code;
}
export async function adresse(url: string): Promise<void> {
  if (bouton('Utiliser une autre adresse')) await presser('Utiliser une autre adresse');
  const champ = tous<HTMLLabelElement>('label').find((l) => t(l).startsWith('Adresse du relais'))!.querySelector('input')!;
  champ.value = url;
  champ.dispatchEvent(new Event('input', { bubbles: true }));
  await rendu();
}
/** Coche ce choix, case ou bouton rond, par le début de son libellé. */
export async function cocher(libelle: string): Promise<void> {
  const l = tous<HTMLLabelElement>('main label').find((x) => t(x).startsWith(libelle));
  if (!l) throw new Error(`pas de choix « ${libelle} » : ${page()}`);
  l.querySelector('input')!.click();
  await rendu();
}
export const synchronisee = () => lireSynchronisation(app.store);
