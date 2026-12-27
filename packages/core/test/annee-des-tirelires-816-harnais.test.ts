/**
 * Harnais d'audit de #816, « Vos tirelires, période par période », au cœur et en ligne de commande (I2,
 * I12, D05, D29, D88, D89), sur des données inventées (D84) : l'exemple de l'issue (points 1 à 3 et 9),
 * la remise à zéro, l'ouverture en cours d'année et la date de lecture (points 4 à 6), ce qui vaut toujours
 * (points 7 et 8) et la ligne de commande (point 12). Les cas sont repris du codeur ; le balayage du point 7
 * (lissage décidé, versement, plusieurs comptes, virements, dates à venir) est de l'auditeur.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  durationPeriods,
  exampleLedger,
  indexLedger,
  readTirelireYears,
  tirelireBalance,
  type Ledger,
  type Operation,
  type SubOperation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const FIN = '2026-12-31';
const M = (m: number) => String(m).padStart(2, '0');

function vide(): Ledger {
  const l = exampleLedger();
  for (const k of Object.keys(l) as Array<keyof Ledger>) if (Array.isArray(l[k])) (l[k] as unknown[]).length = 0;
  l.settings = { ...l.settings, periodStartDay: 1 };
  l.accounts = [
    { id: 'acc-principal', name: 'Compte courant', kind: 'principal' },
    { id: 'livret', name: 'Livret', kind: 'epargne' },
  ];
  return l;
}
const tirelire = (l: Ledger, id: string, name: string, rollover: 'none' | 'unlimited' = 'unlimited', openingDate = '2026-01-01', initial = 0) =>
  l.tirelires.push({ id, name, openingDate, openingBalances: initial ? [{ accountId: 'acc-principal', amount: initial }] : [], placement: [], rollover: [{ mode: rollover }] } as never);
const besoin = (l: Ledger, id: string, tirelireId: string, champs: Record<string, unknown>) =>
  l.needs.push({ id, tirelireId, priority: 10, ...champs } as never);
const mensuel = { interval: 1, unit: 'month', anchorDate: '2026-01-01' };
function depense(l: Ledger, id: string, date: string, amount: number, tirelireId: string, label = id, extra: Partial<Operation> = {}) {
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label, amount, state: 'untreated', ...extra } as Operation);
  l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'fixed', amount }, tirelireId } as SubOperation);
}

/** L'exemple du parcours de la v0.5 (#819). */
function exemple(): Ledger {
  const l = vide();
  tirelire(l, 'charges', 'Charges');
  tirelire(l, 'courses', 'Courses');
  tirelire(l, 'epargne', 'Épargne');
  tirelire(l, 'vacances', 'Vacances');
  besoin(l, 'assurance', 'charges', { kind: 'dueDate', name: 'Assurance', amount: 24000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-12-10' } });
  besoin(l, 'matelas', 'charges', { kind: 'buffer', amount: 12000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-01-01' } });
  besoin(l, 'courses', 'courses', { kind: 'recurring', amount: 40000, periodicity: mensuel });
  besoin(l, 'epargne', 'epargne', { kind: 'goal', monthlyAmount: 20000 });
  besoin(l, 'vacances', 'vacances', { kind: 'goal', monthlyAmount: 5000 });
  depense(l, 'elec', '2026-07-12', -3500, 'charges', 'PRLV ELECTRICITE');
  depense(l, 'assur', '2026-12-10', -24000, 'charges', 'PRLV ASSURANCE');
  for (let m = 1; m <= 12; m++) depense(l, `courses-${m}`, `2026-${M(m)}-15`, m === 1 ? -38000 : m === 2 ? -42000 : -40000, 'courses');
  for (let m = 1; m <= 12; m++) {
    if (m === 9) continue;
    const double = m === 10 ? 2 : 1;
    l.operations.push({ id: `v-${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-${M(m)}-05`, label: 'VIR LIVRET', normalizedLabel: 'VIR LIVRET', amount: -25000 * double, state: 'untreated', transferAccountId: 'livret' } as Operation);
    l.subOperations.push({ id: `v-${m}-e`, operationId: `v-${m}`, share: { kind: 'fixed', amount: -20000 * double }, tirelireId: 'epargne' } as SubOperation);
    l.subOperations.push({ id: `v-${m}-v`, operationId: `v-${m}`, share: { kind: 'fixed', amount: -5000 * double }, tirelireId: 'vacances' } as SubOperation);
  }
  return l;
}
const lire = (l: Ledger, jour = FIN, n = 12) => readTirelireYears(l, durationPeriods(l, jour, { periods: n }), jour);
const par = (l: Ledger, id: string, jour = FIN, n = 12) => lire(l, jour, n).find((t) => t.tirelireId === id);

describe('[niveau 2] #816 · l’exemple (points 1 à 3 et 9)', () => {
  const t = lire(exemple());
  const de = (id: string) => t.find((x) => x.tirelireId === id)!;
  it('douze mois par tirelire, et « à la fin » mois par mois', () => {
    for (const x of t) expect(x.periods.map((p) => p.key)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${M(i + 1)}`));
    const fins = (id: string) => de(id).periods.map((p) => p.after / 100);
    expect(fins('charges')).toEqual([30, 60, 90, 120, 150, 180, 175, 205, 235, 265, 295, 85]);
    expect(fins('courses')).toEqual([20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(fins('epargne')).toEqual([200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400]);
    expect(fins('vacances')).toEqual([50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600]);
    for (const x of t) for (const [i, p] of x.periods.entries()) expect([p.before, p.after]).toEqual([i ? x.periods[i - 1]!.after : 0, p.before + p.received - p.paid - p.returned]);
  });
  it('les totaux de la durée', () => {
    expect(t.map((x) => [x.name, x.received, x.paid, x.returned])).toEqual([
      ['Charges', 36000, 27500, 0],
      ['Courses', 480000, 480000, 0],
      ['Épargne', 240000, 0, 0],
      ['Vacances', 60000, 0, 0],
    ]);
  });
  it('le détail de décembre de « Charges » fait reçu et payé', () => {
    const p = de('charges').periods.at(-1)!;
    expect(p.details.map((d) => [d.kind, d.total, d.label, d.amount])).toEqual([
      ['dotation', 'received', 'Assurance', 2000],
      ['dotation', 'received', 'Matelas', 1000],
      ['operation', 'paid', 'PRLV ASSURANCE', 24000],
    ]);
    expect([p.received, p.paid]).toEqual([3000, 24000]);
  });
});

/** « Loisirs » : ouverte le 1er mars avec 50 €, 100 € par mois, remise à zéro. */
function loisirs(): Ledger {
  const l = vide();
  tirelire(l, 'loisirs', 'Loisirs', 'none', '2026-03-01', 5000);
  besoin(l, 'n', 'loisirs', { kind: 'recurring', amount: 10000, periodicity: mensuel });
  depense(l, 'a', '2026-03-10', -6000, 'loisirs');
  depense(l, 'b', '2026-03-20', 1500, 'loisirs');
  depense(l, 'c', '2026-04-10', -13000, 'loisirs');
  depense(l, 'd', '2026-05-10', -2000, 'loisirs');
  return l;
}

describe('[niveau 2] #816 · remise à zéro, ouverture, date de lecture (points 4 à 6)', () => {
  const ligne = (p: { before: number; received: number; paid: number; returned: number; after: number }) => [p.before, p.received, p.paid, p.returned, p.after];
  it('lue le 15 mai, trois mois', () => {
    expect(par(loisirs(), 'loisirs', '2026-05-15')!.periods.map(ligne)).toEqual([
      [5000, 11500, 6000, 10500, 0],
      [0, 10000, 13000, -3000, 0],
      [0, 10000, 2000, 0, 8000],
    ]);
  });
  it('rendu après le dernier jour seulement', () => {
    expect(ligne(par(loisirs(), 'loisirs', '2026-03-31')!.periods.at(-1)!)).toEqual([5000, 11500, 6000, 0, 10500]);
    expect(ligne(par(loisirs(), 'loisirs', '2026-04-01')!.periods[0]!)).toEqual([5000, 11500, 6000, 10500, 0]);
  });
  it('une tirelire vidée aux besoins clos s’arrête ; sans aucun mois, rien', () => {
    const l = vide();
    tirelire(l, 'x', 'Projet');
    besoin(l, 'n', 'x', { kind: 'recurring', amount: 10000, periodicity: mensuel, activeTo: '2026-06-30' });
    for (let m = 1; m <= 6; m++) depense(l, `d${m}`, `2026-${M(m)}-10`, -10000, 'x');
    expect(par(l, 'x')!.periods.at(-1)!.key).toBe('2026-06');
    expect(readTirelireYears(l, durationPeriods(l, FIN, { periods: 3 }), FIN)).toEqual([]);
    expect(lire(vide())).toEqual([]);
  });
  it('un virement dont les deux côtés sont importés ne compte ni reçu ni payé', () => {
    const l = exemple();
    l.operations.push({ id: 'v-1-bis', accountId: 'livret', origin: 'imported', date: '2026-01-05', label: 'VIR', normalizedLabel: 'VIR', amount: 25000, state: 'untreated', transferAccountId: 'acc-principal', transferOperationId: 'v-1' } as Operation);
    l.subOperations.push({ id: 'b-e', operationId: 'v-1-bis', share: { kind: 'fixed', amount: 20000 }, tirelireId: 'epargne' } as SubOperation);
    l.operations.find((o) => o.id === 'v-1')!.transferOperationId = 'v-1-bis';
    const p = par(l, 'epargne')!.periods[0]!;
    expect([p.received, p.paid, p.after]).toEqual([20000, 0, 20000]);
  });
});

describe('[niveau 1] #816 · I2 : aucun second calcul (points 7 et 8)', () => {
  for (const [nom, startDay, jour] of [['mois civils', 1, '2026-09-06'], ['période au 25', 25, '2026-10-15']] as const) {
    for (const mode of ['tel quel', 'none', 'capped'] as const) {
      it(`l’exemple de l’application, ${nom}, report ${mode} : « à la fin » est le solde lu, moins ce qui est rendu`, () => {
        const l = exampleLedger();
        l.settings = { ...l.settings, periodStartDay: startDay };
        if (mode !== 'tel quel') for (const e of l.tirelires) e.rollover = [mode === 'capped' ? { mode, months: 1 } : { mode }];
        const idx = indexLedger(l);
        const lues = lire(l, jour);
        expect(lues.length).toBeGreaterThan(0);
        for (const t of lues) {
          const e = alive(l.tirelires).find((x) => x.id === t.tirelireId)!;
          for (const [i, p] of t.periods.entries()) {
            expect(p.after).toBe(tirelireBalance(e, idx, p.end < jour ? p.end : jour) - p.returned);
            if (i) expect(p.before).toBe(t.periods[i - 1]!.after);
          }
        }
      });
    }
  }
});

/** Un tirage reproductible : mêmes données à chaque lancement. */
function tirage(graine: number) {
  let x = graine * 2654435761 || 1;
  const n = (max: number) => {
    x = (Math.imul(x ^ (x >>> 15), 2246822519) + 1) >>> 0;
    return (x >>> 8) % max;
  };
  return { n, un: <T>(c: readonly T[]) => c[n(c.length)]! };
}
/** Des grands livres mêlés : reports, ouvertures en cours de période, deux comptes, virements aux un et deux côtés, lissage décidé, versement. */
function mele(graine: number): { l: Ledger; jour: string } {
  const t = tirage(graine);
  const l = vide();
  l.settings = { ...l.settings, periodStartDay: t.un([1, 1, 25, 31]) };
  const date = () => `2026-${M(1 + t.n(12))}-${M(1 + t.n(28))}`;
  const ids = ['a', 'b', 'c'];
  for (const id of ids) {
    l.tirelires.push({ id, name: id, openingDate: t.un(['2026-01-01', '2026-03-10', '2025-11-01']), openingBalances: [{ accountId: 'acc-principal', amount: t.n(50000) }, { accountId: 'livret', amount: t.n(50000) }], placement: [], rollover: [t.un([{ mode: 'none' }, { mode: 'unlimited' }, { mode: 'capped', months: 1 }])] } as never);
    for (let k = 0; k < t.n(4); k++) {
      const kind = t.un(['recurring', 'dueDate', 'goal', 'buffer', 'payout'] as const);
      const periodicity = kind === 'recurring' ? mensuel : { interval: 12, unit: 'month', anchorDate: date() };
      besoin(l, `${id}-${k}`, id, { kind, amount: 1000 + t.n(40000), monthlyAmount: 1000 + t.n(9000), periodicity, priority: k, ...(t.n(4) ? {} : { activeFrom: date() }), ...(t.n(4) ? {} : { activeTo: date() }) });
    }
  }
  for (let k = 0; k < 40; k++) {
    const id = `op-${k}`;
    const amount = t.n(30000) - 20000;
    const e = t.un(ids);
    const genre = t.n(10);
    if (genre === 0) depense(l, id, date(), amount, e, id, { transferAccountId: 'livret' });
    else if (genre === 1) {
      depense(l, id, date(), amount, e, id, { transferAccountId: 'livret', transferOperationId: `${id}-b` });
      depense(l, `${id}-b`, date(), -amount, t.un(ids), id, { accountId: 'livret', transferAccountId: 'acc-principal', transferOperationId: id });
    } else if (genre === 2) {
      depense(l, id, date(), 0, e, id, { origin: 'manual' });
      l.subOperations.at(-1)!.share = { kind: 'fixed', amount: amount };
      const need = l.needs.find((n) => n.tirelireId === e);
      if (need) l.shortfallAnswers = [...(l.shortfallAnswers ?? []), { id: `r-${id}`, needId: need.id, dueDate: date(), operationId: id }];
    } else depense(l, id, date(), amount, e);
  }
  return { l, jour: date() };
}

describe('[niveau 1] #816 · I2 : « à la fin » est le solde lu, sur des grands livres mêlés (points 7, 8 et 9)', () => {
  it('chaque tirelire, chaque période, chaque lecture', () => {
    let lues = 0;
    for (let graine = 1; graine <= 300; graine++) {
      const { l, jour } = mele(graine);
      const avant = JSON.stringify(l);
      const idx = indexLedger(l);
      for (const t of lire(l, jour)) {
        const e = alive(l.tirelires).find((x) => x.id === t.tirelireId)!;
        for (const [i, p] of t.periods.entries()) {
          const ou = `graine ${graine}, ${t.name}, ${p.key}, lue le ${jour}`;
          expect(p.after, ou).toBe(tirelireBalance(e, idx, p.end < jour ? p.end : jour) - p.returned);
          if (i) expect(p.before, ou).toBe(t.periods[i - 1]!.after);
          if (p.end >= jour) expect(p.returned, ou).toBe(0);
          const somme = (k: string) => p.details.reduce((s, d) => (d.total === k ? s + d.amount : s), 0);
          expect([somme('received'), somme('paid'), somme('returned')], ou).toEqual([p.received, p.paid, p.returned]);
          expect(p.before + p.received - p.paid - p.returned, ou).toBe(p.after);
          for (const d of p.details) if (d.kind === 'operation') expect(d.date <= jour, ou).toBe(true);
          lues++;
        }
      }
      expect(JSON.stringify(l)).toBe(avant);
    }
    expect(lues).toBeGreaterThan(3000);
  });
});

describe('[niveau 1] #816 · I12 : la ligne de commande (point 12)', () => {
  it('« bilan » rend la même lecture que le cœur, de date à date aussi', async () => {
    const l = exemple();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-816-'));
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    const lu = store.load();
    store.close();
    // Écrire puis relire ne change que l'ordre des lignes de même rang (#879) : ni ligne perdue, ni montant changé.
    const sansOrdre = (g: Ledger) => lire(g).map((t) => ({ ...t, periods: t.periods.map((p) => ({ ...p, details: p.details.map((d) => JSON.stringify(d, Object.keys(d).sort())).sort() })) }));
    expect(sansOrdre(lu)).toEqual(sansOrdre(l));
    for (const [args, duree] of [
      [['--periodes', '12'], { periods: 12 }],
      [['--du', '2026-03-01', '--au', '2026-08-31'], { from: '2026-03-01', to: '2026-08-31' }],
    ] as const) {
      let sortie = '';
      const code = await executer(['bilan', 'f.sqlite', '--date', FIN, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: () => {} });
      expect(code).toBe(0);
      // La ligne de commande ajoute, à côté des identifiants, les noms de la tirelire et du besoin.
      const rendues = JSON.parse(sortie, (cle, v) => (cle === 'tirelireName' || cle === 'needName' || cle === 'operationLabel' ? undefined : v)).tirelires;
      expect(rendues).toEqual(JSON.parse(JSON.stringify(readTirelireYears(lu, durationPeriods(lu, FIN, duree), FIN))));
    }
  });
});
