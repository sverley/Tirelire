/**
 * La nouvelle version d'un besoin que l'acceptation d'une proposition écrit (D50, D51), et ce que des
 * besoins récurrents doivent valoir pour que leur dotation fasse un montant donné. Interne au cœur :
 * les propositions d'ajustement (`ajustements.ts`, `contredits.ts`) et « Adopter » (`ecran-bilan.ts`)
 * écrivent par le même calcul (principe 13).
 */
import { needCruise } from './balances.js';
import { addDays } from './dates.js';
import { closeNeed } from './depense-unique.js';
import { needVersionKey } from './ids.js';
import { monthsOf, type Cents, type Id, type ISODate, type Ledger, type Need } from './model.js';

/** L'identifiant de la version qui s'ouvre à cette date (#848) : le premier que ne porte encore aucune ligne, retirée comprise. */
export function newNeedVersionId(ledger: Ledger, needId: Id, from: ISODate): Id {
  const pris = new Set(ledger.needs.map((n) => n.id));
  let rang = 0;
  while (pris.has(needVersionKey(needId, from, rang))) rang++;
  return needVersionKey(needId, from, rang);
}

/**
 * Une nouvelle version du besoin à partir de `from` (D50, D51) : la version en cours close la veille,
 * une copie ouverte à `from`, qui garde la fin de l'ancienne. Une version qui commence à `from` ou
 * après — aucune période commencée ne la lit — change en place.
 */
export function newVersion(ledger: Ledger, n: Need, from: ISODate, changes: Partial<Need>, id: Id = newNeedVersionId(ledger, n.id, from)): Need[] {
  if (n.activeFrom && n.activeFrom >= from) return [{ ...n, ...changes }];
  return [closeNeed(ledger, n, addDays(from, -1)), { ...n, id, activeFrom: from, ...changes }];
}

/** Le montant déclaré qui donne `cruise` par période à un besoin récurrent, pour son rythme, au centime (D89). */
export function recurringAmount(n: Need, cruise: Cents): Cents {
  return Math.round(cruise * (n.periodicity ? monthsOf(n.periodicity) : 1));
}

/** Les besoins récurrents, du plus lourd au plus léger ; à égalité, dans l'ordre du grand livre. */
export const heaviestFirst = (needs: Need[]): Need[] => needs.filter((n) => n.kind === 'recurring').sort((a, b) => needCruise(b) - needCruise(a));

/**
 * Ce qui porte la dotation de ces besoins récurrents à `total` par période : le plus lourd seul change
 * (D28). Quand les autres dépassent déjà `total`, il tombe à zéro et le suivant baisse à son tour ; à zéro,
 * tous s'arrêtent. Rend les seuls besoins qui changent, avec leur nouveau montant.
 */
export function spreadRecurring(needs: Need[], total: Cents): Array<{ need: Need; amount: Cents }> {
  const sorted = heaviestFirst(needs);
  let delta = total - sorted.reduce((s, n) => s + needCruise(n), 0);
  const out: Array<{ need: Need; amount: Cents }> = [];
  for (const need of sorted) {
    if (delta === 0) break;
    const cruise = needCruise(need);
    const change = Math.max(delta, -cruise);
    if (change === 0) continue;
    out.push({ need, amount: recurringAmount(need, cruise + change) });
    delta -= change;
  }
  return out;
}
