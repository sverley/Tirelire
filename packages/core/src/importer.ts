/**
 * Import de relevés : profil (colonnes, formats), lecture des lignes,
 * clés déterministes, déduplication exacte et doublons probables.
 */
import type { Account, Cents, DistinctPair, Id, ISODate, Ledger, Operation } from './model.js';
import { alive, distinctPair, foldName, resumedOperationIds } from './model.js';
import { copiesByOperation } from './copies.js';
import { labelsRecognized } from './matching.js';
import { CARTE_DANS_LIBELLE, DATE_DANS_LIBELLE, NUMERO_CARTE_SEUL, normalizeLabel, operationKey } from './ids.js';
import { parseCents } from './money.js';
import type { ImportAccounts } from './comptes-du-fichier.js';
import type { FileCategories } from './categories-du-fichier.js';
import { diffDays, formatDate, jourExistant, parseDate } from './dates.js';

export interface ImportColumns {
  date: string;
  valueDate?: string;
  label: string;
  fullLabel?: string;
  /** Montant signé, ou bien débit / crédit séparés. */
  amount?: string;
  debit?: string;
  credit?: string;
  account?: string;
  category?: string;
  subCategory?: string;
  /** Le nom d'une tirelire, pour « Classer d'après le fichier » (#487). */
  tirelire?: string;
  /** Le compte de contrepartie d'un virement interne, par son nom ou son numéro (#487). */
  transferAccount?: string;
  /** Les étiquettes, le numéro de chèque, et la banque du compte (#1098) ; "" : aucune colonne, même si un en-tête se reconnaît. */
  tags?: string;
  checkNumber?: string;
  accountBank?: string;
}

/** Les colonnes que les profils d'avant ne connaissent pas (#1098) : absentes d'un profil, elles se reconnaissent à leur en-tête. */
export const LATER_COLUMNS = ['tags', 'checkNumber', 'accountBank'] as const satisfies ReadonlyArray<keyof ImportColumns>;

export const IMPORT_SOURCES = ['bank', 'linxo', 'other'] as const;
export const IMPORT_ENCODINGS = ['auto', 'utf-8', 'windows-1252'] as const;
export const IMPORT_DELIMITERS = ['auto', ';', ',', '\t', '|'] as const;
export const IMPORT_DATE_FORMATS = ['DMY', 'YMD', 'MDY'] as const;

export interface ImportProfile {
  id: Id;
  name: string;
  /** Source, pour la date de bascule et les doublons entre sources. */
  source: (typeof IMPORT_SOURCES)[number];
  encoding: (typeof IMPORT_ENCODINGS)[number];
  delimiter: (typeof IMPORT_DELIMITERS)[number];
  /** Indice (0-based) de la ligne d'en-tête ; les lignes avant sont ignorées. */
  headerRow: number;
  columns: ImportColumns;
  dateFormat: (typeof IMPORT_DATE_FORMATS)[number];
  /** Débit / crédit en colonnes séparées : le débit est-il exprimé en positif ? */
  debitPositive?: boolean;
  /** Valeur de la colonne compte, suivie de sa banque quand le fichier la donne (`accountValue`) → compte Tirelire, ou "" quand l'utilisateur l'ignore (#1098). */
  accountMap: Record<string, Id>;
  /** Compte cible quand il n'y a pas de colonne compte. */
  accountId?: Id;
  deletedAt?: string;
}

export interface ParsedRow {
  /** Le numéro de la ligne dans le fichier, ou de la rangée dans le tableur, la première valant 1 (#664). */
  line: number;
  date: ISODate;
  valueDate?: ISODate;
  label: string;
  fullLabel?: string;
  amount: Cents;
  accountKey?: string;
  suggestedCategory?: string;
  suggestedSubcategory?: string;
  /** Les étiquettes et le numéro de chèque (#1098) ; absents, la cellule est vide. */
  tags?: string[];
  checkNumber?: string;
  /** La cellule de tirelire, vide comprise ; absente quand le relevé n'a pas cette colonne (#487). */
  tirelire?: string;
  /** La cellule de compte de contrepartie, vide comprise ; absente quand le relevé n'a pas cette colonne (#487). */
  transferAccount?: string;
}

export interface ParseResult {
  rows: ParsedRow[];
  errors: Array<{ line: number; message: string }>;
  headers: string[];
  /** Chaque compte des lignes lisibles, une fois, dans l'ordre du fichier ; absent sans colonne compte (#1096). */
  accounts?: FileAccount[];
}

/** Ce qui se lit à la place d'une cellule de compte vide. */
export const NO_ACCOUNT = '(sans compte)';

/** Un compte du relevé, tel que le fichier le donne (#1096). */
export interface FileAccount {
  /** Ce qui le désigne dans le fichier, et au profil : la valeur lue, suivie de sa banque quand le fichier la donne. */
  value: string;
  /** La valeur de la colonne compte, ou le numéro du compte d'un OFX ; vide, les opérations sont sans compte. */
  cell: string;
  /** La valeur, quand c'est un numéro. */
  number?: string;
  /** Le nom que le fichier donne au compte : la valeur même, ou, pour un numéro, la colonne du nom du compte. */
  name?: string;
  bank?: string;
  /** Un relevé de carte (OFX) : elle ne se crée jamais d'office (D109). */
  card?: true;
  operations: number;
}

// ---------------------------------------------------------------------------
// Détection des colonnes à partir des en-têtes
// ---------------------------------------------------------------------------

/** L'en-tête de la banque du compte, sans casse ni accents (#1096, #1098). */
const ACCOUNT_BANK_HEADER = /^nom de la connexion$/;

const HEADER_HINTS: Array<[keyof ImportColumns, RegExp[]]> = [
  ['date', [/^date$/i, /date\s*(d')?\s*op/i, /date transaction/i, /^date op/i]],
  ['valueDate', [/date\s*(de\s*)?valeur/i, /date comptab/i]],
  // Avant le compte et le libellé : « Numéro de compte de contrepartie » n'est pas le compte de l'opération (#487).
  ['transferAccount', [/compte.*contrepartie|contrepartie.*compte/i, /contrepartie/i]],
  ['tirelire', [/^tirelire$/i]],
  ['account', [/^num.*compte/i, /^compte$/i, /libell[eé]\s*compte/i, /^account/i, /nom du compte/i]],
  ['fullLabel', [/libell[eé]\s*complet/i, /d[eé]tail/i, /description longue/i]],
  ['label', [/^libell[eé]$/i, /libell[eé]\s*op/i, /^libell/i, /^label$/i, /^description$/i, /^intitul/i, /^nom$/i]],
  ['amount', [/^montant$/i, /^montant\s*\(?eur/i, /^amount$/i, /^somme$/i]],
  ['debit', [/^d[eé]bit/i]],
  ['credit', [/^cr[eé]dit/i]],
  ['subCategory', [/sous.?cat/i]],
  ['category', [/^cat[eé]gorie/i, /^category/i]],
  // Ceux-ci se comparent sans accents (#1098). Après le libellé : « Label » est le libellé d'un relevé qui n'en a pas d'autre.
  ['tags', [/^(label|etiquette|tag)s?$/]],
  ['checkNumber', [/^(n[°º]|numero) ?(de )?cheque$/, /^cheque$/]],
  ['accountBank', [ACCOUNT_BANK_HEADER]],
];

/** Les étiquettes d'une cellule (#1098) : séparées par « , », « ; » ou « | », sans les vides ; de deux qui ne diffèrent que par la casse ou les accents, la première. */
export function readTags(cell: string): string[] {
  const tags = new Map<string, string>();
  for (const t of cell.split(/[,;|]/).map((x) => x.trim())) if (t && !tags.has(foldName(t))) tags.set(foldName(t), t);
  return [...tags.values()];
}

/** Propose une correspondance colonnes ← en-têtes. */
export function guessColumns(headers: string[]): Partial<ImportColumns> {
  const out: Partial<ImportColumns> = {};
  const used = new Set<string>();
  // Les motifs sont classés du plus précis au plus vague : on les essaie dans cet ordre sur tous les en-têtes.
  for (const [key, patterns] of HEADER_HINTS) {
    outer: for (const p of patterns) {
      for (const h of headers) {
        if (used.has(h)) continue;
        if (p.test((LATER_COLUMNS as readonly string[]).includes(key) ? foldName(h) : h.trim())) {
          out[key] = h;
          used.add(h);
          break outer;
        }
      }
    }
  }
  // « Notes » (ou « Note », « Mémo ») d'un export qui porte déjà un libellé court : le libellé complet, proposé.
  if (!out.fullLabel && out.label) {
    const notes = headers.find((h) => !used.has(h) && /^(notes?|m[eé]mo)$/i.test(h.trim()));
    if (notes !== undefined) out.fullLabel = notes;
  }
  if (!out.account) delete out.accountBank;
  return out;
}

/** Les colonnes d'un profil enregistré, avec celles qu'il ne connaissait pas encore (`LATER_COLUMNS`), reconnues à leur en-tête parmi celles qu'il ne lit pas (#1098). */
export function withLaterColumns(columns: ImportColumns, headers: string[]): ImportColumns {
  const taken = new Set(Object.values(columns).filter(Boolean));
  const guessed = guessColumns(headers);
  const out = { ...columns };
  for (const k of LATER_COLUMNS) {
    const h = guessed[k];
    if (out[k] === undefined && h !== undefined && !taken.has(h) && (k !== 'accountBank' || columns.account)) out[k] = h;
  }
  return out;
}

/**
 * Ce qu'un classeur sait d'une cellule au-delà de son texte affiché (#598) : le jour d'une cellule de
 * type date, ou la valeur d'une cellule de nombre.
 */
export interface ValeurCellule {
  date?: ISODate;
  nombre?: number;
}

/** Les valeurs d'un classeur, ligne par ligne et colonne par colonne, alignées sur les textes lus. */
export type ValeursClasseur = Array<Array<ValeurCellule | undefined>>;

/**
 * L'ordre des dates écrites en texte : la première qui tranche entre jour/mois et mois/jour ; sans
 * date à barres, AAAA-MM-JJ si une date s'écrit ainsi (elle se lit sous les trois formats) ; sinon
 * jour/mois.
 */
export function guessDateFormat(samples: string[]): ImportProfile['dateFormat'] {
  let iso = false;
  let barres = false;
  for (const s of samples) {
    if (/^\d{4}-\d{2}-\d{2}/.test(s.trim())) {
      iso = true;
      continue;
    }
    const jourMois = dateEcrite(s, 'DMY');
    const moisJour = dateEcrite(s, 'MDY');
    if (jourMois || moisJour) barres = true;
    if (jourMois && !moisJour) return 'DMY';
    if (moisJour && !jourMois) return 'MDY';
  }
  return iso && !barres ? 'YMD' : 'DMY';
}

/** Les textes des colonnes de date et de date de valeur, sous l'en-tête ; les cellules de type date n'en sont pas. */
function datesEnTexte(rows: string[][], headerRow: number, colonnes: Array<number>, valeurs?: ValeursClasseur): string[] {
  const textes: string[] = [];
  for (let i = headerRow + 1; i < rows.length; i++) {
    for (const c of colonnes) {
      if (c < 0 || valeurs?.[i]?.[c]?.date) continue;
      const texte = (rows[i]![c] ?? '').trim();
      if (texte) textes.push(texte);
    }
  }
  return textes;
}

/** Un relevé dont rien ne dit l'ordre des dates : une date du fichier, le jour lu et l'autre jour possible (#598). */
export interface AmbiguiteDate {
  texte: string;
  lu: ISODate;
  autre: ISODate;
}

/**
 * Le relevé est ambigu quand au moins une de ses dates en texte donne deux jours différents selon
 * qu'on lit jour/mois ou mois/jour, et qu'aucune ne tranche (#598). Rend la première, lue sous le
 * format du profil ; rien si le relevé tranche, ou sous AAAA-MM-JJ, qui ne lit aucune de ces dates.
 */
export function ambiguiteDesDates(rows: string[][], profile: ImportProfile, valeurs?: ValeursClasseur): AmbiguiteDate | undefined {
  if (profile.dateFormat === 'YMD') return undefined;
  const headers = (rows[profile.headerRow] ?? []).map((h) => h.trim());
  const colonnes = [profile.columns.date, profile.columns.valueDate].map((n) => (n ? headers.indexOf(n) : -1));
  let trouvee: AmbiguiteDate | undefined;
  for (const texte of datesEnTexte(rows, profile.headerRow, colonnes, valeurs)) {
    if (/^\d{4}-/.test(texte)) continue;
    const jourMois = dateEcrite(texte, 'DMY');
    const moisJour = dateEcrite(texte, 'MDY');
    if (!jourMois && !moisJour) continue;
    if (!jourMois || !moisJour) return undefined;
    if (jourMois === moisJour) continue;
    trouvee ??= profile.dateFormat === 'MDY' ? { texte, lu: moisJour, autre: jourMois } : { texte, lu: jourMois, autre: moisJour };
  }
  return trouvee;
}

/** Désigne la colonne `key` par son en-tête ; "" : aucune, ce qu'une de `LATER_COLUMNS` garde, sans quoi elle se reconnaîtrait de nouveau. */
export function chooseColumn(columns: ImportColumns, key: keyof ImportColumns, header: string): ImportColumns {
  const { [key]: _before, ...others } = columns;
  return (header || (LATER_COLUMNS as readonly string[]).includes(key) ? { ...others, [key]: header } : others) as ImportColumns;
}

/** Trouve la ligne d'en-tête : la première dont une cellule ressemble à « date » et une à « montant/libellé ». */
export function guessHeaderRow(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = rows[i]!.map((c) => c.trim());
    const hasDate = cells.some((c) => /date/i.test(c));
    const hasAmount = cells.some((c) => /montant|amount|d[eé]bit|cr[eé]dit/i.test(c));
    if (hasDate && hasAmount) return i;
  }
  return 0;
}

export function newProfileFromRows(id: Id, name: string, rows: string[][], valeurs?: ValeursClasseur): ImportProfile {
  const headerRow = guessHeaderRow(rows);
  const headers = (rows[headerRow] ?? []).map((h) => h.trim());
  const columns = guessColumns(headers);
  const dateIdx = columns.date ? headers.indexOf(columns.date) : -1;
  const valueIdx = columns.valueDate ? headers.indexOf(columns.valueDate) : -1;
  const samples = datesEnTexte(rows, headerRow, [dateIdx, valueIdx], valeurs);
  return {
    id,
    name,
    source: 'bank',
    encoding: 'auto',
    delimiter: 'auto',
    headerRow,
    columns: { date: columns.date ?? '', label: columns.label ?? columns.fullLabel ?? '', ...columns },
    dateFormat: dateIdx >= 0 ? guessDateFormat(samples) : 'DMY',
    debitPositive: true,
    accountMap: {},
  };
}

// ---------------------------------------------------------------------------
// Correspondance des comptes par numéro
// ---------------------------------------------------------------------------

/** Normalise un numéro de compte ou IBAN pour comparaison : espaces et ponctuation retirés, casse uniforme. */
export function normalizeAccountNumber(s: string): string {
  return s.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

/** La forme d'un IBAN normalisé, que n'a pas le numéro d'une carte. */
export const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

/**
 * La valeur d'une colonne compte est-elle un numéro (#1096) : seulement des chiffres, des espaces et de la
 * ponctuation, ou la forme d'un IBAN ? « PE24 Livret Jeune » a aussi cette forme : quand cinq lettres se suivent, ce
 * que peu d'IBAN font (Malte), la clé de contrôle doit être juste.
 */
export function isAccountNumber(value: string): boolean {
  if (/^[\d\s\p{P}]+$/u.test(value) && /\d/.test(value)) return true;
  const n = normalizeAccountNumber(value);
  return IBAN.test(n) && (!/[A-Z]{5}/.test(n.slice(4)) || ibanKeyHolds(n));
}

/** La clé de contrôle d'un IBAN normalisé : ses quatre premiers caractères mis à la fin et ses lettres en nombres (A = 10), il vaut 1 modulo 97. */
function ibanKeyHolds(iban: string): boolean {
  let rest = 0;
  for (const c of iban.slice(4) + iban.slice(0, 4)) for (const d of String(parseInt(c, 36))) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

/** Ce qui désigne un compte du fichier : sa valeur, suivie de sa banque quand le fichier la donne (#1096). */
export function accountValue(cell: string, bank?: string): string {
  return cell && bank ? `${cell} · ${bank}` : cell;
}

/** Les colonnes qui complètent la colonne compte (#1096) : le nom du compte, reconnu à son en-tête, et sa banque, celle que le profil désigne, à défaut reconnue de même (#1098). */
function accountCompanions(headers: string[], columns: ImportColumns): { name: number; bank: number } {
  const taken = new Set(Object.values(columns).filter(Boolean));
  const find = (motif: RegExp) => headers.findIndex((h) => !taken.has(h) && motif.test(foldName(h)));
  if (!columns.account || !headers.includes(columns.account)) return { name: -1, bank: -1 };
  return { name: find(/^(libelle|nom|intitule)\s*(du\s*|de\s*)?compte$/), bank: columns.accountBank === undefined ? find(ACCOUNT_BANK_HEADER) : columns.accountBank ? headers.indexOf(columns.accountBank) : -1 };
}

/**
 * Les colonnes du fichier qui portent des données et que rien ne lit sous ce profil, par leur en-tête (#1096) ; une
 * colonne sans en-tête se nomme par son rang.
 */
export function unreadColumns(rows: string[][], profile: ImportProfile): string[] {
  const headers = (rows[profile.headerRow] ?? []).map((h) => h.trim());
  const read = new Set(Object.entries(profile.columns).flatMap(([k, c]) => (c && k !== 'accountBank' ? [headers.indexOf(c)] : [])));
  const body = rows.slice(profile.headerRow + 1);
  const { name, bank } = accountCompanions(headers, profile.columns);
  const account = headers.indexOf(profile.columns.account ?? '');
  read.add(bank);
  if (body.some((r) => isAccountNumber((r[account] ?? '').trim()))) read.add(name);
  const width = body.reduce((n, r) => Math.max(n, r.length), headers.length);
  const out: string[] = [];
  for (let i = 0; i < width; i++) if (!read.has(i) && body.some((r) => (r[i] ?? '').trim() !== '')) out.push(headers[i] || `colonne ${i + 1}`);
  return out;
}

/** La date, le libellé et un montant sont-ils reconnus : chacun a sa colonne dans l'en-tête du fichier (#1096) ? */
export function essentialsRead(rows: string[][], profile: ImportProfile): boolean {
  const headers = (rows[profile.headerRow] ?? []).map((h) => h.trim());
  const { date, label, amount, debit, credit } = profile.columns;
  const has = (c: string | undefined) => !!c && headers.includes(c);
  return has(date) && has(label) && (has(amount) || has(debit) || has(credit));
}

/**
 * Retrouve, parmi les comptes qui ont un numéro mémorisé (`Account.accountNumber`), celui qui
 * correspond à cette valeur de la colonne compte d'un fichier importé : égalité une fois
 * normalisé, ou l'un des deux se termine par l'autre (certains exports ne donnent que les
 * derniers chiffres). Sert à proposer une correspondance automatique dès la lecture du fichier,
 * y compris avec un nouveau profil d'import.
 */
export function matchAccountByNumber(accounts: Account[], raw: string): Account | undefined {
  const norm = normalizeAccountNumber(raw);
  if (norm.length < 4) return undefined; // trop court pour être fiable
  for (const a of accounts) {
    if (!a.accountNumber) continue;
    const an = normalizeAccountNumber(a.accountNumber);
    if (an.length < 4) continue;
    if (an === norm || an.endsWith(norm) || norm.endsWith(an)) return a;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Lecture des lignes
// ---------------------------------------------------------------------------

/**
 * La date telle qu'elle s'écrit sous ce format, qu'elle existe ou non au calendrier : « 02/31/2026 »
 * dit que le relevé écrit le mois d'abord, même si ce jour n'existe pas (#598, #599).
 */
function dateEcrite(s: string, format: ImportProfile['dateFormat']): ISODate | undefined {
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(t);
  if (!m) return undefined;
  let a = Number(m[1]);
  let b = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const [d, mo] = format === 'MDY' ? [b, a] : [a, b];
  if (format === 'YMD') return undefined;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  return formatDate({ y, m: mo, d });
}

/** La date d'une cellule, si elle existe au calendrier ; « 31/02/2026 » et « 2026-13-45 » sont illisibles (#599). */
export function parseDateCell(s: string, format: ImportProfile['dateFormat']): ISODate | undefined {
  const ecrite = dateEcrite(s, format);
  return ecrite && jourExistant(parseDate(ecrite));
}

/** La valeur d'une cellule de nombre, au centime, le demi-centime à l'écart de zéro. */
function centimes(nombre: number): Cents {
  return Math.sign(nombre) * Math.round(Math.abs(nombre) * 100 + 1e-6) || 0;
}

/**
 * Une cellule de débit ou de crédit (#597) : vide sans aucun chiffre, sinon à zéro, un montant
 * (« valeur »), ou illisible (pas de « valeur »). Une cellule de nombre d'un classeur donne sa valeur,
 * quoi qu'elle affiche (#598).
 */
function celluleDeMontant(texte: string, nombre?: number): { vide: boolean; valeur?: Cents } {
  if (nombre !== undefined) return { vide: false, valeur: centimes(nombre) };
  if (!/\d/.test(texte)) return { vide: true };
  const valeur = parseCents(texte);
  return valeur === undefined ? { vide: false } : { vide: false, valeur };
}

/**
 * Le montant d'une ligne lue sur les colonnes de débit et de crédit, ou la raison qui la rend
 * illisible : une cellule qui ne se lit pas, ou deux montants — aucun n'est choisi à la place de
 * l'utilisateur (#597).
 */
function montantDebitCredit(
  debit: string,
  credit: string,
  debitPositive: boolean | undefined,
  nombres: { debit?: number | undefined; credit?: number | undefined },
): { montant: Cents } | { raison: string } {
  const d = celluleDeMontant(debit, nombres.debit);
  const c = celluleDeMontant(credit, nombres.credit);
  const illisibles = [
    ...(!d.vide && d.valeur === undefined ? [`Débit illisible : « ${debit} »`] : []),
    ...(!c.vide && c.valeur === undefined ? [`Crédit illisible : « ${credit} »`] : []),
  ];
  if (illisibles.length) return { raison: `${illisibles.join(', ')}.` };
  // Une cellule de nombre qui n'affiche rien se cite par sa valeur.
  if (d.valeur && c.valeur) return { raison: `Débit et crédit tous deux remplis : « ${debit || nombres.debit} » et « ${credit || nombres.credit} ».` };
  if (d.valeur) return { montant: debitPositive === false ? d.valeur : -Math.abs(d.valeur) };
  if (c.valeur) return { montant: Math.abs(c.valeur) };
  if (d.vide && c.vide) return { raison: 'Montant illisible.' };
  return { montant: 0 };
}

/** Le montant d'une cellule remplie de la colonne « Montant », lue sur elle seule. */
function montantColonne(texte: string, nombre?: number): { montant: Cents } | { raison: string } {
  const montant = nombre !== undefined ? centimes(nombre) : parseCents(texte);
  return montant === undefined ? { raison: 'Montant illisible.' } : { montant };
}

/**
 * Lit les lignes d'un relevé sous le profil. `lignes` donne le numéro de chacune dans le fichier
 * (#664) ; sans lui, les lignes se suivent à partir de la ligne 1.
 */
export function parseRows(rows: string[][], profile: ImportProfile, valeurs?: ValeursClasseur, lignes?: number[]): ParseResult {
  const numero = (i: number) => lignes?.[i] ?? i + 1;
  const headers = (rows[profile.headerRow] ?? []).map((h) => h.trim());
  const col = (name: string | undefined): number => (name ? headers.indexOf(name) : -1);
  const iDate = col(profile.columns.date);
  const iValue = col(profile.columns.valueDate);
  const iLabel = col(profile.columns.label);
  const iFull = col(profile.columns.fullLabel);
  const iAmount = col(profile.columns.amount);
  const iDebit = col(profile.columns.debit);
  const iCredit = col(profile.columns.credit);
  const iAccount = col(profile.columns.account);
  const companions = accountCompanions(headers, profile.columns);
  const iCat = col(profile.columns.category);
  const iSub = col(profile.columns.subCategory);
  const iTirelire = col(profile.columns.tirelire);
  const iTransfer = col(profile.columns.transferAccount);
  const iTags = col(profile.columns.tags);
  const iCheck = col(profile.columns.checkNumber);
  const errors: ParseResult['errors'] = [];
  const out: ParsedRow[] = [];
  const accounts = new Map<string, FileAccount>();
  if (iDate < 0) errors.push({ line: numero(profile.headerRow), message: 'Colonne de date introuvable.' });
  if (iAmount < 0 && iDebit < 0 && iCredit < 0) errors.push({ line: numero(profile.headerRow), message: 'Colonne de montant introuvable.' });
  if (errors.length) return { rows: [], errors, headers };

  for (let i = profile.headerRow + 1; i < rows.length; i++) {
    const r = rows[i]!;
    const cell = (idx: number) => (idx >= 0 ? (r[idx] ?? '').trim() : '');
    const valeur = (idx: number) => (idx >= 0 ? valeurs?.[i]?.[idx] : undefined);
    // Le jour d'une cellule de date d'un classeur, lui aussi, doit exister : un `.xlsx` peut écrire « 2026-02-30 » en ISO.
    const texteDate = (idx: number) => valeur(idx)?.date ?? cell(idx);
    const jour = (idx: number) => parseDateCell(texteDate(idx), profile.dateFormat);
    const date = jour(iDate);
    if (!date) {
      if (r.every((c) => !c.trim())) continue;
      errors.push({ line: numero(i), message: `Date illisible : « ${texteDate(iDate)} »` });
      continue;
    }
    const lu =
      iAmount >= 0 && (cell(iAmount) !== '' || valeur(iAmount)?.nombre !== undefined)
        ? montantColonne(cell(iAmount), valeur(iAmount)?.nombre)
        : montantDebitCredit(cell(iDebit), cell(iCredit), profile.debitPositive, {
            debit: valeur(iDebit)?.nombre,
            credit: valeur(iCredit)?.nombre,
          });
    if ('raison' in lu) {
      errors.push({ line: numero(i), message: lu.raison });
      continue;
    }
    const amount = lu.montant;
    const label = cell(iLabel) || cell(iFull);
    const tags = readTags(cell(iTags));
    const valueDate = iValue >= 0 ? jour(iValue) : undefined;
    const accountKey = iAccount >= 0 ? accountValue(cell(iAccount), cell(companions.bank)) : undefined;
    if (accountKey !== undefined) {
      const a: FileAccount = accounts.get(accountKey) ?? {
        value: accountKey,
        cell: cell(iAccount),
        ...(isAccountNumber(cell(iAccount)) ? { number: cell(iAccount) } : cell(iAccount) ? { name: cell(iAccount) } : {}),
        ...(accountKey && cell(companions.bank) ? { bank: cell(companions.bank) } : {}),
        operations: 0,
      };
      if (a.number !== undefined && a.name === undefined && cell(companions.name)) a.name = cell(companions.name);
      a.operations++;
      accounts.set(accountKey, a);
    }
    out.push({
      line: numero(i),
      date,
      ...(valueDate ? { valueDate } : {}),
      label,
      ...(iFull >= 0 && cell(iFull) && cell(iFull) !== label ? { fullLabel: cell(iFull) } : {}),
      amount,
      ...(accountKey !== undefined ? { accountKey } : {}),
      ...(cell(iCat) ? { suggestedCategory: cell(iCat) } : {}),
      ...(cell(iSub) ? { suggestedSubcategory: cell(iSub) } : {}),
      ...(tags.length ? { tags } : {}),
      ...(cell(iCheck) ? { checkNumber: cell(iCheck) } : {}),
      ...(iTirelire >= 0 ? { tirelire: cell(iTirelire) } : {}),
      ...(iTransfer >= 0 ? { transferAccount: cell(iTransfer) } : {}),
    });
  }
  return { rows: out, errors, headers, ...(iAccount >= 0 ? { accounts: [...accounts.values()] } : {}) };
}

// ---------------------------------------------------------------------------
// Préparation de l'import : clés, doublons
// ---------------------------------------------------------------------------

export interface ImportCandidate {
  row: ParsedRow;
  operation: Operation;
  /** Déjà en base avec la même clé : ignoré. */
  exact: boolean;
  /**
   * L'opération importée déjà là à laquelle la ligne ressemble (même compte, même montant, ±3 jours, libellé
   * proche ou reconnu), et que rien dans les relevés ne distingue d'elle (#622) : la même, peut-être, venue
   * d'une autre source (#577). Elle compte : ce n'est jamais une opération qu'une autre rapproche.
   */
  probable?: Operation;
  similarity?: number;
  /**
   * L'opération montrée est la seule dont le libellé est reconnu, et aucune autre ligne ne la reconnaît
   * (#577, point 4 a ; D12) : la case « même opération » est cochée d'avance.
   */
  recognized?: boolean;
}

export interface ImportPreparation {
  candidates: ImportCandidate[];
  /** Valeurs de colonne compte sans correspondance. */
  unmappedAccounts: string[];
  counts: { total: number; new: number; exact: number; probable: number; unmapped: number };
  /** Les comptes du fichier, ceux à créer et le compte principal (#1096). */
  accounts?: ImportAccounts;
  /** Les catégories que les lignes à importer nomment et que l'application n'a pas (#1097) ; absent, rien à créer. */
  categories?: FileCategories;
}

export function labelSimilarity(a: string, b: string): number {
  const ta = new Set(a.split(' ').filter((t) => t.length > 2));
  const tb = new Set(b.split(' ').filter((t) => t.length > 2));
  if (ta.size === 0 || tb.size === 0) return a === b ? 1 : 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return common / Math.min(ta.size, tb.size);
}

// Ce que les relevés disent pour distinguer deux achats du même montant (#622).

interface DateEcrite {
  jour: number;
  mois: number;
  annee?: number;
}

interface Marques {
  dates: DateEcrite[];
  cartes: string[];
}

const JOURS_PAR_MOIS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function marquesDunTexte(texte: string): Marques {
  const dates: DateEcrite[] = [];
  const cartes: string[] = [];
  const carte = (trouve: string) => {
    cartes.push(trouve.replace(/\D/g, ''));
    return ' ';
  };
  texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(DATE_DANS_LIBELLE, (trouve) => {
      const [j = '', m = '', a = ''] = trouve.split(/[\/.-]/);
      const jour = Number(j);
      const mois = Number(m);
      if (jour >= 1 && jour <= (JOURS_PAR_MOIS[mois - 1] ?? 0)) {
        const annee = a.length === 2 ? 2000 + Number(a) : a.length === 4 ? Number(a) : undefined;
        dates.push({ jour, mois, ...(annee !== undefined ? { annee } : {}) });
      }
      return ' ';
    })
    .replace(CARTE_DANS_LIBELLE, carte)
    .replace(NUMERO_CARTE_SEUL, carte);
  return { dates, cartes };
}

/** Chaque marque se lit dans le libellé ; s'il n'en porte pas, dans le libellé complet. */
function marques(libelle: string, complet: string | undefined): Marques {
  const court = marquesDunTexte(libelle);
  const long = marquesDunTexte(complet ?? '');
  return { dates: court.dates.length ? court.dates : long.dates, cartes: court.cartes.length ? court.cartes : long.cartes };
}

/** Chacun en porte et aucune ne leur est commune ; sans marque d'un côté, rien ne s'oppose. */
function opposees<T>(a: T[], b: T[], memes: (x: T, y: T) => boolean): boolean {
  return a.length > 0 && b.length > 0 && !a.some((x) => b.some((y) => memes(x, y)));
}

function seDistinguent(a: Marques, b: Marques): boolean {
  return (
    opposees(a.dates, b.dates, (x, y) => x.jour === y.jour && x.mois === y.mois && (x.annee === undefined || y.annee === undefined || x.annee === y.annee)) ||
    opposees(a.cartes, b.cartes, (x, y) => x.endsWith(y) || y.endsWith(x))
  );
}

/** Ce que la préparation lit d'un profil : où se trouve le compte de chaque ligne, et à quel compte il correspond. */
export type ImportAccountTarget = Pick<ImportProfile, 'accountMap' | 'accountId'> & { columns: Pick<ImportColumns, 'account'> };

/** L'écart en jours, entre leurs dates les plus proches, au-delà duquel deux opérations ne sont pas la même (#577). */
export const ECART_MEME_OPERATION = 3;

/** Les dates où une opération se cherche : la sienne, et celle de sa comptabilisation (#577). */
export const datesDe = (o: Operation): ISODate[] => [o.date, ...(o.postingDate ? [o.postingDate] : [])];

/** L'écart en jours entre les plus proches des dates connues de deux opérations : celle de l'opération, et sa comptabilisation (#577). */
function ecartDeDates(a: Operation, b: Operation): number {
  return Math.min(...datesDe(a).flatMap((x) => datesDe(b).map((y) => Math.abs(diffDays(x, y)))));
}

const marquesLues = new WeakMap<Operation, Marques>();
function marquesDe(o: Operation): Marques {
  let m = marquesLues.get(o);
  if (!m) marquesLues.set(o, (m = marques(o.label, o.details)));
  return m;
}

/** Leurs libellés portent deux dates, ou deux cartes, différentes : ce sont deux opérations (#622). */
const marksOpposed = (a: Operation, b: Operation): boolean => seDistinguent(marquesDe(a), marquesDe(b));

/** À quel point deux opérations importées se ressemblent, quand elles peuvent être le même mouvement. */
export interface Resemblance {
  /** Les libellés se reconnaissent (#577, point 3). */
  recognized: boolean;
  /** La ressemblance des libellés, de 0 à 1. */
  similarity: number;
  /** Ce qui classe les candidates : la ressemblance, et la même date. */
  score: number;
  /** L'écart en jours entre leurs dates les plus proches. */
  gap: number;
}

/**
 * La reconnaissance d'une même opération venue d'une autre source (#577, points 2 et 3), à l'import comme
 * après une synchronisation (#578) : même compte, même montant, dates à trois jours au plus, rien dans les
 * libellés qui les distingue, et une ressemblance qui se montre. Chacune se donne avec les copies qu'elle
 * rapproche, elle d'abord : une copie dit du mouvement ce que l'opération qui la rapproche n'en dit plus.
 */
export function resemblanceOf(as: Operation[], bs: Operation[]): Resemblance | undefined {
  const [a, b] = [as[0]!, bs[0]!];
  if (a.accountId !== b.accountId || a.amount !== b.amount) return undefined;
  const gap = ecartDeDates(a, b);
  if (gap > ECART_MEME_OPERATION) return undefined;
  if (as.some((x) => bs.some((y) => marksOpposed(x, y)))) return undefined;
  const recognized = labelsRecognized(a, b);
  const similarity = labelSimilarity(a.normalizedLabel, b.normalizedLabel);
  const memeDate = a.date === b.date;
  if (!recognized && similarity < 0.34 && !memeDate) return undefined;
  return { recognized, similarity, score: similarity + (memeDate ? 0.25 : 0), gap };
}

/**
 * La candidate qui se montre : la mieux reconnue ; à égalité, la plus proche en date, puis celle qu'aucune
 * autre ligne ne montre (`shown`) — autant de paiements identiques que de lignes en montrent chacun un —,
 * puis la plus petite par son identifiant, sur toutes les instances.
 */
export function bestCandidate<T extends { operation: Operation; resemblance: Resemblance }>(candidates: T[], shown: ReadonlySet<Id> = new Set()): T | undefined {
  const rang = (t: T) => (shown.has(t.operation.id) ? 1 : 0);
  let best: T | undefined;
  for (const c of candidates) {
    const mieux = !best || c.resemblance.score - best.resemblance.score || best.resemblance.gap - c.resemblance.gap || rang(best) - rang(c) || (c.operation.id < best.operation.id ? 1 : -1);
    if (mieux === true || mieux > 0) best = c;
  }
  return best;
}

/**
 * Les paires que l'on garde quand deux mouvements, chacun donné par ses lignes, sont dits différents (#578) :
 * leurs premières, et toutes celles de l'un et de l'autre qui se ressemblent, pour qu'aucune ne se propose si un
 * geste les sépare ensuite de leurs copies.
 */
export function distinctPairsBetween(as: Operation[], bs: Operation[]): DistinctPair[] {
  return as.flatMap((a, i) => bs.flatMap((b, j) => (a.id !== b.id && ((i === 0 && j === 0) || resemblanceOf([a], [b])) ? [distinctPair(a.id, b.id)] : [])));
}

export function prepareImport(ledger: Ledger, parsed: ParsedRow[], profile: ImportAccountTarget): ImportPreparation {
  const existing = alive(ledger.operations);
  const byKey = new Map(existing.map((o) => [o.id, o]));
  const byAccount = new Map<Id, Operation[]>();
  for (const o of existing) {
    const arr = byAccount.get(o.accountId);
    if (arr) arr.push(o);
    else byAccount.set(o.accountId, [o]);
  }
  const unmapped = new Set<string>();
  const rankCounter = new Map<string, number>();
  const candidates: ImportCandidate[] = [];
  const seenInFile = new Set<string>();

  for (const row of parsed) {
    let accountId: Id | undefined;
    if (row.accountKey !== undefined && profile.columns.account) {
      accountId = profile.accountMap[row.accountKey];
      if (!accountId) {
        unmapped.add(row.accountKey || NO_ACCOUNT);
        continue;
      }
    } else accountId = profile.accountId;
    if (!accountId) {
      unmapped.add(NO_ACCOUNT);
      continue;
    }
    const normalized = normalizeLabel(row.label);
    const rankKey = [accountId, row.date, row.amount, normalized].join('|');
    const rank = rankCounter.get(rankKey) ?? 0;
    rankCounter.set(rankKey, rank + 1);
    const id = operationKey(accountId, row.date, row.amount, normalized, rank);
    const operation: Operation = {
      id,
      accountId,
      origin: 'imported',
      date: row.date,
      ...(row.valueDate && row.valueDate !== row.date ? { postingDate: row.valueDate } : {}),
      label: row.label,
      ...(row.fullLabel ? { details: row.fullLabel } : {}),
      normalizedLabel: normalized,
      amount: row.amount,
      state: 'untreated',
      ...(row.suggestedCategory ? { suggestedCategory: row.suggestedCategory } : {}),
      ...(row.suggestedSubcategory ? { suggestedSubcategory: row.suggestedSubcategory } : {}),
      ...(row.tags ? { suggestedTags: row.tags } : {}),
      ...(row.checkNumber ? { checkNumber: row.checkNumber } : {}),
    };
    const exact = byKey.has(id) || seenInFile.has(id);
    seenInFile.add(id);
    candidates.push({ row, operation, exact });
  }

  // Les doublons probables se cherchent une fois toutes les lignes connues : une opération déjà là qui
  // a sa propre ligne dans le relevé, où qu'elle soit, n'est le doublon d'aucune autre (#622) — un
  // relevé n'écrit pas deux fois le même paiement.
  const copies = copiesByOperation(ledger);
  const rapprochees = resumedOperationIds(ledger.operations);
  const distinctes = new Set(alive(ledger.distinctPairs ?? []).map((p) => p.id));
  const reconnuesPar = new Map<Id, number>();
  const vues: Array<{ c: ImportCandidate; trouvees: Array<{ operation: Operation; resemblance: Resemblance }> }> = [];
  for (const c of candidates) {
    if (c.exact) continue;
    const trouvees: Array<{ operation: Operation; resemblance: Resemblance }> = [];
    for (const o of byAccount.get(c.operation.accountId) ?? []) {
      if (o.amount !== c.row.amount || o.origin !== 'imported' || rapprochees.has(o.id)) continue;
      const lignes = [o, ...(copies.get(o.id) ?? [])];
      if (lignes.some((x) => seenInFile.has(x.id) || distinctes.has(distinctPair(x.id, c.operation.id).id))) continue;
      const resemblance = resemblanceOf(lignes, [c.operation]);
      if (!resemblance) continue;
      trouvees.push({ operation: o, resemblance });
      if (resemblance.recognized) reconnuesPar.set(o.id, (reconnuesPar.get(o.id) ?? 0) + 1);
    }
    if (trouvees.length) vues.push({ c, trouvees });
  }
  const montrees = new Set<Id>();
  for (const { c, trouvees } of vues) {
    const reconnues = trouvees.filter((t) => t.resemblance.recognized);
    const seule = reconnues.length === 1 && reconnuesPar.get(reconnues[0]!.operation.id) === 1 ? reconnues[0]! : undefined;
    const montree = seule ?? bestCandidate(trouvees, montrees)!;
    montrees.add(montree.operation.id);
    Object.assign(c, { probable: montree.operation, similarity: montree.resemblance.similarity, ...(seule ? { recognized: true } : {}) });
  }
  const counts = {
    total: parsed.length,
    new: candidates.filter((c) => !c.exact && !c.probable).length,
    exact: candidates.filter((c) => c.exact).length,
    probable: candidates.filter((c) => !c.exact && c.probable).length,
    unmapped: parsed.length - candidates.length,
  };
  return { candidates, unmappedAccounts: [...unmapped], counts };
}

/** Profil pour l'export multi-comptes des banques françaises (deux dates, deux libellés, catégories, colonne Pointée). */
export function bankMultiAccountProfile(id: Id, name = 'Export banque (multi-comptes)'): ImportProfile {
  return {
    id,
    name,
    source: 'bank',
    encoding: 'auto',
    delimiter: 'auto',
    headerRow: 0,
    columns: {
      date: 'Date transaction',
      valueDate: 'Date comptabilisation',
      account: 'Num Compte',
      label: 'Libellé opération',
      fullLabel: 'Libellé complet',
      category: 'Catégorie',
      subCategory: 'Sous-Catégorie',
      amount: 'Montant',
    },
    dateFormat: 'DMY',
    accountMap: {},
  };
}
