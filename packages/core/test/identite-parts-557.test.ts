/**
 * #557 — L'identité des parts que l'application établit à la place de l'utilisateur (D09, amendé par
 * #557) : deux instances qui importent le même relevé, ou appliquent le même automatisme à la même
 * opération, écrivent les mêmes parts, et convergent sans conflit ni part en double (D27, D58, I8).
 * Tests du codeur ; données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  applyAutomations,
  applyBulkAction,
  applyMatch,
  comptesOfx,
  correctPlannedOperation,
  countedLines,
  ecrireImport,
  ecritureImport,
  editDivision,
  exampleLedger,
  exportBundleFor,
  importBundle,
  indexLedger,
  lireReleve,
  liveSubOperations,
  memoryTransportPair,
  partKey,
  preparerReleve,
  runSync,
  tirelireBalance,
  undoResumption,
  type Automation,
  type Ledger,
  type Operation,
  type Patch,
  type SubOperation,
} from '../src/index.js';

const SQL = await initSqlJs();
const COMPTE = '0001234567';
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** L'automatisme du point 1, c : la librairie, une part fixe pour les enfants, le reste à l'alimentation. */
const LIBRAIRIE: Automation = {
  id: 'auto-librairie',
  selection: { labelPattern: 'LIBRAIRIE' },
  action: { state: 'reconcile', allocation: [{ categoryId: 'cat-enfants', share: { kind: 'fixed', amount: -1000 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }] },
  rank: 'm',
};

function poser(store: LedgerStore, p: Patch | { operations: Operation[]; subOperations: SubOperation[]; removedSubOperations?: string[] }): void {
  for (const o of p.operations) store.upsert('operations', o);
  for (const s of p.subOperations) store.upsert('subOperations', s);
  for (const id of p.removedSubOperations ?? []) store.remove('subOperations', id);
}

/**
 * La base partagée avant l'import : l'exemple ; l'échéance du prêt ventilée par son flux en une part
 * fixe et la variable (point 1, a) ; l'occurrence de novembre de la CAF corrigée par une saisie
 * ventilée sur deux niveaux (point 1, b) ; l'automatisme de la librairie (point 1, c).
 */
async function base({ automatisme = true } = {}): Promise<Uint8Array> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) s.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) s.upsert(key, row);
  const credit = s.load().plannedFlows.find((f) => f.id === 'flow-credit')!;
  s.upsert('plannedFlows', { ...credit, action: { allocation: [{ categoryId: 'cat-assurance', share: { kind: 'fixed', amount: -5000 } }, { categoryId: 'cat-logement', share: { kind: 'variable' } }] } });
  const caf = s.load().plannedFlows.find((f) => f.id === 'flow-caf')!;
  s.upsert('plannedFlows', { ...caf, labelPattern: 'CAF' });
  const p = correctPlannedOperation(s.load(), 'flow-caf', '2026-11-05', 10000, '2026-11-06');
  const saisie = p.operations[0]!;
  s.upsert('operations', { ...saisie, id: 'saisie-caf' });
  const haut: SubOperation = { id: 'sub-caf', operationId: 'saisie-caf', categoryId: 'cat-alloc', share: { kind: 'variable' } };
  s.upsert('subOperations', haut);
  s.upsert('subOperations', { id: 'sub-caf-enfants', operationId: 'saisie-caf', parentId: 'sub-caf', tirelireId: 'env-enfants', share: { kind: 'fixed', amount: 3000 } });
  s.upsert('subOperations', { id: 'sub-caf-reste', operationId: 'saisie-caf', parentId: 'sub-caf', share: { kind: 'variable' } });
  if (automatisme) s.upsert('automations', LIBRAIRIE);
  const o = s.export();
  s.close();
  return o;
}

function ofx(lignes: Array<[string, string, string]>): string {
  const l = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', `<ACCTID>${COMPTE}`, '</BANKACCTFROM>', '<BANKTRANLIST>'];
  for (const [date, lib, montant] of lignes) l.push('<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${date}`, `<TRNAMT>${montant}`, `<NAME>${lib}`, '</STMTTRN>');
  l.push('</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>');
  return l.join('\r\n');
}
const RELEVE = ofx([
  ['20261105', 'ECHEANCE PRET 11', '-950.00'],
  ['20261105', 'VIR CAF NOVEMBRE', '100.00'],
  ['20261115', 'CARTE LIBRAIRIE', '-24.90'],
  ['20261116', 'CB MAGASIN', '-30.00'],
]);

/** L'enchaînement de l'import, par les fonctions du cœur que l'écran Import et la ligne de commande partagent. */
async function importer(store: LedgerStore, releve = RELEVE): Promise<void> {
  const lu = await lireReleve(new TextEncoder().encode(releve), 'releve.ofx');
  if (lu.format !== 'ofx') throw new Error('OFX attendu');
  const ledger = store.load();
  const c = comptesOfx(ledger, lu.lecture);
  const comptes = { ...c.comptes, [COMPTE]: 'acc-principal' };
  const p = preparerReleve(ledger, { ofx: lu.lecture, comptes });
  if (!p.ok) throw new Error(p.message);
  ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, comptes, remember: c.remember }));
}

/** Les parts vivantes, par opération, rangées par identifiant. */
function parts(l: Ledger): Map<string, SubOperation[]> {
  const m = new Map<string, SubOperation[]>();
  for (const s of liveSubOperations(l.subOperations)) m.set(s.operationId, [...(m.get(s.operationId) ?? []), s]);
  for (const v of m.values()) v.sort((a, b) => a.id.localeCompare(b.id));
  return m;
}
const sansHorloge = (m: Map<string, SubOperation[]>) => JSON.stringify([...m].sort(([a], [b]) => a.localeCompare(b)));

/** Le solde de chaque tirelire et le total de chaque catégorie. */
function soldes(l: Ledger): { tirelires: Record<string, number>; categories: Record<string, number> } {
  const idx = indexLedger(l);
  const tirelires = Object.fromEntries(alive(l.tirelires).map((t) => [t.id, tirelireBalance(t, idx, '2026-12-31')]));
  const categories: Record<string, number> = {};
  const subs = liveSubOperations(l.subOperations);
  for (const op of alive(l.operations)) for (const line of countedLines(op, subs)) if (line.categoryId) categories[line.categoryId] = (categories[line.categoryId] ?? 0) + line.amount;
  return { tirelires, categories };
}

async function verifie(s: LedgerStore): Promise<void> {
  const v = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
  v.close();
}

async function deuxInstances(octets: Uint8Array) {
  const a = await LedgerStore.create({ sqlJs: SQL, bytes: octets, siteId: 'appareil-a', verifier: true });
  const b = await LedgerStore.create({ sqlJs: SQL, bytes: octets, siteId: 'appareil-b', verifier: true });
  return { a, b };
}

/** L'échange des paquets dans les deux sens, par fichier ; rend les conflits. */
function parFichier(a: LedgerStore, b: LedgerStore) {
  const deA = JSON.parse(JSON.stringify(exportBundleFor(a, undefined, 'A')));
  const deB = JSON.parse(JSON.stringify(exportBundleFor(b, undefined, 'B')));
  return [...importBundle(b, deA).conflicts, ...importBundle(a, deB).conflicts];
}
async function enDirect(a: LedgerStore, b: LedgerStore) {
  const [ta, tb] = memoryTransportPair();
  const [ra, rb] = await Promise.all([runSync(a, ta), runSync(b, tb)]);
  return [...ra.conflicts, ...rb.conflicts];
}

/** Les constats du point 1 après l'échange. */
async function convergent(a: LedgerStore, b: LedgerStore, echange: (a: LedgerStore, b: LedgerStore) => unknown) {
  const avantA = a.load();
  const avantB = b.load();
  expect(sansHorloge(parts(avantA))).toBe(sansHorloge(parts(avantB)));
  const conflits = await echange(a, b);
  expect(conflits).toEqual([]);
  await verifie(a);
  await verifie(b);
  for (const s of [a, b]) {
    const l = s.load();
    expect(sansHorloge(parts(l))).toBe(sansHorloge(parts(avantA)));
    expect(soldes(l)).toEqual(soldes(avantA));
  }
  expect(soldes(avantA)).toEqual(soldes(avantB));
}

const opDe = (l: Ledger, label: RegExp) => alive(l.operations).find((o) => o.origin === 'imported' && label.test(o.label))!;

describe('[niveau 4] #557 · 1. le même relevé, importé sur deux instances', () => {
  for (const [nom, echange] of [
    ['par fichier', parFichier],
    ['en direct, par le protocole', enDirect],
  ] as const) {
    it(`${nom} : le fichier de chaque instance est accepté, les mêmes parts, sans conflit, les mêmes soldes`, async () => {
      const { a, b } = await deuxInstances(await base());
      await importer(a);
      await importer(b);
      const l = a.load();
      const p = parts(l);
      // a. le prêt, rapproché d'office, ventilé par son flux : une part fixe et la variable.
      const pret = opDe(l, /PRET/);
      expect(pret.plannedFlowId).toBe('flow-credit');
      expect(p.get(pret.id)!.map((s) => s.share.kind).sort()).toEqual(['fixed', 'variable']);
      expect(p.get(pret.id)!.map((s) => s.id).sort()).toEqual([partKey(pret.id, 0), partKey(pret.id, 1)].sort());
      // b. la CAF reprend la saisie qui corrigeait l'occurrence : sa ventilation, sur deux niveaux.
      const caf = opDe(l, /CAF/);
      expect(caf.resumedOperationId).toBe('saisie-caf');
      expect(p.get(caf.id)!).toHaveLength(3);
      expect(p.get(caf.id)!.filter((s) => s.parentId)).toHaveLength(2);
      expect(p.get(caf.id)!.find((s) => !s.parentId)!.id).toBe(partKey(caf.id, 'sub-caf'));
      // c. la librairie, classée par l'automatisme : une part fixe et la variable.
      const lib = opDe(l, /LIBRAIRIE/);
      expect(p.get(lib.id)!.map((s) => s.share.kind).sort()).toEqual(['fixed', 'variable']);
      await convergent(a, b, echange);
      a.close();
      b.close();
    });
  }
});

describe('[niveau 4] #557 · 2. un automatisme appliqué des deux côtés', () => {
  it('une opération sans part et l\'automatisme, reçus des deux côtés, appliqués sans se voir : les constats du point 1', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: await base({ automatisme: false }), siteId: 'fabrique' });
    s.upsert('operations', { id: 'op_librairie', accountId: 'acc-principal', origin: 'imported', date: '2026-11-15', label: 'CARTE LIBRAIRIE', normalizedLabel: 'LIBRAIRIE', amount: -2490, state: 'untreated' });
    s.upsert('automations', LIBRAIRIE);
    const { a, b } = await deuxInstances(s.export());
    s.close();
    for (const x of [a, b]) poser(x, applyAutomations(x.load()));
    expect(parts(a.load()).get('op_librairie')!.map((p) => p.id).sort()).toEqual([partKey('op_librairie', 0), partKey('op_librairie', 1)].sort());
    await convergent(a, b, parFichier);
    a.close();
    b.close();
  });
});

describe('[niveau 4] #557 · 3. rien ne se réécrit après la convergence', () => {
  it('appliquer de nouveau les automatismes après l\'échange n\'écrit aucune ligne', async () => {
    const { a, b } = await deuxInstances(await base());
    await importer(a);
    await importer(b);
    expect(parFichier(a, b)).toEqual([]);
    const avant = a.rowsNewerThan({}).length;
    const p = applyAutomations(a.load());
    expect([p.operations, p.subOperations, p.removedSubOperations]).toEqual([[], [], []]);
    poser(a, p);
    expect(a.rowsNewerThan({}).length).toBe(avant);
    a.close();
    b.close();
  });
});

describe('[niveau 4] #557 · 4. une part retirée puis établie de nouveau', () => {
  it('défaire le rapprochement puis rapprocher de nouveau la même occurrence : accepté, la ventilation entière, sans double, et la synchronisation converge', async () => {
    const { a, b } = await deuxInstances(await base());
    await importer(a);
    await importer(b);
    const pret = opDe(a.load(), /PRET/);
    const ventilation = sansHorloge(new Map([[pret.id, parts(a.load()).get(pret.id)!]]));
    // Défaire : l'opération repart de ce que l'import a établi ; ses parts, retirées s'il le faut.
    poser(a, undoResumption(a.load(), pret.id));
    // Les parts du flux, retirées : la reprise suivante les établit de nouveau, sous la même identité.
    for (const sub of parts(a.load()).get(pret.id) ?? []) a.remove('subOperations', sub.id);
    expect(parts(a.load()).get(pret.id)).toBeUndefined();
    await verifie(a);
    poser(a, applyMatch(a.load(), { operationId: pret.id, flowId: 'flow-credit', expectedDate: '2026-11-05', expectedAmount: -95000, score: 1, auto: false, reasons: [] }));
    await verifie(a);
    expect(sansHorloge(new Map([[pret.id, parts(a.load()).get(pret.id)!]]))).toBe(ventilation);
    const conflits = await enDirect(a, b);
    // La ligne de l'opération, défaite puis refaite, revient identique ; ses parts aussi.
    expect(conflits).toEqual([]);
    await verifie(a);
    await verifie(b);
    expect(sansHorloge(parts(b.load()))).toBe(sansHorloge(parts(a.load())));
    expect(parts(b.load()).get(pret.id)).toHaveLength(2);
    a.close();
    b.close();
  });
});

describe('[niveau 4] #557 · 5. ce que l\'utilisateur saisit garde son identité', () => {
  const sansPart = (): Ledger => {
    const l = exampleLedger();
    l.operations.push({ id: 'op_librairie', accountId: 'acc-principal', origin: 'imported', date: '2026-11-15', label: 'CARTE LIBRAIRIE', normalizedLabel: 'LIBRAIRIE', amount: -2490, state: 'untreated' });
    return l;
  };
  it('une action groupée qui ventile une opération sans part : des UUID v7', () => {
    const p = applyBulkAction(sansPart(), ['op_librairie'], LIBRAIRIE.action);
    expect(p.subOperations).toHaveLength(2);
    for (const s of p.subOperations) expect(s.id).toMatch(UUID_V7);
  });
  it('une ventilation saisie à l\'éditeur : des UUID v7', () => {
    const p = editDivision(sansPart(), 'op_librairie', [{ categoryId: 'cat-enfants', share: { kind: 'fixed', amount: -1000 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }]);
    expect(p.subOperations).toHaveLength(2);
    for (const s of p.subOperations) expect(s.id).toMatch(UUID_V7);
  });
});

describe('[niveau 4] #557 · l\'identité établie', () => {
  it('déterministe, propre à l\'opération et à la place, et reproductible depuis le format', async () => {
    expect(partKey('op_80faca5193193b26', 0)).toBe(partKey('op_80faca5193193b26', 0));
    expect(partKey('op_80faca5193193b26', 0)).not.toBe(partKey('op_80faca5193193b26', 1));
    expect(partKey('op_80faca5193193b26', 0)).not.toBe(partKey('op_80faca5193193b27', 0));
    expect(partKey('op_80faca5193193b26', 0)).toMatch(/^part_[0-9a-f]{16}$/);
    // La recette de `docs/format-depot-sqlite.md`, refaite à la main.
    const { createHash } = await import('node:crypto');
    const h = (s: string) => 'part_' + createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex').slice(0, 16);
    expect(partKey('op_80faca5193193b26', 0)).toBe(h('op_80faca5193193b26\u001f0'));
    expect(partKey('op_80faca5193193b26', 'sub-caf')).toBe(h('op_80faca5193193b26\u001fsub-caf'));
  });
});
