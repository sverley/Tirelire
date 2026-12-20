/**
 * Ce que la ligne d'une saisie en dit, dans l'écran Saisie comme dans l'écran Opérations (#472,
 * points 4 et 5) : un seul texte pour les deux listes. Le cœur dit ce qu'est la saisie
 * (`entryReading`, D89) ; l'écran l'écrit.
 */
import type { EntryReading } from '@tirelire/core';
import { money, shortDate } from './format';

/** La phrase d'une correction ou d'un lissage ; rien pour une saisie ordinaire. */
export function texteSaisie(r: EntryReading): string | undefined {
  if (r.kind === 'correction') {
    const quoi = `correction de l’opération prévue « ${r.flowName ?? '?'} » du ${shortDate(r.occurrenceDate)}`;
    return r.masked ? `${quoi} : masquée, elle n’aura pas lieu` : `${quoi} : ${money(r.amount)} le ${shortDate(r.date)}`;
  }
  if (r.kind === 'smoothing') {
    const n = r.parts.length;
    const parts = r.parts.map((p) => `${money(p.amount)} le ${shortDate(p.date)}`).join(', ');
    return `lissage décidé · ${n} part${n > 1 ? 's' : ''}, ${money(r.total)} : ${parts}`;
  }
  return undefined;
}
