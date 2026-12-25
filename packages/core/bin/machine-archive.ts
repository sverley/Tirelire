/**
 * La machine, quand la ligne de commande vient de l'archive (D105) : celle de `machine.ts`, sauf le dossier où rien
 * ne se pose, celui de l'archive, que la mise à jour remplace, et le dossier d'appel, où rien ne s'est interposé.
 */
import { fileURLToPath } from 'node:url';

export { readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
export { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';

/** Le dossier de l'archive : le programme y est à la racine. */
export const DEPOT = fileURLToPath(new URL('.', import.meta.url));

/**
 * Le dossier d'où la commande est appelée. `INIT_CWD` n'y est pour rien : posé par un pnpm ou un npm qui a lancé
 * l'appelant, il dirait un autre dossier que le sien.
 */
export const dossierDAppel = (): string => process.cwd();
