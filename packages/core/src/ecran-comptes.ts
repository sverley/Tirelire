/**
 * La section Comptes (#362, D94) et ce que l'écran Comptes calculait lui-même (#544, D89, principe
 * 13) : la ligne d'un compte et sa correction sur place, le retrait de l'assistant, les raccourcis de
 * l'exemple (D46), le formulaire d'ajout et sa ligne d'aide (#214), le garnissage d'un projet vierge ;
 * et, pour l'écran, ce qui désigne encore un compte clos, la ligne
 * qu'écrit le panneau des champs avancés (D59) et la suppression. L'assistant, l'écran et la ligne de
 * commande les prennent ici ; seule change la destination des écritures.
 */
import { budgetSuggestions, type AccountSuggestion } from './suggestions.js';
import { aideCompte, recopieCompte } from './aides.js';
import { indexLedger } from './balances.js';
import { budgetLinesOn } from './comptes-clos.js';
import { addDays } from './dates.js';
import {
  DEFAULT_MAIN_ACCOUNT,
  MAIN_ACCOUNT_ID,
  alive,
  hasOpeningBalance,
  defaultOpeningAccount,
  openingFollowingPlacement,
  standingOrderTarget,
  validityState,
  type Account,
  type AccountKind,
  type Cents,
  type Id,
  type ISODate,
  type Ledger,
  type OpeningPart,
  type PlacementPart,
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

/**
 * Ce que l'ajout d'un compte saisit : le genre, tant qu'on n'y a pas touché, est celui de la ligne
 * d'aide ; un solde laissé vide (`undefined`) n'est pas saisi (#535), 0 est un solde saisi de 0.
 */
export interface AccountEntry {
  name: string;
  kind?: Exclude<AccountKind, 'principal'> | undefined;
  balance?: Cents | undefined;
}

/** Le refus d'un coussin négatif, ou rien : la même règle à Comptes et à Réglages (#561). */
export function cushionRefusal(c: Cents): string {
  return c < 0 ? 'La marge minimum ne peut pas être négative.' : '';
}

/** Un compte neuf : son nom, son genre, son numéro, sa banque et son solde initial, s'ils sont donnés. Sans solde, il n'a ni montant ni date (#535). */
export function newAccountRow(id: Id, s: { name: string; kind: Exclude<AccountKind, 'principal'>; accountNumber?: string | undefined; bank?: string | undefined; opening?: { balance: Cents; date: ISODate } | undefined }): Account {
  return {
    id,
    name: s.name,
    kind: s.kind,
    ...(s.bank ? { bank: s.bank } : {}),
    ...(s.accountNumber ? { accountNumber: s.accountNumber } : {}),
    ...(s.opening ? { openingBalance: s.opening.balance, openingDate: s.opening.date } : {}),
  };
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
    const r = { name: p.name === DEFAULT_MAIN_ACCOUNT.name, balance: !hasOpeningBalance(p) };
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
  /**
   * Ajoute le compte saisi ; la saisie qui recopie sa ligne d'aide fait ce que fait son raccourci. Un
   * solde laissé vide laisse le compte sans solde initial ni date ; un solde saisi, 0 compris, prend
   * le début de la période, comme celui d'une ligne d'aide (#535). Rend le refus, ou rien.
   */
  ajouter(s: AccountEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à ce compte.');
    const ligne = this.aide;
    const kind = this.typeSaisi(s.kind);
    const balance = s.balance;
    if (ligne && balance !== undefined && recopieCompte({ name, kind, balance }, ligne)) return this.appliquer(ligne.ligne), added(true);
    this.#d.upsert('accounts', newAccountRow(this.#d.newId(), { name, kind, opening: balance !== undefined ? { balance, date: this.#d.periodStart() } : undefined }));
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
  /**
   * Le solde saisi, 0 compris, ou vidé (`undefined`, #535). Une date d'ouverture déjà posée n'est
   * jamais retouchée — elle cale les soldes d'un compte déjà importé — ; un compte sans solde saisi
   * n'en a pas, et le solde saisi lui donne le début de la période. Vider retire le solde et sa date.
   */
  editAccountBalance(a: Account, c: Cents | undefined): void {
    if (c === undefined) {
      if (!hasOpeningBalance(a)) return;
      const { openingBalance: _b, openingDate: _d, ...reste } = a;
      this.#d.upsert('accounts', reste);
      return;
    }
    if (c === a.openingBalance) return;
    this.#d.upsert('accounts', { ...a, openingBalance: c, openingDate: a.openingDate ?? this.#d.periodStart() });
  }
  /** Le coussin du compte principal (D41). Rend le refus d'un coussin négatif, ou rien. */
  editCoussin(c: Cents): string {
    const refus = cushionRefusal(c);
    if (refus) return refus;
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
      // Le solde initial d'une tirelire enregistrée reste sur ses comptes, l'écart se lit au suivi (D38) ;
      // celui d'une tirelire que l'assistant crée ne reste pas sur un compte retiré, même quand son
      // placement ne le contient plus (#899).
      const creee = !(this.#d.tirelireEnregistree?.(t.id) ?? true);
      const place = t.placement.some((p) => p.accountId === a.id);
      if (!place && !(creee && t.openingBalances.some((o) => o.accountId === a.id))) continue;
      const placement = t.placement.filter((p) => p.accountId !== a.id);
      const openingBalances = creee ? soldeInitialSansCompte(t, a.id, placement, this.#d.mainAccountId()) : t.openingBalances;
      this.#d.upsert('tirelires', { ...t, placement, openingBalances });
    }
    for (const f of alive(this.#d.ledger.plannedFlows)) {
      if (standingOrderTarget(f, MAIN_ACCOUNT_ID) === a.id && !(this.#d.ordreEnregistre?.(f.id) ?? true)) this.#d.remove('plannedFlows', f.id);
    }
  }
}

/**
 * Le solde initial d'une tirelire que l'assistant crée, quand le compte `retire` s'en va et que son
 * placement devient `placement` : ce qu'elle a sur ce compte va sur le compte par défaut du placement qui
 * reste, et s'ajoute à ce qui y est ; ses autres montants ne bougent pas (#899). Rien sur ce compte : la
 * règle d'un placement qui change (#483, point 5).
 */
function soldeInitialSansCompte(t: Tirelire, retire: Id, placement: PlacementPart[], principalId: Id): OpeningPart[] {
  const parti = t.openingBalances.find((o) => o.accountId === retire);
  if (!parti) return openingFollowingPlacement(t, placement, principalId);
  const accountId = defaultOpeningAccount(placement, principalId);
  const restent = t.openingBalances.filter((o) => o !== parti);
  if (!restent.some((o) => o.accountId === accountId)) return [...restent, { accountId, amount: parti.amount }];
  return restent.map((o) => (o.accountId === accountId ? { ...o, amount: o.amount + parti.amount } : o));
}

/**
 * Ce qui retient encore un compte clos : les tirelires qui veulent y dormir et les flux qui y tombent
 * (D56), sauf une tirelire close et un flux dont la validité est finie, comme le Plan les lit (#12).
 * Clore n'efface rien ; la liste dit ce qui reste à débrancher.
 */
export function closedAccountUsers(ledger: Ledger, a: Account, asOf: ISODate): { tirelires: Tirelire[]; flows: PlannedFlow[]; names: string[] } {
  if (validityState(a, asOf) !== 'closed') return { tirelires: [], flows: [], names: [] };
  const { tirelires, flows } = budgetLinesOn(ledger, indexLedger(ledger), new Set([a.id]), asOf);
  return { tirelires, flows, names: [...new Set([...tirelires.map((e) => e.name), ...flows.map((f) => f.name)])] };
}

/**
 * Les champs du panneau d'un compte (D59) : le solde initial, que le panneau saisit seulement pour un
 * compte qui n'en a pas (`undefined` : laissé vide, #535), sa date, le suivi d'un solde à régler,
 * l'ouverture et la clôture.
 */
export interface AccountPanel {
  balance?: Cents | undefined;
  openingDate: ISODate | '';
  tracksSettlement: boolean;
  settlementThreshold: Cents;
  settlementDirection: SettlementDirection;
  activeFrom: ISODate | '';
  activeTo: ISODate | '';
}

/** Le panneau ouvert sur un compte : un compte sans solde saisi propose le début de la période (#535). */
export function accountPanelDefaults(a: Account, periodStart: ISODate): AccountPanel {
  return {
    openingDate: a.openingDate ?? periodStart,
    tracksSettlement: !!a.tracksSettlement,
    settlementThreshold: a.settlementThreshold ?? 1000,
    settlementDirection: a.settlementDirection ?? 'both',
    activeFrom: a.activeFrom ?? '',
    activeTo: a.activeTo ?? '',
  };
}

/**
 * La ligne qu'écrit le panneau d'un compte, depuis le compte tel qu'il est ; ou son refus. Le compte
 * principal ne suit pas de solde à régler. Le solde initial et sa date vont ensemble (#535) : un solde
 * déjà saisi garde son montant et prend la date du panneau ; un solde laissé vide reste non saisi, sans date.
 */
export function saveAccountPanel(current: Account, form: AccountPanel): { ok: true; row: Account } | { ok: false; message: string } {
  if (form.activeFrom && form.activeTo && form.activeFrom > form.activeTo) return { ok: false, message: 'La clôture est avant l’ouverture.' };
  const saisi = hasOpeningBalance(current) ? current.openingBalance : form.balance;
  if (saisi !== undefined && !form.openingDate) return { ok: false, message: 'Donnez la date du solde initial.' };
  const { activeFrom: _o, activeTo: _c, tracksSettlement: _t, settlementThreshold: _s, settlementDirection: _d, openingBalance: _b, openingDate: _od, ...base } = current;
  return {
    ok: true,
    row: {
      ...base,
      ...(saisi !== undefined && form.openingDate ? { openingBalance: saisi, openingDate: form.openingDate } : {}),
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
