// @vitest-environment jsdom
/**
 * Harnais d'audit de #533 — l'écran Opérations (point 8), test du codeur retenu au niveau 2 (D83).
 *
 * #533, point 8 — l'écran Opérations montre chaque compte du foyer proposé pour un retour, le plus
 * probable d'abord, avec ses raisons et son geste, qui désigne l'opération. L'application montée sans
 * navigateur (`ecran.ts`), l'issue disant « Navigateur : aucun ».
 *
 * Données inventées (D84) : un compte principal importé, un compte « Charges » et un « Livret A », non
 * importés. Un aller vers Charges, reconnu par l'ordre, fait connaître la contrepartie DUPONT ; un
 * virement vers le Livret A, désigné à la main, fait connaître MME MARIE DUPONT ; un retour de MME MARIE
 * DUPONT se propose depuis les deux, le Livret A d'abord (la contrepartie la plus longue).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const CC = 'acc-principal';
const CHARGES = 'acc-charges';
const LIVRET = 'acc-livret';

function op(id: string, date: string, label: string, amount: number, o: Partial<Operation> = {}): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...o };
}

function projetDeDepart(): Ledger {
  const l = emptyLedger();
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2026-08-01' },
    { id: CHARGES, name: 'Charges', kind: 'courant', openingBalance: 0, openingDate: '2026-08-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' },
  );
  l.operations.push(
    op('aller', '2026-09-01', 'VIR PERM POUR: M. DUPONT MOTIF: PROVISIONS', -euros(500), { state: 'locked', transferAccountId: CHARGES }),
    op('livret', '2026-09-02', 'VIR POUR: MME MARIE DUPONT MOTIF: EPARGNE', -euros(100), { state: 'locked', transferAccountId: LIVRET }),
    op('retour', '2026-09-14', 'VIR RECU DE: MME MARIE DUPONT MOTIF: EAU', euros(180)),
  );
  return l;
}

const ligneDe = (libelle: string) =>
  tous('main .card > .row').find((r) => t(r.querySelector(':scope > button.label strong')) === libelle)!;
const de = (id: string) => projet().operations.find((o) => o.id === id)!;

describe('#533 · 8. les propositions sur l’écran Opérations', () => {
  it('[niveau 2] la ligne du retour, non traitée, montre chaque compte proposé, le plus probable d’abord, avec ses raisons et son geste', async () => {
    await ouvrirLApplication();
    await app.replaceWith(projetDeDepart());
    await rendu();
    await allerA('Opérations');
    const ligne = ligneDe('VIR RECU DE: MME MARIE DUPONT MOTIF: EAU');
    expect(tous('.proposition-compte', ligne).map(t)).toEqual([
      'Virement depuis Livret A ? (contrepartie MME MARIE DUPONT, comme les virements vers Livret A, retenu dans les calculs en attendant votre choix)',
      'Virement depuis Charges ? (contrepartie DUPONT, comme les virements vers Charges, non retenu dans les calculs)',
    ]);
    expect(tous('button.confirmer-compte', ligne).map(t)).toEqual(['Virement depuis Livret A', 'Virement depuis Charges']);
    expect(de('retour').transferAccountId).toBeUndefined();
  });

  it('[niveau 2] le geste désigne l’opération comme virement depuis ce compte, la verrouille, et les propositions disparaissent', async () => {
    await ouvrirLApplication();
    await app.replaceWith(projetDeDepart());
    await rendu();
    await allerA('Opérations');
    await presser(tous<HTMLButtonElement>('button.confirmer-compte', ligneDe('VIR RECU DE: MME MARIE DUPONT MOTIF: EAU'))[1]!);
    expect([de('retour').state, de('retour').transferAccountId]).toEqual(['locked', CHARGES]);
    const ligne = ligneDe('VIR RECU DE: MME MARIE DUPONT MOTIF: EAU');
    expect(tous('.proposition-compte', ligne)).toHaveLength(0);
    expect(tous('button.confirmer-compte', ligne)).toHaveLength(0);
  });
});
