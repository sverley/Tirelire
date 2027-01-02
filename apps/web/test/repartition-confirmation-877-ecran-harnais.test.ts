// @vitest-environment jsdom
/**
 * Harnais d'audit de #877 — à l'écran Opérations, la répartition dans le geste qui écrit un virement. Composé des tests du codeur,
 * complétés. Données inventées (D84). La règle est au cœur : `packages/core/test/repartition-confirmation-877-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { countedLines, resetOperation, type Ledger } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous, panneauDeSelection, fermerLePanneau } from './ecran';
import { CHARGES, JOUR, complement, divers, livre, op, recu, retour } from '../../../packages/core/test/repartition-confirmation-877';

fixerLeJour(JOUR);

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}
const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;
const bouton = (id: string, texte: RegExp) => tous<HTMLButtonElement>('button', ligne(id)).find((b) => texte.test(t(b)))!;
/** La question, là d'où part le geste : sur la ligne, ou dans le panneau de l'opération (#1024). */
const panneau = (id: string) => ligne(id).querySelector('.repartition-du-geste') ?? panneauDeSelection()?.querySelector('.repartition-du-geste') ?? null;
const etat = () => JSON.stringify([projet().operations, projet().subOperations]);
const lire = (id: string) => projet().operations.find((o) => o.id === id)!;
const parts = (id: string) => Object.fromEntries(countedLines(lire(id), projet().subOperations).filter((l) => l.tirelireId).map((l) => [l.tirelireId!, l.amount]));
const champs = (id: string) => tous<HTMLInputElement>('.part-repartie input', panneau(id)!).map((i) => i.value);

const groupe = () => document.querySelector<HTMLFormElement>('main form.edit')!;
const appliquer = () => groupe().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const apercu = (libelle: string) => tous('.apercu-virements .row', groupe()).find((r) => t(r).includes(libelle))!;
const reponse = (v: string) => groupe().querySelector<HTMLInputElement>(`input[value="${v}"]`)!;
async function choisir(l: Ledger) {
  await ouvrir(l);
  await grouper();
}
async function grouper(compte = CHARGES) {
  await presser(tous<HTMLButtonElement>('main button').find((b) => /^Actions sur/.test(t(b)))!);
  await saisir(tous('label', groupe()).find((x) => t(x).startsWith('Confirmer les virements avec un compte'))!.querySelector('select')!, compte);
}
const listeVers = () => tous<HTMLSelectElement>('select', panneauDeSelection()!).find((s) => t(s.options[0]).startsWith('Virement interne vers'))!;

describe('[niveau 1] #877 · I10. rien ne s’écrit avant la réponse', () => {
  const gestes: Array<[string, Ledger, string, () => Promise<void>]> = [
    ['confirmer', livre(), 'retour', () => presser(bouton('retour', /^Virement depuis Charges$/))],
    ['choisir le compte', livre([complement]), 'complement', async () => {
      await presser(ligne('complement').querySelector<HTMLButtonElement>('button.label')!);
      await saisir(listeVers(), CHARGES);
    }],
    ['apparier', livre([complement, recu]), 'recu', () => presser(bouton('recu', /^Apparier$/))],
  ];
  it.each(gestes)('%s : la répartition se montre, rien n’est écrit, et fermer ne l’écrit pas', async (_nom, l, id, geste) => {
    await ouvrir(l);
    const avant = etat();
    await geste();
    expect([!!panneau(id), etat()]).toEqual([true, avant]);
    await presser(tous<HTMLButtonElement>('button', panneau(id)!).find((b) => t(b) === 'Fermer')!);
    expect([panneau(id), etat()]).toEqual([null, avant]);
  });

  it('plusieurs : rien n’est choisi d’avance, et « Appliquer » n’écrit rien sans ce choix', async () => {
    await choisir(livre([retour, divers]));
    const avant = etat();
    expect([appliquer().disabled, reponse('repartir').checked, reponse('laisser').checked]).toEqual([true, false, false]);
    groupe().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await rendu();
    expect(etat()).toBe(avant);
  });
});

describe('[niveau 2] #877 · une opération', () => {
  it('5, 7 et 11. confirmer montre, fermer n’écrit rien, valider écrit tout en deux gestes', async () => {
    await ouvrir(livre());
    const avant = etat();
    expect(panneau('retour')).toBeNull();
    await presser(bouton('retour', /^Virement depuis Charges$/));
    expect(t(panneau('retour')!)).toMatch(/Virement depuis Charges, à écrire/);
    expect(champs('retour')).toEqual(['180,00', '0,00']);
    expect(etat()).toBe(avant);
    await presser(bouton('retour', /^Fermer$/));
    expect([panneau('retour'), etat()]).toEqual([null, avant]);
    await presser(bouton('retour', /^Virement depuis Charges$/));
    await presser(bouton('retour', /^Valider la répartition$/));
    expect(lire('retour')).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    expect([parts('retour'), panneau('retour')]).toEqual([{ eau: 18000 }, null]);
  });

  it('5. laisser non affecté écrit le virement seul, et rien ne se repropose ; corriger écrit la correction', async () => {
    await ouvrir(livre());
    await presser(bouton('retour', /^Virement depuis Charges$/));
    await presser(bouton('retour', /^Laisser hors tirelires$/));
    expect(lire('retour')).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    expect([parts('retour'), panneau('retour'), ligne('retour').querySelector('.valider-repartition')]).toEqual([{}, null, null]);
    await ouvrir(livre());
    await presser(bouton('retour', /^Virement depuis Charges$/));
    await saisir(panneau('retour')!.querySelector<HTMLInputElement>('.part-repartie input')!, '100');
    await presser(bouton('retour', /^Valider la répartition$/));
    expect(parts('retour')).toEqual({ eau: 10000 });
  });

  it('14. le compte choisi à la main, puis « Apparier » depuis l’une et l’autre ligne', async () => {
    await ouvrir(livre([complement]));
    const avant = etat();
    await presser(ligne('complement').querySelector<HTMLButtonElement>('button.label')!);
    await saisir(listeVers(), CHARGES);
    expect([champs('complement'), etat(), listeVers().value]).toEqual([['90,00', '60,00'], avant, '']);
    await presser(tous<HTMLButtonElement>('button', panneau('complement')!).find((b) => t(b) === 'Valider la répartition')!);
    expect(parts('complement')).toEqual({ eau: -9000, assurance: -6000 });
    for (const id of ['complement', 'recu']) {
      await ouvrir(livre([complement, recu]));
      await presser(bouton(id, /^Apparier$/));
      expect(champs(id)).toEqual(['90,00', '60,00']);
      await presser(bouton(id, /^Valider la répartition$/));
      expect([lire('complement').state, lire('recu').state, parts('complement')]).toEqual(['locked', 'locked', { eau: -9000, assurance: -6000 }]);
      for (const x of ['complement', 'recu']) expect(t(ligne(x))).toMatch(/Eau.*90,00.*Assurance.*60,00/);
    }
  });

  it('16. sans tirelire, un geste écrit aussitôt', async () => {
    await ouvrir(livre([retour], { tirelires: false }));
    await presser(bouton('retour', /^Virement depuis Charges$/));
    expect([panneau('retour'), lire('retour').state]).toEqual([null, 'locked']);
  });
});

describe('[niveau 2] #877 · plusieurs', () => {
  it('9, 10 et 15. l’aperçu montre chaque répartition, attend la réponse, se relit quand on décoche, et s’écrit', async () => {
    await choisir(livre([retour, divers]));
    expect(t(apercu('MOTIF: EAU'))).toMatch(/Eau 180,00 €/);
    expect(t(apercu('DIVERS'))).toMatch(/Assurance 50,00 €/);
    expect([appliquer().disabled, reponse('repartir').checked, reponse('laisser').checked]).toEqual([true, false, false]);
    await presser(apercu('MOTIF: EAU').querySelector('input')!);
    expect(t(apercu('DIVERS'))).toMatch(/Eau 50,00 €/);
    await presser(apercu('MOTIF: EAU').querySelector('input')!);
    await presser(reponse('repartir'));
    expect(appliquer().disabled).toBe(false);
    await presser(appliquer());
    expect([parts('retour'), parts('divers')]).toEqual([{ eau: 18000 }, { assurance: 5000 }]);
  });

  it('8. une question ouverte sur la ligne, l’opération confirmée par le groupe : remise à zéro, elle ne se rouvre pas', async () => {
    for (const choix of ['laisser', 'repartir']) {
      await ouvrir(livre([retour, divers]));
      await presser(bouton('retour', /^Virement depuis Charges$/));
      expect(panneau('retour')).not.toBeNull();
      await grouper();
      await presser(reponse(choix));
      await presser(appliquer());
      expect([lire('retour').state, panneau('retour')]).toEqual(['locked', null]);
      expect(app.applyPatch(resetOperation(projet(), 'retour'))).toBe(true);
      await rendu();
      expect([lire('retour').state, panneau('retour')]).toEqual(['untreated', null]);
      expect(bouton('retour', /^Virement depuis Charges$/)).toBeDefined();
    }
  });

  it('8. de même, le compte choisi à la main sur la ligne, puis un autre dans le groupe', async () => {
    const epargne = op('epargne', '2026-10-02', -5000, 'VIR INST POUR: M. DUPONT MOTIF: EPARGNE', undefined, { state: 'locked', transferAccountId: 'livret' });
    const l = livre([retour, epargne]);
    await ouvrir({ ...l, accounts: [...l.accounts, { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' }] });
    await presser(ligne('retour').querySelector<HTMLButtonElement>('button.label')!);
    await saisir(listeVers(), CHARGES);
    expect(panneau('retour')).not.toBeNull();
    // Le panneau fermé, la question reste sur la ligne.
    await fermerLePanneau();
    expect(ligne('retour').querySelector('.repartition-du-geste')).not.toBeNull();
    await grouper('livret');
    await presser(appliquer());
    expect([lire('retour').transferAccountId, panneau('retour')]).toEqual(['livret', null]);
  });

  it('9. laissées toutes non affectées ; sans répartition, le panneau d’aujourd’hui', async () => {
    await choisir(livre([retour, divers]));
    await presser(reponse('laisser'));
    await presser(appliquer());
    expect([lire('retour').state, lire('divers').state, parts('retour'), parts('divers')]).toEqual(['locked', 'locked', {}, {}]);
    await choisir(livre([retour, divers], { tirelires: false }));
    expect([groupe().querySelector('.reponse-repartition'), appliquer().disabled]).toEqual([null, false]);
  });
});
