// @vitest-environment jsdom
/**
 * Harnais d'audit de #761, second fichier : les automatismes d'un budget JSON à l'écran, sans navigateur. Le
 * résumé de l'assistant dit la partie
 * « Automatismes » et l'aperçu replié des opérations, et la validation écrit ce qu'il montre. Tout est inventé (D84).
 */
import { describe, expect, it } from 'vitest';
import { BUDGET_JSON_FORMAT, BUDGET_JSON_VERSION, MAIN_ACCOUNT_ID, alive, automationsByRank, budgetDefiniEnJson } from '@tirelire/core';
import { fichierAEnregistrer } from '../src/lib/brouillon';
import { allerA, app, cliquer, fixerLeJour, lire, ouvrirLApplication, projet, rendu, saisir, t, tous } from './ecran';

fixerLeJour('2026-09-06');
const texte = () => t(document.querySelector('main'));

describe('[niveau 2] #761 · 5, 6, 7, 10 — le résumé de l’assistant', () => {
  it('les règles ajoutées, déplacées, modifiées, retirées ; les opérations avant et après ; la validation écrit ce qu’il montre', async () => {
    await ouvrirLApplication();
    for (const [id, name] of [['c1', 'Bricole'], ['c2', 'Goûters']] as const) app.store.upsert('categories', { id, name, nature: 'expense' });
    for (const [i, rank] of [['r1', 'q'], ['r2', 'h'], ['r3', 'd']] as const) app.store.upsert('automations', { id: i, ...(i === 'r2' ? {} : { name: `Règle ${i}` }), selection: { labelPattern: `MOTIF ${i}` }, action: {}, rank });
    app.store.upsert('operations', { id: 'o1', accountId: MAIN_ACCOUNT_ID, date: '2026-09-02', label: 'BOUTIQUE INVENTEE', normalizedLabel: 'BOUTIQUE INVENTEE', amount: -1250, state: 'untreated', origin: 'imported' });
    app.reload();
    await rendu();
    await allerA('Plus');
    await cliquer('Importer un budget (JSON)');
    expect(texte()).toMatch(/catégories, automatismes — se retrouve/);
    const json = {
      format: BUDGET_JSON_FORMAT,
      version: BUDGET_JSON_VERSION,
      automations: [
        { id: 'r2', selection: { labelPattern: 'MOTIF r2' }, action: {} },
        { id: 'r1', name: 'Règle r1', selection: { labelPattern: 'MOTIF r1', amountMax: -100 }, action: { categoryId: 'c1', state: 'lock' } },
        { name: 'Boutique', selection: { labelPattern: 'BOUTIQUE' }, action: { categoryId: 'c2', state: 'reconcile' } },
      ],
    };
    await saisir(document.querySelector('main textarea') as unknown as HTMLInputElement, JSON.stringify(json));
    await cliquer('Importer ce texte');
    expect(lire().primaires).toContain('Valider mon budget');
    const carte = t(document.querySelector('main .difference'));
    expect(carte).toContain('Automatismes');
    expect(carte).toContain('Ajouté « Boutique »');
    expect(carte).toContain('Retiré « Règle r3 »');
    expect(carte).toMatch(/place : (1 → 2|2 → 1)/);
    expect(carte).toMatch(/opérations retenues : le libellé contient exactement « MOTIF r1 » → le libellé contient exactement « MOTIF r1 », montant jusqu’à .1,00 €/);
    expect(carte).toContain('action : ne change pas l’état → Bricole, verrouille');
    const apercu = document.querySelector('main details.reclassees') as HTMLDetailsElement;
    expect(apercu.open).toBe(false);
    expect(t(apercu.querySelector('summary'))).toBe('1 opération changera de classement');
    expect(t(apercu)).not.toContain('BOUTIQUE INVENTEE');
    apercu.open = true;
    apercu.dispatchEvent(new Event('toggle'));
    await rendu();
    expect(t(apercu)).toContain('BOUTIQUE INVENTEE');
    expect(t(apercu)).toContain('Avant : sans catégorie ni tirelire, non traitée Après : Goûters, classée');
    expect(t(apercu)).toContain('12,50 €');
    expect(texte()).toContain('Le fichier contient aussi vos automatismes');
    expect((budgetDefiniEnJson(fichierAEnregistrer(app.ledger, app.assistant!))['automations'] as Array<{ id: string }>).map((a) => a.id)).toEqual(['r2', 'r1', 'auto-boutique']);

    await cliquer('Valider mon budget');
    const l = projet();
    expect(automationsByRank(l).map((a) => a.id)).toEqual(['r2', 'r1', 'auto-boutique']);
    expect(l.operations[0]!.state).toBe('reconciled');
    expect(alive(l.subOperations).map((x) => x.categoryId)).toEqual(['c2']);
  });
  it('sans automatisme changé, le résumé n’en dit rien', async () => {
    await ouvrirLApplication(`/#budget=${encodeURIComponent(JSON.stringify({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION, settings: { periodStartDay: 9 } }))}`);
    expect(lire().primaires).toContain('Valider mon budget');
    expect(tous('main details.reclassees')).toEqual([]);
    expect(texte()).not.toContain('Automatismes');
    expect(texte()).not.toContain('contient aussi vos automatismes');
  });
});
