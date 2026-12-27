// @vitest-environment jsdom
/** Harnais d'audit de #748 — écrit par le codeur, relu par l'auditeur : au Bilan, une proposition que le réel contredit se refuse, et le refus se retire. Foyer inventé (D84). */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, type Ledger } from '@tirelire/core';
import { JOUR, allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous, lecturesDuBilan } from './ecran';

const KEY = 'recurringAdjustment:courses';
/** Des dépenses au double de leur dotation, chaque mois. */
function foyer(): Ledger {
  const l = emptyLedger({ principalCushion: 0, periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2024-12-31' });
  l.categories.push({ id: 'cat', name: 'Cat courses', nature: 'expense', tirelireId: 'courses' });
  l.tirelires.push({ id: 'courses', name: 'courses', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(5000) }], openingDate: '2024-12-31' });
  l.needs.push({ id: 'n', tirelireId: 'courses', kind: 'recurring', amount: euros(100), priority: 10 });
  for (let n = 0; n < 9; n++) {
    const d = new Date(`${JOUR.slice(0, 7)}-05T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - n);
    l.operations.push({ id: `o${n}`, accountId: 'acc-principal', date: d.toISOString().slice(0, 10), label: 'Achat', normalizedLabel: 'ACHAT', amount: euros(-200), state: 'locked', origin: 'imported' });
    l.subOperations.push({ id: `s${n}`, operationId: `o${n}`, share: { kind: 'variable' }, tirelireId: 'courses', categoryId: 'cat' });
  }
  return l;
}
const gestes = () => document.querySelector<HTMLElement>(`[data-gestes="${KEY}"]`)!;
const boutons = () => tous<HTMLButtonElement>('button', gestes());
const geste = (nom: string) => presser(boutons().find((b) => t(b) === nom)!);
const nombre = async () => Number(/\d+/.exec((await lecturesDuBilan())[1]!)?.[0] ?? 0);

describe('[niveau 2] #748 · point 1. les gestes à l’écran Bilan', () => {
  it('Refuser, puis « Revenir sur le refus » et lui seul : plus de case, un point de moins, la ligne reste et le dit', async () => {
    await ouvrirLApplication();
    await app.replaceWith(foyer());
    app.asOf = JOUR;
    await rendu();
    await allerAuBilan('À ajuster');
    const avant = (await nombre());
    expect(boutons().map(t)).toEqual(['Adopter ce montant', 'Refuser']);
    expect(gestes().querySelector('input')).not.toBeNull();
    await geste('Refuser');
    expect(projet().adjustmentAnswers).toMatchObject([{ kind: 'recurringAdjustment', tirelireId: 'courses', response: 'refused' }]);
    expect(boutons().map(t)).toEqual(['Revenir sur le refus']);
    expect(gestes().querySelector('input')).toBeNull();
    expect(t(document.getElementById(`proposition-${KEY}`))).toContain('Vous avez refusé cette proposition le');
    expect((await nombre())).toBe(avant - 1);
    await geste('Revenir sur le refus');
    expect(boutons().map(t)).toEqual(['Adopter ce montant', 'Refuser']);
    expect((await nombre())).toBe(avant);
  });
});
