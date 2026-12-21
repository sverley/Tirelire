/**
 * La ligne de commande du cœur (#464) : ses commandes, rangées dans une seule table, `COMMANDES`.
 * L'aide en est produite (`aide`) : aucun autre fichier du dépôt ne donne la liste des commandes ni
 * leur usage (D78). Chaque commande nomme les fonctions exportées du cœur qu'elle fait (`fait`), par la
 * fonction elle-même : un test lit, de chaque fonction exportée, si une commande la fait.
 *
 * Les lectures ouvrent un fichier comme l'application l'ouvre (D58), ou l'exemple de l'application en
 * mémoire (D89), et rendent en JSON ce que le cœur calcule, à une date de lecture (D52) : la commande ne
 * calcule rien elle-même. Le fichier est lu sur la machine ; rien n'y est écrit, et rien ne sort de la
 * machine (I7).
 */
import { createHash } from 'node:crypto';
import { readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import {
  ALERT_CODES,
  FORMAT_VERSION,
  FormatRefused,
  LedgerStore,
  RowRefused,
  bundleFileName,
  checkBundle,
  conflictDifferences,
  conflictName,
  deviceRow,
  exportBundle,
  exportBundleFor,
  importBundle,
  knownPeers,
  rowName,
  uuidv7,
  type Conflict,
  type InstanceState,
  type RowState,
  type SqlValue,
  type StateBundle,
  PROCESS_ALERT_CODES,
  accountBalance,
  alive,
  budgetPeriodContaining,
  computePlan,
  decrireProbleme,
  estDate,
  exampleLedger,
  gapsBetweenOtherAccounts,
  indexLedger,
  operationsToProcess,
  periodReadingDate,
  principalNetOut,
  principalNetOutLeftAside,
  hasKnownBalance,
  readAlerts,
  readPeriods,
  remainingToTransfer,
  settlementBalance,
  tirelireBalance,
  tirelireRealPosition,
  todayISO,
  unallocated,
  verifierFichier,
  type AlertCode,
  type ISODate,
  type Ledger,
} from '../src/index.js';

/** Où la commande écrit, et d'où elle lit les chemins relatifs. */
export interface Io {
  /** Le dossier d'où la commande est appelée. */
  cwd: string;
  /** La sortie standard : le résultat. */
  sortie(texte: string): void;
  /** La sortie d'erreur : ce qui empêche le résultat, en français, au vouvoiement (D85). */
  erreur(texte: string): void;
}

/** Un argument d'une commande, tel que l'aide le montre. */
export interface Argument {
  /** Sa forme sur la ligne de commande. */
  forme: string;
  /** Ce qu'il dit. */
  dit: string;
}

/** Une commande de la table. */
export interface Commande {
  nom: string;
  /** Ce qu'elle rend. */
  rend: string;
  arguments: readonly Argument[];
  /** Ses codes de sortie, et ce que chacun dit. */
  sorties: Readonly<Record<number, string>>;
  /** Les fonctions exportées du cœur (`@tirelire/core`) qu'elle fait, par la fonction elle-même. */
  fait: readonly Function[];
  /**
   * Présent si la commande écrit dans le fichier (#526) : elle propose, puis écrit sur validation
   * (`ecriture`). `essai` : un appel, hors du fichier, qui propose une écriture sur un fichier de ce
   * dossier — ce que le test de la table joue sur chaque commande qui écrit.
   */
  ecrit?: { essai(dossier: string): Promise<readonly string[]> };
  lancer(args: readonly string[], io: Io): Promise<number>;
}

/** Comment s'appelle la ligne de commande, depuis la racine d'un clone du dépôt. */
export const APPEL = 'pnpm --silent --dir packages/core run tirelire';

// ── Les arguments ─────────────────────────────────────────────────────────────────────────────

/** Une erreur d'appel : la commande sort avec le code 2, en la disant. */
class MalAppelee extends Error {}

const SOURCE: readonly Argument[] = [
  { forme: '<fichier.sqlite>', dit: 'le fichier que l’application exporte (Réglages, « Exporter le fichier SQLite ») ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
  { forme: '--exemple', dit: 'au lieu d’un fichier : l’exemple de l’application, inventé, lu en mémoire' },
];
const DATE: Argument = { forme: '--date AAAA-MM-JJ', dit: 'la date de lecture ; sans elle, le jour de la machine' };

/** Les options qu'une commande accepte : celles qui prennent une valeur, et `--exemple`. */
interface Lu {
  fichier?: string;
  exemple: boolean;
  options: Map<string, string>;
}

/** `fichierSeul` : la commande lit un fichier, jamais l'exemple ; le message qui le demande s'il manque. */
function lireArguments(args: readonly string[], avecValeur: readonly string[], fichierSeul?: string): Lu {
  const sansFichier = fichierSeul !== undefined;
  const lu: Lu = { exemple: false, options: new Map() };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--exemple' && !sansFichier) lu.exemple = true;
    else if (avecValeur.includes(a)) {
      const v = args[++i];
      if (v === undefined) throw new MalAppelee(`L’option ${a} attend une valeur.`);
      if (lu.options.has(a)) throw new MalAppelee(`L’option ${a} est donnée deux fois.`);
      lu.options.set(a, v);
    } else if (a.startsWith('--')) throw new MalAppelee(`Option inconnue : ${a}.`);
    else if (lu.fichier === undefined) lu.fichier = a;
    else throw new MalAppelee(`Un seul fichier se lit à la fois : ${a} est de trop.`);
  }
  if (sansFichier) {
    if (lu.fichier === undefined) throw new MalAppelee(fichierSeul);
  } else if (lu.exemple === (lu.fichier !== undefined)) {
    throw new MalAppelee('Donnez soit le chemin d’un fichier, soit --exemple.');
  }
  return lu;
}

function lireDate(lu: Lu, option: string, defaut: ISODate): ISODate {
  const v = lu.options.get(option);
  if (v === undefined) return defaut;
  if (!estDate(v)) throw new MalAppelee(`${option} attend une date AAAA-MM-JJ qui existe au calendrier : « ${v} » n’en est pas une.`);
  return v;
}

// ── Les données ───────────────────────────────────────────────────────────────────────────────

let sqlJs: Promise<SqlJsStatic> | undefined;
const SQL = () => (sqlJs ??= initSqlJs());

/** Les octets d'un fichier, ou `undefined` s'il ne se lit pas sur le disque (code 2, dit). */
async function lireOctets(chemin: string, io: Io): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await readFile(resolve(io.cwd, chemin)));
  } catch (err) {
    io.erreur(`Lecture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

/** Le verdict de `verifier-fichier` : ce qu'elle écrit, et son code de sortie. */
async function verdictDe(chemin: string, octets: Uint8Array): Promise<{ lignes: string[]; code: 0 | 1 }> {
  const verdict = await verifierFichier(octets, { sqlJs: await SQL() });
  if (verdict.ouvre) {
    const c = verdict.completion;
    const complete = [
      ...c.tables.map((t) => `table ${t} absente : ouverte vide`),
      ...c.colonnes.map((col) => `colonne ${col} absente : vide`),
      ...(c.horloges.length ? [`${c.horloges.length} ligne(s) sans horloge : datée(s) par l’instance qui ouvre`] : []),
      ...(c.comptePrincipal ? ['compte principal absent : il naît à son défaut'] : []),
    ];
    return { code: 0, lignes: [`${chemin} : s’ouvre.${complete.length ? ' Complété à l’ouverture :' : ' Rien à compléter.'}`, ...complete.map((l) => `  - ${l}`)] };
  }
  return {
    code: 1,
    lignes: [`${chemin} : refusé. ${verdict.problemes.length ? `${verdict.problemes.length} problème(s) :` : verdict.message}`, ...verdict.problemes.map((p) => `  - ${decrireProbleme(p)}`)],
  };
}

/** Ce qu'une lecture lit : le grand livre, et d'où il vient. */
type Source = { ledger: Ledger; source: { file: string } | { example: true } };

/**
 * Le grand livre d'un fichier, ouvert comme l'application l'ouvre (D58) — ce que l'ouverture complète
 * se complète en mémoire —, ou celui de l'exemple. Un fichier refusé : son verdict, code 1 ; illisible :
 * code 2.
 */
async function ouvrir(lu: Lu, io: Io): Promise<Source | number> {
  if (lu.exemple) return { ledger: exampleLedger(), source: { example: true } };
  const chemin = lu.fichier!;
  const octets = await lireOctets(chemin, io);
  if (!octets) return 2;
  const verdict = await verdictDe(chemin, octets);
  if (verdict.code !== 0) {
    for (const l of verdict.lignes) io.erreur(l);
    return verdict.code;
  }
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: octets, verifier: true });
  try {
    return { ledger: store.load(), source: { file: chemin } };
  } finally {
    store.close();
  }
}

// ── Les noms ──────────────────────────────────────────────────────────────────────────────────

/**
 * Pose, à côté de chaque identifiant que rend une lecture, le nom que l'application lui montre, quand
 * il n'y est pas déjà : `accountId` → `accountName`, `fromAccountId` → `fromAccountName`, et de même
 * pour les tirelires, les besoins, les catégories et les flux ; pour une opération, son libellé
 * (`operationId` → `operationLabel`, `debitId` → `debitLabel`). Une liste d'identifiants porte, à côté,
 * la liste de leurs noms, de même longueur et dans le même ordre (`flowIds` → `flowNames`,
 * `operationIds` → `operationLabels`). Aucun calcul : une recherche par
 * identifiant, dans tout le grand livre, retirés compris.
 */
function nommer(valeur: unknown, ledger: Ledger): unknown {
  const noms = (rows: ReadonlyArray<{ id: string; name: string }>) => new Map(rows.map((r) => [r.id, r.name]));
  const tables: Array<{ motif: RegExp; noms: Map<string, string>; nom: string }> = [
    { motif: /^(.*)(accountId|AccountId)$/, noms: noms(ledger.accounts), nom: 'Name' },
    { motif: /^(.*)(tirelireId|TirelireId)$/, noms: noms(ledger.tirelires), nom: 'Name' },
    { motif: /^(.*)(needId|NeedId)$/, noms: new Map(ledger.needs.map((n) => [n.id, n.name ?? ledger.tirelires.find((t) => t.id === n.tirelireId)?.name ?? ''])), nom: 'Name' },
    { motif: /^(.*)(categoryId|CategoryId)$/, noms: noms(ledger.categories), nom: 'Name' },
    { motif: /^(.*)(flowId|FlowId)$/, noms: noms(ledger.plannedFlows), nom: 'Name' },
    { motif: /^(.*)(operationId|OperationId|debitId|creditId)$/, noms: new Map(ledger.operations.map((o) => [o.id, o.label])), nom: 'Label' },
  ];
  const parcourir = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(parcourir);
    if (typeof v !== 'object' || v === null) return v;
    const out: Record<string, unknown> = {};
    const o = v as Record<string, unknown>;
    for (const [k, x] of Object.entries(o)) {
      out[k] = parcourir(x);
      if (typeof x === 'string') {
        for (const t of tables) {
          const m = t.motif.exec(k);
          if (!m) continue;
          const cle = m[1]! + m[2]!.slice(0, -2) + t.nom;
          if (!(cle in o) && t.noms.has(x)) out[cle] = t.noms.get(x);
        }
      } else if (Array.isArray(x) && k.endsWith('Ids') && x.every((i) => typeof i === 'string')) {
        for (const t of tables) {
          const m = t.motif.exec(k.slice(0, -1));
          if (!m) continue;
          const cle = m[1]! + m[2]!.slice(0, -2) + t.nom + 's';
          if (!(cle in o) && x.some((i) => t.noms.has(i))) out[cle] = x.map((i) => t.noms.get(i) ?? null);
        }
      }
    }
    return out;
  };
  return parcourir(valeur);
}

// ── Les écritures (#526) ──────────────────────────────────────────────────────────────────────

/** Un arrêt dit : la commande sort avec ce code, et le message sur la sortie d'erreur. */
class Arret extends Error {
  constructor(
    readonly code: 1 | 2,
    message: string,
  ) {
    super(message);
  }
}

/** Le marqueur de ce qui décrit l'instance de la ligne de commande, à côté du fichier (D58). */
export const INSTANCE_FORMAT = 'tirelire-instance';

/** Où se garde ce qui décrit l'instance de la ligne de commande : à côté du fichier, dans son dossier. */
export function cheminInstance(fichier: string): string {
  return `${fichier}.instance.json`;
}

/** Ce qui se garde à côté du fichier : l'état de l'instance, et l'empreinte du fichier tel qu'elle l'a laissé. */
interface InstanceGardee {
  format: typeof INSTANCE_FORMAT;
  version: number;
  /** SHA-256 du fichier tel que l'instance l'a laissé. */
  fichier: string;
  instance: InstanceState;
}

const empreinte = (donnees: Uint8Array | string) => createHash('sha256').update(donnees).digest('hex');

/** La racine du clone du dépôt d'où la commande est lancée : aucun paquet ne s'y pose (D84). */
const DEPOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Refuse, code 2, un chemin dont le dossier est dans le clone du dépôt, ou ne se lit pas. */
async function horsDuDepot(chemin: string): Promise<void> {
  let dossier: string;
  let depot: string;
  try {
    dossier = await realpath(dirname(chemin));
    depot = await realpath(DEPOT);
  } catch (err) {
    throw new Arret(2, `Le dossier de ${chemin} ne se lit pas : ${err instanceof Error ? err.message : String(err)}`);
  }
  const rel = relative(depot, dossier);
  if (!rel.startsWith('..') && !isAbsolute(rel))
    throw new Arret(2, `${chemin} est dans le clone du dépôt : un paquet porte les données en clair, et ne se pose jamais dans le dépôt (D84). Rien n’a été écrit ; donnez un chemin hors du clone.`);
}

/**
 * Ce qui décrit l'instance de la ligne de commande pour ce fichier (D58) : absent, rien (une instance
 * neuve) ; si le fichier n'est plus tel qu'elle l'a laissé, son identité et son horloge seulement — ce
 * qu'elle sait se redéduit des lignes, comme l'application pour un fichier restauré. Ce qui ne se lit
 * pas : code 2 ; d'un autre format : code 1.
 */
async function lireInstance(chemin: string, octets: Uint8Array): Promise<{ brut: string | null; instance?: InstanceState }> {
  let brut: string;
  try {
    brut = await readFile(chemin, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { brut: null };
    throw new Arret(2, `Ce qui décrit l’instance de la ligne de commande, ${chemin}, ne se lit pas : ${err instanceof Error ? err.message : String(err)}. Rien n’a été écrit.`);
  }
  let g: Partial<InstanceGardee> | null = null;
  try {
    g = JSON.parse(brut) as Partial<InstanceGardee>;
  } catch {
    /* illisible : dit ci-dessous */
  }
  if (!g || typeof g !== 'object' || g.format !== INSTANCE_FORMAT || typeof g.instance?.siteId !== 'string' || typeof g.fichier !== 'string')
    throw new Arret(2, `Ce qui décrit l’instance de la ligne de commande, ${chemin}, ne se lit pas : ce n’est pas l’état d’une instance de Tirelire. Rien n’a été écrit ; retirez-le pour repartir d’une instance neuve.`);
  if (g.version !== FORMAT_VERSION)
    throw new Arret(1, `Ce qui décrit l’instance de la ligne de commande, ${chemin}, est d’un autre format (${String(g.version)}, ici ${FORMAT_VERSION}) : mettez à jour le clone du dépôt, ou retirez-le pour repartir d’une instance neuve. Rien n’a été écrit.`);
  if (g.fichier === empreinte(octets)) return { brut, instance: g.instance };
  const { siteId, lastHlc } = g.instance;
  return { brut, instance: { siteId, ...(lastHlc ? { lastHlc } : {}) } };
}

/** Le fichier ouvert par l'instance de la ligne de commande. */
interface Session {
  /** Le chemin du fichier, absolu. */
  chemin: string;
  octets: Uint8Array;
  store: LedgerStore;
  /** Ce qui était à côté du fichier, tel quel ; `null` : rien. */
  instanceLue: string | null;
  /** L'instant de l'écriture : toute horloge et toute date écrite en part. */
  at: number;
}

/**
 * Ouvre le fichier comme l'application l'ouvre (D58), au nom de l'instance de la ligne de commande :
 * celle qui est à côté du fichier, ou une instance neuve dont l'identité diffère de toutes celles dont
 * le fichier porte des lignes. `fixe` : l'instant et l'identité d'une proposition à valider.
 */
async function ouvrirSession(fichier: string, io: Io, fixe?: { at: number; site: string }): Promise<Session> {
  const chemin = resolve(io.cwd, fichier);
  let octets: Uint8Array;
  try {
    octets = new Uint8Array(await readFile(chemin));
  } catch (err) {
    throw new Arret(2, `Lecture impossible de ${fichier} : ${err instanceof Error ? err.message : String(err)}`);
  }
  const verdict = await verdictDe(fichier, octets);
  if (verdict.code !== 0) throw new Arret(1, verdict.lignes.join('\n'));
  const lue = await lireInstance(cheminInstance(chemin), octets);
  const at = fixe?.at ?? Date.now();
  for (;;) {
    const instance = lue.instance ?? { siteId: fixe?.site ?? uuidv7(at).slice(-12) };
    const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: octets, verifier: true, instance, now: () => at });
    // Une instance neuve n'a l'identité d'aucune dont le fichier porte des lignes.
    if (lue.instance || !(store.siteId in store.getKnowledge())) return { chemin, octets, store, instanceLue: lue.brut, at };
    store.close();
    if (fixe) throw new Arret(1, 'La proposition ne correspond plus au fichier. Rien n’a été écrit ; faites une nouvelle proposition.');
  }
}

/**
 * Refuse, code 2, un chemin de paquet qui désigne le fichier ou ce qui décrit l'instance à côté :
 * le paquet s'écrirait par-dessus, et rien ne s'en retrouverait. Les dossiers se comparent résolus.
 */
async function pasSurLeFichier(chemin: string, fichier: string): Promise<void> {
  const reel = async (c: string) => join(await realpath(dirname(c)), basename(c));
  const cible = await reel(chemin);
  for (const proche of [fichier, cheminInstance(fichier)])
    if (cible === (await reel(proche)))
      throw new Arret(2, `${chemin} est ${proche === fichier ? 'le fichier' : 'ce qui décrit l’instance de la ligne de commande, à côté du fichier'} : le paquet l’écraserait. Rien n’a été écrit ; donnez un autre chemin.`);
}

/** Écrit, ensemble, le fichier et ce qui décrit l'instance ; une écriture interrompue laisse le fichier tel quel. */
async function enregistrer(session: Session): Promise<void> {
  const octets = session.store.export();
  const gardee: InstanceGardee = { format: INSTANCE_FORMAT, version: FORMAT_VERSION, fichier: empreinte(octets), instance: session.store.instanceState() };
  const instance = cheminInstance(session.chemin);
  const tmpFichier = `${session.chemin}.ecriture-${process.pid}`;
  const tmpInstance = `${instance}.ecriture-${process.pid}`;
  try {
    await writeFile(tmpInstance, JSON.stringify(gardee, null, 2));
    if (octets.length) await writeFile(tmpFichier, octets);
    await rename(tmpFichier, session.chemin);
    await rename(tmpInstance, instance);
  } catch (err) {
    await rm(tmpFichier, { force: true });
    await rm(tmpInstance, { force: true });
    throw new Arret(2, `Écriture impossible à côté de ${session.chemin} : ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Garde ce qui décrit l'instance, sans toucher au fichier (un paquet fait). */
async function enregistrerInstance(session: Session): Promise<void> {
  const gardee: InstanceGardee = { format: INSTANCE_FORMAT, version: FORMAT_VERSION, fichier: empreinte(session.octets), instance: session.store.instanceState() };
  const instance = cheminInstance(session.chemin);
  const tmp = `${instance}.ecriture-${process.pid}`;
  await writeFile(tmp, JSON.stringify(gardee, null, 2));
  await rename(tmp, instance);
}

/** Une ligne que la commande écrirait : sa table, son identifiant, son nom, ce qui lui arrive, et chaque colonne qui change. */
export interface Changement {
  table: string;
  id: string;
  name: string;
  change: 'created' | 'modified' | 'deleted';
  /** L'horloge qui la date : celle de l'instance de la ligne de commande, ou de l'instance d'où elle vient. */
  hlc: string;
  columns: Array<{ column: string; before: SqlValue; after: SqlValue }>;
}

function etat(store: LedgerStore): Map<string, RowState> {
  return new Map(store.rowsNewerThan({}).map((r) => [`${r.t}\u0000${r.id}`, r]));
}

function changements(avant: Map<string, RowState>, apres: Map<string, RowState>): Changement[] {
  const out: Changement[] = [];
  for (const [cle, a] of apres) {
    const b = avant.get(cle);
    if (b && b.hlc === a.hlc) continue;
    const cols = [...new Set([...Object.keys(b?.v ?? {}), ...Object.keys(a.v)])];
    out.push({
      table: a.t,
      id: a.id,
      name: rowName(a),
      change: !b ? 'created' : !b.v['deleted_at'] && a.v['deleted_at'] ? 'deleted' : 'modified',
      hlc: a.hlc,
      columns: cols.map((column) => ({ column, before: b?.v[column] ?? null, after: a.v[column] ?? null })).filter((c) => c.before !== c.after),
    });
  }
  return out;
}

/** Un conflit, tel que l'affichage des conflits de l'application le montre (D58). */
function conflitRendu(c: Conflict) {
  return { table: c.table, id: c.rowId, name: conflictName(c), kept: c.kept, discarded: c.discarded, differences: conflictDifferences(c) };
}

/** La validation d'une proposition : son instant, l'identité de l'instance qui écrirait, l'empreinte de ce qui s'écrirait. */
function jeton(at: number, site: string, digest: string): string {
  return `${at}.${site}.${digest}`;
}

function lireJeton(v: string): { at: number; site: string; digest: string } {
  const m = /^(\d{13})\.([0-9a-f]{12})\.([0-9a-f]{64})$/.exec(v);
  if (!m) throw new MalAppelee(`--valider attend la proposition que la commande a rendue (« proposal ») : « ${v} » n’en est pas une.`);
  return { at: Number(m[1]), site: m[2]!, digest: m[3]! };
}

/** Ce qu'une commande qui écrit reçoit pour faire son geste. */
export interface Geste {
  store: LedgerStore;
  lu: Lu;
  io: Io;
  /** L'instant du geste : toute date qu'il écrit en vient. */
  at: Date;
  /** Un identifiant neuf, le même à la proposition et à sa validation. */
  nouvelId(): string;
}

const VALIDER: Argument = {
  forme: '--valider <proposition>',
  dit: 'écrit la proposition que la commande a rendue sans lui (« proposal »), à relancer avec les mêmes arguments ; sans lui, la commande propose et n’écrit rien',
};

const SORTIES_ECRITURE = {
  0: 'sans --valider : la proposition est rendue, rien n’est écrit ; avec : elle est écrite, et rendue',
  1: 'le fichier, le paquet ou ce qui décrit l’instance est refusé, le cœur refuse l’écriture, ou la proposition ne correspond plus à ce qui s’écrirait : rien n’est écrit',
  2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas sur le disque : rien n’est écrit',
} as const;

/**
 * Une commande qui écrit (#526) : appelée sans `--valider`, elle fait son geste sur le fichier ouvert en
 * mémoire et rend ce qu'il écrirait, sans rien écrire ; avec, elle refait le même geste au même instant
 * et au nom de la même instance, et n'écrit que si ce qui s'écrirait est exactement ce qu'elle a
 * proposé. Ce qu'elle écrit, le magasin l'écrit (D89).
 */
export function ecriture(options: readonly string[], geste: (g: Geste) => Record<string, unknown> | Promise<Record<string, unknown>>) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--valider', ...options], 'Donnez le chemin du fichier où écrire.');
    const valider = lu.options.get('--valider');
    const fixe = valider === undefined ? undefined : lireJeton(valider);
    const session = await ouvrirSession(lu.fichier!, io, fixe);
    const { store, at } = session;
    try {
      const avant = etat(store);
      let n = 0;
      const nouvelId = () => {
        const t = uuidv7(at);
        const h = empreinte(`${at}.${store.siteId}.${n++}`);
        return `${t.slice(0, 13)}-7${h.slice(0, 3)}-${(8 | (parseInt(h[3]!, 16) & 3)).toString(16)}${h.slice(4, 7)}-${h.slice(7, 19)}`;
      };
      let rendu: Record<string, unknown>;
      try {
        rendu = await geste({ store, lu, io, at: new Date(at), nouvelId });
      } catch (err) {
        if (err instanceof RowRefused || err instanceof FormatRefused) throw new Arret(1, err.message);
        throw err;
      }
      const changes = changements(avant, etat(store));
      const demande = args.filter((_, i) => args[i] !== '--valider' && args[i - 1] !== '--valider');
      const digest = empreinte(JSON.stringify({ demande, chemin: session.chemin, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId, changes }));
      const source = { file: lu.fichier };
      if (!fixe) {
        io.sortie(JSON.stringify({ source, written: false, proposal: jeton(at, store.siteId, digest), instance: store.siteId, changes, ...rendu }, null, 2));
        return 0;
      }
      if (fixe.digest !== digest)
        throw new Arret(1, 'La proposition ne correspond plus à ce qui s’écrirait : le fichier, ce qui décrit l’instance ou la demande ont changé depuis, ou elle est déjà écrite. Rien n’a été écrit ; faites une nouvelle proposition.');
      await enregistrer(session);
      io.sortie(JSON.stringify({ source, written: true, instance: store.siteId, changes, ...rendu }, null, 2));
      return 0;
    } finally {
      store.close();
    }
  };
}

/** Écrit un paquet d'essai dans un dossier : une instance neuve qui a changé un réglage. */
async function paquetEssai(dossier: string): Promise<string> {
  const autre = await LedgerStore.create({ sqlJs: await SQL() });
  try {
    autre.setSetting('principalCushion', 12345);
    const chemin = join(dossier, 'paquet-essai.json');
    await writeFile(chemin, JSON.stringify(exportBundle(autre, undefined, 'Essai')));
    return chemin;
  } finally {
    autre.close();
  }
}

// ── Les commandes ─────────────────────────────────────────────────────────────────────────────

const SORTIES_LECTURE = {
  0: 'le document JSON est rendu',
  1: 'le fichier est refusé : le verdict de verifier-fichier, sur la sortie d’erreur, et rien d’autre',
  2: 'la commande est mal appelée (une date mal formée comprise), ou le fichier ne se lit pas sur le disque',
} as const;

/** Les fonctions du cœur que fait toute lecture : ouvrir le fichier ou l'exemple, à une date de lecture. */
const OUVERTURE = [verifierFichier, decrireProbleme, LedgerStore, exampleLedger, estDate, todayISO] as const;

/** Une lecture : lit ses arguments, ouvre la source, et écrit le document JSON que `lire` compose. */
function lecture(options: readonly string[], lire: (source: Source, lu: Lu, today: ISODate) => Record<string, unknown>) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--date', ...options]);
    const today = lireDate(lu, '--date', todayISO());
    const source = await ouvrir(lu, io);
    if (typeof source === 'number') return source;
    const document = { readingDate: today, source: source.source, ...lire(source, lu, today) };
    io.sortie(JSON.stringify(nommer(document, source.ledger), null, 2));
    return 0;
  };
}

export const COMMANDES: readonly Commande[] = [
  {
    nom: 'verifier-fichier',
    rend:
      'en texte le verdict que l’application rendrait à l’ouverture du fichier (D58) : s’il s’ouvre, ce que l’ouverture complète, un complément par ligne ; s’il est refusé, chaque problème, nommé par sa table, sa ligne et sa colonne.',
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier à vérifier ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: { 0: 'le fichier s’ouvre', 1: 'il est refusé', 2: 'la commande est mal appelée, ou le fichier ne se lit pas sur le disque' },
    fait: [verifierFichier, decrireProbleme],
    async lancer(args, io) {
      const lu = lireArguments(args, [], 'Donnez le chemin du fichier à vérifier.');
      const octets = await lireOctets(lu.fichier!, io);
      if (!octets) return 2;
      const verdict = await verdictDe(lu.fichier!, octets);
      for (const l of verdict.lignes) io.sortie(l);
      return verdict.code;
    },
  },
  {
    nom: 'soldes',
    rend:
      'les soldes à la date de lecture, comme les écrans Comptes et Tirelires les montrent. « accounts » : chaque compte vivant ; pour un compte tiers (« third » vrai), « principalOwes », ce que le compte principal lui doit (négatif : ce qu’il doit au compte principal) ; pour les autres, « balance », le solde reconstruit, et « unallocated », le non affecté, tous deux nuls et « unknownBalance » vrai pour un compte au solde inconnu — ni solde initial saisi, ni opération importée (#535). « tirelires » : chaque tirelire vivante, son solde, « balance », et sa position réelle, « position », compte par compte.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, alive, indexLedger, hasKnownBalance, accountBalance, unallocated, settlementBalance, tirelireBalance, tirelireRealPosition],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const idx = indexLedger(ledger);
      return {
        accounts: alive(ledger.accounts).map((a) =>
          a.tracksSettlement
            ? { accountId: a.id, accountName: a.name, kind: a.kind, third: true, principalOwes: settlementBalance(a, ledger, idx, today) }
            : hasKnownBalance(ledger, a)
              ? { accountId: a.id, accountName: a.name, kind: a.kind, third: false, balance: accountBalance(a, ledger, today), unallocated: unallocated(a, ledger, idx, today) }
              : { accountId: a.id, accountName: a.name, kind: a.kind, third: false, balance: null, unallocated: null, unknownBalance: true },
        ),
        tirelires: alive(ledger.tirelires).map((e) => ({
          tirelireId: e.id,
          tirelireName: e.name,
          balance: tirelireBalance(e, idx, today),
          position: tirelireRealPosition(e, idx, today),
        })),
      };
    }),
  },
  {
    nom: 'plan',
    rend:
      'le plan d’une période, comme l’écran Plan le lit : « period », la période qui contient la date demandée ; « planReadingDate », la date à laquelle elle est lue (la date de lecture dans la période qui la contient, son premier jour ailleurs, D52) ; « plan », le plan que le cœur calcule ; « principalNetOut », le total net à sortir du compte principal ; « principalNetOutLeftAside », les comptes au solde inconnu qu’il laisse de côté (#535), chacun avec son nom ; « remainingToTransfer », pour chaque virement et chaque tirelire qu’il dote, ce qu’il reste à virer (« amount » nul et « status » nul : rien à virer sur la période) ; « gapsBetweenOtherAccounts », les écarts entre deux comptes hors du compte principal.',
    arguments: [...SOURCE, DATE, { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période à lire ; sans elle, la date de lecture' }],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, budgetPeriodContaining, periodReadingDate, computePlan, principalNetOut, principalNetOutLeftAside, remainingToTransfer, gapsBetweenOtherAccounts],
    lancer: lecture(['--periode'], ({ ledger }, lu, today) => {
      const period = budgetPeriodContaining(lireDate(lu, '--periode', today), ledger.settings.periodStartDay);
      const planReadingDate = periodReadingDate(period, today);
      const plan = computePlan(ledger, planReadingDate, today);
      return {
        period,
        planReadingDate,
        plan,
        principalNetOut: principalNetOut(plan),
        principalNetOutLeftAside: principalNetOutLeftAside(ledger, plan).map((id) => ({ accountId: id, accountName: ledger.accounts.find((a) => a.id === id)?.name ?? id })),
        remainingToTransfer: plan.transfers.flatMap((t) =>
          t.breakdown.map((b) => {
            const reste = remainingToTransfer(t, b.tirelireId);
            return { accountId: t.accountId, accountName: t.accountName, tirelireId: b.tirelireId, tirelireName: b.tirelireName, amount: reste?.amount ?? null, status: reste?.status ?? null };
          }),
        ),
        gapsBetweenOtherAccounts: gapsBetweenOtherAccounts(ledger, plan),
      };
    }),
  },
  {
    nom: 'alertes',
    rend:
      'les alertes que le cœur rend pour une lecture (#463), chacune telle qu’il la rend — son code, ses identifiants et ses noms, ses montants, ses dates, son message —, dans « alerts » ; « periods », les périodes lues.',
    arguments: [
      ...SOURCE,
      DATE,
      { forme: '--depuis AAAA-MM-JJ', dit: 'une date de la première période lue ; sans elle, la période qui contient la date de lecture' },
      { forme: '--periodes N', dit: 'le nombre de périodes lues, consécutives ; 1 par défaut' },
      { forme: '--genres code,code', dit: `seulement ces genres d’alerte, parmi : ${ALERT_CODES.join(', ')} ; sans elle, tous` },
    ],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readPeriods, readAlerts],
    lancer: lecture(['--depuis', '--periodes', '--genres'], ({ ledger }, lu, today) => {
      const brut = lu.options.get('--periodes');
      if (brut !== undefined && !/^[1-9]\d*$/.test(brut)) throw new MalAppelee(`--periodes attend un nombre entier de périodes, au moins 1 : « ${brut} » n’en est pas un.`);
      const genres = lu.options.get('--genres')?.split(',').map((g) => g.trim());
      const inconnus = (genres ?? []).filter((g) => !(ALERT_CODES as readonly string[]).includes(g));
      if (inconnus.length) throw new MalAppelee(`Genre d’alerte inconnu : ${inconnus.join(', ')}. Les genres sont : ${ALERT_CODES.join(', ')}.`);
      const reading = { today, from: lireDate(lu, '--depuis', today), ...(brut ? { count: Number(brut) } : {}) };
      return { periods: readPeriods(ledger, reading), alerts: readAlerts(ledger, reading, genres as AlertCode[] | undefined) };
    }),
  },
  {
    nom: 'operations',
    rend:
      'la liste que l’écran Opérations montre sous son filtre par défaut, « Non traitées », sans recherche ni période, dans son ordre, dans « operations » : pour chacune, sa date, son libellé, son compte, son montant et son état, et ce qui la met dans la liste — « untreated », non traitée ; « matchProposals », les reprises proposées (le flux et l’occurrence) ; « transferPairs », les paires de virement interne dont elle est un côté ; « transferToOrder », l’ordre permanent qu’elle peut devenir.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readAlerts, operationsToProcess],
    lancer: lecture([], ({ ledger }, _lu, today) => ({
      operations: operationsToProcess(ledger, readAlerts(ledger, { today }, PROCESS_ALERT_CODES)).map(({ operation: o, ...pourquoi }) => ({
        operationId: o.id,
        date: o.date,
        label: o.label,
        accountId: o.accountId,
        amount: o.amount,
        state: o.state,
        ...pourquoi,
      })),
    })),
  },
  {
    nom: 'appareil',
    rend:
      'le geste « Enregistrer » de l’écran Synchronisation pour l’instance de la ligne de commande : la ligne de l’appareil (table devices), son identité, son nom (« Appareil » s’il est vide), la personne si elle est donnée, la date de la visite ; « device », la ligne. L’application, après le retour, sait sous quel nom la ligne de commande a écrit.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier où écrire ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--nom <nom>', dit: 'le nom de l’appareil ; sans lui, celui sous lequel l’instance s’est déjà enregistrée' },
      { forme: '--personne <nom>', dit: 'la personne qui l’utilise ; sans lui, celle déjà enregistrée ; vide, aucune' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, deviceRow, rowName],
    ecrit: { essai: async () => ['--nom', 'Essai'] },
    lancer: ecriture(['--nom', '--personne'], ({ store, lu, at }) => {
      const existant = alive(store.load().devices).find((d) => d.id === store.siteId);
      const device = deviceRow(store.siteId, lu.options.get('--nom') ?? existant?.name ?? '', lu.options.get('--personne') ?? existant?.user, at);
      store.upsert('devices', device);
      return { device };
    }),
  },
  {
    nom: 'faire-paquet',
    rend:
      'le paquet de l’échange par fichier que fait Réglages, « Exporter un paquet », depuis l’instance de la ligne de commande : toutes les données, ou ce qu’une instance connue n’avait pas au dernier échange ; il porte le nom sous lequel l’instance s’est enregistrée comme appareil, s’il y en a un. Il s’écrit dans le dossier du fichier, sous le nom que Réglages donne à ses paquets, ou au chemin donné, jamais dans le clone du dépôt ; rien ne s’écrit dans le fichier. « bundle » : le chemin du paquet ; « rows » : son nombre de lignes ; « instance » : l’identité de l’instance ; « knownPeers » : les instances connues.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier dont faire le paquet ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--pour <identité>', dit: 'seulement ce que cette instance connue n’avait pas au dernier échange ; sans lui, toutes les données' },
      { forme: '--sortie <chemin>', dit: 'où écrire le paquet, hors du clone du dépôt, et ni sur le fichier ni sur ce qui décrit l’instance à côté ; sans lui, dans le dossier du fichier' },
    ],
    sorties: {
      0: 'le paquet est écrit',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé : rien n’est écrit',
      2: 'la commande est mal appelée (une instance inconnue comprise), le chemin du paquet est dans le clone du dépôt ou désigne le fichier ou ce qui décrit l’instance, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit',
    },
    fait: [verifierFichier, LedgerStore, exportBundleFor, knownPeers, bundleFileName],
    async lancer(args, io) {
      const lu = lireArguments(args, ['--pour', '--sortie'], 'Donnez le chemin du fichier dont faire le paquet.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        const pour = lu.options.get('--pour');
        const pairs = knownPeers(store);
        if (pour !== undefined && !pairs.some((p) => p.site === pour))
          throw new MalAppelee(`L’instance ${pour} n’est pas connue de la ligne de commande. ${pairs.length ? `Les instances connues : ${pairs.map((p) => p.site + (p.name ? ` (${p.name})` : '')).join(', ')}.` : 'Elle n’en connaît aucune : faites un paquet de toutes les données.'}`);
        const nom = alive(store.load().devices).find((d) => d.id === store.siteId)?.name;
        const bundle = exportBundleFor(store, pour, nom);
        const sortie = lu.options.get('--sortie');
        const chemin = sortie !== undefined ? resolve(io.cwd, sortie) : join(dirname(session.chemin), bundleFileName(store.siteId, new Date(session.at)));
        await horsDuDepot(chemin);
        await pasSurLeFichier(chemin, session.chemin);
        try {
          await writeFile(chemin, JSON.stringify(bundle));
          await enregistrerInstance(session);
        } catch (err) {
          throw new Arret(2, `Écriture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
        }
        io.sortie(
          JSON.stringify(
            { source: { file: lu.fichier }, bundle: chemin, rows: bundle.rows.length, instance: store.siteId, ...(nom ? { name: nom } : {}), ...(pour ? { for: pour } : {}), format: bundle.format, version: bundle.version, knownPeers: pairs.map(({ site, name, at }) => ({ site, ...(name ? { name } : {}), at })) },
            null,
            2,
          ),
        );
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'recevoir-paquet',
    rend:
      'l’application au fichier d’un paquet que l’application a exporté (Réglages, « Exporter un paquet »), comme « Importer un paquet… » : « bundle », d’où il vient ; « applied », les lignes qui s’appliquent ; « ignored », celles déjà connues ; « stale », celles plus anciennes que celles du fichier ; « conflicts », chaque ligne modifiée des deux côtés, comme l’application la montre — sa table, son identifiant, son nom, la version retenue (« kept »), l’écartée (« discarded ») et ce qui les distingue (« differences » : « deleted », la ligne supprimée d’un côté ; « columns », chaque colonne qui diffère). Ensuite, la ligne de commande connaît l’instance du paquet.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier où écrire ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--paquet <paquet.json>', dit: 'le paquet que l’application a exporté' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, checkBundle, importBundle, conflictName, conflictDifferences],
    ecrit: { essai: async (dossier) => ['--paquet', await paquetEssai(dossier)] },
    lancer: ecriture(['--paquet'], async ({ store, lu, io }) => {
      const p = lu.options.get('--paquet');
      if (p === undefined) throw new MalAppelee('Donnez le paquet à recevoir : --paquet <paquet.json>.');
      let texte: string;
      try {
        texte = await readFile(resolve(io.cwd, p), 'utf8');
      } catch (err) {
        throw new Arret(2, `Lecture impossible de ${p} : ${err instanceof Error ? err.message : String(err)}`);
      }
      let bundle: unknown;
      try {
        bundle = JSON.parse(texte);
      } catch {
        throw new Arret(1, `${p} : paquet illisible, ce n’est pas un paquet de synchronisation Tirelire. Rien n’a été écrit.`);
      }
      checkBundle(bundle);
      const r = importBundle(store, bundle as StateBundle);
      const b = bundle as StateBundle;
      return { bundle: { file: p, site: b.site, ...(b.name ? { name: b.name } : {}) }, applied: r.applied, ignored: r.ignored, stale: r.stale, conflicts: r.conflicts.map(conflitRendu) };
    }),
  },
];

// ── L'aide, et le lancement ───────────────────────────────────────────────────────────────────

/** La ligne d'appel d'une commande : le fichier ou l'exemple, l'un ou l'autre ; les options entre crochets. */
function synopsis(args: readonly Argument[]): string {
  const formes = args.map((a) => a.forme);
  const source = formes.includes('<fichier.sqlite>') && formes.includes('--exemple');
  return formes
    .filter((f) => !(source && f === '--exemple'))
    .map((f) => (source && f === '<fichier.sqlite>' ? '(<fichier.sqlite> | --exemple)' : f.startsWith('--') ? `[${f}]` : f))
    .join(' ');
}

/** L'aide, produite de la table : chaque commande, ce qu'elle rend, ses arguments et ses codes de sortie. */
export function aide(commandes: readonly Commande[] = COMMANDES): string {
  const lignes = [
    'La ligne de commande de Tirelire lit un fichier sur la machine, ou l’exemple de l’application, et rend ce que le cœur calcule. Les lectures n’écrivent rien ; les commandes qui écrivent dans le fichier l’écrivent comme une instance de l’application, et seulement ce qui a été validé. Rien ne sort de la machine.',
    '',
    `Appel, depuis la racine d’un clone du dépôt : ${APPEL} <commande> [arguments]`,
    `Cette aide : ${APPEL} aide`,
    '',
    'Les lectures rendent un document JSON sur la sortie standard : les montants en centimes entiers signés, les dates en AAAA-MM-JJ ; chaque compte, tirelire, besoin, catégorie, flux et opération porte son identifiant et, à côté, le nom que l’application lui montre (pour une opération, son libellé). « readingDate » : la date de lecture. Les erreurs vont sur la sortie d’erreur.',
    '',
    'Les commandes qui écrivent dans le fichier (« Écrit dans le fichier : oui ») proposent, puis écrivent sur validation. Appelées sans --valider, elles n’écrivent rien et rendent ce qu’elles écriraient : « changes », chaque ligne, avec sa table (« table »), son identifiant (« id »), le nom que l’application lui montre (« name »), si elle est créée, modifiée ou supprimée (« change » : created, modified, deleted), l’horloge qui la date (« hlc »), et chaque colonne qui change, avec sa valeur avant (« before ») et après (« after ») ; « proposal », la proposition. Pour écrire, relancez la même commande, avec les mêmes arguments et --valider <proposition> : elle écrit exactement les lignes et les valeurs proposées (« written » vrai), ou refuse, code 1, sans rien écrire, si ce qui s’écrirait n’est plus ce qu’elle a rendu — le fichier a changé, la demande n’est plus la même, ou la proposition est déjà écrite — : il faut une nouvelle proposition.',
    '',
    'La ligne de commande écrit comme une instance (D58) : ce qui la décrit — son identité, son horloge, ce qu’elle sait des autres — se garde à côté du fichier, dans <fichier.sqlite>.instance.json, jamais dans le fichier ni dans un paquet. Elle naît à la première commande qui écrit ou fait un paquet, d’une identité qu’aucune ligne du fichier ne porte ; si le fichier n’est plus tel qu’elle l’a laissé, elle garde son identité et son horloge et redéduit de ses lignes ce qu’elle sait. Un fichier, un paquet ou un état d’instance d’un autre format que celui de ce clone est refusé, code 1, sans rien écrire.',
    '',
    'Les commandes :',
  ];
  for (const c of commandes) {
    lignes.push('', `${c.nom} ${synopsis(c.arguments)}`.trimEnd(), `  Rend ${c.rend}`);
    lignes.push(`  Écrit dans le fichier : ${c.ecrit ? 'oui — propose sans --valider, écrit avec' : 'non'}`);
    if (c.arguments.length) lignes.push('  Arguments :', ...c.arguments.map((a) => `    ${a.forme} : ${a.dit}`));
    lignes.push('  Codes de sortie :', ...Object.entries(c.sorties).map(([code, dit]) => `    ${code} : ${dit}`));
  }
  return lignes.join('\n');
}

/**
 * Lance la commande que nomment les arguments, et rend son code de sortie. Sans commande, ou pour
 * l'aide (`aide`, `--help`, `-h`) : l'aide, code 0 ; une commande inconnue : l'aide, code 2.
 */
export async function executer(args: readonly string[], io: Io, commandes: readonly Commande[] = COMMANDES): Promise<number> {
  const [nom, ...reste] = args;
  if (nom === undefined || nom === 'aide' || nom === '--help' || nom === '-h') {
    io.sortie(aide(commandes));
    return 0;
  }
  const commande = commandes.find((c) => c.nom === nom);
  if (!commande) {
    io.erreur(`Commande inconnue : ${nom}.\n`);
    io.erreur(aide(commandes));
    return 2;
  }
  try {
    return await commande.lancer(reste, io);
  } catch (err) {
    if (err instanceof Arret) {
      io.erreur(err.message);
      return err.code;
    }
    if (!(err instanceof MalAppelee)) throw err;
    io.erreur(`${err.message} L’aide : ${APPEL} aide`);
    return 2;
  }
}
