// @vitest-environment jsdom
// Harnais d'audit de #561, points 3, 5, 11 et 18 ; les tests du codeur, retenus et complétés par l'auditeur.
/**
 * À l'écran Réglages, chaque champ suit son réglage et lui seul (#643), prend du cœur ses refus, et une
 * valeur égale à l'actuelle n'écrit rien ; les données remplacées, l'instance suit la règle du cœur. Hors
 * registre.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBundleFile, LedgerStore, marqueDesDonnees, noterSauvegarde, type Settings } from '@tirelire/core';
import initSqlJs from 'sql.js';
import { app, attendre, ecran, ouvrirLApplication, ouvrirLesSignaux, presser, rendu, t, tous } from './ecran';
import { relie, relier } from './jeuDEssai';

const champ = (label: string) => tous<HTMLLabelElement>('label.f').find((l) => t(l).startsWith(label))!.querySelector('input')!;
const valeurs = () => ['Jour', 'Minimum à garder', 'Pas d’arrondi'].map((l) => champ(l).value);
async function saisir(label: string, v: string) {
  champ(label).value = v;
  champ(label).dispatchEvent(new Event('input', { bubbles: true }));
  await rendu();
}
const enregistrer = (label: string) => presser(champ(label).closest('div')!.querySelector('button')!);
const lignes = () => JSON.stringify(app.store.rowsNewerThan({}));

/** Importe par « Importer un paquet… » un paquet d'une autre instance, qui a changé ces réglages. */
async function importerUnPaquet(reglages: Partial<Settings>) {
  relier(app.store);
  const autre = await relie({ sqlJs: await initSqlJs() });
  for (const [k, v] of Object.entries(reglages)) autre.setSetting(k as keyof Settings, v as never);
  const input = tous<HTMLInputElement>('input[type=file]').find((i) => i.accept.includes('json'))!;
  const texte = (await makeBundleFile(autre, undefined, 'Autre')).text;
  Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => texte }] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => t(document.querySelector('main')).includes('Paquet de Autre'), 'l’import du paquet');
}

describe('[niveau 2] #561 · Réglages', () => {
  beforeEach(async () => {
    await ouvrirLApplication();
    expect(await ecran('Réglages')).toBe(true);
  });

  it('18. le projet passe du jour 1 au jour 17 par un paquet : le champ montre 17, et l’enregistrer n’écrit rien ; les deux autres suivent aussi', async () => {
    expect(valeurs()).toEqual(['1', '0,00', '10,00']);
    await importerUnPaquet({ periodStartDay: 17, principalCushion: 5000, orderRounding: 500 });
    expect(valeurs()).toEqual(['17', '50,00', '5,00']);
    const avant = lignes();
    for (const l of ['Jour', 'Minimum à garder', 'Pas d’arrondi']) await enregistrer(l);
    expect(lignes()).toBe(avant);
  });

  it('18. une saisie pas encore enregistrée reste quand un autre réglage s’enregistre ou qu’un paquet change autre chose', async () => {
    await saisir('Jour', '9');
    await saisir('Minimum à garder', '33');
    await saisir('Pas d’arrondi', '7');
    await importerUnPaquet({ principalCushion: 5000 });
    expect(valeurs()).toEqual(['9', '50,00', '7']);
    await saisir('Minimum à garder', '44');
    await enregistrer('Jour');
    expect(valeurs()).toEqual(['9', '44', '7']);
    await enregistrer('Pas d’arrondi');
    expect(valeurs()).toEqual(['9', '44', '7,00']);
    expect(app.ledger.settings).toMatchObject({ periodStartDay: 9, principalCushion: 5000, orderRounding: 700 });
  });

  it('5. un coussin négatif est refusé avec le message de Comptes ; le jour se ramène, un champ vide se lit 1', async () => {
    await saisir('Minimum à garder', '-5');
    await enregistrer('Minimum à garder');
    expect(t(document.querySelector('main'))).toContain('Le minimum à garder ne peut pas être négatif.');
    expect(app.ledger.settings.principalCushion).toBe(0);
    await saisir('Jour', '45');
    await enregistrer('Jour');
    expect([champ('Jour').value, app.ledger.settings.periodStartDay]).toEqual(['31', 31]);
    await saisir('Jour', '40');
    await enregistrer('Jour');
    expect(champ('Jour').value).toBe('31');
    await saisir('Jour', '');
    await enregistrer('Jour');
    expect([champ('Jour').value, app.ledger.settings.periodStartDay]).toEqual(['1', 1]);
  });

  it('[niveau 0] 3 et 11. les données remplacées : une nouvelle identité (#741), horloge et synchronisation gardées, sauvegarde et curseur du relais oubliés ; l’accueil le rappelle', async () => {
    for (const remplacer of [() => app.loadExample(), () => app.eraseAll(), async () => void (await app.importFile((await relie({ sqlJs: await initSqlJs() })).export()))]) {
      app.setSetting('periodStartDay', 5);
      noterSauvegarde(app.store, { date: '2026-01-02', marque: marqueDesDonnees(app.store) });
      app.noteSynchronisation('relais');
      app.store.setLocal('relay_pulled_after', '12');
      const { siteId, lastHlc } = app.store.instanceState();
      const synchronisation = app.synchronisation;
      expect([app.sauvegarde?.date, synchronisation?.moyen]).toEqual(['2026-01-02', 'relais']);
      await remplacer();
      expect(app.store.siteId).not.toBe(siteId);
      expect([app.sauvegarde, app.synchronisation, app.store.getLocal('relay_pulled_after')]).toEqual([undefined, synchronisation, undefined]);
      expect(app.store.instanceState().lastHlc! >= lastHlc!).toBe(true);
    }
    await app.loadExample();
    app.go('accueil');
    await rendu();
    await ouvrirLesSignaux();
    expect(t(document.querySelector('main'))).toContain('Vous n’en avez encore enregistré aucune copie. Elles ne vivent que sur vos appareils');
  });
});
