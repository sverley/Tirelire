/**
 * La page de retour (#1004) : `banque.html`, où Enable Banking ramène le navigateur après l'accord, et le lien par lequel
 * son bouton ouvre l'application Android (`src/page-de-retour`, `AndroidManifest.xml`).
 */

declare const __TIRELIRE_SITE_URL__: string | undefined;

/** L'adresse de la page de retour du site dont l'adresse est donnée ; rien sans adresse, ou si elle n'est pas en `https://` (C3). */
export function pageDeRetour(site: string | undefined): string | undefined {
  try {
    const u = new URL(site?.trim() ?? '');
    return u.protocol === 'https:' ? `${u.origin}${u.pathname.replace(/\/*$/, '/')}banque.html` : undefined;
  } catch {
    return undefined;
  }
}

/** Celle que cet APK propose : le site que sa construction a reçu (`TIRELIRE_SITE_URL`, `vite.config.ts`). */
export const RETOUR_PROPOSE = pageDeRetour(typeof __TIRELIRE_SITE_URL__ === 'undefined' ? undefined : __TIRELIRE_SITE_URL__);

/** L'adresse de retour que porte le lien `tirelire://banque?adresse=…` ; rien si le lien n'est pas celui-là. */
export function adresseDuLien(lien: string): string | undefined {
  try {
    const u = new URL(lien);
    return u.protocol === 'tirelire:' && u.hostname === 'banque' ? (u.searchParams.get('adresse') ?? '') : undefined;
  } catch {
    return undefined;
  }
}
