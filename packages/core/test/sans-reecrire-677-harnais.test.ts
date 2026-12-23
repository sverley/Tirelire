/**
 * Harnais d'audit de #677, composé parmi les tests du codeur et complété : ajouter, retirer, changer le report
 * sans réécrire le passé sans le dire, au cœur et par la ligne de commande. L'écran et l'assistant :
 * `apps/web/test/sans-reecrire-677-ecran-harnais.test.ts`. Données inventées (D84) : l'exemple de l'issue.
 *
 * Niveaux (D83) : 1 pour le passé que rien ne refait sans réponse (principe 4, I10) et la ligne de commande (I12) ;
 * 2 pour les règles des points 2, 7, 8, 9 et 11.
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
  addedNeedReachesPast,
  addedNeedStart,
  budgetPeriodContaining,
  emptyLedger,
  euros,
  indexLedger,
  isOnce,
  newNeedPanel,
  tirelireBalance,
  type IncomeChargeEntry,
  type Ledger,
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
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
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
  return { l, cible, s, t: () => l.tirelires[0]!, n: (id = 'n') => l.needs.find((x) => x.id === id)!, solde };
}
const PRIME: IncomeChargeEntry = { name: 'Prime', amount: euros(1200), accountId: 'acc-principal', interval: 12, unit: 'month', date: '2026-11-25', spread: true };
const SAISON: IncomeChargeEntry = { name: 'Location', amount: undefined, accountId: 'acc-principal', seasonal: true, annualTotal: euros(9600), months: [5, 6, 7, 8] };
/** La réserve d'un revenu réparti déclaré le 5 janvier, lue le 10 juin. */
function reserve(saisie: IncomeChargeEntry) {
  const b = banc({ asOf: '2026-01-05' });
  b.l.tirelires.length = 0;
  b.l.needs.length = 0;
  expect(new IncomeChargesSection(b.cible as never).ajouter('income', saisie)).toMatchObject({ ok: true });
  b.cible.asOf = LE_10;
  return { ...b, versement: () => b.l.needs.find((n) => n.kind === 'payout')!, revenu: () => b.l.plannedFlows[0]! };
}
const soldes = (a: ReturnType<typeof banc>) => [a.solde('2026-03-31'), a.solde(LE_10), a.solde('2026-07-10')];

describe('[niveau 1] #677 — ajouter (points 1 à 3)', () => {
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

describe('[niveau 1] #677 — retirer (points 4 à 6)', () => {
  const deux = () => banc({ besoins: [{}, { id: 'm', amount: euros(50) }] });
  it('points 4 à 6 : rien sans réponse ; arrêter garde le passé ; supprimer l’emporte', () => {
    const a = deux();
    const r = a.s.removeNeed(a.n('m'));
    expect(r).toMatchObject({ ok: false, question: { before: euros(900), after: euros(600), end: '2026-06-30', last: false } });
    expect(r.ok ? '' : r.message).toMatch(/périodes passées.*10 juin 2026.*900,00.*600,00/);
    expect(a.l.needs).toHaveLength(2);
    const avant = { ...a.n('m') };
    expect(a.s.removeNeed(a.n('m'), 'arreter').ok).toBe(true);
    expect(a.n('m')).toEqual({ ...avant, activeTo: '2026-06-30' });
    expect(soldes(a)).toEqual([euros(450), euros(900), euros(1000)]);
    const b = deux();
    b.s.removeNeed(b.n('m'), 'supprimer');
    expect([b.solde('2026-03-31'), b.solde(LE_10)]).toEqual([euros(300), euros(600)]);
  });
  it('point 5 : une échéance arrêtée le jour même de son ancrage ne se lit pas « une seule fois »', () => {
    const a = banc({ besoins: [{}, { id: 'm', kind: 'dueDate', amount: euros(50), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-06-30' } }] });
    const passe = [a.solde('2026-03-31'), a.solde(LE_10)];
    expect(a.s.removeNeed(a.n('m'), 'arreter').ok).toBe(true);
    expect(a.n('m').activeTo).toBe('2026-06-30');
    expect(isOnce(a.n('m'))).toBe(false);
    expect([a.solde('2026-03-31'), a.solde(LE_10)]).toEqual(passe);
  });
});

describe('[niveau 1] #677 — arrêter le versement d’une réserve (point 5)', () => {
  it('la prime revient au budget, entière ; le passé et le solde de la réserve ne changent pas, et la question le dit', () => {
    const b = reserve(PRIME);
    const avant = [b.solde('2026-03-31'), b.solde(LE_10)];
    const r = b.s.removeNeed(b.versement());
    expect(r.ok ? '' : r.message).toContain('le revenu « Prime » au budget, entier, à partir du 1er juillet 2026');
    expect(b.revenu().action).toBeDefined();
    expect(b.s.removeNeed(b.versement(), 'arreter').ok).toBe(true);
    expect(b.versement().activeTo).toBe('2026-06-30');
    expect(b.revenu().action).toBeUndefined();
    expect(b.revenu().activeTo).toBeUndefined();
    expect(b.l.tirelires).toHaveLength(1);
    expect([b.solde('2026-03-31'), b.solde(LE_10)]).toEqual(avant);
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

describe('[niveau 2] #677 — retirer, les cas à part (points 7 à 9)', () => {
  it('point 7 : une dépense unique ne propose que la suppression, et dit sa fin', () => {
    const a = banc({ besoins: [{}, { id: 'u', kind: 'dueDate', amount: euros(900), periodicity: { interval: 9, unit: 'month', anchorDate: '2026-09-30' }, activeFrom: '2026-01-01', activeTo: '2026-09-30' }] });
    expect(isOnce(a.n('u'))).toBe(true);
    const r = a.s.removeNeed(a.n('u'), 'arreter');
    expect(r).toMatchObject({ ok: false, question: { stops: '2026-09-30' } });
    expect(r.ok ? '' : r.message).toContain('30 septembre 2026');
    expect(r.ok || r.question!.end).toBeUndefined();
    expect(a.n('u').activeTo).toBe('2026-09-30');
    expect(a.s.removeNeed(a.n('u'), 'supprimer').ok).toBe(true);
    expect(a.l.needs.map((n) => n.id)).toEqual(['n']);
  });
  it('point 7 : un besoin clos ne s’arrête pas', () => {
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
    a.l.categories.push({ id: 'c', name: 'Cinéma', nature: 'expense', tirelireId: 't' });
    const solde = a.solde(LE_10);
    const r = a.s.removeNeed(a.n());
    expect(r).toMatchObject({ ok: false, question: { last: true, after: 0 } });
    expect(r.ok ? '' : r.message).toContain('emporte la tirelire');
    a.s.removeNeed(a.n(), 'arreter');
    expect(a.l.tirelires).toHaveLength(1);
    expect(a.l.categories[0]!.tirelireId).toBe('t');
    expect(a.solde(LE_10)).toBe(solde);
    expect(a.n().activeTo).toBe('2026-06-30');
    expect(a.l.plannedFlows.map((f) => f.activeTo)).toEqual(['2026-06-30', '2026-05-31']);
    expect(a.l.plannedFlows.map((f) => isOnce(f))).toEqual([false, false]);
  });
});

describe('[niveau 1] #677 — le report (points 10 et 11)', () => {
  it('point 11 : tout est dépensé chaque période, aucun solde ne change, aucune question', () => {
    const a = banc();
    for (let m = 1; m <= 6; m++) {
      const date = `2026-0${m}-05`;
      a.l.operations.push({ id: `o${m}`, accountId: 'acc-principal', date, plannedDate: date, amount: -euros(100), label: 'Sorties', source: 'manual' } as never);
      a.l.subOperations.push({ id: `s${m}`, operationId: `o${m}`, share: { kind: 'variable' }, tirelireId: 't' } as never);
    }
    expect(soldes(a).slice(0, 2)).toEqual([0, 0]);
    expect(a.s.editRollover(a.t(), false).ok).toBe(true);
    expect(a.t().rollover).toEqual({ mode: 'none' });
  });
  it('point 10 : redemander le report enregistré n’écrit rien, le plafond reste', () => {
    const a = banc();
    a.l.tirelires[0] = { ...a.t(), rollover: { mode: 'capped', months: 12 } };
    expect(a.s.editRollover(a.t(), true).ok).toBe(true);
    expect(a.t().rollover).toEqual({ mode: 'capped', months: 12 });
  });
  it('point 10 : le plafond qui refait un solde passé pose la question, et la ligne reste telle quelle', () => {
    const a = banc();
    const r = a.s.saveTirelireRow(a.t(), { ...a.t(), rollover: { mode: 'capped', months: 3 } });
    expect(r).toMatchObject({ ok: false, question: { before: euros(600), after: euros(400) } });
    expect(a.t().rollover).toEqual({ mode: 'unlimited' });
  });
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

describe('[niveau 1] #677 — la ligne de commande (point 14)', () => {
  async function fichier(l: Ledger = banc({ besoins: [{}, { id: 'm', name: 'Cinéma', amount: euros(50) }] }).l) {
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
      [['corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non'], /900,00.*150,00.*--vaut aussi-le-passe/s],
      [['panneau-tirelire', '--tirelire', 'Sorties', '--report', 'none'], /900,00.*150,00.*--vaut aussi-le-passe/s],
      [['panneau-tirelire', '--tirelire', 'Sorties', '--report', 'none', '--vaut', 'suivante'], /900,00.*150,00.*Seule réponse : --vaut aussi-le-passe/s],
      [['corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non', '--vaut', 'suivante'], /900,00.*150,00.*Seule réponse : --vaut aussi-le-passe/s],
      [['corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'oui', '--vaut', 'aussi-le-passe'], /aucune réponse/],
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
    await valider(f, 'ajouter-besoin', '--tirelire', 'Sorties', '--nom', 'Musée', '--montant', '3000');
    expect((await lire(f)).needs.find((n) => n.amount === 3000)!.activeFrom).toBe('2026-06-01');
    expect((await valider(f, 'corriger-tirelire', '--tirelire', 'Sorties', '--garder', 'non', '--vaut', 'aussi-le-passe')).code).toBe(0);
  });
  it('points 5 et 14 : arrêter le versement d’une réserve rend le revenu au budget, et le refus sans réponse le dit', async () => {
    const b = reserve(PRIME);
    const id = b.versement().id;
    const f = await fichier(b.l);
    expect((await jouer(f, 'supprimer-ligne', '--besoin', id)).erreur).toMatch(/« Prime ».*--retrait arreter/s);
    expect((await valider(f, 'supprimer-ligne', '--besoin', id, '--retrait', 'arreter')).code).toBe(0);
    const l = await lire(f);
    expect(l.plannedFlows[0]!.action).toBeUndefined();
    expect(l.needs[0]!.activeTo).toBe('2026-06-30');
  });
});
