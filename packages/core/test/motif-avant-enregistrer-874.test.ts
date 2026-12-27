/** Tests du codeur pour #874, après le retour d'audit. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { alive, alsoRecognizedSays, euros, flowFromOperations, normalizeLabel, orderPatternReading } from '../src/index.js';
import { AS_OF, LIVRET, PRINCIPAL, baseVide, ecrireLeBudget } from './parcours.js';

describe('[niveau 4] #874 · 2 — une opération qu’un autre ordre emporte', () => {
  it('« un autre ordre, enregistré depuis le dernier import, l’emporte » : le compte est nommé', async () => {
    const store = await baseVide('874-autre');
    ecrireLeBudget(store);
    const op = (id: string, label: string) => ({ id, accountId: PRINCIPAL, date: '2026-09-02', amount: -euros(100), label, normalizedLabel: normalizeLabel(label), origin: 'imported' as const, state: 'untreated' as const });
    store.upsert('operations', op('a', 'VIR MOTIF: EPARGNE'));
    store.upsert('operations', op('b', 'VIR MOTIF: EPARGNE LONGUE'));
    store.upsert('accounts', { id: 'autre', name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' });
    store.upsert('plannedFlows', { id: 'o-autre', name: 'Vers autre', kind: 'transfer', amount: -euros(10), accountId: PRINCIPAL, counterpartAccountId: 'autre', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, dateWindowDays: 5, labelPattern: 'EPARGNE LONGUE' });
    const l = store.load();
    const flux = { ...flowFromOperations(l, ['a'], AS_OF, 'x')!.flow, counterpartAccountId: LIVRET, kind: 'transfer' as const, labelPattern: 'EPARGNE' };
    const [lu] = orderPatternReading(l, flux, ['a']).others;
    expect(lu).toMatchObject({ becomesTransfer: false, otherAccount: { id: 'autre', name: 'Autre' } });
    const dit = alsoRecognizedSays(lu!, alive(l.accounts).find((a) => a.id === LIVRET)!.name);
    expect(dit).toContain('vers « Autre »');
    expect(dit).not.toContain('resterait');
  });
});
