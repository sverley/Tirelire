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
  type SubOperation,
  type SubOperationDraft,
} from '../src/index.js';

const SQL = await initSqlJs();
const OP = 'op_0000000000000568';
const MONTANT = -10000;

const variable = (categoryId: string, id?: string): SubOperationDraft => ({ ...(id ? { id } : {}), categoryId, share: { kind: 'variable' } });
const fixe = (categoryId: string, amount: number, id?: string, tirelireId?: string): SubOperationDraft => ({ ...(id ? { id } : {}), categoryId, ...(tirelireId ? { tirelireId } : {}), share: { kind: 'fixed', amount } });

/** Une horloge commune, qui avance à chaque lecture : l'ordre des écritures est celui du test. */
let temps = Date.UTC(2026, 11, 1);
const now = () => (temps += 1000);

async function instances(n: number, preparer: (s: LedgerStore) => void = () => undefined): Promise<LedgerStore[]> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique', now });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) s.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) s.upsert(key, row);
  s.upsert('operations', { id: OP, accountId: 'acc-principal', origin: 'imported', date: '2026-11-15', label: 'CARTE EXEMPLE', normalizedLabel: 'EXEMPLE', amount: MONTANT, state: 'untreated' });
  preparer(s);
  const bytes = s.export();
  s.close();
  return Promise.all(Array.from({ length: n }, (_, i) => LedgerStore.create({ sqlJs: SQL, bytes, siteId: `appareil-${'abc'[i]}`, verifier: true, now })));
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
/** L'une importe avant d'exporter : l'autre reçoit la fusion déjà faite. */
function parFichierAuRetour(a: LedgerStore, b: LedgerStore): Conflict[] {
  const c = importBundle(b, exportBundleFor(a, b.siteId, 'A')).conflicts;
  return [...c, ...importBundle(a, exportBundleFor(b, a.siteId, 'B')).conflicts];
}
async function enDirect(a: LedgerStore, b: LedgerStore): Promise<Conflict[]> {
  const [ta, tb] = memoryTransportPair();
  const [ra, rb] = await Promise.all([runSync(a, ta), runSync(b, tb)]);
  return [...ra.conflicts, ...rb.conflicts];
}
const ECHANGES = [
  ['par fichier', parFichier],
  ['par fichier, au retour', parFichierAuRetour],
  ['en direct', enDirect],
] as const;

async function accepte(s: LedgerStore): Promise<void> {
  (await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true })).close();
}

/** Les constats A à D, `recente` portant la ventilation la plus récente de `op`. */
async function constats(recente: LedgerStore, ecartee: LedgerStore, echange: (a: LedgerStore, b: LedgerStore) => Conflict[] | Promise<Conflict[]>, op = OP): Promise<Conflict[]> {
  const gardee = recente.load();
  const perdue = parts(ecartee.load(), op);
  const retireesParEcartee = ecartee.load().subOperations.filter((x) => x.operationId === op && x.deletedAt).map((x) => x.id);
  const conflits = (await echange(recente, ecartee)).filter((c) => c.table === 'sub_operations');
  for (const s of [recente, ecartee]) {
    await accepte(s); // A
    const l = s.load();
    expect(parts(l, op)).toEqual(parts(gardee, op)); // B
    expect(porte(l, op)).toEqual(porte(gardee, op)); // C
    const idx = indexLedger(l);
    for (const a of alive(l.accounts)) expect(accountBalance(a, l, '2026-12-31')).toBe(componentsOnAccount(a, idx, '2026-12-31') + unallocated(a, l, idx, '2026-12-31')); // C, I2
    for (const c of conflits) expect(s.query('SELECT share, category_id, deleted_at FROM sub_operations WHERE id = ?', [c.rowId])[0]).toEqual({ share: c.kept.v['share'], category_id: c.kept.v['category_id'], deleted_at: c.kept.v['deleted_at'] });
  }
  const soldes = [recente, ecartee].map((s) => {
    const l = s.load();
    const idx = indexLedger(l);
    return [alive(l.tirelires).map((t) => [t.id, tirelireBalance(t, idx, '2026-12-31')]), alive(l.accounts).map((a) => [a.id, accountBalance(a, l, '2026-12-31')])].map((x) => new Map(x as Array<[string, number]>));
  });
  expect(soldes[0]).toEqual(soldes[1]);
  // D : les parts de l'écartée qui ne sont pas gardées telles quelles, et elles seules.
  const finales = new Map(parts(recente.load(), op).map((x) => [x.id, JSON.stringify(x)]));
  const changees = perdue.filter((x) => finales.get(x.id) !== JSON.stringify(x)).map((x) => x.id);
  const retablies = retireesParEcartee.filter((id) => finales.has(id));
  expect([...new Set(conflits.map((c) => c.rowId))].sort()).toEqual([...changees, ...retablies].sort());
  for (const c of conflits) expect(!!c.discarded.v['deleted_at']).toBe(retablies.includes(c.rowId));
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
    describe(`[niveau 4] #568 · ${nom}, ${ordre}`, () => {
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

  describe(`[niveau 4] #568 · ${nom}`, () => {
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

describe('[niveau 4] #568 · 3. des ventilations établies par l’application qui diffèrent', () => {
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
        const attendu = parts(y.load(), pret.id);
        let tous: Conflict[] = [];
        // Les constats jugent une opération ; l'autre se vérifie sur le même échange.
        await constats(y, x, async (a, b) => {
          tous = await echange(a, b);
          return tous.filter((c) => [c.kept, c.discarded].some((r) => r.v['operation_id'] === lib.id));
        }, lib.id);
        for (const s of [x, y]) expect(parts(s.load(), pret.id)).toEqual(attendu);
        expect(tous.some((c) => c.kept.v['operation_id'] === pret.id)).toBe(true);
      });
});

describe('[niveau 4] #568 · 7 et 8. trois instances', () => {
  const versions: SubOperationDraft[][] = [
    [variable('cat-alim')],
    [fixe('cat-enfants', -1000), variable('cat-logement')],
    [fixe('cat-alim', -2000), fixe('cat-enfants', -500), variable('cat-assurance')],
  ];
  const paires = [[0, 1], [1, 2], [0, 2]] as const;
  for (const [nom, echange] of ECHANGES)
    it(`${nom} : tous les ordres d’échanges finissent sur la plus récente, puis plus rien ne change`, async () => {
      for (let derniere = 0; derniere < 3; derniere++)
        for (const ordre of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
          const n = await instances(3);
          for (const i of [1, 2, 0]) diviser(n[(derniere + i) % 3]!, versions[(derniere + i) % 3]!);
          const attendu = parts(n[derniere]!.load());
          // Deux paires, la troisième, puis la première : la plus récente a atteint les trois.
          for (const p of [...ordre, ordre[0]!]) await echange(n[paires[p]![0]]!, n[paires[p]![1]]!);
          for (const s of n) {
            await accepte(s);
            expect(parts(s.load())).toEqual(attendu);
          }
          const avant = n.map((s) => parts(s.load()));
          for (const [i, j] of paires) expect(await echange(n[i]!, n[j]!)).toEqual([]);
          expect(n.map((s) => parts(s.load()))).toEqual(avant);
          for (const s of n) s.close();
        }
    }, 60_000);

  it('une part écartée dont une instance n’a appris que l’horloge ne revient pas', async () => {
    const [a, b, c] = (await instances(3)) as [LedgerStore, LedgerStore, LedgerStore];
    diviser(b, [variable('cat-alim')]);
    diviser(c, [variable('cat-logement')]);
    const attendu = parts(c.load());
    await enDirect(a, c);
    importBundle(c, exportBundleFor(b, undefined)); // b ne reçoit rien de c
    await enDirect(a, c); // a apprend l'horloge de b par c
    await enDirect(a, b);
    for (const s of [a, b, c]) {
      await accepte(s);
      expect(parts(s.load())).toEqual(attendu);
    }
  });

  it('échanges et écritures au hasard : après un tour complet, la même ventilation acceptée partout', async () => {
    let graine = 568;
    // Les bits de poids fort du générateur : ceux de poids faible alternent.
    const hasard = (k: number) => Math.floor((graine = (graine * 1103515 + 12345) % 2147483648) / 65536) % k;
    for (let essai = 0; essai < 25; essai++) {
      const n = await instances(3, (s) => diviser(s, [fixe('cat-enfants', -1000, 'f'), variable('cat-alim', 'v')]));
      for (let pas = 0; pas < 12; pas++) {
        const s = n[hasard(3)]!;
        if (hasard(2)) {
          const vivantes = parts(s.load());
          const gardees = vivantes.filter(() => hasard(3) > 0);
          const drafts: SubOperationDraft[] = gardees.filter((x) => x.share.kind === 'fixed').map((x) => fixe('cat-enfants', -100 * (1 + hasard(20)), x.id));
          if (hasard(2) && drafts.length < 4) drafts.push(fixe('cat-assurance', -100 * (1 + hasard(20))));
          drafts.push(variable(['cat-alim', 'cat-logement'][hasard(2)]!, gardees.find((x) => x.share.kind === 'variable')?.id));
          diviser(s, drafts);
        } else {
          const autre = n[hasard(3)]!;
          if (autre === s) continue;
          if (hasard(2)) importBundle(s, exportBundleFor(autre, hasard(2) ? s.siteId : undefined));
          else await enDirect(s, autre);
        }
        await accepte(s);
      }
      for (const [i, j] of [...paires, ...paires]) await enDirect(n[i]!, n[j]!);
      const attendu = parts(n[0]!.load());
      for (const s of n) {
        await accepte(s);
        expect(parts(s.load())).toEqual(attendu);
        s.close();
      }
    }
  }, 60_000);
});

describe('[niveau 4] #568 · C8. face à une version antérieure', () => {
  it('un paquet qui ne porte que la part modifiée laisse les autres parts en place', async () => {
    const [a, b] = (await instances(2, (s) => diviser(s, [fixe('cat-enfants', -1000, 'f'), variable('cat-alim', 'v')]))) as [LedgerStore, LedgerStore];
    await enDirect(a, b);
    diviser(b, [fixe('cat-enfants', -1000, 'f'), variable('cat-logement', 'v')]);
    const paquet = exportBundleFor(b, a.siteId);
    const ancien = { ...paquet, rows: paquet.rows.filter((r) => r.t !== 'sub_operations' || r.id === 'v') };
    expect(importBundle(a, ancien).conflicts).toEqual([]);
    expect(parts(a.load())).toEqual(parts(b.load()));
  });
});
