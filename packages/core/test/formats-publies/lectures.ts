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

/**
 * Les listes dont le format garde l'ordre (`docs/format-depot-sqlite.md`, `docs/format-budget-json.md`) : les blocs d'un
 * patron de rapport, les lignes d'une action, les reports d'une tirelire et les automatismes.
 */
const ORDONNEES = new Set(['blocks', 'allocation', 'rollover', 'automations']);
/** Ce qui date un élément, et peut ranger sa liste. */
const DATES = ['date', 'start', 'key', 'period', 'dueDate', 'expectedDate', 'occurrenceDate'];

/** La seule liste datée que rien ne range : l'alerte des opérations à traiter les donne dans l'ordre du grand livre (`src/alertes.ts`). */
const sansSuite = (cle: string, dans: object) => cle === 'operations' && (dans as { code?: unknown }).code === 'untreatedOperations';

/** Le sens où ces valeurs se suivent : 1, croissant ; -1, décroissant ; 0, aucun, ou toutes égales. */
function sens(valeurs: Array<string | number>): number {
  const pas = new Set(valeurs.slice(1).map((v, i) => (v > valeurs[i]! ? 1 : v < valeurs[i]! ? -1 : 0)));
  pas.delete(0);
  return pas.size === 1 ? [...pas][0]! : 0;
}

/** Une liste rangée par date, ou de nombres, le reste : la suite d'avant et celle d'après, quand son sens est défait. */
function suitesDefaites(avant: unknown[], apres: unknown[], ou: string): Difference[] {
  const suite = (liste: unknown[], cle?: string) => {
    const valeurs = liste.map((x) => (cle ? (x as Record<string, unknown> | null)?.[cle] : x));
    return valeurs.every((v) => typeof v === 'number' || (typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(v))) ? (valeurs as Array<string | number>) : [];
  };
  return [undefined, ...DATES].flatMap((cle) => {
    const [a, b] = [suite(avant, cle), suite(apres, cle)];
    return sens(a) && new Set(b).size > 1 && sens(b) !== sens(a) ? [{ ou: `${ou} (ordre${cle ? ` de ${cle}` : ''})`, avant: a, apres: b }] : [];
  });
}

/**
 * Les éléments d'après, chacun une fois, en face de ceux d'avant : le rang d'une ligne ne compte pas, rien dans le format ne
 * le garantit. D'abord les mêmes ; puis, des autres, celui du même identifiant quand chacun a le sien, sinon le plus proche.
 */
function enFace(avant: unknown[], apres: unknown[], exact: boolean): unknown[] {
  const face: unknown[] = avant.map(() => undefined);
  const restent = [...apres];
  let cherchent = avant.map((_, i) => i);
  const placer = (choisir: (x: unknown) => number) => {
    cherchent = cherchent.filter((i) => {
      const j = choisir(avant[i]);
      if (j >= 0) [face[i]] = restent.splice(j, 1);
      return j < 0;
    });
  };
  const id = (x: unknown) => (x as { id?: unknown } | null)?.id;
  const ecarts = (x: unknown, y: unknown) => differences(x, y, { exact }).length;
  placer((x) => restent.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)));
  placer((x) => restent.findIndex((y) => !ecarts(x, y)));
  if ([...avant, ...apres].every((x) => id(x) !== undefined)) placer((x) => restent.findIndex((y) => id(y) === id(x)));
  else
    placer((x) => {
      const n = restent.map((y) => ecarts(x, y));
      return n.indexOf(Math.min(...n));
    });
  return face;
}

/**
 * Ce qui était rendu et ne l'est plus à l'identique, chacun à son endroit, par son rang d'alors ; une clé de plus n'est pas un
 * écart, ni le rang d'un élément dans une liste, sauf dans celles que le format ordonne ou qu'une date range. D'une liste
 * plus longue ou plus courte, le reste se compare aussi : inscrire son nombre dans `ecarts.ts` ne tait rien d'autre.
 * `exact`, pour des lignes : les phrases y sont celles de l'utilisateur, et se comparent.
 */
export function differences(avant: unknown, apres: unknown, { ou = '', exact = false, ordonnee = false, datee = true } = {}): Difference[] {
  if (Object.is(avant, apres)) return [];
  if (typeof avant !== 'object' || typeof apres !== 'object' || !avant || !apres || Array.isArray(avant) !== Array.isArray(apres)) return [{ ou, avant, apres }];
  if (Array.isArray(avant) && Array.isArray(apres)) {
    const face = ordonnee ? apres : enFace(avant, apres, exact);
    return [
      ...(avant.length !== apres.length ? [{ ou: `${ou} (nombre)`, avant: avant.length, apres: apres.length }] : []),
      ...(datee ? suitesDefaites(avant, apres, ou) : []),
      ...avant.flatMap((v, i) => differences(v, face[i], { ou: `${ou}[${i}]`, exact })),
    ];
  }
  return Object.entries(avant).flatMap(([k, v]) =>
    !exact && horsDesChiffres(k, avant) ? [] : differences(v, (apres as Record<string, unknown>)[k], { ou: ou ? `${ou}.${k}` : k, exact, ordonnee: ORDONNEES.has(k), datee: !sansSuite(k, avant) }),
  );
}
