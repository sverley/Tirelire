/**
 * Les serveurs que lancent les tests des relais et de l'hébergement (#668).
 *
 * Un serveur d'essai prend un port libre, choisi par le système à son démarrage (port 0), et le dit
 * dans ce qu'il écrit : le test lit le port de la bouche du processus qu'il a lancé, et ne parle donc
 * jamais au serveur d'un autre lancement. Il attend cette annonce, non une durée : un serveur lent ne
 * le fait pas échouer ; un serveur qui s'arrête sans l'avoir écrite, ou ne l'écrit pas dans le délai,
 * le fait échouer en disant qu'il n'a pas démarré.
 *
 * Ce que le serveur écrit va dans un fichier, et non dans un tuyau : un test qui joue un script par
 * `spawnSync` ne lit rien pendant ce temps, et un tuyau plein arrêterait le serveur.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Large : une machine chargée n'est pas un serveur en panne. */
const DELAI = 60_000;
const SIGNAUX = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const enVie = new Set();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const toutArreter = () => {
  for (const p of enVie) p.kill('SIGKILL');
};
/** Un test interrompu n'arrive pas à son `finally` : ses serveurs s'arrêtent, puis le signal suit son cours. */
function surSignal(signal) {
  toutArreter();
  for (const s of SIGNAUX) process.off(s, surSignal);
  process.kill(process.pid, signal);
}

function suivre(processus) {
  if (!enVie.size) {
    process.on('exit', toutArreter);
    for (const s of SIGNAUX) process.on(s, surSignal);
  }
  enVie.add(processus);
}
function oublier(processus) {
  if (!enVie.delete(processus) || enVie.size) return;
  process.off('exit', toutArreter);
  for (const s of SIGNAUX) process.off(s, surSignal);
}

/**
 * Lance un serveur et attend qu'il dise son port. `annonce` : l'expression qui le trouve dans ce que le
 * serveur écrit, le port en premier groupe. Rend `{ port, arreter }` ; `arreter()` attend la fin du
 * processus. Le serveur ne survit au test ni sur un échec, ni sur un signal.
 */
export async function demarrerServeur(commande, args, { annonce, delai = DELAI, ...options }) {
  const dossier = mkdtempSync(path.join(tmpdir(), 'serveur-d-essai-'));
  const journal = path.join(dossier, 'journal');
  const sortie = openSync(journal, 'w');
  const processus = spawn(commande, args, { ...options, stdio: ['ignore', sortie, sortie] });
  closeSync(sortie);
  suivre(processus);

  let fin = null;
  const fini = new Promise((r) => {
    const finir = (raison) => {
      fin ??= raison;
      oublier(processus);
      r();
    };
    processus.once('error', (e) => finir(e.message));
    processus.once('exit', (code, signal) => finir(signal ? `arrêté par ${signal}` : `sorti avec le code ${code}`));
  });

  const arreter = async () => {
    processus.kill();
    const force = setTimeout(() => processus.kill('SIGKILL'), 5_000);
    await fini;
    clearTimeout(force);
    rmSync(dossier, { recursive: true, force: true });
  };

  const limite = Date.now() + delai;
  for (;;) {
    // Lu avant le journal : ce qu'un serveur a écrit juste avant de s'arrêter est alors déjà dans le fichier.
    const raison = fin ?? (Date.now() > limite ? `rien n'annonce son port après ${delai / 1000} s` : null);
    const ecrit = readFileSync(journal, 'utf8');
    const port = Number(ecrit.match(annonce)?.[1] ?? 0);
    if (!raison && port) return { port, arreter };
    if (raison) {
      await arreter();
      throw new Error(`le serveur n'a pas démarré (${commande}) : ${raison}${ecrit.trim() ? `\n${ecrit.trim()}` : ''}`);
    }
    await Promise.race([fini, pause(20)]);
  }
}

/** Ce que Node charge avant un serveur dont le code ne dit pas le port que le système lui donne. */
const DIRE_LE_PORT = `
import net from 'node:net';
const { listen } = net.Server.prototype;
net.Server.prototype.listen = function (...args) {
  this.once('listening', () => console.log('port en écoute : ' + this.address().port));
  return listen.apply(this, args);
};
`;

/** Lance un serveur écrit pour Node, tel quel ; à lui de prendre le port 0, par son environnement. */
export const demarrerServeurNode = (script, options) =>
  demarrerServeur(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(DIRE_LE_PORT)}`, script], {
    ...options,
    annonce: /^port en écoute : (\d+)$/m,
  });

/**
 * `spawnSync`, dans un groupe de processus à part, que rien ne laisse en vie : un délai dépassé
 * (`timeout`) n'arrête que le script, pas le `lftp` qu'il a lancé.
 */
export function jouerEnGroupe(commande, args, options) {
  const r = spawnSync(commande, args, { ...options, detached: true });
  try {
    if (r.pid) process.kill(-r.pid, 'SIGKILL');
  } catch {
    // Le groupe est vide : tout est fini.
  }
  return r;
}
