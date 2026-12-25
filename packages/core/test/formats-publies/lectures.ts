/**
 * Ce qu'une version rend d'un fichier par sa ligne de commande, à une date fixe : l'outil d'écriture le garde, le test le
 * redemande au code du moment et compare (#821). Chaque lecture garde sa commande, que le test rejoue telle quelle.
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Executer = (typeof import('../../bin/commandes.js'))['executer'];

/** Ce qu'une version a rendu : à quelle date, et chaque lecture, sa commande sans le fichier ni la date. */
export interface Lectures {
  /** Le format de qui a rendu ces chiffres. */
  format: number;
  luLe: string;
  lectures: Record<string, { commande: string[]; rendu: Record<string, unknown> }>;
}

const FICHIER = 'projet.sqlite';

/** Lance des commandes sur ces octets, dans un dossier à part ; `ecrits`, ce que le dossier porte de plus ou d'autre ensuite. */
export async function surLeFichier<T>(octets: Uint8Array, executer: Executer, f: (lancer: (...args: string[]) => Promise<{ code: number; texte: string; erreur: string }>, dossier: string) => Promise<T>): Promise<{ rendu: T; ecrits: string[] }> {
  const dossier = await mkdtemp(join(tmpdir(), 'format-publie-'));
  try {
    await writeFile(join(dossier, FICHIER), octets);
    const rendu = await f(async (commande, ...args) => {
      const [sortie, erreur]: [string[], string[]] = [[], []];
      const code = await executer([commande!, FICHIER, ...args], { cwd: dossier, sortie: (t) => void sortie.push(t), erreur: (t) => void erreur.push(t) });
      return { code, texte: sortie.join('\n'), erreur: erreur.join('\n') };
    }, dossier);
    const ecrits = (await readdir(dossier)).filter((n) => n !== FICHIER);
    if (!Buffer.from(octets).equals(await readFile(join(dossier, FICHIER)))) ecrits.push(FICHIER);
    return { rendu, ecrits };
  } finally {
    await rm(dossier, { recursive: true, force: true });
  }
}

/** Joue ces commandes ; `source`, le nom du fichier lu, n'en fait pas partie. Ce que la commande refuse prend la place de ce qu'elle rend. */
export async function lire(octets: Uint8Array, executer: Executer, luLe: string, commandes: Record<string, string[]>): Promise<{ lectures: Lectures['lectures']; ecrits: string[] }> {
  const { rendu, ecrits } = await surLeFichier(octets, executer, async (lancer) => {
    const lectures: Lectures['lectures'] = {};
    for (const [nom, commande] of Object.entries(commandes)) {
      const { code, texte, erreur } = await lancer(...(commande as [string]), '--date', luLe);
      const { source: _source, ...lu } = code === 0 ? (JSON.parse(texte) as Record<string, unknown>) : { refus: erreur || texte };
      lectures[nom] = { commande, rendu: lu };
    }
    return lectures;
  });
  return { lectures: rendu, ecrits };
}

/** Les mots de l'application, qui se reformulent : ils ne sont pas des chiffres. */
const MOTS = new Set(['message', 'note', 'button', 'description']);

/** Ce qui ne se compare pas : ces mots, le nom que l'application donne à un bloc de rapport, et la version d'un budget JSON, qui dit qui l'écrit. */
const horsDesChiffres = (cle: string, dans: object) => MOTS.has(cle) || (cle === 'name' && 'block' in dans) || (cle === 'version' && 'format' in dans);

export interface Difference {
  ou: string;
  avant: unknown;
  apres: unknown;
}

/** Les éléments d'après, en face de ceux d'avant : par identifiant quand chacun a le sien, sinon par rang. */
function enFace(avant: unknown[], apres: unknown[]): unknown[] {
  const id = (x: unknown) => (x as { id?: unknown } | null)?.id;
  const parId = new Map(apres.map((x) => [id(x), x]));
  return parId.size === apres.length && [...avant, ...apres].every((x) => id(x) !== undefined) ? avant.map((x) => parId.get(id(x))) : apres;
}

/**
 * Ce qui était rendu et ne l'est plus à l'identique, chacun à son endroit ; une clé de plus n'est pas un écart. D'une liste
 * plus longue ou plus courte, le reste se compare aussi : inscrire son nombre dans `ecarts.ts` ne tait rien d'autre.
 * `exact`, pour des lignes : les phrases y sont celles de l'utilisateur, et se comparent.
 */
export function differences(avant: unknown, apres: unknown, { ou = '', exact = false } = {}): Difference[] {
  if (Object.is(avant, apres)) return [];
  if (typeof avant !== 'object' || typeof apres !== 'object' || !avant || !apres || Array.isArray(avant) !== Array.isArray(apres)) return [{ ou, avant, apres }];
  const nombre = Array.isArray(avant) && Array.isArray(apres) && avant.length !== apres.length;
  const face = (nombre ? enFace(avant, apres) : apres) as Record<string, unknown>;
  return [
    ...(nombre ? [{ ou: `${ou} (nombre)`, avant: avant.length, apres: apres.length }] : []),
    ...Object.entries(avant).flatMap(([k, v]) =>
      !exact && horsDesChiffres(k, avant) ? [] : differences(v, face[k], { ou: Array.isArray(avant) ? `${ou}[${k}]` : ou ? `${ou}.${k}` : k, exact }),
    ),
  ];
}
