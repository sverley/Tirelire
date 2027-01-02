/**
 * « Classer d'après le fichier » (#487, D102) : ce qu'un relevé dit de ses opérations — catégorie,
 * tirelire, compte de contrepartie — classe celles que l'enchaînement de l'import n'a pas classées. La
 * chaîne l'emporte : ce qu'elle a posé ne se défait pas, et ce que le relevé dit autrement se liste. Les
 * noms sont ceux de l'application ; un nom inconnu se liste. Ce qui se crée l'est avant, sur une autre case (#1097).
 */
import { coupleReader } from './categories-du-fichier.js';
import { categoryTirelire } from './ecran-operations.js';
import { transferRepartitions } from './virement-partage.js';
import { partKey } from './ids.js';
import { matchAccountByNumber, type ImportProfile, type ParsedRow } from './importer.js';
import { emptyPatch, pairDesignatedTransfers, type Patch } from './matching.js';
import { alive, foldName, isLocked, shownLabel, sourceCategoryText, type Cents, type Id, type ISODate, type Ledger, type Operation, type SubOperation } from './model.js';
import { countedLines, liveSubOperations } from './suboperations.js';

/** Une opération importée, et la ligne du relevé qui l'a donnée. */
export interface LigneClassante {
  operationId: Id;
  row: Pick<ParsedRow, 'suggestedCategory' | 'suggestedSubcategory' | 'tirelire' | 'transferAccount'>;
}

/** Ce que devait désigner un nom que l'application n'a pas. */
export type GenreDeNom = 'category' | 'tirelire' | 'account';

/** Un nom du relevé que l'application n'a pas, et le nombre d'opérations où il paraît. */
export interface NomInconnu {
  kind: GenreDeNom;
  name: string;
  operations: number;
}

/** Ce que le relevé dit d'une opération autrement que la chaîne, qui l'emporte : à l'utilisateur de trancher. */
export type Desaccord = { operationId: Id; date: ISODate; label: string; amount: Cents } & (
  | { subject: 'allocation'; file: { categoryId?: Id; tirelireId?: Id }; chain: { locked: boolean; parts: Array<{ categoryId?: Id; tirelireId?: Id; amount: Cents }> } }
  /** `file` sans compte : le relevé dit « pas de virement ». */
  | { subject: 'transfer'; file: { accountId?: Id }; chain: { accountId: Id } }
);

/** Ce que « Import terminé » dit du classement d'après le fichier. */
export interface BilanClassement {
  /** « Classées d'après le fichier » : le relevé a posé leur ventilation. */
  classified: number;
  /** « Déjà classées comme le fichier ». */
  alreadyClassified: number;
  /** « Virements désignés » : désignées vers un compte connu, et virements vers ce compte après l'import. */
  transfersDesignated: number;
  /** « Paires formées ». */
  pairsFormed: number;
  unknownNames: NomInconnu[];
  disagreements: Desaccord[];
}

/** Le profil désigne-t-il de quoi classer : catégorie, sous-catégorie, tirelire ou compte de contrepartie ? Sinon, ou pour un OFX, la case ne se montre pas. */
export function fichierClasse(profile: Pick<ImportProfile, 'columns'> | undefined): boolean {
  const c = profile?.columns;
  return !!(c?.category || c?.subCategory || c?.tirelire || c?.transferAccount);
}

/** Le seul élément vivant de ce nom ; `undefined` si aucun ou plusieurs le portent. */
export function seulDeCeNom<T extends { name: string }>(vivants: T[], nom: string): T | undefined {
  const deCeNom = vivants.filter((x) => foldName(x.name) === foldName(nom));
  return deCeNom.length === 1 ? deCeNom[0] : undefined;
}

/**
 * Classe d'après le relevé les opérations que l'import vient d'ajouter, l'enchaînement automatique passé :
 * ce qui s'écrit, et ce qui s'en dit. Une part posée a l'identité calculée de D09 ; ce que le relevé
 * classe ou désigne se verrouille, un geste de l'utilisateur (D22).
 */
export function classerDapresFichier(ledger: Ledger, lignes: LigneClassante[]): { patch: Patch; bilan: BilanClassement } {
  const patch = emptyPatch();
  const bilan: BilanClassement = { classified: 0, alreadyClassified: 0, transfersDesignated: 0, pairsFormed: 0, unknownNames: [], disagreements: [] };
  const comptes = alive(ledger.accounts);
  const tirelires = alive(ledger.tirelires);
  const operations = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const parts = new Map<Id, SubOperation[]>();
  for (const s of liveSubOperations(ledger.subOperations)) parts.set(s.operationId, [...(parts.get(s.operationId) ?? []), s]);

  const repartitions = transferRepartitions(ledger);
  const reconnaitre = coupleReader(ledger.categories);

  const inconnus = new Map<string, NomInconnu>();
  const inconnu = (kind: GenreDeNom, name: string) => {
    const cle = `${kind}|${foldName(name)}`;
    const deja = inconnus.get(cle);
    if (deja) deja.operations++;
    else inconnus.set(cle, { kind, name, operations: 1 });
  };

  /** La ventilation que pose le relevé, ou `undefined` : elle ne dit rien, dit un nom inconnu, ou la chaîne l'emporte. */
  const ventiler = (op: Operation, row: LigneClassante['row']): SubOperation | undefined => {
    const couple = sourceCategoryText(row);
    const lu = couple ? reconnaitre(row, op.amount) : undefined;
    const category = lu?.category;
    const tirelire = row.tirelire ? seulDeCeNom(tirelires, row.tirelire) : undefined;
    // Une sous-catégorie inconnue se liste, même quand sa catégorie classe l'opération : rien d'autre ne dirait qu'elle se perd.
    if (couple && !lu?.whole) inconnu('category', couple);
    if (row.tirelire && !tirelire) inconnu('tirelire', row.tirelire);
    if (!couple && !row.tirelire) return undefined;
    if ((couple && !category) || (row.tirelire && !tirelire)) return undefined;
    const subs = parts.get(op.id) ?? [];
    // Sans colonne tirelire, celle que la catégorie propose (D32) ; avec elle, une cellule vide n'en nomme aucune.
    // Une proposition ne remplace pas la répartition que porte déjà l'autre ligne du virement (#857).
    const propose = row.tirelire === undefined && (subs.length || !repartitions.get(op.id)?.carrierId);
    const tirelireId = propose ? categoryTirelire(ledger, category?.id) : tirelire?.id;
    const file = { ...(category ? { categoryId: category.id } : {}), ...(tirelireId ? { tirelireId } : {}) };
    if (!subs.length && !isLocked(op)) {
      bilan.classified++;
      return { id: partKey(op.id, 0), operationId: op.id, share: { kind: 'variable' }, ...file };
    }
    if (subs.length === 1 && subs[0]!.categoryId === file.categoryId && subs[0]!.tirelireId === file.tirelireId) bilan.alreadyClassified++;
    else
      bilan.disagreements.push({
        operationId: op.id,
        date: op.date,
        label: shownLabel(op),
        amount: op.amount,
        subject: 'allocation',
        file,
        chain: {
          locked: isLocked(op),
          parts: subs.length ? countedLines(op, subs).map((l) => ({ ...(l.categoryId ? { categoryId: l.categoryId } : {}), ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}), amount: l.amount })) : [],
        },
      });
    return undefined;
  };

  /** Le compte vers lequel le relevé fait de l'opération un virement, `undefined` s'il n'en change rien. */
  const designees = new Set<Id>();
  const designer = (op: Operation, cellule: string | undefined): Id | undefined => {
    if (cellule === undefined) return undefined;
    // Par son nom, sinon par son numéro mémorisé (D18) ; un nom que portent plusieurs comptes n'en désigne aucun.
    const nomme = comptes.some((a) => foldName(a.name) === foldName(cellule));
    const compte = nomme ? seulDeCeNom(comptes, cellule) : matchAccountByNumber(comptes, cellule);
    if (cellule && !compte) return void inconnu('account', cellule);
    const accountId = compte && compte.id !== op.accountId ? compte.id : undefined;
    if (accountId && (!op.transferAccountId || op.transferAccountId === accountId)) {
      designees.add(op.id);
      return op.transferAccountId ? undefined : accountId;
    }
    if (op.transferAccountId)
      bilan.disagreements.push({ operationId: op.id, date: op.date, label: shownLabel(op), amount: op.amount, subject: 'transfer', file: accountId ? { accountId } : {}, chain: { accountId: op.transferAccountId } });
    return undefined;
  };

  const ecrites = new Map<Id, Operation>();
  for (const { operationId, row } of lignes) {
    const op = operations.get(operationId);
    if (!op) continue;
    const part = ventiler(op, row);
    const vers = designer(op, row.transferAccount);
    if (part) patch.subOperations.push(part);
    if (part || vers) ecrites.set(op.id, { ...op, state: 'locked', ...(vers ? { transferAccountId: vers } : {}) });
  }
  const paires = pairDesignatedTransfers([...designees].map((id) => ecrites.get(id) ?? operations.get(id)!));
  for (const o of paires) ecrites.set(o.id, o);
  patch.operations.push(...ecrites.values());
  bilan.transfersDesignated = designees.size;
  bilan.pairsFormed = paires.length / 2;
  bilan.unknownNames.push(...inconnus.values());
  return { patch, bilan };
}
