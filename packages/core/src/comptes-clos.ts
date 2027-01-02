/**
 * Ce que devient un compte clos (#12, D56) : ce qui, dans le budget, le désigne encore, et ce que les
 * comptes de l'application y laissent. Le plan (`computePlan`) dit l'un et l'autre en avertissements, l'écran
 * Comptes nomme les lignes qui le désignent, et « À ajuster » propose, pour ce qu'il en reste, le virement
 * de fermeture. Rien ne se corrige d'office et rien n'est bloqué (D20) : une seule fonction rend quelque
 * chose à écrire, `closingTransfer`, et c'est l'utilisateur qui l'enregistre (I10).
 */
import { accountBalance, accountBalanceStart, closedAccountIds, indexLedger, placementInForce, settlementBalance, tirelireBalance, tirelireComponents, tirelireValidityState, type LedgerIndex } from './balances.js';
import { longDate, maxDate } from './dates.js';
import type { Ecriture } from './ecran-operations.js';
import { normalizeLabel, uuidv7 } from './ids.js';
import { hasKnownBalance, tracksOperations } from './matching.js';
import { alive, validityState, type Account, type Cents, type Id, type ISODate, type Ledger, type Operation, type PlannedFlow, type SubOperation, type Tirelire } from './model.js';
import { formatCents } from './money.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';

// ── Ce qui le désigne encore ──────────────────────────────────────────────────────────────────

/** Un compte clos, tel qu'un avertissement le nomme. */
export interface ClosedAccountRef {
  accountId: Id;
  accountName: string;
  /** Sa date de clôture (`activeTo`). */
  closedOn: ISODate;
}

export const closedAccountRef = (a: Account): ClosedAccountRef => ({ accountId: a.id, accountName: a.name, closedOn: a.activeTo! });

/**
 * Les lignes du budget qui désignent encore l'un de ces comptes à `date` (D56) : les tirelires qui y sont
 * placées, même en partie, sauf une tirelire close ; les flux, en vigueur ou à venir, dont il est le compte
 * ou la contrepartie. Un flux dont la validité est finie n'y demande plus rien.
 */
export function budgetLinesOn(ledger: Ledger, idx: LedgerIndex, accountIds: ReadonlySet<Id>, date: ISODate): { tirelires: Tirelire[]; flows: PlannedFlow[] } {
  if (accountIds.size === 0) return { tirelires: [], flows: [] };
  return {
    tirelires: [...idx.tireliresById.values()].filter((e) => e.placement.some((p) => accountIds.has(p.accountId)) && tirelireValidityState(e, idx, date) !== 'closed'),
    flows: alive(ledger.plannedFlows).filter((f) => accountsOf(f).some((id) => accountIds.has(id)) && validityState(f, date) !== 'closed'),
  };
}

const accountsOf = (f: PlannedFlow): Id[] => (f.counterpartAccountId ? [f.accountId, f.counterpartAccountId] : [f.accountId]);

const namesOf = (refs: ClosedAccountRef[]): string => refs.map((r) => `« ${r.accountName} », compte clos le ${longDate(r.closedOn)}`).join(', et ');

/** Un avertissement par ligne du budget qui désigne un compte clos (#12, point 4), prêt pour le plan. */
export type ClosedAccountUse = { message: string; accounts: ClosedAccountRef[] } & ({ code: 'closedAccountPlacement'; tirelireId: Id } | { code: 'closedAccountFlow'; flowId: Id });

/** Chaque ligne du budget qui désigne un compte clos à `date`, sauf les flux `said`, que le plan dit déjà ailleurs. */
export function closedAccountUses(ledger: Ledger, idx: LedgerIndex, date: ISODate, said: ReadonlySet<Id>): ClosedAccountUse[] {
  const { tirelires, flows } = budgetLinesOn(ledger, idx, idx.closedAccounts, date);
  const refs = (ids: Id[]) => [...new Set(ids)].filter((id) => idx.closedAccounts.has(id)).map((id) => closedAccountRef(idx.accountsById.get(id)!));
  return [
    ...tirelires.map((e): ClosedAccountUse => {
      const accounts = refs(e.placement.map((p) => p.accountId));
      const suite = placementInForce(e, idx).length ? 'le budget suit le reste de son placement' : idx.principal ? 'sa mise de côté reste sur le compte principal' : 'le budget n’y demande plus rien';
      return { code: 'closedAccountPlacement', tirelireId: e.id, accounts, message: `« ${e.name} » est encore placée sur ${namesOf(accounts)} : ${suite}. Choisissez un autre placement.` };
    }),
    ...flows
      .filter((f) => !said.has(f.id))
      .map((f): ClosedAccountUse => {
        const accounts = refs(accountsOf(f));
        const ou = namesOf(accounts);
        const phrase =
          f.kind === 'transfer'
            ? `Le virement prévu « ${f.name} » désigne encore ${ou} : il ne peut plus passer.`
            : f.amount > 0
              ? `« ${f.name} » arrive encore sur ${ou} : le budget le compte toujours.`
              : `« ${f.name} » se paie encore sur ${ou} : le budget la compte toujours, sans plus y demander de virement.`;
        return { code: 'closedAccountFlow', flowId: f.id, accounts, message: `${phrase} Choisissez un autre compte.` };
      }),
  ];
}

// ── Ce qu'il en reste ─────────────────────────────────────────────────────────────────────────

/** Y a-t-il une tirelire, un revenu ou une charge fixe déclarés ? Un import seul ne fait naître aucun virement (U5, #589). */
export function budgetDeclared(ledger: Ledger): boolean {
  return alive(ledger.tirelires).length > 0 || alive(ledger.plannedFlows).some((f) => f.kind === 'income' || f.kind === 'fixedCharge');
}

/** Le virement de fermeture que l'application propose d'enregistrer (#12, point 9), tel qu'il s'écrira. */
export interface ClosingTransfer {
  fromAccountId: Id;
  toAccountId: Id;
  /** Le montant du virement, positif. */
  amount: Cents;
  date: ISODate;
  /** La part de chaque tirelire, dans le sens du virement ; le reste est sans tirelire. */
  parts: Array<{ tirelireId: Id; tirelireName: string; amount: Cents }>;
}

/** Ce que les comptes de l'application laissent sur un compte clos, à la date de lecture (#12, points 8 à 11). */
export interface ClosedAccountRemainder extends ClosedAccountRef {
  /**
   * `balance` : son solde n'est pas nul ; `unallocatedTransfer` : il l'est, mais des tirelires y gardent une
   * part, parce que le virement de fermeture n'est pas ventilé ; `settlement` : un compte tiers (D04).
   */
  kind: 'balance' | 'unallocatedTransfer' | 'settlement';
  /** Le solde du compte ; pour un compte tiers, ce que le compte principal lui doit (négatif : l'inverse). */
  balance: Cents;
  /** La part de chaque tirelire sur ce compte ; vide pour un compte tiers. */
  parts: Array<{ tirelireId: Id; tirelireName: string; amount: Cents }>;
  /** Ce que le geste écrira ; absent quand rien n'est à écrire. */
  transfer?: ClosingTransfer;
  message: string;
}

/**
 * Ce qu'il reste sur chaque compte clos au `today` (#12, point 8) : quand le solde, ou la part d'une
 * tirelire, n'est pas nul et atteint le seuil des virements ; pour un compte tiers, quand son solde à régler
 * passe son seuil de règlement. Rien d'un solde inconnu (#535), ni sans budget (#589).
 */
export function closedAccountRemainders(ledger: Ledger, today: ISODate): ClosedAccountRemainder[] {
  const closed = closedAccountIds(ledger, today);
  if (closed.size === 0 || !budgetDeclared(ledger)) return [];
  const idx = indexLedger(ledger);
  const threshold = ledger.settings.transferThreshold ?? 0;
  const out: ClosedAccountRemainder[] = [];
  for (const id of closed) {
    const a = idx.accountsById.get(id)!;
    const ref = closedAccountRef(a);
    const clos = `« ${a.name} », compte clos le ${longDate(a.activeTo!)}`;
    if (a.tracksSettlement) {
      const balance = settlementBalance(a, ledger, idx, today);
      if (Math.abs(balance) <= (a.settlementThreshold ?? 0)) continue;
      const sens = balance > 0 ? `le compte principal lui doit ${formatCents(balance)}` : `il doit ${formatCents(-balance)} au compte principal`;
      out.push({ ...ref, kind: 'settlement', balance, parts: [], message: `${clos}, a encore un solde à régler : ${sens}.` });
      continue;
    }
    if (!hasKnownBalance(ledger, a)) continue;
    const balance = accountBalance(a, ledger, today);
    const parts = [...idx.tireliresById.values()].flatMap((e) => {
      const amount = tirelireComponents(e, idx, today).get(id) ?? 0;
      return amount ? [{ tirelireId: e.id, tirelireName: e.name, amount }] : [];
    });
    if (![balance, ...parts.map((p) => p.amount)].some((x) => x !== 0 && Math.abs(x) >= threshold)) continue;
    if (balance === 0) {
      out.push({ ...ref, kind: 'unallocatedTransfer', balance, parts, message: `${clos}, est vide, mais des tirelires y gardent une part : ${partsText(parts)}. Le virement de fermeture est déjà enregistré, sans être ventilé : ventilez-le dans les opérations.` });
      continue;
    }
    const transfer = idx.principal ? proposedClosing(ledger, idx, a, idx.principal, balance, parts, today) : undefined;
    const propose = transfer
      ? ` Il vous est proposé d’enregistrer le virement de fermeture ${balance > 0 ? 'vers' : 'depuis'} « ${idx.principal!.name} » : ${formatCents(transfer.amount)} au ${longDate(transfer.date)}, ${transfer.parts.length ? `dont ${partsText(transfer.parts)}` : 'sans tirelire'}.`
      : '';
    out.push({ ...ref, kind: 'balance', balance, parts, ...(transfer ? { transfer } : {}), message: `${clos}, ${balance > 0 ? 'porte encore' : 'est encore à'} ${formatCents(balance)}${parts.length ? `, dont ${partsText(parts)}` : ''}.${propose}` });
  }
  return out;
}

const partsText = (parts: ReadonlyArray<{ tirelireName: string; amount: Cents }>): string => parts.map((p) => `${formatCents(p.amount)} de « ${p.tirelireName} »`).join(', ');

/**
 * Le virement de fermeture (#12, point 9), daté de la clôture ou, si c'est plus tard, du premier jour où il compte
 * pour le compte et pour toutes ces tirelires. Ce que des tirelires libèrent en fin de période se prend sur
 * leurs composantes de ce jour (D29, #482) : un virement daté d'avant déplacerait cette libération. La date avance
 * alors au premier jour d'une période suivante, le premier où l'opération vide exactement le compte.
 */
function proposedClosing(ledger: Ledger, idx: LedgerIndex, a: Account, principal: Account, balance: Cents, parts: ClosedAccountRemainder['parts'], today: ISODate): ClosingTransfer | undefined {
  const sens = balance > 0 ? 1 : -1;
  const first = [accountBalanceStart(a), ...parts.map((p) => idx.tireliresById.get(p.tirelireId)!.openingDate)].reduce(maxDate, a.activeTo!);
  const dates = [first];
  const { periodStartDay } = ledger.settings;
  for (let p = nextPeriod(budgetPeriodContaining(first, periodStartDay), periodStartDay); p.start <= today; p = nextPeriod(p, periodStartDay)) dates.push(p.start);
  if (first < today) dates.push(today);
  const transfer = {
    fromAccountId: sens > 0 ? a.id : principal.id,
    toAccountId: sens > 0 ? principal.id : a.id,
    amount: Math.abs(balance),
    parts: parts.map((p) => ({ ...p, amount: sens * p.amount })),
  };
  return dates.filter((date) => date <= today).map((date) => ({ ...transfer, date })).find((t) => empties(ledger, idx, a, t, today));
}

/** Une fois ce virement enregistré, le compte et la part de chaque tirelire y sont nuls, et aucune tirelire n'a changé de solde. */
function empties(ledger: Ledger, before: LedgerIndex, a: Account, t: ClosingTransfer, today: ISODate): boolean {
  let n = 0;
  const { operation, subOperations } = closingEntry(ledger, a, t, () => `virement-de-fermeture-${n++}`);
  const after: Ledger = { ...ledger, operations: [...ledger.operations, operation], subOperations: [...ledger.subOperations, ...subOperations] };
  if (accountBalance(a, after, today) !== 0) return false;
  const idx = indexLedger(after);
  return [...idx.tireliresById.values()].every((e) => !tirelireComponents(e, idx, today).get(a.id) && tirelireBalance(e, idx, today) === tirelireBalance(before.tireliresById.get(e.id)!, before, today));
}

/**
 * La saisie du virement : sur le compte d'où l'argent part ; mais sur le compte clos quand son relevé est
 * importé, car le solde d'un compte importé ne bouge que par ses propres opérations (`transferEffectOn`).
 */
function closingEntry(ledger: Ledger, a: Account, t: ClosingTransfer, newId: () => Id): { operation: Operation; subOperations: SubOperation[] } {
  const surLeClos = t.fromAccountId === a.id || tracksOperations(ledger, a.id);
  const accountId = surLeClos ? a.id : t.fromAccountId;
  const sign = accountId === t.fromAccountId ? -1 : 1;
  const id = newId();
  const label = `Virement de fermeture ${a.name}`;
  const operation: Operation = {
    id,
    accountId,
    origin: 'manual',
    date: t.date,
    label,
    normalizedLabel: normalizeLabel(label),
    amount: sign * t.amount,
    // Une saisie manuelle est de la vérité : elle naît verrouillée (D22).
    state: 'locked',
    transferAccountId: accountId === t.fromAccountId ? t.toAccountId : t.fromAccountId,
  };
  const [seule, ...autres] = t.parts;
  // Une seule tirelire et rien d'autre : une part, variable, comme la Saisie en écrit une.
  const divisions: Array<Omit<SubOperation, 'id' | 'operationId'>> =
    seule && !autres.length && seule.amount === t.amount
      ? [{ share: { kind: 'variable' }, tirelireId: seule.tirelireId }]
      : [...t.parts.map((p) => ({ share: { kind: 'fixed' as const, amount: sign * p.amount }, tirelireId: p.tirelireId })), { share: { kind: 'variable' as const } }];
  return { operation, subOperations: divisions.map((d) => ({ id: newId(), operationId: id, ...d })) };
}

/** Le nom du geste, le même pour toute interface (principe 13). */
export const CLOSING_GESTURE = 'Enregistrer le virement de fermeture';

/**
 * « Enregistrer le virement de fermeture » (#12, point 9) : la saisie que le point propose à la date de
 * lecture, avec sa ventilation, à écrire d'un geste. `undefined` quand rien ne s'y propose.
 */
export function closingTransfer(ledger: Ledger, accountId: Id, today: ISODate): { operation: Operation; ecriture: Ecriture } | undefined {
  const t = closedAccountRemainders(ledger, today).find((r) => r.accountId === accountId)?.transfer;
  if (!t) return undefined;
  const { operation, subOperations } = closingEntry(ledger, alive(ledger.accounts).find((a) => a.id === accountId)!, t, uuidv7);
  return { operation, ecriture: { operations: [operation], subOperations } };
}
