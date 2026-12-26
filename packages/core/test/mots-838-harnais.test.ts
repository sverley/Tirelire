/**
 * Harnais d'audit de #838 au cœur : points 1 (niveau 3, des mots) et 2 (niveau 2, un nombre faux). Tests du
 * codeur, retenus. À l'écran : `apps/web/test/mots-838-ecran-harnais.test.ts`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, lignesDOperations, missingFlowAlerts, parseCsv, readAlerts, type Ledger, type Operation, type PlannedFlow } from '../src/index.js';

const op = (id: string, date: string, amount: number): Operation => ({ id, accountId: 'cc', origin: 'imported', date, label: id, normalizedLabel: id, amount, state: 'untreated' });
const flux = (id: string, name: string, kind: PlannedFlow['kind'], amount: number): PlannedFlow => ({
  id, name, kind, amount, accountId: 'cc', ...(kind === 'transfer' ? { counterpartAccountId: 'livret' } : {}),
  periodicity: { interval: 1, unit: 'month', anchorDate: '2026-11-05' }, dateWindowDays: 3,
});

function exemple(...plus: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-11-01' });
  l.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-11-01' });
  l.plannedFlows.push(flux('assurance', 'Assurance', 'fixedCharge', -euros(60)), flux('salaire', 'Salaire', 'income', euros(1500)), flux('ordre', 'Vers le livret', 'transfer', -euros(100)));
  l.operations.push(op('fin', '2026-11-20', -euros(5)), ...plus);
  return l;
}

describe('[niveau 3] #838, point 1 : une charge se paie', () => {
  it('[niveau 3] une charge n’est pas encore payée ; un revenu et un virement ne sont pas reçus', () => {
    const lus = new Map(missingFlowAlerts(exemple(), '2026-11-20', '2026-11-01').map((m) => [m.flowId, m]));
    expect(lus.get('assurance')!.message).toMatch(/^« Assurance », attendu le 5 nov.*n’est pas encore payé : sa fenêtre s’est close le 8 nov/);
    for (const id of ['salaire', 'ordre']) {
      expect(lus.get(id)!.message).toContain('n’est pas reçu :');
    }
  });

  it('[niveau 3] la reprise à confirmer le dit de même', () => {
    const l = exemple({ ...op('prel', '2026-11-06', -euros(60)), label: 'PRLV', normalizedLabel: 'PRLV' });
    const message = readAlerts(l, { today: '2026-11-20' }, ['matchProposal'])[0]?.message;
    expect(message).toContain('« Assurance » du 5 nov');
    expect(message).toContain('n’est pas encore payé');
  });
});

describe('[niveau 2] #838, point 2 : les lignes lues sont celles des opérations', () => {
  it('[niveau 2] ni le titre, ni l’en-tête, ni les vides ; une illisible compte', () => {
    const rows = parseCsv('Relevé\n\nDate;Libellé;Montant\n05/11/2026;A;-1\n31/02/2026;B;-2\n\n05/11/2026;C;-3\n');
    expect(lignesDOperations(rows, { headerRow: 1 })).toBe(3);
    expect(lignesDOperations([['Date'], ['', ''], ['x']], { headerRow: 0 })).toBe(1);
  });
});
