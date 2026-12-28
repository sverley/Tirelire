/**
 * Entrer dans un groupe par le relais (#933) : ce que l'hôte et le nouveau y lisent et y déposent, chacun à son heure. Les
 * messages et ce que chacun retient sont dans `entree.ts` ; les requêtes, dans `relais.ts`. Le salon de rencontre, que donne le secret de l'invitation, ne porte
 * que la demande, puis la réponse, qui le ferme ; les données passent par le salon du jeu.
 */
import { showingConflicts, type ShowConflicts } from './sync.js';
import { announcedHere, openFormerDeposits, sealFormerNotice } from './avant-groupe.js';
import { TOO_RECENT_DEPOSIT_TEXT, type DepositsResult } from './depots.js';
import { applyReply, beginGroup, currentEntryRequest, currentInvitation, dejaTenuAilleurs, demandeEnCours, handedOver, identiteDe, invitationAuRelais, natureValable, noterDemande, nouvelleInvitation, openReply, peutCommencerOuInviter, peutInviter, receiveEntryRequest, repliesToHandOver, salonDeRencontre, sealEntryRequest, sealReply, type EntryReply, type EntryRequestView, type HeldElsewhere, type InvitationView, type InviteOptions } from './entree.js';
import { datasetKey, needsNewInvitation, openSigned, relayRoomAt, type RelayRoom } from './enveloppe.js';
import { instanceIdentity } from './identite.js';
import { relayAddress, relayAddressProblem } from './relais-choisi.js';
import { holdsMemberList } from './membres.js';
import { deposer, fermerAvec, lire, reglage, relaySync, RelayRoomClosed, tirerDuSalon, type Reglage, type RelayConfig } from './relais.js';
import { enterRoom } from './salons.js';
import { CLE_RELAIS_DEPOSE, newSiteId } from './sauvegarde.js';
import { FormatRefused, REFUSAL_MESSAGES, type LedgerStore } from './store.js';

/** Ce que partagent ces échanges. */
export interface EntryRelayOptions {
  redirect?: RelayConfig['redirect'];
  beforeSending?: RelayConfig['beforeSending'];
  name?: string | undefined;
  signal?: AbortSignal | undefined;
  /** Montre les conflits avant que rien ne s'écrive (#224). */
  show?: ShowConflicts | undefined;
  /** Reçoit ce que chaque lecture du salon du jeu a écrit, conflits compris : cela reste, même si la suite échoue (I10). */
  received?: ((reading: DepositsResult) => void) | undefined;
  /** De qui demande à entrer : l'application tient-elle déjà ce jeu ailleurs (#965) ? */
  held?: HeldElsewhere | undefined;
}

const RIEN_COMMENCE = 'Rien n’a commencé : ni clé neuve, ni invitation. Réessayez, ou continuez sans relais.';
const cleRemplacee = () => new FormatRefused('cle-remplacee', REFUSAL_MESSAGES['cle-remplacee']);
function adresseValable(url: string): void {
  const dit = relayAddressProblem(url);
  if (dit) throw new Error(dit);
}

/**
 * Commence le groupe d'un jeu qui a une clé et un relais : lit ce qui attend dans son salon, le ferme avec l'annonce, sous l'ancienne
 * clé et en `v: 1`, que lisent les appareils d'avant, et ne prend la clé neuve et la liste qu'ensuite. Si l'une des étapes manque, rien ne commence ; ce qui a
 * été lu reste acquis, et l'on peut réessayer. Sans clé ou sans relais, il commence sans rien envoyer.
 */
export async function beginGroupThroughRelay(store: LedgerStore, { redirect, beforeSending, name, signal, show, received }: EntryRelayOptions = {}): Promise<void> {
  if (holdsMemberList(store)) return;
  if (needsNewInvitation(store)) throw cleRemplacee();
  const key = datasetKey(store);
  const relay = relayAddress(store);
  if (!key || !relay) return beginGroup(store, { name });
  adresseValable(relay);
  const salon = relayRoomAt(store, relay);
  const init = reglage(signal, redirect, beforeSending);
  const continuer = () => {
    signal?.throwIfAborted();
    if (datasetKey(store) !== key || holdsMemberList(store)) throw new Error(`La clé a changé pendant l’échange. ${RIEN_COMMENCE}`);
  };
  const tirer = async (tout: boolean) => {
    const r = await tirerDuSalon(store, salon, tout, init, showingConflicts(store, show, signal), continuer, openFormerDeposits);
    received?.(r);
    if (r.keyReplaced) throw cleRemplacee();
    if (r.tooRecent) throw new FormatRefused('recent', `${TOO_RECENT_DEPOSIT_TEXT} ${RIEN_COMMENCE}`);
  };
  await tirer(false);
  const annonce = await sealFormerNotice(store, key, name);
  continuer();
  if ((await fermerAvec(salon, annonce, init, RIEN_COMMENCE)) === 'deja' && !(await annonceEstDIci(store, key, salon, init))) {
    // Une autre instance l'a fermé la première : la lire dit que la clé a été remplacée.
    await tirer(true);
    throw new RelayRoomClosed();
  }
  continuer();
  beginGroup(store, { name, closed: true });
}

/** Ce salon fermé porte-t-il l'annonce de cette instance : une fois précédente, dont la réponse n'est pas arrivée ? Le relais ne rend pas ses propres dépôts : elle se lit sous un autre nom. */
async function annonceEstDIci(store: LedgerStore, key: string, { url }: RelayRoom, init: Reglage): Promise<boolean> {
  const { records } = await lire({ url, site: newSiteId() }, 0, init);
  return announcedHere(store, key, records);
}

/**
 * Invite par ce relais. La première invitation commence le groupe. Tout l'état de l'instance est au salon du jeu avant que
 * l'invitation ne se rende : le nouveau aura tout, même si l'hôte s'est fermé.
 */
export async function inviteThroughRelay(store: LedgerStore, url: string, options: Pick<InviteOptions, 'kind' | 'appAddress' | 'deviceLost'> & EntryRelayOptions): Promise<string> {
  adresseValable(url);
  natureValable(options.kind);
  if (options.deviceLost) await commencerSansLAutre(store, url, options);
  else if (holdsMemberList(store)) peutInviter(store);
  await beginGroupThroughRelay(store, options);
  peutInviter(store);
  const salon = relayRoomAt(store, url);
  // Ce que l'instance y a déposé a pu expirer, en tout ou en partie : elle y redépose alors tout.
  const { latest, oldest } = await lire(salon, Number.MAX_SAFE_INTEGER, reglage(options.signal, options.redirect, options.beforeSending));
  if (latest > 0 && oldest !== 1)
    store.toutOuRien(() => {
      enterRoom(store, salon.url);
      store.setLocal(CLE_RELAIS_DEPOSE, undefined);
    });
  await synchroniserLeJeu(store, url, options);
  return nouvelleInvitation(store, { kind: options.kind, name: options.name, ...(options.appAddress ? { appAddress: options.appAddress } : {}), relay: url });
}

/** Commence le groupe d'un jeu d'avant dont l'autre appareil est perdu (#965), une fois sûr que ce relais répond : sinon rien ne commence, et l'on peut réessayer. */
async function commencerSansLAutre(store: LedgerStore, url: string, { name, signal, redirect, beforeSending }: EntryRelayOptions): Promise<void> {
  peutCommencerOuInviter(store, true);
  await lire(relayRoomAt(store, url), Number.MAX_SAFE_INTEGER, reglage(signal, redirect, beforeSending));
  signal?.throwIfAborted();
  beginGroup(store, { name, deviceLost: true });
}

async function synchroniserLeJeu(store: LedgerStore, url: string, { redirect, beforeSending, name, signal, show, received }: EntryRelayOptions, passing = false): Promise<void> {
  const r = await relaySync(store, { url, redirect, beforeSending, passing }, name, signal, received, true, undefined, show);
  if (r.standing) throw new FormatRefused(r.standing.status === 'removed' ? 'radie' : 'cle-remplacee', r.standing.text);
  if (r.keyReplaced) throw cleRemplacee();
}

/** Ce que l'hôte trouve au relais. `closed` : le nom de qui n'a pas pu recevoir sa réponse, parce qu'un autre avait fermé le salon de rencontre ; une nouvelle invitation le répare. */
export interface EntryRelayView {
  invitation?: InvitationView | undefined;
  closed: string[];
}

/**
 * Un passage de l'hôte au relais : remet les réponses données, un accueil seulement une fois la liste déposée au salon du jeu, puis lit qui
 * demande. À refaire tant que l'invitation est montrée ; interrompu, tout se reprend au suivant. Le relais des données reste ce qu'il est, à tout moment :
 * l'instance a pu quitter celui où une réponse attendait (#941).
 */
export async function serveEntryThroughRelay(store: LedgerStore, options: EntryRelayOptions = {}): Promise<EntryRelayView> {
  const init = reglage(options.signal, options.redirect, options.beforeSending);
  const { id } = instanceIdentity(store);
  const closed: string[] = [];
  let echec: { err: unknown } | undefined;
  for (const r of repliesToHandOver(store)) {
    if (!r.relay) continue;
    try {
      if (r.accepted) await synchroniserLeJeu(store, r.relay, options, true);
      const salon = salonDeRencontre(r.relay, r.secret, id);
      const cle = datasetKey(store);
      const reponse = await sealReply(store, r);
      options.signal?.throwIfAborted();
      if (datasetKey(store) !== cle) throw new Error('La clé a changé pendant l’échange : recommencez.');
      const suite = 'La réponse partira à l’essai suivant.';
      if ((await fermerAvec(salon, reponse, init, suite)) === 'deja' && !(await reponseEstDIci(r.secret, salon, id, init))) closed.push(r.name);
      handedOver(store, r);
    } catch (err) {
      options.signal?.throwIfAborted();
      echec ??= { err };
    }
  }
  const inv = invitationAuRelais(store);
  if (inv) {
    const { records } = await lire(salonDeRencontre(inv.relay, inv.secret, id), 0, init);
    for (const { envelope } of records)
      try {
        await receiveEntryRequest(store, envelope, true);
      } catch (err) {
        // Ni une demande, ni pour cette invitation : elle s'écarte.
        if (!(err instanceof FormatRefused)) throw err;
      }
  }
  if (echec) throw echec.err;
  return { invitation: currentInvitation(store), closed };
}

/** Ce salon fermé porte-t-il la réponse de l'hôte : une fois précédente, dont le relais n'a pas pu dire qu'il l'avait ? */
async function reponseEstDIci(secret: string, { url }: RelayRoom, id: string, init: Reglage): Promise<boolean> {
  const { records } = await lire({ url, site: newSiteId() }, 0, init);
  const auteurs = await Promise.all(records.map(({ envelope }) => openSigned(secret, envelope).then((s) => s.by, () => undefined)));
  return auteurs.includes(id);
}

/** Où en est le nouveau au relais. `closed` : le salon de rencontre est fermé sans réponse qui vaille (`ENTRY_ROOM_CLOSED_TEXT`). */
export interface EntryProgress {
  status: 'waiting' | 'answered' | 'closed';
  request?: EntryRequestView | undefined;
  reply?: EntryReply;
}

/**
 * Un passage du nouveau au relais : lit la réponse, et sinon dépose sa demande, si elle n'y est pas. À refaire jusqu'à la réponse. Accueilli, il
 * lui reste à synchroniser (`relaySync`) : toutes les données sont au salon du jeu, et l'hôte l'y verra arriver.
 */
export async function pursueEntryThroughRelay(store: LedgerStore, { redirect, beforeSending, signal, held }: Pick<EntryRelayOptions, 'redirect' | 'beforeSending' | 'signal' | 'held'> = {}): Promise<EntryProgress> {
  const d = demandeEnCours(store);
  if (!d?.relay) throw new FormatRefused('etranger', 'Aucune demande d’entrer par un relais n’est en cours sur cet appareil. Rien n’a changé.');
  const init = reglage(signal, redirect, beforeSending);
  const salon = salonDeRencontre(d.relay, d.secret, identiteDe(store, d).id);
  const continuer = () => {
    signal?.throwIfAborted();
    if (demandeEnCours(store)?.secret !== d.secret) throw new Error('La demande a été annulée pendant l’échange. Rien n’a changé.');
  };
  const chercher = async (): Promise<{ reply?: EntryReply; oldest?: number; generation?: string }> => {
    const { records, oldest, generation } = await lire(salon, 0, init);
    continuer();
    for (const { envelope } of records) {
      let lue: Awaited<ReturnType<typeof openReply>>;
      try {
        lue = await openReply(store, envelope);
      } catch (err) {
        if (!(err instanceof FormatRefused)) throw err;
        continue;
      }
      const tenu = await dejaTenuAilleurs(store, lue, held);
      continuer();
      return { reply: applyReply(store, lue, tenu) };
    }
    return { ...(oldest !== undefined ? { oldest } : {}), ...(generation !== undefined ? { generation } : {}) };
  };
  const vue = (status: 'waiting' | 'closed'): EntryProgress => ({ status, request: currentEntryRequest(store) });
  const { reply, oldest, generation } = await chercher();
  if (reply) return { status: 'answered', reply };
  const { deposited } = d;
  if (deposited && deposited.generation === generation && oldest !== undefined && oldest <= deposited.id) return vue('waiting');
  try {
    const envelope = await sealEntryRequest(store, d);
    continuer();
    noterDemande(store, d, { deposited: await deposer(salon, envelope, init) });
    return vue('waiting');
  } catch (err) {
    if (!(err instanceof RelayRoomClosed)) throw err;
    // La réponse a pu le fermer entre la lecture et le dépôt.
    const { reply: derniere } = await chercher();
    return derniere ? { status: 'answered', reply: derniere } : vue('closed');
  }
}
