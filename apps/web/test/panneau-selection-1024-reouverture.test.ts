// @vitest-environment jsdom
/** Tests du codeur de #1024, second tour : le panneau rouvert ne garde aucun choix, et la question de suppression des autres écrans ne change pas. */
import { expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, type Operation } from '@tirelire/core';
import { CHARGES, grandLivre, mois } from '../../../packages/core/test/donnees-637';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const panneau = () => document.querySelector<HTMLElement>('.panneau-selection')!;
const champ = (libelle: string) => tous('label', panneau()).find((l) => t(l).startsWith(libelle))?.querySelector<HTMLSelectElement>('select');
const caseDe = (id: string) => document.querySelector<HTMLInputElement>(`[data-operation="${id}"] label.cocher input`)!;
const COMPTE = 'Confirmer les virements avec un compte';

it('[niveau 4] #1024 · 5. un compte choisi, une opération retirée : ni l’un ni l’autre ne survit à « Fermer », ni au retour à une seule opération', async () => {
  await ouvrirLApplication();
  const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
  const l = grandLivre();
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  await app.importFile(store.export());
  store.close();
  await rendu();
  await allerA('Opérations');
  const avant = projet();
  const choisirLeCompte = async () => {
    await saisir(champ(COMPTE)!, CHARGES);
    await presser(tous<HTMLInputElement>('.apercu-virements input[type="checkbox"]', panneau())[0]!);
    expect(champ('Catégorie')).toBeUndefined();
  };
  const rienDAvance = () => {
    expect(champ(COMPTE)!.value).toBe('');
    expect(champ('Catégorie')!.value).toBe('');
    expect(tous('.apercu-virements', panneau())).toHaveLength(0);
  };
  await presser(caseDe(mois(12)));
  await presser(caseDe(mois(11)));
  await choisirLeCompte();
  await presser(tous<HTMLButtonElement>('button', panneau()).find((b) => t(b) === 'Fermer')!);
  await presser(caseDe(mois(12)));
  await presser(caseDe(mois(11)));
  rienDAvance();
  await choisirLeCompte();
  await presser(caseDe(mois(11)));
  await presser(caseDe(mois(11)));
  rienDAvance();
  expect(projet()).toEqual(avant);
});

it('[niveau 4] #1024 · 12. deux côtés d’une même saisie, sans le panneau : la question parle de la saisie ; depuis le panneau, du nombre', async () => {
  await ouvrirLApplication();
  const { supprimerOperations } = await import('../src/lib/suppression');
  await cliquer('Charger l\'exemple');
  await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
  const op = (id: string, o: Partial<Operation> = {}) =>
    app.store.upsert('operations', { id, accountId: 'acc-principal', origin: 'manual', date: '2026-09-02', label: id, normalizedLabel: id.toUpperCase(), amount: -5420, state: 'locked', ...o });
  op('un-cote');
  op('autre-cote', { amount: 5420 });
  op('banque', { origin: 'imported', resumedOperationId: 'un-cote' });
  app.reload();
  const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(false);
  expect(supprimerOperations(['un-cote', 'autre-cote'])).toBe(false);
  expect(supprimerOperations(['un-cote', 'autre-cote'], 'Supprimer ?', true)).toBe(false);
  const [saisie, ensemble] = confirmer.mock.calls.map((c) => c[0]!);
  confirmer.mockRestore();
  expect(saisie).toMatch(/^Cette saisie est rapprochée de « banque » .*supprimer la saisie \?$/s);
  expect(ensemble).toMatch(/^Supprimer les 2 opérations \?.*puis supprimer les 2 opérations \?$/s);
});
