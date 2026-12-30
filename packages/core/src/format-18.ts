/**
 * La reprise d'un fichier au format 18, qu'aucune version numérotée n'a publié : des données ouvertes par une version de
 * développement de la `v0.7` y sont (#1052). Le format 19 n'y ajoute qu'un champ facultatif, `userLabel`, à l'action d'un
 * automatisme : chaque ligne garde tout ce qu'elle a, libellés de l'utilisateur compris, rien ne s'ajoute, et l'identité
 * du jeu reste la sienne. `docs/format-depot-sqlite.md` (« La reprise du format 18 ») le dit.
 */
import { LECTURE_FORMAT_17 } from './format-17.js';
import { TABLES } from './schema.js';
import type { FormatLu } from './verification.js';

export const FORMAT_18 = { format: 18, release: 'v0.7 en développement' } as const;

const OPERATIONS = TABLES['operations']!;
const USER_LABEL = OPERATIONS.columns.find((c) => c.col === 'user_label')!;

/** Le format 18, tel que la vérification le lit : le 17, et le libellé de l'utilisateur d'une opération (#1026). */
export const LECTURE_FORMAT_18: FormatLu = {
  ...LECTURE_FORMAT_17,
  tables: LECTURE_FORMAT_17.tables.map((t) => (t.name === OPERATIONS.name ? { ...t, columns: [...t.columns, USER_LABEL] } : t)),
};
