/** La sélection d'un automatisme (D23) dite en clair (#989, #986) : la même phrase partout (principe 13). */
import type { Account, AutomationSelection } from './model.js';
import { readLabelPattern } from './matching.js';
import { formatCents } from './money.js';

/** Les signes d'une expression régulière. */
const SPECIAL = /[.*+?^${}()|[\]\\]/;

/**
 * Ce que le motif dit sans expression régulière : des textes à trouver dans l'ordre (`.*`), ou l'un de
 * plusieurs textes (`|`) ; `undefined` s'il n'est pas fait que de l'un ou de l'autre.
 */
function textsOf(pattern: string): { texts: string[]; between: 'puis' | 'ou' } | undefined {
  const texts = [''];
  const separators = new Set<'puis' | 'ou'>();
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '\\') {
      const next = pattern[++i];
      // « \. » se lit « . » ; « \d », « \b » ne sont pas du texte.
      if (next === undefined || !SPECIAL.test(next)) return undefined;
      texts[texts.length - 1] += next;
    } else if (c === '.' && pattern[i + 1] === '*') {
      texts.push('');
      separators.add('puis');
      i++;
    } else if (c === '|') {
      texts.push('');
      separators.add('ou');
    } else if (SPECIAL.test(c)) return undefined;
    else texts[texts.length - 1] += c;
  }
  const found = texts.filter(Boolean);
  // Les deux à la fois ne se diraient pas sans doute ; un terme vide d'un « ou » retiendrait tout.
  if (separators.size > 1 || (separators.has('ou') && found.length < texts.length)) return undefined;
  return found.length ? { texts: found, between: separators.has('ou') ? 'ou' : 'puis' } : undefined;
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
  const pattern = readLabelPattern(selection.labelPattern);
  const texts = pattern ? textsOf(pattern) : undefined;
  if (texts) parts.push(`Le libellé contient ${texts.texts.map((t) => `« ${t} »`).join(` ${texts.between} `)}`);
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
