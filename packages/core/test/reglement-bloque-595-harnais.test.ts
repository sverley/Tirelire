/**
 * Harnais d'audit de #595 — le règlement bloqué et le refus d'une cible trop basse, en euros.
 *
 * Composé après le codage, à partir des tests du codeur, déplacés ici. Niveau 2 : qui doit à qui, et les
 * cas où l'avertissement et le refus naissent ; niveau 3 : le montant écrit en euros. « Aucune alerte
 * n'écrit "centime" » se tranche dans `alertes-harnais.test.ts`, qui porte les fichiers de tous les genres.
 * De moi : les cas du point 2 et les autres cibles refusées du point 3. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { EditError, acceptAdjustment, emptyLedger, euros, exampleLedger, formatCents, readAlerts, type Ledger } from '../src/index.js';

type Sens = 'toThird' | 'fromThird' | 'both';

/** L'exemple porte -20 € (Marie doit) ; une opération sur son compte déplace ce solde de `surTiers`. */
const bloque = (direction: Sens, surTiers: number, seuil = 0, from?: string) => {
  const l = exampleLedger();
  Object.assign(l.accounts.find((a) => a.id === 'acc-marie')!, { settlementDirection: direction, settlementThreshold: seuil });
  l.operations.push({ id: 'op-595', accountId: 'acc-marie', date: '2026-09-01', amount: surTiers, label: 'Essai', normalizedLabel: 'essai', origin: 'manual', state: 'untreated' });
  return readAlerts(l, { today: '2026-09-06', ...(from ? { from } : {}) }, ['settlementBlocked']);
};

describe('#595 · 1. le règlement bloqué, avec qui doit à qui', () => {
  it('le principal doit au tiers [niveau 2]', () => {
    const [a] = bloque('fromThird', euros(-145.5));
    expect(a!.amount).toBe(12550);
    expect(a!.message).toBe(`Le compte principal doit ${formatCents(12550)} à « Compte de Marie » : ce règlement est bloqué par le sens autorisé.`);
  });

  it('le tiers doit au principal [niveau 2]', () => {
    const [a] = bloque('toThird', euros(105.5));
    expect(a!.amount).toBe(-12550);
    expect(a!.message).toBe(`« Compte de Marie » doit ${formatCents(12550)} au compte principal : ce règlement est bloqué par le sens autorisé.`);
  });
});

describe('#595 · 2. l’avertissement naît dans les mêmes cas', () => {
  it('ni dans le sens autorisé, ni au seuil, ni pour une période à venir [niveau 2]', () => {
    // Témoin : un centime au-dessus du seuil, dans la période en cours, il naît.
    expect(bloque('fromThird', euros(-145.5), 12549)).toHaveLength(1);
    expect(bloque('fromThird', euros(-145.5), 12550)).toEqual([]);
    expect(bloque('toThird', euros(-145.5))).toEqual([]);
    expect(bloque('fromThird', euros(105.5))).toEqual([]);
    expect(bloque('both', euros(-145.5))).toEqual([]);
    expect(bloque('both', euros(105.5))).toEqual([]);
    expect(bloque('fromThird', euros(-145.5), 0, '2026-09-28')).toEqual([]);
  });
});

/** Une provision à sa cible de 1 200 €, et le geste qui la relève à `target`. */
function relever(target: number) {
  const l: Ledger = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.tirelires.push({ id: 'prec', name: 'Précaution', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(1500) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'need-prec', tirelireId: 'prec', kind: 'goal', amount: euros(1200), monthlyAmount: euros(50), priority: 30 });
  return { l, geste: () => acceptAdjustment(l, '2026-03-10', { kind: 'goalReached', needId: 'need-prec' }, { gesture: 'raiseTarget', target }) };
}

describe('#595 · 3. la cible qui ne dépasse pas celle en vigueur', () => {
  it('égale, plus basse ou non entière : refusée sans rien écrire [niveau 2]', () => {
    for (const target of [euros(1200), euros(500), euros(1300) + 0.5]) {
      const { l, geste } = relever(target);
      const avant = structuredClone(l);
      expect(geste, String(target)).toThrow(EditError);
      expect(l).toEqual(avant);
    }
    // Témoin : au-delà, le geste est accepté.
    expect(relever(euros(1200) + 1).geste().needs).not.toEqual([]);
  });

  it('le refus dit la cible en vigueur en euros [niveau 3]', () => {
    expect(relever(euros(1200)).geste).toThrow(/^La nouvelle cible doit dépasser la cible en vigueur, 1\s200,00\s€ : rien n’a été écrit\.$/);
  });
});
