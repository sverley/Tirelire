/** La sélection d'un automatisme (D23) dite en clair (#989, #986) : la même phrase partout (principe 13). */
import type { Account, AutomationSelection } from './model.js';
import { readLabelPattern } from './matching.js';
import { formatCents } from './money.js';

/** Les signes d'une expression régulière. */
const SPECIAL = /[.*+?^${}()|[\]\\]/;

/** Les textes à trouver dans l'ordre que dit le motif ; `undefined` s'il n'est pas fait que de cela. */
function textsOf(pattern: string): string[] | undefined {
  const texts = [''];
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '\\') {
      const next = pattern[++i];
      // « \. » se lit « . » ; « \d », « \b » ne sont pas du texte.
      if (next === undefined || !SPECIAL.test(next)) return undefined;
      texts[texts.length - 1] += next;
    } else if (c === '.' && pattern[i + 1] === '*') {
      texts.push('');
      i++;
    } else if (SPECIAL.test(c)) return undefined;
    else texts[texts.length - 1] += c;
  }
  const found = texts.filter(Boolean);
  return found.length ? found : undefined;
}

export interface SelectionReading {
  /** La phrase française. */
  text: string;
  /** Le motif n'est pas une suite de textes à trouver dans l'ordre : il est cité tel quel. */
  regex: boolean;
}

/** Chaque critère renseigné y paraît, et aucun critère absent ; sans critère, « toutes les opérations ». */
export function selectionEnClair(selection: AutomationSelection, accounts: readonly Account[]): SelectionReading {
  const parts: string[] = [];
  const pattern = readLabelPattern(selection.labelPattern);
  const texts = pattern ? textsOf(pattern) : undefined;
  if (texts) parts.push(`Le libellé contient ${texts.map((t) => `« ${t} »`).join(' puis ')}`);
  else if (pattern) parts.push(`Le libellé répond à l’expression régulière « ${pattern} »`);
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
  return { text: parts.join(' · ') || 'toutes les opérations', regex: !!pattern && !texts };
}
