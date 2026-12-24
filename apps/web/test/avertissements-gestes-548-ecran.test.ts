// @vitest-environment jsdom
/** Tests du codeur de #548, sans navigateur : chaque avertissement du budget mène à ce qui le corrige, au Plan (points 1 à 5, 7) et dans l'assistant (point 6). */
import { beforeEach, describe, expect, it } from 'vitest';
import { periodsAround, readPlanScreenWarnings, smoothingAnswer, writeSmoothingAnswer, type Ledger } from '@tirelire/core';
import { allerA, app, cliquerExactement, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous, validerTelQuel } from './ecran';
import { LECTURE, quiNeTientPas, sansRevenu, sousLaMarge } from './avertissements-548-donnees';
import { money } from '../src/lib/format';

fixerLeJour(LECTURE);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const lignes = () => tous('main .avertissement');
const bouton = (l: ParentNode) => l.querySelector<HTMLButtonElement>('button')!;
const deCode = (code: string) => tous(`main [data-avertissement="${code}"]`);
const contenu = () => JSON.stringify(projet());
const actif = () => document.activeElement as HTMLElement;
const lien = () => t(tous('main a').find((a) => t(a).startsWith('‹'))!);
const revenir = async () => presser(tous('main a').find((a) => t(a).startsWith('‹'))!);
const periodeLue = () => t(tous('main .actions .btn.small.primary').find((b) => /^\S+ \d{4}$/.test(t(b)))!);
const avertis = (l: Ledger, from?: string) => readPlanScreenWarnings(l, LECTURE, from);
async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 4] #548 · 1 à 3 — au Plan', () => {
  it('[niveau 4] chaque avertissement a son bouton, la marge négative aucun ; les montants ; des noms accessibles distincts', async () => {
    const l = quiNeTientPas();
    await poser(l);
    const lus = avertis(l);
    expect(lignes().map((x) => t(x.querySelector('.texte')))).toEqual(lus.map((a) => net(a.message)));
    lignes().forEach((x, i) => {
      const a = lus[i]!;
      expect(t(x.querySelector('button'))).toBe({ negativeMargin: '', unfunded: 'Modifier ce besoin', reduced: 'Modifier ce besoin', bankOrderDrift: 'Voir cet ordre', bankOrderPartDrift: 'Voir cet ordre' }[a.code as string]);
      expect(t(x.querySelector('.montant'))).toBe(a.code === 'negativeMargin' ? net(`il manque ${money(a.missing)}`) : 'uncovered' in a ? net(`${money(a.uncovered)} non couverts`) : '');
    });
    const noms = tous('main button[aria-label]').map((b) => b.getAttribute('aria-label')!);
    expect(new Set(noms).size).toBe(noms.length);
    for (const b of tous('main button[aria-label]')) expect(b.getAttribute('aria-label')!.startsWith(t(b))).toBe(true);
  });

  it('[niveau 4] « Modifier ce besoin » ouvre le panneau du besoin nommé, à venir ou clos compris, sans rien écrire ; « ‹ Plan » ramène à la période', async () => {
    const l = quiNeTientPas();
    await poser(l);
    const avant = contenu();
    let masques = 0;
    for (const p of periodsAround(l, LECTURE, 0, 3))
      for (const a of avertis(l, p.start)) {
        if (!('needId' in a) || !a.needId) continue;
        expect(await cliquerExactement(p.label)).toBe(true);
        const avantVue = l.needs.find((n) => n.id === a.needId)!;
        if (avantVue.activeFrom && avantVue.activeFrom > LECTURE) masques++;
        await presser(bouton(lignes().find((x) => t(x.querySelector('.texte')) === net(a.message))!));
        expect(app.view).toBe('tirelires');
        const panneau = tous('main [data-panneau-besoin]');
        expect(panneau.map((x) => x.dataset['panneauBesoin'])).toEqual([a.needId]);
        expect(panneau[0]!.contains(actif())).toBe(true);
        expect(lien()).toBe('‹ Plan');
        expect(await cliquerExactement('Annuler')).toBe(true);
        await revenir();
        expect(periodeLue()).toBe(p.label);
      }
    expect(masques, 'aucun besoin à venir : le filtre n’est pas éprouvé').toBeGreaterThan(0);
    expect(contenu()).toBe(avant);
  });

  it('[niveau 4] un besoin supprimé entre-temps n’ouvre rien', async () => {
    await poser(quiNeTientPas());
    app.corriger('tirelires', periodsAround(app.ledger, LECTURE, 0, 0)[0]!, { quoi: 'besoin', id: 'disparu' });
    await rendu();
    expect(t(document.querySelector('main h1'))).toBe('Tirelires');
    expect(tous('main [data-panneau-besoin]')).toEqual([]);
  });

  it('[niveau 4] « Ajouter un revenu » : le formulaire ouvert, son premier champ au focus ; ouvert autrement, l’écran garde son lien et le Plan sa période', async () => {
    const l = sansRevenu();
    await poser(l);
    const avant = contenu();
    const suivante = periodsAround(l, LECTURE, 0, 1)[1]!;
    await cliquerExactement(suivante.label);
    await presser(bouton(deCode('noIncome')[0]!));
    expect(app.view).toBe('flows');
    const f = tous('main form[data-ajout="income"]')[0]!;
    expect(actif()).toBe(f.querySelector('input'));
    // Le retour du téléphone fait le même chemin.
    app.retourner();
    await rendu();
    expect(periodeLue()).toBe(suivante.label);
    await allerA('Plus');
    expect(await ecran('Flux prévus')).toBe(true);
    expect(tous('main form[data-ajout]')).toEqual([]);
    expect(lien()).toBe('‹ Configuration');
    await allerA('Plan');
    expect(periodeLue()).toBe(periodsAround(l, LECTURE, 0, 0)[0]!.label);
    expect(contenu()).toBe(avant);
  });

  it('[niveau 4] « Changer la marge minimum » : le champ des Réglages au focus', async () => {
    await poser(sousLaMarge());
    await presser(bouton(deCode('belowCushion')[0]!));
    expect(app.view).toBe('settings');
    expect(t(actif().closest('label'))).toBe('Marge minimum');
    expect(lien()).toBe('‹ Plan');
  });

  it('[niveau 4] « Voir cet ordre » : la carte du compte, dans la même période ; à plusieurs ordres, « Voir ces ordres » : la ligne du premier', async () => {
    const l = quiNeTientPas();
    await poser(l);
    const suivante = periodsAround(l, LECTURE, 0, 1)[1]!;
    await cliquerExactement(suivante.label);
    await presser(bouton(deCode('bankOrderDrift')[0]!));
    expect(actif().dataset['comptePlan']).toBe('acc-livret');
    expect(periodeLue()).toBe(suivante.label);

    const deux = quiNeTientPas();
    const ordre = deux.plannedFlows.find((f) => f.id === 'flow-vir-livret')!;
    deux.plannedFlows.push({ ...ordre, id: 'second-ordre', name: 'Second virement' });
    await poser(deux);
    const b = bouton(deCode('bankOrderDrift')[0]!);
    expect(t(b)).toBe('Voir ces ordres');
    await presser(b);
    expect(app.view).toBe('flows');
    expect(actif().dataset['flux']).toBe('flow-vir-livret');
  });

  it('[niveau 4] la ligne propre d’un lissage décidé mène à « À ajuster »', async () => {
    const l = quiNeTientPas();
    await poser(l);
    // Un lissage décidé, puis son besoin retiré : la part reste sur une ligne propre à la tirelire (#666).
    writeSmoothingAnswer(app.store, smoothingAnswer(app.ledger, 'need-tf', '2026-10-15', [{ date: '2026-08-28', amount: 90000 }]));
    app.remove('needs', 'need-tf');
    await rendu();
    const a = avertis(app.ledger).find((x) => 'uncovered' in x && !x.needId);
    expect(a, 'aucune ligne propre non couverte').toBeTruthy();
    const b = bouton(lignes().find((x) => t(x.querySelector('.texte')) === net(a!.message))!);
    expect(t(b)).toBe('Voir dans « À ajuster »');
    await presser(b);
    expect(app.view).toBe('review');
    expect(tous('main [data-groupes] [aria-pressed="true"]').map((x) => t(x).split(' ·')[0])).toEqual(['À ajuster']);
    expect(actif().dataset['groupe']).toBe('ajuster');
    await revenir();
    expect(app.view).toBe('plan');
  });

  it('[niveau 4] « Le budget, période par période » : le même geste sur chaque besoin non couvert (point 5)', async () => {
    const l = quiNeTientPas();
    await poser(l);
    const suivante = periodsAround(l, LECTURE, 0, 1)[1]!;
    const attendus = avertis(l, suivante.start).flatMap((a) => ('needId' in a && a.needId && 'uncovered' in a ? [a.needId] : []));
    const boutons = () => tous<HTMLButtonElement>(`main [data-periode="${suivante.key}"] button`).filter((b) => t(b) === 'Modifier ce besoin');
    expect(boutons()).toHaveLength(attendus.length);
    await presser(boutons()[0]!);
    expect(tous('main [data-panneau-besoin]').map((x) => x.dataset['panneauBesoin'])).toEqual([attendus[0]]);
  });

  it('[niveau 4] sans budget, aucun geste au Plan (U5)', async () => {
    const l = quiNeTientPas();
    Object.assign(l, { needs: [], tirelires: [], plannedFlows: [], shortfallAnswers: [] });
    await poser(l);
    expect(tous('main .avertissement').map((x) => x.dataset['avertissement'])).toEqual([]);
  });
});

describe('[niveau 4] #548 · 6 — dans l’assistant, au résumé', () => {
  async function auResume(l: Ledger) {
    await poser(l);
    app.demanderAssistant();
    await rendu();
    expect(await etape('Résumé')).toBe(true);
  }
  const montre = () => JSON.stringify(app.assistantLedger);
  const laDemarche = () => t(tous('.wstep.active')[0]!);

  it('[niveau 4] chaque besoin mène à l’étape de son genre, son montant au focus ; le brouillon ne change pas', async () => {
    const l = quiNeTientPas();
    await auResume(l);
    const avant = montre();
    const etapes = { recurring: 'Budgets', dueDate: 'Pas tous les mois', goal: 'Épargne' } as Record<string, string>;
    const vues = new Set<string>();
    for (const a of avertis(l)) {
      if (!('needId' in a) || !a.needId) continue;
      await presser(bouton(lignes().find((x) => t(x.querySelector('.texte')) === net(a.message))!));
      const genre = l.needs.find((n) => n.id === a.needId)!.kind;
      expect(laDemarche()).toBe(etapes[genre]);
      vues.add(genre);
      expect(actif().matches('input.mt')).toBe(true);
      expect(actif().closest<HTMLElement>('[data-besoin]')?.dataset['besoin']).toBe(a.needId);
      await etape('Résumé');
    }
    expect(vues.size).toBeGreaterThan(1);
    await presser(bouton(deCode('bankOrderDrift')[0]!));
    expect(laDemarche()).toBe('Résumé');
    expect(actif().getAttribute('aria-label')).toBe('Ce que la banque vire');
    expect(actif().closest<HTMLElement>('[data-ordre]')?.dataset['ordre']).toBe('flow-vir-livret');
    expect(montre()).toBe(avant);
  });

  it('[niveau 4] sans revenu, l’étape Revenus ; sous la marge, l’étape Comptes ; budget validé, plus aucun bouton', async () => {
    await auResume(sansRevenu());
    await presser(bouton(deCode('noIncome')[0]!));
    expect(laDemarche()).toBe('Revenus');
    expect(actif()).toBe(tous('main form[data-ajout="income"] input')[0]);
    await ouvrirLApplication();
    await auResume(sousLaMarge());
    await presser(bouton(deCode('belowCushion')[0]!));
    expect(laDemarche()).toBe('Comptes');
    expect(actif().getAttribute('aria-label')).toBe('Marge minimum');
    await validerTelQuel();
    expect(lignes().length).toBeGreaterThan(0);
    expect(tous('main .avertissement button')).toEqual([]);
  });

  it('[niveau 4] sur un projet vierge, le geste vers une étape jamais visitée ne garnit pas le brouillon', async () => {
    app.demanderAssistant();
    await rendu();
    await etape('Budgets');
    await etape('Résumé');
    const avant = montre();
    await presser(bouton(deCode('noIncome')[0]!));
    expect(laDemarche()).toBe('Revenus');
    expect(montre()).toBe(avant);
    await etape('Résumé');
    await etape('Revenus');
    expect(montre()).toBe(avant);
  });
});
