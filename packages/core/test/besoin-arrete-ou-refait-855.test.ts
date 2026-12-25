// Tests du codeur de #855 : un besoin révisé d'un côté et arrêté ou refait de l'autre. Données inventées (D84).
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  TirelireSection,
  alive,
  brouillonDUnBudget,
  budgetDefiniEnJson,
  budgetPeriodContaining,
  cibleDuBrouillon,
  ecrireDansLeBrouillon,
  exampleLedger,
  fichierAEnregistrer,
  memoryTransportPair,
  needPanelFields,
  nouveauBrouillon,
  reviseNeed,
  runSync,
  saveNeedPanel,
  uuidv7,
  validerLeBrouillon,
  type Conflict,
  type LedgerStore,
  type Need,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const LE_20 = '2026-01-20';
const EAU = '019a0000-0000-7000-8000-00000000ea00';
let temps = Date.UTC(2026, 0, 20);
const now = () => (temps += 1000);

function base(s: LedgerStore, kind: Need['kind'] = 'recurring'): void {
  for (const x of exampleLedger().accounts) s.upsert('accounts', x);
  s.upsert('tirelires', { id: 'eau', name: 'Eau', placement: [], openingBalances: [], openingDate: '2025-12-01' });
  s.upsert('needs', { id: EAU, tirelireId: 'eau', kind, amount: 6000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 1 });
}
async function direct(a: LedgerStore, b: LedgerStore): Promise<Conflict[]> {
  const [x, y] = memoryTransportPair();
  const r = await Promise.all([runSync(a, x), runSync(b, y)]);
  return r.flatMap((e) => e.conflicts);
}
async function deux(kind?: Need['kind']): Promise<[LedgerStore, LedgerStore]> {
  const a = await relie({ sqlJs: SQL, siteId: 'a', now });
  const b = await relie({ sqlJs: SQL, siteId: 'b', now });
  base(a, kind);
  await direct(a, b);
  return [a, b];
}
const section = (s: LedgerStore) =>
  new TirelireSection({
    get ledger() {
      return s.load();
    },
    asOf: LE_20,
    upsert: (k: never, row: never) => s.upsert(k, row),
    remove: (k: never, id: string) => s.remove(k, id),
    newId: () => uuidv7(),
    mainAccountId: () => exampleLedger().accounts[0]!.id,
    periodStart: () => budgetPeriodContaining(LE_20, s.load().settings.periodStartDay).start,
  } as never);
const besoin = (s: LedgerStore, id = EAU) => alive(s.load().needs).find((n) => n.id === id)!;
/** Ce qui vaut à partir de février. */
const fevrier = (s: LedgerStore) => alive(s.load().needs).filter((n) => !n.activeTo || n.activeTo >= '2026-02-01');
const montants = (s: LedgerStore) => fevrier(s).map((n) => n.amount);

function reviser(s: LedgerStore, amount: number): string {
  const { closed, opened } = reviseNeed(s.load(), besoin(s), LE_20);
  s.upsert('needs', closed);
  s.upsert('needs', { ...opened, amount });
  return opened.id;
}
const arreter = (s: LedgerStore) => expect(section(s).removeNeed(besoin(s), 'arreter')).toMatchObject({ ok: true });
const poserLaFin = (s: LedgerStore) => {
  const n = besoin(s);
  const r = saveNeedPanel(n, { ...needPanelFields(n, LE_20), activeTo: budgetPeriodContaining(LE_20, s.load().settings.periodStartDay).end });
  if (!r.ok) throw new Error(r.message);
  expect(section(s).saveNeedRow(n, r.row)).toMatchObject({ ok: true });
};
function rouvrir(s: LedgerStore): void {
  const { activeTo: _fin, ...rouvert } = besoin(s);
  s.upsert('needs', rouvert);
}
function conflitVuEtEtatCommun(a: LedgerStore, b: LedgerStore, conflits: Conflict[], attendu: number[]): void {
  for (const s of [a, b]) expect(montants(s)).toEqual(attendu);
  expect(conflits.map((c) => c.table)).toContain('needs');
}

const ARRETS = { '« arrêter » à la suppression': arreter, 'la date de fin du panneau': poserLaFin };

describe.each(Object.entries(ARRETS))('[niveau 4] #855 · %s', (_nom, stop) => {
  it('révisé puis arrêté : arrêté, conflit montré (point 1)', async () => {
    const [a, b] = await deux();
    reviser(a, 7000);
    stop(b);
    conflitVuEtEtatCommun(a, b, await direct(a, b), []);
  });
  it('arrêté puis révisé : 70 €, conflit montré (point 1)', async () => {
    const [a, b] = await deux();
    stop(b);
    reviser(a, 7000);
    conflitVuEtEtatCommun(a, b, await direct(a, b), [7000]);
  });
  it('arrêté des deux côtés : sans conflit (point 3)', async () => {
    const [a, b] = await deux();
    stop(a);
    stop(b);
    expect(await direct(a, b)).toEqual([]);
    for (const s of [a, b]) expect(montants(s)).toEqual([]);
  });
  it('arrêter, rouvrir, réviser d’un côté, réviser de l’autre : un seul besoin (point 5)', async () => {
    const [a, b] = await deux();
    stop(a);
    rouvrir(a);
    reviser(a, 7500);
    reviser(b, 8000);
    conflitVuEtEtatCommun(a, b, await direct(a, b), [8000]);
  });
});

describe('[niveau 4] #855 · refaire une révision', () => {
  it.each([true, false])('supprimée puis refaite à 75 €, l’autre à 80 € (avant : %s) : un seul besoin (point 4)', async (autreAvant) => {
    const [a, b] = await deux();
    if (autreAvant) reviser(b, 8000);
    const premiere = reviser(a, 7000);
    a.remove('needs', premiere);
    rouvrir(a);
    expect(reviser(a, 7500)).toBe(premiere);
    if (!autreAvant) reviser(b, 8000);
    const conflits = await direct(a, b);
    conflitVuEtEtatCommun(a, b, conflits, [autreAvant ? 7500 : 8000]);
    expect([...new Set(conflits.flatMap((c) => [c.kept.v['amount'], c.discarded.v['amount']]))].sort()).toEqual([7500, 8000]);
  });
  it('une suite vivante n’est ni supprimée ni remplacée par un arrêt de l’ancien besoin (point 6)', async () => {
    const [a] = await deux();
    const suite = reviser(a, 7000);
    rouvrir(a);
    arreter(a);
    expect(besoin(a, suite)).toMatchObject({ amount: 7000, activeFrom: '2026-02-01' });
  });
});

describe('[niveau 4] #855 · dans l’assistant', () => {
  /** Le brouillon où « Eau » est arrêté, tel quel ou enregistré en budget JSON puis repris. */
  function arrete(a: LedgerStore, repris: boolean) {
    const projet = a.load();
    const b = nouveauBrouillon(projet);
    expect(new TirelireSection(cibleDuBrouillon(projet, b, LE_20, () => uuidv7())).removeNeed(besoin(a), 'arreter')).toMatchObject({ ok: true });
    if (!repris) return b;
    const lu = brouillonDUnBudget(projet, JSON.stringify(budgetDefiniEnJson(fichierAEnregistrer(projet, b))));
    if (!lu.ok) throw new Error(lu.message);
    return lu.brouillon;
  }
  it.each([false, true])('arrêter puis valider (brouillon enregistré et repris : %s) écrit les mêmes lignes que le geste direct, et montre le conflit', async (repris) => {
    const [a, b] = await deux();
    const [temoin] = await deux();
    arreter(temoin);
    validerLeBrouillon(a, a.load(), arrete(a, repris));
    expect(a.load().needs).toEqual(temoin.load().needs);
    expect(a.load().needs).toHaveLength(2);
    reviser(b, 7000);
    conflitVuEtEtatCommun(a, b, await direct(a, b), [7000]);
  });
  it('une suite révisée dans le projet pendant que le brouillon attend n’est pas supprimée (point 6)', async () => {
    const [a] = await deux();
    const b = arrete(a, false);
    const suite = reviser(a, 7000);
    validerLeBrouillon(a, a.load(), b);
    expect(besoin(a, suite)).toMatchObject({ amount: 7000 });
  });
  it('arrêter, rouvrir, valider n’écrit aucune ligne', async () => {
    const [a] = await deux();
    const projet = a.load();
    const b = arrete(a, false);
    ecrireDansLeBrouillon(b, 'needs', besoin(a));
    validerLeBrouillon(a, projet, b);
    expect(a.load().needs).toEqual(projet.needs);
  });
});
