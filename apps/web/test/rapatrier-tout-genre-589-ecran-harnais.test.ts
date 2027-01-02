// @vitest-environment jsdom
/**
 * Harnais d'audit de #589 — ce que le Bilan dit du non affecté d'un compte d'accueil, et l'étiquette « accueil » de l'écran Comptes
 * (points 1, 8 et 10). Sans navigateur (jsdom).
 */
import { describe, expect, it } from 'vitest';
import { defaultMainAccount, emptyLedger, type Account, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

const PREMIER = '2027-01-01';
function cas(solde: number, seuil = 0): Ledger {
  const l = emptyLedger({ periodStartDay: 1, transferThreshold: seuil });
  const compte = (id: string, name: string, extra: Partial<Account> = {}): Account => ({ id, name, kind: 'courant', openingBalance: 0, openingDate: PREMIER, ...extra });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: 500000, openingDate: PREMIER }, compte('joint', 'Joint', { openingBalance: solde }), compte('livret', 'Livret', { kind: 'epargne' }), compte('tiers', 'Tiers', { tracksSettlement: true }));
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: 300000, accountId: l.accounts[0]!.id, periodicity: { interval: 1, unit: 'month', anchorDate: PREMIER }, dateWindowDays: 3 });
  // Le Bilan ne montre ses groupes qu'avec un besoin ou une opération.
  l.operations.push({ id: 'op', accountId: l.accounts[0]!.id, origin: 'manual', date: PREMIER, label: 'PAIN', normalizedLabel: 'PAIN', amount: -300, state: 'locked' });
  return l;
}
async function ouvrir(l: Ledger): Promise<void> {
  fixerLeJour('2027-01-03');
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
}

describe('#589 · les écrans', () => {
  it('[niveau 2] 1 et 8 · le Bilan dit le montant d’un compte courant, et le solde négatif d’un compte sans tirelire', async () => {
    for (const [solde, seuil, texte] of [
      [70000, 0, 'Hors tirelires sur ce compte, à rapatrier 700,00 €'],
      [-5000, 0, 'Solde du compte négatif, à couvrir depuis le compte principal 50,00 €'],
      [5000, 6000, 'Hors tirelires sur ce compte, à rapatrierpetit écart, à surveiller 50,00 €'],
    ] as const) {
      await ouvrir(cas(solde, seuil));
      await allerAuBilan('À ajuster');
      // Seul « Joint » : ni le livret à zéro, ni le compte tiers n'ont de ligne.
      expect(tous('[data-non-affecte]').map(t)).toEqual([texte]);
    }
  });
  it('[niveau 3] 10 · tout compte autre que le compte principal porte l’étiquette « accueil »', async () => {
    await ouvrir(cas(0));
    app.view = 'accounts' as never;
    await rendu();
    // #1077 : un compte autre que le principal se dit « autre compte », sans pastille ; aucun n'en porte donc plus.
    expect(tous('main .ligne-compte:not(.principal)')).toHaveLength(3);
    expect(tous('main .pill').map(t)).toEqual(['principal']);
  });
});
