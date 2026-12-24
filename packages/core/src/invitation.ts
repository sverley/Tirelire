/**
 * L'invitation (D100, #740) : le texte qui fait rejoindre un jeu de données à un autre appareil,
 * `<adresse de l'application>#rejoindre=<base64url>`. Il code en JSON `{ v, dataset, name?, key, relay? }`.
 * Qui l'a peut lire et modifier toutes les données du jeu. L'identité d'un jeu ne se prend que par elle.
 */
import { datasetKey, fromBase64Url, isDatasetKey, isKeyReplaced, needsNewInvitation, newDatasetKey, toBase64Url } from './enveloppe.js';
import { estIdentiteDeJeu } from './ids.js';
import { requestUnanswered } from './depots.js';
import { CLE_DU_JEU, CLE_RELAIS_ADRESSE } from './sauvegarde.js';
import { FormatRefused, OtherDatasetRefused, REFUSAL_MESSAGES, type LedgerStore } from './store.js';
import { renewRequest } from './sync.js';

/** Version de l'invitation. */
const VERSION = 1;

/** Ce qui précède, dans une adresse, le texte codé d'une invitation. */
export const INVITATION_HASH = '#rejoindre=';

/** Ce que dit une invitation lue. */
export interface Invitation {
  /** L'identité du jeu de données à rejoindre. */
  dataset: string;
  /** Le nom de l'appareil qui invite. */
  name?: string;
  key: string;
  /** L'adresse du relais dont le jeu se sert. */
  relay?: string;
}

// ── L'adresse du relais ───────────────────────────────────────────────────────────────────────

/** L'adresse du relais que l'utilisateur a enregistrée pour ce jeu, dont il s'est servi, ou que l'invitation portait. */
export function relayAddress(store: LedgerStore): string | undefined {
  return store.getLocal(CLE_RELAIS_ADRESSE);
}

/** Retient l'adresse du relais, à côté du fichier ; vide, l'instance n'en a plus. */
export function setRelayAddress(store: LedgerStore, address: string): void {
  const a = address.trim() || undefined;
  if (a !== relayAddress(store)) store.setLocal(CLE_RELAIS_ADRESSE, a);
}

const estUneAdresse = (v: string) => /^https?:$/.test(URL.canParse(v) ? new URL(v).protocol : '');

// ── Inviter ───────────────────────────────────────────────────────────────────────────────────

/**
 * Le texte d'une invitation pour le jeu de l'instance. S'il n'a pas de clé, elle se tire au sort ici, et
 * nulle part ailleurs ; sinon l'invitation porte la même. `appAddress` : l'adresse de l'application ; sans
 * elle, le texte commence à « # ». Qui sait que sa clé a été remplacée n'invite plus avec elle : l'autre
 * appareil n'atteindrait plus personne (#742).
 */
export function createInvitation(store: LedgerStore, { name, appAddress = '' }: { name?: string | undefined; appAddress?: string } = {}): string {
  if (needsNewInvitation(store)) throw new FormatRefused('cle-remplacee', REFUSAL_MESSAGES['cle-remplacee']);
  let key = datasetKey(store);
  if (!key) store.setLocal(CLE_DU_JEU, (key = newDatasetKey()));
  const adresse = relayAddress(store);
  // Une adresse qui n'en est pas une ferait refuser toute l'invitation : elle ne part pas.
  const relay = adresse && estUneAdresse(adresse) ? adresse : undefined;
  const nom = name?.trim();
  const contenu = { v: VERSION, dataset: store.datasetId, ...(nom ? { name: nom } : {}), key, ...(relay ? { relay } : {}) };
  return appAddress.replace(/#.*$/s, '') + INVITATION_HASH + toBase64Url(new TextEncoder().encode(JSON.stringify(contenu)));
}

// ── Rejoindre ─────────────────────────────────────────────────────────────────────────────────

const ABIMEE = 'Cette invitation est incomplète ou abîmée : copiez-la de nouveau en entier, ou demandez-en une autre. Rien n’a changé sur cet appareil.';

const CLE_PERIMEE = 'Cette invitation porte une clé qui a été remplacée depuis. Demandez une nouvelle invitation. Rien n’a changé sur cet appareil.';

/**
 * Lit une invitation collée, avec ou sans l'adresse qui précède « # » ; les espaces et retours à la ligne
 * n'y comptent pas. Refuse (`FormatRefused`) ce qui n'en est pas une, sans rien changer ni redire le texte.
 */
export function readInvitation(texte: string): Invitation {
  const t = texte.replace(/\s+/g, '');
  const i = t.indexOf(INVITATION_HASH);
  if (i < 0) throw new FormatRefused('etranger', 'Ce texte n’est pas une invitation de Tirelire. Collez en entier celle que donne « Inviter un autre appareil » sur l’autre appareil. Rien n’a changé sur cet appareil.');
  const abimee = new FormatRefused('abime', ABIMEE);
  const octets = fromBase64Url(t.slice(i + INVITATION_HASH.length));
  let lu: unknown;
  try {
    lu = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(octets));
  } catch {
    throw abimee;
  }
  if (!lu || typeof lu !== 'object') throw abimee;
  const { v, dataset, name, key, relay } = lu as Record<string, unknown>;
  if (typeof v === 'number' && v > VERSION)
    throw new FormatRefused('recent', 'Cette invitation vient d’une version plus récente de Tirelire : mettez à jour Tirelire sur cet appareil, puis rejoignez. Rien n’a changé sur cet appareil.');
  if (v !== VERSION || !estIdentiteDeJeu(dataset) || !isDatasetKey(key)) throw abimee;
  if ((name !== undefined && typeof name !== 'string') || (relay !== undefined && !(typeof relay === 'string' && estUneAdresse(relay)))) throw abimee;
  return { dataset, ...(name ? { name } : {}), key, ...(relay ? { relay } : {}) };
}

/**
 * Ce que rejoindre fera ici : `key`, l'instance tient déjà ce jeu et en prend la clé ; `join`, elle est
 * vierge et entre dans le jeu ; `refused`, elle tient un autre jeu.
 */
export type InvitationEffect = 'key' | 'join' | 'refused';

/** Refuse (`FormatRefused`) une invitation dont l'instance sait la clé remplacée (#742) : elle ne mène plus à personne. */
export function invitationEffect(store: LedgerStore, invitation: Invitation): InvitationEffect {
  if (invitation.dataset === store.datasetId) {
    if (isKeyReplaced(store, invitation.key)) throw new FormatRefused('cle-remplacee', CLE_PERIMEE);
    return 'key';
  }
  return store.isBlank() ? 'join' : 'refused';
}

/** Ce que rejoindre fera, dit avant le geste. */
export function invitationEffectText(effect: InvitationEffect, invitation: Invitation): string {
  if (effect === 'refused') return REFUSAL_MESSAGES['autre-jeu'];
  const de = invitation.name ? ` de « ${invitation.name} »` : '';
  const relais = invitation.relay ? ` Il retiendra aussi l’adresse du relais : ${invitation.relay}.` : '';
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
