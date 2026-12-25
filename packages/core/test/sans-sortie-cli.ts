/**
 * « Rien ne sort » (I7) pour la ligne de commande : ce que partagent les harnais de #464, #526, #528,
 * #546 et #561 (#267). Un seul programme par test : le point d'entrée, lancé comme l'utilisateur le lance,
 * puis, dans le même processus, les autres commandes et les témoins (`rejeu-sans-sortie.mjs`). Toute
 * connexion hors de la machine y est refusée et retenue (`sans-sortie.mjs`), chargement compris.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

export interface Job {
  nom: string;
  args: readonly string[];
  cwd: string;
  /** Après la proposition, la même commande avec `--valider`. */
  valide?: boolean;
  /** Le fichier du dossier où écrire ce que la commande rend. */
  vers?: string;
}

export interface Etape {
  nom: string;
  etape: 'commande' | 'proposition' | 'validation';
  code: number;
  sortie: string;
  erreur: string;
  /** Le dossier de la commande, tel qu'elle l'a laissé : chaque fichier, avec l'empreinte de son contenu. */
  dossier: Record<string, string>;
  /** Les connexions qu'elle a ouvertes vers la machine même, chacune par son hôte et son port (#562). */
  versLaMachine: string[];
}

const FIN_DU_POINT_D_ENTREE = "--- fin du point d'entrée ---";
const TEMOINS = ['temoin-echec', 'temoin-avale', 'temoin-differe'];

/** Ce que chaque témoin fait dire au rejeu : la connexion tentée, à son compte. */
export const TEMOINS_ROUGES = TEMOINS.map((nom) => `${nom} : connexion hors de la machine tentée vers temoin.invalid:443`);

/**
 * Lance le programme ; ce qu'il a rendu, une fois fini. `--liftoff-only` : le moteur n'optimise pas SQLite, que
 * le programme lit trop peu de temps pour en tirer profit ; rien d'autre ne le distingue de celui de l'utilisateur.
 */
function programme(args: readonly string[], dossier: string, entree: Promise<string>): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const precharges = ['--import', new URL('../../gardes/sans-sortie.mjs', import.meta.url).href, '--import', new URL('./rejeu-sans-sortie.mjs', import.meta.url).href];
  return new Promise((fini, echec) => {
    const p = spawn(process.execPath, [...precharges, '--liftoff-only', '--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', ...args], {
      cwd: resolve(import.meta.dirname, '..'),
      env: { ...process.env, INIT_CWD: dossier },
    });
    let stdout = '';
    let stderr = '';
    p.stdout.setEncoding('utf8').on('data', (t: string) => (stdout += t));
    p.stderr.setEncoding('utf8').on('data', (t: string) => (stderr += t));
    p.on('error', echec);
    p.on('close', (status) => fini({ status, stdout, stderr }));
    p.stdin.on('error', () => {});
    entree.then((t) => p.stdin.end(t), (e: unknown) => (p.kill(), echec(e)));
  });
}

/**
 * Lance le point d'entrée dans `dossier` avec ces arguments, puis joue `jobs`, dans l'ordre, et les
 * témoins : trois commandes qui tentent une connexion, et laissent passer l'erreur, l'interceptent — la
 * commande réussit, seul le refus retenu la montre —, ou la tentent après leur retour. Rend `manques`, ce
 * qui manque aux commandes, connexion tentée comprise ; `temoins`, ce qui manque aux témoins, qui doit
 * être `TEMOINS_ROUGES` ; et les étapes, le point d'entrée d'abord, sans les témoins. `status` : celui du
 * programme, que les témoins font rougir.
 */
export async function lancerSansSortie(args: readonly string[], dossier: string, jobs: readonly Job[] | Promise<readonly Job[]>): Promise<{ status: number | null; stderr: string; manques: string[]; temoins: string[]; etapes: Etape[] }> {
  // Les commandes à jouer peuvent se préparer pendant que le point d'entrée se charge et se joue.
  const entree = Promise.resolve(jobs).then((js) => JSON.stringify([...js, ...TEMOINS.map((nom) => ({ nom, args: [], cwd: dossier }))]));
  const r = await programme(args, dossier, entree);
  const [sortie, suite] = r.stdout.split(`${FIN_DU_POINT_D_ENTREE}\n`);
  const derniere = suite?.trim().split('\n').at(-1);
  if (!derniere?.startsWith('{')) throw new Error(`le rejeu n'a rien rendu (code ${r.status}) : ${r.stderr}`);
  const { manques, etapes } = JSON.parse(derniere) as { manques: string[]; etapes: Etape[] };
  Object.assign(etapes[0]!, { sortie, erreur: r.stderr.split(`${FIN_DU_POINT_D_ENTREE}\n`)[0] });
  const duTemoin = (m: string) => TEMOINS.some((t) => m.startsWith(`${t} : `));
  return {
    status: r.status,
    stderr: r.stderr,
    manques: manques.filter((m) => !duTemoin(m)),
    // L'échec du premier témoin se dit aussi par son code : il n'a rien rendu.
    temoins: manques.filter(duTemoin).filter((m) => !m.startsWith('temoin-echec : commande, ')),
    etapes: etapes.filter((e) => !TEMOINS.includes(e.nom)),
  };
}
