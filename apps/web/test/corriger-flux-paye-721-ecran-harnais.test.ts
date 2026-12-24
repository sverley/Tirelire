// @vitest-environment jsdom
/**
 * Harnais d'audit de #721 à l'écran, sans navigateur, composé parmi les tests du codeur : les questions d'une échéance, d'un prélèvement
 * qu'on n'attend plus et d'une tirelire, aux écrans Flux prévus et Tirelires et dans l'assistant. Le cœur et la ligne de
 * commande : `packages/core/test/corriger-flux-paye-721-harnais.test.ts`. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, saisir, t, tous, validerTelQuel } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const questions = (l: ParentNode = document) => tous('.question-passe', l);
const reponses = () => tous('button', questions()[0]!).map(t);
const tous12 = { interval: 12, unit: 'month' as const, anchorDate: '2026-03-15' };
const echeance = (nom: string) => {
  app.upsert('tirelires', { id: `t-${nom}`, name: nom, placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
  app.upsert('needs', { id: `n-${nom}`, tirelireId: `t-${nom}`, kind: 'dueDate', amount: 30000, periodicity: tous12, priority: 10 });
  app.upsert('plannedFlows', { id: nom, name: nom, kind: 'dueDate', amount: -30000, accountId: 'acc-principal', action: { tirelireId: `t-${nom}` }, periodicity: tous12, dateWindowDays: 7 });
};
const flux = (id: string) => projet().plannedFlows.find((f) => f.id === id && !f.deletedAt);
const carte = (nom: string) => tous('main .card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === nom)!;
const prelevement = (nom: string) => carte(nom).querySelector<HTMLInputElement>('.prelevement input')!;
const retirerLaCarte = (nom: string) => presser(carte(nom).querySelector<HTMLButtonElement>('button[title="Retirer cette tirelire"]')!);

describe('[niveau 1] #721 — les questions à l’écran', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    for (const nom of ['Taxe', 'Eau', 'Fioul']) echeance(nom);
    await ecran('Flux prévus');
  });

  it('supprimer une échéance pose la question sous sa ligne, panneau ouvert compris', async () => {
    const ligne = () => tous('main .row').find((l) => t(l).startsWith('Taxe'))!;
    await presser(bouton('Modifier', ligne())!);
    await presser(bouton('Supprimer', ligne())!);
    expect(t(questions()[0]!)).toMatch(/en retirerait 1 occurrence, pour un montant prévu de 300,00/);
    expect(reponses()).toEqual(['Arrêter au 30 juin 2026', 'Supprimer, passé compris', 'Annuler']);
    await presser(bouton('Annuler', questions()[0]!)!);
    expect([questions().length, flux('Taxe')!.activeTo]).toEqual([0, undefined]);
    await presser(bouton('Supprimer', ligne())!);
    await presser(bouton('Arrêter au 30 juin 2026')!);
    expect([flux('Taxe')!.activeTo, document.querySelector('form.edit')]).toEqual(['2026-06-30', null]);
  });

  it('décocher le prélèvement : « Annuler » laisse la case cochée', async () => {
    await ecran('Tirelires');
    prelevement('Eau').click();
    await rendu();
    expect(reponses()).toEqual(['Supprimer, passé compris', 'Annuler']);
    expect(prelevement('Eau').checked).toBe(false);
    await presser(bouton('Annuler', questions()[0]!)!);
    expect([questions().length, prelevement('Eau').checked, !!flux('Eau')]).toEqual([0, true, true]);
    prelevement('Eau').click();
    await rendu();
    await presser(bouton('Supprimer, passé compris')!);
    expect([questions().length, prelevement('Eau').checked, flux('Eau')]).toEqual([0, false, undefined]);
  });

  it('la date du solde initial : « Enregistrer » demande, toucher à la saisie efface la question', async () => {
    await presser(bouton('Modifier', carte('Fioul').querySelector<HTMLElement>(':scope > .actions')!)!);
    const form = () => document.querySelector<HTMLElement>('form.edit')!;
    const date = () => tous('label', form()).find((l) => t(l).startsWith('Date du solde initial'))!.querySelector('input')!;
    await saisir(date(), '2026-05-01');
    await presser(bouton('Enregistrer', form())!);
    expect(t(questions(form())[0]!)).toMatch(/« Fioul », 1 occurrence, pour un montant prévu de 300,00/);
    expect(reponses()).toEqual(['Changer aussi le passé', 'Annuler']);
    await saisir(date(), '2026-04-01');
    expect(questions()).toHaveLength(0);
    await presser(bouton('Enregistrer', form())!);
    await presser(bouton('Annuler', questions()[0]!)!);
    expect(projet().tirelires.find((x) => x.name === 'Fioul')!.openingDate).toBe('2026-01-01');
    await presser(bouton('Annuler', form())!);
  });

  it('supprimer une tirelire : la question remplace la confirmation ; l’assistant pose la même', async () => {
    window.confirm = () => {
      throw new Error('aucune confirmation');
    };
    await retirerLaCarte('Fioul');
    expect(t(questions()[0]!)).toMatch(/« Fioul », 1 occurrence/);
    expect(reponses()).toEqual(['Supprimer, passé compris', 'Annuler']);
    await presser(bouton('Annuler', questions()[0]!)!);
    expect(questions()).toHaveLength(0);
    await rouvrirAuxComptes();
    expect(await etape('Pas tous les mois')).toBe(true);
    await retirerLaCarte('Fioul');
    expect(reponses()).toEqual(['Supprimer, passé compris', 'Annuler']);
    await presser(bouton('Supprimer, passé compris')!);
    expect(carte('Fioul')).toBeUndefined();
    expect(flux('Fioul')).toBeDefined();
    await validerTelQuel();
    expect(flux('Fioul')).toBeUndefined();
  });
});
