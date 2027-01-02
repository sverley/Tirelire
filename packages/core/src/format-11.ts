/**
 * La reprise d'un fichier au format 11, celui de la `v0.4` (D30, #818) : une des conversions du code (`reprises.ts`). Il lit
 * ce format et en tire les mêmes données au format de cette version, sans rien perdre que
 * `devices`. `docs/format-depot-sqlite.md` (« La reprise du format 11 ») dit ce qui change.
 *
 * Aucun nom de l'ancien format ne sort d'ici. Quand le format change, la conversion depuis le dernier format publié
 * s'ajoute (`format-17.ts`), et celle-ci mène au nouveau format ; aucune ne se retire sans raison (D30).
 */
import { ACTION_SANS_LIBELLE, COLONNES_IMPORT_19 } from './format-17.js';
import { REPORT, TABLE_COMPTES_RATTACHES, type Champ, type Description } from './formes.js';
import { sourceCategoryText } from './model.js';
import { CLE_REPRISE } from './sauvegarde.js';
import { rowProblem, TABLES, type ColumnDef, type TableDef } from './schema.js';
import type { LedgerStore } from './store.js';
import type { FormatLu, Lecture, LigneLue } from './verification.js';

/** Le format que le code convertit, et, à titre d'indication, la version numérotée qui l'écrit. */
export const FORMAT_11 = { format: 11, release: 'v0.4' } as const;

/** Ce que l'ouverture d'un fichier au format 11 a repris. */
export interface Takeover {
  /** Les paires d'opérations qui se ressemblent, dites distinctes : sous la `v0.4`, chacune comptait. */
  pairs: number;
  /** Les appareils que le fichier listait, par leur identité ; la liste ne se garde pas. */
  devices: string[];
}

// ── Le format 11 ──────────────────────────────────────────────────────────────────────────────

/** Les colonnes de chaque table, par leur nom SQL : écrites ici, pour qu'une colonne d'une version suivante n'y entre pas. */
const COLONNES: Record<string, string> = {
  accounts: 'id name kind bank account_number opening_balance opening_date tracks_settlement settlement_threshold settlement_direction active_from active_to deleted_at',
  tirelires: 'id name placement opening_balances opening_date rollover deleted_at',
  needs: 'id tirelire_id kind name amount periodicity monthly_amount priority active_from active_to deleted_at',
  categories: 'id name parent_id tirelire_id nature deleted_at',
  planned_flows: 'id name kind amount account_id counterpart_account_id periodicity date_window_days amount_tolerance label_pattern variable active_from active_to action kept deleted_at',
  operations: 'id account_id origin date label details amount state one_off suggested_category planned_flow_id planned_date resumed_operation_id transfer_account_id transfer_operation_id deleted_at',
  sub_operations: 'id operation_id parent_id category_id tirelire_id share replenishment date deleted_at',
  shortfall_answers: 'id need_id due_date operation_id deleted_at',
  adjustment_answers: 'id kind need_id tirelire_id period_start response magnitude date operation_id deleted_at',
  automations: 'id name selection action rank valid_from valid_to deleted_at',
  import_profiles: 'id name source encoding delimiter header_row columns date_format debit_positive account_map account_id deleted_at',
};

const sans = (champs: Record<string, Champ>, ...noms: string[]) => Object.fromEntries(Object.entries(champs).filter(([k]) => !noms.includes(k)));
const colonnesDUnProfil = COLONNES_IMPORT_19 as Extract<Description, { genre: 'objet' }>;
const unReport = (REPORT as Extract<Description, { genre: 'liste' }>).de as Extract<Description, { genre: 'choix' }>;

/** Ce qui, sous le même nom, disait autre chose : moins de valeurs, ou une autre forme. */
const AUTREMENT: Record<string, Partial<ColumnDef>> = {
  'tirelires.rollover': { shape: { ...unReport, cas: Object.fromEntries(Object.entries(unReport.cas).map(([mode, champs]) => [mode, sans(champs, 'from')])) } },
  'automations.action': { shape: ACTION_SANS_LIBELLE },
  'planned_flows.action': { shape: ACTION_SANS_LIBELLE },
  'needs.kind': { values: ['recurring', 'dueDate', 'goal', 'payout'] },
  'adjustment_answers.kind': { values: ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut'] },
  'import_profiles.columns': { shape: { ...colonnesDUnProfil, champs: sans(colonnesDUnProfil.champs, 'tirelire', 'transferAccount') } },
  'import_profiles.account_map': { shape: TABLE_COMPTES_RATTACHES },
};

const APPAREILS: TableDef = {
  name: 'devices',
  columns: [
    { prop: 'id', col: 'id', type: 'text', required: true },
    { prop: 'name', col: 'name', type: 'text', required: true },
    { prop: 'user', col: 'user', type: 'text' },
    { prop: 'lastSeen', col: 'last_seen', type: 'text', form: 'instant' },
    { prop: 'deletedAt', col: 'deleted_at', type: 'text', form: 'instant' },
  ],
};

/** Le format 11, celui de la `v0.4`, tel que la vérification le lit. */
export const LECTURE_FORMAT_11: FormatLu = {
  tables: [
    ...Object.entries(COLONNES).map(([nom, colonnes]): TableDef => {
      const t = Object.values(TABLES).find((x) => x.name === nom)!;
      return { ...t, columns: colonnes.split(' ').map((col) => ({ ...t.columns.find((c) => c.col === col)!, ...AUTREMENT[`${nom}.${col}`] })) };
    }),
    APPAREILS,
  ],
  meta: ['format', 'format_version'],
  gardes: false,
};

// ── La conversion ─────────────────────────────────────────────────────────────────────────────

/** La catégorie et la sous-catégorie de la source, que « A / B » disait en une colonne : séparées si elles se montrent pareil (D102, #487). */
function categorieDeLaSource(texte: string): Record<string, string> {
  const [suggestedCategory, suggestedSubcategory, ...reste] = texte.split(' / ');
  if (suggestedSubcategory === undefined || reste.length || sourceCategoryText({ suggestedCategory: suggestedCategory!, suggestedSubcategory }) !== texte) return {};
  return { suggested_category: suggestedCategory!, suggested_subcategory: suggestedSubcategory };
}

function convertirLaLigne(table: string, v: LigneLue['v']): LigneLue['v'] {
  if (table === 'tirelires' && typeof v['rollover'] === 'string') return { ...v, rollover: JSON.stringify([JSON.parse(v['rollover'])]) };
  if (table === 'operations' && typeof v['suggested_category'] === 'string') return { ...v, ...categorieDeLaSource(v['suggested_category']) };
  return v;
}

/**
 * Ce qu'a lu la vérification d'un fichier au format 11, au format de cette version : chaque ligne garde son
 * identifiant et son horloge. Un fichier refusé reste refusé, sans conversion. Ce qui en sort se vérifie de nouveau, au
 * format de cette version (D58).
 */
export function convertir(lue: Lecture): { lecture: Lecture; devices: string[] } {
  if (lue.problemes.length) return { lecture: { ...lue, horsLiens: lue.problemes }, devices: [] };
  const lignes = new Map([...lue.lignes].map(([table, l]) => [table, l.map((x) => ({ ...x, v: convertirLaLigne(table, x.v) }))]));
  const devices = lignes.get(APPAREILS.name)!.filter((l) => l.v['deleted_at'] === null).map((l) => l.id);
  lignes.delete(APPAREILS.name);
  const problemes = Object.values(TABLES).flatMap((t) =>
    (lignes.get(t.name) ?? []).flatMap((l) => {
      const message = rowProblem(t, l.id, l.v);
      return message ? [{ table: t.name, id: l.id, message }] : [];
    }),
  );
  const horloges = lue.completion.horloges.filter((h) => h.table !== APPAREILS.name);
  return { lecture: { ...lue, lignes, problemes, horsLiens: problemes, completion: { ...lue.completion, horloges } }, devices };
}

// ── Ce qui s'en dit, à l'écran comme à la ligne de commande ───────────────────────────────────

/** Le format d'un fichier ou de ce que garde le navigateur ; la préposition en fait partie, « est au format… ». */
export const FORMAT_11_ORIGIN = `au format ${FORMAT_11.format}, celui de Tirelire ${FORMAT_11.release}`;

/** Ce que la reprise a dit distinct, et où le défaire ; vide s'il n'y a rien. */
export function takenOverPairsText(pairs: number): string {
  if (!pairs) return '';
  return pairs === 1
    ? '1 paire d’opérations qui se ressemblent est dite différente : les deux comptaient, et comptent toujours. Si c’est la même, ouvrez l’une des deux dans Opérations et choisissez « Ne plus les dire différentes ».'
    : `${pairs} paires d’opérations qui se ressemblent sont dites différentes : toutes comptaient, et comptent toujours. Si deux d’entre elles sont la même, ouvrez l’une des deux dans Opérations et choisissez « Ne plus les dire différentes ».`;
}

/** Ce que l'application dit une fois d'une reprise, jusqu'à ce que l'utilisateur l'ait vu. */
export interface TakeoverNotice {
  /** Les paires dites distinctes. */
  pairs: number;
  /** Cet appareil en connaissait d'autres : le jeu a une nouvelle identité, et ils ne s'y retrouvent plus (D100). */
  others: boolean;
  /** Les données viennent d'un fichier que l'utilisateur a choisi, et non de ce que le navigateur gardait. */
  file: boolean;
}

/** Retient, à côté des données, ce qu'il y a à dire de leur reprise ; sans avis, il est vu. */
export function noteTakeover(store: LedgerStore, notice?: TakeoverNotice): void {
  store.setLocal(CLE_REPRISE, notice && JSON.stringify(notice));
}

/** L'avis qui reste à voir, s'il y en a un. */
export function readTakeover(store: LedgerStore): TakeoverNotice | undefined {
  const texte = store.getLocal(CLE_REPRISE);
  return texte === undefined ? undefined : (JSON.parse(texte) as TakeoverNotice);
}

/** Cet avis, une phrase ou deux par sujet. */
export function takeoverTexts({ pairs, others, file }: TakeoverNotice): string[] {
  return [
    file
      ? `Le fichier choisi est ${FORMAT_11_ORIGIN} : ses données sont reprises ici, sans rien perdre, et lui n’a pas changé.`
      : `Elles étaient ${FORMAT_11_ORIGIN} : elles sont reprises, sans rien perdre.`,
    takenOverPairsText(pairs),
    others ? 'Vos autres appareils ne sont plus reliés à celui-ci : invitez-les de nouveau, dans Synchronisation, par « Inviter un autre appareil ».' : '',
  ].filter(Boolean);
}
