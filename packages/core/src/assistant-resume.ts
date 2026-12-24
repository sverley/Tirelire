/**
 * Ce que l'assistant calcule autour de ses étapes et de son résumé, au cœur (#546, principe 13, D89) :
 * ce qu'il sème d'office sur un projet vierge, les ordres de l'exemple qui restent, le jour du plus
 * gros revenu, la ligne qu'écrit « Où dort chaque tirelire ? », les ordres montrés et à poser, ce que
 * le résumé dit du plan, la préparation de la validation (élagage des parts, recalage des clôtures),
 * et la différence qu'il dit, en valeurs — les phrases restent à l'interface, qui les compose.
 *
 * L'assistant de l'application les appelle un à un ; la ligne de commande prend le résumé entier
 * (`resumeDeLAssistant`), et pose les raccourcis de l'exemple qu'on lui demande (`poserRaccourcis`).
 */
import {
  carteDeLOrdre,
  ecrireDansLeBrouillon,
  montrerLeBrouillon,
  operationsReclassees,
  ordreEnregistre,
  tirelireEnregistree,
  partsDeLOrdre,
  preparerValidation,
  projetUneFoisValide,
  reglerDansLeBrouillon,
  retirerDuBrouillon,
  type Brouillon,
  type CarteDOrdre,
  type SectionAssistant,
} from './assistant-brouillon.js';
import { CLES_TABLES_BUDGET, COLONNE_PLACE, designationsDesRetraits, ligneBudgetDuModele, type CleTableBudget, type ConflitBudget, type Designation, type DifferenceBudget, type LigneModele, type PlaceRelative } from './budget-json.js';
import type { AutomationDiff } from './automations.js';
import { conflictDifferences, type ConflictDifferences } from './echange.js';
import { AccountsSection, type AccountsTarget } from './ecran-comptes.js';
import { IncomeChargesSection, type FlowsTarget, type IncomeChargeKind } from './ecran-flux.js';
import { TirelireSection, type TirelireGenre, type TirelireTarget } from './ecran-tirelires.js';
import { CategorySection } from './ecran-categories.js';
import { openAccounts } from './ecran-configuration.js';
import type { PlanWarningAlert } from './alertes.js';
import { BALANCE_WARNING_CODES } from './ecran-bilan.js';
import { orderedPlanWarnings, orderToPlace } from './ecran-plan.js';
import { aideCategorie, type FluxPropose } from './aides.js';
import { addDays, parseDate } from './dates.js';
import { MAIN_ACCOUNT_ID, activeAt, alive, flowTirelireIds, standingOrderTarget, type Id, type ISODate, type Ledger, type OperationState, type PlannedFlow, type Share, type SubOperation, type Tirelire } from './model.js';
import { budgetPeriodContaining, type Period } from './periods.js';
import { computePlan, type Plan, type PlanTransfer, type PlanWarning } from './plan.js';
import type { SqlValue } from './store.js';
import { realignReserve } from './revenu-reparti.js';
import { TABLES, type LedgerKey } from './schema.js';
import { dueDateShortfalls, shortfallsForPeriod, type DueDateShortfall } from './shortfall.js';
import { budgetSuggestions, suggestedOrder, type AccountSuggestion, type CategorySuggestion, type OrderSuggestion, type TirelireSuggestion } from './suggestions.js';

// ── Les étapes ────────────────────────────────────────────────────────────────────────────────

/** Le début de la période en cours, pour le jour de début donné : la date d'ouverture de ce que l'assistant crée. */
export function debutDeLaPeriode(asOf: ISODate, jourDeDebut: number): ISODate {
  return budgetPeriodContaining(asOf, jourDeDebut).start;
}

/** Le compte principal de ce que l'assistant montre, sous la même identité partout (D40, D58). */
export function comptePrincipalMontre(montre: Ledger): Id {
  return alive(montre.accounts).find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID;
}

/** Le jour du plus gros revenu que l'assistant montre : ce qu'il propose comme début de période (D44). */
export function jourDuPlusGrosRevenu(montre: Ledger): number | undefined {
  const principal = alive(montre.plannedFlows)
    .filter((f) => f.kind === 'income')
    .sort((a, b) => b.amount - a.amount)[0];
  return principal ? parseDate(principal.periodicity.anchorDate).d : undefined;
}

/** Les comptes que « Où dort chaque tirelire ? » offre pour cette tirelire : les comptes ouverts, et celui où elle dort déjà. */
export function comptesOuDort(montre: Ledger, e: Tirelire, asOf: ISODate) {
  return openAccounts(alive(montre.accounts), asOf, e.placement[0]?.accountId);
}

/**
 * Les tirelires dont le résumé demande où elles dorment : celles que l'assistant montre, quand plus
 * d'un compte est ouvert ; l'assistant ouvert sur la section Comptes ou Catégories ne le demande pas
 * (#363, point 4 ; #365, point 7). Vide : la question ne se pose pas.
 */
export function placementsDemandes(montre: Ledger, asOf: ISODate, section?: SectionAssistant): Tirelire[] {
  if (section && section !== 'tirelires') return [];
  const tirelires = alive(montre.tirelires);
  return openAccounts(alive(montre.accounts), asOf).length > 1 ? tirelires : [];
}

/** Les ordres permanents que l'assistant montre (D57, D60) : les flux qui virent du compte principal vers un autre compte. */
export function ordresMontres(montre: Ledger, principalId: Id = comptePrincipalMontre(montre)): PlannedFlow[] {
  return alive(montre.plannedFlows).filter((f) => standingOrderTarget(f, principalId) !== undefined);
}

/** Ce que le budget que l'assistant montre demande comme ordre permanent vers ce compte (D60). */
export function demandeVersLeCompte(plan: Plan, accountId?: string): number {
  return plan.transfers.find((t) => t.accountId === accountId)?.permanent ?? 0;
}

/** Un ordre à poser chez la banque, tel que le résumé le montre. */
export interface OrdreAPoserDuResume {
  t: PlanTransfer;
  proposal: NonNullable<PlanTransfer['proposal']>;
  ordre: PlannedFlow;
}

/**
 * Les ordres à poser chez la banque (#13, points 1 à 4) : pour chaque compte d'accueil vers lequel le
 * budget que l'assistant montre demande un ordre, et vers lequel aucun ordre n'est montré, l'ordre
 * que l'écran Plan proposera une fois l'assistant validé (`orderToPlace`). Rien ne s'enregistre ici
 * (D43, D60, I10) : l'ordre s'enregistre sur l'écran Plan, une fois posé chez la banque (#394, #545).
 */
export function ordresAPoserDuResume(plan: Plan, ordres: PlannedFlow[], principalId: Id): OrdreAPoserDuResume[] {
  return plan.transfers.flatMap((t) => {
    if (t.permanent <= 0 || !t.proposal || t.bankOrder || ordres.some((f) => standingOrderTarget(f, principalId) === t.accountId)) return [];
    const ordre = orderToPlace(plan, t, principalId);
    return ordre ? [{ t, proposal: t.proposal, ordre }] : [];
  });
}

/** Un ordre de l'exemple ne se propose que si ses deux comptes sont montrés, et qu'aucun flux ne porte déjà son nom (D46). */
export function ordresDeLExempleRestants(montre: Ledger, principalId: Id = comptePrincipalMontre(montre)): OrderSuggestion[] {
  const flows = alive(montre.plannedFlows);
  const tirelires = alive(montre.tirelires);
  const accounts = alive(montre.accounts);
  const dejaPris = (nom: string) => flows.some((f) => f.name === nom) || tirelires.some((t) => t.name === nom);
  const compte = (nom: string) => accounts.find((a) => a.name === nom)?.id;
  return budgetSuggestions().orders.filter((o) => !dejaPris(o.name) && suggestedOrder(o, { id: '', principalId, compte }) !== undefined);
}

/**
 * L'ordre de l'exemple, déjà posé chez la banque, que l'assistant écrit dans son brouillon : il
 * s'enregistre à la validation, comme ce que la banque exécute (D60). Ses parts se lient aux
 * tirelires du même nom (#395). Rien, s'il manque l'un de ses comptes.
 */
export function ordreDeLExemple(montre: Ledger, p: OrderSuggestion, id: Id, principalId: Id = comptePrincipalMontre(montre)): PlannedFlow | undefined {
  const compte = (nom: string) => alive(montre.accounts).find((a) => a.name === nom)?.id;
  const tirelire = (nom: string) => alive(montre.tirelires).find((t) => t.name === nom)?.id;
  return suggestedOrder(p, { id, principalId, compte, tirelire });
}

// ── Le garnissage d'office (D43, D46) ─────────────────────────────────────────────────────────

/** Les étapes que l'assistant garnit d'office, dans l'ordre de l'assistant complet. */
export type EtapeSemee = 'accounts' | 'income' | 'fixed' | 'everyday' | 'periodic' | 'savings' | 'categories' | 'summary';

export const ETAPES_SEMEES: readonly EtapeSemee[] = ['accounts', 'income', 'fixed', 'everyday', 'periodic', 'savings', 'categories', 'summary'];

/** Les étapes de chaque section (#363), dans leur ordre, résumé compris. */
export const ETAPES_SEMEES_DES_SECTIONS: Record<SectionAssistant, readonly EtapeSemee[]> = {
  comptes: ['accounts', 'summary'],
  revenus: ['income', 'fixed', 'summary'],
  tirelires: ['everyday', 'periodic', 'savings', 'summary'],
  categories: ['categories', 'summary'],
};

/** Les sections que l'assistant garnit : celles de l'écran, ou celles du cœur. */
export interface SectionsAGarnir {
  comptes: { garnir(): void };
  flux: { garnir(genre: IncomeChargeKind): void };
  tirelires: { garnir(genre: TirelireGenre): void };
  categories: { garnir(): void };
}

/** Où s'écrit l'ordre de l'exemple semé au résumé : le brouillon, vu tel que l'assistant le montre. */
export interface DestinationDesOrdres {
  readonly ledger: Ledger;
  upsert<K extends LedgerKey>(key: K, row: Ledger[K][number]): void;
  newId(): Id;
  mainAccountId(): Id;
}

/** Le brouillon se garnit-il d'office ? Seulement sur un projet vierge à l'ouverture (D43), et jamais un budget JSON importé (D46). */
export function brouillonSeSeme(b: Brouillon): boolean {
  return b.projetVierge && !b.budgetImporte;
}

/**
 * Ce que l'assistant sème d'office à une étape, sur un projet vierge (D43, D46) : tous les raccourcis
 * de l'étape — le compte principal renseigné et les comptes, les revenus, les charges fixes, les
 * tirelires du genre, les catégories, qui viennent après les flux et les tirelires vers lesquels elles
 * se lient (D32) —, et, au résumé de l'assistant complet, les ordres de l'exemple qui restent ; ouvert
 * sur une section, il ne touche à aucun ordre permanent (#363, point 4). Une seule fois par étape :
 * l'interface s'en souvient (D58).
 */
export function semerEtape(b: Brouillon, etape: EtapeSemee, s: SectionsAGarnir, ordres: DestinationDesOrdres): void {
  if (!brouillonSeSeme(b)) return;
  if (etape === 'accounts') s.comptes.garnir();
  if (etape === 'income') s.flux.garnir('income');
  if (etape === 'fixed') s.flux.garnir('fixedCharge');
  if (etape === 'everyday' || etape === 'periodic' || etape === 'savings') s.tirelires.garnir(etape);
  if (etape === 'categories') s.categories.garnir();
  if (etape === 'summary' && !b.section) semerLesOrdres(ordres);
}

function semerLesOrdres(d: DestinationDesOrdres): void {
  const principal = d.mainAccountId();
  for (const p of ordresDeLExempleRestants(d.ledger, principal)) {
    const f = ordreDeLExemple(d.ledger, p, d.newId(), principal);
    if (f) d.upsert('plannedFlows', f);
  }
}

/** Ce que la ligne de commande donne aux sections du cœur pour écrire dans un brouillon. */
export interface CibleDuBrouillon extends AccountsTarget, FlowsTarget, TirelireTarget, DestinationDesOrdres {}

/**
 * Le brouillon, comme destination des sections du cœur (D94) : elles y lisent ce que l'assistant
 * montre, et y écrivent comme les étapes de l'assistant, dans le brouillon, jamais dans le projet.
 */
export function cibleDuBrouillon(projet: Ledger, b: Brouillon, asOf: ISODate, newId: () => Id): CibleDuBrouillon {
  let montre: Ledger | undefined;
  const lire = () => (montre ??= montrerLeBrouillon(projet, b));
  return {
    get ledger() {
      return lire();
    },
    upsert(key, row) {
      ecrireDansLeBrouillon(b, key, row);
      montre = undefined;
    },
    remove(key, id) {
      retirerDuBrouillon(b, projet, key, id);
      montre = undefined;
    },
    newId,
    asOf,
    periodStart: () => debutDeLaPeriode(asOf, lire().settings.periodStartDay),
    mainAccountId: () => comptePrincipalMontre(lire()),
    get coussin() {
      return lire().settings.principalCushion;
    },
    setCoussin(c) {
      reglerDansLeBrouillon(b, 'principalCushion', c);
      montre = undefined;
    },
    ordreEnregistre: (id) => ordreEnregistre(projet, id),
    tirelireEnregistree: (id) => tirelireEnregistree(projet, id),
    fluxEnregistre: (id) => ordreEnregistre(projet, id),
  };
}

/** Les raccourcis que la demande nomme, par écran ; `tous` : tous ceux qui restent. */
export type RaccourcisDemandes =
  | 'tous'
  | {
      comptes?: readonly string[] | undefined;
      flux?: readonly string[] | undefined;
      tirelires?: readonly string[] | undefined;
      categories?: readonly string[] | undefined;
      ordres?: readonly string[] | undefined;
    };

/** Ce que l'exemple propose encore pour un brouillon : ses raccourcis qui restent, et, pour un projet vierge, ses réglages et le compte principal. */
export interface PropositionsDeLExemple {
  comptes: AccountSuggestion[];
  revenus: FluxPropose[];
  chargesFixes: FluxPropose[];
  tirelires: TirelireSuggestion[];
  categories: CategorySuggestion[];
  /** Pour l'assistant complet seulement (#363, point 4). */
  ordres: OrderSuggestion[];
}

/** Les sections du cœur sur un brouillon. */
export function sectionsDuBrouillon(cible: CibleDuBrouillon) {
  return {
    comptes: new AccountsSection(cible),
    flux: new IncomeChargesSection(cible),
    tirelires: new TirelireSection(cible),
    categories: new CategorySection(cible, (restantes, toutes) => aideCategorie(restantes, toutes)),
  };
}

/** Les sections que couvre le brouillon : celle sur laquelle il s'ouvre, ou toutes. */
const couvre = (b: Brouillon, s: SectionAssistant) => !b.section || b.section === s;

/** Les raccourcis de l'exemple qui restent pour ce brouillon, dans les sections qu'il couvre (D46). */
export function raccourcisRestants(b: Brouillon, cible: CibleDuBrouillon): PropositionsDeLExemple {
  const s = sectionsDuBrouillon(cible);
  return {
    comptes: couvre(b, 'comptes') ? s.comptes.restantes : [],
    revenus: couvre(b, 'revenus') ? s.flux.restants('income') : [],
    chargesFixes: couvre(b, 'revenus') ? s.flux.restants('fixedCharge') : [],
    tirelires: couvre(b, 'tirelires') ? (['everyday', 'periodic', 'savings'] as const).flatMap((g) => s.tirelires.restantes(g)) : [],
    categories: couvre(b, 'categories') ? s.categories.restantes : [],
    ordres: b.section ? [] : ordresDeLExempleRestants(cible.ledger, cible.mainAccountId()),
  };
}

/** Un raccourci demandé qui ne reste plus, ou que l'exemple ne connaît pas : le refus, en français. */
export class RaccourciRefuse extends Error {}

/**
 * Pose sur le brouillon les raccourcis de l'exemple que la demande nomme, ou tous ceux qui restent
 * (D46, principe 4), comme l'assistant les pose, liens compris — la catégorie vers ses flux et sa
 * tirelire par défaut (D32), la part d'un ordre vers sa tirelire (#395) —, étape après étape, dans
 * l'ordre de l'assistant. Sur un projet vierge, `tous` sème chaque étape comme l'assistant parcouru
 * de sa première étape à son résumé (`semerEtape`), compte principal compris ; les réglages proposés
 * sont déjà dans le brouillon (`nouveauBrouillon`), et le compte principal s'y renseigne, quand le
 * brouillon couvre les comptes. Un raccourci qui ne reste plus est refusé
 * (`RaccourciRefuse`), et rien n'est posé.
 */
export function poserRaccourcis(b: Brouillon, cible: CibleDuBrouillon, demandes: RaccourcisDemandes): void {
  const s = sectionsDuBrouillon(cible);
  const etapes = b.section ? ETAPES_SEMEES_DES_SECTIONS[b.section] : ETAPES_SEMEES;
  if (demandes === 'tous') {
    if (brouillonSeSeme(b)) {
      for (const e of etapes) semerEtape(b, e, s, cible);
      return;
    }
    for (const e of etapes) {
      if (e === 'accounts') s.comptes.restantes.forEach(s.comptes.appliquer);
      if (e === 'income' || e === 'fixed') s.flux.garnir(e === 'income' ? 'income' : 'fixedCharge');
      if (e === 'everyday' || e === 'periodic' || e === 'savings') s.tirelires.garnir(e);
      if (e === 'categories') s.categories.garnir();
      if (e === 'summary' && !b.section) semerLesOrdres(cible);
    }
    return;
  }
  // D'abord vérifier tout ce qui est demandé, sur le brouillon tel qu'il est : rien ne se pose si l'un est refusé.
  const restent = raccourcisRestants(b, cible);
  const refuser = (quoi: string, noms: readonly string[] | undefined, restants: ReadonlyArray<{ name: string }>, tous: ReadonlyArray<{ name: string }>, couverte: boolean) => {
    for (const nom of noms ?? []) {
      if (!couverte) throw new RaccourciRefuse(`Le raccourci « ${nom} » (${quoi}) n’est pas dans la section demandée.`);
      if (!tous.some((x) => x.name === nom)) throw new RaccourciRefuse(`Aucun raccourci de l’exemple ne s’appelle « ${nom} » (${quoi}).`);
      if (!restants.some((x) => x.name === nom)) throw new RaccourciRefuse(`Le raccourci « ${nom} » (${quoi}) ne reste plus : une ligne du même nom existe déjà.`);
    }
  };
  const exemple = budgetSuggestions();
  refuser('comptes', demandes.comptes, restent.comptes, exemple.accounts, couvre(b, 'comptes'));
  refuser('revenus et charges fixes', demandes.flux, [...restent.revenus, ...restent.chargesFixes], [...exemple.incomes, ...exemple.charges], couvre(b, 'revenus'));
  refuser('tirelires', demandes.tirelires, restent.tirelires, exemple.tirelires, couvre(b, 'tirelires'));
  refuser('catégories', demandes.categories, restent.categories, exemple.categories, couvre(b, 'categories'));
  const nomme = (noms: readonly string[] | undefined) => new Set(noms ?? []);
  const comptes = nomme(demandes.comptes);
  const flux = nomme(demandes.flux);
  const tirelires = nomme(demandes.tirelires);
  const categories = nomme(demandes.categories);
  const ordres = nomme(demandes.ordres);
  if (ordres.size && b.section) throw new RaccourciRefuse('Ouvert sur une section, l’assistant ne propose aucun ordre permanent.');
  // Sur un projet vierge, le compte principal se renseigne comme l'assistant le pose (D43), qu'un raccourci soit nommé ou non.
  if (brouillonSeSeme(b) && couvre(b, 'comptes')) s.comptes.appliquerPrincipal(s.comptes.propositions.mainAccount);
  for (const e of etapes) {
    if (e === 'accounts') s.comptes.restantes.filter((p) => comptes.has(p.name)).forEach(s.comptes.appliquer);
    if (e === 'income' || e === 'fixed') {
      const genre = e === 'income' ? 'income' : 'fixedCharge';
      s.flux
        .restants(genre)
        .filter((g) => flux.has(g.name))
        .forEach((g) => s.flux.appliquer(g, genre));
    }
    if (e === 'everyday' || e === 'periodic' || e === 'savings')
      s.tirelires
        .restantes(e)
        .filter((p) => tirelires.has(p.name))
        .forEach(s.tirelires.appliquer);
    if (e === 'categories') s.categories.restantes.filter((p) => categories.has(p.name)).forEach(s.categories.appliquer);
    if (e === 'summary' && ordres.size) {
      // Les ordres se vérifient sur le budget proposé, une fois ses comptes posés.
      const principal = cible.mainAccountId();
      const restants = ordresDeLExempleRestants(cible.ledger, principal);
      for (const nom of ordres) {
        if (!exemple.orders.some((o) => o.name === nom)) throw new RaccourciRefuse(`Aucun ordre de l’exemple ne s’appelle « ${nom} ».`);
        if (!restants.some((o) => o.name === nom))
          throw new RaccourciRefuse(`L’ordre « ${nom} » de l’exemple ne reste plus : un flux porte déjà ce nom, ou l’un de ses deux comptes n’est pas dans le budget proposé.`);
      }
      for (const p of restants.filter((o) => ordres.has(o.name))) {
        const f = ordreDeLExemple(cible.ledger, p, cible.newId(), principal);
        if (f) cible.upsert('plannedFlows', f);
      }
    }
  }
}

// ── La validation ─────────────────────────────────────────────────────────────────────────────

/**
 * À la validation, l'ordre que le projet ne porte pas ne garde que les parts que montre sa carte
 * (`partsDeLOrdre` : #395 ; #409, point 6) ; un ordre enregistré garde toutes les siennes (#407 ; D60, I10).
 */
export function elaguerLesParts(projet: Ledger, b: Brouillon): void {
  const montre = montrerLeBrouillon(projet, b);
  for (const f of ordresMontres(montre)) {
    const parts = f.action?.allocation;
    if (!parts?.length) continue;
    const gardees = partsDeLOrdre(projet, montre, b, f) ?? [];
    if (gardees.length === parts.length) continue;
    const { allocation: _retirees, ...action } = f.action!;
    ecrireDansLeBrouillon(b, 'plannedFlows', {
      ...f,
      action: gardees.length ? { ...action, allocation: gardees } : action,
    });
  }
}

/**
 * Recale la clôture des comptes clos que l'assistant a lui-même créés sur `veille`, la veille du
 * premier jour de la période qu'il retient : ce qui entre dans le projet l'est, quel que soit le
 * moment où le compte a été semé. Un compte clos du projet n'est jamais touché.
 */
export function recalerLesClotures(projet: Ledger, b: Brouillon, veille: ISODate): void {
  const duProjet = new Set(projet.accounts.map((a) => a.id));
  for (const a of alive(montrerLeBrouillon(projet, b).accounts)) {
    if (a.activeTo !== undefined && !duProjet.has(a.id) && a.activeTo !== veille) ecrireDansLeBrouillon(b, 'accounts', { ...a, activeTo: veille });
  }
}

/**
 * Recale sur le début de la période que l'assistant retient les réserves des revenus répartis qu'il a
 * lui-même créées (#587) : le jour de début de période se choisit à l'étape des revenus, souvent après eux
 * (D44). Une réserve du projet n'est jamais touchée.
 */
export function recalerLesReserves(projet: Ledger, b: Brouillon, asOf: ISODate): void {
  const montre = montrerLeBrouillon(projet, b);
  for (const f of alive(montre.plannedFlows)) {
    const recale = realignReserve(montre, f, asOf);
    if (!recale || tirelireEnregistree(projet, recale.tirelire.id)) continue;
    ecrireDansLeBrouillon(b, 'tirelires', recale.tirelire);
    if (recale.need) ecrireDansLeBrouillon(b, 'needs', recale.need);
  }
}

/**
 * Ce que l'assistant fait au brouillon juste avant de le valider : il recale les clôtures sur la
 * veille de la période retenue, et les réserves des revenus répartis sur son début (un budget importé garde les
 * siennes telles que le JSON les dit), puis élague les parts des ordres que le projet ne porte pas. `veille` : sans elle, celle de la période
 * en cours au jour de début que montre le brouillon.
 */
export function avantDeValider(projet: Ledger, b: Brouillon, asOf: ISODate, veille?: ISODate): void {
  if (!b.budgetImporte) {
    recalerLesClotures(projet, b, veille ?? veilleDeLaPeriode(montrerLeBrouillon(projet, b), asOf));
    recalerLesReserves(projet, b, asOf);
  }
  elaguerLesParts(projet, b);
}

/** La veille du premier jour de la période en cours, au jour de début que montre le brouillon : la clôture d'un compte clos de l'exemple (D56). */
function veilleDeLaPeriode(montre: Ledger, asOf: ISODate): ISODate {
  return addDays(debutDeLaPeriode(asOf, montre.settings.periodStartDay), -1);
}

/** Les ordres enregistrés que la validation laisse en place, tels que l'assistant les montre (#407, point 7). */
export function ordresEnregistresLaisses(projet: Ledger, montre: Ledger, principalId: Id = comptePrincipalMontre(montre)): PlannedFlow[] {
  return alive(montre.plannedFlows).filter((f) => ordreEnregistre(projet, f.id) && standingOrderTarget(f, principalId) !== undefined);
}

// ── La différence, en valeurs ─────────────────────────────────────────────────────────────────

/** Une ligne modifiée : chaque colonne qui change, par propriété du modèle, avant et après. */
export interface ModificationDite {
  id: string;
  avant: LigneModele;
  apres: LigneModele;
  colonnes: Array<{ prop: string; avant: unknown; apres: unknown }>;
}

/** Ce qu'un retrait fait à un ordre enregistré (#407, point 7) : l'ordre reste tel quel, et ce qu'il vire reste non affecté sur son compte. */
export interface OrdreTouche {
  ordre: PlannedFlow;
  /** La tirelire ou le compte retiré qu'il désigne. */
  retrait: { table: 'tirelires' | 'accounts'; id: Id };
  /** Le compte vers lequel il vire : ce que la part retirée vire y reste non affecté. */
  compte: Id | undefined;
}

/** Un conflit (D58) : sa table, la version retenue — celle de l'application —, l'écartée, et ce qui les distingue. */
export interface ConflitDit {
  table: string;
  /** La partie du budget, pour une ligne ; absente pour un réglage. */
  cle?: CleTableBudget;
  id: string;
  retenue: LigneModele | null;
  ecartee: LigneModele | null;
  /** Ce qui distingue les deux versions, comme l'affichage des conflits le lit (`conflictDifferences`), colonnes dans l'ordre de la table ; un automatisme déplacé, par sa place (#761). */
  differences: DifferencesDuConflit;
}

/** Les différences d'un conflit de budget : celles de l'affichage des conflits, et la place d'un automatisme, en numéro ou par rapport à un autre. */
export interface DifferencesDuConflit extends Omit<ConflictDifferences, 'columns'> {
  columns: Array<{ column: string; kept: SqlValue | PlaceRelative; discarded: SqlValue | PlaceRelative }>;
}

export interface DifferenceDeLAssistant {
  parties: Array<{
    cle: CleTableBudget;
    ajouts: LigneModele[];
    modifications: ModificationDite[];
    retraits: LigneModele[];
    entreesRetirees: LigneModele[];
    /** Les lignes retirées de la partie que d'autres désignent encore, et ce qui les désigne (#718, point 6). */
    encoreDesignees: Designation[];
  }>;
  ordres: OrdreTouche[];
  reglages: DifferenceBudget['reglages'];
  conflits: ConflitDit[];
  vide: boolean;
}

/** Ce que les retraits de la différence font aux ordres enregistrés `ordres` qu'elle laisse en place (#407, point 7). */
export function ordresTouches(difference: DifferenceBudget, ordres: PlannedFlow[]): OrdreTouche[] {
  const out: OrdreTouche[] = [];
  for (const t of difference.tables.tirelires?.retraits ?? [])
    for (const f of ordres.filter((o) => flowTirelireIds(o).includes(t.id)))
      out.push({
        ordre: f,
        retrait: { table: 'tirelires', id: t.id },
        compte: standingOrderTarget(f, MAIN_ACCOUNT_ID),
      });
  for (const a of difference.tables.accounts?.retraits ?? [])
    for (const f of ordres.filter((o) => standingOrderTarget(o, MAIN_ACCOUNT_ID) === a.id))
      out.push({
        ordre: f,
        retrait: { table: 'accounts', id: a.id },
        compte: a.id,
      });
  return out;
}

const cleDeTable = (nom: string): CleTableBudget | undefined => CLES_TABLES_BUDGET.find((k) => TABLES[k]!.name === nom);

/** Ce qui distingue les deux versions d'un conflit de budget, par la fonction de l'affichage des conflits (D58). */
function differencesDuConflit(c: ConflitBudget): DifferencesDuConflit {
  const cle = cleDeTable(c.table);
  if (!cle) {
    const v = (l: LigneModele | null) => (l ? JSON.stringify(l['value'] ?? null) : null);
    return conflictDifferences({
      id: '',
      table: c.table,
      rowId: c.id,
      at: '',
      kept: { t: c.table, id: c.id, hlc: '', v: { value: v(c.retenue) } },
      discarded: { t: c.table, id: c.id, hlc: '', v: { value: v(c.ecartee) } },
    });
  }
  const etat = (l: LigneModele | null) => ({
    t: c.table,
    id: c.id,
    hlc: '',
    v: l ? ligneBudgetDuModele(cle, l).v : { deleted_at: 'retirée' },
  });
  const d: DifferencesDuConflit = conflictDifferences({
    id: '',
    table: c.table,
    rowId: c.id,
    at: '',
    kept: etat(c.retenue),
    discarded: etat(c.ecartee),
  });
  const ordre = TABLES[cle]!.columns.map((x) => x.col);
  d.columns.sort((a, b) => ordre.indexOf(a.column) - ordre.indexOf(b.column));
  // Un automatisme déplacé des deux côtés (#761) : sa place, jamais sa clé.
  if (c.place) d.columns.push({ column: COLONNE_PLACE, kept: (c.retenue?.[COLONNE_PLACE] as number | PlaceRelative) ?? null, discarded: (c.ecartee?.[COLONNE_PLACE] as number | PlaceRelative) ?? null });
  return d;
}

/**
 * Ce que la validation va changer, en valeurs (#379, point 3 ; #546, point 4) : partie par partie,
 * les lignes ajoutées, modifiées avec chaque colonne qui change, retirées, et celles qui entrent
 * retirées (#409) ; les réglages changés ; les ordres enregistrés qu'un retrait touche ; chaque
 * conflit et ce qui en distingue les deux versions. Les mots sont ceux de l'interface.
 */
export function differenceDeLAssistant(
  difference: DifferenceBudget,
  conflits: ConflitBudget[],
  ordres: PlannedFlow[] = [],
  designations: Designation[] = [],
): DifferenceDeLAssistant {
  const touches = ordresTouches(difference, ordres);
  // Un ordre enregistré qui a déjà sa phrase pour une ligne retirée ne s'y répète pas (#407, point 7).
  const designees = designations
    .map((d) => ({ ...d, lignes: d.lignes.filter((l) => !touches.some((o) => o.ordre.id === l.ligne.id && o.retrait.id === d.id)) }))
    .filter((d) => d.operations || d.automatismes || d.lignes.length);
  const parties: DifferenceDeLAssistant['parties'] = [];
  for (const cle of CLES_TABLES_BUDGET) {
    const d = difference.tables[cle];
    const entrees = d?.entreesRetirees ?? [];
    if (!d || (!d.ajouts.length && !d.modifications.length && !d.retraits.length && !entrees.length)) continue;
    const prop = (col: string) => TABLES[cle]!.columns.find((c) => c.col === col)?.prop ?? col;
    parties.push({
      cle,
      ajouts: d.ajouts,
      modifications: d.modifications.map((m) => ({
        id: m.id,
        avant: m.avant,
        apres: m.apres,
        colonnes: m.colonnes.map(prop).map((p) => ({ prop: p, avant: m.avant[p], apres: m.apres[p] })),
      })),
      retraits: d.retraits,
      entreesRetirees: entrees,
      encoreDesignees: designees.filter((x) => x.cle === cle),
    });
  }
  const dits = conflits.map((c): ConflitDit => {
    const cle = cleDeTable(c.table);
    return {
      table: c.table,
      ...(cle ? { cle } : {}),
      id: c.id,
      retenue: c.retenue,
      ecartee: c.ecartee,
      differences: differencesDuConflit(c),
    };
  });
  return {
    parties,
    ordres: touches,
    reglages: difference.reglages,
    conflits: dits,
    vide: !parties.length && !difference.reglages.length,
  };
}

// ── Les opérations que les automatismes reclassent (#761) ─────────────────────────────────────

/** Une part du classement d'une opération : sa catégorie, sa tirelire, ce qu'elle prend, et ce qui la divise encore. */
export interface PartDeClassement {
  categoryId?: Id;
  tirelireId?: Id;
  share: Share;
  parts?: PartDeClassement[];
}

/** Le classement d'une opération : son état, ses parts, et si c'est une dépense exceptionnelle. */
export interface ClassementDOperation {
  state: OperationState;
  oneOff: boolean;
  parts: PartDeClassement[];
}

/** Une opération que la validation reclassera, avant et après. */
export interface OperationReclassee {
  operationId: Id;
  date: ISODate;
  label: string;
  amount: number;
  accountId: Id;
  before: ClassementDOperation;
  after: ClassementDOperation;
}

const partDeClassement = (p: { categoryId?: Id; tirelireId?: Id; share: Share }): PartDeClassement => ({
  ...(p.categoryId ? { categoryId: p.categoryId } : {}),
  ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}),
  share: p.share,
});

/** Les opérations que la validation reclassera, de la plus récente à la plus ancienne, en valeurs (`operationsReclassees`). */
export function apercuDesOperations(difference: DifferenceBudget, montre: Ledger): OperationReclassee[] {
  const niveaux = (subs: SubOperation[], parent?: Id): PartDeClassement[] =>
    subs
      .filter((s) => s.parentId === parent)
      .map((s) => {
        const parts = niveaux(subs, s.id);
        return { ...partDeClassement(s), ...(parts.length ? { parts } : {}) };
      });
  return operationsReclassees(difference, montre)
    .map(({ operation: o, before, after }: AutomationDiff): OperationReclassee => {
      const avant = niveaux(before.subOperations);
      return {
        operationId: o.id,
        date: o.date,
        label: o.label,
        amount: o.amount,
        accountId: o.accountId,
        before: { state: before.state, oneOff: before.oneOff, parts: avant },
        after: { state: after.state, oneOff: after.oneOff, parts: after.keepsVentilation ? avant : after.allocation.map(partDeClassement) },
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// ── Le résumé ─────────────────────────────────────────────────────────────────────────────────

/** Ce que le résumé dit du Plan de la période en cours, une fois l'assistant validé (D52, D53). */
export interface PlanDuResume {
  plan: Plan;
  period: Period;
  /** Les échéances en manque que le Plan annoncera (#545, point 5). */
  manques: DueDateShortfall[];
  /** Les avertissements du plan que l'écran Plan montre : sans ceux qui se lisent sur un solde, que le Bilan dit (#473, #474). */
  avertissements: PlanWarning[];
  /** Les mêmes, dans l'ordre de l'écran, chacun avec ce qu'il nomme et ses montants (`orderedPlanWarnings`, #548). */
  signales: PlanWarningAlert[];
  /** Ses annonces : ces avertissements et les échéances en manque ; aucune, « Tout est finançable ». */
  annonces: number;
  /** Les besoins en vigueur à la date de lecture, dont les dotations sont demandées. */
  besoinsEnVigueur: number;
  /** Le plan signale-t-il le non affecté du compte principal ? L'assistant ne le montre plus (#474) ; la ligne de commande le rend encore. */
  nonAffecteSignale: boolean;
  /** Le total des revenus de la période mis en réserve, et ses tirelires (#585) ; absent s'il n'y en a pas. */
  revenusEnReserve?: ReserveDuResume;
  /** Le total des charges fixes de la période payé par des tirelires (#585) ; absent s'il n'y en a pas. */
  chargesPayeesParTirelires?: ReserveDuResume;
}

/** Un total en réserve, en positif, et ce qu'il en est pour chaque tirelire (#585). */
export interface ReserveDuResume {
  total: number;
  tirelires: Array<{ tirelireId: string; tirelireName: string; amount: number }>;
}

/** La part en réserve des lignes d'un bloc, additionnée par tirelire ; `sens` vaut -1 pour des charges. */
function reserveDuBloc(lignes: Plan['incomes'], sens: 1 | -1): ReserveDuResume | undefined {
  const parTirelire = new Map<string, ReserveDuResume['tirelires'][number]>();
  for (const p of lignes.flatMap((l) => l.reserve ?? [])) {
    const somme = parTirelire.get(p.tirelireId);
    if (somme) somme.amount += sens * p.amount;
    else parTirelire.set(p.tirelireId, { ...p, amount: sens * p.amount });
  }
  const tirelires = [...parTirelire.values()];
  return tirelires.length ? { total: tirelires.reduce((s, t) => s + t.amount, 0), tirelires } : undefined;
}

/** Ce que le résumé dit du plan, lu comme le Plan le lit (`Plan.svelte`), sur le projet tel que la validation le laissera (`projetUneFoisValide`). */
export function planDuResume(montre: Ledger, asOf: ISODate, plan: Plan = computePlan(montre, asOf)): PlanDuResume {
  const manques = shortfallsForPeriod(dueDateShortfalls(montre, asOf), plan.period, asOf);
  const avertissements = plan.warnings.filter((w) => !(BALANCE_WARNING_CODES as readonly string[]).includes(w.code));
  const revenusEnReserve = reserveDuBloc(plan.incomes, 1);
  const chargesPayeesParTirelires = reserveDuBloc(plan.fixedCharges, -1);
  return {
    ...(revenusEnReserve ? { revenusEnReserve } : {}),
    ...(chargesPayeesParTirelires ? { chargesPayeesParTirelires } : {}),
    plan,
    period: plan.period,
    manques,
    avertissements,
    signales: orderedPlanWarnings(montre, asOf),
    annonces: avertissements.length + manques.length,
    besoinsEnVigueur: alive(montre.needs).filter((n) => activeAt(n, asOf)).length,
    nonAffecteSignale: plan.warnings.some((w) => w.code === 'principalOverdrawn'),
  };
}

/** Ce que le résumé de l'assistant montre avant « Valider mon budget » (#546, point 4), en valeurs. */
export interface ResumeDeLAssistant {
  montre: Ledger;
  difference: DifferenceDeLAssistant;
  /** Les opérations que la validation reclassera, avant et après (#761) ; vide si les automatismes ne changent pas. */
  operations: OperationReclassee[];
  plan: PlanDuResume;
  /** Les tirelires dont le résumé demande où elles dorment, avec leur placement voulu (D38). */
  placements: Tirelire[];
  /** Les ordres permanents montrés : chacun avec sa carte, s'il est enregistré, et ce que le budget demande vers son compte. */
  ordres: Array<{
    ordre: PlannedFlow;
    carte: CarteDOrdre;
    estEnregistre: boolean;
    demande: number;
  }>;
  /** Les ordres de l'exemple qui restent à ajouter en un geste. */
  ordresDeLExemple: OrderSuggestion[];
  /** Les ordres à poser chez la banque, qui ne s'enregistrent pas ici. */
  aPoser: OrdreAPoserDuResume[];
}

/** Le résumé de l'assistant pour ce brouillon, sur le projet du moment, à la date de lecture. */
export function resumeDeLAssistant(projet: Ledger, b: Brouillon, asOf: ISODate): ResumeDeLAssistant {
  const montre = montrerLeBrouillon(projet, b);
  const principal = comptePrincipalMontre(montre);
  const { difference, preparation } = preparerValidation(projet, b);
  const plan = planDuResume(projetUneFoisValide(projet, b, montre), asOf);
  const ordres = ordresMontres(montre, principal);
  return {
    montre,
    difference: differenceDeLAssistant(
      difference,
      preparation.ok ? preparation.conflits : [],
      ordresEnregistresLaisses(projet, montre, principal),
      preparation.ok ? designationsDesRetraits(difference, projet, preparation) : [],
    ),
    operations: preparation.ok ? apercuDesOperations(difference, montre) : [],
    plan,
    placements: placementsDemandes(montre, asOf, b.section),
    ordres: ordres.map((f) => ({
      ordre: f,
      carte: carteDeLOrdre(projet, montre, b, f, principal),
      estEnregistre: ordreEnregistre(projet, f.id),
      demande: demandeVersLeCompte(plan.plan, f.counterpartAccountId),
    })),
    ordresDeLExemple: b.section ? [] : ordresDeLExempleRestants(montre, principal),
    aPoser: alive(montre.tirelires).length ? ordresAPoserDuResume(plan.plan, ordres, principal) : [],
  };
}
