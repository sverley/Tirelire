/**
 * Ce que l'écran Import calculait lui-même, et que la ligne de commande fait aussi (#528, D89,
 * principe 13) : la lecture du relevé (texte délimité, Excel, OFX) et ses refus, le profil pris, les
 * comptes proposés et la mémorisation de leur numéro (D18), le refus sans compte cible, les doublons
 * importés d'office, puis l'enchaînement de l'import et sa période (D12, D33). L'écran n'en garde que
 * ce qui est afficher ou saisir.
 */
import {
  CREATE_ACCOUNT,
  createdAccountId,
  inSeveralBanks,
  MAIN_ACCOUNT_MISSING,
  numberToRemember,
  ofxFileAccounts,
  proposedAccount,
  readImportAccounts,
  type ImportAccounts,
  type MainAccountQuestion,
} from './comptes-du-fichier.js';
import { fileCategories, hasUnvalidatedCategory } from './categories-du-fichier.js';
import { classerDapresFichier, fichierClasse, seulDeCeNom, type BilanClassement, type LigneClassante } from './classement-fichier.js';
import { chargerTables } from '#tables-classeur';
import { decodeBytes, lireCsv, type LignesLues } from './csv.js';
import { addDays, formatDate, todayISO } from './dates.js';
import { lignesDePage } from './page-html.js';
import {
  matchAccountByNumber,
  newProfileFromRows,
  normalizeAccountNumber,
  parseRows,
  prepareImport,
  type FileAccount,
  type ImportCandidate,
  type ImportProfile,
  type ImportPreparation,
  withLaterColumns,
  type ParseResult,
  type ValeursClasseur,
} from './importer.js';
import { resumeCopy } from './copies.js';
import { applyPatchToLedger, emptyPatch, proposeInternalTransfers, runPipeline, type Patch, type PipelineReport } from './matching.js';
import { alive, distinctPair, isLocked, sourceCategoryText, type Account, type Category, type DistinctPair, type ISODate, type Id, type Ledger, type Operation } from './model.js';
import { pairsAnsweredByImport } from './paires.js';
import { lireOctetsOfx, prepareOfxImport, type OfxLecture } from './ofx.js';
import { liveSubOperations } from './suboperations.js';
import { transferDoubts } from './retours-virement.js';
import type { LedgerStore } from './store.js';

// ── La lecture ────────────────────────────────────────────────────────────────────────────────

/** Le refus d'un fichier vide ou illisible, tel que l'écran le dit. */
export const RELEVE_ILLISIBLE = 'Fichier vide ou illisible.';
/** Le refus d'un fichier qui ne se lit comme du texte dans aucun encodage reconnu (octets nuls restants). */
export const RELEVE_ENCODAGE_INCONNU = 'Ce fichier ne se lit pas comme un texte : son encodage n’est pas reconnu.';
/** Le refus d'un OFX qui ne porte aucun relevé de compte lisible, tel que l'écran le dit. */
export const OFX_SANS_RELEVE = 'Ce fichier est un OFX sans relevé de compte lisible : aucune opération n’est importée.';
/** Le refus d'un import sans compte cible ni colonne compte, tel que l'écran le dit. */
export const COMPTE_CIBLE_MANQUANT = 'Choisissez le compte cible.';

/** Un relevé refusé à la lecture : son message est celui de l'écran. */
export class ReleveRefuse extends Error {}

/**
 * Un relevé lu : un OFX, lu tel quel, sans profil ; ou les cellules d'un texte délimité ou de la
 * première feuille d'un Excel, que lit un profil. « lignes » : le numéro de chaque ligne de « rows » dans
 * le fichier, ou la rangée du tableur (#664).
 */
export type Releve =
  | { format: 'ofx'; lecture: OfxLecture; parsed: ParseResult }
  | { format: 'delimited' | 'excel'; rows: string[][]; lignes: number[]; valeurs?: ValeursClasseur };

/** Un Excel se reconnaît à son extension ; son contenu dit s'il est un classeur (`estClasseur`). */
export function estExcel(nomFichier: string): boolean {
  return /\.xlsx?$/i.test(nomFichier);
}

/**
 * Les octets sont-ils ceux d'un classeur, dont les cellules ont une valeur : archive (`.xlsx`), fichier
 * Excel binaire (`.xls`) ou feuille XML d'Excel 2003 ? Sinon, c'est du texte nommé `.xls` ou `.xlsx`
 * (valeurs séparées, page HTML), que la bibliothèque interpréterait à l'américaine : elle ne le lit
 * pas (#686).
 */
function estClasseur(octets: Uint8Array): boolean {
  const debute = (...signature: number[]) => signature.every((o, i) => octets[i] === o);
  if (debute(0x50, 0x4b, 0x03, 0x04) || debute(0xd0, 0xcf, 0x11, 0xe0)) return true;
  // Un fichier BIFF sans enveloppe (avant Excel 5) commence par son enregistrement « BOF ».
  if (octets[0] === 0x09 && [0x00, 0x02, 0x04, 0x08].includes(octets[1]!)) return true;
  // Un commentaire ne contient pas « --> » : le préambule ne se découpe que d'une façon, et se lit en
  // un temps proportionnel à sa longueur.
  return /^\s*(?:(?:<\?[^>]*>|<!--(?:(?!-->)[\s\S])*-->|<!DOCTYPE[^>]*>)\s*)*<(\w+:)?Workbook\b/.test(
    decodeBytes(octets.subarray(0, 4096)),
  );
}

/** Ce que la lecture d'un classeur garde de ses fichiers (un `.xlsx` est une archive). */
interface ClasseurLu {
  files?: Record<string, { content?: ArrayLike<number> } | undefined>;
  Directory?: { workbooks?: string[] };
  Workbook?: { Sheets?: Array<{ id?: string }> };
}

/**
 * Les cellules de date que la première feuille d'un `.xlsx` écrit en ISO 8601 (type `d`), par adresse :
 * le jour écrit, ou rien pour une heure seule (#598). La bibliothèque les convertit selon le fuseau de
 * l'appareil ; le jour se lit donc du texte de la feuille.
 */
function joursIso(
  wb: ClasseurLu,
  utils: { decode_cell(a: string): { r: number; c: number }; encode_cell(c: { r: number; c: number }): string },
): Map<string, ISODate | undefined> {
  const jours = new Map<string, ISODate | undefined>();
  const texte = (chemin: string) => {
    const contenu = wb.files?.[chemin]?.content;
    return contenu ? new TextDecoder().decode(Uint8Array.from(contenu)) : '';
  };
  const attribut = (balise: string, nom: string) => new RegExp(`\\s${nom}\\s*=\\s*["']([^"']*)["']`).exec(balise)?.[1];
  const classeur = wb.Directory?.workbooks?.[0]?.replace(/^\//, '');
  const id = wb.Workbook?.Sheets?.[0]?.id;
  if (!classeur || !id) return jours;
  const dossier = classeur.slice(0, classeur.lastIndexOf('/') + 1);
  const liens = texte(`${dossier}_rels/${classeur.slice(dossier.length)}.rels`);
  const lien = liens.match(/<(?:\w+:)?Relationship\b[^>]*>/g)?.find((l) => attribut(l, 'Id') === id);
  const cible = lien && attribut(lien, 'Target');
  if (!cible) return jours;
  const feuille = texte(cible.startsWith('/') ? cible.slice(1) : dossier + cible);
  // Lignes et cellules dans l'ordre : l'adresse « r » est facultative, la cellule suit alors la précédente.
  let ligne = -1;
  let colonne = -1;
  for (const balise of feuille.matchAll(/<(?:\w+:)?(row|c)\b([^>]*)>/g)) {
    const [entiere, nom, attributs = ''] = balise;
    const r = attribut(attributs, 'r');
    if (nom === 'row') {
      ligne = r ? Number(r) - 1 : ligne + 1;
      colonne = -1;
      continue;
    }
    const cellule = r ? utils.decode_cell(r) : { r: ligne, c: colonne + 1 };
    colonne = cellule.c;
    if (attribut(attributs, 't') !== 'd') continue;
    // La valeur de la cellule, si sa balise n'est pas vide ; une année d'avant 1900 est celle d'une heure seule.
    const suite = attributs.endsWith('/') ? '' : feuille.slice(balise.index + entiere.length).split(/<\/(?:\w+:)?c>/, 1)[0]!;
    const jour = /<(?:\w+:)?v>\s*((?:19|[2-9]\d)\d\d-\d\d-\d\d)/.exec(suite)?.[1];
    jours.set(utils.encode_cell(cellule), jour);
  }
  return jours;
}

/**
 * Les cellules de la première feuille d'un classeur Excel : « rows », leur texte tel qu'il s'affiche ;
 * « valeurs », pour les cellules de nombre, le jour exact d'une cellule de type date (un nombre auquel
 * le classeur donne un format de date), sinon le nombre (#598). Une heure seule n'est pas un jour.
 * « lignes » : la rangée du tableur de chaque ligne, les rangées vides d'avant la première cellule
 * remplie comprises (#664).
 */
export async function lireExcel(octets: Uint8Array): Promise<LignesLues & { valeurs: ValeursClasseur }> {
  const XLSX = await import('@e965/xlsx');
  await chargerTables(XLSX);
  const wb = XLSX.read(octets, { type: 'array', cellDates: false, cellNF: true, bookFiles: true });
  const ws = wb.Sheets[wb.SheetNames[0]!]!;
  const rows = (XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }) as unknown[][]).map((r) => r.map((c) => String(c ?? '')));
  const debut = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s : { r: 0, c: 0 };
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  const iso = joursIso(wb as unknown as ClasseurLu, XLSX.utils);
  const valeurs: ValeursClasseur = rows.map((ligne, i) =>
    ligne.map((_, j) => {
      const adresse = XLSX.utils.encode_cell({ r: debut.r + i, c: debut.c + j });
      if (iso.has(adresse)) {
        const jour = iso.get(adresse);
        return jour ? { date: jour } : undefined;
      }
      const cellule = ws[adresse] as { t?: string; v?: unknown; z?: unknown } | undefined;
      if (cellule?.t !== 'n' || typeof cellule.v !== 'number') return undefined;
      if (typeof cellule.z !== 'string' || !XLSX.SSF.is_date(cellule.z)) return { nombre: cellule.v };
      // La partie entière est le jour. La marge (moins de 0,1 ms) n'absorbe que le bruit des flottants :
      // 23:59:59,999 reste du jour. Le nombre reste lu, pour une colonne de montant.
      const serie = Math.floor(cellule.v + 1e-9);
      if (serie < 1) return { nombre: cellule.v };
      const { y, m, d } = XLSX.SSF.parse_date_code(serie, { date1904 });
      return { date: formatDate({ y, m, d }), nombre: cellule.v };
    }),
  );
  return { rows, lignes: rows.map((_, i) => debut.r + i + 1), valeurs };
}

/**
 * Les cellules d'un texte : celles du premier tableau d'une page HTML, telles que la page les affiche ;
 * sinon celles d'un texte délimité, au séparateur reconnu seul. L'encodage est reconnu seul, quel que
 * soit celui que la page déclare.
 */
function lireTexte(octets: Uint8Array, nommeExcel: boolean): LignesLues {
  const texte = decodeBytes(octets);
  if (texte.includes('\u0000')) throw new ReleveRefuse(RELEVE_ENCODAGE_INCONNU);
  const page = nommeExcel && /^\s*</.test(texte) && /<(table|html|!doctype\s+html)\b/i.test(texte);
  return page ? lignesDePage(texte) : lireCsv(texte);
}

/**
 * Lit un relevé comme l'écran Import : un OFX reconnu à son contenu, quelle que soit l'extension ; un
 * classeur Excel, sous l'extension `.xlsx` ou `.xls`, sa première feuille ; sinon du texte (`lireTexte`) :
 * délimité, ou, sous l'une de ces extensions, une page HTML (#686). Refuse (`ReleveRefuse`), avec le message de l'écran, un
 * OFX sans relevé de compte lisible et un fichier vide ou illisible.
 */
export async function lireReleve(octets: Uint8Array, nomFichier: string): Promise<Releve> {
  const lecture = lireOctetsOfx(octets);
  if (lecture) {
    if (lecture.comptes.length === 0) throw new ReleveRefuse(OFX_SANS_RELEVE);
    return { format: 'ofx', lecture, parsed: { rows: lecture.rows, errors: lecture.errors, headers: [] } };
  }
  const nommeExcel = estExcel(nomFichier);
  const excel = nommeExcel && estClasseur(octets);
  let rows: string[][];
  let lignes: number[];
  let valeurs: ValeursClasseur | undefined;
  if (excel) ({ rows, lignes, valeurs } = await lireExcel(octets));
  else ({ rows, lignes } = lireTexte(octets, nommeExcel));
  if (rows.length < 2) throw new ReleveRefuse(RELEVE_ILLISIBLE);
  return { format: excel ? 'excel' : 'delimited', rows, lignes, ...(valeurs ? { valeurs } : {}) };
}

// ── Le profil ─────────────────────────────────────────────────────────────────────────────────

/** Les en-têtes que le profil lit : les cellules de sa ligne d'en-tête. */
export function enTetes(rows: string[][], profile: Pick<ImportProfile, 'headerRow'>): string[] {
  return (rows[profile.headerRow] ?? []).map((h) => h.trim());
}

/**
 * Ce que l'écran dit avoir lu d'un CSV ou d'un Excel (#838, point 2) : les lignes d'opérations, sous la
 * ligne d'en-tête — ni elle, ni ce qui la précède, ni les lignes vides ; une ligne illisible compte.
 */
export function lignesDOperations(rows: string[][], profile: Pick<ImportProfile, 'headerRow'>): number {
  return rows.slice(profile.headerRow + 1).filter((r) => r.some((c) => c.trim() !== '')).length;
}

/** Le nom d'un profil nouveau : le nom du fichier sans son extension. */
export function nomDeProfil(nomFichier: string): string {
  return nomFichier.replace(/\.[^.]+$/, '');
}

/**
 * Le profil que l'écran prend pour un texte délimité ou un Excel : l'enregistré dont les colonnes de
 * date et de libellé sont dans l'en-tête du fichier, sinon un profil nouveau, deviné, d'identifiant
 * `id`, nommé du nom du fichier sans son extension.
 */
export function profilDuReleve(
  ledger: Ledger,
  rows: string[][],
  nomFichier: string,
  id: Id,
  valeurs?: ValeursClasseur,
): { profile: ImportProfile; isNew: boolean } {
  const devine = newProfileFromRows(id, nomDeProfil(nomFichier), rows, valeurs);
  const hdrs = enTetes(rows, devine);
  const known = alive(ledger.importProfiles).find((p) => [p.columns.date, p.columns.label].every((c) => hdrs.includes(c)));
  // Une copie, que l'écran corrige sans toucher à l'enregistré ; le profil est fait de données JSON.
  if (known) {
    const profile = JSON.parse(JSON.stringify(known)) as ImportProfile;
    // Ses colonnes ne sont pas à sa ligne d'en-tête, mais à celle du fichier : elle a bougé — un texte
    // nommé .xls ne compte plus les lignes vides du préambule (#686).
    const chezLui = enTetes(rows, profile);
    if (![profile.columns.date, profile.columns.label].every((c) => chezLui.includes(c))) profile.headerRow = devine.headerRow;
    return { profile, isNew: false };
  }
  return { profile: devine, isNew: true };
}

// ── Les comptes ───────────────────────────────────────────────────────────────────────────────

/** Les valeurs de la colonne compte, chacune une fois, dans l'ordre du fichier. */
export function valeursCompte(parsed: ParseResult): string[] {
  return [...new Set(parsed.rows.map((r) => r.accountKey).filter((k): k is string => k !== undefined))];
}

/** Le fichier a-t-il la colonne compte du profil ? Sinon, tout va au compte cible. */
export function accountColumnRead(parsed: ParseResult, profile: Pick<ImportProfile, 'columns'>): boolean {
  return !!profile.columns.account && (parsed.headers.includes(profile.columns.account) || parsed.rows.some((r) => r.accountKey !== undefined));
}

/**
 * Relit les lignes sous le profil, avec les colonnes qu'il ne connaissait pas encore (`withLaterColumns`, #1098), et propose un choix à chaque valeur de la colonne compte qui n'en a pas
 * encore (#1096) : le compte que le profil lui donne, celui qui porte déjà ce numéro (D18), à défaut le seul qui
 * porte ce nom, sinon « Créer ce compte » (`proposedAccount`) ; la mémorisation de la valeur comme numéro est cochée
 * d'office, sauf pour un compte reconnu par son nom. Un profil d'avant désigne un compte par son nom seul : il vaut
 * tant que ce nom ne désigne qu'une banque dans le fichier, et se garde désormais avec elle. Sans colonne compte, le
 * seul compte de l'application est le compte cible. Rend le profil et les cases, complétés, sans toucher à ceux qu'on
 * lui donne.
 */
export function relireReleve(
  ledger: Ledger,
  rows: string[][],
  given: ImportProfile,
  remember: Record<string, boolean> = {},
  valeurs?: ValeursClasseur,
  lignes?: number[],
): { parsed: ParseResult; profile: ImportProfile; remember: Record<string, boolean> } {
  const profile = { ...given, columns: withLaterColumns(given.columns, enTetes(rows, given)) };
  const parsed = parseRows(rows, profile, valeurs, lignes);
  const accountMap = { ...profile.accountMap };
  const r = { ...remember };
  const accounts = alive(ledger.accounts);
  const vit = (id: string | undefined) => id !== undefined && accounts.some((a) => a.id === id);
  const files = parsed.accounts ?? [];
  const garde = (k: string) => accountMap[k] === '' || accountMap[k] === CREATE_ACCOUNT || vit(accountMap[k]);
  for (const f of files) {
    if (Object.hasOwn(accountMap, f.value) && garde(f.value)) continue;
    const ancien = f.value !== f.cell && (accountMap[f.cell] === '' || vit(accountMap[f.cell])) && !inSeveralBanks(files, f) ? accountMap[f.cell] : undefined;
    if (ancien !== undefined && !files.some((x) => x.value === f.cell)) delete accountMap[f.cell];
    accountMap[f.value] = ancien ?? proposedAccount(ledger, files, f);
    r[f.value] = rememberByDefault(ledger, accountMap[f.value]!, f);
  }
  const complet = { ...profile, accountMap };
  if (!accountColumnRead(parsed, complet) && !vit(complet.accountId)) {
    delete complet.accountId;
    if (accounts.length === 1) complet.accountId = accounts[0]!.id;
  }
  return { parsed, profile: complet, remember: r };
}

/**
 * Les comptes d'un OFX : à chaque compte en euros, celui de l'application qui porte déjà ce numéro,
 * sinon « Créer ce compte », sauf pour une carte ou un relevé sans numéro (#1096) ; la mémorisation cochée d'office. Un compte d'une autre devise ne se
 * rattache à aucun compte.
 */
export function comptesOfx(ledger: Ledger, lecture: OfxLecture): { comptes: Record<string, string>; remember: Record<string, boolean> } {
  const files = ofxFileAccounts(lecture);
  const comptes: Record<string, string> = {};
  const remember: Record<string, boolean> = {};
  for (const f of files) {
    comptes[f.value] = proposedAccount(ledger, files, f);
    remember[f.value] = true;
  }
  return { comptes, remember };
}

/** Le compte choisi pour cette valeur n'a pas exactement ce numéro : la case « Mémoriser » s'offre (D18). */
export function numeroAMemoriser(ledger: Ledger, accountId: string, key: string): boolean {
  const acc = alive(ledger.accounts).find((a) => a.id === accountId);
  if (!acc || !key.trim()) return false;
  if (!acc.accountNumber) return true;
  return normalizeAccountNumber(acc.accountNumber) !== normalizeAccountNumber(key);
}

/** La case « Mémoriser » est cochée d'office, sauf pour le compte que la valeur ne désigne que par son nom (#837). */
export function memoriserDOffice(ledger: Ledger, accountId: string, key: string): boolean {
  const accounts = alive(ledger.accounts);
  return !!matchAccountByNumber(accounts, key) || !accountId || seulDeCeNom(accounts, key)?.id !== accountId;
}

/**
 * La case « Mémoriser » d'un compte du fichier, d'office (#1096) : jamais pour un nom que le fichier donne avec sa banque,
 * ni pour un nom et le compte qu'il a créé, même renommé depuis.
 */
export function rememberByDefault(ledger: Ledger, choice: string, f: FileAccount): boolean {
  const number = numberToRemember(f);
  if (f.number === undefined && choice === createdAccountId(f)) return false;
  return number !== '' && memoriserDOffice(ledger, choice, number);
}

/** La correspondance sans les valeurs ignorées (« — ignorer »). */
export function correspondanceRetenue(comptes: Record<string, string>): Record<string, Id> {
  const cleaned: Record<string, Id> = {};
  for (const [k, v] of Object.entries(comptes)) if (v) cleaned[k] = v;
  return cleaned;
}

// ── Les doublons ──────────────────────────────────────────────────────────────────────────────

/** Ce que l'écran a lu, prêt à vérifier les doublons. */
/** `main` : la valeur du fichier qui est le compte principal, "" pour aucune (#1096). */
export type ReleveLu = ({ ofx: OfxLecture; comptes: Record<string, string> } | { parsed: ParseResult; profile: ImportProfile }) & { main?: string | undefined };

/** Ce que deviennent les comptes du relevé sous les choix de l'écran : ceux à créer, et la question du compte principal (#1096). */
export function statementAccounts(ledger: Ledger, lu: ReleveLu): ImportAccounts {
  return 'ofx' in lu
    ? readImportAccounts(ledger, ofxFileAccounts(lu.ofx), lu.comptes, lu.main)
    : readImportAccounts(ledger, accountColumnRead(lu.parsed, lu.profile) ? (lu.parsed.accounts ?? []) : [], lu.profile.accountMap, lu.main);
}

/**
 * « Vérifier les doublons » : les opérations préparées (D09), et, pour chaque doublon probable, si sa case
 * « même opération » est cochée d'avance (#577, point 4 a) : quand elle ne reconnaît qu'une opération déjà
 * là, que rien d'autre ne reconnaît dans le relevé. Sans compte cible ni colonne compte, ou sans réponse à la question du
 * compte principal, rendue alors : le refus de l'écran.
 */
export function preparerReleve(ledger: Ledger, lu: ReleveLu): { ok: true; prep: ImportPreparation; decisions: Record<number, boolean> } | { ok: false; message: string; question?: MainAccountQuestion } {
  const accounts = statementAccounts(ledger, lu);
  if (accounts.question && accounts.question.answer === undefined) return { ok: false, message: MAIN_ACCOUNT_MISSING, question: accounts.question };
  let prep: ImportPreparation;
  if ('ofx' in lu) prep = prepareOfxImport(ledger, lu.ofx, accounts.targets);
  else {
    const p = { ...lu.profile, accountMap: correspondanceRetenue({ ...lu.profile.accountMap, ...accounts.targets }) };
    if (!accountColumnRead(lu.parsed, p) && !p.accountId) return { ok: false, message: COMPTE_CIBLE_MANQUANT };
    prep = prepareImport(ledger, lu.parsed.rows, p);
  }
  prep.accounts = accounts;
  const categories = fileCategories(ledger, 'ofx' in lu ? lu.ofx.rows : lu.parsed.rows, prep.candidates.filter(aImporter).map((c) => c.row));
  if (categories) prep.categories = categories;
  const decisions: Record<number, boolean> = {};
  for (const c of prep.candidates) if (c.probable) decisions[c.row.line] = !!c.recognized;
  return { ok: true, prep, decisions };
}

/**
 * Cocher ou décocher « même opération » sur la ligne `line` : deux lignes ne rapprochent jamais la même
 * opération, cocher l'une décoche celle qui montre la même (#577, point 4 b). Rend les cases d'après.
 */
export function choisirMemeOperation(prep: ImportPreparation, decisions: Record<number, boolean>, line: number, same: boolean): Record<number, boolean> {
  const next = { ...decisions, [line]: same };
  const montree = prep.candidates.find((c) => c.row.line === line)?.probable;
  if (same && montree) for (const c of prep.candidates) if (c.row.line !== line && c.probable?.id === montree.id) next[c.row.line] = false;
  return next;
}

/** Une opération déjà connue ne s'importe pas ; toute autre s'importe, doublon probable compris (#577). */
export function aImporter(c: ImportCandidate): boolean {
  return !c.exact;
}

/** Pour chaque ligne cochée, l'opération déjà là qu'elle rapproche : une opération ne l'est que par une ligne, la première. */
function rapprochements(prep: ImportPreparation, decisions: Record<number, boolean>): Map<ImportCandidate, Operation> {
  const out = new Map<ImportCandidate, Operation>();
  const prises = new Set<Id>();
  for (const c of prep.candidates) {
    if (c.exact || !c.probable || decisions[c.row.line] !== true || prises.has(c.probable.id)) continue;
    prises.add(c.probable.id);
    out.set(c, c.probable);
  }
  return out;
}

/** Un doublon probable, tel que l'écran le montre. */
export interface DoublonProbable {
  candidate: ImportCandidate;
  /** L'opération déjà là à laquelle il ressemble. */
  resembles: Operation;
  /** La ressemblance des libellés, en pour cent entiers. */
  similarityPct: number;
  /** « Même opération » : il s'importera et la rapprochera ; sinon, il s'importera à part. */
  same: boolean;
}

/** L'aperçu avant « Importer n opérations » : les opérations qui s'importeront, chaque doublon probable, et le nombre de lignes qui rapprochent une opération déjà là. */
export function apercuImport(prep: ImportPreparation, decisions: Record<number, boolean>): { operations: Operation[]; probables: DoublonProbable[]; resumed: number } {
  const memes = rapprochements(prep, decisions);
  return {
    operations: prep.candidates.filter(aImporter).map((c) => c.operation),
    probables: prep.candidates
      .filter((c) => !c.exact && c.probable)
      .map((c) => ({ candidate: c, resembles: c.probable!, similarityPct: Math.round((c.similarity ?? 0) * 100), same: memes.has(c) })),
    resumed: memes.size,
  };
}

/** L'import écrit-il quelque chose : une opération, ou un compte à créer, à faire revivre, à désigner principal ou dont renseigner la banque, même sans opération nouvelle (#1096, #1098) ? */
export function importHasEffect(prep: ImportPreparation, operations: Operation[]): boolean {
  return operations.length > 0 || !!prep.accounts?.created.length || !!prep.accounts?.main || !!prep.accounts?.banked?.length;
}

// ── L'import ──────────────────────────────────────────────────────────────────────────────────

/** Ce que « Importer n opérations » écrit, avant l'enchaînement automatique. */
export interface EcritureImport {
  /** Le profil d'un texte délimité ou d'un Excel, avec sa correspondance, les comptes que l'utilisateur ignore compris (#1098) ; aucun pour un OFX. */
  importProfile?: ImportProfile;
  /** Les comptes que l'import crée, le compte principal qu'il renseigne (#1096), ceux qui prennent la banque du fichier (#1098), et ceux dont le numéro se mémorise (D18). */
  accounts: Account[];
  /** Parmi eux, ceux qu'il crée, et le compte principal désigné. */
  createdAccounts?: Account[];
  mainAccount?: Account;
  /** Les catégories que l'import crée (#1097) ; absent, la case est décochée ou rien n'est à créer. */
  createdCategories?: Category[];
  operations: Operation[];
  /** Les lignes « même opération » : chaque opération importée, et l'opération déjà là qu'elle rapproche (#577). */
  resumptions: Array<{ operationId: Id; resumedOperationId: Id }>;
  /** Les lignes décochées : chacune et l'opération déjà là qu'elle montrait sont dites distinctes (#578). */
  distinctPairs?: DistinctPair[];
  /** Les opérations de toutes les lignes du relevé, déjà connues comprises : deux d'entre elles sont deux opérations différentes (#578). */
  statementIds?: Id[];
  /** Les doublons probables s'importent sans réponse (#1011) : leurs paires se proposent ensuite, comme après une synchronisation (D88). */
  openDoubts?: true;
  /** La période de l'enchaînement : du jour de la première opération importée au lendemain de la dernière ; aujourd'hui et demain quand aucune ne s'importe. */
  from: ISODate;
  to: ISODate;
  /** « Classer d'après le fichier » (#487) : ce que le relevé dit de chaque opération importée ; absent, la case est décochée. */
  classement?: LigneClassante[];
}

/**
 * Les comptes du fichier que l'utilisateur ignore (#1098, D18) : mis sur « — ignorer » alors que l'application proposait
 * autre chose, ou déjà gardés ainsi par le profil. Ce qu'elle propose elle-même d'ignorer n'est pas une réponse.
 */
function ignoredAnswers(ledger: Ledger, profileId: Id, comptes: Record<string, string>, files: FileAccount[]): Record<string, ''> {
  const before = alive(ledger.importProfiles).find((p) => p.id === profileId)?.accountMap ?? {};
  const kept = (value: string) => {
    const f = files.find((x) => x.value === value);
    return before[value] === '' || (!!f && (before[f.cell] === '' || proposedAccount(ledger, files, f) !== ''));
  };
  return Object.fromEntries(Object.entries(comptes).flatMap(([value, choice]) => (choice === '' && kept(value) ? [[value, ''] as const] : [])));
}

/**
 * Compose ce qu'écrit « Importer n opérations » : le profil d'un texte délimité ou d'un Excel avec sa
 * correspondance, aucun pour un OFX ; les numéros mémorisés sur leurs comptes, là où la case est
 * cochée et le compte n'a pas exactement ce numéro ; les opérations ; la période de l'enchaînement.
 * `classer` : la case « Classer d'après le fichier », sans effet quand le profil ne désigne aucune
 * colonne de classement (`fichierClasse`), ni pour un OFX. `createCategories` : la case « Créer les catégories du
 * fichier » (#1097), d'office quand elle est absente. `openDoubts` : aucun doublon probable ne reçoit de réponse,
 * quoi que disent les cases (#1011) ; que deux lignes du relevé sont deux opérations reste écrit.
 */
export function ecritureImport(
  ledger: Ledger,
  d: { prep: ImportPreparation; decisions: Record<number, boolean>; profile?: ImportProfile; comptes: Record<string, string>; remember: Record<string, boolean>; classer?: boolean; createCategories?: boolean; openDoubts?: boolean },
): EcritureImport {
  const decisions = d.openDoubts ? {} : d.decisions;
  const operations = apercuImport(d.prep, decisions).operations;
  const memes = rapprochements(d.prep, decisions);
  const resumptions = [...memes].map(([c, o]) => ({ operationId: c.operation.id, resumedOperationId: o.id }));
  const distinctPairs = d.openDoubts ? [] : d.prep.candidates.flatMap((c) => (!c.exact && c.probable && !memes.has(c) ? [distinctPair(c.operation.id, c.probable.id)] : []));
  const statementIds = [...new Set(d.prep.candidates.map((c) => c.operation.id))];
  const lus = d.prep.accounts;
  const cleaned = correspondanceRetenue(Object.fromEntries(Object.entries(d.comptes).map(([k, v]) => [k, v === CREATE_ACCOUNT ? (lus?.targets[k] ?? '') : v])));
  const accounts: Account[] = [...(lus?.created ?? []), ...(lus?.main ? [lus.main] : []), ...(lus?.banked ?? [])];
  const vivants = alive(ledger.accounts);
  for (const [k, accId] of Object.entries(cleaned)) {
    const f = lus?.files.find((x) => x.value === k);
    const numero = (f ? numberToRemember(f) : k).trim();
    if (d.comptes[k] === CREATE_ACCOUNT || !d.remember[k] || !numeroAMemoriser(ledger, accId, numero)) continue;
    const acc = accounts.find((a) => a.id === accId) ?? vivants.find((a) => a.id === accId);
    if (!acc) continue;
    const i = accounts.indexOf(acc);
    const memorise = { ...acc, accountNumber: numero };
    if (i >= 0) accounts[i] = memorise;
    else accounts.push(memorise);
  }
  const dates = operations.map((o) => o.date).sort();
  const from = dates[0] ?? todayISO();
  const to = addDays(dates[dates.length - 1] ?? todayISO(), 1);
  const classement = d.classer && fichierClasse(d.profile) ? d.prep.candidates.filter(aImporter).map((c) => ({ operationId: c.operation.id, row: c.row })) : undefined;
  const categories = d.prep.categories && (d.createCategories ?? d.prep.categories.byDefault) ? d.prep.categories.created : undefined;
  return { ...(categories ? { createdCategories: categories } : {}), ...(d.profile ? { importProfile: { ...d.profile, accountMap: { ...cleaned, ...ignoredAnswers(ledger, d.profile.id, d.comptes, lus?.files ?? []) } } } : {}), accounts, ...(lus?.created.length ? { createdAccounts: lus.created } : {}), ...(lus?.main ? { mainAccount: lus.main } : {}), operations, resumptions, distinctPairs, statementIds, ...(d.openDoubts ? { openDoubts: true as const } : {}), from, to, ...(classement ? { classement } : {}) };
}

/** Le bilan de « Import terminé ». */
export type BilanImport = PipelineReport & {
  inserted: number;
  /** Celles qui rapprochent une opération déjà là, venue d'une autre source (#577). */
  resumed: number;
  /** Les comptes créés (#1096) ; absent, l'import n'en a créé aucun. */
  createdAccounts?: Account[];
  /** Le compte principal, tel que le fichier l'a renseigné ; absent, il ne l'a pas désigné. */
  mainAccount?: Account;
  /** Les catégories créées (#1097) ; absent, l'import n'en a créé aucune. */
  createdCategories?: Category[];
  /** Les opérations importées dont la catégorie du fichier reste à valider ; absent quand le fichier n'en donne aucune. */
  toValidate?: number;
  /** Ce que le relevé a classé, et ce qu'il n'a pas classé ; absent quand la case est décochée (#487). */
  classement?: BilanClassement;
};

/**
 * Écrit l'import sur le magasin — les comptes, les catégories créées, le profil, les numéros mémorisés, les opérations —, puis l'enchaînement
 * automatique sur sa période (D12, D33), qui ne rapproche d'office d'aucun flux une opération qui rapproche
 * déjà une opération là d'une autre source (#577) : virements internes appariés, virements vers des tirelires
 * reconnus, flux prévus rapprochés d'office, automatismes. Case cochée, le relevé classe ensuite les
 * opérations importées (`classerDapresFichier`, #487). Rend le bilan de « Import terminé ».
 * `relire` rend le grand livre après l'écriture des opérations, `appliquer` pose chaque patch de
 * l'enchaînement et rend le grand livre relu ; sans eux, le magasin.
 *
 * L'import s'écrit en entier ou pas du tout (#599) : si une écriture ou un calcul échoue, l'erreur
 * remonte et le magasin est celui d'avant ; ce que `relire` et `appliquer` ont gardé ailleurs est à
 * remettre par l'appelant. `messageEchecImport` dit l'échec.
 */
export function ecrireImport(
  store: LedgerStore,
  e: EcritureImport,
  opts: { relire?: () => Ledger; appliquer?: (p: Patch) => Ledger } = {},
): BilanImport {
  const relire = opts.relire ?? (() => store.load());
  const appliquer =
    opts.appliquer ??
    ((p: Patch) => {
      for (const id of p.protegees ?? []) store.laissees.add(id);
      for (const o of p.operations) store.upsert('operations', o);
      for (const a of p.subOperations) store.upsert('subOperations', a);
      for (const id of p.removedSubOperations ?? []) store.remove('subOperations', id);
      return store.load();
    });
  return store.toutOuRien(() => {
    for (const a of e.accounts) store.upsert('accounts', a);
    for (const c of e.createdCategories ?? []) store.upsert('categories', c);
    if (e.importProfile) store.upsert('importProfiles', e.importProfile);
    const importees = new Map(e.operations.map((o) => [o.id, o]));
    const rapprochent = new Set(e.resumptions.map((r) => r.operationId));
    for (const o of e.operations) if (!rapprochent.has(o.id)) store.upsert('operations', o);
    if (e.resumptions.length) {
      // Une ligne après l'autre : les deux côtés d'un virement peuvent se rapprocher du même import.
      let lu = store.load();
      let pris: Patch = emptyPatch();
      for (const r of e.resumptions) {
        const there = alive(lu.operations).find((o) => o.id === r.resumedOperationId);
        const p = there ? resumeCopy(lu, importees.get(r.operationId)!, there) : { ...emptyPatch(), operations: [importees.get(r.operationId)!] };
        const operations = new Map([...pris.operations, ...p.operations].map((o) => [o.id, o]));
        pris = { operations: [...operations.values()], subOperations: [...pris.subOperations, ...p.subOperations] };
        lu = applyPatchToLedger(lu, p);
      }
      for (const o of pris.operations) store.upsert('operations', o);
      for (const s of pris.subOperations) store.upsert('subOperations', s);
    }
    // Ce que l'étape des doublons a répondu, et ce que le relevé dit de ses propres lignes, ne se demande plus (#578, point 3).
    for (const p of e.distinctPairs ?? []) store.upsert('distinctPairs', p);
    if (e.statementIds) for (const p of pairsAnsweredByImport(store.load(), new Set(e.statementIds), new Set(e.openDoubts ? [] : e.operations.map((o) => o.id)))) store.upsert('distinctPairs', p);
    let l = relire();
    const suivre = (p: Patch) => (l = appliquer(p));
    const r = runPipeline(l, e.from, e.to, suivre, rapprochent);
    const nombres = {
      inserted: e.operations.length,
      resumed: rapprochent.size,
      ...(e.createdAccounts ? { createdAccounts: e.createdAccounts } : {}),
      ...(e.mainAccount ? { mainAccount: e.mainAccount } : {}),
      ...(e.createdCategories ? { createdCategories: e.createdCategories } : {}),
    };
    /** Ce qui reste à valider de ce que le fichier dit de ses opérations, tout l'import passé. */
    const aValider = (): Pick<BilanImport, 'toValidate'> => {
      if (!e.operations.some(sourceCategoryText)) return {};
      const ventilees = new Set(liveSubOperations(l.subOperations).map((s) => s.operationId));
      return { toValidate: alive(l.operations).filter((o) => importees.has(o.id) && hasUnvalidatedCategory(o, ventilees)).length };
    };
    if (!e.classement) return { ...r, ...nombres, ...aValider() };
    const c = classerDapresFichier(l, e.classement);
    suivre(c.patch);
    // Ce qui reste à confirmer après l'import : le relevé vient de lever une part des doutes.
    const verrouillees = new Set(l.operations.filter(isLocked).map((o) => o.id));
    return {
      ...r,
      transferProposals: proposeInternalTransfers(l).length,
      transferAccountProposals: transferDoubts(l).length,
      proposals: r.proposals.filter((p) => !verrouillees.has(p.operationId)),
      ...nombres,
      ...aValider(),
      classement: c.bilan,
    };
  });
}

/** L'échec d'un import, avec sa raison, et que rien n'a été écrit, dit une seule fois (#599) : une ligne refusée le dit déjà. */
export function messageEchecImport(err: unknown): string {
  const raison = (err instanceof Error ? err.message : String(err)).trim();
  if (/rien n[’']a été écrit/i.test(raison)) return raison;
  return `L’import a échoué${raison ? ` : ${raison.replace(/[.\s]+$/, '')}` : ''}. Rien n’a été écrit.`;
}

// ── Les profils enregistrés ───────────────────────────────────────────────────────────────────

/** Un profil enregistré, tel que l'écran le liste. */
export interface ProfilEnregistre {
  profile: ImportProfile;
  /** Le nombre de comptes mis en correspondance. */
  mappedAccounts: number;
}

/** Les profils enregistrés, comme l'écran les liste : nom, source, nombre de comptes mis en correspondance, sans ceux qu'il ignore (#1098). */
export function profilsEnregistres(ledger: Ledger): ProfilEnregistre[] {
  return alive(ledger.importProfiles).map((profile) => ({ profile, mappedAccounts: Object.values(profile.accountMap).filter(Boolean).length }));
}
