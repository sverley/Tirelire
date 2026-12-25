/**
 * Le point d'entrée de la ligne de commande du cœur (#464). Ses commandes, et leur aide, sont dans
 * la table de `commandes.ts` : `pnpm --silent --dir packages/core run tirelire aide` en donne la liste.
 *
 * Un chemin relatif se lit depuis le dossier d'où la commande est appelée (`dossierDAppel`).
 * L'archive livrée à un LLM extérieur part du même point d'entrée (D105).
 */
import { dossierDAppel } from '#machine';
import { executer } from './commandes.js';

process.exitCode = await executer(process.argv.slice(2), {
  cwd: dossierDAppel(),
  sortie: (t) => console.log(t),
  erreur: (t) => console.error(t),
});
