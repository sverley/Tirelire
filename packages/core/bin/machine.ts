/**
 * La machine où tourne la ligne de commande : son disque, ses chemins, et la racine du clone. L'archive
 * livrée à un LLM extérieur a la sienne (`machine-archive.ts`, D105). Une page n'en a pas : là, `#machine` (`package.json`) est `machine-page.ts`, et la table s'y charge sans module de Node
 * (#615, D89).
 */
import { fileURLToPath } from 'node:url';

export { readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
export { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';

/** La racine du clone du dépôt d'où la commande est lancée : aucun paquet ne s'y pose (D84). */
export const DEPOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Le dossier d'où la commande est appelée : celui que pnpm garde dans `INIT_CWD`, et non `packages/core` où il la lance. */
export const dossierDAppel = (): string => process.env['INIT_CWD'] ?? process.cwd();
