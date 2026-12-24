/**
 * La section Tirelires (#361, règle des sections, D94), telle que l'interface la saisit : la carte
 * d'une tirelire et ses lignes de besoin, leur correction sur place, l'ajout d'un besoin à une
 * tirelire, le formulaire d'ajout d'une tirelire avec ses aides (#214), les raccourcis de l'exemple
 * (D46) et le garnissage d'un projet vierge. Ce qu'elle écrit et ce qu'elle refuse est au cœur
 * (`TirelireSection`, #544), que les commandes du cœur emploient aussi ; ici ne restent que la saisie
 * en cours, les montants saisis en texte, les erreurs affichées et la dernière échéance enregistrée.
 *
 * Ce qui change d'un endroit à l'autre se donne à la construction : la destination des écritures (le
 * brouillon de l'assistant, #210, ou le projet). Le garnissage d'office ne se fait que sur demande de
 * l'endroit (`garnir`), que l'assistant seul fait (D46). Le texte d'explication, les champs montrés et
 * le rangement des cartes sont ceux du composant (`SectionTirelires.svelte`) et de l'endroit.
 */
import {
  NEED_KIND_OF_GENRE,
  TirelireSection,
  keepsRest,
  needWithChange,
  pendingRolloverText,
  tirelireGenreOf,
  type Added,
  type BufferEntry,
  type BufferWrite,
  type AmountBy,
  type FlowRemovalQuestion,
  type Id,
  type Need,
  type NeedChange,
  type NeedQuestion,
  type NeedWrite,
  type PastAnswer,
  type RemovalAnswer,
  type RemovalQuestion,
  type TirelireGenre,
  type Tirelire,
  type TirelireQuestion,
  type TirelireRemovalQuestion,
  type TirelireSuggestion,
  type TirelireTarget,
  type TirelireWrite,
} from '@tirelire/core';
import { inputToCents } from './format';

/** Où la section lit et écrit : le brouillon de l'assistant, ou le projet. */
export type Destination = TirelireTarget;

/** Le genre de besoin d'une étape de la section : budgets par période, échéances, objectifs. */
export type GenreDeLaSection = TirelireGenre;
export const GENRE_DU_BESOIN: Record<GenreDeLaSection, Need['kind']> = NEED_KIND_OF_GENRE;

/** Le genre d'une tirelire proposée : celui de ses besoins — une échéance d'abord, puis un objectif, sinon un budget. */
export const genreDe = (p: TirelireSuggestion): GenreDeLaSection => tirelireGenreOf(p);

type SaisieCourant = { name: string; amount: string; keep?: boolean | undefined };
type SaisiePeriodique = { name: string; amount: string; amountBy?: AmountBy | undefined; annualTotal?: string | undefined; months?: string | undefined; once?: boolean | undefined; dueDate?: string | undefined; withFlow?: boolean | undefined; accountId?: string | undefined };
type SaisieEpargne = { name: string; monthly: string; target: string };

export class SectionTirelires {
  readonly #d: Destination;
  readonly #c: TirelireSection;
  constructor(destination: Destination) {
    this.#d = destination;
    this.#c = new TirelireSection(destination, (id) => (this.derniereEcheance = id));
  }

  // --- Lecture ---
  get accounts() {
    return this.#c.accounts;
  }
  get tirelires() {
    return this.#c.tirelires;
  }
  get needs() {
    return this.#c.needs;
  }
  get flows() {
    return this.#c.flows;
  }
  get categories() {
    return this.#c.categories;
  }
  get asOf() {
    return this.#d.asOf;
  }
  nomDuCompte = (id?: string) => this.#c.nomDuCompte(id);
  compteNomme = (nom: string) => this.#c.compteNomme(nom);
  compteNommeOuPrincipal = (nom?: string) => this.#c.compteNommeOuPrincipal(nom);
  parTirelire(genre: GenreDeLaSection): Array<{ t: Tirelire; besoins: Need[] }> {
    return this.#c.parTirelire(genre);
  }
  /** Le total de l'année d'une charge à montant variable (#624), lu au cœur. */
  totalDeLAnnee = (n: Need) => this.#c.annualTotalOf(n);
  prelevementsDuBesoin = (n: Need) => this.#c.prelevementsDuBesoin(n);
  /** Ce que demanderait une dépense unique saisie, lu au cœur (#592) ; rien tant qu'elle serait refusée. */
  lectureUnique = (montant: string, date: string, tirelireId?: Id) => this.#c.lectureUnique({ amount: inputToCents(montant), date, tirelireId });

  // --- Raccourcis de l'exemple (D43, D46) ---
  get propositions() {
    return this.#c.propositions;
  }
  dejaPris = (nom: string) => this.#c.dejaPris(nom);
  toutesLesTirelires = (genre: GenreDeLaSection) => this.#c.toutesLesTirelires(genre);
  restantes = (genre: GenreDeLaSection) => this.#c.restantes(genre);
  appliquer = (p: TirelireSuggestion) => this.#c.appliquer(p);
  garnir(genre: GenreDeLaSection) {
    this.#c.garnir(genre);
  }

  // --- Aides des formulaires d'ajout (#214) ---
  get aideBudget() {
    return this.#c.aideBudget;
  }
  get aideEcheance() {
    return this.#c.aideEcheance;
  }
  get aideObjectif() {
    return this.#c.aideObjectif;
  }
  get aideBesoinAjoute() {
    return this.#c.aideBesoinAjoute;
  }

  /**
   * La dernière échéance que la section ou son endroit vient d'enregistrer : l'endroit qui annonce un
   * manque tout de suite (#184) la lit, et l'efface quand l'annonce est fermée.
   */
  derniereEcheance = $state<Id | undefined>(undefined);

  // --- Saisies des formulaires d'ajout : elles se gardent d'une étape à l'autre ---
  day = $state<SaisieCourant>({ name: '', amount: '' });
  dayError = $state('');
  per = $state<SaisiePeriodique>({ name: '', amount: '' });
  perError = $state('');
  sav = $state<SaisieEpargne>({ name: '', monthly: '', target: '' });
  savError = $state('');
  /** La saisie et l'erreur du formulaire d'ajout d'un besoin, par tirelire. */
  ajoutBesoin = $state<Record<string, { name: string; amount: string; error: string }>>({});
  saisieDuBesoin = (t: Tirelire) => this.ajoutBesoin[t.id] ?? { name: '', amount: '', error: '' };

  get gardeBudget() {
    return this.#c.gardeBudget(this.day.keep);
  }
  get evEcheance() {
    const per = this.per;
    const v = this.#c.evEcheance({ dueDate: per.dueDate, withFlow: per.withFlow, accountId: per.accountId });
    return { months: per.months ?? String(v.months), dueDate: v.dueDate, withFlow: v.withFlow, accountId: v.accountId };
  }

  // --- Création : le cœur dit ce qu'elle crée et ce qu'elle refuse ---
  #fait(r: Added, erreur: (m: string) => void): r is Extract<Added, { ok: true }> {
    erreur(r.ok ? '' : r.message);
    return r.ok;
  }
  addEveryday(): boolean {
    const day = this.day;
    const r = this.#c.addEveryday({ name: day.name, amount: inputToCents(day.amount), keep: day.keep });
    if (!this.#fait(r, (m) => (this.dayError = m))) return false;
    this.day = r.shortcut ? { name: '', amount: '' } : { name: '', amount: '', keep: day.keep };
    return true;
  }
  addPeriodic(): boolean {
    const per = this.per;
    const r = this.#c.addPeriodic({ name: per.name, amount: inputToCents(per.amount), ...(per.once ? { once: true } : { amountBy: per.amountBy, annualTotal: inputToCents(per.annualTotal ?? ''), months: per.months === undefined ? undefined : Number(per.months) }), dueDate: per.dueDate, withFlow: per.withFlow, accountId: per.accountId });
    if (!this.#fait(r, (m) => (this.perError = m))) return false;
    this.per = r.shortcut ? { name: '', amount: '' } : { ...per, name: '', amount: '', annualTotal: '', dueDate: undefined, once: undefined };
    return true;
  }
  addSavings(): boolean {
    const sav = this.sav;
    const r = this.#c.addSavings({ name: sav.name, monthly: inputToCents(sav.monthly), target: inputToCents(sav.target) });
    if (!this.#fait(r, (m) => (this.savError = m))) return false;
    this.sav = { name: '', monthly: '', target: '' };
    return true;
  }
  /** Un besoin par période de plus sur la tirelire (D28, #344). */
  addNeedTo(t: Tirelire) {
    const s = this.saisieDuBesoin(t);
    const r = this.#c.addNeedTo(t, { name: s.name, amount: inputToCents(s.amount) });
    this.ajoutBesoin[t.id] = r.ok ? { name: '', amount: '', error: '' } : { ...s, error: r.message };
  }

  // --- Le matelas (D98, #757) ---
  /** Les charges sans matelas, et celui qui se propose ; rien quand toutes en ont un. */
  get matelasAPrevoir() {
    return this.#c.matelasAPrevoir();
  }
  chargesCouvertes = (n: Need) => this.#c.chargesCouvertes(n);
  prevoirMatelas(s: BufferEntry): BufferWrite {
    return this.#c.prevoirMatelas(s);
  }

  // --- Correction sur place ---
  editTirelireName(t: Tirelire, v: string) {
    this.#c.editTirelireName(t, v);
  }
  editNeedOwnName(n: Need, v: string) {
    this.#c.editNeedOwnName(n, v);
  }
  editOpeningBalance(t: Tirelire, v: string) {
    const c = inputToCents(v);
    if (c !== undefined) this.#c.editOpeningBalance(t, c);
  }
  /** Le solde initial porte sur plusieurs comptes : la carte le montre sans le laisser modifier (#483). */
  soldeSurPlusieursComptes = (t: Tirelire) => this.#c.openingOnSeveralAccounts(t);
  /** Le refus de la dernière correction d'un besoin, par besoin : la carte le dit sous sa ligne (#592). */
  refusDuBesoin = $state<Record<string, string>>({});
  /*
   * La correction d'un besoin qui a un passé attend sa réponse (#591) : elle se garde ici, par besoin,
   * sans rien écrire ; une seconde correction de la même ligne s'y ajoute. Ce que la question demande, et
   * ce qu'écrit chaque réponse, est au cœur.
   */
  attente = $state<Record<string, NeedChange>>({});
  /** Le besoin tel que sa ligne le montre : avec la correction qui attend sa réponse. */
  vu = (n: Need): Need => {
    const c = this.attente[n.id];
    return c ? needWithChange(n, c) : n;
  };
  /** La question que la ligne d'un besoin attend, ou rien. */
  questionDe = (n: Need): NeedQuestion | undefined => {
    const c = this.attente[n.id];
    return c ? this.#c.needQuestionFor(n, c) : undefined;
  };
  /** Ce besoin a-t-il un passé (#591) ? */
  aUnPasse = (n: Need) => this.#c.hasPast(n);
  repondre(n: Need, r: PastAnswer) {
    const c = this.attente[n.id];
    if (c) this.#corriger(n, c, r);
  }
  abandonner(id: Id) {
    delete this.attente[id];
    delete this.retrait[id];
    delete this.prelevement[id];
  }
  /* Le retrait d'un besoin qui a un passé attend de même sa réponse (#677) : un besoin, une seule question. */
  retrait = $state<Record<string, boolean>>({});
  /** La question de retrait que la ligne d'un besoin attend, ou rien. */
  questionDeRetrait = (n: Need): RemovalQuestion | undefined => (this.retrait[n.id] ? this.#c.removalQuestionFor(n) : undefined);
  /** Retirer ce besoin : ouvre la question s'il a un passé, et abandonne sa correction en attente ; sinon dit qu'il n'y en a pas. */
  demanderRetrait(n: Need): boolean {
    if (!this.#c.removalQuestionFor(n)) return false;
    this.abandonner(n.id);
    delete this.refusDuBesoin[n.id];
    this.retrait[n.id] = true;
    return true;
  }
  repondreAuRetrait(n: Need, r: RemovalAnswer) {
    this.abandonner(n.id);
    this.#c.removeNeed(n, r);
  }

  /* Le report qui refait un solde passé attend sa réponse (#677) : la case montre ce qu'on a demandé. */
  report = $state<Record<string, boolean>>({});
  gardeAffichee = (t: Tirelire): boolean => this.report[t.id] ?? keepsRest(t);
  /** Ce que la carte dit d'un report qui n'a pas commencé (#680, point 9), ou rien. */
  reportAVenir = (t: Tirelire): string => pendingRolloverText(t, this.asOf, this.#d.ledger.settings.periodStartDay);
  questionDuReport = (t: Tirelire): TirelireQuestion | undefined => {
    const garde = this.report[t.id];
    return garde === undefined ? undefined : this.#c.rolloverQuestionFor(t, garde);
  };
  repondreAuReport(t: Tirelire, r: PastAnswer) {
    const garde = this.report[t.id];
    delete this.report[t.id];
    if (garde !== undefined) this.#c.editRollover(t, garde, r);
  }
  /** Ce que la carte d'une tirelire attendait, pour son report ou sa suppression. */
  abandonnerReport(id: Id) {
    delete this.report[id];
    delete this.suppression[id];
  }
  #corriger(n: Need, c: NeedChange, r?: PastAnswer) {
    const fait = this.#c.correctNeed(n, c, r);
    this.refusDuBesoin[n.id] = fait.ok || fait.question ? '' : fait.message;
    // Une correction qui revient à la valeur enregistrée ne demande plus rien.
    if (fait.ok) this.abandonner(n.id);
    else if (fait.question) this.attente[n.id] = c;
  }
  #changer(n: Need, c: NeedChange) {
    delete this.retrait[n.id];
    delete this.prelevement[n.id];
    this.#corriger(n, { ...this.attente[n.id], ...c });
  }
  editNeedAmount(n: Need, v: string) {
    const c = inputToCents(v);
    if (c !== undefined) this.#changer(n, { amount: c });
  }
  editNeedTarget(n: Need, v: string) {
    const c = inputToCents(v);
    if (c !== undefined) this.#changer(n, { target: c });
  }
  editNeedDueDate(n: Need, v: string) {
    if (v && n.periodicity) this.#changer(n, { dueDate: v });
  }
  /** Ce que demande le panneau d'un besoin à « Enregistrer », et son écriture (#591). */
  questionDuPanneau = (n: Need, row: Need): NeedQuestion | undefined => this.#c.panelQuestionFor(n, row);
  enregistrerBesoin(n: Need, row: Need, r?: PastAnswer): NeedWrite {
    const fait = this.#c.saveNeedRow(n, row, r);
    if (fait.ok) this.abandonner(n.id);
    return fait;
  }
  /** Revenir à l'état enregistré abandonne la question, sans rien écrire. */
  editRollover(t: Tirelire, keep: boolean) {
    this.abandonnerReport(t.id);
    const fait = this.#c.editRollover(t, keep);
    if (!fait.ok && fait.question) this.report[t.id] = keep;
  }
  /** Ce que demande le panneau d'une tirelire à « Enregistrer », et son écriture (#677, #721). */
  questionDuPanneauTirelire = (current: Tirelire, row: Tirelire): TirelireQuestion | undefined => this.#c.rowQuestionFor(current, row);
  enregistrerTirelire(current: Tirelire, row: Tirelire, r?: PastAnswer): TirelireWrite {
    this.abandonnerReport(current.id);
    return this.#c.saveTirelireRow(current, row, r);
  }
  /* Ne plus attendre un prélèvement qui a un passé attend sa réponse (#721) : la case montre ce qu'on a demandé. */
  prelevement = $state<Record<string, boolean>>({});
  /** La question que la case du prélèvement de ce besoin attend, ou rien. */
  questionDuPrelevement = (n: Need): FlowRemovalQuestion | undefined => (this.prelevement[n.id] ? this.#c.prelevementQuestionFor(n) : undefined);
  prelevementAffiche = (n: Need): boolean => this.prelevementsDuBesoin(n).length > 0 && !this.questionDuPrelevement(n);
  editPrelevement(t: Tirelire, n: Need, attendu: boolean, r?: RemovalAnswer) {
    delete this.prelevement[n.id];
    const fait = this.#c.editPrelevement(t, n, attendu, r);
    if (fait.ok || !fait.question) return;
    this.abandonner(n.id);
    this.prelevement[n.id] = true;
  }

  // --- Retrait ---
  /* Supprimer une tirelire qui changerait le passé d'un flux attend sa réponse (#721), et abandonne celle du report. */
  suppression = $state<Record<string, boolean>>({});
  /** La question de suppression que la carte d'une tirelire attend, ou rien. */
  questionDeSuppression = (t: Tirelire): TirelireRemovalQuestion | undefined => (this.suppression[t.id] ? this.#c.tirelireRemovalQuestionFor(t) : undefined);
  /** Supprimer cette tirelire : ouvre la question si elle se pose ; sinon dit qu'il n'y en a pas. */
  demanderSuppression(t: Tirelire): boolean {
    if (!this.#c.tirelireRemovalQuestionFor(t)) return false;
    this.abandonnerReport(t.id);
    this.suppression[t.id] = true;
    return true;
  }
  removeTirelire(t: Tirelire, r?: RemovalAnswer) {
    this.abandonnerReport(t.id);
    this.#c.removeTirelire(t, r);
  }
  removeNeed(n: Need) {
    this.#c.removeNeed(n);
  }
}
