/**
 * Harnais d'audit de #537, composé parmi les tests du codeur : les automatismes proposés, sur un grand livre construit à la main (points 1 à 5, 7, 9 et 11), et
 * la ligne de commande qui fait ce que fait l'écran (point 14). Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive,
  applyAutomations,
  applyPatchToLedger,
  automationProposals,
  bottomRank,
  emptyLedger,
  keepAutomationProposal,
  LEDGER_KEYS,
  LedgerStore,
  normalizeLabel,
  rankBetween,
  readLabelSearch,
  runPipeline,
  withIdSource,
  writeEcriture,
  type Automation,
  type Ledger,
  type Operation,
  type SubOperation,
} from '../src/index.js';
import { executer, generateurIds } from '../bin/commandes.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';

let n = 0;
type Plus = Partial<Operation> & { cat?: string | string[]; tir?: string };
/** Une opération, verrouillée et classée si `cat` est donné ; plusieurs catégories, plusieurs parts. */
function ajouter(l: Ledger, label: string, { cat, tir, ...plus }: Plus = {}): Operation {
  const i = n++;
  const o: Operation = { id: `op-${String(i).padStart(4, '0')}`, accountId: CC, origin: 'imported', date: `2026-${String((i % 12) + 1).padStart(2, '0')}-03`, label, normalizedLabel: normalizeLabel(label), amount: -2000 - i, state: cat ? 'locked' : 'untreated', ...plus };
  l.operations.push(o);
  const cats = cat === undefined ? [] : [cat].flat();
  cats.forEach((categoryId, k) => l.subOperations.push({ id: `sub-${i}-${k}`, operationId: o.id, categoryId, ...(tir ? { tirelireId: tir } : {}), share: k ? { kind: 'fixed', amount: -100 } : { kind: 'variable' } } as SubOperation));
  return o;
}
function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' }, { id: 'acc-autre', name: 'Autre compte', kind: 'courant', openingBalance: 0, openingDate: '2025-01-01' });
  l.tirelires.push({ id: 'tir-courses', name: 'Courses', placement: [{ accountId: CC, share: { kind: 'variable' } }], openingBalances: [], openingDate: '2025-01-01' });
  l.categories.push(
    { id: 'alim', name: 'Alimentation', nature: 'expense' },
    { id: 'courses', name: 'Courses', nature: 'expense', parentId: 'alim' },
    { id: 'loisirs', name: 'Loisirs', nature: 'expense' },
    { id: 'salaire', name: 'Salaire', nature: 'income' },
  );
  return l;
}
const marche = (i: number) => `CARTE X1234 0${(i % 9) + 1}/03 SUPERMARCHE DU CENTRE`;
/** `k` achats classés à la main, puis `reste` à classer. */
function achats(l: Ledger, k: number, reste = 0, cat = 'courses', plus: Plus = {}): Operation[] {
  return [...Array.from({ length: k }, (_, i) => ajouter(l, marche(i), { cat, ...plus })), ...Array.from({ length: reste }, (_, i) => ajouter(l, marche(i)))];
}
const flux = (labelPattern: string) => ({ id: 'flux', name: 'Flux', kind: 'fixedCharge', amount: -5000, accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-03' }, dateWindowDays: 5, labelPattern }) as never;
const ids = (ops: Array<{ operationId: string }>) => ops.map((o) => o.operationId).sort();

/** Fige le grand livre : un calcul qui l'écrirait lèverait. */
function figer<T>(v: T): T {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(figer);
  }
  return v;
}

describe('[niveau 2] #537 · ce qui fonde un automatisme proposé', () => {
  it('[niveau 2] points 2, 3, 4, 11 : trois opérations classées à la main dans une même catégorie ; ce que la proposition dit', () => {
    const l = projet();
    const ops = achats(l, 3, 4);
    const [p, ...reste] = automationProposals(l);
    expect(reste).toEqual([]);
    expect(p).toMatchObject({ counterpart: 'SUPERMARCHE DU CENTRE', accountId: CC, sense: 'expense', action: { categoryId: 'courses', state: 'reconcile' }, contradictions: [] });
    expect(p!.action).not.toHaveProperty('tirelireId');
    expect(readLabelSearch(p!.selection.labelPattern)).toEqual({ texts: [expect.stringContaining('SUPERMARCHE DU CENTRE')], exact: false });
    expect(p!.selection).toEqual({ labelPattern: expect.any(String), accountId: CC, amountMax: -1 });
    expect(ids(p!.founders)).toEqual(ops.slice(0, 3).map((o) => o.id));
    expect(ids(p!.wouldClassify)).toEqual(ops.slice(3).map((o) => o.id));
    expect(p!.founders[0]).toEqual({ operationId: ops[0]!.id, date: ops[0]!.date, label: ops[0]!.label, amount: ops[0]!.amount });
  });

  it('[niveau 2] point 11 : deux n’en fondent pas ; deux et deux non plus ; ni trois et trois', () => {
    for (const [a, b] of [[2, 0], [2, 2], [3, 3]] as const) {
      const l = projet();
      achats(l, a, 5);
      achats(l, b, 0, 'loisirs');
      expect(automationProposals(l), `${a} et ${b}`).toEqual([]);
    }
  });

  it('[niveau 2] points 2, 8, 11 : une autre catégorie, sa parente ou plusieurs parts contredisent ; la proposition ne se garde pas', () => {
    for (const cat of ['loisirs', 'alim', ['courses', 'loisirs']]) {
      const l = projet();
      achats(l, 3, 2);
      const c = ajouter(l, marche(1), { cat });
      const p = automationProposals(l)[0]!;
      expect(p.contradictions).toEqual([expect.objectContaining({ operationId: c.id, categoryIds: [cat].flat() })]);
      expect(keepAutomationProposal(l, p.key)).toMatchObject({ ok: false, message: expect.stringContaining('contredisent') });
    }
  });

  it('[niveau 2] points 2, 11 : ni un classement non verrouillé, ni la catégorie de la banque ne fondent, n’appuient ou ne contredisent', () => {
    const l = projet();
    for (const o of achats(l, 5)) o.state = 'reconciled';
    for (let i = 0; i < 10; i++) ajouter(l, 'CARTE LIBRAIRIE DU PORT', { suggestedCategory: 'Loisirs' });
    expect(automationProposals(l)).toEqual([]);
    achats(l, 3, 0, 'loisirs', { suggestedCategory: 'Alimentation' });
    expect(automationProposals(l)).toMatchObject([{ action: { categoryId: 'loisirs' }, contradictions: [] }]);
  });

  it('[niveau 2] point 2 : le compte et le sens séparent les groupes ; une opération dont rien ne se lit ne fonde rien', () => {
    const l = projet();
    achats(l, 2);
    achats(l, 2, 0, 'courses', { accountId: 'acc-autre' });
    achats(l, 2, 0, 'courses', { amount: 900 });
    for (let i = 0; i < 4; i++) ajouter(l, 'CARTE 1234', { cat: 'courses' });
    expect(automationProposals(l)).toEqual([]);
  });

  it('[niveau 2] point 3 : la tirelire seulement quand toutes la portent ; une recette se borne au moins à un centime', () => {
    const l = projet();
    achats(l, 3, 0, 'courses', { tir: 'tir-courses' });
    expect(automationProposals(l)[0]!.action).toEqual({ categoryId: 'courses', tirelireId: 'tir-courses', state: 'reconcile' });
    achats(l, 1);
    expect(automationProposals(l)[0]!.action).toEqual({ categoryId: 'courses', state: 'reconcile' });
    const r = projet();
    for (let i = 0; i < 3; i++) ajouter(r, 'VIR SEPA EMPLOYEUR DUPONT', { cat: 'salaire', amount: 200000 });
    expect(automationProposals(r)).toMatchObject([{ sense: 'income', selection: { amountMin: 1 } }]);
    expect(automationProposals(r)[0]!.selection).not.toHaveProperty('amountMax');
  });

  it('[niveau 0] points 3, 11 : rien quand la sélection retiendrait une opération reprise par un flux, ou un virement interne', () => {
    for (const plus of [{ plannedFlowId: 'flux', plannedDate: '2026-02-03' }, { transferAccountId: 'acc-autre', transferOperationId: 'x' }, { resumedOperationId: 'x' }]) {
      const l = projet();
      l.plannedFlows.push(flux('SUPERMARCHE'));
      achats(l, 3, 2);
      expect(automationProposals(l)).toHaveLength(1);
      ajouter(l, marche(2), { state: 'reconciled', ...plus });
      expect(automationProposals(l), JSON.stringify(plus)).toEqual([]);
    }
  });

  it('[niveau 2] points 3, 11 : rien quand un automatisme de même catégorie retient déjà celles qui la fondent ; d’une autre catégorie, ou qui n’en retient qu’une partie, il ne l’empêche pas', () => {
    const l = projet();
    achats(l, 3, 2);
    const a: Automation = { id: 'a', selection: { labelPattern: 'SUPERMARCHE' }, action: { categoryId: 'courses' }, rank: 'm' };
    expect(automationProposals({ ...l, automations: [a] })).toEqual([]);
    expect(automationProposals({ ...l, automations: [{ ...a, validTo: '2020-01-01' }] })).toHaveLength(1);
    expect(automationProposals({ ...l, automations: [{ ...a, deletedAt: 'x' }] })).toHaveLength(1);
    // Celui d'une autre catégorie l'emporte : la proposition ne classerait rien, et se propose encore.
    expect(automationProposals({ ...l, automations: [{ ...a, action: { categoryId: 'loisirs' } }] })).toMatchObject([{ wouldClassify: [] }]);
  });

  it('[niveau 2] point 4 : la catégorie de la banque se montre quand toutes celles qui en portent une portent la même', () => {
    const l = projet();
    achats(l, 3, 1);
    ajouter(l, marche(1), { suggestedCategory: 'Alimentation' });
    expect(automationProposals(l)[0]!.bankCategory).toBe('Alimentation');
    ajouter(l, marche(1), { suggestedCategory: 'Shopping' });
    expect(automationProposals(l)[0]).not.toHaveProperty('bankCategory');
  });

  it('[niveau 2] points 1, 5, 11 : l’ordre — à classer, puis fondatrices, puis contrepartie, puis compte — ; le grand livre ne change pas, deux lectures rendent la même liste', () => {
    const l = projet();
    const poser = (nom: string, k: number, reste: number, accountId = CC) => {
      for (let i = 0; i < k + reste; i++) ajouter(l, `CARTE ${nom}`, { accountId, ...(i < k ? { cat: 'courses' } : {}) });
    };
    poser('ZEBRE', 3, 0);
    poser('ABEILLE', 3, 0);
    poser('ABEILLE', 3, 0, 'acc-autre');
    poser('MOUETTE', 4, 0);
    poser('CIGALE', 3, 1);
    poser('HERON', 3, 2);
    const avant = JSON.stringify(l);
    const lus = automationProposals(figer(l));
    expect(lus.map((p) => `${p.counterpart} ${p.accountId}`)).toEqual([`HERON ${CC}`, `CIGALE ${CC}`, `MOUETTE ${CC}`, 'ABEILLE acc-autre', `ABEILLE ${CC}`, `ZEBRE ${CC}`]);
    expect(JSON.stringify(l)).toBe(avant);
    expect(automationProposals(l)).toEqual(lus);
  });
});

describe('[niveau 2] #537 · « Garder » (point 7)', () => {
  it('[niveau 0] l’automatisme prend le dernier rang et classe exactement ce que la proposition annonce ; elle quitte la liste ; retiré, tout revient à l’état d’avant', () => {
    const l = projet();
    l.automations.push({ id: 'a', selection: { labelPattern: 'BOULANGERIE' }, action: { categoryId: 'loisirs', state: 'reconcile' }, rank: 'h' });
    achats(l, 3, 4, 'courses', { tir: 'tir-courses' });
    ajouter(l, 'CARTE BOULANGERIE');
    const base = applyPatchToLedger(l, applyAutomations(l));
    const p = automationProposals(base)[0]!;
    const r = keepAutomationProposal(figer(base), p.key);
    if (!r.ok) throw new Error(r.message);
    expect(r.automation).toMatchObject({ selection: p.selection, action: p.action });
    expect(r.automation.rank < 'h').toBe(true);
    expect(ids(r.ecriture.operations.map((o) => ({ operationId: o.id })))).toEqual(ids(p.wouldClassify));
    const apres = applyPatchToLedger({ ...base, automations: [...base.automations, r.automation] }, r.ecriture);
    for (const { operationId } of p.wouldClassify) {
      expect(apres.operations.find((o) => o.id === operationId)!.state).toBe('reconciled');
      expect(apres.subOperations.filter((s) => s.operationId === operationId)).toMatchObject([{ categoryId: 'courses', tirelireId: 'tir-courses' }]);
    }
    expect(apres.operations.filter((o) => o.state === 'locked')).toEqual(base.operations.filter((o) => o.state === 'locked'));
    expect(automationProposals(apres)).toEqual([]);
    expect(keepAutomationProposal(apres, p.key)).toMatchObject({ ok: false, message: expect.stringContaining('ne se propose plus') });
    // L'import suivant le rejoue sur ce que sa sélection retient.
    const neuve = ajouter(apres, marche(4));
    let suite: Ledger = apres;
    runPipeline(suite, neuve.date, neuve.date, (x) => (suite = applyPatchToLedger(suite, x)));
    expect(suite.subOperations.find((s) => s.operationId === neuve.id && !s.deletedAt)?.categoryId).toBe('courses');
    // Retiré, au passage suivant des automatismes (D33).
    const sans = { ...apres, operations: apres.operations.filter((o) => o.id !== neuve.id), automations: base.automations };
    const rendu = applyPatchToLedger(sans, applyAutomations(sans));
    expect(rendu.operations).toEqual(base.operations);
    expect(alive(rendu.subOperations)).toEqual(alive(base.subOperations));
  });

  it('[niveau 2] le dernier rang se trouve toujours, aussi souvent qu’on garde', () => {
    const l = projet();
    let dernier: string | undefined;
    for (let i = 0; i < 200; i++) {
      const rank = bottomRank(l);
      if (dernier !== undefined) expect(rank < dernier, `${rank} < ${dernier}`).toBe(true);
      l.automations.push({ id: `a${i}`, selection: {}, action: {}, rank });
      dernier = rank;
    }
    const entre = rankBetween('h', 'h1');
    expect('h' < entre && entre < 'h1').toBe(true);
  });
});

describe('[niveau 2] #537 · la ligne de commande (point 14, I12)', () => {
  async function fichier(l: Ledger): Promise<Uint8Array> {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) s.upsert(key, row);
    const octets = s.export();
    s.close();
    return octets;
  }
  const ouvrir = (bytes: Uint8Array, plus: object = {}) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, ...plus });
  function lignes(s: LedgerStore) {
    const m = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
    s.close();
    return m;
  }
  function poser(octets: Uint8Array) {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-537-'));
    const chemin = join(dossier, 'budget.sqlite');
    writeFileSync(chemin, octets);
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([args[0]!, 'budget.sqlite', ...args.slice(1)], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
    };
    return { chemin, jouer };
  }
  function fabrique(): Ledger {
    const l = projet();
    achats(l, 3, 4);
    for (let i = 0; i < 3; i++) ajouter(l, 'CARTE CINEMA REX', { cat: 'loisirs' });
    ajouter(l, 'CARTE CINEMA REX', { cat: 'alim' });
    return l;
  }

  it('[niveau 1] la lecture rend la liste de l’écran, et n’écrit rien', async () => {
    const octets = await fichier(fabrique());
    const s = await ouvrir(octets);
    const attendus = automationProposals(s.load());
    s.close();
    const { chemin, jouer } = poser(octets);
    const r = await jouer('automatismes-proposes');
    expect(r.code, r.erreur).toBe(0);
    const rendus = r.json()['proposals'];
    expect(rendus).toHaveLength(2);
    expect(rendus.map((p: any) => p.key)).toEqual(attendus.map((p) => p.key));
    attendus.forEach((p, i) => {
      expect(rendus[i]).toMatchObject({ counterpart: p.counterpart, sense: p.sense, selection: p.selection, action: p.action });
      for (const k of ['founders', 'contradictions', 'wouldClassify'] as const) expect(rendus[i][k]).toMatchObject(p[k]);
    });
    expect(rendus[0]).toMatchObject({ accountName: 'Compte principal', categoryName: 'Courses', parentCategoryName: 'Alimentation' });
    expect(new Uint8Array(readFileSync(chemin))).toEqual(octets);
  });

  it('[niveau 1] garder écrit, une fois validé, les mêmes lignes que le geste ; refuse une proposition contredite, ou qui ne se propose plus', async () => {
    const octets = await fichier(fabrique());
    const { chemin, jouer } = poser(octets);
    const [bonne, contredite] = (await jouer('automatismes-proposes')).json()['proposals'].map((p: any) => p.key);
    const args = ['garder-automatisme', '--proposition', bonne];
    const p = await jouer(...args);
    expect(p.code, p.erreur).toBe(0);
    expect(p.json()).toMatchObject({ classified: 4 });
    expect(new Uint8Array(readFileSync(chemin))).toEqual(octets);
    const e = await jouer(...args, '--valider', p.json()['proposal']);
    expect(e.code, e.erreur).toBe(0);

    const [at, site] = (p.json()['proposal'] as string).split('.');
    const store = await ouvrir(octets, { instance: { siteId: site! }, now: () => Number(at) });
    withIdSource(generateurIds(Number(at), site!), () => {
      const r = keepAutomationProposal(store.load(), bonne);
      if (r.ok) writeEcriture(store, r.ecriture);
    });
    expect(lignes(await ouvrir(new Uint8Array(readFileSync(chemin))))).toEqual(lignes(store));

    // « Modifier » : la commande automatisme, avec la sélection et l'action lues, enregistre le même automatisme, au premier rang.
    const { selection, action } = (await poser(octets).jouer('automatismes-proposes')).json()['proposals'][0];
    const m = await poser(octets).jouer('automatisme', '--libelle', selection.labelPattern, '--regex', '--compte', selection.accountId, '--montant-max', String(selection.amountMax), '--categorie', action.categoryId, '--etat', action.state);
    expect(m.code, m.erreur).toBe(0);
    expect(m.json()).toMatchObject({ touched: 4 });
    expect(m.json()['automation'].selection).toEqual(selection);
    expect(m.json()['automation'].action).toEqual(action);

    for (const [cle, dit] of [[contredite, 'contredisent'], [bonne, 'ne se propose plus']]) {
      const refus = await jouer('garder-automatisme', '--proposition', cle);
      expect(refus.code).toBe(1);
      expect(refus.erreur).toContain(dit);
    }
  });
});
