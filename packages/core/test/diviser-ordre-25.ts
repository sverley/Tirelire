/** Le grand livre de l'exemple de #25, pour ses tests : données inventées (D84). « Livret », ses tirelires au montant demandé par période, un ordre « TIRELIRE LIVRET », le 1er, pas de 5 €. */
import { applyPatchToLedger, checkDivision, computePlan, emptyLedger, normalizeLabel, runPipeline, type AllocationLine, type DivisionCheck, type DivisionDraft, type Id, type ISODate, type Ledger, type Operation, type Periodicity, type PlannedFlow } from '../src/index.js';

export const JOUR = '2026-06-10';
export const MOIS: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-01-01' };
export const part = (tirelireId: Id, amount: number): AllocationLine => ({ tirelireId, share: { kind: 'fixed', amount: -amount } });
export const ordre = (id: Id, amount: number, parts: AllocationLine[], plus: Partial<PlannedFlow> = {}): PlannedFlow => ({
  id, name: 'Virement Livret', kind: 'transfer', amount: -amount, accountId: 'courant', counterpartAccountId: 'livret', periodicity: MOIS, dateWindowDays: 5, amountTolerance: { pct: 20 }, labelPattern: 'TIRELIRE LIVRET', ...(parts.length ? { action: { allocation: parts } } : {}), ...plus,
});
export const LIVRET = () => ordre('livret-ordre', 30000, [part('taxe', 10000), part('vacances', 20000)]);

export function projet(tirelires: Record<Id, number> = { taxe: 10000, vacances: 20000 }, ordres: PlannedFlow[] = [LIVRET()], charges = 0): Ledger {
  const l = emptyLedger();
  l.settings = { ...l.settings, periodStartDay: 1, orderRounding: 500 };
  l.accounts = [
    { id: 'courant', name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  ];
  l.plannedFlows = [{ id: 'paie', name: 'Paie', kind: 'income', amount: 900000, accountId: 'courant', periodicity: MOIS, dateWindowDays: 5 }, ...ordres];
  if (charges) l.plannedFlows.push({ id: 'gaz', name: 'Gaz', kind: 'fixedCharge', amount: -charges, accountId: 'livret', periodicity: MOIS, dateWindowDays: 5 });
  Object.entries(tirelires).forEach(([id, amount], i) => {
    l.tirelires.push({ id, name: id[0]!.toUpperCase() + id.slice(1), placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    if (amount) l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount, periodicity: MOIS, priority: 10 + i });
  });
  return l;
}
export const op = (id: Id, date: ISODate, amount: number, label: string, plus: Partial<Operation> = {}): Operation => ({ id, accountId: 'courant', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus });
export const importer = (l: Ledger, ...ops: Operation[]): Ledger => {
  let w: Ledger = { ...l, operations: [...l.operations, ...ops] };
  runPipeline(w, '2026-01-01', '2027-12-31', (p) => (w = applyPatchToLedger(w, p)));
  return w;
};
export const lire = (l: Ledger, jour = JOUR) => {
  const plan = computePlan(l, jour);
  return { plan, t: plan.transfers.find((x) => x.accountId === 'livret')! };
};
let n = 0;
export const verifier = (l: Ledger, draft: DivisionDraft, jour = JOUR): DivisionCheck => {
  const { plan, t } = lire(l, jour);
  return checkDivision(l, plan, t, draft, () => `neuf-${++n}`);
};
/** La division enregistrée, comme `writeDivision` l'écrit. */
export function enregistrer(l: Ledger, draft: DivisionDraft, jour = JOUR): Ledger {
  const d = verifier(l, draft, jour);
  if (!d.ok) throw new Error(d.message);
  const ecrits = new Map(d.flows.map((f) => [f.id, f]));
  return { ...l, plannedFlows: [...l.plannedFlows.map((f) => (d.removed.includes(f.id) ? { ...f, deletedAt: 'x' } : (ecrits.get(f.id) ?? f))), ...d.flows.filter((f) => !l.plannedFlows.some((x) => x.id === f.id))] };
}
/** Taxe garde l'ordre du livret, Vacances va dans un ordre nouveau. */
export const VACANCES_A_PART: DivisionDraft = [{ key: 'livret-ordre', flowId: 'livret-ordre', elements: ['taxe'] }, { key: 'nouveau-1', elements: ['vacances'] }];
export const nouveauDe = (l: Ledger): PlannedFlow => l.plannedFlows.find((f) => f.id.startsWith('neuf-') && !f.deletedAt)!;
