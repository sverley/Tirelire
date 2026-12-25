// @vitest-environment jsdom
/**
 * Harnais d'audit de #682 à l'écran, composé des tests du codeur, sans navigateur : la question d'une suppression sur
 * la ligne d'un flux, à l'écran Flux prévus et à l'étape de l'assistant, et ce que dit une tirelire proposée. Le cœur
 * et la ligne de commande :
 * `packages/core/test/supprimer-flux-682-harnais.test.ts`. Données inventées (D84).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { allerAuBilan, app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, saisir, t, tous, validerTelQuel } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const ligne = (nom: string, n = 0) => tous('main .ligne-flux').filter((l) => l.querySelector<HTMLInputElement>('input.nom')!.value === nom)[n]!;
const champ = (l: ParentNode, nom: string) => l.querySelector<HTMLInputElement>(`input[aria-label="${nom}"]`)!;
const questions = (l: ParentNode = document) => tous('.question-passe', l);
const flux = (id: string) => projet().plannedFlows.find((f) => f.id === id && !f.deletedAt);
const mensuel = (jour: string) => ({ interval: 1, unit: 'month' as const, anchorDate: `2026-01-${jour}` });
const charge = (id: string, name: string, periodicity: object = mensuel('05')) =>
  app.upsert('plannedFlows', { id, name, kind: 'fixedCharge', amount: -80000, accountId: 'acc-principal', periodicity, dateWindowDays: 3 } as never);

describe('[niveau 1] #682 — la question d’une suppression, et la tirelire proposée', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    charge('loyer', 'Loyer');
    charge('box', 'Box');
    charge('neuf', 'Neuf', { interval: 1, unit: 'month', anchorDate: '2026-06-20' });
    await ecran('Flux prévus');
  });

  it('la question remplace la confirmation et la correction en attente ; « Annuler » garde le panneau ouvert', async () => {
    const accord = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const avant = JSON.stringify(projet().plannedFlows);
    await presser(bouton('Modifier', ligne('Loyer'))!);
    await saisir(champ(ligne('Loyer'), 'Montant'), '900');
    await presser(bouton('Supprimer', ligne('Loyer'))!);
    expect(accord).not.toHaveBeenCalled();
    expect(questions()).toHaveLength(1);
    expect(t(questions(ligne('Loyer'))[0]!)).toMatch(/^Ce flux compte déjà dans des périodes passées.*5 occurrences.*4.000,00.*Arrêter au 30 juin 2026.*Supprimer, passé compris.*Annuler$/);
    expect(champ(ligne('Loyer'), 'Montant').value).toBe('800,00');
    await presser(bouton('Annuler', ligne('Loyer'))!);
    expect(questions()).toHaveLength(0);
    expect(document.querySelector('form.edit')).not.toBeNull();
    await presser(bouton('Supprimer', ligne('Loyer'))!);
    await ecran('Plan');
    await ecran('Flux prévus');
    expect(questions()).toHaveLength(0);
    expect(JSON.stringify(projet().plannedFlows)).toBe(avant);
    await presser(bouton('Supprimer', ligne('Neuf'))!);
    expect(accord).toHaveBeenCalledTimes(1);
    accord.mockRestore();
  });

  it('[niveau 2] supprimer efface la question du panneau ouvert, et enregistrer le panneau celle de la suppression', async () => {
    const form = () => document.querySelector<HTMLElement>('form.edit')!;
    await presser(bouton('Modifier', ligne('Box'))!);
    await saisir(tous('label', form()).find((x) => t(x).startsWith('Type'))!.querySelector('select')!, 'income');
    await presser(bouton('Enregistrer', form())!);
    expect(questions(form())).toHaveLength(1);
    await presser(bouton('Supprimer', ligne('Box'))!);
    expect([questions().length, questions(ligne('Box')).length]).toEqual([1, 1]);
    await presser(bouton('Enregistrer', form())!);
    expect([questions().length, questions(form()).length]).toEqual([1, 1]);
    await presser(bouton('Annuler', questions(form())[0]!)!);
    await ecran('Plan');
    await ecran('Flux prévus');
    expect(flux('box')).toMatchObject({ kind: 'fixedCharge' });
  });

  it('« Arrêter » et « Supprimer, passé compris » écrivent et ferment le panneau', async () => {
    await presser(bouton('Modifier', ligne('Loyer'))!);
    await presser(bouton('Supprimer', ligne('Loyer'))!);
    await presser(bouton('Arrêter au 30 juin 2026', ligne('Loyer'))!);
    expect(flux('loyer')).toMatchObject({ activeTo: '2026-06-30', amount: -80000 });
    expect(document.querySelector('form.edit')).toBeNull();
    await presser(bouton('Supprimer', ligne('Loyer'))!);
    expect(tous('button', questions()[0]!).map(t)).toEqual(['Supprimer, passé compris', 'Annuler']);
    await presser(bouton('Supprimer, passé compris', ligne('Loyer'))!);
    expect(flux('loyer')).toBeUndefined();
  });

  it('une tirelire proposée dit quand le flux devient son échéance, et le redit une fois gardée', async () => {
    charge('taxe', 'Taxe', { interval: 1, unit: 'year', anchorDate: '2026-03-15' });
    app.upsert('operations', { id: 'achat', accountId: 'acc-principal', origin: 'imported', date: '2026-06-02', label: 'Achat', normalizedLabel: 'ACHAT', amount: -1000, state: 'untreated' } as never);
    await rendu();
    await allerAuBilan('À ajuster');
    await rendu();
    await presser(tous<HTMLButtonElement>('button.ouvrir-propositions')[0]!);
    const p = tous('[data-proposition="echeance:taxe"]')[0]!;
    expect(t(p)).toContain('Le flux « Taxe » deviendra l’échéance de cette tirelire à partir du 1er juin 2026 ; avant, il reste ce qu’il était.');
    await presser(bouton('Garder', p)!);
    expect(t(tous('.enregistre')[0]!)).toContain('à partir du 1er juin 2026 ; avant, il reste ce qu’il était.');
    expect(projet().plannedFlows.filter((f) => f.name === 'Taxe').sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? '')).map((f) => [f.kind, f.activeFrom, f.activeTo])).toEqual([['fixedCharge', undefined, '2026-05-31'], ['dueDate', '2026-06-01', undefined]]);
  });

  it('l’assistant pose la même question, et écrit dans le brouillon', async () => {
    await rouvrirAuxComptes();
    expect(await etape('Charges fixes')).toBe(true);
    await presser(bouton('×', ligne('Box'))!);
    await presser(bouton('Arrêter au 30 juin 2026', ligne('Box'))!);
    expect(flux('box')).not.toHaveProperty('activeTo');
    await validerTelQuel();
    expect(flux('box')).toMatchObject({ activeTo: '2026-06-30' });
  });
});
