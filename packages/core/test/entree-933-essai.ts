/**
 * Ce que partagent les tests de #933 : des instances d'avant le groupe, qui tiennent le même jeu et sa clé, des neuves, et les
 * voies par lesquelles on entre. Données et clés inventées (D84).
 */
import { approveEntry, changeDatasetKey, currentInvitation, entryReplyText, entryRequestText, instanceApresRemplacement, inviteToGroup, LedgerStore, makeBundleFile, memoryTransportPair, pursueEntryThroughRelay, readEntryInvitation, readEntryReply, readEntryRequest, receiveBundleFile, relaySync, requestEntry, serveEntryThroughRelay, setRelayAddress, type EntryReply, type InviteOptions, type Transport } from '../src/index.js';
import { ecrire, instance, SQL } from './membres-932-essai.js';
import type { RelaisDEssai } from './relais-d-essai.js';

export { changeDatasetKey, ecrire, instance };
export const vierge = (siteId: string, now?: () => number) => LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) });
/** Fermée puis rouverte : le même fichier, le même état à côté. */
export const rouvrir = (s: LedgerStore, now?: () => number) => LedgerStore.create({ sqlJs: SQL, bytes: s.export(), instance: JSON.parse(JSON.stringify(s.instanceState())), ...(now ? { now } : {}) });
export const restaurer = (s: LedgerStore, octets: Uint8Array) => LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true, instance: instanceApresRemplacement(s.instanceState()) });

export const lireCode = (texte: string) => JSON.parse(Buffer.from(texte.slice(texte.indexOf('=') + 1), 'base64url').toString()) as Record<string, unknown>;
export const enCode = (etiquette: string, v: unknown) => etiquette + Buffer.from(JSON.stringify(v)).toString('base64url');
export const inviter = (h: LedgerStore, kind: 'appareil' | 'assistant' = 'appareil') => inviteToGroup(h, { kind });
/** `n` demande par texte ; rend ce que voit l'hôte. */
export async function demander(h: LedgerStore, n: LedgerStore, invitation = inviter(h)) {
  requestEntry(n, readEntryInvitation(invitation));
  return readEntryRequest(h, await entryRequestText(n));
}
export const reponse = async (h: LedgerStore) => (await entryReplyText(h))!.text;
export const approuver = (h: LedgerStore) => approveEntry(h, currentInvitation(h)!.asking!);

/** Entre par texte ; rend la réponse lue. */
export async function parTexte(hote: LedgerStore, n: LedgerStore, options: Partial<InviteOptions> = {}, name?: string): Promise<EntryReply> {
  const invitation = inviteToGroup(hote, { kind: 'appareil', withoutRelay: true, ...options });
  requestEntry(n, readEntryInvitation(invitation), { name });
  await readEntryRequest(hote, await entryRequestText(n));
  approuver(hote);
  const r = (await entryReplyText(hote))!;
  const reponse = await readEntryReply(n, r.text);
  r.delivered();
  return reponse;
}
export async function paquets(a: LedgerStore, b: LedgerStore) {
  await receiveBundleFile(b, (await makeBundleFile(a)).text);
  await receiveBundleFile(a, (await makeBundleFile(b)).text);
}

/** Entre par le relais, de l'invitation à l'accueil. */
export async function parRelais(hote: LedgerStore, n: LedgerStore, invitation: string): Promise<EntryReply> {
  requestEntry(n, readEntryInvitation(invitation), { relay: true });
  await pursueEntryThroughRelay(n);
  await serveEntryThroughRelay(hote);
  approuver(hote);
  await serveEntryThroughRelay(hote);
  return (await pursueEntryThroughRelay(n)).reply!;
}
/** Chacun se synchronise à son tour, assez de fois pour que tout soit su. */
export async function calmer(relais: RelaisDEssai, ...tous: LedgerStore[]) {
  for (let i = 0; i < 4; i++) for (const s of tous) await relaySync(s, { url: relais.adresse });
}

/** Des instances d'avant le groupe, reliées par ce relais, chacune avec une ligne à elle. */
export async function dAvant(relais: RelaisDEssai, ...sites: string[]): Promise<LedgerStore[]> {
  const tous = await Promise.all(sites.map((s) => instance(s)));
  for (const s of tous) {
    ecrire(s, `de ${s.siteId}`);
    setRelayAddress(s, relais.adresse);
  }
  await calmer(relais, ...tous);
  return tous;
}

/** Deux bouts d'un canal qui se coupe, et ce qui y est passé. */
export function canal(): { a: Transport; b: Transport; passes: Array<{ kid: string; v: number }>; couper(): void } {
  const [x, y] = memoryTransportPair();
  const passes: Array<{ kid: string; v: number }> = [];
  const fermes: Array<() => void> = [];
  const bout = (t: Transport): Transport => ({ ...t, send: (e) => (passes.push(e), t.send(JSON.parse(JSON.stringify(e)) as typeof e)), onClose: (cb) => void fermes.push(cb) });
  return { a: bout(x), b: bout(y), passes, couper: () => fermes.forEach((f) => f()) };
}
