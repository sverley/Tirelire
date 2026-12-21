// @vitest-environment jsdom
/**
 * Tests du codeur de #535, points 3 et 6 — ce que les écrans disent d'un compte au solde inconnu :
 * l'exemple embarqué, le solde du « Livret A » retiré. Sans navigateur (jsdom).
 */
import { describe, expect, it } from 'vitest';
import { exampleLedger, type Ledger } from '@tirelire/core';
import { allerA, app, attendre, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const LECTURE = '2026-09-06';

/** L'exemple, le solde du « Livret A » non saisi. */
function exempleSansSoldeDuLivret(): Ledger {
  const l = structuredClone(exampleLedger());
  const livret = l.accounts.find((a) => a.id === 'acc-livret')!;
  delete livret.openingBalance;
  delete livret.openingDate;
  return l;
}

async function ouvrir(l: Ledger): Promise<void> {
  fixerLeJour(LECTURE);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
}

const texte = () => t(document.querySelector('main'));

describe('[niveau 4] #535 · point 3. l’application dit « Solde inconnu »', () => {
  it('[niveau 4] le Plan dit le Livret au solde inconnu, une seule fois avec la proposition, sans complément ni tirelire non couverte, et le total net le nomme', async () => {
    await ouvrir(exempleSansSoldeDuLivret());
    await allerA('Plan');
    await attendre(() => texte().includes('Solde inconnu'), '« Solde inconnu » sur le Plan');
    const boutons = tous('main button').filter((b) => t(b) === 'Saisir le solde');
    expect(boutons).toHaveLength(1);
    const carte = tous('main .card').find((c) => t(c.querySelector('strong')) === 'Livret A');
    expect(carte, 'la carte du virement vers le Livret A').toBeDefined();
    expect(t(carte)).not.toContain('Complément exceptionnel');
    expect(t(carte)).not.toContain('Tirelires non couvertes par le solde');
    expect(t(carte)).not.toContain('à rapatrier');
    const total = tous('main .row.total').find((r) => t(r).startsWith('Total net à sortir du compte principal'));
    if (total) expect(t(total)).toContain('Livret A');
  });

  it('[niveau 4] la proposition mène au formulaire du compte, qui offre le solde et sa date ; ce qu’il enregistre se relit', async () => {
    await ouvrir(exempleSansSoldeDuLivret());
    await allerA('Plan');
    await attendre(() => tous('main button').some((b) => t(b) === 'Saisir le solde'), 'la proposition');
    await presser(tous('main button').find((b) => t(b) === 'Saisir le solde')!);
    await attendre(() => texte().includes('Modifier le compte — Livret A'), 'le formulaire du Livret A');
    const champ = tous<HTMLInputElement>('main form.edit input').find((i) => i.placeholder === 'à renseigner')!;
    expect(champ).toBeDefined();
    champ.value = '4 815,00';
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    await presser(tous('main form.edit button').find((b) => t(b) === 'Enregistrer')!);
    await rendu();
    const livret = app.store.load().accounts.find((a) => a.id === 'acc-livret')!;
    expect(livret.openingBalance).toBe(481500);
    expect(livret.openingDate).toBeDefined();
  });

  it('[niveau 4] l’écran Comptes dit « Solde inconnu » et « solde initial à renseigner », sans montant reconstruit ni non affecté', async () => {
    await ouvrir(exempleSansSoldeDuLivret());
    expect(await ecran('Comptes')).toBe(true);
    const carte = tous('main .card').find((c) => (c.querySelector('.ligne-compte input') as HTMLInputElement | null)?.value === 'Livret A')!;
    expect(carte, 'la carte du Livret A').toBeDefined();
    expect(t(carte)).toContain('Solde inconnu');
    expect(t(carte)).toContain('solde initial à renseigner');
    expect(t(carte)).not.toContain('Non affecté');
    expect(tous('button', carte).filter((b) => t(b) === 'Saisir le solde')).toHaveLength(1);
  });
});
