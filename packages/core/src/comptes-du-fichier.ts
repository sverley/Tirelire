/**
 * Les comptes d'un relevé (#1096) : ce que le fichier dit de chacun, celui de Tirelire que l'application y
 * reconnaît (D18), ceux qui se créeront à « Importer », et lequel est le compte principal (D40). Rien ne
 * s'écrit ici (I10) : l'import compose ces lignes, et les écrit avec les opérations.
 */
import { seulDeCeNom } from './classement-fichier.js';
import { newAccountRow } from './ecran-comptes.js';
import { bankAccountId, fileAccountId } from './ids.js';
import { matchAccountByNumber, NO_ACCOUNT, normalizeAccountNumber, type FileAccount } from './importer.js';
import { alive, DEFAULT_MAIN_ACCOUNT, foldName, type Account, type Id, type Ledger } from './model.js';
import type { OfxLecture } from './ofx.js';

/** Le choix « Créer ce compte », à la place de l'identifiant d'un compte ; "" : ignorer. */
export const CREATE_ACCOUNT = 'create';

/** Les comptes d'un OFX qui s'importent : ceux en euros. Leur numéro est un numéro, même s'il porte une lettre. */
export function ofxFileAccounts(lecture: OfxLecture): FileAccount[] {
  return lecture.comptes
    .filter((c) => c.euro)
    .map((c) => ({ value: c.numero, cell: c.numero, ...(c.numero ? { number: c.numero } : {}), ...(c.carte ? { card: true as const } : {}), operations: c.operations }));
}

/** Le nom d'un compte du fichier : celui que le fichier donne, sinon « Compte » suivi de son numéro. */
export function fileAccountName(f: FileAccount): string {
  return f.name ?? (f.number === undefined ? f.cell : `Compte ${f.number}`);
}

/** Un compte du fichier, tel qu'il se montre : son numéro, son nom, sa banque. */
export function fileAccountLabel(f: FileAccount): string {
  return [f.cell || NO_ACCOUNT, f.number === undefined ? undefined : f.name, f.bank].filter(Boolean).join(' · ');
}

/** Un numéro trop court ne désigne pas un compte à lui seul (D18). */
const sure = (number: string | undefined): string | undefined => {
  const n = normalizeAccountNumber(number ?? '');
  return n.length < 4 ? undefined : n;
};

/** L'identité du compte que le fichier créerait (D09) : de son numéro, comme un compte créé depuis la banque ; sinon de son nom et de sa banque, et de son numéro trop court s'il en a un. */
export function createdAccountId(f: FileAccount): Id {
  const number = sure(f.number);
  if (number !== undefined) return bankAccountId(number);
  return fileAccountId(foldName(fileAccountName(f)), foldName(f.bank ?? ''), f.number && (normalizeAccountNumber(f.number) || f.number.trim()));
}

const sameBank = (a: Account, f: FileAccount): boolean => !!a.bank?.trim() && !!f.bank && foldName(a.bank) === foldName(f.bank);
const otherBank = (a: Account, f: FileAccount): boolean => !!a.bank?.trim() && !!f.bank && !sameBank(a, f);

/** Ce nom désigne-t-il, dans le fichier, des comptes de plusieurs banques ? */
export function inSeveralBanks(files: FileAccount[], f: FileAccount): boolean {
  return new Set(files.filter((x) => x.bank && foldName(x.cell) === foldName(f.cell)).map((x) => foldName(x.bank!))).size > 1;
}

/** Le compte vivant que ce nom désigne seul ; celui de la même banque l'emporte, celui d'une autre ne compte pas. */
function byName(accounts: Account[], name: string, f: FileAccount, severalBanks: boolean): Account | undefined {
  const named = accounts.filter((a) => foldName(a.name) === foldName(name));
  const here = named.filter((a) => sameBank(a, f));
  const candidates = here.length || severalBanks ? here : named.filter((a) => !otherBank(a, f));
  return candidates.length === 1 ? candidates[0] : undefined;
}

/**
 * Le compte vivant que l'application reconnaît dans ce compte du fichier, hors du profil enregistré (D18) : par
 * son numéro, exact d'abord ; celui que le même fichier a créé, même renommé depuis ; puis par son nom.
 */
export function recognizedAccount(ledger: Ledger, files: FileAccount[], f: FileAccount): Account | undefined {
  if (!f.cell) return undefined;
  const accounts = alive(ledger.accounts);
  const created = accounts.find((a) => a.id === createdAccountId(f));
  if (f.number === undefined) {
    const several = inSeveralBanks(files, f);
    const numbered = accounts.filter((a) => (several ? sameBank(a, f) : !otherBank(a, f)));
    return matchAccountByNumber(numbered, f.cell) ?? created ?? byName(accounts, f.cell, f, several);
  }
  const number = normalizeAccountNumber(f.number);
  const exact = number ? accounts.find((a) => normalizeAccountNumber(a.accountNumber ?? '') === number && (number.length >= 4 || !otherBank(a, f))) : undefined;
  const known = exact ?? matchAccountByNumber(accounts, f.number) ?? created ?? seulDeCeNom(accounts, f.cell);
  if (known || f.name === undefined) return known;
  // Par le nom que le fichier donne à ce numéro : ni un compte d'un autre numéro, ni un nom que plusieurs numéros portent.
  if (files.some((x) => x !== f && x.name !== undefined && foldName(x.name) === foldName(f.name!))) return undefined;
  const named = byName(accounts, f.name, f, false);
  return named && !named.accountNumber?.trim() ? named : undefined;
}

/**
 * Le choix d'office d'un compte du fichier : le compte reconnu ; sinon « Créer ce compte ». Jamais « Créer »
 * pour une cellule vide, une carte, ni un compte créé d'un fichier puis supprimé : « — ignorer ».
 */
export function proposedAccount(ledger: Ledger, files: FileAccount[], f: FileAccount): string {
  const known = recognizedAccount(ledger, files, f);
  if (known) return known.id;
  if (!f.cell || f.card || ledger.accounts.some((a) => a.id === createdAccountId(f))) return '';
  return CREATE_ACCOUNT;
}

/** « Créer ce compte » s'offre-t-il ? Ni à une cellule vide, ni quand le compte que ce fichier créerait est déjà là. */
export function canCreateAccount(ledger: Ledger, f: FileAccount): boolean {
  return !!f.cell && !alive(ledger.accounts).some((a) => a.id === createdAccountId(f));
}

/** Ce qui se mémoriserait comme numéro du compte choisi : la valeur lue, jamais un nom que le fichier donne avec sa banque. */
export function numberToRemember(f: FileAccount): string {
  return f.number === undefined && f.bank ? '' : f.cell;
}

/** La question du compte principal, quand un compte est à créer et que le principal n'est encore aucun de ceux du fichier. */
export interface MainAccountQuestion {
  text: string;
  /** Les comptes à créer, chacun une fois. */
  candidates: Array<{ value: string; label: string }>;
  /** La réponse : la valeur d'un compte à créer, "" pour aucun ; absente, l'import ne continue pas. */
  answer?: string;
}

export const MAIN_ACCOUNT_QUESTION = 'Lequel de ces comptes est votre compte principal ?';
export const MAIN_ACCOUNT_MISSING = 'Dites lequel des comptes à créer est votre compte principal, ou « Aucun ».';

/** Ce que deviennent les comptes du fichier sous les choix donnés. */
export interface ImportAccounts {
  files: FileAccount[];
  /** De chaque valeur au compte où vont ses opérations, "" pour l'ignorer. */
  targets: Record<string, Id>;
  /** Les lignes des comptes à créer, chacun une fois. */
  created: Account[];
  /** La ligne du compte principal, renseignée d'après le fichier. */
  main?: Account;
  /** Les comptes déjà là, sans banque, auxquels une valeur rattachée donne la sienne (#1098) ; absent, aucun. */
  banked?: Account[];
  question?: MainAccountQuestion;
}

/** Une ligne neuve, ou, pour un compte supprimé, la sienne qui revit avec ce qu'elle portait. */
function createdRow(ledger: Ledger, id: Id, f: FileAccount): Account {
  const fresh = newAccountRow(id, { name: fileAccountName(f), kind: 'courant', accountNumber: f.number, bank: f.bank });
  const old = ledger.accounts.find((a) => a.id === id);
  if (!old) return fresh;
  const { deletedAt: _supprime, ...row } = old;
  return { ...fresh, ...row };
}

/**
 * Lit les choix des comptes du fichier : où vont les opérations de chaque valeur, les comptes à créer, et la
 * question du compte principal. Elle se pose quand il n'a ni numéro ni opération, qu'aucune valeur n'est lui et
 * qu'un compte est à créer ; un seul à créer est choisi d'office. `answer` : la valeur qui est le compte
 * principal, "" pour aucune. Le compte désigné n'en crée pas un second : ses opérations vont au compte
 * principal, qui prend son nom s'il porte encore celui de sa naissance, son numéro et sa banque s'il n'en a pas.
 * Un compte supprimé qui revit n'est pas à créer : il ne devient jamais le compte principal.
 * Un compte déjà là, sans banque, prend celle des valeurs qui lui sont rattachées, si elles n'en donnent qu'une (#1098) :
 * le compte de même nom d'une autre banque ne lui est plus rattaché ensuite. Une banque déjà renseignée ne change pas.
 */
export function readImportAccounts(ledger: Ledger, files: FileAccount[], choices: Readonly<Record<string, string>>, answer?: string): ImportAccounts {
  const accounts = alive(ledger.accounts);
  const targets: Record<string, Id> = {};
  const toCreate = new Map<Id, FileAccount[]>();
  for (const f of files) {
    const choice = choices[f.value] ?? '';
    if (choice !== CREATE_ACCOUNT) {
      targets[f.value] = choice;
      continue;
    }
    const id = f.cell ? createdAccountId(f) : '';
    targets[f.value] = id;
    if (!id || accounts.some((a) => a.id === id)) continue;
    const same = toCreate.get(id);
    if (same) same.push(f);
    else toCreate.set(id, [f]);
  }
  const principal = accounts.find((a) => a.kind === 'principal');
  let question: MainAccountQuestion | undefined;
  let main: Account | undefined;
  const groups = [...toCreate].filter(([id]) => !ledger.accounts.some((a) => a.id === id)).map(([, g]) => g);
  if (
    principal && groups.length && !principal.accountNumber?.trim() &&
    !files.some((f) => f.cell && targets[f.value] === principal.id) &&
    !alive(ledger.operations).some((o) => o.accountId === principal.id)
  ) {
    const chosen = groups.find((g) => g.some((f) => f.value === answer)) ?? (answer !== '' && groups.length === 1 ? groups[0] : undefined);
    question = {
      text: MAIN_ACCOUNT_QUESTION,
      candidates: groups.map(([f]) => ({ value: f!.value, label: fileAccountLabel(f!) })),
      ...(chosen ? { answer: chosen[0]!.value } : answer === '' ? { answer } : {}),
    };
    if (chosen) {
      const f = chosen[0]!;
      for (const x of chosen) targets[x.value] = principal.id;
      toCreate.delete(createdAccountId(f));
      main = {
        ...principal,
        ...(principal.name === DEFAULT_MAIN_ACCOUNT.name ? { name: fileAccountName(f) } : {}),
        ...(f.number ? { accountNumber: f.number } : {}),
        ...(f.bank && !principal.bank?.trim() ? { bank: f.bank } : {}),
      };
    }
  }
  const banked = accounts.flatMap((a) => {
    if (a.bank?.trim() || a.id === main?.id) return [];
    const banks = new Map(files.flatMap((f) => (f.bank && targets[f.value] === a.id ? [[foldName(f.bank), f.bank] as const] : [])));
    return banks.size === 1 ? [{ ...a, bank: [...banks.values()][0]! }] : [];
  });
  return { files, targets, created: [...toCreate].map(([id, g]) => createdRow(ledger, id, g[0]!)), ...(main ? { main } : {}), ...(banked.length ? { banked } : {}), ...(question ? { question } : {}) };
}

/** Un compte créé, tel que l'import le nomme : son nom, et sa banque. */
export function createdAccountLabel(a: Pick<Account, 'name' | 'bank'>): string {
  return [a.name, a.bank].filter(Boolean).join(' · ');
}
