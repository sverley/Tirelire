/** Des données inventées (D84) où paraissent tous les graphiques du Plan et du Bilan (#475), pour les tests du besoin. */
import { IncomeChargesSection, budgetPeriodContaining, type ISODate, type Ledger } from '@tirelire/core';
import { JOUR, pireCas, tousLesBlocs } from './rapport-629-donnees.js';

export { JOUR };

/** Un matelas sur la tirelire de l'assurance, un revenu saisonnier déclaré, et trois niveaux de catégories de plus. */
function completer(l: Ledger, long = ''): Ledger {
  l.settings = { ...l.settings, principalCushion: 0 };
  l.needs.push({ id: 'b-matelas', tirelireId: 'voiture', kind: 'buffer', name: `Matelas${long}`, amount: 90000, periodicity: { interval: 12, unit: 'month', anchorDate: '2031-01-01' as ISODate }, priority: 15 });
  let n = 0;
  const cible = {
    ledger: l,
    asOf: JOUR,
    upsert: (k: keyof Ledger, row: { id: string }) => {
      const table = l[k] as unknown as Array<{ id: string }>;
      const i = table.findIndex((x) => x.id === row.id);
      if (i < 0) table.push(row);
      else table[i] = row;
    },
    remove: () => {},
    newId: () => `saison-${++n}`,
    mainAccountId: () => 'acc-principal',
    periodStart: () => budgetPeriodContaining(JOUR as ISODate, 1).start,
  };
  const ajoute = new IncomeChargesSection(cible as never).ajouter('income', { name: `Location d’été${long}`, amount: undefined, accountId: 'acc-principal', seasonal: true, annualTotal: 600000, months: [5, 6, 7] });
  if (!ajoute.ok) throw new Error('la saison ne se déclare pas');
  for (const [i, parent] of [[1, 'loyer'], [2, 'sous-1'], [3, 'sous-2']] as const) {
    l.categories.push({ id: `sous-${i}`, name: `Sous-catégorie ${i}${long}`, nature: 'expense', parentId: parent });
    l.operations.push({ ...l.operations.find((o) => o.id === 'loyer-04')!, id: `sous-${i}`, date: `2031-04-1${i}`, amount: -30000 * i, label: `ACHAT ${i}`, normalizedLabel: `ACHAT ${i}` });
    delete l.operations.at(-1)!.plannedFlowId;
    delete l.operations.at(-1)!.plannedDate;
    l.subOperations.push({ id: `sous-${i}/0`, operationId: `sous-${i}`, categoryId: `sous-${i}`, share: { kind: 'variable' } });
  }
  return l;
}

export const complet = () => completer(tousLesBlocs());
/** Les mêmes, sous des noms longs, de gros montants et sept ans d'histoire : 84 périodes. */
export const completEtLong = () => completer(pireCas(), ' de la maison familiale et de ses dépendances anticonstitutionnellement');
