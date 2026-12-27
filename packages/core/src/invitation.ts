/**
 * L'invitation (D100, #740) : le texte qui fait rejoindre un jeu de données à un autre appareil,
 * `<adresse de l'application>#rejoindre=<base64url>`. Il code en JSON `{ v, dataset, name?, key, relay?, offer? }`.
 * Qui l'a peut lire et modifier toutes les données du jeu. L'identité d'un jeu ne se prend que par elle.
 *
 * Elle relie les deux appareils (#31) : par le relais qu'elle nomme, ou en direct par `offer`, à laquelle qui
 * rejoint rend une réponse (`createAnswer`). L'adresse d'un relais se juge ici (`relayAddressProblem`, C3).
 */
import { LIEU } from '#lieu';
import { datasetKey, isDatasetKey, isKeyReplaced, needsNewInvitation, newDatasetKey, openMessage, sealMessage } from './enveloppe.js';
import { estIdentiteDeJeu } from './ids.js';
import { RELAY_RETENTION_DAYS, requestUnanswered } from './depots.js';
import { CLE_DU_JEU, CLE_RELAIS_ADRESSE, CLE_SANS_RELAIS } from './sauvegarde.js';
import { FormatRefused, OtherDatasetRefused, REFUSAL_MESSAGES, type LedgerStore } from './store.js';
import { holdsMemberList } from './membres.js';
import { noteArrival, renewRequest } from './sync.js';
import { ANSWER_HASH, decoder, empreinteDe, enTexte, INVITATION_HASH } from './texte-code.js';

export { ANSWER_HASH, INVITATION_HASH };

/** Version de l'invitation. */
const VERSION = 1;

/** Ce que dit une invitation lue. */
export interface Invitation {
  /** L'identité du jeu de données à rejoindre. */
  dataset: string;
  /** Le nom de l'appareil qui invite. */
  name?: string;
  key: string;
  /** L'adresse du relais dont le jeu se sert. */
  relay?: string;
  /** L'invitation portait une adresse de relais qui ne peut pas servir : elle est écartée, et voici pourquoi. */
  relayRefused?: string;
  /** De quoi se connecter en direct à l'appareil qui invite, tant qu'il reste ouvert. */
  offer?: string;
}

// ── L'adresse du relais ───────────────────────────────────────────────────────────────────────

/** Les seules machines qu'une page servie en HTTPS peut appeler en HTTP. */
const ICI = ['localhost', '127.0.0.1', '[::1]'];

/** Pourquoi cette adresse ne peut pas être celle d'un relais, et quoi corriger ; rien si elle le peut (C3, #67). */
export function relayAddressProblem(address: string): string | undefined {
  const url = URL.canParse(address.trim()) ? new URL(address.trim()) : undefined;
  if (url?.protocol === 'https:' || (url?.protocol === 'http:' && ICI.includes(url.hostname))) return undefined;
  return url?.protocol === 'http:'
    ? 'Cette adresse commence par http:// : le navigateur bloquerait l’échange. Utilisez une adresse en https://.'
    : 'Cette adresse n’est pas celle d’un site : elle commence par https://, comme https://maison.exemple.fr/tirelire.';
}

/** Ce qui se dit avant qu'un appareil dépose à cette adresse : ce qui y part, ce que le serveur voit, et ce qu'il ne voit jamais (principe 5.2, I7). */
export function relayWarning(address: string): string[] {
  return [
    `Vos données seront déposées, chiffrées, ${address.trim() ? `à l’adresse ${address.trim()}` : 'à l’adresse du relais'}. Elles en sont effacées après ${RELAY_RETENTION_DAYS} jours.`,
    'Ce que le serveur voit : un nom de salon tiré de la clé, un numéro par appareil, l’adresse internet des appareils, la date et la taille de chaque dépôt.',
    'Ce qu’il ne voit jamais : vos données, le nom des appareils et la clé.',
  ];
}

/** L'adresse du relais que l'utilisateur a choisi pour ce jeu, ou que portait l'invitation avec laquelle il a rejoint. */
export function relayAddress(store: LedgerStore): string | undefined {
  return store.getLocal(CLE_RELAIS_ADRESSE);
}

/** Retient l'adresse du relais, à côté du fichier ; vide, l'instance n'en a plus, et rien n'est choisi. */
export function setRelayAddress(store: LedgerStore, address: string): void {
  const a = address.trim() || undefined;
  store.toutOuRien(() => {
    store.setLocal(CLE_RELAIS_ADRESSE, a);
    store.setLocal(CLE_SANS_RELAIS, undefined);
  });
}

/** L'utilisateur a-t-il choisi de relier ce jeu sans relais ? Ni ce choix ni une adresse : rien n'est encore choisi. */
export function relayDeclined(store: LedgerStore): boolean {
  return store.getLocal(CLE_SANS_RELAIS) !== undefined;
}

/** Relier ce jeu sans relais, ou cesser de s'en servir : l'instance oublie son adresse, et rien n'y part plus. */
export function declineRelay(store: LedgerStore): void {
  store.toutOuRien(() => {
    setRelayAddress(store, '');
    store.setLocal(CLE_SANS_RELAIS, 'oui');
  });
}

/** Ce qui se dit une fois le relais arrêté. */
export const RELAY_STOPPED_TEXT = `Le relais est arrêté : plus rien n’y part. Ce que cet appareil y a déposé s’effacera de lui-même, ${RELAY_RETENTION_DAYS} jours après son dépôt.`;

/** Ce qui se propose à qui arrête le relais (#913). */
export const RELAY_ERASE_OFFER = `Ce que vos appareils ont déposé au relais y reste jusqu’à ${RELAY_RETENTION_DAYS} jours. En l’arrêtant, vous pouvez le lui faire effacer aussitôt : cela vaut pour tous les appareils de ces données, qui les gardent toutes.`;

/** Ce qui se dit une fois le relais arrêté, selon qu'il a effacé ou non ce qu'il gardait (#913). */
export function relayStoppedText(erased: boolean): string {
  return erased
    ? 'Le relais est arrêté, et ce qu’il gardait de ces données est effacé. Vos appareils gardent toutes leurs données.'
    : `Le relais est arrêté : plus rien n’y part d’ici. Il n’a pas confirmé l’effacement : ce qu’il garde encore s’effacera de lui-même au bout de ${RELAY_RETENTION_DAYS} jours.`;
}

// ── Inviter ───────────────────────────────────────────────────────────────────────────────────

/**
 * Le texte d'une invitation pour le jeu de l'instance. S'il n'a pas de clé, elle se tire au sort ici, et
 * nulle part ailleurs ; sinon l'invitation porte la même. `appAddress` : l'adresse de l'application ; sans
 * elle, le texte commence à « # ». Qui sait que sa clé a été remplacée n'invite plus avec elle : l'autre
 * appareil n'atteindrait plus personne (#742). `offer` relie en direct : l'invitation ne porte alors pas de relais.
 */
export function createInvitation(store: LedgerStore, { name, appAddress = '', offer }: { name?: string | undefined; appAddress?: string; offer?: string | undefined } = {}): string {
  if (needsNewInvitation(store)) throw new FormatRefused('cle-remplacee', REFUSAL_MESSAGES['cle-remplacee']);
  // Dans un groupe, on entre par approbation : la clé ne passe jamais dans une invitation (#933).
  if (holdsMemberList(store)) throw new FormatRefused('ancien', DANS_UN_GROUPE);
  let key = datasetKey(store);
  if (!key) store.setLocal(CLE_DU_JEU, (key = newDatasetKey()));
  const adresse = relayAddress(store);
  // Une adresse qui ne peut pas servir ne part pas.
  const relay = adresse && !offer && !relayAddressProblem(adresse) ? adresse : undefined;
  const nom = name?.trim();
  const contenu = { v: VERSION, dataset: store.datasetId, ...(nom ? { name: nom } : {}), key, ...(relay ? { relay } : {}), ...(offer ? { offer } : {}) };
  return enTexte(INVITATION_HASH, contenu, appAddress);
}

// ── Rejoindre ─────────────────────────────────────────────────────────────────────────────────

const ABIMEE = 'Cette invitation est incomplète ou abîmée : copiez-la de nouveau en entier, ou demandez-en une autre. Rien n’a changé sur cet appareil.';

const DANS_UN_GROUPE = 'Ces appareils font entrer un autre appareil en l’approuvant, et une invitation qui porte la clé n’y sert plus. Mettez à jour Tirelire sur les deux appareils, puis refaites une invitation. Rien n’a changé.';

const CLE_PERIMEE = 'Cette invitation porte une clé qui a été remplacée depuis. Demandez une nouvelle invitation. Rien n’a changé sur cet appareil.';

/**
 * Lit une invitation collée, avec ou sans l'adresse qui précède « # » ; les espaces et retours à la ligne
 * n'y comptent pas. Refuse (`FormatRefused`) ce qui n'en est pas une, sans rien changer ni redire le texte.
 */
export function readInvitation(texte: string): Invitation {
  const code = decoder(INVITATION_HASH, texte);
  if (!code) throw new FormatRefused('etranger', 'Ce texte n’est pas une invitation de Tirelire. Collez en entier celle que donne « Inviter un autre appareil » sur l’autre appareil. Rien n’a changé sur cet appareil.');
  const abimee = new FormatRefused('abime', ABIMEE);
  const { lu } = code;
  if (!lu || typeof lu !== 'object') throw abimee;
  const { v, dataset, name, key, relay, offer } = lu as Record<string, unknown>;
  if (typeof v === 'number' && v > VERSION)
    throw new FormatRefused('recent', `Cette invitation vient d’une version plus récente de Tirelire : ${LIEU.mettezAJour}, puis rejoignez. Rien n’a changé sur cet appareil.`);
  if (v !== VERSION || !estIdentiteDeJeu(dataset) || !isDatasetKey(key)) throw abimee;
  if (name !== undefined && typeof name !== 'string') throw abimee;
  const relayRefused = relay === undefined ? undefined : relayAddressProblem(String(relay));
  return {
    dataset,
    ...(name ? { name } : {}),
    key,
    ...(relayRefused ? { relayRefused } : typeof relay === 'string' ? { relay } : {}),
    ...(offer && typeof offer === 'string' ? { offer } : {}),
  };
}

/**
 * Ce que rejoindre fera ici : `key`, l'instance tient déjà ce jeu et en prend la clé ; `join`, elle est
 * vierge et entre dans le jeu ; `refused`, elle tient un autre jeu. L'application qui peut tenir plusieurs jeux
 * (#299) ne refuse pas : `other`, elle en tient déjà une instance, qui s'ouvre et prend la clé ; `beside`, elle ne
 * le tient pas, et l'ouvre à côté.
 */
export type InvitationEffect = 'key' | 'join' | 'refused' | 'other' | 'beside';

/**
 * Refuse (`FormatRefused`) une invitation dont l'instance sait la clé remplacée (#742) : elle ne mène plus à
 * personne ; et, si elle tient une liste de membres, une qui porte une clé à prendre ici (#933). `others` : les identités des autres jeux que l'application tient ; sans lui, un fichier seul, qui ne
 * peut rien ouvrir à côté de lui.
 */
export function invitationEffect(store: LedgerStore, invitation: Invitation, others?: readonly string[]): InvitationEffect {
  const effect = datasetEffect(store, invitation.dataset, others);
  if ((effect === 'key' || effect === 'join') && holdsMemberList(store)) throw new FormatRefused('ancien', DANS_UN_GROUPE);
  if (effect === 'key' && isKeyReplaced(store, invitation.key)) throw new FormatRefused('cle-remplacee', CLE_PERIMEE);
  return effect;
}

/** Ce qu'entrer dans ce jeu ferait ici, quelle que soit la version de l'invitation. */
export function datasetEffect(store: LedgerStore, dataset: string, others?: readonly string[]): InvitationEffect {
  if (dataset === store.datasetId) return 'key';
  if (others?.includes(dataset)) return 'other';
  if (store.isBlank()) return 'join';
  return others ? 'beside' : 'refused';
}

/** L'instance tient-elle déjà ce jeu, avec cette clé ? Rejoindre n'est alors qu'une synchronisation de plus. */
export function holdsInvitation(store: LedgerStore, invitation: Invitation): boolean {
  return invitation.dataset === store.datasetId && invitation.key === datasetKey(store);
}

/**
 * L'invitation fait-elle prendre une autre clé au jeu de l'instance (#781) ? Faux pour un autre jeu, pour une
 * instance sans clé, et pour une clé qu'elle sait déjà remplacée : son salon porte l'annonce (#742). Elle se
 * demande avant de rejoindre.
 */
export function replacesKey(store: LedgerStore, invitation: Invitation): boolean {
  const key = datasetKey(store);
  return invitation.dataset === store.datasetId && key !== undefined && invitation.key !== key && !needsNewInvitation(store);
}

const APPAREILS_A_REINVITER = 'Un appareil qui garde l’ancienne ne se synchronisera plus avec celui-ci, et ne le saura pas toujours.';

/** Ce que l'invitation ajoute, avant de rejoindre, quand elle fait prendre une autre clé (#781). */
export const KEY_REPLACEMENT_WARNING = `Elle remplace la clé qu’avait cet appareil. ${APPAREILS_A_REINVITER} S’il y en a, invitez-les de nouveau après avoir rejoint : leurs données sont gardées.`;

/** Ce qui se dit une fois l'autre clé prise, à qui peut réinviter (#781). */
export const KEY_REPLACED_NOTICE = `La clé de ces données a changé sur cet appareil. ${APPAREILS_A_REINVITER} S’il y en a, invitez-les de nouveau depuis celui-ci : leurs données sont gardées.`;

/**
 * Ce que rejoindre fera, dit avant le geste. `replaces` : l'instance y prendra une autre clé (`replacesKey`). `syncs` : l'instance se synchronise aussitôt, par le relais ou en
 * direct (#31) ; sans lui, elle prend la clé et rien ne part. `held` : elle tient déjà ce jeu et cette clé.
 * `heldName` : le nom, sur cet appareil, de l'autre jeu tenu (`other`).
 */
export function invitationEffectText(effect: InvitationEffect, invitation: Pick<Invitation, 'name' | 'relay' | 'relayRefused'>, { replaces = false, ...options }: { syncs?: boolean; held?: boolean; heldName?: string; replaces?: boolean } = {}): string {
  const dit = effectText(effect, invitation, options);
  return replaces ? `${dit} ${KEY_REPLACEMENT_WARNING}` : dit;
}

function effectText(effect: InvitationEffect, invitation: Pick<Invitation, 'name' | 'relay' | 'relayRefused'>, { syncs = false, held = false, heldName }: { syncs?: boolean; held?: boolean; heldName?: string }): string {
  if (effect === 'refused') return REFUSAL_MESSAGES['autre-jeu'];
  const de = invitation.name ? ` de « ${invitation.name} »` : '';
  const relais = invitation.relay ? ` Il retiendra aussi l’adresse du relais : ${invitation.relay}.` : invitation.relayRefused ? ` L’adresse du relais que porte l’invitation est écartée. ${invitation.relayRefused}` : '';
  if (effect === 'other')
    return `Cette invitation est pour un autre jeu de données, que cet appareil tient déjà${heldName ? ` : « ${heldName} »` : ''}. Il s’ouvrira et prendra la clé${syncs ? ', puis les deux appareils échangeront leurs changements' : ''}. Aucune de vos données n’est remplacée, et le jeu ouvert maintenant ne change pas.${syncs ? '' : `${relais} Rien ne sera envoyé.`}`;
  if (effect === 'beside')
    return `Cette invitation est pour un autre jeu de données${de} : il s’ouvrira à côté de celui-ci, qui ne change pas. ${syncs ? 'Ses données viendront de l’autre appareil.' : `Ses données viendront à la première synchronisation.${relais} Rien ne sera envoyé.`}`;
  if (syncs) {
    if (held) return `Cet appareil tient déjà le jeu de données${de} : les deux appareils échangeront leurs changements. Vos données ne sont pas remplacées.`;
    return effect === 'key'
      ? `Cet appareil tient déjà le jeu de données${de} : il en prendra la clé, puis les deux appareils échangeront leurs changements. Vos données ne sont pas remplacées.`
      : `Cet appareil n’a encore aucune donnée : il rejoindra le jeu de données${de}, puis en recevra les données.`;
  }
  return effect === 'key'
    ? `Cet appareil tient déjà le jeu de données${de} : il en prendra la clé, sans changer aucune de vos données.${relais} Rien ne sera envoyé.`
    : `Cet appareil n’a encore aucune donnée : il rejoindra le jeu de données${de}. Les données viendront à la première synchronisation.${relais} Rien ne sera envoyé.`;
}

/**
 * Rejoint le jeu de l'invitation, d'un trait ou pas du tout ; refuse s'il en est un autre et que l'instance
 * n'est pas vierge. Une clé différente fait repartir de zéro ce que l'instance retient du relais ; la même, elle,
 * redépose une demande restée sans réponse au-delà de la durée de garde du relais (#742).
 */
export function joinWithInvitation(store: LedgerStore, invitation: Invitation): InvitationEffect {
  const effect = invitationEffect(store, invitation);
  if (effect === 'refused') throw new OtherDatasetRefused();
  store.toutOuRien(() => {
    store.joinDataset(invitation.dataset, invitation.key);
    if (requestUnanswered(store)) renewRequest(store);
    if (invitation.relay) setRelayAddress(store, invitation.relay);
  });
  return effect;
}

/**
 * Rejoint, puis se synchronisera par le relais que porte l'invitation : « Rejoindre », avertissement affiché
 * (#31). Sa demande se déposera même s'il ne lui manque rien : c'est à elle que l'autre la verra arriver.
 */
export function joinThroughRelay(store: LedgerStore, invitation: Invitation & { relay: string }): InvitationEffect {
  return store.toutOuRien(() => {
    const effect = joinWithInvitation(store, invitation);
    noteArrival(store);
    return effect;
  });
}

/** Rejoint sans le relais que porte l'invitation : l'instance ne le retient pas, et n'en a plus. */
export function joinWithoutRelay(store: LedgerStore, { relay: _relais, ...invitation }: Invitation): InvitationEffect {
  return store.toutOuRien(() => {
    const effect = joinWithInvitation(store, invitation);
    declineRelay(store);
    return effect;
  });
}

// ── La réponse, en direct (#31) ───────────────────────────────────────────────────────────────

/**
 * Le texte de la réponse à une invitation qui porte `offer` : `#reponse=<base64url>`, qui code en JSON une
 * enveloppe fermée avec la clé du jeu. Elle dit à quelle offre elle répond.
 */
export async function createAnswer(store: LedgerStore, offer: string, answer: string): Promise<string> {
  const enveloppe = await sealMessage(store, { type: 'reponse', offer: empreinteDe(offer), answer });
  return enTexte(ANSWER_HASH, enveloppe);
}

const REPONSE_ABIMEE = 'Cette réponse est incomplète ou abîmée : copiez-la de nouveau en entier, ou scannez-la de nouveau.';
const AUTRE_INVITATION = 'Cette réponse a été faite pour une autre invitation. Sur l’autre appareil, ouvrez l’invitation affichée ici, puis rendez sa réponse.';

/** De quoi se connecter à qui a répondu à cette offre. Refuse (`FormatRefused`) toute autre réponse, en le disant. */
export async function readAnswer(store: LedgerStore, offer: string, texte: string): Promise<string> {
  const code = decoder(ANSWER_HASH, texte);
  if (!code) throw new FormatRefused('etranger', 'Ce texte n’est pas la réponse de l’autre appareil. Collez en entier celle qu’il montre après « Rejoindre ».');
  if (code.lu === undefined) throw new FormatRefused('abime', REPONSE_ABIMEE);
  let lu: { type?: unknown; offer?: unknown; answer?: unknown } | null;
  try {
    lu = (await openMessage(store, code.lu)) as typeof lu;
  } catch (err) {
    if (err instanceof FormatRefused && err.reason === 'autre-cle') throw new FormatRefused('autre-cle', AUTRE_INVITATION);
    // Qui n'est pas du groupe, ou ne signe pas ce qu'il envoie, est à faire approuver (#932).
    if (err instanceof FormatRefused && (['recent', 'inconnu'].includes(err.reason) || (err.reason === 'ancien' && holdsMemberList(store)))) throw err;
    throw new FormatRefused('abime', REPONSE_ABIMEE);
  }
  if (lu?.type !== 'reponse' || typeof lu.answer !== 'string') throw new FormatRefused('abime', REPONSE_ABIMEE);
  if (lu.offer !== empreinteDe(offer)) throw new FormatRefused('etranger', AUTRE_INVITATION);
  return lu.answer;
}
