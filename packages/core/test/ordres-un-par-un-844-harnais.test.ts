/**
 * Harnais d'audit de #844 : plusieurs ordres vers un même compte se lisent, se confirment et se gardent un
 * par un, au cœur et par la ligne de commande ; un test par point du « Fait quand ». Niveau 0 : un geste
 * n'écrit que l'ordre qu'il vise, et lire n'écrit rien ; niveau 1 : chaque écart se signale (I10) ; niveau 2,
 * le reste. Exemples inventés (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LedgerStore, bankOrderStatus, computePlan, emptyLedger, keepOrder, lapsedKeptOrders, orderCards, ordreAuResume, planCardGestures, readAlerts, readReport,
  recordOrderPanel, recordProposedOrder, resumeOrder, findReportPattern, type AllocationLine, type Id, type Ledger, type Periodicity, type PlannedFlow, type PlanTransfer,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const JOUR = '2026-06-10';
const MOIS: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-01-01' };
const TRIMESTRE: Periodicity = { interval: 3, unit: 'month', anchorDate: '2026-01-01' };
const part = (tirelireId: Id, amount: number): AllocationLine => ({ tirelireId, share: { kind: 'fixed', amount: -amount } });
const ordre = (id: Id, amount: number, parts: AllocationLine[], plus: Partial<PlannedFlow> = {}): PlannedFlow => ({
  id, name: id[0]!.toUpperCase() + id.slice(1), kind: 'transfer', amount: -amount, accountId: 'courant', counterpartAccountId: 'livret', periodicity: MOIS, dateWindowDays: 5, labelPattern: `VIR ${id}`, ...(parts.length ? { action: { allocation: parts } } : {}), ...plus,
});

/** Un livret, ses tirelires au montant mensuel demandé, ses charges fixes, ses ordres ; pas d'arrondi de 5 €. */
function projet(tirelires: Record<Id, number>, ordres: PlannedFlow[], charges = 0): Ledger {
  const l = emptyLedger();
  l.settings = { ...l.settings, periodStartDay: 1, orderRounding: 500 };
  l.accounts = [
    { id: 'courant', name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  ];
  l.plannedFlows = [{ id: 'paie', name: 'Paie', kind: 'income', amount: 300000, accountId: 'courant', periodicity: MOIS, dateWindowDays: 5 }, ...ordres];
  if (charges) l.plannedFlows.push({ id: 'gaz', name: 'Gaz', kind: 'fixedCharge', amount: -charges, accountId: 'livret', periodicity: MOIS, dateWindowDays: 5 });
  Object.entries(tirelires).forEach(([id, amount], i) => {
    l.tirelires.push({ id, name: id[0]!.toUpperCase() + id.slice(1), placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    if (amount) l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount, periodicity: MOIS, priority: 10 + i });
  });
  return l;
}
const carte = (l: Ledger): PlanTransfer => computePlan(l, JOUR).transfers.find((t) => t.accountId === 'livret')!;
const cartes = (l: Ledger) => new Map(orderCards(carte(l)).map((c) => [c.bankOrder!.flowId!, c]));
const avertis = (l: Ledger) => computePlan(l, JOUR).warnings.filter((w) => w.accountId === 'livret');
const avecFlux = (l: Ledger, f: PlannedFlow): Ledger => ({ ...l, plannedFlows: l.plannedFlows.map((x) => (x.id === f.id ? f : x)) });
const confirme = (l: Ledger, id: Id) => recordProposedOrder(l, computePlan(l, JOUR), cartes(l).get(id)!, 'neuf')!;

const constat1 = () => projet({ taxe: 14000, vacances: 16000 }, [ordre('taxe-ordre', 10000, [part('taxe', 10000)]), ordre('vacances-ordre', 20000, [part('vacances', 20000)])]);

describe('[niveau 2] #844 · la lecture', () => {
  it('[niveau 1] points 1 et 2, I10 : le constat 1 se dit ordre par ordre, un avertissement par ordre, qui le nomme', () => {
    const c = cartes(constat1());
    expect(bankOrderStatus(c.get('taxe-ordre')!, 500)).toEqual({ kind: 'toChange', amount: 14000 });
    expect(bankOrderStatus(c.get('vacances-ordre')!, 500)).toEqual({ kind: 'toChange', amount: 16000 });
    const w = avertis(constat1());
    expect(w.map((x) => [x.code, x.flowId])).toEqual([['bankOrderDrift', 'taxe-ordre'], ['bankOrderDrift', 'vacances-ordre']]);
    expect(w[0]!.message).toContain('« Taxe-ordre »');
    expect(readAlerts(constat1(), { today: JOUR, from: JOUR }, ['bankOrderDrift']).map((a) => a.code === 'bankOrderDrift' && [a.flowId, a.recorded, a.requested])).toEqual([['taxe-ordre', 10000, 14000], ['vacances-ordre', 20000, 16000]]);
  });

  it('[niveau 1] point 2, I10 : un ordre dont seules les parts s’écartent a un seul avertissement, qui les dit', () => {
    const l = projet({ taxe: 14000, vacances: 16000, noel: 5000 }, [ordre('deux', 30000, [part('taxe', 10000), part('vacances', 20000)]), ordre('noel-ordre', 5000, [part('noel', 5000)])]);
    const w = avertis(l);
    expect(w).toHaveLength(1);
    expect(w[0]!.message).toMatch(/« Deux ».*« Taxe ».*« Vacances »/);
    expect(planCardGestures(l, cartes(l).get('deux')!)).toContain('confirm');
  });

  it('point 1 : la part des charges va au plus grand reste sans part ; un ordre qui ne nomme rien peut la porter, un autre non', () => {
    const l = projet({ taxe: 10000 }, [ordre('a', 10000, [part('taxe', 10000)]), ordre('b', 9000, [])], 9000);
    const t = carte(l);
    expect(t.ranged).toBe(true);
    expect(cartes(l).get('b')!.permanent).toBe(9000);
    expect(cartes(l).get('a')!.permanent).toBe(10000);
    expect(orderCards(t).reduce((s, c) => s + c.permanent, 0)).toBe(t.permanent);
    // Sans charges, rien ne dit à quoi comparer l'ordre qui ne nomme rien : la somme.
    expect(carte(projet({ taxe: 10000 }, [ordre('a', 10000, [part('taxe', 10000)]), ordre('b', 9000, [])])).perOrder).toBeUndefined();
    // À égalité de reste, le plus grand équivalent mensuel, puis l'identifiant.
    const e = projet({ taxe: 10000, vacances: 20000 }, [ordre('a', 10000, [part('taxe', 10000)]), ordre('b', 20000, [part('vacances', 20000)])], 5000);
    expect(cartes(e).get('b')!.permanent).toBe(25000);
    const m = projet({ taxe: 10000, vacances: 10000 }, [ordre('b', 10000, [part('vacances', 10000)]), ordre('a', 10000, [part('taxe', 10000)])], 5000);
    expect(cartes(m).get('a')!.permanent).toBe(15000);
  });

  it('point 3 : une tirelire dans aucun ordre se dit, et avertit au-delà du pas', () => {
    const l = constat1();
    const avec = projet({ taxe: 10000, vacances: 20000, noel: 3000, cire: 400 }, l.plannedFlows.filter((f) => f.kind === 'transfer'));
    expect(carte(avec).inNoOrder!.map((x) => [x.tirelireId, x.amount, x.signaled])).toEqual([['noel', 3000, true], ['cire', 400, false]]);
    expect(avertis(avec).map((w) => [w.code, w.tirelireId])).toEqual([['tirelireInNoOrder', 'noel']]);
    // « Corriger mon ordre » l'ajoute à l'un d'eux.
    const plan = computePlan(avec, JOUR);
    const f = recordOrderPanel(avec, plan, cartes(avec).get('taxe-ordre')!, 'neuf', 13000, [part('taxe', 10000), part('noel', 3000)])!;
    expect(carte(avecFlux(avec, f)).inNoOrder!.map((x) => x.tirelireId)).toEqual(['cire']);
  });

  it('point 4 : un ordre enregistré deux fois : la somme, sans geste, et la tirelire nommée', () => {
    const l = projet({ taxe: 10000 }, [ordre('a', 10000, [part('taxe', 10000)]), ordre('b', 10000, [part('taxe', 10000)])]);
    const t = carte(l);
    expect([t.perOrder, t.ranged, planCardGestures(l, t)]).toEqual([undefined, undefined, []]);
    expect(t.inSeveralOrders).toEqual([{ tirelireId: 'taxe', tirelireName: 'Taxe' }]);
    expect(t.bankOrder).toMatchObject({ amount: 20000, drift: -10000, signaled: true });
    // Retirée ou non, une tirelire nommée deux fois empêche le rangement ; l'action d'un ordre sans parts la nomme aussi.
    const r = projet({ taxe: 0, noel: 5000 }, [ordre('a', 10000, [part('taxe', 10000)]), ordre('b', 10000, [], { action: { tirelireId: 'taxe' } })]);
    r.tirelires[0]!.deletedAt = '2026-06-01';
    expect(carte(r).inSeveralOrders!.map((x) => x.tirelireId)).toEqual(['taxe']);
  });

  it('point 9 : vers un compte où le budget ne demande plus rien, retiré et clos compris, chaque ordre se dit plus demandé et se supprime', () => {
    const l = projet({ taxe: 0, vacances: 0 }, [ordre('a', 10000, []), ordre('b', 20000, [part('vacances', 20000)])]);
    const retire = { ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, deletedAt: '2026-06-01' } : a)) };
    const clos = { ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-05-31' } : a)) };
    for (const x of [l, retire, clos]) {
      const c = [...cartes(x).values()];
      expect(c.map((o) => bankOrderStatus(o, 500)!.kind)).toEqual(['notRequested', 'notRequested']);
      expect(c.every((o) => planCardGestures(x, o).includes('remove'))).toBe(true);
      expect(avertis(x).filter((w) => w.code === 'bankOrderDrift').map((w) => w.flowId)).toEqual(['a', 'b']);
    }
  });
});

describe('[niveau 2] #844 · les gestes', () => {
  it('[niveau 0] points 6 et 7 : confirmer un ordre l’écrit seul, à sa demande arrondie, entre ses tirelires ; le reste de l’ordre est gardé', () => {
    const l = projet({ taxe: 14200, vacances: 16000 }, [ordre('a', 10000, [part('taxe', 10000)], { action: { allocation: [part('taxe', 10000)], state: 'lock' } }), ordre('b', 20000, [part('vacances', 20000)])], 3000);
    const f = confirme(l, 'a');
    const avant = l.plannedFlows.find((x) => x.id === 'a')!;
    const porteur = cartes(l).get('b')!;
    expect(porteur.permanent).toBe(19000); // la part des charges va à « b », le plus grand à égalité de reste
    expect(f).toEqual({ ...avant, amount: -14500, action: { allocation: [part('taxe', 14200)], state: 'lock' } });
    expect(confirme(l, 'b')).toMatchObject({ amount: -19000, action: { allocation: [part('vacances', 16000)] } });
    const fini = avecFlux(avecFlux(l, f), confirme(l, 'b'));
    expect(avertis(fini)).toEqual([]);
    // Un ordre décrit sur le compte d'accueil y reste décrit, dans son signe.
    const inverse = projet({ taxe: 14000, vacances: 16000 }, [
      ordre('a', 10000, [], { amount: 10000, accountId: 'livret', counterpartAccountId: 'courant', action: { allocation: [part('taxe', -10000)] } }),
      ordre('b', 20000, [part('vacances', 20000)]),
    ]);
    expect(confirme(inverse, 'a')).toEqual({ ...inverse.plannedFlows.find((x) => x.id === 'a')!, amount: 14000, action: { allocation: [part('taxe', -14000)] } });
  });

  it('point 8 : garder l’un ne dépend pas des autres ; la proposition revient quand sa demande change de fond', () => {
    const l = constat1();
    const garde = keepOrder(l, cartes(l).get('taxe-ordre')!)!;
    expect(garde.kept).toEqual({ amount: 14000, parts: [{ tirelireId: 'taxe', amount: 14000 }] });
    const g = avecFlux(l, garde);
    expect(avertis(g).map((w) => w.flowId)).toEqual(['vacances-ordre']);
    expect(lapsedKeptOrders(g, JOUR)).toEqual([]);
    expect(resumeOrder(g, cartes(g).get('taxe-ordre')!)!.kept).toBeUndefined();
    const bouge = (id: Id) => ({ ...g, needs: g.needs.map((n) => (n.tirelireId === id && n.kind === 'recurring' ? { ...n, amount: n.amount! + 5000 } : n)) });
    expect(cartes(bouge('vacances')).get('taxe-ordre')!.bankOrder!.kept).toBe(true);
    expect(cartes(bouge('taxe')).get('taxe-ordre')!.bankOrder!.kept).toBeUndefined();
    expect(lapsedKeptOrders(bouge('taxe'), JOUR).map((f) => f.id)).toEqual(['taxe-ordre']);
  });

  it('point 10 : le constat 2 se propose et se confirme à 900 € par trimestre, dix mois sur douze à 120 €, seul ou rangé, sans écart après', () => {
    const l = projet({ taxe: 10000, vacances: 20000 }, [ordre('t', 60000, [part('taxe', 30000), part('vacances', 30000)], { periodicity: TRIMESTRE })]);
    expect(bankOrderStatus(carte(l), 500)).toEqual({ kind: 'toChange', amount: 90000 });
    const f = confirme(l, 't');
    expect(f).toMatchObject({ amount: -90000, periodicity: TRIMESTRE, action: { allocation: [part('taxe', 30000), part('vacances', 60000)] } });
    expect(avertis(avecFlux(l, f))).toEqual([]);
    expect(avertis(avecFlux(l, keepOrder(l, carte(l))!))).toEqual([]);
    const dix = { ...MOIS, months: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] };
    const m = projet({ taxe: 10000, vacances: 5000 }, [ordre('a', 5000, [part('taxe', 5000)], { periodicity: dix }), ordre('b', 5000, [part('vacances', 5000)])]);
    expect(confirme(m, 'a')).toMatchObject({ amount: -12000, action: { allocation: [part('taxe', 12000)] } });
    expect(avertis(avecFlux(m, confirme(m, 'a')))).toEqual([]);
  });

  it('point 10 : aucun rythme, aucun pas, avec ou sans charges, ne laisse d’écart après confirmation', () => {
    const rythmes: Periodicity[] = [
      { ...MOIS, interval: 2 }, TRIMESTRE, { ...MOIS, unit: 'year' }, { ...MOIS, unit: 'week' }, { ...MOIS, unit: 'week', interval: 2 }, { ...MOIS, unit: 'day', interval: 10 },
      { ...MOIS, months: [1, 2, 3, 4, 5, 6, 7] }, { ...MOIS, months: [3] },
    ];
    for (const periodicity of rythmes) for (const pas of [0, 100, 500, 1000]) for (const charges of [0, 3337]) for (const montant of [7101, 10001, 33333]) {
      const l = projet({ taxe: montant, vacances: 1234, noel: 20000 }, [ordre('a', 100, [part('taxe', 100), part('vacances', 1)], { periodicity }), ordre('b', 20000, [part('noel', 20000)])], charges);
      l.settings.orderRounding = pas;
      let fini = l;
      // Deux passages : confirmer un ordre peut en faire le plus grand, à qui va alors la part des charges qu'aucun ne portait encore.
      for (const id of ['a', 'b', 'a', 'b']) if (planCardGestures(fini, cartes(fini).get(id)!).includes('confirm')) fini = avecFlux(fini, confirme(fini, id));
      expect(avertis(fini).map((w) => w.message), JSON.stringify([periodicity, pas, charges, montant])).toEqual([]);
    }
  });

  it('point 5 : un seul ordre se lit sans lecture par ordre', () => {
    const l = projet({ taxe: 14000 }, [ordre('a', 10000, [part('taxe', 10000)])]);
    const t = carte(l);
    expect([t.perOrder, t.ranged, t.inNoOrder, t.inSeveralOrders, t.bankOrder!.occurrence]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(orderCards(t)[0]).toBe(t);
  });

  it('[niveau 0] point 14 : lire le plan n’écrit rien, et l’ouverture ne retire le choix d’aucun ordre gardé qui tient', () => {
    const c = constat1();
    for (const id of ['taxe-ordre', 'vacances-ordre']) c.plannedFlows = avecFlux(c, keepOrder(c, cartes(c).get(id)!)!).plannedFlows;
    // Ce que l'application écrit d'elle-même à l'ouverture : les choix de garder qui ont cessé (#205).
    expect(lapsedKeptOrders(c, JOUR)).toEqual([]);
    const avant = JSON.stringify(c);
    computePlan(c, JOUR);
    expect(JSON.stringify(c)).toBe(avant);
  });
});

/** Le projet dans un fichier, et la ligne de commande qui le lit. */
async function enregistre(l: Ledger) {
  const d = mkdtempSync(join(tmpdir(), 'tirelire-844-'));
  const fichier = join(d, 'budget.sqlite');
  const s = await LedgerStore.create({ sqlJs: await initSqlJs() });
  for (const f of l.plannedFlows) f.accountId = 'acc-principal';
  s.upsert('accounts', { ...l.accounts[0]!, id: 'acc-principal' });
  s.upsert('accounts', l.accounts[1]!);
  for (const k of ['tirelires', 'needs', 'plannedFlows'] as const) for (const x of l[k]) s.upsert(k, x as never);
  s.setSetting('periodStartDay', 1);
  s.setSetting('orderRounding', 500);
  writeFileSync(fichier, s.export());
  s.close();
  const jouer = async (...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd: d, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, lu: () => JSON.parse(sortie) };
  };
  return { d, fichier, jouer };
}

describe('[niveau 2] #844 · partout (point 11)', () => {
  it('le rapport et le résumé disent chaque ordre, sa demande et son état', () => {
    const l = avecFlux(constat1(), keepOrder(constat1(), cartes(constat1()).get('taxe-ordre')!)!);
    const b = readReport(l, { ...findReportPattern(l, 'general')!, blocks: [{ block: 'standingTransfers' }] }, JOUR).blocks[0]!;
    if (b.block !== 'standingTransfers' || b.status !== 'read') throw new Error('bloc');
    expect(b.values.accounts.map((a) => [a.flowId, a.requested, a.order!.state, a.order!.proposed?.amount])).toEqual([['taxe-ordre', 14000, 'kept', undefined], ['vacances-ordre', 16000, 'toChange', 16000]]);
    expect(b.values.counts).toEqual({ toUpdate: 1, inPlace: 0, kept: 1 });
    const plan = computePlan(l, JOUR);
    expect(ordreAuResume(plan, l.plannedFlows.find((f) => f.id === 'vacances-ordre')!, 500)).toEqual({ demande: 16000, pourLui: true, etat: { kind: 'toChange', amount: 16000 } });
  });

  it('[niveau 0] la ligne de commande lit chaque ordre, refuse sans --ordre en les listant, et n’écrit que l’ordre nommé', async () => {
    const { fichier, jouer } = await enregistre(constat1());
    const lu = (await jouer('plan', fichier, '--date', JOUR)).lu();
    const c = lu.cards.find((x: { accountId: string }) => x.accountId === 'livret');
    expect(c.perOrder.map((o: any) => [o.flowName, o.requested, o.bankOrder.status.kind])).toEqual([['Taxe-ordre', 14000, 'toChange'], ['Vacances-ordre', 16000, 'toChange']]);
    const sans = await jouer('garder-ordre', fichier, '--date', JOUR, '--compte', 'livret');
    expect(sans.code).toBe(1);
    expect(sans.erreur).toMatch(/Taxe-ordre.*Vacances-ordre/);
    const avant = readFileSync(fichier);
    const p = (await jouer('enregistrer-ordre', fichier, '--date', JOUR, '--compte', 'livret', '--ordre', 'Taxe-ordre')).lu();
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    expect(p.changes.map((x: any) => x.id)).toEqual(['taxe-ordre']);
    expect(p.order.amount).toBe(-14000);
    for (const cmd of ['garder-ordre', 'modifier-ordre']) expect((await jouer(cmd, fichier, '--date', JOUR, '--compte', 'livret', '--ordre', 'vacances-ordre')).code, cmd).toBe(0);
    for (const cmd of ['enregistrer-ordre', 'modifier-ordre', 'reprendre-proposition', 'supprimer-ordre']) {
      const r = await jouer(cmd, fichier, '--date', JOUR, '--compte', 'livret');
      expect([r.code, /Taxe-ordre.*Vacances-ordre/.test(r.erreur)], cmd).toEqual([1, true]);
    }
  });

  it('points 10 et 11 : un ordre trimestriel, gardé ou à changer, seul ou rangé, se dit par virement et par période ; le mensuel, sans changement', async () => {
    const occurrence = { amount: 60000, requested: 90000 };
    for (const seul of [true, false]) {
      const l = projet({ taxe: 30000, ...(seul ? {} : { noel: 5000 }) }, [ordre('taxe-ordre', 60000, [part('taxe', 60000)], { periodicity: TRIMESTRE }), ...(seul ? [] : [ordre('noel-ordre', 5000, [part('noel', 5000)])])]);
      for (const [x, state] of [[avecFlux(l, keepOrder(l, cartes(l).get('taxe-ordre')!)!), 'kept'], [l, 'toChange']] as const) {
        const { d, fichier, jouer } = await enregistre(x);
        const lus = (await jouer('rapport', fichier, '--date', JOUR)).lu().blocks.find((b: any) => b.block === 'standingTransfers').values.accounts;
        const lue = (id: string) => lus.find((a: any) => a.order.recorded[0].flowId === id);
        expect(lue('taxe-ordre')).toMatchObject({ requested: 30000, order: { state, recordedAmount: 20000, occurrence } });
        writeFileSync(join(d, 'budget.json'), JSON.stringify((await jouer('budget', fichier, '--date', JOUR)).lu().budget));
        const resume = (await jouer('appliquer-budget', fichier, '--budget', join(d, 'budget.json'), '--date', JOUR)).lu().summary.standingOrders;
        const auResume = (nom: string) => resume.find((o: any) => JSON.stringify(o).includes(nom));
        expect(auResume('Taxe-ordre')).toMatchObject({ requested: 30000, requestedForThisOrder: !seul, status: { kind: state }, occurrence });
        if (seul) continue;
        expect(lue('noel-ordre').order.occurrence).toBeUndefined();
        expect(auResume('Noel-ordre').occurrence).toBeUndefined();
      }
    }
  });
});
