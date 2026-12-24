/** Un foyer inventé (D84) pour les tests de #566 : des catégories jusqu'au quatrième niveau, un budget, et six mois d'opérations. */
import { emptyLedger, euros, type Ledger, type Operation, type SubOperation } from '../src/index.js';

export const JOUR = '2026-09-06';
export const MOIS = ['03', '04', '05', '06', '07', '08'];

/**
 * « Logement » > « Énergie » > « Électricité » > « Chauffage », et « Eau » sous « Logement » : les deux premières
 * partagent la tirelire « Maison ». « Vie courante » > « Marché », liée à « Courses », sans aucune dépense. Une boucle
 * de deux catégories (« Gauche », « Droite »), dont l'une a une sous-catégorie hors de la boucle, sauf avec `boucle` à
 * faux : un fichier qui en porte une ne s'ouvre pas.
 */
export function foyer(boucle = true): Ledger {
  const l = emptyLedger({ principalCushion: 0, periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte des essais', kind: 'principal', openingBalance: 100000, openingDate: '2026-02-28' });
  for (const [id, name, amount] of [['t-maison', 'Maison', 80], ['t-courses', 'Courses', 600]] as const) {
    l.tirelires.push({ id, name, placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-03-01' });
    l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount: euros(amount), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-03-01' }, priority: 10 });
  }
  l.categories.push(
    { id: 'chauffage', name: 'Chauffage', nature: 'expense', parentId: 'electricite' },
    { id: 'eau', name: 'Eau', nature: 'expense', parentId: 'logement' },
    { id: 'electricite', name: 'Électricité', nature: 'expense', parentId: 'energie' },
    { id: 'energie', name: 'Énergie', nature: 'expense', parentId: 'logement', tirelireId: 't-maison' },
    { id: 'logement', name: 'Logement', nature: 'expense', tirelireId: 't-maison' },
    { id: 'vie', name: 'Vie courante', nature: 'expense' },
    { id: 'marche', name: 'Marché', nature: 'expense', parentId: 'vie', tirelireId: 't-courses' },
    { id: 'paie', name: 'Paie', nature: 'income' },
    { id: 'prime', name: 'Prime', nature: 'income', parentId: 'paie' },
    // Sous une catégorie d'une autre nature : au premier niveau.
    { id: 'egaree', name: 'Égarée', nature: 'expense', parentId: 'paie' },
    { id: 'gauche', name: 'Gauche', nature: 'expense', ...(boucle ? { parentId: 'droite' } : {}) },
    { id: 'droite', name: 'Droite', nature: 'expense', ...(boucle ? { parentId: 'gauche' } : {}) },
    { id: 'pendue', name: 'Pendue', nature: 'expense', parentId: 'gauche' },
  );
  for (const m of MOIS) {
    // Une opération ventilée entre la parente et deux de ses descendantes.
    poser(l, `facture-${m}`, `2026-${m}-05`, -100, ['logement', 20], ['electricite', 50], ['eau', 30]);
    poser(l, `radiateur-${m}`, `2026-${m}-06`, -10, ['chauffage', 10]);
    poser(l, `gauche-${m}`, `2026-${m}-07`, -9, ['gauche', 4], ['pendue', 5]);
    poser(l, `droite-${m}`, `2026-${m}-08`, -3, ['droite', 3]);
    poser(l, `egaree-${m}`, `2026-${m}-09`, -2, ['egaree', 2]);
    poser(l, `paie-${m}`, `2026-${m}-02`, 2000, ['paie', -1900], ['prime', -100]);
  }
  return l;
}

/** Une opération classée, ses parts en euros dépensés, chacune sur sa catégorie. */
export function poser(l: Ledger, id: string, date: string, montant: number, ...parts: Array<[string, number, Partial<SubOperation>?]>): Operation {
  const op: Operation = { id, accountId: 'acc-principal', origin: 'imported', date, label: id.toUpperCase(), normalizedLabel: id.toUpperCase(), amount: euros(montant), state: 'locked' };
  l.operations.push(op);
  parts.forEach(([categoryId, depense, plus], i) => l.subOperations.push({ id: `${id}/${i}`, operationId: id, categoryId, share: { kind: 'fixed', amount: euros(-depense) }, ...plus }));
  return op;
}
