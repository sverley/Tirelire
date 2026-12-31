/** Le fichier inventé du point 14 de #1045 (D84) : un cas par tirelire. La date de lecture est le 20 septembre 2026. */
import { emptyLedger, euros, type Ledger, type Need, type Operation } from '../src/index.js';

const OUVERTURE = '2026-05-01';
const PAR_PERIODE = { interval: 1, unit: 'month' as const, anchorDate: OUVERTURE };

export const NOM_LONG = 'Cadeaux, anniversaires et invitations de toute la famille élargie';

export function enCours1045(options: { aClasser?: boolean } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  for (const [id, name, kind] of [['acc-principal', 'Compte courant', 'principal'], ['vieux', 'Compte jardin', 'courant'], ['demi', 'Compte transport', 'courant']] as const)
    l.accounts.push({ id, name, kind, openingBalance: euros(3000), openingDate: OUVERTURE });

  const tirelire = (id: string, name: string, montant: number, categorie = true) => {
    l.tirelires.push({ id, name, placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: OUVERTURE });
    l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount: euros(montant), periodicity: PAR_PERIODE, priority: 10 } as Need);
    if (categorie) l.categories.push({ id: `c-${id}`, name: `Dépenses ${name}`, nature: 'expense', tirelireId: id });
  };
  /** Une opération importée ; `tirelire` l'y rattache, `categorie` seule la laisse à rattacher, aucune la laisse à classer. */
  const depense = (date: string, montant: number, range: { tirelire?: string; categorie?: string } = {}, plus: Partial<Operation> = {}) => {
    const id = `op-${l.operations.length}`;
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id, normalizedLabel: id, amount: euros(-montant), state: 'untreated', ...plus } as Operation);
    const categorie = range.categorie ?? range.tirelire;
    if (categorie) l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, categoryId: `c-${categorie}`, ...(range.tirelire ? { tirelireId: range.tirelire } : {}) });
  };

  tirelire('courses', 'Courses', 400);
  depense('2026-09-18', 150, { tirelire: 'courses' });
  tirelire('sorties', 'Sorties', 100);
  depense('2026-09-08', 180, { tirelire: 'sorties' });
  tirelire('sante', 'Santé', 50);
  depense('2026-08-12', 20, { tirelire: 'sante' });
  tirelire('maison', 'Maison', 200);
  depense('2026-09-03', 50, { tirelire: 'maison' });
  depense('2026-09-04', 300, { tirelire: 'maison' }, { oneOff: true });
  tirelire('habits', 'Habits', 80);
  depense('2026-09-05', -30, { tirelire: 'habits' });
  tirelire('loisirs', 'Loisirs', 120);
  depense('2026-09-06', 40, { tirelire: 'loisirs' });
  depense('2026-09-07', 25, { categorie: 'loisirs' });
  tirelire('jardin', 'Jardin', 60);
  depense('2026-08-20', 15, { tirelire: 'jardin' }, { accountId: 'vieux' });
  tirelire('transport', 'Transport', 90);
  depense('2026-09-05', 35, { tirelire: 'transport' }, { accountId: 'demi' });
  // Récurrent et échéance : pas de ligne. Récurrent sans catégorie ni dépense : pas de ligne.
  tirelire('auto', 'Voiture', 70);
  l.needs.push({ id: 'b-auto-2', tirelireId: 'auto', kind: 'dueDate', amount: euros(600), periodicity: { interval: 12, unit: 'month', anchorDate: '2027-03-01' }, priority: 10 } as Need);
  depense('2026-09-09', 10, { tirelire: 'auto' });
  tirelire('rien', 'Rien encore', 30, false);
  // La dotation passe de 300 à 200 € au 1er septembre : « Train de vie à tenir » la lit.
  tirelire('train', 'Restaurants', 300);
  const avant = l.needs.at(-1)!;
  avant.activeTo = '2026-08-31';
  l.needs.push({ ...avant, id: 'b-train-2', amount: euros(200), activeFrom: '2026-09-01', activeTo: undefined } as unknown as Need);
  delete l.needs.at(-1)!.activeTo;
  for (const mois of ['05', '06', '07', '08']) depense(`2026-${mois}-10`, 290, { tirelire: 'train' });
  depense('2026-09-10', 120, { tirelire: 'train' });
  tirelire('cadeaux', NOM_LONG, 1234.56);
  depense('2026-09-11', 1100.5, { tirelire: 'cadeaux' });

  if (options.aClasser) depense('2026-09-12', 33);
  return l;
}
