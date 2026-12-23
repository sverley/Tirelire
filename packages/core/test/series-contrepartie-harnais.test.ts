/**
 * Harnais d'audit de #511 — le repérage des séries tient quand le libellé porte un montant, un mois
 * ou une référence qui change. Chaque `describe` reprend un point du « Fait quand », et son niveau (D83).
 *
 * Composé après le codage (auditeur.md, étape 2), parmi les tests du codeur
 * (`series-contrepartie.test.ts`, déplacé ici en entier). Au niveau 1 : le repérage n'écrit rien (I10)
 * et se rend sans budget ni tirelire (I3) (point 8). Au niveau 3 : la durée (point 8), comme dans le
 * harnais de #456. Le reste au niveau 2. Sont de moi : l'opération sans contrepartie qui reste dans
 * son groupe quand deux pourraient l'accueillir, et la série sans contrepartie (points 2 et 5) ; le
 * motif de paiement porté une seule fois, qui ne sépare pas l'opération (point 2) ; plusieurs
 * opérations désignées, sous les deux formes du libellé (point 5) ; la carte qui ne coupe pas les
 * autres opérations de son groupe (point 4) ; la lecture sur une base sans
 * tirelire ni flux prévu (point 8). Le point 7 est tranché par les harnais de #456 et de #458, que la
 * PR ne modifie pas ; le point 9 par la relecture. Données inventées (D17).
 */
import { describe, expect, it } from 'vitest';
import {
  amountWithinTolerance,
  detectSeries,
  emptyLedger,
  euros,
  flowFromOperations,
  labelMatcher,
  normalizeLabel,
  readCounterpart,
  type DetectedSeries,
  type Ledger,
  type Operation,
} from '../src/index.js';

const CC = 'cc';
const LECTURE = '2026-12-31';
const MOIS = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];

let n = 0;
function op(date: string, label: string, amount: number, o: Partial<Operation> = {}): Operation {
  return { id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...o };
}
function base(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  return l;
}
const avec = (...ops: Operation[]): Ledger => ({ ...base(), operations: ops });
/** La date du jour `jour` du `k`-ième mois à partir de décembre 2025 (k = 0). */
const date = (k: number, jour: number) => {
  const y = 2025 + Math.floor((11 + k) / 12);
  const m = ((11 + k) % 12) + 1;
  return `${y}-${String(m).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
};
const moisDe = (k: number) => MOIS[(11 + k) % 12]!;
const lire = (label: string) => readCounterpart(op('2026-01-01', label, -1));
const contenant = (s: DetectedSeries[], o: Operation) => s.find((x) => x.operations.some((y) => y.id === o.id));
const pret = (k: number, num: string, jour: number, capital: number) =>
  op(date(k, jour), `ECHEANCE PRET N°${num} CAPITAL AMORTI : ${(capital / 100).toFixed(2).replace('.', ',')} INTERETS : ${((46503 - capital) / 100).toFixed(2).replace('.', ',')}`, -euros(465.03));

describe('[niveau 2] #511 · 1. la contrepartie et le motif de paiement', () => {
  it('les deux échéances du même prêt ont la même contrepartie, qui n’est pas celle d’un autre prêt', () => {
    const a = lire('ECHEANCE PRET N°123 CAPITAL AMORTI : 401,19 INTERETS : 63,84');
    const b = lire('ECHEANCE PRET N°123 CAPITAL AMORTI : 402,03 INTERETS : 63,00');
    const c = lire('ECHEANCE PRET N°456 CAPITAL AMORTI : 120,50 INTERETS : 9,10');
    expect(a.counterpart).toBeDefined();
    expect(a).toEqual(b);
    expect(c.counterpart).not.toBe(a.counterpart);
  });
  it('le salaire au mois dans son motif : la même contrepartie, qui porte EMPLOYEUR, et le même motif de paiement', () => {
    const a = lire('VIR RECU DE: EMPLOYEUR MOTIF: PAIE DU MOIS DE MARS');
    const b = lire('VIR RECU DE: EMPLOYEUR MOTIF: PAIE DU MOIS DE AVRIL');
    expect(a.counterpart).toContain('EMPLOYEUR');
    expect(a.payment).toBeDefined();
    expect(a).toEqual(b);
  });
  it('sans marqueur, le mois en tête du libellé : la même lecture', () => {
    expect(lire('SALAIRE MARS EMPLOYEUR SA')).toEqual(lire('SALAIRE AVRIL EMPLOYEUR SA'));
    expect(lire('SALAIRE JANV EMPLOYEUR SA')).toEqual(lire('SALAIRE AVRIL EMPLOYEUR SA'));
  });
  it('le virement permanent sous ses deux formes', () => {
    const a = lire('VIR PERM POUR: M. DUPONT REF: 1 MOTIF: PROVISIONS');
    const b = lire('VIR PERM POUR: M. DUPONT REF: 2 MOTIF: EPARGNE');
    const c = lire('VT VERS : 1 VIR PERM 1 MOTIF: PROVISIONS');
    expect(a.counterpart).toContain('DUPONT');
    expect(a.payment).toBe('PROVISIONS');
    expect(b.counterpart).toBe(a.counterpart);
    expect(b.payment).toBe('EPARGNE');
    expect(c).toEqual({ payment: 'PROVISIONS' });
  });
  it('le libellé complet porte la contrepartie quand le libellé ne la porte pas', () => {
    const o = op('2026-01-01', 'VIR SEPA RECU', euros(10), { details: 'VIR SEPA RECU DE: MUTUELLE SANTE REF: 99999 MOTIF: REMBT 03/2026' });
    expect(readCounterpart(o)).toEqual({ counterpart: 'MUTUELLE SANTE', payment: 'REMBT' });
  });
});

describe('[niveau 2] #511 · 2. le groupe', () => {
  it('les échéances des prêts 123 et 456, le 5 et le 10, font deux séries', () => {
    const ops = [0, 1, 2, 3, 4, 5].flatMap((k) => [pret(k, '123', 5, 40119 + 84 * k), op(date(k, 10), `ECHEANCE PRET N°456 CAPITAL AMORTI : ${120 + k},50 INTERETS : 9,10`, -euros(129.6))]);
    const s = detectSeries(avec(...ops), LECTURE);
    expect(s).toHaveLength(2);
    expect(s.map((x) => x.operations.length)).toEqual([6, 6]);
    expect(new Set(s.map((x) => x.counterpart)).size).toBe(2);
  });
  it('les deux salaires, sur six mois, font chacun une série', () => {
    const ops = [0, 1, 2, 3, 4, 5].flatMap((k) => [
      op(date(k, 25), `VIR RECU DE: EMPLOYEUR MOTIF: PAIE DU MOIS DE ${moisDe(k)}`, euros(2500)),
      op(date(k, 28), `SALAIRE ${moisDe(k)} EMPLOYEUR SA`, euros(1200)),
    ]);
    const s = detectSeries(avec(...ops), LECTURE);
    expect(s.map((x) => x.operations.length)).toEqual([6, 6]);
  });
  it('six virements de PROVISIONS sous deux formes font une seule série ; ceux d’EPARGNE n’y entrent pas', () => {
    const ops = [0, 1, 2, 3, 4, 5].flatMap((k) => [
      op(date(k, 10), k < 3 ? 'VIR PERM POUR: M. DUPONT REF: 1 MOTIF: PROVISIONS' : 'VT VERS : 1 VIR PERM 1 MOTIF: PROVISIONS', -euros(100)),
      op(date(k, 10), 'VIR PERM POUR: M. DUPONT REF: 2 MOTIF: EPARGNE', -euros(50)),
    ]);
    const s = detectSeries(avec(...ops), LECTURE);
    const prov = contenant(s, ops[0]!)!;
    expect(prov.operations.map((o) => o.id)).toEqual(ops.filter((o) => o.label.includes('PROVISIONS')).map((o) => o.id));
    expect(prov.counterpart).toContain('DUPONT');
    expect(contenant(s, ops[1]!)!.operations.every((o) => o.label.includes('EPARGNE'))).toBe(true);
  });
  it('une opération sans contrepartie reste dans son groupe quand deux contreparties portent son motif de paiement ; sa série n’a pas de contrepartie', () => {
    const ops = [0, 1, 2, 3, 4, 5].flatMap((k) => [
      op(date(k, 10), 'VIR PERM POUR: M. DUPONT REF: 1 MOTIF: PROVISIONS', -euros(100)),
      op(date(k, 12), 'VIR PERM POUR: MME MARTIN REF: 3 MOTIF: PROVISIONS', -euros(70)),
      op(date(k, 14), 'VT VERS : 1 VIR PERM 1 MOTIF: PROVISIONS', -euros(30)),
    ]);
    const s = detectSeries(avec(...ops), LECTURE);
    const par = (m: number) => s.find((x) => x.flow.amount === -euros(m))!;
    expect(s).toHaveLength(3);
    for (const m of [100, 70, 30]) expect(par(m).operations.map((o) => o.id)).toEqual(ops.filter((o) => o.amount === -euros(m)).map((o) => o.id));
    expect(par(100).counterpart).toContain('DUPONT');
    expect(par(70).counterpart).toContain('MARTIN');
    expect(par(30).counterpart).toBeUndefined();
  });
  it('un motif de paiement porté une seule fois ne sépare pas l’opération des autres de sa contrepartie', () => {
    const ops = [0, 1, 2, 3, 4, 5].map((k) => op(date(k, 3), k === 2 ? 'VIR RECU DE: ACME MOTIF: AVANCE' : 'VIR RECU DE: ACME', euros(2000)));
    const s = detectSeries(avec(...ops), LECTURE);
    expect(s.map((x) => x.operations.map((o) => o.id))).toEqual([ops.map((o) => o.id)]);
  });
  it('une opération dont rien ne se lit ne fonde aucune série', () => {
    expect(detectSeries(avec(...[0, 1, 2, 3].map((k) => op(date(k, 3), 'VT VERS : 1 VIR PERM 1', -euros(10)))), LECTURE)).toEqual([]);
  });
});

describe('[niveau 2] #511 · 3. des montants qui reviennent chacun à leur rythme', () => {
  it('50 € et 80 € le même jour : deux séries fixes', () => {
    const ops = [0, 1, 2, 3, 4, 5].flatMap((k) => [50, 80].map((m) => op(date(k, 10), 'VIR PERM POUR: M. DUPONT REF: 2 MOTIF: EPARGNE', -euros(m))));
    const s = detectSeries(avec(...ops), LECTURE);
    expect(s.map((x) => [x.flow.amount, x.operations.length, !!x.flow.variable]).sort()).toEqual([
      [-euros(50), 6, false],
      [-euros(80), 6, false],
    ].sort());
  });
  it('un loyer à 800 € puis à 820 € reste une seule série, variable ; un salaire qui change chaque mois aussi', () => {
    const loyer = Array.from({ length: 12 }, (_, k) => op(date(k, 2), 'VIR RECU DE: LOCATAIRE MOTIF: LOYER', euros(k < 6 ? 800 : 820)));
    const salaire = Array.from({ length: 6 }, (_, k) => op(date(k, 26), 'VIR RECU DE: SOCIETE MOTIF: SALAIRE', euros(2000 + 13 * k)));
    const s = detectSeries(avec(...loyer, ...salaire), LECTURE);
    expect(s.map((x) => [x.operations.length, !!x.flow.variable])).toEqual([
      [12, true],
      [6, true],
    ]);
  });
  it('un salaire fixe le 25 et une prime au même libellé le 15 décembre : la prime ne coupe plus la série', () => {
    const ops = Array.from({ length: 12 }, (_, k) => op(date(k, 25), 'VIR RECU DE: EMPLOYEUR MOTIF: PAIE', euros(2500)));
    const prime = op('2026-12-15', 'VIR RECU DE: EMPLOYEUR MOTIF: PAIE', euros(900));
    const s = detectSeries(avec(...ops, prime), LECTURE);
    expect(s).toHaveLength(1);
    expect(s[0]!.operations).toHaveLength(12);
    expect(s[0]!.flow.amount).toBe(euros(2500));
  });
});

describe('[niveau 2] #511 · 4. la carte', () => {
  it('un abonnement par carte fait une série fixe ; des dépenses par carte de montants différents, aucune', () => {
    const streaming = [0, 1, 2, 3, 4, 5].map((k) => op(date(k, 3), `CARTE X1234 ${date(k, 3).slice(8, 10)}/${date(k, 3).slice(5, 7)} STREAMING`, -euros(13.49)));
    const courses = [0, 1, 2, 3, 4, 5].map((k) => op(date(k, 7), `CARTE X1234 ${date(k, 7).slice(8, 10)}/${date(k, 7).slice(5, 7)} SUPERMARCHE`, -euros(60 + 7 * k)));
    const s = detectSeries(avec(...streaming, ...courses), LECTURE);
    expect(s).toHaveLength(1);
    expect(s[0]!.operations.map((o) => o.id)).toEqual(streaming.map((o) => o.id));
    expect(s[0]!.flow.variable).toBeFalsy();
  });
  it('des achats par carte au même montant parmi d’autres montants : la série du montant', () => {
    const memes = [0, 1, 2, 3].map((k) => op(date(k, 7), 'CB SUPERMARCHE', -euros(20)));
    const autres = [0, 1, 2, 3].map((k) => op(date(k, 9), 'CB SUPERMARCHE', -euros(31 + k)));
    const s = detectSeries(avec(...memes, ...autres), LECTURE);
    expect(s.map((x) => x.operations.map((o) => o.id))).toEqual([memes.map((o) => o.id)]);
  });
  it('une opération par carte et les autres opérations du groupe ne se coupent pas', () => {
    const prlv = [0, 1, 2, 3, 4, 5].map((k) => op(date(k, 6), 'PRLV SEPA NETFLIX', -euros(13 + k)));
    const carte = op(date(1, 20), `CARTE X1234 ${date(1, 20).slice(8, 10)}/${date(1, 20).slice(5, 7)} NETFLIX`, -euros(3));
    const s = detectSeries(avec(...prlv, carte), LECTURE);
    expect(s.map((x) => x.operations.map((o) => o.id))).toEqual([prlv.map((o) => o.id)]);
    expect(s[0]!.flow.variable).toBe(true);
  });
});

/** Le point 6 : treize mois du compte principal, de décembre 2025 à décembre 2026, sans budget. */
function historique(): { ledger: Ledger; attendus: { nom: string; ops: Operation[] }[] } {
  const attendus: { nom: string; ops: Operation[] }[] = [];
  const flux = (nom: string, ops: Operation[]) => (attendus.push({ nom, ops }), ops);
  const K = Array.from({ length: 13 }, (_, k) => k);
  const ops: Operation[] = [
    ...flux('prêt 123', K.map((k) => pret(k, '123', 5, 40119 + 84 * k))),
    ...flux('prêt 456', K.map((k) => op(date(k, 10), `ECHEANCE PRET N°456 CAPITAL AMORTI : ${(12050 + 30 * k) / 100} INTERETS : 9,10`.replace('.', ','), -euros(129.6)))),
    ...flux('salaire au mois dans le motif', K.map((k) => op(date(k, 25), `VIR RECU DE: EMPLOYEUR MOTIF: PAIE DU MOIS DE ${moisDe(k)}`, euros(2500)))),
    op('2026-12-15', 'VIR RECU DE: EMPLOYEUR MOTIF: PAIE DU MOIS DE DECEMBRE', euros(900)),
    ...flux('salaire au mois en tête', K.map((k) => op(date(k, 28), `SALAIRE ${moisDe(k)} EMPLOYEUR SA`, euros(1200 + 11 * k)))),
    ...flux('provisions', K.map((k) => op(date(k, 10), k < 6 ? 'VIR PERM POUR: M. DUPONT REF: 1 MOTIF: PROVISIONS' : 'VT VERS : 1 VIR PERM 1 MOTIF: PROVISIONS', -euros(100)))),
    ...flux('épargne 50', K.map((k) => op(date(k, 10), 'VIR PERM POUR: M. DUPONT REF: 2 MOTIF: EPARGNE', -euros(50)))),
    ...flux('épargne 80', K.map((k) => op(date(k, 10), 'VIR PERM POUR: M. DUPONT REF: 2 MOTIF: EPARGNE', -euros(80)))),
    ...flux('streaming', K.map((k) => op(date(k, 3), `CARTE X1234 ${date(k, 3).slice(8, 10)}/${date(k, 3).slice(5, 7)} STREAMING`, -euros(13.49)))),
    ...K.flatMap((k) => [8, 19].map((j) => op(date(k, j), `CARTE X1234 ${date(k, j).slice(8, 10)}/${date(k, j).slice(5, 7)} SUPERMARCHE`, -euros(40 + 3 * k + j)))),
    ...flux('électricité', K.map((k) => op(date(k, 12), 'PRELEVEMENT EUROPEEN EDF ELEC CLIENT 4321', -euros(80)))),
    ...flux('assurance', [0, 3, 6, 9, 12].map((k) => op(date(k, 15), 'PRLV ASSURANCE HABITATION', -euros(300)))),
  ];
  return { ledger: avec(...ops), attendus };
}

describe('[niveau 2] #511 · 6. le banc sur un historique inventé', () => {
  it('chaque flux attendu de six opérations au moins se retrouve en série, à 80 %, à son montant ; aucune série sur des cartes de montants différents', () => {
    const { ledger, attendus } = historique();
    const s = detectSeries(ledger, LECTURE);
    for (const f of attendus.filter((a) => a.ops.length >= 6)) {
      const ids = new Set(f.ops.map((o) => o.id));
      const serie = s.find((x) => x.operations.filter((o) => ids.has(o.id)).length >= 0.8 * f.ops.length);
      expect(serie, f.nom).toBeDefined();
      const montants = new Set(f.ops.map((o) => o.amount));
      if (montants.size === 1) expect(serie!.flow.amount, f.nom).toBe(f.ops[0]!.amount);
      else expect(f.ops.every((o) => amountWithinTolerance(serie!.flow, o.amount).ok), f.nom).toBe(true);
    }
    for (const x of s) if (x.operations.some((o) => o.label.startsWith('CARTE'))) expect(new Set(x.operations.map((o) => o.amount)).size).toBe(1);
  });
});

describe('[niveau 2] #511 · 5. le flux qu’une série propose', () => {
  it('sa sélection reconnaît chacune de ses opérations, et ne retient aucune opération d’une autre série', () => {
    const { ledger } = historique();
    const s = detectSeries(ledger, LECTURE);
    expect(s.length).toBeGreaterThan(5);
    for (const x of s) {
      const reconnait = labelMatcher(x.flow.labelPattern!);
      const retient = (o: Operation) => o.accountId === x.flow.accountId && Math.sign(o.amount) === Math.sign(x.flow.amount) && reconnait(o) && amountWithinTolerance(x.flow, o.amount).ok;
      expect(x.operations.every(retient), x.flow.name).toBe(true);
      for (const y of s) if (y !== x) expect(y.operations.some(retient), `${x.flow.name} retient ${y.flow.name}`).toBe(false);
    }
  });
  it('son nom montre la contrepartie, sans mois ni montant ; chaque série rend sa contrepartie', () => {
    const { ledger } = historique();
    const s = detectSeries(ledger, LECTURE);
    for (const x of s) {
      expect(x.flow.name).not.toMatch(/\d+,\d\d|JANVIER|FEVRIER|MARS|AVRIL|DECEMBRE/);
      expect(x.counterpart).toBeDefined();
    }
    const paie = s.find((x) => x.operations[0]!.label.includes('PAIE'))!;
    expect(paie.flow.name).toContain('EMPLOYEUR');
  });
  it('le flux proposé pour une opération d’une série, désignée seule, est celui de la série', () => {
    const { ledger } = historique();
    const s = detectSeries(ledger, LECTURE);
    for (const x of s) {
      const o = x.operations[x.operations.length - 1]!;
      const p = flowFromOperations(ledger, [o.id], LECTURE, 'f')!;
      expect(p.founders.map((y) => y.id), x.flow.name).toEqual(x.operations.map((y) => y.id));
      expect(p.flow.labelPattern).toBe(x.flow.labelPattern);
      expect(p.flow.name).toBe(x.flow.name);
      expect(p.flow.amount).toBe(x.flow.amount);
    }
  });
});

describe('[niveau 2] #511 · 5. plusieurs opérations désignées', () => {
  it('deux opérations de la série, une sous chaque forme du libellé, désignées ensemble : le flux de la série', () => {
    const ops = [0, 1, 2, 3, 4, 5].map((k) => op(date(k, 10), k < 3 ? 'VIR PERM POUR: M. DUPONT REF: 1 MOTIF: PROVISIONS' : 'VT VERS : 1 VIR PERM 1 MOTIF: PROVISIONS', -euros(100)));
    const l = avec(...ops);
    const [x] = detectSeries(l, LECTURE);
    const p = flowFromOperations(l, [ops[1]!.id, ops[4]!.id], LECTURE, 'f')!;
    expect(p.founders.map((y) => y.id)).toEqual(ops.map((o) => o.id));
    expect(p.flow.labelPattern).toBe(x!.flow.labelPattern);
    expect(p.flow.name).toBe(x!.flow.name);
    expect(p.flow.amount).toBe(-euros(100));
  });
});

describe('[niveau 1] #511 · 8. rien ne s’écrit, sans budget, sans attente', () => {
  it('le repérage ne modifie pas le grand livre, et se rend sans budget ni tirelire (I10, I3)', () => {
    const { ledger } = historique();
    expect(ledger.tirelires).toEqual([]);
    expect(ledger.plannedFlows).toEqual([]);
    const avant = JSON.stringify(ledger);
    expect(detectSeries(ledger, LECTURE).length).toBeGreaterThan(0);
    expect(JSON.stringify(ledger)).toBe(avant);
  });
  it('[niveau 3] avec 5 000 opérations importées, en moins d’une seconde', () => {
    const ops: Operation[] = [];
    for (let i = 0; i < 5000; i++) {
      const k = i % 13;
      const j = 1 + (Math.floor(i / 13) % 28);
      ops.push(op(date(k, j), `VIR RECU DE: TIERS ${Math.floor(i / 50)} MOTIF: FACTURE ${moisDe(k)} ${i}`, euros(10 + (i % 7))));
    }
    const l = avec(...ops);
    const t0 = performance.now();
    detectSeries(l, LECTURE);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
