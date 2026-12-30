/**
 * Les virements entre comptes à confirmer (#987) : les paires de virement interne et les comptes que
 * l'application propose. Le bloc du rapport et l'accueil les lisent ici.
 */
import { readAlerts, type Alert, type TransferAccountProposalAlert, type TransferPairProposalAlert } from './alertes.js';
import type { Cents, Id, ISODate, Ledger } from './model.js';

export function transfersAwaiting(ledger: Ledger, today: ISODate) {
  const alerts = readAlerts(ledger, { today }, ['transferPairProposal', 'transferAccountProposal']);
  return {
    pairs: alerts.flatMap((a: Alert) => (a.code === 'transferPairProposal' ? [a] : [])),
    accounts: alerts.flatMap((a: Alert) => (a.code === 'transferAccountProposal' ? [a] : [])),
  };
}

/** Un côté d'un groupe : un compte, ou les comptes proposés quand aucun n'est retenu entre eux. */
export type TransferGroupSide = { accountId: Id; name: string } | { toChoose: Array<{ accountId: Id; name: string }> };

/**
 * Les virements à confirmer d'un même couple de comptes, dans un même sens (D110) : ce qui se confirme ensemble, des
 * opérations et un compte (#637). Une paire compte une fois.
 */
export interface TransferGroup {
  from: TransferGroupSide;
  to: TransferGroupSide;
  count: number;
  /** La somme des montants sans signe. */
  total: Cents;
  pairs: Array<{ debitId: Id; creditId: Id }>;
  /** Les opérations seules, dont le compte se propose. */
  accounts: Id[];
  /** Toutes les opérations du groupe, les deux d'une paire, chacune une fois. */
  operationIds: Id[];
}

/** Les groupes de ces propositions, du plus nombreux au moins nombreux, puis par ordre alphabétique. */
export function transferGroups(ledger: Ledger, pairs: readonly TransferPairProposalAlert[], accounts: readonly TransferAccountProposalAlert[]): TransferGroup[] {
  const names = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const account = (accountId: Id): TransferGroupSide => ({ accountId, name: names.get(accountId) ?? accountId });
  const groups = new Map<string, TransferGroup>();
  const add = (from: TransferGroupSide, to: TransferGroupSide, amount: Cents, ids: Id[]): TransferGroup => {
    const key = JSON.stringify([from, to].map((s) => ('accountId' in s ? s.accountId : null)));
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { from, to, count: 0, total: 0, pairs: [], accounts: [], operationIds: [] }));
    g.count++;
    g.total += Math.abs(amount);
    for (const id of ids) if (!g.operationIds.includes(id)) g.operationIds.push(id);
    for (const [mine, given] of [[g.from, from], [g.to, to]] as const)
      if ('toChoose' in mine && 'toChoose' in given) for (const x of given.toChoose) if (!mine.toChoose.some((y) => y.accountId === x.accountId)) mine.toChoose.push(x);
    return g;
  };
  for (const p of pairs) add(account(p.debit.accountId), account(p.credit.accountId), p.debit.amount, [p.debitId, p.creditId]).pairs.push({ debitId: p.debitId, creditId: p.creditId });
  for (const { operation: op, options } of accounts) {
    const settled = options.find((o) => o.retained) ?? (options.length === 1 ? options[0] : undefined);
    const other: TransferGroupSide = settled ? account(settled.accountId) : { toChoose: options.map((o) => ({ accountId: o.accountId, name: o.accountName })) };
    const own = account(op.accountId);
    add(op.amount > 0 ? other : own, op.amount > 0 ? own : other, op.amount, [op.id]).accounts.push(op.id);
  }
  const side = (s: TransferGroupSide) => ('accountId' in s ? s.name : 'un compte à choisir');
  return [...groups.values()].sort((a, b) => b.count - a.count || side(a.from).localeCompare(side(b.from), 'fr') || side(a.to).localeCompare(side(b.to), 'fr'));
}
