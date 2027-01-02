/**
 * Ce que la source donne à montrer d'une opération, et que rien d'autre ne lit (#1098) : ses étiquettes et son numéro de
 * chèque. Ils se gardent à part, comme la catégorie de la source (D102) : aucun calcul, aucune recherche, aucun automatisme
 * et aucun rapprochement ne les lit.
 */
import { copiesByOperation } from './copies.js';
import type { ParsedRow } from './importer.js';
import { foldName, type Ledger, type Operation } from './model.js';

/** Les étiquettes et les numéros de chèque que montre une opération. */
export interface SourceMarks {
  tags: string[];
  /** L'opération est non traitée : ses étiquettes ne sont pas validées. */
  unvalidated: boolean;
  /** Plusieurs, seulement quand deux sources d'une même opération n'en donnent pas le même. */
  checkNumbers: string[];
  /** Les étiquettes, telles que la ligne de l'opération les montre : « étiquettes : Vacances, Santé, non validées » ; vide sans étiquette. */
  tagsText: string;
  /** Le numéro de chèque, de même : « chèque n° 0012 » ; vide sans numéro. */
  checkNumberText: string;
}

/**
 * Lit ce que montre chaque opération : ce que sa source en donne, puis ce qu'en donnent les copies d'une autre source qu'elle
 * rapproche (D88 : « leurs étiquettes libres s'ajoutent »), chaque étiquette une fois. Rien ne s'écrit.
 */
export function sourceMarksReader(ledger: Ledger): (op: Operation) => SourceMarks {
  const copies = copiesByOperation(ledger);
  return (op) => marksOf(op, copies.get(op.id) ?? []);
}

function marksOf(op: Operation, copies: Operation[]): SourceMarks {
  const rows = [op, ...copies];
  const tags = new Map<string, string>();
  for (const t of rows.flatMap((o) => o.suggestedTags ?? [])) if (!tags.has(foldName(t))) tags.set(foldName(t), t);
  const unvalidated = op.state === 'untreated' && tags.size > 0;
  const checkNumbers = [...new Set(rows.flatMap((o) => o.checkNumber ?? []))];
  return {
    tags: [...tags.values()],
    unvalidated,
    checkNumbers,
    tagsText: tags.size ? `étiquettes : ${[...tags.values(), ...(unvalidated ? ['non validées'] : [])].join(', ')}` : '',
    checkNumberText: checkNumbers.length ? `chèque n° ${checkNumbers.join(' et n° ')}` : '',
  };
}

/** Combien de lignes d'un relevé portent des étiquettes, et combien un numéro de chèque. */
export function countSourceMarks(rows: ParsedRow[]): { tags: number; checkNumbers: number } {
  return { tags: rows.filter((r) => r.tags).length, checkNumbers: rows.filter((r) => r.checkNumber).length };
}
