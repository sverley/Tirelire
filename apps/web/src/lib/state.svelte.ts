/**
 * État réactif de l'application : le grand livre chargé depuis le dépôt,
 * la date de calcul, et le plan dérivé.
 */
import {
  addReceipts,
  computePlan,
  datasetFileKeys,
  datasetOpeningKeys,
  readFileKind,
  SealedFileRefused,
  type FileKey,
  lapsedKeptOrders,
  ecrireLeProjet,
  emptyLedger,
  exampleLedger,
  instanceWithoutBanking,
  instanceWithoutCopilot,
  copilotAccepted,
  readCopilot,
  type CopilotSettings,
  JOUR_DE_L_EXEMPLE,
  lireSauvegarde,
  lireSynchronisation,
  nomDeLaCopie,
  noterSauvegarde,
  noterSynchronisation,
  fileEffect,
  type FileEffect,
  profileOpeners,
  ProfileRefused,
  type ProfileOpener,
  type ProfileSecret,
  type ProfileSecrets,
  raisonDuRappel,
  hasDatasetKey,
  awaitingRest,
  declineRelay,
  eraseRelayDeposits,
  INVITATION_LIFE_MS,
  relayAddress,
  relayDeclined,
  needsNewInvitation,
  requestUnanswered,
  cancelEntryRequest,
  CLE_JEU_D_AVANT,
  currentEntryRequest,
  requestedDataset,
  type InvitationEffect,
  datasetEffect,
  groupView,
  memberList,
  needsGroup,
  readEntryInvitation,
  requestEntry,
  type EntryReply,
  type DepositsResult,
  type HeldDataset,
  type PasskeyEntry,
  dismissPasskeyArrivals,
  type GroupView,
  brouillonDUnBudget,
  marqueDesDonnees,
  refusalAnswer,
  smoothingAnswer,
  withdrawnAnswer,
  writeSmoothingAnswer,
  acceptAdjustments,
  answerAdjustment,
  writeAdjustmentReply,
  writeAdjustments,
  type AdjustmentGesture,
  writeWithdrawnAnswer,
  readTakeover,
  noteTakeover,
  type FormerFormat,
  type TakeoverNotice,
  todayISO,
  uuidv7,
  type Ledger,
  type LedgerStore,
  type Patch,
  type Period,
  type Plan,
  type ClockAhead,
  type Conflict,
  type ConflictsToSee,
  type Settings,
  type DerniereSauvegarde,
  type DerniereSynchronisation,
  type Moyen,
  type RaisonDuRappel,
  type SmoothingPart,
  type AutomationAction,
  type AutomationSelection,
  type Duration,
  type UnclassifiedRestriction,
  type Ecriture,
  direLaissees,
  VentilationProtegee,
  writeEcriture,
  validateGroupClassification,
  validateOperationsAction,
  validateAutomationEdit,
  type AutomationEdit,
  type AutomationEditRequest,
  type AutomationReading,
  labelOperations,
  PROPOSAL_CHANGED,
  type LabelRequest,
  type LabelChange,
  type Refused,
  type OperationsAction,
  type OperationsActionRequest,
  type GroupClassification,
  type GroupClassificationRequest,
  reportPatterns,
  hasUserData,
} from '@tirelire/core';
import type { AssistantReceipt, LedgerKey } from '@tirelire/core';
import { flushSync, tick } from 'svelte';
import {
  brouillonDeLEcran,
  brouillonIntact,
  ecrire as ecrireDansLeBrouillon,
  montrer,
  projetUneFoisValide,
  nouveauBrouillon,
  reglage as reglerDansLeBrouillon,
  retirer as retirerDuBrouillon,
  valider as validerLeBrouillon,
  type Brouillon,
  type SectionAssistant,
} from './brouillon';
import { AutresPagesOuvertes, EnregistrementRefuse, EtatPlusRecent, eraseStore, JeuRetire, lireUnFichier, openStore, OuvertureRefusee, preparerUnJeu, scellerLEtat, type Legs, type OpenedStore } from './db';
import { viderLesAbris } from './abri';
import { auPlus } from './base';
import { adopter, delaiDe, etatDuProfil, garderLeDelai, lireLesProfils, retenirLaPasskey, ProfilEfface, profilOuvert, ProtectionRetiree, rangement, relireLeProfil, RETIREE, rouvrirLeProfilTenu, sansChiffrement, tenirLeProfil, tenirSansChiffrement, trouverLeProfil, type Delai, type Profil } from './profil';
import { choisirSansChiffrement, effacerLeSeulProfil, ouvrirLeProfil, PATIENCE, proteger, refaireLaProtection, reprendreSansChiffrement, retirerLeChiffrement } from './protection';
import { entrePages, type EntrePages } from './entrePages';
import { passkeyPossible } from './passkey';
import { Arrivee, vierge } from './arrivee.svelte';
import { AUCUNE_PASSKEY, PasskeyDIci, type VueDesPasskeys } from './passkeyDIci.svelte';
import { Refaire } from './refaire.svelte';
import { veille, type Raison } from './veille.svelte';
import { Verrou } from './verrou.svelte';
import { cleDuRepere, DERNIER, lireRepere, oublierLesReperes, OUVERTURE } from './rapport/reperes';
import { lectureRetenue, type Lecture } from './rapport/bilans';
import { accueillir, clesDeLInstance, creerLeJeu, DejaTenu, etatDuJeu, JeuRefuse, jeuAOuvrir, lieuDe, lireLesJeux, lireLInstance, nomsProposes, PREMIER, problemeDeNom, renommerLeJeu, retenirLeJeu, retenirPourLaPage, retirerLeJeu, verifierLaListe, type Jeu, type Tenus } from './jeux';
import { quitterLeChamp, suivreLeChamp } from './champEnCours';
import { signauxApres } from './horlogesEnAvance';
import { UneSeulePage } from './uneSeulePage';
import { demanderPersistance, type EtatPersistance } from './persistance';
import type { BrouillonDePatron } from './rapport/brouillonDePatron';
import { clesDuProfilPourFermer, clesDuProfilPourOuvrir, enregistrerChiffre, enregistrerEnClair } from './fichierChiffre';
import { FichierDonne } from './fichierDonne.svelte';
import { adressePorteUnBudget, budgetDeLAdresse } from './importBudget';
import { adresseDeLApplication, adressePorteUneInvitation } from './invitation';
import { perimerLesAdresses } from './retourNavigateur';
import { nomDeLAppareil } from './nomDeLAppareil';

/** Ce que des réceptions ont apporté de LLM, et que l'utilisateur n'a pas encore vu (#926). */
export interface LlmRecu {
  receipts: AssistantReceipt[];
  setAside: number;
}
const RIEN_D_UN_LLM: LlmRecu = { receipts: [], setAside: 0 };
import { LaBanque } from './banque.svelte';
import { Conversation } from './conversation.svelte';
import { propositionsEcartees } from './propositionsEcartees.svelte';
import { seriesEcartees } from './seriesEcartees.svelte';
import { automatismesEcartes } from './automatismesProposes.svelte';

export type View = 'accueil' | 'plan' | 'operations' | 'import' | 'review' | 'report' | 'more' | 'accounts' | 'tirelires' | 'categories' | 'flows' | 'entries' | 'automations' | 'settings' | 'sync' | 'jeux' | 'wizard' | 'importBudget' | 'copilot' | 'conversation' | 'bank';

/** Les noms que l'utilisateur donne quand un jeu arrive : le sien et, si l'autre était seul, celui de l'autre (#299). */
export interface NomsDonnes {
  nom: string;
  nomDuSeul?: string | undefined;
}

/** Ce qui se dit d'une approbation qui ferait tenir deux fois le même jeu (#965). */
export const dejaTenuDit = (nom: string): string => `Votre demande est approuvée, mais ces données sont déjà sur cet appareil : c’est votre jeu « ${nom} ». Rien n’y change.`;

/** Ce que l'écran Synchronisation a encore à faire ou à dire, une fois ouvert un autre jeu pour une demande d'entrer (#299, #925). */
export interface SuiteDeRejoindre {
  dit?: string | undefined;
  offre?: string | undefined;
  /** Pour se relier en direct en passant par Internet (D106) : le temps de cette fois, jamais enregistré. */
  parInternet?: boolean;
}

/** Ce qu'un avertissement du budget fait corriger, dans l'écran qu'il ouvre (#548) : un revenu à ajouter, un besoin, la marge minimum, la protection de l'appareil (#906), un ordre, le placement d'une tirelire, un flux ou un compte (#12), le groupe « À ajuster » du Bilan. */
export type ACorriger = { quoi: 'revenu' } | { quoi: 'marge' } | { quoi: 'protection' } | { quoi: 'ajuster' } | { quoi: 'besoin' | 'ordre' | 'placement' | 'flux' | 'compte'; id: string };

/** Ce qu'on attend l'appareil avant de fermer un fichier avec la protection que la page connaît. */
const RELECTURE = 1000;

/** Ce qu'une clé fermée dit de ce qui l'ouvre. */
function direLaProtection(fermee: unknown): { par: ProfileOpener[]; etat: 'intacte' | 'abimee' | 'recente' } {
  try {
    return { par: profileOpeners(fermee), etat: 'intacte' };
  } catch (err) {
    if (!(err instanceof ProfileRefused)) throw err;
    return { par: [], etat: err.reason === 'cle-recente' ? 'recente' : 'abimee' };
  }
}

/** Ce qui arrête les échanges par le relais quand c'est « Arrêter le relais » qui le demande (#851). */
export const RELAIS_ARRETE = 'relais arrêté';

/** Ce que l'échange a reçu attendait d'être lu, et l'échange s'est arrêté : rien n'en est écrit (#224). */
export class LectureInterrompue extends Error {
  constructor() {
    super('La synchronisation s’est arrêtée avant que vous ayez vu les lignes modifiées des deux côtés : rien n’en est écrit, et la prochaine les montrera de nouveau.');
    this.name = 'LectureInterrompue';
  }
}

/** Le navigateur refuse d'enregistrer : ce dont les autres appareils vont dépendre ne part pas avant d'être gardé ici (#925). */
export class PasEnregistre extends Error {
  constructor() {
    super('Le navigateur n’enregistre pas ce que Tirelire lui donne : rien n’est envoyé, pour que vos appareils ne dépendent pas de ce qui se perdrait ici. Faites de la place, puis recommencez.');
    this.name = 'PasEnregistre';
  }
}

/** Le secret donné ouvre un autre profil que celui de la page : il ne confirme rien ici (#925). */
export class AutreProfil extends Error {
  constructor() {
    super('Cette passkey ou ce code ouvre d’autres données que celles-ci : rien n’est fait. Donnez ce qui ouvre ces données.');
    this.name = 'AutreProfil';
  }
}

/** Des lignes modifiées des deux côtés, montrées avant que rien ne s'écrive (#224) : l'échange attend l'un ou l'autre. */
export interface LectureAFaire extends ConflictsToSee {
  continuer: () => void;
  abandonner: () => void;
}

class AppState {
  /**
   * Le projet tel que le dépôt l'a rendu, sans enveloppe (#640) : le cœur le lit directement. Il se
   * remplace en entier à chaque relecture (`reload`) et ne se modifie jamais en place : une écriture
   * passe par le dépôt, puis le projet se relit.
   */
  ledger = $state.raw<Ledger>(emptyLedger());
  /** Date de lecture : jusqu'où les soldes sont connus (D52). Tous les écrans la suivent. */
  asOf = $state<string>(todayISO());
  view = $state<View>('plan');
  /** Vues traversées pour revenir en arrière (geste Android, chevron) sans quitter l'appli. */
  history = $state<View[]>([]);
  /** La base porte-t-elle des données (#987) ? L'accueil n'existe qu'alors. */
  get porteDesDonnees(): boolean {
    return this.ready && hasUserData(this.ledger);
  }
  ready = $state(false);
  error = $state<string | undefined>(undefined);
  /**
   * Le fichier enregistré n'est pas au format de cette version (D58) : il n'est pas ouvert, et rien
   * n'en est effacé tant que l'utilisateur n'a pas choisi — l'enregistrer tel quel, repartir d'un
   * fichier neuf ou de l'exemple.
   */
  refused = $state<{ message: string; bytes: Uint8Array } | undefined>(undefined);
  /** Ce qui était gardé ici dans un format d'avant, tel quel : rien n'en change avant « Ouvrir mes données » (#818, #1026). */
  aReprendre = $state.raw<Uint8Array | undefined>(undefined);
  /** Leur format ; il ne se lit qu'avec `aReprendre`. */
  formatDAvant = $state.raw<FormerFormat | undefined>(undefined);
  /** La reprise est en cours. */
  repriseEnCours = $state(false);
  /** Ce que l'application a encore à dire de données reprises du format 11 (#818). */
  reprise = $state.raw<TakeoverNotice | undefined>(undefined);
  /**
   * Lignes modifiées des deux côtés, rendues par la synchronisation qui les a détectées (D58). Le
   * conflit est déjà résolu ; il n'est gardé nulle part, ni dans le fichier ni à côté : cette liste
   * ne vit que le temps de la session.
   */
  conflicts = $state<Conflict[]>([]);
  /** Ce que chaque LLM a changé dans ce qui a été reçu, et combien de lignes en ont été écartées (#926) : comme les conflits, le temps de la session. */
  llmRecu = $state.raw<LlmRecu>(RIEN_D_UN_LLM);
  /** Le LLM dont on demande ce qu'il a changé, d'un signal : Synchronisation l'ouvre dans la liste. */
  llmAMontrer = $state<string | undefined>(undefined);
  /**
   * Les lignes modifiées des deux côtés qu'un échange a reçues, et n'écrit pas avant « Continuer » (#224). Elles ne
   * sont gardées nulle part : l'échange interrompu, le suivant les retrouve.
   */
  aLire = $state.raw<LectureAFaire | undefined>(undefined);
  /** Ce qu'a donné un échange dont l'écran a été quitté pendant qu'il attendait la lecture : Synchronisation le dit. */
  finDeLEchange = $state('');
  /** Les appareils dont l'heure était très en avance au dernier échange (#604) : comme les conflits, le temps de la session. */
  clocksAhead = $state<ClockAhead[]>([]);
  /**
   * Ce que le navigateur a répondu à la demande de garder les données (C4). Refusée ou impossible,
   * l'accueil le signale et Réglages le redit ; accordée, le signal disparaît.
   */
  persistance = $state<EtatPersistance>('inconnue');
  /**
   * Le signal de l'accueil sur la sûreté des données, masqué par l'utilisateur pour cette ouverture ;
   * Réglages le redit.
   */
  signalDonneesMasque = $state(false);
  /** Les données peuvent-elles encore être effacées par le navigateur faute de place ? */
  effacable: boolean = $derived(this.persistance === 'refusee' || this.persistance === 'impossible');
  /** La dernière sauvegarde de cette instance, s'il y en a eu une depuis que ces données sont là (C5). */
  sauvegarde = $state<DerniereSauvegarde | undefined>(undefined);
  /** La dernière synchronisation de cette instance, et par où (C5). */
  synchronisation = $state<DerniereSynchronisation | undefined>(undefined);
  /** L'instance a-t-elle la clé de son jeu de données (#740) ? Sans elle, rien ne se synchronise. */
  aLaCle = $state(false);
  /** L'instance a-t-elle demandé des données qui lui manquent, sans réponse encore (#741) ? L'écran Synchronisation le dit. */
  donneesDemandees = $state(false);
  /** Personne n'a répondu à cette demande depuis la durée de garde du relais (#742). */
  demandeSansReponse = $state(false);
  /** L'adresse du relais choisi pour ce jeu, s'il en a un (#31). */
  relais = $state<string | undefined>(undefined);
  /** Ce jeu se relie sans relais ; ni l'un ni l'autre : rien n'est encore choisi (#31). */
  sansRelais = $state(false);
  /** La clé que tient cet appareil a été remplacée : il lui faut une nouvelle invitation (#742). */
  cleRemplacee = $state(false);
  /** Le groupe de ce jeu (#925) : ses appareils, l'invitation en cours, la demande d'entrer, et ce qui y attend. */
  groupe = $state.raw<GroupView>({ replies: [], cuts: [], announceable: false });
  /** Un jeu d'avant le groupe : ses appareils sont à approuver, et rien ne s'échange d'ici là (#925). */
  aApprouver = $state(false);
  /** Les appareils que ce groupe a perdus de vue, à approuver de nouveau, par leurs noms ; le temps de la session. */
  aReapprouver = $state<string[]>([]);
  /** La passkey qui ouvre ce profil, dans les groupes de ses jeux (#927) ; son secret n'est que dans la mémoire de la page. */
  private readonly passkeyDIci = new PasskeyDIci(this);
  /** Où en sont les passkeys de cet appareil dans le jeu ouvert, et qui y est entré par l'une du groupe. */
  passkeys = $state.raw<VueDesPasskeys>(AUCUNE_PASSKEY);
  /** Retrouver ses jeux par la passkey, sur cet appareil (#927). */
  readonly arrivee = new Arrivee(this);
  /** Le membre que l'écran Synchronisation propose de radier dès qu'il s'ouvre ; il le prend, puis l'oublie. */
  aRadier = $state<string | undefined>(undefined);
  /** Relit le groupe quand l'invitation ou la demande en cours finit : son secret s'oublie alors, sur tout écran. */
  private finDInvitation: ReturnType<typeof setTimeout> | undefined;
  /**
   * L'invitation collée, scannée ou portée par l'adresse d'ouverture, dans l'écran Synchronisation (#740) :
   * elle attend « Rejoindre », et rien ne change avant. Elle n'est gardée nulle part.
   */
  invitationRecue = $state('');
  /**
   * L'automatisme que l'écran Opérations ouvre, puis oublie : sa sélection dans la recherche, son action dans le bloc
   * d'actions. Proposé, l'utilisateur le modifie avant de le créer (#537, point 8) ; `enregistre`, il le modifie sur place,
   * lui vide, il en crée un (#1013). Rien ne s'enregistre.
   */
  automatismeAModifier = $state.raw<{ selection: AutomationSelection; action: AutomationAction; enregistre?: AutomationReading } | undefined>(undefined);
  /** L'automatisme que l'écran Automatismes amène à l'écran, puis oublie (#1013). */
  automatismeAMontrer = $state.raw<string | undefined>(undefined);
  /**
   * La restriction qu'une ligne « non classé » du Bilan pose sur l'écran Opérations (#563, point 8). Elle
   * tient tant que l'utilisateur ne l'ôte pas et ne quitte pas ce parcours.
   */
  nonClassees = $state.raw<UnclassifiedRestriction | undefined>(undefined);
  /** Les seules opérations que l'écran Opérations montre, celles d'un groupe de virements du rapport (D110) ; même durée de vie. */
  operationsDuGroupe = $state.raw<{ ids: ReadonlySet<string>; de: string; vers: string } | undefined>(undefined);
  /** Ce que le Bilan reprend au retour depuis cette liste (#563, point 9) : la durée lue et la case « revenus ». */
  bilanAuRetour = $state.raw<{ duree: Duration; showIncome: boolean } | undefined>(undefined);
  /**
   * Le rapport (#629) : le patron affiché, pour qu'un retour le retrouve même si l'appareil ne garde rien, et le
   * bloc que l'utilisateur a quitté par un geste, où l'écran revient (point 7).
   */
  rapport = $state.raw<{ patron?: string; bloc?: string; brouillon?: BrouillonDePatron; depuis?: Lecture }>({});
  /** La lecture « En détail » que l'onglet Bilan affiche, quand il ne montre pas un rapport (#895). */
  lecture = $state<Lecture>('situation');
  /** Change à chaque fois que l'onglet Bilan se rouvre : l'écran repart de zéro. */
  bilanOuvert = $state(0);
  /** Le rapport quitté, au rang de `history` où il attend : un autre patron choisi entre-temps ne le remplace pas. */
  private rapportsQuittes = $state.raw<Array<AppState['rapport'] | undefined>>([]);
  /** Ce qu'un geste du rapport demande à l'écran qu'il ouvre de montrer : l'écran le prend, puis l'oublie (#629, point 7). */
  compteAuPlan = $state.raw<string | undefined>(undefined);
  operationAMontrer = $state.raw<string | undefined>(undefined);
  groupeDuBilan = $state.raw<{ groupe: 'situation' | 'ajuster' | 'depense'; duree?: Duration } | undefined>(undefined);
  /** Le copilote renseigné sur cette instance (D103) ; aucun tant que l'utilisateur n'en renseigne pas. */
  copilote = $state.raw<CopilotSettings | undefined>(undefined);
  /** Le copilote est-il prêt (#616) : renseigné, et son adresse acceptée ? Sinon, rien ne mène à la conversation. */
  copilotePret: boolean = $derived(!!this.copilote && copilotAccepted(this.copilote));
  /** Lire la banque, dans l'application Android (D109, #1004). */
  readonly banque = new LaBanque(this);
  /** Ce qu'un avertissement du Plan demande à l'écran qu'il ouvre de montrer : l'écran le prend, puis l'oublie (#548). */
  aCorriger = $state.raw<ACorriger | undefined>(undefined);
  /** La période du Plan qu'un geste d'avertissement a quittée, au rang de `history` où le Plan attend (#548, point 4). */
  private periodesQuittees = $state.raw<Array<Period | undefined>>([]);
  /** La période que le Plan reprend au retour d'un de ces gestes : il la prend, puis l'oublie. */
  periodeAuPlan = $state.raw<Period | undefined>(undefined);
  private opened: OpenedStore | undefined;

  /**
   * Cette page se sert-elle des données (#593) ? `ouverture` : pas encore su ; `protection` : elle n'a ouvert aucun
   * profil, et n'a que les écrans du verrou (#909) ; `active` : oui ; `attente` : une autre page du navigateur s'en
   * sert. Hors d'`active`, rien ne se lit ni ne s'écrit.
   */
  page = $state<'ouverture' | 'protection' | 'active' | 'attente'>('ouverture');
  /** Protéger l'appareil et l'ouvrir : ce qui passe avant tout le reste (D107). */
  readonly verrou = new Verrou(this);
  /** Par quoi cet appareil s'ouvre, et si ce qui le protège est intact (#906) ; rien tant que la page n'a ouvert aucun profil. */
  protection = $state.raw<{ par: ProfileOpener[]; etat: 'intacte' | 'abimee' | 'recente' } | undefined>(undefined);
  /** L'appareil est sans chiffrement, par choix (#983) : la page se sert de données en clair, et ne se verrouille jamais. */
  sansChiffrement = $state(false);
  /** Protéger, ou retirer le chiffrement, vient d'aboutir depuis Réglages, qui le dit tant qu'on y reste. */
  protectionChangee = $state<'' | 'faite' | 'retiree'>('');
  /** Après combien de minutes sans geste la page se verrouille ; 0 : seulement à l'ouverture. */
  delai = $state<Delai>(15);
  /** Refaire la protection : la nouvelle passkey et le nouveau code. */
  readonly refaire = new Refaire(this);
  /** Ouvert par le code, alors qu'une passkey ouvre aussi : elle est peut-être perdue. Fermée, la proposition ne revient pas avant le prochain chargement. */
  refaireProposee = $state(false);
  private refaireEcartee = false;
  private entrePages: EntrePages | undefined;
  /** Où l'on en était quand la page s'est verrouillée. */
  private quittee: { vue: View; ouverture: number; x: number; y: number; champ: Element | null } | undefined;
  /** Ce que cette page tenait ouvert a été effacé de l'appareil depuis une autre : rien ne s'y enregistre plus. */
  effaceAilleurs = $state(false);
  /** La protection de l'appareil a été retirée depuis une autre page (#983) : les données sont là, et cette page est à recharger. */
  retireeAilleurs = $state(false);
  /** Une saisie faite juste avant de fermer n'a pas pu être relue à l'ouverture de ce jeu (#908) : dit une fois. */
  abriIllisible = $state(false);
  /** La page a perdu la main avec des saisies qu'elle n'a pas pu enregistrer : le message le dit. */
  saisiesNonEnregistrees = $state(false);
  /**
   * Le navigateur a refusé d'enregistrer les dernières modifications (#594) : elles ne sont qu'en mémoire.
   * Le message le dit tant que c'est vrai ; il s'en va dès qu'un enregistrement réussit.
   */
  enregistrementRefuse = $state(false);
  /** Ce n'est qu'une attente : une autre page ne rend pas la base (`retenue`, `db.ts`). */
  enregistrementRetenu = $state<'abri' | 'page' | undefined>(undefined);
  /**
   * La page a perdu la main avec des modifications que le navigateur avait refusées (#594) : le fichier
   * qu'elle avait en mémoire, pour en enregistrer une copie. Rien n'en sera plus écrit dans le navigateur.
   */
  copieGardee = $state.raw<Uint8Array | undefined>(undefined);
  /** Les clés du jeu dont elle est, prises avec elle. */
  private clesDeLaCopieGardee: FileKey[] = [];
  /** Rien n'a pu fermer le fichier demandé : il n'a pas été enregistré, et cela se dit (#905). */
  copieImpossible = $state('');
  /** Les données ouvertes viennent d'un fichier en clair, que l'application ne peut pas effacer : dit une fois (#905). */
  fichierEnClair = $state(false);
  /** Le geste « Utiliser Tirelire ici » est en cours. */
  priseEnCours = $state(false);
  /** Les gestes en cours qui ouvrent un autre jeu : jamais en même temps que « Utiliser Tirelire ici ». */
  changementsDeJeu = $state(0);
  /** Les jeux de données que ce navigateur tient (#299), relus à chaque geste et quand la page redevient visible. */
  jeux = $state.raw<Jeu[]>([]);
  /** Le jeu que cette page montre et modifie. */
  jeu = $state<string>(PREMIER);
  /** Son nom, à partir de deux jeux ; vide quand il est seul (I4). */
  nomDuJeu: string = $derived(this.jeux.length > 1 ? (this.jeux.find((j) => j.id === this.jeu)?.nom ?? '') : '');
  /** Change quand un autre jeu s'ouvre : tout l'écran se remonte, et rien du précédent n'y reste. */
  ouverture = $state(0);
  /** Ce que Synchronisation a encore à faire dans le jeu qui vient de s'ouvrir ; elle le prend une fois. */
  suiteDeRejoindre: SuiteDeRejoindre | undefined;
  private laMain = this.mainDe(PREMIER);
  private finDeMain = $state.raw(new AbortController());
  private perte: Promise<void> | undefined;
  /** Les remplacements en cours (ouvrir, effacer, importer un fichier) : la main se rend entre deux, pas au milieu. */
  private bloc: Promise<unknown> = Promise.resolve();

  /** La main sur ce jeu : une seule page s'en sert (#593). */
  private mainDe(id: string): UneSeulePage {
    const main = new UneSeulePage(lieuDe(id).verrou);
    main.surPerte = async () => {
      // Demandée pendant qu'un jeu en remplace un autre : on ne sait qu'après si c'est celui de cette page.
      if (main !== this.laMain) await this.bloc;
      if (main === this.laMain) await this.perdreLaMain();
    };
    return main;
  }

  /**
   * S'arrête quand la page perd la main, ou s'ouvre sur un autre jeu : ce qui envoie ou reçoit l'écoute, et le lit
   * une fois, à son début.
   */
  get arret(): AbortSignal {
    return this.finDeMain.signal;
  }

  /** Ce qui s'échange s'arrête : la synchronisation, et la réponse en cours du copilote (#616). */
  private couperLesEchanges(): void {
    this.finDeMain.abort();
    this.aLire?.abandonner();
    this.conversation.interrompre();
    this.banque.interrompre();
  }

  /** Les échanges par le relais en cours : cesser de s'en servir les arrête (#224). */
  private parLeRelais = new Set<AbortController>();

  /** Le signal d'un échange par le relais : il s'arrête avec `arret`, ou quand ces échanges sont arrêtés. */
  signalDuRelais(arret: AbortSignal): { signal: AbortSignal; fini: () => void } {
    const echange = new AbortController();
    const suivre = () => echange.abort(arret.reason);
    if (arret.aborted) suivre();
    else arret.addEventListener('abort', suivre);
    this.parLeRelais.add(echange);
    return {
      signal: echange.signal,
      fini: () => {
        arret.removeEventListener('abort', suivre);
        this.parLeRelais.delete(echange);
      },
    };
  }

  /** Ceux qui attendent d'être lus comme ceux qui attendent le relais : plus rien n'en part, et aucun ne le remet en service. */
  arreterLesEchangesParLeRelais(raison?: typeof RELAIS_ARRETE): void {
    for (const echange of this.parLeRelais) echange.abort(raison);
    this.parLeRelais.clear();
  }

  /** La conversation avec le copilote (D103, #616) : elle dure le temps de la page, d'un écran à l'autre, et n'est gardée nulle part. */
  readonly conversation = new Conversation(this);

  /** Un remplacement à la fois : le suivant attend que le précédent ait installé son dépôt, ou renoncé. */
  private enBloc<T>(faire: () => Promise<T>): Promise<T> {
    const fait = this.bloc.then(faire);
    this.bloc = Promise.allSettled([this.bloc, fait]);
    return this.surveiller(fait);
  }

  /** Une écriture refusée parce qu'une autre page a enregistré depuis : celle-ci s'arrête et le dit. */
  private async surveiller<T>(fait: Promise<T>): Promise<T> {
    try {
      return await fait;
    } catch (err) {
      if (err instanceof EtatPlusRecent) this.arreter(err);
      throw err;
    }
  }

  private arreter(raison?: unknown): void {
    if (raison instanceof ProfilEfface) this.effaceAilleurs = true;
    void this.perdreLaMain().then(() => this.laMain.lacher());
    if (!(raison instanceof ProtectionRetiree)) return;
    // Il n'y a plus rien à ouvrir par la passkey ou le code : la page le dit, sans rien montrer des données, et ne se verrouille plus.
    this.retireeAilleurs = true;
    this.protection = undefined;
    this.oublierLeVerrou();
  }

  private ouvrirLeDepot(contenu?: Uint8Array | ((store: LedgerStore) => void)): Promise<OpenedStore> {
    const tenue = contenu ? this.opened?.store.instanceState() : undefined;
    return this.ouvrirUnDepot(this.jeu, contenu, tenue);
  }

  private ouvrirUnDepot(id: string, contenu?: Uint8Array | ((store: LedgerStore) => void), tenue?: ReturnType<LedgerStore['instanceState']>, convertir = false, legs?: Legs): Promise<OpenedStore> {
    const profil = profilOuvert();
    const siOuvert = <A extends unknown[]>(faire: (...a: A) => void) => (...a: A) => {
      if (this.jeu === id && profilOuvert() === profil) faire(...a);
    };
    return openStore(contenu, siOuvert((err: unknown) => this.arreter(err)), siOuvert(() => this.suivreLEnregistrement()), tenue, lieuDe(id), { convertir, surProtection: siOuvert(() => this.arreter()), legs });
  }

  /** Relit si des modifications sont refusées par le navigateur. Pendant qu'elle perd la main, la page garde ce qu'elle savait. */
  private suivreLEnregistrement(): void {
    if (this.perte) return;
    this.enregistrementRefuse = this.opened?.refuse() ?? false;
    this.enregistrementRetenu = this.opened?.retenue();
  }

  /**
   * Remplace le dépôt que la page tient par celui que `ouvrir` rend. L'ancien s'enregistre une dernière fois,
   * puis n'écrit plus : une modification faite pendant ce temps ne défait pas le remplacement (#594). Si
   * celui-ci échoue, l'ancien reprend, et cette modification s'enregistre.
   */
  private async remplacerLeDepot(ouvrir: () => Promise<OpenedStore>): Promise<OpenedStore> {
    const ancien = this.opened;
    this.conversation.interrompre();
    this.banque.interrompre();
    try {
      await this.banque.retrait; // ce qui se retire ne revient pas avec l'état que le suivant reprend
      await ancien?.suspendre();
      const suivant = await ouvrir();
      this.installerLeDepot(suivant);
      return suivant;
    } catch (err) {
      ancien?.reprendre();
      throw err;
    }
  }

  /** Ce dépôt remplace celui que la page tenait, et le brouillon de l'assistant, qui ne parlait que des données remplacées, s'en va. */
  private installerLeDepot(suivant: OpenedStore): void {
    this.aLire?.abandonner(); // l'échange qui attendait portait sur les données remplacées (#224)
    this.banque.arreterLOuverture();
    this.opened?.fermer();
    this.opened = suivant;
    this.assistant = undefined;
    this.fichierEnClair = false;
    this.conversation.effacer(); // elle ne parlait que des données remplacées
    this.suivreLEnregistrement();
    this.reload();
  }

  /**
   * La main passe à une autre page : celle-ci montre aussitôt le message, arrête ce qui s'échange,
   * enregistre ce qu'elle venait de recevoir — ou retient qu'elle ne l'a pas pu —, et ferme sa base. De ce
   * que le navigateur a refusé, elle garde le fichier, pour une copie (#594).
   */
  private perdreLaMain(): Promise<void> {
    const main = this.laMain;
    this.perte ??= (async () => {
      this.page = 'attente';
      this.ready = false;
      this.couperLesEchanges();
      await this.banque.retrait;
      await this.bloc;
      if (main !== this.laMain) return; // le jeu est déjà quitté, enregistré : la page en montre un autre
      const ouvert = this.opened;
      this.opened = undefined;
      try {
        await ouvert?.vider();
      } catch (err) {
        if (ouvert && (ouvert.refuse() || err instanceof ProtectionRetiree)) {
          this.copieGardee = ouvert.store.export();
          this.clesDeLaCopieGardee = datasetFileKeys(ouvert.store);
        }
        else this.saisiesNonEnregistrees = true;
      }
      this.enregistrementRefuse = false;
      ouvert?.fermer();
    })();
    return this.perte;
  }

  /**
   * « Utiliser Tirelire ici » (#593) : prend la main, puis ouvre l'application comme à une ouverture
   * ordinaire. Une page qui s'en est déjà servie se recharge : rien de ce qu'elle gardait ne ressort.
   */
  async utiliserIci(): Promise<void> {
    if (this.priseEnCours || this.changementsDeJeu) return;
    this.priseEnCours = true;
    // Ce qu'elle avait à enregistrer l'est avant de repartir ; sinon elle le dit d'abord, et attend un autre geste.
    const aDire = () => this.saisiesNonEnregistrees || !!this.copieGardee;
    const dejaDit = aDire();
    await this.perte;
    if (aDire() && !dejaDit) {
      this.priseEnCours = false;
      return;
    }
    if (await this.laMain.prendre()) await scellerLEtat(lieuDe(this.jeu)).catch(() => undefined);
    if (this.perte) {
      this.copieGardee = undefined; // le message l'a dit : ces modifications sont abandonnées, sans autre confirmation
      window.location.reload();
      return;
    }
    this.priseEnCours = false;
    await this.ouvrirLesDonnees();
  }

  /** La marque de l'état des données, relue à chaque changement ; vide tant que rien n'est saisi. */
  marqueDonnees: string = $derived.by(() => {
    void this.ledger;
    return this.opened ? marqueDesDonnees(this.opened.store) : '';
  });

  /**
   * Faut-il rappeler d'enregistrer une copie ? Jamais sauvegardé, dès qu'il y a des données ; sinon
   * quand elles ont changé depuis et que la sauvegarde date de plus d'une période budgétaire (#41).
   * Une synchronisation n'en dispense pas. Rend la raison, ou rien s'il n'y a rien à rappeler.
   */
  rappelSauvegarde: RaisonDuRappel | undefined = $derived(
    raisonDuRappel({ derniere: this.sauvegarde, marque: this.marqueDonnees, aujourdhui: todayISO(), debutPeriode: this.ledger.settings.periodStartDay }),
  );

  plan: Plan = $derived(computePlan(this.ledger, this.asOf));

  /**
   * Le brouillon de l'assistant (D40) : tout ce que l'assistant change tient là, à côté du projet,
   * jusqu'à sa validation. Il vit avec l'application : quitter l'assistant le garde, recharger ou
   * fermer l'application le perd ; il est vide quand aucun assistant n'est en cours.
   */
  assistant = $state<Brouillon | undefined>(undefined);

  /**
   * Change quand l'assistant reçoit un autre brouillon (un import) : l'écran de l'assistant, qui lit son
   * brouillon au montage, se remonte alors sur le nouveau, même s'il est déjà affiché (#367).
   */
  versionAssistant = $state(0);

  /**
   * L'assistant demandé : complet (`undefined`), ou ouvert sur une seule section depuis l'écran de sa
   * partie (#363). L'écran de l'assistant s'ouvre sur lui.
   */
  assistantDemande = $state<SectionAssistant | undefined>(undefined);

  /**
   * Un autre assistant que celui qui est demandé a des changements non validés : l'écran de
   * l'assistant demande d'abord de le reprendre, ou de l'abandonner pour ouvrir celui qui est demandé
   * (#363, point 7). Rien ne les remplace sans cet accord.
   */
  get choixAssistant(): boolean {
    return this.assistantPrepare && this.assistant!.section !== this.assistantDemande;
  }

  /**
   * Demande l'assistant, complet ou sur une section, et l'ouvre. Il n'y a qu'un brouillon : le même
   * assistant se reprend ; un autre qui a des changements non validés fait d'abord demander lequel
   * garder (`choixAssistant`).
   */
  demanderAssistant(section?: SectionAssistant): void {
    this.assistantDemande = section;
    this.go('wizard');
  }

  /** Reprend l'assistant en cours, au lieu de celui qui était demandé : rien n'est perdu. */
  reprendreAssistant(): void {
    this.assistantDemande = this.assistant?.section;
  }

  /** Abandonne l'assistant en cours pour ouvrir celui qui était demandé : ses changements sont perdus, rien n'est écrit dans le projet. */
  abandonnerAssistant(): void {
    this.assistant = undefined;
    this.versionAssistant++;
  }

  /** Ce que l'assistant a préparé sans le valider : un import le remplacerait (#367). */
  get assistantPrepare(): boolean {
    return !!this.assistant && !brouillonIntact(this.assistant);
  }

  /** Le refus d'un budget JSON porté par l'adresse d'ouverture (#367) : il se montre à l'ouverture, jusqu'à ce qu'on le ferme. */
  refusAdresse = $state<string | undefined>(undefined);
  /** Ce qu'un geste a refusé ou laissé d'une ventilation venue d'une version plus récente (D100). */
  avisVentilation = $state<string | undefined>(undefined);

  /**
   * Lit un budget JSON (#366) sur le projet : accepté, il ouvre l'assistant sur son résumé, avec le
   * budget posé sur le projet, dans le brouillon — rien n'est écrit dans le projet avant la
   * validation, et ce que l'assistant avait préparé est remplacé. Refusé, rien ne change.
   */
  importerBudget(texte: string): { ok: true } | { ok: false; message: string } {
    // Lu tout ou rien, au cœur, comme les commandes du cœur le lisent (#546).
    const lu = brouillonDUnBudget(this.ledger, texte);
    if (!lu.ok) return { ok: false, message: lu.message };
    this.assistant = brouillonDeLEcran(lu.brouillon);
    // Un budget importé arrive dans l'assistant complet (#367).
    this.assistantDemande = undefined;
    this.versionAssistant++;
    return { ok: true };
  }

  /**
   * L'adresse porte un budget (`#budget=` et le JSON encodé pour une adresse) : elle est lue, retirée
   * de l'adresse sans recharger la page — recharger ou revenir en arrière ne refait pas l'import —, et
   * le budget entre par l'assistant comme depuis Configuration. Rien n'est envoyé nulle part (I7).
   * Une invitation (`#rejoindre=`) se retire de même, et attend « Rejoindre » dans Synchronisation (#740).
   */
  ouvrirParAdresse(): void {
    if (typeof window === 'undefined' || this.verrouillee) return;
    const hash = window.location.hash;
    const invitation = adressePorteUneInvitation(hash);
    if (!invitation && !adressePorteUnBudget(hash)) return;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    perimerLesAdresses(); // lue : aucune des adresses données avant elle ne se relit (#785)
    if (invitation) {
      this.invitationRecue = hash;
      this.montrerLInvitation();
      return;
    }
    const lue = budgetDeLAdresse(hash);
    if ('texte' in lue && this.assistantPrepare) {
      // Un brouillon non vide : l'import le remplace, il ne se fait qu'avec l'accord de l'utilisateur.
      this.importEnAttente = lue.texte;
      return;
    }
    this.lireImportDeLAdresse('texte' in lue ? lue.texte : undefined, 'refus' in lue ? lue.refus : '');
  }

  /** Une invitation attend « Rejoindre », dans Synchronisation. */
  private montrerLInvitation(): void {
    this.switchTab('more');
    this.go('sync');
  }

  /** Un budget porté par l'adresse attend l'accord de l'utilisateur : le brouillon non validé serait remplacé (#367). */
  importEnAttente = $state<string | undefined>(undefined);

  /** L'utilisateur accepte (ou non) que le budget de l'adresse remplace ce que l'assistant avait préparé. */
  repondreImportEnAttente(accepte: boolean): void {
    const texte = this.importEnAttente;
    this.importEnAttente = undefined;
    if (accepte && texte !== undefined) this.lireImportDeLAdresse(texte, '');
  }

  /** Le budget donné dans « Importer un budget (JSON) », par un fichier, un texte collé ou l'adresse : chiffré, il s'ouvre d'abord (#905). */
  readonly budgetDonne = new FichierDonne('budget', (octets) => this.importerLeBudgetDonne(new TextDecoder().decode(octets)), () => this.clesPourOuvrir());
  /** Pourquoi le budget donné sur cet écran est refusé. */
  refusBudget = $state('');

  private importerLeBudgetDonne(texte: string): void {
    const r = this.importerBudget(texte);
    this.refusBudget = r.ok ? '' : r.message;
    if (r.ok) this.go('wizard');
  }

  private lireImportDeLAdresse(texte: string | undefined, refusDeLecture: string): void {
    if (texte !== undefined && readFileKind(texte).kind === 'sealed') {
      this.refusAdresse = undefined;
      this.switchTab('more');
      this.go('importBudget');
      // Après le rendu : l'écran d'avant, s'il était le même, oublie en partant ce qu'il tenait.
      void tick().then(() => this.budgetDonne.prendre(new TextEncoder().encode(texte)));
      return;
    }
    const r = texte !== undefined ? this.importerBudget(texte) : { ok: false as const, message: refusDeLecture };
    if (r.ok) {
      this.refusAdresse = undefined;
      this.switchTab('more');
      this.go('wizard');
    } else {
      this.refusAdresse = r.message;
    }
  }

  /** Le projet tel que l'assistant le montre : le projet, avec son brouillon dessus. Sans brouillon, le projet. */
  assistantLedger: Ledger = $derived(this.assistant ? montrer(this.ledger, this.assistant) : this.ledger);

  /** Le projet tel que la validation de l'assistant le laissera : ce qu'il montre, opérations reclassées (#761). */
  assistantValide: Ledger = $derived(this.assistant ? projetUneFoisValide(this.ledger, this.assistant, this.assistantLedger) : this.ledger);

  /** Le plan de l'assistant : ce que le projet donnerait une fois l'assistant validé. */
  assistantPlan: Plan = $derived(computePlan(this.assistantValide, this.asOf));

  /** La date de lecture est-elle le jour même ? Sinon, toute l'application lit une autre date. */
  readingToday: boolean = $derived(this.asOf === todayISO());

  /** Revenir à aujourd'hui après avoir consulté une autre date. */
  backToToday(): void {
    this.asOf = todayISO();
  }

  get store(): LedgerStore {
    if (!this.opened) throw new Error('Dépôt non ouvert');
    return this.opened.store;
  }

  /** La page tient-elle encore ce dépôt ? Après une attente, un autre jeu a pu s'ouvrir, ou d'autres données (#299). */
  tient(store: LedgerStore): boolean {
    return this.opened?.store === store;
  }

  async init(): Promise<void> {
    if (typeof window !== 'undefined') {
      veille.verrouiller = (raison) => this.verrouiller(raison);
      veille.ecouter();
      window.addEventListener('appinstalled', () => this.page === 'active' && void this.demanderPersistance());
      // Une adresse qui ne change que sa partie après « # » ne recharge pas la page.
      window.addEventListener('hashchange', () => this.ready && this.ouvrirParAdresse());
      suivreLeChamp();
      window.addEventListener('pagehide', () => void this.avantDeDisparaitre());
      // Fermer perdrait des modifications refusées (#594), ou trop grosses pour être mises à l'abri à temps
      // (#675) : le navigateur demande confirmation. Sinon, non.
      window.addEventListener('beforeunload', (e) => {
        const alAbri = this.avantDeDisparaitre();
        if (alAbri && (!this.enregistrementRefuse || this.enregistrementRetenu) && !this.copieGardee) return;
        e.preventDefault();
        e.returnValue = true;
      });
    }
    if (typeof window !== 'undefined') {
      // Une autre page a pu en créer, en renommer ou en retirer ; ou tout effacer, ce qu'elle dit aussitôt à celle-ci.
      const relire = () => (this.page === 'active' || this.page === 'attente') && void this.relireLesJeux();
      window.addEventListener('focus', relire);
      document.addEventListener('visibilitychange', () => !document.hidden && relire());
      window.addEventListener('storage', (e) => {
        const profil = profilOuvert();
        if (profil && e.newValue !== null && e.key === rangement(profil.id).effaceLocal) this.arreter(e.newValue === RETIREE ? new ProtectionRetiree() : new ProfilEfface());
      });
    }
    await this.verrou.demarrer();
  }

  /** Le jeu que cette page ouvre, parmi ceux qu'elle peut lire : ceux du profil qu'elle tient, s'il y en a un. `prefere` : celui qu'elle montrait, s'il y est encore. */
  private async choisirLeJeu(prefere?: string): Promise<void> {
    const tenus = await this.relireLesJeux();
    this.jeu = tenus.jeux.some((j) => j.id === prefere) ? prefere! : jeuAOuvrir(tenus);
    if (this.laMain.nom === lieuDe(this.jeu).verrou) return;
    this.laMain.quitter();
    this.laMain = this.mainDe(this.jeu);
  }

  /** Ouvre le jeu de cette page. `rouvert` : elle le montrait déjà, avec, dans `legs`, ce que rien n'en garde encore ; le dernier jeu ouvert de l'appareil ne change pas. */
  private async entrer(rouvert?: { legs: Legs | undefined }): Promise<void> {
    if (await this.laMain.ouvrir()) await this.enBloc(() => this.lireLesDonnees(false, rouvert));
    else this.page = 'attente';
    if (!rouvert?.legs || this.opened || this.perte) return;
    // Rien n'a pu les reprendre : la page s'arrête, le dit, et en propose une copie.
    this.perte = Promise.resolve();
    this.laMain.lacher();
    this.page = 'attente';
    this.copieGardee = rouvert.legs.octets;
    this.clesDeLaCopieGardee = clesDeLInstance(lireLInstance(rouvert.legs.instance));
  }

  /**
   * Protège ce que cet appareil garde (#908), puis ouvre, sous le profil neuf, le jeu que la page montrait, ou le dernier
   * ouvert. Lève, sans que rien n'ait changé, si c'est refusé. Un appareil déjà protégé ne l'est pas une seconde fois (`DejaProtege`).
   */
  async proteger(secrets: ProfileSecrets, nomDeLaPasskey?: string): Promise<void> {
    const fin = performance.now() + PATIENCE;
    await auPlus(this.bloc, PATIENCE);
    await this.changerDeProfil(async (tenus) => {
      await proteger(secrets, { tenus, fin, seul: true });
    }, fin);
    if (secrets.passkey) await this.retenirLaPasskey(nomDeLaPasskey);
    this.recevoirLaPasskey(secrets);
  }

  /** Ouvre l'appareil sans chiffrement (#983), sur ce qui y est déjà en clair. `choisir` : l'utilisateur vient de le demander, et son choix se retient d'abord ; lève, sans que rien n'ait changé, si c'est refusé. */
  ouvrirSansChiffrement(choisir = false): Promise<void> {
    return this.changerDeProfil(() => (choisir ? choisirSansChiffrement() : reprendreSansChiffrement()));
  }

  /**
   * Retire la protection de cet appareil (#983), une fois confirmé, puis rouvre, en clair, le jeu que la page montrait. Lève, sans
   * que rien n'ait changé, si c'est refusé.
   */
  async retirerLeChiffrement(): Promise<void> {
    const fin = performance.now() + PATIENCE;
    await auPlus(this.bloc, PATIENCE);
    const profil = profilOuvert()!;
    // Le navigateur a tout perdu : ce que la page tient s'enregistre d'abord de nouveau.
    if ((await etatDuProfil(profil.id)) === 'disparu') this.toutEnregistrerDeNouveau();
    await this.changerDeProfil(async (tenus) => {
      await retirerLeChiffrement(profil, { tenus, fin });
      this.entrePages?.dire('profil');
    }, fin);
    this.montrerLaProtection('retiree');
  }

  /** Mène à « Protection », dans Réglages, qui dit ce qui vient d'être fait. */
  montrerLaProtection(quoi: 'faite' | 'retiree'): void {
    if (!this.ready) return;
    flushSync(); // l'écran d'avant s'en va d'abord, et avec lui ce qu'il disait
    this.corriger('settings', undefined, { quoi: 'protection' });
    this.protectionChangee = quoi;
  }

  /** Une autre page a protégé l'appareil pendant que celle-ci s'y préparait : elle repart à l'écran verrouillé, sauf si elle garde de quoi faire une copie. */
  async repartirAuVerrou(): Promise<void> {
    if (this.page === 'protection') return;
    await this.perdreLaMain();
    if (!this.copieGardee && !this.saisiesNonEnregistrees) await this.enBloc(async () => this.lacherLeProfil());
  }

  /** Une protection neuve a sa marque, et le nom de la passkey si Tirelire l'a créée. Que le navigateur le refuse n'empêche rien. */
  private async retenirLaPasskey(nom?: string): Promise<void> {
    const profil = profilOuvert();
    if (profil) await retenirLaPasskey(profil, { marque: uuidv7(), ...(nom ? { nom } : {}) }).catch(() => undefined);
  }

  /** Ce qui ouvre le profil vient d'être donné : la passkey, s'il y en a une, reste en mémoire et entre dans le groupe du jeu ouvert (#927). */
  private recevoirLaPasskey(secret: { passkey?: Uint8Array } | ProfileSecret): void {
    if (!('passkey' in secret) || !secret.passkey || this.verrouillee) return;
    this.passkeyDIci.recevoir(secret.passkey);
    void this.suivreLaPasskey();
  }

  suivreLaPasskey(): Promise<void> {
    return this.passkeyDIci.suivre();
  }

  get parPasskey(): boolean {
    return !!this.protection?.par.includes('passkey');
  }

  /** La page tient-elle la passkey d'ici en mémoire ? Sinon, elle a été ouverte par le code. */
  get passkeyTenue(): boolean {
    return this.passkeyDIci.tenue;
  }

  /**
   * Ouvre le profil que ce secret désigne, et ses jeux. Lève (`ProfileRefused`) s'il n'en ouvre aucun : rien n'a changé.
   * `listeLisible` : lève aussi, le profil restant fermé, si la liste de ses jeux ne se déchiffre pas.
   */
  async ouvrirProfil(secret: ProfileSecret, { listeLisible = false } = {}): Promise<void> {
    await this.changerDeProfil(async () => {
      const profil = await ouvrirLeProfil(secret);
      if (listeLisible) await verifierLaListe(profil);
    });
    this.recevoirLaPasskey(secret);
  }

  /** `fin` : protéger, ou en retirer le chiffrement, et y renoncer à cet instant ; une page qui montrait un jeu montre ensuite le même. */
  private async changerDeProfil(changer: (tenus: string[]) => Promise<void>, fin?: number): Promise<void> {
    const aTemps = <T>(fait: Promise<T>) => (fin === undefined ? fait : auPlus(fait, Math.max(0, fin - performance.now())));
    let legs: Legs | undefined;
    let memeJeu = false;
    /** Les données restent les mêmes : ce que l'assistant avait préparé reste aussi. */
    let brouillon: Brouillon | undefined;
    await this.enBloc(async () => {
      this.couperLesEchanges();
      this.finDeMain = new AbortController();
      await aTemps(this.enregistrerAvantDePartir());
      const ancien = this.opened;
      memeJeu = fin !== undefined && this.page !== 'protection';
      if (memeJeu) brouillon = this.assistant;
      const profil = profilOuvert();
      const sans = sansChiffrement();
      try {
        await aTemps(ancien?.suspendre({ siBesoin: true }) ?? Promise.resolve());
        await changer(this.page === 'active' ? [this.laMain.nom] : []);
        // Ce qui a été saisi pendant ce temps s'enregistre dans le profil que la page quitte.
        if (profil && !sansChiffrement()) await this.enregistrerAvantDePartir();
      } catch (err) {
        if (sans) tenirSansChiffrement();
        else tenirLeProfil(profil);
        ancien?.reprendre();
        throw err;
      }
      // Hors de tout profil, il suit le jeu dans le profil qui l'a repris ; et de même le jeu qu'un profil vient de rendre en clair.
      quitterLeChamp();
      if (!profil || sansChiffrement()) legs = ancien?.leguer(lieuDe(this.jeu));
      ancien?.fermer();
      this.laMain.quitter();
      this.repartirDeRien();
      this.page = 'ouverture';
      this.jeux = [];
      await this.choisirLeJeu(memeJeu ? this.jeu : undefined);
      if (memeJeu) retenirPourLaPage(this.jeu);
      this.ouverture++;
      this.oublierLeVerrou();
      this.suivreLeProfil();
    });
    await this.entrer(memeJeu || legs ? { legs } : undefined);
    if (brouillon && this.ready) this.assistant = brouillon;
  }

  // --- Se verrouiller, et refaire la protection (#906) -----------------------------------------------------------

  /** La page avait ouvert un profil, et ne le montre plus. Tout ce qui était en cours reste en mémoire, hors de portée. */
  get verrouillee(): boolean {
    return veille.ferme;
  }

  /** Verrouille cette page. Ce qui était lancé s'achève sans rien montrer ; le copilote, lui, ne lit plus rien. */
  verrouiller(raison: Raison): void {
    const profil = profilOuvert();
    if (!profil || this.verrouillee || this.page === 'protection' || this.retireeAilleurs) return;
    const champ = document.activeElement;
    quitterLeChamp(); // enregistré comme à la fermeture, avant que rien ne soit caché
    this.passkeyDIci.oublier();
    this.arrivee.interrompre();
    this.quittee = { vue: this.view, ouverture: this.ouverture, x: window.scrollX, y: window.scrollY, champ };
    this.conversation.interrompre();
    this.banque.verrouiller();
    veille.fermer();
    this.verrou.verrouiller(raison, profil.fermee);
    if (champ instanceof HTMLElement) champ.blur();
    window.getSelection()?.removeAllRanges();
    flushSync(); // dès maintenant : le geste qui suit ne trouve plus que l'écran verrouillé
    if (window.scrollX || window.scrollY) window.scrollTo({ left: 0, top: 0, behavior: 'instant' }); // qui se montre par son début
  }

  /** « Verrouiller maintenant » : cette page, et toutes celles qui tiennent ce profil dans ce navigateur. */
  verrouillerPartout(): void {
    this.entrePages?.dire('verrouiller');
    this.verrouiller({ quoi: 'demande' });
  }

  /**
   * Ouvre la page verrouillée. Ce qui l'ouvre est ce que l'appareil garde à cet instant : une protection refaite
   * entre-temps, ou un profil effacé, valent ici aussi. Lève, la page restant verrouillée, si rien ne s'ouvre.
   */
  async rouvrir(secret: ProfileSecret): Promise<void> {
    const tenu = profilOuvert()!;
    const etat = await etatDuProfil(tenu.id);
    if (etat === 'retiré') return this.arreter(new ProtectionRetiree());
    let trouve: Profil;
    try {
      trouve = await trouverLeProfil(secret);
    } catch (err) {
      if (!(err instanceof ProfileRefused)) throw err;
      if (etat === 'effacé' && !(await lireLesProfils()).length) await this.enBloc(async () => this.lacherLeProfil());
      if (etat !== 'disparu') throw err;
      trouve = await rouvrirLeProfilTenu(tenu, secret);
    }
    if (trouve.id !== tenu.id) {
      // Un autre profil : tout ce que la page tenait du premier s'en va d'abord.
      if (etat === 'effacé') await this.enBloc(async () => this.lacherLeProfil());
      return this.ouvrirProfil(secret, { listeLisible: true });
    }
    if (trouve !== tenu) adopter(tenu, trouve);
    this.suivreLeProfil();
    // Le navigateur a tout perdu, sans qu'on l'ait demandé : ce que la page tient s'enregistre de nouveau.
    if (etat === 'disparu') this.toutEnregistrerDeNouveau();
    this.lever();
    if (this.ready) this.lireDates();
    this.recevoirLaPasskey(secret);
  }

  private toutEnregistrerDeNouveau(): void {
    this.opened?.oublierLEnregistre();
    this.opened?.reprendre();
  }

  /** L'écran revient tel qu'il était ; ce que l'adresse a porté entre-temps se lit, et ce qui attendait l'ouverture se fait. */
  private lever(): void {
    const { quittee } = this;
    this.quittee = undefined;
    veille.ouvrir();
    if (this.ready) this.ouvrirParAdresse();
    flushSync();
    if (quittee && quittee.vue === this.view && quittee.ouverture === this.ouverture) {
      if (window.scrollX !== quittee.x || window.scrollY !== quittee.y) window.scrollTo({ left: quittee.x, top: quittee.y, behavior: 'instant' });
      if (quittee.champ instanceof HTMLElement && quittee.champ !== document.body) quittee.champ.focus({ preventScroll: true });
    }
  }

  /** Rien de ce qui attendait que la page s'ouvre ne vaut plus : elle ne tient plus le même profil. */
  private oublierLeVerrou(): void {
    this.quittee = undefined;
    this.passkeyDIci.oublier();
    this.arrivee.oublier();
    this.refaire.renoncer();
    this.refaireProposee = false;
    veille.oublier();
  }

  /** Le profil n'est plus à cette page, ni rien de ce qu'elle en tenait : elle repart au premier lancement. */
  private lacherLeProfil(): void {
    this.couperLesEchanges();
    this.opened?.fermer();
    this.laMain.quitter();
    tenirLeProfil(undefined);
    this.repartirDeRien();
    this.jeux = [];
    this.effaceAilleurs = this.retireeAilleurs = false;
    this.page = 'protection';
    this.ouverture++;
    this.oublierLeVerrou();
    this.suivreLeProfil();
  }

  /** « J'ai perdu ma passkey et mon code » : efface l'appareil. Refusé, rien n'a changé, et une page verrouillée le reste. */
  effacerLAppareil(): Promise<void> {
    return this.enBloc(async () => {
      await effacerLeSeulProfil();
      if (this.verrouillee) this.lacherLeProfil();
    });
  }

  /** Relit le profil que la page tient : sa protection, et le délai, qui compte depuis le dernier geste. */
  private suivreLeProfil(): void {
    const profil = profilOuvert();
    this.protection = profil && direLaProtection(profil.fermee);
    this.sansChiffrement = sansChiffrement();
    this.delai = profil ? delaiDe(profil) : 15;
    this.passkeyDIci.verifier();
    veille.regler(profil ? this.delai : 0);
    if (this.entrePages?.profil === profil?.id) return;
    this.entrePages?.fermer();
    this.entrePages = profil && entrePages(profil.id, (message) => (message === 'verrouiller' ? this.verrouiller({ quoi: 'demande' }) : void this.relireLaProtection()));
  }

  /** Suit ce qu'une autre page a changé de la protection ou du délai. Illisible, la page garde ce qu'elle savait. */
  async relireLaProtection(): Promise<void> {
    const profil = profilOuvert();
    if (!profil) return;
    try {
      await this.surveiller(relireLeProfil(profil));
    } catch {
      return;
    }
    if (profil === profilOuvert()) this.suivreLeProfil();
  }

  /** Change le délai, ici et dans les autres pages de ce profil ; lève si le navigateur ne l'enregistre pas, et l'ancien vaut. */
  async changerLeDelai(delai: Delai): Promise<void> {
    try {
      await this.surveiller(garderLeDelai(profilOuvert()!, delai));
    } catch (err) {
      throw this.direLeRefus('le délai n’a pas changé', err);
    }
    this.suivreLeProfil();
    this.entrePages?.dire('profil');
  }

  /** La protection que l'appareil garde à cet instant. */
  async protectionGardee(): Promise<unknown> {
    const profil = profilOuvert()!;
    await this.surveiller(relireLeProfil(profil));
    this.suivreLeProfil();
    return profil.fermee;
  }

  /** Refait la protection avec ces secrets ; lève si elle a changé depuis `depart`, ou si le navigateur refuse : l'ancienne vaut alors entière. */
  async refaireLaProtection(secrets: ProfileSecrets, depart: unknown, nomDeLaPasskey?: string): Promise<void> {
    const disparu = await this.surveiller(refaireLaProtection(profilOuvert()!, secrets, depart));
    if (disparu) this.toutEnregistrerDeNouveau();
    this.refaireProposee = false;
    await this.retenirLaPasskey(nomDeLaPasskey);
    this.passkeyDIci.oublier(); // l'ancienne n'est plus celle d'ici
    this.suivreLeProfil();
    this.recevoirLaPasskey(secrets);
    if (this.ready) this.lireDates();
    this.entrePages?.dire('profil');
  }

  /** L'appareil vient de s'ouvrir par ce moyen. Par le code quand une passkey ouvre aussi : elle est peut-être perdue. */
  ouvertPar(moyen: ProfileOpener): void {
    this.refaireProposee = moyen === 'code' && !this.refaireEcartee && passkeyPossible() && this.protection?.etat === 'intacte' && this.protection.par.includes('passkey');
  }

  ecarterLaProposition(): void {
    this.refaireEcartee = true;
    this.refaireProposee = false;
  }

  /**
   * La page va disparaître (#675) : le champ qu'on n'a pas quitté l'est, puis ce qui n'est pas encore
   * enregistré est mis à l'abri. Faux si quelque chose se perdrait. Une page qui n'a pas la main n'écrit rien.
   */
  private avantDeDisparaitre(): boolean {
    if (this.page !== 'active') return true;
    quitterLeChamp();
    return this.opened?.mettreALAbri() ?? true;
  }

  private ouvrirLesDonnees(): Promise<void> {
    return this.enBloc(() => this.lireLesDonnees());
  }

  /**
   * « Ouvrir mes données » (#818, #1026) : reprend ce qui est gardé ici dans un format d'avant, l'enregistre d'un trait, et
   * ouvre le Plan. Que le navigateur refuse de l'enregistrer se dit comme ailleurs (#594), et ce qu'il gardait reste.
   */
  async ouvrirMesDonnees(): Promise<void> {
    if (this.repriseEnCours || !this.aReprendre) return;
    this.repriseEnCours = true;
    try {
      await this.enBloc(() => this.lireLesDonnees(true));
    } finally {
      this.repriseEnCours = false;
    }
  }

  /** Une copie de ces données, dans leur format, chiffrée si l'appareil est protégé : cette version l'ouvre, et les reprendra. Elle ne se date pas, puisque rien ne change ici. */
  async copierSansReprendre(): Promise<void> {
    const [bytes, from] = [this.aReprendre, this.formatDAvant];
    if (!bytes || !from) return;
    await this.remettre(nomDeLaCopie(todayISO(), `${this.nomDuJeu} ${from.format === 11 ? from.release : `format ${from.format}`}`), bytes, await this.clesPourFermer());
  }

  /** Les données d'un format refusé, telles que le navigateur les garde, chiffrées si l'appareil est protégé. */
  async copierLeRefus(): Promise<void> {
    if (this.refused) await this.remettre(nomDeLaCopie('ancien-format', this.nomDuJeu), this.refused.bytes, await this.clesPourFermer());
  }

  /** L'utilisateur a vu ce qui est dit de ses données reprises. */
  dismissReprise(): void {
    noteTakeover(this.store);
    this.lireDates();
  }

  /** Ces données ne s'ouvrent pas : d'un format d'avant, elles attendent un geste (#818, #1026) ; d'un autre, elles sont refusées. */
  private retenirLeRefus({ message, bytes, from }: OuvertureRefusee): void {
    this.formatDAvant = from;
    this.aReprendre = from && bytes;
    this.refused = this.aReprendre ? undefined : { message, bytes };
  }

  private async lireLesDonnees(convertir = false, rouvert?: { legs: Legs | undefined }): Promise<void> {
    this.page = 'active';
    void this.demanderPersistance();
    try {
      this.opened = await this.ouvrirUnDepot(this.jeu, undefined, undefined, convertir, rouvert?.legs);
      if (this.perte) return;
      this.aReprendre = undefined;
      this.abriIllisible = this.opened.abriIllisible;
      if (convertir) this.switchTab('plan');
      this.suivreLEnregistrement();
      this.reload();
      this.ready = true;
      this.ouvrirSurLAccueil();
      if (!rouvert) this.retenirCeJeu();
      this.ouvrirParAdresse();
      if (this.invitationRecue && this.view !== 'sync') this.montrerLInvitation();
      void this.suivreLaPasskey();
      // Refusée ou annulée juste avant que la page se ferme : le jeu ajouté s'en va maintenant.
      if (this.store.getLocal(CLE_JEU_D_AVANT)) setTimeout(() => this.ready && void this.quitterLeJeuAjoute('').catch(() => undefined));
    } catch (err) {
      if (err instanceof OuvertureRefusee) {
        this.retenirLeRefus(err);
        this.retenirCeJeu();
      } else {
        this.aReprendre = undefined;
        this.error = err instanceof Error ? err.message : String(err);
      }
    }
  }

  /**
   * Demande au navigateur de garder les données, sans geste de l'utilisateur : à chaque ouverture
   * tant qu'elles ne sont pas persistantes, et à l'installation, qu'il accorde plus volontiers.
   */
  async demanderPersistance(): Promise<void> {
    if (this.persistance === 'accordee') return;
    this.persistance = await demanderPersistance();
  }

  /** Après un refus : repartir d'un fichier neuf, ou de l'exemple. C'est ici seulement que l'ancien est remplacé. */
  startOver(example: boolean): Promise<void> {
    return this.enBloc(() => this.repartir(example));
  }

  private async repartir(example: boolean): Promise<void> {
    await this.remplacerLeDepot(() => this.ouvrirLeDepot(example ? (store) => ecrireLeProjet(store, exampleLedger()) : () => undefined));
    this.refused = this.error = undefined;
    this.ready = !this.perte;
    if (example) this.asOf = JOUR_DE_L_EXEMPLE;
    if (this.ready) this.ouvrirParAdresse(); // ce que l'adresse portait attendait des données qui s'ouvrent (#785)
  }

  reload(): void {
    this.ledger = this.store.load();
    // Un ordre gardé tel quel dont le choix a cessé le perd : un écart qui reviendrait se propose de nouveau (#205, points 6 et 7).
    const cesses = lapsedKeptOrders(this.ledger, this.asOf);
    if (cesses.length) {
      for (const f of cesses) this.store.upsert('plannedFlows', f);
      this.ledger = this.store.load();
    }
    this.lireLeCopilote();
    this.banque.relire();
    this.lireDates();
    // Vidée de ses données, la base n'a plus d'accueil, ni à l'écran ni au retour : le Plan prend sa place (#987, point 1).
    if (!hasUserData(this.ledger)) {
      if (this.view === 'accueil') this.view = 'plan';
      if (this.history.includes('accueil')) this.history = this.history.map((v) => (v === 'accueil' ? 'plan' : v));
    }
  }

  /** Relit le copilote renseigné. Retiré, ou à une autre adresse, la conversation s'efface ; pas prêt, rien n'y ramène. */
  private lireLeCopilote(): void {
    this.copilote = readCopilot(this.store);
    this.conversation.suivreLeReglage();
    if (this.copilotePret) return;
    const gardees = this.history.map((v, i) => ({ v, p: this.periodesQuittees[i], r: this.rapportsQuittes[i] })).filter((x) => x.v !== 'conversation');
    while (gardees.at(-1)?.v === this.view) gardees.pop();
    this.history = gardees.map((x) => x.v);
    this.periodesQuittees = gardees.map((x) => x.p);
    this.rapportsQuittes = gardees.map((x) => x.r);
    if (this.view === 'conversation' && !this.back()) this.view = this.racine;
  }

  /**
   * Le réglage du copilote vient de changer dans l'état de l'instance (D103) : le relit, et l'enregistre aussitôt.
   * Faux si le navigateur le refuse (#594) : il ne vaut que pour cette page, jusqu'à ce qu'un enregistrement aboutisse.
   */
  async garderLeCopilote(): Promise<boolean> {
    this.lireLeCopilote();
    return this.ecrireMaintenant();
  }

  /** Les données sont ouvertes et montrées : ni verrou, ni attente. */
  get montree(): boolean {
    return this.page === 'active' && this.ready && !this.verrouillee;
  }

  /** Ce qui concerne la banque vient de changer dans l'état de l'instance (D109) : comme `garderLeCopilote`. */
  async garderLaBanque(): Promise<boolean> {
    this.banque.relire();
    return this.ecrireMaintenant();
  }

  montrerLaBanque(): void {
    this.go('bank');
  }

  importerSansEcran<T>(ecrire: (suivre: { relire: () => Ledger; appliquer: (p: Patch) => Ledger }) => T): T {
    const avant = this.ledger;
    try {
      return ecrire({ relire: () => (this.reload(), this.ledger), appliquer: (p) => this.applyPatchQuiet(p) });
    } catch (err) {
      this.ledger = avant;
      throw err;
    }
  }

  /** L'application revient au premier plan : verrouillée si son délai est passé, elle ne lit rien (#1011). */
  revenirAuPremierPlan(): void {
    if (document.hidden) return this.banque.arreterLOuverture();
    if (!veille.verifier()) void this.banque.lireALOuverture();
  }

  /** Relit ce que l'instance garde à côté du fichier. */
  lireDates(): void {
    this.sauvegarde = lireSauvegarde(this.store);
    this.synchronisation = lireSynchronisation(this.store);
    this.aLaCle = hasDatasetKey(this.store);
    this.donneesDemandees = awaitingRest(this.store);
    this.demandeSansReponse = requestUnanswered(this.store);
    this.cleRemplacee = needsNewInvitation(this.store);
    this.aApprouver = needsGroup(this.store);
    this.lireLeGroupe();
    this.relais = relayAddress(this.store);
    this.sansRelais = relayDeclined(this.store);
    this.reprise = readTakeover(this.store);
  }

  /** Relit le groupe ; ce qui y est périmé s'oublie, et la suite se relit à la minute dite. */
  lireLeGroupe(): void {
    const { store } = this;
    this.groupe = groupView(store);
    this.passkeys = this.passkeyDIci.voir(store);
    clearTimeout(this.finDInvitation);
    const { invitation, request } = this.groupe;
    const fins = [...(invitation?.until !== undefined ? [invitation.until] : []), ...(request && !request.expired ? [request.at + INVITATION_LIFE_MS] : [])];
    if (fins.length) this.finDInvitation = setTimeout(() => this.tient(store) && this.lireLeGroupe(), Math.max(0, Math.min(...fins) - Date.now()) + 50);
  }

  /**
   * Confirme un geste par ce qui ouvre le profil de cette page (#925) ; lève sinon. Tout se fait sur l'appareil, et cela ne vaut que pour ce geste, sans
   * rien ouvrir ni prolonger. Une passkey reste en mémoire jusqu'au prochain verrouillage, comme à l'ouverture (#927).
   */
  async confirmer(secret: ProfileSecret): Promise<void> {
    const tenu = profilOuvert();
    if (!tenu) throw new AutreProfil();
    let trouve: Profil;
    try {
      trouve = await trouverLeProfil(secret);
    } catch (err) {
      if (!(err instanceof ProfileRefused) || (await etatDuProfil(tenu.id)) !== 'disparu') throw err;
      trouve = await rouvrirLeProfilTenu(tenu, secret);
    }
    if (trouve.id !== tenu.id || profilOuvert() !== tenu) throw new AutreProfil();
    this.recevoirLaPasskey(secret);
  }

  /** À faire avant chaque envoi : ce que l'instance tient est enregistré. Lève si le navigateur le refuse et que d'autres appareils vont en dépendre. */
  async garderAvantDEnvoyer(store: LedgerStore): Promise<void> {
    if (!this.tient(store)) throw new LectureInterrompue();
    const engage = () => this.groupe.cuts.length > 0 || this.groupe.replies.length > 0 || this.groupe.invitation?.until !== undefined || (memberList(store)?.members.length ?? 0) === 1;
    const garde = await this.opened!.flush().catch(() => false);
    if (!garde && engage()) throw new PasEnregistre();
  }

  /** Relier ce jeu sans relais, ou cesser de s'en servir (#31). */
  refuserLeRelais(): void {
    this.arreterLesEchangesParLeRelais();
    declineRelay(this.store);
    this.lireDates();
  }

  /** Fait effacer ce que le relais garde de ce jeu, avant de l'arrêter (#913) ; rien, si un autre geste l'a interrompu. */
  async effacerAuRelais(): Promise<boolean | undefined> {
    const { store, relais } = this;
    const cours = this.signalDuRelais(this.arret);
    try {
      const abouti = await eraseRelayDeposits(store, { url: relais!, beforeSending: () => this.garderAvantDEnvoyer(store) }, nomDeLAppareil(), cours.signal);
      return cours.signal.aborted || !this.tient(store) ? undefined : abouti;
    } finally {
      cours.fini();
    }
  }

  /**
   * « Rejoindre » (#925) : demande à entrer dans le jeu de l'invitation reçue, ou lève en disant pourquoi rien n'a changé. Rien ne part d'ici, et rien
   * d'autre ne change avant l'accord. `parRelais` : par le relais qu'elle porte.
   */
  rejoindre(parRelais: boolean): void {
    requestEntry(this.store, readEntryInvitation(this.invitationRecue), { name: nomDeLAppareil(), relay: parRelais });
    this.invitationRecue = '';
    this.lireDates();
  }

  /** La demande a reçu sa réponse : ce qui se voit ici suit. Refusé, le jeu qu'elle avait ajouté s'en va ; de même si un autre tient ces données depuis, et c'est lui qui s'ouvre (#965). */
  async apresLaReponse(reponse: EntryReply): Promise<void> {
    if (!reponse.accepted) {
      this.lireDates();
      const tenu = reponse.reason === 'held' ? this.jeuTenu(reponse.dataset) : undefined;
      return void (await this.quitterLeJeuAjoute(tenu ? dejaTenuDit(tenu.nom) : reponse.text, tenu));
    }
    this.store.setLocal(CLE_JEU_D_AVANT, undefined);
    this.aReapprouver = reponse.toApproveAgain.map((n) => n || 'un appareil sans nom');
    if (reponse.effect !== 'key') this.conversation.effacer();
    this.reload();
    await this.ecrireMaintenant().catch(() => undefined);
    void this.relireLesJeux();
  }

  /** Renonce à entrer : tout est comme avant la demande. Rend vrai si un autre jeu s'est rouvert, où l'écran le dit. */
  renoncerAEntrer(dit: string): Promise<boolean> {
    cancelEntryRequest(this.store);
    this.lireDates();
    return this.quitterLeJeuAjoute(dit);
  }

  /** Le jeu ouvert est celui qu'une demande avait ajouté, elle ne vaut plus, et rien n'y est : il s'en va, et celui d'avant se rouvre (#925), ou `vers`. */
  private async quitterLeJeuAjoute(dit: string, vers?: Jeu): Promise<boolean> {
    const { store, jeu } = this;
    const avant = store.getLocal(CLE_JEU_D_AVANT);
    if (!avant || currentEntryRequest(store)) return false;
    const autre = vers ?? this.jeux.find((j) => j.id === avant) ?? this.jeux.find((j) => j.id !== jeu && !j.abime);
    if (!store.isBlank() || memberList(store) || !autre) {
      store.setLocal(CLE_JEU_D_AVANT, undefined);
      return false;
    }
    await this.enBloc(async () => {
      if (this.tient(store)) await this.passerA(autre.id, { suite: { dit } });
    });
    // Resté là, il ne ferait que proposer un jeu vide : il se retire dans « Jeux de données ».
    await this.retirerJeu(jeu).catch(() => undefined);
    return true;
  }

  /** L'utilisateur a vu qui est à approuver de nouveau. */
  dismissAReapprouver(): void {
    this.aReapprouver = [];
  }

  /** Une synchronisation vient d'aboutir : elle se date, avec son moyen. Un essai qui échoue n'appelle pas ceci. */
  noteSynchronisation(moyen: Moyen): void {
    noterSynchronisation(this.store, { date: todayISO(), moyen });
    this.lireDates();
    void this.suivreLaPasskey();
  }

  /** L'utilisateur a vu qui est entré par une passkey. */
  dismissArrivees(): void {
    dismissPasskeyArrivals(this.store, this.passkeys.arrivees.map((a) => a.id));
    this.lireDates();
  }

  /** Les autres jeux du profil où ces passkeys, radiées du jeu ouvert, font encore entrer (#927). */
  async jeuxOuElleEntre(radiees: ReadonlyArray<{ id: string; name: string }>): Promise<Array<{ jeu: Jeu; noms: string[] }>> {
    const { store } = this;
    const tenus = await this.etatsTenus();
    return tenus.flatMap(({ jeu: id, etat }) => {
      const jeu = id === this.jeu ? undefined : this.jeux.find((j) => j.id === id);
      const noms = jeu ? this.passkeyDIci.encoreMembres(store, radiees, etat) : [];
      return jeu && noms.length ? [{ jeu, noms }] : [];
    });
  }

  // --- Entrer par la passkey (#927) ------------------------------------------------------------------------------

  /** Ce que chaque jeu du profil garde de son instance, sans l'ouvrir ; du jeu ouvert, son dépôt. */
  async etatsTenus(): Promise<Array<{ jeu: string; etat: HeldDataset }>> {
    await this.relireLesJeux();
    const tenus: Array<{ jeu: string; etat: HeldDataset }> = [];
    for (const { id, dataset } of this.jeux) {
      if (id === this.jeu) {
        if (this.opened) tenus.push({ jeu: id, etat: this.opened.store });
        continue;
      }
      const instance = await etatDuJeu(id);
      if (instance && dataset) tenus.push({ jeu: id, etat: { datasetId: dataset, getLocal: (c) => instance.local?.[c] } });
    }
    return tenus;
  }

  async ajouterUnJeu(): Promise<string> {
    await this.relireLesJeux();
    try {
      return await creerLeJeu({ ...nomsProposes(this.jeux), ...(await preparerUnJeu()), ouvert: this.jeu });
    } catch (err) {
      throw this.direLeRefus('le jeu de données n’a pas été créé, et rien n’a changé', err);
    } finally {
      await this.relireLesJeux();
    }
  }

  async enCoulisse<T>(id: string, faire: (ouvert: OpenedStore) => Promise<T>): Promise<T> {
    const main = new UneSeulePage(lieuDe(id).verrou);
    let ouvert: OpenedStore | undefined;
    try {
      if (!(await main.ouvrir())) throw new JeuRefuse('Ce jeu de données est ouvert dans une autre page de ce navigateur : fermez-la, puis réessayez.');
      ouvert = await openStore(undefined, undefined, undefined, undefined, lieuDe(id));
      const rendu = await faire(ouvert);
      await ouvert.vider();
      return rendu;
    } finally {
      ouvert?.fermer();
      main.quitter();
    }
  }

  async garderPourEntrer(store: LedgerStore): Promise<void> {
    if (!this.tient(store)) throw new LectureInterrompue();
    if (!(await this.opened!.flush().catch(() => false))) throw new PasEnregistre();
  }

  apresUneLecture(store: LedgerStore, lu: DepositsResult): void {
    if (!this.tient(store)) return;
    this.reload();
    this.showConflicts(lu.conflicts);
    this.noteLlm(lu);
    for (const h of lu.heard) this.noteClock(h.site, h.clockAhead);
  }

  /** Le jeu ouvert vient d'entrer dans un groupe par une passkey : ce qui se voit ici suit. */
  async apresLEntree(entree: PasskeyEntry): Promise<void> {
    if (entree.entered) {
      this.aReapprouver = entree.toApproveAgain.map((n) => n || 'un appareil sans nom');
      this.conversation.effacer();
    }
    this.reload();
    await this.ecrireMaintenant().catch(() => undefined);
  }

  /** Montre les conflits qu'une synchronisation vient de rendre. */
  showConflicts(conflicts: Conflict[]): void {
    if (conflicts.length) this.conflicts = [...this.conflicts, ...conflicts];
  }

  /** Une réception vient d'apporter ce que des LLM ont changé, ou d'en écarter des lignes : cela s'ajoute à ce qui n'est pas encore vu. */
  noteLlm({ assistants = [], setAside = 0 }: { assistants?: AssistantReceipt[]; setAside?: number }): void {
    if (assistants.length || setAside) this.llmRecu = { receipts: addReceipts(this.llmRecu.receipts, assistants), setAside: this.llmRecu.setAside + setAside };
  }

  /** L'utilisateur l'a vu. */
  dismissLlm(): void {
    this.llmRecu = RIEN_D_UN_LLM;
  }

  /**
   * Montre des conflits avant que l'échange n'écrive (#224) : aboutit à « Continuer », échoue si l'échange
   * s'interrompt ou si les données changent. Une seule lecture à la fois : un échange de plus arrête celui qui attendait.
   */
  montrerAvantDEcrire(aVoir: ConflictsToSee, signal?: AbortSignal): Promise<void> {
    this.aLire?.abandonner();
    return new Promise((lu, interrompu) => {
      const finir = (suite: () => void) => () => {
        if (this.aLire !== lecture) return;
        signal?.removeEventListener('abort', lecture.abandonner);
        this.aLire = undefined;
        suite();
      };
      const lecture: LectureAFaire = { ...aVoir, continuer: finir(lu), abandonner: finir(() => interrompu(new LectureInterrompue())) };
      this.aLire = lecture;
      signal?.addEventListener('abort', lecture.abandonner);
    });
  }

  /** L'écran qui a lancé l'échange n'est plus là : ce qu'il a donné se dit dans Synchronisation, si elle est affichée. */
  direLaFin(dit: string): void {
    if (this.view === 'sync') this.finDeLEchange = dit;
  }

  /** L'utilisateur a vu un conflit. */
  dismissConflict(id: string): void {
    this.conflicts = this.conflicts.filter((c) => c.id !== id);
  }

  /** Un échange avec `site` vient d'aboutir : son heure se signale si elle est très en avance, et ne se signale plus sinon. */
  noteClock(site: string, clockAhead: ClockAhead | undefined): void {
    this.clocksAhead = signauxApres(this.clocksAhead, site, clockAhead);
  }

  /** L'utilisateur a vu le signal d'un appareil en avance. */
  dismissClockAhead(site: string): void {
    this.noteClock(site, undefined);
  }

  upsert<K extends LedgerKey>(key: K, row: Ledger[K][number]): void {
    this.store.upsert(key, row);
    this.reload();
  }

  remove(key: LedgerKey, id: string): void {
    this.store.remove(key, id);
    this.reload();
  }

  setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.store.setSetting(key, value);
    this.reload();
  }

  /**
   * Ouvre l'assistant demandé, complet ou sur une section (#363) : reprend son brouillon s'il y a déjà
   * quelque chose de préparé, sinon repart du projet tel qu'il est (D43 : son état d'ouverture, projet
   * vierge ou non, se relit alors). Un brouillon préparé par un autre assistant ne se remplace pas ici :
   * `demanderAssistant` a d'abord demandé lequel garder.
   */
  ouvrirAssistant(): Brouillon {
    if (!this.assistant || brouillonIntact(this.assistant)) this.assistant = nouveauBrouillon(this.ledger, this.assistantDemande);
    return this.assistant;
  }

  /** L'écriture de l'assistant : dans son brouillon, jamais dans le projet. */
  assistantUpsert<K extends LedgerKey>(key: K, row: Ledger[K][number]): void {
    ecrireDansLeBrouillon(this.brouillonOuvert(), key, row);
  }

  /** Le retrait de l'assistant : dans son brouillon, jamais dans le projet. */
  assistantRemove(key: LedgerKey, id: string): void {
    retirerDuBrouillon(this.brouillonOuvert(), this.ledger, key, id);
  }

  /** Le réglage de l'assistant : dans son brouillon, jamais dans le projet. */
  assistantSetSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
    reglerDansLeBrouillon(this.brouillonOuvert(), key, value);
  }

  private brouillonOuvert(): Brouillon {
    if (!this.assistant) throw new Error('Aucun assistant n’est ouvert : rien ne s’écrit dans le projet à sa place.');
    return this.assistant;
  }

  /**
   * Valide l'assistant : ce qu'il montre entre dans le projet, tout en une fois, puis son brouillon
   * se vide. Si une écriture est refusée, l'erreur remonte et le brouillon reste : valider de nouveau
   * écrit ce qui manque (`brouillon.ts`).
   */
  validerAssistant(): void {
    const brouillon = this.assistant;
    if (!brouillon) return;
    try {
      validerLeBrouillon(this.store, this.ledger, brouillon);
      this.direLesLaissees();
    } finally {
      this.reload();
    }
    this.assistant = undefined;
  }

  newId(): string {
    return uuidv7();
  }

  /** Le compte dont un autre écran a demandé d'ouvrir le formulaire, pour saisir son solde (#535) ; l'écran Comptes le prend. */
  compteASaisir = $state<string | undefined>(undefined);

  /** Mène au formulaire d'un compte au solde inconnu, depuis la proposition de saisir son solde (#535, point 3). */
  saisirSoldeDuCompte(accountId: string): void {
    this.compteASaisir = accountId;
    this.go('accounts');
  }

  /** Mène au panneau d'un compte, depuis « À ajuster » (#12, point 11). */
  ouvrirLeCompte(accountId: string): void {
    this.aCorriger = { quoi: 'compte', id: accountId };
    this.go('accounts');
    window.scrollTo(0, 0);
  }

  /** Change d'onglet principal : repart d'une pile vide (nouveau contexte de navigation). */
  switchTab(view: View, voulu?: { lecture?: Lecture; patron?: string; bloc?: string }): void {
    // Toucher l'onglet Bilan à la racine d'une lecture ne la rouvre pas : la durée lue et les lignes dépliées restent.
    if (view === 'review' && !voulu && !this.history.length && this.view === 'review') return;
    // `voulu` : le bilan que l'accueil nomme (#987), quel que soit celui que l'appareil ouvrirait.
    const bilan = view === 'review' ? (voulu ?? this.bilanAOuvrir()) : undefined;
    this.nonClassees = this.operationsDuGroupe = undefined;
    this.bilanAuRetour = undefined;
    this.history = [];
    this.periodesQuittees = [];
    this.rapportsQuittes = [];
    if (bilan) {
      this.bilanOuvert++;
      this.groupeDuBilan = undefined;
      this.rapport = bilan.patron ? { patron: bilan.patron, ...(voulu?.bloc ? { bloc: voulu.bloc } : {}) } : {};
      if (bilan.lecture) this.lecture = bilan.lecture;
      view = bilan.lecture ? 'review' : 'report';
    }
    this.view = view;
  }

  /**
   * Ce que l'onglet Bilan affiche à son ouverture (#895, point 5) : le bilan désigné, à défaut le dernier choisi,
   * à défaut, ou s'il n'existe plus, le Rapport général (ni lecture, ni patron nommé).
   */
  private bilanAOuvrir(): { lecture?: Lecture; patron?: string } {
    if (!this.ready) return {};
    const patrons = new Set(reportPatterns(this.ledger).map((p) => p.id));
    for (const repere of [OUVERTURE, DERNIER]) {
      const garde = lireRepere(cleDuRepere(this.jeu, repere));
      const lecture = lectureRetenue(garde);
      if (lecture) return { lecture };
      if (garde && patrons.has(garde)) return { patron: garde };
    }
    return {};
  }

  /** Mène, depuis un avertissement du Plan, à l'écran qui le corrige, ouvert sur ce qu'il nomme (#548) ; le retour ramène à `periode`. Rien ne s'écrit (I10). */
  corriger(view: View, periode?: Period, cible?: ACorriger): void {
    this.aCorriger = cible;
    this.go(view, periode);
    window.scrollTo(0, 0);
  }

  /** L'écran affiché a-t-il été ouvert par un avertissement du Plan (#548, point 4) ? */
  get ouvertDuPlan(): boolean {
    return this.history.length > 0 && !!this.periodesQuittees[this.history.length - 1];
  }

  /** Ouvre une vue en gardant trace de la précédente pour le retour, et de la période du Plan quittée quand elle se retrouve. */
  go(view: View, periode?: Period): void {
    if (view === this.view) return;
    const quittees = this.periodesQuittees.slice(0, this.history.length);
    quittees[this.history.length] = periode;
    this.periodesQuittees = quittees;
    const rapports = this.rapportsQuittes.slice(0, this.history.length);
    rapports[this.history.length] = this.view === 'report' ? this.rapport : undefined;
    this.rapportsQuittes = rapports;
    this.history = [...this.history, this.view];
    this.view = view;
  }

  /** Passe d'un écran à l'autre des deux qui se rejoignent (#616) : y revient si l'on en vient, sinon l'ouvre. */
  rejoindreEcran(view: View): void {
    if (this.history.at(-1) === view) this.back();
    else this.go(view);
  }

  /**
   * Revient à la vue précédente s'il y en a une. Renvoie `false` quand la pile est
   * vide (on est à la racine d'un onglet) : c'est à l'appelant de décider, par
   * exemple quitter l'application sur le geste Android.
   */
  back(): boolean {
    const rest = this.history.slice(0, -1);
    const previous = this.history.at(-1);
    if (previous === undefined) return false;
    if (this.view === 'operations' && (previous === 'review' || previous === 'report')) this.nonClassees = this.operationsDuGroupe = undefined;
    this.periodeAuPlan = previous === 'plan' ? this.periodesQuittees[rest.length] : undefined;
    this.periodesQuittees = this.periodesQuittees.slice(0, rest.length);
    this.rapport = (previous === 'report' && this.rapportsQuittes[rest.length]) || this.rapport;
    this.rapportsQuittes = this.rapportsQuittes.slice(0, rest.length);
    this.history = rest;
    this.view = previous;
    return true;
  }

  /** L'écran où l'application s'ouvre, et d'où le retour sort (#987) : l'accueil quand la base porte des données. */
  get racine(): View {
    return this.porteDesDonnees ? 'accueil' : 'plan';
  }

  /** Une base qui porte des données s'ouvre sur l'accueil (#987, point 1). */
  private ouvrirSurLAccueil(): void {
    if (this.view === 'plan' && !this.history.length && this.porteDesDonnees) this.view = 'accueil';
  }

  /**
   * Combien de retours séparent l'écran affiché de la sortie (#658) : ceux de la pile, puis celui qui ramène
   * à la racine depuis celle d'un onglet. Aucun tant qu'aucun écran n'est affiché.
   */
  get profondeur(): number {
    if (this.page !== 'active' || !this.ready) return 0;
    return this.history.length + ((this.history[0] ?? this.view) === this.racine ? 0 : 1);
  }

  /**
   * Le retour du téléphone ou du navigateur (#658) : celui de l'application ; à la racine d'un onglet, l'écran où
   * elle s'ouvre. Faux quand il n'y a plus rien à remonter.
   */
  retourner(): boolean {
    if (this.back()) return true;
    if (this.view === this.racine) return false;
    this.switchTab(this.racine);
    return true;
  }

  /** Écrit un patch (opérations + ventilations) d'un seul coup ; faux si le dépôt le refuse (`avisVentilation`). */
  applyPatch(patch: Patch): boolean {
    return this.applyEcriture(patch);
  }

  /**
   * Écrit ce qu'un geste du cœur compose (`Ecriture`, #527), puis relit. Une ventilation d'une version plus récente ne se
   * redécoupe pas ici (D100) : le geste qui le ferait n'écrit rien, rend faux, et l'avis le dit.
   */
  applyEcriture(e: Ecriture): boolean {
    this.avisVentilation = undefined;
    try {
      if (writeEcriture(this.store, e)) this.reload();
      this.direLesLaissees();
      return true;
    } catch (err) {
      if (!(err instanceof VentilationProtegee)) throw err;
      this.avisVentilation = err.message;
      return false;
    }
  }

  /**
   * Le geste qui classe un groupe d'opérations semblables (#989, #990) : écrit la proposition montrée, ou rien,
   * et relit. `undefined` quand le dépôt le refuse (`avisVentilation`).
   */
  classerSemblables(demande: GroupClassificationRequest, vu: GroupClassification): ReturnType<typeof validateGroupClassification> | undefined {
    return this.ecrireLaProposition(() => validateGroupClassification(this.store, demande, vu));
  }

  /** De même, la modification montrée d'un automatisme (#1013). */
  modifierUnAutomatisme(demande: AutomationEditRequest, vu: AutomationEdit): ReturnType<typeof validateAutomationEdit> | undefined {
    return this.ecrireLaProposition(() => validateAutomationEdit(this.store, demande, vu));
  }

  /** De même, l'action montrée sur des opérations sélectionnées (#1023, #1024). */
  appliquerAuxOperations(demande: OperationsActionRequest, vu: OperationsAction): ReturnType<typeof validateOperationsAction> | undefined {
    return this.ecrireLaProposition(() => validateOperationsAction(this.store, demande, vu));
  }

  /**
   * Renommer (#1038) : ce que `libeller` écrit, sur le fichier tel qu'il est, si cela fait encore ce qui a été montré ;
   * sinon rien ne s'écrit, et le refus le dit.
   */
  renommer(demande: LabelRequest, vu: LabelChange): LabelChange | Refused {
    const frais = labelOperations(this.store.load(), demande);
    if (!frais.ok || JSON.stringify(frais.operations) !== JSON.stringify(vu.operations)) {
      this.reload();
      return frais.ok ? PROPOSAL_CHANGED : frais;
    }
    this.applyEcriture(frais.ecriture);
    return frais;
  }

  private ecrireLaProposition<T>(valider: () => T): T | undefined {
    this.avisVentilation = undefined;
    try {
      const r = valider();
      this.reload();
      this.direLesLaissees();
      return r;
    } catch (err) {
      if (!(err instanceof VentilationProtegee)) throw err;
      this.avisVentilation = err.message;
      return undefined;
    }
  }

  /** Applique un patch sans recharger (pour enchaîner), puis rend le grand livre relu. */
  applyPatchQuiet(patch: Patch): Ledger {
    writeEcriture(this.store, patch);
    this.direLesLaissees();
    this.ledger = this.store.load();
    return this.ledger;
  }

  /** Dit combien d'opérations le geste a laissées telles quelles, leur ventilation venant d'une version plus récente (D100). */
  direLesLaissees(): void {
    const n = this.store.laissees.size;
    if (!n) return;
    this.avisVentilation = direLaissees(n);
    this.store.laissees.clear();
  }

  /**
   * Accepte, tel quel ou modifié, le lissage d'un manque (#184) : la saisie divisée en parts datées,
   * puis la réponse qui la désigne. Rend le message d'une saisie refusée, sinon rien.
   */
  acceptSmoothing(needId: string, dueDate: string, parts: SmoothingPart[]): string | undefined {
    let w: ReturnType<typeof smoothingAnswer>;
    try {
      w = smoothingAnswer(this.ledger, needId, dueDate, parts);
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
    writeSmoothingAnswer(this.store, w);
    this.reload();
    return undefined;
  }

  /** Refuse de lisser le manque d'une échéance (#184) : la réponse s'enregistre, sans opération. */
  refuseSmoothing(needId: string, dueDate: string): void {
    this.upsert('shortfallAnswers', refusalAnswer(needId, dueDate));
  }

  /** Retire le lissage décidé, ou revient sur le refus (#184) : la proposition revient. */
  withdrawAnswer(answerId: string): void {
    const w = withdrawnAnswer(this.ledger, answerId);
    writeWithdrawnAnswer(this.store, w);
    this.reload();
  }

  /** Répond à une proposition d'ajustement par l'un des gestes qu'elle offre (#570) : ce qu'il en est dit, ou le message du refus. */
  repondreProposition(key: string, gesture: AdjustmentGesture, target?: number, destination?: string | null): { message?: string; erreur?: string } {
    return this.ajuster(() => {
      const r = answerAdjustment(this.ledger, this.asOf, key, gesture, target, destination);
      writeAdjustmentReply(this.store, r);
      return r.message;
    });
  }

  /** Accepte ensemble les propositions cochées (#632), telles que la simulation les montre. */
  accepterPropositions(keys: string[]): { message?: string; erreur?: string } {
    return this.ajuster(() => {
      const a = acceptAdjustments(this.ledger, this.asOf, keys);
      writeAdjustments(this.store, a);
      return a.message;
    });
  }

  private ajuster(ecrire: () => string | undefined): { message?: string; erreur?: string } {
    let message: string | undefined;
    try {
      message = ecrire();
    } catch (err) {
      return { erreur: err instanceof Error ? err.message : String(err) };
    }
    this.reload();
    return message === undefined ? {} : { message };
  }

  /** Charge le jeu d'exemple de l'analyse (remplace les données courantes). */
  async loadExample(): Promise<void> {
    await this.replaceWith(exampleLedger());
    this.asOf = JOUR_DE_L_EXEMPLE;
  }

  /**
   * Remplace le dépôt par un grand livre complet (l'exemple, un jeu de démonstration). Le navigateur le
   * refuse : ce qu'il gardait reste, le grand livre est à l'écran, et le message dit qu'il n'est pas enregistré (#594).
   */
  replaceWith(l: Ledger): Promise<void> {
    return this.enBloc(() => this.remplacerPar(l));
  }

  private async remplacerPar(l: Ledger): Promise<void> {
    await this.remplacerLeDepot(() => this.ouvrirLeDepot((store) => ecrireLeProjet(store, l)));
  }

  /** Efface tout, copilote (D103) et banque (D109) compris, sans requête, et repart d'un dépôt vide. Le navigateur le refuse : rien n'est effacé, et l'erreur `EnregistrementRefuse` le dit. */
  eraseAll(): Promise<void> {
    return this.enBloc(() => this.toutEffacer());
  }

  private async toutEffacer(): Promise<void> {
    await this.remplacerLeDepot(async () => {
      try {
        const instance = this.opened?.store.instanceState();
        await eraseStore(instance && instanceWithoutBanking(instanceWithoutCopilot(instance)), lieuDe(this.jeu));
      } catch (err) {
        throw this.direLeRefus('rien n’a été effacé', err);
      }
      this.opened?.oublierLEnregistre(); // si l'ouverture qui suit échoue, l'écran garde ces données : elles s'enregistrent de nouveau
      return this.ouvrirLeDepot();
    });
    this.banque.effacer();
  }

  /** Écrit aussitôt ce qui attendait de l'être, avant de recharger la page (#142) ; faux si le navigateur le refuse (#594). Un remplacement en cours s'achève d'abord. */
  async ecrireMaintenant(): Promise<boolean> {
    await this.bloc;
    return this.opened ? this.surveiller(this.opened.flush()) : true;
  }

  /** Export du fichier SQLite, tel qu'il est en mémoire : il n'attend rien du stockage du navigateur (#594). */
  async exportBytes(): Promise<Uint8Array> {
    return this.store.export();
  }

  /** Les clés de fichier de l'appareil, d'après la protection qu'il garde à cet instant ; s'il ne répond pas, d'après celle que la page connaît (#906). */
  private async clesDeLAppareil(): Promise<FileKey[]> {
    await auPlus(this.relireLaProtection(), RELECTURE).catch(() => undefined);
    return clesDuProfilPourFermer();
  }

  /** Ce qui ferme un fichier du jeu de cette page : le code et la passkey de l'appareil, et la clé du jeu s'il en a une (#905). */
  async clesPourFermer(): Promise<FileKey[]> {
    const { opened } = this;
    const duJeu = opened ? datasetFileKeys(opened.store) : ((await this.relireLesJeux()).jeux.find((j) => j.id === this.jeu)?.cles ?? []);
    return [...(await this.clesDeLAppareil()), ...duJeu];
  }

  /** Tout ce que la page tient qui peut ouvrir un fichier : les clés de fichier du profil, et la clé de chaque jeu. */
  async clesPourOuvrir(): Promise<FileKey[]> {
    const { jeux } = await this.relireLesJeux();
    return [...clesDuProfilPourOuvrir(), ...jeux.flatMap((j) => j.clesDOuverture ?? [])];
  }

  /**
   * Remet un fichier à l'utilisateur, chiffré ; en clair, tel quel, si cette page est sans chiffrement par choix (#983). Rend faux, en le
   * disant à l'écran, si rien ne peut le fermer : sous un profil, il ne sort jamais en clair.
   */
  async remettre(nom: string, octets: Uint8Array, cles: readonly FileKey[]): Promise<boolean> {
    this.copieImpossible = '';
    try {
      await (sansChiffrement() ? enregistrerEnClair(nom, octets) : enregistrerChiffre(nom, octets, cles));
      return true;
    } catch (err) {
      if (!(err instanceof SealedFileRefused)) throw err;
      this.copieImpossible = err.message;
      return false;
    }
  }

  /**
   * Remet à l'utilisateur une copie du fichier : sa sauvegarde (C5), qui se réimporte dans Réglages.
   * Chiffrée (D107), sauf sans chiffrement (#983) ; si rien ne peut la fermer, rien n'est remis ni daté, et elle rend faux.
   * Elle se date aussitôt, avec la marque des données qu'elle porte : le rappel disparaît. Une page qui a
   * perdu la main la fait de ce qu'elle a gardé (#594), sans la dater : elle n'écrit plus rien.
   */
  async saveBackup(): Promise<boolean> {
    const nom = nomDeLaCopie(this.asOf, this.nomDuJeu);
    const deLAppareil = await this.clesDeLAppareil();
    if (this.copieGardee) return this.remettre(nom, this.copieGardee, [...deLAppareil, ...this.clesDeLaCopieGardee]);
    const bytes = await this.exportBytes();
    const { store } = this;
    const marque = marqueDesDonnees(store);
    if (!(await this.remettre(nom, bytes, [...deLAppareil, ...datasetFileKeys(store)]))) return false;
    if (store !== this.opened?.store) return true; // un autre jeu s'est ouvert, ou la main est passée : rien ne s'y date
    noterSauvegarde(store, { date: todayISO(), marque });
    this.lireDates();
    return true;
  }

  /**
   * Remplace la base par un fichier SQLite importé. Le fichier est ouvert avant que rien ne soit
   * remplacé : refusé (autre format), les données courantes restent telles quelles. Rend faux si le
   * navigateur ne l'a pas enregistré : le fichier est ouvert, et le message dit qu'il n'est pas enregistré (#594).
   * `enClair` : l'utilisateur l'a donné en clair, et l'application le dit une fois les données ouvertes (#905), sauf sans chiffrement, où tout l'est (#983).
   */
  async importFile(bytes: Uint8Array, enClair = false): Promise<boolean> {
    const enregistre = await this.enBloc(() => this.remplacerParLeFichier(bytes));
    this.fichierEnClair = enClair && !this.sansChiffrement;
    return enregistre;
  }

  private async remplacerParLeFichier(bytes: Uint8Array): Promise<boolean> {
    // Refusé, c'est l'ouverture qui le dit.
    const tenu = this.jeux.length > 1 ? (await this.lireUnFichierDonne(bytes).catch(() => undefined))?.tenu : undefined;
    if (tenu && tenu.id !== this.jeu) throw new DejaTenu(tenu);
    const suivant = await this.remplacerLeDepot(() => this.ouvrirLeDepot(bytes));
    return !suivant.refuse();
  }

  // --- Plusieurs jeux de données (#299) ------------------------------------------------------------------------

  /** Relit la liste. Le jeu ouvert y est tel que la page le tient, plus à jour que l'enregistré. */
  async relireLesJeux(): Promise<Tenus> {
    let tenus: Tenus;
    try {
      tenus = await lireLesJeux();
    } catch (err) {
      if (err instanceof ProfilEfface || err instanceof ProtectionRetiree) this.arreter(err);
      // L'ouverture dira ce qui ne va pas ; d'une liste qui ne se déchiffre pas, aucun jeu ne se montre (#908).
      tenus = { jeux: this.jeux.length || err instanceof ProfileRefused ? this.jeux : [{ id: PREMIER, nom: '' }] };
    }
    tenus.jeux = tenus.jeux.map((j) => (j.id === this.jeu ? { ...j, ...this.tenuIci() } : j));
    this.jeux = tenus.jeux;
    return tenus;
  }

  /** Ce que la liste dit du jeu ouvert, lu dans son dépôt ; rien si la page se ferme. */
  private tenuIci(): Partial<Jeu> {
    const store = this.opened?.store;
    try {
      // Ouvert, il n'est pas abîmé : ce qui le disait est remplacé, ou le sera dès que le navigateur l'enregistre.
      return store ? { abime: undefined, dataset: store.datasetId, attend: store.isBlank() ? requestedDataset(store) : undefined, sauvegarde: lireSauvegarde(store), synchronisation: lireSynchronisation(store), cles: datasetFileKeys(store), clesDOuverture: datasetOpeningKeys(store) } : {};
    } catch {
      return {};
    }
  }

  /** Les identités des autres jeux tenus : ce qu'une invitation ou un fichier peut désigner. */
  get autresIdentites(): string[] {
    return this.jeux.flatMap((j) => (j.id !== this.jeu && j.dataset ? [j.dataset] : []));
  }

  /** Le jeu tenu qui porte cette identité. */
  jeuTenu(dataset: string): Jeu | undefined {
    return this.jeux.find((j) => (j.id === this.jeu && this.opened ? this.opened.store.datasetId : j.dataset) === dataset);
  }

  /** La page rechargée, puis le prochain lancement, retrouvent ce jeu. Que le navigateur le refuse n'empêche rien. */
  private retenirCeJeu(): void {
    const { jeu } = this;
    void this.relireLesJeux()
      .then((tenus) => retenirLeJeu(jeu, tenus))
      .catch(() => undefined);
  }

  /** Ce qu'un fichier que l'utilisateur donne est pour cette page, sans rien changer : `tenu`, le jeu déjà tenu dont il est ; `previous`, le format d'avant dont il est (#818, #1026). Lève s'il est refusé. */
  async lireUnFichierDonne(bytes: Uint8Array): Promise<{ effet: FileEffect; tenu?: Jeu | undefined; previous?: FormerFormat | undefined }> {
    await this.relireLesJeux();
    return lireUnFichier(bytes, (f) => ({
      effet: this.opened ? fileEffect(this.opened.store, f) : 'other',
      tenu: f.datasetIdDrawn ? undefined : this.jeuTenu(f.datasetId),
      previous: f.convertedFrom,
    }));
  }

  /** Un autre jeu, encore vierge, qui demande déjà à entrer dans celui-là (#965). */
  jeuQuiAttend(dataset: string): Jeu | undefined {
    return this.jeux.find((j) => j.id !== this.jeu && j.attend === dataset);
  }

  /** Ce qu'une invitation pour ce jeu fera ici. */
  effetDInvitation(dataset: string): InvitationEffect {
    return datasetEffect(this.store, dataset, this.autresIdentites, this.jeuQuiAttend(dataset) ? [dataset] : []);
  }

  /** Un autre jeu de la page tient-il celui-là, à cet instant ? Il a pu arriver depuis que l'on a demandé à y entrer (#965). */
  tenuAilleurs = async (dataset: string): Promise<boolean> => {
    await this.relireLesJeux();
    return this.autresIdentites.includes(dataset);
  };

  /** L'assistant a des changements non validés : quitter ce jeu les abandonne, avec l'accord de l'utilisateur. */
  private accordPourPartir(): boolean {
    return this.page !== 'active' || !this.assistantPrepare || confirm('L’assistant a des changements que vous n’avez pas validés. Ouvrir un autre jeu de données les abandonne. Continuer ?');
  }

  /**
   * Ouvre un autre jeu dans cette page. Rend faux si l'utilisateur renonce ; lève, la page restant où elle est, si
   * ce qui est saisi ne s'enregistre pas ou si l'autre jeu ne se lit pas. Un jeu dont le format est refusé
   * s'ouvre sur ce refus ; celui dont une autre page se sert, sur « déjà ouvert ailleurs ».
   */
  ouvrirJeu(id: string): Promise<boolean> {
    return this.changerDeJeu(async () => {
      if (this.perte) {
        // La page a perdu la main : ce qu'elle n'a pas pu enregistrer se dit d'abord, et attend un autre geste.
        const aDire = () => this.saisiesNonEnregistrees || !!this.copieGardee;
        const dejaDit = aDire();
        await this.perte;
        if (aDire() && !dejaDit) return false;
      }
      await this.enBloc(() => this.passerA(id));
      return true;
    });
  }

  /**
   * Un geste qui ouvre un autre jeu : rend faux, sans rien faire, si l'utilisateur renonce, ou si « Utiliser
   * Tirelire ici » est en cours. Et celui-ci ne part pas tant qu'il dure : il prendrait la main sur le nouveau jeu,
   * et rouvrirait ses données par-dessus ce qu'on y saisit.
   */
  private async changerDeJeu(geste: () => Promise<boolean>): Promise<boolean> {
    if (this.priseEnCours || !this.accordPourPartir()) return false;
    this.changementsDeJeu++;
    try {
      return await geste();
    } finally {
      this.changementsDeJeu--;
    }
  }

  /** Ce qu'un geste refusé dit : le refus lui-même s'il dit déjà quoi faire, sinon que le navigateur n'a pas pu écrire (`quoi`). */
  private direLeRefus(quoi: string, err: unknown): unknown {
    return [JeuRefuse, EtatPlusRecent, ProfileRefused, AutresPagesOuvertes].some((c) => err instanceof c) ? err : new EnregistrementRefuse(quoi, err);
  }

  /** Enregistre ce que le jeu ouvert n'a pas encore enregistré, le champ qu'on n'a pas quitté compris ; lève si le navigateur le refuse. */
  private async enregistrerAvantDePartir(): Promise<void> {
    if (!this.opened) return;
    quitterLeChamp();
    this.banque.interrompre();
    await this.banque.retrait;
    try {
      await this.opened?.vider();
    } catch (err) {
      throw this.direLeRefus('vos dernières modifications ne sont pas enregistrées, et ce jeu de données reste ouvert', err);
    }
  }

  /**
   * Le jeu ouvert laisse la place à `id`. Rien ne change avant que tout soit prêt : l'ancien enregistré, la main
   * prise sur le nouveau, son dépôt ouvert et `preparer` accepté. `suite` : ce que Synchronisation a à y faire.
   */
  private async passerA(id: string, { preparer, suite, invitation }: { preparer?: (store: LedgerStore) => void; suite?: SuiteDeRejoindre; invitation?: string } = {}): Promise<void> {
    if (id === this.jeu && this.page === 'active') return;
    // Une synchronisation en cours s'arrête, avant le dernier enregistrement.
    this.couperLesEchanges();
    this.finDeMain = new AbortController();
    await this.enregistrerAvantDePartir();
    const main = this.mainDe(id);
    const libre = await main.ouvrir();
    let ouvert: OpenedStore | undefined;
    let refus: OuvertureRefusee | undefined;
    try {
      if (libre) {
        try {
          ouvert = await this.ouvrirUnDepot(id);
          preparer?.(ouvert.store);
        } catch (err) {
          if (err instanceof JeuRetire) throw new JeuRefuse(err.message);
          if (!(err instanceof OuvertureRefusee) || preparer) throw err;
          refus = err;
        }
      }
      await this.enregistrerAvantDePartir();
    } catch (err) {
      ouvert?.fermer();
      main.quitter();
      void this.relireLesJeux();
      throw err;
    }
    this.opened?.fermer();
    this.laMain.quitter();
    this.laMain = main;
    this.jeu = id;
    this.repartirDeRien();
    this.opened = ouvert;
    if (!libre) {
      this.page = 'attente';
      this.invitationRecue = invitation ?? ''; // elle attend que ce jeu serve ici
    } else {
      this.page = 'active';
      if (refus) this.retenirLeRefus(refus);
      if (ouvert) {
        this.abriIllisible = ouvert.abriIllisible;
        this.suivreLEnregistrement();
        this.reload();
        this.ready = true;
        this.ouvrirSurLAccueil();
        this.suiteDeRejoindre = suite;
        if (suite && (suite.dit !== '' || suite.offre)) this.montrerLInvitation();
        this.ouvrirParAdresse(); // ce que l'adresse portait attendait encore un jeu ouvert
        void this.suivreLaPasskey();
      }
    }
    this.ouverture++;
    this.retenirCeJeu();
    flushSync(); // l'écran du jeu quitté s'en va aussitôt : rien de ce qu'il attendait ne s'écrit dans celui-ci
  }

  /** Tout ce que la page gardait du jeu qu'elle quitte s'en va : le suivant s'ouvre sur le Plan, à la date du jour. */
  private repartirDeRien(): void {
    this.perte = undefined;
    if (this.finDeMain.signal.aborted) this.finDeMain = new AbortController();
    this.opened = undefined;
    this.ready = false;
    this.error = this.refused = this.aReprendre = this.reprise = undefined;
    this.ledger = emptyLedger();
    this.asOf = todayISO();
    this.switchTab('plan');
    this.conflicts = [];
    this.llmRecu = RIEN_D_UN_LLM;
    this.llmAMontrer = undefined;
    this.aLire?.abandonner();
    this.finDeLEchange = '';
    this.clocksAhead = [];
    this.signalDonneesMasque = false;
    this.sauvegarde = this.synchronisation = undefined;
    this.aLaCle = this.donneesDemandees = this.demandeSansReponse = this.sansRelais = this.cleRemplacee = this.aApprouver = false;
    clearTimeout(this.finDInvitation);
    this.groupe = { replies: [], cuts: [], announceable: false };
    this.passkeys = AUCUNE_PASSKEY;
    this.aRadier = undefined;
    this.aReapprouver = [];
    this.relais = undefined;
    this.copilote = undefined;
    this.banque.oublier();
    this.conversation.effacer(); // elle ne parlait que du jeu quitté, même si le suivant a le même copilote
    this.invitationRecue = '';
    this.suiteDeRejoindre = undefined;
    this.automatismeAModifier = this.automatismeAMontrer = undefined;
    this.nonClassees = this.operationsDuGroupe = this.bilanAuRetour = this.groupeDuBilan = undefined;
    this.rapport = {};
    this.lecture = 'situation';
    this.compteAuPlan = this.operationAMontrer = this.aCorriger = this.periodeAuPlan = undefined;
    this.saisiesNonEnregistrees = this.enregistrementRefuse = this.abriIllisible = false;
    this.copieGardee = this.enregistrementRetenu = undefined;
    this.clesDeLaCopieGardee = [];
    this.fichierEnClair = false;
    this.copieImpossible = this.refusBudget = '';
    this.budgetDonne.oublier();
    this.assistant = this.assistantDemande = undefined;
    this.versionAssistant++;
    this.refusAdresse = this.avisVentilation = this.importEnAttente = this.compteASaisir = undefined;
    seriesEcartees.cles = [];
    propositionsEcartees.cles = [];
    automatismesEcartes.cles = [];
  }

  /**
   * Crée un jeu, vide ou d'un fichier vérifié en entier, puis l'ouvre. Rend faux si l'utilisateur renonce ; lève, sans
   * rien créer, si le fichier ou le nom est refusé, si l'application tient déjà ce jeu, ou si le navigateur n'enregistre pas.
   */
  creerJeu(noms: NomsDonnes, fichier?: Uint8Array, enClair = false): Promise<boolean> {
    return this.changerDeJeu(async () => {
      await this.enBloc(() => this.creerPuisOuvrir(noms, fichier));
      this.fichierEnClair = enClair && !this.sansChiffrement;
      return true;
    });
  }

  private async creerPuisOuvrir({ nom, nomDuSeul }: NomsDonnes, fichier?: Uint8Array, remplir?: (store: LedgerStore) => void, suite?: SuiteDeRejoindre): Promise<void> {
    await this.relireLesJeux();
    accueillir(this.jeux, { nom, nomDuSeul });
    const contenu = await preparerUnJeu(fichier, remplir);
    accueillir(this.jeux, { nom, nomDuSeul, instance: contenu.instance, ouvert: this.jeu });
    await this.enregistrerAvantDePartir();
    let id: string;
    try {
      id = await creerLeJeu({ nom, nomDuSeul, ...contenu, ouvert: this.jeu });
    } catch (err) {
      throw this.direLeRefus('le jeu de données n’a pas été créé, et rien n’a changé', err);
    }
    await this.relireLesJeux();
    try {
      await this.passerA(id, suite ? { suite } : {});
    } catch (err) {
      await retirerLeJeu(id).catch(() => undefined);
      throw err;
    } finally {
      await this.relireLesJeux();
    }
  }

  /** Change le nom d'un jeu, sur cet appareil ; lève s'il est vide ou déjà pris. */
  async renommerJeu(id: string, nom: string): Promise<void> {
    const probleme = problemeDeNom(nom, this.jeux.filter((j) => j.id !== id).map((j) => j.nom));
    if (probleme) throw new JeuRefuse(probleme);
    try {
      await this.surveiller(renommerLeJeu(id, nom));
    } catch (err) {
      throw this.direLeRefus('le nom n’a pas changé', err);
    } finally {
      await this.relireLesJeux();
    }
  }

  /**
   * Retire un jeu de cet appareil, avec tout ce qui était gardé à côté ; jamais le jeu ouvert, ici ou dans une autre page.
   * Celui que la page n'a pas pu ouvrir parce qu'il est abîmé se retire aussi : un autre s'ouvre à sa place, ou, s'il
   * était seul, un jeu vide (#909).
   */
  retirerJeu(id: string): Promise<void> {
    return this.enBloc(() => this.retirer(id));
  }

  /** Retire un jeu créé pour une entrée par la passkey qui n'a pas abouti (#927), s'il est encore vierge, et que la page ne le montre pas. */
  retirerJeuVierge(id: string): Promise<void> {
    return this.enBloc(async () => {
      if (id !== this.jeu) await this.retirer(id, true);
    });
  }

  /** Ce jeu, dont la page a la main, est-il encore vierge ? Une saisie à l'abri qui ne se lit pas compte pour une saisie. */
  private async estVierge(id: string): Promise<boolean> {
    const ouvert = await openStore(undefined, undefined, undefined, undefined, lieuDe(id));
    try {
      await ouvert.vider();
      return !ouvert.abriIllisible && vierge(ouvert.store);
    } finally {
      ouvert.fermer();
    }
  }

  private async retirer(id: string, siVierge = false): Promise<void> {
    if (id === this.jeu) {
      if (this.opened || !this.jeux.find((j) => j.id === id)?.abime) throw new JeuRefuse('Ce jeu de données est ouvert : ouvrez-en un autre d’abord. Rien n’a été effacé.');
      if (this.jeux.length === 1) {
        await this.repartir(false);
        await this.relireLesJeux(); // l'écran où ce geste se fait le disait abîmé
        return;
      }
      const autre = this.jeux.find((j) => j.id !== id && !j.abime);
      if (!autre) throw new JeuRefuse('Vos autres jeux de données sont abîmés aussi : retirez-les d’abord. Rien n’a été effacé.');
      await this.passerA(autre.id);
    }
    const main = new UneSeulePage(lieuDe(id).verrou);
    try {
      if (!(await main.ouvrir())) throw new JeuRefuse('Ce jeu de données est ouvert dans une autre page de ce navigateur : fermez-la, ou ouvrez-y un autre jeu, puis recommencez. Rien n’a été effacé.');
      if (siVierge && !(await this.estVierge(id))) return;
      try {
        await retirerLeJeu(id);
      } catch (err) {
        throw this.direLeRefus('rien n’a été effacé', err);
      }
      viderLesAbris(lieuDe(id));
      oublierLesReperes(id);
    } finally {
      main.quitter();
      await this.relireLesJeux();
    }
  }

  /**
   * « Rejoindre » pour un autre jeu que celui qui est ouvert : celui-ci s'enregistre et ne change pas ; l'autre
   * s'ouvre s'il est déjà tenu, ou s'il attend déjà d'y entrer (#965), ou se crée vierge à côté, et demande à entrer (D100, #925). Tenu, mais ouvert dans une autre
   * page, il ne demande qu'une fois utilisé ici. La demande se poursuit dans son écran Synchronisation (`suite`).
   */
  rejoindreACote(parRelais: boolean, noms: NomsDonnes, parInternet = false): Promise<boolean> {
    return this.changerDeJeu(async () => {
      const texte = this.invitationRecue;
      const invitation = readEntryInvitation(texte);
      const suite: SuiteDeRejoindre = { offre: parRelais ? undefined : invitation.offer, parInternet };
      const avant = this.jeu;
      const demander = (store: LedgerStore) => void requestEntry(store, invitation, { name: nomDeLAppareil(), relay: parRelais });
      await this.enBloc(async () => {
        await this.relireLesJeux();
        const effet = this.effetDInvitation(invitation.dataset);
        const tenu = effet === 'other' ? this.jeuTenu(invitation.dataset) : effet === 'waiting' ? this.jeuQuiAttend(invitation.dataset) : undefined;
        if (tenu) await this.passerA(tenu.id, { preparer: demander, suite, invitation: texte });
        else if (effet === 'beside')
          await this.creerPuisOuvrir(noms, undefined, (store) => {
            demander(store);
            store.setLocal(CLE_JEU_D_AVANT, avant);
          }, suite);
        else throw new JeuRefuse('Ce que cet appareil tient a changé entre-temps : relisez ce que l’invitation y fera, puis recommencez.');
      });
      return true;
    });
  }
}

export const app = new AppState();
