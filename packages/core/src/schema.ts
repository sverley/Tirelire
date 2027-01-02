/**
 * Description des tables : une seule source pour créer le schéma SQLite, lire et écrire les
 * lignes, et les échanger entre instances. Chaque table porte en plus une colonne `hlc` :
 * l'horloge de la dernière écriture de la ligne, appareil compris (D58).
 *
 * Les noms SQL sont ceux du domaine (D39, D42, D58) : la propriété `tirelireId` est la colonne
 * `tirelire_id`, sans exception. Une colonne obligatoire est `NOT NULL`, une colonne à valeurs
 * énumérées porte un `CHECK` nommé `table.colonne` : le fichier refuse ce qui ne se lit pas, et
 * `rowProblem` dit la même chose avant d'écrire. Une règle qui lie plusieurs colonnes d'une ligne
 * — le compte principal, unique et présent — est une contrainte de table, nommée de même, que
 * `rowProblem` vérifie aussi, localement comme à la réception.
 */
import {
  ACCOUNT_KINDS,
  ADJUSTMENT_KINDS,
  ADJUSTMENT_RESPONSES,
  TIRELIRE_ADJUSTMENT_KINDS,
  CATEGORY_NATURES,
  FLOW_STATE_ACTIONS,
  LINE_BREAK_OR_TAB,
  MAIN_ACCOUNT_ID,
  NEED_KINDS,
  OPERATION_ORIGINS,
  OPERATION_STATES,
  PLANNED_FLOW_KINDS,
  REPLENISHMENT_KINDS,
  SETTLEMENT_DIRECTIONS,
} from './model.js';
import { IMPORT_DATE_FORMATS, IMPORT_DELIMITERS, IMPORT_ENCODINGS, IMPORT_SOURCES } from './importer.js';
import {
  ACTION,
  BLOCS,
  GARDE,
  COLONNES_IMPORT,
  ETIQUETTES,
  estDate,
  estHorodatage,
  PART,
  PERIMETRE,
  PLACEMENT,
  problemeDeForme,
  SOLDE_INITIAL,
  REPORT,
  RYTHME,
  RYTHME_DE_FLUX,
  SELECTION,
  TABLE_COMPTES,
  TOLERANCE,
  type Description,
} from './formes.js';

export type ColumnType = 'text' | 'integer' | 'real' | 'json' | 'boolean';

export interface ColumnDef {
  /** Nom de la propriété en TypeScript (camelCase). */
  prop: string;
  /** Nom de la colonne SQL : la propriété en snake_case. */
  col: string;
  type: ColumnType;
  /** Obligatoire : jamais vide (`NOT NULL`). */
  required?: boolean;
  /** Valeurs permises (`CHECK`) ; un booléen n'en a que deux, 0 et 1. */
  values?: readonly string[];
  /** Un texte de forme fixe : une date `AAAA-MM-JJ`, ou un horodatage comme l'écrit `toISOString`. */
  form?: 'date' | 'instant';
  /** Une colonne qui désigne une ligne d'une autre table : le nom SQL de cette table (#198). */
  ref?: string;
  /** La forme d'une colonne JSON, une fois lue ; ses identifiants y portent la table qu'ils désignent. */
  shape?: Description;
}

/** Une règle qui lie plusieurs colonnes d'une ligne : son `CHECK` dans le fichier, et le même refus dit en français. */
export interface TableConstraint {
  /** Nom du `CHECK`, `table.règle`. */
  name: string;
  /** L'expression SQL du `CHECK`, sur les colonnes de la ligne. */
  sql: string;
  /** Ce qui empêche d'écrire la ligne, en nommant la table et la colonne ; `undefined` si elle s'écrit. */
  problem: (id: string, v: Record<string, string | number | null>) => string | undefined;
}

export interface TableDef {
  name: string;
  columns: ColumnDef[];
  constraints?: TableConstraint[];
}

interface Options {
  required?: boolean;
  values?: readonly string[];
  form?: 'date' | 'instant';
  ref?: string;
  shape?: Description;
}

const c = (prop: string, type: ColumnType = 'text', opts: Options = {}): ColumnDef => ({
  prop,
  col: prop.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase()),
  type,
  ...opts,
});

/** Colonne obligatoire. */
const req = (prop: string, type: ColumnType = 'text'): ColumnDef => c(prop, type, { required: true });

/** Colonne à valeurs énumérées, obligatoire ou non. */
const oneOf = (prop: string, values: readonly string[], required = false): ColumnDef => c(prop, 'text', { values, ...(required ? { required } : {}) });

/** Colonne qui désigne une ligne d'une autre table, obligatoire ou non. */
const ref = (prop: string, table: string, required = false): ColumnDef => c(prop, 'text', { ref: table, ...(required ? { required } : {}) });

/** Date `AAAA-MM-JJ`, obligatoire ou non. */
const date = (prop: string, required = false): ColumnDef => c(prop, 'text', { form: 'date', ...(required ? { required } : {}) });

/** Colonne JSON d'une forme donnée, obligatoire ou non. */
const json = (prop: string, shape: Description, required = false): ColumnDef => c(prop, 'json', { shape, ...(required ? { required } : {}) });

const ID = req('id');
const DELETED_AT = c('deletedAt', 'text', { form: 'instant' });

export const TABLES: Record<string, TableDef> = {
  accounts: {
    name: 'accounts',
    columns: [
      ID,
      req('name'),
      oneOf('kind', ACCOUNT_KINDS, true),
      c('bank'),
      c('accountNumber'),
      c('openingBalance', 'integer'), // #535 : saisi avec sa date, ou absent avec elle
      date('openingDate'),
      c('tracksSettlement', 'boolean'),
      c('settlementThreshold', 'integer'),
      oneOf('settlementDirection', SETTLEMENT_DIRECTIONS),
      date('activeFrom'), // D56
      date('activeTo'),
      DELETED_AT,
    ],
    constraints: [
      {
        // Le compte principal existe dans toute base et il est unique (D40, D58) : le genre
        // `principal` et l'identifiant `acc-principal` vont ensemble, et cette ligne ne se
        // supprime pas.
        name: 'accounts.principal',
        sql: `(kind = 'principal') = (id = '${MAIN_ACCOUNT_ID}') AND (id <> '${MAIN_ACCOUNT_ID}' OR deleted_at IS NULL)`,
        problem: (id, v) => {
          const principal = v['kind'] === 'principal';
          if (principal && id !== MAIN_ACCOUNT_ID)
            return `accounts.kind vaut « principal » pour « ${id} » : le compte principal existe déjà, unique, sous « ${MAIN_ACCOUNT_ID} ».`;
          if (!principal && id === MAIN_ACCOUNT_ID)
            return `accounts.kind vaut « ${String(v['kind'])} » pour le compte principal : il reste « principal ».`;
          if (principal && v['deleted_at'] != null) return `accounts.deleted_at est posé sur le compte principal : il ne se supprime pas.`;
          return undefined;
        },
      },
      {
        // Le solde initial d'un compte se saisit avec sa date, ou ne se saisit pas (#535) : les deux
        // colonnes vont ensemble.
        name: 'accounts.solde_initial',
        sql: '(opening_balance IS NULL) = (opening_date IS NULL)',
        problem: (id, v) => {
          const solde = v['opening_balance'] != null;
          const date = v['opening_date'] != null;
          if (solde && !date) return `accounts.opening_balance est donné sans accounts.opening_date pour « ${id} » : le solde initial se saisit avec sa date, ou pas du tout.`;
          if (!solde && date) return `accounts.opening_date est donnée sans accounts.opening_balance pour « ${id} » : le solde initial se saisit avec sa date, ou pas du tout.`;
          return undefined;
        },
      },
    ],
  },
  tirelires: {
    name: 'tirelires',
    columns: [ID, req('name'), json('placement', PLACEMENT, true), json('openingBalances', SOLDE_INITIAL, true), date('openingDate', true), json('rollover', REPORT), DELETED_AT],
  },
  needs: {
    name: 'needs',
    columns: [
      ID,
      ref('tirelireId', 'tirelires', true),
      oneOf('kind', NEED_KINDS, true),
      c('name'),
      c('amount', 'integer'),
      json('periodicity', RYTHME),
      c('monthlyAmount', 'integer'),
      req('priority', 'integer'),
      date('activeFrom'), // D50
      date('activeTo'),
      DELETED_AT,
    ],
    constraints: [
      {
        // Le matelas (D98, #756) : un montant pour l'année, positif, qui est aussi son plafond, sur
        // douze mois ; sa part, le douzième du montant, est en cours, ou arrêtée par 0.
        name: 'needs.buffer',
        sql: "CASE WHEN kind <> 'buffer' THEN 1 WHEN periodicity IS NULL OR NOT json_valid(periodicity) THEN 0 ELSE coalesce(amount > 0, 0) AND coalesce(monthly_amount, 0) = 0 AND coalesce(json_extract(periodicity, '$.interval') = 12 AND json_extract(periodicity, '$.unit') = 'month', 0) END",
        problem: (id, v) => {
          if (v['kind'] !== 'buffer') return undefined;
          if (!(Number(v['amount'] ?? 0) > 0)) return `needs.amount ${v['amount'] == null ? 'manque' : `vaut ${String(v['amount'])}`} pour « ${id} » : le montant d’un matelas pour l’année est positif.`;
          if (Number(v['monthly_amount'] ?? 0) !== 0) return `needs.monthly_amount vaut ${String(v['monthly_amount'])} pour « ${id} » : la part d’un matelas est vide, le douzième de son montant, ou 0, arrêtée.`;
          let p: { interval?: unknown; unit?: unknown } | null = null;
          try {
            p = typeof v['periodicity'] === 'string' ? JSON.parse(v['periodicity']) : null;
          } catch {
            // Un JSON illisible est dit par la forme de la colonne.
          }
          return p?.interval === 12 && p.unit === 'month' ? undefined : `needs.periodicity ne dit pas douze mois pour « ${id} » : un matelas se compte sur l’année.`;
        },
      },
    ],
  },
  categories: {
    name: 'categories',
    columns: [ID, req('name'), ref('parentId', 'categories'), ref('tirelireId', 'tirelires'), oneOf('nature', CATEGORY_NATURES, true), DELETED_AT],
  },
  plannedFlows: {
    name: 'planned_flows',
    columns: [
      ID,
      req('name'),
      oneOf('kind', PLANNED_FLOW_KINDS, true),
      req('amount', 'integer'),
      ref('accountId', 'accounts', true),
      ref('counterpartAccountId', 'accounts'),
      json('periodicity', RYTHME_DE_FLUX, true),
      req('dateWindowDays', 'integer'),
      json('amountTolerance', TOLERANCE),
      c('labelPattern'),
      c('variable', 'boolean'),
      date('activeFrom'),
      date('activeTo'),
      json('action', ACTION), // D24 : l'action du flux, de la forme de celle d'un automatisme
      json('kept', GARDE), // #205 : l'ordre gardé tel quel, et ce que le budget demandait alors
      ref('bufferTirelireId', 'tirelires'), // D98 : la tirelire dont le matelas couvre cette charge fixe
      DELETED_AT,
    ],
    constraints: [
      {
        name: 'planned_flows.buffer',
        sql: "buffer_tirelire_id IS NULL OR kind = 'fixedCharge'",
        problem: (id, v) =>
          v['buffer_tirelire_id'] == null || v['kind'] === 'fixedCharge'
            ? undefined
            : `planned_flows.buffer_tirelire_id est posé pour « ${id} », qui n’est pas une charge fixe : un matelas ne couvre qu’une charge fixe.`,
      },
      {
        // L'action d'un flux est celle d'un automatisme, restreinte (D22, D23, D24) : son état est
        // *Rapprocher* ou *Verrouiller*, jamais *Ne rien faire* ni *Déverrouiller* ; elle ne porte
        // pas `oneOff`, ni `userLabel` : un flux ne nomme pas (#1052). La forme « action » refuse déjà deux parts variables (D27).
        name: 'planned_flows.action',
        sql: `CASE WHEN action IS NULL OR NOT json_valid(action) OR json_type(action) <> 'object' THEN 1 ELSE coalesce(json_extract(action, '$.state') IN (${FLOW_STATE_ACTIONS.map((x) => `'${x}'`).join(', ')}), 1) AND json_type(action, '$.oneOff') IS NULL AND json_type(action, '$.userLabel') IS NULL END`,
        problem: (id, v) => {
          const brut = v['action'];
          if (typeof brut !== 'string') return undefined;
          let action: unknown;
          try {
            action = JSON.parse(brut);
          } catch {
            return undefined;
          }
          if (typeof action !== 'object' || action === null || Array.isArray(action)) return undefined;
          const a = action as Record<string, unknown>;
          if (a['state'] !== undefined && !(FLOW_STATE_ACTIONS as readonly unknown[]).includes(a['state']))
            return `planned_flows.action.state vaut « ${String(a['state'])} » pour « ${id} » : l'action d'un flux classe (reconcile) ou verrouille (lock) ce qu'il rapproche.`;
          for (const champ of ['oneOff', 'userLabel']) if (a[champ] !== undefined) return `planned_flows.action porte « ${champ} » pour « ${id} », qui n'est pas de l'action d'un flux.`;
          return undefined;
        },
      },
    ],
  },
  // Chaque colonne est importée, saisie, ou établie par le rapprochement et gardée pour la raison
  // que D58 écrit ; le libellé normalisé se recalcule à la lecture et ne se stocke pas.
  operations: {
    name: 'operations',
    columns: [
      ID,
      ref('accountId', 'accounts', true),
      oneOf('origin', OPERATION_ORIGINS, true),
      date('date', true),
      date('postingDate'), // #577 : la date de comptabilisation, quand elle diffère
      req('label'),
      c('userLabel'), // #1026 : le libellé que l'utilisateur donne à une opération importée, à côté de celui de sa source
      c('details'),
      req('amount', 'integer'),
      oneOf('state', OPERATION_STATES, true),
      c('oneOff', 'boolean'),
      c('suggestedCategory'),
      c('suggestedSubcategory'),
      json('suggestedTags', ETIQUETTES), // #1098 : les étiquettes de la source…
      c('checkNumber'), // … et son numéro de chèque, à montrer, et que rien ne lit
      ref('plannedFlowId', 'planned_flows'), // D88 : l'opération prévue reprise, désignée par son flux…
      date('plannedDate'), // … et sa date
      ref('resumedOperationId', 'operations'), // D88 : la saisie reprise, ou l'opération importée d'une autre source
      ref('transferAccountId', 'accounts'),
      ref('transferOperationId', 'operations'),
      DELETED_AT,
    ],
    constraints: [
      {
        // Une opération en reprend au plus une autre (D88) : une opération prévue, désignée par son
        // flux et sa date, qui vont ensemble, ou une autre opération qu'elle-même.
        name: 'operations.reprise',
        sql: '(planned_flow_id IS NULL) = (planned_date IS NULL) AND (resumed_operation_id IS NULL OR (planned_flow_id IS NULL AND resumed_operation_id <> id))',
        problem: (id, v) => {
          const flux = v['planned_flow_id'] != null;
          if (flux !== (v['planned_date'] != null))
            return `operations.planned_date ${flux ? 'manque' : 'est posé sans flux'} pour « ${id} » : une opération prévue rapprochée se désigne par son flux et sa date.`;
          if (v['resumed_operation_id'] == null) return undefined;
          if (flux) return `operations.resumed_operation_id est posé pour « ${id} », déjà rapprochée d'une opération prévue : une opération en rapproche au plus une autre.`;
          if (v['resumed_operation_id'] === id) return `operations.resumed_operation_id désigne « ${id} » elle-même.`;
          return undefined;
        },
      },
      {
        // Le libellé de l'utilisateur (#1026, D58) ne s'écrit que s'il dit autre chose que celui de la source : « pas de
        // libellé de l'utilisateur » n'a qu'une écriture, la colonne vide.
        name: 'operations.libelle',
        sql: `user_label IS NULL OR (origin = 'imported' AND user_label <> label AND user_label <> '' AND user_label = trim(user_label) AND instr(user_label, char(9)) = 0 AND instr(user_label, char(10)) = 0 AND instr(user_label, char(13)) = 0)`,
        problem: (id, v) => {
          const u = v['user_label'] ?? null;
          if (u === null) return undefined;
          const dit = `operations.user_label vaut « ${String(u)} » pour « ${id} »`;
          if (v['origin'] !== 'imported') return `${dit}, une saisie : elle n’a que son libellé, « label ».`;
          if (typeof u !== 'string' || !u.trim()) return `${dit}, un libellé vide : sans libellé de l’utilisateur, la colonne est vide.`;
          if (u !== u.trim()) return `${dit}, avec un espace en tête ou en fin.`;
          if (LINE_BREAK_OR_TAB.test(u)) return `${dit}, avec un retour à la ligne ou une tabulation.`;
          if (u === v['label']) return `${dit}, le libellé de sa source : sans autre libellé, la colonne est vide.`;
          return undefined;
        },
      },
      {
        // Ce que la source donne à montrer (#1098) : sur une opération importée seulement, et « rien » n'a qu'une écriture, la colonne vide.
        name: 'operations.source',
        sql: `(suggested_tags IS NULL OR origin = 'imported') AND (check_number IS NULL OR (origin = 'imported' AND check_number <> ''))`,
        problem: (id, v) => {
          for (const col of ['suggested_tags', 'check_number'])
            if (v[col] != null && v['origin'] !== 'imported') return `operations.${col} est posé pour « ${id} », une saisie : seule une opération importée tient cela de sa source.`;
          return v['check_number'] === '' ? `operations.check_number est un texte vide pour « ${id} » : sans numéro de chèque, la colonne est vide.` : undefined;
        },
      },
    ],
  },
  subOperations: {
    name: 'sub_operations',
    columns: [
      ID,
      ref('operationId', 'operations', true),
      ref('parentId', 'sub_operations'),
      ref('categoryId', 'categories'),
      ref('tirelireId', 'tirelires'),
      json('share', PART, true),
      oneOf('replenishment', REPLENISHMENT_KINDS),
      date('date'), // #184 : la date propre d'une part de lissage
      DELETED_AT,
    ],
  },
  /**
   * Réponse au manque d'une échéance (D88, #184) : une par échéance, d'identifiant tiré du besoin et
   * de la date de l'échéance ; la saisie du lissage retenu, ou rien pour un refus.
   */
  shortfallAnswers: {
    name: 'shortfall_answers',
    columns: [ID, ref('needId', 'needs', true), date('dueDate', true), ref('operationId', 'operations'), DELETED_AT],
    constraints: [
      {
        name: 'shortfall_answers.id',
        sql: "id = 'reponse:' || need_id || ':' || due_date",
        problem: (id, v) =>
          id === `reponse:${String(v['need_id'])}:${String(v['due_date'])}`
            ? undefined
            : `shortfall_answers.id vaut « ${id} » : une réponse se désigne par son échéance, « reponse:<besoin>:<date> ».`,
      },
    ],
  },
  /**
   * Réponse à une proposition d'ajustement (D96, #547) : une par proposition et par ce qu'elle
   * concerne, d'identifiant tiré de là ; acceptée ou refusée, avec l'ampleur de la proposition au
   * geste, et la saisie d'une acceptation écrite comme un lissage.
   */
  adjustmentAnswers: {
    name: 'adjustment_answers',
    columns: [
      ID,
      oneOf('kind', ADJUSTMENT_KINDS, true),
      ref('needId', 'needs'),
      ref('tirelireId', 'tirelires'),
      date('periodStart'),
      oneOf('response', ADJUSTMENT_RESPONSES, true),
      req('magnitude', 'integer'),
      date('date', true),
      ref('operationId', 'operations'),
      DELETED_AT,
    ],
    constraints: [
      {
        name: 'adjustment_answers.id',
        sql: `id IS ('ajustement:' || kind || ':' || CASE WHEN kind IN (${TIRELIRE_ADJUSTMENT_KINDS.map((k) => `'${k}'`).join(', ')}) THEN tirelire_id WHEN kind = 'cushionCut' THEN period_start ELSE need_id END)`,
        problem: (id, v) => {
          const kind = String(v['kind']);
          const sujet = TIRELIRE_ADJUSTMENT_KINDS.includes(kind) ? v['tirelire_id'] : kind === 'cushionCut' ? v['period_start'] : v['need_id'];
          return sujet != null && id === `ajustement:${kind}:${String(sujet)}`
            ? undefined
            : `adjustment_answers.id vaut « ${id} » : une réponse se désigne par sa proposition et ce qu’elle concerne, « ajustement:<proposition>:<besoin, tirelire ou période> ».`;
        },
      },
    ],
  },
  /** Deux opérations importées dites distinctes (D88, #578) : une ligne par paire, d'identifiant tiré des deux. */
  distinctPairs: {
    name: 'distinct_pairs',
    columns: [ID, ref('firstOperationId', 'operations', true), ref('secondOperationId', 'operations', true), DELETED_AT],
    constraints: [
      {
        name: 'distinct_pairs.ordre',
        sql: 'first_operation_id < second_operation_id',
        problem: (id, v) => {
          const [a, b] = [String(v['first_operation_id']), String(v['second_operation_id'])];
          if (a === b) return `distinct_pairs.second_operation_id désigne la même opération que first_operation_id pour « ${id} » : une paire est faite de deux opérations.`;
          return a < b ? undefined : `distinct_pairs.first_operation_id vient après second_operation_id pour « ${id} » : la plus petite des deux, dans l'ordre du texte, vient d'abord.`;
        },
      },
      {
        name: 'distinct_pairs.id',
        sql: "id = 'distinctes:' || first_operation_id || ':' || second_operation_id",
        problem: (id, v) =>
          id === `distinctes:${String(v['first_operation_id'])}:${String(v['second_operation_id'])}`
            ? undefined
            : `distinct_pairs.id vaut « ${id} » : une paire se désigne par ses deux opérations, « distinctes:<première>:<seconde> ».`,
      },
    ],
  },
  automations: {
    name: 'automations',
    columns: [ID, c('name'), json('selection', SELECTION, true), json('action', ACTION, true), req('rank'), date('validFrom'), date('validTo'), DELETED_AT],
  },
  importProfiles: {
    name: 'import_profiles',
    columns: [
      ID,
      req('name'),
      oneOf('source', IMPORT_SOURCES, true),
      oneOf('encoding', IMPORT_ENCODINGS, true),
      oneOf('delimiter', IMPORT_DELIMITERS, true),
      req('headerRow', 'integer'),
      json('columns', COLONNES_IMPORT, true),
      oneOf('dateFormat', IMPORT_DATE_FORMATS, true),
      c('debitPositive', 'boolean'),
      json('accountMap', TABLE_COMPTES, true),
      ref('accountId', 'accounts'),
      DELETED_AT,
    ],
  },
  /**
   * Les patrons de rapport de l'utilisateur (#630, D101) : lié, une ligne garde le patron de
   * l'application qu'elle suit ; personnel, sa phrase et ses blocs. `follows` ne désigne pas une ligne
   * du fichier : il ne se vérifie pas, et le rapport dit quand cette version ne fournit pas ce patron.
   */
  reportTemplates: {
    name: 'report_templates',
    columns: [ID, req('name'), c('follows'), c('description'), json('blocks', BLOCS), json('scope', PERIMETRE), DELETED_AT],
    constraints: [
      {
        name: 'report_templates.sorte',
        sql: '(follows IS NULL) <> (blocks IS NULL) AND (description IS NULL OR blocks IS NOT NULL)',
        problem: (id, v) => {
          const lie = v['follows'] != null;
          const personnel = v['blocks'] != null;
          if (lie && personnel) return `report_templates.follows et report_templates.blocks sont donnés ensemble pour « ${id} » : un modèle suit celui de l’application, ou porte ses blocs.`;
          if (!lie && !personnel) return `report_templates.blocks manque pour « ${id} », qui ne suit aucun modèle : un modèle suit celui de l’application (follows), ou porte ses blocs.`;
          if (lie && v['description'] != null) return `report_templates.description est donnée pour « ${id} », qui suit un modèle de l’application : sa phrase est celle de ce modèle.`;
          return undefined;
        },
      },
    ],
  },
};

/** Clé de `Ledger` correspondant à chaque table. */
export const LEDGER_KEYS = ['accounts', 'tirelires', 'needs', 'categories', 'plannedFlows', 'operations', 'subOperations', 'shortfallAnswers', 'adjustmentAnswers', 'distinctPairs', 'automations', 'importProfiles', 'reportTemplates'] as const;
export type LedgerKey = (typeof LEDGER_KEYS)[number];

/** Colonne de chaque table, réglages compris : l'horloge logique de la dernière écriture (D58). */
export const HLC_COLUMN = 'hlc';

/**
 * Colonne de chaque table, réglages compris : ce que cette version ne comprend pas de la ligne (D100, #43), un objet
 * JSON, nom de colonne → valeur ; vide quand il n'y a rien à garder. Rangement local : une ligne voyage à plat
 * (`rangement.ts`).
 */
export const EXTRA_COLUMN = 'extra';

/** La table des lignes que cette version ne comprend pas (D100, #43) : tables, réglages et clés de `meta` inconnus. Rangement local. */
export const EXTRA_ROWS_TABLE = 'extra_rows';

const BOOLEAN_VALUES = [0, 1] as const;

function sqlLiteral(v: string | number): string {
  return typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`;
}

function columnSQL(t: TableDef, col: ColumnDef): string {
  if (col.col === 'id') return `id TEXT PRIMARY KEY NOT NULL CONSTRAINT "${t.name}.id" CHECK (id <> '')`;
  const sqlType = col.type === 'integer' || col.type === 'boolean' ? 'INTEGER' : col.type === 'real' ? 'REAL' : 'TEXT';
  const parts = [col.col, sqlType];
  if (col.required) parts.push('NOT NULL');
  const values: ReadonlyArray<string | number> | undefined = col.type === 'boolean' ? BOOLEAN_VALUES : col.values;
  if (values) parts.push(`CONSTRAINT "${t.name}.${col.col}" CHECK (${col.col} IN (${values.map(sqlLiteral).join(', ')}))`);
  return parts.join(' ');
}

export function createTableSQL(t: TableDef): string {
  const constraints = (t.constraints ?? []).map((k) => `, CONSTRAINT "${k.name}" CHECK (${k.sql})`).join('');
  return `CREATE TABLE IF NOT EXISTS ${t.name} (${t.columns.map((col) => columnSQL(t, col)).join(', ')}, ${EXTRA_COLUMN} TEXT, ${HLC_COLUMN} TEXT NOT NULL${constraints})`;
}

/**
 * Ce qui empêche d'écrire une ligne, en nommant la table et la colonne ; `undefined` si elle
 * s'écrit. Les mêmes règles que le `NOT NULL` et les `CHECK` du fichier, vérifiées avant d'écrire
 * pour que le refus se dise en français et que rien ne soit écrit.
 */
export function rowProblem(t: TableDef, id: unknown, v: Record<string, string | number | null>): string | undefined {
  if (typeof id !== 'string' || !id) return `${t.name}.id est obligatoire.`;
  for (const col of t.columns) {
    if (col.col === 'id') continue;
    const problem = valueProblem(t, col, v[col.col] ?? null);
    if (problem) return problem;
  }
  for (const k of t.constraints ?? []) {
    const problem = k.problem(id, v);
    if (problem) return problem;
  }
  return undefined;
}

/**
 * Ce qui ne va pas dans la valeur d'une colonne, telle qu'elle est stockée ; `undefined` si elle a sa
 * forme. Obligatoire, énumération, booléen, entier, texte, date, horodatage, JSON et sa forme : la
 * même vérification à l'écriture, à la réception d'un paquet et à l'ouverture d'un fichier (D58, #198).
 */
export function valueProblem(t: TableDef, col: ColumnDef, val: unknown): string | undefined {
  const nom = `${t.name}.${col.col}`;
  if (val === null || val === undefined) return col.required ? `${nom} est obligatoire.` : undefined;
  if (typeof val !== 'string' && typeof val !== 'number') return `${nom} porte une valeur qui n’est ni un texte ni un nombre.`;
  if (col.type === 'boolean') return val !== 0 && val !== 1 ? `${nom} vaut « ${String(val)} », hors de 0 et 1.` : undefined;
  if (col.type === 'integer') return typeof val !== 'number' || !Number.isInteger(val) ? `${nom} vaut « ${String(val)} », qui n’est pas un nombre entier.` : undefined;
  if (col.type === 'real') return typeof val !== 'number' ? `${nom} vaut « ${String(val)} », qui n’est pas un nombre.` : undefined;
  if (typeof val !== 'string') return `${nom} vaut ${String(val)}, qui n’est pas un texte.`;
  if (col.values && !col.values.includes(val)) return `${nom} vaut « ${val} », hors de son énumération (${col.values.join(', ')}).`;
  if (col.form === 'date' && !estDate(val)) return `${nom} vaut « ${val} », qui n’est pas une date AAAA-MM-JJ.`;
  if (col.form === 'instant' && !estHorodatage(val)) return `${nom} vaut « ${val} », qui n’est pas un horodatage AAAA-MM-JJTHH:MM:SS.mmmZ.`;
  if (col.type === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(val);
    } catch {
      return `${nom} vaut « ${val} », qui ne se lit pas en JSON.`;
    }
    return col.shape ? problemeDeForme(nom, parsed, col.shape) : undefined;
  }
  return undefined;
}

/** Marqueur du fichier, dans `meta` : ce qui distingue un dépôt Tirelire de toute autre base. */
export const FILE_FORMAT = 'tirelire';
/**
 * Version du format du fichier et des paquets de synchronisation. Trois nombres disent ce qui se lit (D100, #43) :
 * celui-ci, la version qui écrit ; `FORMAT_MIN`, la plus ancienne qui peut lire et modifier ce qu'elle écrit ;
 * `OLDEST_READ`, la plus ancienne que celle-ci lit. Avant `v1`, un changement du format monte les trois ensemble,
 * et l'ancien format est refusé, sauf ceux des versions publiées que l'ouverture d'un fichier
 * convertit (D30, `reprises.ts`) : le 11 (#818) et le 17 (#1026), avec les 18 et 19, que rien n'a publiés ; à partir de `v1`, `OLDEST_READ` ne bouge plus, et
 * `FORMAT_MIN` ne monte que si ignorer l'ajout fausserait quelque chose. La version 4 range les
 * sous-opérations à tous les niveaux dans `sub_operations` (D88, #297) ; la version 5 leur donne une
 * date propre et range les réponses aux manques dans `shortfall_answers` (#184) ; la version 6 désigne
 * l'opération prévue reprise par son flux et sa date, ajoute la reprise d'une saisie, et donne au flux
 * sa seule sélection, sans automatisme engendré à part (#306) ; la version 7 porte l'action d'un flux
 * dans la forme « action » des automatismes, et ne distingue plus un flux déclaré d'un flux dérivé
 * (#393) ; la version 8 porte sur le flux le choix de garder un ordre tel quel (#205) ; la version 9 porte
 * le solde initial d'une tirelire par compte, une liste comme son placement (#483) ; la version 10 porte
 * un solde initial de compte non saisi, `opening_balance` et `opening_date` vides ensemble (#535) ; la
 * version 11 porte les mois du rythme mensuel d'un flux qui n'en a pas tous, `months` (#513) ; la
 * version 12 porte l'identité du jeu de données, `dataset_id` dans `meta`, et ne tient plus de liste
 * d'appareils (#671, #484) ; la version 13 porte les patrons de rapport de l'utilisateur,
 * `report_templates` (#630) ; la version 14 porte les reports d'une tirelire en liste, datés après le
 * premier (#680), et admet trois propositions de plus dans les réponses d'`adjustment_answers` (#748) ;
 * la version 15 porte le matelas : le genre de besoin `buffer`, la charge fixe rattachée,
 * `buffer_tirelire_id`, et ses deux propositions, `bufferFull` et `bufferSpent` (#756) ;
 * la version 16 garde à part la catégorie et la sous-catégorie que propose la source, `suggested_category`
 * et `suggested_subcategory`, donne au profil d'import les colonnes de tirelire et de compte de
 * contrepartie (#487), garde la date de comptabilisation d'une opération importée, `posting_date`, qui
 * peut en reprendre une autre (#577), et les paires dites distinctes, `distinct_pairs` (#578) ;
 * la version 17 garde ce qu'une version plus ancienne ne comprend pas : `format_min` dans `meta`, la colonne
 * `extra` de chaque table et la table `extra_rows` (D100, #43) ; la version 18 garde le libellé que
 * l'utilisateur donne à une opération importée, `user_label` (#1026) ; la version 19 porte dans l'action d'un
 * automatisme le libellé de l'utilisateur qu'il donne, `userLabel` (#1052) ; la version 20 garde les étiquettes et le
 * numéro de chèque que donne la source, `suggested_tags` et `check_number`, et un profil d'import y porte leurs colonnes,
 * celle de la banque du compte, et les comptes du fichier que l'utilisateur ignore (#1098).
 */
export const FORMAT_VERSION: number = 20;

/** La plus ancienne version qui peut lire et modifier, sans rien fausser, ce que cette version écrit (D100). */
export const FORMAT_MIN: number = 20;

/** La plus ancienne version dont celle-ci lit le fichier et les paquets (D30, D100). */
export const OLDEST_READ: number = 20;

/** Clé, dans `meta`, de l'identité du jeu de données (D100). */
export const DATASET_ID_KEY = 'dataset_id';

/** Clé, dans `meta`, de la plus ancienne version qui peut lire et modifier le fichier (D100) ; absente, celle qui l'a écrit. */
export const FORMAT_MIN_KEY = 'format_min';

/** Les clés de `meta` que cette version connaît. */
export const META_KEYS: string[] = ['format', 'format_version', FORMAT_MIN_KEY, DATASET_ID_KEY];

export const SYSTEM_SQL = [
  // Réglages : une ligne par clé, valeur JSON, horloge de la dernière écriture ; synchronisés.
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY NOT NULL, value TEXT, ${EXTRA_COLUMN} TEXT, ${HLC_COLUMN} TEXT NOT NULL)`,
  // Le format du fichier, ses deux versions et l'identité du jeu, rien d'autre : ce qui décrit l'instance n'est pas dans le
  // fichier (D58).
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT)`,
  // Les lignes que cette version ne comprend pas, gardées pour qui les comprendra (D100, #43).
  `CREATE TABLE IF NOT EXISTS ${EXTRA_ROWS_TABLE} ("table" TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, ${HLC_COLUMN} TEXT NOT NULL, PRIMARY KEY ("table", id))`,
];

/** La table du format de ce nom SQL, si cette version la connaît. */
export function tableByName(name: string): TableDef | undefined {
  return Object.values(TABLES).find((t) => t.name === name);
}
