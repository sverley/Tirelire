// @vitest-environment jsdom
/** Tests du codeur, #637 : le panneau des actions groupées, sur l'application montée sans navigateur. */
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, type Ledger } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import initSqlJs from 'sql.js';
import { CHARGES, grandLivre, mois, operation } from '../../../packages/core/test/donnees-637';

const bouton = (re: RegExp) => tous<HTMLButtonElement>('main button').find((b) => re.test(t(b)));
const panneau = () => document.querySelector<HTMLFormElement>('main form.edit')!;
const champ = (libelle: string) => tous('label', panneau()).find((l) => t(l).startsWith(libelle))?.querySelector<HTMLSelectElement>('select');
const appliquer = () => panneau().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const lignes = () => tous('.apercu-virements .row', panneau());
const coche = (i: number) => lignes()[i]!.querySelector<HTMLInputElement>('input')!;
const confirmees = () => projet().operations.filter((o) => o.id.startsWith('m') && o.state === 'locked').length;

async function ouvrir(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  const sql = await initSqlJs();
  const store = await LedgerStore.create({ sqlJs: sql });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  await app.importFile(store.export());
  store.close();
  await rendu();
  await allerA('Opérations');
  const recherche = tous('main label').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!;
  await saisir(recherche, 'DUPONT MOTIF: EAU');
  await presser(bouton(/^Actions sur/)!);
}

describe('[niveau 4] #637 — le panneau', () => {
  it('[niveau 4] points 1, 2, 4, 6 et 7, le « Parcours attendu » : choisir « Charges », décocher mars, appliquer', async () => {
    await ouvrir(grandLivre());
    const choix = champ('Confirmer les virements avec un compte')!;
    expect(choix.value).toBe('');
    expect([...choix.options].map(t).slice(1)).toEqual(['Charges · 12 opération(s)', 'Livret A · 12 opération(s)']);
    const avant = projet().operations;
    await saisir(choix, CHARGES);
    expect(champ('Reprendre une occurrence')).toBeUndefined();
    expect(champ('Catégorie')).toBeUndefined();
    expect(champ('État')).toBeUndefined();
    expect(bouton(/Enregistrer l’automatisme/)).toBeUndefined();
    expect(lignes()).toHaveLength(12);
    expect(t(appliquer())).toContain('confirmer 12 virement(s)');
    await presser(coche(9)); // mars : la liste va de décembre à janvier
    expect(t(appliquer())).toContain('confirmer 11 virement(s)');
    expect(projet().operations).toEqual(avant);
    await presser(appliquer());
    expect(confirmees()).toBe(11);
    expect(projet().operations.find((o) => o.id === mois(3))!.state).toBe('untreated');
    expect(t(document.querySelector('main'))).toContain('11 virement(s) confirmé(s) avec « Charges ».');
    // Point 7 : les lignes confirmées restent sous le filtre « Non traitées » ; les deux déjà connues n'y sont pas.
    expect(tous('main .row label.cocher')).toHaveLength(12);
  });

  it('[niveau 4] points 2, 4 et 6 : à zéro « Appliquer » est inactif ; changer de compte recoche tout ; le choix vide rend le panneau ; rien ne s’écrit', async () => {
    const l = grandLivre();
    l.operations = l.operations.filter((o) => o.id.startsWith('connu') || o.id === mois(1) || o.id === mois(2));
    await ouvrir(l);
    const avant = projet().operations;
    await saisir(champ('Confirmer les virements avec un compte')!, CHARGES);
    await presser(coche(0));
    await presser(coche(1));
    expect(appliquer().disabled).toBe(true);
    await saisir(champ('Confirmer les virements avec un compte')!, 'acc-livret');
    expect(lignes().map((_, i) => coche(i).checked)).toEqual([true, true]);
    await saisir(champ('Confirmer les virements avec un compte')!, '');
    expect(champ('Catégorie')).toBeDefined();
    await presser(bouton(/^Fermer$/)!);
    expect(projet().operations).toEqual(avant);
  });

  it('[niveau 4] points 3 et 6 : au-delà de 20, la confirmation refusée n’écrit rien ; l’appariement est annoncé', async () => {
    const l = grandLivre();
    for (let j = 1; j <= 10; j++) l.operations.push(operation(`m-plus-${j}`, `2024-01-${String(j).padStart(2, '0')}`, 5000));
    l.operations.push(operation('en-face', '2025-03-10', -5000, 'PRLV', CHARGES));
    await ouvrir(l);
    const avant = projet().operations;
    await saisir(champ('Confirmer les virements avec un compte')!, CHARGES);
    expect(t(lignes()[9]!)).toContain('S’appariera avec « PRLV »');
    const demandes: string[] = [];
    const reponse = window.confirm;
    window.confirm = (m?: string) => (demandes.push(m ?? ''), false);
    await presser(appliquer());
    window.confirm = reponse;
    expect(demandes).toEqual(['Confirmer 22 virements avec « Charges » ?']);
    expect(projet().operations).toEqual(avant);
  });
});
