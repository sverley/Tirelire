// @vitest-environment jsdom
/**
 * Harnais d'audit de #640 — le projet que l'état donne aux écrans est celui que le dépôt a rendu,
 * les écrans le suivent, et rien ne le modifie en place.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, makeBundleFile } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { relie, relier } from './jeuDEssai';

const compte = (id: string, name: string) => ({ id, name, kind: 'courant' as const, currency: 'EUR', tracksSettlement: false });
/** Ce que l’écran montre : son texte et la valeur de ses champs (le nom d’un compte se corrige sur sa ligne). */
const lEcran = () => [t(document.querySelector('main')), ...tous<HTMLInputElement>('main input').map((i) => i.value)].join(' | ');

/** Gèle en profondeur : toute modification en place du projet lève alors une erreur. */
function geler<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.values(o).forEach(geler);
    Object.freeze(o);
  }
  return o;
}

describe('#640 · le projet que l’état donne aux écrans', () => {
  it('[niveau 3] point 1 — c’est celui que le dépôt a rendu, lignes et réglages compris', async () => {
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

  it('[niveau 2] point 2 — l’écran affiché suit une écriture, un retrait, un fichier importé et « Tout effacer », sans être rouvert', async () => {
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
  });

  it('[niveau 2] point 2 — après une écriture annulée par le dépôt, l’écran montre ce que le dépôt a gardé, puis suit la reprise', async () => {
    await ouvrirLApplication();
    await ecran('Comptes');
    app.ouvrirAssistant();
    app.assistantUpsert('accounts', compte('c-640a', 'Compte annulé A'));
    app.assistantUpsert('accounts', compte('c-640b', 'Compte annulé B'));
    // La seconde écriture échoue : le dépôt annule la première (tout ou rien).
    const depot = app.store as unknown as { writeRow(r: unknown): void };
    const ecrire = depot.writeRow;
    let n = 0;
    depot.writeRow = function (this: unknown, r: unknown) {
      if (++n === 2) throw new Error('écriture en échec');
      ecrire.call(this, r);
    };
    expect(() => app.validerAssistant()).toThrow('écriture en échec');
    await rendu();
    // La validation de l'assistant est une seule suite d'écritures (#761) : la première s'annule avec la seconde.
    expect(app.ledger).toEqual(app.store.load());
    expect(lEcran()).not.toContain('Compte annulé A');
    expect(lEcran()).not.toContain('Compte annulé B');
    depot.writeRow = ecrire;
    app.validerAssistant();
    await rendu();
    expect(lEcran()).toContain('Compte annulé B');
  });

  it('[niveau 2] point 2 — le champ des réglages montre, sans être rouvert, ce qu’un paquet de synchronisation reçu apporte', async () => {
    await ouvrirLApplication();
    relier(app.store);
    const autre = await relie({ sqlJs: await initSqlJs() });
    autre.setSetting('principalCushion', 64000);
    const paquet = (await makeBundleFile(autre)).text;
    autre.close();
    await ecran('Réglages');
    expect(lEcran()).not.toContain('640,00');
    const champ = tous<HTMLInputElement>('main input[type="file"]').find((i) => i.accept.includes('json'))!;
    Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'paquet.json', text: async () => paquet }] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => lEcran().includes('640,00'), 'le réglage du paquet');
  });

  it('[niveau 2] point 2 — aucun écran ne modifie le projet en place : gelé, il se parcourt et ses formulaires s’enregistrent', async () => {
    await ouvrirLApplication();
    await app.loadExample();
    const charger = app.store.load.bind(app.store);
    app.store.load = () => geler(charger());
    app.reload();
    const erreurs: string[] = [];
    const noter = (e: ErrorEvent) => erreurs.push(e.message);
    window.addEventListener('error', noter);
    for (const onglet of ['Plan', 'Opérations', 'Plus']) await allerA(onglet);
    let enregistres = 0;
    for (const nom of ['Comptes', 'Tirelires', 'Flux', 'Catégories', 'Saisie', 'Automatismes', 'Bilan', 'Réglages', 'Synchronisation', 'Assistant']) {
      await ecran(nom);
      // Sur les écrans de gestion, la première ligne s’ouvre et s’enregistre telle quelle.
      if (await cliquer('Modifier')) {
        const valider = tous<HTMLButtonElement>('form button').find((b) => t(b) === 'Enregistrer');
        if (valider) {
          await presser(valider);
          enregistres++;
        }
      }
    }
    window.removeEventListener('error', noter);
    expect(erreurs).toEqual([]);
    expect(enregistres).toBeGreaterThan(0);
    expect(Object.isFrozen(app.ledger.accounts)).toBe(true);
  });
});
