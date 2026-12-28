/**
 * Le relais d'un jeu : quelle adresse peut l'être (C3), celle que l'utilisateur a choisie ou son choix de s'en passer, et ce qui se dit
 * avant qu'un appareil y dépose et une fois qu'il est arrêté (I7). Ce qui s'y échange est dans `relais.ts`.
 */
import { CLE_RELAIS_ADRESSE, CLE_SANS_RELAIS } from './sauvegarde.js';
import type { LedgerStore } from './store.js';

/**
 * La durée de garde du relais, en jours (#673), la même dans `apps/relay/server.mjs` et
 * `apps/hebergement/serveur/relais.php`. Une demande restée sans réponse plus longtemps a pu être
 * effacée, comme l'annonce d'une clé remplacée.
 */
export const RELAY_RETENTION_DAYS = 90;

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
