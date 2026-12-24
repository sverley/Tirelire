/**
 * Harnais d'audit de #544 : ce que l'utilisateur fait de son budget dans les écrans de Configuration —
 * Comptes, Flux prévus, Tirelires, Catégories — se fait par la ligne de commande, par le code même de
 * l'écran (principe 13, D89, D94).
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1, comme aux harnais de
 * #464, #527 et #528 (principe 13, D89) : les lectures des points 1 et 2, dont chaque valeur vient de la
 * fonction du cœur que l'écran appelle ; chaque geste des points 3 à 10, qui écrit par la commande les
 * mêmes lignes que la fonction du cœur que l'écran appelle (point 11), un raccourci n'étant pris que si
 * la demande le nomme (principe 4) et le manque d'une échéance se disant avant (principe 1.4) ; la
 * couverture du point 13. De niveau 0 : aucune opération n'est touchée par une suppression (point 8)
 * ni réécrite par un panneau, et les parts de l'action d'un flux restent (point 6, D24) — perdues,
 * elles ne se retrouveraient pas après correction du code. Sur l'exemple et sur un fichier fabriqué de
 * données inventées (D84). Ce que la proposition et la validation garantissent de toute commande qui
 * écrit est au harnais de #526, qui joue chaque commande de la table qui écrit.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import {
  AccountsSection,
  CategorySection,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  TirelireSection,
  accountBalance,
  accountPanelDefaults,
  aideCategorieDeNature,
  alive,
  budgetPeriodContaining,
  budgetSuggestions,
  categoryRows,
  closedAccountUsers,
  countStates,
  dueDateProvision,
  exampleLedger,
  flowAdvancedFields,
  flowGroups,
  flowPanelFields,
  indexLedger,
  needPanelFields,
  newDueDateFlow,
  newNeedPanel,
  nextOccurrence,
  readAlerts,
  reviseNeed,
  saveAccountPanel,
  saveAdvancedFlowPanel,
  saveCategoryPanel,
  saveFlowPanel,
  saveNeedPanel,
  saveTirelirePanel,
  tirelireBalance,
  tirelireFilter,
  tirelirePanelFields,
  tirelireShelves,
  unallocated,
  validityState,
  withIdSource,
  type AccountsTarget,
  type Ledger,
  type LedgerKey,
  type Need,
  type TirelireTarget,
} from '../src/index.js';
import { COMMANDES, executer, generateurIds, type Commande } from '../bin/commandes.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');
const DATE = '2026-10-15';

async function jouer(args: string[], cwd: string, commandes?: readonly Commande[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') }, commandes);
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

/** Un fichier : l'exemple écrit ligne à ligne, ou une base neuve ; `plus` y ajoute des lignes inventées. */
async function fichier(exemple: boolean, plus?: (store: LedgerStore) => void): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  if (exemple) {
    const ex = exampleLedger();
    for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  }
  plus?.(store);
  const octets = store.export();
  store.close();
  return octets;
}

/**
 * Le fichier fabriqué, de données inventées : une base neuve, son compte principal encore à
 * renseigner, un compte courant, un compte clos que désignent encore une tirelire et un flux, une
 * tirelire d'échéance avec son flux, un budget à deux besoins, des catégories dont une sous-catégorie.
 */
const FABRIQUE = await fichier(false, (s) => {
  s.upsert('accounts', { id: 'f-courant', name: 'Compte joint', kind: 'courant', openingBalance: 50000, openingDate: '2026-09-01' });
  s.upsert('accounts', { id: 'f-clos', name: 'Vieux livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01', activeTo: '2026-06-30' });
  s.upsert('tirelires', { id: 'f-impot', name: 'Impôt local', placement: [{ accountId: 'f-clos', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'f-clos', amount: 10000 }], openingDate: '2026-09-01' });
  s.upsert('needs', { id: 'f-impot-n', tirelireId: 'f-impot', kind: 'dueDate', amount: 90000, periodicity: { interval: 12, unit: 'month', anchorDate: '2027-03-15' }, priority: 10 });
  s.upsert('plannedFlows', { id: 'f-impot-f', name: 'Impôt local', kind: 'dueDate', amount: -90000, accountId: MAIN_ACCOUNT_ID, action: { tirelireId: 'f-impot' }, periodicity: { interval: 12, unit: 'month', anchorDate: '2027-03-15' }, dateWindowDays: 7 });
  s.upsert('tirelires', { id: 'f-courses', name: 'Courses', placement: [], openingBalances: [], openingDate: '2026-09-01' });
  s.upsert('needs', { id: 'f-courses-1', tirelireId: 'f-courses', kind: 'recurring', amount: 40000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, priority: 20 });
  s.upsert('needs', { id: 'f-courses-2', tirelireId: 'f-courses', kind: 'recurring', name: 'Marché', amount: 8000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, priority: 25 });
  s.upsert('plannedFlows', { id: 'f-salaire', name: 'Paie', kind: 'income', amount: 210000, accountId: MAIN_ACCOUNT_ID, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-28' }, dateWindowDays: 5 });
  s.upsert('plannedFlows', { id: 'f-vieux', name: 'Virement ancien', kind: 'transfer', amount: -5000, accountId: MAIN_ACCOUNT_ID, counterpartAccountId: 'f-clos', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-10' }, dateWindowDays: 3 });
  s.upsert('categories', { id: 'f-maison', name: 'Maison', nature: 'expense', tirelireId: 'f-impot' });
  s.upsert('categories', { id: 'f-jardin', name: 'Jardin', nature: 'expense', parentId: 'f-maison' });
  s.upsert('categories', { id: 'f-paie', name: 'Paie', nature: 'income' });
  s.upsert('plannedFlows', { id: 'f-eau', name: 'Eau', kind: 'fixedCharge', amount: -3000, accountId: MAIN_ACCOUNT_ID, action: { categoryId: 'f-maison' }, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-12' }, dateWindowDays: 5 });
});
const EXEMPLE = await fichier(true);
const CAS = [
  { nom: 'l’exemple', octets: EXEMPLE },
  { nom: 'un fichier fabriqué', octets: FABRIQUE },
];

// Les menus de chaque ligne, par les mêmes appels que l'écran : `parentsPossibles(nature, editing?.id)`
// (Categories.svelte), `comptesDeLaLigne` et `comptesContrepartie` (Flows.svelte), `comptesPlacement`
// (Tirelires.svelte). Sur le fichier fabriqué, augmenté d'une petite-fille et d'un virement entre deux
// comptes clos, et sur l'exemple.
const MENUS = [
  { nom: 'l’exemple', octets: EXEMPLE },
  {
    nom: 'un fichier fabriqué',
    octets: await (async () => {
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: FABRIQUE, verifier: true });
      s.upsert('accounts', { id: 'f-clos2', name: 'Ancien compte', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01', activeTo: '2026-06-30' });
      s.upsert('plannedFlows', { id: 'f-clos-clos', name: 'Virement entre clos', kind: 'transfer', amount: -2000, accountId: 'f-clos2', counterpartAccountId: 'f-clos', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-10' }, dateWindowDays: 3 });
      s.upsert('categories', { id: 'f-potager', name: 'Potager', nature: 'expense', parentId: 'f-jardin' });
      s.upsert('categories', { id: 'f-auto', name: 'Auto', nature: 'expense' });
      const o = s.export();
      s.close();
      return o;
    })(),
  },
];

async function ledgerDe(octets: Uint8Array): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const l = s.load();
  s.close();
  return l;
}

function poser(octets: Uint8Array): { dossier: string; chemin: string } {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-544-'));
  writeFileSync(join(dossier, 'budget.sqlite'), octets);
  return { dossier, chemin: join(dossier, 'budget.sqlite') };
}

async function lire(octets: Uint8Array, c: string, ...plus: string[]) {
  const { dossier } = poser(octets);
  const r = await jouer([c, 'budget.sqlite', '--date', DATE, ...plus], dossier);
  expect(r.code, r.erreur).toBe(0);
  return r.json();
}

async function proposer(octets: Uint8Array, args: string[]) {
  const { dossier, chemin } = poser(octets);
  const full = [args[0]!, 'budget.sqlite', '--date', DATE, ...args.slice(1)];
  const r = await jouer(full, dossier);
  return { ...r, dossier, chemin, valider: () => jouer([...full, '--valider', r.json()['proposal']], dossier) };
}

/** Un refus : code 1, le message attendu, rien d'écrit. */
async function refuse(octets: Uint8Array, args: string[], message: string | RegExp) {
  const p = await proposer(octets, args);
  expect(p.code, p.sortie).toBe(1);
  expect(p.erreur).toMatch(typeof message === 'string' ? new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : message);
  expect(readFileSync(p.chemin).equals(Buffer.from(octets))).toBe(true);
}

async function lignes(octets: Uint8Array): Promise<Map<string, Record<string, unknown>>> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
  const m = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
  s.close();
  return m;
}

/** Ce que l'écran donne à une section : le projet, où elle écrit, à la date de lecture (D94). */
function destination(store: LedgerStore): AccountsTarget & TirelireTarget {
  return {
    get ledger() {
      return store.load();
    },
    upsert: <K extends LedgerKey>(k: K, row: Ledger[K][number]) => store.upsert(k, row),
    remove: (k: LedgerKey, id: string) => store.remove(k, id),
    newId: () => coeur.uuidv7(),
    asOf: DATE,
    periodStart: () => budgetPeriodContaining(DATE, store.load().settings.periodStartDay).start,
    mainAccountId: () => alive(store.load().accounts).find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID,
    get coussin() {
      return store.load().settings.principalCushion;
    },
    setCoussin: (c: number) => store.setSetting('principalCushion', c),
  };
}
const aideCat = (r: never[], t: never[], n: 'expense' | 'income' | undefined) => aideCategorieDeNature(r, t, n ?? 'expense');

/** Ce que l'écran fait par le cœur, sur le projet. */
interface ParLeCoeur {
  ledger: Ledger;
  d: AccountsTarget & TirelireTarget;
  comptes: AccountsSection;
  flux: IncomeChargesSection;
  tirelires: TirelireSection;
  categories: CategorySection;
}

/**
 * Point 11 : la commande, validée, et la fonction du cœur que l'écran appelle, sur la même base, au même
 * instant et au nom de la même instance, écrivent les mêmes lignes, avec les mêmes valeurs.
 */
async function memesLignes(octets: Uint8Array, args: string[], parLeCoeur: (c: ParLeCoeur) => void) {
  const p = await proposer(octets, args);
  expect(p.code, p.erreur).toBe(0);
  const [at, site] = (p.json()['proposal'] as string).split('.');
  const e = await p.valider();
  expect(e.code, e.erreur).toBe(0);
  const parCommande = await lignes(new Uint8Array(readFileSync(p.chemin)));
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true, instance: { siteId: site! }, now: () => Number(at) });
  withIdSource(generateurIds(Number(at), site!), () => {
    const d = destination(store);
    parLeCoeur({ ledger: store.load(), d, comptes: new AccountsSection(d), flux: new IncomeChargesSection(d), tirelires: new TirelireSection(d), categories: new CategorySection(d, aideCat as never) });
  });
  const parCoeur = await lignes(store.export());
  store.close();
  expect([...parCommande.keys()].sort()).toEqual([...parCoeur.keys()].sort());
  for (const [k, v] of parCoeur) expect(parCommande.get(k), k).toEqual(v);
  expect(p.json()['changes'].length).toBeGreaterThan(0);
  return p.json();
}

const ok = <T>(r: { ok: true; row: T } | { ok: false; message: string }): T => {
  if (!r.ok) throw new Error(r.message);
  return r.row;
};

describe('[niveau 1] #544 · 1 et 2. Lire ce que les quatre écrans montrent, et ce qui se propose', () => {
  for (const k of CAS)
    describe(k.nom, () => {
      it('1. Comptes : les lignes, le principal d’abord, leurs soldes du cœur, ce qui désigne un compte clos, sous les états retenus', async () => {
        const ledger = await ledgerDe(k.octets);
        const idx = indexLedger(ledger);
        const tous = alive(ledger.accounts);
        for (const etats of [undefined, 'active,upcoming,closed']) {
          const doc = await lire(k.octets, 'comptes', ...(etats ? ['--etats', etats] : []));
          const vis = etats ? { active: true, upcoming: true, closed: true } : { active: true, upcoming: true, closed: false };
          const montres = tous.filter((a) => vis[validityState(a, DATE)]);
          expect(doc['accounts'].map((a: any) => a.accountId)).toEqual(new AccountsSection(destination(null as never)).rows(montres).map((a) => a.id));
          expect(doc['counts']).toEqual(countStates(tous, (a) => validityState(a, DATE)));
          expect(doc['hidden']).toBe(tous.length - montres.length);
          for (const a of doc['accounts']) {
            const acc = tous.find((x) => x.id === a.accountId)!;
            if (acc.tracksSettlement) expect(a.principalOwes).toBe(coeur.settlementBalance(acc, ledger, idx, DATE));
            else if (!coeur.hasKnownBalance(ledger, acc)) {
              // Un solde inconnu (#535) : l'écran ne montre ni solde ni non affecté.
              expect([a.balance, a.unallocated, a.unknownBalance]).toEqual([null, null, true]);
            } else {
              expect(a.balance).toBe(accountBalance(acc, ledger, DATE));
              expect(a.unallocated).toBe(unallocated(acc, ledger, idx, DATE));
            }
            const retenu = closedAccountUsers(ledger, acc, DATE);
            expect((a.stillUsedBy ?? []).length).toBe(retenu.tirelires.length + retenu.flows.length);
          }
        }
      });
      it('1. Flux prévus : les groupes de l’écran, la prochaine occurrence, l’ordre permanent, la provision d’une échéance', async () => {
        const ledger = await ledgerDe(k.octets);
        const doc = await lire(k.octets, 'flux-prevus');
        const montres = alive(ledger.plannedFlows).filter((f) => validityState(f, DATE) !== 'closed');
        expect(doc['groups'].map((g: any) => [g.kind, g.flows.map((f: any) => f.flowId)])).toEqual(flowGroups(montres).map((g) => [g.kind, g.flows.map((f) => f.id)]));
        for (const g of doc['groups'])
          for (const f of g.flows) {
            const fl = montres.find((x) => x.id === f.flowId)!;
            expect(f.nextOccurrence).toBe(nextOccurrence(fl.periodicity, DATE));
            const p = dueDateProvision(ledger, fl, DATE);
            expect(f.provision?.status).toBe(p?.status);
          }
      });
      it('1. Tirelires : les cartes rangées par compte, à part celles sans compte, aux deux niveaux du filtre, soldes et besoins du cœur', async () => {
        const ledger = await ledgerDe(k.octets);
        const idx = indexLedger(ledger);
        for (const etats of [undefined, 'closed']) {
          const doc = await lire(k.octets, 'tirelires', ...(etats ? ['--etats', etats] : []));
          const vis = etats ? { active: false, upcoming: false, closed: true } : { active: true, upcoming: true, closed: false };
          const f = tirelireFilter(ledger, vis, DATE);
          const r = tirelireShelves(ledger, DATE, f.visible);
          expect(doc['shelves'].map((g: any) => [g.accountId, g.tirelires.map((t: any) => t.tirelireId)])).toEqual(r.byAccount.map((g) => [g.account.id, g.tirelires.map((t) => t.id)]));
          expect(doc['orphans'].map((t: any) => t.tirelireId)).toEqual(r.orphans.map((t) => t.id));
          expect(doc['counts']).toEqual(f.counts);
          expect(doc['hidden']).toBe(f.hidden);
          for (const g of doc['shelves'])
            for (const t of g.tirelires) {
              const ti = ledger.tirelires.find((x) => x.id === t.tirelireId)!;
              expect(t.balance).toBe(tirelireBalance(ti, idx, DATE));
              expect(t.needs.map((n: any) => n.needId)).toEqual(f.needsShown(ti).map((n) => n.id));
            }
        }
      });
      it('1. Catégories : par nature, par ordre alphabétique, chaque sous-catégorie sous sa parente', async () => {
        const ledger = await ledgerDe(k.octets);
        const doc = await lire(k.octets, 'categories');
        for (const n of doc['natures']) expect(n.categories.map((c: any) => [c.categoryId, c.level, c.sub])).toEqual(categoryRows(ledger, n.nature).map((x) => [x.c.id, x.level, x.level > 1]));
      });
    });

  it('2. une base neuve : tous les raccourcis de l’exemple, les aides, le compte principal à renseigner ; un raccourci disparaît dès qu’une ligne du même nom existe', async () => {
    const vierge = await fichier(false);
    const ex = budgetSuggestions();
    const c = await lire(vierge, 'comptes');
    expect(c['proposals'].shortcuts.map((s: any) => s.name)).toEqual(ex.accounts.map((a) => a.name));
    expect(c['proposals'].mainAccount.toFill).toEqual({ name: true, balance: true });
    expect(c['proposals'].help.name).toBe(ex.accounts[0]!.name);
    const f = await lire(vierge, 'flux-prevus');
    expect(f['proposals'].shortcuts[0].flows.length).toBeGreaterThan(0);
    expect(f['proposals'].help.income.name).toBe(f['proposals'].shortcuts[0].flows[0].name);
    const t = await lire(vierge, 'tirelires');
    expect(t['proposals'].shortcuts.map((s: any) => s.name).sort()).toEqual(ex.tirelires.map((x) => x.name).sort());
    const k = await lire(vierge, 'categories');
    expect(k['proposals'].shortcuts.length).toBe(ex.categories.length);
    const avecUn = await fichier(false, (s) => s.upsert('accounts', { id: 'x', name: ex.accounts[0]!.name, kind: 'courant', openingBalance: 0, openingDate: DATE }));
    expect((await lire(avecUn, 'comptes'))['proposals'].shortcuts.map((s: any) => s.name)).not.toContain(ex.accounts[0]!.name);
  });
  it('2. les menus : les comptes ouverts (D56), les parentes possibles, chaque sous-catégorie sous sa parente (#565)', async () => {
    const f = await lire(FABRIQUE, 'flux-prevus');
    expect(f['proposals'].menus.accounts.map((a: any) => a.accountId)).not.toContain('f-clos');
    const k = await lire(FABRIQUE, 'categories');
    expect(k['proposals'].menus.parents.expense.map((c: any) => c.categoryId)).toEqual(['f-maison', 'f-jardin']);
    const t = await lire(FABRIQUE, 'tirelires');
    expect(t['proposals'].menus.placementAccounts.map((a: any) => a.accountId)).not.toContain('f-clos');
  });

  for (const m of MENUS) {
    it(`2. les menus de chaque ligne, ${m.nom} : les comptes ouverts plus ceux qu’elle désigne déjà (D56) ; les parentes possibles, ni elle-même ni ses descendantes`, async () => {
      const ledger = await ledgerDe(m.octets);
      const comptes = alive(ledger.accounts);
      const ids = (l: Array<{ id: string }>) => l.map((x) => x.id);
      const tous = 'active,upcoming,closed';
      const k = await lire(m.octets, 'categories');
      const cats = k['natures'].flatMap((n: any) => n.categories.map((c: any) => ({ id: c.categoryId, nature: n.nature, parents: c.menus.parents.map((p: any) => p.categoryId) })));
      expect(cats.length).toBeGreaterThan(0);
      for (const c of cats) expect(c.parents, c.id).toEqual(ids(coeur.possibleParents(ledger, c.nature, c.id).map((x) => x.c)));
      const f = await lire(m.octets, 'flux-prevus', '--etats', tous);
      const flux = f['groups'].flatMap((g: any) => g.flows);
      expect(flux.length).toBeGreaterThan(0);
      for (const x of flux) {
        expect(x.menus.accounts.map((a: any) => a.accountId), x.flowId).toEqual(ids(coeur.openAccounts(comptes, DATE, x.accountId)));
        expect(x.menus.counterpartAccounts.map((a: any) => a.accountId), x.flowId).toEqual(ids(coeur.openAccounts(comptes, DATE, x.counterpartAccountId).filter((a) => a.id !== x.accountId)));
      }
      const t = await lire(m.octets, 'tirelires', '--etats', tous);
      const cartes = [...t['shelves'].flatMap((s: any) => s.tirelires), ...t['orphans']];
      expect(cartes.length).toBeGreaterThan(0);
      for (const c of cartes) {
        const tir = ledger.tirelires.find((x) => x.id === c.tirelireId)!;
        expect(c.menus.placementAccounts.map((a: any) => a.accountId), c.tirelireId).toEqual(ids(coeur.openAccounts(comptes, DATE, ...tir.placement.map((p) => p.accountId))));
      }
      if (m.octets === EXEMPLE) return;
      expect(cats.find((c: any) => c.id === 'f-maison').parents).toEqual(['f-auto']);
      const menu = (id: string, champ: string) => flux.find((x: any) => x.flowId === id).menus[champ].map((a: any) => a.accountId);
      expect(menu('f-clos-clos', 'accounts')).toContain('f-clos2');
      expect(menu('f-clos-clos', 'counterpartAccounts')).toContain('f-clos');
      expect(menu('f-clos-clos', 'counterpartAccounts')).not.toContain('f-clos2');
      expect(menu('f-salaire', 'accounts')).not.toContain('f-clos');
      const placement = (id: string) => cartes.find((c: any) => c.tirelireId === id).menus.placementAccounts.map((a: any) => a.accountId);
      expect(placement('f-impot')).toContain('f-clos');
      expect(placement('f-courses')).not.toContain('f-clos');
    });
  }
});

describe('[niveau 1] #544 · 3 à 8 et 11. Chaque geste, par la commande et par le cœur : les mêmes lignes', () => {
  const ex = budgetSuggestions();
  it('3. prendre un raccourci : compte, compte principal, flux, tirelire, catégorie ; un raccourci qui ne reste plus est refusé', async () => {
    const compte = ex.accounts.find((a) => a.closed) ?? ex.accounts[0]!;
    await memesLignes(FABRIQUE, ['prendre-exemple', '--ecran', 'comptes', '--nom', compte.name], (c) => c.comptes.appliquer(c.comptes.restantes.find((x) => x.name === compte.name)!));
    await memesLignes(FABRIQUE, ['prendre-exemple', '--ecran', 'comptes', '--principal'], (c) => c.comptes.appliquerPrincipal(c.comptes.propositions.mainAccount));
    const flux = ex.incomes[0]!.name;
    await memesLignes(FABRIQUE, ['prendre-exemple', '--ecran', 'flux-prevus', '--nom', flux], (c) => c.flux.appliquer(c.flux.restants('income').find((g) => g.name === flux)!, 'income'));
    const tir = ex.tirelires.find((t) => t.payments.length)!;
    const p = await memesLignes(FABRIQUE, ['prendre-exemple', '--ecran', 'tirelires', '--nom', tir.name], (c) => c.tirelires.appliquer(tir));
    expect(p['changes'].filter((ch: any) => ch.table === 'planned_flows' || ch.table === 'plannedFlows').length).toBe(tir.payments.length);
    const cat = ex.categories.find((x) => x.flows.length)!;
    await memesLignes(await fichier(true, (s) => s.remove('categories', exampleLedger().categories.find((x) => x.name === cat.name)!.id)), ['prendre-exemple', '--ecran', 'categories', '--nom', cat.name, '--nature', cat.nature], (c) =>
      c.categories.appliquer(cat),
    );
    await refuse(EXEMPLE, ['prendre-exemple', '--ecran', 'comptes', '--nom', ex.accounts[0]!.name], 'ne reste plus');
    await refuse(EXEMPLE, ['prendre-exemple', '--ecran', 'comptes', '--principal'], 'déjà renseigné');
    await refuse(FABRIQUE, ['prendre-exemple', '--ecran', 'tirelires', '--nom', 'Inconnue'], 'Aucun raccourci');
    // Aucune commande ne prend un raccourci que la demande ne nomme pas (principe 4) : sans nom, rien ne s'écrit.
    for (const ecran of ['comptes', 'flux-prevus', 'tirelires', 'categories']) {
      const vierge = await fichier(false);
      const p = await proposer(vierge, ['prendre-exemple', '--ecran', ecran]);
      expect(p.code, p.sortie).not.toBe(0);
      expect(readFileSync(p.chemin).equals(Buffer.from(vierge))).toBe(true);
    }
  });

  it('4. ajouter : compte, revenu, charge qui recopie son aide, échéance, virement, trois genres de tirelire, besoin par la carte et par le panneau, catégorie', async () => {
    await memesLignes(FABRIQUE, ['ajouter-compte', '--nom', 'Compte neuf', '--genre', 'epargne', '--solde', '1200'], (c) => c.comptes.ajouter({ name: 'Compte neuf', kind: 'epargne', balance: 1200 }));
    const avance = { categoryId: 'f-paie', dateWindowDays: 4, labelPattern: 'PRIME', variable: true, locks: true } as const;
    await memesLignes(FABRIQUE, ['ajouter-flux', '--genre', 'income', '--nom', 'Prime', '--montant', '30000', '--jour', '20', '--categorie', 'f-paie', '--fenetre', '4', '--motif', 'PRIME', '--variable', 'oui', '--verrouille', 'oui'], (c) =>
      c.flux.ajouter('income', { name: 'Prime', amount: 30000, day: 20 }, { ...c.flux.valeursAvancees('income'), ...avance }),
    );
    const vierge = await fichier(false);
    const aide = (await lire(vierge, 'flux-prevus'))['proposals'].help.fixedCharge;
    const r = await memesLignes(vierge, ['ajouter-flux', '--genre', 'fixedCharge', '--nom', aide.name, '--montant', String(aide.amount)], (c) =>
      c.flux.ajouter('fixedCharge', { name: aide.name, amount: aide.amount }, c.flux.valeursAvancees('fixedCharge')),
    );
    expect(r['shortcut']).toBe(true);
    await memesLignes(FABRIQUE, ['ajouter-flux', '--genre', 'dueDate', '--nom', 'Assurance', '--montant', '45000', '--tirelire', 'f-impot', '--le', '2027-01-10', '--tous-les', '12'], (c) => {
      const n = newDueDateFlow(c.ledger, coeur.uuidv7(), DATE);
      c.d.upsert('plannedFlows', ok(saveFlowPanel(c.ledger, DATE, n, { ...flowPanelFields(n), kind: 'dueDate', name: 'Assurance', amount: 45000, tirelireId: 'f-impot', anchorDate: '2027-01-10', interval: 12 })));
    });
    await memesLignes(FABRIQUE, ['ajouter-flux', '--genre', 'transfer', '--nom', 'Vers joint', '--montant', '10000', '--contrepartie', 'Compte joint'], (c) => {
      const n = newDueDateFlow(c.ledger, coeur.uuidv7(), DATE);
      c.d.upsert('plannedFlows', ok(saveFlowPanel(c.ledger, DATE, n, { ...flowPanelFields(n), kind: 'transfer', name: 'Vers joint', amount: 10000, counterpartAccountId: 'f-courant' })));
    });
    await memesLignes(FABRIQUE, ['ajouter-tirelire', '--genre', 'budget', '--nom', 'Loisirs', '--montant', '6000', '--garder', 'non'], (c) => c.tirelires.addEveryday({ name: 'Loisirs', amount: 6000, keep: false }));
    await memesLignes(FABRIQUE, ['ajouter-tirelire', '--genre', 'echeance', '--nom', 'Chaudière', '--montant', '15000', '--tous-les-mois', '12', '--echeance', '2027-06-01', '--prelevement', 'non'], (c) =>
      c.tirelires.addPeriodic({ name: 'Chaudière', amount: 15000, months: 12, dueDate: '2027-06-01', withFlow: false }),
    );
    await memesLignes(FABRIQUE, ['ajouter-tirelire', '--genre', 'objectif', '--nom', 'Vélo', '--mensualite', '5000', '--cible', '60000'], (c) => c.tirelires.addSavings({ name: 'Vélo', monthly: 5000, target: 60000 }));
    await memesLignes(FABRIQUE, ['ajouter-besoin', '--tirelire', 'Courses', '--nom', 'Cantine', '--montant', '7000'], (c) => c.tirelires.addNeedTo(c.ledger.tirelires.find((t) => t.id === 'f-courses')!, { name: 'Cantine', amount: 7000 }));
    await memesLignes(FABRIQUE, ['ajouter-besoin', '--tirelire', 'f-courses', '--panneau', '--genre', 'goal', '--mensualite', '2000'], (c) =>
      c.d.upsert('needs', ok(saveNeedPanel({ id: coeur.uuidv7(), tirelireId: 'f-courses' }, { ...newNeedPanel(DATE, coeur.addedNeedStart(c.ledger, 'f-courses', DATE)), kind: 'goal', priority: coeur.DEFAULT_PRIORITY.goal, interval: 1, monthlyAmount: 2000 }))),
    );
    await memesLignes(FABRIQUE, ['ajouter-categorie', '--nom', 'Potager', '--nature', 'expense', '--parente', 'Jardin', '--tirelire', 'Courses'], (c) => c.categories.ajouter({ name: 'Potager', nature: 'expense' }, { parentId: 'f-jardin', tirelireId: 'f-courses' }));
  });

  it('4. ce que le formulaire refuse : le message de l’écran, code 1, rien d’écrit', async () => {
    await refuse(FABRIQUE, ['ajouter-compte', '--nom', ' '], 'Donnez un nom à ce compte.');
    await refuse(FABRIQUE, ['ajouter-flux', '--genre', 'income', '--nom', 'X', '--montant', '0'], 'Indiquez un montant, en positif.');
    await refuse(FABRIQUE, ['ajouter-flux', '--genre', 'fixedCharge', '--nom', 'X', '--montant', '100', '--motif', '(['], 'Motif de libellé invalide');
    await refuse(FABRIQUE, ['ajouter-flux', '--genre', 'dueDate', '--nom', 'X', '--montant', '100'], 'Choisissez la tirelire qui paie l’échéance.');
    await refuse(FABRIQUE, ['ajouter-flux', '--genre', 'transfer', '--nom', 'X', '--montant', '100'], 'Choisissez le compte de contrepartie.');
    await refuse(FABRIQUE, ['ajouter-tirelire', '--genre', 'echeance', '--nom', 'X', '--montant', '100', '--echeance', 'aucune'], 'Indiquez la date de la prochaine échéance.');
    await refuse(FABRIQUE, ['ajouter-categorie', '--nom', 'maison', '--nature', 'expense'], 'Une catégorie « Maison » existe déjà pour cette nature.');
    await refuse(FABRIQUE, ['ajouter-compte', '--nom', 'X', '--solde', '12,5'], 'centimes entiers');
  });

  it('5. corriger sur place, avec les règles de l’écran', async () => {
    await memesLignes(FABRIQUE, ['corriger-compte', '--compte', MAIN_ACCOUNT_ID, '--nom', 'Courant', '--solde', '150000', '--coussin', '20000'], (c) => {
      c.comptes.editAccount(c.comptes.principal!, 'name', 'Courant');
      c.comptes.editAccountBalance(c.comptes.principal!, 150000);
      c.comptes.editCoussin(20000);
    });
    const r = await lignes(new Uint8Array(readFileSync((await (async () => { const p = await proposer(FABRIQUE, ['corriger-compte', '--compte', MAIN_ACCOUNT_ID, '--solde', '1000']); await p.valider(); return p; })()).chemin)));
    expect(r.get(`accounts/${MAIN_ACCOUNT_ID}`)!['opening_date']).toBe(budgetPeriodContaining(DATE, 1).start);
    await memesLignes(FABRIQUE, ['corriger-flux', '--flux', 'Paie', '--montant', '-220000', '--jour', '27', '--compte', 'f-courant', '--vaut', 'aussi-le-passe'], (c) => {
      const f = () => c.flux.flows.find((x) => x.id === 'f-salaire')!;
      c.flux.changerMontant(f(), -220000, 'aussi-le-passe');
      c.flux.changerJour(f(), 27, 'aussi-le-passe');
      c.flux.changerCompte(f(), 'f-courant', 'aussi-le-passe');
    });
    await memesLignes(FABRIQUE, ['corriger-tirelire', '--tirelire', 'Courses', '--nom', 'Épicerie', '--solde-initial', '3000', '--garder', 'non', '--vaut', 'aussi-le-passe'], (c) => {
      const t = () => c.tirelires.tirelires.find((x) => x.id === 'f-courses')!;
      c.tirelires.editTirelireName(t(), 'Épicerie');
      c.tirelires.editOpeningBalance(t(), 3000);
      c.tirelires.editRollover(t(), false, 'aussi-le-passe');
    });
    await memesLignes(FABRIQUE, ['corriger-besoin', '--besoin', 'f-impot-n', '--montant', '95000', '--echeance', '2027-04-15', '--prelevement', 'non', '--vaut', 'aussi-le-passe'], (c) => {
      const n = () => c.tirelires.needs.find((x) => x.id === 'f-impot-n')!;
      c.tirelires.editNeedAmount(n(), 95000, 'aussi-le-passe');
      c.tirelires.editNeedDueDate(n(), '2027-04-15', 'aussi-le-passe');
      c.tirelires.editPrelevement(c.tirelires.tirelires.find((t) => t.id === 'f-impot')!, n(), false);
    });
    await memesLignes(FABRIQUE, ['corriger-categorie', '--categorie', 'Jardin', '--nom', 'Extérieur'], (c) => c.categories.renommer(c.categories.categories.find((x) => x.id === 'f-jardin')!, 'Extérieur'));
    await refuse(FABRIQUE, ['corriger-categorie', '--categorie', 'Jardin', '--nom', 'MAISON'], 'Une catégorie « Maison » existe déjà pour cette nature.');
    await refuse(FABRIQUE, ['corriger-compte', '--compte', MAIN_ACCOUNT_ID, '--coussin', '-1'], 'négative');
    await refuse(FABRIQUE, ['corriger-compte', '--compte', 'f-courant', '--nom', 'Compte joint'], 'ne change rien');
    await refuse(FABRIQUE, ['corriger-besoin', '--besoin', 'Marché', '--montant', 'abc'], 'centimes entiers');
  });

  it('6. corriger par le panneau, depuis la ligne telle qu’elle est ; ce que le panneau refuse', async () => {
    await memesLignes(FABRIQUE, ['panneau-compte', '--compte', 'f-courant', '--suivi', 'oui', '--seuil', '2000', '--sens', 'toThird', '--clos-le', '2027-12-31'], (c) => {
      const a = c.ledger.accounts.find((x) => x.id === 'f-courant')!;
      c.d.upsert('accounts', ok(saveAccountPanel(a, { ...accountPanelDefaults(a, c.d.periodStart()), tracksSettlement: true, settlementThreshold: 2000, settlementDirection: 'toThird', activeTo: '2027-12-31' })));
    });
    await memesLignes(FABRIQUE, ['panneau-flux', '--flux', 'Eau', '--genre', 'income', '--tolerance-pct', '5', '--categorie', 'aucune', '--vaut', 'aussi-le-passe'], (c) => {
      const f = c.ledger.plannedFlows.find((x) => x.id === 'f-eau')!;
      c.d.upsert('plannedFlows', ok(saveAdvancedFlowPanel(f, 'income', { ...flowAdvancedFields(f), tolerancePct: 5, categoryId: '' })));
    });
    await memesLignes(FABRIQUE, ['panneau-flux', '--flux', 'f-impot-f', '--montant', '91000', '--le', '2027-03-20'], (c) => {
      const f = c.ledger.plannedFlows.find((x) => x.id === 'f-impot-f')!;
      c.d.upsert('plannedFlows', ok(saveFlowPanel(c.ledger, DATE, f, { ...flowPanelFields(f), amount: 91000, anchorDate: '2027-03-20' })));
    });
    await memesLignes(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--placement', JSON.stringify([{ accountId: 'f-courant', kind: 'percent', pct: 50 }, { accountId: MAIN_ACCOUNT_ID, kind: 'variable' }]), '--report', 'capped', '--report-mois', '2'], (c) => {
      const t = c.ledger.tirelires.find((x) => x.id === 'f-courses')!;
      c.d.upsert('tirelires', ok(saveTirelirePanel(c.ledger, DATE, t, { ...tirelirePanelFields(t), placement: [{ accountId: 'f-courant', share: { kind: 'percent', pct: 50 } }, { accountId: MAIN_ACCOUNT_ID, share: { kind: 'variable' } }], rollover: 'capped', rolloverMonths: 2 })));
    });
    await memesLignes(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--solde-initial', JSON.stringify([{ accountId: 'f-courant', amount: 2500 }, { accountId: MAIN_ACCOUNT_ID, amount: 0 }])], (c) => {
      const t = c.ledger.tirelires.find((x) => x.id === 'f-courses')!;
      c.d.upsert('tirelires', ok(saveTirelirePanel(c.ledger, DATE, t, { ...tirelirePanelFields(t), openingBalances: [{ accountId: 'f-courant', amount: 2500 }, { accountId: MAIN_ACCOUNT_ID, amount: 0 }] })));
    });
    await memesLignes(FABRIQUE, ['panneau-besoin', '--besoin', 'Marché', '--priorite', '5', '--fin', '2027-08-31'], (c) => {
      const n = c.ledger.needs.find((x) => x.id === 'f-courses-2')!;
      c.d.upsert('needs', ok(saveNeedPanel(n, { ...needPanelFields(n, DATE), priority: 5, activeTo: '2027-08-31' })));
    });
    await memesLignes(FABRIQUE, ['panneau-categorie', '--categorie', 'Jardin', '--parente', 'aucune', '--tirelire', 'Courses'], (c) => {
      const k = c.ledger.categories.find((x) => x.id === 'f-jardin')!;
      c.d.upsert('categories', ok(saveCategoryPanel(c.ledger, k, { nature: 'expense', parentId: '', tirelireId: 'f-courses' })));
    });
    await refuse(FABRIQUE, ['panneau-compte', '--compte', 'f-courant', '--ouvert-le', '2027-01-01', '--clos-le', '2026-12-31'], 'La clôture est avant l’ouverture.');
    await refuse(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--placement', JSON.stringify([{ accountId: 'f-courant', kind: 'variable' }, { accountId: MAIN_ACCOUNT_ID, kind: 'variable' }])], 'Une seule ligne « le reste »');
    await refuse(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--placement', JSON.stringify([{ kind: 'variable' }])], 'Chaque ligne de placement vise un compte.');
    await refuse(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--solde-initial', JSON.stringify([{ accountId: 'f-courant', amount: 1 }, { accountId: 'f-courant', amount: 2 }])], 'Deux lignes du solde initial visent le même compte');
    await refuse(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--solde-initial', JSON.stringify([{ accountId: 'f-clos', amount: 700 }])], 'est clos');
    await refuse(FABRIQUE, ['panneau-besoin', '--besoin', 'Marché', '--debut', '2027-02-01', '--fin', '2027-01-01'], 'La fin de validité est avant le début.');
    await refuse(FABRIQUE, ['panneau-categorie', '--categorie', 'Maison', '--parente', 'Jardin'], 'Cette parente n’est pas possible');
    await refuse(FABRIQUE, ['panneau-flux', '--flux', 'Paie', '--montant', '1'], 'le panneau d’un revenu ou d’une charge fixe');
  });

  it('7. réviser un besoin : clos à la fin de la période, un semblable ouvert au début de la suivante, en une proposition', async () => {
    const p = await memesLignes(FABRIQUE, ['reviser-besoin', '--besoin', 'f-courses-1', '--montant', '42000'], (c) => {
      const n = c.ledger.needs.find((x) => x.id === 'f-courses-1')!;
      const { closed, opened } = reviseNeed(c.ledger, n, DATE, coeur.uuidv7());
      const row = ok(saveNeedPanel(opened, { ...needPanelFields(opened, DATE), amount: 42000 }));
      c.d.upsert('needs', closed);
      c.d.upsert('needs', row);
    });
    expect(p['changes']).toHaveLength(2);
    await refuse(await fichier(false, (s) => { s.upsert('tirelires', { id: 'f', name: 'Ancienne', placement: [], openingBalances: [], openingDate: '2026-01-01' }); s.upsert('needs', { id: 'vieux', tirelireId: 'f', kind: 'recurring', amount: 1, priority: 1, activeTo: '2026-01-31', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' } }); }), ['reviser-besoin', '--besoin', 'vieux'], 'Seul un besoin en vigueur');
  });

  it('8. supprimer, comme l’écran : chaque ligne emporte ce qu’elle emporte ; le compte principal et une catégorie qui porte des sous-catégories sont refusés', async () => {
    await memesLignes(FABRIQUE, ['supprimer-ligne', '--compte', 'f-courant'], (c) => c.d.remove('accounts', 'f-courant'));
    await memesLignes(FABRIQUE, ['supprimer-ligne', '--flux', 'Eau', '--retrait', 'supprimer'], (c) => c.flux.retirer(c.flux.flows.find((f) => f.id === 'f-eau')!, 'supprimer'));
    const t = await memesLignes(FABRIQUE, ['supprimer-ligne', '--tirelire', 'f-impot', '--retrait', 'supprimer'], (c) => c.tirelires.removeTirelire(c.tirelires.tirelires.find((x) => x.id === 'f-impot')!, 'supprimer'));
    expect(t['changes'].map((ch: any) => ch.id).sort()).toEqual(['f-impot', 'f-impot-f', 'f-impot-n', 'f-maison'].sort());
    await memesLignes(FABRIQUE, ['supprimer-ligne', '--besoin', 'f-impot-n', '--retrait', 'supprimer'], (c) => c.tirelires.removeNeed(c.tirelires.needs.find((x) => x.id === 'f-impot-n')!, 'supprimer'));
    await memesLignes(FABRIQUE, ['supprimer-ligne', '--categorie', 'Jardin'], (c) => c.categories.retirer(c.categories.categories.find((x) => x.id === 'f-jardin')!));
    await refuse(FABRIQUE, ['supprimer-ligne', '--compte', MAIN_ACCOUNT_ID], 'Le compte principal ne se supprime pas');
    await refuse(FABRIQUE, ['supprimer-ligne', '--categorie', 'Maison'], '« Maison » a 1 sous-catégorie(s)');
  });

  it('une ligne qui n’existe pas, ou qu’un nom ne distingue pas, est refusée, code 1', async () => {
    await refuse(FABRIQUE, ['supprimer-ligne', '--flux', 'Inconnu'], 'Aucun(e) flux');
    await refuse(await fichier(false, (s) => { for (const id of ['a', 'b']) s.upsert('categories', { id, name: 'Double', nature: id === 'a' ? 'expense' : 'income' }); }), ['supprimer-ligne', '--categorie', 'Double'], 'désignez-le par son identifiant');
  });
});

describe('[niveau 1] #544 · 9 et 10. Un compte clos ; le manque se dit avant', () => {
  it('9. un geste qui ferait désigner un compte clos est refusé ; une ligne qui le désigne déjà le garde', async () => {
    await refuse(FABRIQUE, ['ajouter-flux', '--genre', 'income', '--nom', 'X', '--montant', '100', '--compte', 'f-clos'], 'est clos');
    await refuse(FABRIQUE, ['corriger-flux', '--flux', 'Paie', '--compte', 'Vieux livret'], 'est clos');
    await refuse(FABRIQUE, ['panneau-tirelire', '--tirelire', 'Courses', '--placement', JSON.stringify([{ accountId: 'f-clos', kind: 'variable' }])], 'est clos');
    await refuse(FABRIQUE, ['ajouter-flux', '--genre', 'transfer', '--nom', 'X', '--montant', '100', '--contrepartie', 'f-clos'], 'est clos');
    // Le virement ancien désigne déjà le compte clos : son panneau le garde.
    await memesLignes(FABRIQUE, ['panneau-flux', '--flux', 'f-vieux', '--montant', '6000'], (c) => {
      const f = c.ledger.plannedFlows.find((x) => x.id === 'f-vieux')!;
      c.d.upsert('plannedFlows', ok(saveFlowPanel(c.ledger, DATE, f, { ...flowPanelFields(f), amount: 6000 })));
    });
  });
  it('10. la proposition d’une échéance rend le manque que l’écran annonce après, tel que le cœur le lit ; rien n’y répond', async () => {
    const p = await proposer(FABRIQUE, ['ajouter-tirelire', '--genre', 'echeance', '--nom', 'Réparation', '--montant', '120000', '--tous-les-mois', '12', '--echeance', '2026-11-20', '--prelevement', 'non']);
    expect(p.code, p.erreur).toBe(0);
    const s = p.json()['shortfalls'];
    expect(s).toHaveLength(1);
    expect(s[0].code).toBe('dueDateShortfall');
    expect(s[0].missing ?? s[0].amount).toBeGreaterThan(0);
    const e = await p.valider();
    const apres = await ledgerDe(new Uint8Array(readFileSync(p.chemin)));
    const alerte = readAlerts(apres, { today: DATE }, ['dueDateShortfall']).find((a) => a.needId === s[0].needId);
    expect(enJson(alerte)).toEqual(s[0]);
    expect(e.json()['changes'].every((ch: any) => !/answer|shortfall/i.test(ch.table))).toBe(true);
    // Seules les échéances que le geste enregistre disent leur manque.
    const autre = await proposer(FABRIQUE, ['corriger-besoin', '--besoin', 'f-impot-n', '--montant', '90100', '--vaut', 'aussi-le-passe']);
    expect(autre.json()['shortfalls'].map((x: any) => x.needId)).toEqual(['f-impot-n']);
    expect((await proposer(FABRIQUE, ['corriger-besoin', '--besoin', 'Marché', '--montant', '8100', '--vaut', 'aussi-le-passe'])).json()['shortfalls']).toEqual([]);
  });
});
const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Les opérations et leurs parts du fichier, par table et identifiant. */
async function operationsDe(octets: Uint8Array): Promise<Map<string, Record<string, unknown>>> {
  return new Map([...(await lignes(octets))].filter(([k]) => /^(operations|sub_operations)\//.test(k)));
}

describe('[niveau 0] #544 · 6 et 8. Aucune opération touchée, les parts de l’action d’un flux restent', () => {
  it('8. supprimer un compte, un flux, une tirelire, son dernier besoin, une catégorie que des opérations désignent : aucune opération ni aucune part n’est écrite', async () => {
    const ex = exampleLedger();
    const avant = await operationsDe(EXEMPLE);
    expect([...avant.keys()].filter((k) => k.startsWith('sub_operations/')).length).toBeGreaterThan(0);
    const besoinsSante = ex.needs.filter((n) => n.tirelireId === 'env-sante');
    const cas: string[][] = [['--compte', 'acc-livret'], ['--flux', 'flow-vir-livret'], ['--tirelire', 'env-tf'], ['--categorie', 'cat-sante'], ['--categorie', 'cat-salaire']];
    let octets = EXEMPLE;
    for (const n of besoinsSante) {
      // Le dernier besoin emporte sa tirelire, que des parts désignent.
      const p = await proposer(octets, ['supprimer-ligne', '--besoin', n.id, '--retrait', 'supprimer']);
      expect(p.code, p.erreur).toBe(0);
      expect((await p.valider()).code).toBe(0);
      octets = new Uint8Array(readFileSync(p.chemin));
    }
    expect((await ledgerDe(octets)).tirelires.find((t) => t.id === 'env-sante')?.deletedAt).toBeTruthy();
    expect(await operationsDe(octets)).toEqual(avant);
    for (const args of cas) {
      const p = await proposer(EXEMPLE, ['supprimer-ligne', ...args]);
      expect(p.code, p.erreur).toBe(0);
      const e = await p.valider();
      expect(e.code, e.erreur).toBe(0);
      expect(e.json()['changes'].map((c: any) => c.table), args.join(' ')).not.toContain('operations');
      expect(e.json()['changes'].map((c: any) => c.table), args.join(' ')).not.toContain('sub_operations');
      expect(await operationsDe(new Uint8Array(readFileSync(p.chemin))), args.join(' ')).toEqual(avant);
    }
  });
  it('6. corriger un flux par ses panneaux : les parts de son action restent, aucune opération reprise n’est réécrite (D24)', async () => {
    const avant = await operationsDe(EXEMPLE);
    const allocation = exampleLedger().plannedFlows.find((f) => f.id === 'flow-vir-livret')!.action!.allocation;
    expect(allocation?.length).toBeGreaterThan(0);
    for (const args of [
      ['panneau-flux', '--flux', 'flow-vir-livret', '--montant', '31000', '--fenetre', '5'],
      ['panneau-flux', '--flux', 'flow-salaire', '--genre', 'income', '--fenetre', '6', '--verrouille', 'oui', '--categorie', 'aucune'],
    ]) {
      const p = await proposer(EXEMPLE, args);
      expect(p.code, p.erreur).toBe(0);
      const e = await p.valider();
      expect(e.code, e.erreur).toBe(0);
      expect(e.json()['changes'].map((c: any) => c.table)).toEqual(['planned_flows']);
      const apres = new Uint8Array(readFileSync(p.chemin));
      expect(await operationsDe(apres)).toEqual(avant);
      expect((await ledgerDe(apres)).plannedFlows.find((f) => f.id === 'flow-vir-livret')!.action?.allocation).toEqual(allocation);
    }
  });
});

describe('[niveau 1] #544 · 13. Chaque fonction que ces écrans appellent est faite par une commande', () => {
  const FICHIERS = [
    'apps/web/src/views/Accounts.svelte',
    'apps/web/src/views/Flows.svelte',
    'apps/web/src/views/Tirelires.svelte',
    'apps/web/src/views/Categories.svelte',
    'apps/web/src/lib/SectionComptes.svelte',
    'apps/web/src/lib/SectionRevenusCharges.svelte',
    'apps/web/src/lib/SectionTirelires.svelte',
    'apps/web/src/lib/SectionCategories.svelte',
    'apps/web/src/lib/sectionComptes.svelte.ts',
    'apps/web/src/lib/sectionRevenusCharges.svelte.ts',
    'apps/web/src/lib/sectionTirelires.svelte.ts',
    'apps/web/src/lib/sectionCategories.svelte.ts',
    'apps/web/src/lib/CarteTirelire.svelte',
    'apps/web/src/lib/FormulaireFlux.svelte',
    'apps/web/src/lib/FormulaireTirelire.svelte',
    'apps/web/src/lib/FormulaireCategorie.svelte',
    'apps/web/src/lib/RaccourcisTirelires.svelte',
    'apps/web/src/lib/FiltreEtat.svelte',
    'apps/web/src/lib/Manque.svelte',
    'apps/web/src/lib/aides.ts',
    'apps/web/src/lib/format.ts',
  ];
  /** Les fonctions du cœur qu'un fichier importe ou réexporte de `@tirelire/core`. */
  const appelees = (f: string): string[] =>
    [...readFileSync(join(RACINE, f), 'utf8').matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*'@tirelire\/core'/g)]
      .flatMap((m) => m[1]!.split(','))
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith('type '))
      .map((n) => n.split(/\s+as\s+/)[0]!.trim())
      .filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function');
  const manques = (table: readonly Commande[]) => {
    const faites = new Set<unknown>(table.flatMap((c) => c.fait));
    return FICHIERS.flatMap((f) => appelees(f).filter((n) => !faites.has((coeur as Record<string, unknown>)[n])).map((n) => `${f} : ${n}`));
  };
  it('aucune fonction appelée sans commande ; témoin : une table sans « tirelires » rougit', () => {
    expect(FICHIERS.flatMap(appelees).length).toBeGreaterThan(60);
    expect(manques(COMMANDES)).toEqual([]);
    expect(manques(COMMANDES.filter((c) => c.nom !== 'tirelires'))).toContain('apps/web/src/views/Tirelires.svelte : tirelireFilter');
  });
});

/** Pour les tests qui lisent un besoin par le cœur. */
export type { Need };
