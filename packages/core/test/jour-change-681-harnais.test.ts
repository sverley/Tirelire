/**
 * Harnais d'audit de #681, composé des tests du codeur et complété : changer le rythme d'un flux ne défait pas les
 * rapprochements établis (D88, D24). Données inventées (D84) : l'exemple de référence de l'issue.
 *
 * Niveaux (D83) : 0 pour les opérations, qu'aucun chemin ne réécrit (point 9) ; 1 pour la ligne de commande (I12) ;
 * 2 pour la correspondance de D88 et ce qui la lit (points 1 à 8, 10 et 12) ; 4 pour les hypothèses du codeur.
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
  accountBalance,
  applyPatchToLedger,
  budgetPeriodContaining,
  computeForecast,
  correctPlannedOperation,
  doublesRapprochements,
  emptyLedger,
  entryReading,
  euros,
  flowOccurrences,
  hidePlannedOperation,
  missingFlows,
  movementCorrection,
  occurrenceAnswer,
  offeredFlows,
  offeredOperations,
  proposeMatches,
  readAlerts,
  resumeEntry,
  resumeOccurrence,
  resumptionOf,
  undoResumption,
  type FlowChange,
  type ISODate,
  type Ledger,
  type Operation,
  type PastAnswer,
  type Periodicity,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();

const P = 'acc-principal';
const LE_20 = '2026-06-20';
const mois = [1, 2, 3, 4, 5, 6];
const le = (jour: number, m: number) => `2026-${String(m).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
const op = (id: string, date: ISODate, amount: number, de: Partial<Operation> = {}): Operation => ({ id, accountId: P, origin: 'imported', date, label: 'LOYER', normalizedLabel: 'LOYER', amount: euros(amount), state: 'reconciled', ...de });
const reprise = (date: ISODate, occurrence: ISODate = date, id = `op-${date}`): Operation => op(id, date, -800, { plannedFlowId: 'loyer', plannedDate: occurrence });

function banc(operations: Operation[] = mois.map((m) => reprise(le(5, m))), flux: Partial<PlannedFlow> = {}, connu: ISODate = LE_20): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: P, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, labelPattern: 'LOYER', dateWindowDays: 5, ...flux });
  l.operations.push(...operations, op('achat', connu, -50, { label: 'ACHAT', normalizedLabel: 'ACHAT' }));
  return l;
}
const loyer = (l: Ledger) => l.plannedFlows.find((f) => f.id === 'loyer')!;
const avec = (l: Ledger, f: Partial<PlannedFlow>): Ledger => ({ ...l, plannedFlows: l.plannedFlows.map((x) => (x.id === 'loyer' ? { ...x, ...f } : x)) });
const rythme = (l: Ledger, p: Partial<Periodicity>) => avec(l, { periodicity: { ...loyer(l).periodicity, ...p } });
const auJour = (l: Ledger, jour: number) => rythme(l, { anchorDate: le(jour, 1) });
const nonRecues = (l: Ledger, asOf = LE_20) => missingFlows(l, '2026-01-01', asOf).map((m) => m.expectedDate).sort();
const prevu = (l: Ledger, m: number, asOf = LE_20) => {
  return computeForecast(l, budgetPeriodContaining(le(1, m), 1), asOf).accounts[0]!.end / 100;
};
const soldes = (l: Ledger) => [6, 7, 8].map((m) => prevu(l, m));
const repris = (l: Ledger, id: string) => {
  const o = l.operations.find((x) => x.id === id)!;
  const date = resumptionOf(l, o)?.date;
  if (!date) return undefined;
  const prise = occurrenceAnswer(l, 'loyer', date)?.operation.id === id && flowOccurrences(l, loyer(l), date, date, LE_20).length === 1;
  return prise ? date : undefined;
};
const reel = (l: Ledger) => accountBalance(l.accounts.find((a) => a.id === P)!, l, '2026-12-31');
const section = (l: Ledger, asOf = LE_20) => {
  const ecrites: string[] = [];
  let k = 0;
  const cible = {
    ledger: l,
    asOf,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(asOf, 1).start,
    mainAccountId: () => P,
    upsert(key: keyof Ledger, row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
      ecrites.push(`${key}:${row.id}`);
    },
    remove() {},
  };
  const s = new IncomeChargesSection(cible as never);
  return { ecrites, corriger: (c: FlowChange, r?: PastAnswer) => s.corriger(loyer(l), c, r) };
};

describe('[niveau 2] #681 — le jour changé, rien ne redevient attendu ni ne compte deux fois', () => {
  it('points 1 et 9 : du 5 au 12, « Corriger aussi le passé » : aucune non reçue, soldes gardés, et seul le flux s’écrit', () => {
    const l = banc();
    expect([nonRecues(l), soldes(l)]).toEqual([[], [5150, 4350, 3550]]);
    const operations = structuredClone(l.operations);
    const s = section(l);
    expect(s.corriger({ anchorDate: '2026-01-12' })).toMatchObject({ ok: false });
    expect(s.corriger({ anchorDate: '2026-01-12' }, 'aussi-le-passe')).toEqual({ ok: true });
    expect(loyer(l).periodicity.anchorDate).toBe('2026-01-12');
    expect(s.ecrites).toEqual(['plannedFlows:loyer']);
    expect([nonRecues(l), soldes(l), l.operations]).toEqual([[], [5150, 4350, 3550], operations]);
    expect(readAlerts(l, { today: LE_20 }).filter((a) => a.code === 'missingFlow')).toEqual([]);
    const retour = auJour(l, 5);
    expect(mois.map((m) => repris(retour, `op-${le(5, m)}`))).toEqual(mois.map((m) => le(5, m)));
  });
  it('point 2 : du 5 au 25, le loyer de juin déjà payé ne compte pas une seconde fois', () => {
    const l = auJour(banc(), 25);
    expect([nonRecues(l), prevu(l, 6)]).toEqual([[], 5150]);
  });
  it('point 8 : une échéance comme un virement', () => {
    for (const kind of ['dueDate', 'transfer'] as const) expect(nonRecues(avec(auJour(banc(), 12), { kind }))).toEqual([]);
  });
  it('point 12 : le rythme inchangé, une date hors des mois cochés ou de la validité garde sa lecture', () => {
    const l = avec(banc(), { activeFrom: '2026-02-01', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05', months: [1, 2, 4, 5, 6] } });
    expect(resumptionOf(l, l.operations[0]!)!.date).toBe('2026-01-05');
    expect([repris(l, 'op-2026-01-05'), repris(l, 'op-2026-02-05'), repris(l, 'op-2026-03-05')]).toEqual([undefined, '2026-02-05', undefined]);
  });
});

describe('[niveau 2] #681 — la correspondance, par les exemples du point 6 et les points 3 à 5', () => {
  it('une saisie qui masque ou corrige suit', () => {
    const base = banc();
    const masque = applyPatchToLedger(base, hidePlannedOperation(base, 'loyer', '2026-08-05').patch);
    expect(prevu(masque, 8)).toBe(4350);
    const l = auJour(masque, 12);
    expect(occurrenceAnswer(l, 'loyer', '2026-08-12')?.gesture).toBe('hidden');
    expect(prevu(l, 8)).toBe(4350);
    const corrige = auJour(applyPatchToLedger(base, correctPlannedOperation(base, 'loyer', '2026-08-05', euros(-700), '2026-08-06')), 12);
    expect(occurrenceAnswer(corrige, 'loyer', '2026-08-12')?.gesture).toBe('entered');
    expect(prevu(corrige, 8)).toBe(3650);
    const saisie = corrige.operations.find((o) => o.origin === 'manual')!;
    expect(entryReading(corrige, saisie)).toMatchObject({ occurrenceDate: '2026-08-12' });
    expect(movementCorrection(corrige, { date: '2026-08-06', label: '', amount: 0, origin: 'saisie', operationId: saisie.id })).toMatchObject({ correctedDate: '2026-08-12' });
  });
  it('du 30 au 2, payées le 2 du mois suivant : du 2 février au 2 juillet, et le 2 janvier non reçu', () => {
    const l = auJour(banc(mois.map((m) => reprise(le(2, m + 1), le(m === 2 ? 28 : 30, m))), { periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-30' } }, '2026-07-20'), 2);
    expect(mois.map((m) => repris(l, `op-${le(2, m + 1)}`))).toEqual(mois.map((m) => le(2, m + 1)));
    expect(nonRecues(l, '2026-07-20')).toEqual(['2026-01-02']);
  });
  it('« tous les 2 mois » : janvier, mars et mai repris, les autres rien, et juillet compte', () => {
    const l = rythme(banc(), { interval: 2 });
    expect(mois.map((m) => repris(l, `op-${le(5, m)}`))).toEqual([le(5, 1), undefined, le(5, 3), undefined, le(5, 5), undefined]);
    expect(prevu(l, 7)).toBe(4350);
  });
  it('tous les 3 mois, janvier et avril passés à février : 5 février et 5 mai repris', () => {
    const l = banc([reprise(le(5, 1)), reprise(le(5, 4))], { periodicity: { interval: 3, unit: 'month', anchorDate: '2026-02-05' } });
    expect([repris(l, 'op-2026-01-05'), repris(l, 'op-2026-04-05'), nonRecues(l)]).toEqual(['2026-02-05', '2026-05-05', []]);
  });
  it('du 30 au 2 : l’occurrence du 30 août masquée avant le changement, celle du 2 septembre est masquée', () => {
    const base = banc(mois.map((m) => reprise(le(2, m + 1), le(m === 2 ? 28 : 30, m))), { periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-30' } }, '2026-07-20');
    const l = auJour(applyPatchToLedger(base, hidePlannedOperation(base, 'loyer', '2026-08-30').patch), 2);
    expect(occurrenceAnswer(l, 'loyer', '2026-09-02')?.gesture).toBe('hidden');
    expect(occurrenceAnswer(l, 'loyer', '2026-08-02')).toBeUndefined();
  });
  it('du 1er au 30, payées le 1er : du 30 janvier au 30 juin, quelle que soit la fenêtre', () => {
    for (const dateWindowDays of [0, 2, 5, 10]) {
      const l = auJour(banc(mois.map((m) => reprise(le(1, m))), { dateWindowDays, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' } }, '2026-07-10'), 30);
      expect(mois.map((m) => repris(l, `op-${le(1, m)}`))).toEqual(mois.map((m) => le(m === 2 ? 28 : 30, m)));
      expect(nonRecues(l, '2026-07-10')).toEqual([]);
    }
  });
  const plus = (d: ISODate, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
  const semaines = (premier: ISODate, n = 7) => Array.from({ length: n }, (_, i) => plus(premier, 7 * i));
  const chaque = (anchorDate: ISODate, dateWindowDays = 5): Partial<PlannedFlow> => ({ dateWindowDays, periodicity: { interval: 1, unit: 'week', anchorDate } });
  it('chaque lundi, sept reprises, passé au vendredi : aucune non reçue, quelle que soit la fenêtre', () => {
    for (const fenetre of [0, 3, 4, 5]) {
      const l = banc(semaines('2026-05-04').map((d) => reprise(d)), chaque('2026-05-08', fenetre), '2026-06-24');
      if (!fenetre) expect(nonRecues({ ...l, operations: l.operations.filter((o) => o.id === 'achat') }, '2026-06-24')).toHaveLength(7);
      expect(nonRecues(l, '2026-06-24')).toEqual([]);
      expect(repris(l, 'op-2026-06-15')).toBe('2026-06-19');
    }
  });
  it('chaque vendredi, prélevé le lundi suivant, passé au lundi : chacune vaut pour son lundi', () => {
    for (const fenetre of [0, 3, 5]) {
      const l = banc(semaines('2026-05-08').map((d) => reprise(plus(d, 3), d)), chaque('2026-05-11', fenetre), '2026-06-28');
      expect(nonRecues(l, '2026-06-28')).toEqual([]);
      expect(semaines('2026-05-11').map((d) => repris(l, `op-${d}`))).toEqual(semaines('2026-05-11'));
    }
  });
  it('chaque vendredi, prélevé le jour même puis, à la fin, le lundi suivant : aucune non reçue', () => {
    const l = banc(semaines('2026-05-08', 6).map((d, i) => reprise(i < 4 ? d : plus(d, 3), d)), chaque('2026-05-11'), '2026-06-21');
    expect(nonRecues(l, '2026-06-21')).toEqual([]);
  });
  it('le cas laissé : la dernière prélevée le vendredi vaut pour le lundi de sa semaine, et le 22 juin reste attendu', () => {
    const l = banc(semaines('2026-05-08').map((d, i) => reprise(i < 6 ? plus(d, 3) : d, d)), chaque('2026-05-11'), '2026-06-28');
    expect(repris(l, 'op-2026-06-19')).toBe('2026-06-15');
    expect(nonRecues(l, '2026-06-28')).toEqual(['2026-06-22']);
    const paye = { ...l, operations: [...l.operations, op('le-22', '2026-06-22', -800, { state: 'untreated' })] };
    expect(proposeMatches(paye, '2026-06-20', '2026-06-28').map((p) => [p.operationId, p.expectedDate])).toEqual([['le-22', '2026-06-22']]);
  });
  it('point 3 : à égale distance, la plus ancienne', () => {
    const l = banc(['2026-05-04', '2026-05-18', '2026-06-01'].map((d) => reprise(d)), { periodicity: { interval: 2, unit: 'week', anchorDate: '2026-04-27' } });
    expect(l.operations.slice(0, 3).map((o) => repris(l, o.id))).toEqual(['2026-04-27', '2026-05-11', '2026-05-25']);
  });
  it('[niveau 4] l’étape 2 ne lit pas une dernière reprise bancaire trop proche d’une autre', () => {
    // Le 12 juin, trop près du 5, ne décale pas les autres au mois suivant : chacune garde son mois.
    const l = banc([reprise('2026-05-30', le(5, 5)), reprise(le(5, 6)), reprise('2026-07-02', le(12, 6))], { periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' } }, '2026-07-20');
    expect([repris(l, 'op-2026-05-30'), repris(l, 'op-2026-06-05'), repris(l, 'op-2026-07-02')]).toEqual([le(2, 5), le(2, 6), undefined]);
  });
  it('[niveau 4] tous les 3 mois passés à tous les 4 : trois quarts d’un rythme, au calendrier', () => {
    const l = banc([reprise(le(5, 1)), reprise(le(5, 4)), reprise(le(5, 7))], { dateWindowDays: 0, periodicity: { interval: 4, unit: 'month', anchorDate: '2026-02-05' } }, '2026-07-20');
    // La plus proche du 5 avril est le 5 février, déjà pris : il ne prend rien ; le 5 juillet va au 5 juin.
    expect([repris(l, 'op-2026-01-05'), repris(l, 'op-2026-04-05'), repris(l, 'op-2026-07-05')]).toEqual(['2026-02-05', undefined, '2026-06-05']);
  });
  it('point 4 : un mois décoché, une date d’avant l’ancrage ou hors de la validité ne prennent aucune occurrence', () => {
    const l = avec(banc(), { activeFrom: '2026-02-01', activeTo: '2026-05-31', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-02-12', months: [1, 2, 4, 5, 6] } });
    expect(mois.map((m) => repris(l, `op-${le(5, m)}`))).toEqual([undefined, le(12, 2), undefined, le(12, 4), le(12, 5), undefined]);
    expect(resumptionOf(l, l.operations[2]!)!.date).toBe('2026-03-05');
    expect(nonRecues(l)).toEqual([]);
  });
  it('point 5 : un flux qui n’arrive qu’une fois, repris le 10 juin puis passé au 10 juillet, n’attend rien', () => {
    const unique = (d: ISODate): Partial<PlannedFlow> => ({ kind: 'dueDate', periodicity: { interval: 1, unit: 'month', anchorDate: d }, activeTo: d });
    for (const d of ['2026-07-10', '2027-02-17', '2026-05-10']) {
      const l = avec(banc([reprise(le(10, 6))], unique('2026-06-10')), unique(d));
      expect(repris(l, 'op-2026-06-10')).toBe(d);
    }
    const l = avec(banc([reprise(le(10, 6))], unique('2026-06-10')), unique('2026-07-10'));
    expect(prevu(l, 7)).toBe(9150);
  });
  it('un double rapprochement va ensemble, et la fin ne dépend pas de l’ordre des lignes', () => {
    const l = auJour(banc([reprise(le(5, 5)), reprise(le(6, 5), le(5, 5)), reprise(le(5, 6))]), 12);
    expect(doublesRapprochements(l).map((d) => [d.occurrence!.date, d.operations.length])).toEqual([['2026-05-12', 2]]);
    const envers = { ...l, operations: [...l.operations].reverse() };
    expect(doublesRapprochements(envers)).toEqual(doublesRapprochements(l));
  });
  it('l’opération bancaire qui reprend une saisie se lit comme une reprise directe', () => {
    const base = banc([op('banque', '2026-04-02', -800, { state: 'untreated' })], { periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-30' } });
    const saisi = applyPatchToLedger(base, correctPlannedOperation(base, 'loyer', '2026-03-30', euros(-800), '2026-04-01'));
    const saisie = saisi.operations.find((o) => o.origin === 'manual')!;
    const l = auJour(applyPatchToLedger(saisi, resumeEntry(saisi, 'banque', saisie.id)), 2);
    expect(resumptionOf(l, l.operations.find((o) => o.id === saisie.id)!)!.date).toBe('2026-04-02');
  });
});

describe('[niveau 2] #681 — partout la même chose (point 7)', () => {
  const bis = op('bis', '2026-06-12', -800, { state: 'untreated' });
  const l = auJour(banc([...mois.map((m) => reprise(le(5, m))), bis]), 12);
  it('une occurrence reprise n’est plus offerte, ni reprise, ni corrigée, ni masquée ; le refus nomme l’opération', () => {
    expect(proposeMatches(l, '2026-01-01', '2026-12-31')).toEqual([]);
    expect(offeredOperations(l, 'loyer', '2026-06-12')).toEqual([]);
    expect(offeredFlows(l, 'bis').flatMap((o) => o.occurrences.map((x) => x.date))).toEqual(['2026-07-12']);
    for (const p of [resumeOccurrence(l, 'bis', 'loyer', '2026-06-12'), correctPlannedOperation(l, 'loyer', '2026-06-12', 0, '2026-06-12')]) {
      expect(p.operations).toEqual([]);
      expect(p.refus![0]).toMatchObject({ rapprocheuse: { id: 'op-2026-06-05' } });
    }
  });
  it('défaire la reprise la rend libre', () => {
    const libre = applyPatchToLedger(l, undoResumption(l, 'op-2026-06-05'));
    expect(proposeMatches(libre, '2026-06-06', '2026-12-31').map((p) => [p.operationId, p.expectedDate])).toEqual([['bis', '2026-06-12']]);
  });
});

describe('[niveau 2] #681 — à partir de la période suivante (point 10)', () => {
  const masquee = () => {
    const base = banc();
    return applyPatchToLedger(base, hidePlannedOperation(base, 'loyer', '2026-08-05').patch);
  };
  it('le 5 août masqué, le jour passé au 12 : le 12 août l’est, et les occurrences d’avant ne changent pas', () => {
    const l = masquee();
    const r = section(l).corriger({ anchorDate: '2026-01-12' }, 'suivante');
    if (!r.ok) throw new Error(r.message);
    expect(occurrenceAnswer(l, r.openedId!, '2026-08-12')?.gesture).toBe('hidden');
    expect(l.operations.find((o) => o.amount === 0)).toMatchObject({ plannedFlowId: r.openedId, plannedDate: '2026-08-05' });
    expect(prevu(l, 8)).toBe(4350);
    expect(mois.map((m) => repris(l, `op-${le(5, m)}`))).toEqual(mois.map((m) => le(5, m)));
    expect(nonRecues(l)).toEqual([]);
  });
  it('un jour déjà changé sur place, puis une coupure : la saisie suit encore', () => {
    const l = auJour(masquee(), 12);
    const r = section(l).corriger({ anchorDate: '2026-01-20' }, 'suivante');
    if (!r.ok) throw new Error(r.message);
    expect(occurrenceAnswer(l, r.openedId!, '2026-08-20')?.gesture).toBe('hidden');
    expect([prevu(l, 8), nonRecues(l)]).toEqual([4350, []]);
  });
  it('un rythme rallongé : la saisie en trop reste à l’ancienne version, et ne masque rien à venir', () => {
    const l = masquee();
    const r = section(l).corriger({ interval: 12, anchorDate: '2026-01-12' }, 'suivante');
    if (!r.ok) throw new Error(r.message);
    expect(l.operations.find((o) => o.amount === 0)!.plannedFlowId).toBe('loyer');
  });
});

async function fichier(l: Ledger): Promise<string> {
  const store = await relie({ sqlJs: SQL });
  for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
  store.setSetting('periodStartDay', 1);
  const chemin = join(mkdtempSync(join(tmpdir(), 'tirelire-681-')), 'essai.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  return chemin;
}
async function lire(chemin: string): Promise<Ledger> {
  const store = await relie({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
  const l = store.load();
  store.close();
  return l;
}
async function jouer(...args: string[]): Promise<any> {
  if (args.at(-1) === '--valider') return jouer(...args, (await jouer(...args.slice(0, -1))).proposal);
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
  expect(code, erreur).toBe(0);
  return JSON.parse(sortie);
}

describe('[niveau 0] #681 — aucune opération n’est réécrite, quel que soit le chemin (points 8 et 9)', () => {
  it('la ligne, le budget JSON appliqué et le paquet d’une autre instance ne changent que le flux', async () => {
    const base = banc();
    const masque = applyPatchToLedger(base, hidePlannedOperation(base, 'loyer', '2026-08-05').patch);
    const parLaLigne = await fichier(masque);
    const parLeBudget = await fichier(masque);
    const parLePaquet = `${parLaLigne}.copie.sqlite`; // une autre instance du même jeu (D100)
    writeFileSync(parLePaquet, readFileSync(parLaLigne));
    const avant = await lire(parLaLigne);
    await jouer('corriger-flux', parLaLigne, '--date', LE_20, '--flux', 'loyer', '--jour', '12', '--vaut', 'aussi-le-passe', '--valider');
    const { budget } = await jouer('budget', parLeBudget, '--date', LE_20);
    const json = `${parLeBudget}.json`;
    writeFileSync(json, JSON.stringify(budget).replaceAll('2026-01-05', '2026-01-12'));
    await jouer('appliquer-budget', parLeBudget, '--budget', json, '--date', LE_20, '--valider');
    for (const chemin of [parLaLigne, parLePaquet]) await relierLeFichier(chemin);
    const { bundle } = await jouer('faire-paquet', parLaLigne);
    await jouer('recevoir-paquet', parLePaquet, '--paquet', bundle, '--valider');
    for (const chemin of [parLaLigne, parLeBudget, parLePaquet]) {
      const l = await lire(chemin);
      expect(loyer(l).periodicity.anchorDate).toBe('2026-01-12');
      expect(l.operations).toEqual(avant.operations);
      expect(reel(l)).toBe(reel(avant));
      expect([nonRecues(l), soldes(l)]).toEqual([[], [5150, 4350, 4350]]);
      expect(l.operations.map((o) => repris(auJour(l, 5), o.id))).toEqual(avant.operations.map((o) => repris(avant, o.id)));
    }
  });
});

describe('[niveau 1] #681 — la ligne de commande lit la même chose (points 7 et 8)', () => {
  it('montre l’occurrence reprise à sa nouvelle date, et aucune non reçue', async () => {
    const chemin = await fichier(auJour(banc(), 12));
    const avant = readFileSync(chemin);
    const { resumption, operation } = await jouer('operation', chemin, '--date', LE_20, '--operation', 'op-2026-06-05');
    expect([resumption.date, operation.plannedDate]).toEqual(['2026-06-12', '2026-06-12']);
    expect(readFileSync(chemin).equals(avant)).toBe(true);
    expect(nonRecues(await lire(chemin))).toEqual([]);
  });
});
