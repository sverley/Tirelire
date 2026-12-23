/**
 * Tests du codeur de #587, tour 2 : recocher dans la même période reprend la réserve d'avant (point 18).
 * Données inventées (D84) : l'exemple de référence de l'issue.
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
  addMonths,
  budgetPeriodContaining,
  computePlan,
  emptyLedger,
  euros,
  type ISODate,
  type IncomeChargeEntry,
  type Ledger,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_5 = '2026-01-05';

function banc(asOf: ISODate = LE_5, startDay = 1) {
  const l = emptyLedger({ periodStartDay: startDay });
  l.accounts.push(
    { id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  );
  l.plannedFlows.push({ id: 'paie', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'c', periodicity: { interval: 1, unit: 'month', anchorDate: '2025-12-02' }, dateWindowDays: 5 });
  let n = 0;
  const cible = {
    ledger: l,
    asOf,
    upsert: (k: keyof Ledger, row: { id: string }) => {
      const t = l[k] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove: (k: keyof Ledger, id: string) => {
      const t = l[k] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
    newId: () => `n${++n}`,
    mainAccountId: () => 'c',
    periodStart: () => budgetPeriodContaining(cible.asOf, startDay).start,
  };
  const s = new IncomeChargesSection(cible as never);
  const tirelires = new TirelireSection(cible as never);
  const prime = () => l.plannedFlows.find((f) => f.name.startsWith('Prime'))!;
  const versements = () => l.needs.filter((x) => x.kind === 'payout').sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
  const marges = (n = 12, de: ISODate = asOf) => Array.from({ length: n }, (_, i) => computePlan(l, addMonths(de, i)).totals.margin / 100);
  return { l, cible, s, tirelires, prime, versements, marges, lire: () => s.repartition(prime()) };
}
const PRIME: IncomeChargeEntry = { name: 'Prime', amount: euros(2400), interval: 1, unit: 'year', date: '2026-06-15', accountId: 'c', spread: true };
const reparti = (asOf?: ISODate, saisie: Partial<IncomeChargeEntry> = {}, startDay?: number) => {
  const b = banc(asOf, startDay);
  expect(b.s.ajouter('income', { ...PRIME, ...saisie })).toEqual({ ok: true, shortcut: false });
  return b;
};
/** Répartie en janvier, lue le 10 mars : deux périodes finies versées. */
const enMars = () => {
  const b = reparti();
  b.cible.asOf = '2026-03-10';
  return b;
};
const recocher = (b: ReturnType<typeof banc>) => expect(b.s.repartir(b.prime(), true)).toBe('');

describe('[niveau 4] #587, point 18 — recocher reprend la réserve d’avant', () => {
  it('décocher puis recocher dans la même période : comme si rien n’avait été fait', () => {
    const b = enMars();
    b.s.changerCompteDAttente(b.prime(), 'livret');
    const avant = structuredClone(b.l);
    for (let i = 0; i < 2; i++) {
      b.s.repartir(b.prime(), false);
      expect(b.lire()).toMatchObject({ status: 'offered', perPeriod: euros(200) });
      recocher(b);
      expect(b.l).toEqual(avant);
    }
    expect(b.marges(12, '2026-03-10')).toEqual(Array(12).fill(3200));
  });

  it('de « 1 an » à « 6 mois » par l’unité d’abord : une part en mars, le nouveau versement en avril', () => {
    const b = enMars();
    b.s.changerRythme(b.prime(), 'unit', 'month');
    b.s.changerRythme(b.prime(), 'interval', 6);
    recocher(b);
    expect(b.l.tirelires).toHaveLength(1);
    expect(b.versements()).toMatchObject([
      { amount: euros(2400), periodicity: { interval: 12 }, activeTo: '2026-03-31' },
      { amount: euros(2400), periodicity: { interval: 6 }, activeFrom: '2026-04-01' },
    ]);
    expect(b.versements()[1]!.activeTo).toBeUndefined();
    expect(b.marges(3, '2026-03-10')).toEqual([3200, 3400, 3400]);
  });

  it('montant ou date changés entre-temps ; une révision de la période se retrouve', () => {
    const b = enMars();
    b.s.repartir(b.prime(), false);
    b.s.changerMontant(b.prime(), euros(3600));
    recocher(b);
    expect(b.versements()).toMatchObject([{ amount: euros(2400), activeTo: '2026-03-31' }, { amount: euros(3600), activeFrom: '2026-04-01' }]);
    b.s.repartir(b.prime(), false);
    recocher(b);
    expect(b.versements()).toMatchObject([{ amount: euros(2400), activeTo: '2026-03-31' }, { amount: euros(3600), activeFrom: '2026-04-01' }]);
    // La seule date, d'un montant sans reste d'arrondi : sur place, aucune part ne change.
    const d = enMars();
    d.s.repartir(d.prime(), false);
    d.s.changerDate(d.prime(), '2026-07-15');
    recocher(d);
    expect(d.versements()).toMatchObject([{ amount: euros(2400), activeFrom: '2026-01-01', periodicity: { anchorDate: '2026-07-15' } }]);
    expect(d.versements()[0]!.activeTo).toBeUndefined();
  });

  it('sans période finie versée, la réserve gardée pour son « Déjà de côté » se corrige sur place, début compris', () => {
    const b = reparti('2026-01-20');
    b.tirelires.editOpeningBalance(b.l.tirelires[0]!, euros(50));
    b.s.repartir(b.prime(), false);
    b.s.changerDate(b.prime(), '2027-06-15');
    recocher(b);
    expect(b.l.tirelires).toHaveLength(1);
    expect(b.versements()).toMatchObject([{ activeFrom: '2026-07-01', periodicity: { anchorDate: '2027-06-15' } }]);
  });

  it('un revenu supprimé puis ressaisi au même nom, réparti, reprend la réserve', () => {
    const b = enMars();
    b.s.retirer(b.prime());
    expect(b.s.ajouter('income', PRIME).ok).toBe(true);
    expect(b.l.tirelires).toHaveLength(1);
    expect(b.marges(12, '2026-03-10')).toEqual(Array(12).fill(3200));
  });

  it('un revenu qui finit garde sa fin', () => {
    const b = enMars();
    b.prime().activeTo = '2028-06-20';
    b.versements()[0]!.activeTo = '2028-06-30';
    b.s.repartir(b.prime(), false);
    recocher(b);
    expect(b.versements()).toMatchObject([{ activeFrom: '2026-01-01', activeTo: '2028-06-30' }]);
  });

  it('non reconnue, ou à une période suivante : une réserve neuve', () => {
    type Banc = ReturnType<typeof banc>;
    const cas: Array<[string, (b: Banc) => void]> = [
      ['revenu renommé', (b) => b.s.renommer(b.prime(), 'Prime d’été')],
      ['période suivante', (b) => (b.cible.asOf = '2026-04-10')],
      ['fin du versement corrigée', (b) => (b.versements()[0]!.activeTo = '2026-04-30')],
      ['un autre besoin en vigueur', (b) => b.l.needs.push({ id: 'x', tirelireId: b.l.tirelires[0]!.id, kind: 'monthly', amount: 100, priority: 2 } as never)],
      ['un autre flux y va', (b) => (b.l.plannedFlows[0]!.action = { tirelireId: b.l.tirelires[0]!.id })],
    ];
    for (const [nom, geste] of cas) {
      const b = enMars();
      const { id } = b.l.tirelires[0]!;
      b.s.repartir(b.prime(), false);
      geste(b);
      recocher(b);
      expect(b.l.tirelires, nom).toHaveLength(2);
      expect(b.lire(), nom).toMatchObject({ status: 'spread', tirelire: { id: b.l.tirelires[1]!.id } });
      expect(b.prime().action?.tirelireId, nom).not.toBe(id);
    }
  });

  it('de plusieurs réserves, celle dont le versement a commencé le plus tard', () => {
    for (const [de, attendue] of [['2026-02-01', 'autre'], ['2025-12-01', undefined]] as const) {
      const b = enMars();
      const t = b.l.tirelires[0]!;
      b.s.repartir(b.prime(), false);
      b.l.tirelires.push({ ...t, id: 'autre', openingDate: '2025-12-01' });
      b.l.needs.push({ ...b.versements()[0]!, id: 'v', tirelireId: 'autre', activeFrom: de });
      recocher(b);
      expect(b.prime().action?.tirelireId).toBe(attendue ?? t.id);
    }
  });

  it('la ligne de commande fait de même', async () => {
    const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
      if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
      let sortie = '';
      let erreur = '';
      const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
      return { code, erreur, json: () => JSON.parse(sortie) };
    };
    const b = enMars();
    const store = await LedgerStore.create({ sqlJs: SQL });
    const compte = (r: object) => JSON.parse(JSON.stringify(r).replaceAll('"accountId":"c"', '"accountId":"acc-principal"'));
    for (const k of LEDGER_KEYS) for (const r of b.l[k] as Array<{ id: string }>) if (r.id !== 'c') store.upsert(k, compte(r) as never);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-587-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    const corriger = ['corriger-flux', f, '--date', '2026-03-10', '--flux', 'Prime'];
    expect((await jouer(...corriger, '--repartir', 'non', '--valider')).json()).toMatchObject({ spread: { status: 'offered' } });
    expect((await jouer(...corriger, '--repartir', 'oui', '--valider')).json()).toMatchObject({ spread: { status: 'spread', tirelireId: b.l.tirelires[0]!.id, steps: [{ perPeriod: 20000 }] } });
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
    const lu = s.load();
    s.close();
    expect(lu.tirelires.filter((t) => !t.deletedAt)).toHaveLength(1);
    expect(lu.needs.filter((n) => !n.deletedAt && !n.activeTo)).toHaveLength(1);
  });
});
