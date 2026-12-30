/** Le chiffre d'une liste (D110), lu au cœur, en mots ; rien ne se calcule ici (D89). */
import type { ListFigure, ListTotal } from '@tirelire/core';
import { money } from '../format';

const TOTAL: Record<NonNullable<ListTotal['of']>, (montant: string) => string> = {
  income: (m) => `entrées ${m}`,
  expense: (m) => `sorties ${m}`,
  setAside: (m) => `mis de côté ${m}`,
  takenBack: (m) => `repris ${m}`,
  averagePerPeriod: (m) => `${m} par période en moyenne`,
  refundedPerPeriod: (m) => `${m} remboursés par période en moyenne`,
};

const total = (t: ListTotal) => (t.of ? TOTAL[t.of](money(t.amount)) : money(t.amount));

/** « 12 échéances ». */
export const nombre = (n: number, [un, plusieurs]: readonly [string, string]): string => `${n || 'Aucun'} ${n > 1 ? plusieurs : un}`;

/** « 12 échéances · 3 400,00 € », avec les lignes sans montant et celles à surveiller. */
export function chiffreEnMots(f: ListFigure, noms: readonly [string, string]): string {
  const compte = [nombre(f.count, noms), ...f.totals.map(total)].join(' · ');
  return `${compte}${f.withoutAmount ? `, dont ${f.withoutAmount} sans montant` : ''}${f.watch ? ` · ${f.watch} seulement à surveiller` : ''}`;
}

/** Ce que la poignée d'un repli ouvre : « Voir les 12 échéances ». */
export const poignee = (n: number, noms: readonly [string, string]): string => `Voir ${n > 1 ? 'les ' : ''}${nombre(n, noms)}`;
