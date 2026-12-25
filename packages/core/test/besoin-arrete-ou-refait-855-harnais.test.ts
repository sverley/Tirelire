// Harnais d'audit de #855 : niveau 1, au registre sous I8. Tests du codeur retenus et complétés, et un témoin rouge.
// Niveau 1 : révisé d'un côté, arrêté ou refait de l'autre, un besoin converge sans doublon ni perte cachée (I8), par
// l'écran comme par la ligne de commande (I12). Données inventées (D84).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  FORMAT_VERSION,
  IncomeChargesSection,
  LedgerStore,
  TirelireSection,
  acceptAdjustment,
  alive,
  brouillonDUnBudget,
  budgetDefiniEnJson,
  budgetPeriodContaining,
  cibleDuBrouillon,
  computePlan,
  exampleLedger,
  fichierAEnregistrer,
  flowAdvancedFields,
  makeBundleFile,
  memoryTransportPair,
  needPanelFields,
  nouveauBrouillon,
  readRealProposals,
  receiveBundleFile,
  relaySync,
  reviseNeed,
  runSync,
  saveNeedPanel,
  uuidv7,
  validerLeBrouillon,
  type AdjustmentSubject,
  type AdjustmentWrite,
  type Conflict,
  type ISODate,
  type Need,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { relie, relier, relierLeFichier } from './jeu-d-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { fichierV04 } from './version-precedente/projet.js';

const SQL = await initSqlJs();
const LE_20 = '2026-01-20';
const EAU = '019a0000-0000-7000-8000-00000000ea00';
const COMPTE = exampleLedger().accounts[0]!.id;
let temps = Date.UTC(2026, 8, 20);
const now = () => (temps += 1000);

let relais: RelaisDEssai | undefined;
const dossiers: string[] = [];
afterEach(async () => {
  await relais?.arreter();
  relais = undefined;
});
afterAll(() => dossiers.forEach((d) => rmSync(d, { recursive: true, force: true })));

type Voie = (de: LedgerStore, a: LedgerStore) => Promise<Conflict[]>;
const VOIES: Record<string, Voie> = {
  'en direct': async (de, a) => {
    const [x, y] = memoryTransportPair();
    return (await Promise.all([runSync(de, x), runSync(a, y)])).flatMap((r) => r.conflicts);
  },
  'par paquet': async (de, a) => {
    const aller = (await receiveBundleFile(a, (await makeBundleFile(de, undefined)).text)).conflicts;
    return [...aller, ...(await receiveBundleFile(de, (await makeBundleFile(a, undefined)).text)).conflicts];
  },
  'par le relais': async (de, a) => {
    const url = (relais ??= await new RelaisDEssai().demarrer()).adresse;
    const out: Conflict[] = [];
    for (const s of [de, a, de]) out.push(...(await relaySync(s, { url })).conflicts);
    return out;
  },
};
const direct = VOIES['en direct']!;

function base(s: LedgerStore): void {
  for (const x of exampleLedger().accounts) s.upsert('accounts', x);
  s.upsert('tirelires', { id: 'eau', name: 'Eau', placement: [], openingBalances: [], openingDate: '2025-12-01' });
  s.upsert('needs', { id: EAU, tirelireId: 'eau', kind: 'recurring', amount: 6000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 1 });
}
async function appareils(n = 2, garnir: (s: LedgerStore) => void = base): Promise<LedgerStore[]> {
  const out: LedgerStore[] = [];
  for (let i = 0; i < n; i++) out.push(await relie({ sqlJs: SQL, siteId: `s${i}`, now }));
  garnir(out[0]!);
  for (const s of out.slice(1)) await direct(out[0]!, s);
  return out;
}
const cible = (s: LedgerStore, asOf: ISODate) =>
  ({
    get ledger() {
      return s.load();
    },
    asOf,
    upsert: (k: never, row: never) => s.upsert(k, row),
    remove: (k: never, id: string) => s.remove(k, id),
    newId: () => uuidv7(),
    mainAccountId: () => alive(s.load().accounts).find((a) => a.kind === 'principal')!.id,
    periodStart: () => budgetPeriodContaining(asOf, s.load().settings.periodStartDay).start,
  }) as never;

const besoins = (s: LedgerStore) => alive(s.load().needs);
const besoin = (s: LedgerStore, id = EAU) => besoins(s).find((n) => n.id === id)!;
/** Ce que les lignes et le Plan disent valoir en février : le Plan ne compte qu'elles. */
function fevrier(s: LedgerStore, tirelireId = 'eau'): Array<number | undefined> {
  const lignes = besoins(s).filter((n) => n.tirelireId === tirelireId && (!n.activeFrom || n.activeFrom <= '2026-02-28') && (!n.activeTo || n.activeTo >= '2026-02-01'));
  const auPlan = computePlan(s.load(), '2026-02-10', LE_20).lines.filter((l) => l.tirelireId === tirelireId && l.needId && l.requested !== 0);
  expect(auPlan.map((l) => l.needId).sort()).toEqual(lignes.map((n) => n.id).sort());
  return lignes.map((n) => n.amount);
}

function reviser(s: LedgerStore, amount: number, id = EAU, le: ISODate = LE_20): string {
  const { closed, opened } = reviseNeed(s.load(), besoin(s, id), le);
  s.upsert('needs', closed);
  s.upsert('needs', { ...opened, amount });
  return opened.id;
}
function rouvrir(s: LedgerStore): void {
  const { activeTo: _fin, ...rouvert } = besoin(s);
  s.upsert('needs', rouvert);
}
const ARRETS: Record<string, (s: LedgerStore) => void> = {
  '« arrêter » à la suppression': (s) => expect(new TirelireSection(cible(s, LE_20)).removeNeed(besoin(s), 'arreter')).toMatchObject({ ok: true }),
  'la date de fin du panneau': (s) => {
    const n = besoin(s);
    const r = saveNeedPanel(n, { ...needPanelFields(n, LE_20), activeTo: '2026-01-31' });
    if (!r.ok) throw new Error(r.message);
    expect(new TirelireSection(cible(s, LE_20)).saveNeedRow(n, r.row)).toMatchObject({ ok: true });
  },
};
const arreter = ARRETS['« arrêter » à la suppression']!;

/** Un conflit sur la suite : une version au montant donné, l'autre supprimée ; `retenu`, celle que garde l'échange. */
function conflitAvecLaSuppression(conflits: Conflict[], montant: number, retenu: 'révisé' | 'arrêté'): void {
  const siens = conflits.filter((c) => c.table === 'needs');
  expect(siens.length).toBeGreaterThan(0);
  for (const c of siens) {
    const [revise, arrete] = retenu === 'révisé' ? [c.kept, c.discarded] : [c.discarded, c.kept];
    expect(revise.v).toMatchObject({ amount: montant, deleted_at: null });
    expect(arrete.v['deleted_at']).toEqual(expect.any(String));
  }
}

describe('[niveau 1] #855 · 1 et 2 — révisé d’un côté, arrêté de l’autre', () => {
  const cas = Object.keys(ARRETS).flatMap((g) => Object.keys(VOIES).flatMap((v) => (['révisé', 'arrêté'] as const).map((dernier) => [g, v, dernier] as const)));
  it.each(cas)('%s, %s, %s en dernier : le dernier geste vaut des deux côtés, et le conflit se montre', async (geste, voie, dernier) => {
    const [a, b] = (await appareils()) as [LedgerStore, LedgerStore];
    const gestes = [() => reviser(a, 7000), () => ARRETS[geste]!(b)];
    for (const g of dernier === 'révisé' ? gestes.reverse() : gestes) g();
    const conflits = await VOIES[voie]!(a, b);
    for (const s of [a, b]) {
      expect(fevrier(s)).toEqual(dernier === 'révisé' ? [7000] : []);
      expect(besoin(s).activeTo).toBe('2026-01-31');
    }
    conflitAvecLaSuppression(conflits, 7000, dernier);
  });

  it.each(['révisé', 'arrêté'] as const)('trois appareils, %s en dernier : le même état sur les trois', async (dernier) => {
    const [a, b, c] = (await appareils(3)) as [LedgerStore, LedgerStore, LedgerStore];
    ARRETS['la date de fin du panneau']!(c);
    if (dernier === 'révisé') arreter(b);
    reviser(a, 7000);
    if (dernier === 'arrêté') arreter(b);
    const conflits: Conflict[] = [];
    for (const [x, y] of [[b, c], [a, b], [b, c], [a, c]] as const) conflits.push(...(await direct(x, y)));
    for (const s of [a, b, c]) expect(fevrier(s)).toEqual(dernier === 'révisé' ? [7000] : []);
    conflitAvecLaSuppression(conflits, 7000, dernier);
  });

  it('témoin rouge · un arrêt qui n’écrit que la fin du besoin', async () => {
    const [a, b] = (await appareils()) as [LedgerStore, LedgerStore];
    reviser(a, 7000);
    b.upsert('needs', { ...besoin(b), activeTo: '2026-01-31' });
    const conflits = await direct(a, b);
    expect(() => conflitAvecLaSuppression(conflits, 7000, 'arrêté')).toThrow();
    expect(fevrier(b)).toEqual([7000]);
  });
});

describe('[niveau 1] #855 · 2 — arrêté dans l’assistant', () => {
  it.each([false, true])('la validation écrit l’arrêt (brouillon enregistré puis repris : %s), et la révision de l’autre appareil donne un conflit', async (repris) => {
    const [a, b] = (await appareils()) as [LedgerStore, LedgerStore];
    const projet = a.load();
    let brouillon = nouveauBrouillon(projet);
    expect(new TirelireSection(cibleDuBrouillon(projet, brouillon, LE_20, () => uuidv7())).removeNeed(besoin(a), 'arreter')).toMatchObject({ ok: true });
    if (repris) {
      const lu = brouillonDUnBudget(projet, JSON.stringify(budgetDefiniEnJson(fichierAEnregistrer(projet, brouillon))));
      if (!lu.ok) throw new Error(lu.message);
      brouillon = lu.brouillon;
    }
    validerLeBrouillon(a, a.load(), brouillon);
    reviser(b, 7000);
    conflitAvecLaSuppression(await direct(a, b), 7000, 'révisé');
    expect(fevrier(a)).toEqual([7000]);
    expect(fevrier(b)).toEqual([7000]);
  });
});

describe('[niveau 1] #855 · 2 — les réserves', () => {
  const AOUT = '2026-08-10';
  const section = (s: LedgerStore, le: ISODate) => new IncomeChargesSection(cible(s, le));
  const versementsOuverts = (s: LedgerStore) => besoins(s).filter((n) => n.kind === 'payout' && !n.activeTo).map((n) => n.amount);

  it.each(['révisé', 'arrêté'] as const)('le versement d’une réserve, %s en dernier', async (dernier) => {
    const [a, b] = (await appareils(2, (s) => {
      for (const x of exampleLedger().accounts) s.upsert('accounts', x);
      expect(section(s, '2026-01-05').ajouter('income', { name: 'Prime', amount: 240000, interval: 1, unit: 'year', date: '2026-06-15', accountId: COMPTE, spread: true })).toMatchObject({ ok: true });
    })) as [LedgerStore, LedgerStore];
    const prime = (s: LedgerStore) => alive(s.load().plannedFlows).find((f) => f.name === 'Prime' && !f.activeTo)!;
    const gestes = [() => expect(section(a, AOUT).changerMontant(prime(a), 360000, 'suivante')).toBe(''), () => expect(section(b, AOUT).repartir(prime(b), false, 'suivante')).toBe('')];
    for (const g of dernier === 'révisé' ? gestes.reverse() : gestes) g();
    const conflits = await direct(a, b);
    for (const s of [a, b]) expect(versementsOuverts(s)).toEqual(dernier === 'révisé' ? [360000] : []);
    conflitAvecLaSuppression(conflits, 360000, dernier);
  });

  it.each(['révisé', 'arrêté'] as const)('la proposition acceptée qui arrête un revenu saisonnier, %s en dernier', async (dernier) => {
    const LE = '2026-09-20';
    const [a, b] = (await appareils(2, (s) => {
      for (const x of exampleLedger().accounts) s.upsert('accounts', x);
      const f = section(s, '2026-01-05');
      expect(f.ajouter('income', { name: 'Location', amount: undefined, accountId: COMPTE, seasonal: true, annualTotal: 960000, months: [5, 6, 7, 8] })).toMatchObject({ ok: true });
      const loc = f.flows.find((x) => x.name === 'Location')!;
      expect(f.enregistrerPanneau(loc, 'income', { ...flowAdvancedFields(loc), labelPattern: 'location' })).toBe('');
      s.upsert('operations', { id: 'achat', accountId: COMPTE, origin: 'imported', date: LE, label: 'ACHAT', normalizedLabel: 'achat', amount: -1200, state: 'untreated' });
    })) as [LedgerStore, LedgerStore];
    const accepter = () => {
      const p = readRealProposals(b.load(), LE).find((x) => JSON.stringify(x).includes('stopsOn'))!;
      const w = acceptAdjustment(b.load(), LE, p.subject as AdjustmentSubject) as AdjustmentWrite;
      expect(alive(w.needs)).toMatchObject([{ kind: 'payout', activeTo: '2026-09-30' }]);
      for (const n of w.needs) b.upsert('needs', n);
      for (const f of w.flows ?? []) b.upsert('plannedFlows', f);
    };
    const gestes = [() => void reviser(a, 720000, besoins(a).find((n) => n.kind === 'payout')!.id, LE), accepter];
    for (const g of dernier === 'révisé' ? gestes.reverse() : gestes) g();
    const conflits = await direct(a, b);
    for (const s of [a, b]) expect(versementsOuverts(s)).toEqual(dernier === 'révisé' ? [720000] : []);
    conflitAvecLaSuppression(conflits, 720000, dernier);
  });
});

describe('[niveau 1] #855 · 3 — arrêté des deux côtés', () => {
  const noms = Object.keys(ARRETS);
  it.each(noms.flatMap((x) => noms.map((y) => [x, y] as const)))('%s, puis %s : arrêté, sans conflit', async (x, y) => {
    const [a, b] = (await appareils()) as [LedgerStore, LedgerStore];
    ARRETS[x]!(a);
    ARRETS[y]!(b);
    expect(await direct(a, b)).toEqual([]);
    for (const s of [a, b]) expect(fevrier(s)).toEqual([]);
  });
});

describe('[niveau 1] #855 · 4 et 5 — défait et refait d’un côté, révisé de l’autre', () => {
  const DEFAITS: Record<string, (s: LedgerStore) => void> = {
    'révisé à 70 €, supprimé, rouvert, révisé à 75 €': (s) => {
      s.remove('needs', reviser(s, 7000));
      rouvrir(s);
      reviser(s, 7500);
    },
    'arrêté, rouvert, révisé à 75 €': (s) => {
      arreter(s);
      rouvrir(s);
      reviser(s, 7500);
    },
  };
  const cas = Object.keys(DEFAITS).flatMap((g) => Object.keys(VOIES).flatMap((v) => [7500, 8000].map((dernier) => [g, v, dernier] as const)));
  it.each(cas)('%s, %s, %d centimes en dernier : un seul besoin, 75 € contre 80 €', async (geste, voie, dernier) => {
    const [a, b] = (await appareils()) as [LedgerStore, LedgerStore];
    const gestes = [() => DEFAITS[geste]!(a), () => void reviser(b, 8000)];
    for (const g of dernier === 7500 ? gestes.reverse() : gestes) g();
    const conflits = await VOIES[voie]!(a, b);
    for (const s of [a, b]) expect(fevrier(s)).toEqual([dernier]);
    expect(conflits.length).toBeGreaterThan(0);
    for (const c of conflits) expect(c).toMatchObject({ table: 'needs', kept: { v: { amount: dernier, deleted_at: null } }, discarded: { v: { amount: 15500 - dernier, deleted_at: null } } });
  });
});

describe('[niveau 1] #855 · 6 — sur un seul appareil', () => {
  it('arrêter, rouvrir, puis réviser : une seule version en février, janvier inchangé', async () => {
    const [a] = (await appareils(1)) as [LedgerStore];
    const janvier = () => computePlan(a.load(), '2026-01-10', LE_20).totals;
    const avant = janvier();
    arreter(a);
    expect(fevrier(a)).toEqual([]);
    expect(janvier()).toEqual(avant);
    rouvrir(a);
    expect(fevrier(a)).toEqual([6000]);
    reviser(a, 7000);
    expect(besoins(a).map((n) => [n.activeFrom, n.activeTo, n.amount])).toEqual([['2026-02-01', undefined, 7000], [undefined, '2026-01-31', 6000]]);
    expect(fevrier(a)).toEqual([7000]);
    expect(janvier()).toEqual(avant);
  });

  it.each(Object.keys(ARRETS))('%s : une suite déjà vivante reste, et une révision ne la remplace pas', async (geste) => {
    const [a] = (await appareils(1)) as [LedgerStore];
    const suite = reviser(a, 7000);
    rouvrir(a);
    ARRETS[geste]!(a);
    expect(fevrier(a)).toEqual([7000]);
    rouvrir(a);
    expect(reviser(a, 7500)).not.toBe(suite);
    expect(besoin(a, suite)).toMatchObject({ amount: 7000 });
  });
});

describe('[niveau 1] #855 · 7 — un fichier d’avant', () => {
  it('écrit par la v0.4, sans ligne pour la suite : il s’ouvre, se révise et s’arrête de même ; le format ne change pas', async () => {
    const LE = '2026-03-20';
    // Le premier appareil l'ouvre, et chacun repart de ce qu'il en enregistre : un seul jeu de données.
    const octets = (await LedgerStore.create({ sqlJs: SQL, bytes: fichierV04(), verifier: true, now })).export();
    const [a, b] = (await Promise.all(['a', 'b'].map(async (siteId) => relier(await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true, siteId, now }))))) as [LedgerStore, LedgerStore];
    reviser(a, 35000, 'b-courses', LE);
    expect(new TirelireSection(cible(b, LE)).removeNeed(besoin(b, 'b-courses'), 'arreter')).toMatchObject({ ok: true });
    const conflits = await direct(a, b);
    for (const s of [a, b]) {
      expect(besoins(s).filter((n) => n.tirelireId === 'courses').map((n) => [n.id, n.activeTo])).toEqual([['b-courses', '2026-04-02']]);
      const relu = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
      expect(relu.load().needs).toEqual(s.load().needs);
    }
    conflitAvecLaSuppression(conflits, 35000, 'arrêté');
    expect(FORMAT_VERSION).toBe(17);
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

describe('[niveau 1] #855 · 2 — par la ligne de commande, échangé par paquet', () => {
  it.each([
    ['supprimer-ligne --retrait arreter', ['supprimer-ligne', '--retrait', 'arreter']],
    ['panneau-besoin --fin', ['panneau-besoin', '--fin', '2026-01-31']],
  ] as const)('reviser-besoin d’un côté, %s de l’autre', async (_nom, [geste, ...options]) => {
    const source = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique', now });
    base(source);
    const octets = source.export();
    const [a, b] = ['a', 'b'].map((x) => {
      const d = mkdtempSync(join(tmpdir(), `tirelire-855-${x}-`));
      dossiers.push(d);
      writeFileSync(join(d, 'f.sqlite'), octets);
      return d;
    }) as [string, string];
    for (const d of [a, b]) await relierLeFichier(join(d, 'f.sqlite'));
    await commande(a, ['reviser-besoin', 'f.sqlite', '--date', LE_20, '--besoin', EAU, '--montant', '7000']);
    await commande(b, [geste, 'f.sqlite', '--date', LE_20, '--besoin', EAU, ...options]);
    let sortie = '';
    expect(await executer(['faire-paquet', 'f.sqlite', '--sortie', join(b, 'p.json')], { cwd: a, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) })).toBe(0);
    const recu = await commande(b, ['recevoir-paquet', 'f.sqlite', '--paquet', 'p.json']);
    const lu = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(b, 'f.sqlite'))) });
    expect(fevrier(lu)).toEqual([]);
    expect(recu['conflicts'].map((c: any) => c.table)).toEqual(['needs']);
  });
});
