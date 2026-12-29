// @vitest-environment jsdom
// Tests du codeur de #1004, au niveau 4 : ce qui reste, ou non, d'un retour. Android et la banque sont simulés, tout y est inventé (D84).
import { beforeEach, describe, expect, it } from 'vitest';
import { bankReturnServed, LedgerStore, markBankReturnServed } from '@tirelire/core';
import { app, attendre, pause } from './ecran';
import { accepter, banque, geste, ici, lien, lienDe, NOM, ouvrir, ouvertes, renseigner, RETOUR, rouvrirLApplication } from './banque-1004';

async function demanderA(nom: string): Promise<string> {
  await geste('Voir les banques', 'Nom de la banque');
  await geste(nom, 'Avant d’aller chez');
  await geste('Aller chez', 's’est ouverte dans votre navigateur');
  return lienDe(banque.retour());
}
async function finir(l: string): Promise<void> {
  await lien(l);
  await attendre(() => ici().includes('Vous revenez de'), 'le retour');
  await geste('Finir l’accord', 'a donné son accord');
}

beforeEach(() => ouvrir());

describe('[niveau 4] #1004 · ce qui reste d’un retour', () => {
  it('9. une demande refaite clôt le retour de celle d’avant : son lien ne dit plus rien', async () => {
    await renseigner();
    await accepter();
    const premier = await demanderA(NOM);
    await lien(premier);
    await attendre(() => ici().includes('Vous revenez de'), 'le retour');
    await geste('Refaire la demande', 'Avant d’aller chez');
    await geste('Aller chez', 's’est ouverte dans votre navigateur');
    expect(ouvertes).toHaveLength(2);
    await rouvrirLApplication();
    await lien(premier);
    await pause(60);
    expect(app.banque.retour).toBeUndefined();
    await finir(lienDe(banque.retour()));
  });

  it('9. les empreintes gardées sont bornées, et aucune adresse ne se garde', async () => {
    const store = await LedgerStore.create();
    const adresses = Array.from({ length: 25 }, (_, i) => `${RETOUR}?state=${i}&code=c`);
    for (const a of adresses) await markBankReturnServed(store, a);
    const servies = await Promise.all(adresses.map((a) => bankReturnServed(store, a)));
    expect(servies).toEqual(adresses.map((_, i) => i >= 5));
    expect(JSON.stringify(store.instanceState())).not.toContain('retour.invalid');
  });
});
