/**
 * Harnais d'audit de #721, composé parmi les tests du codeur et complété : une seule mesure de ce qu'un geste change au
 * passé, au budget ou dans une tirelire, au cœur, dans le brouillon de l'assistant et par la ligne de commande. Données
 * inventées (D84) : l'exemple de référence de l'issue. L'écran : `apps/web/test/corriger-flux-paye-721-ecran-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  dueDateProvision,
  emptyLedger,
  euros,
  flowAdvancedFields,
  flowPanelFields,
  montrerLeBrouillon,
  nouveauBrouillon,
  readAlerts,
  saveFlowPanel,
  saveTirelirePanel,
  tirelirePanelFields,
  validerLeBrouillon,
  type FlowPanel,
  type Ledger,
  type Need,
  type PastAnswer,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const P = 'acc-principal';
const tous = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const LOYER: PlannedFlow = { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: P, periodicity: tous(1, '2026-01-05'), dateWindowDays: 5, action: { categoryId: 'logement' } };
const TAXE: PlannedFlow = { id: 'taxe', name: 'Taxe', kind: 'dueDate', amount: euros(-300), accountId: P, periodicity: tous(12, '2026-03-15'), dateWindowDays: 5, action: { tirelireId: 'maison' } };
const RECURRENT: Need = { id: 'b', tirelireId: 'maison', kind: 'recurring', amount: euros(100), periodicity: tous(1, '2026-01-01'), priority: 20 };

function exemple(flux: PlannedFlow[], besoin: Partial<Need> = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' }, { id: 'c2', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: tous(1, '2026-01-02'), dateWindowDays: 5 }, ...structuredClone(flux));
  const vide = { placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' as const }] };
  l.tirelires.push({ id: 'maison', name: 'Maison', ...vide }, { id: 'autre', name: 'Autre', ...vide });
  l.needs.push({ ...RECURRENT, ...besoin });
  l.categories.push({ id: 'logement', name: 'Logement', nature: 'expense', tirelireId: 'maison' }, { id: 'jardin', name: 'Jardin', nature: 'expense', tirelireId: 'autre' }, { id: 'abri', name: 'Abri', nature: 'expense', tirelireId: 'maison' });
  return l;
}
function banc(flux: PlannedFlow[] = [LOYER], besoin: Partial<Need> = {}, fluxEnregistre?: (id: string) => boolean) {
  let l = exemple(flux, besoin);
  let k = 0;
  const cible = {
    get ledger() {
      return l;
    },
    asOf: LE_10,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
    mainAccountId: () => P,
    ...(fluxEnregistre ? { fluxEnregistre } : {}),
    upsert(key: keyof Ledger, row: { id: string }) {
      if ((row as { deletedAt?: string }).deletedAt) return; // la suite supprimée d'un arrêt (#855) ne se lit nulle part
      l = { ...l, [key]: [...(l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== row.id), row] };
    },
    remove(key: keyof Ledger, id: string) {
      l = { ...l, [key]: (l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== id) };
    },
  };
  const s = new IncomeChargesSection(cible as never);
  const t = new TirelireSection(cible as never);
  const f = (id: string) => l.plannedFlows.find((x) => x.id === id)!;
  const tirelire = (id = 'maison') => l.tirelires.find((x) => x.id === id)!;
  const categorie = (id: string, categoryId: string, r?: PastAnswer) => {
    const ligne = s.ligneDuPanneau(f(id), f(id).kind as 'income', { ...flowAdvancedFields(f(id)), categoryId });
    if (!ligne.ok) throw new Error(ligne.message);
    return s.enregistrerLigne(f(id), ligne.row, r);
  };
  const panneau = (id: string, v: Partial<FlowPanel>, r?: PastAnswer) => {
    const ligne = saveFlowPanel(l, cible.asOf, f(id), { ...flowPanelFields(f(id)), ...v });
    if (!ligne.ok) throw new Error(ligne.message);
    return s.enregistrerLigne(f(id), ligne.row, r);
  };
  const ouvrirLe = (openingDate: string, r?: PastAnswer, rollover?: 'none') => {
    const ligne = saveTirelirePanel(l, cible.asOf, tirelire(), { ...tirelirePanelFields(tirelire(), P), openingDate, ...(rollover ? { rollover } : {}) });
    if (!ligne.ok) throw new Error(ligne.message);
    return t.saveTirelireRow(tirelire(), ligne.row, r);
  };
  return { cible, s, t, f, tirelire, categorie, panneau, ouvrirLe, l: () => l };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `${mois}-10`).totals.margin / 100;
const marges = (l: Ledger) => ['01', '03', '05', '06', '07'].map((m) => marge(l, `2026-${m}`));
const reserve = (l: Ledger, id: string) => ['2026-06-30', '2026-07-31'].map((fin) => computeForecast(l, budgetPeriodContaining(fin, 1), LE_10).tirelires.find((t) => t.id === id)!.end / 100);
const deux = (l: Ledger) => [...reserve(l, 'maison'), ...reserve(l, 'autre')];
const simple = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('[niveau 1] #721 — corriger un flux (points 1 à 4)', () => {
  type Geste = (b: ReturnType<typeof banc>, r?: PastAnswer) => unknown;
  const CAS: Array<[string, PlannedFlow, Geste, number[], number[], number[]]> = [
    ['« Loyer » porte « Jardin »', LOYER, (b, r) => b.categorie('loyer', 'jardin', r), [-4200, -4900, 0, 0], [-4200, -4100, 0, -800], [600, 700, -4800, -5600]],
    ['« Loyer » à 900,00', LOYER, (b, r) => b.s.corriger(b.f('loyer'), { amount: euros(900) }, r), [-4200, -4900, 0, 0], [-4200, -5000, 0, 0], [-4800, -5600, 0, 0]],
    ['« Taxe » à 400,00', TAXE, (b, r) => b.panneau('taxe', { amount: euros(400) }, r), [300, 400, 0, 0], [300, 400, 0, 0], [200, 300, 0, 0]],
    ['« Taxe » payée par « Autre »', TAXE, (b, r) => b.panneau('taxe', { tirelireId: 'autre' }, r), [300, 400, 0, 0], [300, 400, 0, 0], [600, 700, -300, -300]],
  ];
  it.each(CAS)('%s', (_nom, flux, geste, avant, suivante, passe) => {
    const b = banc([flux]);
    const [lu, m] = [JSON.stringify(b.l()), marges(b.l())];
    expect(deux(b.l())).toEqual(avant);
    expect(geste(b)).toMatchObject({ ok: false, question: { from: '2026-07-01' }, message: expect.stringContaining('à partir du 1er juillet 2026, ou aussi pour le passé') });
    expect(JSON.stringify(b.l())).toBe(lu);
    expect(geste(b, 'suivante')).toMatchObject({ ok: true, openedId: expect.any(String) });
    expect([deux(b.l()), marges(b.l())]).toEqual([suivante, m]);
    const c = banc([flux]);
    expect(geste(c, 'aussi-le-passe')).toEqual({ ok: true });
    expect([deux(c.l()), marges(c.l()), c.l().plannedFlows.length]).toEqual([passe, m, 2]);
  });

  it('le jour, le rythme, le compte d’une charge payée par une tirelire posent la question', () => {
    const b = banc();
    for (const c of [{ anchorDate: '2026-01-07' }, { interval: 2 }, { accountId: 'c2' }]) expect(b.s.corriger(b.f('loyer'), c), JSON.stringify(c)).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
  });

  it('[niveau 2] sans question : ce que la mesure ne voit pas changer', () => {
    const b = banc([LOYER, TAXE, { ...LOYER, id: 'vir', name: 'Virement', kind: 'transfer', counterpartAccountId: 'c2', action: {} }, { ...LOYER, id: 'neuf', name: 'Neuf', periodicity: tous(1, '2026-06-05') }]);
    expect(b.categorie('loyer', 'abri')).toEqual({ ok: true });
    expect(b.panneau('taxe', { name: 'Impôt', dateWindowDays: 9, activeFrom: '2026-01-01' })).toEqual({ ok: true });
    expect(b.panneau('vir', { amount: euros(50), anchorDate: '2026-01-09' })).toEqual({ ok: true });
    expect(b.s.corriger(b.f('neuf'), { amount: euros(9) })).toEqual({ ok: true });
    // Une charge fixe tout entière payée par « Maison » devient son échéance, et l'inverse.
    expect(b.panneau('loyer', { kind: 'dueDate', tirelireId: 'maison' })).toEqual({ ok: true });
    expect(b.f('loyer').kind).toBe('dueDate');
    expect(b.panneau('loyer', { kind: 'fixedCharge' })).toEqual({ ok: true });
    // Un flux que le projet n'enregistre pas encore, dans l'assistant.
    const a = banc([LOYER], {}, () => false);
    expect(a.s.corriger(a.f('loyer'), { amount: euros(900) })).toEqual({ ok: true });
    // Ni qui n'arrive qu'une fois (D50).
    const u = banc([{ ...TAXE, periodicity: tous(12, '2026-03-15'), activeFrom: '2026-03-15', activeTo: '2026-03-15' }]);
    expect(u.panneau('taxe', { amount: euros(400) })).toEqual({ ok: true });
  });

  it('une opération qui a repris l’occurrence n’y change rien ; faire d’une échéance un virement retire son occurrence', () => {
    const b = banc([TAXE]);
    b.cible.upsert('operations', { id: 'op', accountId: P, date: '2026-03-15', amount: euros(-300), label: 'TAXE', plannedFlowId: 'taxe', occurrenceDate: '2026-03-15', splits: [] } as never);
    for (const v of [{ amount: euros(400) }, { kind: 'transfer', counterpartAccountId: 'c2' }] as Array<Partial<FlowPanel>>) expect(b.panneau('taxe', v), JSON.stringify(v)).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
  });

  it('l’ancienne version d’un flux coupé par #684 ne se corrige que passé compris', () => {
    for (const geste of ['délier', 'supprimer']) {
      const b = banc();
      const c = new CategorySection(b.cible as never, () => undefined);
      const logement = b.l().categories.find((x) => x.id === 'logement')!;
      expect(geste === 'délier' ? c.enregistrerPanneau(logement, { nature: 'expense', parentId: '', tirelireId: '' }, 'suivante') : c.retirer(logement, 'suivante')).toMatchObject({ ok: true });
      expect(b.categorie('loyer', 'jardin')).toMatchObject({ ok: false, question: { stops: '2026-06-30' } });
      expect(b.categorie('loyer', 'jardin', 'suivante').ok).toBe(false);
      expect(b.categorie('loyer', 'jardin', 'aussi-le-passe').ok).toBe(true);
      expect(deux(b.l())).toEqual([600, 700, -4800, -4800]);
    }
  });

  it('un revenu réparti : la réserve des périodes closes', () => {
    const reparti = () => {
      const b = banc([{ id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), accountId: P, periodicity: tous(12, '2026-03-15'), dateWindowDays: 5 }]);
      b.cible.asOf = '2026-01-05';
      b.s.repartir(b.f('prime'), true);
      b.cible.asOf = LE_10;
      return { ...b, res: () => reserve(b.l(), b.l().tirelires.at(-1)!.id), m: () => ['2026-03', '2026-06', '2026-07'].map((x) => marge(b.l(), x)) };
    };
    const b = reparti();
    const [mars, juin, juillet] = b.m() as [number, number, number];
    expect(b.res()[0]).toBe(600);
    expect(b.s.corriger(b.f('prime'), { interval: 6 })).toEqual({ ok: true });
    for (const [r, attendu] of [['suivante', [600, 475]], ['aussi-le-passe', [900, 775]]] as const) {
      const c = reparti();
      expect(c.s.corriger(c.f('prime'), { amount: euros(1500) })).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
      expect(c.s.corriger(c.f('prime'), { amount: euros(1500) }, r).ok).toBe(true);
      expect([c.res(), c.m()]).toEqual([attendu, [mars, juin, juillet + 25]]);
    }
  });

  it('[niveau 2] coupée, une échéance se lit encore provisionnée, sans nouvelle alerte', () => {
    const b = banc([TAXE], { kind: 'dueDate', amount: euros(300), periodicity: tous(12, '2026-03-15') });
    const alertes = (asOf: string) => readAlerts(b.l(), { today: asOf }).map((a) => a.code);
    const avant = [LE_10, '2026-07-10'].map(alertes);
    b.panneau('taxe', { amount: euros(400) }, 'suivante');
    const versions = b.l().plannedFlows.filter((f) => f.name === 'Taxe');
    expect(versions.map((f) => dueDateProvision(b.l(), f, LE_10)?.status)).toEqual(['provided', 'provided']);
    expect([LE_10, '2026-07-10'].map(alertes)).toEqual(avant);
  });
});

describe('[niveau 1] #721 — supprimer une échéance, ou ne plus l’attendre (points 5 et 6)', () => {
  it('« Taxe » : arrêtée, « Maison » garde ce qu’elle a payé ; supprimée, passé compris', () => {
    const b = banc([TAXE]);
    expect(b.s.retirer(b.f('taxe'))).toMatchObject({ ok: false, question: { count: 1, total: euros(300), end: '2026-06-30' } });
    expect(b.s.retirer(b.f('taxe'), 'arreter')).toEqual({ ok: true });
    expect([b.f('taxe').activeTo, reserve(b.l(), 'maison')[0]]).toEqual(['2026-06-30', 300]);
    expect(b.s.retirer(b.f('taxe'), 'arreter')).toMatchObject({ ok: false, question: { stops: '2026-06-30' } });
    expect(b.s.retirer(b.f('taxe'), 'supprimer')).toEqual({ ok: true });
    expect(reserve(b.l(), 'maison')[0]).toBe(600);
  });

  it('le prélèvement qu’on n’attend plus : supprimer seulement, toutes versions comprises', () => {
    const b = banc([TAXE], { kind: 'dueDate', amount: euros(300), periodicity: tous(12, '2026-03-15') });
    const besoin = () => b.l().needs[0]!;
    const lu = JSON.stringify(b.l());
    const r = b.t.editPrelevement(b.tirelire(), besoin(), false);
    expect(r).toMatchObject({ ok: false, question: { count: 1, total: euros(300) } });
    expect(r.ok || simple(r.message)).toBe('Ce flux compte déjà dans des périodes passées. Le supprimer, passé compris, en retirerait 1 occurrence, pour un montant prévu de 300,00 €.');
    expect(r.ok || r.question).not.toHaveProperty('end');
    expect(b.t.editPrelevement(b.tirelire(), besoin(), false, 'arreter').ok).toBe(false);
    expect(JSON.stringify(b.l())).toBe(lu);
    b.panneau('taxe', { amount: euros(400) }, 'suivante');
    expect(b.t.editPrelevement(b.tirelire(), besoin(), false, 'supprimer')).toEqual({ ok: true });
    expect(b.l().plannedFlows.map((f) => f.id)).toEqual(['salaire']);
    // Le recocher, puis le décocher sans passé, ne demande rien ; une réponse sans question se refuse.
    const futur: Need = { ...besoin(), periodicity: tous(12, '2026-09-15') };
    b.cible.upsert('needs', futur);
    expect(b.t.editPrelevement(b.tirelire(), besoin(), true)).toEqual({ ok: true });
    expect(b.t.editPrelevement(b.tirelire(), besoin(), false, 'supprimer').ok).toBe(false);
    expect(b.t.editPrelevement(b.tirelire(), besoin(), false)).toEqual({ ok: true });
  });
});

describe('[niveau 1] #721 — une tirelire (points 7 à 9)', () => {
  it('la date du solde initial : les flux touchés, avec le report en une seule question', () => {
    const b = banc([LOYER, TAXE]);
    const r = b.ouvrirLe('2026-06-01');
    expect(r).toMatchObject({ ok: false, question: { flows: [{ name: 'Loyer', count: 5, total: euros(4000) }, { name: 'Taxe', count: 1, total: euros(300) }] } });
    expect(r.ok || simple(r.message)).toBe('Changer la date du solde initial change ce que des flux prévus comptent dans des périodes passées : « Loyer », 5 occurrences, pour un montant prévu de 4 000,00 € ; « Taxe », 1 occurrence, pour un montant prévu de 300,00 €.');
    expect(b.ouvrirLe('2026-06-01', 'suivante').ok).toBe(false);
    expect(b.ouvrirLe('2025-12-01')).toEqual({ ok: true });
    b.ouvrirLe('2026-01-01');
    // Le report ne refait un solde passé que s'il en reste un avant la période en cours.
    const deux = b.ouvrirLe('2026-03-01', undefined, 'none');
    expect(deux).toMatchObject({ ok: false, question: { asOf: LE_10, flows: [{ name: 'Loyer', count: 2 }] } });
    expect(deux.ok || deux.message).toMatch(/^Changer le report depuis l’ouverture.*l’enregistrant seul.*Changer la date du solde initial change/);
    expect(marge(b.l(), '2026-03')).toBe(2900);
    expect(b.ouvrirLe('2026-06-01', 'aussi-le-passe')).toEqual({ ok: true });
    expect(marge(b.l(), '2026-03')).toBe(2200);
  });

  it('supprimer : la question nomme les flux, échéances comprises, et n’offre que « supprimer »', () => {
    const b = banc([LOYER, TAXE]);
    const lu = JSON.stringify(b.l());
    expect(b.t.removeTirelire(b.tirelire())).toMatchObject({ ok: false, question: { flows: [{ name: 'Loyer', count: 5, total: euros(4000) }, { name: 'Taxe', count: 1, total: euros(300) }] } });
    expect(b.t.removeTirelire(b.tirelire(), 'arreter').ok).toBe(false);
    expect(JSON.stringify(b.l())).toBe(lu);
    expect(b.t.removeTirelire(b.tirelire('autre'), 'supprimer').ok).toBe(false);
    expect(b.t.removeTirelire(b.tirelire('autre'))).toEqual({ ok: true });
    expect(b.t.removeTirelire(b.tirelire(), 'supprimer')).toEqual({ ok: true });
    expect([b.l().tirelires, b.l().needs, b.f('taxe'), marge(b.l(), '2026-03')]).toEqual([[], [], undefined, 2200]);
  });

  it('le dernier besoin dit aussi ces flux, et le demande même sans passé', () => {
    const b = banc();
    const q = b.t.removalQuestionFor(b.l().needs[0]!)!;
    expect(q).toMatchObject({ last: true, end: '2026-06-30', flows: [{ name: 'Loyer', count: 5 }] });
    const c = banc([LOYER], { activeFrom: '2026-06-01' });
    const r = c.t.removeNeed(c.l().needs[0]!);
    expect(r).toMatchObject({ ok: false, question: { sansPasse: true, end: '2026-06-30', flows: [{ count: 5, total: euros(4000) }] } });
    expect(r.ok || simple(r.message)).toMatch(/^Ce besoin n’a encore compté dans aucune période passée, mais des flux prévus de sa tirelire, si\..*emporte la tirelire, et change ce que des flux prévus comptent dans des périodes passées : « Loyer », 5 occurrences, pour un montant prévu de 4 000,00 €\.$/);
    expect(c.t.removeNeed(c.l().needs[0]!, 'arreter')).toEqual({ ok: true });
    expect([c.l().tirelires.length, marge(c.l(), '2026-03')]).toEqual([2, 3000]);
    expect(c.t.removeNeed(c.l().needs[0]!, 'supprimer')).toEqual({ ok: true });
    expect(marge(c.l(), '2026-03')).toBe(2200);
    // Un autre besoin reste : la tirelire aussi, et rien ne se demande.
    const d = banc([LOYER], { activeFrom: '2026-06-01' });
    d.cible.upsert('needs', { ...RECURRENT, id: 'b2' } as Need);
    expect(d.t.removeNeed(d.l().needs.find((n) => n.id === 'b')!)).toEqual({ ok: true });
  });

  it('un dernier besoin qui n’a pas commencé : l’arrêter le retire, et la tirelire garde ce que ses flux y ont payé', () => {
    const b = banc([LOYER, TAXE], { activeFrom: '2026-08-01' });
    const [maison, m] = [reserve(b.l(), 'maison')[0], marges(b.l())];
    expect(b.t.removeNeed(b.l().needs[0]!)).toMatchObject({ ok: false, question: { sansPasse: true, end: '2026-06-30', flows: [{ name: 'Loyer' }, { name: 'Taxe' }] } });
    expect(b.t.removeNeed(b.l().needs[0]!, 'arreter')).toEqual({ ok: true });
    expect([b.l().needs, b.f('taxe').activeTo, reserve(b.l(), 'maison')[0], marges(b.l())]).toEqual([[], '2026-06-30', maison, m]);
  });

  it('dans l’assistant, des flux que le projet n’enregistre pas : aucune question', () => {
    const neuf = () => banc([LOYER, TAXE], { kind: 'dueDate', amount: euros(300), periodicity: tous(12, '2026-03-15'), activeFrom: '2026-06-01' }, () => false);
    const [a, b, c, d] = [neuf(), neuf(), neuf(), neuf()] as const;
    expect(a.t.editPrelevement(a.tirelire(), a.l().needs[0]!, false)).toEqual({ ok: true });
    expect(b.ouvrirLe('2026-06-01')).toEqual({ ok: true });
    expect(c.t.removeTirelire(c.tirelire())).toEqual({ ok: true });
    expect(d.t.removalQuestionFor(d.l().needs[0]!)?.flows).toBeUndefined();
  });
});

describe('[niveau 1] #721 — l’assistant et la ligne de commande (points 10 et 11)', () => {
  const enregistre = async (l: Ledger) => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
    store.setSetting('periodStartDay', 1);
    return store;
  };

  it('le brouillon demande de même ; la réponse va au projet à la validation', async () => {
    const store = await enregistre(exemple([LOYER, TAXE], { kind: 'dueDate', amount: euros(300), periodicity: tous(12, '2026-03-15') }));
    const projet = store.load();
    const brouillon = nouveauBrouillon(projet);
    let k = 0;
    const cible = cibleDuBrouillon(projet, brouillon, LE_10, () => `n${++k}`);
    const montre = () => montrerLeBrouillon(projet, brouillon);
    const [s, t] = [new IncomeChargesSection(cible), new TirelireSection(cible)];
    const maison = montre().tirelires.find((x) => x.id === 'maison')!;
    expect(s.corriger(montre().plannedFlows.find((f) => f.id === 'loyer')!, { amount: euros(900) }, 'suivante').ok).toBe(true);
    expect(t.removeTirelire(maison)).toMatchObject({ ok: false, question: { flows: [{ name: 'Loyer', count: 5 }, { name: 'Taxe', count: 1 }] } });
    expect(t.editPrelevement(maison, montre().needs[0]!, false)).toMatchObject({ ok: false, question: { count: 1 } });
    expect(t.editPrelevement(maison, montre().needs[0]!, false, 'supprimer')).toEqual({ ok: true });
    expect(store.load()).toEqual(projet);
    validerLeBrouillon(store, projet, brouillon);
    expect(store.load().plannedFlows.filter((f) => !f.deletedAt).map((f) => f.name).sort()).toEqual(['Loyer', 'Loyer', 'Salaire']);
  });

  it('chaque geste : refusé sans réponse, avec les réponses possibles ; écrit avec elle', async () => {
    const fichier = join(mkdtempSync(join(tmpdir(), 'tirelire-721-')), 'banc.sqlite');
    /** Propose le geste, puis, accepté, le valide. */
    const lancer = async (depart: Ledger, commande: string, ...options: string[]) => {
      const store = await enregistre(depart);
      writeFileSync(fichier, store.export());
      store.close();
      const jouer = async (...suite: string[]) => {
        const [sortie, erreurs] = [[] as string[], [] as string[]];
        const code = await executer([commande, fichier, '--date', LE_10, ...options, ...suite], { sortie: (x: string) => sortie.push(x), erreur: (x: string) => erreurs.push(x) } as never);
        return { code, erreur: simple(erreurs.join('\n')), sortie: sortie.join('\n') };
      };
      let r = await jouer();
      if (r.code === 0) r = await jouer('--valider', JSON.parse(r.sortie).proposal);
      const relu = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
      const l = relu.load();
      relu.close();
      return { ...r, l };
    };
    const echeance = exemple([LOYER, TAXE], { kind: 'dueDate', amount: euros(300), periodicity: tous(12, '2026-03-15') });
    const supprimer = ['--retrait', 'supprimer'];
    const CAS: Array<[Ledger, string[], RegExp, string[], string[]?]> = [
      [exemple([LOYER]), ['corriger-flux', '--flux', 'Loyer', '--montant', '90000'], /--vaut suivante \(à partir du 1er juillet 2026\) ou --vaut aussi-le-passe/, ['--vaut', 'suivante']],
      [echeance, ['panneau-flux', '--flux', 'Taxe', '--tirelire', 'Autre'], /--vaut suivante \(à partir du 1er juillet 2026\) ou --vaut aussi-le-passe/, ['--vaut', 'aussi-le-passe']],
      [echeance, ['supprimer-ligne', '--flux', 'Taxe'], /1 occurrence, .*300,00.*--retrait arreter \(arrêter au 30 juin 2026\) ou --retrait supprimer/, ['--retrait', 'arreter']],
      [echeance, ['corriger-besoin', '--besoin', 'b', '--prelevement', 'non'], /1 occurrence, .*300,00.*Seule réponse : --retrait supprimer/, supprimer, ['--retrait', 'arreter']],
      [echeance, ['panneau-tirelire', '--tirelire', 'Maison', '--solde-le', '2026-06-01'], /« Loyer », 5 occurrences, .*4 000,00.*Seule réponse : --vaut aussi-le-passe/, ['--vaut', 'aussi-le-passe'], ['--vaut', 'suivante']],
      [echeance, ['supprimer-ligne', '--tirelire', 'Maison'], /« Loyer », 5 occurrences, .*4 000,00.*« Taxe », 1 occurrence.*Seule réponse : --retrait supprimer/, supprimer, ['--retrait', 'arreter']],
    ];
    for (const [depart, commande, message, reponse, refusee] of CAS) {
      const [nom, ...options] = commande as [string, ...string[]];
      const avant = (await enregistre(depart)).load();
      for (const r of [[], ...(refusee ? [refusee] : [])]) {
        const muet = await lancer(depart, nom, ...options, ...r);
        expect(muet.code, commande.join(' ')).toBe(1);
        expect(muet.erreur).toMatch(message);
        expect(muet.l.plannedFlows).toEqual(avant.plannedFlows);
        expect(muet.l.tirelires).toEqual(avant.tirelires);
      }
      const fait = await lancer(depart, nom, ...options, ...reponse);
      expect(fait.code, fait.erreur).toBe(0);
      expect([fait.l.plannedFlows, fait.l.tirelires]).not.toEqual([avant.plannedFlows, avant.tirelires]);
    }
    expect((await lancer(echeance, 'corriger-besoin', '--besoin', 'b', '--retrait', 'supprimer')).code).not.toBe(0);
  });
});
