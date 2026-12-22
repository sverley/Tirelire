// @vitest-environment jsdom
/**
 * Harnais d'audit de #535, points 3 et 6 — ce que les écrans disent d'un compte au solde inconnu :
 * l'exemple embarqué, le solde du « Livret A » retiré. Sans navigateur (jsdom).
 *
 * Les tests du codeur, repris tels quels de `solde-inconnu-535-ecran.test.ts` ; de moi : le total net
 * se montre toujours sur ce cas (plusieurs virements) et nomme le Livret A. Niveau 1 (D83) : un
 * montant ou un non affecté montré sur un solde inconnu présenterait une hypothèse comme un fait
 * (principe 1.3, I2), et la proposition ne bloque rien (I3). Le cœur est gardé par
 * `packages/core/test/solde-inconnu-535-harnais.test.ts` ; la section des comptes (point 2), par
 * `solde-inconnu-535-section-harnais.test.ts`, à part : elle se joue sur la classe de la section,
 * hors du compilateur Svelte, ce que ce fichier, qui rend l'application, ne peut pas.
 */
import { describe, expect, it } from 'vitest';
import { exampleLedger, type Ledger } from '@tirelire/core';
import { allerA, allerAuBilan, app, attendre, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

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

describe('[niveau 1] #535 · point 3. l’application dit « Solde inconnu »', () => {
  it('[niveau 1] le Plan dit le Livret au solde inconnu, une seule fois avec la proposition, sans complément ni tirelire non couverte, et le total net le nomme', async () => {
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
    // Le total net est dans « À ajuster » du Bilan depuis #473 (point 3, iv).
    await allerAuBilan('À ajuster');
    const total = tous('main .row.total').find((r) => t(r).startsWith('Total net à sortir du compte principal'));
    expect(total, 'le total net, l’exemple ayant plusieurs virements').toBeDefined();
    expect(t(total)).toContain('Livret A');
  });

  it('[niveau 1] la proposition mène au formulaire du compte, qui offre le solde et sa date ; ce qu’il enregistre se relit', async () => {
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

  it('[niveau 1] l’écran Comptes dit « Solde inconnu » et « solde initial à renseigner », sans montant reconstruit ni non affecté', async () => {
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
