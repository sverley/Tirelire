/**
 * Harnais d'audit de #578 (avec `paire-synchronisee-578-cli-harnais.test.ts` et
 * `apps/web/test/paire-synchronisee-578-ecran-harnais.test.ts`), composé des tests du
 * codeur et complété : la même opération importée de deux sources par deux instances, réunie par la
 * synchronisation. Le paquet d'une autre version est refusé par le test de niveau 0 d'`action-du-flux-harnais`.
 * Relevés inventés (D84).
 *
 * Niveaux (D83) : 0, accepter ne perd ni ne réécrit ce que l'utilisateur a décidé ; 1, le mouvement compte une
 * fois, ce qui est dit distinct le reste, et les instances convergent (I2, I8), le format se refuse (C8) ; 2, ce qui se propose.
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  PROCESS_ALERT_CODES,
  acceptSamePair,
  accountBalance,
  alive,
  budgetPeriodContaining,
  computePlan,
  distinctOperationsOf,
  distinctPair,
  doublesRapprochements,
  ecrireImport,
  ecritureImport,
  exampleLedger,
  exportBundleFor,
  importBundle,
  indexLedger,
  lireReleve,
  normalizeLabel,
  operationsToProcess,
  preparerReleve,
  profilDuReleve,
  readAlerts,
  readDurationTotals,
  refuseSamePair,
  relireReleve,
  removeOperations,
  reviewCategories,
  sameOperationPairs,
  tirelireBalance,
  trancherDoubleRapprochement,
  undoResumption,
  withdrawDistinctPair,
  writeEcriture,
  type Ledger,
  type Operation,
  type SamePairProposalAlert,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const JOUR = '2026-10-20';
type L = { date: string; label: string; montant: string };

const jma = (d: string) => d.split('-').reverse().join('/');
const csv = (ls: L[]) => ['Date;Libellé;Montant', ...ls.map((l) => [jma(l.date), l.label, l.montant.replace('.', ',')].join(';'))].join('\n') + '\n';

/** L'import, comme à l'écran ; `cases` corrige la case « même opération » de tous les doublons probables, ou ne la coche qu'à ces jours. */
async function importer(store: LedgerStore, ls: L[], cases?: boolean | number[]) {
  const releve = await lireReleve(new TextEncoder().encode(csv(ls)), 'r.csv');
  if (releve.format === 'ofx') throw new Error('OFX');
  const ledger = store.load();
  const r = relireReleve(ledger, releve.rows, profilDuReleve(ledger, releve.rows, 'r.csv', 'profil').profile);
  const profile = { ...r.profile, accountId: P };
  const p = preparerReleve(ledger, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  const jour = (k: string) => Number(p.prep.candidates.find((c) => c.row.line === Number(k))!.operation.date.slice(8));
  const decisions = cases === undefined ? p.decisions : Object.fromEntries(Object.keys(p.decisions).map((k) => [k, Array.isArray(cases) ? cases.includes(jour(k)) : cases]));
  return { decisions: p.decisions, bilan: ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions, profile, comptes: profile.accountMap, remember: r.remember })) };
}

async function exemple(): Promise<LedgerStore> {
  const store = await relie({ sqlJs: SQL, siteId: 'origine' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  return store;
}
const rouvrir = (octets: Uint8Array, siteId: string) => relie({ sqlJs: SQL, bytes: octets, instance: { siteId } });
async function deuxInstances(prepare: (s: LedgerStore) => void = () => {}): Promise<[LedgerStore, LedgerStore]> {
  const origine = await exemple();
  prepare(origine);
  const octets = origine.export();
  return [await rouvrir(octets, 'aaaa'), await rouvrir(octets, 'bbbb')];
}
const vers = (de: LedgerStore, a: LedgerStore) => importBundle(a, JSON.parse(JSON.stringify(exportBundleFor(de, undefined, 'X')))).conflicts;
const synchroniser = (a: LedgerStore, b: LedgerStore) => [...vers(a, b), ...vers(b, a), ...vers(a, b)];

const op = (l: Ledger, label: string): Operation => {
  const o = alive(l.operations).filter((x) => x.label === label);
  if (o.length !== 1) throw new Error(`${label} : ${o.length}`);
  return o[0]!;
};
const brut = (o: unknown) => JSON.stringify(o, (_k, v: unknown) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v), 1);
const contenu = (l: Ledger) => [l.operations, l.subOperations, l.distinctPairs].map((x) => alive(x as never[]).map(brut).sort());
const alertesPaires = (l: Ledger) => readAlerts(l, { today: JOUR }).filter((a): a is SamePairProposalAlert => a.code === 'samePairProposal');
const aTraiter = (l: Ledger) => operationsToProcess(l, readAlerts(l, { today: JOUR }, PROCESS_ALERT_CODES)).map((x) => x.operation.label);
const solde = (l: Ledger) => accountBalance(l.accounts.find((a) => a.id === P)!, l, JOUR);
const calculs = (l: Ledger) => {
  const periode = budgetPeriodContaining(JOUR, l.settings.periodStartDay);
  return brut([l.accounts.map((a) => accountBalance(a, l, JOUR)), l.tirelires.map((t) => tirelireBalance(t, indexLedger(l), JOUR)), computePlan(l, JOUR), reviewCategories(l, [periode], JOUR), readDurationTotals(l, [periode], JOUR)]);
};
/** Verrouille une opération, avec une seule part de cette catégorie et de cette tirelire. */
function verrouiller(s: LedgerStore, label: string, categoryId: string, tirelireId: string) {
  const o = op(s.load(), label);
  s.upsert('operations', { ...o, state: 'locked' });
  s.upsert('subOperations', { id: `part-${o.id}`, operationId: o.id, categoryId, tirelireId, share: { kind: 'variable' } as never });
}

const ACHAT: L = { date: '2026-10-05', label: 'Epicerie Exemple', montant: '-54.20' };
const MEME: L = { date: '2026-10-07', label: 'CB EPICERIE EXEMPLE', montant: '-54.20' };
async function reunies(avant: (a: LedgerStore, b: LedgerStore) => void = () => {}): Promise<[LedgerStore, LedgerStore]> {
  const [a, b] = await deuxInstances();
  await importer(a, [ACHAT]);
  await importer(b, [MEME]);
  avant(a, b);
  expect(synchroniser(a, b)).toEqual([]);
  return [a, b];
}
const accepter = (s: LedgerStore, garde?: string) => {
  const p = sameOperationPairs(s.load())[0]!;
  const r = acceptSamePair(s.load(), p.firstId, p.secondId, garde);
  if (!r.ok) throw new Error(r.message);
  writeEcriture(s, r.patch);
  return r.headId;
};

describe('[niveau 1] #578 · 1. en attendant la réponse', () => {
  it('les deux lignes restent, sans rapprochement écrit ; la paire se propose sur chaque instance, les deux comptent, et elle le dit', async () => {
    const [a, b] = await reunies((x) => verrouiller(x, ACHAT.label, 'cat-alim', 'env-alim'));
    for (const s of [a, b]) {
      const l = s.load();
      expect([op(l, ACHAT.label), op(l, MEME.label)].map((o) => o.resumedOperationId)).toEqual([undefined, undefined]);
      const [p, ...reste] = alertesPaires(l);
      expect(reste).toEqual([]);
      expect(p!.operations.map((o) => o.label).sort()).toEqual([MEME.label, ACHAT.label].sort());
      expect(p!.operations.find((o) => o.label === ACHAT.label)).toMatchObject({ date: ACHAT.date, accountId: P, amount: -5420, parts: [{ categoryId: 'cat-alim', tirelireId: 'env-alim', amount: -5420 }] });
      expect(p).toMatchObject({ obvious: true, choice: false, headId: op(l, MEME.label).id });
      expect(p!.message).toContain('les deux comptent');
      expect(aTraiter(l)).toEqual(expect.arrayContaining([ACHAT.label, MEME.label]));
    }
    expect(calculs(a.load())).toBe(calculs(b.load()));
    // En attendant, les calculs sont ceux de la paire dite distincte ; acceptée, l'opération compte une fois.
    const attente = a.load();
    const p = sameOperationPairs(attente)[0]!;
    expect(calculs({ ...attente, distinctPairs: [distinctPair(p.firstId, p.secondId)] })).toBe(calculs(attente));
    accepter(a);
    expect(solde(a.load())).toBe(solde(attente) + 5420);
    expect(alertesPaires(a.load())).toEqual([]);
  });

  it('réalisée des deux côtés, la même occurrence d’un flux compte deux fois en attendant, une fois après l’accord, qui lève le double', async () => {
    const [a, b] = await deuxInstances();
    const avant = solde(a.load());
    const f = a.load().plannedFlows.find((x) => x.id === 'flow-credit')!;
    for (const [s, id, label] of [[a, 'op-x', 'Echeance pret exemple'], [b, 'op-y', 'PRLV ECHEANCE PRET EXEMPLE']] as const)
      s.upsert('operations', { id, accountId: P, origin: 'imported', date: '2026-10-05', label, normalizedLabel: normalizeLabel(label), amount: f.amount, state: 'locked', plannedFlowId: f.id, plannedDate: '2026-10-05' });
    synchroniser(a, b);
    for (const s of [a, b]) expect(solde(s.load())).toBe(avant + 2 * f.amount);
    accepter(a);
    synchroniser(a, b);
    for (const s of [a, b]) {
      expect(doublesRapprochements(s.load())).toEqual([]);
      expect(alive(s.load().operations).filter((o) => /^op-[xy]$/.test(o.id) && o.plannedFlowId === f.id)).toHaveLength(1);
      expect(solde(s.load())).toBe(avant + f.amount);
    }
  });
});

describe('[niveau 2] #578 · 1 et 2. ce qui se propose', () => {
  it('une paire que d’autres disputent n’est pas évidente ; toutes comptent, et elle le dit', async () => {
    const [a, b] = await deuxInstances();
    const avant = solde(a.load());
    await importer(a, [ACHAT, { ...ACHAT, date: '2026-10-07' }]);
    await importer(b, [{ ...MEME, date: '2026-10-06' }]);
    synchroniser(a, b);
    for (const s of [a, b]) {
      const [p, ...reste] = alertesPaires(s.load());
      expect(reste).toEqual([]);
      expect(p).toMatchObject({ obvious: false });
      expect(p!.message).toContain('les deux comptent');
      expect(solde(s.load())).toBe(avant - 3 * 5420);
    }
    expect(calculs(a.load())).toBe(calculs(b.load()));
  });

  it('une saisie et deux identiques que leur rang distingue ne se proposent pas', async () => {
    const [a, b] = await deuxInstances((s) => {
      s.upsert('operations', { id: 'saisie', accountId: P, origin: 'manual', date: ACHAT.date, label: ACHAT.label, normalizedLabel: normalizeLabel(ACHAT.label), amount: -5420, state: 'locked' });
    });
    await importer(a, [ACHAT]);
    await importer(b, [ACHAT, ACHAT]);
    synchroniser(a, b);
    for (const s of [a, b]) {
      expect(sameOperationPairs(s.load())).toEqual([]);
      expect(alive(s.load().operations).filter((o) => o.label === ACHAT.label && o.origin === 'imported')).toHaveLength(2);
    }
  });

  it('deux paiements identiques venus de deux sources : chaque ligne trouve la sienne, à l’import comme après la synchronisation', async () => {
    const source1 = [ACHAT, { ...ACHAT, date: '2026-10-06' }];
    const source2 = [{ ...MEME, date: '2026-10-05' }, { ...MEME, date: '2026-10-06' }];
    const seul = await exemple();
    await importer(seul, source1);
    expect((await importer(seul, source2, true)).bilan.resumed).toBe(2);
    expect(new Set(alive(seul.load().operations).flatMap((o) => (o.resumedOperationId ? [o.resumedOperationId] : []))).size).toBeGreaterThanOrEqual(2);

    const [a, b] = await deuxInstances();
    const avant = solde(a.load());
    await importer(a, source1);
    await importer(b, source2);
    synchroniser(a, b);
    let n = 0;
    while (sameOperationPairs(a.load()).length) {
      accepter(a);
      n++;
    }
    expect(n).toBe(2);
    expect(solde(a.load())).toBe(avant - 2 * 5420);
  });
});

describe('[niveau 2] #578 · 3. une instance seule ne se propose rien à elle-même', () => {
  const quinzaine = Array.from({ length: 7 }, (_, i): L => ({ date: `2026-10-${String(1 + 2 * i).padStart(2, '0')}`, label: 'CB BOULANGERIE EXEMPLE', montant: '-3.10' }));
  it('le même achat un jour sur deux pendant deux semaines : rien, ici ni sur l’autre instance ; toutes comptent', async () => {
    const [a, b] = await deuxInstances();
    const avant = solde(a.load());
    await importer(a, quinzaine);
    expect(synchroniser(a, b)).toEqual([]);
    for (const s of [a, b]) {
      expect(sameOperationPairs(s.load())).toEqual([]);
      expect(solde(s.load())).toBe(avant - 7 * 310);
    }
    // Seules se gardent les paires qui se proposeraient sinon : à trois jours au plus, jamais toutes (21).
    expect(alive(a.load().distinctPairs).length).toBeLessThanOrEqual(6);
  });
  it('une ligne décochée est dite distincte de celle qu’elle montrait ; cochée, elle la rapproche ; aucune ne se propose', async () => {
    for (const coche of [true, false]) {
      const s = await exemple();
      await importer(s, [ACHAT]);
      await importer(s, [MEME], coche);
      const l = s.load();
      const [x, y] = [op(l, ACHAT.label), op(l, MEME.label)];
      expect(sameOperationPairs(l)).toEqual([]);
      expect(y.resumedOperationId).toBe(coche ? x.id : undefined);
      expect(alive(l.distinctPairs).map((p) => p.id)).toEqual(coche ? [] : [distinctPair(x.id, y.id).id]);
    }
  });
});

describe('[niveau 0] #578 · 4 et 5. accepter', () => {
  it('écrit les lignes que l’import écrit, par les deux voies sur la même base', async () => {
    const prepare = (s: LedgerStore) => {
      verrouiller(s, ACHAT.label, 'cat-alim', 'env-alim');
      s.upsert('operations', { ...op(s.load(), ACHAT.label), oneOff: true });
    };
    const base = await exemple();
    await importer(base, [ACHAT]);
    prepare(base);
    const octets = base.export();
    const parImport = await rouvrir(octets, 'aaaa');
    expect((await importer(parImport, [MEME])).bilan.resumed).toBe(1);

    const parGeste = await rouvrir(octets, 'aaaa');
    const autre = await exemple();
    await importer(autre, [MEME]);
    for (const o of alive(autre.load().operations).filter((x) => x.label === MEME.label)) parGeste.upsert('operations', o);
    const tete = accepter(parGeste);
    expect(tete).toBe(op(parGeste.load(), MEME.label).id);
    expect(contenu(parGeste.load())).toEqual(contenu(parImport.load()));

    // Défait par le geste de #577 : les deux comptent, et la paire ne revient pas.
    const avant = solde(parGeste.load());
    writeEcriture(parGeste, undoResumption(parGeste.load(), tete));
    expect(solde(parGeste.load())).toBe(avant - 5420);
    expect(sameOperationPairs(parGeste.load())).toEqual([]);
  });

  it('les deux verrouillées et classées autrement : rien sans le choix ; celle qui est gardée rapproche l’autre avec son classement', async () => {
    for (const gardee of [ACHAT, MEME]) {
      const [a] = await reunies((x, y) => {
        verrouiller(x, ACHAT.label, 'cat-alim', 'env-alim');
        verrouiller(y, MEME.label, 'cat-sante', 'env-sante');
      });
      const l = a.load();
      const p = alertesPaires(l)[0]!;
      expect(p.choice).toBe(true);
      expect(p.operations.map((o) => o.parts[0]!.categoryId).sort()).toEqual(['cat-alim', 'cat-sante']);
      expect(acceptSamePair(l, p.firstId, p.secondId)).toMatchObject({ ok: false, choice: true });
      const { id } = op(l, gardee.label);
      expect(accepter(a, id)).toBe(id);
      const apres = a.load();
      expect(op(apres, gardee.label)).toMatchObject({ state: 'locked', resumedOperationId: op(l, gardee === ACHAT ? MEME.label : ACHAT.label).id });
      expect(alive(apres.subOperations).filter((s) => s.operationId === id).map((s) => s.categoryId)).toEqual([gardee === ACHAT ? 'cat-alim' : 'cat-sante']);
    }
  });
});

describe('[niveau 1] #578 · 6. acceptée sur deux instances', () => {
  it('dans le même sens : mêmes lignes, aucun conflit', async () => {
    const [a, b] = await reunies();
    const ancienne = op(a.load(), ACHAT.label).id;
    expect([accepter(a), accepter(b)]).toEqual([ancienne, ancienne]);
    expect(contenu(a.load())).toEqual(contenu(b.load()));
    expect(synchroniser(a, b)).toEqual([]);
    expect(contenu(a.load())).toEqual(contenu(b.load()));
    expect(doublesRapprochements(a.load())).toEqual([]);
  });

  it('dans deux sens opposés : elle compte une fois, la même partout, et se tranche ; ou se défait', async () => {
    const classees = (x: LedgerStore, y: LedgerStore) => {
      verrouiller(x, ACHAT.label, 'cat-alim', 'env-alim');
      verrouiller(y, MEME.label, 'cat-sante', 'env-sante');
    };
    for (const garde of [ACHAT.label, MEME.label, undefined]) {
      const [a, b] = await reunies(classees);
      const enAttendant = solde(a.load());
      accepter(a, op(a.load(), ACHAT.label).id);
      accepter(b, op(b.load(), MEME.label).id);
      synchroniser(a, b);
      expect(calculs(a.load())).toBe(calculs(b.load()));
      for (const s of [a, b]) {
        expect(solde(s.load())).toBe(enAttendant + 5420);
        const [d, ...reste] = doublesRapprochements(s.load());
        expect(reste).toEqual([]);
        expect(d).toMatchObject({ crossed: { countedId: op(s.load(), ACHAT.label).id } });
        expect(d!.operations).toHaveLength(2);
      }
      writeEcriture(a, garde ? trancherDoubleRapprochement(a.load(), op(a.load(), garde).id) : undoResumption(a.load(), op(a.load(), ACHAT.label).id));
      synchroniser(a, b);
      for (const s of [a, b]) {
        const l = s.load();
        expect(doublesRapprochements(l)).toEqual([]);
        expect([ACHAT.label, MEME.label].filter((x) => op(l, x).resumedOperationId)).toEqual(garde ? [garde] : []);
        expect(solde(l)).toBe(garde ? enAttendant + 5420 : enAttendant);
        expect(sameOperationPairs(l)).toEqual([]);
      }
    }
  }, 60_000);
});

describe('[niveau 1] #578 · 7 et 8. refuser, et revenir', () => {
  it('refusée des deux côtés, elle converge sans conflit et ne revient pas ; retirée, elle se propose de nouveau', async () => {
    const [a, b] = await reunies((x) => verrouiller(x, ACHAT.label, 'cat-alim', 'env-alim'));
    const avant = solde(a.load());
    for (const s of [a, b]) {
      const p = sameOperationPairs(s.load())[0]!;
      writeEcriture(s, refuseSamePair(s.load(), p.secondId, p.firstId));
    }
    expect(synchroniser(a, b)).toEqual([]);
    const c = await LedgerStore.create({ sqlJs: SQL, bytes: b.export(), verifier: true });
    for (const s of [a, b, c]) {
      const l = s.load();
      expect(sameOperationPairs(l)).toEqual([]);
      expect(solde(l)).toBe(avant);
      expect(aTraiter(l)).not.toContain(ACHAT.label);
      expect(distinctOperationsOf(l, op(l, ACHAT.label).id).map((d) => d.operation)).toEqual([op(l, MEME.label)]);
    }
    const l = b.load();
    writeEcriture(b, withdrawDistinctPair(l, op(l, MEME.label).id, op(l, ACHAT.label).id));
    synchroniser(a, b);
    for (const s of [a, b]) {
      expect(sameOperationPairs(s.load())).toHaveLength(1);
      expect(distinctOperationsOf(s.load(), op(s.load(), ACHAT.label).id)).toEqual([]);
    }
  });
});

describe('[niveau 1] #578 · 3. deux achats que l’import a dits distincts le restent', () => {
  const [ICI, LA] = ['Boulangerie Exemple', 'CB BOULANGERIE EXEMPLE'];
  const pain = (label: string, ...jours: number[]) => jours.map((j): L => ({ date: `2026-10-0${j}`, label, montant: '-12.00' }));
  const du = (l: Ledger, label: string, jour: number) => alive(l.operations).find((o) => o.label === label && o.date === `2026-10-0${jour}`)!.id;
  const CAS: Array<[string, (s: LedgerStore) => Promise<unknown>, [string, number]]> = [
    ['deux lignes du même relevé', async (s) => (await importer(s, pain(ICI, 8)), await importer(s, pain(LA, 6, 8), [8])), [ICI, 8]],
    ['une ligne décochée et une opération déjà là', async (s) => (await importer(s, pain(ICI, 8)), await importer(s, pain(LA, 8), true), await importer(s, pain(LA, 9), false)), [LA, 8]],
  ];
  for (const [cas, preparer, supprimee] of CAS)
    it(`${cas} : supprimer une copie ou défaire le rapprochement les laisse compter tous les deux, ici comme après une synchronisation`, async () => {
      for (const geste of ['supprimer', 'défaire']) {
        const [a, b] = await deuxInstances();
        const avant = solde(a.load());
        await preparer(a);
        synchroniser(a, b);
        for (const s of [a, b]) expect(solde(s.load())).toBe(avant - 2 * 1200);
        // Le geste se fait sur l'autre instance que celle qui a importé.
        const l = b.load();
        writeEcriture(b, geste === 'supprimer' ? removeOperations(l, [du(l, ...supprimee)], true).ecriture! : undoResumption(l, du(l, LA, 8)));
        expect(synchroniser(a, b)).toEqual([]);
        for (const s of [a, b]) {
          // Après une suppression, la question peut se poser de nouveau : elle ne change aucun calcul.
          if (geste === 'défaire') expect(sameOperationPairs(s.load()), geste).toEqual([]);
          expect(solde(s.load()), geste).toBe(avant - (geste === 'supprimer' ? 2 : 3) * 1200);
        }
      }
    });
});

describe('[niveau 2] #578 · 7. supprimer n’est pas répondre', () => {
  it('supprimer l’une ou l’autre des deux opérations ne les dit pas distinctes', async () => {
    for (const laquelle of ['tete', 'autre']) {
      const [a] = await reunies();
      const tete = accepter(a);
      const l = a.load();
      const id = laquelle === 'tete' ? tete : l.operations.find((o) => o.id === tete)!.resumedOperationId!;
      writeEcriture(a, removeOperations(l, [id], true).ecriture!);
      expect(alive(a.load().operations).some((o) => o.id === id)).toBe(false);
      expect(alive(a.load().distinctPairs)).toEqual([]);
    }
  });
});

describe('[niveau 1] #578 · 10 et 11. le format', () => {
  const [X, Y] = ['op-a', 'op-b'];
  const fausses: Array<[string, Record<string, string>]> = [
    ['la même', { id: `distinctes:${X}:${X}`, firstOperationId: X, secondOperationId: X }],
    ['le mauvais ordre', { id: `distinctes:${Y}:${X}`, firstOperationId: Y, secondOperationId: X }],
    ['absente', { id: `distinctes:${X}:op-z`, firstOperationId: X, secondOperationId: 'op-z' }],
    ['la forme de l’identifiant', { id: 'autre', firstOperationId: X, secondOperationId: Y }],
  ];
  it('une paire fausse est refusée à l’écriture, à la réception et à l’ouverture, en nommant la table', async () => {
    for (const [cas, p] of fausses) {
      const s = await exemple();
      for (const id of [X, Y]) s.upsert('operations', { id, accountId: P, origin: 'imported', date: ACHAT.date, label: id, normalizedLabel: id, amount: -100, state: 'untreated' });
      expect(() => s.upsert('distinctPairs', p as never), cas).toThrow(/distinct_pairs/);
      s.upsert('distinctPairs', distinctPair(X, Y));
      const paquet = JSON.parse(JSON.stringify(exportBundleFor(s, undefined, 'X')));
      const ligne = paquet.rows.find((r: { t: string }) => r.t === 'distinct_pairs');
      Object.assign(ligne, { id: p['id'], v: { ...ligne.v, id: p['id'], first_operation_id: p['firstOperationId'], second_operation_id: p['secondOperationId'] } });
      const neuf = await relie({ sqlJs: SQL, siteId: 'neuf' });
      expect(() => importBundle(neuf, paquet), cas).toThrow(/distinct_pairs/);
      expect(alive(neuf.load().distinctPairs), cas).toEqual([]);

      const db = new SQL.Database(s.export());
      db.run('PRAGMA ignore_check_constraints = ON');
      db.run('UPDATE distinct_pairs SET id = ?, first_operation_id = ?, second_operation_id = ?', [p['id']!, p['firstOperationId']!, p['secondOperationId']!]);
      const octets = db.export();
      await expect(LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true }), cas).rejects.toThrow(/distinct_pairs/);
    }
  });
  it('un fichier du format 16, qu’aucune conversion ne reprend (D30), est refusé en le disant ; sans la table, il s’ouvre sans paire', async () => {
    const s = await exemple();
    const db = new SQL.Database(s.export());
    db.run('DROP TABLE distinct_pairs');
    const sans = await LedgerStore.create({ sqlJs: SQL, bytes: db.export(), verifier: true });
    expect(sans.load().distinctPairs).toEqual([]);
    const vieux = new SQL.Database(s.export());
    vieux.run(`UPDATE meta SET value = '16' WHERE key IN ('format_version', 'format_min')`);
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: vieux.export(), verifier: true })).rejects.toThrow(/version antérieure de Tirelire/);
  });
});
