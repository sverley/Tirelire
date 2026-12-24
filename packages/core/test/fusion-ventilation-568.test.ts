/**
 * #568 — Une ventilation se fusionne entière à la synchronisation (D58, amendé par #568 ; D27, D88) :
 * deux instances qui l'écrivent sans se voir retiennent la plus récente, et l'écartée se montre.
 * Les tests du « Fait quand » sont dans le harnais, fusion-ventilation-568-harnais.test.ts.
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  editDivision,
  exampleLedger,
  exportBundleFor,
  importBundle,
  liveSubOperations,
  memoryTransportPair,
  runSync,
  type Conflict,
  type Ledger,
  type Patch,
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
  (await relie({ sqlJs: SQL, bytes: s.export(), verifier: true })).close();
}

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
