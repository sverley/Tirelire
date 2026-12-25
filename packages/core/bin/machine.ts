/**
 * La machine où tourne la ligne de commande : son disque, ses chemins, et la racine du clone. Une page n'en a
 * pas : là, `#machine` (`package.json`) est `machine-page.ts`, et la table s'y charge sans module de Node
 * (#615, D89).
 */
import { fileURLToPath } from 'node:url';

export { readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
export { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';

/** La racine du clone du dépôt d'où la commande est lancée : aucun paquet ne s'y pose (D84). */
export const DEPOT = fileURLToPath(new URL('../../../', import.meta.url));
