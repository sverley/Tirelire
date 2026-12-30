/**
 * Les formats d'avant que l'ouverture d'un fichier reprend (D30) : ceux des versions publiées. Chacun a son module, qui dit
 * comment il se lit et ce qu'il devient ; ici, lequel est-ce, et comment il se nomme, à l'écran comme à la ligne de commande.
 */
import { convertir, FORMAT_11, LECTURE_FORMAT_11 } from './format-11.js';
import { FORMAT_17, LECTURE_FORMAT_17 } from './format-17.js';
import type { FormatLu, Lecture } from './verification.js';

/** Un format d'avant, et les versions numérotées qui l'écrivaient. */
export interface FormerFormat {
  format: number;
  release: string;
}

/** `sameRows` : une ligne de ce format est, telle quelle, une ligne de celui d'aujourd'hui. */
const REPRISES: ReadonlyArray<{ de: FormerFormat; lu: FormatLu; sameRows?: true; convertir: (lue: Lecture) => { lecture: Lecture; devices?: string[] } }> = [
  // Une ligne du format 17 est une ligne de celui d'aujourd'hui sans libellé de l'utilisateur, ni sur une opération, ni dans une action.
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

/** Les formats d'avant, après celui de cette version : « , le 17, celui de Tirelire v0.5 et v0.6, et le 11, celui de Tirelire v0.4 ». */
export const formerFormatsText = (): string => FORMER_FORMATS.map((f, i) => `${i === FORMER_FORMATS.length - 1 ? ', et' : ','} le ${f.format}, ${celui(f)}`).join('');
