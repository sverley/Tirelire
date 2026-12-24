/**
 * Ce que l'écran Réglages règle (#561, D89, principe 13) : le début de la période budgétaire, le coussin
 * du compte principal, le pas d'arrondi des ordres permanents. Leurs bornes, leurs refus et leurs
 * messages sont ici, pour l'écran et pour la ligne de commande.
 */
import { cushionRefusal } from './ecran-comptes.js';
import type { Settings } from './model.js';

/** Les réglages que l'écran Réglages règle. */
export type ReglageDeLEcran = 'periodStartDay' | 'principalCushion' | 'orderRounding';

/** Ce qui est demandé : les seuls réglages nommés. `undefined` : une saisie qui ne se lit pas. */
export type DemandeDeReglages = { [K in ReglageDeLEcran]?: number | undefined };

/** Où les réglages se lisent et s'écrivent : le projet de l'écran, ou le fichier de la ligne de commande. */
export interface CibleDesReglages {
  readonly settings: Settings;
  setSetting(key: ReglageDeLEcran, value: number): void;
}

/** Un réglage écrit, avec sa valeur avant et après. */
export interface ReglageChange {
  setting: ReglageDeLEcran;
  before: number;
  after: number;
}

const entier = (v: number | undefined): v is number => Number.isSafeInteger(v);
const montant = (v: number | undefined, refus: (c: number) => string): number | string => (entier(v) ? refus(v) || v : 'Montant invalide.');

/** La valeur à écrire, ramenée à ses bornes, ou le message de son refus. */
const LIRE: Record<ReglageDeLEcran, (v: number | undefined) => number | string> = {
  periodStartDay: (v) => (Number.isInteger(v) ? Math.min(31, Math.max(1, v!)) : 'Le jour de début doit être un nombre entier.'),
  principalCushion: (v) => montant(v, cushionRefusal),
  orderRounding: (v) => montant(v, (c) => (c < 0 ? 'Montant invalide.' : '')),
};

/**
 * Règle ce qui est demandé, tout ou rien : un seul refus, et rien n'est écrit. Une valeur égale à
 * l'actuelle n'écrit rien. Rend ce qui a changé, ou le refus.
 */
export function regler(cible: CibleDesReglages, demande: DemandeDeReglages): { ok: true; changes: ReglageChange[] } | { ok: false; message: string } {
  const changes: ReglageChange[] = [];
  for (const setting of Object.keys(LIRE) as ReglageDeLEcran[]) {
    if (!(setting in demande)) continue;
    const after = LIRE[setting](demande[setting]);
    if (typeof after === 'string') return { ok: false, message: after };
    const before = cible.settings[setting];
    if (after !== before) changes.push({ setting, before, after });
  }
  for (const c of changes) cible.setSetting(c.setting, c.after);
  return { ok: true, changes };
}
