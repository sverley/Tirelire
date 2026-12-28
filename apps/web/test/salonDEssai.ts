/** Un relais en mémoire et des instances d'un même groupe (#742, #925), pour les harnais de l'interface. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import {
  approveEntry, beginGroup, createInvitation, currentEntryRequest, currentInvitation, entryReplyText, entryRequestText, inviteToGroup, joinWithInvitation, LedgerStore, memberList, pursueEntryThroughRelay, readEntryInvitation, readEntryReply, readEntryRequest, readInvitation,
  relayAddress, relaySync, requestEntry, serveEntryThroughRelay, setRelayAddress, type EntryReply, type StoreOptions,
} from '@tirelire/core';
import { RelaisEnMemoire } from './relaisEnMemoire';

export const RELAIS = { url: 'https://relais.exemple.invalid' };
export const sqlJs = await initSqlJs();

/** Le relais de l'essai en cours, à la place du réseau. */
export let relais: RelaisEnMemoire;
export const deposes = (salon: string) => relais.salon(salon)?.depots ?? [];
/** Range un dépôt de Z dans un salon, sans passer par une instance. */
export const deposer = (salon: string, envelope: unknown) => relais.ranger(`${RELAIS.url}/r/${salon}`, 'z', envelope);
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
afterEach(() => vi.unstubAllGlobals());

export const neuf = (siteId: string, o: StoreOptions = {}) => LedgerStore.create({ sqlJs, siteId, ...o });
export const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
export const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
export const sync = (s: LedgerStore) => relaySync(s, RELAIS);
/** Comme avant le groupe (#742), pour ce qui ne vérifie que le cœur : #942 le retire. */
export const invite = (par: LedgerStore, qui: LedgerStore) => joinWithInvitation(qui, readInvitation(createInvitation(par)));
/** A et ses invitées, au calme, qui ont toutes le même état. */
export async function groupe(...sites: string[]) {
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  createInvitation(a);
  const autres: LedgerStore[] = [];
  for (const s of sites) {
    const x = await neuf(s);
    invite(a, x);
    autres.push(x);
  }
  const tous = [a, ...autres];
  for (let i = 0; i < 3; i++) for (const s of tous) await sync(s);
  for (const s of autres) expect(lignes(s)).toEqual(lignes(a));
  return tous;
}
/** Commence le groupe de ce jeu, sans rien à dire à un ancien salon. */
export function commencer(s: LedgerStore, name?: string) {
  if (memberList(s)) return s;
  beginGroup(s, { name });
  s.setLocal('rooms_to_notify', undefined);
  return s;
}
/** `qui` demande à entrer dans le groupe de `par`, qui l'approuve : par des textes, sans rien envoyer. Elle prend l'adresse de son relais, s'il en a une. */
export async function faireEntrer(par: LedgerStore, qui: LedgerStore, name?: string, parName?: string): Promise<EntryReply> {
  requestEntry(qui, readEntryInvitation(inviteToGroup(par, { kind: 'appareil', withoutRelay: true, name: parName })), { name });
  await readEntryRequest(par, await entryRequestText(qui));
  approveEntry(par, currentInvitation(par)!.asking!);
  const r = (await entryReplyText(par))!;
  const reponse = await readEntryReply(qui, r.text);
  r.delivered();
  const url = relayAddress(par);
  if (url) setRelayAddress(qui, url);
  return reponse;
}
/** `qui` demande à entrer par le relais, avec le texte d'une invitation ; rend le nombre à comparer. */
export async function demander(qui: LedgerStore, texte: string, name?: string): Promise<string> {
  requestEntry(qui, readEntryInvitation(texte), { name, relay: true });
  await pursueEntryThroughRelay(qui);
  return currentEntryRequest(qui)!.number!;
}
/** `par` approuve qui s'est présenté à son invitation par le relais, et dépose l'accueil. */
export async function approuver(par: LedgerStore) {
  await serveEntryThroughRelay(par);
  approveEntry(par, currentInvitation(par)!.asking!);
  await serveEntryThroughRelay(par);
}
/** Le même, dès qu'il se présente : la demande que dépose l'écran prend un temps. */
export async function approuverQuandIlVient(par: LedgerStore) {
  for (let n = 0; ; n++)
    try {
      return await approuver(par);
    } catch (err) {
      if (n > 200) throw err;
      await new Promise((r) => setTimeout(r, 25));
    }
}
/** A et les siens, dans un groupe, au calme, qui ont tous le même état. */
export async function enGroupe(...sites: string[]) {
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  commencer(a);
  const autres: LedgerStore[] = [];
  for (const s of sites) {
    const x = await neuf(s);
    await faireEntrer(a, x);
    autres.push(x);
  }
  const tous = [a, ...autres];
  for (let i = 0; i < 3; i++) for (const s of tous) await sync(s);
  for (const s of autres) expect(lignes(s)).toEqual(lignes(a));
  return tous;
}
/** Une copie de l'instance telle qu'elle est, comme un appareil rouvert — ou volé. */
export const copie = (s: LedgerStore, siteId = s.siteId) => LedgerStore.create({ sqlJs, bytes: s.export(), instance: { ...s.instanceState(), siteId } });

/** Le texte d'une invitation, relu et changé : ce qu'un autre logiciel pourrait donner. */
export const retoucher = (texte: string, change: Record<string, unknown>) => texte.split('=')[0] + '=' + Buffer.from(JSON.stringify({ ...(JSON.parse(Buffer.from(texte.split('=')[1]!, 'base64url').toString()) as object), ...change })).toString('base64url');
