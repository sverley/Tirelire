/** #748, « Question ouverte » (hypothèse, en attente du porteur) : un placement refusé dont l'écart ne grandit que des dotations versées depuis. Foyer inventé (D84). */
import { describe, expect, it } from 'vitest';
import { answerAdjustment, emptyLedger, euros, proposalKey, readRealProposals, type Ledger, type Operation, type Tirelire } from '../src/index.js';

let n = 0;
const op = (l: Ledger, date: string, amount: number, extra: Partial<Operation> = {}, tirelireId?: string) => {
  const id = `op-${++n}`;
  l.operations.push({ id, accountId: 'p', origin: 'imported', date, label: 'Op', normalizedLabel: 'OP', amount: euros(amount), state: 'locked', ...extra });
  l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, ...(tirelireId ? { tirelireId } : { categoryId: 'salaire' }) });
};
const lire = (l: Ledger, today: string) => readRealProposals(l, today, ['placementAdjustment'])[0];
/** Dotée de 100 € par mois sur le compte principal, voulue ailleurs ; refusée le 10 juillet. */
function refusee(t: Partial<Tirelire> = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'p', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-01-01' });
  l.accounts.push({ id: 'l', name: 'Livret', kind: 'epargne', openingBalance: euros(5000), openingDate: '2025-01-01' });
  l.categories.push({ id: 'salaire', name: 'Salaire', nature: 'income' });
  l.tirelires.push({ id: 'Vac', name: 'Vac', placement: [{ accountId: 'l', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'p', amount: euros(700) }, { accountId: 'l', amount: euros(500) }], openingDate: '2026-01-01', ...t });
  l.needs.push({ id: 'n', tirelireId: 'Vac', kind: 'recurring', amount: euros(100), priority: 20 });
  op(l, '2026-07-08', 10);
  const w = answerAdjustment(l, '2026-07-10', proposalKey(lire(l, '2026-07-10')!.subject), 'refuse').write!;
  if (!('answer' in w)) throw new Error('un refus enregistre une réponse');
  l.adjustmentAnswers.push(w.answer);
  return l;
}
const ampleur = (l: Ledger, today: string) => (lire(l, today) as { amount?: number } | undefined)?.amount;

describe('[niveau 4] #748 · question ouverte. les dotations versées depuis le refus', () => {
  it('l’écart qui ne grandit que d’elles garde son refus, mois après mois', () => {
    const l = refusee();
    expect(l.adjustmentAnswers[0]!.magnitude).toBe(euros(1400));
    for (const [today, montant] of [['2026-08-14', 1500], ['2026-09-14', 1600], ['2026-12-14', 1900]] as const) {
      op(l, today, 10);
      expect(ampleur(l, today)).toBe(euros(montant));
      expect(lire(l, today)!.answer?.response, today).toBe('refused');
    }
  });
  it.each([[10, true], [11, false]])('de l’argent repris du livret, %d € au-delà d’elles : le refus tient = %s', (repris, tient) => {
    const l = refusee();
    op(l, '2026-07-20', -repris, { accountId: 'l', transferAccountId: 'p' }, 'Vac');
    op(l, '2026-09-14', 10);
    expect(ampleur(l, '2026-09-14')).toBe(euros(1600 + repris));
    expect(lire(l, '2026-09-14')!.answer !== undefined).toBe(tient);
  });
  it.each([[60, true], [61, false]])('une dotation dont la moitié va au livret n’excuse que cette moitié (%d € de plus)', (repris, tient) => {
    const l = refusee({ placement: [{ accountId: 'l', share: { kind: 'percent', pct: 50 } }, { accountId: 'p', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'p', amount: euros(700) }, { accountId: 'l', amount: euros(100) }] });
    // La dotation d'août agrandit l'écart de 50 € ; ce qui est retiré du livret l'agrandit du même montant.
    op(l, '2026-07-20', -(repris - 50), { accountId: 'l', transferAccountId: 'p' }, 'Vac');
    op(l, '2026-08-14', 10);
    expect(ampleur(l, '2026-08-14')! - l.adjustmentAnswers[0]!.magnitude).toBe(euros(repris));
    expect(lire(l, '2026-08-14')!.answer !== undefined).toBe(tient);
  });
  it.each([[10, true], [11, false], [400, false]])('des dotations dépensées à mesure n’excusent rien : %d € repris du livret, le refus tient = %s', (repris, tient) => {
    const l = refusee();
    for (const mois of ['08', '09', '10', '11', '12']) op(l, `2026-${mois}-05`, -100, {}, 'Vac');
    op(l, '2026-12-14', 10);
    expect(ampleur(l, '2026-12-14')).toBe(euros(1400));
    expect(lire(l, '2026-12-14')!.answer?.response).toBe('refused');
    op(l, '2026-12-15', -repris, { accountId: 'l', transferAccountId: 'p' }, 'Vac');
    expect(ampleur(l, '2026-12-16')).toBe(euros(1400 + repris));
    expect(lire(l, '2026-12-16')!.answer !== undefined).toBe(tient);
  });
  it.each([[60, 10, true], [60, 11, false]])('une dotation dépensée en partie (%d €) n’excuse que le reste, %d € de plus : le refus tient = %s', (depense, repris, tient) => {
    const l = refusee();
    op(l, '2026-08-05', -depense, {}, 'Vac');
    op(l, '2026-08-14', -repris, { accountId: 'l', transferAccountId: 'p' }, 'Vac');
    expect(ampleur(l, '2026-08-16')).toBe(euros(1400 + 100 - depense + repris));
    expect(lire(l, '2026-08-16')!.answer !== undefined).toBe(tient);
  });
  it('la dotation du mois du refus, pas encore virée, ne passe pas pour l’écart refusé : comblé avant le mois, il attend de nouveau une réponse (#514)', () => {
    const l = refusee();
    op(l, '2026-06-30', -1300, { transferAccountId: 'l' }, 'Vac');
    for (const [today, montant] of [['2026-09-14', 300], ['2026-10-14', 400], ['2026-11-14', 500]] as const) {
      op(l, today, 10);
      expect(ampleur(l, today)).toBe(euros(montant));
      expect(lire(l, today)!.answer, today).toBeUndefined();
    }
  });
});
