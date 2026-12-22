// @vitest-environment jsdom
/** #605, points 2 à 5, sans navigateur (jsdom) : l'exemple embarqué, le solde du « Livret A » retiré. */
import { describe, expect, it } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { allerA, app, attendre, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

async function ouvrir(): Promise<void> {
  const l = structuredClone(exampleLedger());
  const livret = l.accounts.find((a) => a.id === 'acc-livret')!;
  delete livret.openingBalance;
  delete livret.openingDate;
  fixerLeJour('2026-09-06');
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
}

const titre = () => t(document.querySelector('main form.edit .titre-panneau'));
const bouton = (libellé: string, dans: ParentNode = document) => tous('button', dans).find((b) => t(b) === libellé)!;

describe('[niveau 4] #605 · le panneau de solde et le Bilan', () => {
  it('[niveau 4] points 3 et 5 : « Saisir le solde » et « Modifier » s’annoncent différemment, chacun nommant le compte', async () => {
    await ouvrir();
    expect(await ecran('Comptes')).toBe(true);
    const carte = () => tous('main .card').find((c) => (c.querySelector('.ligne-compte input') as HTMLInputElement | null)?.value === 'Livret A')!;
    await presser(bouton('Saisir le solde', carte()));
    await rendu();
    expect(titre()).toBe('Saisir le solde — Livret A');
    expect(tous<HTMLInputElement>('main form.edit input').some((i) => i.placeholder === 'à renseigner')).toBe(true);
    await presser(bouton('Modifier', carte()));
    await rendu();
    expect(titre()).toBe('Modifier le compte — Livret A');
  });

  it('[niveau 4] point 4 : la proposition suivie depuis le Plan annonce le même panneau', async () => {
    await ouvrir();
    await allerA('Plan');
    await attendre(() => !!bouton('Saisir le solde'), 'la proposition');
    await presser(bouton('Saisir le solde'));
    await attendre(() => titre() !== '', 'le panneau');
    expect(titre()).toBe('Saisir le solde — Livret A');
  });

  it('[niveau 4] point 2 : toucher une ligne du Bilan ouvre son détail, la toucher encore le ferme', async () => {
    await ouvrir();
    await allerA('Bilan');
    const ligne = () => tous('main button.row')[0]!;
    await attendre(() => !!ligne(), 'les lignes du Bilan');
    const avant = tous('main table').length;
    await presser(ligne());
    await rendu();
    expect(tous('main table').length).toBe(avant + 1);
    await presser(ligne());
    await rendu();
    expect(tous('main table').length).toBe(avant);
  });
});
