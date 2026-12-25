// Harnais d'audit de #848 : niveau 1, au registre sous I8. Tests du codeur retenus et complétés, et un témoin rouge.
// Niveau 1 : un besoin révisé sur deux appareils converge sans doublon (I8), et la commande fait de même (I12).
/**
 * #848 — Un besoin révisé des deux côtés pour la même période reste un seul besoin : la dernière révision est
 * retenue, et le conflit se montre (D58). Données inventées (D84).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  IncomeChargesSection,
  LedgerStore,
  TirelireSection,
  adoptSuggestion,
  alive,
  budgetPeriodContaining,
  computePlan,
  exampleLedger,
  makeBundleFile,
  memoryTransportPair,
  needPanelFields,
  receiveBundleFile,
  relaySync,
  reviseNeed,
  runSync,
  saveNeedPanel,
  uuidv7,
  type Conflict,
  type ISODate,
  type Need,
} from '../src/index.js';
import { newVersion } from '../src/version-besoin.js';
import { executer } from '../bin/commandes.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const SQL = await initSqlJs();
const LE_20 = '2026-01-20';
/** Un besoin tel qu'un fichier déjà en service le porte : un identifiant tiré au hasard. */
const EAU = '019a0000-0000-7000-8000-00000000ea00';
const TF = 'eau';
let temps = Date.UTC(2026, 0, 20);
const now = () => (temps += 1000);

let relais: RelaisDEssai | undefined;
const dossiers: string[] = [];
afterEach(async () => {
  await relais?.arreter();
  relais = undefined;
});
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

function base(s: LedgerStore): void {
  const l = exampleLedger();
  for (const x of l.accounts) s.upsert('accounts', x);
  s.upsert('tirelires', { id: TF, name: 'Eau', placement: [], openingBalances: [], openingDate: '2025-12-01' });
  s.upsert('needs', { id: EAU, tirelireId: TF, kind: 'recurring', amount: 6000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 1 });
}

/** Des appareils reliés, au même contenu. */
async function appareils(n = 2, garnir: (s: LedgerStore) => void = base): Promise<LedgerStore[]> {
  const out: LedgerStore[] = [];
  for (let i = 0; i < n; i++) out.push(await relie({ sqlJs: SQL, siteId: `s${i}`, now }));
  garnir(out[0]!);
  for (const s of out.slice(1)) await direct(out[0]!, s);
  return out;
}

async function direct(de: LedgerStore, a: LedgerStore): Promise<Conflict[]> {
  const [x, y] = memoryTransportPair();
  const [, r] = await Promise.all([runSync(de, x), runSync(a, y)]);
  return r.conflicts;
}
/** `a` reçoit ce que `de` a écrit, puis `de` ce que `a` en garde ; les conflits rencontrés. */
type Voie = (de: LedgerStore, a: LedgerStore) => Promise<Conflict[]>;
const VOIES: Record<string, Voie> = {
  'en direct': async (de, a) => {
    const [x, y] = memoryTransportPair();
    const r = await Promise.all([runSync(de, x), runSync(a, y)]);
    return r.flatMap((e) => e.conflicts);
  },
  'par paquet': async (de, a) => {
    const aller = (await receiveBundleFile(a, (await makeBundleFile(de, undefined)).text)).conflicts;
    const retour = (await receiveBundleFile(de, (await makeBundleFile(a, undefined)).text)).conflicts;
    return [...aller, ...retour];
  },
  'par le relais': async (de, a) => {
    const url = (relais ??= await new RelaisDEssai().demarrer()).adresse;
    const out: Conflict[] = [];
    for (const s of [de, a, de]) out.push(...(await relaySync(s, { url })).conflicts);
    return out;
  },
};

const lignes = (s: LedgerStore) => alive(s.load().needs);
const besoin = (s: LedgerStore, id: string) => lignes(s).find((n) => n.id === id)!;
/** Les besoins de la tirelire que le Plan de février compte. */
const duPlan = (s: LedgerStore) =>
  computePlan(s.load(), '2026-02-10', LE_20)
    .lines.filter((l) => l.tirelireId === TF && l.needId)
    .map((l) => l.needId!);
const ouvertes = (s: LedgerStore, kind: Need['kind'] = 'recurring') => lignes(s).filter((n) => n.kind === kind && n.activeFrom);

function ecrire(s: LedgerStore, rows: Need[]): void {
  for (const n of rows) s.upsert('needs', n);
}
function section(s: LedgerStore, asOf: ISODate) {
  return {
    get ledger() {
      return s.load();
    },
    asOf,
    upsert: (k: never, row: never) => s.upsert(k, row),
    remove: (k: never, id: string) => s.remove(k, id),
    newId: () => uuidv7(),
    mainAccountId: () => exampleLedger().accounts[0]!.id,
    periodStart: () => budgetPeriodContaining(asOf, s.load().settings.periodStartDay).start,
  } as never;
}

/** Les gestes qui closent le besoin et en ouvrent un autre à la période suivante. */
type Geste = (s: LedgerStore, montant: number) => void;
const GESTES: Record<string, Geste> = {
  '« Réviser »': (s, amount) => {
    const { closed, opened } = reviseNeed(s.load(), besoin(s, EAU), LE_20);
    ecrire(s, [closed, { ...opened, amount }]);
  },
  'la réponse « à partir de la période suivante » du panneau': (s, amount) => {
    const sec = new TirelireSection(section(s, LE_20));
    const n = besoin(s, EAU);
    const r = saveNeedPanel(n, { ...needPanelFields(n, LE_20), amount });
    if (!r.ok) throw new Error(r.message);
    const ecrit = sec.saveNeedRow(n, r.row, 'suivante');
    expect(ecrit).toMatchObject({ ok: true });
  },
  '« Adopter » au Bilan': (s, amount) => {
    const a = adoptSuggestion(s.load(), { name: 'Eau', tirelireId: TF, suggestion: amount, target: 6000 } as never, LE_20);
    if (!a.ok) throw new Error(a.message);
    ecrire(s, [a.closed, a.opened]);
  },
  'une proposition d’ajustement acceptée': (s, amount) => ecrire(s, newVersion(s.load(), besoin(s, EAU), '2026-02-01', { amount })),
};

/** Ce que la phrase exige après l'échange : une seule version ouverte, la dernière écrite, des deux côtés, et elle seule au Plan. */
function unSeulBesoin(a: LedgerStore, b: LedgerStore, montant: number): void {
  for (const s of [a, b]) {
    expect(ouvertes(s).map((n) => [n.activeFrom, n.amount])).toEqual([['2026-02-01', montant]]);
    expect(duPlan(s)).toEqual([ouvertes(s)[0]!.id]);
    expect(besoin(s, EAU).activeTo).toBe('2026-01-31');
  }
  expect(ouvertes(a)[0]!.id).toBe(ouvertes(b)[0]!.id);
}

describe('[niveau 1] #848 · 1 et 3 — 70 € d’un côté, 80 € de l’autre, par chaque voie', () => {
  for (const [nom, voie] of Object.entries(VOIES)) {
    it(`${nom} : une seule version, la dernière écrite, et le conflit avec la retenue et l’écartée`, async () => {
      const [a, b] = await appareils();
      GESTES['« Réviser »']!(a!, 7000);
      GESTES['« Réviser »']!(b!, 8000);
      const conflits = await voie(a!, b!);
      unSeulBesoin(a!, b!, 8000);
      expect(conflits.length).toBeGreaterThan(0);
      for (const c of conflits) expect(c).toMatchObject({ table: 'needs', rowId: ouvertes(a!)[0]!.id, kept: { v: { amount: 8000 } }, discarded: { v: { amount: 7000 } } });
    });

    it(`${nom} : 70 € des deux côtés, un seul besoin et aucun conflit`, async () => {
      const [a, b] = await appareils();
      GESTES['« Réviser »']!(a!, 7000);
      GESTES['« Réviser »']!(b!, 7000);
      expect(await voie(a!, b!)).toEqual([]);
      unSeulBesoin(a!, b!, 7000);
    });
  }

  it('témoin rouge · une version révisée sous un identifiant que chaque appareil tire au hasard', async () => {
    const [a, b] = await appareils();
    for (const s of [a!, b!]) {
      const { closed, opened } = reviseNeed(s.load(), besoin(s, EAU), LE_20, uuidv7());
      ecrire(s, [closed, { ...opened, amount: 7000 }]);
    }
    await VOIES['en direct']!(a!, b!);
    expect(() => unSeulBesoin(a!, b!, 7000)).toThrow();
  });
});

describe('[niveau 1] #848 · 2 — chaque geste, et deux gestes différents, sur le même besoin pour la même période', () => {
  const noms = Object.keys(GESTES);
  const paires = noms.flatMap((x, i) => noms.slice(i).map((y) => [x, y] as const));
  it.each(paires)('%s d’un côté, %s de l’autre', async (x, y) => {
    const [a, b] = await appareils();
    GESTES[x]!(a!, 7000);
    GESTES[y]!(b!, 8000);
    const conflits = await VOIES['en direct']!(a!, b!);
    unSeulBesoin(a!, b!, 8000);
    expect(conflits.map((c) => [c.table, c.rowId])).toContainEqual(['needs', ouvertes(a!)[0]!.id]);
  });

  it('trois appareils : une seule version, la dernière écrite, sur les trois', async () => {
    const [a, b, c] = await appareils(3);
    GESTES['« Réviser »']!(a!, 7000);
    GESTES['« Adopter » au Bilan']!(b!, 8000);
    GESTES['la réponse « à partir de la période suivante » du panneau']!(c!, 9000);
    for (const [x, y] of [[a!, b!], [b!, c!], [a!, b!], [a!, c!]] as const) await VOIES['en direct']!(x, y);
    unSeulBesoin(a!, b!, 9000);
    unSeulBesoin(b!, c!, 9000);
  });

  /** Un revenu annuel réparti, déjà versé en juin : la réserve suit sa correction. */
  async function reparti() {
    return appareils(2, (s) => {
      for (const x of exampleLedger().accounts) s.upsert('accounts', x);
      const r = new IncomeChargesSection(section(s, '2026-01-05')).ajouter('income', { name: 'Prime', amount: 240000, interval: 1, unit: 'year', date: '2026-06-15', accountId: exampleLedger().accounts[0]!.id, spread: true });
      expect(r).toMatchObject({ ok: true });
    });
  }
  const prime = (s: LedgerStore) => alive(s.load().plannedFlows).find((f) => f.name === 'Prime' && !f.activeTo)!;
  const versements = (s: LedgerStore) => ouvertes(s, 'payout').filter((n) => !n.activeTo);

  it('le versement d’une réserve qui suit la correction de son revenu : un seul versement', async () => {
    const [a, b] = await reparti();
    for (const [s, montant] of [[a!, 360000], [b!, 480000]] as const)
      expect(new IncomeChargesSection(section(s, '2026-08-10')).changerMontant(prime(s), montant, 'suivante')).toBe('');
    expect(versements(a!).map((n) => [n.activeFrom, n.amount])).toEqual([['2026-09-01', 360000]]);
    const conflits = await VOIES['en direct']!(a!, b!);
    for (const s of [a!, b!]) expect(versements(s).map((n) => n.amount)).toEqual([480000]);
    expect(versements(a!)[0]!.id).toBe(versements(b!)[0]!.id);
    expect(conflits.map((c) => c.rowId)).toContain(versements(a!)[0]!.id);
  });

  it('le versement d’une réserve qui reprend avec son revenu : un seul versement', async () => {
    const [a, b] = await reparti();
    expect(new IncomeChargesSection(section(a!, '2026-08-10')).repartir(prime(a!), false, 'suivante')).toBe('');
    await VOIES['en direct']!(a!, b!);
    for (const [s, montant] of [[a!, 360000], [b!, 480000]] as const) {
      expect(versements(s)).toEqual([]);
      expect(new IncomeChargesSection(section(s, '2026-08-10')).corriger(prime(s), { amount: montant, spread: true })).toMatchObject({ ok: true });
      expect(versements(s).map((n) => n.amount)).toEqual([montant]);
    }
    await VOIES['en direct']!(a!, b!);
    for (const s of [a!, b!]) expect(versements(s).map((n) => n.amount)).toEqual([480000]);
    expect(versements(a!)[0]!.id).toBe(versements(b!)[0]!.id);
  });
});

async function commande(cwd: string, args: string[]): Promise<Record<string, any>> {
  let proposition: string | undefined;
  let rendu: Record<string, any> = {};
  for (let i = 0; i < 2; i++) {
    let sortie = '';
    const code = await executer([...args, ...(proposition ? ['--valider', proposition] : [])], { cwd, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) });
    if (code !== 0) throw new Error(sortie);
    rendu = JSON.parse(sortie);
    proposition = rendu['proposal'];
  }
  return rendu;
}

describe('[niveau 1] #848 · 3 — les mêmes gestes par la ligne de commande, échangés par paquet', () => {
  it.each([
    ['reviser-besoin', ['reviser-besoin', '--montant', '8000'], 8000, true],
    ['corriger-besoin --vaut suivante', ['corriger-besoin', '--montant', '8000', '--vaut', 'suivante'], 8000, true],
    ['reviser-besoin au même montant', ['reviser-besoin', '--montant', '7000'], 7000, false],
  ] as const)('reviser-besoin d’un côté, %s de l’autre', async (_nom, second, montant, conflit) => {
    const source = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique', now });
    base(source);
    const octets = source.export();
    const [a, b] = ['a', 'b'].map((x) => {
      const d = mkdtempSync(join(tmpdir(), `tirelire-848-${x}-`));
      dossiers.push(d);
      writeFileSync(join(d, 'f.sqlite'), octets);
      return d;
    }) as [string, string];
    for (const d of [a, b]) await relierLeFichier(join(d, 'f.sqlite'));
    const [geste, ...options] = second;
    await commande(a, ['reviser-besoin', 'f.sqlite', '--date', LE_20, '--besoin', EAU, '--montant', '7000']);
    await commande(b, [geste, 'f.sqlite', '--date', LE_20, '--besoin', EAU, ...options]);
    let sortie = '';
    expect(await executer(['faire-paquet', 'f.sqlite', '--sortie', join(b, 'p.json')], { cwd: a, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) })).toBe(0);
    const recu = await commande(b, ['recevoir-paquet', 'f.sqlite', '--paquet', 'p.json']);
    const lu = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(b, 'f.sqlite'))) });
    expect(ouvertes(lu).map((n) => n.amount)).toEqual([montant]);
    expect(recu['conflicts'].map((c: any) => [c.table, c.id ?? c.rowId])).toEqual(conflit ? [['needs', ouvertes(lu)[0]!.id]] : []);
  });
});

describe('[niveau 1] #848 · 4 — sur un seul appareil', () => {
  it('réviser, supprimer la version ouverte, réviser de nouveau pour la même période : une ligne neuve, la supprimée reste supprimée', async () => {
    const [a] = await appareils(1);
    GESTES['« Réviser »']!(a!, 7000);
    const premiere = ouvertes(a!)[0]!.id;
    a!.remove('needs', premiere);
    const { activeTo: _fin, ...rouvert } = besoin(a!, EAU);
    a!.upsert('needs', rouvert);
    GESTES['« Réviser »']!(a!, 7500);
    expect(ouvertes(a!).map((n) => [n.activeFrom, n.amount])).toEqual([['2026-02-01', 7500]]);
    expect(ouvertes(a!)[0]!.id).not.toBe(premiere);
  });
});
