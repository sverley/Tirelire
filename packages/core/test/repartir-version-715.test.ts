/**
 * Tests du codeur de #715, tour 2 : répartir la version d'un revenu qui s'ouvre à la période suivante (#676), quand celle
 * d'avant compte directement jusque-là. Données inventées (D84).
 */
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
  reglerDansLeBrouillon,
  validerLeBrouillon,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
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
const MOIS = ['2026-06', '2026-07', '2026-08', '2026-11'];
const COCHES = tous(1, '2025-06-15', [6, 11]);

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


describe('[niveau 4] #715 — répartir la version ouverte à la période suivante (points 1, 6 et 8)', () => {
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

  it('celle de juillet reçue en avance : la version commence en août', () => {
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

  it('une réserve qui a servi reprend avec la version, au montant de celle-ci', () => {
    const b = banc('2026-01-05', [prime(SEMESTRE)]);
    b.s.repartir(b.f(), true);
    b.cible.asOf = '2026-06-20';
    b.s.corriger(b.f(), { amount: euros(1800), spread: false }, 'suivante');
    expect(b.marges('2026-05', '2026-06')).toEqual([3200, 3200]);
    b.s.repartir(neuve(b), true);
    expect(b.marges('2026-05', ...MOIS)).toEqual([3200, 3200, 3300, 3300, 3300]);
    expect([b.l().tirelires.length, b.versions().length]).toEqual([1, 2]);
  });

  it('le brouillon fait de même, et sa validation n’y change rien, même après un autre jour de début', async () => {
    const x = await brouillonDe(version(true).l(), '2026-06-20');
    x.s.corriger(x.montre().plannedFlows.find((f) => f.id === 'prime')!, { amount: euros(1800) }, 'suivante');
    x.s.repartir(x.montre().plannedFlows.find((f) => f.name === 'Prime' && f.id !== 'prime')!, true);
    expect(margesDe(x.montre(), ...MOIS)).toEqual([4200, 3300, 3300, 3300]);
    const apres = x.valider();
    expect(margesDe(apres, ...MOIS)).toEqual([4200, 3300, 3300, 3300]);
    expect(apres.tirelires.map((t) => t.openingDate)).toEqual(['2026-07-01']);

    // La version déjà au projet, répartie dans le brouillon ; puis des périodes du 15 au 14 : la période en cours porte celle du 15 juin.
    const p = version(true);
    p.s.corriger(p.f(), { amount: euros(1800) }, 'suivante');
    const y = await brouillonDe(p.l(), '2026-06-20');
    y.s.repartir(y.montre().plannedFlows.find((f) => f.name === 'Prime' && f.id !== 'prime')!, true);
    reglerDansLeBrouillon(y.b, 'periodStartDay', 15);
    expect(y.montre().settings.periodStartDay).toBe(15);
    const quinze = y.valider();
    expect(quinze.tirelires.map((t) => t.openingDate)).toEqual(['2026-07-15']);
    expect(quinze.needs.map((n) => n.activeFrom)).toEqual(['2026-07-15']);
  });
});
