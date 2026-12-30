/**
 * La reprise d'un fichier au format 17, celui de la `v0.5` et de la `v0.6` (D30, #1026). Les formats
 * d'après n'y ajoutent que des valeurs facultatives, la colonne `operations.user_label` (18) et le champ `userLabel` de
 * l'action d'un automatisme (19, #1052) : chaque ligne garde tout ce qu'elle a, rien ne s'ajoute, et l'identité du jeu
 * reste la sienne. `docs/format-depot-sqlite.md` (« La reprise du format 17 ») le dit.
 */
import { ACTION, type Description } from './formes.js';
import { META_KEYS, TABLES, type TableDef } from './schema.js';
import type { FormatLu } from './verification.js';

/** Le format, et, à titre d'indication, les versions numérotées qui l'écrivent. */
export const FORMAT_17 = { format: 17, release: 'v0.5 et v0.6' } as const;

/** Les colonnes de chaque table, par leur nom SQL : écrites ici, pour qu'une colonne d'une version suivante n'y entre pas. */
const COLONNES: Record<string, string> = {
  accounts: 'id name kind bank account_number opening_balance opening_date tracks_settlement settlement_threshold settlement_direction active_from active_to deleted_at',
  tirelires: 'id name placement opening_balances opening_date rollover deleted_at',
  needs: 'id tirelire_id kind name amount periodicity monthly_amount priority active_from active_to deleted_at',
  categories: 'id name parent_id tirelire_id nature deleted_at',
  planned_flows: 'id name kind amount account_id counterpart_account_id periodicity date_window_days amount_tolerance label_pattern variable active_from active_to action kept buffer_tirelire_id deleted_at',
  operations: 'id account_id origin date posting_date label details amount state one_off suggested_category suggested_subcategory planned_flow_id planned_date resumed_operation_id transfer_account_id transfer_operation_id deleted_at',
  sub_operations: 'id operation_id parent_id category_id tirelire_id share replenishment date deleted_at',
  shortfall_answers: 'id need_id due_date operation_id deleted_at',
  adjustment_answers: 'id kind need_id tirelire_id period_start response magnitude date operation_id deleted_at',
  distinct_pairs: 'id first_operation_id second_operation_id deleted_at',
  automations: 'id name selection action rank valid_from valid_to deleted_at',
  import_profiles: 'id name source encoding delimiter header_row columns date_format debit_positive account_map account_id deleted_at',
  report_templates: 'id name follows description blocks scope deleted_at',
};

const uneAction = ACTION as Extract<Description, { genre: 'objet' }>;
/** La forme « action » jusqu'au format 18 : sans `userLabel`. */
export const ACTION_SANS_LIBELLE: Description = { ...uneAction, champs: Object.fromEntries(Object.entries(uneAction.champs).filter(([k]) => k !== 'userLabel')) };

/** Le format 17, tel que la vérification le lit. */
export const LECTURE_FORMAT_17: FormatLu = {
  tables: Object.entries(COLONNES).map(([nom, colonnes]): TableDef => {
    const t = Object.values(TABLES).find((x) => x.name === nom)!;
    return { ...t, columns: colonnes.split(' ').map((col) => ({ ...t.columns.find((c) => c.col === col)!, ...(col === 'action' ? { shape: ACTION_SANS_LIBELLE } : {}) })) };
  }),
  meta: META_KEYS,
  gardes: true,
};
