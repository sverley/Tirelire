// @vitest-environment jsdom
/**
 * Harnais d'audit de #802, second fichier, point 6 : le « × » d'un automatisme montre ce qu'il change avant
 * d'écrire. Sans navigateur ; données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { alive, applyAutomations, applyPatchToLedger, exampleLedger, type Ledger, type Operation } from '@tirelire/core';
import { app, ecran, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const op = (id: string, plus: Partial<Operation> = {}): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-08-12', label: `BOX FICTIVE ${id}`, normalizedLabel: `BOX FICTIVE ${id}`, amount: -7500, state: 'reconciled', ...plus });

function foyer(): Ledger {
  const l = exampleLedger();
  l.automations = []; // l'exemple a les siens depuis #899 : le test ne suit que les deux qu'il ajoute
  l.operations.push(op('flux', { plannedFlowId: 'flow-internet', plannedDate: '2026-08-12', oneOff: true }), op('virement', { transferAccountId: 'acc-livret', oneOff: true }));
  l.subOperations.push(...['flux', 'virement'].map((o) => ({ id: `p-${o}`, operationId: o, categoryId: 'cat-enfants', share: { kind: 'variable' as const } })));
  l.automations.push(
    { id: 'box', name: 'Box', rank: 'm', selection: { labelPattern: 'FICTIVE' }, action: { categoryId: 'cat-enfants', oneOff: true } },
    { id: 'rien', name: 'Sans effet', rank: 'c', selection: { labelPattern: 'NULLE PART' }, action: { categoryId: 'cat-alim' } },
  );
  return applyPatchToLedger(l, applyAutomations(l));
}
async function ouvrir() {
  await ouvrirLApplication();
  await app.replaceWith(foyer());
  await rendu();
  expect(await ecran('Automatismes')).toBe(true);
}
const croix = (nom: string) => presser(tous('main .row').find((r) => t(r).startsWith(nom))!.querySelector('button')!);
const panneau = () => document.querySelector<HTMLElement>('main .retrait');
const bouton = (nom: string) => presser(tous<HTMLButtonElement>('button', panneau()!).find((b) => t(b) === nom)!);
const contenu = () => JSON.stringify([projet().operations, projet().subOperations, projet().automations]);

describe('[niveau 1] #802 · point 6 — l’écran Automatismes montre avant d’écrire', () => {
  it('nomme l’automatisme, compte et montre chaque opération avant et après ; « Annuler » ne change rien, « Supprimer » écrit ce qui est montré', async () => {
    await ouvrir();
    const avant = contenu();
    await croix('Box');
    const texte = t(panneau());
    expect(texte).toContain('Supprimer l’automatisme « Box » ?');
    expect(texte).toContain('2 opérations changeront :');
    expect(document.activeElement).toBe(panneau());
    const lignes = tous('.row', panneau()!).map((r) => t(r));
    const abos = foyer().categories.find((c) => c.id === 'cat-abos')!.name;
    const enfants = foyer().categories.find((c) => c.id === 'cat-enfants')!.name;
    const box = lignes.find((l) => l.includes('BOX FICTIVE flux'))!;
    expect(box).toContain('12 août 2026');
    expect(box).toContain('75,00');
    expect(box).toMatch(new RegExp(`Avant : ${enfants}.*, dépense ponctuelle, classée automatiquement Après : ${abos}.*, classée automatiquement`));
    expect(box.split('Après')[1]).not.toContain('ponctuelle');
    expect(lignes.find((l) => l.includes('BOX FICTIVE virement'))).toContain('Après : sans catégorie ni tirelire, classée automatiquement');
    expect(contenu()).toBe(avant);

    await bouton('Annuler');
    expect(panneau()).toBeNull();
    expect(contenu()).toBe(avant);

    await croix('Box');
    await bouton('Supprimer');
    expect(panneau()).toBeNull();
    const l = projet();
    expect(alive(l.automations).map((a) => a.id)).toEqual(['rien']);
    expect(alive(l.subOperations).filter((s) => ['flux', 'virement'].includes(s.operationId)).map((s) => [s.operationId, s.categoryId])).toEqual([['flux', 'cat-abos']]);
    expect(l.operations.filter((o) => o.oneOff && ['flux', 'virement'].includes(o.id))).toEqual([]);
  });

  it('[niveau 3] aucune opération ne change : l’écran le dit, et demande quand même', async () => {
    await ouvrir();
    await croix('Sans effet');
    expect(t(panneau())).toContain('Aucune opération ne changera.');
    expect(alive(projet().automations)).toHaveLength(2);
    await bouton('Supprimer');
    expect(alive(projet().automations).map((a) => a.id)).toEqual(['box']);
  });
});
