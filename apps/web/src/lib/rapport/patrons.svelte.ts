/**
 * Les patrons que l'écran du rapport offre (#629, point 10) : ceux de l'utilisateur d'abord, puis ceux de
 * l'application, hors ceux qui demandent un périmètre, que l'écran ne sait pas encore donner (dette : #631). Les premiers sont vides tant que l'application n'en enregistre pas (dette : #630).
 *
 * Le dernier patron affiché est un choix de l'instance (point 11) : il reste sur l'appareil, à côté du fichier,
 * et ne va ni dans le fichier, ni dans ce qui se synchronise ou se sauvegarde.
 */
import { REPORT_PATTERNS, SCOPED_REPORT_PATTERNS, type ReportPattern } from '@tirelire/core';

export const patrons = $state<{ miens: readonly ReportPattern[]; livres: readonly ReportPattern[] }>({ miens: [], livres: REPORT_PATTERNS.filter((p) => !SCOPED_REPORT_PATTERNS.has(p.id)) });

const CLE = 'tirelire.dernierPatron';

/** Le dernier patron affiché, si l'appareil l'a gardé. */
export function dernierPatron(): string | undefined {
  try {
    return localStorage.getItem(CLE) ?? undefined;
  } catch {
    return undefined;
  }
}

export function noterLePatron(id: string): void {
  try {
    localStorage.setItem(CLE, id);
  } catch {
    // L'appareil ne garde rien : le rapport s'ouvrira sur le patron général.
  }
}
