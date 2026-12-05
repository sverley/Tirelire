/**
 * Tests du codeur de #457 (« En faire un flux prévu » depuis l'écran Opérations), côté cœur : ce que
 * l'écran lit d'une sélection — les cibles concernées, le flux qu'elles donnent ensemble, ou pourquoi
 * aucun (point 3) — et le temps de ces calculs sur un historique de 5 000 opérations (point 14).
 * Tous de niveau 4 (D83).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, flowForTargets, flowFromOperations, historyOccurrences, normalizeLabel, rhythmKnown, type Ledger, type Operation } from '../src/index.js';

const CC = 'cc';
const LIVRET = 'livret';
const JOINT = 'joint';
const LECTURE = '2026-09-20';

function comptes(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
    { id: JOINT, name: 'Compte joint', kind: 'courant', openingBalance: 0, openingDate: '2020-01-01' },
  );
  return l;
}

let n = 0;
function op(date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  return { id: `op${++n}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
}

const mois = (k: number) => `2026-0${k}-05`;

describe('[niveau 4] #457 · 3 — les cibles concernées d’une sélection, et le flux qu’elles donnent ensemble', () => {
  it('une saisie et une opération déjà reprise ne sont pas concernées, et ne font pas refuser la sélection', () => {
    const l = comptes();
    const loyers = [1, 2, 3, 4].map((k) => op(mois(k), 'PRLV SEPA LOYER IMMO', -euros(700)));
    const saisie = op('2026-05-05', 'PRLV SEPA LOYER IMMO', -euros(700), { origin: 'manual' });
    l.operations.push(...loyers, saisie);
    const r = flowForTargets(l, [...loyers.map((o) => o.id), saisie.id], LECTURE, 'x');
    expect(r.concerned).toEqual(loyers.map((o) => o.id));
    expect(r.refusal).toBeUndefined();
    expect(r.proposal?.flow.kind).toBe('fixedCharge');
    expect(r.proposal && rhythmKnown(r.proposal.flow)).toBe(true);
  });

  it('sans cible concernée, ni flux ni refus', () => {
    const l = comptes();
    const saisie = op('2026-05-05', 'COURSES', -euros(10), { origin: 'manual' });
    l.operations.push(saisie);
    expect(flowForTargets(l, [saisie.id], LECTURE, 'x')).toEqual({ concerned: [] });
    expect(flowForTargets(l, [], LECTURE, 'x')).toEqual({ concerned: [] });
  });

  it('pas du même compte et du même sens : refus « accountOrSign »', () => {
    const l = comptes();
    const a = op(mois(1), 'PRLV SEPA LOYER IMMO', -euros(700));
    const b = op(mois(2), 'PRLV SEPA LOYER IMMO', euros(700));
    l.operations.push(a, b);
    expect(flowForTargets(l, [a.id, b.id], LECTURE, 'x')).toEqual({ concerned: [a.id, b.id], refusal: 'accountOrSign' });
  });

  it('des virements vers un compte d’accueil mêlés à d’autres opérations, ou vers plusieurs comptes : refus « transfers »', () => {
    const l = comptes();
    const v1 = op(mois(1), 'VIR EPARGNE LIVRET', -euros(100), { transferAccountId: LIVRET });
    const v2 = op(mois(2), 'VIR EPARGNE JOINT', -euros(100), { transferAccountId: JOINT });
    const c = op(mois(3), 'PRLV SEPA LOYER IMMO', -euros(700));
    l.operations.push(v1, v2, c);
    expect(flowForTargets(l, [v1.id, c.id], LECTURE, 'x').refusal).toBe('transfers');
    expect(flowForTargets(l, [v1.id, v2.id], LECTURE, 'x').refusal).toBe('transfers');
  });

  it('aucun motif ne les reconnaît toutes : refus « pattern »', () => {
    const l = comptes();
    const a = op(mois(1), 'PRLV SEPA LOYER IMMO', -euros(700));
    const b = op(mois(2), 'CARTE BOULANGERIE', -euros(5));
    l.operations.push(a, b);
    const r = flowForTargets(l, [a.id, b.id], LECTURE, 'x');
    expect(r.refusal).toBe('pattern');
    expect(r.proposal).toBeUndefined();
  });

  it('le flux d’une sélection est celui que propose `flowFromOperations` pour les cibles concernées', () => {
    const l = comptes();
    const loyers = [1, 2, 3].map((k) => op(mois(k), 'PRLV SEPA LOYER IMMO', -euros(700)));
    l.operations.push(...loyers);
    const r = flowForTargets(l, loyers.map((o) => o.id), LECTURE, 'x');
    expect(r.proposal).toEqual(flowFromOperations(l, loyers.map((o) => o.id), LECTURE, 'x'));
  });
});

describe('[niveau 4] #457 · 14 — sans attente, avec 5 000 opérations importées', () => {
  function historique(): Ledger {
    const l = comptes();
    const debut = Date.UTC(2014, 0, 1);
    for (let i = 0; i < 5000; i++) {
      const d = new Date(debut + i * 86_400_000).toISOString().slice(0, 10);
      // Un loyer par mois, et des achats variés autour.
      if (d.endsWith('-05')) l.operations.push(op(d, 'PRLV SEPA LOYER IMMO', -euros(700)));
      else l.operations.push(op(d, `CARTE ACHAT MAGASIN ${i % 97}`, -(100 + (i % 50) * 37)));
    }
    return l;
  }

  it('la proposition pour une opération, le choix parmi 2 000 cibles et leur flux, les occurrences d’un flux corrigé : chacun en moins d’une seconde', () => {
    const l = historique();
    const loyer = l.operations.filter((o) => o.label.startsWith('PRLV')).at(-1)!;
    let t = performance.now();
    const p = flowFromOperations(l, [loyer.id], LECTURE, 'x');
    expect(performance.now() - t).toBeLessThan(1000);
    expect(p).toBeDefined();

    const cibles = l.operations.slice(-2000).map((o) => o.id);
    t = performance.now();
    const r = flowForTargets(l, cibles, LECTURE, 'x');
    expect(performance.now() - t).toBeLessThan(1000);
    expect(r.concerned.length).toBe(2000);

    const corrige = { ...p!.flow, amountTolerance: { pct: 10 }, dateWindowDays: 7 };
    t = performance.now();
    const occ = historyOccurrences(l, corrige, [loyer.id]);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(occ.length).toBeGreaterThan(100);
  });
});
