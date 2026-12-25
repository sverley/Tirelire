// Harnais d'audit de #568 : niveau 0, cité en entier par le registre (I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; ce qui n'est pas retenu reste dans
// fusion-ventilation-568.test.ts, au niveau 4.
/**
 * #568 — Une ventilation se fusionne entière à la synchronisation (D58, amendé par #568 ; D27, D88) :
 * deux instances qui l'écrivent sans se voir retiennent la plus récente, et l'écartée se montre.
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  accountBalance,
  alive,
  componentsOnAccount,
  comptesOfx,
  conflictDifferences,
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
  preparerReleve,
  runSync,
  tirelireBalance,
  unallocated,
  type Automation,
  type Conflict,
  type Ledger,
  type Patch,
  type RowState,
  type SubOperation,
  type SubOperationDraft,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const OP = 'op_0000000000000568';
const MONTANT = -10000;

const variable = (categoryId: string, id?: string): SubOperationDraft => ({ ...(id ? { id } : {}), categoryId, share: { kind: 'variable' } });
const fixe = (categoryId: string, amount: number, id?: string, tirelireId?: string): SubOperationDraft => ({ ...(id ? { id } : {}), categoryId, ...(tirelireId ? { tirelireId } : {}), share: { kind: 'fixed', amount } });

/** Une horloge commune, qui avance à chaque lecture : l'ordre des écritures est celui du test. */
let temps = Date.UTC(2026, 11, 1);
const now = () => (temps += 1000);

async function instances(n: number, preparer: (s: LedgerStore) => void = () => undefined): Promise<LedgerStore[]> {
  const s = await relie({ sqlJs: SQL, siteId: 'fabrique', now });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) s.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) s.upsert(key, row);
  s.upsert('operations', { id: OP, accountId: 'acc-principal', origin: 'imported', date: '2026-11-15', label: 'CARTE EXEMPLE', normalizedLabel: 'EXEMPLE', amount: MONTANT, state: 'untreated' });
  preparer(s);
  const bytes = s.export();
  s.close();
  return Promise.all(Array.from({ length: n }, (_, i) => relie({ sqlJs: SQL, bytes, siteId: `appareil-${'abc'[i]}`, verifier: true, now })));
}

function poser(s: LedgerStore, p: Patch): void {
  for (const o of p.operations) s.upsert('operations', o);
  for (const x of p.subOperations) s.upsert('subOperations', x);
  for (const id of p.removedSubOperations ?? []) s.remove('subOperations', id);
}
const diviser = (s: LedgerStore, drafts: SubOperationDraft[], parentId?: string) => poser(s, editDivision(s.load(), OP, drafts, {}, parentId));

const parts = (l: Ledger, op = OP, parentId?: string): SubOperation[] =>
  liveSubOperations(l.subOperations).filter((x) => x.operationId === op && x.parentId === parentId).sort((a, b) => a.id.localeCompare(b.id));

/** Ce que l'opération porte à chaque tirelire et à chaque catégorie. */
function porte(l: Ledger, op: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const line of countedLines(l.operations.find((o) => o.id === op)!, liveSubOperations(l.subOperations)))
    for (const k of [`c:${line.categoryId}`, `t:${line.tirelireId}`]) out[k] = (out[k] ?? 0) + line.amount;
  return out;
}

function parFichier(a: LedgerStore, b: LedgerStore): Conflict[] {
  const deA = JSON.parse(JSON.stringify(exportBundleFor(a, undefined, 'A')));
  const deB = JSON.parse(JSON.stringify(exportBundleFor(b, undefined, 'B')));
  return [...importBundle(b, deA).conflicts, ...importBundle(a, deB).conflicts];
}
async function enDirect(a: LedgerStore, b: LedgerStore): Promise<Conflict[]> {
  const [ta, tb] = memoryTransportPair();
  const [ra, rb] = await Promise.all([runSync(a, ta), runSync(b, tb)]);
  return [...ra.conflicts, ...rb.conflicts];
}
const ECHANGES = [
  ['par fichier', parFichier],
  ['en direct', enDirect],
] as const;

async function accepte(s: LedgerStore): Promise<void> {
  (await relie({ sqlJs: SQL, bytes: s.export(), verifier: true })).close();
}

/** Les lignes des parts de `op`, retirées comprises, telles que l'instance les garde. */
function lignes(s: LedgerStore, op: string): Map<string, RowState['v']> {
  return new Map(s.rowsNewerThan({}).filter((r) => r.t === 'sub_operations' && r.v['operation_id'] === op).map((r) => [r.id, r.v]));
}
const vivante = (v: RowState['v'] | undefined) => !!v && v['deleted_at'] == null;

/** Le solde de chaque tirelire et de chaque compte ; I2 est vérifié au passage. */
function soldes(l: Ledger): Record<string, number> {
  const idx = indexLedger(l);
  const out = Object.fromEntries(alive(l.tirelires).map((t) => [t.id, tirelireBalance(t, idx, '2026-12-31')]));
  for (const a of alive(l.accounts)) {
    out[a.id] = accountBalance(a, l, '2026-12-31');
    expect(out[a.id]).toBe(componentsOnAccount(a, idx, '2026-12-31') + unallocated(a, l, idx, '2026-12-31'));
  }
  return out;
}

type Echange = (a: LedgerStore, b: LedgerStore) => Conflict[] | Promise<Conflict[]>;

/** Les constats A à D de l'issue, pour chaque opération de `ops`, dont `recente` porte la ventilation la plus récente. */
async function constats(recente: LedgerStore, ecartee: LedgerStore, echange: Echange, ops = [OP]): Promise<Conflict[]> {
  const gardee = recente.load();
  const perdues = new Map(ops.map((op) => [op, lignes(ecartee, op)]));
  const conflits = (await echange(recente, ecartee)).filter((c) => c.table === 'sub_operations');
  for (const s of [recente, ecartee]) {
    await accepte(s); // A
    const l = s.load();
    for (const op of ops) {
      expect(parts(l, op)).toEqual(parts(gardee, op)); // B
      expect(porte(l, op)).toEqual(porte(gardee, op)); // C
    }
    expect(soldes(l)).toEqual(soldes(gardee)); // C, I2
  }
  // D : chaque part de l'écartée qui n'est pas gardée telle quelle, et aucune autre, dans ses deux versions.
  const attendus: string[] = [];
  for (const [op, perdue] of perdues) {
    const [ici, la] = [lignes(recente, op), lignes(ecartee, op)];
    for (const [id, avant] of perdue) {
      if (!vivante(avant) && !vivante(ici.get(id))) continue;
      if (JSON.stringify(ici.get(id)) === JSON.stringify(avant)) continue;
      attendus.push(id);
      const siens = conflits.filter((c) => c.rowId === id);
      expect(siens.length).toBeGreaterThan(0);
      for (const c of siens) {
        expect(c.discarded.v).toEqual(avant);
        expect(c.kept.v).toEqual(ici.get(id));
        expect(c.kept.v).toEqual(la.get(id));
      }
    }
  }
  expect([...new Set(conflits.map((c) => c.rowId))].sort()).toEqual(attendus.sort());
  return conflits;
}

for (const [nom, echange] of ECHANGES) {
  for (const ordre of ['a puis b', 'b puis a'] as const) {
    const ecrire = async (n: LedgerStore[], premiere: (s: LedgerStore) => void, seconde: (s: LedgerStore) => void) => {
      const [x, y] = ordre === 'a puis b' ? [n[0]!, n[1]!] : [n[1]!, n[0]!];
      premiere(x);
      seconde(y);
      return { ecartee: x, recente: y };
    };
    describe(`[niveau 0] #568 · ${nom}, ${ordre}`, () => {
      it('1 a. chacune une seule part variable, de la même catégorie', async () => {
        const { recente, ecartee } = await ecrire(await instances(2), (s) => diviser(s, [variable('cat-alim')]), (s) => diviser(s, [variable('cat-alim')]));
        const c = await constats(recente, ecartee, echange);
        expect(c.length).toBeGreaterThan(0);
        expect(conflictDifferences(c[0]!)).toMatchObject({ deleted: { kept: true, discarded: false }, columns: [] });
      });

      it('1 b et 8. une variable contre une fixe et la variable ; un nouvel échange ne change rien', async () => {
        const seule = (s: LedgerStore) => diviser(s, [variable('cat-alim')]);
        const deux = (s: LedgerStore) => diviser(s, [fixe('cat-enfants', -1000, undefined, 'env-enfants'), variable('cat-logement')]);
        for (const [x, y] of [[seule, deux], [deux, seule]] as const) {
          const { recente, ecartee } = await ecrire(await instances(2), x, y);
          await constats(recente, ecartee, echange);
          const avant = [recente, ecartee].map((s) => s.load().subOperations);
          expect(await echange(recente, ecartee)).toEqual([]);
          expect([recente, ecartee].map((s) => s.load().subOperations)).toEqual(avant);
        }
      });

      it('2. la part fixe changée d’un côté, retirée de l’autre', async () => {
        const depart = (s: LedgerStore) => diviser(s, [fixe('cat-enfants', -1000, 'f'), variable('cat-alim', 'v')]);
        const changer = (s: LedgerStore) => diviser(s, [fixe('cat-enfants', -2000, 'f'), variable('cat-alim', 'v')]);
        const retirer = (s: LedgerStore) => diviser(s, [variable('cat-alim', 'v')]);
        for (const [x, y] of [[changer, retirer], [retirer, changer]] as const) {
          const { recente, ecartee } = await ecrire(await instances(2, depart), x, y);
          const c = await constats(recente, ecartee, echange);
          expect(new Set(c.map((k) => k.rowId))).toEqual(new Set(['f']));
        }
      });

      it('2 bis. deux parts différentes changées : la version écartée ne laisse rien, même une part que la retenue n’avait pas réécrite', async () => {
        const depart = (s: LedgerStore) => diviser(s, [fixe('cat-enfants', -1000, 'f'), variable('cat-alim', 'v')]);
        const { recente, ecartee } = await ecrire(
          await instances(2, depart),
          (s) => diviser(s, [fixe('cat-enfants', -2000, 'f'), variable('cat-alim', 'v')]),
          (s) => diviser(s, [fixe('cat-enfants', -1000, 'f'), variable('cat-logement', 'v')]),
        );
        const c = await constats(recente, ecartee, echange);
        expect(new Set(c.map((k) => k.rowId))).toEqual(new Set(['f', 'v']));
      });

      it('6. deux niveaux différents se fusionnent chacun pour soi', async () => {
        const depart = (s: LedgerStore) => diviser(s, [fixe('cat-enfants', -4000, 'p'), variable('cat-alim', 'q')]);
        const { recente, ecartee } = await ecrire(
          await instances(2, depart),
          (s) => diviser(s, [fixe('cat-enfants', -4000, 'p'), variable('cat-logement')]),
          (s) => diviser(s, [fixe('cat-alim', -1000), variable('cat-enfants')], 'p'),
        );
        const haut = parts(ecartee.load());
        const bas = parts(recente.load(), OP, 'p');
        expect((await echange(recente, ecartee)).filter((c) => c.table === 'sub_operations')).toEqual([]);
        for (const s of [recente, ecartee]) {
          await accepte(s);
          expect(parts(s.load())).toEqual(haut);
          expect(parts(s.load(), OP, 'p')).toEqual(bas);
        }
      });
    });
  }

  describe(`[niveau 0] #568 · ${nom}`, () => {
    it('5. tour à tour n’est pas un conflit', async () => {
      const [a, b] = (await instances(2)) as [LedgerStore, LedgerStore];
      diviser(a, [variable('cat-alim')]);
      expect(await echange(a, b)).toEqual([]);
      diviser(b, [fixe('cat-enfants', -1000), variable('cat-logement')]);
      const seconde = parts(b.load());
      expect(await echange(a, b)).toEqual([]);
      for (const s of [a, b]) {
        await accepte(s);
        expect(parts(s.load())).toEqual(seconde);
      }
    });

    it('une sous-division écrite sous une part retirée de l’autre côté disparaît avec elle, et aucun conflit ne nomme une version non gardée', async () => {
      const [a, b] = (await instances(2, (s) => {
        diviser(s, [fixe('cat-enfants', -4000, 'p'), variable('cat-alim', 'q')]);
        diviser(s, [variable('cat-enfants', 'r')], 'p');
      })) as [LedgerStore, LedgerStore];
      diviser(a, [variable('cat-alim', 'q')]);
      diviser(b, [fixe('cat-alim', -500), variable('cat-enfants', 'r')], 'p');
      for (const c of await echange(a, b)) if (c.table === 'sub_operations') for (const s of [a, b]) expect(!!s.load().subOperations.find((x) => x.id === c.rowId)!.deletedAt).toBe(!!c.kept.v['deleted_at']);
      for (const s of [a, b]) {
        await accepte(s);
        expect(parts(s.load()).map((x) => x.id)).toEqual(['q']);
        expect(parts(s.load(), OP, 'p')).toEqual([]);
      }
    });
  });
}

describe('[niveau 0] #568 · 3. des ventilations établies par l’application qui diffèrent', () => {
  const COMPTE = '0001234567';
  const releve = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', `<ACCTID>${COMPTE}`, '</BANKACCTFROM>', '<BANKTRANLIST>',
    ...[['20261105', 'ECHEANCE PRET 11', '-950.00'], ['20261115', 'CARTE LIBRAIRIE', '-24.90']].flatMap(([d, l, m]) => ['<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${d}`, `<TRNAMT>${m}`, `<NAME>${l}`, '</STMTTRN>']),
    '</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>'].join('\r\n');
  async function importer(s: LedgerStore): Promise<void> {
    const lu = await lireReleve(new TextEncoder().encode(releve), 'releve.ofx');
    if (lu.format !== 'ofx') throw new Error('OFX attendu');
    const ledger = s.load();
    const c = comptesOfx(ledger, lu.lecture);
    const comptes = { ...c.comptes, [COMPTE]: 'acc-principal' };
    const p = preparerReleve(ledger, { ofx: lu.lecture, comptes });
    if (!p.ok) throw new Error(p.message);
    ecrireImport(s, ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, comptes, remember: c.remember }));
  }
  const deux: Automation['action']['allocation'] = [{ categoryId: 'cat-enfants', share: { kind: 'fixed', amount: -1000 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }];
  const une: Automation['action']['allocation'] = [{ categoryId: 'cat-logement', share: { kind: 'variable' } }];
  const librairie: Automation = { id: 'auto-librairie', selection: { labelPattern: 'LIBRAIRIE' }, action: { state: 'reconcile', allocation: deux! }, rank: 'm' };

  for (const [nom, echange] of ECHANGES)
    for (const premiere of [0, 1])
      it(`${nom}, l’instance ${premiere} importe la première : a. l’automatisme, b. le flux`, async () => {
        const n = await instances(2, (s) => {
          s.upsert('automations', librairie);
          const f = s.load().plannedFlows.find((x) => x.id === 'flow-credit')!;
          s.upsert('plannedFlows', { ...f, action: { allocation: [{ categoryId: 'cat-assurance', share: { kind: 'fixed', amount: -5000 } }, { categoryId: 'cat-logement', share: { kind: 'variable' } }] } });
        });
        const modifiee = n[0]!;
        modifiee.upsert('automations', { ...librairie, action: { ...librairie.action, allocation: une! } });
        const f = modifiee.load().plannedFlows.find((x) => x.id === 'flow-credit')!;
        modifiee.upsert('plannedFlows', { ...f, action: { allocation: [{ categoryId: 'cat-logement', share: { kind: 'variable' } }] } });
        const [x, y] = [n[premiere]!, n[1 - premiere]!];
        await importer(x);
        await importer(y);
        const op = (l: RegExp) => x.load().operations.find((o) => o.origin === 'imported' && l.test(o.label) && o.id !== OP && o.date >= '2026-11-05')!;
        const [lib, pret] = [op(/LIBRAIRIE/), op(/ECHEANCE PRET 11/)];
        expect(pret.plannedFlowId).toBe('flow-credit');
        for (const o of [lib, pret]) expect([x, y].map((s) => parts(s.load(), o.id).length).sort()).toEqual([1, 2]);
        const c = await constats(y, x, echange, [lib.id, pret.id]);
        for (const o of [lib, pret]) expect(c.some((k) => k.kept.v['operation_id'] === o.id)).toBe(true);
      });
});

describe('[niveau 0] #568 · 7 et 8. trois instances, par fichier', () => {
  const versions: SubOperationDraft[][] = [
    [variable('cat-alim')],
    [fixe('cat-enfants', -1000), variable('cat-logement')],
    [fixe('cat-alim', -2000), fixe('cat-enfants', -500), variable('cat-assurance')],
  ];
  // Deux paires, puis la troisième ; la première de nouveau : la plus récente a alors atteint les trois.
  for (const ordre of [[[0, 1], [1, 2], [0, 2], [0, 1]], [[0, 2], [0, 1], [1, 2], [0, 2]]] as const)
    for (const derniere of [0, 1, 2])
      it(`échanges ${ordre.map((p) => p.join('-')).join(', ')}, l’instance ${derniere} écrit la dernière : la même partout, la plus récente, puis plus rien ne change`, async () => {
        const n = await instances(3);
        for (const i of [1, 2, 0]) diviser(n[(derniere + i) % 3]!, versions[(derniere + i) % 3]!);
        const attendu = parts(n[derniere]!.load());
        for (const [i, j] of ordre) parFichier(n[i]!, n[j]!);
        for (const s of n) {
          await accepte(s);
          expect(parts(s.load())).toEqual(attendu);
        }
        const avant = n.map((s) => s.load().subOperations);
        for (const [i, j] of ordre) expect(parFichier(n[i]!, n[j]!)).toEqual([]);
        expect(n.map((s) => s.load().subOperations)).toEqual(avant);
      });
});

// Témoin rouge de la ligne Harnais de I8 (docs/gardes.md) : les constats du point 1 b rejoués sur une
// version volontairement cassée du besoin, où chaque part se fusionne pour soi, la plus récente gagnant.
describe('[niveau 0] #568 · témoin', () => {
  it.fails('témoin rouge · une ventilation fusionnée part par part', async () => {
    const partParPart: Echange = (a, b) => {
      const horloges = (x: LedgerStore) => new Map(x.rowsNewerThan({}).filter((r) => r.t === 'sub_operations').map((r) => [r.id, r.hlc]));
      const [ha, hb] = [horloges(a), horloges(b)];
      const [deA, deB] = [a.load().subOperations, b.load().subOperations];
      for (const x of deA) if (ha.get(x.id)! > (hb.get(x.id) ?? '')) b.upsert('subOperations', x);
      for (const x of deB) if (hb.get(x.id)! > (ha.get(x.id) ?? '')) a.upsert('subOperations', x);
      return [];
    };
    const [a, b] = (await instances(2)) as [LedgerStore, LedgerStore];
    diviser(a, [variable('cat-alim')]);
    diviser(b, [fixe('cat-enfants', -1000), variable('cat-logement')]);
    await constats(b, a, partParPart);
  });
});
