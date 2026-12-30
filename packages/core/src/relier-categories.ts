/**
 * Relier des catégories à une tirelire depuis le Bilan, passé compris (#623) : ce que le panneau offre à
 * cocher, l'aperçu de ce qui serait rattaché, et ce que « Valider » écrit, d'un seul calcul pour l'écran et
 * la ligne de commande (D89, principe 13). La tirelire par défaut reste un raccourci de saisie (D32) : une
 * opération passée n'entre dans la tirelire que parce que ses parts y sont ventilées, et c'est
 * l'utilisateur qui le décide (D22, D26). Rien ne s'écrit ici (I10).
 */
import { alive, isLocked, shownLabel, type Category, type Cents, type Id, type ISODate, type Ledger, type Operation, type SubOperation, type Tirelire } from './model.js';
import { indexLedger, tirelireBalance } from './balances.js';
import { previewAutomations } from './automations.js';
import { applyPatchToLedger } from './matching.js';
import { ventilationsProtegees } from './protection.js';
import { divisionOf, REMAINDER_SUFFIX, type CountedLine } from './suboperations.js';
import { ANY_DATE, reviewedLines, unattachedByCategory, type UnattachedCategory } from './review.js';
import { emptyEcriture, type Ecriture } from './ecran-operations.js';
import { SANS_QUESTION, type PastAnswer } from './ecran-tirelires.js';
import { categoryLinkEffect, type CategoryLinkQuestion, type TouchedFlows } from './lien-categorie.js';
import { withCarriedInto } from './version-flux.js';

const parNom = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'fr');

/** Une catégorie de dépense vivante que rien ne relie à une tirelire vivante : la seule qui se relie d'ici. */
const sansLien = (c: Category, vivantes: Set<Id>) => c.nature === 'expense' && !(c.tirelireId && vivantes.has(c.tirelireId));

/** Les catégories que « Relier une catégorie » offre, par nom, avec leurs dépenses sans tirelire, à toute date. */
export function categoriesToLink(ledger: Ledger): UnattachedCategory[] {
  const vivantes = new Set(alive(ledger.tirelires).map((t) => t.id));
  const sans = unattachedByCategory(ledger, indexLedger(ledger), ANY_DATE);
  return alive(ledger.categories)
    .filter((c) => sansLien(c, vivantes))
    .map((c) => sans.get(c.id) ?? { categoryId: c.id, name: c.name, count: 0, total: 0 })
    .sort(parNom);
}

/** Les catégories que « Les rattacher » offre : celles déjà reliées à cette tirelire qui ont des dépenses sans tirelire, à toute date. */
export function categoriesToAttach(ledger: Ledger, tirelireId: Id): UnattachedCategory[] {
  const sans = unattachedByCategory(ledger, indexLedger(ledger), ANY_DATE);
  return alive(ledger.categories)
    .filter((c) => c.tirelireId === tirelireId)
    .flatMap((c) => sans.get(c.id) ?? [])
    .sort(parNom);
}

export interface LinkRequest {
  tirelireId: Id;
  categoryIds: readonly Id[];
  /** Rattacher aussi les opérations déjà classées que les automatismes ne reclassent pas. */
  past: boolean;
  /** Depuis quand le lien vaut pour les flux prévus qui comptent déjà dans des périodes passées (#684) ; `past` ne parle que des opérations. */
  answer?: PastAnswer | undefined;
}

/** Une part qui serait rattachée. */
export interface AttachedPart {
  operationId: Id;
  /** La date où la part compte (#184). */
  date: ISODate;
  label: string;
  /** Le montant de la part, signé, et celui de l'opération. */
  amount: Cents;
  operationAmount: Cents;
}

/** Ce que relier ces catégories ferait : l'aperçu du panneau, et les lignes à écrire (`writeEcriture`). */
export interface CategoryLink {
  ok: true;
  tirelire: Tirelire;
  categories: Category[];
  /** Le nombre d'opérations de ces catégories qui ont une dépense sans tirelire, rattachées ou non. */
  concerned: number;
  /** Les opérations rattachées : leur nombre, leur somme (dépensé en positif), leurs dates extrêmes, leurs parts de la plus récente à la plus ancienne. */
  count: number;
  total: Cents;
  first?: ISODate;
  last?: ISODate;
  parts: AttachedPart[];
  /** Parmi elles, celles que les automatismes classent : rattachées quel que soit le choix pour le passé, sans se verrouiller. */
  byAutomations: number;
  /** Les autres opérations déjà classées, que le choix pour le passé laisse sans tirelire. */
  left: number;
  /** Le solde de la tirelire à la date de lecture, avant et après. */
  balanceBefore: Cents;
  balanceAfter: Cents;
  /** Les flux prévus que ce lien touche (#684). */
  touched: TouchedFlows;
  /** La question qu'ils posent, sans réponse encore : `ecriture` est alors vide, et rien ne s'écrit. */
  question?: CategoryLinkQuestion;
  ecriture: Ecriture;
}

/** La sous-opération qui rattache cette part : la sienne, ou, pour le reste d'une division, une part neuve qui le prend. */
function rattachee(line: CountedLine, subs: SubOperation[], op: Operation, tirelireId: Id, newId: () => Id): SubOperation {
  if (line.subOperationId) return { ...subs.find((s) => s.id === line.subOperationId)!, tirelireId };
  // Le reste d'une division ne porte une catégorie que par le niveau divisé : ce niveau est une sous-opération.
  const parentId = line.id.slice(0, -REMAINDER_SUFFIX.length);
  const variable = line.amount > 0 === op.amount > 0 && !divisionOf(subs, op.id, parentId).some((s) => s.share.kind === 'variable');
  return { id: newId(), operationId: op.id, parentId, share: variable ? { kind: 'variable' } : { kind: 'fixed', amount: line.amount }, tirelireId };
}

/**
 * Relie ces catégories à cette tirelire, et rattache ce qui y est déjà classé (#623, points 3 et 4), lu à
 * `today`. Ce que les automatismes classent par la seule catégorie prend la tirelire comme leur prochain
 * passage la donnerait, sans se verrouiller (D23, D33) ; avec `past`, les autres parts sans tirelire la
 * prennent aussi, et leur opération se verrouille (D22). Une opération non verrouillée que ce passage
 * changerait encore autrement compte parmi ces autres : sa catégorie et ses parts ne changent pas. Refusé,
 * en le disant, pour une tirelire ou une catégorie inconnue ou supprimée, une catégorie de revenu, ou
 * reliée à une autre tirelire. Les flux prévus que le lien touche dans une période close demandent une réponse
 * (`answer`, #684) ; « suivante » coupe ces flux à la période suivante. Rattacher le reste d'une part divisée y ajoute une
 * part : si la ventilation vient d'une version plus récente, l'opération reste telle quelle (`Ecriture.protegees`, D100).
 */
export function linkCategories(ledger: Ledger, today: ISODate, request: LinkRequest, newId: () => Id): CategoryLink | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  const { tirelireId, past } = request;
  const tirelires = new Map(alive(ledger.tirelires).map((t) => [t.id, t]));
  const tirelire = tirelires.get(tirelireId);
  if (!tirelire) return non('Cette tirelire n’existe pas, ou a été supprimée.');
  const parId = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const categories: Category[] = [];
  for (const id of new Set(request.categoryIds)) {
    const c = parId.get(id);
    if (!c) return non('Cette catégorie n’existe pas, ou a été supprimée.');
    if (c.nature !== 'expense') return non(`« ${c.name} » est une catégorie de revenu : seule une catégorie de dépense se relie à une tirelire.`);
    const autre = c.tirelireId && c.tirelireId !== tirelireId ? tirelires.get(c.tirelireId) : undefined;
    if (autre) return non(`« ${c.name} » est déjà reliée à la tirelire « ${autre.name} » : le lien se retire à l’écran Catégories.`);
    categories.push(c);
  }
  if (!categories.length) return non('Choisissez au moins une catégorie.');

  const ecriture = emptyEcriture();
  const choisies = new Set(categories.map((c) => c.id));
  ecriture.categories = categories.filter((c) => c.tirelireId !== tirelireId).map((c) => ({ ...c, tirelireId }));
  const lien = categoryLinkEffect(ledger, today, { changed: ecriture.categories }, request.answer);
  if (lien.unexpected) return non(SANS_QUESTION);
  if (lien.plannedFlows.length) ecriture.plannedFlows = lien.plannedFlows;
  const reliees = new Map(ecriture.categories.map((c) => [c.id, c]));
  const relie: Ledger = { ...ledger, categories: ledger.categories.map((c) => reliees.get(c.id) ?? c) };

  const idx = indexLedger(ledger);
  const parOperation = new Map<Id, CountedLine[]>();
  for (const { op, line } of reviewedLines(idx, ANY_DATE)) {
    if (line.tirelireId || !line.categoryId || !choisies.has(line.categoryId)) continue;
    const lues = parOperation.get(op.id);
    if (lues) lues.push(line);
    else parOperation.set(op.id, [line]);
  }
  // Ce que le prochain passage des automatismes donnerait, les catégories une fois reliées.
  const passage = new Map(parOperation.size ? previewAutomations(relie).map((d) => [d.operation.id, d]) : []);
  /** Ce passage ne changerait de l'opération que sa tirelire, qui serait celle-ci. */
  const parAutomatisme = (id: Id): boolean => {
    const d = passage.get(id);
    if (!d || d.after.keepsVentilation || d.before.subOperations.length !== 1 || d.after.allocation.length !== 1) return false;
    const [avant, apres] = [d.before.subOperations[0]!, d.after.allocation[0]!];
    return (
      d.before.state === d.after.state && d.before.oneOff === d.after.oneOff &&
      apres.tirelireId === tirelireId && apres.categoryId === avant.categoryId && JSON.stringify(apres.share) === JSON.stringify(avant.share)
    );
  };

  // L'opération telle qu'elle est enregistrée : l'index la lit parfois comme virement (#533).
  const enregistrees = new Map(ledger.operations.map((o) => [o.id, o]));
  const protegees = ventilationsProtegees(ledger.subOperations);
  const parts: AttachedPart[] = [];
  let count = 0;
  let byAutomations = 0;
  let left = 0;
  for (const [id, lines] of parOperation) {
    const op = enregistrees.get(id)!;
    const automatique = parAutomatisme(id);
    if (!automatique && !past) {
      left++;
      continue;
    }
    if (protegees.has(id) && lines.some((l) => !l.subOperationId)) {
      (ecriture.protegees ??= []).push(id);
      continue;
    }
    count++;
    if (automatique) byAutomations++;
    else if (!isLocked(op)) ecriture.operations.push({ ...op, state: 'locked' });
    const subs = idx.subOperationsByOperation.get(id) ?? [];
    for (const line of lines) {
      ecriture.subOperations.push(rattachee(line, subs, op, tirelireId, newId));
      parts.push({ operationId: id, date: line.date, label: shownLabel(op), amount: line.amount, operationAmount: op.amount });
    }
  }
  parts.sort((a, b) => b.date.localeCompare(a.date) || a.operationId.localeCompare(b.operationId));
  const apres = applyPatchToLedger(relie, ecriture);
  return {
    ok: true,
    tirelire,
    categories,
    concerned: parOperation.size,
    count,
    total: parts.reduce((s, p) => s - p.amount, 0),
    ...(parts.length ? { first: parts[parts.length - 1]!.date, last: parts[0]!.date } : {}),
    parts,
    byAutomations,
    left,
    balanceBefore: tirelireBalance(tirelire, idx, today),
    balanceAfter: tirelireBalance(tirelire, indexLedger(apres), today),
    touched: lien.touched,
    ...(lien.question ? { question: lien.question } : {}),
    ecriture: lien.question ? emptyEcriture() : withCarriedInto(ledger, ecriture),
  };
}
