/**
 * Harnais d'audit de #850 — les séries repérées tiennent quand un versement est avancé, quand le libellé
 * ou le motif change et quand plusieurs contrats se mêlent ; le même relevé donne le même résultat.
 * Composé par l'auditeur : les tests du codeur, retenus, et ceux de l'audit, « audit » dans leur titre.
 * Chaque suite dit le point du « Fait quand » qu'elle tranche ; niveau 2 (D83) : la règle de D95 donnerait
 * un résultat faux, l'usage restant possible. Données inventées (D17).
 */
import { describe, expect, it } from 'vitest';
import { detectSeries, emptyLedger, euros, flowFromOperations, normalizeLabel, readCounterpart, readDetectedSeries, type Ledger, type Operation } from '../src/index.js';

const LECTURE = '2026-09-30';
let n = 0;
const op = (date: string, label: string, e: number, o: Partial<Operation> = {}): Operation => ({
  id: `op${String(++n).padStart(5, '0')}`, accountId: 'cc', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(e), state: 'untreated', ...o,
});
const base = (operations: Operation[]): Ledger => {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
  return { ...l, operations };
};
const fin = () => op('2026-09-29', 'CARTE 29/09 LIBRAIRIE GAMMA', -12.3);
const lire = (ops: Operation[]) => readDetectedSeries(base([...ops, fin()]), LECTURE);
const dates = (s: { operations: Operation[] }) => s.operations.map((o) => o.date);
const mois = (de: number, a: number, jour: number, annee = 2026) =>
  Array.from({ length: a - de + 1 }, (_, i) => `${annee}-${String(de + i).padStart(2, '0')}-${String(jour).padStart(2, '0')}`);

const PAIE = 'VIR RECU 1S DE: EMPLOYEUR SA MOTIF: PAIE';
const paies2026 = ['2026-01-24', '2026-02-23', '2026-03-24', '2026-04-24', '2026-05-24', '2026-06-23', '2026-07-24', '2026-08-24', '2026-09-25'];
const salaire = () => [...mois(1, 11, 25, 2025), '2025-12-19', ...paies2026].map((d) => op(d, PAIE, 2000));
const ordre = (qui: string) => [
  ...mois(1, 5, 1).map((d) => op(d, `000001 VIR PERM POUR: ${qui} REF: 900 MOTIF: PROVISIONS`, -100)),
  ...mois(6, 9, 1).map((d) => op(d, `VT VERS : 900 VIR PERM 900 MOTIF: PROVISIONS ${qui} REF: 900 MOTIF: PROVISIONS`, -100)),
];
const loyer = () => {
  const motifs = ['LOYER APPART RUE BLEUE', 'LOYER APPART RUE BLEUE', 'VIR DE MME MARTIN', 'LOYER', 'VIR DE MME MARTIN', 'VIR DE MME MARTIN'];
  return mois(4, 9, 5).map((d, i) => op(d, `VIR RECU 1S DE: MME MARTIN MOTIF: ${motifs[i]} REF: C1W`, 600));
};
const contrat = (d: string, num: number, e: number) => op(d, `PRELEVEMENT EUROPEEN 044 DE: ASSUREUR BETA ID: FR99ZZZ2 MOTIF: I00001-CONTRAT00000${num}`, -e);
const contrats = () => [
  ...mois(1, 6, 5).map((d) => contrat(d, 901, 20)),
  contrat('2026-07-06', 902, 600), contrat('2026-07-06', 903, 300), contrat('2026-07-06', 901, 21),
  contrat('2026-08-05', 901, 21), contrat('2026-09-07', 901, 21),
];

describe('[niveau 2] #850 · 1. le versement avancé', () => {
  it('un seul revenu en cours, du 24 janvier au 25 septembre 2026 ; 2025 reste une série arrêtée, qui sort une fois l’autre gardée', () => {
    const ops = salaire();
    const r = lire(ops);
    expect(r.series.map(dates)).toEqual([paies2026]);
    expect(r.series[0]!.flow).toMatchObject({ kind: 'income', amount: euros(2000) });
    expect(r.stopped.map(dates)).toEqual([mois(1, 11, 25, 2025)]);
    const l = base([...ops, fin()]);
    l.plannedFlows.push(r.series[0]!.flow);
    expect(readDetectedSeries(l, LECTURE)).toMatchObject({ series: [], stopped: [] });
  });
  it('lu depuis le 19 décembre, le même revenu ; une opération désignée donne le même flux', () => {
    const ops = salaire().slice(11);
    expect(lire(ops).series.map(dates)).toEqual([paies2026]);
    expect(lire(ops).stopped).toEqual([]);
    expect(flowFromOperations(base(ops), [ops[4]!.id], LECTURE, 'f')!.founders).toHaveLength(9);
  });
  it('audit : un salaire vraiment arrêté ne se dit pas en cours ; avancé en décembre deux années de suite, il l’est', () => {
    const arrete = lire(salaire().slice(0, -4));
    expect(arrete.series).toEqual([]);
    expect(arrete.stopped).toHaveLength(2);
    const deux = lire([...[...mois(1, 11, 25, 2024), '2024-12-19'].map((d) => op(d, PAIE, 2000)), ...salaire()]);
    expect(deux.series.map(dates)).toEqual([paies2026]);
    expect(deux.stopped.map(dates)).toEqual([mois(1, 11, 25, 2024), mois(1, 11, 25, 2025)]);
  });
  it('par carte, rien ne change : la plus ancienne fixe les dates', () => {
    const ops = ['2025-12-19', ...paies2026].map((d) => op(d, 'CARTE ABONNEMENT DELTA', -9.99));
    expect(detectSeries(base(ops), LECTURE).map(dates)).toEqual([['2025-12-19', ...paies2026.slice(0, 8)]]);
  });
});

describe('[niveau 2] #850 · 2. le libellé qui change', () => {
  it('une seule série de neuf, en cours ; un second bénéficiaire, au même motif et le même jour, a la sienne', () => {
    const un = lire(ordre('M. DUPONT'));
    expect(un.series.map((s) => s.operations.length)).toEqual([9]);
    expect(un.stopped).toEqual([]);
    const deux = lire([...ordre('M. DUPONT'), ...ordre('MME DURAND')]);
    expect(deux.stopped).toEqual([]);
    expect(deux.series.map((s) => [s.counterpart, s.operations.length, s.operations.every((o) => o.label.includes(s.counterpart!.split(' ').at(-1)!))]).sort()).toEqual([
      ['DUPONT', 9, true],
      ['MME DURAND', 9, true],
    ]);
  });
  it('audit : deux ordres vers la même personne, au même motif, de montants différents, gardent chacun leur série', () => {
    const r = lire([...ordre('M. DUPONT'), ...ordre('M. DUPONT').map((o) => ({ ...o, amount: euros(-50) }))]);
    expect(r.series.map((s) => [s.operations.length, s.flow.amount]).sort()).toEqual([[9, euros(-100)], [9, euros(-50)]]);
    expect(r.stopped).toEqual([]);
  });
  it('la lecture : seulement quand MOTIF se répète, reprend le même motif et qu’aucune contrepartie n’est donnée', () => {
    const lu = (label: string, details?: string) => readCounterpart(op('2026-01-01', label, -1, details ? { details } : {}));
    const attendu = { counterpart: 'DUPONT', payment: 'PROVISIONS' };
    expect(lu('VT VERS : 900 VIR PERM 900 MOTIF: PROVISIONS M. DUPONT REF: 900 MOTIF: PROVISIONS')).toEqual(attendu);
    expect(lu('VIR PERM 900 MOTIF: PROVISIONS M. DUPONT REF: 900 MOTIF: PROVISIONS')).toEqual(attendu);
    expect(lu('VIR SEPA', 'VT VERS : 900 MOTIF: PROVISIONS M. DUPONT MOTIF: PROVISIONS')).toEqual(attendu);
    expect(lu('VT VERS : 1 VIR PERM 1 MOTIF: PROVISIONS MOTIF: PROVISIONS')).toEqual({ payment: 'PROVISIONS' });
    expect(lu('VIR POUR: MME DURAND MOTIF: PROVISIONS MAISON MOTIF: PROVISIONS')).toEqual({ counterpart: 'MME DURAND', payment: 'PROVISIONS MAISON' });
    expect(lu('VT VERS : 1 MOTIF: LOYER BLEU MOTIF: GARAGE')).toEqual({ payment: 'LOYER BLEU' });
  });
});

describe('[niveau 2] #850 · 3. le motif qui change', () => {
  it('un seul revenu mensuel de 600 €, de six opérations, en cours', () => {
    const r = lire(loyer());
    expect(r.series.map((s) => [s.operations.length, s.flow.amount, s.flow.kind])).toEqual([[6, euros(600), 'income']]);
    expect(r.series[0]!.gap).toEqual({ interval: 1, unit: 'month' });
    expect(r.stopped).toEqual([]);
  });
  it('LOYER le 5 et GARAGE le 20, au même montant : deux séries', () => {
    const vers = (motif: string, jour: number) => mois(1, 9, jour).map((d) => op(d, `VIR POUR: MME MARTIN MOTIF: ${motif}`, -100));
    const r = lire([...vers('LOYER', 5), ...vers('GARAGE', 20)]);
    expect(r.series.map((s) => [s.operations.length, new Set(s.operations.map((o) => o.label)).size])).toEqual([[9, 1], [9, 1]]);
  });
  it('audit : des virements entre particuliers, de motifs et de montants différents, ne font aucune série', () => {
    const vers = (d: string, motif: string, e: number) => op(`2026-${d}`, `VIR POUR: PAUL MOTIF: ${motif}`, -e);
    const r = lire([vers('04-05', 'RESTO', 40), vers('04-20', 'RESTO', 12), vers('05-06', 'CINEMA', 23), vers('05-22', 'CINEMA', 9), vers('06-04', 'CADEAU', 60), vers('06-24', 'CADEAU', 5)]);
    expect([r.series, r.stopped]).toEqual([[], []]);
  });
  it('audit : un virement ponctuel, du montant qu’une série mensuelle variable portait un an plus tôt, ne la coupe pas', () => {
    const vers = (d: string, motif: string, e: number) => op(d, `VIR POUR: MME MARTIN MOTIF: ${motif}`, -e);
    const courses = [...mois(1, 12, 5, 2025), ...mois(1, 9, 5)].map((d, i) => vers(d, 'COURSES', 40 + i));
    // 42 € : le montant des courses du 5 mars 2025.
    const r = lire([...courses, vers('2026-03-07', 'CINEMA', 42), vers('2026-03-20', 'CINEMA', 15)]);
    expect(r.series.map((s) => [s.operations.length, s.gap.unit])).toEqual([[21, 'month']]);
    expect(r.stopped).toEqual([]);
  });
  it('audit : le loyer augmenté en avril, motif gardé deux mois puis changé : le nouveau loyer est en cours', () => {
    const avant = mois(4, 12, 5, 2025).concat(mois(1, 3, 5)).map((d) => op(d, 'VIR RECU 1S DE: MME MARTIN MOTIF: LOYER APPART RUE BLEUE REF: C1W', 580));
    const r = lire([...avant, ...loyer()]);
    expect(r.series.map((s) => [s.operations.length, s.flow.amount])).toEqual([[6, euros(600)]]);
  });
});

describe('[niveau 2] #850 · 4. les contrats', () => {
  it('une seule série, les neuf opérations du contrat 901, en cours, variable', () => {
    const r = lire(contrats());
    expect(r.series).toHaveLength(1);
    expect(r.stopped).toEqual([]);
    expect(r.series[0]!.operations.map((o) => o.label.slice(-3))).toEqual(Array(9).fill('901'));
    expect(r.series[0]!.flow.variable).toBe(true);
  });
  it('audit : les autres contrats prélevés le jour de la première ou de la dernière opération du contrat 901 : la même série', () => {
    const du901 = () => contrats().filter((o) => o.label.endsWith('901'));
    for (const [d, e] of [['2026-01-05', 600], ['2026-09-07', 5]] as const) {
      const r = lire([...du901(), contrat(d, 902, e), contrat(d, 903, e / 2)]);
      expect([r.series.map((s) => [s.operations.length, s.flow.variable]), r.stopped], d).toEqual([[[9, true]], []]);
    }
  });
  it('audit : deux contrats du même montant, le même jour, font deux séries', () => {
    const r = lire([...mois(1, 9, 5).map((d) => contrat(d, 901, 20)), ...mois(4, 9, 5).map((d) => contrat(d, 902, 20))]);
    expect(r.series.map((s) => [s.operations.length, new Set(s.operations.map((o) => o.label)).size])).toEqual([[9, 1], [6, 1]]);
    expect(r.stopped).toEqual([]);
  });
  it('un mois dans le libellé, qui revient d’une année à l’autre, ne coupe pas une paie mensuelle en paires annuelles', () => {
    const noms = ['JANVIER', 'FEVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOUT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DECEMBRE'];
    const ops = [...mois(1, 12, 25, 2024), ...mois(1, 12, 25, 2025)].map((d, i) => op(d, `VIR RECU DE: EMPLOYEUR MOTIF: PAIE DU MOIS DE ${noms[i % 12]}`, 2000 + i));
    expect(detectSeries(base(ops), LECTURE).map((s) => s.operations.length)).toEqual([24]);
  });
  it('un contrat annuel à la date du contrat mensuel garde sa série', () => {
    const ops = [...mois(1, 12, 5, 2025), ...mois(1, 9, 5)].map((d, i) => contrat(d, 901, 20 + (i % 3)));
    const r = detectSeries(base([...ops, contrat('2025-03-05', 902, 90), contrat('2026-03-05', 902, 95)]), LECTURE);
    expect(r.map((s) => [s.operations.length, s.gap.unit]).sort()).toEqual([[2, 'year'], [21, 'month']]);
  });
});

describe('[niveau 2] #850 · 5 et 6. le même résultat, et la durée', () => {
  it('quels que soient les identifiants et l’ordre dans la base', () => {
    const tout = () => [...salaire(), ...ordre('M. DUPONT'), ...ordre('MME DURAND'), ...loyer(), ...contrats(), fin()];
    const vue = (ops: Operation[]) => {
      const r = readDetectedSeries(base(ops), LECTURE);
      return [r.series, r.stopped].map((x) => x.map((s) => [s.flow.name, s.flow.amount, s.flow.labelPattern, s.operations.map((o) => [o.date, o.amount, o.label])]));
    };
    const attendu = vue(tout());
    expect(attendu[0]).toHaveLength(5);
    let graine = 7;
    const hasard = () => (graine = (graine * 48271) % 2147483647);
    for (let k = 0; k < 40; k++) {
      const ops = tout().map((o) => ({ o: { ...o, id: `x${hasard()}` }, r: hasard() })).sort((a, b) => a.r - b.r).map(({ o }) => o);
      expect(vue(ops)).toEqual(attendu);
    }
  });
  it('audit : le même prélèvement sur deux comptes : l’ordre des séries ne suit pas les identifiants des opérations', () => {
    const ops = ['cc', 'joint'].flatMap((accountId) => mois(1, 9, 5).map((d) => op(d, 'PRLV DE: FOURNISSEUR', -10, { accountId })));
    const comptes = (o: Operation[]) => lire(o).series.map((s) => s.operations[0]!.accountId);
    expect(comptes(ops)).toHaveLength(2);
    expect(comptes(ops.map((o, i) => ({ ...o, id: `op${String(1000 - i).padStart(5, '0')}` })))).toEqual(comptes(ops));
  });
  it('5 000 opérations d’un même créancier, montants, motifs et contrats mêlés : une durée bornée, rapportée à la machine', () => {
    const l = base(
      Array.from({ length: 5000 }, (_, i) => {
        const d = new Date(Date.UTC(2015, 0, 1 + Math.floor(i * 0.85))).toISOString().slice(0, 10);
        return op(d, `PRLV DE: ASSUREUR BETA MOTIF: ${['LOYER', 'GARAGE', 'DIVERS'][i % 3]} CONTRAT${i % 400}`, -(10 + (i % 700)));
      }),
    );
    // L'étalon : ranger et grouper les mêmes libellés, sans rien du cœur. Il ralentit avec la machine, comme le repérage.
    const etalon = () => {
      let total = 0;
      for (let k = 0; k < 20; k++) {
        const groupes = new Map<string, string[]>();
        for (const o of l.operations) {
          const cle = `${o.label.toLowerCase().split(' ').slice(k % 4).join('|')}${o.amount}`;
          groupes.set(cle, [...(groupes.get(cle) ?? []), o.date]);
        }
        total += [...groupes.keys()].sort((x, y) => x.localeCompare(y)).length;
      }
      return total;
    };
    const duree = (f: () => unknown) => {
      const t = performance.now();
      f();
      return performance.now() - t;
    };
    // À chaud, et la médiane de cinq paires d'essais prises l'une après l'autre : une pointe de charge ne fait pas rougir. Elle vaut environ 2, et plus de 6 quand le repérage est quatre fois plus lent.
    const essais = Array.from({ length: 7 }, () => duree(() => detectSeries(l, LECTURE)) / duree(etalon));
    const rapports = essais.slice(2).sort((x, y) => x - y);
    expect(rapports[2]!, rapports.map((x) => x.toFixed(2)).join(' ; ')).toBeLessThan(4);
  }, 60_000);
});
