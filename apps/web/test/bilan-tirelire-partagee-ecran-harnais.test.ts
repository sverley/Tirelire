// Harnais d'audit de #498
// Harnais d'audit de #498 : l'écran Bilan n'offre pas « Adopter » aux catégories qui partagent leur tirelire.
// Harnais d'audit de #498 (niveau 2).
// @vitest-environment jsdom
/**
 * #498 : au Bilan, une catégorie qui partage sa tirelire avec une autre n'a ni cible ni « Adopter » ;
 * la ligne Budget de la tirelire garde l'un et l'autre. Le calcul : `packages/core/test/bilan-tirelire-partagee.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { exampleLedger, type Ledger, type Operation, type SubOperation, euros } from '@tirelire/core';
import { allerA, allerAuBilan, app, ouvrirLApplication, rendu, t, tous } from './ecran';

/** L'exemple, où « Hygiène » s'ajoute à « Alimentation » sur la tirelire `env-alim`. */
function ledgerPartage(): Ledger {
  const l = exampleLedger();
  l.categories.push({ id: 'cat-hyg', name: 'Hygiène', nature: 'expense', tirelireId: 'env-alim' });
  ['2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05', '2026-07-05', '2026-08-05'].forEach((d, i) => {
    for (const [cat, montant] of [['cat-alim', 500], ['cat-hyg', 150]] as const) {
      const op: Operation = { id: `op-${cat}-${i}`, accountId: 'acc-principal', origin: 'imported', date: d, label: cat, normalizedLabel: cat, amount: euros(-montant), state: 'reconciled' };
      const al: SubOperation = { id: `al-${cat}-${i}`, operationId: op.id, categoryId: cat, tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } };
      l.operations.push(op);
      l.subOperations.push(al);
    }
  });
  return l;
}

/** Ouvre les lignes du Bilan qui portent ce nom et dit, pour chacune, sa ligne et si elle offre « Adopter ». */
async function ouvrirLesLignes(nom: string): Promise<{ ligne: string; adopter: boolean; proposition: boolean }[]> {
  const boutons = tous<HTMLButtonElement>('main button.row').filter((b) => t(b.querySelector('strong')) === nom);
  expect(boutons.length, `les lignes « ${nom} »`).toBeGreaterThan(0);
  for (const b of boutons) b.click();
  await rendu();
  const offre = (b: HTMLElement, nom: string) => tous('button', b.parentElement!).some((x) => t(x) === nom);
  return boutons.map((b) => ({ ligne: t(b), adopter: offre(b, 'Adopter'), proposition: offre(b, 'Voir la proposition') }));
}

describe('bilan : catégories qui partagent leur tirelire (#498)', () => {
  it('[niveau 2] ni cible ni « Adopter » sur Alimentation et Hygiène, la ligne Budget les garde', async () => {
    await ouvrirLApplication();
    await app.replaceWith(ledgerPartage());
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    for (const nom of ['Alimentation', 'Hygiène']) {
      const [ligne] = await ouvrirLesLignes(nom);
      expect(ligne!.ligne, nom).not.toContain('par période');
      expect(ligne!.adopter || ligne!.proposition, nom).toBe(false);
    }
    const [budget] = await ouvrirLesLignes('Budget « Alimentation »');
    expect(budget!.ligne).toContain('900,00 € par période');
    // Une proposition de recalibrage se lit pour cette tirelire (#574) : son geste prend la place d'« Adopter » (#570, point 12).
    expect([budget!.adopter, budget!.proposition]).toEqual([false, true]);
  });
});
