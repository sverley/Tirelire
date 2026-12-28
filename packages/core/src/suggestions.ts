/**
 * Propositions de budget pour l'assistant (D43).
 *
 * Une page blanche ne dit pas ce qu'on attend de vous : « qu'est-ce qui ne tombe pas tous les
 * mois ? » est une bonne question, mais on n'y répond bien qu'en voyant des exemples.
 *
 * Ces propositions sont **entièrement dérivées du jeu d'exemple** (`example.ts`), qui en est la
 * seule source : rien n'est écrit en double ici. Étoffer l'exemple — ce que le lot 8 prévoit —
 * enrichit donc l'assistant du même geste, et aucune des deux listes ne peut prendre du retard sur
 * l'autre. En contrepartie, l'exemple porte une seconde responsabilité : ses libellés sont lus par
 * quelqu'un qui découvre l'application, et ses montants sont les ordres de grandeur qu'on lui
 * propose.
 *
 * Rien n'est imposé : une proposition remplit le formulaire, que l'utilisateur corrige avant
 * d'ajouter.
 */
import { accountBalance, componentsBeforeDotation, indexLedger } from './balances.js';
import { addDays, parseDate } from './dates.js';
import { exampleLedger, JOUR_DE_L_EXEMPLE } from './example.js';
import { budgetPeriodContaining } from './periods.js';
import { liveSubOperations } from './suboperations.js';
import { signedAllocation } from './ventilation-ordre.js';
import {
  alive,
  flowTirelire,
  standingOrderTarget,
  type Account,
  type AllocationLine,
  type AccountKind,
  type AmountTolerance,
  type Category,
  type CategoryNature,
  defaultOpeningAccount,
  type Cents,
  type Id,
  type ISODate,
  type Ledger,
  type Need,
  type NeedKind,
  type Periodicity,
  type PeriodUnit,
  type PlannedFlow,
  type PlannedFlowKind,
  type DatedRollover,
  type SettlementDirection,
  type Share,
  type Tirelire,
} from './model.js';

/**
 * Un flux de revenu ou de charge fixe de l'exemple, une version par proposition, avec tout ce que
 * l'exemple en dit : de quoi créer le même flux (`suggestedFlow`), dates de validité comprises
 * (D51). Deux versions d'un même flux — le salaire qui change — sont deux propositions du même nom,
 * chacune avec sa date.
 */
export interface FlowSuggestion {
  name: string;
  /** Positif : le signe appartient au genre du flux, pas à la saisie. */
  amount: Cents;
  interval: number;
  unit: PeriodUnit;
  /** Le jour du mois de la première occurrence. */
  day: number;
  /** Première occurrence, à la date que l'exemple lui donne (D40 : jamais postérieure à celle de la période en cours, sauf pour une version qui commence plus tard). */
  anchorDate: ISODate;
  /** Ce que l'étape ne montre pas, tel que l'exemple le dit : la sélection du flux (D24). */
  dateWindowDays: number;
  amountTolerance?: AmountTolerance;
  labelPattern?: string;
  variable?: boolean;
  /** Les bornes de la version, quand l'exemple la borne ; incluses (D23). */
  activeFrom?: ISODate;
  activeTo?: ISODate;
  /** Le compte du flux, par son nom, quand l'exemple ne le met pas sur le compte principal. */
  accountName?: string;
  /** La tirelire dont le matelas couvre cette charge fixe (D98), par son nom, quand l'exemple l'y rattache. */
  bufferTirelireName?: string;
}

export type IncomeSuggestion = FlowSuggestion;
export type ChargeSuggestion = FlowSuggestion;

/**
 * Un besoin de l'exemple, une version par proposition, avec tout ce que l'exemple en dit : genre,
 * nom quand il en porte un, montant, rythme et date d'échéance, mensualité et cible, priorité,
 * dates de validité (D06, D28, D50, D51). Rien ne se recalcule : ce sont les champs du besoin.
 */
export interface NeedSuggestion {
  kind: NeedKind;
  name?: string;
  /** recurring : montant par période ; dueDate : montant de l'échéance ; goal : cible. */
  amount?: Cents;
  /** recurring : le rythme ; dueDate : le rythme et la date d'échéance (son ancrage). */
  periodicity?: Periodicity;
  /** goal : la mensualité. */
  monthlyAmount?: Cents;
  /** L'ordre de financement (D06). L'assistant ne la montre pas ; elle se lit et se modifie dans Tirelires (I11). */
  priority: number;
  activeFrom?: ISODate;
  activeTo?: ISODate;
}

/**
 * Une tirelire de l'exemple, avec tout ce que l'exemple en dit : ses besoins, toutes versions
 * comprises (D28, D51), son reliquat, ce qui y est déjà mis de côté, où dort son argent (D38) et le
 * prélèvement qu'attend chacune de ses échéances (D40).
 */
export interface TirelireSuggestion {
  name: string;
  /** Le sort du reliquat en fin de période, tel que l'exemple le dit (D05) ; absent, il est gardé. */
  rollover?: DatedRollover[];
  /**
   * Ce qui y est déjà mis de côté : le solde de la tirelire de l'exemple au début de sa période en
   * cours, avant sa dotation (`exampleBalancesAtPeriodStart`).
   */
  openingBalance: Cents;
  /**
   * Ce même montant, compte par compte (D19, #899) : le compte par son nom, absent pour le compte
   * principal ; vide si rien n'est de côté. La tirelire créée le porte tel quel, si tous ces comptes sont là.
   */
  openingBalances: Array<{ accountName?: string; amount: Cents }>;
  /** Où elle dort (D38) : une part par compte, le compte par son nom, absent pour le compte principal. */
  placement: Array<{ accountName?: string; share: Share }>;
  needs: NeedSuggestion[];
  /** Les prélèvements que l'exemple attend pour ses échéances : ses flux d'échéance, et eux seuls. */
  payments: FlowSuggestion[];
  /** Les charges fixes que son matelas couvre (D98), par leur nom, une fois chacune. */
  bufferCharges?: string[];
}

/**
 * Un ordre permanent de l'exemple, déjà posé chez la banque (D60) : ce qu'il exécute, de quel compte
 * vers quel compte, avec sa fenêtre, sa tolérance et son libellé.
 */
export interface OrderSuggestion extends FlowSuggestion {
  /** Le compte où arrive l'ordre, par son nom. */
  toAccountName: string;
  /**
   * Sa ventilation, telle que l'exemple la pose (D24, D27, #395) : une part par tirelire, nommée,
   * sans catégorie ; une part fixe a un montant positif, le signe appartenant au genre du flux.
   */
  parts: OrderPartSuggestion[];
}

/** Une part de la ventilation d'un ordre de l'exemple : sa tirelire, par son nom, et sa part. */
export interface OrderPartSuggestion {
  tirelireName: string;
  share: Share;
}

/** Ce que l'exemple dit du compte principal. L'assistant le renseigne, il ne le crée pas (D40). */
export interface MainAccountSuggestion {
  name: string;
  balance: Cents;
  /** Le coussin que l'exemple lui donne : ce que le plan veut laisser en non affecté (D41, `principalCushion`). */
  cushion: Cents;
}

/** Un autre compte de l'exemple, de quoi en créer la ligne et rien de plus. */
export interface AccountSuggestion {
  name: string;
  kind: Exclude<AccountKind, 'principal'>;
  balance: Cents;
  /**
   * Le suivi d'un solde à régler avec le compte principal, tel que l'exemple le dit : c'est ce qui
   * fait d'un compte un compte tiers (D04, D45).
   */
  settlement?: { threshold: Cents; direction: SettlementDirection };
  /**
   * L'exemple le dit clos (D56) : « vidé et fermé avant la période en cours ». Sa date de clôture ne
   * se copie pas, elle suit la période en cours de celui qui ouvre l'assistant.
   */
  closed?: boolean;
}

/**
 * Une catégorie de l'exemple, avec ses liens : sa tirelire par défaut quand l'exemple lui en donne
 * une (D32), et les flux qui la portent. Elle s'identifie par sa nature et son nom (D61) ; ses liens
 * se disent par noms, comme ceux des comptes (D46), puisque ceux qui l'écrivent n'ont pas les
 * identifiants de l'exemple.
 */
export interface CategorySuggestion {
  name: string;
  nature: CategoryNature;
  /** Sa tirelire par défaut (D32), par son nom, quand l'exemple lui en donne une. Un simple raccourci de saisie, pas un lien comptable. */
  tirelireName?: string;
  /** Sa parente, par son nom, quand c'est une sous-catégorie (#899) ; de même nature qu'elle. */
  parentName?: string;
  /** Les flux de l'exemple qui la portent, par leur nom et leur genre, une fois chacun — deux versions d'un même flux n'en font qu'un —, dans l'ordre de l'exemple. */
  flows: Array<{ name: string; kind: PlannedFlowKind }>;
}

export interface BudgetSuggestions {
  mainAccount: MainAccountSuggestion;
  /** Le jour où commence la période budgétaire de l'exemple : celui de son plus gros revenu (D44, `periodStartDay`). */
  periodStartDay: number;
  accounts: AccountSuggestion[];
  incomes: IncomeSuggestion[];
  charges: ChargeSuggestion[];
  /** Les tirelires de l'exemple, dans son ordre, chacune avec tous ses besoins. */
  tirelires: TirelireSuggestion[];
  /** Les ordres permanents que l'exemple a déjà posés chez la banque (D60). */
  orders: OrderSuggestion[];
  /** Les catégories de l'exemple, dans son ordre, chacune avec ses liens. */
  categories: CategorySuggestion[];
}

/**
 * Ce que l'exemple a sur chaque compte et dans chaque tirelire au début de sa période en cours, avant
 * qu'elle soit dotée (D43, #898) : les soldes que l'assistant propose. Les soldes initiaux de l'exemple
 * sont plus anciens, son passé les a fait bouger : ceux-ci se calculent sur lui, et ne sont écrits
 * nulle part. Un compte ou une tirelire qui s'ouvre avec la période part de son solde initial.
 */
export function exampleBalancesAtPeriodStart(l: Ledger = exampleLedger()): { date: ISODate; accounts: Map<Id, Cents>; tirelires: Map<Id, Array<{ accountId: Id; amount: Cents }>> } {
  const periode = budgetPeriodContaining(JOUR_DE_L_EXEMPLE, l.settings.periodStartDay);
  const date = addDays(periode.start, -1);
  const idx = indexLedger(l);
  return {
    date,
    accounts: new Map(alive(l.accounts).map((a) => [a.id, accountBalance(a, l, date)])),
    tirelires: new Map(alive(l.tirelires).map((t) => [t.id, [...(componentsBeforeDotation(t, idx, periode) ?? [])].map(([accountId, amount]) => ({ accountId, amount }))])),
  };
}

/** Un flux de l'exemple, tel qu'il se propose : ce que l'exemple en dit, le compte par son nom quand ce n'est pas le principal. */
function flowSuggestion(f: PlannedFlow, comptes: Account[], tirelires: Tirelire[] = []): FlowSuggestion {
  const matelas = tirelires.find((t) => t.id === f.bufferTirelireId);
  const compte = comptes.find((a) => a.id === f.accountId);
  return {
    name: f.name,
    amount: Math.abs(f.amount),
    interval: f.periodicity.interval,
    unit: f.periodicity.unit,
    day: parseDate(f.periodicity.anchorDate).d,
    anchorDate: f.periodicity.anchorDate,
    dateWindowDays: f.dateWindowDays,
    ...(f.amountTolerance ? { amountTolerance: { ...f.amountTolerance } } : {}),
    ...(f.labelPattern !== undefined ? { labelPattern: f.labelPattern } : {}),
    ...(f.variable ? { variable: true } : {}),
    ...(f.activeFrom !== undefined ? { activeFrom: f.activeFrom } : {}),
    ...(f.activeTo !== undefined ? { activeTo: f.activeTo } : {}),
    ...(compte && compte.kind !== 'principal' ? { accountName: compte.name } : {}),
    ...(matelas ? { bufferTirelireName: matelas.name } : {}),
  };
}

/** Les flux d'un genre, dans l'ordre de l'exemple : toutes leurs versions, quelle que soit la date de lecture (D51). */
function flowSuggestions(l: Ledger, kind: 'income' | 'fixedCharge'): FlowSuggestion[] {
  const comptes = alive(l.accounts);
  return alive(l.plannedFlows)
    .filter((f) => f.kind === kind)
    .map((f) => flowSuggestion(f, comptes, alive(l.tirelires)));
}

/** Un besoin de l'exemple, tel qu'il se propose : ses champs, sans son identité ni sa tirelire. */
function needSuggestion(n: Need): NeedSuggestion {
  return {
    kind: n.kind,
    ...(n.name !== undefined ? { name: n.name } : {}),
    ...(n.amount !== undefined ? { amount: n.amount } : {}),
    ...(n.periodicity ? { periodicity: { ...n.periodicity } } : {}),
    ...(n.monthlyAmount !== undefined ? { monthlyAmount: n.monthlyAmount } : {}),
    priority: n.priority,
    ...(n.activeFrom !== undefined ? { activeFrom: n.activeFrom } : {}),
    ...(n.activeTo !== undefined ? { activeTo: n.activeTo } : {}),
  };
}

/** Les tirelires de l'exemple, dans son ordre, chacune avec tous ses besoins, son placement et ses prélèvements attendus. */
function tirelireSuggestions(l: Ledger, soldes: ReturnType<typeof exampleBalancesAtPeriodStart>): TirelireSuggestion[] {
  const comptes = alive(l.accounts);
  const nomDuCompte = (id: Id) => {
    const a = comptes.find((x) => x.id === id);
    return a && a.kind !== 'principal' ? { accountName: a.name } : {};
  };
  const couvertes = (t: Tirelire) => [...new Set(alive(l.plannedFlows).filter((f) => f.bufferTirelireId === t.id).map((f) => f.name))];
  const parCompte = (t: Tirelire) => (soldes.tirelires.get(t.id) ?? []).filter((c) => c.amount !== 0);
  return alive(l.tirelires).map((t) => ({
    name: t.name,
    ...(t.rollover ? { rollover: t.rollover.map((r) => ({ ...r })) } : {}),
    openingBalance: parCompte(t).reduce((s, c) => s + c.amount, 0),
    openingBalances: parCompte(t).map((c) => ({ ...nomDuCompte(c.accountId), amount: c.amount })),
    placement: t.placement.map((p) => ({ ...nomDuCompte(p.accountId), share: { ...p.share } })),
    needs: alive(l.needs).filter((n) => n.tirelireId === t.id).map(needSuggestion),
    payments: alive(l.plannedFlows)
      .filter((f) => f.kind === 'dueDate' && flowTirelire(f) === t.id)
      .map((f) => flowSuggestion(f, comptes)),
    ...(couvertes(t).length ? { bufferCharges: couvertes(t) } : {}),
  }));
}

/** Les ordres permanents de l'exemple (D57, D60) : ses virements du compte principal vers un autre compte, enregistrés comme ce que la banque exécute. */
function orderSuggestions(l: Ledger): OrderSuggestion[] {
  const comptes = alive(l.accounts);
  const principal = comptes.find((a) => a.kind === 'principal');
  return alive(l.plannedFlows)
    .filter((f) => !!principal && standingOrderTarget(f, principal.id) !== undefined)
    .flatMap((f) => {
      const vers = comptes.find((a) => a.id === f.counterpartAccountId);
      if (!vers) return [];
      const parts = signedAllocation(f.action?.allocation ?? [], 1).flatMap((a): OrderPartSuggestion[] => {
        const t = l.tirelires.find((x) => x.id === a.tirelireId);
        if (!t) return [];
        return [{ tirelireName: t.name, share: { ...a.share } }];
      });
      return [{ ...flowSuggestion(f, comptes), toAccountName: vers.name, parts }];
    });
}

/**
 * Les catégories de l'exemple, dans son ordre, chacune avec ses liens : sa tirelire par défaut, par
 * son nom, sa parente, par le sien, et les flux qui la portent, par leur nom et leur genre. Rien ne se calcule : c'est ce que
 * l'exemple dit de chacune.
 */
function categorySuggestions(l: Ledger): CategorySuggestion[] {
  const tirelires = alive(l.tirelires);
  const flux = alive(l.plannedFlows);
  const categories = alive(l.categories);
  return categories.map((c) => {
    const parente = c.parentId === undefined ? undefined : categories.find((x) => x.id === c.parentId);
    const tirelire = c.tirelireId === undefined ? undefined : tirelires.find((t) => t.id === c.tirelireId);
    const portes: CategorySuggestion['flows'] = [];
    for (const f of flux) {
      if (f.action?.categoryId === c.id && !portes.some((p) => p.name === f.name && p.kind === f.kind)) portes.push({ name: f.name, kind: f.kind });
    }
    return { name: c.name, nature: c.nature, ...(tirelire ? { tirelireName: tirelire.name } : {}), ...(parente ? { parentName: parente.name } : {}), flows: portes };
  });
}

/**
 * Le flux que crée une proposition : ce que l'exemple en dit, et rien d'autre — la catégorie, que
 * l'exemple lie au flux mais que la proposition d'un flux ne porte pas (elle se pose avec la
 * catégorie, `CategorySuggestion.flows`). `id` et les comptes sont ceux de qui
 * l'écrit : l'identité d'un flux et le compte où il se trouve dans le projet ne sont pas ceux de
 * l'exemple ; de même la tirelire que vide un prélèvement attendu, et le compte où arrive un ordre.
 * Le signe suit le genre : seul un revenu entre.
 */
export function suggestedFlow(
  p: FlowSuggestion,
  kind: PlannedFlowKind,
  ids: { id: Id; accountId: Id; tirelireId?: Id; counterpartAccountId?: Id; bufferTirelireId?: Id },
): PlannedFlow {
  return {
    id: ids.id,
    name: p.name,
    kind,
    amount: kind === 'income' ? p.amount : -p.amount,
    accountId: ids.accountId,
    ...(ids.tirelireId !== undefined ? { action: { tirelireId: ids.tirelireId } } : {}),
    ...(ids.counterpartAccountId !== undefined ? { counterpartAccountId: ids.counterpartAccountId } : {}),
    periodicity: { interval: p.interval, unit: p.unit, anchorDate: p.anchorDate },
    dateWindowDays: p.dateWindowDays,
    ...(p.amountTolerance ? { amountTolerance: { ...p.amountTolerance } } : {}),
    ...(p.labelPattern !== undefined ? { labelPattern: p.labelPattern } : {}),
    ...(p.variable ? { variable: true } : {}),
    ...(p.activeFrom !== undefined ? { activeFrom: p.activeFrom } : {}),
    ...(p.activeTo !== undefined ? { activeTo: p.activeTo } : {}),
    ...(ids.bufferTirelireId !== undefined ? { bufferTirelireId: ids.bufferTirelireId } : {}),
  };
}

/** Le besoin que crée une proposition, sur la tirelire de qui l'écrit. */
export function suggestedNeed(p: NeedSuggestion, ids: { id: Id; tirelireId: Id }): Need {
  return {
    id: ids.id,
    tirelireId: ids.tirelireId,
    kind: p.kind,
    ...(p.name !== undefined ? { name: p.name } : {}),
    ...(p.amount !== undefined ? { amount: p.amount } : {}),
    ...(p.periodicity ? { periodicity: { ...p.periodicity } } : {}),
    ...(p.monthlyAmount !== undefined ? { monthlyAmount: p.monthlyAmount } : {}),
    priority: p.priority,
    ...(p.activeFrom !== undefined ? { activeFrom: p.activeFrom } : {}),
    ...(p.activeTo !== undefined ? { activeTo: p.activeTo } : {}),
  };
}

/**
 * La tirelire que crée une proposition, avec ses besoins et ses prélèvements attendus. Les comptes
 * se retrouvent par `compte` : le compte principal pour un nom absent, sinon celui du même nom chez
 * qui l'écrit ; une part sur un compte qu'il n'a pas est laissée de côté — une tirelire sans
 * placement ne produit aucun écart (D38) —, de même qu'un prélèvement sur un compte qu'il n'a pas
 * se met sur le compte principal (D40). Ce qui est déjà de côté va compte par compte, comme dans
 * l'exemple ; s'il manque l'un de ces comptes chez qui l'écrit, le tout va, sans rien perdre, sur le compte
 * par défaut du placement gardé (#483, #899). La date d'ouverture est celle de qui l'écrit (D40).
 */
export function suggestedTirelire(
  p: TirelireSuggestion,
  ids: { id: Id; newId: () => Id; openingDate: ISODate; principalId: Id; compte: (name: string) => Id | undefined },
): { tirelire: Tirelire; needs: Need[]; flows: PlannedFlow[] } {
  const compte = (name?: string) => (name === undefined ? ids.principalId : ids.compte(name));
  const placement = p.placement.flatMap((part) => {
    const accountId = compte(part.accountName);
    return accountId === undefined ? [] : [{ accountId, share: { ...part.share } }];
  });
  const deCote = p.openingBalances.flatMap((part) => {
    const accountId = compte(part.accountName);
    return accountId === undefined ? [] : [{ accountId, amount: part.amount }];
  });
  const total = p.openingBalance === 0 ? [] : [{ accountId: defaultOpeningAccount(placement, ids.principalId), amount: p.openingBalance }];
  return {
    tirelire: {
      id: ids.id,
      name: p.name,
      placement,
      openingBalances: deCote.length === p.openingBalances.length ? deCote : total,
      openingDate: ids.openingDate,
      ...(p.rollover ? { rollover: p.rollover.map((r) => ({ ...r })) } : {}),
    },
    needs: p.needs.map((n) => suggestedNeed(n, { id: ids.newId(), tirelireId: ids.id })),
    flows: p.payments.map((f) =>
      suggestedFlow(f, 'dueDate', { id: ids.newId(), accountId: compte(f.accountName) ?? ids.principalId, tirelireId: ids.id }),
    ),
  };
}

/**
 * L'ordre que crée une proposition, ou rien s'il manque l'un de ses deux comptes chez qui l'écrit :
 * un ordre vers un compte retiré ne se propose pas. Ses parts se lient aux tirelires du même nom chez
 * qui l'écrit (`tirelire`) ; une part dont la tirelire n'y est pas est laissée de côté, les autres
 * restent, et ce qu'elles n'absorbent pas reste non affecté sur le compte d'accueil (D21, #395).
 */
export function suggestedOrder(
  p: OrderSuggestion,
  ids: { id: Id; principalId: Id; compte: (name: string) => Id | undefined; tirelire?: (name: string) => Id | undefined },
): PlannedFlow | undefined {
  const depuis = p.accountName === undefined ? ids.principalId : ids.compte(p.accountName);
  const vers = ids.compte(p.toAccountName);
  if (depuis === undefined || vers === undefined) return undefined;
  const f = suggestedFlow(p, 'transfer', { id: ids.id, accountId: depuis, counterpartAccountId: vers });
  const allocation = p.parts.flatMap((part): AllocationLine[] => {
    const tirelireId = ids.tirelire?.(part.tirelireName);
    if (tirelireId === undefined) return [];
    return [{ tirelireId, share: part.share.kind === 'fixed' ? { kind: 'fixed', amount: -Math.abs(part.share.amount) } : { ...part.share } }];
  });
  return allocation.length ? { ...f, action: { allocation } } : f;
}

/**
 * Ce que montre la ventilation d'un ordre (#395) : chacune de ses parts de tirelire présente dans
 * `ledger`, avec ce qu'elle vaut pour le montant de l'ordre, en positif. Une part fixe vaut son
 * montant ; une part en pourcentage, sa part du montant ; la part variable, ce que les autres laissent,
 * jamais moins de 0 (D27). Une part dont la tirelire n'est pas là n'est pas montrée.
 */
export function orderPartsShown(f: PlannedFlow, ledger: Ledger): Array<{ tirelireId: Id; tirelireName: string; share: Share; amount: Cents }> {
  const presentes = alive(ledger.tirelires);
  const montant = Math.abs(f.amount);
  const lignes = (f.action?.allocation ?? []).flatMap((a) => {
    const t = presentes.find((x) => x.id === a.tirelireId);
    return t ? [{ tirelireId: t.id, tirelireName: t.name, share: a.share }] : [];
  });
  const valeur = (sh: Share): Cents => (sh.kind === 'fixed' ? Math.abs(sh.amount) : sh.kind === 'percent' ? Math.round((montant * sh.pct) / 100) : 0);
  const autres = lignes.reduce((s, l) => s + valeur(l.share), 0);
  return lignes.map((l) => ({ ...l, amount: l.share.kind === 'variable' ? Math.max(0, montant - autres) : valeur(l.share) }));
}

/**
 * La catégorie que crée une proposition : son nom et sa nature, et la tirelire par défaut que
 * l'exemple lui donne si celui qui l'écrit a une tirelire de ce nom (`tirelireId` : D32, un simple
 * raccourci de saisie). Sans elle, la catégorie se garde sans tirelire par défaut. De même sa parente
 * (`parentId`) : celle du nom que dit l'exemple chez qui l'écrit, à défaut aucune (#899). Les flux qui la
 * portent se lient à part, par ceux qui les écrivent.
 */
export function suggestedCategory(p: CategorySuggestion, ids: { id: Id; tirelireId?: Id; parentId?: Id }): Category {
  return {
    id: ids.id,
    name: p.name,
    nature: p.nature,
    ...(ids.parentId !== undefined ? { parentId: ids.parentId } : {}),
    ...(ids.tirelireId !== undefined && p.nature === 'expense' ? { tirelireId: ids.tirelireId } : {}),
  };
}

/**
 * Une opération saisie de l'exemple, telle que la lit le formulaire de Saisie : ce que l'exemple en
 * dit, de quoi donner aux champs de ce formulaire les valeurs d'une même ligne (#214, D43). Ce n'est
 * pas une proposition : l'assistant n'en offre aucune, les opérations n'en sont pas (porteur,
 * 24 septembre 2026).
 */
export interface EntrySuggestion {
  label: string;
  /** Positif : le sens appartient à la nature de la saisie, pas à son montant. */
  amount: Cents;
  nature: 'expense' | 'income' | 'transfer';
  /** La catégorie de la seule part de l'opération, par son nom, quand l'exemple lui en donne une. */
  categoryName?: string;
}

/**
 * Les opérations saisies de l'exemple, dans son ordre : celles qui ont un montant — une opération à
 * zéro, comme le lissage de la taxe foncière, n'est pas une saisie qu'un formulaire accepte —, chacune
 * de la nature que Saisie lui donne : un virement vers un compte, sinon une dépense ou un revenu
 * selon le signe de son montant.
 */
export function entrySuggestions(): EntrySuggestion[] {
  const l = exampleLedger();
  const parts = liveSubOperations(l.subOperations).filter((s) => !s.parentId);
  const categories = alive(l.categories);
  return alive(l.operations)
    .filter((o) => o.origin === 'manual' && o.amount !== 0)
    .map((o) => {
      const siennes = parts.filter((s) => s.operationId === o.id);
      const categorie = siennes.length === 1 && siennes[0]!.categoryId !== undefined ? categories.find((c) => c.id === siennes[0]!.categoryId) : undefined;
      return {
        label: o.label,
        amount: Math.abs(o.amount),
        nature: o.transferAccountId ? ('transfer' as const) : o.amount < 0 ? ('expense' as const) : ('income' as const),
        ...(categorie ? { categoryName: categorie.name } : {}),
      };
    });
}

/**
 * Propositions à offrir dans l'assistant, lues dans le jeu d'exemple : tout ce qui le constitue,
 * opérations exceptées (porteur, 24 septembre 2026) — et automatismes, que l'exemple porte sans que
 * l'assistant les propose : ils ne sont pas du budget (D93, #899).
 *
 * L'exemple porte plusieurs versions d'un même flux ou d'un même besoin (D50, D51) : « Salaire » y
 * figure à 3 400 puis à 3 550 €, « Alimentation » à 900 puis à 950 €. Flux et besoins se proposent
 * avec **toutes leurs versions**, chacune avec ses dates : la ligne dit laquelle elle est. Plus rien
 * ne dépend donc de la date de lecture, que la signature garde pour ceux qui la donnent.
 */
export function budgetSuggestions(_asOf?: ISODate): BudgetSuggestions {
  const l = exampleLedger();
  const soldes = exampleBalancesAtPeriodStart(l);

  // Les comptes : tous ceux de l'exemple, le compte clos et les comptes tiers compris (porteur,
  // 24 septembre 2026). L'exemple porte toujours son compte principal.
  const main = alive(l.accounts).find((a) => a.kind === 'principal')!;
  const mainAccount: MainAccountSuggestion = {
    name: main.name,
    balance: soldes.accounts.get(main.id)!,
    cushion: l.settings.principalCushion,
  };
  const accounts: AccountSuggestion[] = alive(l.accounts)
    .filter((a): a is Account & { kind: AccountSuggestion['kind'] } => a.kind !== 'principal')
    .map((a) => ({
      name: a.name,
      kind: a.kind,
      balance: soldes.accounts.get(a.id)!,
      ...(a.tracksSettlement
        ? { settlement: { threshold: a.settlementThreshold ?? 0, direction: a.settlementDirection ?? ('both' as const) } }
        : {}),
      ...(a.activeTo !== undefined ? { closed: true } : {}),
    }));

  return {
    mainAccount,
    periodStartDay: l.settings.periodStartDay,
    accounts,
    incomes: flowSuggestions(l, 'income'),
    charges: flowSuggestions(l, 'fixedCharge'),
    tirelires: tirelireSuggestions(l, soldes),
    orders: orderSuggestions(l),
    categories: categorySuggestions(l),
  };
}
