/**
 * Les virements entre deux comptes suivis, tels que le Bilan sur une durée (#560) et le rapport (#628) les
 * lisent : une fois chacun, qu'un côté soit enregistré ou les deux, avec leurs parts. Interne au cœur.
 */
import type { LedgerIndex } from './balances.js';
import { alive, type Account, type Cents, type Id, type ISODate, type Ledger, type Operation } from './model.js';

/** Une part d'un virement : son montant, positif dans le sens du virement, et les étiquettes que l'un ou l'autre côté lui donne. */
export interface TransferPart {
  amount: Cents;
  /** La tirelire vivante qu'elle porte ; absente, la part n'est attribuée à aucune (D21). */
  tirelireId?: Id;
  categoryIds: Id[];
}

export interface AccountTransfer {
  date: ISODate;
  from: Id;
  to: Id;
  amount: Cents;
  /** Le côté débiteur, puis le côté créditeur, ceux qui sont enregistrés : un ou deux. */
  sides: Operation[];
  /** Leur somme est `amount`. */
  parts: TransferPart[];
}

/**
 * Les virements internes, une fois chacun : le côté débiteur, à sa date ; le côté créditeur seulement quand
 * aucun côté débiteur ne lui est apparié, à la sienne. Un côté repris par une autre opération (D88) reste
 * apparié par elle.
 */
export function* accountTransfers(ledger: Ledger, idx: LedgerIndex): Generator<AccountTransfer> {
  const all = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const chain = (id: Id | undefined): Id[] => {
    const out: Id[] = [];
    for (let i = id; i && !out.includes(i); i = all.get(i)?.resumedOperationId) out.push(i);
    return out;
  };
  const both = (o: Operation) => [...chain(o.id), ...chain(o.transferOperationId)];
  const sides = [...idx.operationsById.values()].filter((o) => o.transferAccountId && o.amount !== 0);
  const debitOf = new Map<Id, Id>();
  for (const d of sides) if (d.amount < 0) for (const id of both(d)) if (!debitOf.has(id)) debitOf.set(id, d.id);
  const creditOf = new Map<Id, Operation>();
  const alone = new Set<Id>();
  for (const c of sides) {
    if (c.amount < 0) continue;
    const debit = both(c).map((id) => debitOf.get(id)).find((id) => id);
    if (!debit) alone.add(c.id);
    else if (!creditOf.has(debit)) creditOf.set(debit, c);
  }
  for (const o of sides) {
    if (o.amount < 0) {
      const credit = creditOf.get(o.id);
      yield { date: o.date, from: o.accountId, to: o.transferAccountId!, amount: -o.amount, sides: credit ? [o, credit] : [o], parts: transferParts(idx, o, credit) };
    } else if (alone.has(o.id)) yield { date: o.date, from: o.transferAccountId!, to: o.accountId, amount: o.amount, sides: [o], parts: transferParts(idx, o) };
  }
}

/**
 * Les parts du côté `side`. Quand l'autre côté est enregistré aussi, une part que `side` laisse sans tirelire
 * prend celle que l'autre côté lui donne ; là où les deux en nomment une différente, `side` l'emporte.
 */
function transferParts(idx: LedgerIndex, side: Operation, other?: Operation): TransferPart[] {
  const read = (o: Operation): TransferPart[] =>
    (idx.linesByOperation.get(o.id) ?? []).map((l) => ({
      amount: Math.sign(o.amount) * l.amount,
      ...(l.tirelireId && idx.tireliresById.has(l.tirelireId) ? { tirelireId: l.tirelireId } : {}),
      categoryIds: l.categoryId ? [l.categoryId] : [],
    }));
  const own = read(side);
  if (!other) return own;
  const others = read(other);
  const out: TransferPart[] = [];
  const join = (goTogether: (p: TransferPart, q: TransferPart) => boolean) => {
    for (const p of own)
      for (const q of others) {
        const amount = Math.min(p.amount, q.amount);
        if (amount <= 0 || !goTogether(p, q)) continue;
        const tirelireId = p.tirelireId ?? q.tirelireId;
        out.push({ amount, ...(tirelireId ? { tirelireId } : {}), categoryIds: [...new Set([...p.categoryIds, ...q.categoryIds])] });
        p.amount -= amount;
        q.amount -= amount;
      }
  };
  join((p, q) => !!p.tirelireId && p.tirelireId === q.tirelireId);
  join((p, q) => !p.tirelireId !== !q.tirelireId);
  join(() => true);
  return [...out, ...own.filter((p) => p.amount !== 0)];
}

type Role = 'principal' | 'third' | 'home';

/** Le compte principal, un compte tiers (qui suit un solde à régler), ou, sinon, un compte d'accueil. */
function role(a: Account | undefined): Role {
  if (!a || a.kind === 'principal') return 'principal';
  return a.tracksSettlement ? 'third' : 'home';
}

/** Ce qu'un virement fait de l'argent (#560, point 4) : mis de côté sur un compte d'accueil, repris d'un compte d'accueil, ou ni l'un ni l'autre. */
export function savingReader(ledger: Ledger): (t: AccountTransfer) => 'setAside' | 'takenBack' | undefined {
  const accounts = new Map(ledger.accounts.map((a) => [a.id, a]));
  return (t) => {
    const from = role(accounts.get(t.from));
    const to = role(accounts.get(t.to));
    if (from === 'third' || to === 'third' || (from === 'home') === (to === 'home')) return undefined;
    return to === 'home' ? 'setAside' : 'takenBack';
  };
}
