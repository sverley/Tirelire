/**
 * L'invitation dans l'application (#740) : l'adresse qu'elle ouvre, et celle qui en porte une. Ce qui suit
 * « # » ne quitte jamais l'appareil : le navigateur ne l'envoie à aucun serveur (I7).
 */
import { INVITATION_HASH } from '@tirelire/core';
import { isNative } from './platform';

/** L'adresse porte-t-elle une invitation ? */
export const adressePorteUneInvitation = (hash: string): boolean => hash.startsWith(INVITATION_HASH);

/** L'adresse où l'application est servie ; vide si un autre appareil ne peut pas l'ouvrir (l'application Android). */
export function adresseDeLApplication(): string {
  if (isNative || typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return '';
  return location.origin + import.meta.env.BASE_URL;
}
