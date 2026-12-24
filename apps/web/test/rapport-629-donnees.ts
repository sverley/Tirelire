/** Des données inventées (D84) qui font paraître les treize blocs du rapport (#629), pour ses tests d'écran et de navigateur. */
import type { Ledger, ReportPattern } from '@tirelire/core';
import { JOUR, enPlace, foyer, operation, part } from '../../../packages/core/test/rapport-628-foyer.js';

export { JOUR, enPlace };

/** Le foyer du rapport au cœur, plus ce qui lui manque : une marge sous le coussin, un virement à confirmer, un compte au solde inconnu, neuf catégories dont une remboursée. */
export function tousLesBlocs(): Ledger {
  const l = foyer() as unknown as Ledger;
  l.settings = { ...l.settings, principalCushion: 9_000_000 };
  l.operations.push(
    operation('a-debit', '2031-05-06', -4200, { state: 'untreated', label: 'VIREMENT' }),
    operation('a-credit', '2031-05-07', 4200, { accountId: 'reserve', state: 'untreated', label: 'VIREMENT' }),
  );
  l.accounts.push({ id: 'inconnu', name: 'Compte sans solde', kind: 'epargne' } as Ledger['accounts'][number]);
  l.tirelires.push({ id: 'projet', name: 'Projet', placement: [{ accountId: 'inconnu', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2031-01-01' });
  l.needs.push({ id: 'b-projet', tirelireId: 'projet', kind: 'goal', amount: 100000, monthlyAmount: 5000, priority: 40 });
  for (let i = 1; i <= 8; i++) {
    l.categories.push({ id: `cat-${i}`, name: `Dépense ${i}`, nature: 'expense' });
    const montant = i === 8 ? 1500 : -1000 * i;
    l.operations.push(operation(`divers-${i}`, '2031-03-14', montant));
    l.subOperations.push(part(`divers-${i}`, 0, { categoryId: `cat-${i}` }));
  }
  return l;
}

/** Les mêmes, sous des noms longs, de gros montants et sept ans d'histoire. */
export function pireCas(): Ledger {
  const l = tousLesBlocs();
  for (const x of [...l.accounts, ...l.tirelires, ...l.categories, ...l.plannedFlows]) x.name = `${x.name} de la maison familiale et de ses dépendances anticonstitutionnellement`;
  l.operations.push(operation('ancien', '2024-06-10', -123456789, { transferAccountId: 'livret' }), operation('vieux', '2024-06-12', -98765432));
  l.subOperations.push(part('ancien', 0, { tirelireId: 'voyage' }), part('vieux', 0, { categoryId: 'maison' }));
  return l;
}

export const patron = (id: string, blocks: ReportPattern['blocks'], plus: Partial<ReportPattern> = {}): ReportPattern => ({ id, name: `Patron ${id}`, description: `La phrase du patron ${id}.`, blocks, ...plus });
