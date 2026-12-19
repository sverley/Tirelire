// @vitest-environment jsdom
/**
 * Harnais d'audit de #481 — l'écran Opérations : le signal d'un double rapprochement, le choix de celle qui
 * garde le rapprochement, et la raison d'un refus (point 5 du « Fait quand »). Tests du codeur retenus, au
 * niveau 2 comme ceux du cœur (deux tests du même besoin ont le même niveau, D83) ; sans navigateur :
 * l'application montée sous jsdom. Le calcul est au cœur : `packages/core/test/rapprochement-unique-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, attendre, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const CC = 'acc-principal';

function op(o: Partial<Operation> & Pick<Operation, 'id' | 'date' | 'amount'>): Operation {
  const label = o.label ?? 'LOYER';
  return { accountId: CC, origin: 'imported', label, normalizedLabel: label, state: 'untreated', ...o };
}

function budget(...ops: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte courant', kind: 'principal', openingBalance: euros(2000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'f-loyer', name: 'Loyer', kind: 'fixedCharge', accountId: CC, amount: -euros(700), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' }, dateWindowDays: 3, labelPattern: 'LOYER' });
  l.operations.push(...ops);
  return l;
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await allerA('Opérations');
  await rendu();
}

const x = (extra: Partial<Operation> = {}) => op({ id: 'x', date: '2026-10-05', amount: -euros(700), label: 'LOYER OCTOBRE', state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05', ...extra });
const y = (extra: Partial<Operation> = {}) => op({ id: 'y', date: '2026-10-06', amount: -euros(690), label: 'VIR PROPRIO', state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05', ...extra });
const bloc = () => document.querySelector<HTMLElement>('[data-double-rapprochement]');

describe('[niveau 2] #481 · 3. l\'écran Opérations signale le double rapprochement et laisse choisir', () => {
  it('le signal dit l\'occurrence et chaque opération ; « Garder celle-ci » défait l\'autre, et le signal disparaît', async () => {
    await ouvrirSur(budget(x(), y()));
    await attendre(() => !!bloc(), 'le signal');
    const texte = t(bloc());
    expect(texte).toMatch(/Loyer.*5 oct\. 2026/);
    expect(texte).toContain('LOYER OCTOBRE');
    expect(texte).toContain('VIR PROPRIO');
    const garder = tous<HTMLButtonElement>('button', bloc()!).filter((b) => t(b) === 'Garder celle-ci');
    expect(garder).toHaveLength(2);
    await presser(garder[0]!);
    await attendre(() => !bloc(), 'la fin du signal');
    const l = projet();
    expect(l.operations.find((o) => o.id === 'x')!.plannedFlowId).toBe('f-loyer');
    expect(l.operations.find((o) => o.id === 'y')!.plannedFlowId).toBeUndefined();
  });

  it('sans double rapprochement, aucun signal', async () => {
    await ouvrirSur(budget(x()));
    expect(bloc()).toBeNull();
  });
});

describe('[niveau 2] #481 · 1. l\'écran affiche la raison d\'un refus', () => {
  it('accepter une proposition affichée avant qu\'une autre opération rapproche l\'occurrence : refusé, la raison paraît', async () => {
    await ouvrirSur(budget(op({ id: 'y', date: '2026-10-06', amount: -euros(700), label: 'LOYER PROPRIO' }), op({ id: 'x', date: '2026-10-05', amount: -euros(700), label: 'LOYER OCTOBRE' })));
    const ligne = tous<HTMLElement>('main button.label').find((r) => t(r).includes('LOYER PROPRIO'));
    expect(ligne, 'la ligne de y').toBeTruthy();
    await presser(ligne!);
    const bouton = tous<HTMLButtonElement>('button').find((b) => /^Reprendre l’opération prévue « Loyer »/.test(t(b)));
    expect(bouton, 'la proposition').toBeTruthy();
    // Une synchronisation rapproche l'occurrence par x, sans que l'écran ait eu le temps de se mettre à jour.
    const porteur = app.ledger.operations.find((o) => o.id === 'x')!;
    app.applyPatch({ operations: [{ ...porteur, state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05' }], subOperations: [] });
    bouton!.click();
    await rendu();
    await attendre(() => !!document.querySelector('[data-refus-rapprochement]'), 'la raison du refus');
    expect(t(document.querySelector('[data-refus-rapprochement]'))).toMatch(/5 oct\. 2026.*LOYER OCTOBRE.*700/);
    expect(projet().operations.find((o) => o.id === 'y')!.plannedFlowId).toBeUndefined();
  });
});
