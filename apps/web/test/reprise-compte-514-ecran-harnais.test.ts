// @vitest-environment jsdom
/**
 * Harnais d'audit de #514 — reprendre sur le compte principal les tirelires d'un compte, à l'écran Comptes, sans navigateur : le bouton,
 * le panneau, ce qu'il dit et ce qu'il écrit. L'exemple est celui de l'issue. Repris du codeur ; niveau 1 pour I10 (rien ne s'écrit sans le geste, ni autre chose que ce qui est montré). Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { applyPatchToLedger, editDivision, type Ledger } from '@tirelire/core';
import { CHARGES, JOUR, livre, op, retour, tirelire } from '../../../packages/core/test/reprise-compte-514';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

fixerLeJour(JOUR);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const NOM = 'Reprendre ses tirelires sur « Compte courant »';
const carte = (nom: string) => tous('.card').find((c) => c.querySelector<HTMLInputElement>(':scope > .ligne-compte > input')?.value === nom)!;
const bouton = (texte: string, dans: ParentNode) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const panneau = () => document.querySelector<HTMLFormElement>('[data-reprise]')!;
const ligne = (attribut: string, id: string) => panneau().querySelector<HTMLElement>(`[${attribut}="${id}"]`)!;
const caseDe = (e: HTMLElement) => e.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
const dit = (attribut: string) => t(panneau().querySelector(`[${attribut}]`));

async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  expect(await ecran('Comptes')).toBe(true);
}
async function ouvrir(l: Ledger) {
  await poser(l);
  await presser(bouton(NOM, carte('Charges'))!);
}
beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 2] #514 · le panneau de l’écran Comptes', () => {
  it('[niveau 1] points 1, 2, 7, 8, 10, 15 et 18 : le bouton, le panneau qui nomme le compte et ce qu’il dit ; « Annuler » n’écrit rien', async () => {
    await poser(livre());
    expect(bouton(NOM, carte('Compte courant'))).toBeUndefined();
    expect(bouton(NOM, carte('Livret'))).toBeDefined();
    const avant = JSON.stringify(projet());
    await presser(bouton(NOM, carte('Charges'))!);
    expect(t(panneau().querySelector('.titre-panneau'))).toBe('Reprendre ses tirelires — Charges');
    expect(t(ligne('data-reprise-tirelire', 'eau'))).toBe('Eaule reste sur Charges → le reste sur Compte courant');
    expect(t(ligne('data-reprise-retour', 'retour'))).toContain('Rembourse « PRELEVEMENT DE: EAU DU SUD »');
    expect(t(ligne('data-reprise-retour', 'retour'))).toContain('Repris à : Eau 180,00 €.');
    expect(tous<HTMLInputElement>('input[type="checkbox"]', panneau()).map((x) => x.checked)).toEqual([true, true, true]);
    expect(dit('data-reprise-soldes')).toContain('Eau : de 180,00 € à 0,00 €');
    expect(dit('data-reprise-soldes')).toContain('Assurance : 120,00 €, inchangé');
    expect(dit('data-reprise-banque')).toContain('Supprimer l’ordre « Virement Charges » de 100,00 €, libellé « PROVISIONS CHARGES »');
    expect(dit('data-reprise-banque')).toContain('Ramener 120,00 € de « Charges » vers « Compte courant » : Assurance 120,00 €.');
    expect(dit('data-reprise-refus')).toContain('Assurance');
    expect(t(panneau())).not.toMatch(/Livret|Épargne/);
    await presser(bouton('Annuler', panneau())!);
    expect(panneau()).toBeNull();
    expect(JSON.stringify(projet())).toBe(avant);
  });

  it('points 13, 17 et 19 : « Enregistrer » écrit tout ensemble, et le bouton disparaît', async () => {
    await ouvrir(livre());
    await presser(bouton('Enregistrer', panneau())!);
    expect(panneau()).toBeNull();
    expect(bouton(NOM, carte('Charges'))).toBeUndefined();
    const l = projet();
    expect(l.tirelires.find((e) => e.id === 'eau')!.placement).toEqual([{ accountId: 'acc-principal', share: { kind: 'variable' } }]);
    expect(l.plannedFlows.find((f) => f.id === 'ordre')).toMatchObject({ activeTo: '2026-10-19' });
    expect(l.subOperations.filter((s) => !s.deletedAt && s.tirelireId === 'eau' && ['facture', 'retour'].includes(s.operationId))).toHaveLength(2);
  });

  it('[niveau 1] points 2, 9 et 22 : une tirelire décochée garde l’ordre, dit en regard de la demande ; rien de coché n’écrit rien', async () => {
    await ouvrir(livre());
    await presser(caseDe(ligne('data-reprise-tirelire', 'eau')));
    expect(dit('data-reprise-ordre')).toContain('« Virement Charges » : le budget demandera 60,00 €, et l’ordre est de 100,00 €.');
    expect(dit('data-reprise-banque')).not.toContain('Supprimer');
    expect(caseDe(ligne('data-reprise-retour', 'retour')).checked).toBe(true);
    await presser(caseDe(ligne('data-reprise-tirelire', 'assurance')));
    await presser(caseDe(ligne('data-reprise-retour', 'retour')));
    expect(bouton('Enregistrer', panneau())!.disabled).toBe(true);
    const avant = JSON.stringify(projet());
    panneau().requestSubmit();
    await rendu();
    expect(JSON.stringify(projet())).toBe(avant);
    expect(panneau()).not.toBeNull();
  });

  it('[niveau 1] point 13 : les données ont changé depuis l’ouverture, le panneau se relit et le dit avant d’écrire', async () => {
    await ouvrir(livre());
    app.store.upsert('operations', retour('autre', '2026-10-18', 2000, 'ASSURANCE'));
    app.reload();
    await rendu();
    await presser(bouton('Enregistrer', panneau())!);
    expect(t(panneau().querySelector('[role="status"]'))).toContain('rien n’est encore enregistré');
    expect(ligne('data-reprise-retour', 'autre')).not.toBeNull();
    expect(projet().plannedFlows.find((f) => f.id === 'ordre')!.activeTo).toBeUndefined();
    await presser(bouton('Enregistrer', panneau())!);
    expect(projet().plannedFlows.find((f) => f.id === 'ordre')!.activeTo).toBe('2026-10-19');
  });

  it('points 12 et 20 : un solde inconnu se dit « d’après vos virements », et mène à le saisir', async () => {
    await ouvrir(livre({ ouvre: '2026-09-01', soldeConnu: false }));
    expect(dit('data-reprise-manque')).toContain('60,00 €');
    expect(dit('data-reprise-banque')).toContain('D’après vos virements, ramener 80,00 €');
    await presser(bouton('Saisir le solde', panneau())!);
    expect(tous('form.edit.attached').map((f) => t(f.querySelector('.titre-panneau')))).toEqual(['Saisir le solde — Charges']);
  });

  it('point 6 : sans tirelire trouvée, la ligne est une supposition ; en choisir une la coche', async () => {
    const l = livre();
    await ouvrir(applyPatchToLedger({ ...l, operations: [...l.operations, retour('divers', '2026-10-18', 3000, 'DIVERS')] }, editDivision(l, 'facture', [{ tirelireId: 'eau', share: { kind: 'variable' } }])));
    const r = () => ligne('data-reprise-retour', 'divers');
    expect(caseDe(r()).checked).toBe(false);
    expect(t(r())).toContain('ce n’est qu’une supposition');
    expect(t(ligne('data-reprise-retour', 'retour'))).toContain('déjà donnée à sa tirelire');
    expect(ligne('data-reprise-retour', 'retour').querySelector('select')).toBeNull();
    await saisir(r().querySelector('select')!, 'assurance');
    expect(caseDe(r()).checked).toBe(true);
    expect(t(r())).toContain('Repris à : Assurance 30,00 €.');
    await saisir(r().querySelector('select')!, '');
    expect(caseDe(r()).checked).toBe(false);
  });

  it('points 2, 3 et 11 : un placement qui ne se réunit pas mène à la tirelire ; un virement à confirmer, aux opérations ; un prélèvement se nomme', async () => {
    const l = livre();
    const melange = tirelire('taxe', 'Taxe', [{ accountId: CHARGES, share: { kind: 'fixed', amount: 5000 } }, { accountId: 'acc-principal', share: { kind: 'percent', pct: 50 } }, { accountId: 'livret', share: { kind: 'variable' } }], '2026-08-01');
    const { transferAccountId: _, ...attend } = retour('attend', '2026-10-19', 1000, 'PROVISIONS CHARGES', { state: 'untreated' });
    const gaz = { ...l.plannedFlows[0]!, id: 'gaz', name: 'Gaz', kind: 'fixedCharge' as const, amount: -4000, accountId: CHARGES };
    for (const k of ['counterpartAccountId', 'labelPattern', 'action'] as const) delete gaz[k];
    const pose = { ...l, tirelires: [...l.tirelires, melange], plannedFlows: [...l.plannedFlows, gaz], operations: [...l.operations, attend, op('autre', '2026-10-19', -1000, 'BOULANGERIE')] };
    await ouvrir(pose);
    expect(caseDe(ligne('data-reprise-tirelire', 'taxe')).disabled).toBe(true);
    expect(t(ligne('data-reprise-tirelire', 'taxe'))).toContain('Un montant fixe et un pourcentage ne se réunissent pas');
    expect(dit('data-reprise-flux')).toContain('Gaz : 40,00 €');
    expect(t(panneau().querySelector('.a-confirmer'))).toContain('Un virement avec ce compte attend encore d’être confirmé');
    await presser(bouton('Modifier « Taxe »', ligne('data-reprise-tirelire', 'taxe'))!);
    expect(app.view).toBe('tirelires');
    expect(t(document.querySelector('form.edit.attached .titre-panneau'))).toContain('Taxe');
    expect(await ecran('Comptes')).toBe(true);
    await presser(bouton(NOM, carte('Charges'))!);
    await presser(bouton('Voir les opérations', panneau())!);
    expect(app.view).toBe('operations');
  });
});
