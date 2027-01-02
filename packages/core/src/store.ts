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
import { withPendingReadings } from './banque-attente.js';
import { LIEU } from '#lieu';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import { ledgerInReadingOrder } from './ordre-des-lignes.js';
import { estUnReglage, settingProblem } from './formes.js';
import { formatTimestamp, HLC, parseTimestamp } from './hlc.js';
import { normalizeLabel, uuidv4, uuidv7 } from './ids.js';
import { adjustmentAnswerId, DEFAULT_SETTINGS, defaultMainAccount, emptyLedger, MAIN_ACCOUNT_ID, type Ledger, type Settings } from './model.js';
import { CLE_ARRIVEES_VUES, CLE_ASSISTANTS_EN_ATTENTE, CLE_AUTEURS_INCONNUS, CLE_PASSAGES, CLE_CLES_GARDEES, CLE_CLES_REMPLACEES, CLE_COPIE, CLE_DU_JEU, CLE_MEMBRES, CLE_RELAIS_ADRESSE, CLE_RELAIS_DEMANDE, CLE_IDENTITE_RADIEE, CLE_PASSKEYS_D_ICI, CLE_REMISES, CLE_SALONS_A_PREVENIR, CLE_SANS_RELAIS, CLE_SECRET_IDENTITE, CLE_SORT_DU_GROUPE, CLE_TROUSSEAU, CLES_DE_L_ENTREE, CLES_DU_RELAIS, DEMANDE_A_FAIRE, newSiteId } from './sauvegarde.js';
import { checkRow, covers, isDeleted, lastHlcOf, lineOf, PARTS_TABLE, sameValues, SETTINGS_TABLE } from './lignes.js';
import { assistantSites } from './membres.js';
import { resemblingPairs } from './paires.js';
import { MESSAGE_PROTEGEE } from './protection.js';
import { aPlat, aRelire, ecrireExtra, lireExtra, memeJson, ranger, reecrire, type Rangee } from './rangement.js';
import {
  createTableSQL,
  DATASET_ID_KEY,
  EXTRA_COLUMN,
  EXTRA_ROWS_TABLE,
  FILE_FORMAT,
  FORMAT_MIN,
  FORMAT_MIN_KEY,
  FORMAT_VERSION,
  HLC_COLUMN,
  LEDGER_KEYS,
  META_KEYS,
  OLDEST_READ,
  rowProblem,
  SYSTEM_SQL,
  tableByName,
  TABLES,
  type ColumnDef,
  type LedgerKey,
  type TableDef,
} from './schema.js';
import { lireBase, messageDeRefus, type Completion, type Lecture, type Probleme } from './verification.js';
import type { Takeover } from './format-11.js';
import { formerFormatsText, formerOrigin, repriseDe, type FormerFormat } from './reprises.js';

/** Pour chaque instance, la plus grande horloge vue d'elle (D58). */
export type Knowledge = Record<string, string>;

/** Valeur SQL d'une colonne, telle qu'elle voyage. */
export type SqlValue = string | number | null;

/**
 * Une ligne telle qu'elle voyage entre instances : table SQL, identifiant, horloge, colonnes. Elle est **à plat** :
 * une table ou une colonne que cette version ne connaît pas y est comme les autres (D100, #43).
 */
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

export type RefusalReason = 'illisible' | 'etranger' | 'ancien' | 'a-reprendre' | 'recent' | 'invalide' | 'autre-jeu' | 'sans-cle' | 'autre-cle' | 'cle-remplacee' | 'abime' | 'incomplet' | 'inconnu' | 'radie';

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

/** Un geste qui remplacerait, redécouperait ou retirerait une ventilation d'une version plus récente (D100, #43). */
export class VentilationProtegee extends RowRefused {
  constructor() {
    super(PARTS_TABLE, MESSAGE_PROTEGEE);
    this.name = 'VentilationProtegee';
  }
}

export const REFUSAL_MESSAGES: Record<Exclude<RefusalReason, 'a-reprendre'>, string> = {
  illisible: 'Ce fichier n’est pas une base de données : ce n’est pas un fichier Tirelire.',
  etranger: 'Ce fichier est une base de données, mais pas un fichier Tirelire : il n’en porte pas le marqueur de format.',
  ancien: `Ce fichier, écrit par une version antérieure de Tirelire, est d’un format qui n’est plus lu : cette version ouvre le format ${FORMAT_VERSION}${formerFormatsText()}.${LIEU.fichierAncien}`,
  recent: `Ce fichier est d’un format plus récent que le ${FORMAT_VERSION}, celui de cette version de Tirelire : ${LIEU.mettezAJourPourUnFichier}.`,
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
  inconnu:
    'L’appareil qui a fait ce message n’est pas de confiance ici. Faites-le approuver, ou synchronisez d’abord avec celui qui l’a fait entrer. Rien n’a été écrit.',
  radie: 'Cet appareil a été radié du groupe : il garde ses données, mais n’envoie et ne reçoit plus rien. Pour revenir, demandez une nouvelle invitation.',
};

/** Ce que l'application tient est d'un format d'avant (D30, #818, #1026) : il se reprend par un geste, et rien n'a changé. */
export class TakeoverNeeded extends FormatRefused {
  constructor(readonly from: FormerFormat) {
    super('a-reprendre', `Ces données sont ${formerOrigin(from)} : elles se reprennent, sans rien perdre, avant de s’ouvrir. Rien n’a changé.`);
    this.name = 'TakeoverNeeded';
  }
}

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
   *
   * Un fichier d'un format d'avant ne se reprend qu'avec elle, ou avec `reprendre` (D30, #818, #1026) ; sans l'une ni
   * l'autre, il est refusé (`a-reprendre`) : ce que l'application tient ne se convertit pas sans un geste.
   */
  verifier?: boolean;
  /** Le geste qui reprend ce que l'application tenait dans un format d'avant : un lien perdu, qu'un échange à venir peut combler, ne l'arrête pas. */
  reprendre?: boolean;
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
  /** La plus ancienne version qui peut lire et modifier ces lignes : le fichier la prend si elle dépasse la sienne (D100). */
  min?: number;
  /** Ce qui suit la réception ligne par ligne (#924, `retour.ts`). */
  witness?: ReceiveWitness;
}

/** Une ligne, ou une ventilation qui en vaut une seule : les parts d'un niveau (`level`) de l'opération `id` (#568). */
export interface LineKey {
  t: string;
  id: string;
  level: string | null;
}

/** Suit une réception (#924) : ce qui va changer, les versions reçues, retenues ou non, et ce que la fusion écrit d'elle-même. */
export interface ReceiveWitness {
  /** La réception va peut-être écrire cette ligne : rien n'en a encore changé. */
  touch(line: LineKey): void;
  /** Une version reçue ; d'une ventilation, `parts` sont ses parts vivantes. */
  received(line: LineKey, hlc: string, value: Record<string, SqlValue> | RowState[]): void;
  /** La fusion vient d'écrire cette ligne à la suite d'une écriture de l'autre. */
  followed(line: LineKey, cause: { hlc: string; line: LineKey }): void;
}

export interface ReceiveResult {
  applied: number;
  ignored: number;
  stale: number;
  conflicts: Conflict[];
}

type Row = Record<string, unknown>;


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
  private site: string;
  private hlc: HLC;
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
  /**
   * Les valeurs gardées dont cette version connaît le nom et qui ne passent pas la vérification, telles que l'ouverture
   * les a trouvées (D100, #43) : elles restent gardées, et le fichier s'ouvre.
   */
  readonly gardees: Probleme[] = [];
  /** Ce que l'ouverture a repris d'un fichier au format 11 (#818) ; absent pour un autre. */
  readonly takeover?: Takeover;
  /** Le format d'avant dont l'ouverture a repris le fichier (D30) ; absent s'il était de celui-ci. */
  readonly convertedFrom?: FormerFormat;
  /** Les lignes d'une table connue qui restent gardées à part, par `cleDe`. */
  private readonly aPart = new Set<string>();
  /** Les opérations dont la ventilation vient d'une version plus récente ; relu après chaque geste et chaque réception. */
  private protegees: Set<string> | undefined;
  /**
   * Les opérations que des gestes ont laissées telles quelles, leur ventilation venant d'une version plus récente
   * (D100) : qui les a faits le dit (`direLaissees`), puis la vide.
   */
  readonly laissees = new Set<string>();
  /** Les ventilations protégées que touche le geste en cours, telles qu'il les a trouvées. */
  private readonly structures = new Map<string, string>();
  /** Les opérations dont une part vient de s'écrire (`tenirLesVentilations`). */
  private readonly ventilees = new Set<string>();

  private constructor(
    private readonly db: Database,
    instance: InstanceState,
    /** L'heure de l'appareil, en millisecondes. */
    readonly now: () => number,
    /** L'identité que l'ouverture a tirée au sort, s'il en a fallu une (D100). */
    private readonly identiteTiree: string | undefined,
  ) {
    this.site = instance.siteId;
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
    let tenue: Lecture | undefined;
    let devices: string[] | undefined;
    const ouvert = opts.bytes && openChecked(SQL, opts.bytes);
    const previous = ouvert?.previous;
    if (ouvert && (opts.verifier || (previous && opts.reprendre))) {
      const { min } = ouvert;
      try {
        ({ lecture, devices } = lireEnEntier(ouvert));
      } finally {
        ouvert.db.close();
      }
      const problemes = opts.verifier ? lecture.problemes : lecture.horsLiens;
      if (problemes.length) throw new FichierRefuse(problemes);
      db = rebuild(SQL, lecture, min);
    } else if (ouvert) {
      const { db: lu, version, min } = ouvert;
      if (previous) {
        lu.close();
        throw new TakeoverNeeded(previous);
      }
      if (version === FORMAT_VERSION && !aRanger(lu)) {
        db = lu;
        for (const sql of SYSTEM_SQL) db.run(sql);
        for (const t of Object.values(TABLES)) db.run(createTableSQL(t));
        writeFormatMin(db, min);
      } else {
        // Écrit par une autre version, ou une valeur gardée peut reprendre sa place (D100) : le fichier se réécrit au
        // format de celle-ci. Un lien perdu, qu'un échange à venir peut combler, ne l'empêche pas de s'ouvrir.
        try {
          tenue = lireBase(lu, { plusRecent: version > FORMAT_VERSION });
        } finally {
          lu.close();
        }
        if (tenue.horsLiens.length) throw new FichierRefuse(tenue.horsLiens);
        db = rebuild(SQL, tenue, min);
      }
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
    if (devices) store.takeOver(devices);
    if (previous) (store as { convertedFrom?: FormerFormat }).convertedFrom = previous;
    for (const l of (lecture ?? tenue)?.inconnues ?? []) if (tableByName(l.table) || (l.table === SETTINGS_TABLE && estUnReglage(l.id))) store.aPart.add(cleDe(l.table, l.id));
    store.gardees.push(...((lecture ?? tenue)?.gardees ?? []));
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
        const h = this.tick();
        if (table === SETTINGS_TABLE || tableByName(table)) this.db.run(`UPDATE ${table} SET ${HLC_COLUMN} = ? WHERE ${table === SETTINGS_TABLE ? 'key' : 'id'} = ?`, [h, id]);
        this.db.run(`UPDATE ${EXTRA_ROWS_TABLE} SET ${HLC_COLUMN} = ? WHERE "table" = ? AND id = ?`, [h, table, id]);
      }
    });
  }

  /**
   * Achève la reprise d'un fichier au format 11 (#818) : les opérations importées qui s'y ressemblent se
   * disent distinctes. Rien n'y sépare deux achats d'un double venu d'une synchronisation ; elles comptaient toutes.
   */
  private takeOver(devices: string[]): void {
    const pairs = resemblingPairs(this.load());
    this.writeRows(pairs.map((p) => ({ t: TABLES.distinctPairs!.name, id: p.id, v: { first_operation_id: p.firstOperationId, second_operation_id: p.secondOperationId, deleted_at: null } })));
    (this as { takeover?: Takeover }).takeover = { pairs: pairs.length, devices: devices.filter((d) => d !== this.siteId) };
  }

  /** L'identité de l'instance (D58) : la même toute sa vie, sauf `takeSite`. */
  get siteId(): string {
    return this.site;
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

  /** La plus ancienne version qui peut lire et modifier ce fichier (D100) : chaque message et chaque paquet la porte. */
  get formatMin(): number {
    return Number(this.db.exec(`SELECT value FROM meta WHERE key = ?`, [FORMAT_MIN_KEY])[0]!.values[0]![0]);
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

  /** Le grand livre, dans l'ordre que ses lignes portent, et non celui où elles sont arrivées dans ce fichier (#879). */
  load(): Ledger {
    const ledger = emptyLedger();
    for (const key of LEDGER_KEYS) {
      (ledger[key] as unknown[]) = this.readTable(TABLES[key]!);
    }
    // Ce qui se recalcule ne se stocke pas (D58, D89) : le libellé normalisé se déduit du libellé.
    for (const op of ledger.operations) op.normalizedLabel = normalizeLabel(op.label);
    ledger.settings = this.readSettings();
    return withPendingReadings(this, ledgerInReadingOrder(ledger));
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
    if (t.name === PARTS_TABLE) {
      if (!this.enSuspens) return this.toutOuRien(() => this.upsert(key, row));
      this.toucherVentilation(r['id'] as string, v['operation_id'] ?? null);
    }
    const existing = this.readRowState(t.name, r['id'] as string);
    // La copie d'une part d'une version plus récente en garde l'inconnu, qu'elle prenne ou non la place d'une part vivante
    // (D100). Une part qui n'en dit rien, ou qui dit le sien, garde celui de sa ligne.
    const porte = r['fromNewer'] as Record<string, SqlValue> | undefined;
    const inconnu = existing && !isDeleted(existing) && memeJson(porte ?? existing.rangee.extra, existing.rangee.extra) ? undefined : porte;
    const plat = inconnu ? reecrire(t, ranger(t, inconnu), v) : existing ? reecrire(t, existing.rangee, v) : v;
    if (existing && sameValues(existing.v, plat)) return;
    this.transaction(() => this.writeRow({ t: t.name, id: r['id'] as string, hlc: this.tick(), v: plat }));
    // Changer un placement retire le refus de le corriger (#748) : il gardait celui d'avant, et sa ligne, qui ne
    // désigne que la tirelire, ne dirait pas entre quels comptes.
    if (key === 'tirelires' && existing && existing.v['placement'] !== plat['placement']) this.remove('adjustmentAnswers', adjustmentAnswerId('placementAdjustment', r['id'] as string));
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
    if (t.name === PARTS_TABLE) {
      if (!this.enSuspens) return this.toutOuRien(() => this.remove(key, id));
      this.toucherVentilation(id, null);
    }
    const existing = this.readRowState(t.name, id);
    if (!existing || existing.v[col.col]) return;
    const deletedAt = new Date(this.now()).toISOString();
    const v = { ...existing.v, [col.col]: deletedAt };
    const problem = rowProblem(t, id, { ...existing.rangee.cols, [col.col]: deletedAt });
    if (problem) throw new RowRefused(t.name, problem);
    this.transaction(() => this.writeRow({ t: t.name, id, hlc: this.tick(), v }));
    this.notify();
  }

  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (key === 'siteId') return; // l'identité de l'instance n'est pas un réglage partagé
    if (jsonEq(this.readSettings()[key], value)) return;
    const problem = settingProblem(key, value === undefined ? null : JSON.stringify(value));
    if (problem) throw new RowRefused(SETTINGS_TABLE, problem);
    const existing = this.readRowState(SETTINGS_TABLE, key);
    this.transaction(() => this.writeRow({ t: SETTINGS_TABLE, id: key, hlc: this.tick(), v: { ...existing?.v, value: JSON.stringify(value) } }));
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
        const def = tableByName(t);
        const { cols, extra } = ranger(def, v);
        const problem = def ? rowProblem(def, id, cols) : settingProblem(id, v['value'] ?? null);
        if (problem) throw new RowRefused(t, problem);
        if (t === PARTS_TABLE) this.toucherVentilation(id, cols['operation_id'] ?? null);
        // Ce que le fichier garde et que ces lignes ne portent pas reste (D100).
        const existing = this.readRowState(t, id);
        const plat = !existing ? v : def ? { ...reecrire(def, existing.rangee, cols), ...extra } : { ...existing.v, ...v };
        this.writeRow({ t, id, hlc: this.tick(), v: plat });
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

  /** Écrit une ligne à plat : chaque colonne que cette version comprend à sa place, le reste gardé (D100, #43). */
  private writeRow({ t: table, id, hlc, v }: RowState): void {
    const t = tableByName(table);
    if (table === PARTS_TABLE) this.ventilees.add(String(v['operation_id']));
    if (!t && !(table === SETTINGS_TABLE && estUnReglage(id))) return this.garderAPart(table, id, hlc, v);
    const rangee = ranger(t, v);
    if (this.gardees.length) this.laisserGardees(t, id, v, rangee);
    if (this.aPart.has(cleDe(table, id))) {
      if (t ? rowProblem(t, id, rangee.cols) : settingProblem(id, v['value'] ?? null)) return this.garderAPart(table, id, hlc, v);
      this.db.run(`DELETE FROM ${EXTRA_ROWS_TABLE} WHERE "table" = ? AND id = ?`, [table, id]);
      this.aPart.delete(cleDe(table, id));
    }
    const cle = t ? 'id' : 'key';
    const cols = t ? t.columns.filter((c) => c.col !== 'id').map((c) => c.col) : ['value'];
    const names = [...cols, EXTRA_COLUMN, HLC_COLUMN];
    const values: SqlValue[] = [id, ...cols.map((c) => rangee.cols[c] ?? null), ecrireExtra(rangee.extra), hlc];
    this.db.run(
      `INSERT INTO ${table} (${cle}, ${names.join(', ')}) VALUES (${values.map(() => '?').join(', ')}) ` +
        `ON CONFLICT(${cle}) DO UPDATE SET ${names.map((n) => `${n} = excluded.${n}`).join(', ')}`,
      values,
    );
  }

  private garderAPart(table: string, id: string, hlc: string, v: Record<string, SqlValue>): void {
    this.db.run(
      `INSERT INTO ${EXTRA_ROWS_TABLE} ("table", id, data, ${HLC_COLUMN}) VALUES (?, ?, ?, ?) ON CONFLICT("table", id) DO UPDATE SET data = excluded.data, ${HLC_COLUMN} = excluded.${HLC_COLUMN}`,
      [table, id, JSON.stringify(v), hlc],
    );
  }

  /** Une valeur gardée parce qu'elle ne passe pas la vérification reste gardée tant qu'elle ne change pas (D100). */
  private laisserGardees(t: TableDef | undefined, id: string, v: Record<string, SqlValue>, rangee: Rangee): void {
    const avant = t && this.readRowState(t.name, id)?.rangee;
    for (const c of avant ? t.columns : [])
      if (avant!.extra[c.col] !== undefined && avant!.extra[c.col] === v[c.col]) {
        rangee.cols[c.col] = avant!.cols[c.col] ?? null;
        rangee.extra[c.col] = v[c.col]!;
      }
  }

  /** La ligne que tient le fichier : à plat, et telle qu'il la range. */
  private readRowState(table: string, id: string): LigneTenue | undefined {
    const t = tableByName(table);
    if (this.aPart.has(cleDe(table, id)) || (!t && !(table === SETTINGS_TABLE && estUnReglage(id)))) {
      const r = this.db.exec(`SELECT data, ${HLC_COLUMN} FROM ${EXTRA_ROWS_TABLE} WHERE "table" = ? AND id = ?`, [table, id])[0]?.values[0];
      if (!r) return undefined;
      const v = JSON.parse(r[0] as string) as Record<string, SqlValue>;
      return { t: table, id, hlc: r[1] as string, v, rangee: ranger(t, v) };
    }
    const cols = t ? t.columns.filter((c) => c.col !== 'id').map((c) => c.col) : ['value'];
    const r = this.db.exec(`SELECT ${[...cols, EXTRA_COLUMN, HLC_COLUMN].join(', ')} FROM ${table} WHERE ${t ? 'id' : 'key'} = ?`, [id])[0]?.values[0];
    return r && ligneTenue(table, id, cols, r as SqlValue[]);
  }

  /** Le geste en cours écrit cette part : si la ventilation de son opération est protégée, elle se retient telle qu'elle est. */
  private toucherVentilation(partId: string, operationId: SqlValue): void {
    this.protegees ??= new Set(
      this.db.exec(`SELECT DISTINCT operation_id FROM ${PARTS_TABLE} WHERE ${EXTRA_COLUMN} IS NOT NULL AND deleted_at IS NULL`)[0]?.values.map((r) => r[0] as string) ?? [],
    );
    if (!this.protegees.size) return;
    const actuelle = this.db.exec(`SELECT operation_id FROM ${PARTS_TABLE} WHERE id = ?`, [partId])[0]?.values[0]?.[0] as string | undefined;
    for (const op of [actuelle, operationId]) if (typeof op === 'string' && this.protegees.has(op) && !this.structures.has(op)) this.structures.set(op, this.structureDe(op));
  }

  /**
   * Le nombre de parts d'une opération, leur mode de répartition, leur niveau et ce qu'elles portent d'une version plus
   * récente : ce qu'un geste d'ici ne change pas dans une ventilation protégée. Une valeur gardée sous le nom d'une
   * colonne qui se corrige — catégorie, tirelire, date — n'en est pas.
   */
  private structureDe(operationId: string): string {
    const corrigibles = new Set(TABLES.subOperations!.columns.map((c) => c.col).filter((c) => c !== 'share' && c !== 'parent_id'));
    const lignes = this.db.exec(`SELECT id, parent_id, share, ${EXTRA_COLUMN} FROM ${PARTS_TABLE} WHERE operation_id = ? AND deleted_at IS NULL ORDER BY id`, [operationId])[0]?.values ?? [];
    return JSON.stringify(lignes.map(([id, parent, share, extra]) => [id, parent, share, Object.entries(lireExtra(extra).valeurs ?? {}).filter(([k]) => !corrigibles.has(k)).sort(([a], [b]) => (a < b ? -1 : 1))]));
  }

  /** Refuse le geste qui a changé la structure d'une ventilation protégée ; supprimer l'opération entière reste possible. */
  private verifierVentilations(): void {
    for (const [op, avant] of this.structures) {
      if (this.structureDe(op) === avant) continue;
      if (this.db.exec(`SELECT 1 FROM ${TABLES.operations!.name} WHERE id = ? AND deleted_at IS NOT NULL`, [op])[0]?.values.length) continue;
      throw new VentilationProtegee();
    }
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
    for (const division of byDivision(this.allRows([TABLES.subOperations!])).values()) if (division.some(isNewer)) out.push(...division.filter((row) => row.hlc));
    return out;
  }

  /** Toutes les lignes du fichier qui voyagent, à plat : celles des tables demandées, ou toutes, réglages et lignes gardées à part compris. */
  *allRows(tables?: TableDef[]): Generator<RowState> {
    const lues: Array<{ nom: string; cle: string; cols: string[] }> = (tables ?? Object.values(TABLES)).map((t) => ({ nom: t.name, cle: 'id', cols: t.columns.filter((c) => c.col !== 'id').map((c) => c.col) }));
    if (!tables) lues.push({ nom: SETTINGS_TABLE, cle: 'key', cols: ['value'] });
    for (const { nom, cle, cols } of lues) {
      const stmt = this.db.prepare(`SELECT ${[cle, ...cols, EXTRA_COLUMN, HLC_COLUMN].join(', ')} FROM ${nom}`);
      try {
        while (stmt.step()) {
          const [id, ...r] = stmt.get() as SqlValue[];
          const { t, id: i, hlc, v } = ligneTenue(nom, id as string, cols, r);
          yield { t, id: i, hlc, v };
        }
      } finally {
        stmt.free();
      }
    }
    // Les clés de `meta` gardées ne voyagent pas : elles sont du fichier.
    for (const [t, id, data, hlc] of this.db.exec(`SELECT "table", id, data, ${HLC_COLUMN} FROM ${EXTRA_ROWS_TABLE} WHERE "table" <> 'meta' ORDER BY "table", id`)[0]?.values ?? [])
      if (!tables || tables.some((x) => x.name === t)) yield { t: t as string, id: id as string, hlc: hlc as string, v: JSON.parse(data as string) as Record<string, SqlValue> };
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
        if (opts.witness) for (const row of rows) opts.witness.touch(lineOf(row));
        for (const row of rows) {
          if (row.t === PARTS_TABLE) continue;
          const local = this.readRowState(row.t, row.id);
          opts.witness?.received(lineOf(row), row.hlc, row.v);
          if (local && local.hlc === row.hlc) {
            result.ignored++;
            continue;
          }
          const incomingWins = !local || row.hlc > local.hlc;
          if (local && !sameValues(local.v, row.v)) {
            const senderSawLocal = !local.hlc || (opts.senderKnowledge[siteOf(local.hlc)] ?? '') >= local.hlc;
            const weSawIncoming = (this.knowledge[siteOf(row.hlc)] ?? '') >= row.hlc;
            if (!senderSawLocal && !weSawIncoming) {
              const { rangee: _, ...ici } = local;
              const conflict: Conflict = {
                id: uuidv7(),
                table: row.t,
                rowId: row.id,
                kept: incomingWins ? row : ici,
                discarded: incomingWins ? ici : row,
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
        this.receiveDivisions(rows.filter((row) => row.t === PARTS_TABLE), opts.senderKnowledge, result, opts.witness);
        this.removeOrphanSubOperations(opts.witness);
        this.retireDiscardedSmoothings(result.conflicts, opts.witness);
        this.tenirLesVentilations();
        result.conflicts = this.partConflictsAsKept(result.conflicts, opts.senderKnowledge);
        if (opts.learn) {
          for (const row of rows) this.learnOne(row.hlc);
          for (const h of Object.values(opts.learn)) this.learnOne(h);
        }
        if (opts.min !== undefined && opts.min > this.formatMin) writeFormatMin(this.db, opts.min);
        this.lastHlc = this.hlc.etat();
      });
    } catch (err) {
      this.ventilees.clear();
      this.hlc.restore(before.hlc);
      this.knowledge = before.knowledge;
      this.lastHlc = before.lastHlc;
      this.relireAPart();
      throw err;
    }
    this.protegees = undefined;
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

  /**
   * Continue sous une autre identité d'instance, sans rien changer au fichier (#933) : ce qu'elle a écrit garde l'ancienne,
   * qu'elle sait en entier, et ses écritures à venir suivent tout ce qu'elle a déjà écrit ou reçu.
   */
  takeSite(siteId: string): void {
    const horloge = new HLC(siteId, this.now);
    horloge.receive(this.hlc.etat());
    this.hlc = horloge;
    this.site = siteId;
    this.notify();
  }

  private oublierLeRelais(): void {
    for (const cle of CLES_DU_RELAIS) delete this.local[cle];
  }

  /** Ce que l'instance ne retient que pour un jeu : sa clé et celles d'avant, son identité et la liste du groupe, son relais et ce qu'elle en a lu et déposé. */
  private oublierLeJeu(): void {
    this.oublierLeRelais();
    delete this.local[CLE_RELAIS_ADRESSE];
    delete this.local[CLE_SANS_RELAIS];
    delete this.local[CLE_DU_JEU];
    delete this.local[CLE_CLES_REMPLACEES];
    delete this.local[CLE_SALONS_A_PREVENIR];
    delete this.local[CLE_SECRET_IDENTITE];
    delete this.local[CLE_MEMBRES];
    delete this.local[CLE_AUTEURS_INCONNUS];
    delete this.local[CLE_PASSAGES];
    delete this.local[CLE_IDENTITE_RADIEE];
    delete this.local[CLE_CLES_GARDEES];
    delete this.local[CLE_SORT_DU_GROUPE];
    delete this.local[CLE_REMISES];
    delete this.local[CLE_TROUSSEAU];
    delete this.local[CLE_PASSKEYS_D_ICI];
    delete this.local[CLE_ARRIVEES_VUES];
    delete this.local[CLE_COPIE];
    delete this.local[CLE_ASSISTANTS_EN_ATTENTE];
    for (const cle of CLES_DE_L_ENTREE) delete this.local[cle];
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
  private receiveDivisions(rows: RowState[], senderKnowledge: Knowledge, result: ReceiveResult, witness?: ReceiveWitness): void {
    if (!rows.length) return;
    const ours = byDivision(this.allRows([TABLES.subOperations!]));
    for (const [division, incoming] of byDivision(rows)) {
      const local = new Map((ours.get(division) ?? []).map((row) => [row.id, row]));
      const remote = new Map(incoming.map((row) => [row.id, row]));
      // Une instance d'une version antérieure n'envoie que les parts que nous n'avions pas vues : les
      // autres sont chez elle comme ici.
      for (const row of local.values()) if (!remote.has(row.id) && covers(senderKnowledge, row.hlc)) remote.set(row.id, row);
      const localHlc = lastHlcOf(local.values());
      const remoteHlc = lastHlcOf(remote.values());
      witness?.received(lineOf(incoming[0]!), remoteHlc, [...remote.values()].filter((row) => !isDeleted(row)));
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
        if (before && before.hlc === row.hlc && sameValues(before.v, row.v)) continue;
        this.writeRow(row);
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
      const { rangee: _, ...kept } = this.readRowState(c.table, c.rowId)!;
      if (!isDeleted(kept) || !isDeleted(c.discarded)) return [{ ...c, kept }];
      return covers(senderKnowledge, c.kept.hlc) && covers(this.knowledge, c.kept.hlc) ? [] : [{ ...c, kept, discarded: c.kept }];
    });
  }

  /**
   * Sur l'instance d'un assistant, une ventilation dont la dernière écriture est de lui est toute à lui (#924) : il en redate les
   * parts qu'un autre avait écrites, retirées comprises. Elles valent avec elle, et personne ne les croirait sous l'horloge d'un autre.
   */
  private tenirLesVentilations(): void {
    const ops = [...this.ventilees];
    this.ventilees.clear();
    const miens = ops.length ? assistantSites(this) : undefined;
    if (!miens) return;
    const sienne = (hlc: string) => hlc !== '' && miens.has(siteOf(hlc));
    for (const op of ops)
      for (const parts of byDivision(this.division(op)).values()) {
        if (!sienne(lastHlcOf(parts))) continue;
        for (const row of parts) if (!sienne(row.hlc)) this.writeRow({ ...row, hlc: this.tick() });
      }
    this.ventilees.clear();
  }

  // -------------------------------------------------------------------------
  // Ligne par ligne, pour revenir en arrière (#924, `retour.ts`)
  // -------------------------------------------------------------------------

  /** La ligne que tient le fichier, à plat. */
  rowState(table: string, id: string): RowState | undefined {
    const row = this.readRowState(table, id);
    return row && { t: row.t, id: row.id, hlc: row.hlc, v: row.v };
  }

  /** Les parts d'une opération, retirées comprises ; d'un seul niveau s'il est donné. */
  division(operationId: string, level?: string | null): RowState[] {
    const ids = this.db.exec(`SELECT id FROM ${PARTS_TABLE} WHERE operation_id = ? ORDER BY id`, [operationId])[0]?.values ?? [];
    const parts = ids.map(([id]) => this.rowState(PARTS_TABLE, id as string)!);
    return level === undefined ? parts : parts.filter((row) => (row.v['parent_id'] ?? null) === level);
  }

  /** Écrit des lignes telles quelles, chacune à une horloge neuve : ce qu'elles ne portent pas ne reste pas. À appeler dans `toutOuRien`. */
  writeExactly(rows: ReadonlyArray<Omit<RowState, 'hlc'>>): void {
    for (const row of rows) this.writeRow({ ...row, hlc: this.tick() });
    this.protegees = undefined;
    this.notify();
  }

  /** Ce que rend `f`, dont rien de ce qu'elle écrit ne reste. */
  tryOut<T>(f: () => T): T {
    const avant = { hlc: this.hlc.etat(), lastHlc: this.lastHlc, knowledge: { ...this.knowledge }, suspens: this.enSuspens };
    const defait = new Error();
    let rendu!: T;
    this.enSuspens = { change: false };
    try {
      this.transaction(() => {
        rendu = f();
        throw defait;
      });
    } catch (err) {
      if (err !== defait) throw err;
    } finally {
      this.enSuspens = avant.suspens;
      this.hlc.restore(avant.hlc);
      this.lastHlc = avant.lastHlc;
      this.knowledge = avant.knowledge;
      this.ventilees.clear();
      this.protegees = undefined;
      this.relireAPart();
    }
    return rendu;
  }

  /** Ce que la vérification entière d'un fichier ouvert dirait de celui-ci (D58). */
  problems(): Probleme[] {
    return lireBase(this.db).problemes;
  }

  /**
   * Une sous-opération ne reste pas sans le niveau qui la contient (D88, #297) : quand une
   * instance retire un niveau pendant qu'une autre y ajoutait une sous-opération, la fusion laisse
   * celle-ci sous un niveau retiré. Elle est retirée à son tour, datée de la suppression de ce
   * niveau : toute instance qui fait la même fusion écrit la même ligne, sans conflit (D58).
   */
  private removeOrphanSubOperations(witness?: ReceiveWitness): void {
    const t = TABLES.subOperations!;
    /** Ce que la fusion a daté ici, et l'écriture à la suite de laquelle elle l'a fait. */
    const causes = new Map<string, { hlc: string; line: LineKey }>();
    for (;;) {
      const orphans = this.db.exec(
        `SELECT c.id, p.deleted_at, p.id FROM ${t.name} c JOIN ${t.name} p ON c.parent_id = p.id WHERE c.deleted_at IS NULL AND p.deleted_at IS NOT NULL`,
      )[0]?.values;
      if (!orphans?.length) return;
      for (const [id, deletedAt, parent] of orphans) {
        const row = this.readRowState(t.name, id as string)!;
        const niveau = lineOf(this.readRowState(t.name, parent as string)!);
        const retrait = lastHlcOf(this.division(niveau.id, niveau.level));
        const cause = causes.get(retrait) ?? { hlc: retrait, line: niveau };
        const hlc = this.tick();
        causes.set(hlc, cause);
        witness?.touch(lineOf(row));
        this.writeRow({ t: t.name, id: id as string, hlc, v: { ...row.v, deleted_at: deletedAt as SqlValue } });
        witness?.followed(lineOf(row), cause);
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
  private retireDiscardedSmoothings(conflicts: Conflict[], witness?: ReceiveWitness): void {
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
        witness?.touch(lineOf(row));
        this.writeRow({ t: table, id, hlc: this.tick(), v: { ...row.v, deleted_at: deletedAt } });
        witness?.followed(lineOf(row), { hlc: c.kept.hlc, line: { t: c.table, id: c.rowId, level: null } });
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
    const names = [...Object.values(TABLES).map((t) => t.name), SETTINGS_TABLE, EXTRA_ROWS_TABLE];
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
    const avant = { siteId: this.siteId, horloge: this.hlc, hlc: this.hlc.etat(), lastHlc: this.lastHlc, knowledge: { ...this.knowledge }, peers: { ...this.peers }, local: { ...this.local } };
    const suspens = (this.enSuspens = { change: false });
    let rendu!: T;
    try {
      this.transaction(() => {
        rendu = f();
        this.verifierVentilations();
        this.tenirLesVentilations();
      });
    } catch (err) {
      this.site = avant.siteId;
      this.hlc = avant.horloge;
      this.hlc.restore(avant.hlc);
      this.lastHlc = avant.lastHlc;
      this.knowledge = avant.knowledge;
      this.peers = avant.peers;
      this.local = avant.local;
      this.relireAPart();
      this.laissees.clear();
      throw err;
    } finally {
      this.enSuspens = undefined;
      this.structures.clear();
      this.ventilees.clear();
      this.protegees = undefined;
    }
    if (suspens.change) this.notify();
    return rendu;
  }

  /** Après un essai défait, ce que le fichier garde à part est ce qu'il gardait. */
  private relireAPart(): void {
    if (!this.aPart.size && !this.gardees.length) return;
    this.aPart.clear();
    for (const [t, id] of this.db.exec(`SELECT "table", id FROM ${EXTRA_ROWS_TABLE}`)[0]?.values ?? [])
      if (tableByName(t as string) || (t === SETTINGS_TABLE && estUnReglage(id as string))) this.aPart.add(cleDe(t as string, id as string));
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

/** Une ligne du fichier, à plat et telle qu'il la range. */
type LigneTenue = RowState & { rangee: Rangee };

const cleDe = (table: string, id: string) => `${table}\u0000${id}`;

/** La ligne dont `r` porte les colonnes `cols`, puis `extra`, puis l'horloge. */
function ligneTenue(t: string, id: string, noms: string[], r: SqlValue[]): LigneTenue {
  const cols: Record<string, SqlValue> = {};
  noms.forEach((c, i) => (cols[c] = r[i] ?? null));
  const rangee: Rangee = { cols, extra: lireExtra(r[noms.length]).valeurs ?? {} };
  return { t, id, hlc: (r[noms.length + 1] as string | null) ?? '', v: aPlat(rangee), rangee };
}

/** Un fichier de cette version porte-t-il une valeur ou une ligne gardée dont elle connaît le nom, ou n'a-t-il pas où garder (D100) ? */
function aRanger(db: Database): boolean {
  for (const t of Object.values(TABLES)) {
    const colonnes = (db.exec(`PRAGMA table_info(${t.name})`)[0]?.values ?? []).map((r) => r[1] as string);
    if (!colonnes.length) continue;
    if (!colonnes.includes(EXTRA_COLUMN)) return true;
    const cols = t.columns.map((c) => c.col).filter((c) => c !== 'id' && colonnes.includes(c));
    for (const r of db.exec(`SELECT ${[...cols, EXTRA_COLUMN].join(', ')} FROM ${t.name} WHERE ${EXTRA_COLUMN} IS NOT NULL`)[0]?.values ?? [])
      if (aRelire(t, ligneTenue(t.name, '', cols, r as SqlValue[]).rangee)) return true;
  }
  const reglages = (db.exec(`PRAGMA table_info(${SETTINGS_TABLE})`)[0]?.values ?? []).map((r) => r[1] as string);
  if (reglages.length && !reglages.includes(EXTRA_COLUMN)) return true;
  if (!db.exec(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '${EXTRA_ROWS_TABLE}'`)[0]) return false;
  return (db.exec(`SELECT "table", id FROM ${EXTRA_ROWS_TABLE}`)[0]?.values ?? []).some(
    ([t, id]) => !!tableByName(t as string) || (t === SETTINGS_TABLE && estUnReglage(id as string)) || (t === 'meta' && META_KEYS.includes(id as string)),
  );
}

/** Pose la plus ancienne version qui peut lire et modifier le fichier (D100) ; jamais sous celle que demande cette version. */
function writeFormatMin(db: Database, min: number): void {
  db.run(`INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [FORMAT_MIN_KEY, String(Math.max(min, FORMAT_MIN))]);
}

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
 * Ouvre un fichier seulement si cette version sait le lire (D30, D100) : pas plus ancien que la plus ancienne qu'elle
 * lit, et lisible par elle s'il vient d'une plus récente (`format_min`). Rien n'est écrit dans le fichier
 * refusé : sql.js travaille sur une copie, et l'appelant n'enregistre rien tant que l'ouverture
 * n'a pas réussi. `previous` : le format d'avant dont il est, et se lit pour être repris (#818, #1026).
 */
function openChecked(SQL: SqlJsStatic, bytes: Uint8Array): { db: Database; version: number; min: number; previous?: FormerFormat } {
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
  const brut = meta.get(FORMAT_MIN_KEY) ?? null;
  const min = brut === null ? version : Number(brut);
  // Une version plus grande ne refuse pas à elle seule : seul `format_min` dit si celle-ci peut lire (D100).
  const previous = repriseDe(version)?.de;
  if (!Number.isFinite(version) || (version < OLDEST_READ && !previous) || min > FORMAT_VERSION) {
    db.close();
    throw refused(Number.isFinite(version) && (previous || version >= OLDEST_READ) ? 'recent' : 'ancien');
  }
  if (brut !== null && !/^\d+$/.test(String(brut))) {
    db.close();
    throw new FichierRefuse([{ table: 'meta', id: FORMAT_MIN_KEY, colonne: 'value', message: `meta « ${FORMAT_MIN_KEY} » vaut « ${String(brut)} », qui n’est pas une version du format.` }]);
  }
  return { db, version, min, ...(previous ? { previous } : {}) };
}

/** La vérification entière d'un fichier que l'utilisateur ouvre ; s'il est d'un format d'avant, il se convertit (#818, #1026) ; `devices`, du format 11. */
function lireEnEntier({ db, version, previous }: ReturnType<typeof openChecked>): { lecture: Lecture; devices?: string[] } {
  const reprise = previous && repriseDe(previous.format);
  return reprise ? reprise.convertir(lireBase(db, { format: reprise.lu })) : { lecture: lireBase(db, { plusRecent: version > FORMAT_VERSION }) };
}

/** Une base vide, au format de cette version ; `drawDatasetId` lui donne son identité. */
function newDatabase(SQL: SqlJsStatic): Database {
  const db = new SQL.Database();
  for (const sql of SYSTEM_SQL) db.run(sql);
  for (const t of Object.values(TABLES)) db.run(createTableSQL(t));
  db.run(`INSERT INTO meta (key, value) VALUES ('format', ?), ('format_version', ?), ('${FORMAT_MIN_KEY}', ?)`, [FILE_FORMAT, String(FORMAT_VERSION), String(FORMAT_MIN)]);
  return db;
}

/**
 * Le fichier ouvert, réécrit au format de cette version depuis ce qu'en a lu la vérification : les
 * tables et les colonnes absentes y sont, vides ; rien d'autre que le fichier n'y entre (#198).
 */
function rebuild(SQL: SqlJsStatic, lecture: Lecture, min: number): Database {
  const db = newDatabase(SQL);
  try {
    if (lecture.identite) db.run(`INSERT INTO meta (key, value) VALUES (?, ?)`, [DATASET_ID_KEY, lecture.identite]);
    writeFormatMin(db, min);
    for (const [cle, valeur] of lecture.meta) db.run(`INSERT INTO meta (key, value) VALUES (?, ?)`, [cle, valeur]);
    for (const t of Object.values(TABLES)) {
      const names = ['id', ...t.columns.filter((c) => c.col !== 'id').map((c) => c.col), EXTRA_COLUMN, HLC_COLUMN];
      const sql = `INSERT INTO ${t.name} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`;
      for (const l of lecture.lignes.get(t.name) ?? []) db.run(sql, [l.id, ...names.slice(1, -2).map((n) => l.v[n] ?? null), ecrireExtra(l.extra ?? {}), l.hlc]);
    }
    for (const l of lecture.lignes.get(SETTINGS_TABLE) ?? []) db.run(`INSERT INTO settings (key, value, ${EXTRA_COLUMN}, ${HLC_COLUMN}) VALUES (?, ?, ?, ?)`, [l.id, l.v['value'] ?? null, ecrireExtra(l.extra ?? {}), l.hlc]);
    for (const l of lecture.inconnues) db.run(`INSERT INTO ${EXTRA_ROWS_TABLE} ("table", id, data, ${HLC_COLUMN}) VALUES (?, ?, ?, ?)`, [l.table, l.id, JSON.stringify(l.data), l.hlc]);
  } catch (err) {
    db.close();
    throw err;
  }
  return db;
}

/** Ce que l'ouverture d'un fichier répondrait, sans rien ouvrir ni écrire (#198, point 5). */
export type Verdict =
  | { ouvre: true; completion: Completion; /** Ce que le fichier garde sans que cette version puisse s'en servir (D100). */ gardees: Probleme[]; /** Il est d'un format d'avant (`from`) : l'ouverture le reprend (#818, #1026). */ previous?: true; from?: FormerFormat }
  | { ouvre: false; message: string; reason: RefusalReason; problemes: Probleme[] };

/**
 * Vérifie un fichier comme à son ouverture par l'utilisateur — restauration, fichier fabriqué — et
 * rend le même verdict, avec chaque problème nommé, pas seulement le premier. Rien ne sort de la
 * machine, rien n'est écrit (I7, D30).
 */
export async function verifierFichier(bytes: Uint8Array, opts: { sqlJs?: SqlJsStatic } = {}): Promise<Verdict> {
  const SQL = opts.sqlJs ?? (await initSqlJs());
  let ouvert: ReturnType<typeof openChecked>;
  try {
    ouvert = openChecked(SQL, bytes);
  } catch (err) {
    if (err instanceof FormatRefused) return { ouvre: false, message: err.message, reason: err.reason, problemes: err instanceof FichierRefuse ? err.problemes : [] };
    throw err;
  }
  let lecture: Lecture;
  try {
    ({ lecture } = lireEnEntier(ouvert));
  } finally {
    ouvert.db.close();
  }
  if (lecture.problemes.length) return { ouvre: false, message: messageDeRefus(lecture.problemes), reason: 'invalide', problemes: lecture.problemes };
  return { ouvre: true, completion: lecture.completion, gardees: lecture.gardees, ...(ouvert.previous ? { previous: true as const, from: ouvert.previous } : {}) };
}

function refused(reason: keyof typeof REFUSAL_MESSAGES): FormatRefused {
  return new FormatRefused(reason, REFUSAL_MESSAGES[reason]);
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
  if (t.name === PARTS_TABLE && raw[EXTRA_COLUMN]) out['fromNewer'] = lireExtra(raw[EXTRA_COLUMN]).valeurs;
  return out;
}

function jsonEq(a: unknown, b: unknown): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}
