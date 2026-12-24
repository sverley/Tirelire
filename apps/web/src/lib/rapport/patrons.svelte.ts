/**
 * Les patrons que l'écran du rapport offre (#629, point 10 ; #631, point 1) : ceux du fichier d'abord, par ordre
 * alphabétique, puis ceux que l'application fournit, le général d'abord.
 *
 * Le dernier patron affiché est un choix de l'instance (#629, point 11) : il reste sur l'appareil, à côté du fichier,
 * et ne va ni dans le fichier, ni dans ce qui se synchronise ou se sauvegarde.
 */
import { REPORT_PATTERNS, reportPatterns, type ReportPattern } from '@tirelire/core';
import { app } from '../state.svelte';
import type { BlocsDePatron } from './brouillonDePatron';

/** La liste se lit du projet ; un test peut en donner une autre. */
class Patrons {
  #miens = $state<readonly ReportPattern[]>();
  #livres = $state<readonly ReportPattern[]>(REPORT_PATTERNS);

  get miens(): readonly ReportPattern[] {
    return this.#miens ?? reportPatterns(app.ledger).filter((p) => p.origin!.kind !== 'provided');
  }
  set miens(liste: readonly ReportPattern[]) {
    this.#miens = liste;
  }
  get livres(): readonly ReportPattern[] {
    return this.#livres;
  }
  set livres(liste: readonly ReportPattern[]) {
    this.#livres = liste;
  }
}

export const patrons = new Patrons();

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

const OUVERTURE = 'tirelire.patronDOuverture';
const VUS = 'tirelire.blocsVus.';

function lire(cle: string): string | undefined {
  try {
    return localStorage.getItem(cle) ?? undefined;
  } catch {
    return undefined;
  }
}
function ecrire(cle: string, valeur: string | undefined): void {
  try {
    if (valeur === undefined) localStorage.removeItem(cle);
    else localStorage.setItem(cle, valeur);
  } catch {
    // L'appareil ne garde rien.
  }
}

/** Le patron sur lequel le rapport s'ouvre (#733, point 11) : un choix de l'appareil, à côté du fichier. */
class Ouverture {
  #id = $state<string | undefined>(undefined);
  #lu = false;
  get id(): string | undefined {
    return this.#lu ? this.#id : lire(OUVERTURE);
  }
  set id(id: string | undefined) {
    ecrire(OUVERTURE, id);
    this.#lu = true;
    this.#id = id;
  }
  /** Relit ce que l'appareil garde : au montage du rapport. */
  relire(): void {
    this.#id = lire(OUVERTURE);
    this.#lu = true;
  }
}
export const ouverture = new Ouverture();

/** Les blocs qu'un patron lié montrait la dernière fois sur cet appareil (#733, point 12). */
export function blocsVus(id: string): BlocsDePatron | undefined {
  try {
    const v: unknown = JSON.parse(lire(VUS + id) ?? 'null');
    return Array.isArray(v) ? (v as BlocsDePatron) : undefined;
  } catch {
    return undefined;
  }
}
export const noterLesBlocs = (id: string, blocs: BlocsDePatron): void => ecrire(VUS + id, JSON.stringify(blocs));
