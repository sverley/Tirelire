/**
 * Le point d'entrée de la ligne de commande du cœur (#464). Ses commandes, et leur aide, sont dans
 * la table de `commandes.ts` : `pnpm --silent --dir packages/core run tirelire aide`.
 *
 * Un chemin relatif se lit depuis le dossier d'où la commande est appelée (`INIT_CWD`, que pnpm
 * pose), pas depuis `packages/core` où pnpm la lance.
 */
import { executer } from './commandes.js';

process.exitCode = await executer(process.argv.slice(2), {
  cwd: process.env['INIT_CWD'] ?? process.cwd(),
  sortie: (t) => console.log(t),
  erreur: (t) => console.error(t),
});
