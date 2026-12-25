/**
 * Tests du codeur de #816, « Vos tirelires, période par période », au cœur et en ligne de commande, sur
 * des données inventées (D84) : l'exemple de l'issue (points 1 à 3 et 9), la remise à zéro, l'ouverture en
 * cours d'année et la date de lecture (points 4 à 6), ce qui vaut toujours (points 7 et 8) et la ligne de
 * commande (point 12).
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

describe('[niveau 4] #816 · l’exemple (points 1 à 3 et 9)', () => {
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

describe('[niveau 4] #816 · remise à zéro, ouverture, date de lecture (points 4 à 6)', () => {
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

describe('[niveau 4] #816 · aucun second calcul (points 7 et 8)', () => {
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

describe('[niveau 4] #816 · la ligne de commande (point 12)', () => {
  it('« bilan » rend la même lecture que le cœur', async () => {
    const l = exemple();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-816-'));
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    store.close();
    let sortie = '';
    const code = await executer(['bilan', 'f.sqlite', '--date', FIN, '--periodes', '12'], { cwd: dossier, sortie: (t) => (sortie += t), erreur: () => {} });
    expect(code).toBe(0);
    // La ligne de commande ajoute, à côté des identifiants, les noms de la tirelire et du besoin.
    const rendues = JSON.parse(sortie, (cle, v) => (cle === 'tirelireName' || cle === 'needName' || cle === 'operationLabel' ? undefined : v)).tirelires;
    expect(rendues).toEqual(JSON.parse(JSON.stringify(lire(l))));
  });
});
