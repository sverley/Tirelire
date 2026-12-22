// @vitest-environment jsdom
/** Tests du codeur de #640. */
import { describe, expect, it } from 'vitest';
import { allerA, app, ecran, ouvrirLApplication, rendu, t } from './ecran';

const compte = (id: string, name: string) => ({ id, name, kind: 'courant' as const, currency: 'EUR', tracksSettlement: false });
/** Ce que l’écran montre : son texte et la valeur de ses champs (le nom d’un compte se corrige sur sa ligne). */
const lEcran = () => [t(document.querySelector('main')), ...[...document.querySelectorAll('main input')].map((i) => (i as HTMLInputElement).value)].join(' | ');

describe('#640 · le projet que l’état donne aux écrans', () => {
  it('[niveau 4] point 1 — c’est celui que le dépôt a rendu, lignes et réglages compris', async () => {
    await ouvrirLApplication();
    await app.loadExample();
    const charger = app.store.load.bind(app.store);
    let rendu_: unknown;
    app.store.load = () => {
      const l = charger();
      rendu_ = l;
      return l;
    };
    app.reload();
    const lu = rendu_ as ReturnType<typeof charger>;
    expect(app.ledger).toBe(lu);
    expect(app.ledger.operations[0]).toBe(lu.operations[0]);
    expect(app.ledger.settings).toBe(lu.settings);
  });

  it('[niveau 4] point 2 — l’écran affiché suit une écriture, un retrait, un fichier importé et « Tout effacer », sans être rouvert', async () => {
    await ouvrirLApplication();
    await ecran('Comptes');
    app.upsert('accounts', compte('c-640', 'Compte relu 640'));
    await rendu();
    expect(lEcran()).toContain('Compte relu 640');
    const fichier = await app.exportBytes();
    app.remove('accounts', 'c-640');
    await rendu();
    expect(lEcran()).not.toContain('Compte relu 640');
    await app.importFile(fichier);
    await rendu();
    expect(lEcran()).toContain('Compte relu 640');
    await app.eraseAll();
    await rendu();
    expect(lEcran()).not.toContain('Compte relu 640');
    await allerA('Plan');
  });
});
