/**
 * L'adresse d'un service que l'application appelle (C3) : une page servie en HTTPS n'appelle qu'une adresse
 * en HTTPS, ou la machine même. Écrit pour tout service que l'utilisateur renseigne : le copilote (#614), et
 * le relais (#67).
 */

/** Les noms de la machine même, la seule qu'on appelle en HTTP (C3). */
const MACHINE_MEME = ['localhost', '127.0.0.1'];

/** `invalid` : pas une adresse en `https://` ou `http://` ; `insecure` : en `http://` hors de la machine même. */
export type AddressProblem = 'invalid' | 'insecure';

/** L'adresse lue comme le navigateur la lira ; rien si ce n'en est pas une. Il corrigerait en silence un blanc ou un « / » manquant. */
function lire(address: string): URL | undefined {
  const a = address.trim();
  return /^https?:\/\/[^\s/\\]\S*$/i.test(a) && URL.canParse(a) ? new URL(a) : undefined;
}

/** Cette adresse est-elle celle de la machine même ? */
export function isThisMachine(address: string): boolean {
  const url = lire(address);
  return !!url && MACHINE_MEME.includes(url.hostname);
}

/** Pourquoi l'application ne peut pas appeler cette adresse ; rien si elle le peut. */
export function addressProblem(address: string): AddressProblem | undefined {
  const url = lire(address);
  if (!url) return 'invalid';
  return url.protocol === 'https:' || isThisMachine(address) ? undefined : 'insecure';
}
