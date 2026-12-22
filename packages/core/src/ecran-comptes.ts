/**
 * La section Comptes (#362, D94) et ce que l'écran Comptes calculait lui-même (#544, D89, principe
 * 13) : la ligne d'un compte et sa correction sur place, le retrait de l'assistant, les raccourcis de
 * l'exemple (D46), le formulaire d'ajout et sa ligne d'aide (#214), le garnissage d'un projet vierge ;
 * et, pour l'écran, ce qui désigne encore un compte clos, le compte principal à renseigner, la ligne
 * qu'écrit le panneau des champs avancés (D59) et la suppression. L'assistant, l'écran et la ligne de
 * commande les prennent ici ; seule change la destination des écritures.
 */
import { budgetSuggestions, type AccountSuggestion } from './suggestions.js';
import { aideCompte, recopieCompte } from './aides.js';
import { addDays } from './dates.js';
import {
  DEFAULT_MAIN_ACCOUNT,
  MAIN_ACCOUNT_ID,
  alive,
  openingFollowingPlacement,
  standingOrderTarget,
  validityState,
  type Account,
  type AccountKind,
  type Cents,
  type Id,
  type ISODate,
  type Ledger,
  type PlannedFlow,
  type SettlementDirection,
  type Tirelire,
} from './model.js';
import { added, refused, type Added, type SectionTarget } from './ecran-configuration.js';

/** Où la section Comptes lit et écrit. */
export interface AccountsTarget extends SectionTarget {
  readonly asOf: ISODate;
  /** Le début de la période en cours : la date du solde que l'exemple donne à un compte, et de la clôture d'un compte clos. */
  periodStart(): ISODate;
  /** Le compte principal, sous la même identité partout (D40, D58). */
  mainAccountId(): Id;
  /** Le coussin du compte principal (D41) : un réglage du foyer, écrit là où la section écrit. */
  readonly coussin: Cents;
  setCoussin(c: Cents): void;
  /** L'ordre permanent est-il enregistré, porté par le projet (#407) ? Absent : la destination est le projet, où tout ordre l'est. */
  ordreEnregistre?(id: Id): boolean;
  /**
   * La tirelire est-elle enregistrée, portée par le projet (#483) ? Son solde initial reste sur ses
   * comptes quand un compte de son placement se retire. Absent : la destination est le projet, où
   * toute tirelire l'est.
   */
  tirelireEnregistree?(id: Id): boolean;
}

/** Les genres offerts à un autre compte que le principal. */
export const OTHER_ACCOUNT_KINDS: Array<Exclude<AccountKind, 'principal'>> = ['courant', 'epargne'];

/** Le compte principal tel qu'il naît avec la base : sa date d'ouverture dit « à renseigner » (`DEFAULT_MAIN_ACCOUNT`). */
export const mainAccountToFill = (a: Account): boolean => a.kind === 'principal' && a.openingDate === DEFAULT_MAIN_ACCOUNT.openingDate;

/** Ce que l'ajout d'un compte saisit : le genre, tant qu'on n'y a pas touché, est celui de la ligne d'aide ; un solde vide est nul. */
export interface AccountEntry {
  name: string;
  kind?: Exclude<AccountKind, 'principal'> | undefined;
  balance: Cents;
}

export class AccountsSection {
  readonly #d: AccountsTarget;
  constructor(destination: AccountsTarget) {
    this.#d = destination;
  }

  get accounts(): Account[] {
    return alive(this.#d.ledger.accounts);
  }
  get principal(): Account | undefined {
    return this.accounts.find((a) => a.kind === 'principal');
  }
  get otherAccounts(): Account[] {
    return this.accounts.filter((a) => a.kind !== 'principal');
  }
  /** Les lignes, le compte principal d'abord, chacun dans l'ordre de la destination. */
  rows(accounts: Account[] = this.accounts): Account[] {
    return [...accounts.filter((a) => a.kind === 'principal'), ...accounts.filter((a) => a.kind !== 'principal')];
  }

  // --- Raccourcis de l'exemple (D43, D46) ---
  readonly propositions = budgetSuggestions();
  /** Un compte dont le nom existe déjà n'est plus proposé (D46). */
  get restantes(): AccountSuggestion[] {
    return this.propositions.accounts.filter((x) => !this.accounts.some((a) => a.name === x.name));
  }
  /** Le compte de l'exemple, avec son solde au début de la période, son suivi d'un solde à régler, sa clôture la veille s'il est clos. */
  readonly appliquer = (p: AccountSuggestion) => {
    this.#d.upsert('accounts', {
      id: this.#d.newId(),
      name: p.name,
      kind: p.kind,
      openingBalance: p.balance,
      openingDate: this.#d.periodStart(),
      ...(p.settlement ? { tracksSettlement: true, settlementThreshold: p.settlement.threshold, settlementDirection: p.settlement.direction } : {}),
      ...(p.closed ? { activeTo: this.clotureDeLExemple() } : {}),
    } satisfies Account);
  };
  /** La clôture d'un compte clos de l'exemple : la veille du premier jour de la période en cours (D56). */
  clotureDeLExemple = () => addDays(this.#d.periodStart(), -1);
  /** Ce qu'il reste à renseigner du compte principal : son nom, son solde, s'ils sont encore ceux de sa naissance. */
  get principalAFaire(): { name: boolean; balance: boolean } | undefined {
    const p = this.principal;
    if (!p) return undefined;
    const r = { name: p.name === DEFAULT_MAIN_ACCOUNT.name, balance: p.openingDate === DEFAULT_MAIN_ACCOUNT.openingDate };
    return r.name || r.balance ? r : undefined;
  }
  /** Le compte principal renseigné de l'exemple, là où il reste à l'être : un nom ou un solde déjà posés restent (D43). Rend vrai s'il écrit. */
  appliquerPrincipal(p: ReturnType<typeof budgetSuggestions>['mainAccount']): boolean {
    const principal = this.principal;
    const aFaire = this.principalAFaire;
    if (!principal || !aFaire) return false;
    this.#d.upsert('accounts', {
      ...principal,
      ...(aFaire.name ? { name: p.name } : {}),
      ...(aFaire.balance ? { openingBalance: p.balance, openingDate: this.#d.periodStart() } : {}),
    });
    return true;
  }
  /** Le garnissage d'office : l'endroit décide s'il le fait (D46). */
  garnir() {
    this.appliquerPrincipal(this.propositions.mainAccount);
    this.restantes.forEach(this.appliquer);
  }

  // --- Ajout (#214) ---
  get aide() {
    return aideCompte(this.restantes, this.propositions.accounts);
  }
  typeSaisi(kind: Exclude<AccountKind, 'principal'> | undefined): Exclude<AccountKind, 'principal'> {
    return kind ?? this.aide?.kind ?? 'courant';
  }
  /** Ajoute le compte saisi ; la saisie qui recopie sa ligne d'aide fait ce que fait son raccourci. Rend le refus, ou rien. */
  ajouter(s: AccountEntry, aujourdhui: ISODate): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à ce compte.');
    const ligne = this.aide;
    const kind = this.typeSaisi(s.kind);
    if (ligne && recopieCompte({ name, kind, balance: s.balance }, ligne)) return this.appliquer(ligne.ligne), added(true);
    this.#d.upsert('accounts', { id: this.#d.newId(), name, kind, openingBalance: s.balance, openingDate: aujourdhui } satisfies Account);
    return added(false);
  }

  // --- Correction sur place ---
  editAccount(a: Account, champ: 'name' | 'bank' | 'accountNumber', v: string): void {
    const valeur = v.trim();
    if (valeur === (a[champ] ?? '')) return;
    this.#d.upsert('accounts', { ...a, [champ]: valeur || undefined });
  }
  editAccountKind(a: Account, kind: AccountKind): void {
    if (kind !== a.kind) this.#d.upsert('accounts', { ...a, kind });
  }
  /** Le solde saisi est celui du début de la période ; la date d'ouverture ne change pas, sauf celle du compte principal à renseigner. */
  editAccountBalance(a: Account, c: Cents): void {
    if (c === a.openingBalance) return;
    const openingDate = a.id === MAIN_ACCOUNT_ID && a.openingDate === DEFAULT_MAIN_ACCOUNT.openingDate ? this.#d.periodStart() : a.openingDate;
    this.#d.upsert('accounts', { ...a, openingBalance: c, openingDate });
  }
  /** Le coussin du compte principal (D41). Rend le refus d'un coussin négatif, ou rien. */
  editCoussin(c: Cents): string {
    if (c < 0) return 'Le coussin ne peut pas être négatif.';
    if (c !== this.#d.coussin) this.#d.setCoussin(c);
    return '';
  }

  /**
   * Le retrait « × » de l'assistant : le compte, la part du placement d'une tirelire qui y dort (son
   * solde initial suit, pour une tirelire que l'assistant crée, #483), et
   * l'ordre proposé qui y va, que le projet ne porte pas encore (#395, #407). Le compte principal ne
   * se retire jamais (D40). L'écran Comptes garde sa suppression (`accountRemoval`).
   */
  retirer(a: Account): void {
    if (a.kind === 'principal') return;
    this.#d.remove('accounts', a.id);
    for (const t of alive(this.#d.ledger.tirelires)) {
      if (t.placement.some((p) => p.accountId === a.id)) {
        const placement = t.placement.filter((p) => p.accountId !== a.id);
        // Le solde initial d'une tirelire enregistrée reste sur ses comptes, l'écart se lit au suivi
        // (D38) ; celui d'une tirelire que l'assistant crée suit le placement qui reste (#483, point 5).
        const openingBalances = (this.#d.tirelireEnregistree?.(t.id) ?? true) ? t.openingBalances : openingFollowingPlacement(t, placement, this.#d.mainAccountId());
        this.#d.upsert('tirelires', { ...t, placement, openingBalances });
      }
    }
    for (const f of alive(this.#d.ledger.plannedFlows)) {
      if (standingOrderTarget(f, MAIN_ACCOUNT_ID) === a.id && !(this.#d.ordreEnregistre?.(f.id) ?? true)) this.#d.remove('plannedFlows', f.id);
    }
  }
}

/**
 * Ce qui retient encore un compte clos : les tirelires qui veulent y dormir et les flux qui y tombent
 * (D56). Clore n'efface rien ; la liste dit ce qui reste à débrancher.
 */
export function closedAccountUsers(ledger: Ledger, a: Account, asOf: ISODate): { tirelires: Tirelire[]; flows: PlannedFlow[]; names: string[] } {
  if (validityState(a, asOf) !== 'closed') return { tirelires: [], flows: [], names: [] };
  const tirelires = alive(ledger.tirelires).filter((e) => e.placement.some((p) => p.accountId === a.id));
  const flows = alive(ledger.plannedFlows).filter((f) => f.accountId === a.id || f.counterpartAccountId === a.id);
  return { tirelires, flows, names: [...new Set([...tirelires.map((e) => e.name), ...flows.map((f) => f.name)])] };
}

/** Les champs du panneau d'un compte (D59) : date du solde, suivi d'un solde à régler, ouverture et clôture. */
export interface AccountPanel {
  openingDate: ISODate;
  tracksSettlement: boolean;
  settlementThreshold: Cents;
  settlementDirection: SettlementDirection;
  activeFrom: ISODate | '';
  activeTo: ISODate | '';
}

/** Le panneau ouvert sur un compte : le compte principal à renseigner propose le début de la période. */
export function accountPanelDefaults(a: Account, periodStart: ISODate): AccountPanel {
  return {
    openingDate: mainAccountToFill(a) ? periodStart : a.openingDate,
    tracksSettlement: !!a.tracksSettlement,
    settlementThreshold: a.settlementThreshold ?? 1000,
    settlementDirection: a.settlementDirection ?? 'both',
    activeFrom: a.activeFrom ?? '',
    activeTo: a.activeTo ?? '',
  };
}

/** La ligne qu'écrit le panneau d'un compte, depuis le compte tel qu'il est ; ou son refus. Le compte principal ne suit pas de solde à régler. */
export function saveAccountPanel(current: Account, form: AccountPanel): { ok: true; row: Account } | { ok: false; message: string } {
  if (form.activeFrom && form.activeTo && form.activeFrom > form.activeTo) return { ok: false, message: 'La clôture est avant l’ouverture.' };
  const { activeFrom: _o, activeTo: _c, tracksSettlement: _t, settlementThreshold: _s, settlementDirection: _d, ...base } = current;
  return {
    ok: true,
    row: {
      ...base,
      openingDate: form.openingDate,
      ...(form.activeFrom ? { activeFrom: form.activeFrom } : {}),
      ...(form.activeTo ? { activeTo: form.activeTo } : {}),
      ...(form.tracksSettlement && current.kind !== 'principal'
        ? { tracksSettlement: true, settlementThreshold: form.settlementThreshold, settlementDirection: form.settlementDirection }
        : {}),
    },
  };
}

/** Ce qui empêche de supprimer un compte à l'écran Comptes : le compte principal ne se supprime pas (D40). Rend le refus, ou rien. */
export function accountRemoval(a: Account): string {
  return a.kind === 'principal' ? 'Le compte principal ne se supprime pas : il existe dans toute base (D40).' : '';
}
