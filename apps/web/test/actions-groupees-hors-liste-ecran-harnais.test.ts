// @vitest-environment jsdom
/**
 * Harnais d'audit de #500, composé parmi les tests du codeur : une action groupée ne touche que des opérations que la liste montre, ou dit celles
 * qu'elle touche hors de la liste ; chaque nombre compte ce que son libellé annonce. L'application est montée sous
 * jsdom (`ecran.ts`), sur un projet posé par `replaceWith`. Chaque titre dit le point du « Fait quand » qu'il vérifie.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, saisir, t, tous, cliquer } from './ecran';

const CC = 'acc-principal';
const LIVRET = 'livret';
let n = 0;
function op(date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  return { id: `op${++n}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
}
function base(ops: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
  );
  l.operations.push(...ops);
  return l;
}
async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}
async function filtre(nom: string): Promise<void> {
  const s = tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => t(o) === 'Non traitées'))!;
  await saisir(s, [...s.options].find((o) => t(o) === nom)!.value);
}
const bouton = (debut: string) => tous<HTMLButtonElement>('main button').find((b) => t(b).startsWith(debut));
const cocher = async (label: string) => presser(tous<HTMLInputElement>('main input[type=checkbox]').find((c) => c.closest('.row')?.textContent?.includes(label))!);
const panneau = () => t(document.querySelector('form.edit'));

describe('#500 · actions groupées et lignes hors de la liste', () => {
  it('[niveau 1] 1, 2, 3 — cocher trois lignes, en faire sortir deux : le bouton et le panneau disent « dont 2 hors de la liste » ; un geste les retire et garde la ligne affichée', async () => {
    await ouvrirSur(base([op('2026-08-01', 'ALPHA', -100), op('2026-08-02', 'BRAVO', -200), op('2026-08-03', 'CHARLIE', -300, { state: 'reconciled' })]));
    await filtre('Toutes');
    for (const l of ['ALPHA', 'BRAVO', 'CHARLIE']) await cocher(l);
    expect(t(bouton('Actions sur'))).toBe('Actions sur 3 opération(s)');
    await filtre('Classées automatiquement');
    expect(t(bouton('Actions sur'))).toBe('Actions sur 3 opération(s) (dont 2 hors de la liste)');
    await presser(bouton('Actions sur')!);
    expect(panneau()).toContain('3 opération(s) cochée(s) (dont 2 hors de la liste)');
    await presser(tous<HTMLButtonElement>('form.edit button.retirer-hors-liste')[0]!);
    expect(panneau()).toContain('1 opération(s) cochée(s)');
    expect(panneau()).not.toContain('hors de la liste');
    expect(tous('main input[type=checkbox]').filter((c) => (c as HTMLInputElement).checked)).toHaveLength(1);
  });

  it('[niveau 1] 3 — rien de coché : la part du résultat dans la tranche suivante se dit ; 4 — « Tout cocher » dit combien ne sont pas encore affichées', async () => {
    const ops = Array.from({ length: 305 }, (_, i) => op('2026-08-01', `LIGNE ${String(i).padStart(3, '0')}`, -100));
    await ouvrirSur(base(ops));
    await filtre('Toutes'); // « Non traitées » réunirait ces semblables en un groupe, affiché d'un coup (#990).
    expect(t(bouton('Actions sur'))).toBe('Actions sur 305 opération(s) (dont 5 hors de la liste)');
    expect(t(bouton('Tout cocher'))).toBe('Tout cocher (305, dont 5 pas encore affichée(s))');
    await presser(bouton('Tout cocher')!);
    expect(t(bouton('Actions sur'))).toBe('Actions sur 305 opération(s) (dont 5 hors de la liste)');
    await presser(bouton('Afficher')!);
    expect(t(bouton('Actions sur'))).toBe('Actions sur 305 opération(s)');
    expect(t(bouton('Tout cocher'))).toBe('Tout cocher (305)');
  });

  it('[niveau 1] 5 — la pastille compte les opérations non traitées ; la liste dit qu’elle compte aussi celles à traiter par proposition', async () => {
    // Un débit et un crédit de deux comptes, de montants opposés, rapprochés mais non verrouillés : une paire de virement interne à confirmer.
    const ops = [op('2026-08-01', 'ALPHA', -100), op('2026-08-05', 'VIR VERS LIVRET', -5000, { state: 'reconciled' }), op('2026-08-05', 'VIR RECU', 5000, { accountId: LIVRET, state: 'reconciled' })];
    await ouvrirSur(base(ops));
    expect(t(document.querySelector('h1 .pill'))).toBe('1 non traitées');
    const phrase = t(document.querySelector('.par-proposition'));
    expect(phrase).toBe('La liste compte 3 opération(s) : 1 non traitée(s) et 2 à traiter par proposition (un ordre permanent ou un virement interne).');
    expect(t(bouton('Actions sur'))).toBe('Actions sur 3 opération(s)');
    await filtre('Toutes');
    expect(document.querySelector('.par-proposition')).toBeNull();
  });

  it('[niveau 3] 6 — « reste à ventiler » (« non affecté » avant #472) ne rougit que si les lignes dépassent le montant', async () => {
    await ouvrirSur(base([op('2026-08-01', 'ALPHA', -10000)]));
    await presser(tous<HTMLButtonElement>('main button.label').find((b) => t(b).includes('ALPHA'))!);
    // La ligne unique prend « le reste » : en la passant en montant fixe, l'écran dit ce qui reste à ventiler.
    const genre = tous<HTMLSelectElement>('main form.edit select').find((x) => [...x.options].some((o) => t(o) === 'Montant fixe'))!;
    await saisir(genre, 'fixed');
    const reste = () => tous('main form.edit span.small').find((x) => /reste à ventiler/.test(t(x)));
    const montant = () => tous<HTMLInputElement>('main form.edit input[inputmode=decimal]').pop()!;
    await saisir(montant(), '-40');
    const bas = reste();
    expect(t(bas), 'le reste à répartir est affiché').toContain('reste à ventiler');
    expect(bas!.classList.contains('neg'), 'un reste à répartir est rouge').toBe(false);
    await saisir(montant(), '-140');
    expect(reste()!.classList.contains('neg'), 'un dépassement n’est pas rouge').toBe(true);
  });
});
