/**
 * #676, point 9 : un revenu réparti dont la nouvelle version n'a plus qu'une occurrence avant sa fin de validité reste
 * réparti, sur la même réserve. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { IncomeChargesSection, budgetPeriodContaining, computePlan, emptyLedger, euros, flowAdvancedFields, type FlowAdvancedFields, type FlowChange, type Ledger, type PastAnswer, type PlannedFlow } from '../src/index.js';

const P = 'acc';
const annuel = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });

function banc(prime: Partial<PlannedFlow> = {}) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push(
    { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 },
    { id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), accountId: P, periodicity: annuel('2026-03-25'), dateWindowDays: 3, activeTo: '2027-04-30', ...prime },
  );
  let k = 0;
  const cible = {
    ledger: l,
    asOf: '2026-06-10',
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
    mainAccountId: () => P,
    upsert(key: keyof Ledger, row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: keyof Ledger, id: string) {
      const t = l[key] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
  };
  const s = new IncomeChargesSection(cible as never);
  const versions = () => l.plannedFlows.filter((f) => f.name === 'Prime').sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
  const ouvrir = (c: FlowChange) => {
    expect(s.corriger(versions()[0]!, c, 'suivante')).toMatchObject({ ok: true });
    return versions().at(-1)!;
  };
  const panneau = (v: Partial<FlowAdvancedFields>, r?: PastAnswer) => {
    const f = versions()[0]!;
    const ligne = s.ligneDuPanneau(f, 'income', { ...flowAdvancedFields(f), ...v });
    if (!ligne.ok) throw new Error(ligne.message);
    return s.enregistrerLigne(f, ligne.row, r);
  };
  return { l, cible, s, versions, ouvrir, panneau };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `${mois}-10`).totals.margin / 100;
/** Le Plan de janvier à juin, sans ses avertissements : « ne porte plus sa part déclarée » lit la prime à venir, que la correction change. */
const passe = (l: Ledger) =>
  ['01', '02', '03', '04', '05', '06'].map((m) => {
    const { warnings: _avertissements, ...p } = computePlan(l, `2026-${m}-10`);
    return p;
  });

/** Les deux chemins qui ouvrent une telle version : une prime répartie en avril, puis corrigée ; la case dans la correction même. */
const CHEMINS = {
  'répartie avant': () => {
    const b = banc();
    b.cible.asOf = '2026-04-10';
    expect(b.s.repartir(b.versions()[0]!, true)).toBe('');
    b.cible.asOf = '2026-06-10';
    const avant = passe(b.l);
    b.ouvrir({ amount: euros(2400) });
    return { ...b, avant };
  },
  'répartie par la correction': () => {
    const b = banc();
    const avant = passe(b.l);
    b.ouvrir({ amount: euros(2400), spread: true });
    return { ...b, avant };
  },
};

describe.each(Object.entries(CHEMINS))('[niveau 4] #676 — une version à une seule occurrence, %s (point 9)', (_nom, chemin) => {
  const neuve = (b: ReturnType<typeof banc>) => b.versions().at(-1)!;
  const juste = (b: ReturnType<typeof chemin>, juillet: number) => {
    expect(passe(b.l)).toEqual(b.avant);
    expect(['2026-07', '2027-04', '2027-05'].map((m) => marge(b.l, m))).toEqual([juillet, juillet, 3000]);
  };

  it('elle se lit répartie, et le versement suit sa correction', () => {
    const b = chemin();
    expect(b.s.repartition(neuve(b))).toMatchObject({ status: 'spread', tirelire: { id: b.l.tirelires[0]!.id } });
    juste(b, 3200);
    expect(b.s.corriger(neuve(b), { amount: euros(3600) })).toEqual({ ok: true });
    juste(b, 3300);
    expect(b.l.tirelires).toHaveLength(1);
  });

  it('la retirer, ou ne plus la répartir, arrête le versement', () => {
    const retire = chemin();
    retire.s.retirer(neuve(retire));
    expect(['2026-07', '2027-03', '2027-04'].map((m) => marge(retire.l, m))).toEqual([3000, 3000, 3000]);
    expect(passe(retire.l)).toEqual(retire.avant);
    const decoche = chemin();
    expect(decoche.s.repartir(neuve(decoche), false)).toBe('');
    expect(decoche.s.repartition(neuve(decoche))?.status).not.toBe('spread');
    expect(['2026-07', '2027-03', '2027-04'].map((m) => marge(decoche.l, m))).toEqual([3000, 5400, 3000]);
  });
});

describe('[niveau 4] #676 — autour d’une version à une seule occurrence (point 9)', () => {
  it('décochée puis recochée dans la même période, elle reprend sa réserve', () => {
    const b = CHEMINS['répartie avant']();
    expect(b.s.repartir(b.versions()[1]!, false)).toBe('');
    expect(b.s.repartir(b.versions()[1]!, true)).toBe('');
    expect(b.l.tirelires).toHaveLength(1);
    expect(['2026-06', '2026-07', '2027-05'].map((m) => marge(b.l, m))).toEqual([marge(CHEMINS['répartie avant']().l, '2026-06'), 3200, 3000]);
  });

  it('une date avancée au dernier passage, ou un début saisi au panneau, garde la réserve ; plus rien à venir, ou décochée, le versement se clôt', () => {
    const reparti = (le = '2026-04-10', prime: Partial<PlannedFlow> = {}) => {
      const b = banc(prime);
      b.cible.asOf = le;
      expect(b.s.repartir(b.versions()[0]!, true)).toBe('');
      b.cible.asOf = '2026-06-10';
      return b;
    };
    const date = reparti();
    expect(date.s.repartition(date.ouvrir({ anchorDate: '2027-03-20', amount: euros(2400) }))?.status).toBe('spread');
    expect(marge(date.l, '2026-07')).toBe(3200);
    const debut = reparti();
    expect(debut.panneau({ activeFrom: '2026-07-01', activeTo: '2027-03-31', months: [3, 4] }, 'suivante').ok).toBe(true);
    expect(debut.s.repartition(debut.versions()[1]!)?.status).toBe('spread');
    const vide = reparti('2026-04-10', { activeTo: '2027-01-31', periodicity: annuel('2025-06-25') });
    expect(vide.s.repartition(vide.ouvrir({ amount: euros(2400) }))).toBeUndefined();
    expect(marge(vide.l, '2026-07')).toBe(3000);
    const fin = reparti('2026-01-05');
    expect(fin.s.corriger(fin.versions()[0]!, { spread: false }, 'suivante').ok).toBe(true);
    // L'ancienne version, close, se lit encore répartie tant que son versement court ; la nouvelle, non.
    expect(fin.versions().map((v) => fin.s.repartition(v)?.status)).toEqual(['spread', 'offered']);
    expect(['2026-07', '2027-03'].map((m) => marge(fin.l, m))).toEqual([3000, 4200]);
  });

  it('une prime qui n’arrive qu’une fois, jamais répartie, ne se répartit toujours pas', () => {
    const b = banc({ activeTo: '2026-12-31' });
    expect(b.s.repartition(b.versions()[0]!)).toBeUndefined();
    expect(b.s.repartir(b.versions()[0]!, true)).not.toBe('');
  });
});
