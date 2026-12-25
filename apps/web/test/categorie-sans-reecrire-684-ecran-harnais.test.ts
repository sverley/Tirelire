// @vitest-environment jsdom
/**
 * Harnais d'audit de #684, composé parmi les tests du codeur : à l'écran, sans navigateur, ce que disent et demandent
 * le panneau « Relier une catégorie » du Bilan, celui d'une catégorie, sa suppression, l'étape de l'assistant et un
 * budget proposé, quand le geste touche des flux prévus.
 * Le cœur et la ligne de commande : `packages/core/test/categorie-sans-reecrire-684-harnais.test.ts`. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyLedger, euros, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, saisir, t, tous, validerTelQuel } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const questions = (l: ParentNode = document) => tous('.question-passe', l);
const loyers = () => projet().plannedFlows.filter((f) => f.name === 'Loyer' && !f.deletedAt).sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? '')).map((f) => [f.activeFrom, f.activeTo, f.action]);
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const UN = { categoryId: 'logement' };

function donnees(tirelireId?: string): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 'maison', name: 'Maison', placement: [], openingBalances: [], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'maison', kind: 'recurring', amount: euros(100), periodicity: mensuel('2026-01-01'), priority: 1 });
  l.categories.push({ id: 'logement', name: 'Logement', nature: 'expense', ...(tirelireId ? { tirelireId } : {}) });
  l.plannedFlows.push({ id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: 'acc-principal', periodicity: mensuel('2026-01-05'), dateWindowDays: 5, action: UN });
  for (const m of ['02', '03', '04', '05']) {
    l.operations.push({ id: `a${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-${m}-12`, label: 'BRICO', normalizedLabel: 'BRICO', amount: euros(-50), state: 'locked' });
    l.subOperations.push({ id: `a${m}-s`, operationId: `a${m}`, categoryId: 'logement', share: { kind: 'variable' } });
  }
  return l;
}
async function ouvrir(tirelireId?: string, sansBesoin = false, sansAchat = false) {
  fixerLeJour('2026-06-10');
  await ouvrirLApplication();
  const l = donnees(tirelireId);
  if (sansBesoin) l.needs = [];
  if (sansAchat) (l.operations = []), (l.subOperations = []);
  await app.replaceWith(l);
  await rendu();
}
const COUPE = [[undefined, '2026-06-30', { ...UN, allocation: [{ ...UN, tirelireId: 'maison', share: { kind: 'variable' } }] }], ['2026-07-01', undefined, UN]];

describe('[niveau 1] #684 — la question d’un lien de catégorie', () => {
  const accord = vi.fn(() => true);
  beforeEach(() => {
    accord.mockClear();
    window.confirm = accord;
  });

  it('au Bilan : le panneau nomme le flux, « Valider » pose la question, « Annuler » rend la saisie', async () => {
    await ouvrir();
    await allerAuBilan('Ce qui a été dépensé');
    await presser(bouton('Relier une catégorie')!);
    const form = () => document.querySelector<HTMLFormElement>('form.relier-categories')!;
    const valider = async () => (form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })), rendu());
    expect(form().querySelector('[data-flux-touches]')).toBeNull();
    await presser(form().querySelector<HTMLInputElement>('.choix-categories input')!);
    expect(t(form().querySelector('[data-flux-touches]'))).toBe('Le flux prévu « Loyer » se paiera dans la tirelire « Maison ».');
    const avant = JSON.stringify(projet());
    await valider();
    expect(t(questions(form())[0]!)).toMatch(/« Loyer », 5 occurrences.*4.000,00.*À partir du 1er juillet 2026.*Changer aussi le passé.*Annuler$/);
    await presser(bouton('Annuler', questions()[0]!)!);
    expect([questions().length, form().querySelector<HTMLInputElement>('.choix-categories input')!.checked, JSON.stringify(projet())]).toEqual([0, true, avant]);
    await valider();
    await presser(bouton('À partir du 1er juillet 2026')!);
    expect(form()).toBeNull();
    expect(loyers()).toEqual([[undefined, '2026-06-30', { ...UN, allocation: [{ ...UN, share: { kind: 'variable' } }] }], ['2026-07-01', undefined, UN]]);
    expect(projet().categories[0]!.tirelireId).toBe('maison');
  });

  it('à l’écran Catégories : le panneau, puis la suppression, sans confirmation du navigateur', async () => {
    await ouvrir('maison');
    await ecran('Catégories');
    const form = () => document.querySelector<HTMLElement>('form.edit')!;
    await presser(bouton('Modifier')!);
    expect(form().querySelector('[data-flux-touches]')).toBeNull();
    await saisir(tous<HTMLSelectElement>('select', form())[2]!, '');
    expect(t(form().querySelector('[data-flux-touches]'))).toBe('Le flux prévu « Loyer » se paiera directement sur le compte.');
    await presser(bouton('Enregistrer', form())!);
    expect(questions(form())).toHaveLength(1);
    // Supprimer remplace la question du panneau, sous la ligne.
    await presser(bouton('Supprimer')!);
    expect([questions().length, questions(document.querySelector('.ligne-categorie')!).length]).toEqual([1, 1]);
    expect(t(questions()[0]!)).toContain('Les opérations déjà classées avec cette catégorie gardent leur ventilation.');
    await ecran('Plan');
    await ecran('Catégories');
    expect([questions().length, loyers()]).toEqual([0, [[undefined, undefined, UN]]]);
    await presser(bouton('Modifier')!);
    await saisir(tous<HTMLSelectElement>('select', form())[2]!, '');
    await presser(bouton('Enregistrer', form())!);
    await presser(bouton('À partir du 1er juillet 2026', form())!);
    expect(form()).toBeNull();
    expect(loyers()).toEqual(COUPE);
    expect(accord).not.toHaveBeenCalled();
    // La version qui reste n'a pas de passé : la suppression ne demande que sa confirmation.
    await presser(bouton('Supprimer')!);
    expect(accord).toHaveBeenCalledTimes(1);
    expect(projet().categories.filter((c) => !c.deletedAt)).toEqual([]);
  });

  it('dans l’assistant : la même question sous la ligne, écrite dans le brouillon ; changer d’étape l’abandonne', async () => {
    await ouvrir('maison', false, true);
    await rouvrirAuxComptes();
    expect(await etape('Catégories')).toBe(true);
    await presser(bouton('×', document.querySelector('.ligne-categorie')!)!);
    expect(questions()).toHaveLength(1);
    await etape('Charges fixes');
    await etape('Catégories');
    expect(questions()).toHaveLength(0);
    await presser(bouton('×', document.querySelector('.ligne-categorie')!)!);
    await presser(bouton('À partir du 1er juillet 2026')!);
    expect(loyers()).toEqual([[undefined, undefined, UN]]);
    await validerTelQuel();
    expect(loyers()).toEqual([[undefined, '2026-06-30', { tirelireId: 'maison' }], ['2026-07-01', undefined, undefined]]);
  });

  it('un budget proposé dit quels flux il fera payer, et le redit une fois gardé', async () => {
    await ouvrir('maison', true);
    await allerAuBilan('À ajuster');
    await rendu();
    await presser(tous<HTMLButtonElement>('button.ouvrir-propositions')[0]!);
    // Déjà reliée à cette tirelire : rien ne change ; vers une nouvelle, le flux se nomme.
    const p = () => tous('[data-proposition="budget:tirelire:maison"]')[0]!;
    expect(p().querySelector('[data-flux-touches]')).toBeNull();
    await presser(bouton('Modifier', p())!);
    await saisir(p().querySelector<HTMLSelectElement>('select.tirelire')!, '');
    await saisir(p().querySelector<HTMLInputElement>('input.nom')!, 'Foyer');
    const dit = 'Le flux prévu « Loyer » se paiera dans la tirelire « Foyer » à partir du 1er juin 2026 ; avant, il reste ce qu’il était.';
    expect(t(p().querySelector('[data-flux-touches]'))).toBe(dit);
    await presser(bouton('Enregistrer', p())!);
    expect(t(tous('.enregistre')[0]!)).toContain(dit);
    expect(loyers()).toEqual([[undefined, '2026-05-31', { ...UN, allocation: [{ ...UN, tirelireId: 'maison', share: { kind: 'variable' } }] }], ['2026-06-01', undefined, UN]]);
  });
});
