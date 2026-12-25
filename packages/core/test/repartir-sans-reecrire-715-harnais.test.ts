/**
 * Harnais d'audit de #715, composé parmi les tests du codeur et complété : répartir un revenu déjà encaissé le garde
 * dans sa période, et retirer le versement d'une réserve ne rend rien au budget d'une période close sans le demander, au
 * cœur et par la ligne de commande. L'écran : `apps/web/test/repartir-sans-reecrire-715-ecran-harnais.test.ts`.
 * Données inventées (D84) : les exemples de l'issue.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  avantDeValider,
  budgetPeriodContaining,
  cibleDuBrouillon,
  computeForecast,
  computePlan,
  emptyLedger,
  euros,
  montrerLeBrouillon,
  nouveauBrouillon,
  readAlerts,
  reglerDansLeBrouillon,
  flowRemovalQuestionText,
  removalQuestionText,
  validerLeBrouillon,
  type Ledger,
  type Operation,
  type PlannedFlow,
  type RemovalQuestion,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const tous = (interval: number, anchorDate: string, months?: number[]) => ({ interval, unit: 'month' as const, anchorDate, ...(months ? { months } : {}) });
const prime = (periodicity: PlannedFlow['periodicity'], x: Partial<PlannedFlow> = {}): PlannedFlow => ({ id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), accountId: P, periodicity, dateWindowDays: 5, ...x });
const SEMESTRE = tous(6, '2025-12-15');

function banc(asOf: string, flux: PlannedFlow[]) {
  let l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: tous(1, '2026-01-02'), dateWindowDays: 5 }, ...flux);
  let k = 0;
  const cible = {
    get ledger() {
      return l;
    },
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
    mainAccountId: () => P,
    upsert(key: keyof Ledger, row: { id: string }) {
      if ((row as { deletedAt?: string }).deletedAt) return; // la suite supprimée d'un arrêt (#855) ne se lit nulle part
      l = { ...l, [key]: [...(l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== row.id), row] };
    },
    remove(key: keyof Ledger, id: string) {
      l = { ...l, [key]: (l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== id) };
    },
  };
  const s = new IncomeChargesSection(cible as never);
  const t = new TirelireSection(cible as never);
  return {
    cible,
    s,
    t,
    l: () => l,
    f: (id = 'prime') => l.plannedFlows.find((x) => x.id === id)!,
    versions: () => l.plannedFlows.filter((x) => x.name === 'Prime').sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? '')),
    marges: (...mois: string[]) => margesDe(l, ...mois),
    /** L'occurrence, reprise par une opération sans ventilation. */
    reprise: (plannedDate: string, x: Partial<Operation> = {}) =>
      cible.upsert('operations', { id: `op-${plannedDate}`, accountId: P, origin: 'imported', date: plannedDate, label: 'PRIME', normalizedLabel: 'PRIME', amount: euros(1200), state: 'untreated', plannedFlowId: 'prime', plannedDate, ...x } as Operation),
    solde: (fin: string) => computeForecast(l, budgetPeriodContaining(fin, 1), cible.asOf).tirelires[0]!.end / 100,
    compte: (fin: string) => computeForecast(l, budgetPeriodContaining(fin, 1), cible.asOf).accounts.find((a) => a.id === P)!.end / 100,
  };
}
const margesDe = (l: Ledger, ...mois: string[]) => mois.map((m) => computePlan(l, `${m}-10`).totals.margin / 100);
const ETE = ['2026-06', '2026-07', '2026-08', '2026-12'];

describe('[niveau 1] #715 — répartir un revenu déjà encaissé (points 1 à 8)', () => {
  const lignes: Array<[string, PlannedFlow['periodicity'], string, Array<Partial<Operation> & { plannedDate: string }>, number[], string]> = [
    ['semestriel', SEMESTRE, '2026-06-20', [{ plannedDate: '2026-06-15' }], [4200, 3200, 3200, 3200], '2026-07-01'],
    ['annuel', tous(12, '2025-06-15'), '2026-06-20', [{ plannedDate: '2026-06-15' }], [4200, 3100, 3100, 3100], '2026-07-01'],
    ['deux mois cochés', tous(1, '2026-06-15', [6, 11]), '2026-06-20', [{ plannedDate: '2026-06-15' }], [4200, 3200, 3200, 3200], '2026-07-01'],
    ['celle de la période suivante, reçue en avance', tous(6, '2026-01-01'), '2026-06-30', [{ plannedDate: '2026-07-01', date: '2026-06-29' }], [3000, 4200, 3200, 3200], '2026-08-01'],
    ['masquée', SEMESTRE, '2026-06-20', [{ plannedDate: '2026-06-15', origin: 'manual', amount: 0 }], [4200, 3200, 3200, 3200], '2026-07-01'],
    ['pas encore reprise', SEMESTRE, '2026-06-20', [], [3200, 3200, 3200, 3200], '2026-06-01'],
    ['juin attendue, juillet reçue en avance', tous(1, '2026-06-15', [6, 7]), '2026-06-30', [{ plannedDate: '2026-07-15', date: '2026-06-29' }], [4200, 4200, 3200, 3200], '2026-08-01'],
  ];
  for (const [nom, rythme, asOf, reprises, attendu, debut] of lignes)
    it(nom, () => {
      const b = banc(asOf, [prime(rythme)]);
      for (const r of reprises) b.reprise(r.plannedDate, r);
      const avant = { ops: JSON.stringify(b.l().operations), compte: ['2026-06-30', '2026-07-31', '2026-12-31'].map(b.compte), prime: b.f(), marges: b.marges(...ETE) };
      expect(b.s.repartir(b.f(), true)).toBe('');
      expect(b.marges(...ETE)).toEqual(attendu);
      expect(b.l().tirelires).toMatchObject([{ openingDate: debut }]);
      expect(b.l().needs).toMatchObject([{ activeFrom: debut }]);
      expect(JSON.stringify(b.l().operations)).toBe(avant.ops);
      expect(['2026-06-30', '2026-07-31', '2026-12-31'].map(b.compte)).toEqual(avant.compte);
      expect(b.versions()).toEqual([{ ...avant.prime, action: { tirelireId: b.l().tirelires[0]!.id } }]);
      const lue = b.s.repartition(b.f());
      expect(lue).toMatchObject({ status: 'spread', steps: [{ ...(debut > asOf ? { from: debut } : {}) }] });
      // « Ne plus répartir » dans la même période rend le budget d'avant.
      b.s.repartir(b.f(), false);
      expect([b.l().tirelires, b.l().needs, b.versions(), b.marges(...ETE)]).toEqual([[], [], [avant.prime], avant.marges]);
    });

  it('[niveau 2] la réserve n’attend que ce qui viendra', () => {
    const b = banc('2026-06-20', [prime(SEMESTRE)]);
    b.reprise('2026-06-15');
    b.s.repartir(b.f(), true);
    expect(['2026-07-31', '2026-11-30', '2026-12-31', '2027-06-30'].map(b.solde)).toEqual([-200, -1000, 0, 0]);
    const c = banc('2026-06-20', [prime(tous(1, '2026-06-15', [6, 11]))]);
    c.reprise('2026-06-15');
    c.s.repartir(c.f(), true);
    expect(['2026-11-30', '2027-05-31', '2027-06-30'].map(c.solde)).toEqual([200, -1000, 0]);
  });

  it('[niveau 2] corrigé avant la première part, le versement garde sa période', () => {
    const b = banc('2026-06-20', [prime(tous(1, '2026-06-15', [6, 11]))]);
    b.reprise('2026-06-15');
    b.s.repartir(b.f(), true);
    b.s.changerMontant(b.f(), euros(1800));
    expect(b.l().needs).toMatchObject([{ amount: euros(3600), activeFrom: '2026-07-01' }]);
    expect(b.marges('2026-07')).toEqual([3300]);
  });

  it('avec un montant corrigé à partir de la période suivante, déjà reçue en avance', () => {
    const b = banc('2026-06-30', [prime(tous(6, '2026-01-01'))]);
    b.reprise('2026-07-01', { date: '2026-06-29' });
    const r = b.s.corriger(b.f(), { amount: euros(1800), spread: true }, 'suivante');
    expect(r).toMatchObject({ ok: true });
    expect(b.versions()).toHaveLength(2);
    expect(b.marges('2026-01', ...ETE)).toEqual([4200, 3000, 4800, 3300, 3300]);
  });

  it('recocher garde directe celle qui a été reçue entre-temps', () => {
    const b = banc('2026-01-05', [prime(SEMESTRE)]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-10';
    expect(b.s.repartir(b.f(), false)).toBe('');
    b.reprise('2026-06-15');
    b.cible.asOf = '2026-06-20';
    expect(b.marges('2026-06')).toEqual([4400]);
    const r = b.s.corriger(b.f(), { spread: true });
    const [vieux, neuf] = b.versions();
    expect(r).toEqual({ ok: true, openedId: neuf!.id });
    expect([vieux!.activeTo, vieux!.action, neuf!.activeFrom, neuf!.action]).toEqual(['2026-06-30', undefined, '2026-07-01', { tirelireId: b.l().tirelires[0]!.id }]);
    expect(b.marges('2026-01', ...ETE)).toEqual([3200, 4400, 3200, 3200, 3200]);
    expect(b.l().tirelires).toHaveLength(1);
    expect(b.l().needs).toHaveLength(1);
    expect(b.l().needs[0]).not.toHaveProperty('activeTo');
    // Décocher puis recocher encore : la même réserve, les deux mêmes versions.
    b.s.repartir(b.f(neuf!.id), false);
    b.s.repartir(b.f(neuf!.id), true);
    expect([b.versions().length, b.l().tirelires.length, b.l().needs.length]).toEqual([2, 1, 1]);
    expect(b.marges(...ETE)).toEqual([4400, 3200, 3200, 3200]);
  });

  it('[niveau 2] recocher laisse à la réserve ce qui lui manque, et le suivi le dit comme avant le geste', () => {
    const b = banc('2026-01-05', [prime(SEMESTRE)]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-10';
    b.s.repartir(b.f(), false);
    b.reprise('2026-06-15');
    b.cible.asOf = '2026-06-20';
    const manque = () => [readAlerts(b.l(), { today: '2026-06-20' }, ['deficitCatchUp']), b.solde('2026-06-30')];
    const avant = manque();
    expect(avant).toMatchObject([[{ tirelireName: 'Prime', deficit: euros(1000), date: '2026-07-01' }], -1200]);
    b.s.repartir(b.f(), true);
    expect(manque()).toEqual(avant);
  });

  it('recocher quand celle de la période suivante est déjà reçue : le versement reprend après elle', () => {
    const b = banc('2026-01-05', [prime(tous(6, '2026-01-01'))]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-10';
    // Celle de janvier reste à la réserve : une version directe s'ouvre en juillet, et celle de juillet s'y rattache.
    expect(b.s.repartir(b.f(), false, 'suivante')).toBe('');
    const direct = () => b.versions().at(-1)!;
    b.reprise('2026-07-01', { date: '2026-06-29', plannedFlowId: direct().id });
    b.cible.asOf = '2026-06-30';
    const avant = b.marges('2026-01', '2026-06', '2026-07');
    expect(b.s.repartir(direct(), true)).toBe('');
    expect(b.marges('2026-01', '2026-06', '2026-07')).toEqual(avant);
    expect(b.marges('2026-08', '2026-12', '2027-01')).toEqual([3200, 3200, 3200]);
    expect(b.l().tirelires).toHaveLength(1);
    expect(b.l().needs.map((n) => [n.activeFrom, n.activeTo])).toEqual([[expect.anything(), '2026-06-30'], ['2026-08-01', undefined]]);
  });

  it('[niveau 2] recocher après une occurrence ventilée sur la réserve la reprend telle quelle', () => {
    const b = banc('2026-01-05', [prime(SEMESTRE)]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-20';
    b.reprise('2026-06-15');
    b.cible.upsert('subOperations', { id: 'so', operationId: 'op-2026-06-15', amount: euros(1200), tirelireId: b.l().tirelires[0]!.id } as never);
    const avant = JSON.stringify([b.l().plannedFlows, b.l().needs]);
    b.s.repartir(b.f(), false);
    b.s.repartir(b.f(), true);
    expect(JSON.parse(JSON.stringify([b.l().plannedFlows, b.l().needs]))).toEqual(JSON.parse(avant));
  });

  it('ensuite : retirer le versement, ou arrêter le revenu, le 5 juillet laisse juin tel quel', () => {
    const reparti = () => {
      const b = banc('2026-06-20', [prime(SEMESTRE)]);
      b.reprise('2026-06-15');
      b.s.repartir(b.f(), true);
      b.cible.asOf = '2026-07-05';
      return b;
    };
    const b = reparti();
    expect(b.t.removeNeed(b.l().needs[0]!)).toEqual({ ok: true });
    expect(b.marges('2026-06', '2026-07')).toEqual([4200, 3000]);
    const c = reparti();
    const q = c.s.questionDeRetrait(c.f())!;
    expect(q.reserve).toEqual({ name: 'Prime', removed: true, changesPeriod: true });
    expect(flowRemovalQuestionText(q)).toMatch(/retirera aussi sa réserve/);
    c.s.retirer(c.f(), 'arreter');
    expect([c.marges('2026-06', '2026-07'), c.l().tirelires]).toEqual([[4200, 3000], []]);
  });
});

describe('[niveau 1] #715 — répartir la version ouverte à la période suivante (points 1, 6 et 8)', () => {
  const MOIS = ['2026-06', '2026-07', '2026-08', '2026-11'];
  const COCHES = tous(1, '2025-06-15', [6, 11]);
  const neuve = (b: ReturnType<typeof banc>) => b.versions().at(-1)!;
  /** Le revenu, celle de juin reprise ou non, et sa version de 1 800,00 ouverte le 1er juillet. */
  const version = (reprise: boolean, rythme = COCHES) => {
    const b = banc('2026-06-20', [prime(rythme)]);
    if (reprise) b.reprise('2026-06-15');
    return b;
  };
  const debuts = (b: { l(): Ledger }) => [b.l().tirelires.map((t) => t.openingDate), b.l().needs.map((n) => n.activeFrom)];
  const JUILLET = [['2026-07-01'], ['2026-07-01']];

  for (const [nom, reprise, rythme, attendu] of [
    ['celle de juin reprise, deux mois cochés', true, COCHES, [4200, 3300, 3300, 3300]],
    ['celle de juin attendue, deux mois cochés', false, COCHES, [4200, 3300, 3300, 3300]],
    ['celle de juin reprise, semestriel', true, SEMESTRE, [4200, 3300, 3300, 3300]],
  ] as const)
    it(`${nom} : dans la même correction, ensuite, ou de nouveau, le même budget`, () => {
      const un = version(reprise, rythme);
      expect(un.s.corriger(un.f(), { amount: euros(1800), spread: true }, 'suivante')).toMatchObject({ ok: true });
      const deux = version(reprise, rythme);
      expect(deux.s.corriger(deux.f(), { amount: euros(1800) }, 'suivante')).toMatchObject({ ok: true });
      const avant = deux.marges(...MOIS);
      expect(deux.s.repartir(neuve(deux), true)).toBe('');
      for (const b of [un, deux]) {
        expect(b.marges(...MOIS)).toEqual(attendu);
        expect(debuts(b)).toEqual(JUILLET);
        expect(b.s.repartition(neuve(b))).toMatchObject({ steps: [{ from: '2026-07-01' }] });
        // « Ne plus répartir » rend le budget d'avant ; répartir de nouveau, le même.
        b.s.repartir(neuve(b), false);
        expect([b.l().tirelires, b.marges(...MOIS)]).toEqual([[], avant]);
        b.s.repartir(neuve(b), true);
        expect([b.marges(...MOIS), debuts(b), b.versions().length]).toEqual([attendu, JUILLET, 2]);
      }
    });

  it('[niveau 2] celle de juillet reçue en avance : la version commence en août', () => {
    const b = banc('2026-06-30', [prime(tous(1, '2025-07-15', [7, 11]))]);
    b.reprise('2026-07-15', { date: '2026-06-29' });
    b.s.corriger(b.f(), { amount: euros(1800) }, 'suivante');
    b.s.repartir(neuve(b), true);
    expect([b.marges('2026-06', '2026-07', '2026-08'), debuts(b)]).toEqual([[3000, 4800, 3300], [['2026-08-01'], ['2026-08-01']]]);
  });

  it('recocher la version quand la réserve n’a servi aucune période close : juin ne change pas', () => {
    const b = version(false);
    b.cible.asOf = '2026-06-10';
    b.s.repartir(b.f(), true);
    b.s.repartir(b.f(), false);
    b.reprise('2026-06-15');
    b.cible.asOf = '2026-06-20';
    b.s.corriger(b.f(), { amount: euros(1800) }, 'suivante');
    for (let i = 0; i < 2; i++) {
      b.s.repartir(neuve(b), true);
      expect([b.marges(...MOIS), debuts(b)]).toEqual([[4200, 3300, 3300, 3300], JUILLET]);
      b.s.repartir(neuve(b), false);
    }
  });

  it('[niveau 2] une réserve qui a servi reprend avec la version, au montant de celle-ci', () => {
    const b = banc('2026-01-05', [prime(SEMESTRE)]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-20';
    b.s.corriger(b.f(), { amount: euros(1800), spread: false }, 'suivante');
    expect(b.marges('2026-05', '2026-06')).toEqual([3200, 3200]);
    b.s.repartir(neuve(b), true);
    expect(b.marges('2026-05', ...MOIS)).toEqual([3200, 3200, 3300, 3300, 3300]);
    expect([b.l().tirelires.length, b.versions().length]).toEqual([1, 2]);
  });
});

describe('[niveau 1] #715 — retirer le versement d’une réserve (points 9 à 15)', () => {
  /** L'exemple du constat : 1 200,00 répartie le 5 janvier, 1 500,00 depuis le 10 juin ; le nouveau versement commence le 1er juillet. */
  const constat = (asOf: string, date = '2026-03-15') => {
    const b = banc('2026-01-05', [prime(tous(12, date))]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-10';
    b.s.changerMontant(b.f(), euros(1500), 'aussi-le-passe');
    b.cible.asOf = asOf;
    return { ...b, nouveau: () => b.l().needs.find((n) => n.activeFrom === '2026-07-01')! };
  };
  const MOIS = ['2026-03', '2026-06', '2026-07', '2026-08', '2027-03'];

  it('la question se pose, et rien ne s’écrit', () => {
    const b = constat('2026-07-05');
    expect(b.marges(...MOIS)).toEqual([3100, 3100, 3125, 3125, 3125]);
    const avant = JSON.stringify(b.l());
    const r = b.t.removeNeed(b.nouveau()) as { ok: false; question: RemovalQuestion };
    expect(r).toMatchObject({ ok: false, question: { end: '2026-07-31', sansPasse: true, returned: { names: ['Prime'], count: 1, total: euros(1500) }, incomes: { names: ['Prime'], next: '2026-08-01' } } });
    const texte = removalQuestionText(r.question).replace(/[\u00a0\u202f]/g, ' ');
    expect(texte).toMatch(/« Prime » dans des périodes passées est allé à sa réserve\..*« Prime » au budget, entier, à partir du 1er août 2026\..*rendrait 1 occurrence au budget de ces périodes, pour un montant prévu de 1 500,00.*solde de la tirelire/);
    expect(texte).not.toMatch(/compte déjà/);
    expect(JSON.stringify(b.l())).toBe(avant);
  });

  it('arrêter le 5 juillet, ou le 20 juin avant qu’il commence ; supprimer', () => {
    const b = constat('2026-07-05');
    expect(b.t.removeNeed(b.nouveau(), 'arreter')).toMatchObject({ ok: true, cut: [{ closedId: 'prime' }] });
    expect([b.marges(...MOIS), b.solde('2026-07-31')]).toEqual([[3100, 3100, 3125, 3000, 4500], 775]);
    const c = constat('2026-06-20');
    c.t.removeNeed(c.nouveau(), 'arreter');
    expect([c.marges(...MOIS), c.solde('2026-06-30'), c.nouveau()]).toEqual([[3100, 3100, 3000, 3000, 4500], 900, undefined]);
    for (const asOf of ['2026-07-05', '2026-06-20']) {
      const x = constat(asOf);
      expect(x.t.removeNeed(x.nouveau(), 'supprimer')).toEqual({ ok: true });
      expect([x.marges(...MOIS), x.versions().length]).toEqual([[4600, 3100, 3000, 3000, 4500], 1]);
    }
  });

  it('une réserve montée à la main', () => {
    const b = main('2026-07-05');
    expect(b.t.removeNeed(b.l().needs[0]!)).toMatchObject({ ok: false, question: { last: true, returned: { count: 1, total: euros(1200) } } });
    b.t.removeNeed(b.l().needs[0]!, 'arreter');
    expect([b.marges('2026-03', '2026-07', '2026-08'), b.l().tirelires.length]).toEqual([[3000, 3100, 3000], 1]);
    // Le 20 juin, rien n'est versé : le versement se retire, la tirelire reste, chaque revenu revient au budget.
    const c = main('2026-06-20', [prime(tous(12, '2026-09-20'), { id: 'bonus', name: 'Bonus', action: { tirelireId: 'res' } })]);
    c.t.removeNeed(c.l().needs[0]!, 'arreter');
    expect([c.marges('2026-03', '2026-06', '2026-07', '2026-09', '2027-03'), c.l().needs, c.l().tirelires.length]).toEqual([[3000, 3000, 3000, 4200, 4200], [], 1]);
    expect(c.f('bonus').action).toBeUndefined();
  });

  it('la question nomme chaque revenu, et dit que supprimer emporte la tirelire', () => {
    const b = main('2026-07-05', [prime(tous(12, '2026-05-20'), { id: 'bonus', name: 'Bonus', amount: euros(600), action: { tirelireId: 'res' } })]);
    const q = b.t.removalQuestionFor(b.l().needs[0]!)!;
    expect(q.returned).toEqual({ names: ['Prime', 'Bonus'], count: 2, total: euros(1800) });
    expect(removalQuestionText(q).replace(/[\u00a0\u202f]/g, ' ')).toMatch(/des revenus « Prime » et « Bonus » dans des périodes passées est allé à sa réserve\..*rendrait 2 occurrences au budget de ces périodes, pour un montant prévu de 1 800,00.*« Supprimer » emporte la tirelire/);
  });

  it('[niveau 2] un revenu saisonnier s’arrête à la même date', () => {
    const b = banc('2026-01-05', []);
    expect(b.s.ajouter('income', { name: 'Location', amount: undefined, accountId: P, seasonal: true, annualTotal: euros(9600), months: [3, 4] } as never)).toMatchObject({ ok: true });
    const saison = () => b.l().plannedFlows.find((f) => f.name === 'Location')!;
    // Le versement d'avant est clos fin juin ; un autre lui succède.
    const [n] = b.l().needs;
    b.cible.upsert('needs', { ...n!, activeTo: '2026-06-30' } as never);
    b.cible.upsert('needs', { ...n!, id: 'neuf', activeFrom: '2026-07-01' } as never);
    b.cible.asOf = '2026-07-05';
    const neuf = () => b.l().needs.find((x) => x.id === 'neuf')!;
    expect(b.t.removeNeed(neuf())).toMatchObject({ ok: false, question: { sansPasse: true, end: '2026-07-31', returned: { names: ['Location'], count: 2 } } });
    const avant = b.marges('2026-03', '2026-06', '2026-07');
    b.t.removeNeed(neuf(), 'arreter');
    expect(saison().activeTo).toBe('2026-07-31');
    expect(b.marges('2026-03', '2026-06', '2026-07', '2026-08')).toEqual([...avant, 3000]);
  });

  it('[niveau 2] un versement qui finit de lui-même ne s’arrête pas', () => {
    const b = main('2026-07-05', [], { activeTo: '2026-07-31' });
    const r = b.t.removeNeed(b.l().needs[0]!, 'arreter') as { question: RemovalQuestion };
    expect(r).toMatchObject({ ok: false, question: { stops: '2026-07-31', sansPasse: true } });
    expect(r.question).not.toHaveProperty('end');
    expect(removalQuestionText(r.question)).toMatch(/Ce versement s’arrête le 31 juillet 2026/);
  });

  it('un versement qui a un passé dit aussi le nombre et le montant', () => {
    const b = banc('2026-01-05', [prime(tous(12, '2026-03-15'))]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-10';
    const q = b.t.removalQuestionFor(b.l().needs[0]!)!;
    expect(q).toMatchObject({ returned: { names: ['Prime'], count: 1, total: euros(1200) } });
    expect(q).not.toHaveProperty('sansPasse');
    expect(removalQuestionText(q)).toMatch(/^Ce besoin compte déjà dans des périodes passées\. Ce qui est arrivé du revenu « Prime »/);
  });

  it('[niveau 2] sans question : rien n’est revenu d’une période close, ou un autre versement continue', () => {
    const b = constat('2026-07-05', '2026-09-15');
    expect(b.t.removeNeed(b.nouveau())).toEqual({ ok: true });
    expect(b.marges('2026-03')).toEqual([3100]);
    const c = constat('2026-07-05');
    c.cible.upsert('needs', { ...c.nouveau(), id: 'autre' });
    expect(c.t.removalQuestionFor(c.l().needs.find((n) => n.id !== 'autre' && n.activeFrom === '2026-07-01')!)).toBeUndefined();
  });
});

function main(asOf: string, flux: PlannedFlow[] = [], besoin: object = {}) {
  const b = banc(asOf, [prime(tous(12, '2026-03-15'), { action: { tirelireId: 'res' } }), ...flux]);
  b.cible.upsert('tirelires', { id: 'res', name: 'Réserve', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] } as never);
  b.cible.upsert('needs', { id: 'v', tirelireId: 'res', kind: 'payout', amount: euros(1200), periodicity: tous(12, '2026-03-15'), priority: 0, activeFrom: '2026-07-01', ...besoin } as never);
  return b;
}

describe('[niveau 1] #715 — l’assistant et la ligne de commande (points 15 à 17)', () => {
  async function enregistre(l: Ledger) {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
    store.setSetting('periodStartDay', 1);
    return store;
  }
  async function brouillonDe(l: Ledger, asOf: string) {
    const store = await enregistre(l);
    const projet = store.load();
    const b = nouveauBrouillon(projet);
    let k = 0;
    const cible = cibleDuBrouillon(projet, b, asOf, () => `n${++k}`);
    const montre = () => montrerLeBrouillon(projet, b);
    return { b, cible, montre, s: new IncomeChargesSection(cible), t: new TirelireSection(cible), valider: () => (avantDeValider(projet, b, asOf), validerLeBrouillon(store, projet, b), store.load()) };
  }

  it('le brouillon répartit et recoche de même', async () => {
    const b = banc('2026-06-20', [prime(SEMESTRE)]);
    b.reprise('2026-06-15');
    const x = await brouillonDe(b.l(), '2026-06-20');
    x.s.repartir(x.montre().plannedFlows.find((f) => f.id === 'prime')!, true);
    expect(margesDe(x.valider(), ...ETE)).toEqual([4200, 3200, 3200, 3200]);

    // Avec une version ouverte à la période suivante, la réserve ne commence pas avant elle.
    const v = await brouillonDe(b.l(), '2026-06-20');
    expect(v.s.corriger(v.montre().plannedFlows.find((f) => f.id === 'prime')!, { amount: euros(1800), spread: true }, 'suivante')).toMatchObject({ ok: true });
    expect(margesDe(v.valider(), ...ETE)).toEqual([4200, 3300, 3300, 3300]);

    const c = banc('2026-01-05', [prime(SEMESTRE)]);
    c.s.repartir(c.f(), true);
    c.cible.asOf = '2026-06-10';
    c.s.repartir(c.f(), false);
    c.reprise('2026-06-15');
    const y = await brouillonDe(c.l(), '2026-06-20');
    y.s.repartir(y.montre().plannedFlows.find((f) => f.id === 'prime')!, true);
    const apres = y.valider();
    expect(margesDe(apres, ...ETE)).toEqual([4400, 3200, 3200, 3200]);
    expect(apres.operations).toMatchObject([{ plannedFlowId: 'prime', plannedDate: '2026-06-15' }]);
  });

  it('le brouillon répartit de même la version ouverte à la période suivante, et sa validation n’y change rien, même après un autre jour de début', async () => {
    const [MOIS, COCHES] = [['2026-06', '2026-07', '2026-08', '2026-11'], tous(1, '2025-06-15', [6, 11])];
    const reprise = () => {
      const b = banc('2026-06-20', [prime(COCHES)]);
      b.reprise('2026-06-15');
      return b;
    };
    const x = await brouillonDe(reprise().l(), '2026-06-20');
    x.s.corriger(x.montre().plannedFlows.find((f) => f.id === 'prime')!, { amount: euros(1800) }, 'suivante');
    x.s.repartir(x.montre().plannedFlows.find((f) => f.name === 'Prime' && f.id !== 'prime')!, true);
    expect(margesDe(x.montre(), ...MOIS)).toEqual([4200, 3300, 3300, 3300]);
    const apres = x.valider();
    expect(margesDe(apres, ...MOIS)).toEqual([4200, 3300, 3300, 3300]);
    expect(apres.tirelires.map((t) => t.openingDate)).toEqual(['2026-07-01']);

    // La version déjà au projet, répartie dans le brouillon ; puis des périodes du 15 au 14 : la période en cours porte celle du 15 juin.
    const p = reprise();
    p.s.corriger(p.f(), { amount: euros(1800) }, 'suivante');
    const y = await brouillonDe(p.l(), '2026-06-20');
    y.s.repartir(y.montre().plannedFlows.find((f) => f.name === 'Prime' && f.id !== 'prime')!, true);
    reglerDansLeBrouillon(y.b, 'periodStartDay', 15);
    expect(y.montre().settings.periodStartDay).toBe(15);
    const quinze = y.valider();
    expect(quinze.tirelires.map((t) => t.openingDate)).toEqual(['2026-07-15']);
    expect(quinze.needs.map((n) => n.activeFrom)).toEqual(['2026-07-15']);
  });

  it('le brouillon pose la question d’un retrait, sauf pour un revenu qu’il n’a pas encore enregistré', async () => {
    const m = main('2026-07-05');
    const x = await brouillonDe(m.l(), '2026-07-05');
    expect(x.t.removeNeed(x.montre().needs[0]!)).toMatchObject({ ok: false, question: { returned: { count: 1 } } });
    x.t.removeNeed(x.montre().needs[0]!, 'arreter');
    expect(margesDe(x.valider(), '2026-03', '2026-07', '2026-08')).toEqual([3000, 3100, 3000]);
    const n = main('2026-07-05');
    const primeNeuve = n.f();
    n.cible.remove('plannedFlows', 'prime');
    const y = await brouillonDe(n.l(), '2026-07-05');
    y.cible.upsert('plannedFlows', primeNeuve);
    expect(y.t.removeNeed(y.montre().needs[0]!)).toEqual({ ok: true });
  });

  it('corriger-flux et supprimer-ligne', async () => {
    const jouerSur = async (l: Ledger, date: string) => {
      const fichier = join(mkdtempSync(join(tmpdir(), 'tirelire-715-')), 'essai.sqlite');
      writeFileSync(fichier, (await enregistre(l)).export());
      return {
        octets: () => readFileSync(fichier).toString('base64'),
        jouer: async (nom: string, ...args: string[]) => {
          const sortie: string[] = [];
          const erreurs: string[] = [];
          const code = await executer([nom, fichier, '--date', date, ...args], { sortie: (x: string) => sortie.push(x), erreur: (x: string) => erreurs.push(x) } as never);
          return { code, erreurs: erreurs.join('\n').replace(/[\u00a0\u202f]/g, ' '), json: () => JSON.parse(sortie.join('\n')) };
        },
      };
    };
    const b = banc('2026-06-20', [prime(SEMESTRE)]);
    b.reprise('2026-06-15');
    const x = await jouerSur(b.l(), '2026-06-20');
    expect((await x.jouer('corriger-flux', '--flux', 'Prime', '--repartir', 'oui')).json()).toMatchObject({ flowId: 'prime', spread: { status: 'spread', steps: [{ from: '2026-07-01', perPeriod: euros(200) }] } });

    const c = banc('2026-01-05', [prime(SEMESTRE)]);
    c.s.repartir(c.f(), true);
    c.cible.asOf = '2026-06-10';
    c.s.repartir(c.f(), false);
    c.reprise('2026-06-15');
    const z = await jouerSur(c.l(), '2026-06-20');
    expect((await z.jouer('corriger-flux', '--flux', 'prime', '--repartir', 'oui')).json()).toMatchObject({ flowId: 'prime', openedFlowId: expect.stringMatching(/^flow_/), spread: { status: 'spread' } });

    const y = await jouerSur(main('2026-07-05').l(), '2026-07-05');
    const avant = y.octets();
    const refus = await y.jouer('supprimer-ligne', '--besoin', 'v');
    expect(refus.code).toBe(1);
    expect(refus.erreurs).toMatch(/revenu « Prime ».*1 occurrence.*1 200,00.*--retrait arreter.*31 juillet 2026.*--retrait supprimer/);
    expect(y.octets()).toBe(avant);
    expect((await y.jouer('supprimer-ligne', '--besoin', 'v', '--retrait', 'arreter')).json().cutIncomes).toHaveLength(1);
  });
});
