/**
 * Tests du codeur de #684, tour 2 : ce que devient l'ancienne version d'un flux quand on retire ensuite sa tirelire, ou
 * qu'on lui donne une autre catégorie après la suppression de la sienne. Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  CategorySection,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  budgetPeriodContaining,
  cibleDuBrouillon,
  computeForecast,
  computePlan,
  emptyLedger,
  euros,
  flowAdvancedFields,
  flowPanelFields,
  montrerLeBrouillon,
  nouveauBrouillon,
  saveFlowPanel,
  validerLeBrouillon,
  type Ledger,
  type PastAnswer,
  type PlannedFlow,
} from '../src/index.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const P = 'acc-principal';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const LOYER: PlannedFlow = { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: P, periodicity: mensuel('2026-01-05'), dateWindowDays: 5, action: { categoryId: 'logement' } };
const AIDE: PlannedFlow = { ...LOYER, id: 'aide', name: 'Aide', kind: 'income', amount: euros(200) };
const ECHEANCE: PlannedFlow = { ...LOYER, id: 'taxe', name: 'Taxe', kind: 'dueDate', amount: euros(-60) };

/** « Logement » reliée à « Maison » depuis toujours, dans un projet enregistré, et les sections de l'assistant sur son brouillon. */
async function assistant(flux: PlannedFlow[]) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: mensuel('2026-01-02'), dateWindowDays: 5 }, ...structuredClone(flux));
  const vide = { placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' as const }] };
  l.tirelires.push({ id: 'maison', name: 'Maison', ...vide }, { id: 'autre', name: 'Autre', ...vide });
  l.categories.push({ id: 'logement', name: 'Logement', nature: 'expense', tirelireId: 'maison' }, { id: 'jardin', name: 'Jardin', nature: 'expense', tirelireId: 'autre' }, { id: 'divers', name: 'Divers', nature: 'expense' });
  const store = await LedgerStore.create({ sqlJs: SQL });
  for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
  store.setSetting('periodStartDay', 1);
  const projet = store.load();
  const brouillon = nouveauBrouillon(projet);
  let k = 0;
  const cible = cibleDuBrouillon(projet, brouillon, LE_10, () => `n${++k}`);
  const montre = () => montrerLeBrouillon(projet, brouillon);
  const c = new CategorySection(cible, () => undefined);
  const cat = () => montre().categories.find((x) => x.id === 'logement')!;
  const gestes = {
    délier: () => c.enregistrerPanneau(cat(), { nature: 'expense', parentId: '', tirelireId: '' }, 'suivante'),
    supprimer: () => c.retirer(cat(), 'suivante'),
  };
  const retirerMaison = () => new TirelireSection(cible).removeTirelire(montre().tirelires.find((t) => t.id === 'maison')!, 'supprimer');
  const valider = () => (validerLeBrouillon(store, projet, brouillon), store.load());
  const vieux = (id: string) => montre().plannedFlows.find((f) => f.id === id && !f.deletedAt)!;
  return { cible, montre, gestes, retirerMaison, valider, vieux, s: new IncomeChargesSection(cible) };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `${mois}-10`).totals.margin / 100;
const reserve = (l: Ledger, id: string) => computeForecast(l, budgetPeriodContaining('2026-06-30', 1), LE_10).tirelires.find((t) => t.id === id)!.end / 100;

describe('[niveau 4] #684 — l’ancienne version d’un flux, après le geste', () => {
  it.each(['délier', 'supprimer'] as const)('%s, puis retirer la tirelire dans l’assistant : le budget se valide, la part devient directe', async (geste) => {
    const a = await assistant([LOYER, AIDE, ECHEANCE]);
    expect(a.gestes[geste]()).toMatchObject({ ok: true });
    expect(a.montre().plannedFlows).toHaveLength(7);
    a.retirerMaison();
    const l = a.valider();
    expect(['2026-03', '2026-06', '2026-07'].map((m) => marge(l, m))).toEqual([2400, 2400, 2400]);
    expect(JSON.stringify(l.plannedFlows)).not.toContain('maison');
  });

  it('retirer une autre tirelire ne touche pas ce que l’ancienne version a gardé', async () => {
    const a = await assistant([LOYER]);
    a.gestes.délier();
    const avant = a.vieux('loyer');
    new TirelireSection(a.cible).removeTirelire(a.montre().tirelires.find((t) => t.id === 'autre')!);
    expect(a.vieux('loyer')).toEqual(avant);
  });

  it.each([LOYER, AIDE])('catégorie supprimée : $name suit celle qu’on lui donne, et garde sa tirelire tant qu’on ne lui en donne pas', async (f) => {
    const a = await assistant([f]);
    a.gestes.supprimer();
    const vieux = a.vieux(f.id);
    const genre = f.kind as 'income';
    const [champs, total] = [flowAdvancedFields(vieux), (Math.abs(f.amount) / 100) * 6 * Math.sign(f.amount)];
    expect(champs.categoryId).toBe('');
    expect(reserve(a.montre(), 'maison')).toBe(total);
    expect(a.s.ligneDuPanneau(vieux, genre, { ...champs, dateWindowDays: 9 })).toMatchObject({ ok: true, row: { action: vieux.action } });
    // Un genre ou une fin qui changent dans la même saisie n'y font rien.
    for (const [g, x] of [[genre, {}], [f.kind === 'income' ? 'fixedCharge' : 'income', {}], [genre, { activeTo: '' as const }]] as const) {
      const r = a.s.ligneDuPanneau(vieux, g, { ...champs, ...x, categoryId: 'jardin' });
      expect(r.ok && r.row.action).toEqual({ categoryId: 'jardin' });
    }
    // La question de #676 : quand change ce que les périodes closes comptent, au budget ou dans une tirelire (#721, point 2).
    const donner = (categoryId: string, reponse?: PastAnswer) => {
      const r = a.s.ligneDuPanneau(vieux, genre, { ...champs, categoryId });
      if (!r.ok) throw new Error(r.message);
      return a.s.enregistrerLigne(vieux, r.row, reponse);
    };
    for (const categorie of ['divers', 'jardin']) expect(donner(categorie)).toMatchObject({ ok: false, question: { stops: '2026-06-30' } });
    expect(donner('jardin', 'aussi-le-passe')).toMatchObject({ ok: true });
    expect(['maison', 'autre'].map((t) => reserve(a.montre(), t))).toEqual([0, total]);
  });

  it('déliée ou supprimée, la question de #676 est la même quand on donne une autre catégorie', async () => {
    const questions = async (geste: 'délier' | 'supprimer') => {
      const a = await assistant([LOYER]);
      a.gestes[geste]();
      const vieux = a.vieux('loyer');
      return ['divers', 'jardin'].map((categoryId) => {
        const r = a.s.ligneDuPanneau(vieux, 'fixedCharge', { ...flowAdvancedFields(vieux), categoryId });
        return r.ok ? a.s.questionDeLigne(vieux, r.row) : r;
      });
    };
    expect(await questions('supprimer')).toEqual(await questions('délier'));
  });

  it('une catégorie donnée à un flux qui nomme lui-même sa tirelire, ou à un ordre, n’y change rien', async () => {
    const a = await assistant([]);
    const donner = (f: PlannedFlow) => {
      const r = saveFlowPanel(a.montre(), LE_10, f, { ...flowPanelFields(f), categoryId: 'jardin' });
      return r.ok ? r.row.action : r.message;
    };
    const nomme = { tirelireId: 'maison' };
    const parts = { allocation: [{ tirelireId: 'maison', share: { kind: 'variable' as const } }] };
    const clos = { activeTo: '2026-05-31' };
    expect(donner({ ...LOYER, action: nomme })).toEqual({ ...nomme, categoryId: 'jardin' });
    expect(donner({ ...AIDE, ...clos, action: nomme })).toEqual({ ...nomme, categoryId: 'jardin' });
    expect(donner({ ...ECHEANCE, ...clos, action: nomme })).toEqual({ ...nomme, categoryId: 'jardin' });
    expect(donner({ ...LOYER, ...clos, kind: 'transfer', counterpartAccountId: 'livret', action: parts })).toEqual({ ...parts, categoryId: 'jardin' });
  });
});
