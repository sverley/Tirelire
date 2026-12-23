/**
 * Harnais d'audit de #589 — le cœur et la ligne de commande : l'argent non affecté d'un compte d'accueil se lit de la même façon quel que soit son genre (D45, D52).
 * Les numéros sont ceux du « Fait quand ». Exemples inventés (D84).
 * L'écran : `apps/web/test/rapatrier-tout-genre-589-ecran-harnais.test.ts`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, accountBalance, computePlan, defaultMainAccount, emptyLedger, euros, principalNetOut, readToAdjust, surplusReading, type Account, type Ledger, type Operation, type PlannedFlow } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const JOINT = 'joint';
const PREMIER = '2027-01-01';
const GENRES = ['courant', 'epargne'] as const;
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

function flux(id: string, amount: number, extra: Partial<PlannedFlow> = {}): PlannedFlow {
  return { id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId: JOINT, periodicity: mensuel('2027-01-05'), dateWindowDays: 3, ...extra };
}
interface Cas { kind?: Account['kind']; solde?: number; loyer?: boolean; courses?: boolean; initial?: number; plus?: PlannedFlow[]; joint?: Partial<Account> }
function cas({ kind = 'courant', solde = 0, loyer = true, courses = true, initial = 0, plus = [], joint = {} }: Cas = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: PREMIER }, { id: JOINT, name: 'Joint', kind, openingBalance: euros(solde), openingDate: PREMIER, ...joint });
  if (courses) {
    l.tirelires.push({ id: 'Courses', name: 'Courses', placement: [{ accountId: JOINT, share: { kind: 'variable' } }], openingBalances: initial ? [{ accountId: JOINT, amount: euros(initial) }] : [], openingDate: PREMIER });
    l.needs.push({ id: 'need', tirelireId: 'Courses', kind: 'recurring', amount: euros(500), periodicity: mensuel(PREMIER), rollover: 'keep', priority: 20 } as Ledger['needs'][number]);
  }
  l.plannedFlows.push(flux('Salaire', 3000, { accountId: CC, periodicity: mensuel(PREMIER) }), ...(loyer ? [flux('Loyer', -900)] : []), ...plus);
  return l;
}
/** Une opération ; `part` : ce qu'elle donne à « Courses », dans son signe. */
function op(l: Ledger, accountId: string, date: string, montant: number, extra: Partial<Operation> = {}, part = 0): Ledger {
  const id = `op-${l.operations.length}`;
  l.operations.push({ id, accountId, origin: 'imported', date, label: 'OP', normalizedLabel: 'OP', amount: euros(montant), state: 'reconciled', ...extra });
  if (part) l.subOperations.push({ id: `${id}:p`, operationId: id, tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(part) } });
  return l;
}
/** Un virement vu du compte principal, `montant` positif vers « Joint ». */
const virer = (l: Ledger, date: string, montant: number, part = 0) => op(l, CC, date, -montant, { transferAccountId: JOINT }, -part);
const lire = (l: Ledger, date: string) => {
  const plan = computePlan(l, date);
  const t = plan.transfers.find((x) => x.accountId === JOINT);
  return t && { ...t, surplusReading: surplusReading(l, plan, t) };
};
const surplus = (l: Ledger, date: string) => (lire(l, date)?.surplus ?? 0) / 100;
const net = (l: Ledger, date: string) => principalNetOut(computePlan(l, date)) / 100;

describe('[niveau 2] #589 · tout genre de compte (points 1, 2, 7, 9, 13)', () => {
  it('1 · un compte courant et un compte d’épargne donnent la même proposition et le même total', () => {
    for (const kind of GENRES) {
      const trop = cas({ kind, solde: 700, loyer: false, courses: false });
      expect([surplus(trop, PREMIER), net(trop, PREMIER)]).toEqual([700, -700]);
      const manque = cas({ kind, solde: 450, loyer: false, initial: 500 });
      expect(lire(manque, PREMIER)).toMatchObject({ surplus: euros(-50), surplusReading: { kind: 'uncovered', status: 'todo' } });
    }
    // La même situation, tirelire, loyer et virement compris : le même virement entier, au genre près.
    const [courant, epargne] = GENRES.map((kind) => ({ ...lire(virer(cas({ kind, solde: 300 }), '2027-01-02', 1450, 500), '2027-01-03')!, accountKind: '' }));
    expect(courant).toEqual(epargne);
    expect(courant!.surplus).toBe(euros(350));
  });
  it('2 · un compte tiers n’a que son règlement', () => {
    const joint = { tracksSettlement: true };
    for (const l of [cas({ joint, solde: 700, loyer: false, courses: false }), cas({ joint, solde: 450, loyer: false, initial: 500 }), virer(cas({ joint, courses: false }), '2027-01-02', 1450), op(cas({ joint, courses: false, plus: [flux('Paie', 2000)] }), JOINT, PREMIER, 2000)])
      expect(surplus(l, '2027-01-10')).toBe(0);
    expect(net(op(cas({ joint, courses: false }), JOINT, '2027-01-05', -900, { origin: 'manual' }), '2027-01-10')).toBe(900);
  });
  it('7 · le surplus d’un revenu reçu sur le compte se signale, sans ordre dans ce sens', () => {
    const l = op(cas({ courses: false, plus: [flux('Paie', 2000, { periodicity: mensuel(PREMIER) })] }), JOINT, PREMIER, 2000, { origin: 'manual' });
    expect(lire(l, '2027-01-03')).toMatchObject({ surplus: euros(1100), permanent: 0 });
    expect(lire(l, '2027-01-03')!.proposal).toBeUndefined();
  });
  it('9 · sans budget, un import seul ne propose rien ; un revenu déclaré suffit', () => {
    for (const kind of GENRES)
      for (const solde of [700, -50]) {
        const l = cas({ kind, solde, loyer: false, courses: false });
        l.plannedFlows = [];
        op(l, JOINT, '2027-01-02', 10);
        expect(readToAdjust(l, '2027-01-03').transfers.accounts).toEqual([]);
        l.plannedFlows = [flux('Salaire', 3000, { accountId: CC })];
        expect(surplus(l, '2027-01-03')).toBe(solde + 10);
      }
  });
  it('13 · rien ne s’y lit pour une période à venir, ni sur un solde inconnu', () => {
    expect(computePlan(cas({ solde: 700, loyer: false, courses: false }), '2027-02-01', PREMIER).transfers).toEqual([]);
    const l = cas({ loyer: false, courses: false });
    delete l.accounts[1]!.openingBalance;
    delete l.accounts[1]!.openingDate;
    expect(surplus(virer(l, '2027-01-02', 700), '2027-01-10')).toBe(0);
  });
});

describe('[niveau 2] #589 · l’argent des charges du compte (points 3 à 5)', () => {
  it('3 · l’argent qui attend le loyer ne se propose pas ; ce qui le dépasse, si', () => {
    for (const kind of GENRES) {
      expect(surplus(virer(cas({ kind }), '2027-01-02', 1400, 500), '2027-01-03')).toBe(0);
      expect(surplus(virer(cas({ kind }), '2027-01-02', 1450, 500), '2027-01-03')).toBe(50);
      const l = op(cas({ kind }), JOINT, '2027-01-05', -900, { origin: 'manual' });
      expect([surplus(l, '2027-01-10'), net(l, '2027-01-10')]).toEqual([0, 1400]);
    }
  });
  const troisVirements = () => ['2027-01-02', '2027-02-02', '2027-03-02'].reduce((l, d) => virer(l, d, 900), cas({ courses: false }));
  it('4 · une charge échue et non vue compte comme payée', () => {
    for (const d of ['2027-01-10', '2027-03-10']) expect(surplus(troisVirements(), d)).toBe(0);
    expect(surplus(virer(troisVirements(), '2027-03-03', 940), '2027-03-10')).toBe(40);
  });
  it('4 · une occurrence « attendue, non reçue » ne retient rien, un revenu non vu n’ajoute rien', () => {
    // Le relevé de « Joint » va au 9 mars, sans aucun loyer.
    const l = troisVirements();
    l.operations.push(...troisVirements().operations.map((o) => ({ ...o, id: `${o.id}-j`, accountId: JOINT, amount: -o.amount, transferAccountId: CC, transferOperationId: o.id })));
    for (const o of l.operations.slice(0, 3)) o.transferOperationId = `${o.id}-j`;
    op(l, JOINT, '2027-03-09', 1);
    expect(surplus(l, '2027-03-10')).toBe(2701 - 900);
    expect(surplus(cas({ solde: 900, courses: false, plus: [flux('Aide', 300)] }), '2027-01-10')).toBe(0);
  });
  it('4 · une charge non vue ne fait pas naître de manque ; la part ventilée sur une tirelire ne se retient pas', () => {
    expect(surplus(cas({ solde: 100, courses: false }), '2027-03-10')).toBe(0);
    const l = cas({ solde: 2400, initial: 500 });
    l.plannedFlows.find((f) => f.id === 'Loyer')!.action = { allocation: [{ tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(-300) } }] };
    // 1 900 non affectés, 600 qui attendent, 600 échus et non vus.
    expect(surplus(l, '2027-01-10')).toBe(700);
  });
  const reparation = (extra: Partial<PlannedFlow> = {}) => virer(cas({ loyer: false, courses: false, plus: [flux('Réparation', -600, { periodicity: { interval: 1, unit: 'month', anchorDate: '2027-02-20' }, activeTo: '2027-02-20', ...extra })] }), '2027-01-10', 600);
  it('5 · une charge qui n’arrive qu’une fois retient son argent, tant qu’elle n’est pas masquée', () => {
    expect(surplus(reparation(), '2027-01-15')).toBe(0);
    expect(surplus(reparation(), '2027-02-25')).toBe(0);
    const reprise = { origin: 'manual', plannedFlowId: 'Réparation', plannedDate: '2027-02-20' } as const;
    expect(surplus(op(reparation(), JOINT, '2027-02-20', -600, reprise), '2027-02-25')).toBe(0);
    for (const d of ['2027-01-15', '2027-02-25']) expect(surplus(op(reparation(), JOINT, '2027-02-20', 0, reprise), d)).toBe(600);
  });
  it('5 · une charge pas encore commencée retient une occurrence, et une seule fois une fois commencée', () => {
    const l = reparation({ activeFrom: '2027-02-10' });
    delete l.plannedFlows.at(-1)!.activeTo;
    virer(l, '2027-01-11', 30);
    for (const d of ['2027-01-15', '2027-02-15']) expect(surplus(l, d)).toBe(30);
    // Le 1er mars, elle compte dans la part des charges ; l'occurrence de février, non vue, compte comme payée.
    virer(l, '2027-03-01', 600);
    expect(surplus(l, '2027-03-02')).toBe(30);
  });
});

describe('[niveau 2] #589 · un relevé en retard, et ce que le texte dit (points 6, 8, 11)', () => {
  /** « Joint », dont le relevé s'arrête au 20 janvier, sur une dépense de « Courses ». */
  const enRetard = (solde: number) => op(cas({ solde, loyer: false, initial: 500 }), JOINT, '2027-01-20', -80, {}, -80);
  const cinqFevrier = (l: Ledger) => op(l, JOINT, '2027-02-05', -10, {}, -10);
  it('6 · un virement pas encore sur le relevé du compte compte comme arrivé, ou comme parti', () => {
    const aller = virer(enRetard(500), '2027-02-02', 500, 500);
    expect(surplus(aller, '2027-02-10')).toBe(0);
    expect(accountBalance(aller.accounts[1]!, aller, '2027-02-10')).toBe(euros(420));
    expect(surplus(cinqFevrier(aller), '2027-02-10')).toBe(-500);
    const retour = virer(enRetard(1200), '2027-02-02', -700);
    expect(surplus(retour, '2027-02-01')).toBe(700);
    expect(surplus(retour, '2027-02-10')).toBe(0);
    expect(surplus(cinqFevrier(retour), '2027-02-10')).toBe(700);
  });
  it('6 · le relevé d’un autre compte d’accueil compte de même ; un virement dans ce que couvre le relevé, ou à venir, non', () => {
    const l = enRetard(500);
    l.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: euros(2000), openingDate: PREMIER });
    op(l, 'livret', '2027-02-02', -300, { transferAccountId: JOINT });
    expect(surplus(l, '2027-02-01')).toBe(0);
    expect(surplus(l, '2027-02-10')).toBe(300);
    expect(surplus(virer(enRetard(500), '2027-01-20', 300), '2027-02-10')).toBe(0);
    // Un virement dont les deux côtés sont appariés ne compte qu'une fois.
    const paire = virer(enRetard(500), '2027-02-02', 300);
    op(paire, JOINT, '2027-02-02', 300, { origin: 'manual', transferAccountId: CC, transferOperationId: paire.operations.at(-1)!.id });
    paire.operations.at(-2)!.transferOperationId = paire.operations.at(-1)!.id;
    expect(surplus(paire, '2027-02-10')).toBe(300);
  });
  it('6 · l’autre côté déjà là, même sans être apparié, ne compte pas deux fois', () => {
    const l = virer(enRetard(500), '2027-02-02', 500, 500);
    expect(surplus(op(l, JOINT, '2027-01-31', 500), '2027-02-10')).toBe(0);
  });
  it('8 · le texte suit ce que le compte héberge, et un petit montant se surveille', () => {
    const l = op(cas({ courses: false }), JOINT, '2027-01-05', -950, { origin: 'manual' });
    expect(lire(l, '2027-01-10')).toMatchObject({ surplus: euros(-50), surplusReading: { kind: 'negativeBalance', status: 'todo' } });
    l.settings.transferThreshold = euros(60);
    expect(lire(l, '2027-01-10')!.surplusReading).toEqual({ kind: 'negativeBalance', status: 'watch' });
    expect(net(l, '2027-01-10')).toBe(950);
    const trop = cas({ solde: 50, loyer: false, courses: false });
    trop.settings.transferThreshold = euros(60);
    expect(lire(trop, PREMIER)!.surplusReading).toEqual({ kind: 'toReturn', status: 'watch' });
  });
  it('11 · la ligne de commande rend les mêmes montants et la même lecture', async () => {
    const l = cas({ solde: 700, loyer: false, courses: false });
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-589-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    const lue = { surplus: euros(700), surplusReading: { kind: 'toReturn', status: 'todo' } };
    for (const [commande, ou] of [['plan', (x: any) => x.cards], ['a-ajuster', (x: any) => x.transfers.accounts]] as const) {
      let sortie = '';
      expect(await executer([commande, f, '--date', PREMIER], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: () => {} })).toBe(0);
      expect(ou(JSON.parse(sortie))).toMatchObject([lue]);
    }
  });
});
