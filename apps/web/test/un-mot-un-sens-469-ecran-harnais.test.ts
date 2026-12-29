// @vitest-environment jsdom
/**
 * Harnais d'audit de #469 — un mot, un sens : ce que l'utilisateur lit. Tests du codeur, retenus, et complétés
 * aux points 1, 4 et 7. Niveau 3 : des mots, aucun chiffre ni geste. Les autres points se tranchent dans les
 * harnais de leurs écrans, dont le texte attendu a changé avec eux. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { alive, emptyLedger, euros, type Ledger, type Operation } from '@tirelire/core';
import { NOMS_DES_REGLAGES, nomDeLaColonne, valeurEnMots } from '../src/lib/enMots';
import { ROLLOVER_LABELS } from '../src/lib/format';
import { allerA, app, champ, cliquer, cliquerExactement, ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const CC = 'acc-principal';
const main = () => t(document.querySelector('main'));

function op(o: Partial<Operation> & Pick<Operation, 'id' | 'date' | 'amount'>): Operation {
  return { accountId: CC, origin: 'imported', label: o.id.toUpperCase(), normalizedLabel: o.id.toUpperCase(), state: 'untreated', ...o };
}

function budget(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte courant', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-08-31' });
  l.categories.push({ id: 'cat-loyer', name: 'Logement', nature: 'expense' });
  l.plannedFlows.push({ id: 'f-loyer', name: 'Loyer', kind: 'fixedCharge', accountId: CC, amount: -euros(700), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-05' }, dateWindowDays: 3 });
  l.operations.push(
    op({ id: 'loyer-sept', date: '2026-09-05', amount: -euros(700), state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-09-05' }),
    op({ id: 'loyer-oct', date: '2026-10-12', amount: -euros(700) }),
    op({ id: 'cinema', date: '2026-10-10', amount: -euros(12) }),
  );
  return l;
}

async function surLesOperations(filtre: string): Promise<void> {
  fixerLeJour('2026-10-20');
  await ouvrirLApplication();
  await app.replaceWith(budget());
  await rendu();
  await allerA('Opérations');
  await saisir(tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => o.value === 'reconciled'))!, filtre);
}

const ligne = (id: string) => tous('main [data-operation]').find((r) => r.getAttribute('data-operation') === id)!;

describe('[niveau 3] #469 · 1, 2 — l’état et le rapprochement, à l’écran Opérations', () => {
  it('la ligne, le filtre et l’action disent « classée automatiquement » ; « rapprochée de » ne dit que le lien', async () => {
    await surLesOperations('all');
    expect(t(ligne('loyer-sept'))).toContain('classée automatiquement · rapprochée de « Loyer » prévu le 5 sept. 2026 · écart nul');
    expect(tous('main option').map(t)).toContain('Classées automatiquement');
    await presser(ligne('loyer-sept').querySelector<HTMLElement>('button.label')!);
    expect(main()).toContain('Cette opération est rapprochée de « Loyer » prévu le 5 sept. 2026 · écart nul : elle compte à sa place');
    expect(await cliquerExactement('Défaire le rapprochement')).toBe(true);
    expect(projet().operations.find((o) => o.id === 'loyer-sept')?.plannedFlowId).toBeUndefined();
  });

  it('le geste de la ligne dit ce qu’il fait, et rapproche', async () => {
    await surLesOperations('untreated');
    // Il paraît sur la ligne cochée seule (#993, point 1).
    await presser(ligne('loyer-oct').querySelector<HTMLElement>('label.cocher input')!);
    const b = tous<HTMLButtonElement>('button.reprendre-occurrence', ligne('loyer-oct'))[0]!;
    expect(t(b)).toBe('Rapprocher d’une opération prévue');
    await presser(b);
    expect(t(ligne('loyer-oct').querySelector('form.reprise-ligne'))).toContain('compte à la place de celle qui était prévue, qui ne compte plus');
    await presser(tous<HTMLButtonElement>('.occurrence-offerte button', ligne('loyer-oct')).find((x) => t(x) === 'Rapprocher')!);
    expect(projet().operations.find((o) => o.id === 'loyer-oct')?.plannedFlowId).toBe('f-loyer');
  });

  it('un automatisme enregistré compte ses « opérations classées », au singulier pour une', async () => {
    await surLesOperations('untreated');
    await saisir(tous<HTMLInputElement>('main input[type=search], main input').find((i) => /chercher|libellé/i.test(i.placeholder + (i.getAttribute('aria-label') ?? '') + t(i.closest('label'))))!, 'cinema');
    await cliquer('Actions sur');
    expect(tous('main form.edit option').map(t)).toContain('Classer automatiquement');
    expect(await cliquer('Enregistrer l’automatisme')).toBe(true);
    expect(alive(projet().automations)).toHaveLength(1);
    expect(main()).toContain('Automatisme enregistré · 1 opération classée.');
  });
});

describe('[niveau 3] #469 · 6, 8 — les libellés', () => {
  it('Comptes : « Solde initial », daté du début de la période en cours', async () => {
    await surLesOperations('all');
    expect(await ecran('Comptes')).toBe(true);
    expect(champ('Solde initial')).toBeTruthy();
    expect(main()).toContain('Le solde initial est celui du début de la période en cours, le 1 oct. 2026.');
  });

  it('Catégories : le texte dit ce que fait la tirelire par défaut', async () => {
    await surLesOperations('all');
    expect(await ecran('Catégories')).toBe(true);
    expect(main()).toContain(
      'Une catégorie dit à quoi sert une opération : les courses, le loyer, un salaire. Elle s’utilise seule, sans tirelire. Une catégorie de dépense peut avoir une tirelire par défaut : une opération ou un flux classé dans cette catégorie est alors payé par cette tirelire, sauf si vous en choisissez une autre. Le Bilan compare ce que vous dépensez au montant par période de la tirelire, si elle en a un.',
    );
  });

  it('la liste des conflits emploie les mots des écrans', () => {
    const nommer = () => undefined;
    expect(valeurEnMots('operations', 'state', 'reconciled', nommer)).toBe('classée automatiquement');
    expect(nomDeLaColonne('accounts', 'opening_balance')).toBe('Solde initial');
    expect(nomDeLaColonne('tirelires', 'opening_balances')).toBe('Déjà de côté');
    expect(nomDeLaColonne('planned_flows', 'date_window_days')).toBe('Fenêtre de dates (± jours)');
    expect(nomDeLaColonne('planned_flows', 'label_pattern')).toBe('Motif de libellé');
    expect(NOMS_DES_REGLAGES['periodStartDay']).toBe('Début de la période budgétaire');
    expect(Object.values(ROLLOVER_LABELS)).toEqual(['Libéré', 'Gardé', 'Gardé jusqu’à un plafond']);
  });
});

describe('[niveau 3] #469 · 1, 4, 7 — automatismes, import, Configuration et Plan', () => {
  // #1012, point 1 : l'écran Automatismes dit l'état que pose un automatisme par le mot de D23, « Classer ». Ce qui
  // reste affirmé : sa ligne dit la catégorie qu'il pose et qu'il classe, sans « rapprocher », qui ne dit que le lien.
  it('un automatisme qui classe dit « Classer », jamais « Rapprocher »', async () => {
    const l = budget();
    l.automations.push({ id: 'auto', rank: '1', selection: { labelPattern: 'CINEMA' }, action: { categoryId: 'cat-loyer', state: 'reconcile' } });
    fixerLeJour('2026-10-20');
    await ouvrirLApplication();
    await app.replaceWith(l);
    app.go('automations');
    await rendu();
    const ligne = t(document.querySelector('main [data-automatisme="auto"]'));
    expect(ligne).toContain('→ catégorie « Logement » · Classer');
    expect(ligne).not.toMatch(/rapproch/i);
  });

  it('l’import compare au budget ; la description des Tirelires et le Plan ne disent plus « réserve »', async () => {
    const l = budget();
    l.tirelires.push({ id: 't-vac', name: 'Vacances', openingBalances: [], openingDate: '2026-09-01', placement: [{ accountId: CC, share: { kind: 'variable' } }] });
    l.needs.push({ id: 'n-vac', tirelireId: 't-vac', kind: 'recurring', amount: euros(50), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, priority: 5 });
    fixerLeJour('2026-10-20');
    await ouvrirLApplication();
    await app.replaceWith(l);
    app.go('import');
    await rendu();
    expect(t(document.querySelector('[data-apport-import]'))).toContain('de comparer vos opérations réelles à un budget déjà construit');
    app.go('more');
    await rendu();
    expect(main()).toContain('Vos tirelires et ce qu’elles doivent financer');
    await allerA('Plan');
    expect(main()).toContain('Compte courant (sur le compte principal)');
  });
});
