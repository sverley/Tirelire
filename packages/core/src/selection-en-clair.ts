/** La sélection d'un automatisme (D23) dite en clair (#989, #986) : la même phrase partout (principe 13). */
import type { Account, AutomationSelection } from './model.js';
import { readLabelPattern } from './matching.js';
import { formatCents } from './money.js';
import { readLabelSearch } from './recherche-libelle.js';

/** Les signes d'une expression régulière. */
const SPECIAL = /[.*+?^${}()|[\]\\]/;

/**
 * Ce que le motif dit sans expression régulière : des textes à trouver dans l'ordre (`.*`), ou l'une de plusieurs telles
 * suites (`|`, #1073) ; `undefined` s'il n'est pas fait que de cela.
 */
function textsOf(pattern: string): string[][] | undefined {
  const sequences = [['']];
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    const texts = sequences.at(-1)!;
    if (c === '\\') {
      const next = pattern[++i];
      // « \. » se lit « . » ; « \d », « \b » ne sont pas du texte.
      if (next === undefined || !SPECIAL.test(next)) return undefined;
      texts[texts.length - 1] += next;
    } else if (c === '.' && pattern[i + 1] === '*') {
      texts.push('');
      i++;
    } else if (c === '|') sequences.push(['']);
    else if (SPECIAL.test(c)) return undefined;
    else texts[texts.length - 1] += c;
  }
  const found = sequences.map((texts) => texts.filter(Boolean));
  // Un terme vide retiendrait tout.
  return found.every((texts) => texts.length) ? found : undefined;
}

/** « A » puis « B » ; « A » ou « B » ; « A » puis « B », ou « C » : la virgule dit où finit une suite. */
const inWords = (sequences: string[][]) =>
  sequences.map((texts) => texts.map((t) => `« ${t} »`).join(' puis ')).join(sequences.some((texts) => texts.length > 1) ? ', ou ' : ' ou ');

/**
 * Le critère de libellé, en clair : floue, une recherche « contient » ses textes (#1075) ; exacte, elle les « contient
 * exactement », ou se cite quand elle ne se dit pas sans expression régulière.
 */
export function labelInWords(labelPattern: string | undefined): SelectionReading | undefined {
  const pattern = readLabelPattern(labelPattern);
  if (!pattern) return undefined;
  const search = readLabelSearch(pattern);
  if (!search.exact) return { text: `Le libellé contient ${inWords(search.texts.map((t) => [t]))}`, regex: false };
  const texts = textsOf(pattern);
  return texts ? { text: `Le libellé contient exactement ${inWords(texts)}`, regex: false } : { text: `Le libellé répond à l’expression régulière « ${pattern} »`, regex: true };
}

export interface SelectionReading {
  /** La phrase française. */
  text: string;
  /** Le motif ne se dit pas sans expression régulière : il est cité tel quel. */
  regex: boolean;
}

/** Chaque critère renseigné y paraît, et aucun critère absent ; sans critère, « toutes les opérations ». */
export function selectionEnClair(selection: AutomationSelection, accounts: readonly Account[]): SelectionReading {
  const parts: string[] = [];
  const label = labelInWords(selection.labelPattern);
  if (label) parts.push(label.text);
  const { accountId, amountMin: min, amountMax: max, dateFrom, dateTo } = selection;
  if (accountId) parts.push(`compte « ${accounts.find((a) => a.id === accountId)?.name ?? accountId} »`);
  if (max === -1 && min === undefined) parts.push('dépense');
  else if (min === 1 && max === undefined) parts.push('revenu');
  else {
    if (min !== undefined) parts.push(`montant d’au moins ${formatCents(min)}`);
    if (max !== undefined) parts.push(`montant d’au plus ${formatCents(max)}`);
  }
  const day = (d: string) => d.split('-').reverse().join('/');
  if (dateFrom) parts.push(`à partir du ${day(dateFrom)}`);
  if (dateTo) parts.push(`jusqu’au ${day(dateTo)}`);
  return { text: parts.join(' · ') || 'toutes les opérations', regex: !!label?.regex };
}
