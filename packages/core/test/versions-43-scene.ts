/**
 * La scène des harnais de #43 : trois versions successives (`versions-simulees.ts`), ce que seule la récente comprend, et
 * les trois voies de la synchronisation. Données inventées (D84).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { LedgerStore, StoreOptions } from '../src/index.js';
import { signe } from './salon-d-essai.js';
import { version, type Version } from './versions-simulees.js';

const HEURE = Date.UTC(2026, 0, 10, 8);
export let SQL: SqlJsStatic;
export let ancienne: Version;
export let intermediaire: Version;
export let recente: Version;

/** Charge les trois versions ; à passer à `beforeAll`. */
export async function preparer(): Promise<void> {
  SQL = await initSqlJs();
  ancienne = await version('rien');
  intermediaire = await version('une partie');
  recente = await version('tout');
}

let t = 0;
export const now = () => HEURE + 1000 * t++;
export const ouvrir = (v: Version, opts: StoreOptions = {}) => v.relie({ sqlJs: SQL, now, ...opts });
export const poser = (s: LedgerStore, cle: string, ligne: Record<string, unknown>) => s.upsert(cle as never, ligne as never);

export const DIVISEE = 'op-divisee';
/** Ce que seule la récente comprend, partout où D100 en réserve. */
export function remplir(s: LedgerStore): void {
  poser(s, 'persons', { id: 'p1', name: 'Alix' });
  poser(s, 'persons', { id: 'p2', name: 'Noé' });
  poser(s, 'accounts', { id: 'livret', name: 'Livret', kind: 'epargne', personId: 'p1', offBank: true, linkedDatasetId: '11111111-1111-4111-8111-111111111111', linkedPersonId: 'x' });
  poser(s, 'categories', { id: 'cat', name: 'Courses', nature: 'expense' });
  poser(s, 'tirelires', { id: 'tir', name: 'Vacances', placement: [], openingBalances: [], openingDate: '2026-01-01', personId: 'p2' });
  poser(s, 'splits', { id: 's1', parts: [{ personId: 'p1', weight: 1 }, { personId: 'p2', weight: 2 }], tirelireId: 'tir', activeFrom: '2026-01-01' });
  poser(s, 'automations', { id: 'auto', name: 'Règle', selection: { labelPattern: 'ACHAT' }, rank: 'm', action: { personId: 'p1', allocation: [{ categoryId: 'cat', personId: 'p1', share: { kind: 'percent', pct: 40 } }, { categoryId: 'cat', personId: 'p2', share: { kind: 'variable' } }] } });
  poser(s, 'plannedFlows', { id: 'flux', name: 'Box', kind: 'fixedCharge', amount: -3000, accountId: 'acc-principal', periodicity: { unit: 'month', interval: 1, anchorDate: '2026-02-05' }, dateWindowDays: 3, action: { personId: 'p2', allocation: [{ categoryId: 'cat', personId: 'p1', share: { kind: 'fixed', amount: -1000 } }, { share: { kind: 'variable' } }] } });
  s.setSetting('datasetName' as never, 'Maison' as never);
  for (const id of [DIVISEE, 'op-simple']) poser(s, 'operations', { id, accountId: 'acc-principal', origin: 'imported', date: '2026-01-05', label: 'ACHAT', normalizedLabel: 'ACHAT', amount: -3000, state: 'reconciled' });
  poser(s, 'subOperations', { id: 'part-1', operationId: DIVISEE, categoryId: 'cat', share: { kind: 'fixed', amount: -1000 }, personId: 'p1' });
  poser(s, 'subOperations', { id: 'part-2', operationId: DIVISEE, share: { kind: 'variable' }, personId: 'p2' });
  poser(s, 'subOperations', { id: 'part-3', operationId: 'op-simple', categoryId: 'cat', share: { kind: 'variable' } });
}

/** Toutes les lignes, à plat, sans les vides, horloge comprise : l'état d'une instance, quelle que soit sa version. */
export const etat = (s: LedgerStore) =>
  [...s.allRows()].filter((r) => r.hlc).map((r) => ({ t: r.t, id: r.id, hlc: r.hlc, v: Object.fromEntries(Object.entries(r.v).filter(([, x]) => x !== null).sort(([a], [b]) => (a < b ? -1 : 1))) })).sort((a, b) => (`${a.t} ${a.id}` < `${b.t} ${b.id}` ? -1 : 1));
export const ligne = (s: LedgerStore, table: string, id: string) => [...s.allRows()].find((r) => r.t === table && r.id === id)!;
export const refus = (e: unknown) => ({ name: (e as Error).name, reason: (e as { reason?: string }).reason, message: (e as Error).message });
export const essayer = async (f: () => unknown): Promise<ReturnType<typeof refus> | undefined> => {
  try {
    await f();
    return undefined;
  } catch (e) {
    return refus(e);
  }
};

type Voie = (a: [LedgerStore, Version], b: [LedgerStore, Version]) => Promise<{ conflicts: unknown[] }>;
export const paquet = async (de: LedgerStore, v: Version) => (await v.coeur.makeBundleFile(de)).text;
export const fichier: Voie = async ([a, va], [b, vb]) => {
  const r1 = await vb.coeur.receiveBundleFile(b, await paquet(a, va));
  const r2 = await va.coeur.receiveBundleFile(a, await paquet(b, vb));
  return { conflicts: [...r1.conflicts, ...r2.conflicts] };
};
export const direct: Voie = async ([a, va], [b, vb]) => {
  const [ta, tb] = va.coeur.memoryTransportPair();
  const [r1, r2] = await Promise.all([va.coeur.runSync(a, ta), vb.coeur.runSync(b, tb)]);
  return { conflicts: [...r1.conflicts, ...r2.conflicts] };
};
/** Un salon du relais : ce que chacun y dépose, l'autre le lit à son tour, trois fois, le temps des demandes. */
export const relais = (salon: Array<{ id: number; signed: unknown }> = []): Voie => async ([a, va], [b, vb]) => {
  const conflicts: unknown[] = [];
  const passer = (s: LedgerStore, v: Version) => {
    conflicts.push(...v.coeur.receiveDeposits(s, salon.filter((d) => d.id > v.coeur.lastDepositRead(s)) as never).conflicts);
    const m = v.coeur.nextDeposit(s);
    if (m) {
      salon.push({ id: salon.length + 1, signed: signe(s, m.message) });
      m.accepted(salon.length);
    }
  };
  for (let i = 0; i < 4; i++) (passer(a, va), passer(b, vb));
  return { conflicts };
};

/** Le fichier d’une instance, changé par SQL. */
export function modifie(s: LedgerStore, f: (db: Database) => void): Uint8Array {
  const db = new SQL.Database(s.export());
  f(db);
  const octets = db.export();
  db.close();
  return octets;
}

/** Une ancienne qui a reçu de la récente tout ce que `remplir` pose. */
export async function chezLAncienne(): Promise<LedgerStore> {
  const r = await ouvrir(recente);
  remplir(r);
  const a = await ouvrir(ancienne);
  await fichier([r, recente], [a, ancienne]);
  return a;
}

/** Fait `f` dans un dossier neuf, avec de quoi lancer la ligne de commande d'une version ; `ecrire` propose, puis valide. */
export async function enLigneDeCommande(f: (dossier: string, ecrire: (v: Version, args: string[]) => Promise<Record<string, unknown>>, lancer: (v: Version, args: string[]) => Promise<string>) => Promise<void>): Promise<void> {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-43-'));
  const lancer = async (v: Version, args: string[]) => {
    let texte = '';
    const noter = (x: string) => void (texte += x);
    const code = await v.executer(args, { cwd: dossier, sortie: noter, erreur: noter });
    if (code !== 0) throw new Error(texte);
    return texte;
  };
  const ecrire = async (v: Version, args: string[]) => {
    const { proposal } = JSON.parse(await lancer(v, args)) as { proposal: string };
    return JSON.parse(await lancer(v, [...args, '--valider', proposal])) as Record<string, unknown>;
  };
  try {
    await f(dossier, ecrire, lancer);
  } finally {
    rmSync(dossier, { recursive: true });
  }
}

/** Une opération importée du 5 janvier, à −30 €. */
export const operation = (id: string, plus: Record<string, unknown> = {}) => ({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-01-05', label: id.toUpperCase(), normalizedLabel: id.toUpperCase(), amount: -3000, state: 'reconciled', ...plus });
/** Les parts vivantes d'une opération : catégorie, personne, genre de répartition. */
export const parts = (s: LedgerStore, op: string) =>
  etat(s).filter((x) => x.t === 'sub_operations' && x.v['operation_id'] === op && !x.v['deleted_at']).map((x) => [x.v['category_id'] ?? null, x.v['person_id'] ?? null, JSON.parse(x.v['share'] as string).kind]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
/** Ce que la récente écrit, tel que l'ancienne le reçoit. */
export async function recu(ecrire: (r: LedgerStore) => void): Promise<LedgerStore> {
  const r = await ouvrir(recente);
  remplir(r);
  r.remove('automations', 'auto');
  r.remove('operations', 'op-simple');
  r.remove('operations', DIVISEE);
  poser(r, 'categories', { id: 'autre', name: 'Loisirs', nature: 'expense' });
  ecrire(r);
  const a = await ouvrir(ancienne);
  await fichier([r, recente], [a, ancienne]);
  return a;
}
