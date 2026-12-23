// @vitest-environment jsdom
/**
 * Harnais d'audit de #588 — ce que le Plan, le Bilan, l'assistant et l'ordre fait d'un virement importé disent des charges
 * fixes payées d'un compte d'accueil (points 3, 4, 10 et 12). Sans navigateur (jsdom).
 */
import { describe, expect, it } from 'vitest';
import { defaultMainAccount, emptyLedger, type Ledger } from '@tirelire/core';
import { allerA, allerAuBilan, app, etape, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const PREMIER = '2027-01-01';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

function cas(courses = true): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: 500000, openingDate: PREMIER }, { id: 'joint', name: 'Joint', kind: 'courant', openingBalance: 0, openingDate: PREMIER });
  if (courses) {
    l.tirelires.push({ id: 'courses', name: 'Courses', placement: [{ accountId: 'joint', share: { kind: 'variable' } }], openingBalances: [], openingDate: PREMIER });
    l.needs.push({ id: 'need', tirelireId: 'courses', kind: 'recurring', amount: 50000, periodicity: mensuel(PREMIER), rollover: 'keep', priority: 20 } as Ledger['needs'][number]);
  }
  l.plannedFlows.push(
    { id: 'salaire', name: 'Salaire', kind: 'income', amount: 300000, accountId: l.accounts[0]!.id, periodicity: mensuel(PREMIER), dateWindowDays: 3 },
    { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: -90000, accountId: 'joint', periodicity: mensuel('2027-01-05'), dateWindowDays: 3 },
  );
  return l;
}
async function ouvrir(l: Ledger): Promise<void> {
  fixerLeJour('2027-01-03');
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
}
const RESTE = 'Pour les charges fixes payées de « Joint »sans part, non affecté : Loyer 900,00 € 900,00 €';

describe('#588 · les écrans', () => {
  it('[niveau 3] le Plan montre 1 400 €, son détail, et le reste pour les charges, dans la proposition et son panneau', async () => {
    await ouvrir(cas());
    await allerA('Plan');
    const carte = () => tous('main .card').find((c) => t(c.querySelector('strong')) === 'Joint')!;
    expect(t(carte())).toContain('et des charges fixes payées de ce compte');
    expect(tous('.proposition .ventilation .row', carte()).map(t)).toEqual(['Coursespart fixe 500,00 €', RESTE]);
    await presser(tous('button', carte()).find((b) => t(b) === 'Détail')!);
    expect(tous('.orders .row', carte()).map(t)).toEqual(['Loyercharge fixe payée de ce compte 900,00 €', 'Courses 500,00 €']);
    await presser(tous('button', carte()).find((b) => t(b) === 'Modifier avant d’enregistrer')!);
    expect(tous('.panneau-ventilation .pour-les-charges', carte()).map(t)).toEqual([RESTE]);
  });
  it('[niveau 2] le Bilan met les charges sur une ligne à part, et au total net', async () => {
    await ouvrir(cas());
    await allerAuBilan('À ajuster');
    expect(t(document.querySelector('[data-reste-charges]'))).toBe('Charges fixes payées de ce compteà virer : 900,00 €');
    expect(t(tous('main .row.total').find((r) => t(r).startsWith('Total net')))).toContain('1 400,00 €');
  });
  it('[niveau 2] l’assistant dit l’ordre à poser, même sans aucune tirelire', async () => {
    for (const [courses, montant] of [[true, '1 400,00 €'], [false, '900,00 €']] as const) {
      await ouvrir(cas(courses));
      app.view = 'wizard' as never;
      await rendu();
      expect(await etape('Résumé')).toBe(true);
      const bloc = document.querySelector('main .card.ordre-a-poser');
      expect(t(bloc?.querySelector(':scope > .row > .num'))).toBe(montant);
      expect(t(bloc)).toContain(RESTE);
    }
  });
  it('[niveau 3] le virement importé vers un compte sans tirelire dit à quoi sert l’ordre qu’on en fait', async () => {
    const l = cas(false);
    l.operations.push({ id: 'vir', accountId: l.accounts[0]!.id, origin: 'imported', date: '2027-01-02', label: 'VIR JOINT', normalizedLabel: 'VIR JOINT', amount: -90000, state: 'untreated', transferAccountId: 'joint' });
    await ouvrir(l);
    await allerA('Opérations');
    await presser(tous<HTMLButtonElement>('main button.label').find((b) => t(b).includes('VIR JOINT'))!);
    expect(tous('.panneau-flux .pour-les-charges').map(t)).toEqual([RESTE]);
  });
});
