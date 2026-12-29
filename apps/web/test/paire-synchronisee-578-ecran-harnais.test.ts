// @vitest-environment jsdom
/**
 * Harnais d'audit de #578, à l'écran Opérations, sans navigateur : la proposition sur chacune des deux lignes, la refuser, la
 * retirer, l'accepter, choisir un classement, trancher. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, sortirDuGroupe, t, tous } from './ecran';

const main = () => t(document.querySelector('main'));
const propositions = () => tous('main .proposition-meme').map((x) => t(x));
const op = (id: string) => projet().operations.find((o) => o.id === id)!;
const poser = (id: string, date: string, label: string, plus: Record<string, unknown> = {}) =>
  app.store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label.toUpperCase(), amount: -5420, state: 'untreated', ...plus } as never);

describe('[niveau 2] #578 · l’écran Opérations', () => {
  it('propose sur les deux lignes, refuse, retire, accepte ; deux classements, deux gestes ; tranche', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
    poser('op-a', '2026-09-02', 'Epicerie Exemple');
    poser('op-b', '2026-09-04', 'CB EPICERIE EXEMPLE');
    app.reload();
    await allerA('Opérations');
    await rendu();
    expect(propositions()).toHaveLength(2);
    expect(propositions().some((x) => x.includes('« Epicerie Exemple »') && x.includes('les deux comptent'))).toBe(true);
    expect(propositions().some((x) => x.includes('« CB EPICERIE EXEMPLE »') && /54,20/.test(x))).toBe(true);
    expect(op('op-a').resumedOperationId).toBeUndefined();

    expect(await cliquer('Deux opérations différentes')).toBe(true);
    await rendu();
    expect(propositions()).toEqual([]);
    expect(projet().distinctPairs).toMatchObject([{ id: 'distinctes:op-a:op-b' }]);
    // Dites différentes, sans rien qui les attende, les deux semblables sont réunies (#990) : on l'ouvre depuis son groupe.
    await sortirDuGroupe('CB EPICERIE EXEMPLE');
    expect(t(document.querySelector('main .paire-distincte'))).toMatch(/Epicerie Exemple.*54,20/);
    expect(await cliquer('Ne plus les dire différentes')).toBe(true);
    await rendu();
    expect(propositions()).toHaveLength(2);

    await presser(tous('main .meme-operation')[0]!);
    await rendu();
    expect([op('op-a').resumedOperationId, op('op-b').resumedOperationId]).toEqual(['op-b', undefined]);
    expect(propositions()).toEqual([]);
    expect(main()).toContain('rapprochée de l’opération importée « CB EPICERIE EXEMPLE »');

    // Verrouillées et classées autrement : un geste par classement.
    for (const [id, date, label, cat] of [['op-a', '2026-09-02', 'Epicerie Exemple', 'cat-alim'], ['op-b', '2026-09-04', 'CB EPICERIE EXEMPLE', 'cat-sante']] as const) {
      poser(id, date, label, { state: 'locked' });
      app.store.upsert('subOperations', { id: `${id}-1`, operationId: id, categoryId: cat, share: { kind: 'variable' } } as never);
    }
    app.reload();
    await rendu();
    const gestes = tous('main .meme-operation').map((b) => t(b));
    expect(gestes).toHaveLength(4);
    expect(new Set(gestes).size).toBe(2);
    await presser(tous('main .meme-operation').find((b) => t(b).includes('4 sept') || t(b).includes('04/09'))!);
    expect(op('op-b')).toMatchObject({ resumedOperationId: 'op-a', state: 'locked' });

    // Rapprochées l'une par l'autre : l'utilisateur tranche.
    poser('op-a', '2026-09-02', 'Epicerie Exemple', { state: 'locked', resumedOperationId: 'op-b' });
    app.reload();
    await rendu();
    expect(t(document.querySelector('[data-double-rapprochement]'))).toContain('une seule compte');
    await presser(tous('[data-double-rapprochement] button')[1]!);
    expect([op('op-a').resumedOperationId, op('op-b').resumedOperationId]).toEqual([undefined, 'op-a']);
    expect(document.querySelector('[data-double-rapprochement]')).toBeNull();
  });
});
