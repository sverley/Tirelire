/**
 * Tests du codeur de #677 : ajouter, retirer, changer le report sans réécrire le passé sans le dire, au cœur et
 * par la ligne de commande. Données inventées (D84) : l'exemple de référence de l'issue.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  addedNeedReachesPast,
  addedNeedStart,
  budgetPeriodContaining,
  emptyLedger,
  euros,
  indexLedger,
  isOnce,
  newNeedPanel,
  tirelireBalance,
  type Need,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';

function banc({ ouverte = '2026-01-01', asOf = LE_10, besoins }: { ouverte?: string; asOf?: string; besoins?: Partial<Need>[] } = {}) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: ouverte, rollover: { mode: 'unlimited' } });
  const base: Need = { id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 };
  l.needs.push(...(besoins ?? [{}]).map((b) => ({ ...base, ...b }) as Need));
  let k = 0;
  const lignes = (key: string) => (l as unknown as Record<string, Array<{ id: string }>>)[key]!;
  const cible = {
    ledger: l,
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(asOf, 1).start,
    mainAccountId: () => 'acc-principal',
    upsert(key: (typeof LEDGER_KEYS)[number], row: { id: string }) {
      const t = lignes(key);
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: string, id: string) {
      (l as unknown as Record<string, unknown>)[key] = lignes(key).filter((x) => x.id !== id);
    },
  };
  const s = new TirelireSection(cible as never);
  const solde = (d: string) => tirelireBalance(l.tirelires[0]!, indexLedger(l), d);
  return { l, s, t: () => l.tirelires[0]!, n: (id = 'n') => l.needs.find((x) => x.id === id)!, solde };
}
const soldes = (a: ReturnType<typeof banc>) => [a.solde('2026-03-31'), a.solde(LE_10), a.solde('2026-07-10')];

describe('[niveau 4] #677 — ajouter', () => {
  it('points 1 et 3 : la carte date le besoin de la période en cours sur une tirelire qui a un passé, pas sinon', () => {
    const a = banc();
    a.s.addNeedTo(a.t(), { name: 'Cinéma', amount: euros(50) });
    expect(a.l.needs[1]!.activeFrom).toBe('2026-06-01');
    expect(soldes(a)).toEqual([euros(300), euros(650), euros(800)]);
    const b = banc({ ouverte: '2026-06-01' });
    b.s.addNeedTo(b.t(), { name: 'Cinéma', amount: euros(50) });
    expect(b.l.needs[1]!.activeFrom).toBeUndefined();
  });
  it('point 2 : le panneau s’ouvre à ce jour, et dit quand le début saisi ou vidé atteint le passé', () => {
    const a = banc();
    expect(newNeedPanel(LE_10, addedNeedStart(a.l, 't', LE_10)).activeFrom).toBe('2026-06-01');
    expect([addedNeedReachesPast(a.l, LE_10, 't', ''), addedNeedReachesPast(a.l, LE_10, 't', '2026-05-01'), addedNeedReachesPast(a.l, LE_10, 't', '2026-06-01'), addedNeedReachesPast(a.l, LE_10, 't', '2026-05-02')]).toEqual([true, true, false, false]);
    const b = banc({ ouverte: '2026-06-01' });
    expect(addedNeedStart(b.l, 't', LE_10)).toBe('');
    expect(addedNeedReachesPast(b.l, LE_10, 't', '')).toBe(false);
  });
});

describe('[niveau 4] #677 — retirer', () => {
  const deux = () => banc({ besoins: [{}, { id: 'm', amount: euros(50) }] });
  it('points 4 à 6 : rien sans réponse ; arrêter garde le passé ; supprimer l’emporte', () => {
    const a = deux();
    const r = a.s.removeNeed(a.n('m'));
    expect(r).toMatchObject({ ok: false, question: { before: euros(900), after: euros(600), end: '2026-06-30', last: false } });
    expect(a.l.needs).toHaveLength(2);
    expect(a.s.removeNeed(a.n('m'), 'arreter').ok).toBe(true);
    expect(a.n('m').activeTo).toBe('2026-06-30');
    expect(soldes(a)).toEqual([euros(450), euros(900), euros(1000)]);
    const b = deux();
    b.s.removeNeed(b.n('m'), 'supprimer');
    expect([b.solde('2026-03-31'), b.solde(LE_10)]).toEqual([euros(300), euros(600)]);
  });
  it('point 7 : un besoin clos ou une dépense unique ne s’arrête pas', () => {
    const a = banc({ besoins: [{}, { id: 'm', activeTo: '2026-06-30' }] });
    const r = a.s.removeNeed(a.n('m'));
    expect(r).toMatchObject({ ok: false, question: { stops: '2026-06-30' } });
    expect(r.ok || r.question!.end).toBeUndefined();
    expect(a.s.removeNeed(a.n('m'), 'arreter').ok).toBe(false);
    expect(a.l.needs).toHaveLength(2);
  });
  it('point 8 : sans passé, le besoin se retire sans question, et une réponse se refuse', () => {
    const a = banc({ ouverte: '2026-06-01', besoins: [{}, { id: 'm' }] });
    expect(a.s.removeNeed(a.n('m'), 'supprimer').ok).toBe(false);
    expect(a.s.removeNeed(a.n('m')).ok).toBe(true);
    expect(a.l.needs).toHaveLength(1);
  });
  it('point 9 : arrêter le dernier besoin garde la tirelire et clôt ses prélèvements, sans les dire « une seule fois »', () => {
    const periodicity = { interval: 1, unit: 'month' as const, anchorDate: '2026-06-30' };
    const a = banc({ besoins: [{ kind: 'dueDate', periodicity: { interval: 12, unit: 'month', anchorDate: '2026-09-01' } }] });
    a.l.plannedFlows.push(
      { id: 'f', name: 'Prélèvement', kind: 'dueDate', amount: -euros(100), accountId: 'acc-principal', action: { tirelireId: 't' }, periodicity, dateWindowDays: 7 },
      { id: 'g', name: 'Ancien', kind: 'dueDate', amount: -euros(10), accountId: 'acc-principal', action: { tirelireId: 't' }, periodicity, activeTo: '2026-05-31', dateWindowDays: 7 },
    );
    const r = a.s.removeNeed(a.n());
    expect(r).toMatchObject({ ok: false, question: { last: true, after: 0 } });
    a.s.removeNeed(a.n(), 'arreter');
    expect(a.l.tirelires).toHaveLength(1);
    expect(a.n().activeTo).toBe('2026-06-30');
    expect(a.l.plannedFlows.map((f) => f.activeTo)).toEqual(['2026-06-30', '2026-05-31']);
    expect(a.l.plannedFlows.map((f) => isOnce(f))).toEqual([false, false]);
  });
});

describe('[niveau 4] #677 — le report', () => {
  it('points 10 et 11 : la question avec les deux soldes, rien sans réponse', () => {
    const a = banc();
    const r = a.s.editRollover(a.t(), false);
    expect(r).toMatchObject({ ok: false, question: { before: euros(600), after: euros(100) } });
    expect(a.t().rollover).toEqual({ mode: 'unlimited' });
    expect(a.s.editRollover(a.t(), false, 'aussi-le-passe').ok).toBe(true);
    expect(a.solde(LE_10)).toBe(euros(100));
    const b = banc({ ouverte: '2026-06-01', asOf: '2026-06-30' });
    expect(b.s.editRollover(b.t(), false).ok).toBe(true);
    expect(b.s.editRollover(b.t(), false, 'aussi-le-passe').ok).toBe(false);
  });
});

describe('[niveau 4] #677 — la ligne de commande', () => {
  async function fichier() {
    const { l } = banc({ besoins: [{}, { id: 'm', name: 'Cinéma', amount: euros(50) }] });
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
  const jouer = async (chemin: string, ...args: string[]): Promise<{ code: number; erreur: string; sortie: string }> => {
    let sortie = '';
    let erreur = '';
    const code = await executer([args[0]!, chemin, '--date', LE_10, ...args.slice(1)], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, sortie };
  };
  const valider = async (chemin: string, ...args: string[]) => {
    const essai = await jouer(chemin, ...args);
    return essai.code === 0 ? jouer(chemin, ...args, '--valider', JSON.parse(essai.sortie).proposal) : essai;
  };

  it('point 14 : sans réponse le refus donne les soldes et les réponses ; l’ajout par le panneau dit le passé', async () => {
    const f = await fichier();
    const avant = readFileSync(f);
    for (const [args, attendu] of [
      [['supprimer-ligne', '--besoin', 'm'], /900,00.*600,00.*--retrait arreter.*--retrait supprimer/s],
      [['corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non'], /--vaut aussi-le-passe/],
      [['panneau-tirelire', '--tirelire', 'Sorties', '--report', 'none'], /--vaut aussi-le-passe/],
      [['supprimer-ligne', '--categorie', 'x', '--retrait', 'arreter'], /--retrait/],
    ] as const) {
      const r = await jouer(f, ...args);
      expect(r.code).not.toBe(0);
      expect(r.erreur).toMatch(attendu);
    }
    expect(readFileSync(f)).toEqual(avant);
    expect((await valider(f, 'supprimer-ligne', '--besoin', 'm', '--retrait', 'arreter')).code).toBe(0);
    expect((await lire(f)).needs.find((n) => n.id === 'm')!.activeTo).toBe('2026-06-30');
    const r = await valider(f, 'ajouter-besoin', '--tirelire', 'Sorties', '--panneau', '--montant', '1000', '--debut', 'aucune');
    expect(r.code).toBe(0);
    expect(r.sortie).toContain('périodes passées');
    await valider(f, 'ajouter-besoin', '--tirelire', 'Sorties', '--panneau', '--montant', '2000');
    expect((await lire(f)).needs.find((n) => n.amount === 2000)!.activeFrom).toBe('2026-06-01');
    expect((await valider(f, 'corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non', '--vaut', 'aussi-le-passe')).code).toBe(0);
  });
});
