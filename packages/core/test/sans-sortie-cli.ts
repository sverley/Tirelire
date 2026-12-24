/**
 * « Rien ne sort » (I7) pour la ligne de commande : ce que partagent les harnais de #464, #526, #528,
 * #546 et #561 (#267). Le point d'entrée se lance comme l'utilisateur le lance ; les commandes se jouent
 * dans un seul autre programme (`rejeu-sans-sortie.mjs`), avec les témoins. Dans les deux, toute
 * connexion hors de la machine est refusée et retenue (`sans-sortie.mjs`).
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
}

/** Lance Node sur les sources TypeScript du cœur, toute connexion hors de la machine refusée. */
function sousRefus(args: readonly string[], { env, entree = '' }: { env?: NodeJS.ProcessEnv; entree?: string } = {}): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const sansSortie = new URL('../../gardes/sans-sortie.mjs', import.meta.url).href;
  return new Promise((fini, echec) => {
    const p = spawn(process.execPath, ['--import', sansSortie, '--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', ...args], { cwd: resolve(import.meta.dirname, '..'), env });
    let stdout = '';
    let stderr = '';
    p.stdout.setEncoding('utf8').on('data', (t: string) => (stdout += t));
    p.stderr.setEncoding('utf8').on('data', (t: string) => (stderr += t));
    p.on('error', echec);
    p.on('close', (status) => fini({ status, stdout, stderr }));
    p.stdin.on('error', () => {});
    p.stdin.end(entree);
  });
}

/** Le programme de la ligne de commande, chargement compris, lancé comme l'utilisateur depuis `dossier`. */
export const lancerPointDEntree = (args: readonly string[], dossier: string) => sousRefus(['bin/tirelire.ts', ...args], { env: { ...process.env, INIT_CWD: dossier } });

const TEMOINS = ['temoin-echec', 'temoin-avale', 'temoin-differe'];

/**
 * Joue ces commandes dans un seul programme, dans l'ordre, puis les témoins : trois commandes qui tentent
 * une connexion, et laissent passer l'erreur, l'interceptent — la commande réussit, seul le refus retenu
 * la montre —, ou la tentent après leur retour. `manques` : ce qui manque aux commandes, connexion tentée
 * comprise ; `temoins` : ce qui manque aux témoins, qui doit être `TEMOINS_ROUGES`.
 */
export async function rejouer(jobs: readonly Job[]): Promise<{ status: number | null; stderr: string; manques: string[]; temoins: string[]; etapes: Etape[] }> {
  const cwd = jobs[0]!.cwd;
  const r = await sousRefus(['test/rejeu-sans-sortie.mjs'], { entree: JSON.stringify([...jobs, ...TEMOINS.map((nom) => ({ nom, args: [], cwd }))]) });
  const derniere = r.stdout.trim().split('\n').at(-1);
  if (!derniere) throw new Error(`le rejeu n'a rien rendu : ${r.stderr}`);
  const { manques, etapes } = JSON.parse(derniere) as { manques: string[]; etapes: Etape[] };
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

export const TEMOINS_ROUGES = TEMOINS.map((nom) => `${nom} : connexion hors de la machine tentée vers temoin.invalid:443`);
