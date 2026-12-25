// @vitest-environment jsdom
/** Tests du codeur de #877 : à l'écran Opérations, la répartition dans le geste qui écrit un virement. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { countedLines, resetOperation, type Ledger } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import { CHARGES, JOUR, complement, divers, livre, recu, retour } from '../../../packages/core/test/repartition-confirmation-877';

fixerLeJour(JOUR);

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}
const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;
const bouton = (id: string, texte: RegExp) => tous<HTMLButtonElement>('button', ligne(id)).find((b) => texte.test(t(b)))!;
const panneau = (id: string) => ligne(id).querySelector('.repartition-du-geste');
const etat = () => JSON.stringify([projet().operations, projet().subOperations]);
const lire = (id: string) => projet().operations.find((o) => o.id === id)!;
const parts = (id: string) => Object.fromEntries(countedLines(lire(id), projet().subOperations).filter((l) => l.tirelireId).map((l) => [l.tirelireId!, l.amount]));
const champs = (id: string) => tous<HTMLInputElement>('.part-repartie input', panneau(id)!).map((i) => i.value);

describe('[niveau 4] #877 · une opération', () => {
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
    await presser(bouton('retour', /^Laisser non affecté$/));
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
    const liste = () => tous<HTMLSelectElement>('select', ligne('complement')).find((s) => t(s.options[0]).startsWith('Virement interne vers'))!;
    await saisir(liste(), CHARGES);
    expect([champs('complement'), etat(), liste().value]).toEqual([['90,00', '60,00'], avant, '']);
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

describe('[niveau 4] #877 · plusieurs', () => {
  const groupe = () => document.querySelector<HTMLFormElement>('main form.edit')!;
  const appliquer = () => groupe().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const apercu = (libelle: string) => tous('.apercu-virements .row', groupe()).find((r) => t(r).includes(libelle))!;
  const reponse = (v: string) => groupe().querySelector<HTMLInputElement>(`input[value="${v}"]`)!;
  async function choisir(l: Ledger) {
    await ouvrir(l);
    await grouper();
  }
  async function grouper() {
    await presser(tous<HTMLButtonElement>('main button').find((b) => /^Actions sur/.test(t(b)))!);
    await saisir(tous('label', groupe()).find((x) => t(x).startsWith('Confirmer les virements avec un compte'))!.querySelector('select')!, CHARGES);
  }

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

  it('9. laissées toutes non affectées ; sans répartition, le panneau d’aujourd’hui', async () => {
    await choisir(livre([retour, divers]));
    await presser(reponse('laisser'));
    await presser(appliquer());
    expect([lire('retour').state, lire('divers').state, parts('retour'), parts('divers')]).toEqual(['locked', 'locked', {}, {}]);
    await choisir(livre([retour, divers], { tirelires: false }));
    expect([groupe().querySelector('.reponse-repartition'), appliquer().disabled]).toEqual([null, false]);
  });
});
