/**
 * Tests du codeur de #677, tour 2, au cœur et par la ligne de commande : arrêter le versement d'une réserve arrête
 * aussi la répartition de son revenu (D48), les refus du report disent la question, et redemander le report
 * enregistré n'écrit rien. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { IncomeChargesSection, LEDGER_KEYS, LedgerStore, TirelireSection, budgetPeriodContaining, emptyLedger, euros, indexLedger, tirelireBalance, type IncomeChargeEntry, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const PRIME: IncomeChargeEntry = { name: 'Prime', amount: euros(1200), accountId: 'acc-principal', interval: 12, unit: 'month', date: '2026-11-25', spread: true };
const SAISON: IncomeChargeEntry = { name: 'Location', amount: undefined, accountId: 'acc-principal', seasonal: true, annualTotal: euros(9600), months: [5, 6, 7, 8] };

function banc() {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  let k = 0;
  const cible = {
    ledger: l,
    asOf: '2026-01-05',
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
    mainAccountId: () => 'acc-principal',
    upsert(key: keyof Ledger, row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: keyof Ledger, id: string) {
      (l as unknown as Record<string, unknown>)[key] = (l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== id);
    },
  };
  return { l, cible, s: new TirelireSection(cible as never), f: new IncomeChargesSection(cible as never) };
}
/** Un revenu réparti déclaré le 5 janvier, lu le 10 juin. */
function reserve(saisie: IncomeChargeEntry) {
  const b = banc();
  expect(b.f.ajouter('income', saisie)).toMatchObject({ ok: true });
  b.cible.asOf = LE_10;
  return { ...b, versement: () => b.l.needs.find((n) => n.kind === 'payout')!, revenu: () => b.l.plannedFlows[0]! };
}
const solde = (l: Ledger, d: string) => tirelireBalance(l.tirelires[0]!, indexLedger(l), d);
function sorties(rollover: Ledger['tirelires'][number]['rollover']) {
  const b = banc();
  b.cible.asOf = LE_10;
  b.l.tirelires.push({ id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', ...(rollover ? { rollover } : {}) });
  b.l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
  return b;
}

describe('[niveau 4] #677 — arrêter le versement d’une réserve', () => {
  it('la prime revient au budget, entière ; le passé et le solde de la réserve ne changent pas, et la question le dit', () => {
    const b = reserve(PRIME);
    const avant = [solde(b.l, '2026-03-31'), solde(b.l, LE_10)];
    const r = b.s.removeNeed(b.versement());
    expect(r.ok ? '' : r.message).toContain('le revenu « Prime » au budget, entier, à partir du 1er juillet 2026');
    expect(b.revenu().action).toBeDefined();
    expect(b.s.removeNeed(b.versement(), 'arreter').ok).toBe(true);
    expect(b.versement().activeTo).toBe('2026-06-30');
    expect(b.revenu().action).toBeUndefined();
    expect(b.revenu().activeTo).toBeUndefined();
    expect(b.l.tirelires).toHaveLength(1);
    expect([solde(b.l, '2026-03-31'), solde(b.l, LE_10)]).toEqual(avant);
  });
  it('deux revenus dans la même réserve : les deux reviennent au budget', () => {
    const b = reserve(PRIME);
    b.l.plannedFlows.push({ ...b.revenu(), id: 'autre', name: 'Treizième mois' });
    const r = b.s.removeNeed(b.versement());
    expect(r.ok ? '' : r.message).toMatch(/« Prime ».*« Treizième mois »/);
    b.s.removeNeed(b.versement(), 'arreter');
    expect(b.l.plannedFlows.map((f) => f.action)).toEqual([undefined, undefined]);
    expect(b.versement().activeTo).toBe('2026-06-30');
  });
  it('tant qu’un autre versement de la réserve continue, même à venir, le revenu ne change pas', () => {
    const b = reserve(PRIME);
    b.l.needs.push({ ...b.versement(), id: 'suite', activeFrom: '2026-07-01' });
    const revenu = { ...b.revenu() };
    const n = b.versement();
    const r = b.s.removeNeed(n);
    expect(r.ok ? '' : r.message).not.toContain('Prime');
    b.s.removeNeed(n, 'arreter');
    expect(b.revenu()).toEqual(revenu);
    expect(b.l.needs.map((x) => x.activeTo)).toEqual(['2026-06-30', undefined]);
  });
  it('un revenu saisonnier s’arrête à la même date, et la question le dit', () => {
    const b = reserve(SAISON);
    const revenu = { ...b.revenu() };
    const r = b.s.removeNeed(b.versement());
    expect(r.ok ? '' : r.message).toContain('le revenu saisonnier « Location » au 30 juin 2026');
    b.s.removeNeed(b.versement(), 'arreter');
    expect(b.versement().activeTo).toBe('2026-06-30');
    expect(b.revenu()).toEqual({ ...revenu, activeTo: '2026-06-30' });
  });
  it('un versement qu’aucun revenu réparti n’alimente s’arrête seul', () => {
    const b = reserve(PRIME);
    const { action: _a, ...sans } = b.revenu();
    b.l.plannedFlows[0] = sans;
    const r = b.s.removeNeed(b.versement());
    expect(r.ok || r.question!.incomes).toBeUndefined();
    b.s.removeNeed(b.versement(), 'arreter');
    expect(b.versement().activeTo).toBe('2026-06-30');
    expect(b.revenu()).toEqual(sans);
  });
});

describe('[niveau 4] #677 — le report', () => {
  it('redemander le report enregistré n’écrit rien : le plafond reste', () => {
    const b = sorties({ mode: 'capped', months: 12 });
    expect(b.s.editRollover(b.l.tirelires[0]!, true).ok).toBe(true);
    expect(b.l.tirelires[0]!.rollover).toEqual({ mode: 'capped', months: 12 });
    expect(b.s.editRollover(b.l.tirelires[0]!, false)).toMatchObject({ ok: false, question: { before: euros(600) } });
  });
  it('une réponse que la question n’offre pas rend la question ; sans question, aucune réponse ne se donne', () => {
    const b = sorties({ mode: 'unlimited' });
    const r = b.s.editRollover(b.l.tirelires[0]!, false, 'suivante');
    expect(r).toMatchObject({ ok: false, question: { before: euros(600), after: euros(100) } });
    const sans = b.s.editRollover(b.l.tirelires[0]!, true, 'suivante');
    expect(sans.ok || sans.question).toBeUndefined();
    expect(sans.ok ? '' : sans.message).toContain('ne pose pas la question');
    expect(b.l.tirelires[0]!.rollover).toEqual({ mode: 'unlimited' });
  });
});

describe('[niveau 4] #677 — par la ligne de commande (point 14)', () => {
  async function fichier(l: Ledger) {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const chemin = join(mkdtempSync(join(tmpdir(), 'tirelire-677-')), 'f.sqlite');
    writeFileSync(chemin, store.export());
    store.close();
    return chemin;
  }
  const lire = async (chemin: string) => {
    const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
    const l = store.load();
    store.close();
    return l;
  };
  const jouer = async (chemin: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([args[0]!, chemin, '--date', LE_10, ...args.slice(1)], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, sortie };
  };
  it('« --vaut suivante » sur un report : le refus donne les deux soldes et la seule réponse', async () => {
    const f = await fichier(sorties({ mode: 'unlimited' }).l);
    for (const args of [['corriger-tirelire', '--garder', 'non'], ['panneau-tirelire', '--report', 'none']]) {
      const r = await jouer(f, args[0]!, '--tirelire', 'Sorties', ...args.slice(1), '--vaut', 'suivante');
      expect(r.code).not.toBe(0);
      expect(r.erreur).toMatch(/600,00.*100,00.*Seule réponse : --vaut aussi-le-passe/s);
    }
  });
  it('arrêter le versement rend le revenu au budget, et le refus sans réponse le dit', async () => {
    const b = reserve(PRIME);
    const id = b.versement().id;
    const f = await fichier(b.l);
    expect((await jouer(f, 'supprimer-ligne', '--besoin', id)).erreur).toMatch(/« Prime ».*--retrait arreter/s);
    const arreter = ['supprimer-ligne', '--besoin', id, '--retrait', 'arreter'];
    const essai = await jouer(f, ...arreter);
    expect((await jouer(f, ...arreter, '--valider', JSON.parse(essai.sortie).proposal)).code).toBe(0);
    const l = await lire(f);
    expect(l.plannedFlows[0]!.action).toBeUndefined();
    expect(l.needs[0]!.activeTo).toBe('2026-06-30');
  });
});
