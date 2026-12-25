/**
 * Dans une page, il n'y a ni disque ni clone (#615) : ce que `machine.ts` donne à la ligne de commande est
 * refusé ici. Aucune commande de la portée du copilote ne s'en sert, puisqu'elle lit les données de la page.
 */
import type * as machine from './machine.js';

const absente = (): never => {
  throw new Error('Une page n’a pas de disque : cette commande ne se fait que par la ligne de commande.');
};

export const readdir = absente as unknown as typeof machine.readdir;
export const readFile = absente as unknown as typeof machine.readFile;
export const realpath = absente as unknown as typeof machine.realpath;
export const rename = absente as unknown as typeof machine.rename;
export const rm = absente as unknown as typeof machine.rm;
export const stat = absente as unknown as typeof machine.stat;
export const writeFile = absente as unknown as typeof machine.writeFile;
export const basename = absente as unknown as typeof machine.basename;
export const dirname = absente as unknown as typeof machine.dirname;
export const isAbsolute = absente as unknown as typeof machine.isAbsolute;
export const join = absente as unknown as typeof machine.join;
export const parse = absente as unknown as typeof machine.parse;
export const relative = absente as unknown as typeof machine.relative;
export const resolve = absente as unknown as typeof machine.resolve;
export const DEPOT = '';
export const dossierDAppel = absente as unknown as typeof machine.dossierDAppel;
