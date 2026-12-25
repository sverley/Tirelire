// Harnais d'audit de #855, hors registre : niveau 2. Ce que l'assistant montre d'un besoin arrêté (point 6) :
// la ligne supprimée qu'écrit l'arrêt n'est pas un changement de l'utilisateur. Données inventées (D84).
import { describe, expect, it } from 'vitest';
import { TirelireSection, cibleDuBrouillon, differenceDeLAssistant, emptyLedger, euros, nouveauBrouillon, preparerValidation, type Need } from '../src/index.js';

const LE_20 = '2026-01-20';
function assistant() {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 'eau', name: 'Eau', placement: [], openingBalances: [], openingDate: '2025-12-01' });
  l.needs.push({ id: 'b-eau', tirelireId: 'eau', kind: 'recurring', amount: euros(60), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 1 });
  const b = nouveauBrouillon(l);
  let n = 0;
  const cible = cibleDuBrouillon(l, b, LE_20, () => `n${++n}`);
  const besoin = (): Need => cible.ledger.needs.find((x) => x.id === 'b-eau')!;
  const resume = () => {
    const { difference, preparation } = preparerValidation(l, b);
    return differenceDeLAssistant(difference, preparation.ok ? preparation.conflits : []);
  };
  expect(new TirelireSection(cible).removeNeed(besoin(), 'arreter')).toMatchObject({ ok: true });
  return { cible, besoin, resume };
}

describe('[niveau 2] #855 · 6 — dans l’assistant, « Ce que la validation va changer » ne change pas', () => {
  it('arrêter un besoin n’y montre que sa fin, sans ligne « Ajouté, déjà retiré »', () => {
    const { parties } = assistant().resume();
    expect(parties.map((p) => [p.cle, p.ajouts.length, p.modifications.map((m) => m.colonnes.map((c) => c.prop)), p.retraits.length])).toEqual([['needs', 0, [['activeTo']], 0]]);
    expect(parties.flatMap((p) => p.entreesRetirees)).toEqual([]);
  });
  it('arrêter puis rouvrir n’y laisse aucun changement', () => {
    const { cible, besoin, resume } = assistant();
    const { activeTo: _fin, ...rouvert } = besoin();
    cible.upsert('needs', rouvert);
    expect(resume().vide).toBe(true);
  });
});
