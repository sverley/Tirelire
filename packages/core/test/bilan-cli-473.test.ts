/**
 * Tests du codeur de #473, point 10 (I12) : « Où j’en suis » et « À ajuster » par la ligne de commande, à la même date de
 * lecture et pour la même période, avec les fonctions du cœur que l’écran appelle (D89, principe 13) ; et les corrections
 * d’une opération prévue, là où « Où j’en suis » les offre, période en cours comprise. L’exemple, et des données inventées (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  bilanPeriods,
  exampleLedger,
  movementCorrection,
  readDetectedSeries,
  readSituation,
  readTirelireProposals,
  readToAdjust,
  remainingToTransfer,
  type Ledger,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATES = ['2026-09-06', '2026-09-25', '2026-10-15'];

async function jouer(args: string[], cwd = tmpdir()) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** Ce que le cœur rend, que la lecture contient, aux noms et aux gestes près qu’elle ajoute à côté. */
const contient = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(contient) : typeof v === 'object' && v !== null ? expect.objectContaining(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, contient(x)]))) : v;

/** L’exemple, sans la réponse au manque de la taxe foncière, et un prélèvement mensuel que le budget ne porte pas : une série ; une catégorie sans tirelire, dépensée chaque mois : une tirelire proposée. */
async function fabrique(): Promise<{ dossier: string; ledger: Ledger }> {
  const l = exampleLedger();
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS)
    for (const row of l[key] as Array<{ id: string }>) if (key !== 'shortfallAnswers' && row.id !== 'op-lissage-tf' && (row as { operationId?: string }).operationId !== 'op-lissage-tf') store.upsert(key, row as never);
  for (let m = 3; m <= 9; m++)
    store.upsert('operations', { id: `op-assur-${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-0${m}-03`, label: 'PRLV ASSURANCE INVENTEE', normalizedLabel: 'PRLV ASSURANCE INVENTEE', amount: -3150, state: 'untreated' });
  store.upsert('categories', { id: 'cat-jardin', name: 'Jardin inventé', nature: 'expense' });
  for (let m = 3; m <= 9; m++) {
    store.upsert('operations', { id: `op-jardin-${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-0${m}-1${m}`, label: `CARTE JARDIN ${'abcdefghij'[m]}`, normalizedLabel: `CARTE JARDIN ${'ABCDEFGHIJ'[m]}`, amount: -4000 - m * 700, state: 'untreated' });
    store.upsert('subOperations', { id: `op-jardin-${m}-s`, operationId: `op-jardin-${m}`, categoryId: 'cat-jardin', share: { kind: 'variable' } });
  }
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-473-'));
  writeFileSync(join(dossier, 'budget.sqlite'), store.export());
  const ledger = store.load();
  store.close();
  return { dossier, ledger };
}
const f = await fabrique();
const CAS = [
  { nom: 'l’exemple', source: ['--exemple'], cwd: tmpdir(), ledger: exampleLedger() },
  { nom: 'un fichier fabriqué', source: ['budget.sqlite'], cwd: f.dossier, ledger: f.ledger },
];

describe('[niveau 4] #473 · point 10 — « Où j’en suis » par la ligne de commande', () => {
  for (const k of CAS)
    it(`${k.nom} : pour chacune des quatre périodes, ce que readSituation rend à l’écran`, async () => {
      for (const date of DATES) {
        const periodes = bilanPeriods(k.ledger, date);
        for (const [i, p] of periodes.entries()) {
          const r = await jouer(['situation', ...k.source, '--date', date, ...(i ? ['--periode', p.end] : [])], k.cwd);
          expect(r.code, r.erreur).toBe(0);
          const d = r.json();
          const s = readSituation(k.ledger, p, date);
          expect(d['periods']).toEqual(enJson(periodes));
          expect(d['period'].key).toBe(p.key);
          expect(d['forecast'].accounts).toEqual(contient(enJson(s.forecast.accounts)));
          expect(d['forecast'].tirelires).toEqual(contient(enJson(s.forecast.tirelires)));
          expect(d['held'].map((h: any) => [h.needId, h.needName, h.held])).toEqual(s.plan.lines.map((l) => [l.needId, l.name, l.held]));
          expect(d['principalUnallocated']).toBe(s.principalUnknown ? null : s.principalUnallocated);
          expect(d['missing']).toEqual(contient(enJson(s.missing)));
          expect(d['standingOrders'].map((o: any) => [o.accountId, o.occurrences.length])).toEqual(s.plan.transfers.filter((t) => t.occurrences?.length).map((t) => [t.accountId, t.occurrences!.length]));
        }
      }
    });

  it('une date hors des quatre périodes de l’écran : mal appelée, code 2', async () => {
    for (const p of ['2026-08-10', '2027-03-01']) expect((await jouer(['situation', '--exemple', '--date', DATES[0]!, '--periode', p])).code).toBe(2);
  });
});

describe('[niveau 4] #473 · point 10 — « À ajuster » par la ligne de commande', () => {
  for (const k of CAS)
    it(`${k.nom} : ce que readToAdjust rend à l’écran, le nombre de points compris, séries et tirelires proposées comptées`, async () => {
      for (const date of DATES) {
        const r = await jouer(['a-ajuster', ...k.source, '--date', date], k.cwd);
        expect(r.code, r.erreur).toBe(0);
        const d = r.json();
        const a = readToAdjust(k.ledger, date);
        const series = readDetectedSeries(k.ledger, date).series;
        expect(d['count']).toBe(a.count + series.length + readTirelireProposals(k.ledger, date).proposals.length);
        expect(d['tirelires'].map((x: any) => [x.key, x.kind, x.tirelire.name, x.amount])).toEqual(readTirelireProposals(k.ledger, date).proposals.map((x) => [x.key, x.kind, x.tirelire.name, x.amount]));
        expect(d['series']).toHaveLength(series.length);
        expect(d['dueDates'].map((x: any) => [x.needId, x.dueDate, x.amount, !!x.answer])).toEqual(a.dueDates.map((x) => [x.needId, x.dueDate, x.amount, !!x.answer]));
        expect(d['shortfalls'].map((x: any) => [x.kind, x.accountId ?? x.tirelireId, x.accountName ?? x.tirelireName, x.period.key, x.amount, x.date, x.recurs])).toEqual(a.shortfalls.map((x) => [x.kind, x.id, x.name, x.period.key, x.amount, x.date, x.recurs]));
        expect(d['proposals'].map((x: any) => x.message)).toEqual(a.proposals.map((x) => x.message));
        expect(d['warnings'].map((x: any) => [x.message, x.period.key])).toEqual(a.warnings.map((x) => [x.message, x.period.key]));
        expect(d['transfers'].netOut).toBe(a.transfers.netOut);
        expect(d['transfers'].otherGaps).toEqual(contient(enJson(a.transfers.otherGaps)));
        expect(d['transfers'].accounts.map((t: any) => [t.accountId, t.exceptional, t.settlement, t.surplus, t.remaining.map((x: any) => x.amount)])).toEqual(
          a.transfers.accounts.map((t) => [t.accountId, t.exceptional, t.settlement, t.surplus, t.breakdown.flatMap((b) => remainingToTransfer(t, b.tirelireId)?.amount ?? [])]),
        );
      }
    });

  it('le fichier fabriqué porte une série, une échéance sans réponse et une tirelire proposée', async () => {
    const d = (await jouer(['a-ajuster', 'budget.sqlite', '--date', '2026-09-25'], f.dossier)).json();
    expect(d['series'].length).toBeGreaterThan(0);
    expect(d['tirelires'].length).toBeGreaterThan(0);
    expect(d['dueDates'].some((x: any) => !x.answer && x.gestures.length)).toBe(true);
  });
});

describe('[niveau 4] #473 · points 2 et 10 — corriger une opération prévue de la période en cours', () => {
  it('ce que « Où j’en suis » offre de corriger dans la période en cours se corrige par la commande, à cette période', async () => {
    const date = '2026-09-06';
    const [enCours] = bilanPeriods(f.ledger, date);
    const m = readSituation(f.ledger, enCours!, date).forecast.accounts.flatMap((a) => a.movements).find((x) => movementCorrection(f.ledger, x).correctable)!;
    expect(m).toBeDefined();
    const r = await jouer(['corriger-prevue', 'budget.sqlite', '--date', date, '--flux', m.flowId!, '--occurrence', m.date, '--periode', date, '--masquer'], f.dossier);
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()['changes'].length).toBeGreaterThan(0);
    const passee = await jouer(['corriger-prevue', 'budget.sqlite', '--date', date, '--flux', m.flowId!, '--occurrence', m.date, '--periode', '2026-08-10', '--masquer'], f.dossier);
    expect(passee.code).toBe(1);
  });
});
