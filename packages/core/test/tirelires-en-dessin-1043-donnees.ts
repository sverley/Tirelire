/** Le fichier inventé du point 15 de #1043 (D84) : un cas par tirelire. La date de lecture est celle de l'exemple. */
import { emptyLedger, euros, type Ledger, type Need } from '../src/index.js';

const OUVERTURE = '2026-08-01';
const AN = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });

export function enDessin(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(2000), openingDate: OUVERTURE },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: euros(9000), openingDate: OUVERTURE },
  );
  const tirelire = (id: string, name: string, solde: number) =>
    l.tirelires.push({ id, name, placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'livret', amount: euros(solde) }], openingDate: OUVERTURE });
  const besoin = (id: string, tirelireId: string, kind: Need['kind'], amount: number | undefined, plus: Partial<Need> = {}) =>
    l.needs.push({ id, tirelireId, kind, ...(amount === undefined ? {} : { amount: euros(amount) }), priority: 10, ...plus } as Need);

  // En manque à une date lointaine ; aucune période ne le dit encore.
  tirelire('impots', 'Impôts', 400);
  besoin('b-impots', 'impots', 'dueDate', 1200, { periodicity: AN('2026-12-15') });
  // Sans manque : tout est réuni.
  tirelire('assurance', 'Assurance', 600);
  besoin('b-assurance', 'assurance', 'dueDate', 600, { periodicity: AN('2027-03-05') });
  // Révisée à la baisse (D51) : la version en vigueur retient plus que ce que la suivante demande.
  tirelire('noel', 'Noël', 900);
  besoin('b-noel', 'noel', 'dueDate', 800, { periodicity: AN('2026-12-20'), activeTo: '2026-10-31' });
  besoin('b-noel-2', 'noel', 'dueDate', 500, { periodicity: AN('2026-12-20'), activeFrom: '2026-11-01' });
  // Deux échéances et un objectif.
  tirelire('voyages', 'Voyages', 1000);
  besoin('b-hiver', 'voyages', 'dueDate', 700, { name: 'Hiver', periodicity: AN('2027-02-10') });
  besoin('b-ete', 'voyages', 'dueDate', 24000, { name: 'Printemps', periodicity: AN('2027-03-01') });
  besoin('b-tour', 'voyages', 'goal', 5000, { name: 'Tour du monde', monthlyAmount: euros(50) });
  // Un nom long, qui n'est pas celui de la tirelire, et de gros montants.
  tirelire('maison', 'Maison de famille et dépendances', 1234.56);
  besoin('b-maison', 'maison', 'dueDate', 123456.78, { name: 'Entretien de la chaudière, ramonage et ravalement de la façade', periodicity: AN('2027-05-20') });
  besoin('b-maison-2', 'maison', 'dueDate', 0, { name: 'Sans montant', periodicity: AN('2027-06-20') });
  // En manque dans la période en cours, à la date de l'échéance que son flux paie.
  tirelire('toiture', 'Toiture', 300);
  besoin('b-toiture', 'toiture', 'dueDate', 1000, { periodicity: AN('2026-09-20') });
  l.plannedFlows.push({ id: 'f-toiture', name: 'Couvreur', kind: 'dueDate', amount: euros(-1000), accountId: 'livret', action: { tirelireId: 'toiture' }, periodicity: AN('2026-09-20'), dateWindowDays: 3, activeFrom: OUVERTURE });
  // Un besoin récurrent seul ; un objectif sans montant ; un objectif, et une dépense unique que deux lectures disent.
  tirelire('courses', 'Courses', 150);
  besoin('b-courses', 'courses', 'recurring', 300, { periodicity: { interval: 1, unit: 'month', anchorDate: OUVERTURE } });
  tirelire('reves', 'Rêves', 50);
  besoin('b-reves', 'reves', 'goal', undefined);
  tirelire('velo', 'Vélo', 350);
  besoin('b-velo', 'velo', 'goal', 800, { monthlyAmount: euros(20) });
  tirelire('mariage', 'Mariage', 250);
  besoin('b-mariage', 'mariage', 'dueDate', 3000, { periodicity: AN('2027-09-01'), activeTo: '2027-09-01' });
  return l;
}
