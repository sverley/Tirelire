/**
 * La section Comptes (#362, règle des sections, D94), telle que l'interface la saisit : la ligne d'un
 * compte et sa correction sur place, le retrait de l'assistant, les raccourcis de l'exemple (D46), le
 * formulaire d'ajout et ses aides (#214), le garnissage d'un projet vierge. Ce qu'elle écrit et ce
 * qu'elle refuse est au cœur (`AccountsSection`, #544), que les commandes du cœur emploient aussi ; ici
 * ne restent que la saisie en cours, les montants saisis en texte et les erreurs affichées.
 *
 * Ce qui change d'un endroit à l'autre se donne à la construction, et rien d'autre : la destination
 * des écritures (le brouillon de l'assistant, #210, ou le projet) et le coussin du compte principal.
 * Le garnissage d'office ne se fait que sur demande de l'endroit (`garnir`), que l'assistant seul fait
 * (D46). Le texte d'explication et les champs montrés sont ceux du composant (`SectionComptes.svelte`).
 */
import { AccountsSection, OTHER_ACCOUNT_KINDS, type Account, type AccountKind, type AccountsTarget, type ISODate, type SettlementDirection, type budgetSuggestions } from '@tirelire/core';
import { inputToCents } from './format';

/** Où la section lit et écrit : le brouillon de l'assistant, ou le projet. */
export type DestinationDesComptes = AccountsTarget;

/** Les genres proposés pour un autre compte que le principal. */
export const NATURES_DE_COMPTE: Array<Exclude<AccountKind, 'principal'>> = OTHER_ACCOUNT_KINDS;
/** Le sens autorisé des virements de règlement d'un compte tiers, en clair. */
export const SENS_DE_REGLEMENT: Record<SettlementDirection, string> = {
  both: 'dans les deux sens',
  toThird: 'du compte principal vers ce compte seulement',
  fromThird: 'de ce compte vers le compte principal seulement',
};

export type PropositionDeCompte = ReturnType<typeof budgetSuggestions>['accounts'][number];
export type PropositionDuPrincipal = ReturnType<typeof budgetSuggestions>['mainAccount'];

export class SectionComptes {
  readonly #d: DestinationDesComptes;
  readonly #c: AccountsSection;
  constructor(destination: DestinationDesComptes) {
    this.#d = destination;
    this.#c = new AccountsSection(destination);
  }

  // --- Lecture ---
  /** Le jour dont est daté le solde initial d'un compte ajouté ici (D40). */
  get debutDePeriode() {
    return this.#d.periodStart();
  }
  get accounts() {
    return this.#c.accounts;
  }
  get principal() {
    return this.#c.principal;
  }
  get otherAccounts() {
    return this.#c.otherAccounts;
  }
  get asOf() {
    return this.#d.asOf;
  }
  get coussin() {
    return this.#d.coussin;
  }
  /** Un compte est dit tiers s'il suit un solde à régler (D45) ; la ligne dit alors ce suivi. */
  readonly estTiers = (a: Account) => !!a.tracksSettlement;

  // --- Raccourcis de l'exemple (D43, D46) ---
  get propositions() {
    return this.#c.propositions;
  }
  get restantes() {
    return this.#c.restantes;
  }
  readonly appliquer = (p: PropositionDeCompte) => this.#c.appliquer(p);
  clotureDeLExemple = () => this.#c.clotureDeLExemple();
  appliquerPrincipal(p: PropositionDuPrincipal) {
    this.#c.appliquerPrincipal(p);
  }
  garnir() {
    this.#c.garnir();
  }

  // --- Aide du formulaire d'ajout (#214) ---
  get aide() {
    return this.#c.aide;
  }
  /**
   * Le type se choisit ; tant qu'on n'y a pas touché (`undefined`), il est celui de la ligne d'aide
   * (#214). Un solde laissé vide n'est pas saisi (#535) : le compte naît sans solde initial ni date ;
   * un solde saisi, 0 compris, prend le début de la période, comme celui d'une ligne d'aide (le cœur).
   */
  saisie = $state<{ name: string; kind?: Exclude<AccountKind, 'principal'> | undefined; balance: string }>({ name: '', balance: '' });
  saisieError = $state('');
  get typeSaisi(): Exclude<AccountKind, 'principal'> {
    return this.#c.typeSaisi(this.saisie.kind);
  }
  ajouter() {
    if (!this.saisie.name.trim()) return void (this.saisieError = 'Donnez un nom à ce compte.');
    const saisi = this.saisie.balance.trim() !== '';
    const balance = saisi ? inputToCents(this.saisie.balance) : undefined;
    if (saisi && balance === undefined) return void (this.saisieError = 'Solde invalide.');
    const r = this.#c.ajouter({ name: this.saisie.name, kind: this.saisie.kind, balance });
    if (!r.ok) return void (this.saisieError = r.message);
    this.saisie = { name: '', balance: '' };
    this.saisieError = '';
  }

  // --- Correction sur place : champ par champ, écrite à la volée ---
  /** Ce qu'un geste sur une ligne refuse, dit sous la liste jusqu'au geste suivant. */
  ligneError = $state('');
  #geste(f: () => void) {
    try {
      f();
      this.ligneError = '';
    } catch (err) {
      this.ligneError = err instanceof Error ? err.message : String(err);
    }
  }
  editAccount(a: Account, champ: 'name' | 'bank' | 'accountNumber', v: string) {
    if (v.trim() === (a[champ] ?? '')) return;
    this.#geste(() => this.#c.editAccount(a, champ, v));
  }
  editAccountKind(a: Account, v: string) {
    if (v !== a.kind) this.#geste(() => this.#c.editAccountKind(a, v as AccountKind));
  }
  /**
   * Le solde saisi, 0 compris, ou vidé (#535) : vider le champ retire le solde et sa date. Le cœur dit
   * quelle date d'ouverture il garde.
   */
  editAccountBalance(a: Account, v: string) {
    if (!v.trim()) return this.#geste(() => this.#c.editAccountBalance(a, undefined));
    const c = inputToCents(v);
    if (c === undefined || c === a.openingBalance) return;
    this.#geste(() => this.#c.editAccountBalance(a, c));
  }
  /** Le coussin du compte principal (D41) : le même réglage que Réglages, écrit où la section écrit. */
  editCoussin(v: string) {
    const c = inputToCents(v);
    if (c === undefined) return;
    this.#c.editCoussin(c);
  }

  /** Le retrait « × » de l'assistant (le cœur dit ce qu'il emporte) ; l'écran Comptes garde sa suppression, confirmée. */
  retirer(a: Account) {
    this.#c.retirer(a);
  }
}
