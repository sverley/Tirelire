/**
 * Ce que le dépôt doit aux formats publiés (D30, D91, C8, #821) : quelles références restent, qu'aucune n'est retouchée,
 * que le format du code est celui de la sienne, et que chacune se relit avec les chiffres d'alors. Chaque fonction rend ce
 * qui ne va pas, une phrase par point, en disant quoi faire ; rien, tout va. Le registre, les fichiers et le code se
 * donnent : les mêmes règles se jouent sur des copies et des versions simulées.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Database, SqlJsStatic } from 'sql.js';
import { formatDuBudget, formatDuFichier, lignes, tables, type CodeDuFormat, type Format } from './decrire.js';
import { ECARTS, inscrit, type Ecart } from './ecarts.js';
import { differences, lire, type Executer, type Lectures } from './lectures.js';
import { PUBLIES, type Publies, type Retiree } from './publies.js';

export type Genre = 'fichier' | 'budget' | 'enveloppe';
const GENRES = ['fichier', 'budget', 'enveloppe'] as const;
/** Le code d'une version : son cœur et sa ligne de commande. */
export interface Code extends CodeDuFormat {
  executer: Executer;
  recevoirLePaquet: (typeof import('./paquet.js'))['recevoirLePaquet'];
}
/** Lit un fichier d'une référence, `fichier-17/projet.sql` ; absent, `undefined`. */
export type Lecteur = (nom: string) => Uint8Array | undefined;

/** Les fichiers de chaque référence. */
export const FICHIERS: Record<Genre, readonly string[]> = {
  fichier: ['projet.sql', 'instance.json', 'paquet.json', 'cle.txt', 'lectures.json', 'format.json'],
  budget: ['budget.json', 'lectures.json', 'format.json'],
  enveloppe: ['jeu.tirelire', 'budget.tirelire', 'cles.json'],
};
const NUMERO = { fichier: 'FORMAT_VERSION (src/schema.ts)', budget: 'BUDGET_JSON_VERSION (src/budget-json.ts)', enveloppe: 'SEALED_FILE_VERSION (src/fichier-chiffre.ts)' } as const;
const OUTIL = 'test/formats-publies/ecrire-reference.mjs';
const MODE = 'docs/format-depot-sqlite.md, « Les références des formats publiés »';
const DU = { fichier: 'du fichier', budget: 'du budget JSON', enveloppe: 'du fichier chiffré' } as const;

export const surLeDisque: Lecteur = (nom) => {
  try {
    return readFileSync(resolve(import.meta.dirname, nom));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
};
const texte = (o: Uint8Array | undefined, nom: string): string => {
  if (!o) throw new Error(`${nom} manque.`);
  return new TextDecoder().decode(o);
};
export const jsonDe = <T>(lecteur: Lecteur, nom: string): T => JSON.parse(texte(lecteur(nom), nom)) as T;

const numeroDuCode = (code: CodeDuFormat, genre: Genre) => ({ fichier: code.schema.FORMAT_VERSION, budget: code.coeur.BUDGET_JSON_VERSION, enveloppe: code.coeur.SEALED_FILE_VERSION })[genre];
const rang = (p: Publies, nom: string) => p.versions.findIndex((v) => v.nom === nom);
const verrouPose = (p: Publies) => rang(p, p.verrou) >= 0;
const publiesDepuis = (p: Publies, nom: string, genre: Genre) => p.versions.slice(Math.max(rang(p, nom), 0)).flatMap((v) => v[genre] ?? []);

/** Ce qui empêche un retrait inscrit de valoir : il vient d'une version d'avant le verrou, qui ne publie plus ce format, et dit son issue et sa raison (D30, #876). */
function retraitRefuse(p: Publies, r: Retiree): string | undefined {
  if (r.par === p.verrou || (verrouPose(p) && !(rang(p, r.par) >= 0 && rang(p, r.par) < rang(p, p.verrou)))) return `à partir de la ${p.verrou}, aucune référence publiée ne se retire`;
  if (!/^#\d+$/.test(r.issue) || !r.raison.trim()) return 'un retrait dit l’issue qui le décide et sa raison';
  const publieDepuis = (nom: string) => GENRES.some((g) => publiesDepuis(p, nom, g).some((n) => r.reference === `${g}-${n}`));
  if (!publieDepuis(p.premiere)) return `ce n’est pas la référence d’un format publié depuis la ${p.premiere}`;
  if (rang(p, r.par) >= 0 && publieDepuis(r.par)) return `la ${r.par}, ou une version d’après, publie encore ce format`;
  return undefined;
}

/** Les formats dont la référence est due (points 7 et 8) : celui du code, et ceux publiés depuis `premiere`, sauf un retrait qui vaut. */
export function dues(p: Publies, code: CodeDuFormat, genre: Genre): number[] {
  const retires = new Set(p.retirees.filter((r) => !retraitRefuse(p, r)).map((r) => r.reference));
  const publies = publiesDepuis(p, p.premiere, genre).filter((n) => !retires.has(`${genre}-${n}`));
  return [...new Set([...publies, numeroDuCode(code, genre)])].sort((a, b) => a - b);
}
const quiAPublie = (p: Publies, genre: Genre, n: number) => p.versions.filter((v) => v[genre] === n).map((v) => v.nom);

/** Ce qui manque à une description pour être l'autre. */
function ecartsDeFormat(garde: Format, duCode: Format): string[] {
  const noms = [...new Set([...Object.keys(garde), ...Object.keys(duCode)])];
  return noms.flatMap((n) => (garde[n] === duCode[n] ? [] : [garde[n] === undefined ? `${n} est ajouté` : duCode[n] === undefined ? `${n} est retiré` : `${n} change : « ${garde[n]} », ici « ${duCode[n]} »`]));
}

/** Le code reconnaît-il encore ce format ? Un fichier, ou un budget JSON, qui n'en porte que le numéro : refusé pour ce numéro, non. */
async function encoreOuvert({ coeur }: CodeDuFormat, sqlJs: SqlJsStatic, reference: string): Promise<boolean> {
  const [genre, n] = reference.split('-') as [Genre, string];
  if (genre === 'budget') return coeur.lireBudgetJson({ format: coeur.BUDGET_JSON_FORMAT, version: Number(n) }).ok;
  if (genre === 'enveloppe') return Number(n) <= coeur.SEALED_FILE_VERSION;
  const db = new sqlJs.Database();
  db.run(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('format', 'tirelire'), ('format_version', '${n}'), ('format_min', '${n}')`);
  const verdict = await coeur.verifierFichier(db.export(), { sqlJs });
  db.close();
  return verdict.ouvre || verdict.reason !== 'ancien';
}

/** Les références sont là, intactes, et celle du format du code le décrit (points 7 et 8). */
export async function verifierLesReferences(code: CodeDuFormat, sqlJs: SqlJsStatic, { publies = PUBLIES, lecteur = surLeDisque }: { publies?: Publies; lecteur?: Lecteur } = {}): Promise<string[]> {
  const problemes: string[] = [];
  const connus = new Set<string>();
  for (const genre of GENRES) {
    const n = numeroDuCode(code, genre);
    const doivent = dues(publies, code, genre);
    for (const format of new Set([...publies.versions.flatMap((v) => v[genre] ?? []), n])) {
      const par = quiAPublie(publies, genre, format);
      for (const f of FICHIERS[genre]) {
        const nom = `${genre}-${format}/${f}`;
        const octets = lecteur(nom);
        const attendue = publies.empreintes[nom];
        if (par.length) connus.add(nom);
        if (!octets) {
          if (!doivent.includes(format)) continue;
          problemes.push(
            par.length
              ? `${nom} manque : le format ${format} ${DU[genre]}, publié par la ${par.join(', la ')}, garde sa référence. Remettez ce fichier tel qu’il était (${MODE}).`
              : `${nom} manque : ${NUMERO[genre]} vaut ${format}, et ce format ${DU[genre]} n’a pas sa référence. Écrivez-la avec ${OUTIL} (${MODE}).`,
          );
        } else if (par.length && !attendue) problemes.push(`${nom} n’a pas d’empreinte : la ${par.join(', la ')} a publié ce format. Inscrivez celle que rend ${OUTIL} dans publies.ts.`);
        else if (par.length && createHash('sha256').update(octets).digest('hex') !== attendue)
          problemes.push(`${nom} a changé : la référence d’un format publié par la ${par.join(', la ')} ne se réécrit pas. Remettez ce fichier tel qu’il était ; un écart voulu s’inscrit dans ecarts.ts.`);
      }
    }
    // Le fichier chiffré n'a rien à décrire : c'est l'ouvrir qui le vérifie (`relireLesFichiersChiffres`).
    if (genre === 'enveloppe') continue;
    let garde: Format;
    try {
      garde = jsonDe<Format>(lecteur, `${genre}-${n}/format.json`);
    } catch {
      continue; // absente, ou retouchée : dit ci-dessus
    }
    const quoiFaire = quiAPublie(publies, genre, n).length ? `montez ${NUMERO[genre]}, puis écrivez la référence du nouveau format` : `réécrivez sa référence, que rien n’a encore publiée,`;
    const duCode = genre === 'fichier' ? await formatDuFichier(code, sqlJs) : formatDuBudget(code);
    for (const e of ecartsDeFormat(garde, duCode)) problemes.push(`Format ${n} ${DU[genre]} : ${e}, et son numéro est le même. Si c’est voulu, ${quoiFaire} avec ${OUTIL} (${MODE}).`);
  }
  for (const r of publies.retirees) {
    const refus = retraitRefuse(publies, r) ?? (await encoreOuvert(code, sqlJs, r.reference) ? 'le code ouvre encore ce format' : undefined);
    if (refus) problemes.push(`publies.ts retire ${r.reference} (${r.par}, ${r.issue}) : ${refus}. Gardez la référence, et ôtez cette ligne (${MODE}).`);
  }
  for (const nom of Object.keys(publies.empreintes)) if (!connus.has(nom)) problemes.push(`publies.ts porte l’empreinte de ${nom}, d’un format qu’aucune version n’a publié : retirez-la, ou inscrivez la version.`);
  return problemes;
}

/** Le fichier SQLite d'une référence ; `changer` : ce qui s'y écrit d'abord. */
export function fichierDe(sqlJs: SqlJsStatic, format: number, changer?: (db: Database) => void, lecteur: Lecteur = surLeDisque): Uint8Array {
  const db = new sqlJs.Database();
  db.run(texte(lecteur(`fichier-${format}/projet.sql`), 'projet.sql'));
  changer?.(db);
  const octets = db.export();
  db.close();
  return octets;
}

/** Toutes les lignes d'un fichier, par table et par identifiant ; de `meta`, l'identité du jeu seulement. `voyage` : sans ce qui reste à une instance. */
export function lignesDe(sqlJs: SqlJsStatic, octets: Uint8Array, voyage = false): Record<string, Record<string, unknown>> {
  const db = new sqlJs.Database(octets);
  const tout: Record<string, Record<string, unknown>> = {};
  for (const t of tables(db))
    tout[t] = Object.fromEntries(
      lignes(db, `SELECT * FROM "${t}"`)
        .filter((l) => (t !== 'meta' || l['key'] === 'dataset_id') && !(voyage && t === 'extra_rows' && l['table'] === 'meta'))
        .map((l) => [t === 'extra_rows' ? `${String(l['table'])}/${String(l['id'])}` : String(l['id'] ?? l['key']), l]),
    );
  db.close();
  return tout;
}

interface Refus {
  reason?: string;
  message: string;
}
/** Refusé en le disant, d'une version à l'autre : la raison du cœur, et rien d'une erreur. */
const refusDit = (e: unknown): e is Refus => e instanceof Error && (e as Refus).reason === 'ancien' && e.message.length > 20;

/** Chaque référence due se relit avec ce code, et rend ce qu'elle rendait (points 3, 4, 5, 8 et 9). */
export async function relire(code: Code, sqlJs: SqlJsStatic, { publies = PUBLIES, lecteur = surLeDisque, ecarts = ECARTS }: { publies?: Publies; lecteur?: Lecteur; ecarts?: readonly Ecart[] } = {}): Promise<string[]> {
  const { coeur, executer, recevoirLePaquet } = code;
  const problemes: string[] = [];
  const constates = new Set<Ecart>();
  /** Les références dont les chiffres ont été lus : un écart ne se constate, ou non, que sur elles. */
  const relues = new Set<string>();
  const creer = (opts = {}) => coeur.LedgerStore.create({ sqlJs, siteId: 'cccccccccccc', ...opts });
  const nomDe = (genre: Genre, n: number) => `${quiAPublie(publies, genre, n).join(', ') || 'le code du moment'} (${genre}-${n})`;

  const comparer = (genre: Genre, n: number, par: string, lecture: string, avant: unknown, apres: unknown) => {
    for (const d of differences(avant, apres, { exact: lecture.startsWith('lignes') })) {
      const voulu = inscrit(ecarts, `${genre}-${n}`, lecture, d);
      if (voulu) constates.add(voulu);
      else problemes.push(`${nomDe(genre, n)}, ${par} · ${lecture} · ${d.ou} : ${JSON.stringify(d.avant)} alors, ${JSON.stringify(d.apres)} ici. Une règle changée exprès s’inscrit dans ecarts.ts, avec son issue ; sinon, c’est une régression.`);
    }
  };
  const chiffres = async (genre: Genre, n: number, par: string, octets: Uint8Array) => {
    const { luLe, lectures } = jsonDe<Lectures>(lecteur, `${genre}-${n}/lectures.json`);
    const lu = await lire(octets, executer, luLe, Object.fromEntries(Object.entries(lectures).map(([nom, l]) => [nom, l.commande])));
    relues.add(`${genre}-${n}`);
    for (const [nom, { rendu }] of Object.entries(lectures)) comparer(genre, n, par, nom, rendu, lu.lectures[nom]!.rendu);
    if (lu.ecrits.length) problemes.push(`${nomDe(genre, n)}, ${par} : lire a écrit ${lu.ecrits.join(', ')}.`);
  };
  /** Un paquet ou un budget JSON d'une autre version peut se refuser avant le verrou (D30) ; après, jamais. */
  const doitSeLire = (genre: Genre, n: number) => n === numeroDuCode(code, genre) || (verrouPose(publies) && publiesDepuis(publies, publies.verrou, genre).includes(n));

  for (const n of dues(publies, code, 'fichier')) {
    if (FICHIERS.fichier.some((f) => !lecteur(`fichier-${n}/${f}`))) continue; // dit par `verifierLesReferences`
    const octets = fichierDe(sqlJs, n, undefined, lecteur);
    const avant = lignesDe(sqlJs, octets);
    try {
      const verdict = await coeur.verifierFichier(octets, { sqlJs });
      if (!verdict.ouvre) throw new Error(verdict.message);
      const store = await creer({ bytes: octets, verifier: true });
      const apres = lignesDe(sqlJs, store.export());
      comparer('fichier', n, 'le fichier', 'lignes', avant, apres);
      comparer('fichier', n, 'le fichier', 'lignes ajoutées', [], Object.entries(apres).flatMap(([t, l]) => Object.keys(l).filter((id) => !avant[t]?.[id]).map((id) => `${t} ${id}`)));
      store.close();
      await chiffres('fichier', n, 'le fichier', octets);
    } catch (e) {
      problemes.push(`${nomDe('fichier', n)}, le fichier ne s’ouvre pas : ${(e as Error).message} Cette version ouvre les fichiers de ce format, en les convertissant s’il le faut (D30).`);
    }

    const vierge = await creer();
    const jeu = String((avant['meta']!['dataset_id'] as Record<string, unknown>)['value']);
    try {
      await recevoirLePaquet(vierge, jeu, texte(lecteur(`fichier-${n}/cle.txt`), 'cle.txt').trim(), texte(lecteur(`fichier-${n}/paquet.json`), 'paquet.json'));
      comparer('fichier', n, 'le paquet', 'lignes', lignesDe(sqlJs, octets, true), lignesDe(sqlJs, vierge.export(), true));
      await chiffres('fichier', n, 'le paquet', vierge.export());
    } catch (e) {
      if (doitSeLire('fichier', n) || !refusDit(e) || !vierge.isBlank()) problemes.push(`${nomDe('fichier', n)}, le paquet ne se reçoit pas : ${(e as Error).message}`);
    }
    vierge.close();
  }

  for (const n of dues(publies, code, 'budget')) {
    if (FICHIERS.budget.some((f) => !lecteur(`budget-${n}/${f}`))) continue;
    const budget = jsonDe<Record<string, unknown>>(lecteur, `budget-${n}/budget.json`);
    const store = await creer();
    const importe = coeur.importerBudgetJson(budget, store.load());
    if (importe.ok) {
      coeur.appliquerBudget(store, importe.application);
      comparer('budget', n, 'le budget JSON', 'budget appliqué', budget, coeur.ecrireBudgetJson(store.load()));
      await chiffres('budget', n, 'le budget JSON', store.export());
    } else if (doitSeLire('budget', n) || ![n, coeur.BUDGET_JSON_VERSION].every((v) => new RegExp(`\\b${v}\\b`).test(importe.message))) problemes.push(`${nomDe('budget', n)}, le budget JSON ne se lit pas : ${importe.message}`);
    store.close();
  }
  for (const e of ecarts) if (relues.has(e.reference) && !constates.has(e)) problemes.push(`ecarts.ts dit un écart qui ne se constate plus : ${e.reference} · ${e.lecture} · ${e.ou} (${e.issue}). Retirez-le.`);
  return problemes;
}

/** Ce qui ouvre une référence chiffrée, tout inventé (D84), et les références en clair que ses deux fichiers portent. */
export interface ClesDeReference {
  code: string;
  /** Le secret d'une passkey, en base64url. */
  passkey: string;
  /** La clé du jeu. */
  jeu: string;
  contenu: { fichier: number; budget: number };
}

/**
 * Chaque référence chiffrée due (#940) s'ouvre par chacune de ses trois serrures, et rend ce que rend la référence en clair de
 * ce qu'elle porte : les lignes et les chiffres du jeu, et le budget. Un format qu'elle porte et que ce code n'ouvre plus se dit par
 * `relire`, sur la référence en clair.
 */
export async function relireLesFichiersChiffres({ coeur, ...reste }: Code, sqlJs: SqlJsStatic, { publies = PUBLIES, lecteur = surLeDisque, ecarts = ECARTS }: { publies?: Publies; lecteur?: Lecteur; ecarts?: readonly Ecart[] } = {}): Promise<string[]> {
  const problemes: string[] = [];
  const comparer = (ou: string, reference: string, lecture: string, avant: unknown, apres: unknown) => {
    for (const d of differences(avant, apres, { exact: lecture === 'lignes' }))
      if (!inscrit(ecarts, reference, lecture, d)) problemes.push(`${ou} · ${lecture} · ${d.ou} : ${JSON.stringify(d.avant)} dans ${reference}, ${JSON.stringify(d.apres)} une fois ouvert.`);
  };
  const chiffres = async (ou: string, reference: string, octets: Uint8Array) => {
    const { luLe, lectures } = jsonDe<Lectures>(lecteur, `${reference}/lectures.json`);
    const lu = await lire(octets, reste.executer, luLe, Object.fromEntries(Object.entries(lectures).map(([nom, l]) => [nom, l.commande])));
    for (const [nom, { rendu }] of Object.entries(lectures)) comparer(ou, reference, nom, rendu, lu.lectures[nom]!.rendu);
  };
  for (const n of dues(publies, { coeur, ...reste }, 'enveloppe')) {
    if (FICHIERS.enveloppe.some((f) => !lecteur(`enveloppe-${n}/${f}`))) continue; // dit par `verifierLesReferences`
    const { code, passkey, jeu, contenu } = jsonDe<ClesDeReference>(lecteur, `enveloppe-${n}/cles.json`);
    const cles = { code: { code: coeur.fileKeyFromSecret({ code }) }, passkey: { passkey: coeur.fileKeyFromSecret({ passkey: new Uint8Array(Buffer.from(passkey, 'base64url')) }) }, jeu: { jeu } };
    for (const [nom, sorte] of [['jeu.tirelire', 'dataset'], ['budget.tirelire', 'budget']] as const) {
      const ou = `${quiAPublie(publies, 'enveloppe', n).join(', ') || 'le code du moment'} (enveloppe-${n}/${nom})`;
      const ouverts: Uint8Array[] = [];
      for (const [par, cle] of Object.entries(cles)) {
        try {
          const { kind, bytes } = await coeur.openSealedFile(lecteur(`enveloppe-${n}/${nom}`)!, [cle]);
          if (kind !== sorte) throw new Error(`il porte autre chose (${kind}).`);
          ouverts.push(bytes);
        } catch (e) {
          problemes.push(`${ou} ne s’ouvre pas par la serrure « ${par} » : ${(e as Error).message}`);
        }
      }
      const [bytes, ...autres] = ouverts;
      if (!bytes) continue;
      if (autres.some((o) => !Buffer.from(o).equals(bytes))) problemes.push(`${ou} ne rend pas les mêmes octets par chaque serrure.`);
      if (sorte === 'dataset') {
        comparer(ou, `fichier-${contenu.fichier}`, 'lignes', lignesDe(sqlJs, fichierDe(sqlJs, contenu.fichier, undefined, lecteur)), lignesDe(sqlJs, bytes));
        if ((await coeur.verifierFichier(bytes, { sqlJs })).ouvre) await chiffres(ou, `fichier-${contenu.fichier}`, bytes);
      } else {
        const budget = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
        comparer(ou, `budget-${contenu.budget}`, 'budget', jsonDe(lecteur, `budget-${contenu.budget}/budget.json`), budget);
        const store = await coeur.LedgerStore.create({ sqlJs, siteId: 'cccccccccccc' });
        const importe = coeur.importerBudgetJson(budget, store.load());
        if (importe.ok) {
          coeur.appliquerBudget(store, importe.application);
          await chiffres(ou, `budget-${contenu.budget}`, store.export());
        }
        store.close();
      }
    }
  }
  return problemes;
}
