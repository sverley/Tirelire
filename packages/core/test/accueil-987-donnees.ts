/**
 * Le fichier inventé du point 7 de #987 : une tirelire et un compte en manque (et une seconde tirelire, à une date
 * plus lointaine), deux comptes au solde inconnu, des opérations non traitées, un virement à confirmer et un
 * point à ajuster. La date de lecture est celle de l'exemple.
 */
import { emptyLedger, normalizeLabel, type Ledger, type Operation } from '../src/index.js';

const OUVERTURE = '2026-08-01';

const op = (id: string, accountId: string, date: string, amount: number, label: string, origin: Operation['origin'] = 'imported'): Operation => ({
  id, accountId, origin, date, amount, label, normalizedLabel: normalizeLabel(label), state: 'untreated',
});

export function fichierInvente(): Ledger {
  const l = emptyLedger();
  l.accounts.push(
    { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 100_000, openingDate: OUVERTURE },
    { id: 'c2', name: 'Livret au nom assez long pour tenir sur deux lignes', kind: 'epargne', openingBalance: 1_234_567, openingDate: OUVERTURE },
    { id: 'c3', name: 'Carte', kind: 'courant', openingBalance: -5_000, openingDate: OUVERTURE },
    { id: 'c4', name: 'Compte sans solde', kind: 'courant' },
    { id: 'c5', name: 'Autre compte sans solde', kind: 'courant' },
  );
  const tirelire = (id: string, name: string, amount: number) =>
    l.tirelires.push({ id, name, placement: [{ accountId: 'c2', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'c2', amount }], openingDate: OUVERTURE });
  tirelire('t1', 'Vacances', 120_000);
  tirelire('t2', 'Impôts', 5_000);
  tirelire('t3', 'Voiture et ses réparations imprévues', -12_345);
  l.operations.push(
    // Saisie à venir : la tirelire « Impôts » passe sous zéro le 20 septembre.
    op('o1', 'c2', '2026-09-20', -9_000, 'Acompte', 'manual'),
    op('o2', 'acc-principal', '2026-09-01', -4_250, 'CB BOULANGERIE'),
    op('o3', 'acc-principal', '2026-09-02', -20_000, 'VIR VERS LIVRET'),
    op('o4', 'c2', '2026-09-02', 20_000, 'VIR DU COURANT'),
  );
  l.subOperations.push({ id: 's1', operationId: 'o1', tirelireId: 't2', share: { kind: 'variable' } });
  return l;
}
