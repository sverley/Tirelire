/**
 * Les formats d'avant que l'ouverture d'un fichier reprend (D30) : ceux des versions publiées, et les
 * 18 et 19, que des versions de développement ont écrits (#1052, #1098). Chacun a son module, qui dit
 * comment il se lit et ce qu'il devient ; ici, lequel est-ce, et comment il se nomme, à l'écran comme à la ligne de commande.
 */
import { convertir, FORMAT_11, LECTURE_FORMAT_11 } from './format-11.js';
import { FORMAT_17, LECTURE_FORMAT_17 } from './format-17.js';
import { FORMAT_18, LECTURE_FORMAT_18 } from './format-18.js';
import { FORMAT_19, LECTURE_FORMAT_19 } from './format-19.js';
import type { FormatLu, Lecture } from './verification.js';

/** Un format d'avant, et les versions qui l'écrivaient. */
export interface FormerFormat {
  format: number;
  release: string;
}

/** `sameRows` : une ligne de ce format est, telle quelle, une ligne de celui d'aujourd'hui. */
const REPRISES: ReadonlyArray<{ de: FormerFormat; lu: FormatLu; sameRows?: true; convertir: (lue: Lecture) => { lecture: Lecture; devices?: string[] } }> = [
  // Une ligne du format 19 est une ligne de celui d'aujourd'hui sans étiquettes ni numéro de chèque ; une du 18, sans libellé dans une action non plus ; une du 17, sans libellé de l'utilisateur non plus sur une opération.
  { de: FORMAT_19, lu: LECTURE_FORMAT_19, sameRows: true, convertir: (lecture) => ({ lecture }) },
  { de: FORMAT_18, lu: LECTURE_FORMAT_18, sameRows: true, convertir: (lecture) => ({ lecture }) },
  { de: FORMAT_17, lu: LECTURE_FORMAT_17, sameRows: true, convertir: (lecture) => ({ lecture }) },
  { de: FORMAT_11, lu: LECTURE_FORMAT_11, convertir },
];

/** Les formats d'avant qui se reprennent, du plus récent au plus ancien. */
export const FORMER_FORMATS: readonly FormerFormat[] = REPRISES.map((r) => r.de);

/** Comment se reprend un fichier de ce format ; rien s'il n'est pas de ceux qui se reprennent. */
export const repriseDe = (format: number) => REPRISES.find((r) => r.de.format === format);

const celui = ({ release }: FormerFormat) => `celui de Tirelire ${release}`;

/** Le format d'un fichier ou de ce que garde le navigateur ; la préposition en fait partie, « est au format… ». */
export const formerOrigin = (f: FormerFormat): string => `au format ${f.format}, ${celui(f)}`;

/** Les formats d'avant, après celui de cette version : « , le 19, celui de…, le 18, celui de…, le 17, celui de…, et le 11, celui de Tirelire v0.4 ». */
export const formerFormatsText = (): string => FORMER_FORMATS.map((f, i) => `${i === FORMER_FORMATS.length - 1 ? ', et' : ','} le ${f.format}, ${celui(f)}`).join('');
