/**
 * Le nom de cet appareil : une préférence de l'appareil, gardée par le navigateur, hors du fichier et de
 * ses exports (D58, #671). Réglages et Synchronisation montrent et enregistrent le même. Il accompagne les
 * échanges, pour que l'autre appareil dise avec qui il a échangé.
 */
const CLE = 'tirelire.deviceName';

export function nomDeLAppareil(): string {
  try {
    return localStorage.getItem(CLE) ?? '';
  } catch {
    return '';
  }
}

/** Enregistre le nom, et rend le message à montrer. */
export function nommerLAppareil(nom: string): string {
  try {
    localStorage.setItem(CLE, nom.trim());
    return 'Nom de l’appareil enregistré.';
  } catch {
    return 'Votre navigateur refuse d’enregistrer le nom de l’appareil.';
  }
}
