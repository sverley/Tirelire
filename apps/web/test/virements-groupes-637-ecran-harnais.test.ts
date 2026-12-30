// @vitest-environment jsdom
/**
 * Harnais d'audit de #637 — le panneau des actions groupées, sur l'application montée sans navigateur.
 * Le cœur et la ligne de commande : `packages/core/test/virements-groupes-637-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, applyPatchToLedger, confirmTransferAccount, type Ledger } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import initSqlJs from 'sql.js';
import { CHARGES, PRINCIPAL, grandLivre, mois, operation } from '../../../packages/core/test/donnees-637';

const bouton = (re: RegExp) => tous<HTMLButtonElement>('main button').find((b) => re.test(t(b)));
const panneau = () => document.querySelector<HTMLFormElement>('main form.edit')!;
const champ = (libelle: string) => tous('label', panneau()).find((l) => t(l).startsWith(libelle))?.querySelector<HTMLSelectElement>('select');
const appliquer = () => panneau().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const lignes = () => tous('.apercu-virements .row', panneau());
const coche = (i: number) => lignes()[i]!.querySelector<HTMLInputElement>('input')!;
const confirmees = () => projet().operations.filter((o) => o.id.startsWith('m') && o.state === 'locked').length;

/** Le grand livre qu'on obtient en confirmant une à une, de la plus ancienne à la plus récente (point 5). */
const unAUn = (l: Ledger, ids: string[]) => ids.reduce((x, id) => applyPatchToLedger(x, confirmTransferAccount(x, id, CHARGES)), l);
const parId = (l: Ledger) => Object.fromEntries(l.operations.map((o) => [o.id, o]));
const moisSauf = (n: number) => Array.from({ length: 12 }, (_, i) => i + 1).filter((i) => i !== n).map(mois);
const choix = () => champ('Confirmer les virements avec un compte')!;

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

describe('#637 — le panneau', () => {
  it('[niveau 0] points 1, 2, 4, 5, 6 et 7, le « Parcours attendu » : choisir « Charges », décocher mars, appliquer', async () => {
    await ouvrir(grandLivre());
    expect(choix().value).toBe('');
    expect([...choix().options].map(t).slice(1)).toEqual(['Charges · 12 opération(s)', 'Livret A · 12 opération(s)']);
    const depart = projet();
    const avant = depart.operations;
    await saisir(choix(), CHARGES);
    expect(champ('Rapprocher d’une opération prévue')).toBeUndefined();
    expect(champ('Catégorie')).toBeUndefined();
    expect(champ('État')).toBeUndefined();
    expect(bouton(/Enregistrer l’automatisme/)).toBeUndefined();
    expect(lignes()).toHaveLength(12);
    expect(t(appliquer())).toContain('confirmer 12 virement(s)');
    await presser(coche(9)); // mars : la liste va de décembre à janvier
    expect(t(appliquer())).toContain('confirmer 11 virement(s)');
    expect(projet().operations).toEqual(avant);
    await presser(appliquer());
    // Point 5 : ce que l'écran écrit est ce qu'écrivent les confirmations une à une.
    expect(parId(projet())).toEqual(parId(unAUn(depart, moisSauf(3))));
    expect(confirmees()).toBe(11);
    expect(projet().operations.find((o) => o.id === mois(3))!.state).toBe('untreated');
    expect(t(document.querySelector('main'))).toContain('11 virement(s) confirmé(s) avec « Charges ».');
    // Point 7 : les lignes confirmées restent sous le filtre « Non traitées » ; les deux déjà connues n'y sont pas.
    expect(tous('main .row label.cocher')).toHaveLength(12);
  });

  it('[niveau 0] points 2, 4 et 6 : à zéro « Appliquer » est inactif ; changer de compte recoche tout ; le choix vide rend le panneau ; rien ne s’écrit', async () => {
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

  it('[niveau 0] points 3 et 6 : au-delà de 20, la confirmation refusée n’écrit rien ; l’appariement est annoncé', async () => {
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

  it('[niveau 0] point 2 : des actions réglées avant de choisir le compte ne s’appliquent pas, et ne se montrent plus ; un flux choisi masque le compte', async () => {
    const l = grandLivre();
    l.categories.push({ id: 'cat-eau', name: 'Eau', nature: 'income' });
    l.plannedFlows.push({ id: 'f-eau', name: 'Remboursement eau', kind: 'income', amount: 5000, accountId: PRINCIPAL, periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-10' }, dateWindowDays: 3, action: {} } as never);
    await ouvrir(l);
    const depart = projet();
    await saisir(champ('Catégorie')!, 'cat-eau');
    await saisir(champ('Ponctuelle')!, 'yes');
    const flux = champ('Rapprocher d’une opération prévue')!;
    await saisir(flux, 'f-eau');
    expect(choix()).toBeUndefined();
    await saisir(flux, '');
    await saisir(choix(), CHARGES);
    for (const libelle of ['Rapprocher d’une opération prévue', 'Catégorie', 'Tirelire', 'État', 'Ponctuelle']) expect(champ(libelle), libelle).toBeUndefined();
    expect(t(panneau())).not.toContain('Nom de l’automatisme');
    expect(bouton(/Enregistrer l’automatisme/)).toBeUndefined();
    await presser(appliquer());
    expect(parId(projet())).toEqual(parId(unAUn(depart, moisSauf(0))));
    expect(projet().plannedFlows).toEqual(depart.plannedFlows);
  });

  it('[niveau 0] points 3 et 4 : les cibles cochées bornent le geste ; l’aperçu nomme chacune, compte les non concernées ; changer de cibles recoche tout ; une décochée reste proposée', async () => {
    const l = grandLivre();
    for (let j = 1; j <= 9; j++) l.operations.push(operation(`p-${j}`, `2024-01-0${j}`, 5000));
    l.operations.push(operation('debit', '2025-12-30', -5000), operation('hors', '2025-12-31', 1234, 'DUPONT MOTIF: EAU SANS PROPOSITION', PRINCIPAL, { origin: 'manual' }));
    await ouvrir(l);
    await saisir(choix(), CHARGES);
    // Toutes les concernées, sans « … et N autres », la plus récente d'abord ; un débit se lit « vers ».
    expect(lignes()).toHaveLength(22);
    expect(t(panneau())).not.toContain('autre(s)');
    expect(t(lignes()[0]!)).toContain('Compte principal');
    expect(t(lignes()[0]!)).toContain('Virement vers Charges');
    expect(t(lignes()[0]!)).toContain('50,00');
    expect(t(lignes()[1]!)).toContain('Virement depuis Charges');
    expect(t(lignes()[1]!)).toContain('Aussi proposée : Livret A');
    expect(t(panneau())).toContain('1 opération(s) non concernée(s)');
    expect(t(panneau())).not.toContain('SANS PROPOSITION');
    await presser(coche(0));
    expect(coche(0).checked).toBe(false);
    // Deux lignes cochées dans la liste : le geste ne vise qu'elles, et tout se recoche.
    const cocher = (date: number) => tous<HTMLInputElement>('main label.cocher input').filter((c) => !c.closest('form'))[date]!;
    await presser(cocher(0));
    await presser(cocher(1));
    // Sélectionnées, elles ont leur panneau (#1024) : aucun compte n'y est choisi d'office.
    expect(choix().value).toBe('');
    await saisir(choix(), CHARGES);
    expect(lignes()).toHaveLength(1);
    expect(coche(0).checked).toBe(true);
    await presser(cocher(2));
    expect(lignes()).toHaveLength(2);
    expect([...choix().options].map(t)).toContain('Charges · 2 opération(s)');
    const depart = projet();
    await presser(coche(0));
    await presser(appliquer());
    expect(projet().operations.filter((o) => o.state === 'locked' && !o.id.startsWith('connu'))).toHaveLength(1);
    // La première ligne de l'aperçu, le débit, est décochée : elle reste telle qu'avant ; décembre se confirme.
    expect(parId(projet())['debit']).toEqual(parId(depart)['debit']);
    expect(parId(projet())[mois(12)]!.state).toBe('locked');
  });

  it('[niveau 0] point 6 : à 20 opérations rien n’est demandé ; au-delà, la confirmation acceptée écrit', async () => {
    const demandes: string[] = [];
    const reponse = window.confirm;
    window.confirm = (m?: string) => (demandes.push(m ?? ''), true);
    for (const [plus, attendu] of [[8, 0], [9, 1]] as const) {
      const l = grandLivre();
      for (let j = 1; j <= plus; j++) l.operations.push(operation(`p-${j}`, `2024-01-0${j}`, 5000));
      await ouvrir(l);
      await saisir(choix(), CHARGES);
      demandes.length = 0;
      await presser(appliquer());
      expect(demandes, `${12 + plus} opérations`).toHaveLength(attendu);
      expect(projet().operations.filter((o) => o.state === 'locked' && !o.id.startsWith('connu'))).toHaveLength(12 + plus);
    }
    window.confirm = reponse;
  });

});
