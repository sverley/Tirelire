// Pour `ligne-de-commande-612.test.mjs` : joue des commandes à la suite dans un seul processus, par le point d'entrée
// donné — celui de l'archive ou celui du clone — tel que `node` l'exécute, et rend ce que chacune a écrit et son code.
// Lancer un processus par commande dirait la même chose, trente fois plus lentement.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const entree = pathToFileURL(process.argv[2]).href;
const rendus = [];
let n = 0;
const { log } = console;
for (const args of JSON.parse(readFileSync(0, 'utf8'))) {
  const r = { args, sortie: '', erreur: '' };
  console.log = (t) => void (r.sortie += `${t}\n`);
  console.error = (t) => void (r.erreur += `${t}\n`);
  process.argv = [process.argv[0], entree, ...args];
  process.exitCode = 0;
  await import(`${entree}?${n++}`);
  rendus.push({ ...r, code: process.exitCode });
}
process.exitCode = 0;
log(JSON.stringify(rendus));
