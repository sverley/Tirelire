/**
 * Dépôt SQLite (sql.js, WebAssembly). Le fichier est un état (D58) : les tables, et sur chaque ligne
 * l'horloge logique de sa dernière écriture, appareil compris. Aucun journal : une ligne réécrite
 * remplace l'ancienne, et le fichier ne grossit qu'avec les données.
 *
 * Toute écriture locale passe par `upsert` / `remove` / `setSetting` ; ce qui vient d'une autre
 * instance passe par `receive`, qui fusionne ligne par ligne (la plus récente gagne), une ventilation
 * entière (#568), et rend, pour que l'utilisateur la voie, la version écartée d'une ligne modifiée des
 * deux côtés. Le conflit
 * n'est gardé nulle part : il se montre à la synchronisation qui le détecte.
 *
 * Ce qui décrit l'instance — son identité, son horloge, ce qu'elle sait des autres, ses curseurs de
 * relais — n'est pas dans le fichier : c'est `InstanceState`, que l'appelant garde à côté
 * (`instanceState()`) et rend à l'ouverture. Un fichier ouvert sans elle, ou restauré, donne une instance
 * neuve (`instanceApresRemplacement`, #741).
 *
 * Le compte principal naît avec la base (D40), sous la même identité partout (D58), avant toute
 * écriture : sa ligne par défaut porte une horloge vide, celle d'une ligne que personne n'a écrite.
 * Elle ne voyage pas (`rowsNewerThan` ne l'envoie pas) et s'efface devant toute ligne reçue, sans
 * conflit, quel que soit l'âge des deux bases : ce qui est renseigné l'emporte sur le défaut. La
 * première écriture locale lui donne une horloge, et elle voyage alors comme toute autre ligne.
 *
 * Le fichier porte l'identité de son jeu de données (D100), tirée à sa création ou, pour un fichier
 * fabriqué qui l'omet, à son ouverture. Les lignes d'un autre jeu se refusent toujours, avant toute
 * écriture : seule une instance vierge prend l'identité d'un autre jeu, par une invitation (#740).
 */
import { LIEU } from '#lieu';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { settingProblem } from './formes.js';
import { formatTimestamp, HLC, parseTimestamp } from './hlc.js';
import { normalizeLabel, uuidv4, uuidv7 } from './ids.js';
import { adjustmentAnswerId, DEFAULT_SETTINGS, defaultMainAccount, emptyLedger, MAIN_ACCOUNT_ID, type Ledger, type Settings } from './model.js';
import { CLE_CLES_REMPLACEES, CLE_DU_JEU, CLE_RELAIS_ADRESSE, CLE_RELAIS_DEMANDE, CLE_SALONS_A_PREVENIR, CLE_SANS_RELAIS, CLES_DU_RELAIS, DEMANDE_A_FAIRE, newSiteId } from './sauvegarde.js';
import {
  createTableSQL,
  DATASET_ID_KEY,
  FILE_FORMAT,
  FORMAT_VERSION,
  HLC_COLUMN,
  LEDGER_KEYS,
  rowProblem,
  SYSTEM_SQL,
  TABLES,
  type ColumnDef,
  type LedgerKey,
  type TableDef,
} from './schema.js';
import { lireBase, messageDeRefus, type Completion, type Lecture, type Probleme } from './verification.js';

/** Pour chaque instance, la plus grande horloge vue d'elle (D58). */
export type Knowledge = Record<string, string>;

/** Valeur SQL d'une colonne, telle qu'elle voyage. */
export type SqlValue = string | number | null;

/** Une ligne telle qu'elle voyage entre instances : table SQL, identifiant, horloge, colonnes. */
export interface RowState {
  t: string;
  id: string;
  hlc: string;
  v: Record<string, SqlValue>;
}

/** Une ligne modifiée des deux côtés : la version retenue, partout la même, et l'écartée. Jamais gardé. */
export interface Conflict {
  id: string;
  table: string;
  rowId: string;
  kept: RowState;
  discarded: RowState;
  /** Quand cette instance l'a rencontré. */
  at: string;
}

export interface PeerInfo {
  knowledge: Knowledge;
  name?: string;
  at: string;
}

/**
 * Ce qui décrit une instance et reste à elle (D58) : jamais dans le fichier, jamais dans un paquet.
 * `knowledge` n'a de sens qu'avec l'état qu'il accompagne : absent, il se déduit des lignes.
 */
export interface InstanceState {
  siteId: string;
  /** Le jeu de données que cet état accompagne (D100) : ce qu'il retient des échanges ne vaut que pour lui. */
  dataset?: string;
  /** Plus grande horloge émise ou reçue : garde l'horloge croissante, même après une restauration. */
  lastHlc?: string;
  knowledge?: Knowledge;
  /** Ce que l'instance sait des autres, par identifiant. */
  peers?: Record<string, PeerInfo>;
  /** Valeurs propres à l'instance (curseurs du relais). */
  local?: Record<string, string>;
}

export type RefusalReason = 'illisible' | 'etranger' | 'ancien' | 'recent' | 'invalide' | 'autre-jeu' | 'sans-cle' | 'autre-cle' | 'cle-remplacee' | 'abime' | 'incomplet';

/** Un fichier ou un paquet qui n'est pas au format de cette version : rien n'en a été écrit. */
export class FormatRefused extends Error {
  constructor(
    readonly reason: RefusalReason,
    message: string,
  ) {
    super(message);
    this.name = 'FormatRefused';
  }
}

/**
 * Un fichier Tirelire de ce format, mais qui ne le respecte pas (#198) : rien n'a été ouvert, écrit
 * ni effacé (D30). Le message nomme le premier problème et dit combien d'autres il y a ; `problemes`
 * les porte tous.
 */
export class FichierRefuse extends FormatRefused {
  constructor(readonly problemes: Probleme[]) {
    super('invalide', messageDeRefus(problemes));
    this.name = 'FichierRefuse';
  }
}

/** Une ligne qui ne s'écrit pas : rien n'a été écrit, et le message nomme la table et la colonne. */
export class RowRefused extends Error {
  constructor(
    readonly table: string,
    message: string,
  ) {
    super(`Écriture refusée : ${message} Rien n’a été écrit.`);
    this.name = 'RowRefused';
  }
}

export const REFUSAL_MESSAGES: Record<RefusalReason, string> = {
  illisible: 'Ce fichier n’est pas une base de données : ce n’est pas un fichier Tirelire.',
  etranger: 'Ce fichier est une base de données, mais pas un fichier Tirelire : il n’en porte pas le marqueur de format.',
  ancien:
    `Ce fichier vient d’une version antérieure de Tirelire, dont le format n’est plus lu : le format a changé avant la première version publiée, sans reprise des anciens fichiers.${LIEU.fichierAncien}`,
  recent: `Ce fichier vient d’une version plus récente de Tirelire, dont le format n’est pas encore lu ici : ${LIEU.mettezAJourPourUnFichier}.`,
  invalide: 'Ce fichier Tirelire ne s’ouvre pas, il ne respecte pas le format.',
  'autre-jeu':
    'Ce sont deux jeux de données différents, celui de cet appareil et celui de l’autre : ils ne se mélangent pas. Rien n’a été écrit. Pour rejoindre l’autre jeu, demandez une invitation à l’autre appareil (« Inviter un autre appareil »), puis rejoignez-le avec elle ici (Synchronisation, « Rejoindre ») : elle l’ouvre à côté, sans toucher à vos données.',
  'sans-cle':
    'Cet appareil n’a pas de clé pour ses données : sans elle, rien ne se synchronise. Invitez l’autre appareil depuis celui-ci, ou rejoignez l’autre avec son invitation (Synchronisation). Rien n’a été écrit ni envoyé.',
  'autre-cle':
    'Les deux appareils n’ont pas la même clé : ils ne tiennent pas le même jeu de données, ou l’un des deux a une ancienne clé. Invitez l’un depuis l’autre (Synchronisation, « Inviter un autre appareil »). Rien n’a été écrit.',
  'cle-remplacee': 'La clé de ce jeu a été remplacée. Demandez une nouvelle invitation. Vos données sont toujours là.',
  abime: 'Ce paquet est abîmé : il n’est plus tel que l’autre appareil l’a fait. Faites-en un nouveau. Rien n’a été écrit.',
  incomplet:
    'Ce paquet ne porte pas tout ce qui manque à cet appareil : il suppose connues des données que celui-ci n’a pas. Rien n’a été écrit. Demandez à l’autre appareil un paquet de toutes les données (Réglages, « Exporter un paquet »).',
};

/** Des lignes ou une invitation d'un autre jeu de données (D100) : rien n'a été écrit. */
export class OtherDatasetRefused extends FormatRefused {
  constructor() {
    super('autre-jeu', REFUSAL_MESSAGES['autre-jeu']);
    this.name = 'OtherDatasetRefused';
  }
}

export interface StoreOptions {
  /** Contenu d'un fichier SQLite existant. */
  bytes?: Uint8Array;
  /**
   * Le fichier vient de l'utilisateur — une restauration, un fichier fabriqué hors de l'application :
   * il est vérifié en entier, et ce qui lui manque et se déduit se complète (#198). Sans cette option,
   * le fichier que l'application tient déjà ne passe que par le contrôle du format.
   */
  verifier?: boolean;
  /** L'instance qui ouvre le fichier ; sans elle, une instance neuve. */
  instance?: InstanceState;
  /** Raccourci : identifiant de l'instance, sans le reste de son état. */
  siteId?: string;
  /** Instance sql.js déjà initialisée (sinon initialisée ici). */
  sqlJs?: SqlJsStatic;
  /** Localisation du .wasm (navigateur). */
  locateFile?: (file: string) => string;
  now?: () => number;
}

export interface ReceiveOptions {
  /** Ce que l'émetteur savait quand il a choisi les lignes : sert à reconnaître un conflit. */
  senderKnowledge: Knowledge;
  /**
   * Ce que la réception apprend à cette instance. L'appelant ne reçoit que des lignes qui couvrent tout ce
   * que l'émetteur savait au-delà de ce que l'instance savait déjà (#741).
   */
  learn?: Knowledge;
  /**
   * Le jeu de données d'où viennent les lignes (D100). Un autre que celui du fichier se refuse : son
   * identité ne se prend que par une invitation (#740).
   */
  dataset?: string;
  /**
   * Ce que l'émetteur supposait connu. Si l'instance n'en sait pas tout, il peut manquer des lignes entre ce
   * qu'elle a et celles-ci : elles se refusent (`incomplet`), pour que le fichier n'ait jamais de trou (#741).
   */
  base?: Knowledge;
}

export interface ReceiveResult {
  applied: number;
  ignored: number;
  stale: number;
  conflicts: Conflict[];
}

type Row = Record<string, unknown>;

const SETTINGS_TABLE = 'settings';
const PARTS_TABLE = TABLES.subOperations!.name;

/** Instance qui a écrit une horloge. */
export function siteOf(hlc: string): string {
  return parseTimestamp(hlc).site;
}

/** `a` sait-il tout ce que `b` sait ? */
export function knowledgeCovers(a: Knowledge, b: Knowledge): boolean {
  return Object.entries(b).every(([site, h]) => (a[site] ?? '') >= h);
}

/** Ce que savent `a` et `b` réunis. */
export function knowledgeUnion(a: Knowledge, b: Knowledge): Knowledge {
  const union = { ...a };
  for (const [site, h] of Object.entries(b)) if ((union[site] ?? '') < h) union[site] = h;
  return union;
}

export class LedgerStore {
  readonly siteId: string;
  private readonly hlc: HLC;
  private listeners = new Set<() => void>();
  /** Un geste « tout ou rien » est en cours : a-t-il changé quelque chose ? */
  private enSuspens: { change: boolean } | undefined;
  private enTransaction = false;
  private knowledge: Knowledge;
  private lastHlc: string | undefined;
  private peers: Record<string, PeerInfo>;
  private local: Record<string, string>;
  /** Ce que l'ouverture a complété dans un fichier vérifié ; rien pour un autre. */
  readonly completion: Completion = { tables: [], colonnes: [], horloges: [], comptePrincipal: false, identite: false };

  private constructor(
    private readonly db: Database,
    instance: InstanceState,
    /** L'heure de l'appareil, en millisecondes. */
    readonly now: () => number,
    /** L'identité que l'ouverture a tirée au sort, s'il en a fallu une (D100). */
    private readonly identiteTiree: string | undefined,
  ) {
    this.siteId = instance.siteId;
    this.hlc = new HLC(this.siteId, now);
    const found = this.scanKnowledge();
    // Ce que l'instance retient des échanges d'un autre jeu ne vaut rien pour celui-ci (D100, #671).
    const memeJeu = instance.dataset === this.datasetId;
    this.knowledge = memeJeu && instance.knowledge ? { ...instance.knowledge } : found;
    this.peers = memeJeu ? { ...(instance.peers ?? {}) } : {};
    this.local = { ...(instance.local ?? {}) };
    if (!memeJeu) this.oublierLeJeu();
    const highest = [instance.lastHlc, ...Object.values(found), ...Object.values(instance.knowledge ?? {})].filter((h): h is string => !!h);
    for (const h of highest) this.hlc.receive(h);
    // Sans horloge gardée par l'instance (fichier ouvert tel quel, sauvegarde restaurée), ses
    // écritures d'avant l'ouverture ont pu aller plus loin que le fichier : repartir après
    // l'instant présent les place toutes derrière les nouvelles.
    if (!instance.lastHlc) this.hlc.receive(formatTimestamp({ wall: now() + 1, counter: 0, site: this.siteId }));
    this.lastHlc = instance.lastHlc;
  }

  static async create(opts: StoreOptions = {}): Promise<LedgerStore> {
    const SQL = opts.sqlJs ?? (await initSqlJs(opts.locateFile ? { locateFile: opts.locateFile } : {}));
    let db: Database;
    let lecture: Lecture | undefined;
    if (opts.bytes && opts.verifier) {
      const lu = openChecked(SQL, opts.bytes);
      try {
        lecture = lireBase(lu);
      } finally {
        lu.close();
      }
      if (lecture.problemes.length) throw new FichierRefuse(lecture.problemes);
      db = rebuild(SQL, lecture);
    } else if (opts.bytes) {
      db = openChecked(SQL, opts.bytes);
      for (const sql of SYSTEM_SQL) db.run(sql);
      for (const t of Object.values(TABLES)) db.run(createTableSQL(t));
    } else {
      db = newDatabase(SQL);
    }
    // Une ligne remplacée ne laisse rien d'elle dans le fichier : pas de trace de ce qui a changé.
    db.run('PRAGMA secure_delete = ON');
    bornWithMainAccount(db);
    const identiteTiree = drawDatasetId(db);
    const instance: InstanceState = opts.instance ?? { siteId: opts.siteId ?? newSiteId() };
    const store = new LedgerStore(db, instance, opts.now ?? (() => Date.now()), identiteTiree);
    if (lecture) store.complete(lecture.completion);
    return store;
  }

  /**
   * Date les lignes sans horloge d'un fichier fabriqué, au nom de cette instance (D58) : elles
   * deviennent des lignes de l'application, et partent à la synchronisation comme les autres.
   */
  private complete(completion: Completion): void {
    Object.assign(this.completion, completion);
    if (!completion.horloges.length) return;
    this.transaction(() => {
      for (const { table, id } of completion.horloges) {
        const key = table === SETTINGS_TABLE ? 'key' : 'id';
        this.db.run(`UPDATE ${table} SET ${HLC_COLUMN} = ? WHERE ${key} = ?`, [this.tick(), id]);
      }
    });
  }

  /** Ce qui décrit cette instance, à garder à côté du fichier, jamais dedans. */
  instanceState(): InstanceState {
    return {
      siteId: this.siteId,
      dataset: this.datasetId,
      ...(this.lastHlc ? { lastHlc: this.lastHlc } : {}),
      knowledge: { ...this.knowledge },
      peers: structuredClone(this.peers),
      local: { ...this.local },
    };
  }

  /** L'identité du jeu de données que porte le fichier (D100). */
  get datasetId(): string {
    return readDatasetId(this.db)!;
  }

  /** L'identité du fichier a-t-elle été tirée à cette ouverture — une base neuve, un fichier qui l'omet ? */
  get datasetIdDrawn(): boolean {
    return this.datasetId === this.identiteTiree;
  }

  /** L'instance est-elle vierge (D100) : aucune ligne ni aucun réglage n'y a jamais été écrit ? */
  isBlank(): boolean {
    return Object.keys(this.scanKnowledge()).length === 0;
  }

  /** Ce que cette instance sait des autres et d'elle-même : la plus grande horloge vue de chacune. */
  getKnowledge(): Knowledge {
    return { ...this.knowledge };
  }

  // -------------------------------------------------------------------------
  // Lecture
  // -------------------------------------------------------------------------

  load(): Ledger {
    const ledger = emptyLedger();
    for (const key of LEDGER_KEYS) {
      (ledger[key] as unknown[]) = this.readTable(TABLES[key]!);
    }
    // Ce qui se recalcule ne se stocke pas (D58, D89) : le libellé normalisé se déduit du libellé.
    for (const op of ledger.operations) op.normalizedLabel = normalizeLabel(op.label);
    ledger.settings = this.readSettings();
    return ledger;
  }

  private readTable(t: TableDef): Row[] {
    const stmt = this.db.prepare(`SELECT * FROM ${t.name}`);
    const rows: Row[] = [];
    try {
      while (stmt.step()) rows.push(fromRow(t, stmt.getAsObject() as Row));
    } finally {
      stmt.free();
    }
    return rows;
  }

  readSettings(): Settings {
    const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    const stmt = this.db.prepare(`SELECT key, value FROM settings`);
    try {
      while (stmt.step()) {
        const r = stmt.getAsObject() as { key: string; value: string | null };
        if (r.value !== null) s[r.key] = JSON.parse(r.value);
      }
    } finally {
      stmt.free();
    }
    // L'identité est celle de l'instance, jamais celle d'une donnée.
    s['siteId'] = this.siteId;
    return s as unknown as Settings;
  }

  // -------------------------------------------------------------------------
  // Écriture locale
  // -------------------------------------------------------------------------

  /**
   * Insère ou réécrit une ligne entière, avec une nouvelle horloge ; rien si elle ne change pas.
   * Une ligne qui ne s'écrit pas — colonne obligatoire vide, valeur hors de son énumération — est
   * refusée avant d'écrire, en nommant la table et la colonne (`RowRefused`).
   */
  upsert<K extends LedgerKey>(key: K, row: Ledger[K][number]): void {
    const t = TABLES[key]!;
    const r = row as unknown as Row;
    const v: Record<string, SqlValue> = {};
    for (const col of t.columns) if (col.prop !== 'id') v[col.col] = toSql(col, r[col.prop]);
    const problem = rowProblem(t, r['id'], v);
    if (problem) throw new RowRefused(t.name, problem);
    this.refuserPaireOrpheline(t.name, v);
    const existing = this.readRowState(t.name, r['id'] as string);
    if (existing && sameValues(existing.v, v)) return;
    this.transaction(() => this.writeRow({ t: t.name, id: r['id'] as string, hlc: this.tick(), v }));
    // Changer un placement retire le refus de le corriger (#748) : il gardait celui d'avant, et sa ligne, qui ne
    // désigne que la tirelire, ne dirait pas entre quels comptes.
    if (key === 'tirelires' && existing && existing.v['placement'] !== v['placement']) this.remove('adjustmentAnswers', adjustmentAnswerId('placementAdjustment', r['id'] as string));
    this.notify();
  }

  /**
   * Suppression logique : la ligne reste, datée, et la suppression voyage comme une écriture. Le
   * compte principal ne se supprime pas : il existe dans toute base (D40), et le refus le dit.
   */
  remove(key: LedgerKey, id: string): void {
    const t = TABLES[key]!;
    const col = t.columns.find((c) => c.prop === 'deletedAt');
    if (!col) throw new Error(`${t.name} ne supporte pas la suppression logique`);
    const existing = this.readRowState(t.name, id);
    if (!existing || existing.v[col.col]) return;
    const v = { ...existing.v, [col.col]: new Date(this.now()).toISOString() };
    const problem = rowProblem(t, id, v);
    if (problem) throw new RowRefused(t.name, problem);
    this.transaction(() => this.writeRow({ ...existing, hlc: this.tick(), v }));
    this.notify();
  }

  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (key === 'siteId') return; // l'identité de l'instance n'est pas un réglage partagé
    if (jsonEq(this.readSettings()[key], value)) return;
    const problem = settingProblem(key, value === undefined ? null : JSON.stringify(value));
    if (problem) throw new RowRefused(SETTINGS_TABLE, problem);
    this.transaction(() => this.writeRow({ t: SETTINGS_TABLE, id: key, hlc: this.tick(), v: { value: JSON.stringify(value) } }));
    this.notify();
  }

  /**
   * Écrit, en entier ou pas du tout, des lignes qu'un geste a composées sur une copie de ces données (#615) :
   * leurs valeurs telles quelles, date de suppression comprise, et rien d'autre. C'est une écriture de cette
   * instance : chaque ligne prend une horloge neuve, et ceux qui écoutent les changements sont prévenus.
   */
  writeRows(rows: ReadonlyArray<Omit<RowState, 'hlc'>>): void {
    if (!rows.length) return;
    this.toutOuRien(() => {
      for (const { t, id, v } of rows) {
        const problem = t === SETTINGS_TABLE ? settingProblem(id, v['value'] ?? null) : rowProblem(tableByName(t)!, id, v);
        if (problem) throw new RowRefused(t, problem);
        this.writeRow({ t, id, hlc: this.tick(), v });
      }
      for (const { t, v } of rows) this.refuserPaireOrpheline(t, v);
      this.notify();
    });
  }

  /** Une paire dite distincte désigne deux opérations du fichier (#578, point 11) ; sinon, elle est refusée. */
  private refuserPaireOrpheline(table: string, v: Record<string, SqlValue>): void {
    if (table !== TABLES.distinctPairs!.name) return;
    for (const col of ['first_operation_id', 'second_operation_id']) {
      const id = v[col] ?? null;
      if (!this.db.exec(`SELECT 1 FROM ${TABLES.operations!.name} WHERE id = ?`, [id])[0]?.values.length)
        throw new RowRefused(table, `${table}.${col} désigne « ${String(id)} », absent de la table ${TABLES.operations!.name}.`);
    }
  }

  private tick(): string {
    const h = this.hlc.tick();
    this.lastHlc = h;
    this.learnOne(h);
    return h;
  }

  private writeRow(row: RowState): void {
    if (row.t === SETTINGS_TABLE) {
      this.db.run(
        `INSERT INTO settings (key, value, ${HLC_COLUMN}) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, ${HLC_COLUMN} = excluded.${HLC_COLUMN}`,
        [row.id, row.v['value'] ?? null, row.hlc],
      );
      return;
    }
    const t = tableByName(row.t)!;
    const cols = t.columns.filter((c) => c.col !== 'id');
    const names = [...cols.map((c) => c.col), HLC_COLUMN];
    const values: SqlValue[] = [row.id, ...cols.map((c) => row.v[c.col] ?? null), row.hlc];
    this.db.run(
      `INSERT INTO ${t.name} (id, ${names.join(', ')}) VALUES (${values.map(() => '?').join(', ')}) ` +
        `ON CONFLICT(id) DO UPDATE SET ${names.map((n) => `${n} = excluded.${n}`).join(', ')}`,
      values,
    );
  }

  private readRowState(table: string, id: string): RowState | undefined {
    if (table === SETTINGS_TABLE) {
      const r = this.db.exec(`SELECT value, ${HLC_COLUMN} FROM settings WHERE key = ?`, [id])[0]?.values[0];
      return r ? { t: table, id, hlc: (r[1] as string | null) ?? '', v: { value: r[0] as SqlValue } } : undefined;
    }
    const t = tableByName(table)!;
    const cols = t.columns.filter((c) => c.col !== 'id');
    const r = this.db.exec(`SELECT ${[...cols.map((c) => c.col), HLC_COLUMN].join(', ')} FROM ${t.name} WHERE id = ?`, [id])[0]?.values[0];
    if (!r) return undefined;
    const v: Record<string, SqlValue> = {};
    cols.forEach((c, i) => (v[c.col] = (r[i] as SqlValue) ?? null));
    return { t: table, id, hlc: (r[cols.length] as string | null) ?? '', v };
  }

  // -------------------------------------------------------------------------
  // Synchronisation par delta d'état (D58)
  // -------------------------------------------------------------------------

  /**
   * Les lignes que ne connaît pas une instance qui sait `known` : celles dont l'horloge dépasse ce
   * qu'elle a vu de leur auteur. Une ventilation part entière dès qu'une de ses parts en est : elle se fusionne entière (#568), et
   * l'autre instance a pu remplacer une part qu'elle avait vue de celle-ci.
   */
  rowsNewerThan(known: Knowledge): RowState[] {
    const out: RowState[] = [];
    const isNewer = (row: RowState): boolean => !covers(known, row.hlc);
    for (const row of this.allRows()) if (row.t !== PARTS_TABLE && isNewer(row)) out.push(row);
    for (const division of byDivision(this.allRows([TABLES.subOperations!], false)).values()) if (division.some(isNewer)) out.push(...division.filter((row) => row.hlc));
    return out;
  }

  private *allRows(tables: TableDef[] = Object.values(TABLES), settings = true): Generator<RowState> {
    for (const t of tables) {
      const cols = t.columns.filter((c) => c.col !== 'id');
      const stmt = this.db.prepare(`SELECT id, ${[...cols.map((c) => c.col), HLC_COLUMN].join(', ')} FROM ${t.name}`);
      try {
        while (stmt.step()) {
          const r = stmt.get();
          const v: Record<string, SqlValue> = {};
          cols.forEach((c, i) => (v[c.col] = (r[i + 1] as SqlValue) ?? null));
          yield { t: t.name, id: r[0] as string, hlc: (r[cols.length + 1] as string | null) ?? '', v };
        }
      } finally {
        stmt.free();
      }
    }
    if (!settings) return;
    const stmt = this.db.prepare(`SELECT key, value, ${HLC_COLUMN} FROM settings`);
    try {
      while (stmt.step()) {
        const r = stmt.get();
        yield { t: SETTINGS_TABLE, id: r[0] as string, hlc: (r[2] as string | null) ?? '', v: { value: (r[1] as SqlValue) ?? null } };
      }
    } finally {
      stmt.free();
    }
  }

  /**
   * Fusionne des lignes venues d'une autre instance, ligne entière, la plus récente gagne,
   * suppression comprise. Une ligne modifiée des deux côtés sans que l'un ait vu l'autre est un
   * conflit : les deux instances retiennent la même version, et l'écartée est rendue pour être
   * montrée, sans être gardée. Les parts d'une ventilation se fusionnent ensemble
   * (`receiveDivisions`). Tout ou rien : une ligne illisible refuse le paquet entier, sans rien écrire,
   * et des lignes d'un autre jeu, ou qui en supposent d'autres connues, aussi (`ReceiveOptions`).
   */
  receive(rows: RowState[], opts: ReceiveOptions): ReceiveResult {
    if (opts.dataset !== undefined && opts.dataset !== this.datasetId) throw new OtherDatasetRefused();
    if (opts.base && !knowledgeCovers(this.knowledge, opts.base)) throw refused('incomplet');
    for (const row of rows) checkRow(row);
    const result: ReceiveResult = { applied: 0, ignored: 0, stale: 0, conflicts: [] };
    const before = { hlc: this.hlc.etat(), knowledge: { ...this.knowledge }, lastHlc: this.lastHlc };
    try {
      this.transaction(() => {
        // D'abord tout ce que l'horloge reçoit : ce que la fusion écrit elle-même vient après.
        for (const h of Object.values(opts.learn ?? {})) this.hlc.receive(h);
        for (const row of rows) this.hlc.receive(row.hlc);
        for (const row of rows) {
          if (row.t === PARTS_TABLE) continue;
          const local = this.readRowState(row.t, row.id);
          if (local && local.hlc === row.hlc) {
            result.ignored++;
            continue;
          }
          const incomingWins = !local || row.hlc > local.hlc;
          if (local && !sameValues(local.v, row.v)) {
            const senderSawLocal = !local.hlc || (opts.senderKnowledge[siteOf(local.hlc)] ?? '') >= local.hlc;
            const weSawIncoming = (this.knowledge[siteOf(row.hlc)] ?? '') >= row.hlc;
            if (!senderSawLocal && !weSawIncoming) {
              const conflict: Conflict = {
                id: uuidv7(),
                table: row.t,
                rowId: row.id,
                kept: incomingWins ? row : local,
                discarded: incomingWins ? local : row,
                at: new Date().toISOString(),
              };
              result.conflicts.push(conflict);
            }
          }
          if (incomingWins) {
            this.writeRow(row);
            result.applied++;
          } else {
            result.stale++;
          }
        }
        // Un paquet incomplet peut annoncer une paire avant ses opérations : un autre échange les apportera.
        if (opts.learn) for (const row of rows) this.refuserPaireOrpheline(row.t, row.v);
        this.receiveDivisions(rows.filter((row) => row.t === PARTS_TABLE), opts.senderKnowledge, result);
        this.removeOrphanSubOperations();
        this.retireDiscardedSmoothings(result.conflicts);
        result.conflicts = this.partConflictsAsKept(result.conflicts, opts.senderKnowledge);
        if (opts.learn) {
          for (const row of rows) this.learnOne(row.hlc);
          for (const h of Object.values(opts.learn)) this.learnOne(h);
        }
        this.lastHlc = this.hlc.etat();
      });
    } catch (err) {
      this.hlc.restore(before.hlc);
      this.knowledge = before.knowledge;
      this.lastHlc = before.lastHlc;
      throw err;
    }
    this.notify();
    return result;
  }

  /**
   * Prend la clé du jeu `dataset` ; vierge, l'instance en prend aussi l'identité (D100, #740), et oublie ce
   * qu'elle retenait du sien. Une clé différente nomme un autre salon : ce qui est retenu du relais repart de
   * zéro, et l'instance y demandera ce qui lui manque (#741).
   */
  joinDataset(dataset: string, key: string): void {
    const autre = dataset !== this.datasetId;
    if (autre && !this.isBlank()) throw new OtherDatasetRefused();
    if (autre) {
      this.db.run(`UPDATE meta SET value = ? WHERE key = ?`, [dataset, DATASET_ID_KEY]);
      this.peers = {};
      this.oublierLeJeu();
    }
    if (this.local[CLE_DU_JEU] !== key) {
      this.oublierLeRelais();
      this.local[CLE_DU_JEU] = key;
      this.local[CLE_RELAIS_DEMANDE] = DEMANDE_A_FAIRE;
    }
    this.notify();
  }

  private oublierLeRelais(): void {
    for (const cle of CLES_DU_RELAIS) delete this.local[cle];
  }

  /** Ce que l'instance ne retient que pour un jeu : sa clé, son relais et ce qu'elle en a lu et déposé. */
  private oublierLeJeu(): void {
    this.oublierLeRelais();
    delete this.local[CLE_RELAIS_ADRESSE];
    delete this.local[CLE_SANS_RELAIS];
    delete this.local[CLE_DU_JEU];
    delete this.local[CLE_CLES_REMPLACEES];
    delete this.local[CLE_SALONS_A_PREVENIR];
  }

  /**
   * Une ventilation se fusionne entière (D58, #568) : les parts d'un même niveau d'une opération ne
   * valent qu'ensemble (D27). Des deux versions, celle dont la dernière écriture est la plus récente
   * est gardée telle quelle, horloges comprises ; une part que seule l'autre porte est retirée. Écrites
   * sans se voir, elles sont un conflit : chaque part que l'écartée portait ou avait retirée, et qui
   * n'est pas gardée ainsi, est rendue avec la version retenue de sa ligne.
   *
   * La part retirée ici garde l'horloge qu'elle avait, et prend pour date celle de la version retenue :
   * les deux instances écrivent la même ligne, la version retenue ne paraît pas plus récente qu'elle
   * n'est, et qui sait avoir vu une horloge a toujours la ligne qui la portait.
   */
  private receiveDivisions(rows: RowState[], senderKnowledge: Knowledge, result: ReceiveResult): void {
    if (!rows.length) return;
    const ours = byDivision(this.allRows([TABLES.subOperations!], false));
    for (const [division, incoming] of byDivision(rows)) {
      const local = new Map((ours.get(division) ?? []).map((row) => [row.id, row]));
      const remote = new Map(incoming.map((row) => [row.id, row]));
      // Une instance d'une version antérieure n'envoie que les parts que nous n'avions pas vues : les
      // autres sont chez elle comme ici.
      for (const row of local.values()) if (!remote.has(row.id) && covers(senderKnowledge, row.hlc)) remote.set(row.id, row);
      const localHlc = lastHlcOf(local.values());
      const remoteHlc = lastHlcOf(remote.values());
      const incomingWins = remoteHlc > localHlc;
      const [kept, discarded] = incomingWins ? [remote, local] : [local, remote];
      const deletedAt = new Date(parseTimestamp(incomingWins ? remoteHlc : localHlc).wall).toISOString();

      const outcome = new Map(kept);
      for (const row of discarded.values()) {
        const same = kept.get(row.id);
        if (!same) outcome.set(row.id, isDeleted(row) ? row : { ...row, v: { ...row.v, deleted_at: deletedAt } });
        // La même version des deux côtés, chacune passée par d'autres fusions.
        else if (localHlc === remoteHlc && (row.hlc > same.hlc || (row.hlc === same.hlc && isDeleted(row)))) outcome.set(row.id, row);
      }

      if (localHlc !== remoteHlc && !covers(senderKnowledge, localHlc) && !covers(this.knowledge, remoteHlc)) {
        const seenByKept = incomingWins ? senderKnowledge : this.knowledge;
        for (const row of discarded.values()) {
          const now = outcome.get(row.id)!;
          const differs = isDeleted(row) ? !isDeleted(now) && !covers(seenByKept, row.hlc) : !sameValues(row.v, now.v);
          if (differs) result.conflicts.push({ id: uuidv7(), table: row.t, rowId: row.id, kept: now, discarded: row, at: new Date().toISOString() });
        }
      }

      for (const row of outcome.values()) {
        const before = local.get(row.id);
        if (!before || before.hlc !== row.hlc || !sameValues(before.v, row.v)) this.writeRow(row);
      }
      for (const row of incoming) {
        const before = local.get(row.id);
        if (before && before.hlc === row.hlc && sameValues(before.v, row.v)) result.ignored++;
        else if (outcome.get(row.id) === row) result.applied++;
        else result.stale++;
      }
    }
  }

  /**
   * Les conflits des parts, une fois retirées celles que contenait un niveau retiré (#297) : la version
   * retenue est la ligne que l'instance garde. Une part que la ventilation retenue gardait et qui
   * disparaît ainsi est elle-même l'écartée, si elle avait été écrite sans que l'autre l'ait vue ;
   * sinon, retirée partout comme l'autre le voulait, elle n'est pas un conflit.
   */
  private partConflictsAsKept(conflicts: Conflict[], senderKnowledge: Knowledge): Conflict[] {
    return conflicts.flatMap((c) => {
      if (c.table !== PARTS_TABLE) return [c];
      const kept = this.readRowState(c.table, c.rowId)!;
      if (!isDeleted(kept) || !isDeleted(c.discarded)) return [{ ...c, kept }];
      return covers(senderKnowledge, c.kept.hlc) && covers(this.knowledge, c.kept.hlc) ? [] : [{ ...c, kept, discarded: c.kept }];
    });
  }

  /**
   * Une sous-opération ne reste pas sans le niveau qui la contient (D88, #297) : quand une
   * instance retire un niveau pendant qu'une autre y ajoutait une sous-opération, la fusion laisse
   * celle-ci sous un niveau retiré. Elle est retirée à son tour, datée de la suppression de ce
   * niveau : toute instance qui fait la même fusion écrit la même ligne, sans conflit (D58).
   */
  private removeOrphanSubOperations(): void {
    const t = TABLES.subOperations!;
    for (;;) {
      const orphans = this.db.exec(
        `SELECT c.id, p.deleted_at FROM ${t.name} c JOIN ${t.name} p ON c.parent_id = p.id WHERE c.deleted_at IS NULL AND p.deleted_at IS NOT NULL`,
      )[0]?.values;
      if (!orphans?.length) return;
      for (const [id, deletedAt] of orphans) {
        const row = this.readRowState(t.name, id as string)!;
        this.writeRow({ ...row, hlc: this.tick(), v: { ...row.v, deleted_at: deletedAt as SqlValue } });
      }
    }
  }

  /**
   * Deux instances qui répondent au manque d'une même échéance écrivent la même réponse (#184) : la
   * synchronisation garde la plus récente et montre l'autre comme un conflit. Le lissage de la
   * réponse écartée ne répond plus à rien : sa saisie et ses sous-opérations sont retirées, datées de
   * la réponse retenue, si bien que les deux instances qui voient le conflit écrivent les mêmes lignes
   * (D58) et qu'aucune part ne compte deux fois. Une réponse à une proposition d'ajustement acceptée
   * comme un lissage se traite de même (#547).
   */
  private retireDiscardedSmoothings(conflicts: Conflict[]): void {
    const answers = new Set([TABLES.shortfallAnswers!.name, TABLES.adjustmentAnswers!.name]);
    for (const c of conflicts) {
      if (!answers.has(c.table)) continue;
      const discarded = c.discarded.v['operation_id'];
      if (typeof discarded !== 'string' || discarded === c.kept.v['operation_id']) continue;
      const deletedAt = new Date(parseTimestamp(c.kept.hlc).wall).toISOString();
      const subs = this.db.exec(`SELECT id FROM ${TABLES.subOperations!.name} WHERE operation_id = ? AND deleted_at IS NULL`, [discarded])[0]?.values ?? [];
      for (const [table, id] of [...subs.map(([id]) => [TABLES.subOperations!.name, id as string] as const), [TABLES.operations!.name, discarded] as const]) {
        const row = this.readRowState(table, id);
        if (!row || row.v['deleted_at'] != null) continue;
        this.writeRow({ ...row, hlc: this.tick(), v: { ...row.v, deleted_at: deletedAt } });
      }
    }
  }

  /**
   * Mémorise ce qu'un pair sait, pour ne lui envoyer ensuite que ce qui lui manque. Un pair qui ne dit
   * pas son nom garde celui qu'on lui connaît.
   */
  notePeer(site: string, knowledge: Knowledge, name: string | undefined = this.peers[site]?.name): void {
    this.peers[site] = { knowledge: { ...knowledge }, ...(name ? { name } : {}), at: new Date().toISOString() };
    this.notify();
  }

  /** Pairs rencontrés, avec ce qu'ils savaient au dernier échange. */
  listPeers(): Array<{ site: string } & PeerInfo> {
    return Object.entries(this.peers).map(([site, p]) => ({ site, ...p }));
  }

  getLocal(key: string): string | undefined {
    return this.local[key];
  }

  /** Rien à enregistrer quand la valeur est déjà celle-là : relire le relais en attendant n'écrit rien (#31). */
  setLocal(key: string, value: string | undefined): void {
    if (this.local[key] === value) return;
    if (value === undefined) delete this.local[key];
    else this.local[key] = value;
    this.notify();
  }

  private learnOne(h: string): void {
    if (!h) return;
    const site = siteOf(h);
    if ((this.knowledge[site] ?? '') < h) this.knowledge[site] = h;
  }

  private scanKnowledge(): Knowledge {
    const k: Knowledge = {};
    const names = [...Object.values(TABLES).map((t) => t.name), SETTINGS_TABLE];
    for (const name of names) {
      const r = this.db.exec(`SELECT ${HLC_COLUMN} FROM ${name} WHERE ${HLC_COLUMN} IS NOT NULL AND ${HLC_COLUMN} <> ''`)[0];
      for (const [h] of r?.values ?? []) {
        const site = siteOf(h as string);
        if ((k[site] ?? '') < (h as string)) k[site] = h as string;
      }
    }
    return k;
  }

  // -------------------------------------------------------------------------
  // Divers
  // -------------------------------------------------------------------------

  /** Le fichier : les tables et leur format, sans rien de l'instance. */
  export(): Uint8Array {
    return this.db.export();
  }

  /** Requête SQL libre (exploration et tests). */
  query(sql: string, params: unknown[] = []): Row[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as never);
    const out: Row[] = [];
    try {
      while (stmt.step()) out.push(stmt.getAsObject() as Row);
    } finally {
      stmt.free();
    }
    return out;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.db.close();
  }

  /**
   * Fait `f`, ce qu'elle écrit compris, en entier ou pas du tout (#599) : si elle échoue, le fichier,
   * l'horloge et ce que l'instance sait d'elle-même et des autres (D58) sont ceux d'avant, et l'erreur
   * remonte. Chaque ligne passe toujours par `upsert`, `remove` ou `setSetting`. Ceux qui écoutent les
   * changements ne sont prévenus qu'à la fin, une seule fois, et jamais d'un essai défait. `f` ne doit
   * ni attendre, ni exporter le fichier.
   */
  toutOuRien<T>(f: () => T): T {
    if (this.enSuspens) return f();
    const avant = { hlc: this.hlc.etat(), lastHlc: this.lastHlc, knowledge: { ...this.knowledge }, peers: { ...this.peers }, local: { ...this.local } };
    const suspens = (this.enSuspens = { change: false });
    let rendu!: T;
    try {
      this.transaction(() => {
        rendu = f();
      });
    } catch (err) {
      this.hlc.restore(avant.hlc);
      this.lastHlc = avant.lastHlc;
      this.knowledge = avant.knowledge;
      this.peers = avant.peers;
      this.local = avant.local;
      throw err;
    } finally {
      this.enSuspens = undefined;
    }
    if (suspens.change) this.notify();
    return rendu;
  }

  private notify(): void {
    if (this.enSuspens) {
      this.enSuspens.change = true;
      return;
    }
    for (const l of this.listeners) l();
  }

  /** Une transaction ; dans une autre, un point de reprise de celle-ci. */
  private transaction(fn: () => void): void {
    const dedans = this.enTransaction;
    this.db.run(dedans ? 'SAVEPOINT ligne' : 'BEGIN');
    this.enTransaction = true;
    try {
      fn();
      this.db.run(dedans ? 'RELEASE ligne' : 'COMMIT');
    } catch (err) {
      // Sur certaines erreurs (fichier ou mémoire pleins), SQLite a déjà défait la transaction : l'échec
      // de ce retour ne doit pas remplacer la raison de l'échec.
      try {
        this.db.run(dedans ? 'ROLLBACK TO ligne; RELEASE ligne' : 'ROLLBACK');
      } catch {
        // rien à défaire
      }
      throw err;
    } finally {
      this.enTransaction = dedans;
    }
  }
}

// ---------------------------------------------------------------------------

function readDatasetId(db: Database): string | undefined {
  return (db.exec(`SELECT value FROM meta WHERE key = ?`, [DATASET_ID_KEY])[0]?.values[0]?.[0] as string | null | undefined) || undefined;
}

/** Tire l'identité du jeu si la base n'en porte pas (D100), et la rend ; rien si elle en a une. */
function drawDatasetId(db: Database): string | undefined {
  if (readDatasetId(db)) return undefined;
  const id = uuidv4();
  db.run(`DELETE FROM meta WHERE key = ?`, [DATASET_ID_KEY]);
  db.run(`INSERT INTO meta (key, value) VALUES (?, ?)`, [DATASET_ID_KEY, id]);
  return id;
}

/**
 * Toute base a son compte principal, dès sa naissance et sans aucun geste (D40) : s'il manque, sa
 * ligne par défaut est posée avec une horloge vide — jamais écrite, elle cède devant toute ligne
 * renseignée. Une base qui l'a déjà, renseigné ou non, n'est pas touchée.
 */
function bornWithMainAccount(db: Database): void {
  const t = TABLES['accounts']!;
  const account = defaultMainAccount() as unknown as Row;
  const cols = t.columns.filter((c) => c.col !== 'id');
  const names = [...cols.map((c) => c.col), HLC_COLUMN];
  const values: SqlValue[] = [MAIN_ACCOUNT_ID, ...cols.map((c) => toSql(c, account[c.prop])), ''];
  db.run(`INSERT OR IGNORE INTO ${t.name} (id, ${names.join(', ')}) VALUES (${values.map(() => '?').join(', ')})`, values);
}

/**
 * Ouvre un fichier seulement s'il est au format de cette version. Rien n'est écrit dans le fichier
 * refusé : sql.js travaille sur une copie, et l'appelant n'enregistre rien tant que l'ouverture
 * n'a pas réussi.
 */
function openChecked(SQL: SqlJsStatic, bytes: Uint8Array): Database {
  let db: Database;
  let tables: Set<string>;
  try {
    db = new SQL.Database(bytes);
    tables = new Set((db.exec(`SELECT name FROM sqlite_master WHERE type = 'table'`)[0]?.values ?? []).map((v) => v[0] as string));
  } catch {
    throw refused('illisible');
  }
  if (tables.has('meta')) {
    // Une table `meta` à laquelle manque `key` ou `value` est hors du format : refusée en le disant, pas sur une erreur SQL (D30, D58, #199).
    const presentes = new Set((db.exec(`PRAGMA table_info(meta)`)[0]?.values ?? []).map((r) => r[1] as string));
    const manquantes = ['key', 'value'].filter((c) => !presentes.has(c));
    if (manquantes.length) {
      db.close();
      throw new FichierRefuse(manquantes.map((colonne) => ({ table: 'meta', colonne, message: `La table « meta » n’a pas sa colonne « ${colonne} » : elle porte « key » et « value ».` })));
    }
  }
  const meta = tables.has('meta') ? new Map((db.exec(`SELECT key, value FROM meta`)[0]?.values ?? []).map((v) => [v[0] as string, v[1] as string])) : new Map<string, string>();
  const format = meta.get('format');
  if (format !== FILE_FORMAT) {
    db.close();
    // Le format de l'application avant D58 : un journal de changements, une identité dans `meta`.
    const earlier = tables.has('changes') || tables.has('cell_versions') || meta.has('site_id') || meta.has('model_version');
    throw refused(earlier && format === undefined ? 'ancien' : 'etranger');
  }
  const version = Number(meta.get('format_version'));
  if (version !== FORMAT_VERSION) {
    db.close();
    throw refused(Number.isFinite(version) && version > FORMAT_VERSION ? 'recent' : 'ancien');
  }
  return db;
}

/** Une base vide, au format de cette version ; `drawDatasetId` lui donne son identité. */
function newDatabase(SQL: SqlJsStatic): Database {
  const db = new SQL.Database();
  for (const sql of SYSTEM_SQL) db.run(sql);
  for (const t of Object.values(TABLES)) db.run(createTableSQL(t));
  db.run(`INSERT INTO meta (key, value) VALUES ('format', ?), ('format_version', ?)`, [FILE_FORMAT, String(FORMAT_VERSION)]);
  return db;
}

/**
 * Le fichier ouvert, réécrit au format de cette version depuis ce qu'en a lu la vérification : les
 * tables et les colonnes absentes y sont, vides ; rien d'autre que le fichier n'y entre (#198).
 */
function rebuild(SQL: SqlJsStatic, lecture: Lecture): Database {
  const db = newDatabase(SQL);
  try {
    if (lecture.identite) db.run(`INSERT INTO meta (key, value) VALUES (?, ?)`, [DATASET_ID_KEY, lecture.identite]);
    for (const t of Object.values(TABLES)) {
      const names = ['id', ...t.columns.filter((c) => c.col !== 'id').map((c) => c.col), HLC_COLUMN];
      const sql = `INSERT INTO ${t.name} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`;
      for (const l of lecture.lignes.get(t.name) ?? []) db.run(sql, [l.id, ...names.slice(1, -1).map((n) => l.v[n] ?? null), l.hlc]);
    }
    for (const l of lecture.lignes.get(SETTINGS_TABLE) ?? []) db.run(`INSERT INTO settings (key, value, ${HLC_COLUMN}) VALUES (?, ?, ?)`, [l.id, l.v['value'] ?? null, l.hlc]);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

/** Ce que l'ouverture d'un fichier répondrait, sans rien ouvrir ni écrire (#198, point 5). */
export type Verdict =
  | { ouvre: true; completion: Completion }
  | { ouvre: false; message: string; reason: RefusalReason; problemes: Probleme[] };

/**
 * Vérifie un fichier comme à son ouverture par l'utilisateur — restauration, fichier fabriqué — et
 * rend le même verdict, avec chaque problème nommé, pas seulement le premier. Rien ne sort de la
 * machine, rien n'est écrit (I7, D30).
 */
export async function verifierFichier(bytes: Uint8Array, opts: { sqlJs?: SqlJsStatic } = {}): Promise<Verdict> {
  const SQL = opts.sqlJs ?? (await initSqlJs());
  let db: Database;
  try {
    db = openChecked(SQL, bytes);
  } catch (err) {
    if (err instanceof FormatRefused) return { ouvre: false, message: err.message, reason: err.reason, problemes: err instanceof FichierRefuse ? err.problemes : [] };
    throw err;
  }
  let lecture: Lecture;
  try {
    lecture = lireBase(db);
  } finally {
    db.close();
  }
  if (lecture.problemes.length) return { ouvre: false, message: messageDeRefus(lecture.problemes), reason: 'invalide', problemes: lecture.problemes };
  return { ouvre: true, completion: lecture.completion };
}

function refused(reason: RefusalReason): FormatRefused {
  return new FormatRefused(reason, REFUSAL_MESSAGES[reason]);
}

function tableByName(name: string): TableDef | undefined {
  return Object.values(TABLES).find((t) => t.name === name);
}

/** Une ligne reçue est-elle lisible par ce format ? Sinon le paquet est refusé en entier. */
function checkRow(row: RowState): void {
  const bad = (why: string) => new FormatRefused('etranger', `Ligne reçue illisible (${why}) : ce paquet n’est pas au format de cette version de Tirelire. Rien n’a été écrit.`);
  if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id || typeof row.hlc !== 'string' || !row.v || typeof row.v !== 'object')
    throw bad('forme');
  try {
    parseTimestamp(row.hlc);
  } catch {
    throw bad(`horloge ${String(row.hlc)}`);
  }
  if (row.t === SETTINGS_TABLE) {
    if (Object.keys(row.v).some((k) => k !== 'value')) throw bad('réglage');
    const problem = settingProblem(row.id, row.v['value'] ?? null);
    if (problem) throw new FormatRefused('etranger', `Ligne reçue refusée : ${problem} Rien n’a été écrit.`);
    return;
  }
  const t = tableByName(row.t);
  if (!t) throw bad(`table ${String(row.t)}`);
  const known = new Set(t.columns.map((c) => c.col));
  for (const [k, val] of Object.entries(row.v)) {
    if (!known.has(k) || k === 'id') throw bad(`colonne ${t.name}.${k}`);
    if (val !== null && typeof val !== 'string' && typeof val !== 'number') throw bad(`valeur ${t.name}.${k}`);
  }
  const problem = rowProblem(t, row.id, row.v);
  if (problem) throw new FormatRefused('etranger', `Ligne reçue refusée : ${problem} Rien n’a été écrit.`);
}

function sameValues(a: Record<string, SqlValue>, b: Record<string, SqlValue>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if ((a[k] ?? null) !== (b[k] ?? null)) return false;
  return true;
}

/** `known` a-t-il vu cette horloge ? Une horloge vide n'est celle d'aucune écriture. */
function covers(known: Knowledge, hlc: string): boolean {
  return !hlc || (known[siteOf(hlc)] ?? '') >= hlc;
}

function isDeleted(row: RowState): boolean {
  return (row.v['deleted_at'] ?? null) !== null;
}

/** L'horloge de la dernière écriture d'une ventilation, retraits compris ; vide sans aucune part. */
function lastHlcOf(rows: Iterable<RowState>): string {
  let last = '';
  for (const row of rows) if (row.hlc > last) last = row.hlc;
  return last;
}

/** Les parts par ventilation : un niveau d'une opération (D27, D88), dont une part ne change jamais. */
function byDivision(rows: Iterable<RowState>): Map<string, RowState[]> {
  const out = new Map<string, RowState[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.v['operation_id'], row.v['parent_id'] ?? null]);
    const division = out.get(key);
    if (division) division.push(row);
    else out.set(key, [row]);
  }
  return out;
}

function toSql(col: ColumnDef, value: unknown): string | number | null {
  if (value === undefined || value === null) return null;
  switch (col.type) {
    case 'json':
      return JSON.stringify(value);
    case 'boolean':
      return value ? 1 : 0;
    case 'integer':
    case 'real':
      return Number(value);
    default:
      return String(value);
  }
}

function fromRow(t: TableDef, raw: Row): Row {
  const out: Row = {};
  for (const col of t.columns) {
    const v = raw[col.col];
    if (v === null || v === undefined) continue;
    switch (col.type) {
      case 'json':
        out[col.prop] = JSON.parse(v as string);
        break;
      case 'boolean':
        out[col.prop] = v === 1 || v === true;
        break;
      default:
        out[col.prop] = v;
    }
  }
  return out;
}

function jsonEq(a: unknown, b: unknown): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
