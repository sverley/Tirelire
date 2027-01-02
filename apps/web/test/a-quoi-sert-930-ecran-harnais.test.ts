// @vitest-environment jsdom
// Harnais d'audit de #930 : les trois gestes du placement et le choix de la destination, au Bilan. Foyer inventé (D84).
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, type Ledger, type Need } from '@tirelire/core';
import { JOUR, allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

function foyer(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  const veille = new Date(Date.parse(JOUR) - 800 * 86_400_000).toISOString().slice(0, 10);
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: veille });
  l.accounts.push({ id: 'l', name: 'Livret', kind: 'epargne', openingBalance: euros(5000), openingDate: veille });
  l.categories.push({ id: 'salaire', name: 'Salaire', nature: 'income' });
  l.tirelires.push({ id: 'Vac', name: 'Vacances', placement: [{ accountId: 'l', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-principal', amount: euros(1400) }], openingDate: veille });
  l.tirelires.push({ id: 'Travaux', name: 'Travaux', placement: [], openingBalances: [], openingDate: veille });
  l.needs.push({ id: 'n', tirelireId: 'Vac', kind: 'goal', monthlyAmount: 0, priority: 20 } as Need);
  l.operations.push({ id: 'o', accountId: 'acc-principal', origin: 'imported', date: JOUR, label: 'Paie', normalizedLabel: 'PAIE', amount: euros(10), state: 'locked' });
  l.subOperations.push({ id: 's', operationId: 'o', share: { kind: 'variable' }, categoryId: 'salaire' });
  return l;
}
const gestes = () => tous<HTMLButtonElement>('button', document.querySelector('[data-gestes="placementAdjustment:Vac"]')!);
const geste = (nom: string) => presser(gestes().find((b) => t(b) === nom)!);

describe('[niveau 1] #930 · à l’écran', () => {
  it('2, 7, 8 : trois gestes ; « À autre chose » demande la destination avant d’écrire', async () => {
    await ouvrirLApplication();
    await app.replaceWith(foyer());
    app.asOf = JOUR;
    await rendu();
    await allerAuBilan('À ajuster');
    expect(gestes().map((b) => t(b))).toEqual(['À Vacances, je vais les virer', 'À Vacances, ils restent sur Courant', 'À autre chose']);
    await geste('À autre chose');
    const panneau = document.querySelector<HTMLFormElement>('main form.edit')!;
    const choix = panneau.querySelector('select')!;
    expect(tous<HTMLOptionElement>('option', choix).map((o) => t(o))).toEqual(['Choisir…', 'Travaux', 'Hors tirelires']);
    const enregistrer = panneau.querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(enregistrer.disabled).toBe(true);
    expect(projet().adjustmentAnswers).toEqual([]);
    await saisir(choix, '0');
    await presser(enregistrer);
    expect(projet().operations.find((o) => o.origin === 'manual')!.label).toBe('De « Vacances » à « Travaux »');
    expect(projet().adjustmentAnswers).toHaveLength(1);
    expect(document.querySelector('[data-gestes="placementAdjustment:Vac"]')).toBeNull();
    expect(t(document.querySelector('main [data-fait][role=status]'))).toMatch(/vont à « Travaux », sur « Courant »/);
  });
});
