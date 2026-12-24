/** #574 — tests du codeur : « Rien n'a été dépensé » ne se dit que sans opération lue (points 2, 3, 13). */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, readAlerts, type Ledger, type Operation } from '../src/index.js';

const JOUR = '2026-07-10';
const MOIS = [1, 2, 3, 4, 5, 6].map((m) => `2026-0${m}`);

/** « Courses », dotée de 400 €, et un relevé du compte principal de janvier au jour de lecture. */
function foyer(depenses: Array<[string, number, boolean?]>): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'acc', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-01-01' });
  l.tirelires.push({ id: 't', name: 'Courses', placement: [], openingBalances: [], openingDate: '2025-01-01' });
  l.categories.push({ id: 'cat', name: 'Alimentation', nature: 'expense', tirelireId: 't' }, { id: 'sal', name: 'Salaire', nature: 'income' });
  l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', priority: 20, amount: euros(400) });
  const op = (date: string, amount: number, categoryId: string, extra: Partial<Operation> = {}) => {
    const id = `op-${l.operations.length}`;
    l.operations.push({ id, accountId: 'acc', origin: 'imported', date, label: 'Achat', normalizedLabel: 'ACHAT', amount: euros(amount), state: 'locked', ...extra });
    l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, categoryId, ...(categoryId === 'cat' ? { tirelireId: 't' } : {}) });
  };
  op('2026-01-01', 100, 'sal');
  for (const [date, montant, oneOff] of depenses) op(date, montant, 'cat', oneOff ? { oneOff: true } : {});
  op(JOUR, 100, 'sal');
  return l;
}
const messages = (l: Ledger) => readAlerts(l, { today: JOUR }, ['recurringAdjustment']).map((a) => a.message.replace(/[\u00a0\u202f]/g, ' '));
const SOUS = /^Les dépenses de « Courses » restent sous sa dotation : 0,00 € par période en moyenne, hors ponctuelles, sur les 6 dernières/;

describe('[niveau 4] #574 · le message d’un arrêt', () => {
  it('2. une seule dépense, ponctuelle : les dépenses restent sous la dotation, hors ponctuelles', () => {
    const [m] = messages(foyer([['2026-01-12', -900, true]]));
    expect(m).toMatch(SOUS);
    expect(m).toMatch(/d’arrêter cette dotation/);
  });

  it('2. dépensé puis remboursé chaque mois : le même message, pas « Rien n’a été dépensé »', () => {
    const [m] = messages(foyer(MOIS.flatMap((mois): Array<[string, number]> => [[`${mois}-05`, -50], [`${mois}-20`, 50]])));
    expect(m).toMatch(SOUS);
  });

  it('3. aucune opération lue : « Rien n’a été dépensé »', () => {
    expect(messages(foyer([]))[0]).toMatch(/^Rien n’a été dépensé sur « Courses »/);
  });
});
