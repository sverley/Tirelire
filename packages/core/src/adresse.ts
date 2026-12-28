/**
 * L'adresse d'un service que l'application appelle (C3) : une page servie en HTTPS n'appelle qu'une adresse
 * en HTTPS, ou la machine même. Écrit pour tout service que l'utilisateur renseigne : le copilote (#614), et
 * le relais (#67).
 */

/** Les noms de la machine même, la seule qu'on appelle en HTTP : ceux que la page laisse joindre (`connect-src`, `apps/web/index.html`). */
export const MACHINE_MEME: readonly string[] = ['localhost', '127.0.0.1'];

/** Ce qui se dit de `http://[::1]` : c'est la machine même, mais aucune règle de page ne sait nommer une adresse IPv6. */
export const REFUS_IPV6 = 'Une page ne peut pas joindre http://[::1] : écrivez http://localhost à la place, avec le même port.';

/**
 * `invalid` : pas une adresse en `https://` ou `http://` ; `insecure` : en `http://` hors de la machine même ;
 * `ipv6` : en `http://[::1]`.
 */
export type AddressProblem = 'invalid' | 'insecure' | 'ipv6';

/**
 * L'adresse lue comme le navigateur la lira ; rien si ce n'en est pas une. Il corrigerait en silence un blanc,
 * un « \\ » ou un « / » manquant. Les blancs au bord sont tolérés.
 */
function lire(address: string): URL | undefined {
  const a = address.trim();
  return /^https?:\/\/[^\s/\\][^\s\\]*$/i.test(a) && URL.canParse(a) ? new URL(a) : undefined;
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
  if (url.protocol === 'https:' || isThisMachine(address)) return undefined;
  return url.hostname === '[::1]' ? 'ipv6' : 'insecure';
}
