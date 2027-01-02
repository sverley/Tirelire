/**
 * La reprise d'un fichier au format 19, qu'aucune version numérotée n'a publié : des données ouvertes par une version de
 * développement de la `v0.7` y sont (#1098). Le format 20 n'y ajoute que des valeurs facultatives : les étiquettes et le
 * numéro de chèque d'une opération, trois colonnes d'un profil d'import, et la valeur vide d'un compte ignoré. Chaque ligne
 * garde tout ce qu'elle a, rien ne s'ajoute, et l'identité du jeu reste la sienne. `docs/format-depot-sqlite.md` (« La
 * reprise du format 19 ») le dit.
 */
import { ACTION } from './formes.js';
import { LECTURE_FORMAT_18 } from './format-18.js';
import type { FormatLu } from './verification.js';

export const FORMAT_19 = { format: 19, release: 'v0.7 en développement' } as const;

/** Le format 19, tel que la vérification le lit : le 18, et le libellé que donne l'action d'un automatisme (#1052). */
export const LECTURE_FORMAT_19: FormatLu = {
  ...LECTURE_FORMAT_18,
  tables: LECTURE_FORMAT_18.tables.map((t) => ({ ...t, columns: t.columns.map((c) => (c.col === 'action' ? { ...c, shape: ACTION } : c)) })),
};
