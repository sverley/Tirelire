/** Le fichier inventé du point 14 de #1044 (D84) : un cas par compte et par tirelire. */
import { emptyLedger, euros, type Ledger } from '../src/index.js';
import { operation } from './rapport-628-foyer.js';

/** La date de lecture ; les périodes sont les mois civils : le premier jour est au plus tôt le 1er avril. */
export const LECTURE = '2031-05-15';
const TOT = '2030-12-31';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

export function dansLeTemps(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  const compte = (id: string, name: string, solde?: number, openingDate = TOT) =>
    l.accounts.push({ id, name, kind: id === 'acc-principal' ? 'principal' : 'courant', ...(solde === undefined ? {} : { openingBalance: euros(solde), openingDate }) });
  // Suivi, relevé arrêté au 10 mai, une opération prévue du 11 encore attendue.
  compte('acc-principal', 'Compte principal', 1000);
  // Passe sous zéro dans le prévu.
  compte('juste', 'Compte des sorties et des dépenses de la maison de famille', 200);
  // Son solde réel est passé sous zéro en avril.
  compte('rouge', 'Compte passé en rouge', 100);
  // Solde initial après le début de la période précédente.
  compte('neuf', 'Compte ouvert en avril', 500, '2031-04-20');
  // Sans solde initial, aux opérations importées.
  compte('releve', 'Compte sans solde saisi');
  compte('inconnu', 'Compte au solde inconnu');
  // De mouvement que dans le réel.
  compte('reel', 'Compte au repos', 300);
  compte('dormant', 'Compte sans mouvement', 50);
  compte('livret', 'Livret', 2000);

  const op = (id: string, accountId: string, date: string, montant: number, tirelireId?: string, origin: 'manual' | 'imported' = 'manual') => {
    l.operations.push(operation(id, date, euros(montant), { accountId, origin }));
    if (tirelireId) l.subOperations.push({ id: `${id}/0`, operationId: id, tirelireId, share: { kind: 'variable' } });
  };
  op('p-1', 'acc-principal', '2031-03-20', 800, undefined, 'imported');
  op('p-2', 'acc-principal', '2031-04-12', -120.5, 'courses', 'imported');
  op('p-3', 'acc-principal', '2031-04-12', -30, undefined, 'imported');
  op('p-4', 'acc-principal', '2031-05-10', -45.25, 'courses', 'imported');
  op('p-5', 'acc-principal', '2031-05-28', -60, 'courses');
  op('j-1', 'juste', '2031-04-18', -50);
  op('r-1', 'rouge', '2031-04-10', -250);
  op('r-2', 'rouge', '2031-05-02', 400);
  op('n-1', 'neuf', '2031-05-03', -20);
  op('n-2', 'neuf', '2031-06-20', -35);
  op('s-1', 'releve', '2031-04-07', 700, undefined, 'imported');
  op('s-2', 'releve', '2031-05-06', -90, undefined, 'imported');
  op('i-1', 'inconnu', '2031-05-06', -10);
  op('t-1', 'reel', '2031-04-22', -10);
  // Un aller-retour du même jour ne fait pas bouger le solde.
  op('t-2', 'reel', '2031-04-25', -5);
  op('t-3', 'reel', '2031-04-25', 5);
  op('v-1', 'livret', '2031-04-15', -75, 'voyage');
  op('v-2', 'acc-principal', '2031-05-05', -25, 'voyage', 'imported');
  op('v-3', 'livret', '2031-05-20', -40, 'voyage');

  const tirelire = (id: string, name: string, soldes: Array<[string, number]>, openingDate = TOT, sansReport = false) =>
    l.tirelires.push({ id, name, placement: [{ accountId: soldes[0]?.[0] ?? 'acc-principal', share: { kind: 'variable' } }], openingBalances: soldes.map(([accountId, m]) => ({ accountId, amount: euros(m) })), openingDate, ...(sansReport ? { rollover: [{ mode: 'none' as const }] } : {}) });
  // Dotée le 1er, dépensée, libérée en fin de période.
  tirelire('courses', 'Courses', [], TOT, true);
  l.needs.push({ id: 'b-courses', tirelireId: 'courses', kind: 'recurring', amount: euros(300), periodicity: mensuel('2031-01-01'), priority: 10 });
  // Sur deux comptes.
  tirelire('voyage', 'Voyage au long cours avec toute la famille', [['livret', 600], ['acc-principal', 100]]);
  // En manque dans le prévu.
  tirelire('panne', 'Panne', [['livret', 80]]);
  // Ouverte dans la période où l'on lit.
  tirelire('neuve', 'Toute neuve', [['livret', 40]], '2031-05-08');
  op('w-1', 'livret', '2031-05-12', -15, 'neuve');
  // Rien n'y bouge.
  tirelire('dort', 'Endormie', [['livret', 100]]);

  const charge = { kind: 'fixedCharge' as const, dateWindowDays: 2 };
  l.plannedFlows.push(
    { ...charge, id: 'f-attendue', name: 'Abonnement', accountId: 'acc-principal', amount: euros(-55), periodicity: mensuel('2031-05-11'), action: {} },
    { ...charge, id: 'f-juste', name: 'Assurance', accountId: 'juste', amount: euros(-300), periodicity: mensuel('2031-05-25'), action: {} },
    { ...charge, id: 'f-panne', name: 'Réparation', accountId: 'livret', amount: euros(-130), periodicity: mensuel('2031-05-22'), action: { tirelireId: 'panne' } },
  );
  return l;
}
