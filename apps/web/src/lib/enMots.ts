/**
 * Une ligne du fichier dite dans les mots de l'application : sa table, son nom, ses colonnes et leurs valeurs,
 * sans un nom de table ni de colonne, ni du JSON. Une seule liste (principe 13), dont se servent les conflits de
 * synchronisation (D58) et les propositions du copilote (D103, #616).
 *
 * Aucun calcul : une valeur se met en forme, et un identifiant se lit par le nom de ce qu'il désigne. Ce que
 * l'application ne sait pas dire se montre tel quel plutôt que de se taire.
 */
import {
  automationLabel, blockInWords, DEFAULT_SETTINGS, labelInWords, longDate, placementText, readChange, REPORT_PATTERNS, rolloversOf, rolloverText, SCOPE_KINDS, TABLES as SCHEMA,
  type AllocationLine, type AutomationAction, type AutomationSelection, type ChangedColumn, type ChangedLine, type ChangeKind, type ColumnDef, type DatedRollover, type Ledger, type LineValue, type OpeningPart, type Periodicity,
  type PlacementPart, type ScopeKind, type Settings, type Share, type SqlValue,
} from '@tirelire/core';
import { ACCOUNT_KINDS, FLOW_KINDS, money, NEED_KINDS, periodicityLabel, shortDate } from './format';
import { SENS_DE_REGLEMENT } from './sectionComptes.svelte';
import { commeSoldeInitial, soldeInitialLisible } from './soldeInitial';

/** Le nom d'une ligne désignée, par sa table et son identifiant ; rien si elle est inconnue. */
export type Nommer = (table: string, id: string) => string | undefined;

/** Ce qu'est une ligne, par sa table. */
export const NOMS_DES_TABLES: Record<string, string> = {
  accounts: 'Compte',
  tirelires: 'Tirelire',
  needs: 'Besoin',
  categories: 'Catégorie',
  planned_flows: 'Flux prévu',
  operations: 'Opération',
  sub_operations: 'Sous-opération',
  shortfall_answers: 'Réponse à un manque',
  adjustment_answers: 'Réponse à une proposition du Bilan',
  distinct_pairs: 'Opérations distinctes',
  automations: 'Automatisme',
  import_profiles: 'Profil d’import',
  settings: 'Réglage',
  report_templates: 'Modèle de rapport',
};

/** Le nom de chaque colonne ; `table.colonne` quand la même colonne se dit autrement dans une table. */
const COLONNES: Record<string, string> = {
  name: 'Nom',
  label: 'Libellé',
  amount: 'Montant',
  kind: 'Genre',
  bank: 'Banque',
  account_number: 'Numéro de compte',
  opening_balance: 'Solde initial',
  opening_balances: 'Déjà de côté',
  opening_date: 'Date du solde initial',
  tracks_settlement: 'Solde à régler suivi',
  settlement_threshold: 'Seuil du règlement',
  settlement_direction: 'Sens du règlement',
  date: 'Date',
  periodicity: 'Rythme',
  monthly_amount: 'Montant par période',
  priority: 'Priorité',
  placement: 'Placement',
  rollover: 'Report',
  category_id: 'Catégorie',
  tirelire_id: 'Tirelire',
  need_id: 'Besoin',
  account_id: 'Compte',
  counterpart_account_id: 'Compte de contrepartie',
  active_from: 'Valable du',
  active_to: 'Valable jusqu’au',
  nature: 'Nature',
  date_window_days: 'Fenêtre de dates (± jours)',
  amount_tolerance: 'Tolérance de montant',
  label_pattern: 'Motif de libellé',
  variable: 'Montant variable',
  action: 'Classement',
  kept: 'Gardé tel quel',
  buffer_tirelire_id: 'Matelas de la tirelire',
  origin: 'Origine',
  posting_date: 'Date de comptabilisation',
  user_label: 'Libellé donné par l’utilisateur',
  details: 'Détail',
  state: 'État',
  one_off: 'Dépense exceptionnelle',
  suggested_category: 'Catégorie du fichier',
  suggested_subcategory: 'Sous-catégorie du fichier',
  suggested_tags: 'Étiquettes du fichier',
  check_number: 'Numéro de chèque',
  planned_flow_id: 'Flux rapproché',
  planned_date: 'Date prévue rapprochée',
  resumed_operation_id: 'Opération rapprochée',
  transfer_account_id: 'Autre compte du virement',
  transfer_operation_id: 'Autre côté du virement',
  operation_id: 'Opération',
  share: 'Part',
  replenishment: 'Renflouement',
  parent_id: 'Contenue dans',
  due_date: 'Échéance',
  period_start: 'Début de la période',
  response: 'Réponse',
  magnitude: 'Montant proposé',
  first_operation_id: 'Première opération',
  second_operation_id: 'Seconde opération',
  selection: 'Opérations visées',
  rank: 'Rang',
  valid_from: 'Valable du',
  valid_to: 'Valable jusqu’au',
  source: 'Source',
  encoding: 'Encodage',
  delimiter: 'Séparateur',
  header_row: 'Ligne des titres',
  columns: 'Colonnes du relevé',
  date_format: 'Format des dates',
  debit_positive: 'Débits sans signe',
  account_map: 'Comptes reconnus',
  value: 'Valeur',
  follows: 'Suit',
  description: 'Phrase',
  blocks: 'Blocs',
  scope: 'Périmètre',
  deleted_at: 'Supprimée',
  'automations.action': 'Action',
  'adjustment_answers.kind': 'Proposition',
  'adjustment_answers.date': 'Date de la réponse',
  'shortfall_answers.operation_id': 'Saisie du lissage',
  'adjustment_answers.operation_id': 'Saisie du rattrapage',
};

/** Les réglages, par clé. */
export const NOMS_DES_REGLAGES: Record<string, string> = {
  periodStartDay: 'Début de la période budgétaire',
  principalCushion: 'Marge minimum',
  transferThreshold: 'Seuil des virements',
  orderRounding: 'Arrondi des ordres',
};
const REGLAGES_EN_EUROS = new Set(['principalCushion', 'transferThreshold', 'orderRounding']);

const MONTANTS = new Set(['amount', 'opening_balance', 'monthly_amount', 'settlement_threshold', 'magnitude']);

/** Les propositions du Bilan auxquelles une réponse se rapporte (D96). */
const PROPOSITIONS_DU_BILAN: Record<string, string> = {
  provisionAtTarget: 'provision à sa cible',
  goalReached: 'objectif atteint',
  payoutAdjustment: 'versement à ajuster',
  deficitCatchUp: 'déficit à rattraper',
  cushionCut: 'marge minimum entamée',
  recurringAdjustment: 'dotation à ajuster',
  dueDateAdjustment: 'échéance à ajuster',
  placementAdjustment: 'placement à corriger',
  bufferFull: 'matelas plein',
  bufferSpent: 'matelas entamé',
};

/** Les valeurs énumérées, par `table.colonne`. */
const VALEURS: Record<string, Record<string, string>> = {
  'accounts.kind': ACCOUNT_KINDS,
  'accounts.settlement_direction': SENS_DE_REGLEMENT,
  'needs.kind': NEED_KINDS,
  'categories.nature': { expense: 'Dépense', income: 'Revenu' },
  'planned_flows.kind': FLOW_KINDS,
  'operations.origin': { imported: 'importée', manual: 'saisie' },
  'operations.state': { untreated: 'non traitée', reconciled: 'classée automatiquement', locked: 'verrouillée' },
  'sub_operations.replenishment': { internal: 'de l’argent déjà à vous', external: 'de l’argent venu d’ailleurs' },
  'adjustment_answers.kind': PROPOSITIONS_DU_BILAN,
  'adjustment_answers.response': { accepted: 'acceptée', refused: 'refusée' },
  'import_profiles.source': { bank: 'banque', linxo: 'Linxo', other: 'autre' },
  'import_profiles.encoding': { auto: 'reconnu seul', 'utf-8': 'UTF-8', 'windows-1252': 'Windows-1252' },
  'import_profiles.delimiter': { auto: 'reconnu seul', ';': 'point-virgule', ',': 'virgule', '\t': 'tabulation', '|': 'barre verticale' },
  'import_profiles.date_format': { DMY: 'jour, mois, année', YMD: 'année, mois, jour', MDY: 'mois, jour, année' },
};

const EFFETS_SUR_L_ETAT: Record<string, string> = { lock: 'verrouiller', reconcile: 'classer automatiquement', none: 'ne pas changer l’état', unlock: 'déverrouiller' };

const COLONNES_DU_RELEVE: Record<string, string> = {
  date: 'date',
  valueDate: 'date de valeur',
  label: 'libellé',
  fullLabel: 'libellé complet',
  amount: 'montant',
  debit: 'débit',
  credit: 'crédit',
  account: 'compte',
  category: 'catégorie',
  subCategory: 'sous-catégorie',
  tirelire: 'tirelire',
  transferAccount: 'autre compte du virement',
  tags: 'étiquettes',
  checkNumber: 'numéro de chèque',
  accountBank: 'banque du compte',
};

const GENRES_DU_PERIMETRE: Record<ScopeKind, { dit: string; table: string }> = {
  categories: { dit: 'Catégorie', table: 'categories' },
  tirelires: { dit: 'Tirelire', table: 'tirelires' },
  accounts: { dit: 'Compte', table: 'accounts' },
  flows: { dit: 'Flux', table: 'planned_flows' },
};

const COLONNES_DU_FICHIER = new Map<string, ColumnDef>(Object.values(SCHEMA).flatMap((t) => t.columns.map((c) => [`${t.name}.${c.col}`, c] as const)));

/** Le nom français d'une colonne ; le sien, faute de mieux. */
export function nomDeLaColonne(table: string, colonne: string): string {
  return COLONNES[`${table}.${colonne}`] ?? COLONNES[colonne] ?? colonne;
}

const partLisible = (s: Share): string => (s.kind === 'fixed' ? money(s.amount) : s.kind === 'percent' ? `${s.pct} %` : 'le reste');

/** Le report d'une tirelire, chacun avec sa date (#680, point 10) ; non déclaré, il est illimité. */
export function reportLisible(v: DatedRollover[] | null | undefined): string {
  return rolloversOf(v ? { rollover: v } : {}).map((r) => `${rolloverText(r)}${r.from ? ` à partir du ${longDate(r.from)}` : ''}`).join(', puis ');
}

/** Une colonne JSON, lue, en mots. */
function jsonLisible(colonne: string, v: unknown, nommer: Nommer): string {
  const nom = (table: string, id: string) => `« ${nommer(table, id) ?? id} »`;
  const visee = (l: AllocationLine | AutomationAction) => [...(l.categoryId ? [`catégorie ${nom('categories', l.categoryId)}`] : []), ...(l.tirelireId ? [`tirelire ${nom('tirelires', l.tirelireId)}`] : [])];
  switch (colonne) {
    case 'placement':
      return placementText(v as PlacementPart[], (id) => nommer('accounts', id) ?? id) || 'peu importe';
    case 'opening_balances':
      return soldeInitialLisible(commeSoldeInitial(v) as OpeningPart[], (id) => nommer('accounts', id));
    case 'rollover':
      return reportLisible(v as DatedRollover[]);
    case 'periodicity':
      return periodicityLabel(v as Periodicity);
    case 'amount_tolerance': {
      const { abs, pct } = v as { abs?: number; pct?: number };
      return [...(abs === undefined ? [] : [`à ${money(abs)} près`]), ...(pct === undefined ? [] : [`à ${pct} % près`])].join(', ') || 'aucune';
    }
    case 'kept': {
      const { amount, parts } = v as { amount: number; parts?: Array<{ tirelireId: string; amount: number }> };
      return `oui, quand le budget demandait ${money(amount)}${parts?.length ? ` (${parts.map((p) => `${money(p.amount)} pour ${nom('tirelires', p.tirelireId)}`).join(', ')})` : ''}`;
    }
    case 'share':
      return partLisible(v as Share);
    case 'action': {
      const a = v as AutomationAction;
      const parts = (a.allocation ?? []).map((l) => [partLisible(l.share), ...visee(l)].join(', '));
      return [...visee(a), ...(parts.length ? [`parts : ${parts.join(' ; ')}`] : []), ...(a.oneOff === undefined ? [] : [a.oneOff ? 'dépense exceptionnelle' : 'dépense ordinaire']), ...(a.userLabel === undefined ? [] : [`libellé « ${a.userLabel} »`]), ...(a.state ? [`état : ${EFFETS_SUR_L_ETAT[a.state] ?? a.state}`] : [])].join(' ; ') || 'rien';
    }
    case 'selection': {
      const s = v as AutomationSelection;
      const libelle = labelInWords(s.labelPattern);
      return [
        ...(libelle ? [libelle.text[0]!.toLowerCase() + libelle.text.slice(1)] : []),
        ...(s.accountId ? [`compte ${nom('accounts', s.accountId)}`] : []),
        ...(s.amountMin === undefined ? [] : [`montant d’au moins ${money(s.amountMin)}`]),
        ...(s.amountMax === undefined ? [] : [`montant d’au plus ${money(s.amountMax)}`]),
        ...(s.dateFrom ? [`depuis le ${shortDate(s.dateFrom)}`] : []),
        ...(s.dateTo ? [`jusqu’au ${shortDate(s.dateTo)}`] : []),
      ].join(', ') || 'toutes';
    }
    case 'suggested_tags':
      return (v as string[]).join(', ');
    // Une colonne vide est une colonne retirée, et un compte sans identifiant, un compte ignoré (#1098).
    case 'columns':
      return Object.entries(v as Record<string, string>).map(([k, titre]) => `${COLONNES_DU_RELEVE[k] ?? k} : ${titre ? `« ${titre} »` : 'aucune'}`).join(', ');
    case 'account_map':
      return Object.entries(v as Record<string, string>).map(([lu, id]) => `« ${lu} » : ${id ? nom('accounts', id) : 'ignoré'}`).join(', ') || 'aucun';
    case 'blocks':
      return (v as Parameters<typeof blockInWords>[0][]).map((b) => blockInWords(b)).join(' ; ');
    case 'scope':
      return SCOPE_KINDS.flatMap((k) => ((v as Partial<Record<ScopeKind, string[]>>)[k] ?? []).map((id) => `${GENRES_DU_PERIMETRE[k].dit} ${nom(GENRES_DU_PERIMETRE[k].table, id)}`)).join(', ');
    default:
      return JSON.stringify(v);
  }
}

/** La valeur d'une colonne, telle que le fichier la garde, dans les mots de l'application. `id` : la ligne, dont la clé d'un réglage dépend. */
export function valeurEnMots(table: string, colonne: string, v: SqlValue | undefined, nommer: Nommer, id = ''): string {
  if (table === 'settings') {
    // Un réglage que personne n'a écrit vaut son défaut.
    if (v === null || v === undefined || v === '') return id in DEFAULT_SETTINGS ? `${valeurEnMots(table, colonne, String(DEFAULT_SETTINGS[id as keyof Settings]), nommer, id)} (par défaut)` : '(vide)';
    const n = Number(v);
    return REGLAGES_EN_EUROS.has(id) && Number.isFinite(n) ? money(n) : String(v);
  }
  const vide = v === null || v === undefined || v === '';
  // Une suppression se dit par ce mot, jamais par son instant seul.
  if (colonne === 'deleted_at') return vide ? 'non' : `oui, le ${shortDate(String(v).slice(0, 10))}`;
  if (table === 'report_templates' && vide) {
    if (colonne === 'scope') return 'tout le projet';
    if (colonne === 'follows') return 'aucun : modèle de rapport personnel';
  }
  // Le solde initial d'un compte peut ne pas être saisi (#535) : il se dit tel, ni 0 ni vide.
  if (vide && (colonne === 'opening_balance' || colonne === 'opening_date')) return 'non saisi';
  // Une colonne sans valeur qui a un sens dans l'application se dit par lui : un report non déclaré garde tout, une case non cochée est un « non ».
  const def = COLONNES_DU_FICHIER.get(`${table}.${colonne}`);
  if (vide && colonne === 'rollover') return reportLisible(undefined);
  if (vide && (def?.type === 'boolean' || colonne === 'kept')) return 'non';
  if (vide) return '(vide)';
  if (table === 'report_templates' && colonne === 'follows') return `« ${REPORT_PATTERNS.find((p) => p.id === v)?.name ?? String(v)} »`;
  const dite = VALEURS[`${table}.${colonne}`]?.[String(v)];
  if (dite) return dite;
  if (def?.ref) return `« ${nommer(def.ref, String(v)) ?? String(v)} »`;
  if (def?.type === 'boolean') return v ? 'oui' : 'non';
  if (def?.form === 'date') return shortDate(String(v));
  if (def?.type === 'json') {
    try {
      return jsonLisible(colonne, typeof v === 'string' ? JSON.parse(v) : v, nommer);
    } catch {
      return String(v);
    }
  }
  if (typeof v === 'number') {
    if (MONTANTS.has(colonne)) return money(v);
    if (colonne === 'date_window_days') return `${v} jour${v > 1 ? 's' : ''}`;
    if (colonne === 'header_row') return `la ${v + 1}${v === 0 ? 're' : 'e'}`; // le fichier la compte depuis 0
  }
  return String(v);
}

// ── Une proposition du copilote ───────────────────────────────────────────────────────────────

/** Une ligne d'une proposition, telle que la commande la rend au copilote. */
export interface LigneProposee {
  table: string;
  id: string;
  name: string;
  change: string;
  columns: Array<{ column: string; before: SqlValue; after: SqlValue }>;
}

/** Une ligne d'une proposition, telle que l'utilisateur la lit. */
export interface LigneDite {
  /** Ce qu'elle est : « Compte », « Besoin »… */
  quoi: string;
  nom: string;
  sort: 'créée' | 'modifiée' | 'supprimée' | 'créée, déjà supprimée' | 'rétablie';
  colonnes: Array<{ nom: string; avant: string; apres: string }>;
}

const CLES: Record<string, 'accounts' | 'tirelires' | 'needs' | 'categories' | 'plannedFlows' | 'operations' | 'subOperations' | 'automations' | 'shortfallAnswers' | 'adjustmentAnswers' | 'distinctPairs' | 'importProfiles' | 'reportTemplates'> =
  Object.fromEntries(Object.entries(SCHEMA).map(([cle, t]) => [t.name, cle])) as never;

/**
 * Les noms que l'application montre, pour les lignes du projet, retirées comprises, et pour celles d'une
 * proposition, qui passent devant : une ligne créée par elle, ou renommée, se nomme comme elle le sera.
 */
export function nomsDuProjet(ledger: Ledger, lignes: readonly LigneProposee[] = []): Nommer {
  const proposees = new Map(lignes.map((l) => [`${l.table}/${l.id}`, l]));
  const tables = new Map<string, Map<string, Record<string, unknown>>>();
  const dansLeProjet = (table: string, id: string) => {
    const cle = CLES[table];
    if (!cle) return undefined;
    let rangs = tables.get(table);
    if (!rangs) tables.set(table, (rangs = new Map((ledger[cle] as unknown as Array<Record<string, unknown> & { id: string }>).map((r) => [r.id, r]))));
    return rangs.get(id);
  };
  const nommer: Nommer = (table, id) => {
    if (table === 'settings') return NOMS_DES_REGLAGES[id] ?? id;
    const proposee = proposees.get(`${table}/${id}`);
    const tenue = dansLeProjet(table, id);
    if (!proposee && !tenue) return undefined;
    /** Le champ de la ligne : celui que la proposition lui donne, sinon celui du projet ; retirée, elle garde celui qu'elle avait. */
    const champ = (colonne: string): unknown => {
      const c = proposee?.columns.find((x) => x.column === colonne);
      const def = COLONNES_DU_FICHIER.get(`${table}.${colonne}`)!;
      if (!c || proposee?.change === 'removed') return tenue?.[def.prop];
      return def.type === 'json' && typeof c.after === 'string' ? (JSON.parse(c.after) as unknown) : (c.after ?? undefined);
    };
    const de = (t: string, colonne: string) => {
      const x = champ(colonne);
      return typeof x === 'string' ? (nommer(t, x) ?? x) : undefined;
    };
    switch (table) {
      case 'needs': {
        const propre = champ('name');
        const tirelire = de('tirelires', 'tirelire_id');
        return typeof propre === 'string' && propre ? propre : champ('kind') === 'buffer' ? `Matelas${tirelire ? ` (${tirelire})` : ''}` : tirelire;
      }
      case 'operations':
        // Comme l'écran Opérations la montre : deux opérations de même libellé, courantes sur un relevé, se distinguent.
        return [champ('label') as string, shortDate(champ('date') as string), money(champ('amount') as number)].filter(Boolean).join(' · ');
      case 'sub_operations': {
        const visee = de('categories', 'category_id') ?? de('tirelires', 'tirelire_id');
        return `part de ${de('operations', 'operation_id') ?? 'l’opération'}${visee ? ` : ${visee}` : ''}`;
      }
      case 'shortfall_answers':
        return `${de('needs', 'need_id') ?? 'échéance'}, ${shortDate(String(champ('due_date')))}`;
      case 'adjustment_answers': {
        const sujet = de('needs', 'need_id') ?? de('tirelires', 'tirelire_id') ?? (typeof champ('period_start') === 'string' ? `période du ${shortDate(String(champ('period_start')))}` : undefined);
        return `${PROPOSITIONS_DU_BILAN[String(champ('kind'))] ?? String(champ('kind'))}${sujet ? `, ${sujet}` : ''}`;
      }
      case 'distinct_pairs':
        return `${de('operations', 'first_operation_id')} et ${de('operations', 'second_operation_id')}`;
      case 'automations':
        return (champ('name') as string | undefined) || automationLabel({ id, selection: champ('selection') as AutomationSelection, action: {}, rank: '' });
      default:
        return champ('name') as string | undefined;
    }
  };
  return nommer;
}

/** Une proposition dite : chaque ligne et chaque colonne que la commande rend, aucune tue (#616, point 14). */
export function direLaProposition(lignes: readonly LigneProposee[], ledger: Ledger): LigneDite[] {
  const nommer = nomsDuProjet(ledger, lignes);
  return lignes.map((l) => {
    const suppression = l.columns.find((c) => c.column === 'deleted_at');
    const sort: LigneDite['sort'] =
      l.change === 'created' ? (suppression ? 'créée, déjà supprimée' : 'créée') : l.change === 'deleted' || l.change === 'removed' ? 'supprimée' : suppression && !suppression.after ? 'rétablie' : 'modifiée';
    // « supprimée » et « rétablie » disent la date de suppression ; une date changée pour une autre se montre.
    const dite = (c: LigneProposee['columns'][number]) => c.column === 'deleted_at' && sort !== 'modifiée';
    return {
      quoi: NOMS_DES_TABLES[l.table] ?? l.table,
      nom: nommer(l.table, l.id) ?? l.name,
      sort,
      colonnes: l.columns
        .filter((c) => !dite(c))
        .map((c) => ({ nom: nomDeLaColonne(l.table, c.column), avant: valeurEnMots(l.table, c.column, c.before, nommer, l.id), apres: valeurEnMots(l.table, c.column, c.after, nommer, l.id) })),
    };
  });
}

// ── Une ligne qu'un LLM a changée (#926) ──────────────────────────────────────────────────────

/** Une colonne qui a changé ; `avant` absent : la version d'avant n'est plus là. */
export interface ColonneDite {
  nom: string;
  avant?: string;
  apres: string;
}
export interface ChangementDit {
  /** Ce qu'elle est : « Compte », « Ventilation »… */
  quoi: string;
  nom: string;
  sort: ChangeKind;
  colonnes: ColonneDite[];
  /** D'une ventilation : chacune de ses parts. */
  parts?: Array<{ id: string; nom: string; sort: ChangeKind; colonnes: ColonneDite[] }>;
  /** La version d'avant n'est plus gardée, ou n'est jamais arrivée ici. */
  perdue: boolean;
}

/** Ce que la ventilation dit déjà d'une part : l'opération dont elle est. */
const DITES_PAR_LA_VENTILATION = new Set(['operation_id', 'parent_id']);

/** Une ligne changée, de `avant` à `apres`, dans les mots de l'application : rien n'en est tu. `avant` absent : la version d'avant n'est plus là. */
export function direLeChangement(l: ChangedLine, avant: LineValue | undefined, apres: LineValue, nommer: Nommer): ChangementDit {
  const lu = readChange(l.table, avant, apres);
  const colonnes = (cols: readonly ChangedColumn[]): ColonneDite[] =>
    cols.map((c) => {
      const dire = (v: SqlValue) => valeurEnMots(l.table, c.column, v, nommer, l.id);
      const [a, b] = ['before' in c ? dire(c.before!) : undefined, dire(c.after)];
      // Elles ne diffèrent que par ce que cette version ne comprend pas (D100) : telles quelles, on les distingue.
      const tellesQuelles = lu.change !== 'added' && a === b && c.before !== c.after;
      return { nom: nomDeLaColonne(l.table, c.column), ...(a === undefined ? {} : { avant: tellesQuelles ? String(c.before ?? '') : a }), apres: tellesQuelles ? String(c.after ?? '') : b };
    });
  const vise = (cols: readonly ChangedColumn[], quand: 'after' | 'before') => {
    const de = (colonne: string, table: string) => {
      const v = cols.find((c) => c.column === colonne)?.[quand];
      return typeof v === 'string' ? (nommer(table, v) ?? v) : undefined;
    };
    return [de('category_id', 'categories'), de('tirelire_id', 'tirelires')].filter(Boolean).join(', ');
  };
  const parts = lu.parts?.map((p) => ({
    id: p.id,
    nom: nommer(l.table, p.id)?.split(' : ').slice(1).join(' : ') || vise(p.columns, 'after') || vise(p.columns, 'before') || 'sans catégorie ni tirelire',
    sort: p.change,
    colonnes: colonnes(p.columns.filter((c) => !DITES_PAR_LA_VENTILATION.has(c.column))),
  }));
  const dans = parts && l.level ? nommer(l.table, l.level) : undefined;
  return {
    quoi: parts ? 'Ventilation' : (NOMS_DES_TABLES[l.table] ?? l.table),
    nom: parts ? `${nommer('operations', l.id) ?? l.id}${dans ? `, dans la ${dans}` : ''}` : (nommer(l.table, l.id) ?? nomGarde(apres) ?? nomGarde(avant) ?? l.id),
    sort: lu.change,
    colonnes: colonnes(lu.columns),
    ...(parts ? { parts } : {}),
    perdue: avant === undefined,
  };
}
/** Le nom que porte une version, pour une ligne d'une table que cette version ne connaît pas. */
function nomGarde(v: LineValue | undefined): string | undefined {
  const nom = v && !Array.isArray(v) ? (v['name'] ?? v['label']) : undefined;
  return typeof nom === 'string' && nom ? nom : undefined;
}
