// @vitest-environment jsdom
/**
 * Harnais d'audit de #666 — points 4, 5 et 10 à l'écran : un rattrapage accepté sur une
 * tirelire sans besoin se montre au Plan et au budget par période, au nom de la tirelire, « lissage
 * décidé », sans croisière ni nombre de besoins.
 */
import { describe, expect, it } from 'vitest';
import { acceptAdjustment, emptyLedger, euros } from '@tirelire/core';
import { JOUR, allerA, app, ouvrirLApplication, rendu, t, tous } from './ecran';

describe('[niveau 2] #666 · la ligne propre à la tirelire, à l’écran', () => {
  it('au Plan de la période suivante, et dans le détail de cette période', async () => {
    const l = emptyLedger();
    l.accounts = [{ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-07-01' }];
    l.tirelires.push({ id: 't', name: 'Voiture', openingDate: '2026-07-01', openingBalances: [{ accountId: 'acc-principal', amount: -euros(500) }], placement: [], rollover: [{ mode: 'unlimited' }] });
    l.plannedFlows.push({ id: 's', name: 'Salaire', kind: 'income', amount: euros(400), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-07-02' }, dateWindowDays: 5 });
    const w = acceptAdjustment(l, JOUR, { kind: 'deficitCatchUp', tirelireId: 't' });
    l.operations.push(...w.patch.operations);
    l.subOperations.push(...w.patch.subOperations);
    l.adjustmentAnswers.push(w.answer);
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    await allerA('Plan');
    const carte = () => tous('[data-periode]')[1]!;
    expect(t(carte())).toContain('À mettre de côté500,00 €');
    expect(t(carte())).toContain('« Voiture » n’est couverte qu’en partie par les revenus');
    const bouton = tous('button', carte()).find((b) => t(b) === 'Détail')!;
    bouton.click();
    await rendu();
    expect(t(carte())).toContain('Voiture lissage décidé · à mettre de côté 500,00 € · couvert 400,00 €');
    expect(t(carte())).not.toContain('objectif');
    const octobre = tous<HTMLButtonElement>('button').find((b) => /oct/i.test(t(b)));
    expect(octobre, tous('button').map(t).join(' | ')).toBeTruthy();
    octobre!.click();
    await rendu();
    const ligne = tous('.row').find((r) => t(r).startsWith('Voiture réduit'))!;
    expect(t(ligne)).toContain('lissage décidé');
    expect(t(ligne)).toContain('à mettre de côté 500,00 €');
    expect(t(ligne)).not.toMatch(/croisière|demandé|par période/);
  });
});
