/**
 * #502 — le jour d'ouverture se lit de la même façon pour un compte et pour une tirelire : le solde
 * initial se lit au début de ce jour (glossaire, « Solde initial »), et une opération datée de ce
 * jour-là compte dans le solde du compte comme dans celui de la tirelire (I2, D19).
 *
 * Tests du codeur ; chaque `describe` reprend un point du « Fait quand » sous son numéro. Le point 4
 * est de la documentation, relue ; le point 5 est la ligne `Harnais` du registre, que l'auditeur
 * écrit. Données inventées (D84), périodes mensuelles qui commencent le 1er.
 */
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  computeForecast,
  emptyLedger,
  euros,
  indexLedger,
  tirelireBalance,
  unallocated,
  type Ledger,
  type Operation,
  type Period,
} from '../src/index.js';

const CC = 'cc';
const TIR = 'tir';
const LECTURE = '2026-01-10';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

/**
 * Le cas de l'issue : un compte principal ouvert le 31/12/2025 à 10 000 €, une tirelire ouverte le
 * même jour (sauf `tirelireOuverte`) à 100 €, au besoin récurrent de 200 € par période.
 */
function budget({ tirelireOuverte = '2025-12-31', compteOuvert = '2025-12-31' } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: compteOuvert });
  l.tirelires.push({ id: TIR, name: 'Courses', placement: [{ accountId: CC, share: { kind: 'variable' } }], openingBalance: euros(100), openingDate: tirelireOuverte });
  l.needs.push({ id: 'n', tirelireId: TIR, kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01'), priority: 10 });
  return l;
}

/** Une dépense saisie sur le compte courant, ventilée sur la tirelire si `ventilée`. */
function dépense(l: Ledger, id: string, date: string, montant: number, ventilée = true): void {
  const op: Operation = { id, accountId: CC, date, amount: -euros(montant), origin: 'manual', label: id, normalizedLabel: id.toUpperCase(), state: 'locked' };
  l.operations.push(op);
  if (ventilée) l.subOperations.push({ id: `${id}-v`, operationId: id, tirelireId: TIR, share: { kind: 'variable' } });
}

/** Les trois montants du cas : solde du compte, tirelire, non affecté, lus à `date`. */
function lus(l: Ledger, date = LECTURE) {
  const idx = indexLedger(l);
  const a = l.accounts[0]!;
  return { compte: accountBalance(a, l, date), tirelire: tirelireBalance(l.tirelires[0]!, idx, date), nonAffecté: unallocated(a, l, idx, date) };
}

const JANVIER_AU_10: Period = { start: '2026-01-01', end: LECTURE, label: 'janvier 2026', key: '2026-01' };

describe('[niveau 4] point 1 — le cas de l’issue', () => {
  it('sans la dépense : 10 000 €, 300 €, 9 700 €', () => {
    expect(lus(budget())).toEqual({ compte: euros(10000), tirelire: euros(300), nonAffecté: euros(9700) });
  });

  it('avec la dépense du jour d’ouverture : 9 950 €, 250 €, et le même non affecté, 9 700 €', () => {
    const l = budget();
    dépense(l, 'courses', '2025-12-31', 50);
    expect(lus(l)).toEqual({ compte: euros(9950), tirelire: euros(250), nonAffecté: euros(9700) });
  });
});

describe('[niveau 4] point 2 — le solde prévu suit la même règle', () => {
  it('sur le cas 1, le solde prévu au 10/01/2026, lu le 10/01/2026, rend les mêmes trois montants', () => {
    const l = budget();
    dépense(l, 'courses', '2025-12-31', 50);
    const f = computeForecast(l, JANVIER_AU_10, LECTURE);
    const compte = f.accounts.find((a) => a.id === CC)!;
    const tirelire = f.tirelires.find((t) => t.id === TIR)!;
    expect({ compte: compte.end, tirelire: tirelire.end, nonAffecté: compte.unallocated }).toEqual({ compte: euros(9950), tirelire: euros(250), nonAffecté: euros(9700) });
  });

  it('une opération prévue datée du jour d’ouverture du compte, après la lecture, compte dans son solde prévu et parmi ses mouvements', () => {
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: CC, name: 'Compte courant', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-01-20' });
    l.plannedFlows.push({ id: 'f', name: 'Abonnement', kind: 'fixedCharge', amount: -euros(30), accountId: CC, periodicity: mensuel('2026-01-20'), dateWindowDays: 3 });
    const f = computeForecast(l, { start: '2026-01-01', end: '2026-01-31', label: 'janvier 2026', key: '2026-01' }, LECTURE);
    const compte = f.accounts.find((a) => a.id === CC)!;
    expect(compte.movements.map((m) => ({ date: m.date, amount: m.amount, origin: m.origin, flowId: m.flowId }))).toEqual([
      { date: '2026-01-20', amount: -euros(30), origin: 'flux', flowId: 'f' },
    ]);
    expect(compte.end).toBe(euros(970));
  });

  it('comme une opération saisie à cette date', () => {
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: CC, name: 'Compte courant', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-01-20' });
    l.operations.push({ id: 'abo', accountId: CC, date: '2026-01-20', amount: -euros(30), origin: 'manual', label: 'abo', normalizedLabel: 'ABO', state: 'locked' });
    const compte = computeForecast(l, { start: '2026-01-01', end: '2026-01-31', label: 'janvier 2026', key: '2026-01' }, LECTURE).accounts.find((a) => a.id === CC)!;
    expect(compte.movements.map((m) => ({ date: m.date, amount: m.amount, origin: m.origin }))).toEqual([{ date: '2026-01-20', amount: -euros(30), origin: 'saisie' }]);
    expect(compte.end).toBe(euros(970));
  });
});

describe('[niveau 4] point 3 — ce qui ne change pas', () => {
  it('une opération datée de la veille de l’ouverture d’un compte ne compte pas dans son solde', () => {
    const l = budget();
    dépense(l, 'veille', '2025-12-30', 50, false);
    expect(accountBalance(l.accounts[0]!, l, LECTURE)).toBe(euros(10000));
  });

  it('tirelire ouverte après son compte : une écriture d’avant son ouverture reste au non affecté', () => {
    const l = budget({ tirelireOuverte: '2026-01-05' });
    const avant = lus(l);
    dépense(l, 'avant', '2026-01-03', 50);
    expect(lus(l)).toEqual({ compte: avant.compte - euros(50), tirelire: avant.tirelire, nonAffecté: avant.nonAffecté - euros(50) });
  });

  it('tirelire ouverte après son compte : une écriture de son jour d’ouverture compte dans la tirelire et dans le compte', () => {
    const l = budget({ tirelireOuverte: '2026-01-05' });
    const avant = lus(l);
    dépense(l, 'jour', '2026-01-05', 50);
    expect(lus(l)).toEqual({ compte: avant.compte - euros(50), tirelire: avant.tirelire - euros(50), nonAffecté: avant.nonAffecté });
  });

  it('une tirelire ouverte le premier jour d’une période est dotée de cette période (D40)', () => {
    const l = budget({ tirelireOuverte: '2026-01-01', compteOuvert: '2026-01-01' });
    expect(lus(l)).toEqual({ compte: euros(10000), tirelire: euros(300), nonAffecté: euros(9700) });
    dépense(l, 'premier', '2026-01-01', 50);
    expect(lus(l)).toEqual({ compte: euros(9950), tirelire: euros(250), nonAffecté: euros(9700) });
  });
});
