/** Les retours de l'audit de #756 (D98) : le matelas jamais négatif, une dépense qui ne paie qu'une échéance, la correction après un doublon clos. Foyer inventé (D84). */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LedgerStore, TirelireSection, applyMatch, applyPatchToLedger, emptyLedger, euros, indexLedger, needPanelFields, readBuffers, saveNeedPanel, tirelireBalance, tirelireTimeline, withPlannedOperations,
  type Ledger, type Need, type PlannedFlow, type TirelireTarget,
} from '../src/index.js';

const P = 'acc-principal';
const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const MATELAS: Need = { id: 'mat', tirelireId: 'ch', kind: 'buffer', amount: euros(180), periodicity: M(12, '2026-01-01'), priority: 15 };

function foyer(ouverture: number, matelas = 180): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(1) });
  l.accounts.push({ id: P, name: 'Courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 'ch', name: 'Charges', placement: [], openingBalances: [{ accountId: P, amount: euros(ouverture) }], openingDate: '2026-01-01' });
  l.needs.push({ ...MATELAS, amount: euros(matelas) });
  return l;
}
function charge(l: Ledger, id: string, montant: number, mois: number, date: string, kind: PlannedFlow['kind'] = 'dueDate'): void {
  if (kind === 'dueDate') l.needs.push({ id, tirelireId: 'ch', kind: 'dueDate', name: id, amount: euros(montant), periodicity: M(mois, date), priority: 10 });
  l.plannedFlows.push({ id: `f-${id}`, name: id, kind, accountId: P, amount: euros(-montant), periodicity: M(mois, date), dateWindowDays: 5, ...(kind === 'dueDate' ? { action: { tirelireId: 'ch' } } : { bufferTirelireId: 'ch' }) });
}
/** Une dépense de la tirelire que rien ne rapproche. */
function depense(l: Ledger, date: string, montant: number): string {
  const id = `op-${date}-${montant}`;
  l.operations.push({ id, accountId: P, origin: 'imported', date, label: id, normalizedLabel: id, amount: euros(-montant), state: 'untreated' });
  l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, tirelireId: 'ch' });
  return id;
}
const retenu = (l: Ledger, today: string) => readBuffers(l, today).buffers[0]!.held;
/** Ce que les échéances devraient avoir se lit par ce que le matelas retient : assez grand, il prend tout le reste du solde prévu. */
const reserve = (l: Ledger, today: string) => tirelireBalance(l.tirelires[0]!, indexLedger(withPlannedOperations(l, today, today).ledger), today) - retenu(l, today);

describe('[niveau 4] #756 — le matelas retient entre zéro et son plafond', () => {
  it('seul besoin, deux parts de 15 € et 60 € de dépassement : 0 € retenu, 30 € absorbés, le déficit au solde', () => {
    let l = foyer(0);
    charge(l, 'ass', 40, 1, '2026-01-08', 'fixedCharge');
    l.operations.push({ id: 'o', accountId: P, origin: 'imported', date: '2026-02-08', label: 'o', normalizedLabel: 'o', amount: euros(-100), state: 'untreated' });
    l = applyPatchToLedger(l, applyMatch(l, { operationId: 'o', flowId: 'f-ass', expectedDate: '2026-02-08', expectedAmount: 0, score: 1, auto: true, reasons: [] }));
    const lu = readBuffers(l, '2026-02-08');
    expect([lu.buffers[0]!.held, lu.held, lu.buffers[0]!.absorbed.total]).toEqual([0, 0, euros(30)]);
    const idx = indexLedger(l);
    expect(tirelireBalance(l.tirelires[0]!, idx, '2026-02-08')).toBe(euros(-30));
    for (const s of tirelireTimeline(l.tirelires[0]!, idx, '2026-12-01')) for (const x of s.needs) expect(x.held).toBeGreaterThanOrEqual(0);
  });
});

describe('[niveau 4] #756 — une dépense ne paie qu’une échéance, la plus proche', () => {
  const deux = () => {
    const l = foyer(2000, 9000);
    charge(l, 'elec', 240, 2, '2026-02-05');
    charge(l, 'eau', 600, 12, '2026-02-10');
    return l;
  };
  it('600 € le 13 février paient l’eau du 10, pas l’électricité du 5, qui reste réservée ; 240 € de plus la paient', () => {
    const l = deux();
    depense(l, '2026-02-13', 600);
    // L'eau suivante, dans un an : 600 € moins les dotations de 50 € qui restent, douze en février, onze en mars.
    expect(reserve(l, '2026-02-13')).toBe(euros(240));
    expect(reserve(l, '2026-03-02')).toBe(euros(240 + 50));
    depense(l, '2026-02-14', 240);
    expect(reserve(l, '2026-02-14')).toBe(euros(240 - 2 * 120));
  });
  it('une dépense rapprochée paie la sienne, et ne laisse que l’autre à celle que rien ne rapproche', () => {
    let l = deux();
    l.operations.push({ id: 'e', accountId: P, origin: 'imported', date: '2026-02-09', label: 'e', normalizedLabel: 'e', amount: euros(-240), state: 'untreated' });
    l = applyPatchToLedger(l, applyMatch(l, { operationId: 'e', flowId: 'f-elec', expectedDate: '2026-02-05', expectedAmount: 0, score: 1, auto: true, reasons: [] }));
    depense(l, '2026-02-06', 600);
    expect(reserve(l, '2026-02-13')).toBe(0);
  });
  it('échéance mensuelle du 5 : une dépense du 20 février n’en paie qu’une, celle du 5 mars, la plus proche ; payée le 6 mars, elle lui laisse celle de février', () => {
    const l = foyer(2000, 9000);
    charge(l, 'men', 120, 1, '2026-02-05');
    depense(l, '2026-02-20', 120);
    expect(reserve(l, '2026-02-20')).toBe(euros(120));
    expect(reserve(l, '2026-03-05')).toBe(0);
    depense(l, '2026-03-06', 120);
    expect(reserve(l, '2026-02-20')).toBe(0);
    expect(reserve(l, '2026-03-05')).toBe(euros(120));
    expect(reserve(l, '2026-03-06')).toBe(0);
  });
});

describe('[niveau 4] #756 — deux matelas nés de deux instances se réparent par l’écran', async () => {
  const SQL = await initSqlJs();
  const section = async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'a' });
    s.upsert('accounts', { id: P, name: 'Courant', kind: 'principal', openingBalance: 500000, openingDate: '2025-12-31' });
    s.upsert('tirelires', { id: 'ch', name: 'Charges', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    s.upsert('needs', MATELAS);
    s.upsert('needs', { ...MATELAS, id: 'bis' });
    let i = 0;
    const cible = {
      get ledger() { return s.load(); }, asOf: '2026-03-10', newId: () => `neuf-${++i}`, mainAccountId: () => P,
      upsert: s.upsert.bind(s), remove: s.remove.bind(s),
    } as unknown as TirelireTarget;
    return { s, sec: new TirelireSection(cible), besoin: (id: string) => s.load().needs.find((n) => n.id === id)! };
  };
  it('tant que le second dure, la correction du premier est refusée ; clos par le panneau, elle vaut à partir de la période suivante, pas pour le passé', async () => {
    const { s, sec, besoin } = await section();
    expect(sec.correctNeed(besoin('mat'), { amount: euros(240) }, 'suivante')).toMatchObject({ ok: false, message: expect.stringMatching(/porte déjà un matelas/) });
    const clos = saveNeedPanel(besoin('bis'), { ...needPanelFields(besoin('bis'), '2026-03-10'), activeTo: '2026-03-31' }, { ledger: s.load(), asOf: '2026-03-10' });
    expect(clos.ok).toBe(true);
    if (!clos.ok) return;
    expect(sec.saveNeedRow(besoin('bis'), clos.row)).toEqual({ ok: true });
    // La validité qui s'allonge à nouveau, elle, est refusée.
    expect(sec.saveNeedRow(besoin('bis'), { ...clos.row, activeTo: '2026-06-30' }).ok).toBe(false);
    const panneau = saveNeedPanel(besoin('mat'), { ...needPanelFields(besoin('mat'), '2026-03-10'), amount: euros(240) }, { ledger: s.load(), asOf: '2026-03-10' });
    expect(panneau.ok).toBe(true);
    if (!panneau.ok) return;
    expect(sec.saveNeedRow(besoin('mat'), panneau.row)).toMatchObject({ ok: false, question: { from: '2026-04-01' } });
    expect(sec.saveNeedRow(besoin('mat'), panneau.row, 'aussi-le-passe')).toMatchObject({ ok: false, message: expect.stringMatching(/porte déjà un matelas/) });
    expect(sec.saveNeedRow(besoin('mat'), panneau.row, 'suivante')).toEqual({ ok: true, openedId: 'neuf-1' });
    expect([besoin('mat').activeTo, besoin('neuf-1').activeFrom, besoin('neuf-1').amount]).toEqual(['2026-03-31', '2026-04-01', euros(240)]);
  });
});
