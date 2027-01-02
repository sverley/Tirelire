/**
 * La ligne de commande du cœur (#464) : ses commandes, rangées dans une seule table, `COMMANDES`.
 * L'aide en est produite (`aide`) : aucun autre fichier du dépôt ne donne la liste des commandes ni
 * leur usage (D78). Chaque commande nomme les fonctions exportées du cœur qu'elle fait (`fait`), par la
 * fonction elle-même : un test lit, de chaque fonction exportée, si une commande la fait.
 *
 * Les lectures ouvrent un fichier comme l'application l'ouvre (D58), ou l'exemple de l'application en
 * mémoire (D89), et rendent en JSON ce que le cœur calcule, à une date de lecture (D52) : la commande ne
 * calcule rien elle-même. Le fichier est lu sur la machine ; rien n'y est écrit, et rien ne sort de la
 * machine (I7). Neuf commandes en sortent, chacune sur validation. Trois vers le relais : `synchroniser` (#562),
 * `arreter-relais` quand elle demande au relais d'effacer (#913), et `inviter` par un relais (#941). Une,
 * `essayer-copilote`, vers l'adresse du copilote, sans aucune donnée (#790). Cinq vers Enable Banking, sans aucune
 * donnée du fichier : `banques`, `demander-accord`, `terminer-accord`, `lire-banque` et `retirer-banque` (#1000).
 *
 * Le copilote de l'application se sert de la même table, sur les données que la page tient (`Io.page`,
 * `copilote.ts`, D103, #615) : elle se charge donc aussi dans une page, sans module de Node (`#machine`).
 */
import { LIEU } from '#lieu';
import { basename, DEPOT, dirname, isAbsolute, join, parse, readdir, readFile, realpath, relative, rename, resolve, rm, stat, writeFile } from '#machine';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import * as coeur from '../src/index.js';
import {
  ALERT_CODES,
  FORMAT_VERSION,
  OLDEST_READ,
  RELAY_ERASE_OFFER,
  RELAY_STOPPED_TEXT,
  RelayRoomClosed,
  TOO_RECENT_DEPOSIT_TEXT,
  UNANSWERED_REQUEST_TEXT,
  awaitingRest,
  declineRelay,
  eraseRelayDeposits,
  depositsDue,
  needsNewInvitation,
  pendingKeyNotices,
  relayAddressProblem,
  relayDeclined,
  relayStoppedText,
  relayRoomAt,
  relaySync,
  relayWarning,
  requestUnanswered,
  skippedDepositsText,
  type DepositsResult,
  FormatRefused,
  LedgerStore,
  RowRefused,
  bundleFileName,
  checkBundle,
  conflictDifferences,
  conflictName,
  deviceName,
  exportBundleFor,
  makeBundleFile,
  receiveBundleFile,
  sealMessage,
  openMessage,
  hasDatasetKey,
  keyId,
  ENVELOPE_FORMAT,
  changeDatasetKey,
  relayAddress,
  setRelayAddress,
  REFUSAL_MESSAGES,
  formerOrigin,
  FORMER_FORMATS,
  type FormerFormat,
  takenOverPairsText,
  importBundle,
  knownPeers,
  rowName,
  setDeviceName,
  uuidv7,
  withIdSource,
  BETA,
  JOUR_DE_L_EXEMPLE,
  TABLES,
  TEXTE_DU_RAPPEL,
  ecrireLeProjet,
  fileEffect,
  instanceApresRemplacement,
  newSiteId,
  lireSauvegarde,
  lireSynchronisation,
  marqueDesDonnees,
  nomDeLaCopie,
  noterSauvegarde,
  noterSynchronisation,
  raisonDuRappel,
  regler,
  sauvegardeARappeler,
  siteOf,
  type DemandeDeReglages,
  type Conflict,
  type InstanceState,
  type RowState,
  type SqlValue,
  PROCESS_ALERT_CODES,
  LEDGER_KEYS,
  periodsAround,
  EditError,
  PLAN_CARD_GESTURES,
  CHARGES_ELEMENT,
  addDraftOrder,
  checkDivision,
  divisionOffered,
  divisionStart,
  placeElement,
  readDivision,
  regroupOrders,
  writeDivision,
  type Account,
  type Consolidation,
  type ConsolidationChoices,
  type DivisionDraft,
  SHORTFALL_GESTURES,
  bankOrderStatus,
  correctPlannedOperation,
  correctionRemovalIds,
  driftProposed,
  hasOrderInstruction,
  hasUserData,
  hidePlannedOperation,
  isPlainLabel,
  keepOrder,
  keepStandingOrder,
  keepableOrder,
  lapsedKeptOrders,
  movementCorrection,
  occurrenceAnswer,
  offeredOperations,
  plannedCorrectionOf,
  removalScope,
  newStandingOrder,
  nextPeriod,
  orderCards,
  orderInstruction,
  orderPanelStart,
  orderAllocation,
  orderPostponement,
  orderPartsOf,
  orderToPlace,
  plannedCorrection,
  plannedCorrectionStart,
  planCardGestures,
  orderedPlanWarnings,
  readPlanScreenWarnings,
  proposalShown,
  proposedOrder,
  proposedOrderAllocation,
  proposedCharges,
  readSmoothingParts,
  recordOrderPanel,
  recordProposedOrder,
  recordedOrders,
  refusalAnswer,
  resumeOrder,
  resumeStandingOrderProposal,
  roundOrderUp,
  shortfallGestures,
  shortfallsSignaledIn,
  signaledPartRequests,
  smoothingAnswer,
  smoothingTotal,
  soleOrder,
  standingTransferFlow,
  transfersToOrderByAccount,
  withdrawnAnswer,
  writeSmoothingAnswer,
  writeAdjustment,
  writeWithdrawnAdjustment,
  acceptAdjustment,
  refuseAdjustment,
  withdrawnAdjustmentAnswer,
  isSeasonal,
  seasonMonthsLabel,
  reviewSeasons,
  type AdjustmentWrite,
  type CorrectionWrite,
  answerAdjustment,
  writeAdjustmentReply,
  readRealProposals,
  proposalKey,
  readAdjustmentChoices,
  acceptAdjustments,
  writeAdjustments,
  simulateAdjustments,
  readAdoption,
  writeWithdrawnAnswer,
  type Alert,
  type AnswerWrite,
  type DivisionLevel,
  type DueDateShortfallAlert,
  type Forecast,
  type ForecastMovement,
  type Period,
  type BudgetLine,
  type Category,
  type Plan,
  type PlanCardGesture,
  type PlanTransfer,
  type Settings,
  type ShortfallGesture,
  accountBalance,
  alive,
  budgetPeriodContaining,
  computePlan,
  decrireProbleme,
  direLaissees,
  estDate,
  exampleLedger,
  gapsBetweenOtherAccounts,
  indexLedger,
  operationsToProcess,
  periodReadingDate,
  principalNetOut,
  principalNetOutLeftAside,
  hasKnownBalance,
  hasOpeningBalance,
  unknownBalanceProposals,
  readAlerts,
  readPeriods,
  remainingToTransfer,
  surplusReading,
  transfersBack,
  settlementBalance,
  tirelireBalance,
  tirelireRealPosition,
  todayISO,
  unallocated,
  verifierFichier,
  type AlertCode,
  type ISODate,
  type Ledger,
  type ReportPattern,
  type ReportComposition,
  type ReportTemplateWrite,
  FLOW_PREVIEW_ID,
  OPERATION_FILTERS,
  acceptInternalTransfer,
  acceptSamePair,
  acceptSamePairs,
  distinctOperationsOf,
  refuseSamePair,
  withdrawDistinctPair,
  activeAt,
  confirmTransferAccount,
  acceptTransferSplit,
  acceptTransferSplits,
  acceptTransferGesture,
  designateTransfersWithSplits,
  transferGestureSplit,
  unlockedTransferSplit,
  checkTransferSplit,
  leaveTransferUnallocated,
  keepTransferRepartition,
  linesAsRead,
  transferRepartitions,
  transferRepartitionDoubts,
  transferSplits,
  type TransferSplitAlert,
  type TransferSplitInput,
  applyAutomations,
  applyBulkAction,
  applyBulkOccurrence,
  applyMatch,
  automationFromSearch,
  automationProposals,
  bulkOccurrencePlan,
  bulkOccurrenceRefusalMessage,
  bulkOfferedFlows,
  bulkPreview,
  classifySimilarGroup,
  actAndKeep,
  applyToOperations,
  automationEffect,
  bulkActionOn,
  bankLabelOf,
  labelOperations,
  shownLabel,
  gatheringAutomation,
  readGatheringAutomation,
  readOperationChoices,
  samePairReplacesProtected,
  shownAction,
  validateOperationsAction,
  decidedCategories,
  partsByOperation,
  gatheringSelection,
  validateGroupClassification,
  readProposedCategory,
  readSimilarGroups,
  readSimilarTo,
  selectionEnClair,
  categoryTirelire,
  checkOrderCorrection,
  countedLines,
  designateTransfer,
  bulkTransferAccounts,
  bulkTransferPlan,
  divisionLevel,
  doublesRapprochements,
  draftAmounts,
  editDivision,
  entryCandidates,
  entryPart,
  findCategoryByName,
  flowForTargets,
  flowFromOperations,
  flowPanelDefaults,
  flowPanelOccurrences,
  flowTargetsRefusalMessage,
  historyOccurrences,
  inferSelection,
  listedOperations,
  liveSubOperations,
  manualEntries,
  entryReading,
  type EntryReading,
  normalizeLabel,
  offeredFlows,
  olderTransfersToSameAccount,
  operationListOrder,
  operationsOfferedAFlow,
  readFlowPanel,
  orderPatternReading,
  alsoRecognizedSays,
  readOrderAllocation,
  recordFlowFromOperations,
  recordFlowPanel,
  removalBlockers,
  removeOperations,
  resetOperation,
  resumeEntry,
  resumeOccurrence,
  resumeOccurrenceOnce,
  resumptionOf,
  rhythmKnown,
  saveDivision,
  saveEntry,
  entryNature,
  entryUnlinks,
  searchSelection,
  hasWordlessText,
  WORDLESS_TEXT,
  selects,
  subOperationAmount,
  suggestPattern,
  topRank,
  trancherDoubleRapprochement,
  undoOccurrence,
  undoResumption,
  unlock,
  unpairTransfer,
  writeEcriture,
  previewAutomations,
  orderPartName,
  signedAllocation,
  typedOrderAllocation,
  withOrderAllocation,
  type AllocationLine,
  type AutomationAction,
  type AutomationEditRequest,
  type AutomationSelection,
  type Ecriture,
  type Id,
  type MatchProposalAlert,
  type MissingFlowAlert,
  type Operation,
  type OrderPartInput,
  type PartNames,
  type Patch,
  type PeriodUnit,
  type SearchFields,
  type Share,
  type SubOperationDraft,
  type TransferToOrderAlert,
  IMPORT_DATE_FORMATS,
  IMPORT_SOURCES,
  RELEVE_ILLISIBLE,
  ReleveRefuse,
  apercuImport,
  aImporter,
  comptesOfx,
  correspondanceRetenue,
  ecrireImport,
  ecritureImport,
  enTetes,
  lignesDOperations,
  ambiguiteDesDates,
  lireExcel,
  lireReleve,
  messageEchecImport,
  numeroAMemoriser,
  memoriserDOffice,
  preparerReleve,
  profilDuReleve,
  profilsEnregistres,
  relireReleve,
  valeursCompte,
  type BilanImport,
  type ImportColumns,
  type ImportProfile,
  type ParseResult,
  type Releve,
} from '../src/index.js';

import {
  AccountsSection,
  CATEGORY_NATURES,
  CategorySection,
  DEFAULT_VISIBILITY,
  IncomeChargesSection,
  MAIN_ACCOUNT_ID,
  openingTotal,
  singleOpening,
  declaredRollover,
  defaultOpeningAccount,
  readOpeningLines,
  openingFollowingPlacement,
  NEED_KINDS,
  attachCharge,
  bufferPart,
  bufferReach,
  bufferCharges,
  proposedBufferAmount,
  readBufferProposal,
  readChargeBuffer,
  BUFFER_TIRELIRE_NAME,
  needName,
  readBuffers,
  OTHER_ACCOUNT_KINDS,
  PLANNED_FLOW_KINDS,
  TirelireSection,
  VALIDITY_STATES,
  accountPanelDefaults,
  accountRemoval,
  aideBesoin,
  aideCategorie,
  aideCategorieDeNature,
  aidesDeCategorie,
  aidesDeSaisie,
  ligneDAide,
  aideCompte,
  aideCourant,
  aideEpargne,
  aideFlux,
  aidePeriodique,
  aidesDeBesoin,
  aidesDeFluxPrevu,
  aidesDeTirelire,
  besoinMontre,
  budgetSuggestions,
  categoryDescendants,
  categoryDuplicate,
  categoryRows,
  closedAccountRefusal,
  closedAccountUsers,
  CLOSING_GESTURE,
  closingTransfer,
  consolidationOffered,
  readConsolidation,
  writeConsolidation,
  completerAvecLesChampsAvances,
  countStates,
  divideCents,
  dueDatePaidBy,
  isOnce,
  onceLabel,
  onceReadingOf,
  readOnce,
  revisable,
  dueDateProvision,
  dueDateStart,
  dueDateStartText,
  flowAdvancedFields,
  flowGroups,
  flowHasPast,
  flowPanelFields,
  flowQuestion,
  flowQuestionText,
  flowRemovalQuestion,
  flowRemovalQuestionText,
  formatCents,
  lastDayOnOrBefore,
  montantAide,
  montantDeLaTirelire,
  monthsOf,
  needKindDefaults,
  needPanelFields,
  endsBeforeNextPeriod,
  longDate,
  closeNeed,
  firstPeriodFrom,
  needHasPast,
  needQuestion,
  needQuestionText,
  needWithChange,
  type NeedWrite,
  type TirelireRemovalWrite,
  type TirelireWrite,
  newDueDateFlow,
  newNeedPanel,
  addedNeedStart,
  addedNeedReachesPast,
  ADDED_NEED_PAST_NOTICE,
  removalQuestionText,
  rolloverOn,
  rolloverQuestion,
  rolloversOf,
  rolloverText,
  nextOccurrence,
  exceptMonths,
  ALL_MONTHS,
  monthlyRhythm,
  checkedMonths,
  keepsRest,
  openAccounts,
  pendingRolloverText,
  parNom,
  parseCents,
  parseDate,
  possibleParents,
  recentOrderOccurrences,
  recopieBesoin,
  recopieCategorie,
  recopieCompte,
  recopieCourant,
  recopieEpargne,
  recopieFlux,
  recopiePeriodique,
  reviseNeed,
  saveAccountPanel,
  saveAdvancedFlowPanel,
  saveCategoryPanel,
  budgetStart,
  budgetStartText,
  categoryLinkQuestionText,
  tirelireQuestionText,
  tirelireRemovalQuestionText,
  touchedFlowsText,
  type CategoryLinkQuestion,
  type CategoryWrite,
  type TouchedFlows,
  saveFlowPanel,
  saveNeedPanel,
  saveTirelirePanel,
  shortDate,
  placementText,
  standingOrderTarget,
  stateShown,
  suggestedCategory,
  choisirMemeOperation,
  classerDapresFichier,
  fichierClasse,
  recognizedCategory,
  sourceCategoryProposal,
  sourceCategoryText,
  suggestedFlow,
  suggestedNeed,
  suggestedTirelire,
  tirelireFilter,
  tirelireGenreOf,
  tirelireNeeds,
  tirelirePanelFields,
  tirelireShelfAccount,
  tirelireShelves,
  tirelireValidityState,
  validityState,
  versionMontree,
  type AccountsTarget,
  type Added,
  type CategoryHelpPicker,
  type CategoryNature,
  type CategoryRow,
  type CategoryPanel,
  type Cents,
  type FlowAdvancedFields,
  type FlowChange,
  type FlowPanel,
  type FlowRemovalWrite,
  type FlowWrite,
  type RemovalWrite,
  type FlowsTarget,
  type IncomeChargeKind,
  type Need,
  type NeedPanel,
  type PlannedFlow,
  type StateVisibility,
  type Tirelire,
  type TirelireGenre,
  type TirelirePanel,
  type TirelireSuggestion,
  type TirelireTarget,
} from '../src/index.js';
import {
  appliquerBudget,
  avantDeValider,
  brouillonDUnBudget,
  brouillonDuFichier,
  brouillonSeSeme,
  automationsBudget,
  automationsFileName,
  budgetDefiniEnJson,
  carteDeLOrdre,
  cibleDuBrouillon,
  comptePrincipalMontre,
  debutDeLaPeriode,
  demandeVersLeCompte,
  ordreAuResume,
  differenceBudget,
  differenceDeLAssistant,
  designationsDesRetraits,
  operationsReclassees,
  apercuDesOperations,
  projetUneFoisValide,
  dueDateShortfalls,
  ecrireBudgetJson,
  ecrireDansLeBrouillon,
  elaguerLesParts,
  etatDuProjet,
  fichierAEnregistrer,
  fichierInchange,
  importerBudgetJson,
  jourDuPlusGrosRevenu,
  lireBudgetJson,
  montrerLeBrouillon,
  nomDuBrouillon,
  nouveauBrouillon,
  ordreDeLExemple,
  ordreEnregistre,
  ordresAPoserDuResume,
  ordresDeLExempleRestants,
  ordresEnregistresLaisses,
  ordresMontres,
  ordresTouches,
  partsDeLOrdre,
  placementsDemandes,
  planDuResume,
  poserRaccourcis,
  preparerApplication,
  preparerValidation,
  projetEstVierge,
  raccourcisRestants,
  recalerLesClotures,
  recalerLesReserves,
  reglagesProposesDeLExemple,
  reglerDansLeBrouillon,
  resumeDeLAssistant,
  retireesDuFichier,
  sectionsDuBrouillon,
  semerEtape,
  shortfallsForPeriod,
  suggestedOrder,
  tirelirePlaceeSur,
  tirelireEnregistree,
  comptesOuDort,
  validerLeBrouillon,
  RaccourciRefuse,
  SECTIONS_ASSISTANT,
  PARTIES_ASSISTANT,
  PARTIES_DES_SECTIONS,
  type Brouillon,
  type RaccourcisDemandes,
  type ResumeDeLAssistant,
  type SectionAssistant,
  REVIEW_HORIZONS,
  DEFAULT_REVIEW_HORIZON,
  adoptSuggestion,
  readReviewAlerts,
  reviewAverage,
  reviewGap,
  readBudgetComparison,
  durationPeriods,
  readDurationTotals, readTirelireYears,
  readReport,
  createFromProvided,
  createReportTemplate,
  duplicateReportTemplate,
  editReportTemplate,
  findReportPattern,
  nameMatches,
  patternSummary,
  readScopePanel,
  makeReportTemplatePersonal,
  patternRequiresScope,
  removeReportTemplate,
  reportComposition,
  reportPatterns,
  silentBlocks,
  reportCatalogue,
  REPORT_PATTERNS,
  type Duration,
  type UnclassifiedRestriction,
  unclassifiedSpending,
  reviewProvisionsAt,
  reviewVariableCharges,
  readAnnualTotal,
  variableChargeTotal,
  reviewRowShown,
  type ReviewHorizon,
  lastPeriods,
  reviewCategories,
  reviewReplenishments,
  readBudgetAhead,
  budgetAheadFigure,
  planScreenFigures,
  planCardStandings,
  standingOrderState,
  countOrderStates,
  listFigure,
  bilanPeriods,
  missingFlowAlerts,
  isChargeFlow,
  doubtedOccurrences,
  categoriesToAttach,
  categoriesToLink,
  isTirelireLine,
  linkCategories,
  forecastFromReading,
  hasBudget,
  readBilanOpening,
  readGoalProgress,
  readUpcomingDueDates,
  readSituation,
  situationFigures,
  readCurrentSpending,
  readToAdjust,
  automationsByRank,
  automationLabel,
  hasImportedOperations,
  readDetectedSeries,
  seriesKey,
  keepAutomationProposal,
  removeAutomation,
  readAutomations,
  moveAutomation,
  editAutomation,
  validateAutomationEdit,
  automationsClassifying,
  readTirelireProposals,
  keepTirelireProposal,
  readArbitration,
  withProposalsKept,
  readPeriodBudget,
  datasetOpeningKeys,
  isRescueCode,
  openSealedFile,
  readFileKind,
  SealedFileRefused,
  type FileKind,
  budgetLineReading,
  type TirelireProposal,
  type CategoryReview,
  type Automation,
} from '../src/index.js';
/** Où la commande écrit, et d'où elle lit les chemins relatifs. */
export interface Io {
  /** Le dossier d'où la commande est appelée. */
  cwd: string;
  /** La sortie standard : le résultat. */
  sortie(texte: string): void;
  /** La sortie d'erreur : ce qui empêche le résultat, en français, au vouvoiement (D85). */
  erreur(texte: string): void;
  /** Les données de la page, quand c'est le copilote qui appelle : la commande les lit au lieu d'un fichier. */
  page?: Page;
}

/** Ce qu'une commande lit quand le copilote l'appelle (D103, #615) : les données de la page, jamais un fichier. */
export interface Page {
  /** Les données que la page tient ; aucune commande n'y écrit. */
  store: LedgerStore;
  /** La date de lecture de l'écran. */
  asOf: ISODate;
  sqlJs: SqlJsStatic;
  /** Reçoit ce qu'une commande qui écrit propose : la marque des données lues, et chaque ligne entière à écrire. */
  proposer(marque: string, lignes: RowState[]): void;
}

/** Le jour que lit une commande sans `--date` : la date de lecture de l'écran, ou le jour de la machine. */
const jourDeLecture = (io: Io): ISODate => io.page?.asOf ?? todayISO();

/** Un argument d'une commande, tel que l'aide le montre. */
export interface Argument {
  /** Sa forme sur la ligne de commande. */
  forme: string;
  /** Ce qu'il dit. */
  dit: string;
  /** Le même argument tel que le copilote le donne, quand il en diffère : un contenu, là où il faut un fichier (#615). */
  copilote?: { forme: string; dit: string };
}

/**
 * La portée du copilote (D103, #615) : la commande y est, avec ce qu'elle fait en une ligne d'au plus 120
 * caractères (`dit`), ou elle en est hors, avec sa raison (`hors`). `rend` : ce qu'elle rend, dit au copilote,
 * là où l'aide de la ligne de commande renvoie à ce qu'il ne peut pas lire (#616).
 */
export type Portee = { dit: string; rend?: string } | { hors: string };

/** Une commande de la table. */
export interface Commande {
  nom: string;
  /** Toute commande de `COMMANDES` la dit, un test le tranche ; sans elle, le copilote ne peut pas l'appeler. */
  portee?: Portee;
  /** Ce qu'elle rend. */
  rend: string;
  arguments: readonly Argument[];
  /** Ses codes de sortie, et ce que chacun dit. */
  sorties: Readonly<Record<number, string>>;
  /** Les fonctions exportées du cœur (`@tirelire/core`) qu'elle fait, par la fonction elle-même. */
  fait: readonly Function[];
  /**
   * Présent si la commande écrit dans le fichier (#526) : elle propose, puis écrit sur validation
   * (`ecriture`). `essai` : un appel, hors du fichier, qui propose une écriture sur un fichier de ce
   * dossier — ce que le test de la table joue sur chaque commande qui écrit.
   */
  ecrit?: { essai(dossier: string): Promise<readonly string[]> };
  /** Présent si la commande fait partir des requêtes (I7, #562) : ce que l'aide dit de ce qu'elle écrit et de ce qui sort. `synchroniser` l'a, `arreter-relais`, pour --effacer (#913), `inviter`, par un relais (#941), `essayer-copilote` (#790), et les cinq commandes qui joignent Enable Banking (#1000). */
  sort?: string;
  /** Présent si la commande propose puis valide sans rien écrire dans le fichier (#941) : ce que l'aide dit de ce qu'elle garde. */
  propose?: string;
  lancer(args: readonly string[], io: Io): Promise<number>;
}

/** Comment s'appelle la ligne de commande : dans le clone, depuis sa racine ; dans l'archive, depuis le dossier où elle est ouverte. */
export const APPEL = LIEU.appel;

// ── Les arguments ─────────────────────────────────────────────────────────────────────────────

/** Une erreur d'appel : la commande sort avec le code 2, en la disant. */
class MalAppelee extends Error {}

const SOURCE: readonly Argument[] = [
  { forme: '<fichier.sqlite>', dit: 'le fichier de travail, en clair : une copie que la ligne de commande ou une version d’avant de l’application a enregistrée, ou celui que `rejoindre` a créé ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
  { forme: '--exemple', dit: 'au lieu d’un fichier : l’exemple de l’application, inventé, lu en mémoire' },
];
/** Ce que le copilote ne donne pas : les données et la date de lecture sont celles de l'écran, et l'utilisateur valide (#615). */
const PAS_OFFERTS: Readonly<Record<string, string>> = {
  '--exemple': '--exemple n’est pas offert au copilote : une commande lit les données de l’écran.',
  '--date': '--date n’est pas offerte au copilote : la date de lecture est celle de l’écran.',
  '--valider': '--valider n’est pas offert au copilote : il propose, et seul l’utilisateur valide, dans l’application. Rien n’a été écrit.',
};
const nomDOption = (a: string) => /^--[\w-]+/.exec(a)?.[0] ?? a;

/** Un argument de la table est-il offert au copilote ? Ni le fichier, ni ce que `PAS_OFFERTS` nomme. */
export const offertAuCopilote = ({ forme }: Argument): boolean => forme !== '<fichier.sqlite>' && !Object.hasOwn(PAS_OFFERTS, nomDOption(forme));

const DATE: Argument = { forme: '--date AAAA-MM-JJ', dit: 'la date de lecture ; sans elle, le jour de la machine' };

/** Les options qu'une commande accepte : celles qui prennent une valeur, et `--exemple`. */
interface Lu {
  fichier?: string;
  exemple: boolean;
  options: Map<string, string>;
  /** Chaque texte donné par le `--libelle` d'une recherche. */
  libelles?: string[];
}

/**
 * `fichierSeul` : la commande lit un fichier, jamais l'exemple ; le message qui le demande s'il manque.
 * `drapeaux` : les options sans valeur, lues comme une valeur vide. `io` : avec une page, les données et la
 * date sont celles de l'écran, et rien ne se valide.
 */
function lireArguments(args: readonly string[], avecValeur: readonly string[], fichierSeul?: string, drapeaux: readonly string[] = [], io?: Io): Lu {
  const sansFichier = fichierSeul !== undefined;
  const lu: Lu = { exemple: false, options: new Map() };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (io?.page) {
      const nom = nomDOption(a);
      if (Object.hasOwn(PAS_OFFERTS, nom)) throw new MalAppelee(PAS_OFFERTS[nom]!);
      if (!a.startsWith('--')) throw new MalAppelee(`Aucun fichier ne se donne : les données sont celles de l’écran. « ${a} » n’est la valeur d’aucune option.`);
    }
    if (a === '--exemple' && !sansFichier) lu.exemple = true;
    else if (drapeaux.includes(a)) {
      if (lu.options.has(a)) throw new MalAppelee(`L’option ${a} est donnée deux fois.`);
      lu.options.set(a, '');
    } else if (avecValeur.includes(a)) {
      const v = args[++i];
      if (v === undefined) throw new MalAppelee(`L’option ${a} attend une valeur.`);
      // Le libellé d'une recherche se répète : l'un ou l'autre (#1075).
      if (a === '--libelle' && drapeaux.includes('--regex')) (lu.libelles ??= []).push(v);
      else if (lu.options.has(a)) throw new MalAppelee(`L’option ${a} est donnée deux fois.`);
      lu.options.set(a, v);
    } else if (a.startsWith('--')) throw new MalAppelee(`Option inconnue : ${a}.`);
    else if (lu.fichier === undefined) lu.fichier = a;
    else throw new MalAppelee('Un seul fichier se lit à la fois : un autre argument est de trop.');
  }
  if (io?.page) return lu;
  if (sansFichier) {
    if (lu.fichier === undefined) throw new MalAppelee(fichierSeul);
  } else if (lu.exemple === (lu.fichier !== undefined)) {
    throw new MalAppelee('Donnez soit le chemin d’un fichier, soit --exemple.');
  }
  return lu;
}

function lireDate(lu: Lu, option: string, defaut: ISODate): ISODate {
  const v = lu.options.get(option);
  if (v === undefined) return defaut;
  if (!estDate(v)) throw new MalAppelee(`${option} attend une date AAAA-MM-JJ qui existe au calendrier : « ${v} » n’en est pas une.`);
  return v;
}

// ── Les données ───────────────────────────────────────────────────────────────────────────────

let sqlJs: Promise<SqlJsStatic> | undefined;
const SQL = () => (sqlJs ??= initSqlJs());

/** Les octets d'un fichier, ou `undefined` s'il ne se lit pas sur le disque (code 2, dit). */
async function lireOctets(chemin: string, io: Io): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await readFile(resolve(io.cwd, chemin)));
  } catch (err) {
    io.erreur(`Lecture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

/** « un fichier au format 17, celui de…, ou un fichier au format 11, celui de… » : ce que l'aide dit de ceux qui se reprennent. */
const UN_FICHIER_D_AVANT = FORMER_FORMATS.map((f) => `un fichier ${formerOrigin(f)}`).join(', ou ');

/** Le verdict de `verifier-fichier` : ce qu'elle écrit, et son code de sortie. */
async function verdictDe(chemin: string, octets: Uint8Array): Promise<{ lignes: string[]; code: 0 | 1; previous?: FormerFormat }> {
  const autre = pasUnJeu(chemin, readFileKind(octets).kind);
  if (autre) return { code: 1, lignes: [autre] };
  const verdict = await verifierFichier(octets, { sqlJs: await SQL() });
  if (verdict.ouvre) {
    const c = verdict.completion;
    const complete = [
      ...c.tables.map((t) => `table ${t} absente : ouverte vide`),
      ...c.colonnes.map((col) => `colonne ${col} absente : vide`),
      ...(c.horloges.length ? [`${c.horloges.length} ligne(s) sans horloge : datée(s) par l’instance qui ouvre`] : []),
      ...(c.comptePrincipal ? ['compte principal absent : il naît à son défaut'] : []),
      ...(c.identite ? ['identité du jeu de données absente : tirée par l’ouverture'] : []),
    ];
    const gardees = verdict.gardees.length ? [`${verdict.gardees.length} valeur(s) d’une version plus récente ne passe(nt) pas la vérification : gardée(s) telle(s) quelle(s), sans servir.`, ...verdict.gardees.map((p) => `  - ${decrireProbleme(p)}`)] : [];
    const origine = verdict.from ? ` Il est ${formerOrigin(verdict.from)} : l’ouverture le reprend, sans le modifier.` : '';
    return { code: 0, ...(verdict.from ? { previous: verdict.from } : {}), lignes: [`${chemin} : s’ouvre.${origine}${complete.length ? ' Complété à l’ouverture :' : ' Rien à compléter.'}`, ...complete.map((l) => `  - ${l}`), ...gardees] };
  }
  return {
    code: 1,
    lignes: [`${chemin} : refusé. ${verdict.problemes.length ? `${verdict.problemes.length} problème(s) :` : verdict.message}`, ...verdict.problemes.map((p) => `  - ${decrireProbleme(p)}`)],
  };
}

// ── Les fichiers chiffrés (D107, #940) ──
//
// La ligne de commande les ouvre par la clé du jeu que tient l'instance du fichier de travail, et par rien d'autre ; elle
// n'y écrit jamais, et rien de ce qu'ils portent ne paraît dans un refus.

const TRAVAIL = '<fichier de travail>';
/** Où se reprend un fichier chiffré : sa sorte ne se sait qu'une fois ouvert. */
const REPRENDRE = (chemin: string) => `« remplacer-donnees ${TRAVAIL} --par-fichier ${chemin} » si c’est un jeu de données, « appliquer-budget ${TRAVAIL} --budget ${chemin} » si c’est un budget`;
const RELIER = `Le fichier de travail doit être relié à ce jeu de données : « rejoindre ${TRAVAIL} --invitation <chemin> », avec une invitation que l’utilisateur fait dans l’application`;

/** Là où un jeu de données est attendu, ce que ce contenu est d'autre et ce qu'il faut en faire ; rien pour le reste, que le verdict de l'ouverture dit. */
function pasUnJeu(chemin: string, kind: FileKind['kind']): string | undefined {
  if (kind === 'sealed')
    return `${chemin} est un fichier chiffré de Tirelire (.tirelire) : ni lecture, ni écriture ne se font dedans. Reprenez-le dans un autre fichier : ${REPRENDRE(chemin)}. ${RELIER}. Il s’ouvre aussi dans l’application. Rien n’a été écrit.`;
  if (kind === 'budget') return `${chemin} est un budget JSON, pas un jeu de données. Il s’applique à un fichier de travail : « appliquer-budget ${TRAVAIL} --budget ${chemin} ». Rien n’a été écrit.`;
  return undefined;
}

/** Là où un budget est attendu, un jeu de données : ce qu'il faut en faire. */
const pasUnBudget = (chemin: string): string =>
  `${chemin} est un jeu de données, pas un budget JSON. Il se reprend en entier par « remplacer-donnees ${TRAVAIL} --par-fichier ${chemin} ». Rien n’a été écrit.`;

/** Ce que l'aide dit d'un fichier chiffré donné à une commande qui reprend un jeu ou un budget. */
const AIDE_CHIFFRE = 'ou le fichier chiffré que l’application en enregistre (.tirelire), quand le fichier de travail est relié au même jeu de données (rejoindre) : lui aussi reste tel quel, ni code, ni passkey ne l’ouvre ici, et ce que la commande écrit est en clair';

/**
 * Ce que porte un fichier donné en source : tel quel, ou, chiffré, ouvert avec la clé que tient l'instance du fichier de
 * travail. Refuse, code 1, ce qu'elle n'ouvre pas, en disant les autres voies ; `store` absent : il n'y a pas de fichier de travail.
 */
async function ouvrirLaSource(chemin: string, octets: Uint8Array, travail: string, store: LedgerStore | undefined, absent = !store): Promise<{ kind: FileKind['kind']; bytes: Uint8Array; sealed: boolean }> {
  const lu = readFileKind(octets);
  if (lu.kind !== 'sealed') return { kind: lu.kind, bytes: octets, sealed: false };
  try {
    return { ...(await openSealedFile(octets, store ? datasetOpeningKeys(store) : [])), sealed: true };
  } catch (err) {
    if (!(err instanceof SealedFileRefused)) throw err;
    if (err.reason !== 'aucune-cle') throw new Arret(1, `${chemin} : ${err.message}`);
    if (!lu.openers.includes('jeu')) throw new Arret(1, `${chemin} est un fichier chiffré de Tirelire qui ne porte la clé d’aucun jeu de données : il ne s’ouvre que dans l’application. Rien n’a été écrit.`);
    const pourquoi = absent ? `${travail} n’existe pas encore, et n’est relié à aucun jeu` : store && hasDatasetKey(store) ? `${travail} est relié avec une autre clé` : `${travail} n’est relié à aucun jeu`;
    throw new Arret(
      1,
      `${chemin} est un fichier chiffré de Tirelire, et ne s’ouvre ici que dans un fichier de travail relié au même jeu de données : ${pourquoi}. Ouvrez-le dans l’application ; ou reliez d’abord un fichier de travail à ce jeu, « rejoindre ${TRAVAIL} --invitation <chemin> », avec une invitation que l’utilisateur fait dans l’application, puis reprenez-y ce fichier. Rien n’a été écrit.`,
    );
  }
}

/** Le refus de ce qu'un fichier chiffré portait : ce qui ne va pas, sans rien en redire. */
const refusSansContenu = (quoi: string, problemes: number, format: string): string =>
  `${quoi} s’est ouvert, mais ce qu’il porte est refusé : il ne respecte pas le format ${format}${problemes ? ` (${problemes} problème${problemes > 1 ? 's' : ''})` : ''}. Il était chiffré, et rien n’en est redit ici : pour savoir quoi, ouvrez-le dans l’application. Rien n’a été écrit.`;

/** Une lecture d'un fichier d'un format d'avant (#818, #1026) : d'où il vient, et ce que sa reprise dit distinct. */
const direLaReprise = (chemin: string, from: FormerFormat, pairs = 0): string =>
  [`${chemin} est ${formerOrigin(from)} : il se lit repris au format ${FORMAT_VERSION}, et rien n’y est écrit.`, takenOverPairsText(pairs)].filter(Boolean).join(' ');

/** Ce qu'une lecture lit : le grand livre, et d'où il vient ; pour le copilote, toujours de l'écran, et rien ne le dit. */
type Source = { ledger: Ledger; source: { file: string } | { example: true } | undefined };

/**
 * Le grand livre d'un fichier, ouvert comme l'application l'ouvre (D58) — ce que l'ouverture complète
 * se complète en mémoire —, ou celui de l'exemple. Un fichier refusé : son verdict, code 1 ; illisible :
 * code 2.
 */
async function ouvrir(lu: Lu, io: Io): Promise<Source | number> {
  if (io.page) return { ledger: io.page.store.load(), source: undefined };
  if (lu.exemple) return { ledger: exampleLedger(), source: { example: true } };
  const chemin = lu.fichier!;
  const octets = await lireOctets(chemin, io);
  if (!octets) return 2;
  const verdict = await verdictDe(chemin, octets);
  if (verdict.code !== 0) {
    for (const l of verdict.lignes) io.erreur(l);
    return verdict.code;
  }
  // Ce que la banque annonçait se garde à côté du fichier (#1099) : ce qui ne s'y lit pas n'empêche pas de lire le fichier.
  const instance = await lireInstance(cheminInstance(resolve(io.cwd, chemin)), octets).then((l) => l.instance, () => undefined);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: octets, verifier: true });
  try {
    if (store.convertedFrom) io.erreur(direLaReprise(chemin, store.convertedFrom, store.takeover?.pairs));
    return { ledger: coeur.withPendingReadings({ getLocal: (cle) => instance?.local?.[cle] }, store.load()), source: { file: chemin } };
  } finally {
    store.close();
  }
}

// ── Les noms ──────────────────────────────────────────────────────────────────────────────────

/**
 * Pose, à côté de chaque identifiant que rend une lecture, le nom que l'application lui montre, quand
 * il n'y est pas déjà : `accountId` → `accountName`, `fromAccountId` → `fromAccountName`, et de même
 * pour les tirelires, les besoins, les catégories et les flux ; pour une opération, son libellé montré (`shownLabel`, #1026)
 * (`operationId` → `operationLabel`, `debitId` → `debitLabel`). Une liste d'identifiants porte, à côté,
 * la liste de leurs noms, de même longueur et dans le même ordre (`flowIds` → `flowNames`,
 * `operationIds` → `operationLabels`). Aucun calcul : une recherche par
 * identifiant, dans tout le grand livre, retirés compris. Un rythme mensuel qui ne porte que certains
 * mois (`months`) dit aussi lesquels, dans les mots de l'écran (`exceptMonths`, #513, #550).
 */
function nommer(valeur: unknown, ledger: Ledger): unknown {
  const noms = (rows: ReadonlyArray<{ id: string; name: string }>) => new Map(rows.map((r) => [r.id, r.name]));
  const tables: Array<{ motif: RegExp; noms: Map<string, string>; nom: string }> = [
    { motif: /^(.*)(accountId|AccountId)$/, noms: noms(ledger.accounts), nom: 'Name' },
    { motif: /^(.*)(tirelireId|TirelireId)$/, noms: noms(ledger.tirelires), nom: 'Name' },
    { motif: /^(.*)(needId|NeedId)$/, noms: new Map(ledger.needs.map((n) => [n.id, nomDuBesoin(ledger)(n)])), nom: 'Name' },
    { motif: /^(.*)(categoryId|CategoryId)$/, noms: noms(ledger.categories), nom: 'Name' },
    { motif: /^(.*)(flowId|FlowId)$/, noms: noms(ledger.plannedFlows), nom: 'Name' },
    { motif: /^(.*)(operationId|OperationId|debitId|creditId)$/, noms: new Map(ledger.operations.map((o) => [o.id, shownLabel(o)])), nom: 'Label' },
  ];
  const parcourir = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(parcourir);
    if (typeof v !== 'object' || v === null) return v;
    const out: Record<string, unknown> = {};
    // Une opération rendue telle quelle se nomme par son libellé montré, comme les autres (#1026) ; l'action d'un automatisme, elle, dit le libellé qu'il donne (#1052).
    const { userLabel, ...reste } = v as Record<string, unknown>;
    const o = userLabel === undefined || !('label' in reste) ? (v as Record<string, unknown>) : { ...reste, label: userLabel };
    for (const [k, x] of Object.entries(o)) {
      out[k] = parcourir(x);
      if (typeof x === 'string') {
        for (const t of tables) {
          const m = t.motif.exec(k);
          if (!m) continue;
          const cle = m[1]! + m[2]!.slice(0, -2) + t.nom;
          if (!(cle in o) && t.noms.has(x)) out[cle] = t.noms.get(x);
        }
      } else if (Array.isArray(x) && k.endsWith('Ids') && x.every((i) => typeof i === 'string')) {
        for (const t of tables) {
          const m = t.motif.exec(k.slice(0, -1));
          if (!m) continue;
          const cle = m[1]! + m[2]!.slice(0, -2) + t.nom + 's';
          if (!(cle in o) && x.some((i) => t.noms.has(i))) out[cle] = x.map((i) => t.noms.get(i) ?? null);
        }
      }
    }
    if (Array.isArray(o['months']) && 'interval' in o && !('exceptMonths' in o)) out['exceptMonths'] = exceptMonths({ months: o['months'] as number[] }).replace(/^,?\s*/, '');
    return out;
  };
  return parcourir(valeur);
}

// ── Les écritures (#526) ──────────────────────────────────────────────────────────────────────

/** Un arrêt dit : la commande sort avec ce code, et le message sur la sortie d'erreur. */
class Arret extends Error {
  constructor(
    readonly code: 1 | 2 | 3,
    message: string,
  ) {
    super(message);
  }
}

/** Le marqueur de ce qui décrit l'instance de la ligne de commande, à côté du fichier (D58). */
export const INSTANCE_FORMAT = 'tirelire-instance';

/** Où se garde ce qui décrit l'instance de la ligne de commande : à côté du fichier, dans son dossier. */
export function cheminInstance(fichier: string): string {
  return `${fichier}.instance.json`;
}

/** Ce qui se garde à côté du fichier : l'état de l'instance, et l'empreinte du fichier tel qu'elle l'a laissé. */
interface InstanceGardee {
  format: typeof INSTANCE_FORMAT;
  version: number;
  /** SHA-256 du fichier tel que l'instance l'a laissé. */
  fichier: string;
  instance: InstanceState;
}

const empreinte = coeur.sha256Hex;

/** Le chemin, liens résolus : le sien s'il existe, sinon celui de son dossier. */
async function cheminReel(chemin: string): Promise<string> {
  return realpath(chemin).catch(async () => join(await realpath(dirname(chemin)), basename(chemin)));
}

/** Le dossier de ce chemin est-il dans le clone du dépôt ? Un dossier qui ne se lit pas lève l'erreur du disque. */
async function estDansLeDepot(chemin: string): Promise<boolean> {
  const dossier = dirname(await cheminReel(chemin));
  const rel = relative(await realpath(DEPOT), dossier);
  return !rel.startsWith('..') && !isAbsolute(rel);
}

/** Refuse, code 2, un chemin dont le dossier est dans le clone du dépôt, ou ne se lit pas. */
async function horsDuDepot(chemin: string, refus = `${chemin} est ${LIEU.dans} : ${LIEU.raison('un paquet porte les données')}. Rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`): Promise<void> {
  let dedans: boolean;
  try {
    dedans = await estDansLeDepot(chemin);
  } catch (err) {
    throw new Arret(2, `Le dossier de ${chemin} ne se lit pas : ${err instanceof Error ? err.message : String(err)}`);
  }
  if (dedans) throw new Arret(2, refus);
}

/** Le nom sous lequel s'écrit ce qui remplacera `brut`, avant que le fichier ne change : il dit de quoi il prend la suite. */
const nomDEcriture = (instance: string, brut: string | null) => `${instance}.ecriture-${empreinte(brut ?? '').slice(0, 16)}-`;

/**
 * Ce qui est à côté du fichier, tel quel ; `null` : rien. Une écriture tuée après avoir remplacé le fichier, et avant ce qui décrit
 * l'instance, l'a laissé sous un nom d'attente (`attente`, son chemin) : c'est lui qui vaut, puisque le fichier est celui qu'il dit (#941).
 */
async function etatGarde(instance: string, fichier: string | undefined): Promise<{ brut: string | null; attente?: string }> {
  const brut = await readFile(instance, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });
  const vaut = (texte: string | null) => {
    try {
      return (JSON.parse(texte ?? '') as Partial<InstanceGardee>).fichier === fichier;
    } catch {
      return false;
    }
  };
  if (fichier === undefined || vaut(brut)) return { brut };
  const prefixe = basename(nomDEcriture(instance, brut));
  for (const nom of await readdir(dirname(instance)).catch(() => [])) {
    if (!nom.startsWith(prefixe)) continue;
    const attente = join(dirname(instance), nom);
    const garde = await readFile(attente, 'utf8').catch(() => null);
    if (vaut(garde)) return { brut: garde, attente };
  }
  return { brut };
}

/**
 * Ce qui décrit l'instance de la ligne de commande pour ce fichier (D58) : absent, rien (une instance
 * neuve) ; si le fichier n'est plus tel qu'elle l'a laissé, ses données ont été remplacées, et c'est une
 * nouvelle instance, par la règle du cœur, comme dans l'application un fichier restauré
 * (`instanceApresRemplacement`) : `remplacee`, celle dont elle prend la suite. Ce qui ne se lit pas :
 * code 2 ; d'un autre format : code 1, sauf celui d'un format d'avant à côté d'un fichier qui en est aussi
 * (`previous`, #818, #1026).
 */
async function lireInstance(chemin: string, octets: Uint8Array, previous?: FormerFormat): Promise<{ brut: string | null; attente?: string; instance?: InstanceState; remplacee?: InstanceState }> {
  let brut: string;
  let attente: string | undefined;
  try {
    const lu = await etatGarde(chemin, empreinte(octets));
    if (lu.brut === null) return { brut: null };
    ({ brut, attente } = lu);
  } catch (err) {
    throw new Arret(2, `Ce qui décrit l’instance de la ligne de commande, ${chemin}, ne se lit pas : ${err instanceof Error ? err.message : String(err)}. Rien n’a été écrit.`);
  }
  let g: Partial<InstanceGardee> | null = null;
  try {
    g = JSON.parse(brut) as Partial<InstanceGardee>;
  } catch {
    /* illisible : dit ci-dessous */
  }
  if (!g || typeof g !== 'object' || g.format !== INSTANCE_FORMAT || typeof g.instance?.siteId !== 'string' || typeof g.fichier !== 'string')
    throw new Arret(2, `Ce qui décrit l’instance de la ligne de commande, ${chemin}, ne se lit pas : ce n’est pas l’état d’une instance de Tirelire. Rien n’a été écrit ; retirez-le pour repartir d’une instance neuve.`);
  if (typeof g.version !== 'number' || (g.version < OLDEST_READ && !(previous && g.version === previous.format)) || g.version > FORMAT_VERSION)
    throw new Arret(1, `Ce qui décrit l’instance de la ligne de commande, ${chemin}, est d’un autre format (${String(g.version)}, ici ${FORMAT_VERSION}) : ${LIEU.mettezAJourPourUneInstance}, ou retirez-le pour repartir d’une instance neuve. Rien n’a été écrit.`);
  return { brut, ...(attente ? { attente } : {}), ...(g.fichier === empreinte(octets) ? { instance: g.instance } : { remplacee: g.instance }) };
}

/** Le fichier ouvert par l'instance de la ligne de commande. */
interface Session {
  /** Le chemin du fichier, absolu. */
  chemin: string;
  octets: Uint8Array;
  store: LedgerStore;
  /** Ce qui était à côté du fichier, tel quel ; `null` : rien. */
  instanceLue: string | null;
  /** Où attendait `instanceLue`, laissé là par une écriture tuée en chemin (`etatGarde`) : l'écriture suivante le met à sa place. */
  attente?: string;
  /** L'instance qui ouvre n'est encore gardée nulle part : aucune à côté du fichier, ou le fichier n'est plus tel qu'elle l'a laissé. */
  neuve: boolean;
  /** L'instant de l'écriture : toute horloge et toute date écrite en part. */
  at: number;
  /** Le fichier n'existe pas encore : ce qui s'écrira le crée. */
  absent: boolean;
  /** Le geste ne change que ce qui décrit l'instance : le fichier reste tel quel, octet pour octet. */
  fichierInchange?: boolean;
  /** Le geste a tiré au sort une clé neuve (#742) : elle ne se compare pas d'un appel à l'autre. */
  cleNeuve?: boolean;
  /** Le geste ne changerait rien : rien ne se propose, et la raison se dit (#926). */
  sansObjet?: string;
  /** Ce qui reste à faire une fois la proposition écrite, et seulement alors. */
  ensuite?: () => Promise<void>;
}

/**
 * Ouvre le fichier comme l'application l'ouvre (D58), au nom de l'instance de la ligne de commande :
 * celle qui est à côté du fichier, ou une instance neuve dont l'identité diffère de toutes celles dont
 * le fichier porte des lignes. `fixe` : l'instant et l'identité d'une proposition à valider. `creer` : un
 * fichier qui n'existe pas encore s'ouvre vide. `heure` : l'heure de l'instance, quand le geste dure ; sans
 * elle, celle de l'ouverture. Un fichier d'un format d'avant ne s'ouvre que pour se lire (`lecture`), et la sortie
 * d'erreur le dit ; une commande qui écrirait, dedans ou à côté, est refusée (#818, #1026).
 */
async function ouvrirSession(fichier: string, io: Io, fixe?: { at: number; site: string }, creer = false, heure?: () => number, lecture = false): Promise<Session> {
  const chemin = resolve(io.cwd, fichier);
  let octets = new Uint8Array();
  let absent = false;
  try {
    octets = new Uint8Array(await readFile(chemin));
  } catch (err) {
    absent = creer && (err as NodeJS.ErrnoException).code === 'ENOENT';
    if (!absent) throw new Arret(2, `Lecture impossible de ${fichier} : ${err instanceof Error ? err.message : String(err)}`);
  }
  let previous: FormerFormat | undefined;
  if (!absent) {
    const verdict = await verdictDe(fichier, octets);
    if (verdict.code !== 0) throw new Arret(1, verdict.lignes.join('\n'));
    previous = verdict.previous;
    if (previous && !lecture)
      throw new Arret(1, `${fichier} est ${formerOrigin(previous)} : cette version le lit, mais n’écrit ni dedans, ni à côté. Convertissez-le dans un autre fichier, « remplacer-donnees <nouveau fichier> --par-fichier ${fichier} », et écrivez dans celui-là. Rien n’a été écrit.`);
  }
  const lue = await lireInstance(cheminInstance(chemin), octets, previous);
  const at = fixe?.at ?? Date.now();
  for (;;) {
    const siteId = fixe?.site ?? newSiteId();
    const instance = lue.instance ?? (lue.remplacee ? instanceApresRemplacement(lue.remplacee, siteId) : { siteId });
    const store = await LedgerStore.create({ sqlJs: await SQL(), ...(absent ? {} : { bytes: octets, verifier: true }), instance, now: heure ?? (() => at) });
    // Une instance neuve n'a l'identité d'aucune dont le fichier porte des lignes ; celles que l'ouverture
    // vient de dater, dans un fichier fabriqué ou repris du format 11, sont les siennes.
    const siennes = store.rowsNewerThan({}).filter((r) => siteOf(r.hlc) === store.siteId).length;
    if (store.convertedFrom) io.erreur(direLaReprise(fichier, store.convertedFrom, store.takeover?.pairs));
    if (lue.instance || siennes <= store.completion.horloges.length + (store.takeover?.pairs ?? 0)) return { chemin, octets, store, instanceLue: lue.brut, ...(lue.attente ? { attente: lue.attente } : {}), neuve: !lue.instance, at, absent };
    store.close();
    if (fixe) throw new Arret(1, 'La proposition ne correspond plus au fichier. Rien n’a été écrit ; faites une nouvelle proposition.');
  }
}

/**
 * Refuse, code 2, un chemin de paquet ou de copie (`quoi`) qui désigne le fichier ou ce qui décrit
 * l'instance à côté : il s'écrirait par-dessus, et rien ne s'en retrouverait. Les chemins se comparent
 * résolus.
 */
async function pasSurLeFichier(chemin: string, fichier: string, quoi = 'le paquet'): Promise<void> {
  const cible = await cheminReel(chemin);
  for (const proche of [fichier, cheminInstance(fichier)])
    if (cible === (await cheminReel(proche)))
      throw new Arret(2, `${chemin} est ${proche === fichier ? 'le fichier' : 'ce qui décrit l’instance de la ligne de commande, à côté du fichier'} : ${quoi} l’écraserait. Rien n’a été écrit ; donnez un autre chemin.`);
}

/** Ce qui se garde à côté d'un fichier de cette empreinte, en JSON. À chaque écriture s'oublie, à l'heure de cette machine, le secret d'une invitation périmée (#941). `lastHlc` : l'horloge à garder, si ce n'est pas celle du magasin (#790). */
function aGarder({ store }: Session, fichier: string, lastHlc?: string): string {
  coeur.forgetExpiredInvitation(store, Date.now());
  const gardee: InstanceGardee = { format: INSTANCE_FORMAT, version: FORMAT_VERSION, fichier, instance: { ...store.instanceState(), ...(lastHlc ? { lastHlc } : {}) } };
  return JSON.stringify(gardee, null, 2);
}

/**
 * Écrit, ensemble, le fichier et ce qui décrit l'instance ; une écriture interrompue laisse le fichier tel quel, ou, entre les deux, ce que
 * l'ouverture suivante achève (`etatGarde`). `avant` : ce qui se vérifie juste avant de remplacer ce qui est sur le disque ; un refus ne laisse rien.
 */
async function enregistrer(session: Session, avant?: () => Promise<void>): Promise<void> {
  const octets = session.store.export();
  const garde = aGarder(session, empreinte(octets));
  const instance = cheminInstance(session.chemin);
  const tmpFichier = `${session.chemin}.ecriture-${process.pid}`;
  const surDisque = session.attente ? await readFile(instance, 'utf8').catch(() => null) : session.instanceLue;
  const tmpInstance = `${nomDEcriture(instance, surDisque)}${process.pid}`;
  let remplace = false;
  try {
    await writeFile(tmpInstance, garde, { mode: 0o600 });
    if (octets.length) await writeFile(tmpFichier, octets);
    await avant?.();
    await rename(tmpFichier, session.chemin);
    remplace = true;
    await rename(tmpInstance, instance);
  } catch (err) {
    await rm(tmpFichier, { force: true });
    if (!remplace) await rm(tmpInstance, { force: true });
    if (err instanceof Arret) throw err;
    throw new Arret(2, `Écriture impossible à côté de ${session.chemin} : ${err instanceof Error ? err.message : String(err)}`);
  }
  await continuerDApres(session, garde, octets);
  session.absent = false;
}

/** Garde ce qui décrit l'instance, sans toucher au fichier (un paquet fait, un nom donné, une invitation). Elle porte la clé du jeu : lisible de l'utilisateur seul. */
async function enregistrerInstance(session: Session, avant?: () => Promise<void>, lastHlc?: string): Promise<void> {
  const garde = aGarder(session, empreinte(session.octets), lastHlc);
  const instance = cheminInstance(session.chemin);
  const tmp = `${instance}.ecriture-${process.pid}`;
  try {
    await writeFile(tmp, garde, { mode: 0o600 });
    await avant?.();
    await rename(tmp, instance);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
  await continuerDApres(session, garde, session.octets);
}

/** La session continue d'après ce qu'elle vient d'écrire. */
async function continuerDApres(session: Session, garde: string, octets: Uint8Array): Promise<void> {
  if (session.attente) await rm(session.attente, { force: true });
  delete session.attente;
  Object.assign(session, { instanceLue: garde, octets } satisfies Partial<Session>);
}

/** Le fichier et ce qui décrit l'instance sont-ils encore tels que la session les a ouverts ? */
async function estInchange({ chemin, octets, instanceLue, absent }: Session): Promise<boolean> {
  const fichier = await readFile(chemin).then(empreinte, (err: NodeJS.ErrnoException) => (err.code === 'ENOENT' ? undefined : null));
  const instance = await etatGarde(cheminInstance(chemin), fichier ?? undefined).then((e) => e.brut, () => undefined);
  return fichier === (absent ? undefined : empreinte(octets)) && instance === instanceLue;
}

/** Refuse, code 3, si le fichier ou ce qui décrit l'instance n'est plus tel que la session l'a ouvert (D58) : ce qui l'a changé est plus récent. `auRelais` : ce qu'il en est de ses dépôts. */
async function exigerInchange(session: Session, auRelais = 'ce qui était au relais y est encore', quand = 'pendant l’échange'): Promise<void> {
  if (!(await estInchange(session)))
    throw new Arret(3, `Le fichier, ou ce qui décrit l’instance, a changé ${quand} : une autre commande l’a écrit, ou il a été remplacé. Rien n’a été écrit par-dessus ; ${auRelais}.`);
}

/** Le même refus pour une commande qui n'envoie rien. */
const inchangeIci = (session: Session) => () => exigerInchange(session, 'relancez la commande', 'pendant la commande');

/**
 * Une copie des données de la page, ouverte au nom de son instance (#615) : une commande qui écrit y fait son
 * geste, et la page garde ses données et son horloge telles quelles.
 */
async function copieDeLaPage({ store: tenu, sqlJs }: Page): Promise<Session> {
  const at = tenu.now();
  const octets = tenu.export();
  const store = await LedgerStore.create({ sqlJs, bytes: octets, instance: tenu.instanceState(), now: () => at });
  return { chemin: '', octets, store, instanceLue: null, neuve: false, at, absent: false };
}

/** Une ligne que la commande écrirait : sa table, son identifiant, son nom, ce qui lui arrive, et chaque colonne qui change. */
export interface Changement {
  table: string;
  id: string;
  name: string;
  /** `removed` : la ligne n'est plus dans le fichier, dont les données ont été remplacées (#561). */
  change: 'created' | 'modified' | 'deleted' | 'removed';
  /** L'horloge qui la date : celle de l'instance de la ligne de commande, ou de l'instance d'où elle vient. */
  hlc: string;
  columns: Array<{ column: string; before: SqlValue; after: SqlValue }>;
}

function etat(store: LedgerStore): Map<string, RowState> {
  return new Map(store.rowsNewerThan({}).map((r) => [`${r.t}\u0000${r.id}`, r]));
}

/** Toutes les lignes d'un dépôt, celles sans horloge comprises : le compte principal à son défaut (D40). */
function etatEntier(store: LedgerStore): Map<string, RowState> {
  return new Map([...store.allRows()].map((r) => [`${r.t}\u0000${r.id}`, r]));
}

/**
 * La marque des données d'un fichier ouvert. Des lignes sans horloge — un fichier fabriqué — se datent à
 * l'ouverture, de l'instant et de l'instance qui ouvrent : la marque se lit alors comme si une même
 * instance l'ouvrait toujours au même instant, pour que le même fichier ait toujours la même.
 */
async function marqueDeLaSession({ absent, octets, store }: Session): Promise<string> {
  if (absent) return '';
  if (!store.completion.horloges.length) return marqueDesDonnees(store);
  const lu = await LedgerStore.create({ sqlJs: await SQL(), bytes: octets, verifier: true, instance: { siteId: '0'.repeat(12) }, now: () => 0 });
  try {
    return marqueDesDonnees(lu);
  } finally {
    lu.close();
  }
}

function changements(avant: Map<string, RowState>, apres: Map<string, RowState>): Changement[] {
  const out: Changement[] = [];
  for (const [cle, a] of apres) {
    const b = avant.get(cle);
    const cols = [...new Set([...Object.keys(b?.v ?? {}), ...Object.keys(a.v)])];
    if (b && b.hlc === a.hlc && cols.every((c) => (b.v[c] ?? null) === (a.v[c] ?? null))) continue;
    out.push({
      table: a.t,
      id: a.id,
      name: rowName(a),
      change: !b ? 'created' : !b.v['deleted_at'] && a.v['deleted_at'] ? 'deleted' : 'modified',
      hlc: a.hlc,
      columns: cols.map((column) => ({ column, before: b?.v[column] ?? null, after: a.v[column] ?? null })).filter((c) => c.before !== c.after),
    });
  }
  for (const [cle, b] of avant) {
    if (apres.has(cle)) continue;
    out.push({ table: b.t, id: b.id, name: rowName(b), change: 'removed', hlc: b.hlc, columns: Object.entries(b.v).filter(([, v]) => v !== null).map(([column, before]) => ({ column, before, after: null })) });
  }
  return out;
}

/** Un conflit, tel que l'affichage des conflits de l'application le montre (D58). */
function conflitRendu(c: Conflict) {
  return { table: c.table, id: c.rowId, name: conflictName(c), kept: c.kept, discarded: c.discarded, differences: conflictDifferences(c) };
}

/** La validation d'une proposition : son instant, l'identité de l'instance qui écrirait, l'empreinte de ce qui s'écrirait. */
function jeton(at: number, site: string, digest: string): string {
  return `${at}.${site}.${digest}`;
}

/** `redire` : le refus répète ce qui a été donné ; non là où ce pourrait être un secret (#790). */
function lireJeton(v: string, redire = true): { at: number; site: string; digest: string } {
  const m = /^(\d{13})\.([0-9a-f]{12})\.([0-9a-f]{64})$/.exec(v);
  if (!m) throw new MalAppelee(`--valider attend la proposition que la commande a rendue (« proposal ») : ${redire ? `« ${v} »` : 'ce qui est donné'} n’en est pas une.`);
  return { at: Number(m[1]), site: m[2]!, digest: m[3]! };
}

/** Ce qu'une commande qui écrit reçoit pour faire son geste. */
export interface Geste {
  store: LedgerStore;
  lu: Lu;
  io: Io;
  /** L'instant du geste : toute date qu'il écrit en vient. */
  at: Date;
  /** Un identifiant neuf, le même à la proposition et à sa validation. */
  nouvelId(): string;
  /** Le fichier ouvert ; un geste qui remplace toutes les données y pose le dépôt qui les remplace. */
  session: Session;
}

/**
 * Les identifiants neufs d'un geste fait à l'instant `at` par l'instance `site` : chacun de la forme
 * d'un UUID v7 daté de `at`, et le même d'un appel à l'autre, dans le même ordre.
 */
export function generateurIds(at: number, site: string): () => string {
  let n = 0;
  return () => {
    const t = uuidv7(at);
    const h = empreinte(`${at}.${site}.${n++}`);
    return `${t.slice(0, 13)}-7${h.slice(0, 3)}-${(8 | (parseInt(h[3]!, 16) & 3)).toString(16)}${h.slice(4, 7)}-${h.slice(7, 19)}`;
  };
}

const VALIDER: Argument = {
  forme: '--valider <proposition>',
  dit: 'écrit la proposition que la commande a rendue sans lui (« proposal »), à relancer avec les mêmes arguments ; sans lui, la commande propose et n’écrit rien',
};

const SORTIES_ECRITURE = {
  0: 'sans --valider : la proposition est rendue, rien n’est écrit ; avec : elle est écrite, et rendue',
  1: 'le fichier, le paquet ou ce qui décrit l’instance est refusé, le cœur refuse l’écriture, ou la proposition ne correspond plus à ce qui s’écrirait : rien n’est écrit',
  2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas sur le disque : rien n’est écrit',
} as const;

/**
 * Une commande qui écrit (#526) : appelée sans `--valider`, elle fait son geste sur le fichier ouvert en
 * mémoire et rend ce qu'il écrirait, sans rien écrire ; avec, elle refait le même geste au même instant
 * et au nom de la même instance, et n'écrit que si ce qui s'écrirait est exactement ce qu'elle a
 * proposé. Ce qu'elle écrit, le magasin l'écrit (D89). Appelée par le copilote, elle propose sur une copie
 * des données de la page, et ne fait que cela (`Page.proposer`). `avant` : ce qui se refuse avant d'ouvrir le
 * fichier ; `creer` : un fichier qui n'existe pas encore se crée.
 */
export function ecriture(options: readonly string[], geste: (g: Geste) => Record<string, unknown> | Promise<Record<string, unknown>>, drapeaux: readonly string[] = [], { avant: verifier, creer }: { avant?: (lu: Lu, io: Io) => void | Promise<void>; creer?: boolean } = {}) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--valider', ...options], 'Donnez le chemin du fichier où écrire.', drapeaux, io);
    const valider = lu.options.get('--valider');
    const fixe = valider === undefined ? undefined : lireJeton(valider);
    await verifier?.(lu, io);
    const session = io.page ? await copieDeLaPage(io.page) : await ouvrirSession(lu.fichier!, io, fixe, creer);
    const { store, at } = session;
    try {
      const marque = io.page ? marqueDesDonnees(store) : '';
      const avant = etat(store);
      const nouvelId = generateurIds(at, store.siteId);
      let rendu: Record<string, unknown>;
      try {
        // Les identifiants neufs que le cœur crée sont ceux de `nouvelId` : les mêmes à la proposition et à sa validation (#527).
        rendu = await withIdSource(nouvelId, () => geste({ store, lu, io, at: new Date(at), nouvelId, session }));
      } catch (err) {
        if (err instanceof RowRefused || err instanceof FormatRefused) throw new Arret(1, err.message);
        throw err;
      }
      if (store.laissees.size) rendu = { ...rendu, leftAsIs: { operationIds: [...store.laissees], message: direLaissees(store.laissees.size) } };
      const changes = session.store === store ? changements(avant, etat(store)) : changements(session.absent ? new Map() : etatEntier(store), etatEntier(session.store));
      if (io.page) {
        const apres = etat(store);
        io.page.proposer(marque, changes.map((c) => apres.get(`${c.table}\u0000${c.id}`)!));
        // Ni l'horloge, ni l'identité de l'instance, ni la proposition à redonner : ce qui décrit l'instance ne part jamais (D103).
        io.sortie(JSON.stringify({ written: false, changes: changes.map(({ hlc: _hlc, ...c }) => c), ...rendu }, null, 2));
        return 0;
      }
      const demande = args.filter((_, i) => args[i] !== '--valider' && args[i - 1] !== '--valider');
      // L'identité du jeu, quand le geste la change pour une autre qu'il a lue ; tirée au sort, elle ne se compare pas.
      const jeu = session.store.datasetIdDrawn ? null : session.store.datasetId;
      // La clé du jeu et l'adresse du relais, quand le geste les change : par une empreinte, jamais rendues.
      const cle = session.cleNeuve ? 'neuve' : hasDatasetKey(session.store) ? keyId(session.store) : null;
      const relais = relayAddress(session.store) ?? null;
      const digest = empreinte(JSON.stringify({ demande, chemin: session.chemin, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId, jeu, cle, relais, changes }));
      const source = { file: lu.fichier };
      if (session.sansObjet !== undefined) {
        if (fixe) throw new Arret(1, `${session.sansObjet} Rien n’a été écrit.`);
        io.sortie(JSON.stringify({ source, written: false, proposal: null, instance: session.store.siteId, changes: [], ...rendu }, null, 2));
        return 0;
      }
      if (!fixe) {
        io.sortie(JSON.stringify({ source, written: false, proposal: jeton(at, store.siteId, digest), instance: session.store.siteId, changes, ...rendu }, null, 2));
        return 0;
      }
      if (fixe.digest !== digest)
        throw new Arret(1, 'La proposition ne correspond plus à ce qui s’écrirait : le fichier, ce qui décrit l’instance ou la demande ont changé depuis, ou elle est déjà écrite. Rien n’a été écrit ; faites une nouvelle proposition.');
      const avantDEcrire = coeur.memberList(store) ? inchangeIci(session) : undefined;
      await (session.fichierInchange ? enregistrerInstance(session, avantDEcrire) : enregistrer(session, avantDEcrire));
      await session.ensuite?.();
      io.sortie(JSON.stringify({ source, written: true, instance: session.store.siteId, changes, ...rendu }, null, 2));
      return 0;
    } finally {
      if (session.store !== store) session.store.close();
      store.close();
    }
  };
}

/** L'identité du jeu se garde dans le fichier : sans elle, refuse (code 1) de l'annoncer à un autre appareil. */
function exigerLIdentite({ store }: Session, fichier: string, rien: string): void {
  if (!store.completion.identite) return;
  throw new Arret(1, `${fichier} ne porte pas l’identité de son jeu de données : chaque paquet en porterait une différente, chaque invitation aussi, et les appareils n’y verraient pas le même jeu. ${rien} Écrivez d’abord dans le fichier par une commande qui propose puis valide (« Écrit dans le fichier : oui » dans l’aide), ou ouvrez-le dans l’application et exportez-le : il reçoit son identité et la garde.`);
}

/** Où écrire un texte (`quoi`) : `--sortie`, ou à côté du fichier ; hors du clone du dépôt (`porte` dit ce qu'il porte), et ni sur le fichier ni sur ce qui décrit l'instance ; refuse (code 2) sinon. */
async function cheminDuTexte(lu: Lu, io: Io, session: Session, suffixe: string, quoi: string, porte: string): Promise<string> {
  const sortie = lu.options.get('--sortie');
  const chemin = sortie !== undefined ? resolve(io.cwd, sortie) : `${session.chemin}.${suffixe}.txt`;
  await horsDuDepot(chemin, `${chemin} est ${LIEU.dans} : ${LIEU.raison(porte)}. Rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`);
  await pasSurLeFichier(chemin, session.chemin, quoi);
  return chemin;
}
/** L'adresse de l'application que porte une invitation (`--application`), si elle est donnée. */
function adresseDeLApplication(lu: Lu): { appAddress?: string } {
  const adresse = lu.options.get('--application');
  if (adresse === undefined) return {};
  if (!/^https?:$/.test(URL.canParse(adresse) ? new URL(adresse).protocol : '')) throw new MalAppelee('--application attend l’adresse de l’application, en https://.');
  return { appAddress: adresse };
}

/** Commence le groupe du jeu du fichier qui se trouve dans un dossier d'essai, comme `inviter` ; rend le chemin de l'invitation. */
async function inviterEssai(dossier: string): Promise<string> {
  const fichier = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'))!;
  const invitation = join(dossier, 'invitation-essai.txt');
  await executer(['inviter', join(dossier, fichier), '--sans-relais', '--sortie', invitation], { cwd: dossier, sortie: () => undefined, erreur: () => undefined });
  return invitation;
}

async function groupeEssai(dossier: string): Promise<string[]> {
  await rm(await inviterEssai(dossier));
  return [];
}

/** Écrit un paquet d'essai dans un dossier : une autre instance du fichier qui s'y trouve, que le fichier a fait entrer dans son groupe, et qui a changé un réglage. */
async function paquetEssai(dossier: string): Promise<string> {
  const fichier = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  const autre = await LedgerStore.create({ sqlJs: await SQL(), ...(fichier ? { bytes: new Uint8Array(await readFile(join(dossier, fichier))), verifier: true } : {}) });
  try {
    if (fichier) {
      const invitation = await inviterEssai(dossier);
      const [demande, reponse] = [join(dossier, 'demande-essai.txt'), join(dossier, 'reponse-essai.txt')];
      coeur.requestEntry(autre, coeur.readEntryInvitation(await readFile(invitation, 'utf8')), { name: 'Essai' });
      await writeFile(demande, await coeur.entryRequestText(autre));
      let proposal = '';
      const args = ['approuver', join(dossier, fichier), '--demande', demande, '--sortie', reponse];
      await executer(args, { cwd: dossier, sortie: (t) => (proposal = (JSON.parse(t) as { proposal: string }).proposal), erreur: () => undefined });
      await executer([...args, '--valider', proposal], { cwd: dossier, sortie: () => undefined, erreur: () => undefined });
      await coeur.readEntryReply(autre, await readFile(reponse, 'utf8'));
      for (const f of [invitation, demande, reponse]) await rm(f);
    } else coeur.beginGroup(autre);
    autre.setSetting('principalCushion', 12345);
    const chemin = join(dossier, 'paquet-essai.json');
    await writeFile(chemin, (await makeBundleFile(autre, undefined, 'Essai')).text);
    return chemin;
  } finally {
    autre.close();
  }
}

/** Une ligne qu'un LLM a changée, désignée et nommée. */
function ligneDeLlm(store: LedgerStore, l: coeur.ChangedLine & { now: coeur.LineValue }) {
  const row = l.table === 'sub_operations' ? store.rowState('operations', l.id) : store.rowState(l.table, l.id);
  return { table: l.table, id: l.id, ...(l.level !== undefined ? { level: l.level } : {}), name: row ? rowName(row) : l.id };
}

/** Fait entrer un LLM dans le groupe du fichier d'un dossier d'essai, et en reçoit une ligne ; rend de quoi y revenir. */
async function retourEssai(dossier: string): Promise<string[]> {
  const fichier = join(dossier, (await readdir(dossier)).find((f) => f.endsWith('.sqlite'))!);
  const muet: Io = { cwd: dossier, sortie: () => undefined, erreur: () => undefined };
  let rendu: Record<string, any> = {};
  const lire: Io = { ...muet, sortie: (t) => void (rendu = JSON.parse(t) as Record<string, any>) };
  const fait = async (...args: string[]) => {
    await executer(args, lire);
    await executer([...args, '--valider', rendu['proposal'] as string], lire);
  };
  const [invitation, demande, reponse, paquet] = ['invitation-llm.txt', 'demande-llm.txt', 'reponse-llm.txt', 'paquet-llm.json'].map((f) => join(dossier, f)) as [string, string, string, string];
  await fait('inviter', fichier, '--llm', '--sans-relais', '--sortie', invitation);
  const llm = await LedgerStore.create({ sqlJs: await SQL() });
  try {
    coeur.requestEntry(llm, coeur.readEntryInvitation(await readFile(invitation, 'utf8')), { name: 'Essai' });
    await writeFile(demande, await coeur.entryRequestText(llm));
    await fait('approuver', fichier, '--demande', demande, '--sortie', reponse);
    await coeur.readEntryReply(llm, await readFile(reponse, 'utf8'));
    await executer(['faire-paquet', fichier, '--sortie', paquet], muet);
    await receiveBundleFile(llm, await readFile(paquet, 'utf8'));
    llm.upsert('categories', { id: 'categorie-du-llm', name: 'Du LLM', nature: 'expense' });
    await writeFile(paquet, (await makeBundleFile(llm, undefined, 'Essai')).text);
    await fait('recevoir-paquet', fichier, '--paquet', paquet);
    await executer(['changements-llm', fichier], lire);
    return ['--llm', (rendu['llms'] as Array<{ id: string }>)[0]!.id];
  } finally {
    llm.close();
    for (const f of [invitation, demande, reponse, paquet]) await rm(f, { force: true });
  }
}

// ── Le relais (#562) ──────────────────────────────────────────────────────────────────────────

/** Un message sans l'adresse d'un salon, que le réseau peut y avoir mise : son nom se tire de la clé (D84). */
const sansSalon = (texte: string) => texte.replace(/\/r\/[\w-]{43}[^\s)]*/g, '/r/…');

/** L'adresse que donne `--relais`, jugée comme à l'écran, avant toute requête ; refuse (code 2) celle qui ne peut pas servir. */
function relaisDonne(lu: Lu): string | undefined {
  const adresse = lu.options.get('--relais')?.trim();
  if (adresse === undefined) return undefined;
  // Ne pas la redire : le nom d'un salon se tire de la clé.
  if (/\/r\/[\w-]{43}(?![\w-])/.test(adresse)) throw new MalAppelee('--relais attend l’adresse d’un relais, pas celle d’un salon : retirez « /r/ » et ce qui le suit. Rien n’a été écrit ni envoyé.');
  const refus = relayAddressProblem(adresse);
  if (refus) throw new MalAppelee(`--relais : ${refus} Rien n’a été écrit ni envoyé.`);
  return adresse;
}

/** Le relais par qui se synchroniser ; refuse (code 1), en disant quoi faire, ce qui ne peut pas l'être. */
function relaisOuRefus(session: Session, fichier: string, adresse: string | undefined): string {
  const { store } = session;
  exigerLIdentite(session, fichier, 'Rien n’est envoyé.');
  if (!hasDatasetKey(store)) throw new Arret(1, `${REFUSAL_MESSAGES['sans-cle']} Par la ligne de commande : inviter, ou rejoindre avec l’invitation de l’autre appareil.`);
  if (needsNewInvitation(store)) throw new Arret(1, `${REFUSAL_MESSAGES['cle-remplacee']} Rejoignez avec elle (commande rejoindre). Rien n’a été écrit ni envoyé.`);
  if (adresse === undefined)
    throw new Arret(1, `${relayDeclined(store) ? 'Ces données se relient sans relais.' : 'Aucun relais n’est retenu pour ces données.'} Donnez l’adresse du relais dont se servent vos autres appareils : --relais <adresse> ; ou échangez un paquet (faire-paquet, recevoir-paquet). Rien n’a été écrit ni envoyé.`);
  const refus = relayAddressProblem(adresse);
  if (refus) throw new Arret(1, `Le relais retenu ne peut pas servir. ${refus} Donnez-en une autre : --relais <adresse>. Rien n’a été écrit ni envoyé.`);
  return adresse;
}

/** Les données que l'instance a demandées manquent-elles encore, et le conseil de l'écran quand personne ne répond. */
const manqueRendu = (store: LedgerStore) => ({
  missing: awaitingRest(store),
  ...(awaitingRest(store) ? { missingText: requestUnanswered(store) ? UNANSWERED_REQUEST_TEXT : 'Il manque encore des données : elles sont demandées aux autres appareils, et viendront quand l’un d’eux se synchronisera.' } : {}),
});

/** Ce qui part d'abord aux anciens salons qui restent à prévenir (#742, #913), avec l'adresse de leurs relais ; rien s'il n'y en a pas. */
const annoncesDites = (annonces: readonly string[]) =>
  annonces.length ? ` D’abord, ce que l’ancien salon gardait s’efface, et l’annonce que la clé a été remplacée y part, chiffrée, à ${annonces.join(' et à ')} ; ce salon est alors fermé.` : '';

/** Ce qui part d'abord, dans un groupe, aux salons quittés qui restent à couper (#923). */
const coupuresDites = (cuts: ReadonlyArray<{ relay: string }>) =>
  cuts.length ? ` D’abord, ces données et l’annonce de la nouvelle clé partent, chiffrées, au relais, et l’ancien salon, à ${[...new Set(cuts.map((c) => c.relay))].join(' et à ')}, s’efface et se ferme.` : '';

/** « Arrêter et effacer » (#913) : proposé, rien ne part ; validé, le relais efface, puis l'instance l'oublie, qu'il ait effacé ou non. */
async function arreterEtEffacer(lu: Lu, io: Io): Promise<number> {
  const valider = lu.options.get('--valider');
  const fixe = valider === undefined ? undefined : lireJeton(valider);
  const session = await ouvrirSession(lu.fichier!, io, fixe, false, () => Date.now());
  const { store, at } = session;
  try {
    exigerLIdentite(session, lu.fichier!, 'Rien n’est envoyé, et le relais n’est pas arrêté.');
    const relay = relayAddress(store);
    exigerDansLeGroupe(store);
    const cuts = coupures(store);
    const sansObjet =
      relay === undefined ? 'Aucun relais n’est retenu pour ces données.'
      : relayAddressProblem(relay) ? `Le relais retenu ne peut pas servir. ${relayAddressProblem(relay)}`
      : !hasDatasetKey(store) ? 'Ces données n’ont pas de clé : rien d’elles n’est au relais.'
      : needsNewInvitation(store) ? 'La clé de ce jeu a été remplacée : ce que le relais garde sous l’ancienne sert à prévenir les autres appareils.'
      : undefined;
    if (relay === undefined || sansObjet) throw new Arret(1, `${sansObjet} Pour vous passer de relais, relancez sans --effacer. Rien n’a été écrit ni envoyé.`);
    const digest = empreinte(JSON.stringify({ commande: 'arreter-relais', chemin: session.chemin, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId, relay }));
    if (!fixe) {
      const annonces = pendingKeyNotices(store).map((a) => a.relay);
      io.sortie(JSON.stringify({ source: { file: lu.fichier }, written: false, proposal: jeton(at, store.siteId, digest), text: RELAY_ERASE_OFFER + annoncesDites(annonces) + coupuresDites(cuts), relay, ...(cuts.length ? { cuts } : {}), ...(annonces.length ? { keyNotices: annonces } : {}), instance: store.siteId }, null, 2));
      return 0;
    }
    if (fixe.digest !== digest)
      throw new Arret(1, 'La proposition ne correspond plus à ce qui se ferait : le fichier, ce qui décrit l’instance ou les arguments ont changé depuis. Rien n’a été écrit ni envoyé ; faites une nouvelle proposition.');
    const relai = parLeRelais(session);
    const { redirect, name, signal, beforeSending } = relai.options;
    const erased = await eraseRelayDeposits(store, { url: relay, redirect, beforeSending }, name, signal);
    if (relai.refus()) throw relai.refus()!;
    declineRelay(store);
    const auRelais = erased ? 'ce que le relais gardait est effacé, et il n’est pas arrêté : relancez arreter-relais' : 'le relais n’a pas confirmé l’effacement, et il n’est pas arrêté : relancez arreter-relais';
    try {
      // Couper, dans un groupe, a pu recevoir des lignes (#923).
      await (relai.garde.change() === 'fichier' && tientUnGroupe(store) ? enregistrer : enregistrerInstance)(session, () => exigerInchange(session, auRelais));
    } catch (err) {
      if (err instanceof Arret) throw err;
      throw new Arret(2, `Écriture impossible à côté de ${lu.fichier} : ${err instanceof Error ? err.message : String(err)} ; ${auRelais}.`);
    }
    io.sortie(JSON.stringify({ source: { file: lu.fichier }, written: true, erased, text: relayStoppedText(erased), relay, instance: store.siteId }, null, 2));
    return 0;
  } finally {
    store.close();
  }
}

// ── Le groupe (#941) ──────────────────────────────────────────────────────────────────────────

const SANS_GROUPE = 'Ces données n’ont pas encore de groupe : la première invitation le commence (inviter).';
/** L'instance tient-elle la liste des membres d'un groupe ? */
const tientUnGroupe = (store: LedgerStore) => coeur.memberList(store) !== undefined;

/** Refuse, code 1, d'échanger un jeu d'avant : ses appareils sont d'abord à approuver (#925, point 2). */
function exigerUnGroupe(store: LedgerStore): void {
  try {
    coeur.refuseBeforeGroup(store);
  } catch (err) {
    throw err instanceof FormatRefused ? new Arret(1, `${err.message} Par la ligne de commande : ${needsNewInvitation(store) ? 'rejoindre, avec l’invitation que fait l’autre appareil' : 'inviter commence le groupe'}.`) : err;
  }
}

/** Refuse, code 1, avec les mots du cœur, si l'instance est hors du groupe qu'elle tient. */
function exigerDansLeGroupe(store: LedgerStore, rien = 'Rien n’a été écrit ni envoyé.'): void {
  const sort = coeur.groupStanding(store);
  if (sort) throw new Arret(1, `${sort.text} ${rien}`);
}

/** Écrit un texte à remettre, lisible de l'utilisateur seul, en entier ou pas du tout. */
async function ecrireLeTexte(chemin: string, texte: string, reprise: string): Promise<void> {
  const tmp = `${chemin}.ecriture-${process.pid}`;
  try {
    await writeFile(tmp, `${texte}\n`, { mode: 0o600 });
    await rename(tmp, chemin);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw new Arret(2, `Écriture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}. ${reprise}`);
  }
}

/** Lit un texte remis par l'autre appareil (`option`), posé hors du clone du dépôt. */
async function lireLeTexte(lu: Lu, io: Io, option: string, porte: string): Promise<string> {
  const p = lu.options.get(option)!;
  const chemin = resolve(io.cwd, p);
  await horsDuDepot(chemin, `${p} est ${LIEU.dans} : ${LIEU.raison(porte)}. Le fichier n’a pas été lu, et rien n’a été écrit ; posez-le ${LIEU.horsCourt}.`);
  try {
    return await readFile(chemin, 'utf8');
  } catch (err) {
    throw new Arret(2, `Lecture impossible de ${p} : ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Ce que l'instance ouverte a de plus que ce qui est écrit, et comment le garder. */
function suivi(session: Session) {
  const { store } = session;
  const etatDe = () => JSON.stringify(store.instanceState());
  let ecrit = { marque: marqueDesDonnees(store), jeu: store.datasetId, etat: etatDe() };
  const change = (): 'fichier' | 'instance' | undefined => {
    const fichier = session.absent || store.completion.identite || store.datasetId !== ecrit.jeu || marqueDesDonnees(store) !== ecrit.marque;
    if (!fichier && etatDe() === ecrit.etat) return undefined;
    // Des lignes que l'ouverture vient de dater s'écrivent avec la première chose qui se garde (D58).
    return fichier || store.completion.horloges.length ? 'fichier' : 'instance';
  };
  let gardes = 0;
  return {
    change,
    /** Quelque chose a-t-il déjà été écrit ? */
    ecrit: () => gardes > 0,
    async garder(avant: () => Promise<void>): Promise<void> {
      const quoi = change() ?? (session.attente ? 'instance' : undefined);
      if (!quoi) return;
      try {
        await (quoi === 'fichier' ? enregistrer : enregistrerInstance)(session, avant);
      } catch (err) {
        throw err instanceof Arret ? err : new Arret(2, `Écriture impossible à côté de ${session.chemin} : ${err instanceof Error ? err.message : String(err)}`);
      }
      gardes++;
      ecrit = { marque: marqueDesDonnees(store), jeu: store.datasetId, etat: etatDe() };
    },
  };
}

interface GesteDuGroupe {
  store: LedgerStore;
  lu: Lu;
  io: Io;
  session: Session;
}
/** Ce qu'un geste montre avant d'être validé, ce qui se valide en plus de l'état ouvert et des arguments, et le geste. `aussitot` : il ne se propose pas. */
interface GestePrevu {
  montre?: Record<string, unknown>;
  vu?: unknown;
  aussitot?: boolean;
  faire(): Promise<Record<string, unknown>>;
}

/**
 * Une commande du groupe : elle montre ce qu'elle ferait, puis le fait sur validation, si le fichier, ce qui décrit l'instance, les arguments et ce
 * qu'elle a montré sont les mêmes. À l'heure où elle est lancée, et non à celle de sa proposition : une invitation périmée ne s'approuve plus.
 */
function gesteDuGroupe(nom: string, manque: string, options: readonly string[], drapeaux: readonly string[], prevoir: (g: GesteDuGroupe) => Promise<GestePrevu>, { creer = false, avant }: { creer?: boolean; avant?: (lu: Lu, io: Io) => Promise<void> } = {}) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--valider', ...options], manque, drapeaux);
    const valider = lu.options.get('--valider');
    const fixe = valider === undefined ? undefined : lireJeton(valider);
    await avant?.(lu, io);
    const session = await ouvrirSession(lu.fichier!, io, fixe, creer, () => Date.now());
    const { store, at } = session;
    const source = { file: lu.fichier };
    try {
      if (!creer) exigerLIdentite(session, lu.fichier!, 'Rien n’est fait.');
      const { montre, vu, aussitot, faire } = await prevoir({ store, lu, io, session });
      if (aussitot && fixe) throw new MalAppelee('--valider ne sert pas ici : ce geste ne se propose pas.');
      if (!aussitot) {
        const demande = args.filter((_, i) => args[i] !== '--valider' && args[i - 1] !== '--valider');
        const digest = empreinte(JSON.stringify({ commande: nom, demande, chemin: session.chemin, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId, vu: vu ?? null }));
        if (!fixe) {
          io.sortie(JSON.stringify({ source, written: false, proposal: jeton(at, store.siteId, digest), instance: store.siteId, ...montre }, null, 2));
          return 0;
        }
        if (fixe.digest !== digest)
          throw new Arret(1, 'La proposition ne correspond plus à ce qui se ferait : le fichier, ce qui décrit l’instance, un texte lu ou les arguments ont changé depuis, ou elle est déjà faite. Rien n’a été écrit ni envoyé ; faites une nouvelle proposition.');
      }
      const rendu = await faire();
      io.sortie(JSON.stringify({ source, written: true, instance: store.siteId, ...rendu }, null, 2));
      return 0;
    } catch (err) {
      if (err instanceof FormatRefused) throw new Arret(1, err.message);
      throw err;
    } finally {
      store.close();
    }
  };
}

/** Garde ce qui décrit l'instance après un geste du groupe, si rien ne l'a changé entre-temps. */
async function garderLInstance(session: Session): Promise<void> {
  try {
    await enregistrerInstance(session, inchangeIci(session));
  } catch (err) {
    throw err instanceof Arret ? err : new Arret(2, `Écriture impossible à côté de ${session.chemin} : ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Une heure, telle que les commandes la rendent. */
const heureRendue = (ms: number) => new Date(ms).toISOString();
/** La même, à l'heure de cette machine, pour une phrase. */
const heureDite = (ms: number) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** Les échanges par un relais dans un groupe : leurs réglages, ce qu'ils ont lu, et ce qui se garde avant que rien ne parte. */
function parLeRelais(session: Session) {
  const { store } = session;
  const garde = suivi(session);
  const arret = new AbortController();
  const lectures: DepositsResult[] = [];
  let refus: Arret | undefined;
  return {
    garde,
    lectures,
    /** Pourquoi l'instance n'a pas pu se garder, s'il le faut. */
    refus: () => refus,
    options: {
      redirect: 'manual' as const,
      name: deviceName(store),
      signal: arret.signal,
      received: (l: DepositsResult) => void lectures.push(l),
      // Tuée ensuite, l'instance a déjà la clé, la liste et les lignes dont les autres vont dépendre.
      beforeSending: async () => {
        if (!tientUnGroupe(store)) return;
        try {
          await garde.garder(() => exigerInchange(session));
        } catch (err) {
          refus = err instanceof Arret ? err : new Arret(2, String(err));
          arret.abort(refus);
          throw refus;
        }
      },
    },
  };
}

/** Le message d'une étape qui a manqué, sans salon, ni ce que l'échange entier dira mieux. */
const manqueDit = (err: unknown) => sansSalon(err instanceof Error ? err.message : String(err)).replace(' Rien n’a été écrit ni déposé.', '');

/** Ce que des lectures du relais ont donné, tel que `synchroniser` le rend. */
function lecturesRendues(store: LedgerStore, lectures: readonly DepositsResult[]): Record<string, unknown> {
  const entendus = new Map(lectures.flatMap((l) => l.heard.map((h) => [h.site, h.clockAhead] as const)));
  const passes = lectures.reduce((n, l) => n + l.skipped, 0);
  return {
    bundles: lectures.reduce((n, l) => n + l.bundles, 0),
    applied: lectures.reduce((n, l) => n + l.applied, 0),
    conflicts: lectures.flatMap((l) => l.conflicts).map(conflitRendu),
    clocksAhead: [...entendus.values()].filter((c) => c !== undefined),
    toKnow: [...(passes ? [skippedDepositsText(passes)] : []), ...(lectures.at(-1)?.tooRecent ? [TOO_RECENT_DEPOSIT_TEXT] : [])],
    asking: [...new Map(lectures.flatMap((l) => l.asking.map((a) => [a.site, a] as const))).values()],
    ...deLlmRendu(store, { assistants: lectures.reduce<coeur.AssistantReceipt[]>((t, l) => coeur.addReceipts(t, l.assistants ?? []), []), setAside: lectures.reduce((n, l) => n + (l.setAside ?? 0), 0) }),
  };
}

/** Ce qu'une réception a apporté de LLM, ce qui en attend et ce qui s'en écarte (#926), pour qui échange. */
function deLlmRendu(store: LedgerStore, { assistants = [], setAside = 0 }: Pick<coeur.AssistantsField, 'assistants' | 'setAside'>) {
  const detail = natureRendue(store).kind === 'appareil' ? ' changements-llm rend chaque ligne, avant et après, et revenir-en-arriere y revient.' : '';
  return {
    llmChanges: assistants.map((a) => ({ ...a, name: coeur.memberName(a.name, 'assistant'), text: `${coeur.llmReceiptText(a)}${detail}` })),
    llmWaiting: (coeur.groupView(store).waiting ?? []).map((w) => ({ id: w.id, name: coeur.memberName(w.name, 'assistant'), text: coeur.llmWaitingText(w) })),
    llmSetAside: setAside,
    ...(setAside ? { llmSetAsideText: coeur.llmSetAsideText(setAside) } : {}),
  };
}
const DE_LLM_RENDU =
  '« llmChanges », chaque LLM dont des lignes sont arrivées, même par un autre appareil : combien il en a ajouté (« added »), modifié (« modified ») et supprimé (« deleted »), et la même chose en clair (« text »), à dire à l’utilisateur ; « llmWaiting », les LLM dont des écritures attendent des données qui manquent ici, et ce qu’il y a à faire (« text ») ; « llmSetAside », combien de lignes ont été écartées parce qu’un LLM les donnait au nom d’un autre, et « llmSetAsideText »';

/** La nature sous laquelle cette instance est du groupe (#926), et ce qu'elle entraîne pour un LLM. */
function natureRendue(store: LedgerStore): { kind?: string; kindText?: string } {
  const kind = coeur.groupView(store).members?.find((m) => m.here)?.kind;
  return kind === undefined ? {} : { kind, kindText: kind === 'assistant' ? 'Ce fichier est entré comme LLM.' : 'Ce fichier est entré comme appareil. Si vous êtes un LLM, l’invitation était la mauvaise : ne lisez ni n’écrivez rien de plus, dites-le à l’utilisateur, et demandez-lui de radier ce fichier, puis d’« Autoriser un LLM ».' };
}

const COUPURES_RENDUES = '« cuts », les coupures qui ne sont pas finies : l’adresse du relais (« relay »), ceux qui y lisent encore (« removed ») et la même chose en clair (« text »)';
const coupures = (store: LedgerStore) => coeur.pendingCuts(store).map(({ relay, removed, text }) => ({ relay, removed, text }));

/** La demande d'un nouveau, telle que l'hôte la voit. */
const demandeurRendu = ({ asking, kind }: coeur.InvitationView) =>
  asking && { id: asking.id, name: coeur.memberName(asking.name, kind), kind, number: asking.number, alreadyMember: asking.member ?? null, removed: asking.removed, text: coeur.entryAskingText(asking, kind) };

/** Les réponses qui restent à remettre, telles que les commandes les rendent. */
const reponsesRendues = (store: LedgerStore) => coeur.pendingReplies(store).map(({ id, name, accepted, relay }) => ({ id, name, accepted, relay: relay ?? null, text: relay ? `La réponse à « ${name} » partira par le relais à la prochaine synchronisation.` : `La réponse à « ${name} » reste à remettre par un fichier (remettre-reponse).` }));

const SI_PERDU = 'Si l’utilisateur dit que plus aucun appareil ayant la nouvelle clé ne peut inviter, inviter --appareil-perdu commence le groupe d’ici.';

/** `inviter` (#941, #925) : une invitation sans clé. Sur un jeu sans groupe, elle le commence. */
const inviter = gesteDuGroupe('inviter', 'Donnez le chemin du fichier du jeu où inviter.', ['--application', '--relais', '--sortie'], ['--llm', '--sans-relais', '--appareil-perdu', '--annuler'], async ({ store, lu, io, session }) => {
  if (lu.options.has('--annuler')) {
    if (lu.options.size > 1) throw new MalAppelee('--annuler va seul : la commande annule l’invitation en cours, et n’en fait pas d’autre.');
    return {
      aussitot: true,
      async faire() {
        if (!['waiting', 'asked', 'several'].includes(coeur.currentInvitation(store)?.status ?? '')) throw new Arret(1, 'Aucune invitation n’est en cours : rien n’est à annuler.');
        coeur.cancelInvitation(store);
        await garderLInstance(session);
        return { cancelled: true, text: 'L’invitation est annulée : plus personne ne peut entrer avec elle. Une réponse déjà donnée part quand même.' };
      },
    };
  }
  const llm = lu.options.has('--llm');
  if (llm && lu.options.has('--application')) throw new MalAppelee('--application et --llm ne vont pas ensemble : l’invitation d’un LLM se colle dans la conversation, et ne s’ouvre pas dans l’application.');
  const adresse = adresseDeLApplication(lu);
  // Devant un salon fermé sans rien dire de la clé neuve, un appareil invite, sous une clé neuve : le cœur le dit et le fait.
  const ferme = coeur.groupStanding(store)?.status === 'closed';
  if (!ferme) exigerDansLeGroupe(store, 'Aucune invitation n’est faite.');
  const donne = relaisDonne(lu);
  if (donne !== undefined && lu.options.has('--sans-relais')) throw new MalAppelee('--relais et --sans-relais ne vont pas ensemble.');
  const retenu = relayAddress(store);
  // Un jeu d'avant : ses autres appareils sont à approuver, et cela se dit avant de commencer.
  const davant = coeur.needsGroup(store);
  // La clé en a été remplacée ailleurs : seul l'utilisateur sait si plus aucun appareil ne peut l'inviter (#965).
  const perdu = lu.options.has('--appareil-perdu');
  if (perdu && !coeur.replacedElsewhere(store)) throw new Arret(1, `${coeur.DEVICE_LOST_USELESS_TEXT} Relancez inviter sans --appareil-perdu.`);
  if (!perdu && coeur.replacedElsewhere(store)) throw new Arret(1, `${coeur.groupNeededText(store)} Sa nouvelle invitation se donne à rejoindre. Aucune invitation n’est faite, et rien n’est envoyé. ${SI_PERDU}`);
  if (!perdu) coeur.peutInviter(store);
  const commence = !tientUnGroupe(store);
  const kind = llm ? ('assistant' as const) : ('appareil' as const);
  // Rien n'invite un LLM avant que ce qu'il pourra faire n'ait été montré (#926).
  const avertissement = { ...(llm ? { kind, llmWarnings: coeur.LLM_WARNINGS, commandLine: coeur.COMMAND_LINE_ADDRESS } : {}), ...(perdu ? { deviceLost: coeur.DEVICE_LOST_WARNINGS } : davant ? { firstInvitation: coeur.FIRST_INVITATION_WARNING } : {}) };
  const ditDeLInvitation = `${coeur.INVITATION_HARMLESS_TEXT}${llm ? ` ${coeur.LLM_INVITATION_TEXT}` : ''}`;
  const chemin = await cheminDuTexte(lu, io, session, 'invitation', 'l’invitation', 'une invitation fait demander à entrer dans le groupe');
  const nom = deviceName(store);
  const relais = lu.options.has('--sans-relais') ? undefined : (donne ?? retenu);
  const options = { kind, ...(nom ? { name: nom } : {}), ...adresse, ...(perdu ? { deviceLost: true } : {}) };
  const rendre = async (texte: string): Promise<Record<string, unknown>> => {
    const { until } = coeur.currentInvitation(store)!;
    await ecrireLeTexte(chemin, texte, 'L’invitation n’est donnée nulle part : relancez inviter avec un autre chemin, une nouvelle la remplacera.');
    return {
      invitation: chemin, kind, until: heureRendue(until!), text: `${ditDeLInvitation} Elle vaut jusqu’à ${heureDite(until!)}.`,
      groupStarted: commence, ...(nom ? { name: nom } : {}), ...(relais ? { relay: relais } : {}),
      next: llm
        ? `L’utilisateur colle le contenu de ce fichier dans la conversation avec le LLM. ${relais ? 'Une fois sa demande déposée, synchroniser dit ici qui demande et son nombre ; approuver ou refuser y répond. S’il ne joint pas le relais, il rend sa demande en texte : approuver la lit (--demande).' : 'Le LLM rend sa demande en texte : enregistrez-la dans un fichier, qu’approuver ou refuser lit (--demande).'}`
        : relais
        ? 'Donnez ce fichier à l’autre appareil. Une fois sa demande déposée, synchroniser dit ici qui demande et son nombre ; approuver ou refuser y répond.'
        : 'Donnez ce fichier à l’autre appareil, qui rend sa demande dans un fichier : approuver ou refuser la lit (--demande).',
    };
  };
  if (!relais) {
    const faire = async () => {
      const texte = coeur.inviteToGroup(store, { ...options, withoutRelay: true });
      await garderLInstance(session);
      return rendre(texte);
    };
    if (davant)
      return {
        montre: {
          ...avertissement, invitation: chemin,
          text: `Le groupe de ces données commence, et rien ne part.${retenu && !perdu ? ` Ce qui attend au relais ${retenu} n’est pas lu, et vos autres appareils n’y sont prévenus qu’à la prochaine synchronisation : sans --sans-relais, la commande passe d’abord par lui.` : ''} ${ditDeLInvitation}`,
        },
        faire,
      };
    if (!ferme && !llm) return { aussitot: true, faire };
    return { montre: { ...avertissement, invitation: chemin, text: `${ferme ? 'Le salon de ces données est fermé, et rien n’y dit la nouvelle clé : cet appareil en tire une, et invite sous elle. ' : ''}Rien ne part. ${ditDeLInvitation}` }, faire };
  }
  const refus = relayAddressProblem(relais);
  if (refus) throw new Arret(1, `Le relais retenu ne peut pas servir. ${refus} Invitez sans relais (--sans-relais), ou changez d’adresse (synchroniser --relais <adresse>). Aucune invitation n’est faite, et rien n’est envoyé.`);
  const envois = commence
    ? [
        ...(davant && retenu && !perdu ? [{ relay: retenu, text: 'Ce que vos autres appareils y ont déposé se lit d’abord ; puis l’annonce, chiffrée, que la clé a été remplacée : l’ancien salon s’efface et se ferme avec elle.' }] : []),
        { relay: relais, text: 'Toutes ces données et la liste des membres, chiffrées avec une clé neuve.' },
      ]
    : coeur.dataSendings(store, relais, nom);
  return {
    montre: {
      ...avertissement,
      invitation: chemin,
      relay: relais,
      warning: [...new Set([relais, ...envois.map((e) => e.relay)].flatMap(relayWarning))],
      toSend: envois,
      text: `L’invitation porte l’adresse du relais, et ne se fait qu’une fois toutes ces données déposées là, chiffrées : celui qui entrera les y trouvera. Si le relais ne répond pas, il n’y a pas d’invitation ; --sans-relais en fait une sans rien envoyer. ${ditDeLInvitation}`,
      toReceive: 'Ce que les autres appareils ont déposé s’écrira dans le fichier.',
    },
    async faire() {
      const relai = parLeRelais(session);
      let texte: string;
      try {
        texte = await coeur.inviteThroughRelay(store, relais, { ...options, ...relai.options });
      } catch (err) {
        const devance = !perdu && coeur.replacedElsewhere(store);
        const dit = `${relai.refus()?.message ?? (devance ? coeur.groupNeededText(store)! : manqueDit(err))} Aucune invitation n’est faite.`;
        if (!relai.garde.ecrit() && !relai.garde.change()) throw new Arret(1, `${dit} Rien n’a été écrit.`);
        if (!relai.refus()) await relai.garde.garder(() => exigerInchange(session));
        throw new Arret(3, `${dit} Ce qui avait été reçu et déposé avant est gardé ; ${devance ? `donnez l’invitation de l’autre appareil à rejoindre. ${SI_PERDU}` : `relancez inviter, ou invitez avec --sans-relais${perdu ? ' ; le groupe est commencé, et --appareil-perdu ne sert plus' : ''}.`}`);
      }
      noterSynchronisation(store, { date: todayISO(), moyen: 'relais' });
      await relai.garde.garder(() => exigerInchange(session));
      return { ...(await rendre(texte)), ...lecturesRendues(store, relai.lectures), cuts: coupures(store) };
    },
  };
});

/** `rejoindre` par approbation (#941, points 4, 5 et 9) : demander à entrer, lire la réponse, ou renoncer. */
const demanderAEntrer = gesteDuGroupe('rejoindre', 'Donnez le chemin du fichier où entrer.', ['--invitation', '--reponse', '--sortie', '--nom'], ['--sans-relais', '--annuler'], async ({ store, lu, io, session }) => {
  const voies = ['--invitation', '--reponse', '--annuler'].filter((o) => lu.options.has(o));
  if (voies.length !== 1) throw new MalAppelee('Donnez soit --invitation <chemin>, soit --reponse <chemin>, soit --annuler.');
  if (!lu.options.has('--invitation') && (lu.options.has('--sortie') || lu.options.has('--sans-relais') || lu.options.has('--nom'))) throw new MalAppelee('--sortie, --sans-relais et --nom ne vont qu’avec --invitation.');
  const nomDonne = lu.options.get('--nom')?.trim();
  if (nomDonne === '') throw new MalAppelee('--nom attend le nom sous lequel se présenter.');
  if (session.absent && !lu.options.has('--invitation')) throw new Arret(2, `Lecture impossible de ${lu.fichier} : il n’existe pas.`);
  if (lu.options.has('--annuler'))
    return {
      aussitot: true,
      async faire() {
        if (!coeur.currentEntryRequest(store)) throw new Arret(1, 'Aucune demande d’entrer n’est en cours : rien n’est à annuler.');
        coeur.cancelEntryRequest(store);
        await garderLInstance(session);
        return { cancelled: true, text: 'La demande est annulée : ce fichier est comme avant elle. Une réponse qui viendrait ne se lira plus.' };
      },
    };
  if (lu.options.has('--reponse')) {
    const texte = await lireLeTexte(lu, io, '--reponse', 'une réponse porte la clé des données, fermée pour cet appareil');
    const garde = suivi(session);
    const r = await coeur.readEntryReply(store, texte);
    const rendu = r.accepted
      ? {
          accepted: true, ...natureRendue(store), effect: r.effect, ...(r.host ? { host: r.host } : {}), toApproveAgain: r.toApproveAgain,
          text: `L’accord ${r.host ? `de « ${r.host} » ` : ''}fait entrer cet appareil dans le groupe : il en prend la clé et la liste. Ses données ne changent pas.${r.toApproveAgain.length ? ` À approuver de nouveau : ${r.toApproveAgain.map((n) => `« ${n || 'un appareil sans nom'} »`).join(', ')}.` : ''}`,
          next: 'Échangez ensuite un paquet de toutes les données dans chaque sens (faire-paquet, recevoir-paquet), ou synchronisez.',
        }
      : { accepted: false, ...(r.host ? { host: r.host } : {}), reason: r.reason, text: r.text };
    return {
      montre: rendu,
      vu: empreinte(texte),
      async faire() {
        await garde.garder(inchangeIci(session));
        return rendu;
      },
    };
  }
  const texte = await lireLeTexte(lu, io, '--invitation', 'une invitation fait demander à entrer dans le groupe');
  const invitation = coeur.readEntryInvitation(texte);
  if (coeur.datasetEffect(store, invitation.dataset) === 'refused') throw new Arret(1, autreJeu(lu.fichier!));
  const relais = lu.options.has('--sans-relais') ? undefined : invitation.relay;
  if (relais && lu.options.has('--sortie')) throw new MalAppelee('Cette invitation passe par un relais : aucun fichier de demande ne s’écrit. Pour passer par un fichier, ajoutez --sans-relais.');
  const chemin = relais ? undefined : await cheminDuTexte(lu, io, session, 'demande', 'la demande', 'une demande fait entrer cet appareil');
  const avant = coeur.currentEntryRequest(store)?.number;
  const held = !store.isBlank();
  const garde = suivi(session);
  const nomDAvant = deviceName(store);
  if (nomDonne !== undefined && nomDonne !== nomDAvant) setDeviceName(store, nomDonne);
  const demande = coeur.requestEntry(store, invitation, { name: deviceName(store), relay: relais !== undefined });
  const texteDeLaDemande = chemin && (await coeur.entryRequestText(store));
  const { number } = coeur.currentEntryRequest(store) ?? demande;
  const deja = number !== undefined && number === avant;
  if (deja && nomDonne !== undefined && nomDonne !== nomDAvant) throw new Arret(1, 'La demande en cours pour cette invitation porte déjà un nom, et n’en change pas. Pour vous présenter sous un autre, annulez-la (--annuler), puis recommencez. Rien n’a été écrit.');
  const hote = invitation.name ? `« ${invitation.name} »` : 'l’appareil qui invite';
  const commun = {
    ...(invitation.name ? { host: invitation.name } : {}), ...(relais ? { relay: relais } : { request: chemin }), name: deviceName(store) ?? null, alreadyAsked: deja,
    ...(invitation.relayRefused && !lu.options.has('--sans-relais') ? { relayRefused: invitation.relayRefused } : {}),
  };
  return {
    montre: {
      ...commun, ...(deja ? { number } : {}),
      text: coeur.entryRequestWarning({ host: invitation.name, relay: relais, held }),
      ...(avant !== undefined && !deja ? { replaces: 'La demande en cours sur ce fichier, faite pour une autre invitation, est remplacée.' } : {}),
    },
    vu: { invitation: empreinte(texte), relais: relais ?? null },
    async faire() {
      await garde.garder(inchangeIci(session));
      if (chemin) await ecrireLeTexte(chemin, texteDeLaDemande!, 'La demande est retenue : relancez rejoindre avec la même invitation et un autre chemin, elle y sera la même.');
      return {
        ...commun, number,
        text: `Cet appareil demande à entrer. Son nombre : ${number}. Comparez-le avec celui que montre ${hote} : s’ils sont les mêmes, approuvez là-bas ; sinon, refusez.`,
        next: relais
          ? 'Lancez synchroniser : elle dépose la demande. Une fois approuvée sur l’autre appareil, relancez-la : elle lit la réponse et reçoit les données.'
          : 'Donnez le fichier de la demande à l’autre appareil (approuver --demande), puis lisez la réponse qu’il rend : rejoindre --reponse <chemin>.',
      };
    },
  };
}, {
  creer: true,
  async avant(lu, io) {
    const chemin = resolve(io.cwd, lu.fichier!);
    if (!(await existe(chemin))) await horsDuDepot(chemin, fichierDansLeDepot(chemin));
  },
});
const autreJeu = (fichier: string) => `Cette invitation est pour un autre jeu de données que celui de ${fichier} : deux jeux ne se mélangent pas. Rien n’a été écrit. Un fichier par jeu : donnez le fichier qui tient ce jeu ou, si vous n’en avez pas, un chemin où il n’y a pas encore de fichier ; la commande l’y crée.`;
const fichierDansLeDepot = (chemin: string) => `${chemin} est ${LIEU.dans} : ${LIEU.raisonDuFichier}. Rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`;

/** Approuver ou refuser qui demande (#941, points 7 à 9). */
const repondre = (approuver: boolean) =>
  gesteDuGroupe(approuver ? 'approuver' : 'refuser', `Donnez le chemin du fichier du groupe où ${approuver ? 'approuver' : 'refuser'}.`, ['--demande', '--sortie'], [], async ({ store, lu, io, session }) => {
    if (!tientUnGroupe(store)) throw new Arret(1, `${SANS_GROUPE} Personne n’est à ${approuver ? 'approuver' : 'refuser'}.`);
    exigerDansLeGroupe(store, 'Rien n’a été écrit.');
    coeur.peutInviter(store);
    const texte = lu.options.has('--demande') ? await lireLeTexte(lu, io, '--demande', 'une demande fait entrer un appareil') : undefined;
    const vue = texte === undefined ? coeur.currentInvitation(store) : await coeur.readEntryRequest(store, texte);
    const { asking } = vue ?? {};
    if (!vue) throw new Arret(1, 'Aucune invitation n’est en cours. Faites-en une (inviter), et donnez-la à l’autre appareil. Rien n’a été écrit.');
    if (!asking)
      throw new Arret(1, `${vue.text ?? `Personne n’a encore répondu à cette invitation. ${vue.relay ? 'Lancez synchroniser, qui lit au relais qui demande' : 'Donnez la demande que rend l’autre appareil'}, ou donnez-la : --demande <chemin>.`} Rien n’a été écrit.`);
    const demandeur = demandeurRendu(vue)!;
    (approuver ? coeur.approveEntry : coeur.refuseEntry)(store, asking);
    const due = coeur.pendingReplies(store).find((r) => r.id === asking.id)!;
    const parFichier = !due.relay || lu.options.has('--sortie');
    const chemin = parFichier ? await cheminDuTexte(lu, io, session, 'reponse', 'la réponse', 'une réponse porte la clé des données, fermée pour l’autre appareil') : undefined;
    const voie = chemin ? { reply: chemin } : { relay: due.relay };
    return {
      montre: { asking: demandeur, ...voie, text: approuver ? demandeur.text : `« ${demandeur.name} » (${demandeur.number}) sera refusé : rien ne lui est donné, et l’invitation ne sert plus.` },
      vu: { id: asking.id, request: asking.request, number: asking.number, texte: texte === undefined ? null : empreinte(texte) },
      async faire() {
        await garderLInstance(session);
        if (chemin) await donnerLaReponse(session, chemin, asking.id);
        return {
          approved: approuver, asking: { id: demandeur.id, name: demandeur.name, kind: demandeur.kind, number: demandeur.number }, ...voie,
          text: approuver ? `« ${demandeur.name} » est dans le groupe.` : `« ${demandeur.name} » est refusé.`,
          next: chemin && demandeur.kind === 'assistant'
            ? `L’utilisateur colle le contenu de ce fichier dans la conversation avec le LLM, qui le lit (rejoindre --reponse)${approuver ? ' ; puis un paquet s’échange dans chaque sens (faire-paquet, recevoir-paquet)' : ''}. Lui seul peut l’ouvrir.`
            : chemin
            ? `Donnez ce fichier à l’autre appareil (rejoindre --reponse)${approuver ? ' ; puis échangez un paquet de toutes les données dans chaque sens (faire-paquet, recevoir-paquet)' : ''}. Lui seul peut l’ouvrir.`
            : `La réponse n’est pas encore partie : elle part à la prochaine synchronisation${approuver ? ', après la liste des membres et les données' : ''}. Lancez synchroniser.`,
        };
      },
    };
  });

/** Écrit la réponse due à ce demandeur, puis la dit remise. */
async function donnerLaReponse(session: Session, chemin: string, id: string): Promise<{ name: string; accepted: boolean }> {
  const r = await coeur.entryReplyText(session.store, id);
  if (!r) throw new Arret(1, 'Aucune réponse n’est à remettre. Rien n’a été écrit.');
  await ecrireLeTexte(chemin, r.text, 'La réponse est retenue : relancez remettre-reponse avec un autre chemin.');
  r.delivered();
  await garderLInstance(session);
  return { name: r.name, accepted: r.accepted };
}

/** `synchroniser` quand l'instance tient un groupe, ou demande à y entrer par un relais (#941, point 10). */
async function synchroniserLeGroupe(session: Session, donne: string | undefined, fixe: ReturnType<typeof lireJeton> | undefined, lu: Lu, io: Io): Promise<number> {
  const { store, at } = session;
  const fichier = lu.fichier!;
  exigerLIdentite(session, fichier, 'Rien n’est envoyé.');
  coeur.forgetExpiredInvitation(store, Date.now());
  const demande = coeur.currentEntryRequest(store);
  const sort = coeur.groupStanding(store);
  if (sort && sort.status !== 'waiting' && !demande?.relay) throw new Arret(1, `${sort.text} Rien n’a été écrit ni envoyé.`);
  const retenu = relayAddress(store);
  let relais = donne ?? retenu;
  if (!hasDatasetKey(store) && !demande) relaisOuRefus(session, fichier, relais);
  // D'un jeu d'avant, seule la demande d'entrer part (#925).
  if (!hasDatasetKey(store) || coeur.needsGroup(store) || (sort && sort.status !== 'waiting') || (!sort && needsNewInvitation(store))) {
    if (donne !== undefined) throw new Arret(1, 'Cet appareil attend d’entrer dans un groupe : la synchronisation passe par le relais de l’invitation. Relancez sans --relais. Rien n’a été écrit ni envoyé.');
    relais = undefined;
  } else if (sort) {
    const refus = relais === undefined ? 'Aucun relais n’est retenu.' : relayAddressProblem(relais);
    if (refus && !demande?.relay) throw new Arret(1, `${sort.text} ${refus} Rien n’a été écrit ni envoyé.`);
    if (refus) relais = undefined;
  } else if (relais !== undefined || !coeur.entryPending(store)) relais = relaisOuRefus(session, fichier, relais);
  const nom = deviceName(store);
  const digest = empreinte(JSON.stringify({ commande: 'synchroniser', chemin: session.chemin, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId, donne: donne ?? null, relais: relais ?? null, demande: demande?.relay ?? null }));
  if (!fixe) {
    const envois = coeur.groupSendings(store, relais, nom);
    const { rows, request } = relais && !sort ? depositsDue(store, relayRoomAt(store, relais).url, nom) : { rows: 0, request: false };
    io.sortie(
      JSON.stringify(
        {
          source: { file: fichier }, written: false, proposal: jeton(at, store.siteId, digest), instance: store.siteId,
          relay: relais ?? null,
          relayKept: retenu ?? null,
          relayChanges: relais !== undefined && (retenu === undefined || relayRoomAt(store, retenu).url !== relayRoomAt(store, relais).url),
          warning: [...new Set([...(relais ? [relais] : []), ...envois.map((e) => e.relay)].flatMap(relayWarning))],
          toSend: envois,
          toDeposit: { rows, request, keyNotices: pendingKeyNotices(store).map((a) => a.relay), text: envois.map((e) => `À ${e.relay} : ${e.text}`).join(' ') },
          toReceive: 'Ce que les autres appareils ont déposé s’écrira dans le fichier. Rien ne peut en être montré d’avance : le relais ne s’interroge qu’une fois l’échange validé. Le résultat dira ce qui a été reçu, et chaque ligne modifiée des deux côtés.',
          ...(demande ? { entry: { number: demande.number ?? null, ...(demande.host ? { host: demande.host } : {}), ...(demande.text ? { text: demande.text } : {}) } } : {}),
          ...(sort ? { standing: { status: sort.status, text: sort.text } } : {}),
          repliesLeft: reponsesRendues(store),
          cuts: coupures(store),
          ...manqueRendu(store),
        },
        null,
        2,
      ),
    );
    return 0;
  }
  if (fixe.digest !== digest)
    throw new Arret(1, 'La proposition ne correspond plus à ce qui partirait : le fichier, ce qui décrit l’instance ou les arguments ont changé depuis. Rien n’a été écrit ni envoyé ; faites une nouvelle proposition.');

  const relai = parLeRelais(session);
  const { garde, lectures } = relai;
  let pushed = 0;
  const problemes: string[] = [];
  let r: coeur.GroupSyncResult = { arrived: [] };
  try {
    r = await coeur.syncGroup(store, relais, { ...relai.options, deposited: (m) => void (pushed += m.type === 'lignes' ? m.rows.length : 0) });
    if (r.failure) problemes.push(manqueDit(r.failure.err));
  } catch (err) {
    problemes.push(relai.refus()?.message ?? manqueDit(err));
  }
  const { entry } = r;
  const sortDApres = coeur.groupStanding(store);
  // Hors du groupe, et déjà avant cet appel, il ne faisait que poursuivre sa demande d'y revenir : elle a abouti ou attend.
  const revient = sort && entry && entry.status !== 'closed';
  if (sortDApres && !revient) problemes.push(sortDApres.text);
  else if (r.sync?.keyReplaced && !sortDApres) problemes.push(REFUSAL_MESSAGES['cle-remplacee']);
  if (entry?.status === 'closed') problemes.push(coeur.ENTRY_ROOM_CLOSED_TEXT);
  if (problemes.length && !garde.ecrit() && !garde.change()) throw new Arret(1, `${problemes.join(' ')} Rien n’a été reçu ni déposé, et rien n’a été écrit.`);
  if (r.sync && !r.sync.keyReplaced && !sortDApres) noterSynchronisation(store, { date: todayISO(), moyen: 'relais' });
  let ecrit = false;
  if (!relai.refus())
    try {
      await garde.garder(() => exigerInchange(session));
      ecrit = true;
    } catch (err) {
      problemes.push(err instanceof Error ? err.message : String(err));
    }
  const aApprouver = new Set([...(entry?.reply?.accepted ? entry.reply.toApproveAgain : []), ...(r.sync?.toApproveAgain ?? []), ...lectures.flatMap((l) => ('toApproveAgain' in l ? (l.toApproveAgain as string[]) : []))]);
  const vue = r.host?.invitation;
  io.sortie(
    JSON.stringify(
      {
        source: { file: fichier },
        written: ecrit,
        completed: !problemes.length,
        ...(problemes.length ? { problem: problemes.join(' ') } : {}),
        instance: store.siteId,
        relay: r.relay ?? null,
        pushed,
        ...lecturesRendues(store, lectures),
        ...(entry ? { entry: { ...demandeRendue(entry), ...(entry.reply?.accepted ? natureRendue(store) : {}) } } : {}),
        askingToEnter: vue?.asking ? [demandeurRendu(vue)] : [],
        ...(vue?.text ? { invitationText: vue.text } : {}),
        arrived: r.arrived,
        toApproveAgain: [...aApprouver].map((n) => n || 'un appareil sans nom'),
        unknownAuthors: lectures.reduce((n, l) => n + (l.unknownAuthors ?? 0), 0),
        repliesLeft: reponsesRendues(store),
        ...(r.host?.closed.length ? { repliesClosed: r.host.closed.map((n) => ({ name: n || 'un appareil sans nom', text: 'La réponse n’a pas pu lui être remise : l’invitation était déjà fermée au relais. Invitez-le de nouveau.' })) } : {}),
        cuts: coupures(store),
        ...(sortDApres ? { standing: { status: sortDApres.status, text: sortDApres.text } } : {}),
        ...manqueRendu(store),
        keyNoticesLeft: pendingKeyNotices(store).map((a) => a.relay),
      },
      null,
      2,
    ),
  );
  if (!problemes.length) return 0;
  io.erreur(`La synchronisation a commencé sans aboutir. ${problemes.join(' ')}${ecrit && (sortDApres || entry?.status === 'closed') ? '' : ` Relancez synchroniser${donne !== undefined && relayAddress(store) !== donne ? ` avec --relais ${donne}` : ''} : elle reprendra, sans perte ni doublon.`}`);
  return 3;
}

// ── Le copilote (#790) ────────────────────────────────────────────────────────────────────────

/** Ce que l'essai attend au plus : un LLM de la machine peut être long à démarrer. */
const MINUTES_DE_L_ESSAI = 4;

const PAS_CELUI_DE_L_APPLICATION = 'Ce réglage n’est pas celui de l’application, qui se renseigne à son écran « Copilote » : il ne sert ici qu’à essayer un service (essayer-copilote).';
const RIEN_D_AUTRE = 'Par la ligne de commande, rien d’autre que l’essai ne part au copilote : ni question, ni donnée.';
const PAS_LA_PREUVE = 'Cela ne prouve pas que l’application pourra l’appeler : le service doit aussi accepter les appels venus de l’adresse de l’application, ce que seul l’essai de l’écran « Copilote » montre.';

/**
 * Les arguments d'une commande du copilote. Un refus n'y répète rien de ce qui a été donné : ce peut être la clé,
 * donnée à une option qui n'existe pas, ou de trop.
 */
function lireArgumentsDuCopilote(args: readonly string[], options: readonly string[], fichierSeul: string, renseigner = 'renseigner-copilote', drapeaux: readonly string[] = []): Lu {
  let fichiers = 0;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (drapeaux.includes(a)) continue;
    if (options.includes(a)) i++;
    else if (/^--?cle(?![\w-])/i.test(a)) throw new MalAppelee(`La clé ne se donne pas en argument : le terminal en garderait la trace. Posez-la vous-même dans un fichier, ${LIEU.horsCourt}, et donnez son chemin : ${renseigner}, avec --fichier-cle <chemin>. Rien n’a été écrit.`);
    else if (a.startsWith('-')) throw new MalAppelee(`Une option est inconnue. ${options.length ? `Celles de cette commande, chacune suivie d’une espace puis de sa valeur : ${options.join(', ')}` : 'Cette commande n’en a aucune'}. Rien n’a été écrit.`);
    else if (++fichiers > 1) throw new MalAppelee('Un argument est de trop : un seul fichier se lit à la fois, et chaque autre valeur suit son option. Rien n’a été écrit.');
  }
  return lireArguments(args, options, fichierSeul, drapeaux);
}

/** La clé que porte le fichier de `--fichier-cle` ; un refus (code 2) ne répète ni ce chemin, ni ce que le fichier porte. */
async function cleDuFichier(donne: string, io: Io): Promise<string> {
  const chemin = resolve(io.cwd, donne);
  let cle: string;
  try {
    if (await estDansLeDepot(chemin)) throw new Arret(2, `Le fichier de la clé est ${LIEU.dans} : ${LIEU.raison('il porte un secret')}. Il n’a pas été lu, et rien n’a été écrit ; posez-le ${LIEU.horsCourt}.`);
    cle = (await readFile(chemin, 'utf8')).trim();
  } catch (err) {
    if (err instanceof Arret) throw err;
    throw new Arret(2, `Le fichier de la clé ${(err as NodeJS.ErrnoException).code === 'ENOENT' ? 'est introuvable' : 'ne se lit pas'} : --fichier-cle attend le chemin d’un fichier qui ne porte qu’elle, et non la clé elle-même. Rien n’a été écrit.`);
  }
  if (!cle) throw new Arret(2, 'Le fichier de la clé est vide : posez-y la clé, seule. Rien n’a été écrit.');
  // Aucune commande ne prend un code de secours (D107, #940) : celui-ci partirait au service, comme sa clé.
  if (isRescueCode(cle)) throw new Arret(2, 'Le fichier de la clé porte un code de secours, et non la clé d’un service : ce code ne se donne à personne. Rien n’a été écrit ; retirez-le de ce fichier.');
  return cle;
}

/** Ce que l'écran « Copilote » montre du réglage : jamais la clé, seulement s'il y en a une. */
const copiloteRendu = (s: coeur.CopilotSettings) => ({
  address: s.address,
  calledAddress: coeur.copilotCalledAddress(s.address),
  model: s.model ?? null,
  hasKey: !!s.key,
  accepted: coeur.copilotAccepted(s),
});

/** Garde ce qui décrit l'instance ; un échec du disque se dit, code 2. */
async function garderACote(session: Session, fichier: string): Promise<void> {
  try {
    await enregistrerInstance(session);
  } catch (err) {
    throw new Arret(2, `Écriture impossible à côté de ${fichier} : ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Garde, à côté du fichier, qu'une proposition vient de servir, avant que rien ne parte : l'horloge de l'instance passe
 * l'instant de la proposition, sans quoi rien ne le dirait quand le reste ne change pas. `echec` : ce que dit un échec du
 * disque. Rend l'horloge gardée.
 */
async function servirLaProposition(session: Session, perimee: () => Arret, echec: string): Promise<string> {
  const { store, at } = session;
  const { lastHlc } = store.instanceState();
  const horloge = new coeur.HLC(store.siteId, () => at);
  if (lastHlc) horloge.receive(lastHlc);
  const servie = horloge.tick();
  try {
    await enregistrerInstance(
      session,
      async () => {
        if (!(await estInchange(session))) throw perimee();
      },
      servie,
    );
  } catch (err) {
    if (err instanceof Arret) throw err;
    throw new Arret(2, `${echec} : ${err instanceof Error ? err.message : String(err)}. Rien n’est parti.`);
  }
  return servie;
}

/** L'essai de l'écran, sans navigateur : une seule requête, et une fin, quoi que fasse le service. */
async function essayerLeCopilote(s: coeur.CopilotSettings): Promise<coeur.CopilotTrial> {
  const arret = new AbortController();
  const minuterie = setTimeout(() => arret.abort(), MINUTES_DE_L_ESSAI * 60_000);
  try {
    return await coeur.tryCopilot(s, { signal: arret.signal });
  } catch (err) {
    if (arret.signal.aborted) return { outcome: 'unreadable' };
    throw err;
  } finally {
    clearTimeout(minuterie);
    // Une réponse laissée sans être lue, celle d'une redirection, tiendrait la connexion ouverte, et la commande avec elle.
    arret.abort();
  }
}

/** Ce que dit l'essai (`copilotTrialText`), là où il n'y a pas de navigateur : ni permission, ni adresse de l'application à autoriser. */
function texteDeLEssai(essai: coeur.CopilotTrial): { title: string; todo: string; note?: string } {
  const dit = coeur.copilotTrialText(essai);
  if (essai.outcome === 'ready') return { ...dit, note: PAS_LA_PREUVE };
  if (essai.outcome === 'unreadable') return { ...dit, todo: `Plusieurs causes sont possibles : pas de réseau, ou un réseau qui refuse cette adresse ; un service arrêté, ou qui n’a pas répondu en ${MINUTES_DE_L_ESSAI} minutes ; une adresse fausse.` };
  return dit;
}

// ── La banque (D109, #1000) ───────────────────────────────────────────────────────────────────

/** Les arguments d'une commande de la banque : un refus n'y redit rien de ce qui a été donné, qui peut être la clé ou un code. */
const lireArgumentsDeLaBanque = (args: readonly string[], options: readonly string[], drapeaux: readonly string[] = []): Lu =>
  lireArgumentsDuCopilote(args, options, 'Donnez le chemin du fichier de travail.', 'renseigner-banque', drapeaux);

const PAS_DE_BANQUE = 'Aucune banque n’est renseignée ici : renseigner-banque, avec --fichier-cle <chemin du .pem> et --adresse-retour <adresse>. L’import d’un fichier (importer) reste là pour s’en passer.';
const JAMAIS_DE_LA_BANQUE = 'Ce qui ne part jamais : la clé privée, une opération, un solde, le nom d’un compte de Tirelire, le fichier.';

/** Ce qui est renseigné ; refuse, code 1, sinon. */
function banqueRenseignee(store: LedgerStore): coeur.BankSettings {
  const s = coeur.readBanking(store);
  if (!s) throw new Arret(1, `${PAS_DE_BANQUE} Rien n’est parti.`);
  return s;
}

/** La banque que nomme `--banque`, parmi celles qui ont donné un accord ; `--pays` tranche entre deux de même nom. */
function banqueNommee(s: coeur.BankSettings, lu: Lu): coeur.Bank {
  const nom = requis(lu, '--banque', 'le nom de la banque, tel que la commande banque le rend');
  const pays = lu.options.has('--pays') ? paysLu(lu) : undefined;
  const trouvees = s.banks.filter((b) => b.name === nom && (pays === undefined || b.country === pays));
  if (trouvees.length === 1) return trouvees[0]!;
  const connues = s.banks.map((b) => `« ${b.name} » (${b.country})`).join(', ');
  throw new Arret(1, `${trouvees.length ? 'Deux banques portent ce nom : précisez --pays.' : `Aucune banque de ce nom n’a donné son accord ici${connues ? ` ; celles qui l’ont : ${connues}` : ''}.`} Rien n’est parti, et rien n’a été écrit.`);
}

/** Le pays donné, en deux lettres. */
function paysLu(lu: Lu): string {
  const pays = requis(lu, '--pays', 'le pays de la banque, en deux lettres : FR pour la France').toUpperCase();
  if (!/^[A-Z]{2}$/.test(pays)) throw new MalAppelee('--pays attend deux lettres : FR pour la France.');
  return pays;
}

/** Une banque telle qu'elle se rend, avec ses comptes et leur rattachement : jamais la session. */
function banqueRendue(b: coeur.Bank, ledger: Ledger, now: number) {
  const vivants = new Map(alive(ledger.accounts).map((a) => [a.id, a.name]));
  return {
    name: b.name,
    country: b.country,
    validUntil: b.validUntil,
    ended: coeur.bankAccessEnded(b, now),
    endsSoon: coeur.bankAccessEndsSoon(b, now),
    accounts: b.accounts.map((c) => {
      const lien = b.links[c.key];
      const la = lien ? vivants.get(lien) : undefined;
      const manque = c.currency !== 'EUR' ? 'currency' : !lien ? 'notLinked' : la === undefined ? 'accountGone' : undefined;
      const homonyme = manque && manque !== 'currency' ? coeur.bankAccountNamesake(ledger, c) : undefined;
      const plus = { ...(c.card ? { card: true, warning: coeur.BANK_CARD_WARNING } : {}), ...(homonyme ? { sameNumber: { accountId: homonyme.id, accountName: homonyme.name } } : {}) };
      return { key: c.key, ...compteDeLaBanque(c), ...plus, ...(manque ? { accountId: null, note: coeur.bankSkippedText(manque, c) } : { accountId: lien, accountName: la }) };
    }),
  };
}

/** Un compte que la lecture demande ou passe, tel qu'il se rend. */
function planRendu(p: coeur.BankAccountPlan, ledger: Ledger) {
  return { bank: p.bank.name, key: p.account.key, ...compteDeLaBanque(p.account), accountId: p.accountId ?? null, ...(p.accountId ? { accountName: ledger.accounts.find((a) => a.id === p.accountId)!.name } : {}) };
}

/** Un échec du service, et la commande qui le répare ; il sort avec le code 3. */
const echecDeLaBanque = (err: unknown, suite: string): never => {
  if (!(err instanceof coeur.BankFailure)) throw err;
  throw new Arret(3, `${err.message} ${suite}`);
};

/** Ce qu'une commande qui joint Enable Banking prévoit : ce que la proposition montre, et l'envoi. */
interface EnvoiPrevu {
  /** Ce qui partira, en clair. */
  willSend: string;
  /** Qui le lira. */
  readBy: string;
  rendu?: Record<string, unknown>;
  /** Fait partir ; rend le résultat et le code de sortie. */
  envoyer(): Promise<{ rendu: Record<string, unknown>; code?: 0 | 3 }>;
}

const LU_PAR_EB = 'Enable Banking le lit, et sait par votre clé quelle application le demande.';
const LU_PAR_EB_ET_LA_BANQUE = 'Enable Banking et la banque le lisent.';

/**
 * Le geste d'une commande qui joint Enable Banking (I7) : elle propose sans que rien ne parte, puis, validée et si ni le
 * fichier, ni ce qui se garde à côté, ni les arguments n'ont changé, fait partir ce qu'elle a dit, une fois.
 */
function versLaBanque(nom: string, options: readonly string[], prevoir: (g: { session: Session; store: LedgerStore; ledger: Ledger; lu: Lu; io: Io; source: Record<string, unknown> }) => Promise<EnvoiPrevu>, drapeaux: readonly string[] = []) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArgumentsDeLaBanque(args, [...options, '--valider'], drapeaux);
    const valider = lu.options.get('--valider');
    const fixe = valider === undefined ? undefined : lireJeton(valider, false);
    const session = await ouvrirSession(lu.fichier!, io, fixe);
    const { store, at } = session;
    try {
      const donnes = [...lu.options].filter(([o]) => o !== '--valider').sort(([a], [b]) => (a < b ? -1 : 1));
      const digest = empreinte(JSON.stringify({ commande: nom, chemin: session.chemin, donnes, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId }));
      const perimee = () => new Arret(1, 'La proposition ne correspond plus : le fichier, ce qui décrit l’instance ou les arguments ont changé depuis, ou elle a déjà servi. Rien n’est parti, et rien n’a été écrit ; faites une nouvelle proposition.');
      if (fixe && fixe.digest !== digest) throw perimee();
      const source = { file: lu.fichier };
      const prevu = await prevoir({ session, store, ledger: store.load(), lu, io, source });
      if (!fixe) {
        const { willSend, readBy, rendu } = prevu;
        io.sortie(JSON.stringify({ source, sent: false, proposal: jeton(at, store.siteId, digest), to: coeur.BANK_SERVICE, willSend, readBy, neverSent: JAMAIS_DE_LA_BANQUE, ...rendu }, null, 2));
        return 0;
      }
      const servie = await servirLaProposition(session, perimee, `Rien ne s’écrit à côté de ${lu.fichier}`);
      const avant = JSON.stringify(store.instanceState());
      const fait = await prevu.envoyer().then((r) => ({ ...r, echec: undefined }), (echec: unknown) => ({ echec }));
      if (JSON.stringify(store.instanceState()) !== avant) {
        try {
          await enregistrerInstance(session, () => exigerInchange(session, 'ce que le service a répondu n’est pas gardé : refaites la demande', 'pendant l’échange'), servie);
        } catch (err) {
          // Le journal d'un échange qui a échoué n'a pas pu se garder : l'échec se dit d'abord.
          if ('echec' in fait && fait.echec !== undefined) throw fait.echec;
          if (err instanceof Arret) throw err;
          throw new Arret(3, `L’échange est fait, mais ce qu’il change ne s’écrit pas à côté de ${lu.fichier} : ${err instanceof Error ? err.message : String(err)}. Refaites la demande.`);
        }
      }
      if (!('rendu' in fait)) throw fait.echec;
      io.sortie(JSON.stringify({ source, sent: true, ...fait.rendu }, null, 2));
      return fait.code ?? 0;
    } finally {
      store.close();
    }
  };
}

/** La réponse à la question qui précède la création des comptes de la banque (`--reponse`), si elle est donnée. */
function reponseLue(lu: Lu, ledger: Ledger): Record<Id, string> | undefined {
  const brut = lu.options.get('--reponse');
  if (brut === undefined) return undefined;
  let lue: unknown;
  try {
    lue = JSON.parse(brut);
  } catch {
    /* dit ci-dessous */
  }
  if (!Array.isArray(lue) || !lue.every((x) => x && typeof x === 'object')) throw new MalAppelee('--reponse attend une liste JSON de { "accountId", "key" } : un compte de Tirelire, et la clé du compte de la banque qu’il est, ou "".');
  const vivants = new Set(alive(ledger.accounts).map((a) => a.id));
  return Object.fromEntries(
    (lue as Array<{ accountId?: unknown; key?: unknown }>).map(({ accountId, key }) => {
      if (typeof accountId !== 'string' || !vivants.has(accountId)) return refuser(`--reponse : aucun compte de Tirelire n’a l’identifiant « ${String(accountId)} ».`);
      if (typeof key !== 'string') return refuser(`--reponse : pour « ${accountId} », donnez « key », la clé du compte de la banque, ou "".`);
      return [accountId, key];
    }),
  );
}

/** Pour le test de la table : une banque inventée (D84), dont l'accord ouvre un compte que rien ne rattache. */
async function banqueEssai(dossier: string): Promise<string[]> {
  const { fichier } = await fichierEssai(dossier);
  const session = await ouvrirSession(fichier, { cwd: dossier, sortie: () => undefined, erreur: () => undefined });
  try {
    const banque: coeur.BankSettings = {
      appId: '01234567-89ab-4def-8123-456789abcdef', key: 'AA', redirectUrl: 'https://retour.invalid/',
      banks: [{ name: 'Banque d’essai', country: 'FR', sessionId: 'essai', validUntil: '2099-01-01T00:00:00Z', accounts: [{ key: 'essai', name: 'Compte de la banque d’essai', number: 'FR7600000000000000000000000', currency: 'EUR', card: false }], links: {} }],
    };
    session.store.setLocal(coeur.BANK_SETTINGS_KEY, JSON.stringify(banque));
    await enregistrerInstance(session);
    const question = coeur.bankAccountsQuestion(session.store, session.store.load());
    return question ? ['--reponse', JSON.stringify(question.accounts.map(({ accountId }) => ({ accountId, key: '' })))] : [];
  } finally {
    session.store.close();
  }
}

const TRAVAIL_DE_LA_BANQUE: Argument = { forme: '<fichier.sqlite>', dit: 'le fichier de travail, à côté duquel se garde ce qui concerne la banque ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' };
const VALIDER_LA_BANQUE: Argument = { forme: '--valider <proposition>', dit: 'fait partir ce que la commande a proposé sans lui (« proposal ») ; sans lui, rien ne part. Une proposition ne sert qu’une fois' };
const SORTIES_BANQUE = {
  0: 'sans --valider : ce qui partirait est proposé, rien n’est parti ; avec : c’est fait',
  1: 'refusé, sans que rien soit parti : le fichier ou ce qui décrit l’instance est refusé, aucune banque n’est renseignée, ce qui est demandé ne se peut pas, ou la proposition ne correspond plus',
  2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est parti',
  3: 'la requête est partie, sans aboutir : le message dit pourquoi',
};
const PAYS: Argument = { forme: '--pays <pays>', dit: 'le pays de la banque, en deux lettres : FR pour la France' };
const PROPOSE_BANQUE = `Proposée, elle ne fait rien partir : « to », l’adresse, la seule où elle envoie ; « willSend », ce qui partira ; « readBy », qui le lira ; « neverSent », ce qui ne part jamais ; à montrer avant de valider.`;


/** Où en est la demande d'entrer de cette instance, après un passage au relais. */
function demandeRendue({ status, request, reply }: coeur.EntryProgress): Record<string, unknown> {
  if (reply)
    return reply.accepted
      ? { status: 'approved', ...(reply.host ? { host: reply.host } : {}), text: `Cet appareil est entré dans le groupe${reply.host ? `, approuvé par « ${reply.host} »` : ''}.` }
      : { status: 'refused', ...(reply.host ? { host: reply.host } : {}), text: reply.text };
  const number = request?.number ?? null;
  if (status === 'closed') return { status, number, text: coeur.ENTRY_ROOM_CLOSED_TEXT };
  return { status, number, ...(request?.host ? { host: request.host } : {}), text: request?.text ?? `La demande est au relais. Comparez le nombre ${number} avec celui que montre l’autre appareil ; une fois approuvée là-bas, relancez synchroniser.` };
}

// ── Les commandes ─────────────────────────────────────────────────────────────────────────────

const VALIDER_ICI: Argument = {
  forme: '--valider <proposition>',
  dit: 'fait ce que la commande a proposé sans lui (« proposal »), à relancer avec les mêmes arguments ; sans lui, elle propose, et rien ne change',
};

/** Les codes de sortie des commandes du groupe, qui n'écrivent rien dans le fichier et n'envoient rien (#941). */
const SORTIES_DU_GROUPE = {
  0: 'sans --valider : la proposition est rendue, rien ne change ; avec : elle est faite, et rendue',
  1: 'le fichier, ou ce qui décrit l’instance, est refusé ; ces données n’ont pas de groupe, l’instance en est sortie ou n’y est qu’un LLM, et le message le dit ; ou la proposition ne correspond plus : rien n’est écrit',
  2: `la commande est mal appelée, un chemin est ${LIEU.dans} ou désigne le fichier ou ce qui décrit l’instance, ou un fichier ne se lit pas ou ne s’écrit pas ; le message dit ce qui est gardé quand un texte seul n’a pas pu s’écrire`,
  3: 'le fichier, ou ce qui décrit l’instance, a changé pendant la commande : rien n’est écrit par-dessus ; relancez',
} as const;

const SORTIES_LECTURE = {
  0: 'le document JSON est rendu',
  1: 'le fichier est refusé : le verdict de verifier-fichier, sur la sortie d’erreur, et rien d’autre',
  2: 'la commande est mal appelée (une date mal formée comprise), ou le fichier ne se lit pas sur le disque',
} as const;

/** Les fonctions du cœur que fait toute lecture : ouvrir le fichier ou l'exemple, à une date de lecture. */
const OUVERTURE = [verifierFichier, decrireProbleme, LedgerStore, exampleLedger, estDate, todayISO, exceptMonths, coeur.withPendingReadings] as const;

/** Une lecture : lit ses arguments, ouvre la source, et écrit le document JSON que `lire` compose. */
function lecture(options: readonly string[], lire: (source: Source, lu: Lu, today: ISODate) => Record<string, unknown>, drapeaux: readonly string[] = []) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--date', ...options], undefined, drapeaux, io);
    const today = lireDate(lu, '--date', jourDeLecture(io));
    const source = await ouvrir(lu, io);
    if (typeof source === 'number') return source;
    const document = { readingDate: today, source: source.source, ...lire(source, lu, today) };
    io.sortie(JSON.stringify(nommer(document, source.ledger), null, 2));
    return 0;
  };
}

/** Les options qui donnent un périmètre sans écrire un patron entier (#734), le genre que chacune porte, et ce que ses identifiants désignent. */
const OPTIONS_PERIMETRE = [['--categories', 'categories', 'categorie'], ['--tirelires', 'tirelires', 'tirelire'], ['--comptes', 'accounts', 'compte'], ['--flux', 'flows', 'flux']] as const;

/** Le patron, avec le périmètre que la commande donne à la place du sien, s'il en donne un. */
function avecPerimetre(patron: ReportPattern, lu: Lu): ReportPattern {
  const scope = perimetreDonne(lu);
  return scope ? { ...patron, scope } : patron;
}

/** Le périmètre que donnent les options, s'il y en a une ; `--sans-perimetre` : aucun élément. */
function perimetreDonne(lu: Lu): Record<string, string[]> | undefined {
  const scope = Object.fromEntries(OPTIONS_PERIMETRE.flatMap(([option, genre]) => {
    const ids = listeIds(lu, option);
    return ids ? [[genre, ids]] : [];
  }));
  const donne = Object.keys(scope).length > 0;
  if (lu.options.has('--sans-perimetre') && donne) throw new MalAppelee('Donnez un périmètre ou --sans-perimetre, pas les deux.');
  return donne || lu.options.has('--sans-perimetre') ? scope : undefined;
}

/** Le patron que la commande désigne par --patron : de l'utilisateur ou livré, le général par défaut (#628, #630). */
function patronDuProjet(ledger: Ledger, lu: Lu): ReportPattern {
  const id = lu.options.get('--patron') ?? REPORT_PATTERNS[0]!.id;
  const patron = findReportPattern(ledger, id);
  if (!patron) throw new MalAppelee(`Aucun modèle n’a l’identifiant « ${id} » : ${reportPatterns(ledger).map((p) => p.id).join(', ')}.`);
  return patron;
}

/** Le patron d'un fichier JSON, que `readReport` vérifie (#628), s'il en est donné un. */
async function patronDeFichier(lu: Lu, io: Io): Promise<ReportPattern | undefined> {
  const chemin = lu.options.get('--patron-fichier');
  if (chemin === undefined) return undefined;
  if (lu.options.has('--patron')) throw new MalAppelee('Donnez un modèle du projet (--patron) ou celui d’un fichier (--patron-fichier), pas les deux.');
  const patron = (await jsonLu(chemin, io)) as ReportPattern;
  if (typeof patron === 'object' && patron && 'origin' in patron) throw new MalAppelee('Un modèle écrit dans un fichier ne porte pas « origin », qui dit la sorte d’un modèle du projet.');
  return patron;
}

/** Ce que porte un fichier JSON ; pour le copilote, le document lui-même, donné à la place du chemin (#615). */
async function jsonLu(chemin: string, io: Io): Promise<unknown> {
  if (io.page) {
    try {
      return JSON.parse(chemin) as unknown;
    } catch {
      throw new MalAppelee('Le contenu donné n’est pas un document JSON : donnez le document lui-même, pas un chemin.');
    }
  }
  let texte: string;
  try {
    texte = await readFile(resolve(io.cwd, chemin), 'utf8');
  } catch (err) {
    throw new MalAppelee(`Lecture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    return JSON.parse(texte) as unknown;
  } catch {
    throw new MalAppelee(`${chemin} n’est pas un fichier JSON.`);
  }
}

/** Un patron du projet, tel que les commandes le rendent (#630). */
function patronRendu(ledger: Ledger, p: ReportPattern): Record<string, unknown> {
  const lignes = { categories: ledger.categories, tirelires: ledger.tirelires, accounts: ledger.accounts, flows: ledger.plannedFlows } as Record<string, Array<{ id: string; name: string }>>;
  const composition = reportComposition(p);
  return {
    id: p.id,
    name: p.name,
    ...p.origin,
    ...(p.description ? { description: p.description } : {}),
    ...patternSummary(ledger, p),
    ...(p.scope ? { scope: p.scope, scopeNames: Object.fromEntries(Object.entries(p.scope).map(([k, ids]) => [k, (ids as string[]).map((id) => lignes[k]?.find((x) => x.id === id)?.name ?? null)])) } : {}),
    requiresScope: patternRequiresScope(p),
    ...(composition ? { composition } : {}),
  };
}

/** Une commande qui écrit un patron de l'utilisateur (#630) : elle fait le geste du cœur, l'écrit, et rend le patron. */
function gestePatron(options: readonly string[], faire: (g: Geste) => ReportTemplateWrite | Promise<ReportTemplateWrite>, drapeaux: readonly string[] = []) {
  return ecriture(
    options,
    async (g) => {
      const projet = g.store.load();
      // Le périmètre du patron modifié garde la ligne supprimée qu'il porte déjà, comme à l'écran (#630, point 5 ; #798).
      const porte = projet.reportTemplates.find((t) => t.id === g.lu.options.get('--patron'))?.scope;
      for (const [option, genre, designe] of OPTIONS_PERIMETRE) for (const id of listeIds(g.lu, option) ?? []) vivant(projet, designe, id, option, porte?.[genre]);
      const r = await faire(g);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      g.store.upsert('reportTemplates', r.template);
      const ledger = g.store.load();
      return { pattern: patronRendu(ledger, findReportPattern(ledger, r.template.id)!), ...(r.unlinked ? { unlinked: r.unlinked } : {}) };
    },
    drapeaux,
  );
}

const GENRES_PERIMETRE = OPTIONS_PERIMETRE.map(([option]) => option);
const PERIMETRE_ECRIT: readonly Argument[] = [
  { forme: '--categories <id,id>', dit: 'le périmètre : ces catégories, avec leurs sous-catégories ; avec --tirelires, --comptes et --flux, c’est le périmètre entier du modèle' },
  { forme: '--tirelires <id,id>', dit: 'les tirelires du périmètre' },
  { forme: '--comptes <id,id>', dit: 'les comptes du périmètre' },
  { forme: '--flux <id,id>', dit: 'les flux du périmètre' },
];
const PATRON_ECRIT: Argument = { forme: '--patron <id>', dit: 'un de vos modèles, par son identifiant (patrons-rapport les donne)' };
const COMPOSITION: Argument = { forme: '--composition <composition.json>', dit: 'une composition, dans un fichier JSON : « blocks », une liste de { "block": <id>, "options": { … } }, et « description », sa phrase ; patrons-rapport rend celle de chaque modèle, catalogue-rapport les blocs et leurs options', copilote: { forme: '--composition <json>', dit: 'le contenu d’une composition, un document JSON, pas un chemin : « blocks », une liste de { "block": <id>, "options": { … } }, et « description », sa phrase ; patrons-rapport rend celle de chaque modèle, catalogue-rapport les blocs et leurs options' } };

/** Pour le test de la table (#526) : un patron lié enregistré dans le fichier du dossier, que la commande désigne. */
async function patronEssai(dossier: string): Promise<string[]> {
  const nom = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  if (!nom) throw new Error(`Aucun fichier .sqlite dans ${dossier}.`);
  const fichier = join(dossier, nom);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(fichier)) });
  try {
    const id = uuidv7();
    store.upsert('reportTemplates', { id, name: 'Modèle d’essai', follows: 'general' });
    await writeFile(fichier, store.export());
    return ['--patron', id];
  } finally {
    store.close();
  }
}

// ── Les opérations (#527) ─────────────────────────────────────────────────────────────────────

const FICHIER_ECRIT: Argument = { forme: '<fichier.sqlite>', dit: 'le fichier où écrire ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' };
const DATE_ECRITURE: Argument = { forme: '--date AAAA-MM-JJ', dit: 'la date de lecture, celle de l’écran ; sans elle, le jour de la machine' };
const OPERATION: Argument = { forme: '--operation <id>', dit: 'l’opération, par son identifiant' };
const AUTRE: Argument = { forme: '--autre <id>', dit: 'l’autre opération de la paire' };
const OPERATIONS: Argument = { forme: '--operations <id,id>', dit: 'les opérations désignées, par leurs identifiants séparés par des virgules' };

/** Les critères de la recherche d'Opérations, et ses critères de consultation (D36). */
const CRITERES: readonly Argument[] = [
  { forme: '--libelle <texte>', dit: 'chaque mot du texte se trouve dans le libellé de la banque, dans n’importe quel ordre, sans compter casse, accents, ponctuation ni blancs (recherche floue) ; se répète, sans --regex : l’un ou l’autre' },
  { forme: '--regex', dit: 'recherche exacte : --libelle est une expression régulière, la lecture d’avant la recherche floue ; invalide, elle ne retient aucune opération' },
  { forme: '--compte <id>', dit: 'le compte' },
  { forme: '--montant-min <centimes>', dit: 'le montant minimal, en centimes signés' },
  { forme: '--montant-max <centimes>', dit: 'le montant maximal, en centimes signés' },
  { forme: '--du AAAA-MM-JJ', dit: 'la première date' },
  { forme: '--au AAAA-MM-JJ', dit: 'la dernière date' },
];
const CONSULTATION: readonly Argument[] = [
  { forme: '--filtre <filtre>', dit: `le filtre de la liste : ${OPERATION_FILTERS.join(', ')} (« Non traitées », « Toutes », « Classées automatiquement », « Verrouillées », « Virements internes ») ; untreated par défaut, comme l’écran` },
  { forme: '--periode-courante', dit: 'seulement la période courante, celle qui contient la date de lecture' },
];
const RECHERCHE: readonly Argument[] = [...CONSULTATION, ...CRITERES];
const OPTIONS_CRITERES = ['--libelle', '--compte', '--montant-min', '--montant-max', '--du', '--au'] as const;
const OPTIONS_RECHERCHE = ['--filtre', ...OPTIONS_CRITERES] as const;
const DRAPEAUX_RECHERCHE = ['--periode-courante', '--regex'] as const;

/** Les actions du panneau des actions groupées (D26), et d'un automatisme. */
const ACTIONS: readonly Argument[] = [
  { forme: '--categorie <id>', dit: 'la catégorie à poser' },
  { forme: '--tirelire <id>', dit: 'la tirelire à poser' },
  { forme: '--ponctuelle oui|non', dit: '« Dépense ponctuelle », ou non ; sans elle, inchangé' },
  { forme: '--nommer <texte>', dit: 'le libellé de l’utilisateur à leur donner, à côté de celui de la banque, comme libeller' },
  { forme: '--etat lock|reconcile|none|unlock', dit: '« Verrouiller », « Classer automatiquement », « Ne rien faire », « Déverrouiller » ; lock par défaut, comme l’écran' },
];
/** Celles d'un automatisme qu'on modifie (#1013) : sans elles, il garde les siennes. */
const ACTIONS_MODIFIEES: readonly Argument[] = [
  { forme: '--categorie <id>', dit: 'la catégorie à poser' },
  { forme: '--tirelire <id>', dit: 'la tirelire à poser' },
  { forme: '--ponctuelle oui|non', dit: '« Dépense ponctuelle », ou non' },
  { forme: '--nommer <texte>', dit: 'le libellé de l’utilisateur à donner aux opérations importées, à côté de celui de la banque' },
  { forme: '--etat lock|reconcile|none|unlock', dit: '« Verrouiller », « Classer automatiquement », « Ne rien faire », « Déverrouiller »' },
];
const OPTIONS_ACTIONS = ['--categorie', '--tirelire', '--ponctuelle', '--nommer', '--etat'] as const;

function listeIds(lu: Lu, option: string): string[] | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  const ids = v.split(',').map((x) => x.trim()).filter(Boolean);
  if (!ids.length) throw new MalAppelee(`${option} attend au moins un identifiant.`);
  return ids;
}

function centimes(lu: Lu, option: string): number | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (!/^-?\d+$/.test(v)) throw new MalAppelee(`${option} attend un montant en centimes entiers : « ${v} » n’en est pas un.`);
  return Number(v);
}

function ouiNon(lu: Lu, option: string): boolean | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (v !== 'oui' && v !== 'non') throw new MalAppelee(`${option} attend oui ou non : « ${v} » n’est ni l’un ni l’autre.`);
  return v === 'oui';
}

function parmi<T extends string>(lu: Lu, option: string, valeurs: readonly T[]): T | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (!(valeurs as readonly string[]).includes(v)) throw new MalAppelee(`${option} attend l’une de ces valeurs : ${valeurs.join(', ')} ; « ${v} » n’en est pas une.`);
  return v as T;
}

function requis(lu: Lu, option: string, dit: string): string {
  const v = lu.options.get(option);
  if (v === undefined || v === '') throw new MalAppelee(`Donnez ${dit} : ${option}.`);
  return v;
}

/** Ce qu'un argument peut désigner parmi les lignes du projet, et comment se dit qu'il n'y est pas (#798). */
const DESIGNABLES = {
  compte: { lignes: (l: Ledger) => l.accounts, aucun: 'aucun compte vivant' },
  tirelire: { lignes: (l: Ledger) => l.tirelires, aucun: 'aucune tirelire vivante' },
  categorie: { lignes: (l: Ledger) => l.categories, aucun: 'aucune catégorie vivante' },
  flux: { lignes: (l: Ledger) => l.plannedFlows, aucun: 'aucun flux vivant' },
} as const satisfies Record<string, { lignes: (l: Ledger) => ReadonlyArray<{ id: Id; deletedAt?: string }>; aucun: string }>;

/**
 * L'identifiant donné, s'il est celui d'une ligne vivante, ou d'une ligne supprimée que l'objet modifié porte déjà
 * (`portees`) ; sinon un refus, code 1, qui nomme l'argument (`ou`) et la valeur (#798).
 */
function vivant(ledger: Ledger, genre: keyof typeof DESIGNABLES, id: unknown, ou: string, portees: readonly (Id | undefined)[] = []): Id {
  const { lignes, aucun } = DESIGNABLES[genre];
  if (typeof id === 'string' && lignes(ledger).some((x) => x.id === id && (!x.deletedAt || portees.includes(id)))) return id;
  throw new Arret(1, `${ou} : ${aucun} n’a l’identifiant « ${typeof id === 'string' ? id : JSON.stringify(id)} ». Rien n’a été écrit.`);
}

/** Comme `vivant`, pour ce que des options désignent par un identifiant ; une option absente ou vide ne désigne rien. */
function vivants(ledger: Ledger, lu: Lu, options: Readonly<Record<string, keyof typeof DESIGNABLES>>): void {
  for (const [option, genre] of Object.entries(options)) {
    const id = lu.options.get(option);
    if (id) vivant(ledger, genre, id, option);
  }
}

/** Comme `vivant`, pour ce que désigne une part ou une ligne d'un tableau JSON ; un champ absent, nul ou vide ne désigne rien. `portees` : les parts ou les lignes que l'objet modifié a déjà. */
function partVivante(ledger: Ledger, p: Record<string, unknown>, ou: string, portees: ReadonlyArray<{ categoryId?: Id; tirelireId?: Id; accountId?: Id }> = []): void {
  for (const [champ, genre] of [['categoryId', 'categorie'], ['tirelireId', 'tirelire'], ['accountId', 'compte']] as const) {
    const id = p[champ];
    if (id !== undefined && id !== null && id !== '') vivant(ledger, genre, id, `${ou}, « ${champ} »`, portees.map((l) => l[champ]));
  }
}

/** Les champs de la recherche, tels que l'écran les lit. */
function champsRecherche(lu: Lu): SearchFields {
  if (lu.options.has('--regex') && (lu.libelles?.length ?? 0) > 1) throw new MalAppelee('Avec --regex, --libelle se donne une seule fois : « a|b » dit l’un ou l’autre.');
  return {
    labelPattern: lu.libelles ?? '',
    regex: lu.options.has('--regex'),
    accountId: lu.options.get('--compte') ?? '',
    amountMin: centimes(lu, '--montant-min'),
    amountMax: centimes(lu, '--montant-max'),
    dateFrom: lu.options.has('--du') ? lireDate(lu, '--du', '') : '',
    dateTo: lu.options.has('--au') ? lireDate(lu, '--au', '') : '',
  };
}

/** La restriction que pose une ligne « non classé » du Bilan (#563), avec sa durée : elle ne part dans aucun automatisme (D36). */
const NON_CLASSEES: readonly Argument[] = [
  { forme: '--non-classees entrees|sorties', dit: 'seulement les opérations non classées de ce sens sur une durée, celles qu’une ligne « non classé » du Bilan ouvre (#563) ; le filtre est alors « all » par défaut' },
  { forme: '--periodes N', dit: 'avec --non-classees : la durée, en périodes jusqu’à celle de la date de lecture ; 6 par défaut' },
  { forme: '--tout', dit: 'avec --non-classees : la durée est tout l’historique' },
  { forme: '--duree-du AAAA-MM-JJ', dit: 'avec --non-classees et --duree-au : la durée de date à date, les périodes qui contiennent ces deux dates' },
  { forme: '--duree-au AAAA-MM-JJ', dit: 'avec --duree-du : la seconde date' },
];
const OPTIONS_NON_CLASSEES = ['--non-classees', '--periodes', '--duree-du', '--duree-au'] as const;

function restrictionNonClasse(ledger: Ledger, lu: Lu, today: ISODate): UnclassifiedRestriction | undefined {
  const sens = parmi(lu, '--non-classees', ['entrees', 'sorties'] as const);
  const options = new Map(lu.options);
  for (const [ici, bilan] of [['--du', undefined], ['--au', undefined], ['--duree-du', '--du'], ['--duree-au', '--au']] as const) {
    options.delete(ici);
    const valeur = lu.options.get(ici);
    if (bilan && valeur !== undefined) options.set(bilan, valeur);
  }
  const duree = dureeBilan({ ...lu, options }, today);
  if (!sens) {
    if (duree) throw new MalAppelee('Une durée (--periodes, --tout, --duree-du et --duree-au) accompagne --non-classees.');
    return undefined;
  }
  return { sign: sens === 'entrees' ? 1 : -1, periods: periodesDeLaDuree(ledger, today, duree ?? { periods: DEFAULT_REVIEW_HORIZON }) };
}

/** La recherche et la consultation : la sélection que le cœur en fait, et la liste qu'elle retient. */
function rechercher(ledger: Ledger, lu: Lu, today: ISODate) {
  const unclassified = lu.options.has('--non-classees') ? restrictionNonClasse(ledger, lu, today) : undefined;
  const filter = parmi(lu, '--filtre', OPERATION_FILTERS) ?? (unclassified ? 'all' : 'untreated');
  const periodOnly = lu.options.has('--periode-courante');
  const selection = searchSelection(champsRecherche(lu));
  return { filter, periodOnly, selection, unclassified, operations: listedOperations(ledger, { filter, periodOnly, selection, today, unclassified }) };
}

/** Les opérations visées : celles que `--operations` désigne, sinon tout ce que la recherche retient (D26). */
function cibles(ledger: Ledger, lu: Lu, today: ISODate): { ids: Id[]; designees: boolean; selection: AutomationSelection } {
  const ids = listeIds(lu, '--operations');
  const r = rechercher(ledger, lu, today);
  if (ids) {
    for (const id of ids) operationVivante(ledger, id);
    return { ids, designees: true, selection: r.selection };
  }
  const recherche = [...OPTIONS_RECHERCHE, ...DRAPEAUX_RECHERCHE].some((o) => lu.options.has(o));
  if (!recherche) throw new MalAppelee('Désignez les opérations (--operations) ou donnez une recherche : rien ne se choisit d’office.');
  return { ids: r.operations.map((o) => o.id), designees: false, selection: r.selection };
}

/** Une opération vivante, ou un refus qui le dit, code 1. */
function operationVivante(ledger: Ledger, id: string): Operation {
  const op = alive(ledger.operations).find((o) => o.id === id);
  if (!op) throw new Arret(1, `Aucune opération vivante n’a l’identifiant ${id}. Rien n’a été écrit.`);
  return op;
}

const PAIRE_NON_PROPOSEE = 'Cette paire d’opérations n’est pas proposée.';

/** Les deux opérations d'une paire (#578), désignées par --operation et --autre. */
function paireNommee(ledger: Ledger, lu: Lu): [Id, Id] {
  return [operationVivante(ledger, requis(lu, '--operation', 'l’opération')).id, operationVivante(ledger, requis(lu, '--autre', 'l’autre opération de la paire')).id];
}

/** Ce qu'est une saisie, quand elle est une correction ou un lissage (#472) ; rien pour une autre. */
function lectureSaisie(ledger: Ledger, o: Operation): { entry?: Exclude<EntryReading, { kind: 'entry' }> } {
  const lue = entryReading(ledger, o);
  return lue.kind === 'entry' ? {} : { entry: lue };
}
const operationRendue = (o: Operation) => ({ operationId: o.id, date: o.date, label: shownLabel(o), ...bankLabelOf(o), accountId: o.accountId, amount: o.amount, state: o.state, ...(o.origin ? { origin: o.origin } : {}) });

/** Une catégorie dans une liste où on la choisit : à sa place dans le rangement, avec son niveau (#565). */
const rangRendu = ({ c, level }: CategoryRow) => ({ categoryId: c.id, level });

/** Les noms que montre le panneau du flux : tirelires vivantes et retirées, catégories vivantes (comme Opérations). */
function nomsDuFichier(ledger: Ledger): PartNames {
  return { tirelires: alive(ledger.tirelires), categories: alive(ledger.categories).sort((a, b) => a.name.localeCompare(b.name, 'fr')), retirees: ledger.tirelires.filter((t) => t.deletedAt) };
}

/** Un geste que le cœur refuse en entier : son message, code 1, rien d'écrit. */
function refusEntier(p: Patch): void {
  if (p.refus?.length && !p.operations.length && !p.subOperations.length && !p.removedSubOperations?.length)
    throw new Arret(1, `${p.refus.map((r) => r.message).join('\n')}\nRien n’a été écrit.`);
}

/** Écrit l'écriture d'un geste ; rien à écrire : refus, code 1. */
function ecrire(store: LedgerStore, e: Ecriture, rien: string): void {
  if (!writeEcriture(store, e)) throw new Arret(1, `${direLaissees(store.laissees.size) || rien} Rien n’a été écrit.`);
}

const refusRendus = (p: Patch) => (p.refus ?? []).map((r) => ({ ...(r.operationId ? { operationId: r.operationId } : {}), message: r.message, byOperationId: r.rapprocheuse.id }));

/**
 * Les parts d'une ventilation, en JSON : `[{"kind":"fixed","amount":-1200,"categoryId":"…"}, …]`. `depart` : les parts
 * du niveau ouvert ; une ligne supprimée qu'elles portent se garde, comme à l'écran (#798).
 */
function partsVentilation(ledger: Ledger, lu: Lu, depart: DivisionLevel['division']): SubOperationDraft[] {
  const brut = requis(lu, '--parts', 'les parts de la ventilation, en JSON');
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee('--parts attend un tableau JSON de parts.');
  }
  if (!Array.isArray(v)) throw new MalAppelee('--parts attend un tableau JSON de parts.');
  return v.map((p: Record<string, unknown>, i) => {
    const n = `--parts, part ${i + 1}`;
    if (typeof p !== 'object' || p === null) throw new MalAppelee(`${n} : un objet est attendu.`);
    const share: Share =
      p['kind'] === 'fixed' && Number.isInteger(p['amount'])
        ? { kind: 'fixed', amount: p['amount'] as number }
        : p['kind'] === 'percent' && typeof p['pct'] === 'number'
          ? { kind: 'percent', pct: p['pct'] }
          : p['kind'] === 'variable'
            ? { kind: 'variable' }
            : (() => {
                throw new MalAppelee(`${n} : « kind » vaut fixed (avec « amount », en centimes signés), percent (avec « pct ») ou variable.`);
              })();
    partVivante(ledger, p, n, depart);
    const texte = (k: string) => (typeof p[k] === 'string' && p[k] ? { [k]: p[k] as string } : {});
    if (p['replenishment'] !== undefined && p['replenishment'] !== 'internal' && p['replenishment'] !== 'external') throw new MalAppelee(`${n} : « replenishment » vaut internal ou external.`);
    return { ...texte('id'), ...texte('categoryId'), ...texte('tirelireId'), ...texte('replenishment'), ...texte('date'), share } as SubOperationDraft;
  });
}

/** Les parts corrigées d'un virement à répartir, en JSON : `[{"tirelireId":"…","amount":5000}, …]`, en positif (#817) ; le cœur refuse ce qui ne se lit pas. */
function partsVirement(ledger: Ledger, lu: Lu): TransferSplitInput[] | undefined {
  const brut = lu.options.get('--parts');
  if (brut === undefined) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee('--parts attend un tableau JSON de parts.');
  }
  if (!Array.isArray(v) || v.some((p) => typeof p !== 'object' || p === null || !(p as { tirelireId?: unknown }).tirelireId))
    throw new MalAppelee('--parts attend un tableau JSON de parts, chacune avec « tirelireId » et « amount », en centimes.');
  (v as Array<Record<string, unknown>>).forEach((p, i) => partVivante(ledger, p, `--parts, part ${i + 1}`, undefined));
  return (v as Array<{ tirelireId: Id; amount?: unknown }>).map((p) => ({ tirelireId: p.tirelireId, amount: typeof p.amount === 'number' ? p.amount : undefined }));
}

/** Les deux réponses à la répartition d'un virement que le geste écrit (#877), et ses corrections pour une seule opération. */
const REPARTIR: Argument = { forme: '--repartir', dit: 'écrit aussi la répartition que l’écran montre avant d’écrire ; la proposition la rend en entier (« split ») ; refusée quand aucune répartition ne se propose' };
const LAISSER: Argument = { forme: '--laisser-non-affecte', dit: 'écrit le virement seul, non affecté, quand une répartition se propose' };
const REPONSE_UNE: readonly Argument[] = [
  REPARTIR,
  { forme: '--parts <json>', dit: 'répartir, avec les parts corrigées, en tableau JSON : chacune avec « tirelireId » et « amount », en centimes, en positif ; une tirelire absente n’a rien' },
  { forme: '--ecarter <cles>', dit: 'répartir, sauf les occurrences à ne pas toucher, par leur « key », séparées par des virgules' },
  LAISSER,
];
const DRAPEAUX_REPONSE = ['--repartir', '--laisser-non-affecte'] as const;
const SORTIES_REPONSE = { ...SORTIES_ECRITURE, 2: 'la commande est mal appelée, ou une répartition se propose et il faut dire --repartir ou --laisser-non-affecte, ou un fichier ne se lit pas ou ne s’écrit pas sur le disque : rien n’est écrit' };
const REPONSE_DITE = ' Quand sa répartition entre les tirelires du compte se propose (#817, #823), l’écran la montre avant d’écrire (#877) : la demande dit alors --repartir, telle quelle ou corrigée, ou --laisser-non-affecte ; sans l’un ni l’autre, la commande s’arrête avec le code 2 et n’écrit rien. Répartie, la réponse porte « split », la répartition proposée, « parts », ce qui s’écrit, « unallocated » et « forCharges », ce qui reste non affecté et ce qui en revient aux charges du compte, et « declined », les occurrences écartées.';

/** La réponse demandée, une correction valant répartir ; les deux réponses à la fois sont un mauvais appel. */
function reponseRepartition(lu: Lu): 'repartir' | 'laisser' | undefined {
  const repartir = ['--repartir', '--parts', '--ecarter'].some((o) => lu.options.has(o));
  const laisser = lu.options.has('--laisser-non-affecte');
  if (repartir && laisser) throw new MalAppelee('Répartir (--repartir, --parts, --ecarter) et --laisser-non-affecte se contredisent : donnez l’un ou l’autre.');
  return repartir ? 'repartir' : laisser ? 'laisser' : undefined;
}
const REPONSE_ATTENDUE = 'Dites --repartir pour l’écrire avec le virement (la proposition la montre en entier), ou --laisser-non-affecte pour écrire le virement seul. Rien n’a été écrit.';
const RIEN_A_REPARTIR = 'Aucune répartition ne se propose pour ce virement : relancez sans la demander. Rien n’a été écrit.';

/** Ce qu'écrit un geste qui désigne un virement, avec la réponse à sa répartition (#877), et ce que la commande en rend. */
function virementEtReponse(ledger: Ledger, geste: Patch, operationId: Id, lu: Lu, today: ISODate): { patch: Patch; rendu: Record<string, unknown> } {
  const reponse = reponseRepartition(lu);
  const parts = partsVirement(ledger, lu);
  // Un geste que le cœur refuse n'écrit rien : c'est lui que la commande refuse.
  if (!geste.operations.length) return { patch: geste, rendu: {} };
  if (reponse === 'repartir') {
    const declined = lu.options.get('--ecarter')?.split(',').map((k) => k.trim()).filter(Boolean) ?? [];
    const r = acceptTransferGesture(ledger, geste, operationId, today, { ...(parts ? { parts } : {}), declined });
    if (!r.ok) throw new Arret(1, r.split ? `${r.message} Rien n’a été écrit.` : RIEN_A_REPARTIR);
    const ecrites = parts ?? r.split.parts.map((p) => ({ tirelireId: p.tirelireId, amount: p.amount }));
    const { unallocated, forCharges } = checkTransferSplit(r.split, ecrites) as { unallocated: number; forCharges: number };
    return { patch: r.patch, rendu: { split: r.split, parts: ecrites, unallocated, forCharges, declined } };
  }
  if (reponse === undefined && transferGestureSplit(ledger, geste, operationId, today)) throw new MalAppelee(`Ce virement peut se répartir entre les tirelires de son compte. ${REPONSE_ATTENDUE}`);
  return { patch: geste, rendu: {} };
}

/**
 * Les parts d'un ordre, en JSON : `[{"tirelireId":"…","kind":"fixed","amount":5000}, …]`, en positif. `depart` : la
 * ventilation que le panneau montre à son ouverture ; une ligne supprimée qu'elle porte se garde, comme à l'écran (#407, #798).
 */
function partsOrdre(ledger: Ledger, lu: Lu, option: string, depart: readonly AllocationLine[] | undefined): OrderPartInput[] | undefined {
  const brut = lu.options.get(option);
  if (brut === undefined) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee(`${option} attend un tableau JSON de parts.`);
  }
  if (!Array.isArray(v) || v.some((p) => typeof p !== 'object' || p === null || !['fixed', 'percent', 'variable'].includes((p as { kind?: string }).kind ?? '')))
    throw new MalAppelee(`${option} attend un tableau JSON de parts, chacune avec « kind » : fixed (et « amount », en centimes), percent (et « pct ») ou variable.`);
  (v as Array<Record<string, unknown>>).forEach((p, i) => partVivante(ledger, p, `${option}, part ${i + 1}`, depart));
  return (v as Array<Record<string, unknown>>).map((p) => ({
    kind: p['kind'] as Share['kind'],
    ...(typeof p['tirelireId'] === 'string' && p['tirelireId'] ? { tirelireId: p['tirelireId'] } : {}),
    ...(typeof p['categoryId'] === 'string' && p['categoryId'] ? { categoryId: p['categoryId'] } : {}),
    ...(Number.isInteger(p['amount']) ? { amount: p['amount'] as number } : {}),
    ...(typeof p['pct'] === 'number' && p['pct'] > 0 ? { pct: p['pct'] } : {}),
  }));
}

/** L'action groupée que donnent les options, comme l'écran la compose. */
function actionDemandee(ledger: Ledger, lu: Lu): AutomationAction {
  vivants(ledger, lu, { '--categorie': 'categorie', '--tirelire': 'tirelire' });
  const categoryId = lu.options.get('--categorie');
  const tirelireId = lu.options.get('--tirelire');
  const oneOff = ouiNon(lu, '--ponctuelle');
  const userLabel = lu.options.get('--nommer');
  return { ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}), ...(oneOff !== undefined ? { oneOff } : {}), ...(userLabel !== undefined ? { userLabel } : {}), state: parmi(lu, '--etat', ['lock', 'reconcile', 'none', 'unlock'] as const) ?? 'lock' };
}

/**
 * Ce que les options demandent d'un automatisme (#1013), lues comme celles de la commande automatisme : ce qui est donné remplace ce
 * qu'il porte, une valeur vide l'ôte, le reste demeure.
 */
function modificationDemandee(ledger: Ledger, lu: Lu, automationId: Id): AutomationEditRequest {
  if (lu.options.has('--regex') && !lu.libelles?.some(Boolean)) throw new MalAppelee('--regex dit comment lire --libelle : donnez les deux.');
  vivants(ledger, lu, { '--compte': 'compte' });
  const remplies = { ...lu, options: new Map([...lu.options].filter(([o, v]) => v !== '' || o === '--regex')) };
  const de = alive(ledger.automations).find((a) => a.id === automationId);
  // Des parts n'ont ni catégorie ni tirelire à côté d'elles : seules celles que la commande donne se demandent, et se refusent.
  const { allocation, userLabel: _garde, categoryId, tirelireId, ...reste } = de?.action ?? {};
  const selection = remplacer(de?.selection ?? {}, searchSelection(champsRecherche(remplies)), lu, { '--libelle': 'labelPattern', '--compte': 'accountId', '--montant-min': 'amountMin', '--montant-max': 'amountMax', '--du': 'dateFrom', '--au': 'dateTo' });
  const porte: AutomationAction = { ...reste, ...(allocation ? {} : { ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}) }) };
  const action = remplacer(porte, actionDemandee(ledger, remplies), lu, { '--categorie': 'categoryId', '--tirelire': 'tirelireId', '--ponctuelle': 'oneOff', '--etat': 'state' });
  const userLabel = lu.options.get('--nommer');
  return { automationId, selection, action: { ...action, ...(userLabel === undefined ? {} : { userLabel }) }, name: lu.options.get('--nom') ?? de?.name ?? '' };
}

/** `de`, où chaque option donnée remplace le champ qu'elle nomme par celui de `par`, ou l'ôte s'il n'y est pas. */
function remplacer<T extends object>(de: T, par: T, lu: Lu, champs: Readonly<Record<string, keyof T>>): T {
  const r = { ...de };
  for (const [option, champ] of Object.entries(champs)) {
    if (!lu.options.has(option)) continue;
    delete r[champ];
    if (par[champ] !== undefined) r[champ] = par[champ];
  }
  return r;
}

/** Une commande d'Opérations qui écrit : elle lit le fichier ouvert, fait le geste, et nomme ce qu'elle rend. */
function geste(options: readonly string[], faire: (g: Geste & { ledger: Ledger; today: ISODate }) => Record<string, unknown>, drapeaux: readonly string[] = []) {
  return ecriture(
    ['--date', ...options],
    (g) => {
      const ledger = g.store.load();
      const today = lireDate(g.lu, '--date', jourDeLecture(g.io));
      return nommer(faire({ ...g, ledger, today }), ledger) as Record<string, unknown>;
    },
    drapeaux,
  );
}

/** Ce que le fichier d'essai porte, pour le test de la table (#526) : les identifiants que chaque commande nomme. */
interface Essai {
  fichier: string;
  /** La date de lecture où les propositions du fichier d'essai se lisent. */
  date: ISODate;
  compte: Id;
  autreCompte: Id;
  /** Une saisie, verrouillée. */
  entree: Id;
  /** Un flux mensuel, et une opération importée qui peut reprendre son occurrence `occurrence`. */
  flux: Id;
  occurrence: ISODate;
  importee: Id;
  /** Une opération qui reprend une occurrence du flux. */
  reprise: Id;
  /** Une opération d'un double rapprochement. */
  double: Id;
  /** Une opération importée, et la saisie qu'elle peut reprendre. */
  carte: Id;
  marche: Id;
  /** Les deux côtés d'un virement interne proposé. */
  debit: Id;
  credit: Id;
}

/**
 * Pour le test de la table (#526), dans un dossier où l'application a posé son export, qui porte des
 * comptes : y ajoute des opérations et un flux de données inventées (D84), comme l'application les
 * écrirait, et rend leurs identifiants.
 */
async function fichierEssai(dossier: string): Promise<Essai> {
  const nom = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  if (!nom) throw new Error(`Aucun fichier .sqlite dans ${dossier}.`);
  const fichier = join(dossier, nom);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(fichier)) });
  try {
    const comptes = alive(store.load().accounts).filter((a) => !a.tracksSettlement);
    const [a, b] = comptes;
    if (!a || !b) throw new Error('Le fichier d’essai demande deux comptes.');
    const op = (label: string, date: ISODate, amount: number, accountId: Id = a.id, plus: Partial<Operation> = {}): Id => {
      const o: Operation = { id: uuidv7(), accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus };
      store.upsert('operations', o);
      return o.id;
    };
    const flux = uuidv7();
    store.upsert('plannedFlows', { id: flux, name: 'Loyer d’essai', kind: 'fixedCharge', amount: -50000, accountId: a.id, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 5, labelPattern: 'LOYER ESSAI' });
    const entree = saveEntry(store.load(), { accountId: a.id, date: '2026-01-15', label: 'Essai', nature: 'expense', amount: 1234 });
    const marche = saveEntry(store.load(), { accountId: a.id, date: '2026-01-12', label: 'Marché', nature: 'expense', amount: 2500 });
    if (!entree.ok || !marche.ok) throw new Error('Saisie d’essai refusée.');
    writeEcriture(store, entree.ecriture);
    writeEcriture(store, marche.ecriture);
    const essai: Essai = {
      fichier,
      date: '2026-01-20',
      compte: a.id,
      autreCompte: b.id,
      entree: entree.operation.id,
      flux,
      occurrence: '2026-01-05',
      importee: op('LOYER ESSAI JANVIER', '2026-01-06', -50000),
      reprise: op('LOYER ESSAI FEVRIER', '2026-02-05', -50000, a.id, { state: 'reconciled', plannedFlowId: flux, plannedDate: '2026-02-05' }),
      double: op('LOYER ESSAI MARS', '2026-03-05', -50000, a.id, { state: 'reconciled', plannedFlowId: flux, plannedDate: '2026-03-05' }),
      carte: op('CARTE MARCHE', '2026-01-12', -2500),
      marche: marche.operation.id,
      debit: op('VIR VERS EPARGNE', '2026-01-08', -10000),
      credit: op('VIR DE COURANT', '2026-01-08', 10000, b.id),
    };
    op('LOYER ESSAI MARS BIS', '2026-03-06', -50000, a.id, { state: 'reconciled', plannedFlowId: flux, plannedDate: '2026-03-05' });
    await writeFile(fichier, store.export());
    return essai;
  } finally {
    store.close();
  }
}

/**
 * Le fichier d'essai, avec un doute de virement (#533) : l'autre compte porte un numéro mémorisé (D18),
 * et un crédit importé du compte le cite dans son libellé ; il se propose comme virement depuis lui.
 */
async function fichierEssaiDoute(dossier: string): Promise<{ operation: Id; compte: Id }> {
  const e = await fichierEssai(dossier);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(e.fichier)) });
  try {
    const autre = store.load().accounts.find((a) => a.id === e.autreCompte)!;
    store.upsert('accounts', { ...autre, accountNumber: 'FR7612345000019876543210' });
    const label = 'VIR RECU 9876543210 RETOUR';
    const operation = uuidv7();
    store.upsert('operations', { id: operation, accountId: e.compte, origin: 'imported', date: '2026-01-18', label, normalizedLabel: normalizeLabel(label), amount: 7000, state: 'untreated' });
    await writeFile(e.fichier, store.export());
    return { operation, compte: e.autreCompte };
  } finally {
    store.close();
  }
}

/** Le fichier d'essai, avec un virement à répartir entre les tirelires de son compte (#817). */
async function fichierEssaiRepartition(dossier: string): Promise<Id> {
  const e = await fichierEssai(dossier);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(e.fichier)) });
  try {
    const comptes = alive(store.load().accounts);
    const principal = comptes.find((a) => a.kind === 'principal')!;
    const accueil = comptes.find((a) => a.id !== principal.id && !a.tracksSettlement)!;
    const tirelireId = uuidv7();
    store.upsert('tirelires', { id: tirelireId, name: 'Réserve d’essai', placement: [{ accountId: accueil.id, share: { kind: 'variable' } }], openingDate: '2026-01-01', openingBalances: [], rollover: [{ mode: 'unlimited' }] });
    store.upsert('needs', { id: uuidv7(), tirelireId, kind: 'goal', amount: 1000000, monthlyAmount: 5000, priority: 30 });
    const operation = uuidv7();
    const label = 'VIR CUMULE ESSAI';
    store.upsert('operations', { id: operation, accountId: principal.id, origin: 'imported', date: '2026-01-09', label, normalizedLabel: normalizeLabel(label), amount: -12000, state: 'reconciled', transferAccountId: accueil.id });
    await writeFile(e.fichier, store.export());
    return operation;
  } finally {
    store.close();
  }
}

/** Le fichier d'essai, avec un virement importé des deux côtés, chacun réparti autrement (#857) : le crédit. */
async function fichierEssaiDeuxRepartitions(dossier: string): Promise<Id> {
  const debitId = await fichierEssaiRepartition(dossier);
  const e = await fichierEssai(dossier);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(e.fichier)) });
  try {
    const ledger = store.load();
    const debit = ledger.operations.find((o) => o.id === debitId)!;
    const creditId = uuidv7();
    store.upsert('operations', { ...debit, id: creditId, accountId: debit.transferAccountId!, amount: -debit.amount, state: 'locked', transferAccountId: debit.accountId, transferOperationId: debitId });
    store.upsert('operations', { ...debit, state: 'locked', transferOperationId: creditId });
    const tirelireId = ledger.tirelires.find((t) => t.name === 'Réserve d’essai')!.id;
    for (const [operationId, amount] of [[debitId, -12000], [creditId, 5000]] as const) store.upsert('subOperations', { id: uuidv7(), operationId, share: { kind: 'fixed', amount }, tirelireId });
    await writeFile(e.fichier, store.export());
    return creditId;
  } finally {
    store.close();
  }
}

/**
 * Le fichier d'essai, avec une même opération importée de deux sources par deux instances (#578) : la paire
 * se propose ; `distinctes`, l'utilisateur l'a refusée.
 */
async function fichierEssaiPaire(dossier: string, distinctes = false): Promise<{ premiere: Id; seconde: Id }> {
  const e = await fichierEssai(dossier);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(e.fichier)) });
  try {
    const op = (label: string, date: ISODate): Id => {
      const id = uuidv7();
      store.upsert('operations', { id, accountId: e.compte, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -4321, state: 'untreated' });
      return id;
    };
    const premiere = op('CARTE LIBRAIRIE ESSAI', '2026-01-14');
    const seconde = op('PAIEMENT CB LIBRAIRIE ESSAI 14/01', '2026-01-15');
    if (distinctes) writeEcriture(store, refuseSamePair(store.load(), premiere, seconde));
    await writeFile(e.fichier, store.export());
    return { premiere, seconde };
  } finally {
    store.close();
  }
}

// ── L'import d'un relevé (#528) ───────────────────────────────────────────────────────────────

/** Les colonnes d'un profil, telles que l'écran les laisse choisir. */
const COLONNES = ['date', 'valueDate', 'label', 'fullLabel', 'amount', 'debit', 'credit', 'account', 'category', 'subCategory', 'tirelire', 'transferAccount', 'tags', 'checkNumber', 'accountBank'] as const satisfies ReadonlyArray<keyof ImportColumns>;

/** Un objet JSON donné en option, ou `undefined` sans elle. */
function objetJson(lu: Lu, option: string, attendu: string): Record<string, unknown> | undefined {
  const brut = lu.options.get(option);
  if (brut === undefined) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee(`${option} attend ${attendu}.`);
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new MalAppelee(`${option} attend ${attendu}.`);
  return v as Record<string, unknown>;
}

/**
 * Le relevé, lu sur la machine : refusé, code 2, sans être lu, s'il est introuvable ou dans le clone du
 * dépôt (D84) ; rien n'en est copié.
 */
async function octetsDuReleve(brut: string, io: Io): Promise<{ chemin: string; octets: Uint8Array }> {
  const chemin = resolve(io.cwd, brut);
  try {
    if (!(await stat(chemin)).isFile()) throw new Error('ce n’est pas un fichier');
  } catch (err) {
    const pourquoi = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'il n’existe pas' : err instanceof Error ? err.message : String(err);
    throw new Arret(2, `Le relevé ${brut} est introuvable : ${pourquoi}. Rien n’a été écrit.`);
  }
  await horsDuDepot(
    await realpath(chemin),
    `Le relevé ${brut} est ${LIEU.dans} : ${LIEU.raison('un relevé porte des données bancaires réelles')}. Il n’a pas été lu, et rien n’a été écrit ; posez-le ${LIEU.horsCourt}.`,
  );
  try {
    return { chemin, octets: new Uint8Array(await readFile(chemin)) };
  } catch (err) {
    throw new Arret(2, `Lecture impossible du relevé ${brut} : ${err instanceof Error ? err.message : String(err)}. Rien n’a été écrit.`);
  }
}

/** Les corrections du profil que donne `--profil`, comme l'écran les laisse faire ; une colonne absente de l'en-tête : code 2. */
function profilCorrige(profile: ImportProfile, rows: string[][], lu: Lu): ImportProfile | undefined {
  const c = objetJson(lu, '--profil', 'un objet JSON des champs du profil à corriger');
  if (!c) return undefined;
  const p: ImportProfile = { ...profile, columns: { ...profile.columns } };
  for (const [k, v] of Object.entries(c)) {
    if (k === 'name') {
      if (typeof v !== 'string') throw new MalAppelee('--profil : « name » attend un texte.');
      p.name = v;
    } else if (k === 'source') {
      if (!(IMPORT_SOURCES as readonly unknown[]).includes(v)) throw new MalAppelee(`--profil : « source » vaut ${IMPORT_SOURCES.join(', ')}.`);
      p.source = v as ImportProfile['source'];
    } else if (k === 'headerRow') {
      if (!Number.isInteger(v) || (v as number) < 0) throw new MalAppelee('--profil : « headerRow » attend un entier, 0 pour la première ligne.');
      p.headerRow = v as number;
    } else if (k === 'dateFormat') {
      if (!(IMPORT_DATE_FORMATS as readonly unknown[]).includes(v)) throw new MalAppelee(`--profil : « dateFormat » vaut ${IMPORT_DATE_FORMATS.join(', ')}.`);
      p.dateFormat = v as ImportProfile['dateFormat'];
    } else if (k === 'debitPositive') {
      if (typeof v !== 'boolean') throw new MalAppelee('--profil : « debitPositive » attend true ou false.');
      p.debitPositive = v;
    } else if (k === 'columns') {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new MalAppelee('--profil : « columns » attend un objet, de chaque colonne à son en-tête.');
      for (const [col, h] of Object.entries(v)) {
        if (!(COLONNES as readonly string[]).includes(col)) throw new MalAppelee(`--profil : la colonne « ${col} » n’existe pas ; les colonnes : ${COLONNES.join(', ')}.`);
        if (typeof h !== 'string') throw new MalAppelee(`--profil : la colonne « ${col} » attend un en-tête, ou "" pour aucune.`);
        p.columns = coeur.chooseColumn(p.columns, col as keyof ImportColumns, h);
      }
    } else throw new MalAppelee(`--profil : le champ « ${k} » ne se corrige pas ; ceux qui se corrigent : name, source, headerRow, dateFormat, columns, debitPositive.`);
  }
  const entetes = enTetes(rows, p);
  for (const col of COLONNES) {
    const h = p.columns[col];
    if (h && !entetes.includes(h)) throw new MalAppelee(`--profil : l’en-tête « ${h} » (colonne ${col}) n’est pas dans la ligne d’en-tête du relevé ; ses en-têtes : ${entetes.map((e) => `« ${e} »`).join(', ')}.`);
  }
  return p;
}

/** Une lecture de la banque (`lire-banque`), prise comme un relevé (#1000). */
type ReleveDeLaBanque = { format: 'bank'; parsed: ParseResult } & coeur.BankStatement;

/** Un compte de la banque, tel qu'il se montre. */
const compteDeLaBanque = ({ name, number, currency }: { name: string; number?: string; currency: string }) => ({ name, number: number ?? null, currency });

/** Ce que la proposition d'un import rend de la lecture : les opérations lisibles, leur nombre, chaque ligne illisible. */
function lectureRendue(releve: Releve | ReleveDeLaBanque, brut: string, parsed: ParseResult, profile?: ImportProfile) {
  // Le « N lignes lues » de l'écran (#838, point 2), pour un CSV ou un Excel : un OFX n'a pas de lignes.
  const lines = profile && 'rows' in releve ? { lines: lignesDOperations(releve.rows, profile) } : {};
  return { releve: { file: brut, format: releve.format }, ...lines, readable: parsed.rows.length, rows: parsed.rows, unreadable: parsed.errors, ...(releve.format === 'bank' ? { pending: releve.pending, leftAside: releve.leftAside } : {}) };
}

/** Pour le test de la table (#526) : un relevé inventé (D84) dans le dossier, et le compte où l'importer. */
async function releveEssai(dossier: string): Promise<string[]> {
  const fichier = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  if (!fichier) throw new Error(`Aucun fichier .sqlite dans ${dossier}.`);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(join(dossier, fichier))) });
  try {
    const compte = alive(store.load().accounts).find((a) => !a.tracksSettlement);
    if (!compte) throw new Error('Le fichier d’essai demande un compte.');
    const releve = join(dossier, 'releve-essai.csv');
    await writeFile(releve, 'Date;Libellé;Montant\n05/01/2026;CARTE ESSAI;-12,34\n06/01/2026;VIR ESSAI;100,00\n');
    return ['--releve', releve, '--compte-cible', compte.id];
  } finally {
    store.close();
  }
}

/** Pour le test de la table (#526) : un profil enregistré dans le fichier du dossier, dont rend l'identifiant. */
async function profilEssai(dossier: string): Promise<string[]> {
  const nom = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  if (!nom) throw new Error(`Aucun fichier .sqlite dans ${dossier}.`);
  const fichier = join(dossier, nom);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(fichier)) });
  try {
    const id = uuidv7();
    store.upsert('importProfiles', { id, name: 'Profil d’essai', source: 'bank', encoding: 'auto', delimiter: 'auto', headerRow: 0, columns: { date: 'Date', label: 'Libellé', amount: 'Montant' }, dateFormat: 'DMY', accountMap: {} });
    await writeFile(fichier, store.export());
    return ['--profil', id];
  } finally {
    store.close();
  }
}

// ── La configuration : Comptes, Flux prévus, Tirelires, Catégories (#544) ───────────────────

/** Les états que retient une lecture de la Configuration : par défaut, ceux de l'écran à son ouverture (D56). */
const ETATS: Argument = { forme: '--etats active,upcoming,closed', dit: 'les états retenus, séparés par des virgules ; sans lui, active et upcoming, comme l’écran à son ouverture (D56)' };

function visibilite(lu: Lu): StateVisibility {
  const v = lu.options.get('--etats');
  if (v === undefined) return { ...DEFAULT_VISIBILITY };
  const etats = v.split(',').map((x) => x.trim()).filter(Boolean);
  const inconnus = etats.filter((e) => !(VALIDITY_STATES as readonly string[]).includes(e));
  if (inconnus.length) throw new MalAppelee(`--etats attend des états parmi ${VALIDITY_STATES.join(', ')} : « ${inconnus.join(', ')} » n’en est pas un.`);
  return { active: etats.includes('active'), upcoming: etats.includes('upcoming'), closed: etats.includes('closed') };
}

/** Un montant en centimes entiers ; illisible, la valeur que l'écran n'écrit pas : refus, code 1 (#544, point 5). */
function montantLu(lu: Lu, option: string): Cents | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (!/^-?\d+$/.test(v)) throw new Arret(1, `${option} : « ${v} » n’est pas un montant en centimes entiers ; l’écran ne l’écrirait pas. Rien n’a été écrit.`);
  return Number(v);
}

/** Un nombre entier, ou rien. */
function entierLu(lu: Lu, option: string): number | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v)) throw new MalAppelee(`${option} attend un nombre entier : « ${v} » n’en est pas un.`);
  return Number(v);
}

/** Un nombre décimal, ou `aucune` pour vider ; rien s'il n'est pas donné. */
function decimalLu(lu: Lu, option: string): number | null | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (v === 'aucune' || v === 'aucun') return null;
  if (!/^\d+([.,]\d+)?$/.test(v)) throw new MalAppelee(`${option} attend un nombre, ou aucune : « ${v} » n’en est pas un.`);
  return Number(v.replace(',', '.'));
}

/** Une date AAAA-MM-JJ, ou `aucune` pour vider (rend '') ; rien si elle n'est pas donnée. */
function dateLue(lu: Lu, option: string): ISODate | '' | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  if (v === 'aucune' || v === 'aucun') return '';
  if (!estDate(v)) throw new MalAppelee(`${option} attend une date AAAA-MM-JJ, ou aucune : « ${v} » n’en est pas une.`);
  return v;
}

/** Un texte, ou `aucun` pour vider ; rien s'il n'est pas donné. */
function texteLu(lu: Lu, option: string): string | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  return v === 'aucun' || v === 'aucune' ? '' : v;
}

/** Un identifiant de ligne, ou `aucun`/`aucune` pour n'en désigner aucune. */
function idOuAucun(lu: Lu, option: string): string | undefined {
  return texteLu(lu, option);
}

const UNITES = ['day', 'week', 'month', 'year'] as const;

/**
 * La ligne que la demande désigne, par son identifiant ou par son nom : aucune, ou plusieurs du même
 * nom, sont refusées en le disant, code 1 (#544).
 */
function designer<T extends { id: Id; deletedAt?: string }>(rows: T[], valeur: string, nom: (r: T) => string, quoi: string, option: string): T {
  const vivantes = alive(rows);
  const parId = vivantes.find((r) => r.id === valeur);
  if (parId) return parId;
  const parNom = vivantes.filter((r) => nom(r) === valeur);
  if (parNom.length === 1) return parNom[0]!;
  if (parNom.length > 1)
    throw new Arret(1, `${parNom.length} ${quoi}s s’appellent « ${valeur} » : désignez-le par son identifiant (${parNom.map((r) => r.id).join(', ')}). Rien n’a été écrit.`);
  throw new Arret(1, `Aucun(e) ${quoi} vivant(e) n’a l’identifiant ou le nom « ${valeur} » (${option}). Rien n’a été écrit.`);
}

const nomDuBesoin = (ledger: Ledger) => (n: Need) => needName(n, ledger.tirelires.find((t) => t.id === n.tirelireId));
const unCompte = (ledger: Ledger, lu: Lu, option = '--compte') => designer(ledger.accounts, requis(lu, option, 'le compte'), (a) => a.name, 'compte', option);
const unFlux = (ledger: Ledger, lu: Lu) => designer(ledger.plannedFlows, requis(lu, '--flux', 'le flux'), (f) => f.name, 'flux', '--flux');
const uneTirelire = (ledger: Ledger, lu: Lu) => designer(ledger.tirelires, requis(lu, '--tirelire', 'la tirelire'), (t) => t.name, 'tirelire', '--tirelire');
const unBesoin = (ledger: Ledger, lu: Lu) => designer(ledger.needs, requis(lu, '--besoin', 'le besoin'), nomDuBesoin(ledger), 'besoin', '--besoin');
const uneCategorie = (ledger: Ledger, lu: Lu) => designer(ledger.categories, requis(lu, '--categorie', 'la catégorie'), (c) => c.name, 'catégorie', '--categorie');
/** Une ligne désignée en option, ou `aucune` : son identifiant, ou ''. */
function idDesigne<T extends { id: Id; deletedAt?: string }>(rows: T[], lu: Lu, option: string, nom: (r: T) => string, quoi: string): Id | '' | undefined {
  const v = idOuAucun(lu, option);
  if (v === undefined || v === '') return v;
  return designer(rows, v, nom, quoi, option).id;
}

/** Ce que la ligne de commande donne à une section : le fichier ouvert, où elle écrit, à la date de lecture (D94). */
interface CibleCli extends AccountsTarget, FlowsTarget, TirelireTarget {
  /** Les besoins qu'un geste a écrits : ceux dont la proposition dit le manque (principe 1.4). */
  readonly besoinsEcrits: Set<Id>;
}

function cibleDe(store: LedgerStore, today: ISODate): CibleCli {
  let ledger: Ledger | undefined;
  const lire = () => (ledger ??= store.load());
  const besoinsEcrits = new Set<Id>();
  return {
    get ledger() {
      return lire();
    },
    upsert(key, row) {
      store.upsert(key, row);
      if (key === 'needs') besoinsEcrits.add((row as Need).id);
      ledger = undefined;
    },
    remove(key, id) {
      store.remove(key, id);
      ledger = undefined;
    },
    newId: () => uuidv7(),
    asOf: today,
    periodStart: () => budgetPeriodContaining(today, lire().settings.periodStartDay).start,
    mainAccountId: () => alive(lire().accounts).find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID,
    get coussin() {
      return lire().settings.principalCushion;
    },
    setCoussin(c) {
      store.setSetting('principalCushion', c);
      ledger = undefined;
    },
    besoinsEcrits,
  };
}

/** Un refus du cœur : son message, code 1, rien d'écrit. */
function refuser(message: string): never {
  throw new Arret(1, `${message} Rien n’a été écrit.`);
}
function siRefus(message: string): void {
  if (message) refuser(message);
}
function ajoute(r: Added): boolean {
  if (!r.ok) refuser(r.message);
  return r.shortcut;
}

/**
 * Une commande de la Configuration qui écrit (#526, #544) : elle fait le geste par la section ou la
 * fonction du cœur que l'écran appelle, sur le fichier ouvert ; un geste qui ne change rien est refusé
 * en le disant. La proposition rend, en plus, le manque des échéances que le geste enregistre, tel que
 * le cœur le lit (#463, principe 1.4) : aucune réponse au manque ne s'écrit (#545).
 */
function configuration(
  options: readonly string[],
  faire: (g: Geste & { cible: CibleCli; today: ISODate }) => Record<string, unknown> | void,
  drapeaux: readonly string[] = [],
) {
  return geste(
    options,
    ({ store, today, ...g }) => {
      const avant = etat(store);
      const cible = cibleDe(store, today);
      const rendu = faire({ ...g, store, today, cible }) ?? {};
      if (!changements(avant, etat(store)).length) throw new Arret(1, 'Ce geste ne change rien : rien n’a été écrit.');
      const ledger = store.load();
      const shortfalls = readAlerts(ledger, { today }, ['dueDateShortfall']).filter((a) => cible.besoinsEcrits.has(a.needId));
      return { ...rendu, shortfalls };
    },
    drapeaux,
  );
}

/** Le genre d'un compte, pour un autre compte que le principal. */
const genreDeCompte = (lu: Lu) => parmi(lu, '--genre', OTHER_ACCOUNT_KINDS);

/**
 * Les mois que `--mois` coche (#550, point 8), pour un flux au rythme `rythme` ; `undefined` sans l'option.
 * Ce que les cases de l'écran ne permettent pas — une valeur qui n'est pas un mois, un doublon, un autre
 * rythme que « tous les 1 mois » — est refusé ici ; aucun mois l'est par le cœur, comme à l'écran.
 */
function moisDemandes(lu: Lu, rythme: { interval: number; unit: PeriodUnit | '' } | null): number[] | undefined {
  const brut = lu.options.get('--mois');
  if (brut === undefined) return undefined;
  if (!rythme || !monthlyRhythm(rythme)) refuser('--mois ne se donne que pour un flux « tous les 1 mois » : ce flux a un autre rythme.');
  if (brut.trim() === 'tous') return [...ALL_MONTHS];
  if (!brut.trim()) return [];
  const mois = brut.split(',').map((m) => m.trim());
  const faux = mois.find((m) => !/^\d+$/.test(m) || !ALL_MONTHS.includes(Number(m)));
  if (faux !== undefined) refuser(`--mois attend des numéros de mois de 1 à 12, séparés par des virgules, ou « tous » : « ${faux} » n’en est pas un.`);
  const numeros = mois.map(Number);
  const double = numeros.find((m, i) => numeros.indexOf(m) !== i);
  if (double !== undefined) refuser(`--mois donne deux fois le mois ${double}.`);
  return numeros;
}
const ARG_MOIS: Argument = { forme: '--mois <liste>|tous', dit: 'les mois qui portent une occurrence, pour un flux « tous les 1 mois » : des numéros de 1 à 12 séparés par des virgules, dans n’importe quel ordre, ou tous (D47)' };

/** Les champs avancés d'un flux que la demande donne, sur ceux de `base` (D59) ; son rythme, `rythme`, dit s'il choisit ses mois (#550). */
function champsAvancesDemandes(ledger: Ledger, lu: Lu, base: FlowAdvancedFields, rythme: { interval: number; unit: PeriodUnit }): FlowAdvancedFields {
  const v: FlowAdvancedFields = { ...base };
  const mois = moisDemandes(lu, { interval: Math.max(1, rythme.interval || 1), unit: rythme.unit });
  if (mois) v.months = mois;
  const cat = lu.options.get('--categorie');
  if (cat !== undefined) v.categoryId = cat === 'aucune' || cat === 'aucun' || cat === '' ? '' : vivant(ledger, 'categorie', cat, '--categorie');
  const fen = entierLu(lu, '--fenetre');
  if (fen !== undefined) v.dateWindowDays = fen;
  const tolAbs = lu.options.get('--tolerance-montant');
  if (tolAbs !== undefined) {
    if (tolAbs === 'aucune' || tolAbs === 'aucun') delete v.toleranceAbs;
    else v.toleranceAbs = montantLu(lu, '--tolerance-montant')!;
  }
  const tolPct = decimalLu(lu, '--tolerance-pct');
  if (tolPct === null) delete v.tolerancePct;
  else if (tolPct !== undefined) v.tolerancePct = tolPct;
  const motif = texteLu(lu, '--motif');
  if (motif !== undefined) v.labelPattern = motif;
  const debut = dateLue(lu, '--debut');
  if (debut !== undefined) v.activeFrom = debut;
  const fin = dateLue(lu, '--fin');
  if (fin !== undefined) v.activeTo = fin;
  const variable = ouiNon(lu, '--variable');
  if (variable !== undefined) v.variable = variable;
  const verrou = ouiNon(lu, '--verrouille');
  if (verrou !== undefined) v.locks = verrou;
  return v;
}
const OPTIONS_AVANCEES = ['--categorie', '--fenetre', '--tolerance-montant', '--tolerance-pct', '--motif', '--debut', '--fin', '--variable', '--verrouille', '--mois'] as const;
const ARGS_AVANCES: readonly Argument[] = [
  { forme: '--categorie <id>|aucune', dit: 'la catégorie que le flux pose (D24)' },
  { forme: '--fenetre <jours>', dit: 'la fenêtre de dates, en jours, avant et après la date prévue' },
  { forme: '--tolerance-montant <centimes>|aucune', dit: 'la tolérance du montant, en centimes' },
  { forme: '--tolerance-pct <pourcentage>|aucune', dit: 'la tolérance du montant, en pourcentage' },
  { forme: '--motif <motif>|aucun', dit: 'le motif de libellé, une expression régulière' },
  { forme: '--debut AAAA-MM-JJ|aucune', dit: 'le début de validité (D23)' },
  { forme: '--fin AAAA-MM-JJ|aucune', dit: 'la fin de validité (D23)' },
  { forme: '--variable oui|non', dit: 'montant variable' },
  { forme: '--verrouille oui|non', dit: 'verrouiller les opérations rapprochées' },
  ARG_MOIS,
];

/** Les champs du panneau d'un flux que la demande donne, sur ceux de `base`. */
function panneauFluxDemande(ledger: Ledger, lu: Lu, base: FlowPanel): FlowPanel {
  const v: FlowPanel = { ...base };
  const nom = lu.options.get('--nom');
  if (nom !== undefined) v.name = nom;
  const genre = parmi(lu, '--genre', PLANNED_FLOW_KINDS);
  if (genre !== undefined) v.kind = genre;
  if (lu.options.has('--montant')) v.amount = montantLu(lu, '--montant');
  const compte = idDesigne(ledger.accounts, lu, '--compte', (a) => a.name, 'compte');
  if (compte !== undefined) v.accountId = compte;
  const tirelire = idDesigne(ledger.tirelires, lu, '--tirelire', (t) => t.name, 'tirelire');
  if (tirelire !== undefined) v.tirelireId = tirelire;
  const contrepartie = idDesigne(ledger.accounts, lu, '--contrepartie', (a) => a.name, 'compte');
  if (contrepartie !== undefined) v.counterpartAccountId = contrepartie;
  const tous = entierLu(lu, '--tous-les');
  if (tous !== undefined) v.interval = tous;
  const unite = parmi(lu, '--unite', UNITES);
  if (unite !== undefined) v.unit = unite;
  const le = dateLue(lu, '--le');
  if (le) v.anchorDate = le;
  const av = champsAvancesDemandes(ledger, lu, { categoryId: v.categoryId, dateWindowDays: v.dateWindowDays, toleranceAbs: v.toleranceAbs, tolerancePct: v.tolerancePct, labelPattern: v.labelPattern, activeFrom: v.activeFrom, activeTo: v.activeTo, variable: v.variable, locks: v.locks, months: v.months }, v);
  const { toleranceAbs: _a, tolerancePct: _p, ...sans } = v;
  return { ...sans, ...av };
}
const OPTIONS_PANNEAU_FLUX = ['--nom', '--genre', '--montant', '--compte', '--tirelire', '--contrepartie', '--tous-les', '--unite', '--le', ...OPTIONS_AVANCEES] as const;
const ARGS_PANNEAU_FLUX: readonly Argument[] = [
  { forme: '--nom <nom>', dit: 'le nom du flux' },
  { forme: '--genre income|fixedCharge|dueDate|transfer', dit: 'le genre du flux' },
  { forme: '--montant <centimes>', dit: 'le montant, en positif ; le sens dépend du genre' },
  { forme: '--compte <id|nom>', dit: 'le compte du flux' },
  { forme: '--tirelire <id|nom>', dit: 'la tirelire qui paie une échéance' },
  { forme: '--contrepartie <id|nom>', dit: 'le compte de contrepartie d’un virement' },
  { forme: '--tous-les <n>', dit: 'le rythme : tous les n…' },
  { forme: '--unite day|week|month|year', dit: '… jours, semaines, mois ou ans (D47)' },
  { forme: '--le AAAA-MM-JJ', dit: 'la date de la première occurrence' },
  ...ARGS_AVANCES,
];

const TOTAL_ECHEANCE_SEULE = '--total-annee ne se donne que pour une dépense à échéance.';
const TOTAL_ANNEE: Argument = { forme: '--total-annee <centimes>', dit: 'échéance : le total de l’année, pour des factures variables, à la place de --montant' };

/** Une échéance donnée par son total de l'année (#624) ; rien si l'option n'est pas donnée. Un montant et un total à la fois sont refusés. */
function totalAnneeLu(lu: Lu): { amountBy: 'year'; annualTotal: Cents | undefined } | undefined {
  if (!lu.options.has('--total-annee')) return undefined;
  if (lu.options.has('--montant')) throw new MalAppelee('Donnez le montant de la facture (--montant) ou le total de l’année (--total-annee), pas les deux.');
  return { amountBy: 'year', annualTotal: montantLu(lu, '--total-annee') };
}

/** Ce que le formulaire dit d'un total de l'année avant d'enregistrer (#624) : la facture moyenne, par mois, et le total qui en résulte. */
const lectureDuTotal = (total: ReturnType<typeof totalAnneeLu>, months: number) => (total ? { annual: readAnnualTotal(total.annualTotal, months) } : {});

const UNE_SEULE_FOIS: Argument = { forme: '--une-seule-fois', dit: 'échéance : elle n’arrive qu’une fois, à sa date (#592) ; ni rythme, ni total de l’année, ni date de validité ne se donnent avec' };
/** `--une-seule-fois` est-il donné (#592) ? Refusé avec une option qu'une dépense unique ne porte pas. */
function uneSeuleFois(lu: Lu, exclues: readonly string[]): boolean {
  if (!lu.options.has('--une-seule-fois')) return false;
  const avec = exclues.filter((o) => lu.options.has(o));
  if (avec.length) throw new MalAppelee(`${avec.join(', ')} ne se donne pas avec --une-seule-fois : une dépense unique se dit par son montant et sa date.`);
  return true;
}
/** Le besoin écrit, tel que l'écran dit ce qu'il demande quand il n'arrive qu'une fois. */
const uniqueEcrit = (ledger: Ledger, id: Id | undefined) => {
  const n = alive(ledger.needs).find((x) => x.id === id);
  return n ? uniqueRendu(n) : {};
};

/** Les champs du panneau d'un besoin que la demande donne, sur ceux de `base`. */
function panneauBesoinDemande(lu: Lu, base: NeedPanel): NeedPanel {
  const v: NeedPanel = { ...base };
  const genre = parmi(lu, '--genre', NEED_KINDS);
  if (genre !== undefined && genre !== v.kind) Object.assign(v, { kind: genre }, needKindDefaults(genre));
  const nom = texteLu(lu, '--nom');
  if (nom !== undefined) v.name = nom;
  const total = totalAnneeLu(lu);
  if (total) {
    if (v.kind !== 'dueDate') throw new MalAppelee(TOTAL_ECHEANCE_SEULE);
    Object.assign(v, total);
  }
  if (lu.options.has('--montant')) v.amount = lu.options.get('--montant') === 'aucun' ? undefined : montantLu(lu, '--montant');
  if (lu.options.has('--mensualite')) v.monthlyAmount = lu.options.get('--mensualite') === 'aucune' ? undefined : montantLu(lu, '--mensualite');
  const tous = entierLu(lu, '--tous-les');
  if (tous !== undefined) v.interval = tous;
  const ancrage = dateLue(lu, '--ancrage');
  if (ancrage) v.anchorDate = ancrage;
  const priorite = entierLu(lu, '--priorite');
  if (priorite !== undefined) v.priority = priorite;
  const debut = dateLue(lu, '--debut');
  if (debut !== undefined) v.activeFrom = debut;
  const fin = dateLue(lu, '--fin');
  if (fin !== undefined) v.activeTo = fin;
  return v;
}
/** La réponse à la question que pose la correction d'un besoin qui a un passé (#591). */
const ARG_VAUT: Argument = { forme: '--vaut suivante|aussi-le-passe', dit: 'depuis quand le changement vaut, pour un besoin qui compte déjà dans des périodes passées : à partir de la période suivante, ou aussi pour le passé' };
const vautLu = (lu: Lu) => parmi(lu, '--vaut', ['suivante', 'aussi-le-passe'] as const);
/** La réponse à la même question, pour un flux qui a un passé (#676). */
const ARG_VAUT_FLUX: Argument = { forme: '--vaut suivante|aussi-le-passe', dit: 'depuis quand le changement vaut, pour un flux qui compte déjà dans des périodes passées et dont la correction changerait ce qu’elles comptent, au budget ou dans une tirelire : à partir de la période suivante, ou aussi pour le passé' };
/** Refuse la correction qui n'a pas sa réponse, en disant les réponses possibles ; rend la version ouverte, s'il y en a une. */
function siQuestion(r: NeedWrite | FlowWrite): Id | undefined {
  if (r.ok) return r.openedId;
  if (!r.question) refuser(r.message);
  const passe = '--vaut aussi-le-passe (corriger aussi le passé)';
  refuser(`${r.message} ${r.question.from ? `Répondez par --vaut suivante (à partir du ${longDate(r.question.from)}) ou ${passe}` : `Seule réponse : ${passe}`}.`);
}
/** La réponse à la question que pose un geste sur le lien d'une catégorie et de sa tirelire (#684). */
const ARG_VAUT_LIEN: Argument = { forme: '--vaut suivante|aussi-le-passe', dit: 'pour une catégorie, depuis quand le changement vaut pour les flux prévus qui comptent déjà dans des périodes passées et qui se paieraient ailleurs : à partir de la période suivante, ou aussi pour le passé ; distinct de --passe, qui ne parle que des opérations' };
/** Refuse le geste qui n'a pas sa réponse, en disant les réponses possibles (#684). */
function refuserSansReponse(message: string, q: CategoryLinkQuestion | undefined): never {
  refuser(q ? `${message} Répondez par --vaut suivante (à partir du ${longDate(q.from)}) ou --vaut aussi-le-passe (changer aussi le passé).` : message);
}
/** Les flux touchés, avec la phrase que l'écran en dit. */
const touchesRendus = (t: TouchedFlows) => ({ ...t, ...(t.flows.length ? { text: touchedFlowsText(t) } : {}) });
function siLien(r: CategoryWrite): { touched: ReturnType<typeof touchesRendus> } {
  if (!r.ok) refuserSansReponse(r.message, r.question);
  return { touched: touchesRendus(r.touched) };
}
/** La réponse au retrait d'un besoin qui a un passé (#677). */
const ARG_RETRAIT: Argument = { forme: '--retrait arreter|supprimer', dit: 'pour un besoin, un revenu, une charge fixe ou une échéance qui compte déjà dans des périodes passées, ou un versement dont la réserve a reçu un revenu dans des périodes passées : l’arrêter à la fin de la période en cours, ou le supprimer, passé compris ; pour une tirelire dont des flux prévus comptent dans des périodes passées : supprimer seulement' };
const retraitLu = (lu: Lu) => parmi(lu, '--retrait', ['arreter', 'supprimer'] as const);
/** Refuse le retrait qui n'a pas sa réponse, en disant les réponses possibles (#677, #682, #721). */
function siRetrait<T extends RemovalWrite | FlowRemovalWrite | TirelireRemovalWrite>(r: T): Extract<T, { ok: true }> {
  if (r.ok) return r as Extract<T, { ok: true }>;
  if (!r.question) refuser(r.message);
  const end = 'end' in r.question ? r.question.end : undefined;
  refuser(
    end
      ? `${r.message} Répondez par --retrait arreter (arrêter au ${longDate(end)}) ou --retrait supprimer (supprimer, passé compris).`
      : `${r.message} Seule réponse : --retrait supprimer (supprimer, passé compris).`,
  );
}
/** La réponse au changement de report qui refait un solde passé (#677). */
const ARG_REPORT: Argument = { forme: '--vaut suivante|aussi-le-passe', dit: 'quand le changement de report refait un solde passé : à partir de la période suivante, le passé restant tel qu’il est (#680), ou changer aussi le passé' };
/** La même réponse au panneau d'une tirelire, pour son report ou la date de son solde initial (#721). */
const ARG_PANNEAU_TIRELIRE: Argument = { forme: '--vaut suivante|aussi-le-passe', dit: 'quand le changement de report refait un solde passé : à partir de la période suivante, le passé restant tel qu’il est (#680), ou changer aussi le passé ; quand la date du solde initial change ce que des flux prévus comptent dans des périodes passées : aussi-le-passe seulement' };
/** La réponse au prélèvement qu'on n'attend plus (#721). */
const ARG_RETRAIT_PRELEVEMENT: Argument = { forme: '--retrait supprimer', dit: 'avec --prelevement non, pour un prélèvement qui compte déjà dans des périodes passées : le supprimer, passé compris' };
/** Refuse l'écriture d'une tirelire sans sa réponse, ou avec une réponse que l'écran n'offre pas. */
function siReport(r: TirelireWrite): void {
  if (r.ok) return;
  if (!r.question) refuser(r.message);
  const passe = '--vaut aussi-le-passe (changer aussi le passé)';
  refuser(`${r.message} ${r.question.from ? `Répondez par --vaut suivante (à partir du ${longDate(r.question.from)}) ou ${passe}` : `Seule réponse : ${passe}`}.`);
}
const OPTIONS_PANNEAU_BESOIN = ['--genre', '--nom', '--montant', '--total-annee', '--mensualite', '--tous-les', '--ancrage', '--priorite', '--debut', '--fin'] as const;
const ARGS_PANNEAU_BESOIN: readonly Argument[] = [
  { forme: '--genre recurring|dueDate|goal|payout|buffer', dit: 'le genre du besoin — buffer : un matelas (D98), de quoi absorber les aléas des charges de la tirelire, un seul à la fois — ; le changer pose la priorité et le rythme de ce genre' },
  { forme: '--nom <nom>|aucun', dit: 'le nom propre du besoin ; sans, celui de sa tirelire, ou « Matelas » pour un matelas' },
  { forme: '--montant <centimes>|aucun', dit: 'le montant par période, de l’échéance, à reverser, la cible d’un objectif, ou, pour un matelas, le montant de l’année, qui est aussi son plafond' },
  TOTAL_ANNEE,
  { forme: '--mensualite <centimes>|aucune', dit: 'le montant par période d’un objectif ; pour un matelas, 0 arrête sa part, aucune la reprend au douzième de son montant' },
  { forme: '--tous-les <mois>', dit: 'le rythme, en mois' },
  { forme: '--ancrage AAAA-MM-JJ', dit: 'l’échéance, ou le début du rythme' },
  { forme: '--priorite <n>', dit: 'la priorité (plus petite : servie d’abord)' },
  { forme: '--debut AAAA-MM-JJ|aucune', dit: 'le début de validité (D50)' },
  { forme: '--fin AAAA-MM-JJ|aucune', dit: 'la fin de validité (D50)' },
];

/** Le placement voulu d'une tirelire, en JSON : `[{"accountId":"…","kind":"fixed","amount":1000}, {"accountId":"…","kind":"percent","pct":30}, {"accountId":"…","kind":"variable"}]`, ou `aucun`. `depart` : le placement de la tirelire ; un compte supprimé qu'il porte se garde (#798). */
function placementDemande(ledger: Ledger, lu: Lu, depart: Tirelire['placement']): TirelirePanel['placement'] | undefined {
  const brut = lu.options.get('--placement');
  if (brut === undefined) return undefined;
  if (brut === 'aucun') return [];
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee('--placement attend un tableau JSON, ou aucun.');
  }
  if (!Array.isArray(v)) throw new MalAppelee('--placement attend un tableau JSON, ou aucun.');
  return v.map((p: Record<string, unknown>, i) => {
    partVivante(ledger, p, `--placement, ligne ${i + 1}`, depart);
    const accountId = typeof p['accountId'] === 'string' ? p['accountId'] : '';
    if (p['kind'] === 'fixed' && Number.isInteger(p['amount'])) return { accountId, share: { kind: 'fixed', amount: p['amount'] as number } };
    if (p['kind'] === 'percent' && typeof p['pct'] === 'number') return { accountId, share: { kind: 'percent', pct: p['pct'] } };
    if (p['kind'] === 'variable') return { accountId, share: { kind: 'variable' } };
    throw new MalAppelee('--placement : chaque ligne porte « kind » (fixed et « amount » en centimes, percent et « pct », ou variable) et « accountId ».');
  });
}

/** Le solde initial d'une tirelire, en JSON : `[{"accountId":"…","amount":1000}]`, ou `aucun` (#483). `depart` : le solde initial de la tirelire ; un compte supprimé qu'il porte se garde (#798). */
function soldeInitialDemande(ledger: Ledger, lu: Lu, depart: Tirelire['openingBalances']): TirelirePanel['openingBalances'] | undefined {
  const brut = lu.options.get('--solde-initial');
  if (brut === undefined) return undefined;
  if (brut === 'aucun') return [];
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee('--solde-initial attend un tableau JSON, ou aucun.');
  }
  if (!Array.isArray(v)) throw new MalAppelee('--solde-initial attend un tableau JSON, ou aucun.');
  return v.map((p: Record<string, unknown>, i) => {
    partVivante(ledger, p, `--solde-initial, ligne ${i + 1}`, depart);
    if (!Number.isInteger(p['amount'])) throw new MalAppelee('--solde-initial : chaque ligne porte « accountId » et « amount », en centimes entiers.');
    return { accountId: typeof p['accountId'] === 'string' ? p['accountId'] : '', amount: p['amount'] as number };
  });
}

const ARG_REPARTIR: Argument = { forme: '--repartir oui|non', dit: 'un revenu qui saute des mois : le répartir sur l’année, ou ne plus le répartir (#587, D48)' };
const ARG_TOTAL_SAISON: Argument = { forme: '--total-annee <centimes>', dit: 'un revenu saisonnier : son total de l’année (#626)' };
/** Ce qui se donne d'un revenu daté, et jamais d'un revenu saisonnier (#626) : son total de l'année et ses mois en tiennent lieu. */
const HORS_SAISON = ['--montant', '--jour', '--tous-les', '--unite', '--le'] as const;
function refuserHorsSaison(lu: Lu, autres: readonly string[] = []): void {
  const donnees = [...HORS_SAISON, ...autres].filter((o) => lu.options.has(o));
  if (donnees.length) refuser(`${donnees.join(', ')} : un revenu saisonnier se donne par son total de l’année (--total-annee) et ses mois (--mois), sans date ni montant de chaque versement.`);
}
const ARG_ATTEND: Argument = { forme: '--attend-sur <id|nom>|aucun', dit: 'un revenu réparti ou saisonnier : le compte où son argent attend, le placement voulu de sa réserve (D38) ; aucun, peu importe' };
/** Le compte où l'argent d'un revenu réparti attend, s'il est donné ; vide pour `aucun`. */
const attendSur = (ledger: Ledger, lu: Lu): Id | '' | undefined => idDesigne(ledger.accounts, lu, '--attend-sur', (a) => a.name, 'compte');

/** Ce que la ligne d'un revenu dit de sa répartition sur l'année (#587) ; rien pour un autre flux. */
function repartitionRendue(section: IncomeChargesSection, f: PlannedFlow) {
  const saison = section.saison(f);
  if (saison) return { season: { annualTotal: saison.annualTotal, months: saison.months, label: saison.monthsLabel }, ...repartie(section, section.repartition(f)) };
  return repartie(section, section.repartition(f));
}
function repartie(section: IncomeChargesSection, r: ReturnType<IncomeChargesSection['repartition']>) {
  if (!r) return {};
  if (r.status === 'offered') return { spread: r };
  if (r.status === 'elsewhere') return { spread: { status: r.status, tirelires: r.tirelires.map((t) => ({ tirelireId: t.id, tirelireName: t.name })) } };
  return {
    spread: {
      status: r.status,
      tirelireId: r.tirelire.id,
      tirelireName: r.tirelire.name,
      perPeriod: r.steps[0]!.perPeriod,
      steps: r.steps,
      placement: r.tirelire.placement,
      accounts: section.comptesDAttente(r.tirelire).map((a) => ({ accountId: a.id })),
      editable: section.attendEnUnLieu(r.tirelire),
    },
  };
}

/** Un flux rendu tel que l'écran Flux prévus le montre (#544, point 1). */
function fluxRendu(ledger: Ledger, f: PlannedFlow, today: ISODate, principalId: Id) {
  const provision = dueDateProvision(ledger, f, today);
  const matelas = readChargeBuffer(ledger, f, today);
  const { id, action, ...champs } = f;
  return {
    flowId: id,
    ...champs,
    ...(action ? { action: { ...action } } : {}),
    state: validityState(f, today),
    // Un flux unique n'a pas de prochaine occurrence à dire (#592, point 7).
    // Un revenu saisonnier non plus : sa saison n'a pas de date de versement (#626, point 9).
    ...(isOnce(f) ? { once: { label: onceLabel(f.activeTo!) } } : isSeasonal(ledger, f) ? {} : { nextOccurrence: nextOccurrence(f.periodicity, today) }),
    standingOrder: standingOrderTarget(f, principalId) !== undefined,
    ...(standingOrderTarget(f, principalId) !== undefined ? { recentOccurrences: recentOrderOccurrences(ledger, f, principalId, today).map((o) => ({ date: o.date, status: o.status, ...(o.outsideWindow ? { outsideWindow: o.outsideWindow } : {}) })) } : {}),
    ...(provision ? { provision: provision.status === 'none' ? { status: 'none' } : { status: provision.status, tirelireId: provision.tirelire.id } } : {}),
    ...(matelas ? { buffer: { tirelireId: matelas.tirelireId ?? null, covered: matelas.covered, menu: matelas.tirelires.map((t) => ({ tirelireId: t.tirelireId })) } } : {}),
  };
}

/** Ce qu'une dépense unique demande par période, et sur combien de périodes (#592) ; rien pour un autre besoin. */
const uniqueRendu = (n: Need) => {
  const u = onceReadingOf(n);
  return u ? { once: { label: onceLabel(n.activeTo!), ...u } } : {};
};

/** Un besoin rendu tel que la carte le montre. */
function besoinRendu(ledger: Ledger, n: Need, today: ISODate) {
  const { id, tirelireId: _t, ...champs } = n;
  const paidBy = dueDatePaidBy(ledger, n, today);
  const annualTotal = variableChargeTotal(ledger, n, today);
  const matelas = n.kind === 'buffer' ? { part: n.monthlyAmount ?? bufferPart(n.amount ?? 0), charges: bufferCharges(ledger, n, today) } : {};
  return { needId: id, ...champs, state: validityState(n, today), ...uniqueRendu(n), ...(annualTotal !== undefined ? { annualTotal } : {}), ...(paidBy !== undefined ? { paidBy: paidBy ? { flowId: paidBy.id } : null } : {}), ...matelas };
}

/** Les sections, lues sur l'exemple ou sur un fichier, en lecture seule. */
function sectionsLues(ledger: Ledger, today: ISODate) {
  const cible: CibleCli = {
    ledger,
    upsert: () => {
      throw new Error('lecture seule');
    },
    remove: () => {
      throw new Error('lecture seule');
    },
    newId: () => uuidv7(),
    asOf: today,
    periodStart: () => budgetPeriodContaining(today, ledger.settings.periodStartDay).start,
    mainAccountId: () => alive(ledger.accounts).find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID,
    coussin: ledger.settings.principalCushion,
    setCoussin: () => {
      throw new Error('lecture seule');
    },
    besoinsEcrits: new Set(),
  };
  return { cible, ...sectionsDe(cible) };
}

/** Les quatre sections, sur ce que la ligne de commande leur donne : la même section que l'écran, qui écrit dans le fichier (D94). */
function sectionsDe(cible: CibleCli) {
  return {
    comptes: new AccountsSection(cible),
    flux: new IncomeChargesSection(cible),
    tirelires: new TirelireSection(cible),
    categories: new CategorySection(cible, aideDeCategorie),
  };
}

/** Hors de l'assistant, la ligne d'aide d'une catégorie est de la nature choisie (D43), comme à l'écran Catégories. */
const aideDeCategorie: CategoryHelpPicker = (restantes, toutes, nature) => aideCategorieDeNature(restantes, toutes, nature ?? 'expense');

/** Ce qu'un raccourci de l'exemple créerait : une tirelire, avec ses besoins et le flux de son échéance. */
function tirelireProposee(p: TirelireSuggestion, today: ISODate) {
  return { name: p.name, genre: tirelireGenreOf(p), amount: montantDeLaTirelire(p, today), placement: p.placement, openingBalance: p.openingBalance, openingBalances: p.openingBalances, ...(p.rollover ? { rollover: declaredRollover(p) } : {}), needs: p.needs, payments: p.payments, ...(p.bufferCharges ? { bufferCharges: p.bufferCharges } : {}) };
}

/** Pour le test de la table (#526) : une tirelire, un besoin d'échéance, son flux et une catégorie dans le fichier du dossier. */
async function configurationEssai(dossier: string): Promise<{ date: ISODate; compte: Id; flux: Id; chargeFixe: Id; tirelire: Id; besoin: Id; categorie: Id }> {
  const e = await fichierEssai(dossier);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(e.fichier)) });
  try {
    const tirelire = uuidv7();
    const besoin = uuidv7();
    const categorie = uuidv7();
    store.upsert('tirelires', { id: tirelire, name: 'Tirelire d’essai', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    store.upsert('needs', { id: besoin, tirelireId: tirelire, kind: 'recurring', amount: 5000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    store.upsert('needs', { id: uuidv7(), tirelireId: tirelire, kind: 'recurring', name: 'Autre besoin d’essai', amount: 1000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    store.upsert('categories', { id: categorie, name: 'Catégorie d’essai', nature: 'expense' });
    const chargeFixe = uuidv7();
    store.upsert('plannedFlows', { id: chargeFixe, name: 'Charge fixe d’essai', kind: 'fixedCharge', amount: -1000, accountId: MAIN_ACCOUNT_ID, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-15' }, dateWindowDays: 3 });
    await writeFile(e.fichier, store.export());
    return { date: e.date, compte: e.autreCompte, flux: e.flux, chargeFixe, tirelire, besoin, categorie };
  } finally {
    store.close();
  }
}

// ── Le Plan (#545) ────────────────────────────────────────────────────────────────────────────

const PERIODE: Argument = { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période que l’écran Plan regarde ; sans elle, la date de lecture' };
const COMPTE_CARTE: Argument = { forme: '--compte <id|nom>', dit: 'le compte de la carte, celui vers lequel va l’ordre' };
const ORDRE_CARTE: Argument = { forme: '--ordre <id|nom>', dit: 'l’ordre que vise le geste, quand le compte en a plusieurs ; sans lui, la commande refuse alors, et liste ses ordres' };

/** La période que l'écran Plan regarde, et son plan, lus comme l'écran les lit (D52). */
function planRegarde(ledger: Ledger, lu: Lu, today: ISODate): { period: Period; plan: Plan } {
  const period = budgetPeriodContaining(lireDate(lu, '--periode', today), ledger.settings.periodStartDay);
  return { period, plan: computePlan(ledger, periodReadingDate(period, today), today) };
}

/** La carte d'un compte sur le Plan regardé ; un compte sans carte est refusé. */
function carteDe(ledger: Ledger, lu: Lu, today: ISODate): { plan: Plan; t: PlanTransfer } {
  const compte = unCompte(ledger, lu);
  const { plan } = planRegarde(ledger, lu, today);
  const t = plan.transfers.find((x) => x.accountId === compte.id);
  if (!t) refuser(`Le Plan de cette période n’a pas de carte pour « ${compte.name} » : aucun virement n’y va depuis le compte principal.`);
  return { plan, t };
}

/**
 * La carte que vise un geste sur un ordre (#844) : celle de l'ordre nommé, quand ceux du compte se lisent un
 * par un ; celle du compte sinon. Refuse, en listant les ordres, quand le compte en a plusieurs et qu'aucun n'est
 * nommé.
 */
function carteVisee(ledger: Ledger, lu: Lu, today: ISODate): { plan: Plan; t: PlanTransfer } {
  const { plan, t } = carteDe(ledger, lu, today);
  const ordres = recordedOrders(ledger, t);
  const voulu = lu.options.get('--ordre');
  if (voulu === undefined) {
    if (ordres.length > 1) refuser(`« ${t.accountName} » a plusieurs ordres permanents : nommez celui que vise le geste, par --ordre. Ses ordres : ${ordres.map((f) => `« ${f.name} » (${f.id})`).join(', ')}.`);
    return { plan, t };
  }
  const f = designer(ordres, voulu, (x) => x.name, 'ordre', '--ordre');
  return { plan, t: orderCards(t).find((c) => c.bankOrder?.flowId === f.id) ?? t };
}

/** Refuse un geste que la carte n'offre pas, en disant ceux qu'elle offre (#545, « Tranché »). */
function gesteOffert(ledger: Ledger, t: PlanTransfer, voulus: readonly PlanCardGesture[]): PlanCardGesture {
  const offerts = planCardGestures(ledger, t);
  const g = voulus.find((v) => offerts.includes(v));
  if (g) return g;
  const dit = offerts.length ? `elle offre : ${offerts.map((o) => `« ${PLAN_CARD_GESTURES[o]} »`).join(', ')}` : 'elle n’offre aucun geste';
  return refuser(`La carte de « ${t.accountName} » n’offre pas ${voulus.map((v) => `« ${PLAN_CARD_GESTURES[v]} »`).join(' ni ')} sur cette période ; ${dit}.`);
}

/** Ce que l'ordre que la carte propose apporte aux charges fixes du compte : leur part, au montant d'une occurrence de l'ordre (D47, #844). */
const chargesProposees = (ledger: Ledger, t: PlanTransfer): Cents | undefined => proposedCharges(ledger, t)?.amount;

/** Un ordre tel qu'il s'enregistre ou s'enregistrerait : lui, sa ventilation lue et sa consigne (#545, points 3 et 6). */
function ordreRendu(f: PlannedFlow, ledger: Ledger, names: PartNames, charges?: Cents) {
  const { id, ...ordre } = f;
  return { flowId: id, order: ordre, allocation: readOrderAllocation(Math.abs(f.amount), orderAllocation(f, ledger.categories), names, charges), instruction: orderInstruction(f) };
}

/** La part des charges du compte (D60, #588) : elle, ses lignes, et ce qu'il en reste à virer dans la période ; null quand elle est nulle. */
function chargesRendues(t: PlanTransfer) {
  const c = t.charges;
  return c ? { amount: c.amount, lines: c.lines, remaining: c.remaining > 0 ? { amount: c.remaining, status: c.status } : null } : null;
}

/** Un ordre de --ordres (#25). */
interface OrdreVoulu {
  flowId?: string;
  tirelires?: string[];
  charges?: boolean;
  amount?: number;
  label?: string;
  day?: number;
}

/** Le brouillon que donne --ordres (#25) : le panneau à son ouverture, où chaque ordre nommé prend les éléments qui lui sont donnés, et perd ceux qui ne le sont plus. */
function brouillonDeDivision(ledger: Ledger, lu: Lu, plan: Plan, t: PlanTransfer): DivisionDraft {
  const forme = '--ordres attend un tableau JSON d’ordres, chacun avec « flowId » pour un ordre enregistré, « tirelires » (une liste d’identifiants ou de noms), « charges » (true ou false), « amount » (en centimes), « label » et « day ».';
  let v: unknown;
  try {
    v = JSON.parse(requis(lu, '--ordres', 'les ordres'));
  } catch (err) {
    if (err instanceof SyntaxError) throw new MalAppelee(forme);
    throw err;
  }
  const type = (x: unknown, k: string) => x === undefined || typeof x === k;
  const valide = (o: unknown) => {
    if (typeof o !== 'object' || o === null || Array.isArray(o)) return false;
    const x = o as Record<string, unknown>;
    return (
      Object.keys(x).every((k) => ['flowId', 'tirelires', 'charges', 'amount', 'label', 'day'].includes(k)) &&
      type(x['flowId'], 'string') && type(x['label'], 'string') && type(x['charges'], 'boolean') && type(x['amount'], 'number') && type(x['day'], 'number') &&
      (x['tirelires'] === undefined || (Array.isArray(x['tirelires']) && x['tirelires'].every((i) => typeof i === 'string')))
    );
  };
  if (!Array.isArray(v) || !v.length || !v.every(valide)) throw new MalAppelee(forme);
  const enregistres = recordedOrders(ledger, t);
  let brouillon = divisionStart(ledger, plan, t);
  const voulus = (v as OrdreVoulu[]).map((o) => {
    const elements = o.tirelires === undefined && o.charges === undefined ? undefined : [...(o.tirelires ?? []).map((x) => designer(ledger.tirelires, x, (e) => e.name, 'tirelire', '--ordres').id), ...(o.charges ? [CHARGES_ELEMENT] : [])];
    if (o.flowId !== undefined) {
      if (o.label !== undefined || o.day !== undefined) refuser('Le libellé et le jour d’un ordre enregistré ne se changent pas ici, mais par modifier-flux.');
      return { o, key: designer(enregistres, o.flowId, (f) => f.name, 'ordre', '--ordres').id, elements };
    }
    brouillon = addDraftOrder(brouillon);
    return { o, key: brouillon.at(-1)!.key, elements };
  });
  for (const { key, elements } of voulus) if (elements) for (const e of brouillon.find((x) => x.key === key)!.elements) if (!elements.includes(e)) brouillon = placeElement(brouillon, e);
  const deja = new Set<string>();
  for (const { key, elements } of voulus)
    for (const e of elements ?? []) {
      if (deja.has(e)) refuser(`${e === CHARGES_ELEMENT ? 'La part des charges' : `« ${ledger.tirelires.find((x) => x.id === e)!.name} »`} est donnée à deux ordres : donnez-la à un seul.`);
      deja.add(e);
      brouillon = placeElement(brouillon, e, key);
    }
  return brouillon.map((x) => {
    const o = voulus.find((y) => y.key === x.key)?.o;
    return { ...x, ...(o?.amount !== undefined ? { amount: o.amount } : {}), ...(o?.label !== undefined ? { label: o.label } : {}), ...(o?.day !== undefined ? { day: o.day } : {}) };
  });
}

/** Écrit la division que la carte du compte enregistrerait, ou refuse avec son message ; ce qui s'écrit, et ce qui est à faire chez la banque (#25). */
function diviser(store: LedgerStore, ledger: Ledger, plan: Plan, t: PlanTransfer, brouillon: DivisionDraft) {
  const d = checkDivision(ledger, plan, t, brouillon, uuidv7);
  if (!d.ok) refuser(d.message);
  writeDivision(store, d);
  const names = nomsDuFichier(ledger);
  const elements = (l: typeof d.reading.elements) => ({ tirelireIds: l.filter((e) => e.id !== CHARGES_ELEMENT).map((e) => e.id), charges: l.some((e) => e.id === CHARGES_ELEMENT) });
  return {
    accountId: t.accountId,
    requested: d.reading.requested,
    bank: d.bank,
    orders: d.reading.orders.filter((o) => o.status !== 'empty').map(({ key: _cle, elements: siens, ...o }) => ({ ...o, ...elements(siens) })),
    flows: d.flows.map((f) => ordreRendu(f, ledger, names)),
    removedOrders: d.removed.map((id) => ({ flowId: id })),
  };
}

/** La reprise d'un compte avec les choix de la demande (#514) : une option donnée dit toutes les lignes cochées ; une ligne qui ne peut pas l'être est refusée. */
function repriseDemandee(ledger: Ledger, lu: Lu, compte: Account, today: ISODate): Consolidation {
  const cochees = (option: string, rien: string) => (lu.options.get(option)?.trim() === rien ? [] : listeIds(lu, option));
  const [tirelires, retours] = [cochees('--tirelires', 'aucune'), cochees('--retours', 'aucun')];
  const choisies = objetJson(lu, '--tirelires-des-retours', 'un objet JSON, de l’identifiant d’un retour à celui de sa tirelire') ?? {};
  const ouverte = readConsolidation(ledger, compte.id, today)!;
  const returns: NonNullable<ConsolidationChoices['returns']> = {};
  for (const [id, tirelireId] of Object.entries(choisies)) {
    if (!alive(ledger.tirelires).some((e) => e.id === tirelireId)) refuser(`--tirelires-des-retours, pour « ${id} » : ${typeof tirelireId === 'string' ? `« ${tirelireId} »` : JSON.stringify(tirelireId)} n’est pas l’identifiant d’une tirelire.`);
    const r = ouverte.returns.find((x) => x.operationId === id);
    if (!r) refuser(`--tirelires-des-retours : « ${id} » n’est pas un retour de « ${compte.name} » à reprendre.`);
    if (r.tirelireId !== tirelireId && !r.options.some((o) => o.tirelireId === tirelireId)) refuser(`--tirelires-des-retours, pour « ${id} » : « ${tirelireId} » n’est pas une des tirelires entre lesquelles choisir.`);
    returns[id] = { tirelireId: tirelireId as Id };
  }
  if (retours) for (const r of ouverte.returns) returns[r.operationId] = { ...returns[r.operationId], checked: retours.includes(r.operationId) };
  const c = readConsolidation(ledger, compte.id, today, { ...(tirelires ? { tirelires: Object.fromEntries(ouverte.tirelires.map((t) => [t.tirelireId, tirelires.includes(t.tirelireId)])) } : {}), returns })!;
  for (const id of tirelires ?? []) if (!c.tirelires.some((t) => t.tirelireId === id && t.checked)) refuser(`--tirelires : « ${id} » n’est pas une tirelire que « ${compte.name} » permet de reprendre.`);
  for (const id of retours ?? []) if (!c.returns.some((r) => r.operationId === id && r.checked)) refuser(`--retours : « ${id} » n’est pas un retour de « ${compte.name} » à reprendre, ou il n’écrirait rien.`);
  return c;
}

/** L'ordre d'une carte comparé à ce que le budget demande, et celui que le plan propose ; la somme seule, sans état, quand chaque ordre du compte a le sien (`perOrder`, #844). */
function ordreCompare(ledger: Ledger, plan: Plan, t: PlanTransfer, names: PartNames) {
  const montre = !!t.proposal && proposalShown(t);
  const propose = montre ? proposedOrder(ledger, plan, t) : undefined;
  const b = t.bankOrder;
  return {
    bankOrder: !b
      ? null
      : t.perOrder
        ? { amount: b.amount, drift: b.drift }
        : { amount: b.amount, drift: b.drift, signaled: b.signaled, kept: !!b.kept, notRequested: t.permanent === 0, status: bankOrderStatus(t, ledger.settings.orderRounding), ...(b.occurrence ? { occurrence: b.occurrence } : {}) },
    signaledParts: t.perOrder ? [] : [...signaledPartRequests(t)].map(([tirelireId, requested]) => ({ tirelireId, requested })),
    proposal:
      montre && t.proposal
        ? {
            amount: t.proposal.amount,
            allocation: readOrderAllocation(t.proposal.amount, t.proposal.allocation, names, chargesProposees(ledger, t)),
            orderToPlace: propose ? ordreRendu(propose.flow, ledger, names, chargesProposees(ledger, t)) : null,
            labelAlreadyShown: !!propose?.labelAlreadyShown,
            ...(propose?.postponed ? { postponed: propose.postponed } : {}),
          }
        : null,
  };
}

/** Ce que la carte d'un compte montre pour décider (#545, point 1), par les fonctions du cœur que l'écran appelle. */
function carteLue(ledger: Ledger, plan: Plan, t: PlanTransfer, alerts: readonly Alert[]) {
  const names = nomsDuFichier(ledger);
  const montre = !!t.proposal && proposalShown(t);
  return {
    accountId: t.accountId,
    accountKind: t.accountKind,
    accountRetired: !!t.accountRetired,
    ...(t.accountClosedOn ? { accountClosedOn: t.accountClosedOn } : {}),
    net: t.net,
    requested: t.permanent,
    breakdown: t.breakdown.map((b) => {
      const reste = remainingToTransfer(t, b.tirelireId);
      return { tirelireId: b.tirelireId, cruise: b.cruise, remaining: reste ? { amount: reste.amount, status: reste.status } : null };
    }),
    charges: chargesRendues(t),
    exceptional: t.exceptional,
    settlement: t.settlement,
    surplus: t.surplus,
    surplusReading: surplusReading(ledger, plan, t) ?? null,
    // Chaque ordre du compte pour lui-même, avec sa demande, son état et ses gestes (#844) ; « bankOrder » n'en est alors que la somme.
    perOrder: t.perOrder
      ? orderCards(t).map((c) => ({
          flowId: c.bankOrder!.flowId!,
          requested: c.permanent,
          breakdown: c.breakdown,
          charges: c.charges ? { amount: c.charges.amount, lines: c.charges.lines } : null,
          ...ordreCompare(ledger, plan, c, names),
          occurrences: c.occurrences ?? [],
          gestures: planCardGestures(ledger, c).map((g) => ({ gesture: g, button: PLAN_CARD_GESTURES[g] })),
        }))
      : null,
    inNoOrder: t.inNoOrder ?? [],
    inSeveralOrders: t.inSeveralOrders ?? [],
    // « Diviser en plusieurs ordres », sous « Détail » (#25) : diviser-ordre et regrouper-ordres.
    divisible: divisionOffered(plan, t),
    ...ordreCompare(ledger, plan, t, names),
    recordedOrders: recordedOrders(ledger, t).map((f) => ordreRendu(f, ledger, names)),
    // Sans ordre ni proposition, la carte dit le libellé du virement (#13, points 5 et 6).
    labels: hasOrderInstruction(ledger, t) ? [] : t.labels.map((l) => (isPlainLabel(l) ? { label: l } : { pattern: l })),
    transfersToOrder: montre && !t.bankOrder ? (transfersToOrderByAccount(alerts).get(t.accountId) ?? []).map((v) => ({ operationId: v.operationId, date: v.date, amount: v.amount })) : [],
    occurrences: t.occurrences ?? [],
    gestures: planCardGestures(ledger, t).map((g) => ({ gesture: g, button: PLAN_CARD_GESTURES[g] })),
  };
}

/** Le solde prévu, chaque opération dite corrigeable ou non, et chaque saisie qui corrige avec l'opération prévue qu'elle corrige (#545, point 4). */
function prevuLu(ledger: Ledger, f: Forecast) {
  const mouvement = (m: ForecastMovement) => {
    const c = movementCorrection(ledger, m);
    return {
      ...m,
      correctable: c.correctable,
      ...(c.correction ? { corrects: { flowId: c.correction.plannedFlowId, plannedDate: c.correctedDate, hidden: c.correction.amount === 0 } } : {}),
    };
  };
  return {
    period: f.period,
    today: f.today,
    accounts: f.accounts.map((a) => ({ ...a, movements: a.movements.map(mouvement) })),
    tirelires: f.tirelires.map((x) => ({ ...x, movements: x.movements.map(mouvement) })),
  };
}

/** Le manque d'une échéance, tel que l'écran le montre (#545, point 5). */
function manqueLu(a: DueDateShortfallAlert) {
  return {
    needId: a.needId,
    tirelireId: a.tirelireId,
    dueDate: a.dueDate,
    cruise: a.cruise,
    amount: a.amount,
    proposal: a.proposal ? { parts: a.proposal, total: smoothingTotal(a.proposal), count: a.proposal.length } : null,
    answer: a.answer
      ? a.answer.kind === 'smoothing'
        ? { kind: 'smoothing', answerId: a.answer.answerId, operationId: a.answer.operationId, parts: a.answer.parts, total: smoothingTotal(a.answer.parts) }
        : { kind: 'refusal', answerId: a.answer.answerId }
      : null,
    gestures: shortfallGestures(a).map((g) => ({ gesture: g, button: SHORTFALL_GESTURES[g] })),
  };
}

/**
 * Le solde prévu où se lit une opération prévue ou sa correction : celui de la période regardée
 * (--periode), sans elle de la période qui contient `date`, ou de la première période à venir quand
 * celle-ci est en cours : son solde prévu montre aussi ce qui reste à venir de la période en cours. La
 * période en cours a le sien, celui de « Où j'en suis » (#473, D88) ; une période passée n'en a pas.
 */
function prevuDe(ledger: Ledger, lu: Lu, today: ISODate, date: ISODate): Forecast {
  const debut = ledger.settings.periodStartDay;
  let period = budgetPeriodContaining(lireDate(lu, '--periode', date), debut);
  if (!lu.options.has('--periode') && period.start <= today) period = nextPeriod(budgetPeriodContaining(today, debut), debut);
  if (period.end < today) refuser(`La période du ${period.start} au ${period.end} n’a pas de solde prévu : seules la période en cours et une période à venir en ont un.`);
  return forecastFromReading(ledger, period, today);
}

/** L'attendu non reçu de ce flux à cette date, tel que le bloc du Bilan le montre à la date de lecture (#549, point 11) ; rien sinon. */
function attenduNonRecu(ledger: Ledger, today: ISODate, flowId: Id, date: ISODate): MissingFlowAlert | undefined {
  return missingFlowAlerts(ledger, today, budgetPeriodContaining(today, ledger.settings.periodStartDay).start).find((m) => m.flowId === flowId && m.expectedDate === date);
}

const mouvementsDe = (f: Forecast) => [...f.accounts, ...f.tirelires].flatMap((b) => b.movements);

/** L'échéance désignée, telle que le cœur la lit à la date de lecture ; une échéance sans manque ni réponse est refusée. */
function echeanceDe(ledger: Ledger, lu: Lu, today: ISODate): DueDateShortfallAlert {
  const besoin = unBesoin(ledger, lu);
  const dueDate = lireDate(lu, '--echeance', '' as ISODate);
  if (!dueDate) throw new MalAppelee('Donnez la date de l’échéance : --echeance AAAA-MM-JJ.');
  const a = readAlerts(ledger, { today }, ['dueDateShortfall']).find((x): x is DueDateShortfallAlert => x.code === 'dueDateShortfall' && x.needId === besoin.id && x.dueDate === dueDate);
  if (!a) refuser(`L’échéance du ${dueDate} de « ${nomDuBesoin(ledger)(besoin)} » n’est ni en manque ni répondue.`);
  return a;
}

// ── Les propositions du réel (#570) ───────────────────────────────────────────────────────────

/** Les réponses à une proposition, et le geste du cœur que chacune est. */
const REPONSES_PROPOSITION = { accepter: 'accept', arreter: 'stop', relever: 'raiseTarget', refuser: 'refuse', virer: 'transfer', 'autre-chose': 'elsewhere', 'une-fois': 'once', revenir: 'withdraw', retirer: 'withdraw' } as const;
const ARG_CHOIX: Argument = { forme: '--propositions <key,key>', dit: 'les propositions choisies, par la « key » que rend a-ajuster, séparées par des virgules' };
const choixLus = (lu: Lu): string[] => requis(lu, '--propositions', 'les propositions choisies').split(',').map((x) => x.trim()).filter(Boolean);

/** Un refus du cœur : son message, code 1, rien d'écrit. */
function parLeCoeur<T>(f: () => T): T {
  try {
    return f();
  } catch (err) {
    if (err instanceof EditError) throw new Arret(1, err.message);
    throw err;
  }
}

/** Ce qu'une acceptation ou un refus écrit. */
const acceptationRendue = (w: AdjustmentWrite | CorrectionWrite) => ({
  ...('answer' in w ? { answerId: w.answer.id } : { tirelires: w.tirelires }),
  needs: w.needs,
  flows: w.flows ?? [],
  operations: 'answer' in w ? w.patch.operations : w.operations,
});

/** Pour le test de la table (#526) : une réserve ouverte vide, que rien n'alimente ; sa part ne tiendra pas. */
function reserveEssai(store: LedgerStore): void {
  store.upsert('tirelires', { id: 'env-essai-reserve', name: 'Réserve d’essai', openingBalances: [], openingDate: '2026-08-28', placement: [], rollover: [{ mode: 'unlimited' }], rank: 99 } as never);
  store.upsert('needs', { id: 'need-essai-reserve', tirelireId: 'env-essai-reserve', kind: 'payout', amount: 120000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-08-28' }, priority: 3 } as never);
}

/** Ce qu'une ligne du Bilan offre pour sa cible suggérée : « Adopter », la proposition qui l'écrit, ou pourquoi rien. */
const adoptionRendue = (o: ReturnType<typeof readAdoption>) => (o ? { adoption: o.kind === 'proposal' ? { kind: o.kind, proposition: proposalKey(o.proposal.subject) } : o } : {});

/** Refuse une réponse que l'échéance n'offre pas, en disant pourquoi (#545, point 12). */
function reponseOfferte(a: DueDateShortfallAlert, voulus: readonly ShortfallGesture[]): ShortfallGesture {
  const offerts = shortfallGestures(a);
  const g = voulus.find((v) => offerts.includes(v));
  if (g) return g;
  const pourquoi = a.answer ? 'elle a déjà sa réponse' : offerts.length ? 'elle n’a pas de réponse' : 'aucun lissage ne lui est proposé';
  return refuser(`L’échéance du ${a.dueDate} de « ${a.name} » n’offre pas ${voulus.map((v) => `« ${SHORTFALL_GESTURES[v]} »`).join(' ni ')} : ${pourquoi}.`);
}

/** Les parts d'un lissage données en JSON : chacune une date et un montant. */
function partsLissage(lu: Lu): Array<{ date: string; amount: Cents | undefined }> | undefined {
  const brut = lu.options.get('--parts');
  if (brut === undefined) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(brut);
  } catch {
    throw new MalAppelee('--parts attend un tableau JSON de parts, chacune avec « date » (AAAA-MM-JJ) et « amount » (en centimes).');
  }
  if (!Array.isArray(v) || v.some((p) => typeof p !== 'object' || p === null)) throw new MalAppelee('--parts attend un tableau JSON de parts, chacune avec « date » (AAAA-MM-JJ) et « amount » (en centimes).');
  return (v as Array<Record<string, unknown>>).map((p) => ({ date: typeof p['date'] === 'string' ? p['date'] : '', amount: Number.isInteger(p['amount']) ? (p['amount'] as number) : undefined }));
}

/**
 * Pour le test de la table (#526) : l'exemple, inventé (D84), écrit dans l'export de l'application,
 * comme « Charger l'exemple » l'écrit, puis ce que `apres` y ajoute ; la date où l'exemple se lit.
 */
async function exempleEssai<R>(dossier: string, apres?: (store: LedgerStore, ledger: Ledger) => R): Promise<{ date: ISODate; r: R | undefined }> {
  const nom = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  if (!nom) throw new Error(`Aucun fichier .sqlite dans ${dossier}.`);
  const fichier = join(dossier, nom);
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: new Uint8Array(await readFile(fichier)) });
  try {
    const l = exampleLedger();
    for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
    for (const key of Object.keys(l.settings) as Array<keyof Settings>) if (key !== 'siteId') store.setSetting(key, l.settings[key] as never);
    const r = apres?.(store, store.load());
    await writeFile(fichier, store.export());
    return { date: EXEMPLE_DATE, r };
  } finally {
    store.close();
  }
}
const EXEMPLE_DATE = JOUR_DE_L_EXEMPLE;
const LIVRET = 'acc-livret';
/** Une tirelire du Livret A de l'exemple, à qui le budget demande quelque chose. */
const premiereTirelireDuLivret = (): Id => computePlan(exampleLedger(), EXEMPLE_DATE).transfers.find((t) => t.accountId === LIVRET)!.breakdown[0]!.tirelireId;

/** Pour le test de la table : la première opération prévue par un flux, au solde prévu de la période qui suit la date de l'exemple. */
function premierePrevue(ledger: Ledger): { flowId: Id; date: ISODate } {
  const p = nextPeriod(budgetPeriodContaining(EXEMPLE_DATE, ledger.settings.periodStartDay), ledger.settings.periodStartDay);
  const m = mouvementsDe(computePlan(ledger, p.start, EXEMPLE_DATE).forecast!).find((x) => x.origin === 'flux' && !!x.flowId && x.date > EXEMPLE_DATE)!;
  return { flowId: m.flowId!, date: m.date };
}

// ── L'assistant (#546) ────────────────────────────────────────────────────────────────────────

const SECTION_ASSISTANT: Argument = {
  forme: '--section comptes|revenus|tirelires|categories',
  dit: 'une section, celle sur laquelle l’assistant s’ouvre depuis l’écran de sa partie (D94) ; sans elle, les parties de l’assistant complet',
};

function sectionDemandee(lu: Lu): SectionAssistant | undefined {
  return parmi(lu, '--section', SECTIONS_ASSISTANT);
}

/**
 * Une lecture qui rend un budget JSON (#546) : comme `lecture`, mais le budget JSON (`budget`) sort
 * tel que le cœur l'écrit, sans les noms que la lecture pose à côté des identifiants — enregistré tel
 * quel, il s'importe.
 */
function lectureDeBudget(
  options: readonly string[],
  lire: (source: Source, lu: Lu, today: ISODate) => { budget: Record<string, unknown> } & Record<string, unknown>,
  drapeaux: readonly string[] = [],
) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--date', ...options], undefined, drapeaux, io);
    const today = lireDate(lu, '--date', jourDeLecture(io));
    const source = await ouvrir(lu, io);
    if (typeof source === 'number') return source;
    const { budget, ...reste } = lire(source, lu, today);
    const document = {
      readingDate: today,
      source: source.source,
      ...(nommer(reste, source.ledger) as Record<string, unknown>),
      budget,
    };
    io.sortie(JSON.stringify(document, null, 2));
    return 0;
  };
}

const OPTIONS_PROPOSITIONS = ['--section', '--comptes', '--flux', '--tirelires', '--categories', '--ordres'] as const;

/** Les noms d'une liste séparée par des virgules ; absente, rien. */
/**
 * Les réponses à « Où dort chaque tirelire ? » (D38), posées dans le brouillon comme le résumé de
 * l'assistant les pose (`tirelirePlaceeSur`) : seulement pour une tirelire dont il demande où elle
 * dort, et un compte qu'il offre ; sinon refusé en le disant, rien n'étant écrit.
 */
function poserLesPlacements(projet: Ledger, b: Brouillon, today: ISODate, valeur: string | undefined, sealed = false): void {
  if (valeur === undefined) return;
  const paires = valeur
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!paires.length) throw new MalAppelee('--placements attend au moins une réponse : <tirelire>=<compte>, ou <tirelire>= pour « Peu importe ».');
  const vues = new Set<string>();
  for (const paire of paires) {
    const i = paire.indexOf('=');
    if (i < 0) throw new MalAppelee(`--placements : « ${paire} » n’est pas de la forme <tirelire>=<compte>, ou <tirelire>= pour « Peu importe ».`);
    const tirelireId = paire.slice(0, i).trim();
    const compteId = paire.slice(i + 1).trim();
    if (vues.has(tirelireId)) throw new MalAppelee(`--placements : la tirelire ${tirelireId} a deux réponses.`);
    vues.add(tirelireId);
    const montre = montrerLeBrouillon(projet, b);
    const demandee = placementsDemandes(montre, today, b.section).find((t) => t.id === tirelireId);
    if (!demandee) throw new Arret(1, `--placements : le résumé ne demande pas où dort la tirelire ${tirelireId}. Rien n’a été écrit.`);
    if (compteId && !comptesOuDort(montre, demandee, today).some((a) => a.id === compteId))
      throw new Arret(1, `--placements : le résumé n’offre pas le compte ${compteId} pour la tirelire ${sealed ? tirelireId : `« ${demandee.name} »`}. Rien n’a été écrit.`);
    ecrireDansLeBrouillon(b, 'tirelires', tirelirePlaceeSur(demandee, compteId, tirelireEnregistree(projet, demandee.id) ? undefined : { principalId: comptePrincipalMontre(montre) }));
  }
}

function nomsDemandes(lu: Lu, option: string): string[] | undefined {
  const v = lu.options.get(option);
  if (v === undefined) return undefined;
  const noms = v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!noms.length) throw new MalAppelee(`${option} attend au moins un nom.`);
  return noms;
}

/** Ce que les raccourcis de l'exemple qui restent créeraient, chacun avec ses lignes (#544, point 2). */
function raccourcisRendus(r: ReturnType<typeof raccourcisRestants>, cible: ReturnType<typeof cibleDuBrouillon>, today: ISODate) {
  const s = sectionsDuBrouillon(cible);
  const flux = (g: (typeof r.revenus)[number]) => ({
    name: g.name,
    amount: s.flux.montantDuRaccourci(g),
    versions: g.versions.map((v) => ({
      ...v,
      accountId: s.flux.compteDuFlux(v),
    })),
  });
  return {
    accounts: r.comptes,
    incomes: r.revenus.map(flux),
    fixedCharges: r.chargesFixes.map(flux),
    tirelires: r.tirelires.map((p) => tirelireProposee(p, today)),
    categories: r.categories.map((p) => ({
      ...p,
      flowsHere: s.categories.fluxLies(p).map((f) => ({ flowId: f.id })),
      parentHere: s.categories.parenteIci(p)?.id ?? null,
    })),
    orders: r.ordres.map((o) => ({
      ...o,
      flow: ordreDeLExemple(cible.ledger, o, '', cible.mainAccountId()) ?? null,
    })),
  };
}

/** Le résumé de l'assistant, rendu : chaque valeur, telle que la fonction du cœur que le résumé appelle la donne (#546, point 4). */
function resumeRendu(r: ResumeDeLAssistant) {
  const names = nomsDuFichier(r.montre);
  const ventilation = readOrderAllocation;
  const t = r.plan.plan.totals;
  return {
    difference: {
      empty: r.difference.vide,
      parts: r.difference.parties.map((p) => ({
        part: p.cle,
        added: p.ajouts,
        modified: p.modifications.map((m) => ({
          id: m.id,
          before: m.avant,
          after: m.apres,
          columns: m.colonnes.map((c) => ({
            column: c.prop,
            before: c.avant ?? null,
            after: c.apres ?? null,
          })),
        })),
        removed: p.retraits,
        // Ce qui désigne encore une ligne retirée, et que la validation ne change pas (#718, point 7).
        ...(p.encoreDesignees.length
          ? {
              stillReferenced: p.encoreDesignees.map((d) => ({
                id: d.id,
                operations: d.operations,
                automations: d.automatismes,
                rows: d.lignes.map((l) => ({ part: l.cle, id: l.ligne.id, name: l.ligne['name'] ?? null })),
              })),
            }
          : {}),
        enteringRemoved: p.entreesRetirees,
      })),
      settings: r.difference.reglages.map((x) => ({
        setting: x.cle,
        before: x.avant ?? null,
        after: x.apres ?? null,
      })),
      // Chaque ordre enregistré qu'un retrait touche : il reste enregistré tel quel, et ce qu'il vire reste non affecté sur son compte (#407, point 7).
      registeredOrdersTouched: r.difference.ordres.map((o) => ({
        flowId: o.ordre.id,
        ...(o.retrait.table === 'tirelires' ? { removedTirelireId: o.retrait.id } : { removedAccountId: o.retrait.id }),
        unallocatedOnAccountId: o.compte ?? null,
      })),
      conflicts: r.difference.conflits.map((c) => ({
        table: c.table,
        id: c.id,
        name: c.cle === 'automations' ? automationLabel((c.retenue ?? c.ecartee) as unknown as Automation) : ((c.retenue ?? c.ecartee)?.['name'] ?? (c.cle ? undefined : c.id)),
        kept: c.retenue,
        discarded: c.ecartee,
        differences: c.differences,
      })),
    },
    // Les opérations que la validation reclassera (#761), telles que l'assistant les montre.
    reclassifiedOperations: r.operations,
    plan: {
      period: r.plan.period,
      incomes: t.incomes,
      ...(r.plan.revenusEnReserve ? { reservedIncomes: r.plan.revenusEnReserve } : {}),
      fixedCharges: t.fixedCharges,
      ...(r.plan.chargesPayeesParTirelires ? { fixedChargesPaidByTirelires: r.plan.chargesPayeesParTirelires } : {}),
      requested: t.requested,
      needsInForce: r.plan.besoinsEnVigueur,
      funded: t.funded,
      ...(r.plan.nonAffecteSignale ? { principalUnallocated: t.principalUnallocated } : {}),
      margin: t.margin,
      cushion: t.cushion,
      announcements: r.plan.annonces,
      warnings: r.plan.avertissements.map((w) => ({
        code: w.code,
        message: w.message,
      })),
      warningsShown: r.plan.signales,
      shortfalls: r.plan.manques,
    },
    placements: r.placements.map((e) => ({
      tirelireId: e.id,
      placement: e.placement,
    })),
    standingOrders: r.ordres.map((o) => {
      const { id, ...ordre } = o.ordre;
      return {
        flowId: id,
        order: ordre,
        from: o.carte.de,
        to: o.carte.vers,
        registered: o.estEnregistre,
        requested: o.demande,
        // Les ordres du compte se lisent un par un (#844) : « requested » est alors la demande de cet ordre, par mois, et « status », son état ; « occurrence », ce qu'il demande par virement.
        requestedForThisOrder: o.pourLui,
        ...(o.etat ? { status: o.etat } : {}),
        ...(o.occurrence ? { occurrence: o.occurrence } : {}),
        allocation: ventilation(o.carte.ventilation.montant, o.carte.ventilation.allocation, o.carte.ventilation.noms),
        // Les parts que la validation enregistrera (#395 ; #409, points 5 et 6).
        partsRecorded: o.carte.ventilation.allocation ?? [],
      };
    }),
    exampleOrders: r.ordresDeLExemple.map((o) => ({
      name: o.name,
      amount: o.amount,
    })),
    ordersToPlace: r.aPoser.map((o) => ({
      accountId: o.t.accountId,
      amount: o.proposal.amount,
      requested: o.t.permanent,
      breakdown: o.t.breakdown.map((b) => ({ tirelireId: b.tirelireId, cruise: b.cruise })),
      charges: o.t.charges ? { amount: o.t.charges.amount, lines: o.t.charges.lines } : null,
      allocation: ventilation(o.proposal.amount, o.proposal.allocation, names, o.t.charges?.amount),
      instruction: orderInstruction(o.ordre),
      order: (({ id: _id, ...x }) => x)(o.ordre),
    })),
  };
}

/** Lit un budget JSON donné par son chemin (#546) : hors du clone (D84), sur le disque ; le document d'une lecture se prend par son budget. Pour le copilote, `chemin` est le document lui-même (#615). */
async function budgetDuChemin(chemin: string, io: Io, travail: string, store: LedgerStore): Promise<{ source: string | unknown; sealed: boolean }> {
  const { texte, sealed } = io.page ? { texte: chemin, sealed: false } : await texteDuBudget(chemin, io, travail, store);
  try {
    const o = JSON.parse(texte) as unknown;
    // Le document que rend la lecture du budget, ou des propositions : son budget JSON.
    if (o && typeof o === 'object' && !Array.isArray(o) && !('format' in o) && 'budget' in o) return { source: (o as { budget: unknown }).budget, sealed };
  } catch {
    /* illisible : le cœur le dit, comme « Importer un budget » */
  }
  return { source: texte, sealed };
}

/** Le texte d'un budget donné par son chemin ; chiffré, ouvert avec la clé du fichier de travail, s'il y en a un (`store`). */
async function texteDuBudget(chemin: string, io: Io, travail: string, store?: LedgerStore): Promise<{ texte: string; sealed: boolean }> {
  const absolu = resolve(io.cwd, chemin);
  await horsDuDepot(
    absolu,
    `${chemin} est ${LIEU.dans} : ${LIEU.raison('un budget JSON porte les données en clair')}. Rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`,
  );
  let octets: Uint8Array;
  try {
    octets = new Uint8Array(await readFile(absolu));
  } catch (err) {
    throw new Arret(2, `Lecture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
  }
  const { kind, bytes, sealed } = await ouvrirLaSource(chemin, octets, travail, store);
  if (kind === 'dataset') throw new Arret(1, pasUnBudget(chemin));
  return { texte: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), sealed };
}

/** Refuse, code 1, un budget chiffré à appliquer à un fichier de travail qui n'existe pas : c'est la clé qui manque, et non un chemin mal écrit. */
async function budgetChiffreSansTravail(chemins: ReadonlyArray<string | undefined>, travail: string, io: Io): Promise<void> {
  if (await existe(resolve(io.cwd, travail))) return;
  for (const chemin of chemins) if (chemin !== undefined && (await existe(resolve(io.cwd, chemin)))) await texteDuBudget(chemin, io, travail);
}

/** Le refus d'un budget qui était chiffré : sa version, si c'est elle, sinon qu'il ne respecte pas le format, sans rien en redire. */
function refusDuBudgetChiffre(chemin: string, lu: ReturnType<typeof lireBudgetJson>): string {
  const problemes = lu.ok ? [] : lu.problemes;
  if (problemes[0]?.table === 'budget' && problemes[0].colonne === 'version')
    return `${chemin} s’est ouvert, mais le budget qu’il porte n’est pas d’une version que cette version de Tirelire lit : ${coeur.BUDGET_JSON_READ_TEXT} (D30).${LIEU.budgetDUneAutreVersion} Rien n’a été écrit.`;
  return refusSansContenu(chemin, problemes.length, 'du budget JSON, ou ne s’applique pas à ce fichier');
}

/** Pour le test de la table (#526) : un budget JSON qui change le jour de début de période du fichier du dossier. */
async function budgetEssai(dossier: string): Promise<string> {
  const nom = (await readdir(dossier)).find((f) => f.endsWith('.sqlite'));
  if (!nom) throw new Error(`Aucun fichier .sqlite dans ${dossier}.`);
  const store = await LedgerStore.create({
    sqlJs: await SQL(),
    bytes: new Uint8Array(await readFile(join(dossier, nom))),
  });
  try {
    const jour = (store.load().settings.periodStartDay % 28) + 1;
    const chemin = join(dossier, 'budget-essai.json');
    await writeFile(chemin, JSON.stringify(budgetDefiniEnJson({ tables: {}, settings: { periodStartDay: jour } })));
    return chemin;
  } finally {
    store.close();
  }
}

// ── Le Bilan (#530) ───────────────────────────────────────────────────────────────────────────

const PERIODES_BILAN: Argument = { forme: `--periodes ${REVIEW_HORIZONS.join('|')}`, dit: `le nombre de périodes, comme les boutons de l’écran ; ${DEFAULT_REVIEW_HORIZON} par défaut` };

function periodesBilan(lu: Lu): ReviewHorizon {
  const brut = lu.options.get('--periodes');
  if (brut === undefined) return DEFAULT_REVIEW_HORIZON;
  const n = REVIEW_HORIZONS.find((h) => String(h) === brut);
  if (n === undefined) throw new MalAppelee(`--periodes attend ${REVIEW_HORIZONS.join(', ')} : « ${brut} » n’en est pas un.`);
  return n;
}

const DUREE_BILAN: readonly Argument[] = [
  { forme: '--periodes N', dit: `le nombre de périodes, un entier d’au moins 1, jusqu’à celle de la date de lecture (#560) ; ${DEFAULT_REVIEW_HORIZON} par défaut` },
  { forme: '--tout', dit: 'tout l’historique, de la période de la première opération connue à celle de la date de lecture (#560)' },
  { forme: '--du AAAA-MM-JJ', dit: 'avec --au : de date à date, les périodes qui contiennent ces deux dates (#560)' },
  { forme: '--au AAAA-MM-JJ', dit: 'avec --du : la seconde date, au plus dans la période de la date de lecture' },
];

/** La durée demandée à la lecture du Bilan (#560), sous ses trois formes ; aucune, si la demande n'en donne pas. */
function dureeBilan(lu: Lu, today: ISODate): Duration | undefined {
  const periodes = lu.options.get('--periodes');
  const tout = lu.options.has('--tout');
  const dates = lu.options.has('--du') || lu.options.has('--au');
  if (Number(periodes !== undefined) + Number(tout) + Number(dates) > 1) throw new MalAppelee('Donnez une seule durée : --periodes, --tout, ou --du et --au.');
  if (periodes !== undefined) {
    if (!/^[1-9]\d*$/.test(periodes) || Number(periodes) > 12000) throw new MalAppelee(`--periodes attend un nombre entier de périodes, au moins 1 (et au plus 12000) : « ${periodes} » n’en est pas un.`);
    return { periods: Number(periodes) };
  }
  if (tout) return { all: true };
  if (!dates) return undefined;
  if (!lu.options.has('--du') || !lu.options.has('--au')) throw new MalAppelee('--du et --au vont ensemble.');
  return { from: lireDate(lu, '--du', today), to: lireDate(lu, '--au', today) };
}

/** Les périodes d'une durée ; son refus est dit comme une commande mal appelée. */
function periodesDeLaDuree(ledger: Ledger, today: ISODate, duree: Duration): Period[] {
  try {
    return durationPeriods(ledger, today, duree);
  } catch (e) {
    if (e instanceof RangeError) throw new MalAppelee(e.message);
    throw e;
  }
}

/**
 * La ligne de « Ce qui a été dépensé » désignée, telle que l'écran la montre (#534) : celle d'une
 * catégorie, ou la ligne « Budget » d'une tirelire, lue par la comparaison au budget sur les périodes
 * de l'écran.
 */
function ligneDuBilan(ledger: Ledger, lu: Lu, today: ISODate): { ligne: BudgetLine; periods: Period[] } {
  const parCategorie = lu.options.has('--categorie');
  if (parCategorie === lu.options.has('--tirelire')) throw new MalAppelee('Désignez la ligne du Bilan : --categorie, ou --tirelire pour sa ligne « Budget ».');
  const horizon = periodesBilan(lu);
  const periods = lastPeriods(ledger, today, horizon);
  const lines = readBudgetComparison(ledger, periods, horizon, today).lines;
  const ligne = parCategorie
    ? (() => { const c = uneCategorie(ledger, lu); return lines.find((x) => x.review.categoryId === c.id && !x.review.withoutSubcategory); })()
    : (() => { const t = uneTirelire(ledger, lu); return lines.find((x) => x.review.categoryId === undefined && x.review.tirelireId === t.id); })();
  if (!ligne) throw new Arret(1, 'Le Bilan ne montre pas cette ligne sur ces périodes : ni dépense, ni montant par période. Rien n’a été écrit.');
  return { ligne, periods };
}

/**
 * Pour le test de la table : l'exemple, avec trois périodes de courses classées en Alimentation avant sa
 * date, pour qu'une suggestion diffère de la cible, et un automatisme, inventés (D84).
 */
async function bilanEssai(dossier: string): Promise<{ date: ISODate; automatisme: Id }> {
  const { date, r } = await exempleEssai(dossier, (store, ledger) => {
    const compte = alive(ledger.accounts).find((a) => !a.tracksSettlement)!;
    const ids: Id[] = [];
    for (const [i, jour] of ['2026-05-10', '2026-06-10', '2026-07-10', '2026-08-10'].entries()) {
      const o: Operation = { id: uuidv7(), accountId: compte.id, origin: 'imported', date: jour, label: `COURSES ESSAI ${i}`, normalizedLabel: normalizeLabel(`COURSES ESSAI ${i}`), amount: -150000, state: 'untreated' };
      store.upsert('operations', o);
      ids.push(o.id);
    }
    writeEcriture(store, applyBulkAction(store.load(), ids, { categoryId: 'cat-alim', state: 'lock' }));
    const automatisme: Automation = { id: uuidv7(), name: 'Courses d’essai', selection: { labelPattern: 'COURSES ESSAI' }, action: { categoryId: 'cat-alim', state: 'lock' }, rank: topRank(store.load()) };
    store.upsert('automations', automatisme);
    return automatisme.id;
  });
  return { date, automatisme: r! };
}

/** Pour le test de la table : l'automatisme d'essai, qu'un second inventé (D84) passe au rang 2, à remettre en tête. */
async function rangEssai(dossier: string): Promise<string[]> {
  const { automatisme } = await bilanEssai(dossier);
  await exempleEssai(dossier, (store, ledger) => {
    store.upsert('automations', { id: uuidv7(), selection: { labelPattern: 'ESSAI DE RANG' }, action: { state: 'lock' }, rank: topRank(ledger) } satisfies Automation);
  });
  return ['--automatisme', automatisme, '--rang', '1'];
}

/** Pour le test de la table : l'exemple, avec trois achats inventés (D84) classés à la main en Alimentation ; rend ce qui désigne l'automatisme qu'ils proposent. */
async function propositionEssai(dossier: string): Promise<string> {
  const { r } = await exempleEssai(dossier, (store, ledger) => {
    const compte = alive(ledger.accounts).find((a) => !a.tracksSettlement)!;
    const ids = ['2026-05-10', '2026-06-10', '2026-07-10'].map((date) => {
      const label = 'CARTE EPICERIE ESSAI';
      const o: Operation = { id: uuidv7(), accountId: compte.id, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -2500, state: 'untreated' };
      store.upsert('operations', o);
      return o.id;
    });
    writeEcriture(store, applyBulkAction(store.load(), ids, { categoryId: 'cat-alim', state: 'lock' }));
    return automationProposals(store.load()).find((p) => p.counterpart === 'EPICERIE ESSAI')!.key;
  });
  return r!;
}

/** Pour le test de la table : l'exemple, et le groupe de ses opérations semblables. */
async function semblablesEssai(dossier: string): Promise<string> {
  const { r } = await exempleEssai(dossier, (_store, ledger) => readSimilarGroups(ledger).flatMap((e) => (e.kind === 'group' ? [e.key] : []))[0]!);
  return r!;
}

/** Pour le test de la table : l'exemple, avec une taxe annuelle en charge fixe, inventée (D84), dont la provision se propose. */
async function tirelireProposeeEssai(dossier: string): Promise<readonly string[]> {
  const { date, r } = await exempleEssai(dossier, (store) => {
    const taxe: PlannedFlow = { id: uuidv7(), name: 'Taxe d’essai', kind: 'fixedCharge', amount: -60000, accountId: MAIN_ACCOUNT_ID, periodicity: { interval: 1, unit: 'year', anchorDate: '2025-11-15' }, dateWindowDays: 5 };
    store.upsert('plannedFlows', taxe);
    return taxe.id;
  });
  return ['--date', date, '--cle', `echeance:${r}`];
}

/** Pour le test de la table : l'exemple, avec une catégorie sans tirelire et une dépense qui y est classée, inventées (D84). */
async function relierEssai(dossier: string): Promise<readonly string[]> {
  const { date, r } = await exempleEssai(dossier, (store, ledger) => {
    const categorie: Category = { id: uuidv7(), name: 'Catégorie d’essai à relier', nature: 'expense' };
    store.upsert('categories', categorie);
    const o: Operation = { id: uuidv7(), accountId: MAIN_ACCOUNT_ID, origin: 'imported', date: '2026-08-10', label: 'ACHAT ESSAI', normalizedLabel: normalizeLabel('ACHAT ESSAI'), amount: -4200, state: 'untreated' };
    store.upsert('operations', o);
    writeEcriture(store, applyBulkAction(store.load(), [o.id], { categoryId: categorie.id, state: 'lock' }));
    return { tirelire: alive(ledger.tirelires)[0]!.id, categorie: categorie.id };
  });
  return ['--date', date, '--tirelire', r!.tirelire, '--categories', r!.categorie, '--passe', 'oui'];
}

/** Une proposition telle que le bloc « Tirelires proposées » la montre, `key` d'abord. */
const propositionRendue = ({ key, kind, tirelire: { existingId, name }, ...p }: TirelireProposal) => ({ key, kind, tirelire: existingId ? { new: false, tirelireId: existingId, name } : { new: true, name }, ...p });

/** Les options de la commande regler, et le réglage de chacune. */
const OPTIONS_REGLAGES = [['--jour', 'periodStartDay'], ['--coussin', 'principalCushion'], ['--arrondi', 'orderRounding']] as const;

/** Le jeu de données d'un fichier donné en source, vérifié comme à l'ouverture ; chiffré, ouvert d'abord. Refuse, code 1, avec le verdict. */
async function jeuDeLaSource(source: string, octets: Uint8Array, travail: string, session: Session): Promise<{ bytes: Uint8Array; sealed: boolean }> {
  const { kind, bytes, sealed } = await ouvrirLaSource(source, octets, travail, session.store, session.absent);
  if (sealed && kind !== 'budget') {
    const verdict = await verifierFichier(bytes, { sqlJs: await SQL() });
    // Le format d'un autre âge se dit dans les mots de l'application, qui n'ont rien du fichier ; le reste nommerait ses lignes.
    if (!verdict.ouvre) throw new Arret(1, verdict.problemes.length ? refusSansContenu(source, verdict.problemes.length, 'du fichier') : `${source} s’est ouvert, mais ce qu’il porte est refusé. ${verdict.message} Rien n’a été écrit.`);
    return { bytes, sealed };
  }
  const verdict = kind === 'budget' ? { code: 1, lignes: [pasUnJeu(source, kind)!] } : await verdictDe(source, bytes);
  if (verdict.code !== 0) throw new Arret(1, verdict.lignes.join('\n'));
  return { bytes, sealed };
}

const existe = (chemin: string) => stat(chemin).then(() => true, () => false);

/** Le sujet d'aide sous lequel l'application rend au copilote le format du budget JSON, `docs/format-budget-json.md` (#616). */
export const AIDE_DU_FORMAT = 'format-budget-json';
const FORMAT_A_LA_DEMANDE = `D93 ; son format se lit par l’aide « ${AIDE_DU_FORMAT} »`;

/** Ce que rendent budget et appliquer-budget : le même texte à la ligne de commande et au copilote, qui ne lit ni document, ni clone, ni fichier. */
const rendDuBudget = (format: string, lecteur: string) =>
  `le budget du projet en budget JSON (${format}), dans la version du format que lit ${lecteur} : « budget », pour les parties que couvre l’assistant complet — comptes, tirelires, besoins, catégories, flux prévus, automatismes, jour de début de période, coussin du compte principal —, ou, avec --section, celles que couvre l’assistant ouvert sur elle (D94) ; ses lignes et ses réglages sont ceux que le cœur écrit pour ces parties. Les automatismes y sont dans leur ordre, le premier l’emportant ; leurs motifs de libellé, écrits en clair, peuvent dire où l’on achète. Enregistré tel quel, il s’importe par « Importer un budget » ; c’est aussi la lecture à garder, sans la modifier, pour l’appliquer ensuite (appliquer-budget --lecture). « parts » : ces parties ; « fileName » : le nom sous lequel l’assistant enregistre un brouillon à la date de lecture.`;
const rendDAppliquerBudget = (ou: string) =>
  `l’application d’un budget JSON ${ou}, par le chemin d’un budget importé dans l’assistant (« Importer un budget », puis « Valider mon budget ») : même lecture et mêmes refus, même résumé, mêmes écritures. Seules les parties que le budget définit changent (D94). L’état lu est, pour chaque partie, celle de la lecture donnée (--lecture), sinon le projet du moment : ce que le projet a changé depuis la lecture et que le budget ne change pas reste ; une ligne changée des deux côtés est un conflit, et la version du budget est écrite. « summary » : ce que le résumé de l’assistant montre avant « Valider mon budget » — « difference » (par partie, les lignes ajoutées, modifiées avec chaque colonne avant et après, retirées — avec, pour celles que d’autres désignent encore (« stillReferenced »), ce qui les désigne et ne change pas : le nombre d’opérations (« operations »), d’automatismes (« automations ») et les lignes du budget (« rows ») —, celles qui entrent retirées ; les automatismes disent leur place dans la liste (« place », à partir de 1, la première l’emportant), et un automatisme déplacé la dit avant et après — par rapport à un autre (« position », avant ou après lui) quand son numéro reste le même ; les réglages changés ; les ordres enregistrés qu’un retrait touche, qui restent tels quels, et le compte où ce qu’ils virent restera sans tirelire ; chaque conflit, avec la version retenue, l’écartée et ce qui les distingue), « reclassifiedOperations » (quand le budget change les automatismes, les opérations que la validation reclassera en les rejouant tous, de la plus récente à la plus ancienne : chacune avec son classement — état, dépense exceptionnelle, parts avec leur catégorie et leur tirelire — avant et après ; une opération verrouillée ne change jamais, D22), « plan » (ce que le Plan dira de la période en cours une fois le budget validé, ces opérations reclassées : totaux, « reservedIncomes » et « fixedChargesPaidByTirelires », le total mis de côté et le total payé par des tirelires, avec les tirelires, quand il y en a (D96), besoins en vigueur, annonces, échéances en manque), « placements » (où dort chaque tirelire, D38, réponses données comprises : --placements les pose dans le brouillon comme le résumé de l’assistant), « standingOrders » (les ordres permanents montrés, avec leur ventilation, les parts que la validation enregistrera et ce que le budget demande, par mois (« requested »), à cet ordre si « requestedForThisOrder », au compte sinon ; pour un ordre qui n’est pas mensuel, « occurrence », le montant d’un virement et ce que le budget y demande, et le montant de « status » est aussi celui d’un virement ; un ordre de l’exemple ne s’enregistre qu’à la validation, D43, D60), « ordersToPlace » (les ordres à poser chez la banque, avec montant, ventilation et consigne : aucun ne s’enregistre ici). La validation écrit, en une seule écriture, ce qu’écrit « Valider mon budget ».`;

export const COMMANDES: readonly Commande[] = [
  {
    nom: 'verifier-fichier',
    portee: { hors: 'elle demande un autre fichier de l’utilisateur ; l’application n’offre pas de vérifier un fichier sans l’ouvrir, et l’ouvrir remplacerait toutes les données' },
    rend:
      'en texte le verdict que l’application rendrait à l’ouverture du fichier (D58) : s’il s’ouvre, ce que l’ouverture complète, un complément par ligne, et s’il est au format 11, celui de Tirelire v0.4, au format 17, celui de Tirelire v0.5 et v0.6, ou au format 18 ou au format 19, ceux de Tirelire v0.7 en développement ; s’il est refusé, chaque problème, nommé par sa table, sa ligne et sa colonne. Un fichier chiffré (.tirelire) et un budget JSON se disent, avec la commande qui les reprend.',
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier à vérifier ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: { 0: 'le fichier s’ouvre', 1: 'il est refusé', 2: 'la commande est mal appelée, ou le fichier ne se lit pas sur le disque' },
    fait: [verifierFichier, decrireProbleme, readFileKind],
    async lancer(args, io) {
      const lu = lireArguments(args, [], 'Donnez le chemin du fichier à vérifier.');
      const octets = await lireOctets(lu.fichier!, io);
      if (!octets) return 2;
      const verdict = await verdictDe(lu.fichier!, octets);
      for (const l of verdict.lignes) io.sortie(l);
      return verdict.code;
    },
  },
  {
    nom: 'soldes',
    portee: { dit: 'Les soldes des comptes et des tirelires à la date de lecture, et le non affecté' },
    rend:
      'les soldes à la date de lecture, comme les écrans Comptes et Tirelires les montrent. « accounts » : chaque compte vivant ; pour un compte tiers (« third » vrai), « principalOwes », ce que le compte principal lui doit (négatif : ce qu’il doit au compte principal) ; pour les autres, « balance », le solde reconstruit, et « unallocated », le non affecté, tous deux nuls et « unknownBalance » vrai pour un compte au solde inconnu — ni solde initial saisi, ni opération importée (#535). « tirelires » : chaque tirelire vivante, son solde, « balance », et sa position réelle, « position », compte par compte.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, alive, indexLedger, hasKnownBalance, accountBalance, unallocated, settlementBalance, tirelireBalance, tirelireRealPosition],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const idx = indexLedger(ledger);
      return {
        accounts: alive(ledger.accounts).map((a) =>
          a.tracksSettlement
            ? { accountId: a.id, accountName: a.name, kind: a.kind, third: true, principalOwes: settlementBalance(a, ledger, idx, today) }
            : hasKnownBalance(ledger, a)
              ? { accountId: a.id, accountName: a.name, kind: a.kind, third: false, balance: accountBalance(a, ledger, today), unallocated: unallocated(a, ledger, idx, today) }
              : { accountId: a.id, accountName: a.name, kind: a.kind, third: false, balance: null, unallocated: null, unknownBalance: true },
        ),
        tirelires: alive(ledger.tirelires).map((e) => ({
          tirelireId: e.id,
          tirelireName: e.name,
          balance: tirelireBalance(e, idx, today),
          position: tirelireRealPosition(e, idx, today),
        })),
      };
    }),
  },
  {
    nom: 'plan',
    portee: { dit: 'Le plan d’une période : revenus, charges, dotations des tirelires, virements et ordres permanents' },
    rend:
      'le plan d’une période, que l’écran Plan lit : « period », la période qui contient la date demandée ; « planReadingDate », la date à laquelle elle est lue (la date de lecture dans la période qui la contient, son premier jour ailleurs, D52) ; « plan », le plan que le cœur calcule — chaque ligne de « incomes » et de « fixedCharges » avec sa part directe (« amount ») et, quand le flux ventile sur des tirelires, sa part en réserve (« reserve », par tirelire, D96) ; dans « lines », une ligne par besoin, et, pour un lissage décidé qu’aucun besoin ne porte (« smoothing »), une ligne au nom de sa tirelire, sans « needId », « kind » ni « priority » — ; « principalNetOut », le total net à sortir du compte principal ; « principalNetOutLeftAside », les comptes au solde inconnu qu’il laisse de côté (#535), chacun avec son nom ; « enterBalance », les comptes au solde inconnu dont l’écran propose de saisir le solde ou d’importer les opérations (#535, point 3), chacun avec son nom ; « remainingToTransfer », pour chaque virement et chaque tirelire qu’il dote, ce qu’il reste à virer (« amount » nul et « status » nul : rien à virer sur la période) — ce qui est à ramener se lit dans « gaps » du plan, avec sa date limite avant un prélèvement à venir (« before », « late », #590), et dans a-ajuster — ; « gapsBetweenOtherAccounts », les écarts entre deux comptes hors du compte principal ; « warningsShown », les avertissements que l’écran montre pour la période, dans son ordre — la marge négative, puis les besoins non couverts, le premier servi d’abord —, chacun avec ce qu’il nomme et ses montants (#548), et ce qui désigne encore un compte clos (#12) : une tirelire qui y est placée (closedAccountPlacement), un flux qui y tombe (closedAccountFlow), avec ces comptes et leur clôture (« accounts »). Ce que l’écran Plan montre pour décider (#545) : « hasUserData », si la base porte quelque chose de l’utilisateur (sinon l’écran accueille) ; « periods », les périodes que l’écran laisse regarder ; « figures », les chiffres que l’écran montre avant ses listes (D110) : « transfers », la phrase des virements permanents (« toUpdate », les ordres à mettre à jour, « inPlace », en place, « kept », gardés tels quels), « accountsInPlace », les comptes en place, chacun réduit à une ligne, « tirelires », le nombre des besoins (« count »), celui des lignes propres à un lissage décidé (« smoothings ») et ce que les revenus couvrent (« totals »), « incomes » et « fixedCharges », le nombre et le total des revenus et des charges fixes, au signe que l’écran montre, « budgetByPeriod », le nombre des périodes de « Le budget, période par période » (« count », selon --periodes) et celui des périodes où un besoin n’est pas entièrement couvert (« uncovered »), null sans budget — ; partout, « long » dit que la liste se replie sous son chiffre ; « cards », pour chaque compte, ce que sa carte montre — « toDo », si la carte est à faire (un ordre à créer, à corriger ou à supprimer, une tirelire dans aucun ordre ou dans plusieurs) ou en place, absent d’un compte sans carte, « accountClosedOn », sa clôture, pour un compte clos vers lequel un ordre enregistré va encore (#12), « requested », ce que le budget demande comme virement permanent, son détail par tirelire (« breakdown », avec « remaining », ce qu’il reste à virer) et pour les charges fixes payées de ce compte (« charges », null sans elles : « amount », leur part, « lines », une ligne par charge, en moins par revenu du compte, et « remaining », ce qu’il en reste à virer), « bankOrder », l’ordre chez la banque, son écart et son état (« status » : kept, notRequested, atBudget, withinRounding, ou toChange avec le montant d’un virement auquel le passer chez la banque), « signaledParts », les parts fixes dont l’écart se signale avec ce que le budget demande pour leur tirelire, par mois, ou par virement quand « bankOrder.occurrence » est là, « recordedOrders », chaque ordre enregistré avec sa ventilation lue et sa consigne, « proposal », l’ordre que le plan propose, sa ventilation lue (« unallocated », le non affecté, dont « forCharges », ce qui en sert aux charges fixes du compte) et l’ordre à poser avec sa consigne (« instruction » : « label » à recopier caractère pour caractère, ou « pattern », le motif que l’import reconnaît, « day », « periodicity », « windowDays »), « labels », le libellé du virement quand la carte n’a ni ordre ni proposition, « transfersToOrder », les virements importés qui peuvent devenir l’ordre, « occurrences », les occurrences de chaque ordre et leur état, « perOrder », quand les ordres du compte se lisent un par un (#844 : aucune tirelire n’est nommée par deux d’entre eux et chacun en nomme une, sauf un seul qui porte les charges ; ou le budget ne demande plus rien vers le compte), chaque ordre avec ce que le budget lui demande (« requested », « breakdown », « charges »), son écart et son état (« bankOrder »), ses parts en écart, l’ordre proposé, ses occurrences et ses gestes, que la commande du geste fait en le nommant par --ordre — « bankOrder » du compte n’en est alors que la somme, et « gestures » du compte est vide —, null sinon ; « bankOrder.occurrence », pour un ordre qui n’est pas mensuel, le montant de son occurrence et ce que le budget y demande ; « inNoOrder », les tirelires à qui le budget demande un montant par mois et qu’aucun de ces ordres ne nomme ; « inSeveralOrders », les tirelires que plusieurs ordres nomment, ce qui fait lire le compte en somme, sans geste ; « divisible », si la carte offre de diviser le virement en plusieurs ordres, sous « Détail » (#25 : diviser-ordre, regrouper-ordres), jamais sur une période passée ; « gestures », les gestes que la carte offre — ; « lapsedKeptOrders », les ordres gardés tel quels dont le choix a cessé, que rien n’écrit d’office (enregistrer-choix-cesses) ; « forecast », pour une période à venir (null pour la période en cours, dont situation rend le solde prévu), le solde prévu de chaque compte et de chaque tirelire, son manque, et les opérations qui le font, avec leur origine (« attente » : annoncée par la banque, comme à la lecture situation), « correctable » pour une opération prévue qui se corrige et se masque, « corrects » pour une saisie qui en corrige ou en masque une, et, pour un compte suivi, « knownUntil » et « awaited » comme à la lecture situation ; « shortfalls », les échéances en manque que le plan signale dans la période, avec le lissage proposé, ses parts, leur total et leur nombre, la réponse et les gestes offerts. Ce qui s’y lit sur un solde ou sur le réel — le total net, ce qu’il reste à virer, les écarts entre deux comptes, « exceptional », « settlement », « surplus », « surplusReading » et « occurrences » d’une carte, « forecast », « shortfalls » — ne se montre plus à l’écran Plan, mais au Bilan (#473) : les lectures situation et a-ajuster le rendent comme lui ; quand la répartition d’un virement attend, a-ajuster lit ce qui est à virer et à rapatrier comme si elle était validée, et pas cette lecture. « advances » du plan : ce qui a été viré en avance (#845), que « gaps » et le total net ne comptent pas. Le budget période par période, au bas du Plan, se lit par bilan (« budget ») ; son chiffre est ici, dans « figures.budgetByPeriod ». Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période à lire ; sans elle, la date de lecture' }, PERIODES_BILAN],
    sorties: SORTIES_LECTURE,
    fait: [orderAllocation, ...OUVERTURE, budgetPeriodContaining, periodReadingDate, computePlan, principalNetOut, principalNetOutLeftAside, unknownBalanceProposals, remainingToTransfer, surplusReading, gapsBetweenOtherAccounts, readAlerts, readPlanScreenWarnings, periodsAround, hasUserData, isPlainLabel, soleOrder, recordedOrders, signaledPartRequests, driftProposed, keepableOrder, proposalShown, hasOrderInstruction, bankOrderStatus, roundOrderUp, planCardGestures, divisionOffered, orderCards, proposedCharges, proposedOrder, orderToPlace, standingTransferFlow, orderPostponement, readOrderAllocation, orderInstruction, transfersToOrderByAccount, lapsedKeptOrders, movementCorrection, shortfallsSignaledIn, smoothingTotal, shortfallGestures, planScreenFigures, planCardStandings, standingOrderState, countOrderStates, budgetAheadFigure, listFigure],
    lancer: lecture(['--periode', '--periodes'], ({ ledger }, lu, today) => {
      const period = budgetPeriodContaining(lireDate(lu, '--periode', today), ledger.settings.periodStartDay);
      const planReadingDate = periodReadingDate(period, today);
      const plan = computePlan(ledger, planReadingDate, today);
      const alertes = readAlerts(ledger, { today, from: period.start }, ['dueDateShortfall', 'transferToOrder']);
      const { cards: cartes, ...chiffres } = planScreenFigures(ledger, plan);
      return {
        period,
        planReadingDate,
        plan,
        principalNetOut: principalNetOut(plan),
        principalNetOutLeftAside: principalNetOutLeftAside(ledger, plan).map((id) => ({ accountId: id, accountName: ledger.accounts.find((a) => a.id === id)?.name ?? id })),
        enterBalance: unknownBalanceProposals(ledger, plan).map((id) => ({ accountId: id, accountName: ledger.accounts.find((a) => a.id === id)?.name ?? id })),
        remainingToTransfer: plan.transfers.flatMap((t) =>
          t.breakdown.map((b) => {
            const reste = remainingToTransfer(t, b.tirelireId);
            return { accountId: t.accountId, accountName: t.accountName, tirelireId: b.tirelireId, tirelireName: b.tirelireName, amount: reste?.amount ?? null, status: reste?.status ?? null };
          }),
        ),
        gapsBetweenOtherAccounts: gapsBetweenOtherAccounts(ledger, plan),
        // Ce que l'écran Plan montre pour décider (#545) : les cartes des comptes, les choix qui ont cessé ; et ce que le Bilan en montre depuis #473 : le solde prévu et ses corrections, le manque des échéances.
        hasUserData: hasUserData(ledger),
        figures: { ...chiffres, budgetByPeriod: budgetAheadFigure(ledger, today, periodesBilan(lu)) ?? null },
        periods: periodsAround(ledger, today, 2, 3),
        cards: plan.transfers.map((t) => {
          const toDo = cartes.find((c) => c.accountId === t.accountId)?.toDo;
          return { ...carteLue(ledger, plan, t, alertes), ...(toDo === undefined ? {} : { toDo }) };
        }),
        lapsedKeptOrders: lapsedKeptOrders(ledger, today).map((f) => ({ flowId: f.id })),
        warningsShown: readPlanScreenWarnings(ledger, today, period.start),
        forecast: plan.forecast ? prevuLu(ledger, plan.forecast) : null,
        shortfalls: shortfallsSignaledIn(alertes, period.key).map(manqueLu),
      };
    }),
  },
  {
    nom: 'alertes',
    portee: { dit: 'Les alertes de l’application : manques, attendus non reçus, écarts, avec leurs montants et leurs dates' },
    rend:
      'les alertes que le cœur rend pour une lecture (#463), chacune telle qu’il la rend — son code, ses identifiants et ses noms, ses montants, ses dates, son message —, dans « alerts » ; « periods », les périodes lues. Une réserve en attente (awaitingReserve, #665) — un versement qui avance sa part en attendant un revenu prévu qui ramène son solde prévu à zéro ou au-dessus — se dit une fois, avec les mêmes champs qu’a-ajuster, à la place de son manque, du rattrapage de son déficit, de la baisse de sa part et de « ne porte plus sa part déclarée ». Le train de vie à tenir (lifestyle, #57) — une dotation changée récemment que les dépenses dépassent : les montants avant et après, sa date, la dépense lue et ce qu’il faut dépenser en moins — a les mêmes champs qu’a-ajuster. Un attendu dont une opération, que le motif du flux reconnaît, est arrivée hors de la fenêtre, à quinze jours au plus (outsideWindow, #951), ne se dit pas non reçu (missingFlow) : « operations », celles qui y répondent, la plus proche d’abord — « days », l’écart en jours, « gap », l’écart avec le montant du flux quand il sort de la tolérance —, et « options », le geste qui en rapproche une cette fois seulement : reprendre-occurrence --une-fois.',
    arguments: [
      ...SOURCE,
      DATE,
      { forme: '--depuis AAAA-MM-JJ', dit: 'une date de la première période lue ; sans elle, la période qui contient la date de lecture' },
      { forme: '--periodes N', dit: 'le nombre de périodes lues, consécutives ; 1 par défaut' },
      { forme: '--genres code,code', dit: `seulement ces genres d’alerte, parmi : ${ALERT_CODES.join(', ')} ; sans elle, tous` },
    ],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readPeriods, readAlerts, isChargeFlow],
    lancer: lecture(['--depuis', '--periodes', '--genres'], ({ ledger }, lu, today) => {
      const brut = lu.options.get('--periodes');
      if (brut !== undefined && !/^[1-9]\d*$/.test(brut)) throw new MalAppelee(`--periodes attend un nombre entier de périodes, au moins 1 : « ${brut} » n’en est pas un.`);
      const genres = lu.options.get('--genres')?.split(',').map((g) => g.trim());
      const inconnus = (genres ?? []).filter((g) => !(ALERT_CODES as readonly string[]).includes(g));
      if (inconnus.length) throw new MalAppelee(`Genre d’alerte inconnu : ${inconnus.join(', ')}. Les genres sont : ${ALERT_CODES.join(', ')}.`);
      const reading = { today, from: lireDate(lu, '--depuis', today), ...(brut ? { count: Number(brut) } : {}) };
      return { periods: readPeriods(ledger, reading), alerts: readAlerts(ledger, reading, genres as AlertCode[] | undefined) };
    }),
  },
  {
    nom: 'operations',
    portee: { dit: 'La liste des opérations, filtrée ou cherchée par libellé, compte, montant ou dates' },
    rend:
      'la liste que l’écran Opérations montre, sous son filtre, sa période et sa recherche, dans son ordre, dans « operations » : pour chacune, sa date, son libellé — celui que l’utilisateur lui a donné, sinon celui de la banque ; renommée, elle porte aussi celui de la banque, « bankLabel » (libeller, #1026) —, son compte, son montant et son état, et ce qui la met dans la liste « Non traitées » — « untreated », non traitée ; « matchProposals », les rapprochements proposés (le flux et l’occurrence) ; « transferPairs », les paires de virement interne dont elle est un côté ; « samePair », la même opération, peut-être, importée d’une autre source (#578) ; « transferToOrder », l’ordre permanent qu’elle peut devenir ; « transferSplit », la répartition proposée d’un virement entre les tirelires de son compte (#817), ou d’un retour de ce compte vers le compte principal (#823, « takenBack »), comme la lecture operation la rend ; « transferRepartitionDoubt », les deux répartitions décidées, et différentes, d’un virement dont les deux relevés sont importés (#857), comme la lecture operation les rend ; « entry », pour une saisie qui corrige une opération prévue ou un lissage décidé, ce qu’elle est (#472). « filter », « periodOnly » : le filtre et la période ; « selection » : la recherche telle que le cœur la lit ; « message », seulement si un texte cherché n’a ni lettre ni chiffre, qui ne retient rien ; « count » : le nombre d’opérations retenues ; « total » : celui des opérations connues. Sans option : le filtre par défaut, « Non traitées », sans recherche ni période. Avec --non-classees, « unclassified » dit le sens et les dates de la restriction.',
    arguments: [...SOURCE, DATE, ...RECHERCHE, ...NON_CLASSEES],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readAlerts, operationsToProcess, searchSelection, coeur.fuzzyPattern, hasWordlessText, listedOperations, selects, operationListOrder, entryReading, durationPeriods, shownLabel, bankLabelOf],
    lancer: lecture(
      [...OPTIONS_RECHERCHE, ...OPTIONS_NON_CLASSEES],
      ({ ledger }, lu, today) => {
        if (!lu.options.has('--non-classees')) restrictionNonClasse(ledger, lu, today);
        const r = rechercher(ledger, lu, today);
        const pourquoi = new Map(operationsToProcess(ledger, readAlerts(ledger, { today }, PROCESS_ALERT_CODES)).map(({ operation, ...p }) => [operation.id, p]));
        return {
          filter: r.filter,
          periodOnly: r.periodOnly,
          selection: r.selection,
          ...(hasWordlessText(r.selection.labelPattern) ? { message: WORDLESS_TEXT } : {}),
          ...(r.unclassified ? { unclassified: { sens: r.unclassified.sign === 1 ? 'entrees' : 'sorties', from: r.unclassified.periods[0]!.start, to: r.unclassified.periods.at(-1)!.end } } : {}),
          count: r.operations.length,
          total: alive(ledger.operations).length,
          operations: r.operations.map((o) => ({
            operationId: o.id,
            date: o.date,
            label: shownLabel(o),
            ...bankLabelOf(o),
            accountId: o.accountId,
            amount: o.amount,
            state: o.state,
            ...(pourquoi.get(o.id) ?? { untreated: o.state === 'untreated', matchProposals: [], transferPairs: [] }),
            ...lectureSaisie(ledger, o),
          })),
        };
      },
      [...DRAPEAUX_RECHERCHE, '--tout'],
    ),
  },
  {
    nom: 'operation',
    portee: { dit: 'Une opération en détail : sa ventilation, son rapprochement, et ce que l’application propose pour la classer' },
    rend:
      'ce que l’écran Opérations montre d’une opération, sur sa ligne et ouverte : « operation », ses champs, dont, pour une opération renommée, son libellé de la banque (« bankLabel », #1026) à côté de celui que l’utilisateur lui a donné (« label ») ; « levels », sa division à chaque niveau — le niveau de l’opération (« levelId » nul) et celui de chaque sous-opération divisée —, avec le montant du niveau (« amount »), ce qui vaut pour lui, pris des niveaux qui le contiennent (« inherited »), et chaque part, sa forme (« share »), son montant, sa catégorie, sa tirelire ; « countedLines », ses lignes comptées, telles que les soldes les lisent ; « transferRepartition », pour une ligne d’un virement dont l’autre ligne est importée aussi, la répartition du virement, la même pour ses deux lignes (#857), null sinon : « parts », ce qu’elle donne à chaque tirelire, dans le signe de cette ligne ; « carrierId », la ligne qui la porte, absente si le virement est non affecté ; « uncountedTirelireIds », les tirelires que cette ligne porte ou qu’un automatisme lui donne, et qui ne comptent pas ; « note », ce que l’écran en dit — quand l’autre ligne la porte, « levels » montre au premier niveau ses parts, dans le signe de cette ligne, sans identifiant (« subOperationId » nul), et les ventiler ici corrige la répartition du virement — ; « transferRepartitionDoubt », quand chaque ligne a la sienne, différente et décidée, les deux (« sides »), celle que les calculs retiennent en attendant (« keptId »), null sinon ; elle se tranche par garder-repartition ; « resumption », ce dont elle est rapprochée — une occurrence d’un flux, une saisie, ou la même opération importée d’une autre source (#577) —, avec l’écart (« gap ») ; « resumedBy », l’opération qui la rapproche, et compte à sa place ; « matchProposals », les rapprochements proposés ; « transferPairs », les paires de virement interne qu’elle peut former ; « samePair », l’opération qui est peut-être la même, importée d’une autre source (#578) : les deux (« operations », avec le classement de chacune), celle qui rapprocherait l’autre et compterait à sa place (« headId »), s’il faut choisir le classement gardé (« choice »), et si elle s’accepte avec les autres évidentes d’un seul geste (« obvious »), null si aucune ; en attendant la réponse, les deux comptent ; « distinctPairs », les opérations dites différentes d’elle ; « transferToOrder », l’ordre permanent qu’elle peut devenir, et « olderTransfers », les virements plus anciens vers le même compte qui se proposent aussi ; « transferSplit », la répartition proposée d’un virement dont le montant n’est pas celui de l’ordre, entre les tirelires de son compte (#817), null si aucune : « parts », pour chaque tirelire, sa part (« amount »), ce qui y comble un manque (« filled »), ce qui y est une avance sur les mois suivants (« advance », qui ne fait pas grossir la tirelire) et ce qui lui manque encore (« missing ») — sur un compte au solde inconnu, « unknownBalanceNote » dit ce que la proposition ne sait pas : seuls les virements prévus et non reçus y comptent comme un retard, « advance » est ce qui vient en plus, sans dire si c’est une avance, et il manque au moins « missing » ; sur un compte clos après le virement, « closedAccount » est vrai, et ni surplus ni manque ne se disent : « advance » et « missing » sont nuls — ; « unallocated », ce qui reste non affecté, dont « forCharges » pour les charges fixes du compte ; « occurrences », celles que le virement couvre, chacune avec sa « key » — rapprochée (« resumed ») ou dite « N’aura pas lieu » (« hidden ») — ; « oneOff », si l’opération serait marquée ponctuelle ; elle se valide par repartir-virement, ou se refuse par laisser-non-affecte ; « flowProposal », le flux prévu qu’elle propose ; « offersOccurrence », si sa ligne porte « Rapprocher d’une opération prévue » ; « offeredFlows », les flux et les occurrences dont elle peut être rapprochée — d’un revenu saisonnier, sa saison, une fois (« season » : son premier et son dernier jour, et ses mois, « label »), que désigne sa « date » (#626) — ; « entryCandidates », les saisies dont elle peut être rapprochée ; « suggestedPattern », le motif proposé pour un automatisme ; « sourceCategory », la catégorie que le fichier ou la banque a donnée (« text »), « unvalidated », vrai tant que rien ne l’a validée — l’opération est non traitée et sans ventilation —, et la catégorie de l’application qu’elle propose (« proposal » : « categoryId », et la tirelire que cette catégorie propose), null si aucune ; elle s’accepte par la commande ventiler, en une part variable de cette catégorie et de cette tirelire (#487) ; « sourceMarks », ce que le fichier donne encore à montrer et que rien d’autre ne lit (#1098) : ses étiquettes (« tags »), « unvalidated », vrai tant que l’opération est non traitée et en porte, et son numéro de chèque (« checkNumbers »), avec ceux de l’opération d’une autre source qu’elle rapproche, et comme sa ligne les écrit (« tagsText », « checkNumberText », vides s’il n’y en a pas) ; « proposedCategory », la catégorie que le panneau d’une opération sans ventilation propose (#992), avec la tirelire qu’elle propose, et d’où elle vient (« from ») : classified, d’après les opérations semblables classées à la main, « count » celles qui la portent, à défaut bank, d’après la catégorie du fichier ; null si rien ne se propose ; elle s’accepte de même ; « doubles », les doubles rapprochements dont elle est — « crossed », des opérations qui se rapprochent l’une l’autre, et celle qui compte jusqu’au choix (« countedId », #578) ; « classifiedBy », les automatismes qui la classent ou lui donnent le libellé qu’elle porte, du plus petit rang au plus grand (#1013), chacun avec « automationId », « rank » et « title » — ceux dont la liste de la commande automatismes la nomme —, vide pour une opération non traitée, verrouillée, ou classée autrement ; il se modifie par modifier-automatisme. Ce sont des propositions : rien ne se choisit d’office.',
    arguments: [...SOURCE, DATE, OPERATION],
    sorties: { ...SORTIES_LECTURE, 1: 'le fichier est refusé (le verdict de verifier-fichier), ou l’opération est inconnue : le dit, sur la sortie d’erreur' },
    fait: [
      ...OUVERTURE,
      liveSubOperations,
      divisionLevel,
      subOperationAmount,
      countedLines,
      resumptionOf,
      readAlerts,
      olderTransfersToSameAccount,
      linesAsRead,
      transferRepartitions,
      transferRepartitionDoubts,
      flowFromOperations,
      operationsOfferedAFlow,
      offeredFlows,
      entryCandidates,
      suggestPattern,
      sourceCategoryText,
      sourceCategoryProposal,
      coeur.recognizedCouple,
      coeur.hasUnvalidatedCategory,
      coeur.unvalidatedCategoryText,
      coeur.sourceMarksReader,
      readProposedCategory,
      decidedCategories,
      partsByOperation,
      recognizedCategory,
      doublesRapprochements,
      distinctOperationsOf,
      automationsClassifying,
    ],
    lancer: lecture(['--operation'], ({ ledger }, lu, today) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const subs = liveSubOperations(ledger.subOperations).filter((s) => s.operationId === op.id);
      const niveaux = [undefined, ...subs.filter((s) => subs.some((x) => x.parentId === s.id)).map((s) => s.id)];
      const alerts = readAlerts(ledger, { today }, PROCESS_ALERT_CODES);
      const ordre = alerts.find((a): a is TransferToOrderAlert => a.code === 'transferToOrder' && a.operationId === op.id);
      const reprise = resumptionOf(ledger, op);
      const flux = flowFromOperations(ledger, [op.id], today, FLOW_PREVIEW_ID);
      return {
        // L'occurrence qu'elle reprend se nomme à sa date d'aujourd'hui (#681).
        operation: { ...op, ...bankLabelOf(op), ...(op.plannedDate && reprise ? { plannedDate: reprise.date } : {}) },
        levels: niveaux.map((levelId) => {
          const n = divisionLevel(ledger, op.id, levelId)!;
          return {
            levelId: levelId ?? null,
            amount: n.amount,
            inherited: n.inherited,
            parts: n.parts.map((p, i) => ({ subOperationId: p.id ?? null, share: p.share, amount: (p.id === undefined ? draftAmounts(n.amount, n.parts).amounts[i] : subOperationAmount(op, subs, p.id)) ?? 0, ...(p.categoryId ? { categoryId: p.categoryId } : {}), ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}), ...(p.replenishment ? { replenishment: p.replenishment } : {}), ...(p.date ? { date: p.date } : {}) })),
          };
        }),
        countedLines: linesAsRead(ledger).get(op.id) ?? countedLines(op, subs),
        transferRepartition: transferRepartitions(ledger).get(op.id) ?? null,
        transferRepartitionDoubt: alerts.find((a) => a.code === 'transferRepartitionDoubt' && a.sides.some((c) => c.operationId === op.id)) ?? null,
        resumption: reprise ? { ...(reprise.flow ? { flowId: reprise.flow.id } : {}), date: reprise.date, ...(reprise.season ? { season: reprise.season } : {}), ...(reprise.operation ? { operationId: reprise.operation.id } : {}), amount: reprise.amount, gap: reprise.gap } : null,
        resumedBy: alive(ledger.operations).filter((o) => o.resumedOperationId === op.id).map(operationRendue),
        matchProposals: alerts.filter((a) => a.code === 'matchProposal' && a.operationId === op.id),
        transferPairs: alerts.filter((a) => a.code === 'transferPairProposal' && (a.debitId === op.id || a.creditId === op.id)),
        samePair: alerts.find((a) => a.code === 'samePairProposal' && (a.firstId === op.id || a.secondId === op.id)) ?? null,
        distinctPairs: distinctOperationsOf(ledger, op.id).map((d) => ({ pairId: d.pairId, operation: operationRendue(d.operation) })),
        transferToOrder: ordre ?? null,
        transferSplit: alerts.find((a): a is TransferSplitAlert => a.code === 'transferSplit' && a.operationId === op.id) ?? null,
        olderTransfers: ordre ? olderTransfersToSameAccount(ledger, op.id, alerts).map(operationRendue) : [],
        flowProposal: flux ? { flow: flux.flow, founderIds: flux.founders.map((o) => o.id), ...(flux.gap ? { gap: flux.gap } : {}) } : null,
        offersOccurrence: operationsOfferedAFlow(ledger).has(op.id),
        offeredFlows: offeredFlows(ledger, op.id).map((o) => ({ flowId: o.flow.id, amount: o.flow.amount, occurrences: o.occurrences.map(({ entry, ...occ }) => ({ ...occ, ...(entry ? { entry: operationRendue(entry) } : {}) })) })),
        entryCandidates: entryCandidates(ledger, op.id).map(operationRendue),
        suggestedPattern: suggestPattern(op),
        sourceCategory: { text: sourceCategoryText(op), unvalidated: coeur.hasUnvalidatedCategory(op, new Set(subs.map((s) => s.operationId))), proposal: sourceCategoryProposal(ledger, op) ?? null },
        sourceMarks: coeur.sourceMarksReader(ledger)(op),
        proposedCategory: readProposedCategory(ledger, op.id),
        doubles: doublesRapprochements(ledger)
          .filter((d) => d.operations.some((o) => o.id === op.id))
          .map((d) => ({ ...(d.occurrence ? { flowId: d.occurrence.flowId, date: d.occurrence.date } : {}), ...(d.entry ? { entry: operationRendue(d.entry) } : {}), ...(d.crossed ? { crossed: d.crossed } : {}), operations: d.operations.map(operationRendue) })),
        classifiedBy: automationsClassifying(ledger, op.id),
      };
    }),
  },
  {
    nom: 'propositions-groupe',
    portee: { dit: 'Ce qu’une action groupée viserait, et les flux ou virements proposés pour ces opérations' },
    rend:
      'ce que le panneau des actions groupées montre avant d’agir, pour les opérations désignées ou ce que la recherche retient : « targets », les opérations visées ; « occurrenceFlows », les flux dont elles peuvent être rapprochées d’une occurrence, ou pourquoi aucun (« refusal », « refusalMessage ») ; « occurrencePlans », pour chacun de ces flux, ce dont chaque opération serait rapprochée (« occurrence ») ou pourquoi rien (« refusal ») ; « flowForTargets », les opérations concernées et le flux prévu qu’elles donnent ensemble, ou pourquoi aucun ; « inferredSearch », la recherche inférée des opérations visées (D26), que l’écran ne montre plus : le filtre que proposent des opérations cochées s’y lit par choix-operations (« gathering », D36). Ce sont des propositions : rien ne se choisit d’office.',
    arguments: [...SOURCE, DATE, OPERATIONS, ...RECHERCHE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, listedOperations, bulkOfferedFlows, bulkOccurrenceRefusalMessage, bulkOccurrencePlan, flowForTargets, flowTargetsRefusalMessage, inferSelection],
    lancer: lecture(
      ['--operations', ...OPTIONS_RECHERCHE],
      ({ ledger }, lu, today) => {
        const c = cibles(ledger, lu, today);
        const offerts = bulkOfferedFlows(ledger, c.ids);
        const fpt = flowForTargets(ledger, c.ids, today, FLOW_PREVIEW_ID);
        const visees = new Set(c.ids);
        return {
          targets: c.ids,
          occurrenceFlows: { flowIds: offerts.flows.map((f) => f.id), ...(offerts.refusal ? { refusal: offerts.refusal, refusalMessage: bulkOccurrenceRefusalMessage(offerts.refusal) } : {}) },
          occurrencePlans: offerts.flows.map((f) => ({ flowId: f.id, outcomes: bulkOccurrencePlan(ledger, c.ids, f.id).map(({ occurrence, ...o }) => ({ ...o, ...(occurrence ? { occurrence: { ...occurrence, entry: occurrence.entry ? operationRendue(occurrence.entry) : undefined } } : {}) })) })),
          flowForTargets: { concernedIds: fpt.concerned, ...(fpt.proposal ? { flow: fpt.proposal.flow } : {}), ...(fpt.refusal ? { refusal: fpt.refusal, refusalMessage: flowTargetsRefusalMessage(fpt.refusal) } : {}) },
          inferredSearch: inferSelection(ledger.operations.filter((o) => visees.has(o.id))),
        };
      },
      DRAPEAUX_RECHERCHE,
    ),
  },
  {
    nom: 'saisies',
    portee: { dit: 'Les opérations saisies à la main, de la plus récente à la plus ancienne' },
    rend: 'la liste de l’écran Saisie manuelle, la plus récente d’abord, dans « entries » : chaque opération saisie, sa date, son libellé, son compte, son montant, son état, et sa seule part s’il n’en a qu’une (« part ») — sur la ligne d’un virement dont l’autre ligne porte la répartition (#857), la tirelire est celle du virement, ou, s’il y en a plusieurs, « repartition » les dit ; « entry », pour une correction d’opération prévue (« correction » : le flux, la date de l’occurrence, le montant et la date de la saisie, « masked » si elle masque l’occurrence) ou un lissage décidé (« smoothing » : le libellé, les parts et leur somme), ce qu’elle est — l’une et l’autre se décident au Plan (#472). « help » : les aides du formulaire, pour chaque nature (D43, #214).',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, manualEntries, entryPart, entryReading, aidesDeSaisie],
    lancer: lecture([], ({ ledger }) => ({
      help: Object.fromEntries((['expense', 'income', 'transfer'] as const).map((n) => [n, aidesDeSaisie(n)])),
      entries: manualEntries(ledger).map((o) => {
        const part = entryPart(ledger, o.id);
        return { ...operationRendue(o), ...(o.transferAccountId ? { transferAccountId: o.transferAccountId } : {}), part: part ? { subOperationId: part.id ?? null, ...(part.categoryId ? { categoryId: part.categoryId } : {}), ...(part.tirelireId ? { tirelireId: part.tirelireId } : {}), ...(part.repartition ? { repartition: part.repartition } : {}) } : null, ...lectureSaisie(ledger, o) };
      }),
    })),
  },
  {
    nom: 'ventiler',
    portee: { dit: 'Ventile une opération entre des catégories et des tirelires' },
    rend:
      'le geste « Enregistrer » de la ventilation d’une opération, à tout niveau de sa division (D27, D88) : les parts données remplacent la division du niveau, la catégorie nouvelle est retrouvée par son nom ou créée et va aux parts qui n’en nomment pas, et, au premier niveau, l’automatisme demandé pose la catégorie et la tirelire de la première part ; l’opération se verrouille (D22). Sur une ligne d’un virement dont les deux relevés sont importés, les parts deviennent la répartition du virement (#857) : l’autre ligne perd ses tirelires et garde ses catégories ; sans tirelire, le virement est non affecté. « repartition » : la répartition du virement après le geste, null pour toute autre opération. « levelAmount » : le montant du niveau ; « amounts » : ce que vaut chaque part ; « variableRest » : ce que prend la part variable ; « unallocated » : ce que les parts laissent non affecté ; « proposedTirelires » : pour une part qui nomme une catégorie rattachée à une tirelire sans en nommer une, la tirelire que la catégorie propose — elle ne s’écrit pas d’office.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      OPERATION,
      { forme: '--niveau <id>', dit: 'la sous-opération dont on divise la part ; sans lui, le niveau de l’opération' },
      { forme: '--parts <json>', dit: 'les parts, en tableau JSON : chacune { "kind": "fixed", "amount": centimes signés comme l’opération } ou { "kind": "percent", "pct": n } ou { "kind": "variable" }, avec, s’il y a lieu, « categoryId », « tirelireId », « replenishment » (internal : « De l’argent déjà à vous » ; external : « De l’argent venu d’ailleurs (cadeau, remboursement) ») et « id », celui d’une part existante du niveau, qui garde ce qu’elle contient' },
      { forme: '--ponctuelle oui|non', dit: '« Dépense ponctuelle » ; sans elle, inchangé' },
      { forme: '--nouvelle-categorie <nom>', dit: 'une catégorie nouvelle, nommée' },
      { forme: '--automatisme <motif>', dit: 'au premier niveau : crée aussi un automatisme, au premier rang, qui classe dans la catégorie et la tirelire de la première part les opérations dont le libellé répond à ce motif (expression régulière)' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, divisionLevel, draftAmounts, categoryTirelire, saveDivision, editDivision, transferRepartitions, findCategoryByName, topRank, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operation', (await fichierEssai(dossier)).entree, '--parts', '[{"kind":"fixed","amount":-1000},{"kind":"variable"}]'] },
    lancer: geste(['--operation', '--niveau', '--parts', '--ponctuelle', '--nouvelle-categorie', '--automatisme'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const level = lu.options.get('--niveau');
      const niveau = divisionLevel(ledger, op.id, level);
      if (!niveau) throw new Arret(1, `La sous-opération ${level} n’est pas une part de cette opération. Rien n’a été écrit.`);
      const drafts = partsVentilation(ledger, lu, niveau.division);
      const m = draftAmounts(niveau.amount, drafts);
      const r = saveDivision(ledger, op.id, drafts, {
        oneOff: ouiNon(lu, '--ponctuelle') ?? !!op.oneOff,
        ...(level !== undefined ? { level } : {}),
        ...(lu.options.has('--nouvelle-categorie') ? { newCategory: lu.options.get('--nouvelle-categorie')! } : {}),
        ...(lu.options.has('--automatisme') ? { automationPattern: lu.options.get('--automatisme')! } : {}),
      });
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.ecriture, 'La ventilation ne change rien.');
      return {
        operationId: op.id,
        repartition: transferRepartitions(store.load()).get(op.id) ?? null,
        levelAmount: niveau.amount,
        inherited: niveau.inherited,
        amounts: m.amounts,
        variableRest: m.variableRest,
        unallocated: m.unallocated,
        proposedTirelires: drafts.flatMap((d, i) => {
          const t = d.tirelireId ? undefined : categoryTirelire(ledger, d.categoryId);
          return t ? [{ part: i + 1, categoryId: d.categoryId!, tirelireId: t }] : [];
        }),
      };
    }),
  },
  {
    nom: 'deverrouiller',
    portee: { dit: 'Rend une opération verrouillée aux automatismes' },
    rend: 'le geste « Déverrouiller » d’une opération (D22) : elle repart aux automatismes, sans rien perdre.',
    arguments: [FICHIER_ECRIT, OPERATION, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, unlock],
    ecrit: { essai: async (dossier) => ['--operation', (await fichierEssai(dossier)).entree] },
    lancer: geste(['--operation'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const next = unlock(op);
      if (next.state === op.state) throw new Arret(1, 'Cette opération n’est pas verrouillée. Rien n’a été écrit.');
      store.upsert('operations', next);
      return { operationId: op.id, before: op.state, after: next.state };
    }),
  },
  {
    nom: 'remettre-a-zero',
    portee: { dit: 'Retire d’une opération son rapprochement, son virement et sa ventilation' },
    rend: 'le geste « Tout remettre à zéro » d’une opération : plus de rapprochement, plus de virement, plus de ventilation ; appariée, l’autre côté ne la désigne plus (#488).',
    arguments: [FICHIER_ECRIT, OPERATION, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, resetOperation, unpairTransfer, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operation', (await fichierEssai(dossier)).entree] },
    lancer: geste(['--operation'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      ecrire(store, resetOperation(ledger, op.id), 'L’opération est déjà à zéro.');
      return { operationId: op.id };
    }),
  },
  {
    nom: 'supprimer',
    portee: { dit: 'Supprime une ou plusieurs opérations' },
    rend:
      'le geste « Supprimer » d’une ou plusieurs opérations, avec leurs sous-opérations, l’autre côté d’une paire libéré ; pour une saisie qui corrige un virement prévu, désignée par l’un ou l’autre de ses côtés, les deux sont supprimés, et l’opération prévue compte de nouveau. « operationIds » : les opérations supprimées. Une saisie, ou une opération importée, rapprochée d’une opération qui compte à sa place ne se supprime pas tant que le rapprochement tient : la commande refuse en nommant cette opération, sauf avec --defaire-reprise, qui défait d’abord ce rapprochement, comme l’écran le propose. Une opération importée revient au prochain import du même relevé. « undone » : les rapprochements défaits.',
    arguments: [FICHIER_ECRIT, OPERATIONS, { forme: '--defaire-reprise', dit: 'défaire d’abord le rapprochement qui retient une opération' }, VALIDER],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou une opération à supprimer est rapprochée d’une autre, qui compte à sa place, sans --defaire-reprise` },
    fait: [verifierFichier, LedgerStore, removalBlockers, removalScope, removeOperations, undoResumption, unpairTransfer, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operations', (await fichierEssai(dossier)).entree] },
    lancer: geste(
      ['--operations'],
      ({ store, ledger, lu }) => {
        const ids = listeIds(lu, '--operations') ?? (() => { throw new MalAppelee('Donnez les opérations à supprimer : --operations.'); })();
        for (const id of ids) operationVivante(ledger, id);
        const r = removeOperations(ledger, ids, lu.options.has('--defaire-reprise'));
        if (!r.ecriture) {
          const qui = r.blockers.map((o) => `« ${shownLabel(o)} » du ${o.date} (${o.id})`).join(', ');
          const importee = r.blockers.every((o) => ledger.operations.find((x) => x.id === o.resumedOperationId)?.origin === 'imported');
          throw new Arret(1, `Cette ${importee ? 'opération importée' : 'saisie'} est rapprochée de ${qui}, qui compte à sa place : elle ne se supprime pas tant que le rapprochement tient. Rien n’a été écrit ; pour défaire d’abord le rapprochement, puis supprimer, ajoutez --defaire-reprise.`);
        }
        ecrire(store, r.ecriture, 'Rien à supprimer.');
        return { operationIds: removalScope(ledger, ids), undone: r.blockers.map(operationRendue) };
      },
      ['--defaire-reprise'],
    ),
  },
  {
    nom: 'accepter-reprise',
    portee: { dit: 'Accepte le rapprochement proposé entre une opération et un flux prévu ou une saisie' },
    rend: 'le geste qui accepte un rapprochement proposé (D88) : l’opération est rapprochée de l’occurrence du flux nommé, ou de la saisie qui la corrige déjà, et compte à sa place. Les rapprochements proposés se lisent par la commande operation. « refusals » : ce que le cœur refuse.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATION, { forme: '--flux <id>', dit: 'le flux du rapprochement proposé' }, { forme: '--occurrence AAAA-MM-JJ', dit: 'la date de l’occurrence, si le flux en propose plusieurs' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, readAlerts, applyMatch, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--date', e.date, '--operation', e.importee, '--flux', e.flux]; } },
    lancer: geste(['--operation', '--flux', '--occurrence'], ({ store, ledger, lu, today }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const flowId = vivant(ledger, 'flux', requis(lu, '--flux', 'le flux du rapprochement proposé'), '--flux');
      const date = lu.options.has('--occurrence') ? lireDate(lu, '--occurrence', today) : undefined;
      const proposees = readAlerts(ledger, { today }, PROCESS_ALERT_CODES).filter((a): a is MatchProposalAlert => a.code === 'matchProposal' && a.operationId === op.id && a.flowId === flowId && (!date || a.expectedDate === date));
      if (!proposees.length) throw new Arret(1, 'Aucun rapprochement avec ce flux n’est proposé pour cette opération à cette date de lecture. Rien n’a été écrit.');
      if (proposees.length > 1) throw new MalAppelee(`Ce flux propose plusieurs occurrences (${proposees.map((p) => p.expectedDate).join(', ')}) : nommez-la, --occurrence.`);
      const p = applyMatch(ledger, proposees[0]!);
      refusEntier(p);
      ecrire(store, p, 'Le rapprochement ne change rien.');
      return { operationId: op.id, flowId, expectedDate: proposees[0]!.expectedDate, refusals: refusRendus(p) };
    }),
  },
  {
    nom: 'reprendre-occurrence',
    portee: { dit: 'Dit qu’une opération est une occurrence précise d’un flux prévu' },
    rend: 'le geste « Rapprocher » d’une occurrence d’un flux, que la demande nomme par le flux et la date (#445, D88) : l’opération en est rapprochée, compte à sa place, et se verrouille. Les flux et les occurrences dont elle peut être rapprochée se lisent par la commande operation ; rien ne se choisit d’office. Avec --une-fois, le geste « Rapprocher cette fois seulement » de l’alerte outsideWindow (#951) : l’opération est aussi marquée « ponctuelle », et le flux ne change pas.',
    arguments: [FICHIER_ECRIT, OPERATION, { forme: '--flux <id>', dit: 'le flux' }, { forme: '--occurrence AAAA-MM-JJ', dit: 'la date de l’occurrence' }, { forme: '--une-fois', dit: 'rapprocher cette fois seulement : l’opération est marquée « ponctuelle »' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, offeredFlows, resumeOccurrence, resumeOccurrenceOnce, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--operation', e.importee, '--flux', e.flux, '--occurrence', e.occurrence]; } },
    lancer: geste(['--operation', '--flux', '--occurrence'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const flowId = vivant(ledger, 'flux', requis(lu, '--flux', 'le flux dont une occurrence est rapprochée de l’opération'), '--flux');
      const date = lireDate(lu, '--occurrence', requis(lu, '--occurrence', 'la date de l’occurrence'));
      const p = (lu.options.has('--une-fois') ? resumeOccurrenceOnce : resumeOccurrence)(ledger, op.id, flowId, date);
      refusEntier(p);
      ecrire(store, p, 'Cette occurrence n’est pas offerte à cette opération.');
      return { operationId: op.id, flowId, date, refusals: refusRendus(p) };
    }, ['--une-fois']),
  },
  {
    nom: 'reprendre-saisie',
    portee: { dit: 'Dit qu’une opération importée est celle qui avait été saisie à la main' },
    rend: 'le geste qui rapproche une opération importée de la saisie que la demande nomme, à la place de laquelle elle compte (D88, principe 4.4). Les saisies dont elle peut être rapprochée se lisent par la commande operation.',
    arguments: [FICHIER_ECRIT, OPERATION, { forme: '--saisie <id>', dit: 'la saisie rapprochée' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, entryCandidates, resumeEntry, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--operation', e.carte, '--saisie', e.marche]; } },
    lancer: geste(['--operation', '--saisie'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const entree = operationVivante(ledger, requis(lu, '--saisie', 'la saisie rapprochée'));
      const p = resumeEntry(ledger, op.id, entree.id);
      refusEntier(p);
      ecrire(store, p, 'Cette saisie ne se rapproche pas de cette opération.');
      return { operationId: op.id, entryId: entree.id, refusals: refusRendus(p) };
    }),
  },
  {
    nom: 'defaire-reprise',
    portee: { dit: 'Défait le rapprochement d’une opération' },
    rend: 'le geste qui défait le rapprochement d’une opération (D88) : ce qu’elle rapprochait compte de nouveau, une opération importée d’une autre source comprise (#577).',
    arguments: [FICHIER_ECRIT, OPERATION, { forme: '--occurrence', dit: 'ne défaire que l’occurrence ou la saisie que l’opération réalise, comme « Défaire le rapprochement » d’« Attendus, non reçus » au Plan ; la même opération importée d’une autre source, si elle en rapproche une, reste rapprochée (#577)' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, undoResumption, undoOccurrence, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operation', (await fichierEssai(dossier)).reprise] },
    lancer: geste(['--operation'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      ecrire(store, lu.options.has('--occurrence') ? undoOccurrence(ledger, op.id) : undoResumption(ledger, op.id), 'Cette opération n’est rapprochée d’aucune autre.');
      return { operationId: op.id };
    }, ['--occurrence']),
  },
  {
    nom: 'trancher-double',
    portee: { dit: 'Choisit laquelle de plusieurs opérations garde un rapprochement fait deux fois' },
    rend: 'le geste qui choisit, dans un double rapprochement, l’opération qui garde le rapprochement (#481) ; les autres ne rapprochent plus. Deux opérations qui se rapprochent l’une l’autre (#578) : celle qui est gardée rapproche toujours l’autre, et compte. Les doubles rapprochements se lisent par la commande operation.',
    arguments: [FICHIER_ECRIT, { forme: '--garder <id>', dit: 'l’opération qui garde le rapprochement' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, doublesRapprochements, trancherDoubleRapprochement, writeEcriture],
    ecrit: { essai: async (dossier) => ['--garder', (await fichierEssai(dossier)).double] },
    lancer: geste(['--garder'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--garder', 'l’opération qui garde le rapprochement'));
      ecrire(store, trancherDoubleRapprochement(ledger, op.id), 'Cette opération n’est d’aucun double rapprochement.');
      return { keptOperationId: op.id };
    }),
  },
  {
    nom: 'accepter-paire',
    portee: { dit: 'Dit que deux opérations proposées comme une paire sont la même' },
    rend: 'le geste « Même opération » d’une paire proposée (#578) : l’une rapproche l’autre et compte à sa place, comme la case cochée à l’import (« headOperationId »). Verrouillées et classées autrement, la demande dit laquelle garde son classement (--garder) : rien ne se choisit d’office. Plusieurs paires s’acceptent d’un geste, comme la liste « Peut-être les mêmes opérations » de l’écran, quand chacune est évidente (« obvious ») : --operation et --autre portent alors chacun autant d’identifiants, dans le même ordre, séparés par des virgules, et « pairs » rend les rapprochements. Les paires proposées se lisent par les commandes operation et alertes.',
    arguments: [FICHIER_ECRIT, { forme: '--operation <id,id>', dit: 'l’opération, ou la première de chaque paire' }, { forme: '--autre <id,id>', dit: 'l’autre opération, ou l’autre de chaque paire, dans le même ordre' }, { forme: '--garder <id>', dit: 'l’opération qui garde son classement, quand « choice » le demande' }, VALIDER],
    sorties: { ...SORTIES_ECRITURE, 2: 'la commande est mal appelée, ou il faut dire quel classement garder' },
    fait: [verifierFichier, LedgerStore, acceptSamePair, acceptSamePairs, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssaiPaire(dossier); return ['--operation', e.premiere, '--autre', e.seconde]; } },
    lancer: geste(['--operation', '--autre', '--garder'], ({ store, ledger, lu }) => {
      const [premieres, secondes] = [listeIds(lu, '--operation') ?? [], listeIds(lu, '--autre') ?? []];
      if (premieres.length > 1 || secondes.length > 1) {
        if (premieres.length !== secondes.length) throw new MalAppelee('--operation et --autre portent autant d’identifiants l’un que l’autre.');
        if (lu.options.has('--garder')) throw new MalAppelee('--garder ne vaut que pour une seule paire.');
        const paires = premieres.map((x, i): [Id, Id] => [operationVivante(ledger, x).id, operationVivante(ledger, secondes[i]!).id]);
        const r = acceptSamePairs(ledger, paires);
        if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
        ecrire(store, r.patch, PAIRE_NON_PROPOSEE);
        return { pairs: paires.map(([x, y]) => (r.headIds.includes(x) ? { headOperationId: x, resumedOperationId: y } : { headOperationId: y, resumedOperationId: x })) };
      }
      const [a, b] = paireNommee(ledger, lu);
      const r = acceptSamePair(ledger, a, b, lu.options.has('--garder') ? operationVivante(ledger, requis(lu, '--garder', 'l’opération qui garde son classement')).id : undefined);
      if (!r.ok) {
        if (r.choice) throw new MalAppelee(`${r.message} --garder ${a}, ou --garder ${b}. Rien n’a été écrit.`);
        throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      }
      ecrire(store, r.patch, PAIRE_NON_PROPOSEE);
      return { headOperationId: r.headId, resumedOperationId: r.headId === a ? b : a };
    }),
  },
  {
    nom: 'refuser-paire',
    portee: { dit: 'Dit que deux opérations proposées comme une paire sont différentes' },
    rend: 'le geste « Deux opérations différentes » d’une paire proposée (#578) : elle ne se propose plus, ni ici ni sur une autre instance. Les paires proposées se lisent par la commande operation.',
    arguments: [FICHIER_ECRIT, OPERATION, AUTRE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, refuseSamePair, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssaiPaire(dossier); return ['--operation', e.premiere, '--autre', e.seconde]; } },
    lancer: geste(['--operation', '--autre'], ({ store, ledger, lu }) => {
      const [a, b] = paireNommee(ledger, lu);
      ecrire(store, refuseSamePair(ledger, a, b), PAIRE_NON_PROPOSEE);
      return { distinctOperationIds: [a, b] };
    }),
  },
  {
    nom: 'retirer-paire-distincte',
    portee: { dit: 'Ne dit plus différentes deux opérations qui l’étaient' },
    rend: 'le geste « Ne plus les dire différentes » (#578) : la paire d’opérations dites différentes est retirée, et se propose de nouveau si elle se reconnaît encore. Les opérations dites différentes d’une autre se lisent par la commande operation (« distinctPairs »).',
    arguments: [FICHIER_ECRIT, OPERATION, AUTRE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, withdrawDistinctPair, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssaiPaire(dossier, true); return ['--operation', e.premiere, '--autre', e.seconde]; } },
    lancer: geste(['--operation', '--autre'], ({ store, ledger, lu }) => {
      const [a, b] = paireNommee(ledger, lu);
      ecrire(store, withdrawDistinctPair(ledger, a, b), 'Ces deux opérations ne sont pas dites différentes.');
      return { withdrawnOperationIds: [a, b] };
    }),
  },
  {
    nom: 'reprendre-groupe',
    portee: { dit: 'Rapproche plusieurs opérations des occurrences d’un même flux prévu' },
    rend:
      'le geste « Appliquer » des actions groupées avec un flux choisi (#445) : pour chaque opération désignée, ou que la recherche retient, l’occurrence du flux nommé que le cœur lui donne, rien d’autre. « outcomes » : ce dont chacune est rapprochée, ou pourquoi rien ; « refusals » : chaque rapprochement que le cœur refuse, avec son message ; le reste s’écrit.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATIONS, ...RECHERCHE, { forme: '--flux <id>', dit: 'le flux dont rapprocher les occurrences' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, bulkOfferedFlows, bulkOccurrencePlan, applyBulkOccurrence, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--operations', e.importee, '--flux', e.flux]; } },
    lancer: geste(
      ['--operations', ...OPTIONS_RECHERCHE, '--flux'],
      ({ store, ledger, lu, today }) => {
        vivants(ledger, lu, { '--compte': 'compte' });
        const c = cibles(ledger, lu, today);
        const flowId = vivant(ledger, 'flux', requis(lu, '--flux', 'le flux dont rapprocher les occurrences'), '--flux');
        const offerts = bulkOfferedFlows(ledger, c.ids);
        if (!offerts.flows.some((f) => f.id === flowId))
          throw new Arret(1, `Ce flux n’est pas offert à ces opérations${offerts.refusal ? ` : ${bulkOccurrenceRefusalMessage(offerts.refusal) || offerts.refusal}` : '.'} Rien n’a été écrit.`);
        const plan = bulkOccurrencePlan(ledger, c.ids, flowId);
        const p = applyBulkOccurrence(ledger, c.ids, flowId, plan);
        refusEntier(p);
        ecrire(store, p, 'Aucune opération n’est rapprochée d’une occurrence de ce flux.');
        return { flowId, targets: c.ids, outcomes: plan.map(({ occurrence, ...o }) => ({ ...o, ...(occurrence ? { occurrence: { ...occurrence, entry: occurrence.entry ? operationRendue(occurrence.entry) : undefined } } : {}) })), refusals: refusRendus(p) };
      },
      DRAPEAUX_RECHERCHE,
    ),
  },
  {
    nom: 'apparier',
    portee: { dit: 'Apparie les deux côtés d’un virement interne' },
    rend: 'le geste « Apparier » d’une paire de virement interne proposée (#488) : les deux côtés se lient et se verrouillent. Les paires proposées se lisent par la commande operation.' + REPONSE_DITE,
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--debit <id>', dit: 'le côté qui sort' }, { forme: '--credit <id>', dit: 'le côté qui entre' }, ...REPONSE_UNE, VALIDER],
    sorties: SORTIES_REPONSE,
    fait: [verifierFichier, LedgerStore, acceptInternalTransfer, transferGestureSplit, acceptTransferGesture, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--debit', e.debit, '--credit', e.credit]; } },
    lancer: geste(['--debit', '--credit', '--parts', '--ecarter'], ({ store, ledger, lu, today }) => {
      const debitId = operationVivante(ledger, requis(lu, '--debit', 'le côté qui sort')).id;
      const creditId = operationVivante(ledger, requis(lu, '--credit', 'le côté qui entre')).id;
      const p = acceptInternalTransfer(ledger, { debitId, creditId });
      const { patch, rendu } = virementEtReponse(ledger, p, debitId, lu, today);
      ecrire(store, patch, 'Cette paire de virement interne n’est pas proposée.');
      return { debitId, creditId, ...rendu };
    }, DRAPEAUX_REPONSE),
  },
  {
    nom: 'designer-virement',
    portee: { dit: 'Désigne une opération comme un virement vers un compte' },
    rend: 'le geste qui désigne une opération comme virement vers un compte (#488) : elle se verrouille, et s’apparie à l’autre côté s’il est le seul candidat.' + REPONSE_DITE,
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATION, { forme: '--compte <id>', dit: 'le compte vers lequel elle vire' }, ...REPONSE_UNE, VALIDER],
    sorties: SORTIES_REPONSE,
    fait: [verifierFichier, LedgerStore, designateTransfer, transferGestureSplit, acceptTransferGesture, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--operation', e.entree, '--compte', e.autreCompte]; } },
    lancer: geste(['--operation', '--compte', '--parts', '--ecarter'], ({ store, ledger, lu, today }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const accountId = vivant(ledger, 'compte', requis(lu, '--compte', 'le compte vers lequel elle vire'), '--compte');
      const p = designateTransfer(ledger, op.id, accountId);
      const { patch, rendu } = virementEtReponse(ledger, p, op.id, lu, today);
      ecrire(store, patch, 'Une opération ne vire pas vers son propre compte.');
      return { operationId: op.id, accountId, paired: p.operations.find((o) => o.id === op.id)?.transferOperationId ?? null, ...rendu };
    }, DRAPEAUX_REPONSE),
  },
  {
    nom: 'confirmer-virement',
    portee: { dit: 'Confirme qu’une opération est un virement avec un compte du foyer' },
    rend: 'le geste « Virement depuis … » ou « Virement vers … » (#533) : l’utilisateur lève le doute d’une opération proposée comme virement avec un compte du foyer ; elle est désignée virement avec ce compte, se verrouille, et s’apparie à l’autre côté s’il est le seul candidat.' + REPONSE_DITE,
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATION, { forme: '--compte <id>', dit: 'un compte que la proposition offre' }, ...REPONSE_UNE, VALIDER],
    sorties: SORTIES_REPONSE,
    fait: [verifierFichier, LedgerStore, confirmTransferAccount, transferGestureSplit, acceptTransferGesture, writeEcriture],
    ecrit: { essai: async (dossier) => { const d = await fichierEssaiDoute(dossier); return ['--operation', d.operation, '--compte', d.compte]; } },
    lancer: geste(['--operation', '--compte', '--parts', '--ecarter'], ({ store, ledger, lu, today }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const accountId = vivant(ledger, 'compte', requis(lu, '--compte', 'un compte que la proposition offre'), '--compte');
      const p = confirmTransferAccount(ledger, op.id, accountId);
      const { patch, rendu } = virementEtReponse(ledger, p, op.id, lu, today);
      ecrire(store, patch, 'Ce compte n’est pas proposé pour cette opération.');
      return { operationId: op.id, accountId, paired: p.operations.find((o) => o.id === op.id)?.transferOperationId ?? null, ...rendu };
    }, DRAPEAUX_REPONSE),
  },
  {
    nom: 'repartir-virement',
    portee: { dit: 'Répartit un virement entre les tirelires de son compte d’accueil' },
    rend:
      'le geste « Valider la répartition » d’un virement importé dont le montant n’est pas celui de l’ordre (#817) : la répartition que la lecture operation propose (« transferSplit »), telle quelle ou avec les parts données, s’écrit sur l’opération, qui se verrouille (D22) ; l’occurrence qu’elle couvre est rapprochée, les autres sont dites « N’aura pas lieu », sauf celles qu’on écarte ; rapprochée à un montant hors de la tolérance de l’ordre, l’opération est marquée ponctuelle. L’ordre enregistré ne change pas. Un retour du compte vers le compte principal se répartit de même (#823, « takenBack ») : chaque part dit ce que la tirelire cède, ce qui y était à ramener (« toReturn ») et ce qu’elle tient sur le compte (« held »). Une part négative ou illisible, des parts qui dépassent le virement, ou, sur un retour, une part plus grande que ce que la tirelire tient sur le compte, se refusent, et rien n’est écrit. « split » : la proposition ; « parts » : ce qui s’écrit ; « unallocated » : ce qui reste non affecté, dont « forCharges » pour les charges du compte ; « declined » : les occurrences écartées.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      OPERATION,
      { forme: '--parts <json>', dit: 'les parts corrigées, en tableau JSON : chacune avec « tirelireId » et « amount », en centimes, en positif ; une tirelire absente n’a rien ; sans elle, les parts proposées' },
      { forme: '--ecarter <cles>', dit: 'les occurrences à ne pas toucher, par leur « key », séparées par des virgules' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, transferSplits, checkTransferSplit, acceptTransferSplit, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operation', await fichierEssaiRepartition(dossier)] },
    lancer: geste(['--operation', '--parts', '--ecarter'], ({ store, ledger, lu, today }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const parts = partsVirement(ledger, lu);
      const declined = lu.options.get('--ecarter')?.split(',').map((k) => k.trim()).filter(Boolean) ?? [];
      const r = acceptTransferSplit(ledger, op.id, today, { ...(parts ? { parts } : {}), declined });
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      const ecrites = parts ?? r.split.parts.map((p) => ({ tirelireId: p.tirelireId, amount: p.amount }));
      const { unallocated, forCharges } = checkTransferSplit(r.split, ecrites) as { unallocated: number; forCharges: number };
      ecrire(store, r.patch, 'La répartition ne change rien.');
      return { operationId: op.id, split: r.split, parts: ecrites, unallocated, forCharges, declined };
    }),
  },
  {
    nom: 'repartir-virements',
    portee: { dit: 'Répartit en une fois plusieurs virements ou retours, tels que proposés' },
    rend:
      'le geste « Valider » de la carte « Virements à répartir » (#823) : les répartitions que la lecture operation propose (« transferSplit »), pour les opérations désignées, ou pour celles que la recherche retient et qui en ont une, s’écrivent en une fois, telles quelles, de la plus ancienne à la plus récente, retours compris. Le résultat est celui de repartir-virement sur chacune. Retirer une opération, c’est ne pas la désigner : elle reste proposée, et les parts des autres ne changent pas. Pour en corriger une, repartir-virement. Si l’une est refusée, rien n’est écrit, et le message la nomme. « splits » : ce qui s’écrit ; « count » : leur nombre.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATIONS, ...RECHERCHE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, transferSplits, acceptTransferSplits, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operations', await fichierEssaiRepartition(dossier)] },
    lancer: geste(
      ['--operations', ...OPTIONS_RECHERCHE],
      ({ store, ledger, lu, today }) => {
        vivants(ledger, lu, { '--compte': 'compte' });
        const c = cibles(ledger, lu, today);
        const ids = c.designees ? c.ids : transferSplits(ledger, today).flatMap((s) => (c.ids.includes(s.operationId) ? [s.operationId] : []));
        const r = acceptTransferSplits(ledger, ids, today);
        if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
        ecrire(store, r.patch, 'Les répartitions ne changent rien.');
        return { count: r.splits.length, splits: r.splits };
      },
      DRAPEAUX_RECHERCHE,
    ),
  },
  {
    nom: 'laisser-non-affecte',
    portee: { dit: 'Refuse la répartition proposée d’un virement, qui garde les parts qu’il a' },
    rend: 'le geste « Laisser non affecté » d’un virement, ou d’un retour, dont la répartition se propose (#817, #823) : l’opération garde les parts qu’elle a, s’il y en a, se verrouille (D22), et ne se propose plus ; ce virement n’en a plus d’autre, et aucun automatisme n’y touche, sur aucune de ses deux lignes (#857). Aucune occurrence n’est touchée.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATION, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, leaveTransferUnallocated, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operation', await fichierEssaiRepartition(dossier)] },
    lancer: geste(['--operation'], ({ store, ledger, lu, today }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const r = leaveTransferUnallocated(ledger, op.id, today);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.patch, 'L’opération est déjà verrouillée.');
      return { operationId: op.id };
    }),
  },
  {
    nom: 'garder-repartition',
    portee: { dit: 'Garde l’une des deux répartitions d’un virement, quand ses deux lignes en ont une différente' },
    rend:
      'le geste « Garder celle-ci » (#857) : la répartition de la ligne désignée devient celle du virement, l’autre ligne perd la sienne, en gardant ses catégories, et les deux se verrouillent (D22). La lecture operation dit le doute (« transferRepartitionDoubt ») ; sans doute, ou si une ventilation vient d’une version plus récente, la commande refuse et rien n’est écrit. « repartition » : celle du virement après le geste.',
    arguments: [FICHIER_ECRIT, OPERATION, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, transferRepartitionDoubts, keepTransferRepartition, transferRepartitions, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operation', await fichierEssaiDeuxRepartitions(dossier)] },
    lancer: geste(['--operation'], ({ store, ledger, lu }) => {
      const op = operationVivante(ledger, requis(lu, '--operation', 'l’opération'));
      const r = keepTransferRepartition(ledger, op.id);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.patch, 'La répartition ne change rien.');
      return { operationId: op.id, repartition: transferRepartitions(store.load()).get(op.id) ?? null };
    }),
  },
  {
    nom: 'confirmer-virements',
    portee: { dit: 'Confirme en une fois les virements proposés avec un même compte' },
    rend:
      'le geste « Appliquer » des actions groupées avec un compte choisi dans « Confirmer les virements avec un compte » (#637) : les opérations désignées, ou que la recherche retient, qui se voient proposer ce compte sont désignées virement avec lui, de la plus ancienne à la plus récente, se verrouillent, et s’apparient à l’autre côté s’il est le seul candidat. Retirer une opération, c’est ne pas la désigner. « lines » : l’aperçu de l’écran, chaque opération concernée, son libellé, sa date, son compte, son montant, le sens, l’opération avec laquelle elle s’apparie et les autres comptes proposés ; « notConcerned » : chaque cible que le compte ne concerne pas, qui ne change pas. Ici, --compte est le compte avec lequel confirmer ; le critère « Compte » de la recherche se donne par --sur-compte. Quand la répartition de l’une au moins se propose (#817, #823), l’écran la montre avant d’écrire (#877), chacune lue une fois les précédentes validées (« split », sur sa ligne) : la demande dit alors --repartir, toutes comme montré, ou --laisser-non-affecte, toutes non affectées ; sans l’un ni l’autre, la commande s’arrête avec le code 2 et n’écrit rien. Rien ne s’y corrige : confirmer-virement le fait pour une seule. Si l’une est refusée, rien n’est écrit, et le message la nomme.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      OPERATIONS,
      ...RECHERCHE.filter((a) => !a.forme.startsWith('--compte ')),
      { forme: '--sur-compte <id>', dit: 'le critère « Compte » de la recherche : le compte des opérations' },
      { forme: '--compte <id>', dit: 'un compte que la proposition offre à l’une des cibles au moins, avec lequel confirmer' },
      REPARTIR,
      LAISSER,
      VALIDER,
    ],
    sorties: SORTIES_REPONSE,
    fait: [verifierFichier, LedgerStore, bulkTransferAccounts, bulkTransferPlan, designateTransfersWithSplits, unlockedTransferSplit, writeEcriture],
    ecrit: { essai: async (dossier) => { const d = await fichierEssaiDoute(dossier); return ['--operations', d.operation, '--compte', d.compte]; } },
    lancer: geste(
      ['--operations', ...OPTIONS_RECHERCHE, '--sur-compte'],
      ({ store, ledger, lu, today }) => {
        const accountId = vivant(ledger, 'compte', requis(lu, '--compte', 'un compte que la proposition offre'), '--compte');
        vivants(ledger, lu, { '--sur-compte': 'compte' });
        // La recherche lit son critère « Compte » sous --sur-compte : --compte dit ici avec quel compte confirmer.
        const options = new Map(lu.options);
        options.delete('--compte');
        const surCompte = options.get('--sur-compte');
        options.delete('--sur-compte');
        if (surCompte !== undefined) options.set('--compte', surCompte);
        const c = cibles(ledger, { ...lu, options }, today);
        if (!bulkTransferAccounts(ledger, c.ids).some((a) => a.accountId === accountId))
          throw new Arret(1, 'Ce compte n’est proposé à aucune de ces opérations. Rien n’a été écrit.');
        const reponse = reponseRepartition(lu);
        const plan = bulkTransferPlan(ledger, c.ids, accountId, new Set(), today);
        const { distributed } = plan;
        if (reponse === 'repartir' && !distributed) throw new Arret(1, 'Aucune répartition ne se propose pour ces virements : relancez sans --repartir. Rien n’a été écrit.');
        if (reponse === undefined && distributed) throw new MalAppelee(`La répartition de ${plan.lines.filter((l) => l.split).length} de ces virements se propose. ${REPONSE_ATTENDUE}`);
        if (reponse === 'repartir' && !distributed!.ok) throw new Arret(1, `${distributed!.message} Rien n’a été écrit.`);
        ecrire(store, reponse === 'repartir' && distributed?.ok ? distributed.patch : plan.patch, 'Aucun virement à confirmer.');
        return { accountId, targets: c.ids, count: plan.lines.length, lines: plan.lines, notConcerned: plan.notConcerned };
      },
      [...DRAPEAUX_RECHERCHE, ...DRAPEAUX_REPONSE],
    ),
  },
  {
    nom: 'action-groupee',
    portee: { dit: 'Donne à plusieurs opérations une catégorie, une tirelire ou un état' },
    rend:
      'le geste « Appliquer » des actions groupées (D26, D36) aux opérations désignées, ou à tout ce que la recherche retient : catégorie, tirelire, ponctuelle ou non, l’état, et, avec --nommer, leur libellé (#1052), le même pour toutes : le texte sans les espaces qui l’entourent, le libellé de la banque retirant celui de l’utilisateur ; l’état est alors celui de l’action, « Verrouiller » sans --etat, tandis que libeller renomme sans y toucher. « preview » : l’aperçu de l’écran, chaque opération qui change, son libellé, son état avant et après, et, sur une ligne d’un virement dont les deux relevés sont importés, la répartition du virement après l’action (« repartition »), une seule pour ses deux lignes (#857), et, si son libellé change, « relabel » : celui de la banque (« bankLabel »), et le libellé montré avant et après (« before », « after ») ; « count » : le nombre d’opérations visées. Avec --nommer, refusé sans rien écrire : une saisie parmi elles, un texte vide ou de plusieurs lignes, et, sans rien d’autre à classer, une action qui ne changerait ni un libellé ni un état.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, OPERATIONS, ...RECHERCHE, ...ACTIONS, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, listedOperations, bulkPreview, bulkActionOn, applyBulkAction, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operations', (await fichierEssai(dossier)).entree, '--etat', 'unlock'] },
    lancer: geste(
      ['--operations', ...OPTIONS_RECHERCHE, ...OPTIONS_ACTIONS],
      ({ store, ledger, lu, today }) => {
        vivants(ledger, lu, { '--compte': 'compte' });
        const c = cibles(ledger, lu, today);
        const r = bulkActionOn(ledger, c.ids, actionDemandee(ledger, lu));
        if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
        const { action, patch } = r;
        // L'écriture d'abord : l'aperçu refait le même calcul, avec d'autres identifiants neufs, qui ne s'écrivent pas.
        ecrire(store, patch, 'Aucune opération n’est visée.');
        const preview = bulkPreview(ledger, c.ids, action);
        return { targets: c.ids, count: c.ids.length, action, preview };
      },
      DRAPEAUX_RECHERCHE,
    ),
  },
  {
    nom: 'automatisme',
    portee: { dit: 'Crée un automatisme, qui classe les opérations qu’une recherche reconnaît' },
    rend:
      'le geste « Enregistrer comme automatisme » (D23, D39) : la recherche et les actions deviennent un automatisme, au premier rang, avec son nom s’il est donné, qui s’applique aussitôt, et aux opérations qui viendront. Avec --nommer, il donne aussi ce libellé aux opérations importées non verrouillées qu’il retient (#1052) : un libellé donné à la main reste, et un automatisme de plus petit rang l’emporte. « automation » : l’automatisme ; « touched » : le nombre d’opérations qu’il change, classées ou seulement renommées, celui que l’écran affiche ; « preview » : chaque opération qui change, son état avant et après, et, si son libellé change, « relabel » : celui de la banque (« bankLabel »), et le libellé montré avant et après. Un libellé vide ou de plusieurs lignes : refusé. Sans critère de recherche : refusé avec le message de l’écran. Il ne porte jamais de rapprochement (D24).',
    arguments: [FICHIER_ECRIT, ...CRITERES, ...ACTIONS, { forme: '--nom <nom>', dit: 'le nom de l’automatisme' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, searchSelection, automationFromSearch, coeur.readAutomationContent, coeur.readUserLabel, previewAutomations, applyAutomations, coeur.relabelOf, topRank, writeEcriture],
    ecrit: { essai: async (dossier) => (await fichierEssai(dossier), ['--libelle', 'Essai']) },
    lancer: geste(
      [...OPTIONS_CRITERES, ...OPTIONS_ACTIONS, '--nom'],
      ({ store, ledger, lu }) => {
        vivants(ledger, lu, { '--compte': 'compte' });
        const r = automationFromSearch(ledger, searchSelection(champsRecherche(lu)), actionDemandee(ledger, lu), lu.options.get('--nom'));
        if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
        ecrire(store, r.ecriture, 'L’automatisme ne change rien.');
        return {
          automation: r.automation,
          touched: r.touched,
          preview: r.changes.map((d) => ({ operationId: d.operation.id, label: shownLabel(d.operation), before: d.before.state, after: d.leftAsIs ? d.before.state : d.after.state, ...coeur.relabelOf(d.operation, d.label?.after) })),
        };
      },
      ['--regex'],
    ),
  },
  {
    nom: 'faire-flux',
    portee: { dit: 'Fait d’une ou plusieurs opérations un flux prévu, ou l’ordre permanent d’un compte' },
    rend:
      'le geste « Enregistrer » du panneau « En faire un flux prévu » (#456, #457), ou « En faire votre ordre permanent » pour un virement vers un compte où le budget en demande un (#434, #435) : le flux que proposent les opérations désignées, avec les corrections données, et les rapprochements des occurrences passées données, par défaut les opérations désignées seules. Quand les opérations désignées sont exactement celles d’une série arrêtée que series-reperees rend, dans « stopped », c’est le geste « Garder » du Bilan (#532) : le flux porte pour date de fin la fin présumée de la série, quelles que soient les corrections, et « presumedEnd » la rend ; avec --serie-continue, « La série continue », le flux n’a pas de date de fin, et « presumedEnd » rend encore la fin refusée. Pour toute autre sélection, le flux n’a pas de date de fin, « presumedEnd » est absent, et --serie-continue est refusé. « flow » : le flux tel qu’il s’enregistre ; « occurrences » : ses occurrences passées, de la plus récente à la plus ancienne ; « uncheckedMonth », sur une opération désignée : le mois de son occurrence, que le flux ne porte pas (--mois), donc aucune occurrence à rapprocher — la garder parmi les rapprochements est refusé, en la nommant ; « checkedIds » : celles qui seront rapprochées ; « start » : le jour où il commence ; « uncheckedBefore » : les occurrences décochées qui le précèdent ; « keepOwnAllocation » : les opérations rapprochées qui gardent leur propre ventilation ; « order » : vrai pour l’ordre permanent d’un virement ; « allocation » : la ventilation du flux, chaque part avec son montant, en positif, et « unallocated », le non affecté sur le compte d’accueil (#394). Pour un ordre permanent, avec ou sans budget, « alsoRecognized » : les autres débits importés du compte principal que son motif reconnaît (#874), du plus récent au plus ancien — hors les opérations désignées, les occurrences passées et les virements déjà faits vers le compte de l’ordre —, chacun avec « becomesTransfer » (l’ordre enregistré, un prochain import en ferait un virement vers ce compte), « kept » quand il n’en deviendrait pas un (otherTransfer, resumes, locked, otherOrder), « otherAccountId » quand l’import en ferait un virement vers un autre compte, dont l’ordre l’emporte, et « says », la phrase de l’écran ; vide quand il n’y en a aucun. « patternMissesDesignated » : le motif ne reconnaît plus une des opérations désignées. --motif vaut pour tout ordre ; vide ou expression régulière invalide, il est refusé. Une correction que le panneau refuse, un rythme inconnu, des opérations qui ne donnent aucun flux : le message de l’écran.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      OPERATIONS,
      { forme: '--nom <nom>', dit: 'le nom du flux' },
      { forme: '--montant <centimes>', dit: 'le montant, en positif ; pour l’ordre d’un virement, celui de l’ordre' },
      { forme: '--variable oui|non', dit: 'montant variable' },
      { forme: '--tolerance <pourcentage>|aucune', dit: 'la tolérance du montant, en pourcentage' },
      { forme: '--motif <motif>', dit: 'le motif de libellé, une expression régulière ; il vaut pour tout ordre permanent, celui d’un virement compris' },
      { forme: '--fenetre <jours>', dit: 'la fenêtre de dates, en jours' },
      { forme: '--rythme <n>:day|week|month|year|aucun', dit: 'le rythme : tous les n jours, semaines, mois ou ans' },
      ARG_MOIS,
      { forme: '--parts <json>', dit: 'les parts de la ventilation, en positif : un tableau JSON, chacune avec « kind » (fixed et « amount » en centimes, percent et « pct », ou variable), « tirelireId » ou « categoryId »' },
      { forme: '--reprendre <id,id>', dit: 'les occurrences passées à rapprocher ; sans lui, les opérations désignées seules' },
      { forme: '--serie-continue', dit: '« La série continue » : pour une série arrêtée, garder le flux sans date de fin' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [orderAllocation, verifierFichier, LedgerStore, readAlerts, flowFromOperations, flowForTargets, flowTargetsRefusalMessage, flowPanelDefaults, readFlowPanel, checkOrderCorrection, orderPartName, typedOrderAllocation, withOrderAllocation, signedAllocation, readOrderAllocation, flowPanelOccurrences, historyOccurrences, orderPatternReading, alsoRecognizedSays, recordFlowPanel, recordFlowFromOperations, rhythmKnown, monthlyRhythm, checkedMonths, readDetectedSeries, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--date', e.date, '--operations', e.importee, '--rythme', '1:month']; } },
    lancer: geste(['--operations', '--nom', '--montant', '--variable', '--tolerance', '--motif', '--fenetre', '--rythme', '--mois', '--parts', '--reprendre'], ({ store, ledger, lu, today }) => {
      const ids = listeIds(lu, '--operations') ?? (() => { throw new MalAppelee('Désignez les opérations dont faire le flux : --operations.'); })();
      for (const id of ids) operationVivante(ledger, id);
      const names = nomsDuFichier(ledger);
      const base = flowFromOperations(ledger, ids, today, FLOW_PREVIEW_ID);
      if (!base) {
        const r = flowForTargets(ledger, ids, today, FLOW_PREVIEW_ID).refusal;
        throw new Arret(1, `Ces opérations ne donnent aucun flux prévu${r ? ` : ${flowTargetsRefusalMessage(r)}` : '.'} Rien n’a été écrit.`);
      }
      // La fin présumée d'une série arrêtée, désignée telle que le Bilan la propose : mêmes opérations, ni plus ni moins (#596).
      const designees = new Set(ids);
      const presumedEnd = readDetectedSeries(ledger, today).stopped.find((s) => s.operations.length === designees.size && s.operations.every((o) => designees.has(o.id)))?.flow.activeTo;
      const serieContinue = lu.options.has('--serie-continue');
      if (serieContinue && !presumedEnd) throw new Arret(1, '« La série continue » ne se dit que d’une série arrêtée, désignée par toutes ses opérations et elles seules. Rien n’a été écrit.');
      const alerts = readAlerts(ledger, { today }, PROCESS_ALERT_CODES);
      const ordre = ids.length === 1 && alerts.some((a) => a.code === 'transferToOrder' && a.operationId === ids[0]);
      const fields = flowPanelDefaults(base.flow);
      if (lu.options.has('--nom')) fields.name = lu.options.get('--nom')!;
      const montant = centimes(lu, '--montant');
      if (montant !== undefined) fields.amount = montant;
      const variable = ouiNon(lu, '--variable');
      if (variable !== undefined) fields.variable = variable;
      const tol = lu.options.get('--tolerance');
      if (tol !== undefined) fields.tolerance = tol === 'aucune' ? 'none' : /^\d+([.,]\d+)?$/.test(tol) && Number(tol.replace(',', '.')) > 0 ? { pct: Number(tol.replace(',', '.')) } : {};
      if (lu.options.has('--motif')) fields.labelPattern = lu.options.get('--motif')!;
      const fen = lu.options.get('--fenetre');
      if (fen !== undefined) {
        if (/^\d+$/.test(fen)) fields.windowDays = Number(fen);
        else delete fields.windowDays;
      }
      const rythme = lu.options.get('--rythme');
      if (rythme !== undefined) {
        const m = /^(\d+):(day|week|month|year)$/.exec(rythme);
        if (rythme === 'aucun') fields.rhythm = null;
        else if (m) fields.rhythm = { interval: Number(m[1]), unit: m[2] as PeriodUnit };
        else throw new MalAppelee(`--rythme attend n:day, n:week, n:month, n:year ou aucun : « ${rythme} » n’en est pas un.`);
      }
      if (ordre && !base.gap && lu.options.has('--mois')) refuser('« En faire votre ordre permanent » ne choisit pas les mois : enregistrez l’ordre, puis donnez-les par panneau-flux.');
      const mois = moisDemandes(lu, fields.rhythm);
      if (mois) fields.months = mois;
      const parts = partsOrdre(ledger, lu, '--parts', orderAllocation(base.flow, ledger.categories));
      let correction: { amount: number; allocation: AllocationLine[] } | undefined;
      if (parts) fields.parts = parts;
      if (ordre && !base.gap && (parts || montant !== undefined)) {
        const lue = readOrderAllocation(base.flow.amount, orderAllocation(base.flow, ledger.categories), names);
        const c = checkOrderCorrection(montant ?? Math.abs(base.flow.amount), parts ?? lue.lines.map((l) => ({ kind: l.share.kind, ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}), ...(l.categoryId ? { categoryId: l.categoryId } : {}), ...(l.share.kind === 'fixed' ? { amount: l.share.amount } : l.share.kind === 'percent' ? { pct: l.share.pct } : {}) })), names);
        if (!c.ok) throw new Arret(1, `${c.message} Rien n’a été écrit.`);
        correction = { amount: c.amount, allocation: c.allocation };
      }
      const lecture = readFlowPanel(ledger, ids, today, names, { fields, order: ordre, ...(correction ? { correction } : {}) });
      if (!lecture.ok) throw new Arret(1, `${lecture.message || 'Ces opérations ne donnent aucun flux prévu.'} Rien n’a été écrit.`);
      const flux = presumedEnd && !serieContinue ? { ...lecture.flow, activeTo: presumedEnd } : lecture.flow;
      const demandees = listeIds(lu, '--reprendre') ?? ids;
      const occ = flowPanelOccurrences(ledger, flux, ids, demandees);
      const horsListe = demandees.filter((id) => !occ.occurrences.some((o) => o.operation.id === id));
      if (lu.options.has('--reprendre') && horsListe.length) throw new Arret(1, `${horsListe.join(', ')} : pas une occurrence passée de ce flux. Rien n’a été écrit.`);
      const lus = orderPatternReading(ledger, flux, ids, occ.checked.map((o) => o.operation.id));
      const compteDeLOrdre = ledger.accounts.find((a) => a.id === flux.counterpartAccountId)?.name ?? '';
      const r = recordFlowPanel(ledger, flux, occ.checked.map((o) => o.operation.id));
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.ecriture, 'Le flux ne s’enregistre pas.');
      const lue = readOrderAllocation(r.flow.amount, orderAllocation(r.flow, ledger.categories), names, base.charges?.amount);
      return {
        order: ordre && !base.gap,
        flow: r.flow,
        ...(presumedEnd ? { presumedEnd } : {}),
        occurrences: occ.occurrences.map((o) => ({ ...operationRendue(o.operation), ...(o.expectedDate ? { expectedDate: o.expectedDate, days: o.days } : {}), gap: o.gap, designated: o.designated, ...(o.uncheckedMonth !== undefined ? { uncheckedMonth: o.uncheckedMonth } : {}) })),
        checkedIds: occ.checked.map((o) => o.operation.id),
        start: r.flow.periodicity.anchorDate,
        uncheckedBefore: occ.uncheckedBefore,
        keepOwnAllocation: occ.keepOwnAllocation,
        alsoRecognized: lus.others.map((o) => ({ ...operationRendue(o.operation), becomesTransfer: o.becomesTransfer, ...(o.kept ? { kept: o.kept } : {}), ...(o.otherAccount ? { otherAccountId: o.otherAccount.id } : {}), says: alsoRecognizedSays(o, compteDeLOrdre) })),
        patternMissesDesignated: lus.missesDesignated,
        allocation: lue,
        // Les parts données, lues telles qu'elles sont, comme le panneau les dit pendant qu'on les remplit (#408).
        ...(parts ? { partsAsTyped: readOrderAllocation(montant ?? Math.abs(base.flow.amount), typedOrderAllocation(parts), names) } : {}),
      };
    }, ['--serie-continue']),
  },
  {
    nom: 'saisir',
    portee: { dit: 'Saisit une opération à la main, ou corrige une saisie' },
    rend:
      'le geste « Enregistrer » de l’écran Saisie manuelle : une saisie neuve, ou modifiée avec --saisie (les champs non donnés restent ceux de la saisie). Elle naît verrouillée (D22), de signe selon sa nature, avec une seule part, variable ; modifiée, sa seule part garde son identifiant et ce qu’elle porte, et une saisie divisée garde ses parts (#297). Modifiée, une saisie ponctuelle le reste, et celle qui rapproche une opération prévue la garde rapprochée, à la même occurrence (#866), sauf si sa nature, son compte ou, pour un virement, sa contrepartie changent : l’occurrence redevient libre, et « unlinkedOccurrence » le dit, avec ou sans --valider (« flowId », « flowName », « occurrenceDate », « message », la phrase de l’écran). Sur une ligne d’un virement dont l’autre ligne est aussi dans le fichier, donner une autre tirelire corrige la répartition du virement (#857) : cette ligne la porte seule ; sans tirelire donnée, elle reste ce qu’elle est, et une ventilation venue d’une version plus récente qui changerait est refusée ; changer la nature ou l’un des comptes défait le virement des deux côtés, et l’autre ligne garde ses parts. Un compte manquant, un libellé vide, un montant absent ou non positif, une contrepartie manquante : le message de l’écran ; un compte clos, que l’écran n’offre pas à une saisie neuve (D56), est refusé en le disant. « operation » : la saisie ; « proposedTirelire » : la tirelire que propose la catégorie, si la demande n’en donne pas — elle ne s’écrit pas d’office.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--saisie <id>', dit: 'la saisie à modifier ; sans lui, une saisie neuve' },
      { forme: '--compte <id>', dit: 'le compte' },
      { forme: '--le AAAA-MM-JJ', dit: 'la date de l’opération ; sans elle, la date de lecture' },
      { forme: '--libelle <libellé>', dit: 'le libellé' },
      { forme: '--nature expense|income|transfer', dit: 'dépense, revenu, ou virement interne ; expense par défaut' },
      { forme: '--montant <centimes>', dit: 'le montant, en positif' },
      { forme: '--contrepartie <id>', dit: 'pour un virement interne : le compte de contrepartie' },
      { forme: '--categorie <id>', dit: 'la catégorie' },
      { forme: '--nouvelle-categorie <nom>', dit: 'une catégorie nouvelle, retrouvée par son nom si elle existe' },
      { forme: '--tirelire <id>', dit: 'la tirelire' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, entryPart, entryNature, entryUnlinks, saveEntry, categoryTirelire, findCategoryByName, activeAt, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await fichierEssai(dossier); return ['--compte', e.compte, '--le', '2026-01-20', '--libelle', 'Essai saisi', '--montant', '500']; } },
    lancer: geste(['--saisie', '--compte', '--le', '--libelle', '--nature', '--montant', '--contrepartie', '--categorie', '--nouvelle-categorie', '--tirelire'], ({ store, ledger, lu, today }) => {
      const editingId = lu.options.get('--saisie');
      const avant = editingId !== undefined ? operationVivante(ledger, editingId) : undefined;
      if (avant && avant.origin !== 'manual') throw new Arret(1, `${editingId} n’est pas une saisie : une opération importée se ventile par la commande ventiler. Rien n’a été écrit.`);
      vivants(ledger, lu, { '--compte': 'compte', '--contrepartie': 'compte', '--categorie': 'categorie', '--tirelire': 'tirelire' });
      const part = entryPart(ledger, avant?.id);
      const brut = lu.options.get('--montant');
      const nature = parmi(lu, '--nature', ['expense', 'income', 'transfer'] as const) ?? (avant ? entryNature(ledger, avant) : 'expense');
      const categoryId = lu.options.get('--categorie') ?? part?.categoryId ?? '';
      const tirelireId = lu.options.get('--tirelire') ?? part?.tirelireId ?? '';
      const champs = {
        accountId: lu.options.get('--compte') ?? avant?.accountId ?? '',
        date: lireDate(lu, '--le', avant?.date ?? today),
        label: lu.options.get('--libelle') ?? avant?.label ?? '',
        nature,
        ...(brut !== undefined ? (/^\d+$/.test(brut) ? { amount: Number(brut) } : {}) : avant ? { amount: Math.abs(avant.amount) } : {}),
        categoryId,
        newCategory: lu.options.get('--nouvelle-categorie') ?? '',
        tirelireId,
        transferAccountId: lu.options.get('--contrepartie') ?? avant?.transferAccountId ?? '',
      };
      const detache = entryUnlinks(ledger, avant?.id, champs);
      const r = saveEntry(ledger, champs, avant?.id, today);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.ecriture, 'La saisie ne change rien.');
      const propose = tirelireId ? undefined : categoryTirelire(ledger, categoryId);
      return { operation: r.operation, ...(detache ? { unlinkedOccurrence: detache } : {}), ...(propose ? { proposedTirelire: { categoryId, tirelireId: propose } } : {}) };
    }),
  },
  {
    nom: 'importer',
    portee: { hors: 'elle demande un relevé, un autre fichier de l’utilisateur ; l’import se fait à l’écran Import' },
    rend:
      `le geste « Importer n opérations » de l’écran Import, sur un relevé lu comme l’écran le lit : texte délimité (CSV, TSV, .txt), à l’encodage et au séparateur reconnus seuls ; Excel (.xlsx, .xls), sa première feuille ; sous ces noms, un fichier qui n’est pas un classeur est du texte, lu comme un .csv, ou, page HTML, son premier tableau, chaque cellule telle qu’elle s’affiche ; OFX (.ofx, .qfx), reconnu à son contenu quelle que soit l’extension ; le fichier que lire-banque a écrit, reconnu de même, sans que rien ne reparte vers la banque. Le relevé se lit sur la machine, ${LIEU.hors}, et rien n’en est copié. Ce que l’écran propose d’office, la proposition le prend, et la demande le corrige : le profil d’un CSV ou d’un Excel (l’enregistré dont les colonnes de date et de libellé sont dans l’en-tête, sinon un nouveau, deviné, nommé du nom du fichier sans son extension), le compte de chaque valeur de la colonne compte ou de chaque compte d’un OFX (celui que le profil lui donne, ou qui porte déjà ce numéro ; à défaut, pour la colonne compte, le seul qui porte ce nom, et n’est pas d’une autre banque ; sinon, le compte se crée avec les opérations, sauf une cellule vide, une carte d’un OFX, ou un compte créé d’un fichier puis supprimé, ignorés), ou le compte cible, qui est d’office le seul compte de l’application pour un relevé sans colonne compte, la mémorisation de chaque numéro (D18), et, pour chaque doublon probable, s’il s’agit de la même opération (#577 ; d’office quand le libellé ne reconnaît qu’une opération déjà là, qu’aucune autre ligne ne reconnaît). Est doublon probable d’une ligne une opération importée du même compte, de même montant, à trois jours au plus — entre les plus proches de leurs dates d’opération et de comptabilisation —, au libellé proche ou reconnu, que rien dans les relevés ne distingue et qu’aucune autre ne rapproche : deux paiements se distinguent quand leurs libellés (à défaut, leurs libellés complets) portent des dates de carte ou des numéros de carte différents, ou quand le relevé porte aussi, sur sa propre ligne, l’opération déjà là ; ils s’importent alors tous les deux. Pour un doublon probable, rien ne permet de savoir s’il s’agit du même paiement ou d’un autre : même opération, il s’importe et rapproche celle qui est là, dont il prend la ventilation, l’état et le virement, et qui ne compte plus (defaire-reprise le défait) ; sinon, il s’importe à part, comme un nouveau paiement. Chacun s’importe. Validée, elle écrit le profil d’un CSV ou d’un Excel avec sa correspondance, les valeurs que l’utilisateur ignore comprises, qui le restent au relevé suivant tant que --comptes ne les reprend pas, aucun pour un OFX, les numéros mémorisés, les opérations, puis l’enchaînement automatique du jour de la première opération importée au lendemain de la dernière (D12, D33). Un compte créé porte le nom, le numéro et la banque que le fichier donne, celle de la colonne « accountBank » du profil, reconnue d’office à l’en-tête « Nom de la connexion » ; il est courant, sans solde initial. Un compte créé d’un fichier, puis supprimé, revit par "create" avec ce qu’il portait, et n’est jamais proposé comme compte principal. Un compte déjà là, sans banque, auquel se rattache une valeur qui en a une, prend cette banque (« fillsBank »), sauf si ses valeurs en donnent plusieurs ; une banque déjà renseignée ne change pas. Un compte à créer, ou une banque à renseigner, s’écrit même quand toutes les opérations sont déjà connues. Quand le compte principal n’a ni numéro ni opération, qu’aucune valeur ne lui est rattachée et que des comptes sont à créer, l’un d’eux peut être le compte principal : un seul l’est d’office ; plusieurs, la commande refuse, rend la question avec ses réponses possibles (« candidates ») et n’écrit rien, jusqu’à --compte-principal. Les catégories et sous-catégories que les lignes à importer nomment et que l’application n’a pas peuvent se créer avec l’import (#1097) : d’office quand l’application n’a aucune catégorie, sur --creer-categories true sinon. Créer ne classe ni ne valide aucune opération : la catégorie du fichier reste sur chacune, « non validée », jusqu’à ce qu’un automatisme, un flux ou l’utilisateur la classe. Chacune est une dépense quand la somme des lignes du fichier qui portent sa catégorie est négative ou nulle, un revenu sinon ; une sous-catégorie prend la nature de sa catégorie, et se nomme « Divers (Loisirs) » quand une catégorie de même nature, ou une catégorie de premier niveau, porte déjà son nom ; aucune n’a de tirelire. Une catégorie créée d’un fichier puis supprimée ne revient pas. Les étiquettes et le numéro de chèque que le fichier donne se gardent sur chaque opération, sans la classer (#1098) : une cellule d’étiquettes se sépare aux virgules, points-virgules et barres verticales. Une lecture de la banque se prend comme un OFX, à ceci près : chaque compte va à celui que rattacher-compte lui a donné, rien ne s’y crée, et aucun numéro ne se mémorise. « releve » : le relevé et son format (delimited, excel, ofx, bank) ; « lines » : pour un CSV ou un Excel, le nombre de lignes lues que dit l’écran, sous la ligne d’en-tête, les vides non comptées ; « readable » : le nombre d’opérations lisibles, « rows » : chacune ; « unreadable » : chaque ligne illisible, son numéro et sa raison — le numéro d’une ligne (« line »), ici comme dans « rows » et « probables », est celui de la ligne du fichier, la première valant 1, ou de la rangée du tableur (pour un OFX, le rang de l’opération) ; « pending », pour une lecture de la banque : chaque opération en attente, annoncée et pas encore comptabilisée, qui ne s’importe pas ; « leftAside » : pourquoi chaque opération laissée de côté l’est ; « profile » : le profil, chaque champ que l’écran laisse corriger, « isNew », et « headers », les en-têtes de sa ligne d’en-tête ; « ambiguousDates » : présent quand le profil d’un CSV ou d’un Excel est nouveau et que le relevé est ambigu (au moins une date en texte donne deux jours différents selon qu’on lit jour/mois ou mois/jour, et aucune ne tranche), une date du fichier (« text »), le jour lu (« read ») et l’autre jour possible (« other ») ; il n’empêche pas l’import, et « dateFormat » le corrige ; « accounts » : pour chaque valeur de la colonne compte ou chaque compte d’un OFX, ce que le fichier en dit (« name », « number », « bank », et « card » avec son avertissement, « warning »), le compte proposé ou choisi (« accountId »), avec « create » s’il se crée et « main » s’il est le compte principal désigné, ou « ignored », et, pour un compte qui n’a pas exactement ce numéro, « remember », si le numéro s’y mémorisera, et « fillsBank », la banque que ce compte prendra ; un compte d’un OFX ou de la banque dans une autre devise porte « currency », sans compte ; « bankAccount », pour une lecture de la banque : le nom, le numéro et la devise du compte de la banque ; « mainAccount » : présent quand la question du compte principal se pose, la valeur du relevé qui l’est, ou null pour aucune ; « unreadColumns », pour un CSV ou un Excel : les colonnes qui portent des données et que rien ne lit, donc perdues ; « withTags » et « withCheckNumber », de même : combien de lignes lisibles portent des étiquettes, et combien un numéro de chèque ; « preview » : les nombres de « Nouvelles » (new), « Déjà connues » (exact), « Doublons probables » (probable), « Même opération » (same : les lignes qui rapprochent une opération déjà là) et « Opérations ignorées » (unmapped), les valeurs ignorées (« unmappedAccounts ») et chaque doublon probable, l’opération à laquelle il ressemble (« resembles »), la ressemblance en pour cent (« similarityPct ») et s’il la rapproche (« same »), ou « open », avec --doublons-ouverts, si la question reste ouverte ; « categories », présent quand des catégories du fichier manquent à l’application : « create », si elles se créeront, et « toCreate », chacune avec son nom (« name »), sa nature (« nature » : expense, income), et, pour une sous-catégorie, la catégorie sous laquelle elle se range (« parentCategoryId », « parentCategoryName ») ; « toImport » : le nombre d’opérations qui s’importent ; « report » : le bilan de « Import terminé » — opérations importées (inserted), dont celles qui rapprochent une opération déjà là (resumed), virements internes appariés (transfersPaired) et à confirmer (transferProposals), virements vers des tirelires reconnus (tirelireTransfers), flux prévus rapprochés automatiquement (autoMatched) et leur liste, celle de « Détails » (autoMatchedList), rapprochements de flux à confirmer (proposals), classées par un automatisme (ruled), comptes créés (createdAccounts), dont le solde initial reste à saisir par corriger-compte, compte principal désigné (mainAccount), catégories et sous-catégories créées (createdCategories), et opérations importées dont la catégorie du fichier reste à valider (toValidate, absent quand le fichier n’en donne aucune) —, tel qu’il serait, puis tel qu’il est. Avec --classer-d-apres-le-fichier, « report » porte « classement » (#487) : « Classées d’après le fichier » (classified), « Déjà classées comme le fichier » (alreadyClassified), « Virements désignés » (transfersDesignated), « Paires formées » (pairsFormed) ; « unknownNames », les noms que l’application n’a pas — pour une catégorie, celle du fichier et sa sous-catégorie, listées aussi quand seule la sous-catégorie est inconnue et que la catégorie classe l’opération —, chacun avec ce qu’il devait désigner (« kind » : category, tirelire, account) et le nombre d’opérations où il paraît ; « disagreements », ce que le fichier dit autrement que la chaîne, qui l’emporte : l’opération, le sujet (« subject » : allocation, transfer), ce que dit le fichier (« file », vide pour « pas de virement ») et ce qu’a fait la chaîne (« chain »). Les rapprochements et les paires à confirmer restent à confirmer, par les commandes des opérations.`,
    arguments: [
      FICHIER_ECRIT,
      { forme: '--releve <chemin>', dit: `le relevé à importer, ${LIEU.hors} ; un chemin relatif se lit depuis le dossier d’où la commande est appelée` },
      { forme: '--profil <json>', dit: 'pour un CSV ou un Excel, les champs du profil à corriger, en objet JSON : « name », « source » (bank, linxo, other), « headerRow » (0 = première ligne), « dateFormat » (DMY, MDY, YMD), « debitPositive » (true, false : « Le débit est écrit en positif ») et « columns », de chaque colonne (date, valueDate, label, fullLabel, amount, debit, credit, account, category, subCategory, tirelire, transferAccount, tags pour les étiquettes, checkNumber pour le numéro de chèque, accountBank pour la banque du compte) à un en-tête de la ligne d’en-tête, ou "" pour aucune' },
      { forme: '--comptes <json>', dit: 'en objet JSON, de chaque valeur de la colonne compte, ou de chaque numéro de compte d’un OFX, ou de chaque compte d’une lecture de la banque (« value »), au compte de l’application où ranger ses opérations, "create" pour créer ce compte, ou "" pour l’ignorer ; la valeur est celle que rend « accounts » (« value »), le nom suivi de sa banque quand le fichier la donne, ou le nom seul s’il n’y en a qu’un' },
      { forme: '--compte-principal <valeur>', dit: 'la valeur du relevé qui est le compte principal, parmi les comptes à créer, ou "" pour aucun : ses opérations vont alors au compte principal, qui prend son nom s’il n’en a pas reçu, son numéro et sa banque. À demander à l’utilisateur' },
      { forme: '--compte-cible <id>', dit: 'pour un relevé sans colonne compte : le compte cible' },
      { forme: '--memoriser <json>', dit: 'en objet JSON, de chaque valeur ou numéro à true ou false : mémoriser ce numéro sur le compte choisi (D18) ; sans lui, comme l’écran le coche' },
      { forme: '--doublons <json>', dit: 'en objet JSON, du numéro de ligne (« line ») de chaque doublon probable à true ou false : la même opération que celle à laquelle il ressemble, ou non, comme sa case à l’écran ; sans lui, comme l’écran le coche. Deux lignes ne rapprochent jamais la même opération : true sur l’une décoche l’autre' },
      { forme: '--doublons-ouverts', dit: 'laisse ouverte la question de chaque doublon probable : il s’importe, aucune réponse n’est écrite, et la paire se propose ensuite avec les autres (accepter-paire, refuser-paire), comme après une synchronisation ; les deux opérations comptent jusqu’à la réponse. C’est ce que fait l’application Android quand elle lit la banque à son ouverture. Ne va pas avec --doublons' },
      { forme: '--creer-categories <true|false>', dit: 'la case « Créer les catégories du fichier » : créer, ou non, les catégories et sous-catégories que le fichier nomme et que l’application n’a pas, sans classer aucune opération ; sans cette option, comme l’écran la coche : true quand l’application n’a aucune catégorie, false sinon. À demander à l’utilisateur' },
      { forme: '--classer-d-apres-le-fichier', dit: 'la case « Classer d’après le fichier » : les catégories, tirelires et virements du fichier classent les opérations que les flux et les automatismes n’ont pas classées, et ces opérations sont verrouillées ; sans elle, rien ne se classe d’après le fichier. Un choix de l’utilisateur, à chaque import' },
      VALIDER,
    ],
    sorties: {
      ...SORTIES_ECRITURE,
      1: `${SORTIES_ECRITURE[1]} ; ou le relevé est vide ou illisible, ou un OFX sans relevé de compte lisible, ou il manque le compte cible, ou la question du compte principal attend sa réponse, ou un compte est inconnu ou donné à un compte d’une autre devise, ou rien n’est à importer`,
      2: `${SORTIES_ECRITURE[2]} ; ou le relevé est introuvable ou ${LIEU.dans}, et n’est pas lu ; ou une colonne du profil n’est pas dans l’en-tête du relevé ; ou il faudrait classer d’après un fichier dont le profil ne désigne ni catégorie, ni sous-catégorie, ni tirelire, ni compte de contrepartie, ou un OFX`,
    },
    fait: [
      coeur.bankNothingToImportText,
      verifierFichier,
      LedgerStore,
      lireReleve,
      coeur.readBankFile,
      coeur.bankFileAccounts,
      coeur.bankStatement,
      coeur.bankRow,
      lireExcel,
      profilDuReleve,
      enTetes,
      lignesDOperations,
      relireReleve,
      valeursCompte,
      comptesOfx,
      numeroAMemoriser,
      memoriserDOffice,
      coeur.rememberByDefault,
      coeur.numberToRemember,
      coeur.accountColumnRead,
      coeur.statementAccounts,
      coeur.readImportAccounts,
      coeur.proposedAccount,
      coeur.canCreateAccount,
      coeur.ofxFileAccounts,
      coeur.fileAccountLabel,
      coeur.createdAccountLabel,
      coeur.unreadColumns,
      coeur.chooseColumn,
      coeur.withLaterColumns,
      coeur.countSourceMarks,
      coeur.readTags,
      coeur.essentialsRead,
      coeur.importHasEffect,
      coeur.fileCategories,
      coeur.fileCategoryId,
      coeur.recognizedCouple,
      coeur.coupleReader,
      coeur.hasUnvalidatedCategory,
      correspondanceRetenue,
      preparerReleve,
      ambiguiteDesDates,
      aImporter,
      choisirMemeOperation,
      apercuImport,
      ecritureImport,
      ecrireImport,
      fichierClasse,
      classerDapresFichier,
      messageEchecImport,
    ],
    ecrit: { essai: releveEssai },
    lancer: ecriture(['--releve', '--profil', '--comptes', '--compte-principal', '--compte-cible', '--memoriser', '--doublons', '--creer-categories'], async ({ store, lu, io, nouvelId }) => {
      const brut = requis(lu, '--releve', 'le relevé à importer');
      const { chemin, octets } = await octetsDuReleve(brut, io);
      let releve: Releve | ReleveDeLaBanque;
      try {
        const banque = coeur.readBankFile(octets);
        releve = banque ? { format: 'bank', ...banque, parsed: { rows: banque.lecture.rows, errors: banque.lecture.errors, headers: [] } } : await lireReleve(octets, basename(chemin));
      } catch (err) {
        if (err instanceof ReleveRefuse) throw new Arret(1, `${err.message} Rien n’a été écrit.`);
        throw new Arret(1, `${RELEVE_ILLISIBLE} (${err instanceof Error ? err.message : String(err)}) Rien n’a été écrit.`);
      }
      // Après la lecture, qui attend le disque, les identifiants neufs restent ceux de la proposition (#527).
      return withIdSource(nouvelId, () => {
      const ledger = store.load();
      const demandeComptes = objetJson(lu, '--comptes', 'un objet JSON, de chaque valeur au compte, "create" pour le créer, ou "" pour l’ignorer') ?? {};
      const demandeMemoriser = objetJson(lu, '--memoriser', 'un objet JSON, de chaque valeur à true ou false') ?? {};
      const doublonsOuverts = lu.options.has('--doublons-ouverts');
      if (doublonsOuverts && lu.options.has('--doublons')) throw new MalAppelee('--doublons répond aux doublons probables, --doublons-ouverts les laisse sans réponse : l’un ou l’autre.');
      const demandeDoublons = objetJson(lu, '--doublons', 'un objet JSON, de chaque numéro de ligne à true ou false') ?? {};
      for (const [k, v] of Object.entries(demandeComptes)) if (typeof v !== 'string') throw new MalAppelee(`--comptes : « ${k} » attend l’identifiant d’un compte, "create" pour le créer, ou "" pour l’ignorer.`);
      for (const [k, v] of Object.entries({ ...demandeMemoriser, ...demandeDoublons })) if (typeof v !== 'boolean') throw new MalAppelee(`« ${k} » attend true ou false.`);

      let parsed: ParseResult;
      let profile: ImportProfile | undefined;
      let isNew = false;
      let comptes: Record<string, string>;
      let remember: Record<string, boolean>;
      /** Les valeurs du relevé qui se rattachent à un compte ; les autres devises, à part. */
      let valeurs: string[];
      const autresDevises = new Map<string, string>();
      if (releve.format === 'ofx') {
        if (lu.options.has('--profil') || lu.options.has('--compte-cible')) throw new MalAppelee('Un OFX se lit tel quel, sans profil ni compte cible : ses comptes se rattachent par --comptes.');
        parsed = releve.parsed;
        ({ comptes, remember } = comptesOfx(ledger, releve.lecture));
        valeurs = releve.lecture.comptes.filter((c) => c.euro).map((c) => c.numero);
        for (const c of releve.lecture.comptes) if (!c.euro) autresDevises.set(c.numero, c.devise);
      } else if (releve.format === 'bank') {
        if (lu.options.has('--profil') || lu.options.has('--compte-cible')) throw new MalAppelee('Une lecture de la banque se lit telle quelle, sans profil ni compte cible : ses comptes se rattachent par rattacher-compte, ou par --comptes pour cet import seul.');
        if (lu.options.has('--memoriser')) throw new MalAppelee('Une lecture de la banque ne mémorise aucun numéro sur un compte : le lien se garde à part, par rattacher-compte.');
        parsed = releve.parsed;
        comptes = coeur.bankFileAccounts(store, ledger, releve.accounts);
        remember = {};
        valeurs = releve.lecture.comptes.filter((c) => c.euro).map((c) => c.numero);
        for (const c of releve.lecture.comptes) if (!c.euro) autresDevises.set(c.numero, c.devise);
      } else {
        const pris = profilDuReleve(ledger, releve.rows, basename(chemin), nouvelId(), releve.valeurs);
        isNew = pris.isNew;
        let r = relireReleve(ledger, releve.rows, pris.profile, {}, releve.valeurs, releve.lignes);
        const corrige = profilCorrige(r.profile, releve.rows, lu);
        if (corrige) r = relireReleve(ledger, releve.rows, corrige, r.remember, releve.valeurs, releve.lignes);
        parsed = r.parsed;
        profile = r.profile;
        remember = r.remember;
        const cible = lu.options.get('--compte-cible');
        if (cible !== undefined) profile = { ...profile, accountId: vivant(ledger, 'compte', cible, '--compte-cible') };
        comptes = profile.accountMap;
        valeurs = profile.columns.account ? valeursCompte(parsed) : [];
      }
      comptes = { ...comptes };
      remember = { ...remember };
      const sansProfil = releve.format === 'ofx' || releve.format === 'bank';
      const fichier = releve.format === 'ofx' ? coeur.ofxFileAccounts(releve.lecture) : profile?.columns.account ? (parsed.accounts ?? []) : [];
      // Une valeur se désigne aussi sans sa banque, tant qu'une seule du relevé porte ce nom.
      const designe = (k: string): string => {
        if (valeurs.includes(k)) return k;
        const deCeNom = fichier.filter((f) => f.cell === k);
        return deCeNom.length === 1 ? deCeNom[0]!.value : k;
      };
      for (const [dit, v] of Object.entries(demandeComptes)) {
        const k = designe(dit);
        if (autresDevises.has(k)) {
          if (v) throw new Arret(1, `Le compte ${k} du relevé est en ${autresDevises.get(k)} : il ne s’importe pas, seuls les relevés en euros le sont, et ne se rattache à aucun compte. Rien n’a été écrit.`);
          continue;
        }
        if (!valeurs.includes(k)) throw new Arret(1, `« ${k} » n’est ${sansProfil ? 'pas un compte du relevé' : 'pas une valeur de la colonne compte du relevé'}${valeurs.length ? ` ; ${sansProfil ? 'ses comptes' : 'ses valeurs'} : ${valeurs.map((x) => `« ${x} »`).join(', ')}` : ''}. Rien n’a été écrit.`);
        const f = fichier.find((x) => x.value === k);
        if (v === coeur.CREATE_ACCOUNT && !f) throw new Arret(1, 'Un compte que la banque donne se crée par creer-compte-banque, pas à l’import. Rien n’a été écrit.');
        if (v === coeur.CREATE_ACCOUNT && !coeur.canCreateAccount(ledger, f!))
          throw new Arret(1, `${f!.cell ? `Le compte que « ${k} » créerait est déjà là : rattachez-lui cette valeur par son identifiant, « ${coeur.createdAccountId(f!)} »` : 'Des opérations sans compte ne créent aucun compte : rattachez-les à un compte, ou ignorez-les'}. Rien n’a été écrit.`);
        comptes[k] = v && v !== coeur.CREATE_ACCOUNT ? vivant(ledger, 'compte', v, `--comptes, pour « ${k} »`) : (v as string);
        // Comme l'écran, quand le compte change : la case d'office suit le compte choisi.
        if (!sansProfil) remember[k] = coeur.rememberByDefault(ledger, comptes[k]!, f!);
      }
      for (const [dit, v] of Object.entries(demandeMemoriser)) {
        const k = designe(dit);
        if (!valeurs.includes(k)) throw new Arret(1, `« ${k} » n’est pas un numéro du relevé : il ne se mémorise pas. Rien n’a été écrit.`);
        const f = fichier.find((x) => x.value === k);
        if (v && f && !coeur.numberToRemember(f)) throw new Arret(1, `« ${k} » est un nom, pas un numéro : il ne se mémorise pas. Rien n’a été écrit.`);
        remember[k] = v as boolean;
      }
      if (profile) profile = { ...profile, accountMap: comptes };

      const classer = lu.options.has('--classer-d-apres-le-fichier');
      if (classer && !fichierClasse(profile))
        throw new MalAppelee(profile ? 'Le profil ne désigne aucune colonne de catégorie, de sous-catégorie, de tirelire ni de compte de contrepartie : rien ne se classe d’après ce fichier.' : releve.format === 'bank' ? 'Une lecture de la banque ne porte aucune catégorie : rien ne se classe d’après elle.' : 'Un OFX ne porte aucune catégorie : rien ne se classe d’après lui.');

      const creerDit = lu.options.get('--creer-categories');
      if (creerDit !== undefined && creerDit !== 'true' && creerDit !== 'false') throw new MalAppelee('--creer-categories attend true ou false.');

      const principalDit = lu.options.get('--compte-principal');
      const main = principalDit === undefined ? undefined : designe(principalDit);
      const choix = { ...(profile ? { parsed, profile } : { ofx: (releve as Extract<Releve | ReleveDeLaBanque, { lecture: unknown }>).lecture, comptes }), main };
      if (main !== undefined) {
        const { question } = coeur.statementAccounts(ledger, choix);
        if (!question) throw new Arret(1, 'La question du compte principal ne se pose pas : aucun compte n’est à créer, ou le compte principal a déjà un numéro ou des opérations, ou une valeur du relevé lui est rattachée. Rien n’a été écrit.');
        if (main && !question.candidates.some((c) => c.value === main)) throw new Arret(1, `« ${principalDit} » n’est pas un compte à créer du relevé ; ceux qui le sont : ${question.candidates.map((c) => `« ${c.value} »`).join(', ')}. Rien n’a été écrit.`);
      }
      const prepare = preparerReleve(ledger, choix);
      if (!prepare.ok && prepare.question)
        throw new Arret(1, `${prepare.question.text} Posez la question à l’utilisateur, puis répondez par --compte-principal, par la valeur du relevé, ou "" pour aucun. ${JSON.stringify({ candidates: prepare.question.candidates })} Rien n’a été écrit.`);
      if (!prepare.ok) throw new Arret(1, `${prepare.message} Rien n’a été écrit.`);
      const { prep } = prepare;
      let decisions = doublonsOuverts ? Object.fromEntries(Object.keys(prepare.decisions).map((k) => [k, false])) : prepare.decisions;
      for (const [k, v] of Object.entries(demandeDoublons)) {
        if (!(Number(k) in decisions)) throw new Arret(1, `La ligne ${k} n’est pas un doublon probable du relevé. Rien n’a été écrit.`);
        decisions = choisirMemeOperation(prep, decisions, Number(k), v as boolean);
        for (const [autre, x] of Object.entries(demandeDoublons))
          if (x && v && autre !== k && decisions[Number(autre)] !== true && prep.candidates.find((c) => c.row.line === Number(autre))?.probable?.id === prep.candidates.find((c) => c.row.line === Number(k))!.probable!.id)
            throw new Arret(1, `Les lignes ${k} et ${autre} ressemblent à la même opération : une seule peut la rapprocher. Rien n’a été écrit.`);
      }
      const apercu = apercuImport(prep, decisions);
      const lecture = lectureRendue(releve, brut, parsed, profile);
      const preview = {
        new: prep.counts.new,
        exact: prep.counts.exact,
        probable: prep.counts.probable,
        same: apercu.resumed,
        unmapped: prep.counts.unmapped,
        unmappedAccounts: prep.unmappedAccounts,
        probables: apercu.probables.map((d) => ({
          line: d.candidate.row.line,
          date: d.candidate.row.date,
          label: d.candidate.row.label,
          amount: d.candidate.row.amount,
          accountId: d.candidate.operation.accountId,
          resembles: { operationId: d.resembles.id, date: d.resembles.date, label: shownLabel(d.resembles) },
          similarityPct: d.similarityPct,
          same: d.same,
          ...(doublonsOuverts ? { open: true } : {}),
        })),
      };
      if (!coeur.importHasEffect(prep, apercu.operations))
        throw new Arret(1, `Rien n’est à importer : ${preview.new} nouvelle(s), ${preview.exact} déjà connue(s), ${preview.unmapped} dans des comptes ignorés. ${releve.format === 'bank' ? coeur.bankNothingToImportText(releve) : 'Rien n’a été écrit.'}`);
      const accounts = [
        ...valeurs.map((value) => {
          const f = fichier.find((x) => x.value === value);
          const accountId = prep.accounts?.targets[value] ?? comptes[value] ?? '';
          const main = accountId !== '' && accountId === prep.accounts?.main?.id && comptes[value] === coeur.CREATE_ACCOUNT;
          const banque = releve.format === 'bank' ? releve.accounts.find((a) => a.key === value)! : undefined;
          return {
            value,
            ...(banque ? { bankAccount: compteDeLaBanque(banque) } : {}),
            ...(f ? { ...(f.name !== undefined ? { name: f.name } : {}), ...(f.number !== undefined ? { number: f.number } : {}), ...(f.bank ? { bank: f.bank } : {}), ...(f.card ? { card: true, warning: coeur.BANK_CARD_WARNING } : {}) } : {}),
            ...(accountId ? { accountId } : { ignored: true }),
            ...(main ? { main: true } : accountId && comptes[value] === coeur.CREATE_ACCOUNT ? { create: true } : {}),
            ...(accountId && comptes[value] !== coeur.CREATE_ACCOUNT && !banque && numeroAMemoriser(ledger, accountId, f ? coeur.numberToRemember(f) : value) ? { remember: remember[value] === true } : {}),
            ...(f?.bank && prep.accounts?.banked?.some((a) => a.id === accountId) ? { fillsBank: f.bank } : {}),
          };
        }),
        ...[...autresDevises].map(([value, currency]) => ({ value, currency, ignored: true })),
      ];
      const creer = creerDit === undefined ? !!prep.categories?.byDefault : creerDit === 'true';
      let report: BilanImport;
      try {
        report = ecrireImport(store, ecritureImport(ledger, { prep, decisions, ...(profile ? { profile } : {}), comptes, remember, classer, createCategories: creer, openDoubts: doublonsOuverts }));
      } catch (err) {
        throw new Arret(1, messageEchecImport(err));
      }
      // Comme l'écran : dit d'un relevé ambigu, avec un profil nouveau seulement (#598).
      const ambigu = profile && isNew && 'rows' in releve ? ambiguiteDesDates(releve.rows, profile, releve.valeurs) : undefined;
      const marques = coeur.countSourceMarks(parsed.rows);
      const rendu = {
        ...lecture,
        ...(ambigu ? { ambiguousDates: { text: ambigu.texte, read: ambigu.lu, other: ambigu.autre } } : {}),
        ...(profile
          ? {
              profile: {
                profileId: profile.id,
                name: profile.name,
                source: profile.source,
                headerRow: profile.headerRow,
                dateFormat: profile.dateFormat,
                columns: profile.columns,
                debitPositive: profile.debitPositive ?? false,
                ...(profile.accountId ? { accountId: profile.accountId } : {}),
                isNew,
                headers: enTetes((releve as Extract<Releve, { rows: string[][] }>).rows, profile),
              },
            }
          : {}),
        accounts,
        ...(prep.accounts?.question ? { mainAccount: prep.accounts.main ? { value: prep.accounts.question.answer, accountId: prep.accounts.main.id } : null } : {}),
        ...(profile ? { unreadColumns: coeur.unreadColumns((releve as Extract<Releve, { rows: string[][] }>).rows, profile), withTags: marques.tags, withCheckNumber: marques.checkNumbers } : {}),
        preview,
        ...(prep.categories
          ? {
              categories: {
                create: creer,
                toCreate: prep.categories.created.map((c) => {
                  const mere = c.parentId && [...ledger.categories, ...prep.categories!.created].find((x) => x.id === c.parentId);
                  return { categoryId: c.id, name: c.name, nature: c.nature, ...(mere ? { parentCategoryId: mere.id, parentCategoryName: mere.name } : {}) };
                }),
              },
            }
          : {}),
        toImport: apercu.operations.length,
        report,
      };
      return nommer(rendu, store.load()) as Record<string, unknown>;
      });
    }, ['--classer-d-apres-le-fichier', '--doublons-ouverts']),
  },
  {
    nom: 'profils-import',
    portee: { dit: 'Les profils d’import enregistrés' },
    rend: 'les profils d’import enregistrés, comme l’écran Import les liste : « profiles », chacun avec son identifiant (« profileId »), son nom, sa source (bank, linxo, other) et le nombre de comptes mis en correspondance (« mappedAccounts »).',
    arguments: [...SOURCE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, profilsEnregistres],
    lancer: lecture([], ({ ledger }) => ({
      profiles: profilsEnregistres(ledger).map(({ profile: p, mappedAccounts }) => ({ profileId: p.id, name: p.name, source: p.source, mappedAccounts })),
    })),
  },
  {
    nom: 'supprimer-profil',
    portee: { dit: 'Supprime un profil d’import enregistré' },
    rend: 'le geste « × » sur un profil d’import enregistré de l’écran Import : le profil est supprimé. Un profil inconnu est refusé en le disant. « profileId », « name » : le profil supprimé.',
    arguments: [FICHIER_ECRIT, { forme: '--profil <id>', dit: 'le profil, par son identifiant, comme la commande profils-import le rend' }, VALIDER],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou aucun profil enregistré n’a cet identifiant` },
    fait: [verifierFichier, LedgerStore, profilsEnregistres],
    ecrit: { essai: profilEssai },
    lancer: ecriture(['--profil'], ({ store, lu }) => {
      const id = requis(lu, '--profil', 'le profil à supprimer');
      const p = profilsEnregistres(store.load()).find((x) => x.profile.id === id);
      if (!p) throw new Arret(1, `Aucun profil d’import enregistré n’a l’identifiant ${id}. Rien n’a été écrit.`);
      store.remove('importProfiles', id);
      return { profileId: id, name: p.profile.name };
    }),
  },
  {
    nom: 'appareil',
    portee: { hors: 'elle décrit l’appareil ; son nom se donne aux écrans Synchronisation et Réglages' },
    rend:
      'le geste « Enregistrer » du nom de l’appareil, écrans Synchronisation et Réglages, pour l’instance de la ligne de commande : le nom se garde dans ce qui la décrit, à côté du fichier, et y reste quand le fichier change ; rien ne s’écrit dans le fichier, donc rien ne se valide. Ses paquets portent ce nom (faire-paquet), et l’application dit avec qui elle a échangé. « name » : le nom, null s’il est vide ; « instance » : l’identité de l’instance.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier dont nommer l’instance ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--nom <nom>', dit: 'le nom de l’appareil ; vide, l’instance n’a plus de nom' },
    ],
    sorties: {
      0: 'le nom est gardé à côté du fichier',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé : rien n’est écrit',
      2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit',
    },
    fait: [verifierFichier, LedgerStore, setDeviceName, deviceName],
    async lancer(args, io) {
      const lu = lireArguments(args, ['--nom'], 'Donnez le chemin du fichier dont nommer l’instance.');
      const nom = lu.options.get('--nom');
      if (nom === undefined) throw new MalAppelee('Donnez le nom de l’appareil : --nom <nom>.');
      const session = await ouvrirSession(lu.fichier!, io);
      try {
        setDeviceName(session.store, nom);
        try {
          await enregistrerInstance(session);
        } catch (err) {
          throw new Arret(2, `Écriture impossible à côté de ${lu.fichier} : ${err instanceof Error ? err.message : String(err)}`);
        }
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, name: deviceName(session.store) ?? null, instance: session.store.siteId }, null, 2));
        return 0;
      } finally {
        session.store.close();
      }
    },
  },
  {
    nom: 'inviter',
    portee: { hors: 'elle fait une invitation ; inviter un appareil ou autoriser un LLM se fait à l’écran Synchronisation' },
    rend:
      'le geste « Inviter un autre appareil » de l’écran Synchronisation : l’invitation qui fait demander à entrer dans ce jeu de données, écrite dans un fichier. Elle ne porte pas la clé et ne donne accès à rien : qui l’a peut seulement demander à entrer, comme appareil, et rien ne lui est donné avant d’être approuvé ici (approuver). L’autre appareil colle le contenu dans Synchronisation, « Rejoindre », ou le donne à la commande rejoindre. « invitation » : le chemin du fichier ; « until » : jusqu’à quand elle vaut, dix minutes ; « text » : ce qu’elle vaut ; « groupStarted » : si elle vient de commencer le groupe de ces données ; « name » : le nom de l’appareil que porte l’invitation, s’il en a un (commande appareil) ; « relay » : l’adresse du relais qu’elle porte, si ce jeu en a une ; « next » : ce qui reste à faire ; « instance » : l’identité de l’instance. Une nouvelle remplace la précédente ; --annuler y renonce. La première commence le groupe : elle tire une clé et une identité, gardées dans ce qui décrit l’instance, à côté du fichier ; rien ne s’écrit dans le fichier. Des données reliées avant que les appareils s’approuvent ont déjà une clé : la première invitation se propose toujours, et « firstInvitation » dit ce qu’elle entraîne pour les autres appareils, à montrer avant de valider ; par le relais, elle lit d’abord ce qui y attend ; si un autre appareil a commencé le premier, la commande le dit, et c’est à lui d’inviter ; s’il est perdu, et c’est à l’utilisateur seul de le dire, --appareil-perdu commence le groupe d’ici, et se propose toujours : « deviceLost », ce que cela fait et ce qui n’en revient pas, est à montrer à l’utilisateur avant de valider. Avec un relais, l’invitation le porte, et ne se fait qu’une fois toutes ces données déposées là, chiffrées : cela sort de la machine, donc se propose, sans qu’aucune requête parte (« toSend », ce qui partira et à quelle adresse ; « warning », ce que le serveur voit), puis se valide par --valider ; si le relais ne répond pas, il n’y a pas d’invitation. Avec --sans-relais, rien ne part. Le résultat rend aussi, comme synchroniser, ce qui a été reçu. Avec --llm, c’est le geste « Autoriser un LLM » : qui entre est un LLM, qui lit et modifie tout, et ne fait entrer ni ne radie personne. Elle se propose alors toujours, même sans relais : « llmWarnings », ce qu’il pourra faire et ce que son fournisseur en recevra, est à montrer à l’utilisateur avant de valider, et « commandLine » dit où se trouve la ligne de commande qu’il lui faut ; le texte de l’invitation se colle dans la conversation avec lui. « kind » : appareil, ou assistant pour un LLM.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du jeu où inviter ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--llm', dit: 'autoriser un LLM, et non un appareil ; sans elle, l’invitation fait entrer un appareil, et ce qu’il change ne se défait pas' },
      { forme: '--application <adresse>', dit: 'l’adresse de l’application, pour que l’invitation s’ouvre d’un clic ; sans elle, l’invitation commence à « # » et se colle' },
      { forme: '--sortie <chemin>', dit: `où écrire l’invitation, ${LIEU.hors}, et ni sur le fichier ni sur ce qui décrit l’instance à côté ; sans lui, <fichier.sqlite>.invitation.txt` },
      { forme: '--relais <adresse>', dit: 'l’adresse du relais par lequel relier les appareils, en https://, ou en http:// sur cette machine ; sans elle, celle que l’instance retient, si elle en a une' },
      { forme: '--sans-relais', dit: 'inviter sans le relais, par des fichiers ; rien ne part' },
      { forme: '--appareil-perdu', dit: 'commencer d’ici le groupe de données dont un autre appareil avait changé la clé, quand l’utilisateur dit que plus aucun appareil ayant la nouvelle ne peut inviter ; refusé sur toutes les autres' },
      { forme: '--annuler', dit: 'renoncer à l’invitation en cours, sans en faire d’autre' },
      { forme: '--valider <proposition>', dit: 'fait l’invitation que la commande a proposée sans lui (« proposal »), à relancer avec les mêmes arguments' },
    ],
    sorties: {
      0: 'l’invitation est écrite ; par un relais, pour un LLM, ou pour la première de données déjà reliées, sans --valider : elle est proposée, rien n’est parti ni écrit ; avec --annuler : elle ne vaut plus',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé, ou le fichier ne porte pas l’identité de son jeu de données, l’instance est sortie du groupe ou n’y est qu’un LLM, un autre appareil a commencé le groupe, --appareil-perdu ne vaut pas pour ces données, la proposition ne correspond plus, ou le relais ne répond pas : rien n’est écrit, et aucune invitation n’est faite',
      2: `la commande est mal appelée, le chemin de l’invitation est ${LIEU.dans} ou désigne le fichier ou ce qui décrit l’instance, ou un fichier ne se lit pas ou ne s’écrit pas`,
      3: 'le relais a lâché, ou a dit qu’un autre appareil a commencé le groupe, après avoir reçu ou donné quelque chose, qui est gardé ; ou le fichier a changé pendant l’échange. Aucune invitation n’est faite ; le message dit s’il faut relancer',
    },
    fait: [
      verifierFichier, LedgerStore, relayAddress, deviceName, coeur.memberList, coeur.needsGroup, coeur.replacedElsewhere, coeur.groupNeededText, coeur.beginGroup, coeur.beginGroupThroughRelay, coeur.inviteToGroup, coeur.inviteThroughRelay, coeur.currentInvitation, coeur.cancelInvitation, coeur.peutInviter, coeur.addReceipts, coeur.llmReceiptText, coeur.llmSetAsideText, coeur.llmWaitingText,
      coeur.dataSendings, coeur.groupStanding, coeur.forgetExpiredInvitation,
    ],
    sort: 'non — par un relais, propose sans --valider ; avec, passe par lui, hors de la machine, y dépose ces données, chiffrées, et écrit ce qu’elle a reçu ; sans relais, et avec --sans-relais, rien ne sort',
    lancer: inviter,
  },
  {
    nom: 'changer-cle',
    portee: { hors: 'elle change la clé des données, pour ceux qui restent dans le groupe ; elle n’est pas à l’écran, où écarter un appareil se fait par « Radier »' },
    rend:
      'la clé de ces données, changée pour une neuve, tirée au sort, sans radier personne ; les données, leur identité et le fichier ne changent pas. Ceux qui restent n’ont rien à refaire, et aucune invitation n’est à donner : « next » dit comment ils apprennent la nouvelle clé, et « cuts », les coupures au relais qui ne sont pas finies. Pour écarter quelqu’un, radier. « text » : ce que cela entraîne. La clé ne paraît dans rien de ce que rend la commande, qui n’envoie rien : c’est synchroniser, à lancer ensuite, qui prévient les autres.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe dont changer la clé ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      VALIDER,
    ],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou ces données n’ont pas de groupe, ou leurs appareils sont d’abord à approuver, ou le fichier ne porte pas l’identité de son jeu` },
    fait: [verifierFichier, LedgerStore, changeDatasetKey, coeur.refuseBeforeGroup, coeur.memberList, coeur.cutNextText, coeur.pendingCuts],
    ecrit: { essai: groupeEssai },
    lancer: ecriture([], ({ store, lu, session }) => {
      exigerLIdentite(session, lu.fichier!, 'La clé n’est pas changée.');
      exigerUnGroupe(store);
      if (!tientUnGroupe(store)) throw new Arret(1, `${SANS_GROUPE} Aucune clé n’est à changer, et rien n’a été écrit.`);
      changeDatasetKey(store);
      session.fichierInchange = true;
      session.cleNeuve = true;
      return { text: coeur.GROUP_KEY_CHANGE_TEXT, next: coeur.cutNextText(store), cuts: coupures(store) };
    }),
  },
  {
    nom: 'rejoindre',
    portee: { hors: 'elle demande une invitation ; rejoindre se fait à l’écran Synchronisation' },
    rend:
      `le geste « Rejoindre » de l’écran Synchronisation, sur une invitation lue dans un fichier que l’utilisateur a posé : la commande propose de demander à entrer (« text », ce qui se passera, et qu’il faudra être approuvé sur l’autre appareil ; « host », son nom, s’il l’a dit), puis, validée, retient la demande, et rend « number », le nombre de huit chiffres que l’utilisateur compare lui-même avec celui que montre l’autre appareil, et « next », ce qui reste à faire. Rien ne part, et rien ne change dans les données, la clé, le groupe ni le relais avant l’accord. La même invitation donnée de nouveau rend la même demande et le même nombre (« alreadyAsked »). Par le relais que porte l’invitation (« relay »), c’est synchroniser qui dépose la demande, puis lit la réponse et reçoit les données ; sans relais, la demande s’écrit dans un fichier (« request ») à donner à l’autre appareil, et sa réponse se lit par --reponse, proposée puis validée : « accepted » ; « effect », key, le fichier tenait déjà ce jeu de données et n’en perd rien, ou join, il était vierge et prend l’identité du jeu ; « text » ; « kind », la nature sous laquelle ce fichier est entré, appareil, ou assistant pour un LLM, et « kindText », ce qu’il faut en faire ; et « toApproveAgain », ceux qui sont à approuver de nouveau. « relayRefused » : pourquoi l’adresse du relais que porte l’invitation est écartée — en http:// hors de cette machine, ou illisible. Un chemin où il n’y a pas encore de fichier, dans un dossier qui existe et ${LIEU.hors}, reçoit un jeu vierge, qui demande à entrer : c’est ainsi qu’un autre jeu s’ouvre à côté, un fichier par jeu. Un fichier qui tient un autre jeu refuse, code 1. Un LLM entre par un chemin neuf : un fichier qui porte déjà des données lui serait refusé. « name » : le nom sous lequel ce fichier se présente, null s’il n’en a pas. Une invitation d’une version de Tirelire où elle portait la clé se refuse : c’est l’autre appareil qui est à mettre à jour. Une invitation faite pour se relier en direct se lit comme une autre, sans s’y connecter, et se répond par fichier.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: `le fichier qui rejoint le jeu, ou à créer, ${LIEU.hors} ; un chemin relatif se lit depuis le dossier d’où la commande est appelée` },
      { forme: '--invitation <chemin>', dit: `le fichier qui porte l’invitation, ${LIEU.hors} ; jamais l’invitation elle-même` },
      { forme: '--nom <nom>', dit: 'avec --invitation : le nom sous lequel se présenter, que montre l’appareil qui approuve ; il reste celui de ce fichier, comme par la commande appareil' },
      { forme: '--sans-relais', dit: 'demander à entrer sans le relais que porte l’invitation, par des fichiers' },
      { forme: '--sortie <chemin>', dit: `sans relais : où écrire la demande, ${LIEU.hors} ; sans lui, <fichier.sqlite>.demande.txt` },
      { forme: '--reponse <chemin>', dit: `au lieu de --invitation : le fichier de la réponse à la demande en cours, ${LIEU.hors}` },
      { forme: '--annuler', dit: 'au lieu de --invitation : renoncer à la demande en cours ; le fichier est comme avant elle' },
      VALIDER,
    ],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou l’invitation est refusée, ou le fichier tient un autre jeu de données`, 2: `${SORTIES_ECRITURE[2]} ; ou l’invitation est introuvable ou ${LIEU.dans}, et n’est pas lue ; ou le fichier à créer est ${LIEU.dans}, ou son dossier n’existe pas` },
    fait: [verifierFichier, LedgerStore, deviceName, setDeviceName, coeur.readEntryInvitation, coeur.datasetEffect, coeur.requestEntry, coeur.entryRequestWarning, coeur.entryRequestText, coeur.currentEntryRequest, coeur.cancelEntryRequest, coeur.readEntryReply],
    propose: 'non — propose sans --valider ; avec, garde la demande ou la réponse à côté du fichier, et crée le fichier s’il n’existe pas ; --annuler ne se propose pas',
    lancer: demanderAEntrer,
  },
  {
    nom: 'synchroniser',
    portee: { hors: 'elle décrit l’instance et sort de la machine, vers le relais ; synchroniser se fait à l’écran Synchronisation' },
    rend:
      `les gestes « Synchroniser maintenant », « Activer ce relais » et « Changer d’adresse » de l’écran Synchronisation : lire ce que les autres appareils ont déposé au relais, l’écrire dans le fichier, puis y déposer ce qu’ils n’ont pas, chiffré avec la clé du jeu. Elle sort de la machine, vers le relais, et seulement validée. Elle ne sert que dans un groupe : inviter le commence, ou rejoindre y fait entrer ; des données reliées avant que les appareils s’approuvent la refusent, avec quoi faire. Proposée, elle ne fait partir aucune requête et n’écrit rien : « relay », l’adresse du relais ; « relayKept », celle que l’instance retient, null si elle n’en a pas ; « relayChanges », si c’en est une autre ; « warning », à montrer avant de valider : ce qui sera déposé et pour combien de temps, ce que le serveur voit et ne voit jamais ; « toDeposit », ce qu’il y a aujourd’hui à déposer : les lignes (« rows »), si une demande part (« request »), l’adresse de chaque annonce d’une clé remplacée (« keyNotices »), qui peut être celle d’un relais précédent, et la même chose en clair (« text ») ; « toReceive » : ce qui sera reçu s’écrira sans pouvoir se montrer d’avance ; « missing », si des données demandées manquent encore, et « missingText », ce qu’il faut en faire. Validée, elle fait l’échange, à l’heure où il se fait, et rend : « written », si ce qu’il a donné est écrit ; « completed », s’il a abouti, et sinon « problem », pourquoi ; « pushed », les lignes déposées ; « bundles », les paquets reçus ; « applied », les lignes mises à jour ; « conflicts », chaque ligne modifiée des deux côtés, comme recevoir-paquet la rend ; « clocksAhead », chaque appareil dont l’heure a 24 heures d’avance ou plus : l’instance (« site »), son nom s’il est connu (« name ») et son avance en jours entiers (« days ») ; « toKnow », les dépôts passés parce qu’illisibles et le dépôt trop récent, en clair ; « asking », les appareils dont une demande a été lue, avec leur nom s’il est connu : ils viennent d’arriver, ou il leur manquait des données ; « missing » et « missingText », comme ci-dessus ; « keyNoticesLeft », les relais où l’annonce d’une clé remplacée reste à faire ; ${DE_LLM_RENDU}. Le fichier n’est réécrit que si des lignes ont été reçues ou datées ; la clé, l’adresse, ce qui a été lu et déposé et le jour de la synchronisation (reglages) se gardent à côté. L’adresse donnée par --relais n’est retenue que si l’échange aboutit. Une redirection du relais ne se suit pas. Un seul appel fait tout ce qui attend : lire et déposer, finir une coupure, suivre une clé changée ailleurs, remettre une réponse, lire qui demande à entrer, et poursuivre la demande de ce fichier, qui reçoit ses données dans le même appel dès qu’elle est approuvée. La proposition dit alors « toSend », ce qui partira et à quelle adresse. Le résultat dit aussi : « entry », où en est la demande de ce fichier (« status » : waiting, approved, refused, closed), avec son nombre, et, approuvée, la nature sous laquelle ce fichier est entré (« kind » : appareil, ou assistant pour un LLM) et ce qu’il faut en faire (« kindText ») ; « askingToEnter », qui demande à entrer ici — « name », « kind », « number », « alreadyMember », « removed », « text » — ; « arrived », les membres entrés depuis qui se synchronisent pour la première fois, et, pour un appareil entré par une passkey sans que personne l’approuve, « enteredBy », elle (« id », « name ») ; « toApproveAgain », ceux qui sont à approuver de nouveau, par leurs noms ; « unknownAuthors », combien de dépôts d’un auteur inconnu ont été passés ; « repliesLeft », les réponses qui restent à remettre ; « cuts », les coupures qui ne sont pas finies, de qui et à quel relais ; « standing », ce qui tient l’instance hors du groupe.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier à synchroniser ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--relais <adresse>', dit: 'l’adresse du relais, en https://, ou en http:// sur cette machine ; sans elle, celle que l’instance retient. Elle n’est pas un secret, et l’utilisateur la choisit' },
      { forme: '--valider <proposition>', dit: 'fait l’échange que la commande a proposé sans lui (« proposal »), à relancer avec les mêmes arguments ; sans lui, rien ne part et rien ne s’écrit. Chaque synchronisation se valide' },
    ],
    sorties: {
      0: 'sans --valider : l’échange est proposé, rien n’est parti ni écrit ; avec : il a abouti',
      1: 'refusé, sans qu’aucune requête parte — le fichier ou ce qui décrit l’instance est refusé, aucun relais n’est retenu ni donné, ces données n’ont pas de groupe, ou leurs appareils sont d’abord à approuver, la clé a été remplacée, le fichier ne porte pas l’identité de son jeu, l’instance n’est plus dans son groupe, la proposition ne correspond plus — ; ou le relais n’a pas répondu, ou pas comme un relais, ou le salon est fermé et l’annonce de la clé remplacée n’y est plus (il faut alors une nouvelle invitation), sans que rien n’ait été reçu ni déposé : rien n’est écrit',
      2: 'la commande est mal appelée (une adresse de relais refusée comprise), ou un fichier ne se lit pas : rien n’est parti ni écrit',
      3: 'commencé sans aboutir : le relais a lâché, et ce qui a été reçu et déposé avant est écrit et rendu ; ou la clé a été remplacée, ou le salon est fermé : il faut une nouvelle invitation ; ou le fichier, ou ce qui décrit l’instance, a changé pendant l’échange ou ne s’écrit pas, et rien n’est écrit par-dessus. La synchronisation n’est pas datée ; relancer reprend',
    },
    fait: [
      verifierFichier, LedgerStore, relayAddress, setRelayAddress, relayDeclined, declineRelay, relayAddressProblem, relayWarning, hasDatasetKey, needsNewInvitation, relayRoomAt, coeur.keyId, depositsDue,
      pendingKeyNotices, awaitingRest, requestUnanswered, relaySync, coeur.announceKeyChange, coeur.delaiDuDepot, coeur.roomCursor, coeur.roomRestarted, coeur.lastDepositRead, coeur.openDeposits, coeur.openMessage,
      coeur.receiveDeposits, coeur.checkSyncFormat, coeur.isKeyReplacedMessage, coeur.nextDeposit, coeur.exportBundle, coeur.sealMessage, coeur.noteDeposit, skippedDepositsText, deviceName, noterSynchronisation,
      marqueDesDonnees, conflictName, conflictDifferences, todayISO, coeur.refuseBeforeGroup, coeur.syncGroup, coeur.groupSendings, coeur.entryPending, coeur.pursueEntryThroughRelay, coeur.serveEntryThroughRelay, coeur.pendingCuts, coeur.groupStanding, coeur.currentEntryRequest, coeur.forgetExpiredInvitation,
    ],
    sort: 'oui — propose sans --valider ; avec, passe par le relais, hors de la machine, puis écrit ce qu’elle a reçu',
    async lancer(args, io) {
      const lu = lireArguments(args, ['--relais', '--valider'], 'Donnez le chemin du fichier à synchroniser.');
      const valider = lu.options.get('--valider');
      const fixe = valider === undefined ? undefined : lireJeton(valider);
      const donne = relaisDonne(lu);
      const session = await ouvrirSession(lu.fichier!, io, fixe, false, () => Date.now());
      try {
        if (!coeur.currentEntryRequest(session.store)?.relay) exigerUnGroupe(session.store);
        return await synchroniserLeGroupe(session, donne, fixe, lu, io);
      } finally {
        session.store.close();
      }
    },
  },
  {
    nom: 'arreter-relais',
    portee: { hors: 'elle décrit l’instance ; arrêter le relais se fait à l’écran Synchronisation' },
    rend:
      'le geste « Arrêter le relais » de l’écran Synchronisation : l’instance oublie l’adresse du relais et retient le choix de s’en passer. Rien ne part, et rien ne s’écrit dans le fichier, donc rien ne se valide. Avec --effacer, le geste « Arrêter et effacer » : elle fait d’abord effacer au relais tout ce qu’il garde de ces données ; si une clé remplacée reste à annoncer, l’annonce, chiffrée, y part aussi, avec le nom de l’appareil ; cela sort de la machine, donc se propose, sans qu’aucune requête parte, puis se valide par --valider. « text » : ce que devient ce qui a été déposé, ou, proposé, ce que l’effacement entraîne et l’annonce qui part, à montrer avant de valider ; « keyNotices », s’il en reste : l’adresse de chaque annonce d’une clé remplacée, qui peut être celle d’un relais précédent ; dans un groupe, « cuts », s’il en reste : les coupures que l’effacement finit d’abord ; « relay » : l’adresse oubliée, null s’il n’y en avait pas ; avec --effacer, « erased » : si le relais a effacé — sinon, il est arrêté quand même, et ses dépôts s’effacent d’eux-mêmes ; « instance » : l’identité de l’instance. Pour en reprendre un : synchroniser, avec --relais.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier dont l’instance se passe de relais ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--effacer', dit: 'fait d’abord effacer au relais tout ce qu’il garde de ces données, pour tous les appareils, qui gardent les leurs' },
      { forme: '--valider <proposition>', dit: 'avec --effacer : fait ce que la commande a proposé sans lui (« proposal »), à relancer avec les mêmes arguments ; sans lui, rien ne part et le relais n’est pas arrêté' },
    ],
    sorties: {
      0: 'le relais est arrêté, qu’il ait effacé ou non ; avec --effacer, sans --valider : l’arrêt est proposé, rien n’est parti ni écrit',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé, ou le fichier ne porte pas l’identité de son jeu de données ; avec --effacer, aussi : aucun relais n’est retenu, le jeu n’a pas de clé, ou elle a été remplacée, ou la proposition ne correspond plus. Rien n’est parti ni écrit',
      2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit ; après --effacer validé, le message dit si le relais a effacé',
      3: 'avec --effacer : ce qui décrit l’instance, ou le fichier, a changé pendant que le relais effaçait ; rien n’est écrit par-dessus, le relais n’est pas arrêté, et le message dit s’il a effacé',
    },
    fait: [verifierFichier, LedgerStore, relayAddress, declineRelay, eraseRelayDeposits, relayStoppedText, hasDatasetKey, needsNewInvitation, relayAddressProblem, pendingKeyNotices],
    sort: 'non — avec --effacer, propose sans --valider ; avec, demande au relais, hors de la machine, d’effacer ce qu’il garde ; aucune donnée du fichier n’y part, seulement, s’il en reste, l’annonce chiffrée d’une clé remplacée',
    async lancer(args, io) {
      const lu = lireArguments(args, ['--valider'], 'Donnez le chemin du fichier dont arrêter le relais.', ['--effacer']);
      if (lu.options.has('--effacer')) return await arreterEtEffacer(lu, io);
      if (lu.options.has('--valider')) throw new MalAppelee('--valider ne va qu’avec --effacer : sans lui, arrêter le relais ne se propose pas.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        exigerLIdentite(session, lu.fichier!, 'Rien n’est changé.');
        const relay = relayAddress(store) ?? null;
        declineRelay(store);
        try {
          await enregistrerInstance(session);
        } catch (err) {
          throw new Arret(2, `Écriture impossible à côté de ${lu.fichier} : ${err instanceof Error ? err.message : String(err)}`);
        }
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, text: RELAY_STOPPED_TEXT, relay, instance: store.siteId }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'faire-paquet',
    portee: { hors: 'elle dépose un paquet des données ; l’échange par fichier se fait à l’écran Réglages' },
    rend:
      `le paquet de l’échange par fichier que fait Réglages, « Exporter un paquet », depuis l’instance de la ligne de commande : toutes les données, ou ce qu’une instance connue n’avait pas au dernier échange ; il est chiffré avec la clé du jeu de données et signé de cette instance : seul un membre du groupe le lit (commandes inviter et rejoindre) ; il porte l’identité du jeu de données, le nom de l’instance, si la commande appareil lui en a donné un, et l’heure de cet ordinateur : l’appareil qui le reçoit signale ainsi une heure de 24 heures ou plus en avance sur la sienne (#604). Il s’écrit dans le dossier du fichier, sous le nom que Réglages donne à ses paquets, ou au chemin donné, jamais ${LIEU.dans} ; rien ne s’écrit dans le fichier. « bundle » : le chemin du paquet ; « rows » : son nombre de lignes ; « instance » : l’identité de l’instance ; « knownPeers » : les instances connues.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier dont faire le paquet ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--pour <identité>', dit: 'seulement ce que cette instance connue n’avait pas au dernier échange ; sans lui, toutes les données. Un appareil qui n’a pas tout ce que ce paquet suppose connu le refuse : il lui faut un paquet de toutes les données' },
      { forme: '--sortie <chemin>', dit: `où écrire le paquet, ${LIEU.hors}, et ni sur le fichier ni sur ce qui décrit l’instance à côté ; sans lui, dans le dossier du fichier` },
    ],
    sorties: {
      0: 'le paquet est écrit',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé, ou le fichier ne porte pas l’identité de son jeu de données, ou l’instance n’a pas la clé du jeu, ou les appareils de ces données sont d’abord à approuver : rien n’est écrit',
      2: `la commande est mal appelée (une instance inconnue comprise), le chemin du paquet est ${LIEU.dans} ou désigne le fichier ou ce qui décrit l’instance, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit`,
    },
    fait: [verifierFichier, LedgerStore, makeBundleFile, sealMessage, exportBundleFor, knownPeers, bundleFileName, deviceName],
    async lancer(args, io) {
      const lu = lireArguments(args, ['--pour', '--sortie'], 'Donnez le chemin du fichier dont faire le paquet.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        exigerLIdentite(session, lu.fichier!, 'Aucun paquet n’est fait.');
        const pour = lu.options.get('--pour');
        const pairs = knownPeers(store);
        if (pour !== undefined && !pairs.some((p) => p.site === pour))
          throw new MalAppelee(`L’instance ${pour} n’est pas connue de la ligne de commande. ${pairs.length ? `Les instances connues : ${pairs.map((p) => p.site + (p.name ? ` (${p.name})` : '')).join(', ')}.` : 'Elle n’en connaît aucune : faites un paquet de toutes les données.'}`);
        const nom = deviceName(store);
        const sortie = lu.options.get('--sortie');
        const chemin = sortie !== undefined ? resolve(io.cwd, sortie) : join(dirname(session.chemin), bundleFileName(store.siteId, new Date(session.at)));
        await horsDuDepot(chemin);
        await pasSurLeFichier(chemin, session.chemin);
        if (!hasDatasetKey(store)) throw new Arret(1, REFUSAL_MESSAGES['sans-cle']);
        exigerUnGroupe(store);
        exigerDansLeGroupe(store, 'Aucun paquet n’est fait.');
        const paquet = await makeBundleFile(store, pour, nom);
        try {
          await writeFile(chemin, paquet.text);
          await enregistrerInstance(session);
        } catch (err) {
          throw new Arret(2, `Écriture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
        }
        io.sortie(
          JSON.stringify(
            { source: { file: lu.fichier }, bundle: chemin, rows: paquet.rows, instance: store.siteId, ...(nom ? { name: nom } : {}), ...(pour ? { for: pour } : {}), format: ENVELOPE_FORMAT, version: coeur.SIGNED_ENVELOPE_VERSION, knownPeers: pairs.map(({ site, name, at }) => ({ site, ...(name ? { name } : {}), at })) },
            null,
            2,
          ),
        );
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'recevoir-paquet',
    portee: { hors: 'elle demande un paquet, un autre fichier de l’utilisateur ; l’échange par fichier se fait à l’écran Réglages' },
    rend:
      `l’application au fichier d’un paquet que l’application a exporté (Réglages, « Exporter un paquet »), comme « Importer un paquet… » : « bundle », d’où il vient ; « applied », les lignes qui s’appliquent ; « ignored », celles déjà connues ; « stale », celles plus anciennes que celles du fichier ; « conflicts », chaque ligne modifiée des deux côtés, comme l’application la montre — sa table, son identifiant, son nom, la version retenue (« kept »), l’écartée (« discarded ») et ce qui les distingue (« differences » : « deleted », la ligne supprimée d’un côté ; « columns », chaque colonne qui diffère) ; « clockAhead », seulement si l’heure de l’instance du paquet avait, quand elle l’a fait, 24 heures d’avance ou plus sur celle de cet ordinateur (#604) : l’instance (« site »), son nom s’il est connu (« name ») et son avance en jours entiers (« days »), comme l’application le signale ; ${DE_LLM_RENDU}. Le paquet s’ouvre avec la clé du jeu de données : sans elle, avec une autre, ou abîmé, il se refuse, code 1, en disant quoi faire ; un paquet qui suppose connues des données que le fichier n’a pas se refuse de même, sans rien écrire : il faut un paquet de toutes les données ; l’identité d’un jeu ne se prend que par une invitation (commande rejoindre). Dans un groupe, seul le paquet d’un membre se lit ; s’il apprend une radiation à l’instance, ou qu’elle en sait une qu’il ignore, la clé change (« keyChanged », et « text » dit la suite). Ensuite, la ligne de commande connaît l’instance du paquet, et sa dernière synchronisation se date de ce jour, par paquet.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier où écrire ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--paquet <paquet.json>', dit: 'le paquet que l’application a exporté' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, receiveBundleFile, openMessage, checkBundle, importBundle, noterSynchronisation, rowName, conflictName, conflictDifferences],
    ecrit: { essai: async (dossier) => ['--paquet', await paquetEssai(dossier)] },
    lancer: ecriture(['--paquet'], async ({ store, lu, io, session }) => {
      const p = lu.options.get('--paquet');
      if (p === undefined) throw new MalAppelee('Donnez le paquet à recevoir : --paquet <paquet.json>.');
      let texte: string;
      try {
        texte = await readFile(resolve(io.cwd, p), 'utf8');
      } catch (err) {
        throw new Arret(2, `Lecture impossible de ${p} : ${err instanceof Error ? err.message : String(err)}`);
      }
      exigerUnGroupe(store);
      exigerDansLeGroupe(store, 'Rien n’a été écrit.');
      const cle = tientUnGroupe(store) ? keyId(store) : undefined;
      const r = await receiveBundleFile(store, texte);
      // Une radiation que le paquet apprend fait changer la clé, tirée au sort (#923).
      session.cleNeuve = cle !== undefined && keyId(store) !== cle;
      noterSynchronisation(store, { date: todayISO(), moyen: 'paquet' });
      return { bundle: { file: p, site: r.site, ...(r.name ? { name: r.name } : {}) }, applied: r.applied, ignored: r.ignored, stale: r.stale, conflicts: r.conflicts.map(conflitRendu), ...deLlmRendu(store, r), ...(r.clockAhead ? { clockAhead: r.clockAhead } : {}),
        ...(session.cleNeuve ? { keyChanged: true, text: `Ce paquet et la liste d’ici ne s’accordaient pas sur un radié : la clé change, pour qu’il ne l’ait plus. ${coeur.cutNextText(store)}`, cuts: coupures(store) } : {}) };
    }),
  },
  // ── Le groupe : la liste, approuver, radier, la clé changée (#941) ──
  {
    nom: 'groupe',
    portee: { hors: 'elle décrit l’instance et les appareils de l’utilisateur, pas ses données' },
    rend:
      `le groupe des appareils de ces données, tel que l’instance de la ligne de commande le connaît ; elle n’écrit et n’envoie rien. « members » : chaque membre, le plus ancien d’abord, ou null si ces données n’ont pas de groupe — « id », de quoi le désigner (radier) ; « name » ; « kind », sa nature : appareil, assistant, qui désigne un LLM, ou passkey ; « here », si c’est cette instance ; « enteredOn », le jour de son entrée ; « started », s’il a commencé le groupe, ou « enteredBy », qui l’a fait entrer (« id », et « name » s’il est connu) ; « lastSeen », son dernier passage connu, l’heure d’envoi du dernier message de lui que cette instance a lu, null si elle n’en a jamais lu, et « lastSeenText », la même chose en clair. Un membre peut servir encore sans que cette instance l’ait lu. Une passkey fait entrer un appareil sans que personne l’approuve : l’appareil qu’elle a fait entrer la porte dans « enteredBy », et « letIn » dit, d’elle, les membres d’aujourd’hui qu’elle a fait entrer (« id », « name »). « invitation » : l’invitation en cours ou la dernière, null s’il n’y en a pas — « status », « until », jusqu’à quand elle vaut, « relay », « asking », qui demande à entrer, comme synchroniser le rend, et « text », ce qu’il faut faire quand elle n’approuve plus rien. « request » : la demande d’entrer que fait ce fichier, null s’il n’en fait pas — « number », le nombre à comparer, « host », qui a invité, « relay », « since », et « text » si elle est restée sans réponse. « repliesLeft » : les réponses qui restent à remettre. ${COUPURES_RENDUES}. « standing » : ce qui tient l’instance hors du groupe, et ce qu’elle attend (« status », « text »), null si elle en est. Ce qu’un LLM a changé se lit par changements-llm.`,
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier du jeu dont lire le groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: { ...SORTIES_LECTURE, 1: 'le fichier, ou ce qui décrit l’instance, est refusé, sur la sortie d’erreur, et rien d’autre' },
    fait: [verifierFichier, LedgerStore, coeur.groupView, coeur.memberList, coeur.groupStanding, coeur.pendingCuts, coeur.pendingReplies, coeur.currentInvitation, coeur.currentEntryRequest, coeur.memberName, coeur.entryAskingText],
    async lancer(args, io) {
      const lu = lireArguments(args, [], 'Donnez le chemin du fichier à lire.');
      const session = await ouvrirSession(lu.fichier!, io, undefined, false, undefined, true);
      const { store } = session;
      try {
        const { members, invitation, request, standing } = coeur.groupView(store);
        io.sortie(
          JSON.stringify(
            {
              source: { file: lu.fichier },
              members: members?.map(({ lastSeen, ...m }) => ({
                ...m, lastSeen: lastSeen === undefined ? null : heureRendue(lastSeen),
                lastSeenText: m.here ? 'Cette instance.' : m.letIn ? 'Une passkey ne se synchronise pas : elle fait entrer des appareils.' : lastSeen === undefined ? 'Jamais lu par cette instance.' : `Dernier message lu : envoyé le ${new Date(lastSeen).toLocaleDateString('fr-FR')} à ${heureDite(lastSeen)}.`,
              })) ?? null,
              ...(members ? {} : { text: SANS_GROUPE }),
              invitation: invitation
                ? { status: invitation.status, ...(invitation.until ? { until: heureRendue(invitation.until) } : {}), ...(invitation.relay ? { relay: invitation.relay } : {}), ...(invitation.text ? { text: invitation.text } : {}), ...(invitation.asking ? { asking: demandeurRendu(invitation) } : {}) }
                : null,
              request: request ? { number: request.number ?? null, ...(request.host ? { host: request.host } : {}), ...(request.relay ? { relay: request.relay } : {}), since: heureRendue(request.at), ...(request.text ? { text: request.text } : {}) } : null,
              repliesLeft: reponsesRendues(store),
              cuts: coupures(store),
              standing: standing ? { status: standing.status, text: standing.text } : null,
              instance: session.neuve ? null : store.siteId,
            },
            null,
            2,
          ),
        );
        return 0;
      } finally {
        store.close();
      }
    },
  },
  ...([true, false] as const).map((approuver): Commande => ({
    nom: approuver ? 'approuver' : 'refuser',
    portee: { hors: 'elle décide qui entre dans le groupe des appareils ; seul l’utilisateur le fait' },
    rend: approuver
      ? 'l’entrée d’un appareil ou d’un LLM dans le groupe, approuvée. Proposée, elle montre qui demande (« asking ») : « name », son nom ou « un appareil sans nom », « kind », la nature qu’il aura, que l’invitation a fixée — appareil, ou assistant pour un LLM —, « number », son nombre de huit chiffres, « alreadyMember », sa nature s’il est déjà membre, « removed », s’il a été radié, et « text » : l’utilisateur n’approuve que si l’autre appareil montre le même nombre, ce que la commande ne peut pas vérifier. Ce qui se valide est cette demande, et aucune autre. Validée, le demandeur est aussitôt dans la liste ; la réponse part par le relais à la prochaine synchronisation, si la demande en vient (« relay »), sinon elle s’écrit dans un fichier (« reply »), que lui seul peut ouvrir ; « next », ce qui reste à faire. Deux demandeurs, un radié ou une invitation finie : rien ne s’approuve, et le message dit quoi faire. Rien n’est envoyé.'
      : 'le refus d’un appareil qui demande à entrer dans le groupe : proposée, elle le montre comme approuver ; validée, rien ne lui est donné, l’invitation ne sert plus, et la réponse suit la même voie. Rien n’est envoyé.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--demande <chemin>', dit: `le fichier qui porte la demande que rend l’autre appareil, ${LIEU.hors} ; sans lui, celle que synchroniser a lue au relais` },
      { forme: '--sortie <chemin>', dit: `écrire la réponse dans ce fichier, ${LIEU.hors}, même si la demande vient du relais ; sans lui, une réponse à remettre par fichier s’écrit dans <fichier.sqlite>.reponse.txt` },
      VALIDER_ICI,
    ],
    sorties: { ...SORTIES_DU_GROUPE, 1: `${SORTIES_DU_GROUPE[1]} ; ou personne ne demande, ou cette demande ne peut pas ${approuver ? 's’approuver' : 'se refuser'}` },
    fait: [verifierFichier, LedgerStore, coeur.currentInvitation, coeur.readEntryRequest, coeur.entryAskingText, approuver ? coeur.approveEntry : coeur.refuseEntry, coeur.peutInviter, coeur.pendingReplies, coeur.entryReplyText],
    propose: approuver ? 'non — propose sans --valider ; avec, garde à côté du fichier l’entrée et la réponse' : 'non — propose sans --valider ; avec, garde à côté du fichier la réponse',
    lancer: repondre(approuver),
  })),
  {
    nom: 'remettre-reponse',
    portee: { hors: 'elle écrit une réponse à un appareil qui demande à entrer dans le groupe' },
    rend: 'une réponse déjà donnée et pas encore remise (« repliesLeft » de la commande groupe), écrite dans un fichier : quand son fichier n’a pas pu s’écrire, ou que le relais où elle devait partir ne répond plus. Elle ne redonne pas une réponse déjà écrite ou partie. « reply » : le chemin du fichier ; « name » : à qui elle est ; « approved » : si c’est un accord.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--pour <id>', dit: 'à qui est la réponse, par l’« id » que rend la commande groupe ; sans lui, la dernière donnée' },
      { forme: '--sortie <chemin>', dit: `où écrire la réponse, ${LIEU.hors} ; sans lui, <fichier.sqlite>.reponse.txt` },
    ],
    sorties: { ...SORTIES_DU_GROUPE, 0: 'la réponse est écrite', 1: `${SORTIES_DU_GROUPE[1]} ; ou aucune réponse n’est à remettre` },
    fait: [verifierFichier, LedgerStore, coeur.pendingEntryReplies, coeur.entryReplyText],
    lancer: gesteDuGroupe('remettre-reponse', 'Donnez le chemin du fichier du groupe.', ['--pour', '--sortie'], [], async ({ store, lu, io, session }) => {
      if (!tientUnGroupe(store)) throw new Arret(1, SANS_GROUPE);
      exigerDansLeGroupe(store, 'Rien n’a été écrit.');
      const pour = lu.options.get('--pour');
      const due = coeur.pendingEntryReplies(store).filter((r) => pour === undefined || r.id === pour).at(-1);
      if (!due) throw new Arret(1, 'Aucune réponse n’est à remettre. Rien n’a été écrit.');
      const chemin = await cheminDuTexte(lu, io, session, 'reponse', 'la réponse', 'une réponse porte la clé des données, fermée pour l’autre appareil');
      return {
        aussitot: true,
        async faire() {
          const { name, accepted } = await donnerLaReponse(session, chemin, due.id);
          return { reply: chemin, name: coeur.memberName(name), approved: accepted, next: 'Donnez ce fichier à l’autre appareil (rejoindre --reponse). Lui seul peut l’ouvrir.' };
        },
      };
    }),
  },
  {
    nom: 'radier',
    portee: { hors: 'elle écarte un membre du groupe des appareils ; seul l’utilisateur le fait' },
    rend:
      `la radiation d’un ou de plusieurs membres du groupe. Proposée : « removes », ceux qui le seraient (« id », « name », « kind ») ; « enteredThrough », ceux qu’ils ont fait entrer, de proche en proche, et qui restent dans le groupe si on ne les donne pas aussi ; « text », ce que radier fait et ce qu’il ne reprend pas, à montrer avant de valider ; d’un LLM, ce qu’il a écrit reste, et peut se défaire par revenir-en-arriere, avant comme après ; « passkeys », quand un appareil est radié, celles du groupe qui restent (« id », « name »), par lesquelles il peut rentrer s’il en porte une. Une passkey se radie comme un autre membre, et ne fait plus entrer personne. Validée, elle vaut ici aussitôt — la liste les dit radiés et la clé change —, sans rien envoyer : « next » dit que c’est synchroniser qui coupe au relais ou, sans relais, que chacun l’apprendra à son prochain échange ; ${COUPURES_RENDUES}. Ceux qui restent n’ont rien à refaire. La clé ne paraît dans rien de ce que rend la commande.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--membres <id,id>', dit: 'les membres à radier, par l’« id » que rend la commande groupe, séparés par des virgules' },
      VALIDER_ICI,
    ],
    sorties: { ...SORTIES_DU_GROUPE, 1: `${SORTIES_DU_GROUPE[1]} ; ou un « id » n’est pas celui d’un membre, est celui de cette instance, ou tous sont déjà radiés` },
    fait: [verifierFichier, LedgerStore, coeur.memberList, coeur.enteredThroughMembers, coeur.removeMembers, coeur.removalWarning, coeur.cutNextText, coeur.pendingCuts, coeur.groupStanding, coeur.instanceIdentity],
    propose: 'non — propose sans --valider ; avec, garde à côté du fichier la liste et la clé neuve',
    lancer: gesteDuGroupe('radier', 'Donnez le chemin du fichier du groupe où radier.', ['--membres'], [], async ({ store, lu, session }) => {
      const ids = (lu.options.get('--membres') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      if (!ids.length) throw new MalAppelee('Donnez les membres à radier : --membres <id,id>, les « id » que rend la commande groupe.');
      if (!tientUnGroupe(store)) throw new Arret(1, `${coeur.groupNeededText(store) ?? SANS_GROUPE} Personne n’est à radier.`);
      const membres = coeur.memberList(store)!.members;
      const autres = coeur.enteredThroughMembers(store, ids);
      const { removed } = coeur.removeMembers(store, ids);
      if (!removed.length) throw new Arret(1, 'Ces membres sont déjà radiés : rien ne change.');
      const vue = (l: ReadonlyArray<{ id: string; name: string }>) => l.map(({ id, name }) => {
        const { kind } = membres.find((m) => m.id === id)!;
        return { id, name: coeur.memberName(name, kind), kind };
      });
      const [removes, enteredThrough] = [vue(removed), vue(autres)];
      const relay = relayAddress(store);
      const duGroupe = vue(membres.filter((m) => m.kind === 'passkey'));
      const passkeys = removes.some((m) => m.kind === 'appareil') ? duGroupe.filter((p) => !removes.some((m) => m.id === p.id)).map(({ id, name }) => ({ id, name })) : [];
      return {
        montre: { removes, enteredThrough, ...(passkeys.length ? { passkeys } : {}), text: coeur.removalWarning(removes, enteredThrough, duGroupe), ...(relay ? { relay } : {}) },
        async faire() {
          await garderLInstance(session);
          return { removes, enteredThrough, text: `${removes.map((m) => `« ${m.name} »`).join(', ')} : radié${removes.every((m) => m.kind === 'passkey') ? 'e' : ''}${removes.length > 1 ? 's' : ''}. La clé a changé.`, next: coeur.cutNextText(store), cuts: coupures(store) };
        },
      };
    }),
  },
  // ── Ce qu'un LLM a changé, et y revenir (#926) ──
  {
    nom: 'changements-llm',
    portee: { hors: 'elle décrit le groupe des appareils ; ce qu’un LLM du groupe a changé se lit à l’écran Synchronisation' },
    rend:
      `ce que chaque LLM du groupe, encore là ou radié, a changé et que personne n’a récrit depuis, comme « Ce qu’il a changé » de l’écran Synchronisation ; elle n’écrit et n’envoie rien. « keptDays », combien de jours se garde ce qu’un LLM a remplacé. « llms » : pour chacun, « id », de quoi le désigner (revenir-en-arriere) ; « name » ; « removed », s’il n’est plus du groupe ; « count », combien de lignes ; « lastDay », le jour de la dernière, null s’il n’y en a pas ; « oldest », le jour le plus ancien jusqu’où l’on peut revenir, null quand rien ne se défait ; et « lines » : pour chaque ligne, sa table (« table »), son identifiant (« id »), son nom (« name »), le jour de son dernier changement (« day »), ses valeurs d’aujourd’hui telles que le fichier les garde (« now ») et celles d’avant lui (« before » : null, elle n’existait pas ; « beforeLost » vrai, elles ne sont plus gardées ou ne sont jamais arrivées ici), et ce qui les distingue, « change » (added, modified, deleted, restored) et chaque colonne qui change, avec sa valeur avant (« before ») et après (« after »), sous « columns ». Une ventilation se dit une fois, sous la table sub_operations : « id » est alors celui de l’opération, « level » la part qui la contient, null au premier niveau, et « parts » dit chacune de ses parts. « waiting » : les LLM dont des écritures attendent des données qui manquent ici.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--llm <id>', dit: 'ce LLM seulement, par son « id » ; sans lui, tous' },
    ],
    sorties: { ...SORTIES_LECTURE, 1: 'le fichier, ou ce qui décrit l’instance, est refusé ; ou l’instance n’est pas un appareil de confiance d’un groupe — sans groupe, radiée, ou elle-même un LLM —, et le message le dit ; ou ce LLM n’est pas connu' },
    fait: [verifierFichier, LedgerStore, coeur.refuseRollback, coeur.assistantChanges, coeur.llmChangeSummary, coeur.readChange, coeur.memberName, coeur.groupView, coeur.llmWaitingText, rowName],
    async lancer(args, io) {
      const lu = lireArguments(args, ['--llm'], 'Donnez le chemin du fichier à lire.');
      const session = await ouvrirSession(lu.fichier!, io, undefined, false, undefined, true);
      const { store } = session;
      try {
        coeur.refuseRollback(store);
        const seul = lu.options.get('--llm');
        const tous = coeur.assistantChanges(store).filter((a) => seul === undefined || a.id === seul);
        if (seul !== undefined && !tous.length) throw new Arret(1, 'Ce LLM n’est pas connu de cet appareil : sans --llm, la commande les rend tous, avec leur « id ».');
        const llms = tous.map((a) => {
          const { lines: count, lastDay } = coeur.llmChangeSummary(a);
          return { id: a.id, name: coeur.memberName(a.name, 'assistant'), removed: a.gone === true, count, lastDay: lastDay ?? null, oldest: a.oldest ?? null, lines: a.lines.map((l) => ({ ...ligneDeLlm(store, l), day: l.day, ...('before' in l ? { before: l.before } : { beforeLost: true }), now: l.now, ...coeur.readChange(l.table, l.before, l.now) })) };
        });
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, keptDays: coeur.KEPT_DAYS, llms, waiting: deLlmRendu(store, {}).llmWaiting }, null, 2));
        return 0;
      } catch (err) {
        if (err instanceof FormatRefused) throw new Arret(1, err.message);
        throw err;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'revenir-en-arriere',
    portee: { hors: 'elle défait ce qu’un LLM du groupe a écrit ; seul l’utilisateur le fait, à l’écran Synchronisation' },
    rend:
      'le geste « Revenir en arrière » de l’écran Synchronisation : défaire ce qu’un LLM du groupe, encore là ou radié, a changé, en tout ou depuis un jour. Proposée, elle montre « llm » (« id », « name », « removed ») ; « since », le jour, null pour tout ; « oldest », le plus ancien possible ; « restored », ce qui sera remis, avec la version d’aujourd’hui (« now ») et celle qui revient (« back ») ; « deletedLines », ce qui sera retiré ; « kept », ce qui restera, chaque ligne avec sa raison (« reason », et « text » en clair) ; « counts », leurs nombres ; « limits », ce que le retour ne défait pas ; et « advice », ce qui est à faire d’abord. Montre tout cela avant de valider : un retour ne s’annule pas. Quand rien n’est à défaire, « proposal » est null et « text » le dit. Validée, elle écrit exactement ce qui était proposé, d’un trait, ou rien, code 1, si les données ont changé ; « next » dit la suite. Rien n’est envoyé : les autres appareils l’auront par synchroniser, ou par un paquet.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--llm <id>', dit: 'le LLM sur lequel revenir, par l’« id » que rend changements-llm' },
      { forme: '--depuis <AAAA-MM-JJ>', dit: 'seulement ce qu’il a changé depuis ce jour, compris, à l’heure de cet ordinateur ; sans lui, tout' },
      VALIDER,
    ],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou l’instance n’est pas un appareil de confiance d’un groupe — sans groupe, radiée, ou elle-même un LLM —, ou ce LLM n’est pas connu, ou rien n’est à défaire` },
    fait: [verifierFichier, LedgerStore, coeur.refuseRollback, coeur.assistantChanges, coeur.planRollback, coeur.rollBack, coeur.rollbackIsEmpty, coeur.rollbackEmptyText, coeur.memberName, rowName],
    ecrit: { essai: retourEssai },
    lancer: ecriture(['--llm', '--depuis'], ({ store, lu, session }) => {
      coeur.refuseRollback(store);
      const id = requis(lu, '--llm', 'le LLM sur lequel revenir');
      const llm = coeur.assistantChanges(store).find((a) => a.id === id);
      if (!llm) throw new Arret(1, 'Ce LLM n’est pas connu de cet appareil : changements-llm les rend tous, avec leur « id ». Rien n’a été écrit.');
      const since = lu.options.has('--depuis') ? lireDate(lu, '--depuis', todayISO()) : undefined;
      const plan = coeur.planRollback(store, { assistant: id, ...(since ? { since } : {}) });
      const vide = coeur.rollbackIsEmpty(plan);
      if (vide) session.sansObjet = coeur.rollbackEmptyText(plan);
      const restored = plan.restored.map(({ now, back, ...l }) => ({ ...ligneDeLlm(store, { ...l, now }), now, back }));
      const deletedLines = plan.removed.map(({ now, ...l }) => ({ ...ligneDeLlm(store, { ...l, now }), now }));
      const kept = plan.kept.map(({ now, reason, text, ...l }) => ({ ...ligneDeLlm(store, { ...l, now }), now, reason, text }));
      if (!vide && !coeur.rollBack(store, plan).done) throw new Arret(1, 'Les données ont changé pendant la commande : relancez-la. Rien n’a été écrit.');
      return {
        llm: { id, name: coeur.memberName(llm.name, 'assistant'), removed: llm.gone === true }, since: since ?? null, oldest: llm.oldest ?? null,
        counts: { restored: restored.length, deletedLines: deletedLines.length, kept: kept.length }, restored, deletedLines, kept,
        ...(vide ? { text: session.sansObjet } : { limits: coeur.ROLLBACK_LIMITS, advice: [coeur.ROLLBACK_SYNC_FIRST, ...(llm.gone ? [] : [coeur.ROLLBACK_STILL_THERE])], next: `${coeur.ROLLBACK_NEXT}${llm.gone ? '' : ' Ce LLM est encore autorisé : radier l’écarte.'}` }),
      };
    }),
  },
  {
    nom: 'annoncer-cle',
    portee: { hors: 'elle écrit l’annonce d’une clé changée, pour un autre appareil' },
    rend: 'l’annonce de la clé en service, écrite dans un fichier à donner aux appareils du groupe qui ne se synchronisent pas par un relais : elle leur porte la nouvelle clé, fermée pour chacun, et apprend à un radié qu’il l’est. Elle se lit par suivre-cle. La même vaut pour tous ; elle ne se donne qu’à eux. « announcement » : le chemin du fichier. Rien n’est envoyé, et rien ne change ici.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--sortie <chemin>', dit: `où écrire l’annonce, ${LIEU.hors} ; sans lui, <fichier.sqlite>.annonce.txt` },
    ],
    sorties: { ...SORTIES_DU_GROUPE, 0: 'l’annonce est écrite', 1: `${SORTIES_DU_GROUPE[1]} ; ou la clé n’a jamais changé` },
    fait: [verifierFichier, LedgerStore, coeur.keyAnnouncementText, coeur.groupStanding],
    lancer: gesteDuGroupe('annoncer-cle', 'Donnez le chemin du fichier du groupe.', ['--sortie'], [], async ({ store, lu, io, session }) => {
      if (!tientUnGroupe(store)) throw new Arret(1, SANS_GROUPE);
      exigerDansLeGroupe(store, 'Rien n’a été écrit.');
      const texte = await coeur.keyAnnouncementText(store);
      const chemin = await cheminDuTexte(lu, io, session, 'annonce', 'l’annonce', 'une annonce porte la clé des données, fermée pour chaque membre');
      return {
        aussitot: true,
        async faire() {
          await ecrireLeTexte(chemin, texte, 'Rien n’a changé : relancez avec un autre chemin.');
          return { announcement: chemin, next: 'Donnez ce fichier à chaque appareil du groupe (suivre-cle --annonce), puis échangez un paquet dans chaque sens (faire-paquet, recevoir-paquet).' };
        },
      };
    }),
  },
  {
    nom: 'suivre-cle',
    portee: { hors: 'elle prend la clé changée sur un autre appareil' },
    rend: 'la clé changée sur un autre appareil, prise d’après l’annonce qu’il a écrite (annoncer-cle), sans invitation ni approbation. « outcome » : followed, l’instance prend la nouvelle clé et la liste ; known, elle les avait déjà, et rien ne change ; removed, l’annonce lui apprend qu’elle a été radiée ; « text », la même chose en clair ; « toApproveAgain » : ceux qui sont à approuver de nouveau, par leurs noms. Les données ne changent pas, et rien n’est envoyé.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier du groupe ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--annonce <chemin>', dit: `le fichier de l’annonce, ${LIEU.hors}` },
      VALIDER_ICI,
    ],
    sorties: { ...SORTIES_DU_GROUPE, 1: `${SORTIES_DU_GROUPE[1]} ; ou l’annonce est refusée : elle n’est pas pour cet appareil, ou ne vient pas d’un appareil du groupe` },
    fait: [verifierFichier, LedgerStore, coeur.readKeyAnnouncement, coeur.groupStanding],
    propose: 'non — propose sans --valider ; avec, garde à côté du fichier la liste et la nouvelle clé',
    lancer: gesteDuGroupe('suivre-cle', 'Donnez le chemin du fichier du groupe.', ['--annonce'], [], async ({ store, lu, io, session }) => {
      if (!lu.options.has('--annonce')) throw new MalAppelee('Donnez le fichier de l’annonce : --annonce <chemin>.');
      if (!tientUnGroupe(store)) throw new Arret(1, SANS_GROUPE);
      const texte = await lireLeTexte(lu, io, '--annonce', 'une annonce porte la clé des données, fermée pour chaque membre');
      const { outcome, standing, toApproveAgain = [] } = await coeur.readKeyAnnouncement(store, texte);
      const rendu = {
        outcome, toApproveAgain: toApproveAgain.map((n) => n || 'un appareil sans nom'),
        text: standing?.text ?? (outcome === 'known' ? 'Cet appareil a déjà cette clé, ou une plus récente : rien ne change.' : 'Cet appareil prend la nouvelle clé et la liste du groupe. Il n’a rien d’autre à faire.'),
        ...(standing ? { standing: { status: standing.status, text: standing.text } } : {}),
      };
      return {
        montre: rendu,
        vu: empreinte(texte),
        async faire() {
          await garderLInstance(session);
          return rendu;
        },
      };
    }),
  },
  // ── Réglages : régler, sauvegarder, remplacer les données (#561) ──
  {
    nom: 'reglages',
    portee: { hors: 'elle décrit l’appareil, avec ses sauvegardes et ses synchronisations ; le jour de début de période et le coussin se lisent par la commande budget' },
    rend:
      'ce que l’écran Réglages et le signal de l’accueil montrent des données, pour l’instance de la ligne de commande, au jour de la machine (« today »). « settings » : le jour de début de la période budgétaire (« periodStartDay »), le coussin du compte principal (« principalCushion ») et le pas d’arrondi des ordres permanents (« orderRounding ») ; « lastBackup » : le jour de la dernière sauvegarde, ou « jamais » ; « lastSync » : le jour (« date ») et le moyen (« means » : paquet, relais, direct) de la dernière synchronisation, ou « jamais » ; « backupReminder » : s’il faut rappeler de sauvegarder (« remind »), et pourquoi (« reason » : jamais, aucune copie encore ; changees, des données changées depuis une copie qui date de plus d’une période budgétaire ; « text », la raison en clair) ; « beta » : vrai tant que la version est une bêta, où la version suivante ouvre un fichier d’aujourd’hui, mais une version plus lointaine peut le refuser ; « instance » : l’identité de l’instance, null tant qu’elle n’existe pas, ou quand le fichier n’est plus tel qu’elle l’a laissé : la prochaine écriture en donnera une nouvelle. Ces dates sont celles de la ligne de commande, pas celles de l’application. Cette lecture n’écrit rien.',
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier à lire ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: { ...SORTIES_LECTURE, 1: 'le fichier, ou ce qui décrit l’instance, est refusé, sur la sortie d’erreur, et rien d’autre' },
    fait: [verifierFichier, LedgerStore, lireSauvegarde, lireSynchronisation, marqueDesDonnees, sauvegardeARappeler, raisonDuRappel],
    async lancer(args, io) {
      const lu = lireArguments(args, [], 'Donnez le chemin du fichier à lire.');
      const session = await ouvrirSession(lu.fichier!, io, undefined, false, undefined, true);
      const { store } = session;
      try {
        const today = todayISO();
        const { periodStartDay, principalCushion, orderRounding } = store.readSettings();
        const derniere = lireSauvegarde(store);
        const sync = lireSynchronisation(store);
        const etatDesDonnees = { derniere, marque: await marqueDeLaSession(session), aujourdhui: today, debutPeriode: periodStartDay };
        const raison = raisonDuRappel(etatDesDonnees);
        const rendu = {
          source: { file: lu.fichier },
          today,
          settings: { periodStartDay, principalCushion, orderRounding },
          lastBackup: derniere?.date ?? 'jamais',
          lastSync: sync ? { date: sync.date, means: sync.moyen } : 'jamais',
          backupReminder: { remind: sauvegardeARappeler(etatDesDonnees), ...(raison ? { reason: raison, text: TEXTE_DU_RAPPEL[raison] } : {}) },
          beta: BETA,
          instance: session.neuve ? null : store.siteId,
        };
        io.sortie(JSON.stringify(rendu, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'regler',
    portee: { dit: 'Change le jour de début de période, le coussin ou le pas d’arrondi des ordres' },
    rend:
      'les réglages de l’écran Réglages, un ou plusieurs à la fois, avec ses bornes et ses refus : un jour hors de 1 à 31 se ramène à la borne ; un montant qui n’est pas en centimes entiers, un coussin négatif et un pas d’arrondi négatif sont refusés, et rien n’est alors écrit. « settings » : chaque réglage qui change (« setting » : periodStartDay, principalCushion, orderRounding), avec sa valeur avant (« before ») et après (« after »), le jour tel qu’il est ramené. Une valeur égale à l’actuelle n’écrit rien ; si rien ne change, la commande le dit et sort avec le code 1.',
    arguments: [
      FICHIER_ECRIT,
      { forme: '--jour <1-31>', dit: 'le jour du mois où commence la période budgétaire ; 1, le mois calendaire' },
      { forme: '--coussin <centimes>', dit: 'le coussin du compte principal' },
      { forme: '--arrondi <centimes>', dit: 'le pas d’arrondi des ordres permanents ; 0, au centime près' },
      VALIDER,
    ],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou une valeur est refusée, ou rien ne change` },
    fait: [verifierFichier, LedgerStore, regler],
    ecrit: { essai: async () => ['--jour', '12'] },
    lancer: ecriture(
      ['--jour', '--coussin', '--arrondi'],
      ({ store, lu }) => {
        const demande: DemandeDeReglages = {};
        for (const [option, cle] of OPTIONS_REGLAGES) {
          const v = lu.options.get(option);
          if (v !== undefined) demande[cle] = /^[+-]?\d+$/.test(v) ? Number(v) : undefined;
        }
        const r = regler({ settings: store.readSettings(), setSetting: (k, v) => store.setSetting(k, v) }, demande);
        if (!r.ok) refuser(r.message);
        if (!r.changes.length) throw new Arret(1, 'Ce geste ne change rien : rien n’a été écrit.');
        return { settings: r.changes };
      },
      [],
      {
        avant(lu) {
          if (!OPTIONS_REGLAGES.some(([option]) => lu.options.has(option))) throw new MalAppelee('Donnez au moins un réglage : --jour, --coussin ou --arrondi.');
        },
      },
    ),
  },
  {
    nom: 'sauvegarder',
    portee: { hors: 'elle dépose une copie des données ; la sauvegarde se fait à l’écran Réglages' },
    rend:
      `une copie du fichier, identique à l’octet près : c’est la sauvegarde, en clair, là où « Enregistrer une copie » de l’écran Réglages la chiffre ; elle porte les données. Elle s’écrit dans le dossier du fichier, sous le nom que l’application donne à sa copie, au jour de la machine — suivi d’un numéro si un autre fichier le porte déjà —, ou au chemin donné ; jamais ${LIEU.dans}. Rien ne s’écrit dans le fichier ; la sauvegarde se date à côté, dans ce qui décrit l’instance, et le rappel disparaît (reglages). « copy » : le chemin de la copie ; « backupDate » : le jour de la sauvegarde ; « instance » : l’identité de l’instance.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier à copier ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--sortie <chemin>', dit: `où écrire la copie, ${LIEU.hors}, et ni sur le fichier ni sur ce qui décrit l’instance à côté ; un fichier qui s’y trouve est remplacé ; sans lui, dans le dossier du fichier` },
    ],
    sorties: {
      0: 'la copie est écrite, et la sauvegarde datée',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé : rien n’est écrit',
      2: `la commande est mal appelée, le chemin de la copie est ${LIEU.dans} ou désigne le fichier ou ce qui décrit l’instance, ou un fichier ne se lit pas ou ne s’écrit pas`,
    },
    fait: [verifierFichier, LedgerStore, nomDeLaCopie, marqueDesDonnees, noterSauvegarde],
    async lancer(args, io) {
      const lu = lireArguments(args, ['--sortie'], 'Donnez le chemin du fichier à sauvegarder.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        const date = todayISO();
        const sortie = lu.options.get('--sortie');
        let chemin = sortie !== undefined ? resolve(io.cwd, sortie) : join(dirname(session.chemin), nomDeLaCopie(date));
        await horsDuDepot(chemin, `${chemin} est ${LIEU.dans} : ${LIEU.raison('une copie porte les données en clair')}. Rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`);
        await pasSurLeFichier(chemin, session.chemin, 'la copie');
        // Sans chemin donné, la copie ne remplace aucun fichier : elle prend un numéro, comme un téléchargement.
        if (sortie === undefined) {
          const { dir, name, ext } = parse(chemin);
          for (let n = 1; await existe(chemin); n++) chemin = join(dir, `${name} (${n})${ext}`);
        }
        const tmp = `${chemin}.ecriture-${process.pid}`;
        try {
          await writeFile(tmp, session.octets);
          await rename(tmp, chemin);
        } catch (err) {
          await rm(tmp, { force: true });
          throw new Arret(2, `Écriture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}. Rien n’a été écrit.`);
        }
        noterSauvegarde(store, { date, marque: await marqueDeLaSession(session) });
        try {
          await enregistrerInstance(session);
        } catch (err) {
          throw new Arret(2, `La copie est écrite, ${chemin}, mais la sauvegarde n’a pas pu se dater à côté de ${lu.fichier} : ${err instanceof Error ? err.message : String(err)}`);
        }
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, copy: chemin, backupDate: date, instance: store.siteId }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'remplacer-donnees',
    portee: { hors: 'elle remplace toutes les données, par celles d’un autre fichier, par l’exemple ou par rien ; ce geste se fait à l’écran Réglages' },
    rend:
      'le remplacement de toutes les données du fichier, d’une seule source : un fichier SQLite, vérifié en entier, comme « Importer un fichier… » de l’écran Réglages ; l’exemple, comme « Charger l’exemple » ; ou rien, comme « Tout effacer ». Un fichier qui n’existe pas encore, dans un dossier qui existe, se crée ainsi. « replacedBy » : la source (« file », « example » ou « empty ») ; « sealedSource », seulement pour un fichier chiffré : « message » dit qu’il était chiffré et ne change pas, et que le fichier de travail est en clair ; « converted », seulement pour un fichier d’un format d’avant, converti au format de cette version : le numéro du format d’où il vient, 11 (« from »), celui de Tirelire v0.4, 17, celui de Tirelire v0.5 et v0.6, ou 18, celui de Tirelire v0.7 en développement, le nombre de paires d’opérations qui se ressemblent dites distinctes, une par une, dans « changes » (« distinctPairs » ; aucune depuis les formats 17 et 18), et ce que cela veut dire (« message ») ; « tables » : pour chaque table, le nombre de lignes avant et après ; « dataset » : si la source est du même jeu de données (« same »), si le fichier est vierge (« blank »), ou si elle est d’un autre jeu ou d’un fichier qui ne dit pas duquel (« other ») — celui du fichier est alors remplacé, jamais mélangé ; pour le garder, créez l’autre à côté, sous un autre chemin ; « currentData » : si les données d’aujourd’hui sont vides (« empty »), et si elles ont une copie, la dernière sauvegarde de la ligne de commande (« backedUp ») ; « copilotRemoved », seulement avec --par-rien et quand un copilote est renseigné : son adresse, son modèle, sa clé et l’accord s’effacent aussi, ce que ne font ni un fichier ni l’exemple ; « bankingRemoved », de même, quand une banque est renseignée : la clé et l’identifiant de l’application, les accords et les liens s’effacent, sans qu’aucune requête parte, et le message dit que les accords restent à retirer ; pour l’exemple, « readingDate », la date de lecture que l’application prend après l’avoir chargé. Ce remplacement ne se synchronise pas : aucun paquet n’efface les données de l’application. Ensuite, l’instance est nouvelle : elle a une autre identité, garde l’horloge, le nom et la dernière synchronisation de la précédente et, si le jeu de données est le même, sa clé et les instances connues ; sa dernière sauvegarde est « jamais ».',
    arguments: [
      { forme: '<fichier.sqlite>', dit: `le fichier dont remplacer les données, ou à créer, ${LIEU.hors} ; un chemin relatif se lit depuis le dossier d’où la commande est appelée` },
      { forme: '--par-fichier <source.sqlite>', dit: `par les données de ce fichier, qui ne change pas ; ${UN_FICHIER_D_AVANT}, se convertit ainsi, dans un autre fichier que lui ; ${AIDE_CHIFFRE}` },
      { forme: '--par-exemple', dit: 'par l’exemple de l’application, inventé' },
      { forme: '--par-rien', dit: 'par une base vide' },
      VALIDER,
    ],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; un fichier source refusé l’est avec le verdict de verifier-fichier, sauf chiffré, dont rien ne se redit ; ou il est chiffré, et le fichier de travail n’est pas relié au même jeu de données`, 2: `${SORTIES_ECRITURE[2]} ; ou le fichier est ${LIEU.dans}, ou son dossier n’existe pas` },
    fait: [verifierFichier, decrireProbleme, LedgerStore, readFileKind, datasetOpeningKeys, openSealedFile, takenOverPairsText, exampleLedger, ecrireLeProjet, fileEffect, instanceApresRemplacement, coeur.instanceWithoutCopilot, coeur.readCopilot, coeur.instanceWithoutBanking, coeur.readBanking, lireSauvegarde, marqueDesDonnees],
    ecrit: { essai: async () => ['--par-exemple'] },
    lancer: ecriture(
      ['--par-fichier'],
      async ({ store, lu, io, session }) => {
        const marque = await marqueDeLaSession(session);
        const source = lu.options.get('--par-fichier');
        const exemple = lu.options.has('--par-exemple');
        let bytes: Uint8Array | undefined;
        let sealed = false;
        if (source !== undefined) {
          const octets = await lireOctets(source, io);
          if (!octets) throw new Arret(2, 'Rien n’a été écrit.');
          ({ bytes, sealed } = await jeuDeLaSource(source, octets, lu.fichier!, session));
        }
        // La même identité neuve à la proposition et à sa validation.
        const siteId = empreinte(`${session.at}.${store.siteId}`).slice(0, 12);
        const suite = instanceApresRemplacement(store.instanceState(), siteId);
        const vider = lu.options.has('--par-rien');
        const neuf = await LedgerStore.create({ sqlJs: await SQL(), ...(bytes ? { bytes, verifier: true } : {}), instance: vider ? coeur.instanceWithoutBanking(coeur.instanceWithoutCopilot(suite)) : suite, now: () => session.at });
        session.store = neuf;
        if (exemple) ecrireLeProjet(neuf, exampleLedger());
        const compte = (s: LedgerStore, table: string) => Number(s.query(`SELECT COUNT(*) AS n FROM ${table}`)[0]!['n']);
        return {
          replacedBy: source !== undefined ? { file: source } : exemple ? { example: true } : { empty: true },
          ...(sealed ? { sealedSource: { message: `${source!} était chiffré : il a été ouvert avec la clé de son jeu de données, et ne change pas. ${lu.fichier!}, lui, est en clair : qui a ce fichier lit tout ce qu’il porte.` } } : {}),
          ...(neuf.convertedFrom
            ? {
                converted: {
                  from: neuf.convertedFrom.format,
                  distinctPairs: neuf.takeover?.pairs ?? 0,
                  message: [`${source!} est ${formerOrigin(neuf.convertedFrom)} : ses données sont converties au format ${FORMAT_VERSION}, et lui ne change pas.`, takenOverPairsText(neuf.takeover?.pairs ?? 0)].filter(Boolean).join(' '),
                },
              }
            : {}),
          tables: [...Object.values(TABLES).map((t) => t.name), 'settings'].map((table) => ({ table, before: session.absent ? 0 : compte(store, table), after: compte(neuf, table) })),
          dataset: fileEffect(store, neuf),
          currentData: { empty: !marque, backedUp: lireSauvegarde(store)?.marque === marque },
          ...(vider && coeur.readCopilot(store) ? { copilotRemoved: 'Le copilote renseigné ici est retiré aussi : son adresse, son modèle, sa clé et votre accord.' } : {}),
          ...(vider && coeur.readBanking(store)
            ? { bankingRemoved: `Ce qui concerne la banque est retiré aussi : la clé et l’identifiant de votre application, les accords et les comptes rattachés. Rien ne part pour cela : ${coeur.readBanking(store)!.banks.length ? 'les accords restent à retirer chez Enable Banking ou à la banque ; pour qu’ils prennent fin d’ici, lancez d’abord retirer-banque --tout.' : 'aucun accord n’était donné.'}` }
            : {}),
          ...(exemple ? { readingDate: JOUR_DE_L_EXEMPLE } : {}),
        };
      },
      ['--par-exemple', '--par-rien'],
      {
        creer: true,
        async avant(lu, io) {
          if (['--par-fichier', '--par-exemple', '--par-rien'].filter((o) => lu.options.has(o)).length !== 1) throw new MalAppelee('Donnez une source, et une seule : --par-fichier <source.sqlite>, --par-exemple ou --par-rien.');
          const chemin = resolve(io.cwd, lu.fichier!);
          await horsDuDepot(chemin, `${chemin} est ${LIEU.dans} : ${LIEU.raisonDuFichier}. Rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`);
        },
      },
    ),
  },
  // ── Le copilote : lire, renseigner, essayer, retirer (#790) ──
  {
    nom: 'copilote',
    portee: { hors: 'elle décrit l’instance ; le réglage du copilote se lit à l’écran Copilote' },
    rend:
      'ce que l’écran « Copilote » montre du réglage, pour l’instance de la ligne de commande : « copilot », null si aucun n’est renseigné, sinon l’adresse donnée (« address »), celle où part l’essai (« calledAddress »), le modèle, null s’il n’y en a pas (« model »), s’il y a une clé (« hasKey ») — jamais la clé elle-même —, si l’accord est donné pour cette adresse (« accepted ») et l’avertissement de l’écran, phrase par phrase (« warning ») ; « text » : ce que ce réglage est, et n’est pas. Rien ne part, et rien ne s’écrit.',
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier dont lire le copilote de l’instance ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: {
      0: 'le document JSON est rendu, copilote renseigné ou non',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé',
      2: 'la commande est mal appelée, ou un fichier ne se lit pas',
    },
    fait: [verifierFichier, LedgerStore, coeur.readCopilot, coeur.copilotCalledAddress, coeur.copilotAccepted, coeur.copilotWarning, coeur.isThisMachine],
    async lancer(args, io) {
      const lu = lireArgumentsDuCopilote(args, [], 'Donnez le chemin du fichier dont lire le copilote.');
      const { store } = await ouvrirSession(lu.fichier!, io, undefined, false, undefined, true);
      try {
        const s = coeur.readCopilot(store);
        io.sortie(
          JSON.stringify(
            {
              source: { file: lu.fichier },
              copilot: s ? { ...copiloteRendu(s), warning: coeur.copilotWarning(s) } : null,
              text: s ? `${PAS_CELUI_DE_L_APPLICATION} ${RIEN_D_AUTRE}` : 'Aucun copilote n’est renseigné ici : renseigner-copilote, avec --adresse <adresse>. L’application a son propre réglage, à son écran « Copilote ».',
            },
            null,
            2,
          ),
        );
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'renseigner-copilote',
    portee: { hors: 'elle décrit l’instance et demande une clé ; le copilote se renseigne à l’écran Copilote' },
    rend:
      'le geste « Enregistrer » de l’écran « Copilote », pour l’instance de la ligne de commande : l’adresse, le modèle et la clé donnés se gardent ensemble, à côté du fichier, ou rien ; ce qui n’est pas donné reste tel quel. Changer d’adresse appelée oublie l’accord et l’ancienne clé ; changer le modèle ou la clé seuls garde l’accord. Rien ne part, et rien ne s’écrit dans le fichier, donc rien ne se valide. Ce réglage n’est pas celui de l’application, et ne sert ici qu’à essayer-copilote. « copilot » : le réglage gardé, comme la commande copilote le rend, sans la clé ni l’avertissement ; « addressChanged » : si l’accord et l’ancienne clé viennent d’être oubliés ; « text » : ce qui a été fait, en clair.',
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier dont l’instance garde le réglage à côté ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--adresse <adresse>', dit: 'l’adresse que la documentation du service dit « compatible OpenAI », en https://, ou en http:// pour un LLM de cette machine ; obligatoire la première fois. L’utilisateur la choisit' },
      { forme: '--modele <modèle>', dit: 'le nom exact du modèle chez ce service ; "" le retire' },
      { forme: '--fichier-cle <chemin>', dit: `un fichier que l’utilisateur a posé lui-même, ${LIEU.hors}, et qui ne porte que la clé ; jamais la clé elle-même. La clé est ensuite gardée à côté du fichier de données : celui-ci peut être supprimé, ce que la commande ne fait pas` },
    ],
    sorties: {
      0: 'le réglage est gardé à côté du fichier',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé : rien n’est écrit',
      2: `la commande est mal appelée, l’adresse ou la clé est refusée, le fichier de la clé est vide, introuvable, porte un code de secours, ou est ${LIEU.dans}, et n’est alors pas lu, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit`,
    },
    fait: [verifierFichier, LedgerStore, coeur.saveCopilot, coeur.readCopilot, coeur.copilotAddressProblem, coeur.addressProblem, coeur.copilotCalledAddress, coeur.copilotAccepted],
    async lancer(args, io) {
      const lu = lireArgumentsDuCopilote(args, ['--adresse', '--modele', '--fichier-cle'], 'Donnez le chemin du fichier dont renseigner le copilote.');
      if (!lu.options.size) throw new MalAppelee('Donnez ce qu’il faut enregistrer : --adresse <adresse>, --modele <modèle>, --fichier-cle <chemin>.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        const avant = coeur.readCopilot(store);
        const address = lu.options.get('--adresse') ?? avant?.address;
        if (address === undefined) throw new MalAppelee('Aucun copilote n’est encore renseigné ici : donnez d’abord son adresse, --adresse <adresse>. Rien n’a été écrit.');
        const model = lu.options.get('--modele') ?? avant?.model;
        const donne = lu.options.get('--fichier-cle');
        const key = donne === undefined ? undefined : await cleDuFichier(donne, io);
        const r = coeur.saveCopilot(store, { address, ...(model ? { model } : {}), ...(key ? { key } : {}) });
        if (!r.ok) throw new MalAppelee(`${r.field === 'address' ? '--adresse' : 'La clé du fichier donné'} : ${r.message} Rien n’a été écrit.`);
        await garderACote(session, lu.fichier!);
        const text = [
          'Réglage enregistré.',
          ...(r.moved ? ['L’adresse a changé : votre accord et l’ancienne clé sont effacés.'] : []),
          ...(key ? [`La clé est désormais gardée à côté du fichier de données, dans ${basename(cheminInstance(session.chemin))} : le fichier où vous l’aviez posée peut être supprimé ; la commande ne le supprime pas.`] : []),
          PAS_CELUI_DE_L_APPLICATION,
        ].join(' ');
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, copilot: copiloteRendu(coeur.readCopilot(store)!), addressChanged: r.moved, text }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'essayer-copilote',
    portee: { hors: 'elle décrit l’instance et sort de la machine, vers le copilote ; l’essai se fait à l’écran Copilote' },
    rend:
      `les gestes « Accepter » et l’essai de l’écran « Copilote », pour le copilote renseigné ici (renseigner-copilote) : le service répond-il, et sait-il appeler une commande ? Proposée, elle ne fait partir aucune requête et n’écrit rien : le réglage (« copilot »), avec l’adresse où partira l’essai (« calledAddress »), le modèle, s’il y a une clé et si l’accord est déjà donné ; « warning », l’avertissement de l’écran, à montrer avant de valider ; « willDo », ce que valider fera ; « text », ce qui ne part jamais d’ici. Validée, elle garde l’accord à côté du fichier, puis fait partir une seule requête, à cette adresse et nulle part ailleurs, en clair et sans aucune donnée ; une redirection ne se suit pas. L’essai attend ${MINUTES_DE_L_ESSAI} minutes au plus. Il rend « ready », si le copilote est prêt ; « outcome », ce qui s’est passé : ready, noCommands (il répond sans savoir appeler une commande), keyRefused, notFound, refused, redirected, otherLanguage (ce n’est pas une API compatible OpenAI) ou unreadable (aucune réponse lisible) ; « title » et « todo », le constat et ce qu’il y a à faire, dans les mots de l’écran ; « status » et « message », le code et le message du service, coupé, la clé masquée ; « note », quand il est prêt, ce que cela ne prouve pas pour l’application. Un essai manqué ne défait ni le réglage ni l’accord.`,
    arguments: [
      { forme: '<fichier.sqlite>', dit: 'le fichier dont essayer le copilote de l’instance ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
      { forme: '--valider <proposition>', dit: 'accepte l’adresse que la commande a proposée sans lui (« proposal ») et fait partir l’essai ; sans lui, rien ne part et rien ne s’écrit. Chaque essai se valide, même l’accord déjà donné, et une proposition ne sert qu’une fois' },
    ],
    sorties: {
      0: 'sans --valider : l’essai est proposé, rien n’est parti ni écrit ; avec : le copilote est prêt',
      1: 'refusé, sans que rien soit parti ni écrit : le fichier ou ce qui décrit l’instance est refusé, aucun copilote n’est renseigné, ou la proposition ne correspond plus',
      2: 'la commande est mal appelée, ou un fichier ne se lit pas, ou l’accord ne s’écrit pas : rien n’est parti',
      3: 'l’essai est parti, et le copilote n’est pas prêt : le résultat est rendu comme au code 0, sur la sortie standard',
    },
    fait: [verifierFichier, LedgerStore, coeur.readCopilot, coeur.copilotCalledAddress, coeur.copilotAccepted, coeur.copilotWarning, coeur.acceptCopilot, coeur.tryCopilot, coeur.sendToCopilot, coeur.copilotTrialText],
    sort: 'jamais — propose sans --valider ; avec, garde l’accord à côté du fichier, puis fait partir l’essai, hors de la machine, sans aucune donnée',
    async lancer(args, io) {
      const lu = lireArgumentsDuCopilote(args, ['--valider'], 'Donnez le chemin du fichier dont essayer le copilote.');
      const valider = lu.options.get('--valider');
      const fixe = valider === undefined ? undefined : lireJeton(valider, false);
      const session = await ouvrirSession(lu.fichier!, io, fixe);
      const { store, at } = session;
      try {
        const s = coeur.readCopilot(store);
        if (!s) throw new Arret(1, 'Aucun copilote n’est renseigné ici : renseigner-copilote, avec --adresse <adresse>. Rien n’est parti, et rien n’a été écrit.');
        const digest = empreinte(JSON.stringify({ commande: 'essayer-copilote', chemin: session.chemin, fichier: empreinte(session.octets), instance: session.instanceLue, at, site: store.siteId }));
        const source = { file: lu.fichier };
        if (!fixe) {
          const { calledAddress, accepted } = copiloteRendu(s);
          const willDo = `${accepted ? 'Votre accord est déjà donné pour cette adresse' : 'Valider donne votre accord pour cette adresse'}. Une seule requête partira, sans aucune de vos données, à ${calledAddress}${s.key ? ', avec votre clé' : ''}.`;
          io.sortie(JSON.stringify({ source, sent: false, proposal: jeton(at, store.siteId, digest), copilot: copiloteRendu(s), warning: coeur.copilotWarning(s), willDo, text: RIEN_D_AUTRE }, null, 2));
          return 0;
        }
        const perimee = () => new Arret(1, 'La proposition ne correspond plus : le fichier, ce qui décrit l’instance ou les arguments ont changé depuis, ou elle a déjà servi. Rien n’est parti, et rien n’a été écrit ; faites une nouvelle proposition.');
        if (fixe.digest !== digest) throw perimee();
        coeur.acceptCopilot(store);
        await servirLaProposition(session, perimee, `Votre accord ne s’écrit pas à côté de ${lu.fichier}`);
        const accepte = coeur.readCopilot(store)!;
        const essai = await essayerLeCopilote(accepte);
        const ready = essai.outcome === 'ready';
        io.sortie(JSON.stringify({ source, sent: true, copilot: copiloteRendu(accepte), ready, ...essai, ...texteDeLEssai(essai) }, null, 2));
        return ready ? 0 : 3;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'retirer-copilote',
    portee: { hors: 'elle décrit l’instance ; le copilote se retire à l’écran Copilote' },
    rend:
      'le geste « Retirer le copilote » de l’écran « Copilote », pour l’instance de la ligne de commande : l’adresse, le modèle, la clé et l’accord s’effacent, et il n’en reste rien à côté du fichier. Rien ne part, et rien ne s’écrit dans le fichier, donc rien ne se valide. Le copilote de l’application reste. « removed » : s’il y en avait un ; « text », la même chose en clair.',
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier dont retirer le copilote de l’instance ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: {
      0: 'le copilote est retiré, ou il n’y en avait pas',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé : rien n’est écrit',
      2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit',
    },
    fait: [verifierFichier, LedgerStore, coeur.removeCopilot],
    async lancer(args, io) {
      const lu = lireArgumentsDuCopilote(args, [], 'Donnez le chemin du fichier dont retirer le copilote.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        // Ce qui est gardé, même s'il ne se lit plus comme un réglage : il peut porter la clé.
        const avant = JSON.stringify(store.instanceState());
        coeur.removeCopilot(store);
        const removed = JSON.stringify(store.instanceState()) !== avant;
        if (removed) await garderACote(session, lu.fichier!);
        io.sortie(
          JSON.stringify({ source: { file: lu.fichier }, removed, text: removed ? 'Copilote retiré : son adresse, son modèle, sa clé et votre accord sont effacés d’à côté du fichier. Celui de l’application, s’il y en a un, reste.' : 'Aucun copilote n’était renseigné ici : rien n’a changé.' }, null, 2),
        );
        return 0;
      } finally {
        store.close();
      }
    },
  },
  // ── La banque, par Enable Banking (#1000) ──
  {
    nom: 'banque',
    portee: { hors: 'elle décrit l’instance ; les banques renseignées ici ne sont pas celles de l’application' },
    rend:
      'ce qui est renseigné ici pour lire la banque par Enable Banking : « configured » ; « appId », l’identifiant de l’application déclarée, et « redirectUrl », son adresse de retour ; « request », la banque dont une demande d’accord est en cours, sinon null ; « banks » : chaque banque, son nom, son pays, la fin de son accord (« validUntil »), s’il est fini (« ended ») ou finit dans les quatorze jours (« endsSoon »), et ses comptes, chacun avec sa clé (« key »), son nom, son numéro, sa devise et le compte de Tirelire auquel il est rattaché (« accountId », « accountName »), null sinon, avec la raison (« note ») ; une carte se dit « card », avec ce qu’il faut en savoir avant de la rattacher (« warning ») ; « sameNumber » : le compte de Tirelire qui porte déjà le numéro d’un compte non rattaché. « reading » : où en est la lecture et ce qu’il y a à faire, la phrase que l’écran montre (« text »), et son état (« state ») : notLinked, never, read, ended ou unreadable ; null tant qu’aucune banque n’a donné son accord. « question » : ce que creer-compte-banque demande avant de créer les comptes que Tirelire n’a pas, sinon null : les comptes de Tirelire sans numéro (« accounts », le principal : « main »), et les comptes de la banque, par leur clé, dont l’un peut être l’un d’eux (« candidates »). Jamais la clé privée, ni la session. Rien ne part, et rien ne s’écrit.',
    arguments: [TRAVAIL_DE_LA_BANQUE],
    sorties: { 0: 'le document JSON est rendu, banque renseignée ou non', 1: 'le fichier, ou ce qui décrit l’instance, est refusé', 2: 'la commande est mal appelée, ou un fichier ne se lit pas' },
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.bankReadingState, coeur.bankAccountsQuestion, coeur.bankAccountNamesake, coeur.bankAccessEnded, coeur.bankAccessEndsSoon, coeur.bankSkippedText],
    async lancer(args, io) {
      const lu = lireArgumentsDeLaBanque(args, []);
      const { store } = await ouvrirSession(lu.fichier!, io, undefined, false, undefined, true);
      try {
        const s = coeur.readBanking(store);
        const source = { file: lu.fichier };
        if (!s) {
          io.sortie(JSON.stringify({ source, configured: false, banks: [], text: PAS_DE_BANQUE }, null, 2));
          return 0;
        }
        const ledger = store.load();
        const banks = s.banks.map((b) => banqueRendue(b, ledger, Date.now()));
        const etatDeLecture = coeur.bankReadingState(store, ledger, todayISO(), Date.now());
        const reading = etatDeLecture ? { state: etatDeLecture.state, text: etatDeLecture.text } : null;
        const text = s.banks.length ? 'Les opérations se lisent par lire-banque ; un accord fini se renouvelle par demander-accord.' : 'Aucune banque n’a encore donné son accord : banques en rend la liste, demander-accord le demande.';
        io.sortie(JSON.stringify({ source, configured: true, appId: s.appId, redirectUrl: s.redirectUrl, request: s.request ? { bank: s.request.name, country: s.request.country } : null, banks, reading, question: coeur.bankAccountsQuestion(store, ledger) ?? null, text }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'journal-banque',
    portee: { hors: 'elle décrit l’instance ; les échanges faits ici ne sont pas ceux de l’application' },
    rend: 'les derniers échanges avec Enable Banking faits d’ici, vingt au plus, du plus récent au plus ancien, le même texte que l’écran de la banque montre (« text ») : l’heure, la demande, les paramètres envoyés, le code HTTP, la durée, et la forme de la réponse. Aucun nom, numéro de compte, montant, libellé, clé ni code n’y paraît ; les opérations se disent par leur nombre. « about » : ce qu’il est. Un échange interrompu n’y est pas. Rien ne part ; sans --effacer, rien ne s’écrit.',
    arguments: [TRAVAIL_DE_LA_BANQUE, { forme: '--effacer', dit: 'vide le journal, gardé à côté du fichier ; retirer-banque --tout le vide aussi' }],
    sorties: { 0: 'le journal est rendu, même vide, ou vidé', 1: 'le fichier, ou ce qui décrit l’instance, est refusé', 2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas' },
    fait: [verifierFichier, LedgerStore, coeur.bankLogText, coeur.clearBankLog],
    async lancer(args, io) {
      const lu = lireArgumentsDeLaBanque(args, [], ['--effacer']);
      const effacer = lu.options.has('--effacer');
      const session = await ouvrirSession(lu.fichier!, io, undefined, false, undefined, !effacer);
      const { store } = session;
      try {
        if (effacer && coeur.bankLogText(store)) {
          coeur.clearBankLog(store);
          await garderACote(session, lu.fichier!);
        }
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, about: coeur.BANK_LOG_ABOUT, text: coeur.bankLogText(store) || coeur.BANK_LOG_EMPTY }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'renseigner-banque',
    portee: { hors: 'elle décrit l’instance et demande une clé privée' },
    rend:
      'l’enregistrement, à côté du fichier, de l’application que l’utilisateur a déclarée chez Enable Banking : son identifiant, sa clé privée et son adresse de retour. Ce qui n’est pas donné reste tel quel. Rien ne part, et rien ne s’écrit dans le fichier, donc rien ne se valide. « appId », « redirectUrl » : ce qui est gardé ; « text » : ce qui a été fait, et que le fichier .pem peut être supprimé.',
    arguments: [
      TRAVAIL_DE_LA_BANQUE,
      { forme: '--fichier-cle <chemin>', dit: `le fichier .pem qu’Enable Banking a déposé, que l’utilisateur a posé lui-même, ${LIEU.hors} ; jamais la clé elle-même. Obligatoire la première fois. La commande ne le supprime pas` },
      { forme: '--adresse-retour <adresse>', dit: 'l’adresse de retour déclarée chez Enable Banking, en https:// ; obligatoire la première fois' },
      { forme: '--identifiant <identifiant>', dit: 'l’identifiant de l’application, quand le nom du fichier .pem ne le porte pas' },
    ],
    sorties: {
      0: 'l’application est gardée à côté du fichier',
      1: 'le fichier, ou ce qui décrit l’instance, est refusé : rien n’est écrit',
      2: `la commande est mal appelée, l’identifiant ou l’adresse de retour est refusé, le fichier de la clé est introuvable, ne porte pas une clé privée RSA sans mot de passe, ou est ${LIEU.dans}, et n’est alors pas lu, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit`,
    },
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.readBankKey, coeur.bankAppIdFromFileName, coeur.bankRedirectProblem, coeur.saveBankApp],
    async lancer(args, io) {
      const lu = lireArgumentsDeLaBanque(args, ['--fichier-cle', '--adresse-retour', '--identifiant']);
      const fichierCle = lu.options.get('--fichier-cle');
      if (!lu.options.size) throw new MalAppelee('Donnez ce qu’il faut enregistrer : --fichier-cle <chemin du .pem>, --adresse-retour <adresse>.');
      if (lu.options.has('--identifiant') && fichierCle === undefined) throw new MalAppelee('L’identifiant et la clé vont ensemble : donnez aussi --fichier-cle. Rien n’a été écrit.');
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        const avant = coeur.readBanking(store);
        const redirectUrl = lu.options.get('--adresse-retour') ?? avant?.redirectUrl;
        if (redirectUrl === undefined) throw new MalAppelee('Donnez aussi l’adresse de retour que vous avez déclarée chez Enable Banking : --adresse-retour <adresse>. Rien n’a été écrit.');
        let { appId, key } = avant ?? {};
        if (fichierCle !== undefined) {
          const lue = await coeur.readBankKey(await cleDuFichier(fichierCle, io));
          if (!lue.ok) throw new Arret(2, `${lue.message} Rien n’a été écrit.`);
          key = lue.key;
          appId = lu.options.get('--identifiant') ?? coeur.bankAppIdFromFileName(basename(fichierCle));
          if (appId === undefined) throw new MalAppelee('Le nom de ce fichier ne porte pas l’identifiant de l’application : donnez-le par --identifiant <identifiant>, tel que le montre le panneau d’Enable Banking. Rien n’a été écrit.');
        }
        if (appId === undefined || key === undefined) throw new MalAppelee('Donnez aussi la clé de votre application : --fichier-cle <chemin du .pem>. Rien n’a été écrit.');
        const r = coeur.saveBankApp(store, { appId, key, redirectUrl });
        if (!r.ok) throw new Arret(2, `${r.message} Rien n’a été écrit.`);
        await garderACote(session, lu.fichier!);
        const garde = coeur.readBanking(store)!;
        const text = [
          'L’application est enregistrée. Rien n’est parti.',
          ...(fichierCle === undefined ? [] : [`La clé est désormais gardée à côté du fichier de données, dans ${basename(cheminInstance(session.chemin))} : le fichier .pem peut être supprimé ; la commande ne le supprime pas.`]),
        ].join(' ');
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, appId: garde.appId, redirectUrl: garde.redirectUrl, text }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'banques',
    portee: { hors: 'elle sort de la machine, vers Enable Banking' },
    rend: `la liste des banques d’un pays qu’Enable Banking sait joindre pour des comptes de particulier. ${PROPOSE_BANQUE} Validée : « banks », le nom exact de chacune, à donner à demander-accord, et la durée de l’accord le plus long qu’elle admet, en jours (« longestAccessDays »).`,
    arguments: [TRAVAIL_DE_LA_BANQUE, PAYS, VALIDER_LA_BANQUE],
    sorties: SORTIES_BANQUE,
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.listBanks, coeur.bankToken, coeur.bankFailureText, coeur.BankFailure],
    sort: 'jamais — propose sans --valider ; avec, demande la liste à Enable Banking, sans aucune donnée du fichier',
    lancer: versLaBanque('banques', ['--pays'], async ({ store, lu }) => {
      banqueRenseignee(store);
      const country = paysLu(lu);
      return {
        willSend: `Une requête : un jeton qui identifie votre application, valable dix minutes, et le pays (${country}).`,
        readBy: LU_PAR_EB,
        async envoyer() {
          const banks = await coeur.listBanks(store, country).catch((err: unknown) => echecDeLaBanque(err, 'Rien n’a changé.'));
          return { rendu: { country, banks: banks.map((b) => ({ name: b.name, country: b.country, longestAccessDays: Math.floor(b.maximumValiditySeconds / 86_400) })) } };
        },
      };
    }),
  },
  {
    nom: 'demander-accord',
    portee: { hors: 'elle décrit l’instance et sort de la machine, vers Enable Banking' },
    rend: `la demande d’accord à une banque : lire les opérations de comptes de particulier, sans leurs soldes, pour un jour de moins que la plus longue durée qu’elle admet (la moitié de celle-ci si elle est de deux jours ou moins). ${PROPOSE_BANQUE} Validée : « url », la page de la banque, que l’utilisateur ouvre lui-même et où il donne son accord ; « validUntil », la fin demandée. Le navigateur revient ensuite à l’adresse de retour, qui peut ne rien afficher : cette adresse entière se donne à terminer-accord. La demande remplace celle qui était en cours ; les accords déjà donnés restent.`,
    arguments: [TRAVAIL_DE_LA_BANQUE, { forme: '--banque <nom>', dit: 'le nom exact de la banque, tel que la commande banques le rend. L’utilisateur la choisit' }, PAYS, VALIDER_LA_BANQUE],
    sorties: SORTIES_BANQUE,
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.requestBankAccess, coeur.bankToken, coeur.bankFailureText, coeur.BankFailure],
    sort: 'jamais — propose sans --valider ; avec, demande l’accord à Enable Banking, et garde la demande à côté du fichier',
    lancer: versLaBanque('demander-accord', ['--banque', '--pays'], async ({ store, lu }) => {
      const s = banqueRenseignee(store);
      const bank = { name: requis(lu, '--banque', 'le nom de la banque, tel que la commande banques le rend'), country: paysLu(lu) };
      return {
        willSend: `Deux requêtes, chacune avec un jeton qui identifie votre application, valable dix minutes : la liste des banques du pays (${bank.country}), pour la durée que celle-ci admet ; puis la demande d’accord, avec le nom de la banque, « ${bank.name} », votre adresse de retour, ${s.redirectUrl}, la durée, et ce qui est demandé : les opérations de comptes de particulier, sans les soldes.`,
        readBy: LU_PAR_EB_ET_LA_BANQUE,
        rendu: { bank, ...(s.banks.some((b) => b.name === bank.name && b.country === bank.country) ? { replaces: 'Cette banque a déjà un accord ici : il reste tant que le nouveau n’est pas donné, puis le nouveau le remplace, lui seul.' } : {}) },
        async envoyer() {
          const r = await coeur.requestBankAccess(store, bank).catch((err: unknown) => echecDeLaBanque(err, 'Aucune demande n’est faite ; les accords déjà donnés restent.'));
          return { rendu: { bank, ...r, text: 'Ouvrez cette page et donnez votre accord à la banque. Le navigateur revient ensuite à votre adresse de retour, qui peut ne rien afficher : recopiez cette adresse en entier depuis la barre du navigateur, et donnez-la à terminer-accord, par --adresse.' } };
        },
      };
    }),
  },
  {
    nom: 'terminer-accord',
    portee: { hors: 'elle décrit l’instance et sort de la machine, vers Enable Banking' },
    rend: `la fin de la demande en cours, avec l’adresse de retour que l’utilisateur recopie : l’accord et ses comptes se gardent à côté du fichier. ${PROPOSE_BANQUE} Une adresse qui n’est pas celle de la demande en cours, ou qui dit un refus, est refusée sans que rien parte. Validée : « bank », la banque telle que la commande banque la rend ; un compte se rattache d’avance à celui de Tirelire qui porte son numéro (D18), et retrouve, après un nouvel accord, le lien qu’il avait ; les autres se rattachent par rattacher-compte.`,
    arguments: [TRAVAIL_DE_LA_BANQUE, { forme: '--adresse <adresse>', dit: 'l’adresse entière où le navigateur est revenu après l’accord, entre guillemets. Elle porte un code, que rien n’ouvre sans la clé' }, VALIDER_LA_BANQUE],
    sorties: SORTIES_BANQUE,
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.readBankReturn, coeur.openBankSession, coeur.bankToken, coeur.bankAccessEnded, coeur.bankAccessEndsSoon, coeur.bankSkippedText, coeur.bankFailureText, coeur.BankFailure],
    sort: 'jamais — propose sans --valider ; avec, ouvre la session chez Enable Banking, et garde l’accord à côté du fichier',
    lancer: versLaBanque('terminer-accord', ['--adresse'], async ({ store, ledger, lu }) => {
      banqueRenseignee(store);
      const adresse = requis(lu, '--adresse', 'l’adresse où le navigateur est revenu');
      const retour = coeur.readBankReturn(store, adresse);
      if (!retour.ok) throw new Arret(1, `${retour.message} Rien n’est parti, et rien n’a changé.`);
      return {
        willSend: 'Une requête : un jeton qui identifie votre application, valable dix minutes, et le code que porte l’adresse de retour.',
        readBy: LU_PAR_EB,
        rendu: { bank: { name: retour.request.name, country: retour.request.country } },
        async envoyer() {
          const { bank, replaced } = await coeur.openBankSession(store, ledger, adresse).catch((err: unknown) => echecDeLaBanque(err, 'Rien n’a changé ici ; un accord déjà donné reste.'));
          const text = [
            'L’accord est gardé à côté du fichier. Créez les comptes que Tirelire n’a pas par creer-compte-banque, ou rattachez-les un à un par rattacher-compte, puis lisez-les par lire-banque.',
            ...(replaced ? [`L’accord d’avant ne sert plus ici ; il prend fin de lui-même au plus tard le ${replaced.validUntil.slice(0, 10)}, ou se retire chez Enable Banking ou à la banque.`] : []),
          ].join(' ');
          return { rendu: { bank: banqueRendue(bank, ledger, Date.now()), text } };
        },
      };
    }),
  },
  {
    nom: 'rattacher-compte',
    portee: { hors: 'elle décrit l’instance ; les banques renseignées ici ne sont pas celles de l’application' },
    rend: 'le lien entre un compte de la banque et un compte de Tirelire, gardé à côté du fichier. Il n’écrit aucun numéro sur le compte, et rien dans le fichier : rien ne se valide, et rien ne part. « bank » : la banque et ses comptes, comme la commande banque les rend.',
    arguments: [
      TRAVAIL_DE_LA_BANQUE,
      { forme: '--banque <nom>', dit: 'le nom de la banque, tel que la commande banque le rend' },
      { ...PAYS, dit: 'le pays de la banque, seulement si deux portent le même nom' },
      { forme: '--compte-banque <clé>', dit: 'le compte de la banque, par sa clé (« key »)' },
      { forme: '--compte <id>', dit: 'le compte de Tirelire où ranger ses opérations, ou "" pour ôter le lien. Deux comptes d’une banque ne vont pas au même' },
    ],
    sorties: { 0: 'le lien est gardé', 1: 'le fichier ou ce qui décrit l’instance est refusé, ou ce lien ne se peut pas : rien n’est écrit', 2: 'la commande est mal appelée, ou un fichier ne se lit pas ou ne s’écrit pas : rien n’est écrit' },
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.linkBankAccount, coeur.bankAccessEnded, coeur.bankAccessEndsSoon, coeur.bankSkippedText],
    async lancer(args, io) {
      const lu = lireArgumentsDeLaBanque(args, ['--banque', '--pays', '--compte-banque', '--compte']);
      const session = await ouvrirSession(lu.fichier!, io);
      const { store } = session;
      try {
        const b = banqueNommee(banqueRenseignee(store), lu);
        const cle = requis(lu, '--compte-banque', 'la clé du compte de la banque');
        const compte = lu.options.get('--compte');
        if (compte === undefined) throw new MalAppelee('Il manque --compte : le compte de Tirelire, ou "" pour ôter le lien.');
        const ledger = store.load();
        const refus = coeur.linkBankAccount(store, ledger, b, cle, compte);
        if (refus) throw new Arret(1, `${refus} Rien n’a été écrit.`);
        await garderACote(session, lu.fichier!);
        const bank = coeur.readBanking(store)!.banks.find((x) => x.name === b.name && x.country === b.country)!;
        io.sortie(JSON.stringify({ source: { file: lu.fichier }, bank: banqueRendue(bank, ledger, Date.now()) }, null, 2));
        return 0;
      } finally {
        store.close();
      }
    },
  },
  {
    nom: 'creer-compte-banque',
    portee: { hors: 'elle écrit aussi ce qui décrit l’instance ; les banques renseignées ici ne sont pas celles de l’application' },
    rend: 'sans --compte-banque, ce que l’écran de la banque fait dès que les comptes sont connus (#1086) : chaque compte en euros se rattache à celui de Tirelire qui porte son numéro ; sinon il se crée, avec le nom et le numéro que la banque donne, et s’y rattache (« created », « linked », « text »). Jamais une carte, un compte sans numéro, un compte dont le lien a été ôté, ou dont le compte créé a été supprimé. Le compte principal sans numéro prend le seul compte à créer, et son numéro ; à plusieurs, ou si d’autres comptes n’ont pas de numéro, la commande refuse et rend la question, à poser à l’utilisateur, puis à répondre par --reponse. Avec --compte-banque, le choix « Créer ce compte dans Tirelire » : un compte courant, avec le nom et le numéro que la banque donne, créé comme par ajouter-compte, puis rattaché à ce compte de la banque, comme par rattacher-compte (« account »). Son solde est inconnu tant qu’il n’est pas saisi, par corriger-compte. Un compte déjà rattaché est refusé, et celui dont un compte de Tirelire porte déjà le numéro : le message le nomme.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--banque <nom>', dit: 'le nom de la banque, tel que la commande banque le rend' },
      { ...PAYS, dit: 'le pays de la banque, seulement si deux portent le même nom' },
      { forme: '--compte-banque <clé>', dit: 'avec --banque, ne créer que ce compte de la banque, par sa clé (« key »)' },
      { forme: '--reponse <json>', dit: 'sans --compte-banque, la réponse à la question, que la commande banque rend aussi : une liste d’objets, un par compte de Tirelire sans numéro, son identifiant (« accountId ») et la clé du compte de la banque qu’il est (« key »), ou "" pour aucun' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.createBankAccount, coeur.settleBankAccounts, coeur.bankAccountsQuestion, coeur.bankSettledText, coeur.bankAccountNamesake],
    ecrit: { essai: banqueEssai },
    lancer: geste(['--banque', '--pays', '--compte-banque', '--reponse'], ({ store, ledger, lu }) => {
      if (!lu.options.has('--compte-banque')) {
        if (lu.options.has('--banque') || lu.options.has('--pays')) throw new MalAppelee('--banque va avec --compte-banque <clé> ; sans eux, la commande crée les comptes de toutes les banques.');
        banqueRenseignee(store);
        const answers = reponseLue(lu, ledger);
        const question = coeur.bankAccountsQuestion(store, ledger);
        if (question && !answers) throw new Arret(1, `${question.text} Posez la question à l’utilisateur, puis répondez par --reponse. ${JSON.stringify({ accounts: question.accounts, candidates: question.candidates })} Rien n’a été écrit.`);
        const r = coeur.settleBankAccounts(store, ledger, answers);
        if (!r.ok) refuser(r.message);
        const { created, linked } = r.settled;
        if (!created.length && !linked.length) throw new Arret(1, 'Aucun compte de la banque n’est à créer ni à rattacher : rien n’a été écrit.');
        return {
          created: created.map((a) => ({ accountId: a.id, name: a.name, number: a.accountNumber ?? null, balance: null })),
          linked: linked.map((l) => ({ accountId: l.account.id, name: l.account.name, bankAccount: l.bankAccount, numbered: !!l.numbered })),
          text: coeur.bankSettledText(r.settled),
        };
      }
      if (lu.options.has('--reponse')) throw new MalAppelee('--reponse se donne sans --compte-banque.');
      const b = banqueNommee(banqueRenseignee(store), lu);
      const r = coeur.createBankAccount(store, ledger, b, requis(lu, '--compte-banque', 'la clé du compte de la banque'), uuidv7());
      if (!r.ok) refuser(r.message);
      const { id, name, accountNumber } = r.account;
      return { account: { accountId: id, name, number: accountNumber ?? null, balance: null } };
    }),
  },
  {
    nom: 'lire-banque',
    portee: { hors: 'elle décrit l’instance, sort de la machine, vers Enable Banking, et écrit un fichier' },
    rend: `la lecture des opérations comptabilisées des comptes rattachés, écrite dans un fichier que importer prend ensuite comme un relevé (--releve) : lire n’importe rien. ${PROPOSE_BANQUE} « toRead » : chaque compte à lire, et depuis quel jour (« from », null pour tout ce que la banque donne) — dix jours avant sa dernière opération importée, sinon la date de son solde initial, sinon tout —, et pourquoi (« fromText ») ; « notRead » : les autres, avec la raison. Validée : « written », le fichier, en clair ; « read » : chaque compte lu en entier, le nombre d’opérations comptabilisées, celles qui sont en attente (« pending », chacune avec sa date, son libellé et son montant : le solde prévu les compte, sur cette instance, sept jours au plus, sauf celles déjà prévues ou déjà là), pourquoi d’autres sont laissées de côté (« leftAside »), ce qui est illisible (« unreadable »), depuis quand la lecture porte (« from »), et, quand la banque a refusé de remonter jusque-là, « shortened », avec le premier jour qu’elle a donné ; « failed » : chaque compte dont la lecture n’a pas abouti, avec la raison ; rien n’en est dans le fichier, un import partiel ferait repartir la lecture suivante après le trou.`,
    arguments: [
      TRAVAIL_DE_LA_BANQUE,
      { forme: '--vers <chemin>', dit: `le fichier où écrire ce qui est lu, en clair, ${LIEU.hors} ; jamais à la place d’un fichier présent` },
      { forme: '--depuis AAAA-MM-JJ', dit: 'une date plus ancienne que celle proposée, pour combler un trou' },
      { ...PAYS, dit: 'avec --banque, si deux portent le même nom' },
      { forme: '--banque <nom>', dit: 'ne lire que cette banque ; sans lui, toutes' },
      { forme: '--compte-banque <clé>', dit: 'avec --banque, ne lire que ce compte, par sa clé (« key »)' },
      VALIDER_LA_BANQUE,
    ],
    sorties: { ...SORTIES_BANQUE, 3: 'au moins un compte n’a pas pu être lu en entier : le résultat est rendu, et dit lesquels et pourquoi ; ceux qui l’ont été sont dans le fichier, qui n’est pas écrit s’il n’y en a aucun' },
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.bankReadingPlan, coeur.bankAccessEnded, coeur.readBankAccounts, coeur.noteBankReading, coeur.bankAccountRead, coeur.bankReadingDay, coeur.bankFromText, coeur.bankStatement, coeur.bankRow, coeur.bankToken, coeur.bankSkippedText, coeur.bankFailureText, coeur.BankFailure],
    sort: 'jamais — propose sans --valider ; avec, demande les opérations à Enable Banking, et les écrit dans un autre fichier',
    lancer: versLaBanque('lire-banque', ['--vers', '--depuis', '--banque', '--pays', '--compte-banque'], async ({ session, store, ledger, lu, io }) => {
      const s = banqueRenseignee(store);
      if (!s.banks.length) throw new Arret(1, 'Aucune banque n’a encore donné son accord : banques en rend la liste, demander-accord le demande. Rien n’est parti.');
      const vers = requis(lu, '--vers', 'le fichier où écrire ce qui est lu');
      const chemin = resolve(io.cwd, vers);
      await horsDuDepot(chemin, `${vers} est ${LIEU.dans} : ${LIEU.raison('une lecture de la banque porte des données bancaires réelles')}. Rien n’est parti, et rien n’a été écrit ; donnez un chemin ${LIEU.horsCourt}.`);
      await pasSurLeFichier(chemin, session.chemin, 'la lecture');
      const present = () => new Arret(2, `${vers} existe déjà : la lecture ne s’écrit jamais à la place d’un fichier présent. Rien n’est parti, et rien n’a été écrit ; donnez un autre chemin.`);
      const la = await stat(chemin).then(() => true, (err: NodeJS.ErrnoException) => err.code !== 'ENOENT');
      if (la) throw present();
      const today = todayISO(new Date(session.at));
      const since = lu.options.has('--depuis') ? lireDate(lu, '--depuis', today) : undefined;
      const seule = lu.options.has('--banque') ? banqueNommee(s, lu) : undefined;
      const cle = lu.options.get('--compte-banque');
      if (cle !== undefined && !seule) throw new MalAppelee('Un compte se lit avec sa banque : donnez aussi --banque <nom>.');
      if (cle !== undefined && !seule!.accounts.some((c) => c.key === cle)) throw new Arret(1, 'Ce compte n’est pas de ceux que l’accord de cette banque ouvre : la commande banque en rend les clés. Rien n’est parti.');
      const plansPour = (depuis?: ISODate) => coeur.bankReadingPlan(store, ledger, today, Date.now(), depuis, seule && { bank: seule, key: cle });
      const plans = plansPour(since);
      const aLire = plans.filter((p) => !p.skipped);
      const notRead = plans.filter((p) => p.skipped).map((p) => ({ ...planRendu(p, ledger), reason: p.skipped, text: `${coeur.bankSkippedText(p.skipped!, p.account)}${p.skipped === 'ended' ? ' (demander-accord)' : p.skipped === 'notLinked' || p.skipped === 'accountGone' ? ' Rattachez-le par rattacher-compte.' : ''}` }));
      if (!aLire.length) throw new Arret(1, `Aucun compte n’est à lire. ${notRead.map((n) => `${n.bank}, ${n.name} : ${n.text}`).join(' ')} Rien n’est parti.`);
      if (since !== undefined && JSON.stringify(plansPour()) === JSON.stringify(plans)) throw new Arret(1, `Le ${since} n’est plus ancien, pour aucun compte, que le jour où la lecture commence déjà : --depuis ne sert qu’à remonter plus loin, sans quoi elle laisserait un trou. Rien n’est parti.`);
      const toRead = aLire.map((p) => ({ ...planRendu(p, ledger), from: p.from ?? null, fromText: coeur.bankFromText(p) }));
      return {
        willSend: `Pour chaque compte à lire, une requête ou plus, selon le nombre d’opérations : un jeton qui identifie votre application, valable dix minutes, le compte de la banque, et la date depuis laquelle lire. Les banques limitent souvent ces lectures à quelques-unes par jour.`,
        readBy: LU_PAR_EB_ET_LA_BANQUE,
        rendu: { toRead, notRead, willWrite: chemin },
        async envoyer() {
          // Le dossier s'essaie avant : une lecture comptée par la banque ne se perd pas faute de place où l'écrire.
          const essai = `${chemin}.ecriture-${process.pid}`;
          try {
            await writeFile(essai, '', { mode: 0o600, flag: 'wx' });
            await rm(essai);
          } catch (err) {
            throw new Arret(2, `Écriture impossible de ${vers} : ${err instanceof Error ? err.message : String(err)}. Rien n’est parti.`);
          }
          const { reading, outcomes } = await coeur.readBankAccounts(store, plans);
          coeur.noteBankReading(store, outcomes, Date.now());
          if (reading.accounts.length) {
            try {
              await writeFile(chemin, `${JSON.stringify(reading, null, 1)}\n`, { mode: 0o600, flag: 'wx' });
            } catch (err) {
              throw new Arret(3, `La banque est lue, mais ${vers} ne s’écrit pas : ${err instanceof Error ? err.message : String(err)}. Rien n’est importé ; relisez-la, vers un autre chemin.`);
            }
          }
          const read = outcomes.flatMap((o) => {
            if (!('reading' in o)) return [];
            const { statement: { lecture, pending, leftAside }, shortened } = coeur.bankAccountRead(o, coeur.bankReadingDay(reading));
            const { from } = o.plan;
            return [{
              ...planRendu(o.plan, ledger),
              operations: lecture.rows.length,
              pending,
              leftAside,
              unreadable: lecture.errors.map((e) => e.message),
              from: from ?? null,
              fromText: coeur.bankFromText(o.plan),
              ...(shortened
                ? { shortened: { firstDay: shortened.firstDay ?? null, text: `La banque a refusé de remonter jusqu’au ${from}. Elle a donné ce qu’elle garde au plus loin : ${shortened.firstDay ? `la lecture porte depuis le ${shortened.firstDay}` : 'aucune opération'}.${shortened.gapSince ? ` Des opérations peuvent manquer depuis le ${shortened.gapSince}, la dernière importée : un relevé de la banque, par importer, les comble.` : ''}` } }
                : {}),
            }];
          });
          const failed = outcomes.flatMap((o) => ('failure' in o ? [{ ...planRendu(o.plan, ledger), reason: o.failure.reason, text: `${o.failure.message}${o.failure.reason === 'ended' ? ' (demander-accord)' : ''}` }] : []));
          const text = [
            ...(reading.accounts.length ? [`${vers} est écrit. Il est en clair : qui l’a lit ces opérations. Importez-le par importer --releve ${vers}, puis supprimez-le ; la commande ne le supprime pas.`] : ['Aucun compte n’a été lu en entier : aucun fichier n’est écrit.']),
            ...(failed.length ? ['Rien n’est importable d’un compte dont la lecture n’a pas abouti.'] : []),
          ].join(' ');
          return { rendu: { written: reading.accounts.length ? chemin : null, read, failed, notRead, text }, code: failed.length ? 3 : 0 };
        },
      };
    }),
  },
  {
    nom: 'retirer-banque',
    portee: { hors: 'elle décrit l’instance et sort de la machine, vers Enable Banking' },
    rend: `le retrait d’une banque, ou de tout ce qui les concerne : la fin de chaque accord est demandée à Enable Banking, puis l’accord, ses comptes et leurs liens s’effacent d’à côté du fichier ; --tout efface aussi la clé et l’identifiant. Si le service ne répond pas, tout s’efface quand même. ${PROPOSE_BANQUE} Validée : « removed », les banques retirées ; « stillOpen », celles dont l’accord reste à retirer chez Enable Banking ou à la banque, avec la raison ; « text », la même chose en clair. Les opérations importées restent.`,
    arguments: [TRAVAIL_DE_LA_BANQUE, { forme: '--banque <nom>', dit: 'la banque à retirer, telle que la commande banque la rend' }, { ...PAYS, dit: 'avec --banque, si deux portent le même nom' }, { forme: '--tout', dit: 'toutes les banques, la clé et l’identifiant' }, VALIDER_LA_BANQUE],
    sorties: { ...SORTIES_BANQUE, 3: 'tout est effacé d’ici, mais le service n’a pas confirmé la fin d’un accord : le résultat dit lequel reste à retirer ailleurs' },
    fait: [verifierFichier, LedgerStore, coeur.readBanking, coeur.removeBank, coeur.bankToken, coeur.bankFailureText, coeur.BankFailure],
    sort: 'jamais — propose sans --valider ; avec, demande à Enable Banking la fin de l’accord, puis efface d’à côté du fichier',
    lancer: versLaBanque(
      'retirer-banque',
      ['--banque', '--pays'],
      async ({ store, lu }) => {
        const s = banqueRenseignee(store);
        const tout = lu.options.has('--tout');
        if (tout === lu.options.has('--banque')) throw new MalAppelee('Donnez ce qu’il faut retirer : --banque <nom>, ou --tout.');
        const visees = tout ? s.banks : [banqueNommee(s, lu)];
        const willErase = tout ? 'La clé et l’identifiant de votre application, l’adresse de retour, tous les accords, leurs comptes et leurs liens.' : `L’accord de « ${visees[0]!.name} », ses comptes et leurs liens.`;
        return {
          willSend: visees.length ? `Une requête par accord (${visees.map((b) => b.name).join(', ')}) : un jeton qui identifie votre application, valable dix minutes, et la session dont la fin est demandée.` : 'Rien : aucune banque n’a donné d’accord.',
          readBy: visees.length ? LU_PAR_EB_ET_LA_BANQUE : 'Personne.',
          rendu: { willErase: `${willErase} Les opérations importées restent.` },
          async envoyer() {
            const { removed, stillOpen } = await coeur.removeBank(store, tout ? 'all' : visees[0]!);
            const text = [
              'Tout ce qui devait l’être est effacé d’à côté du fichier ; les opérations importées restent.',
              ...stillOpen.map((b) => `L’accord de « ${b.name} » reste à retirer chez Enable Banking ou à la banque : ${b.failure.message}`),
            ].join(' ');
            return { rendu: { removed, stillOpen: stillOpen.map(({ name, country, failure }) => ({ name, country, reason: failure.reason })), text }, code: stillOpen.length ? 3 : 0 };
          },
        };
      },
      ['--tout'],
    ),
  },
  // ── La configuration (#544) ──
  {
    nom: 'comptes',
    portee: { dit: 'Les comptes tels que l’écran Comptes les montre, avec ce que l’exemple propose' },
    rend:
      'ce que l’écran Comptes montre, à la date de lecture, sous les états retenus (D56) : « accounts », ses lignes dans l’ordre de l’écran — le compte principal d’abord —, chacune avec ses champs, « main », « toFill » (son solde initial encore à renseigner : non saisi, #535), « state », et, pour un compte tiers (« tracksSettlement »), « principalOwes », sinon « balance » et « unallocated », les mêmes que la commande soldes, nuls et « unknownBalance » vrai pour un compte au solde inconnu, avec « enterBalance » vrai quand l’écran propose d’en saisir le solde ou d’importer ses opérations (#535, point 3) ; pour un compte clos, « stillUsedBy », les tirelires et les flux qui le désignent encore, sauf une tirelire close et un flux dont la validité est finie (#12) ; « resumable » vrai quand l’écran offre d’en reprendre les tirelires sur le compte principal (#514, reprendre-compte). « cushion » : le coussin du compte principal (D41). « counts » : les lignes que fait paraître chaque état ; « hidden » : les lignes rangées. « proposals » : les raccourcis de l’exemple qui restent (« shortcuts »), ce qu’il reste à renseigner du compte principal (« mainAccount »), la ligne d’aide du formulaire d’ajout (« help ») et les genres offerts (« kinds ») — des propositions, que rien ne prend d’office.',
    arguments: [...SOURCE, DATE, ETATS],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, AccountsSection, alive, indexLedger, hasOpeningBalance, hasKnownBalance, computePlan, unknownBalanceProposals, accountBalance, unallocated, settlementBalance, validityState, countStates, stateShown, closedAccountUsers, consolidationOffered, budgetPeriodContaining, budgetSuggestions, aideCompte, todayISO, shortDate, parseCents, formatCents],
    lancer: lecture(['--etats'], ({ ledger }, lu, today) => {
      const vis = visibilite(lu);
      const { comptes } = sectionsLues(ledger, today);
      const idx = indexLedger(ledger);
      const tous = comptes.accounts;
      const montres = comptes.rows(tous.filter((a) => stateShown(vis, validityState(a, today))));
      const aFaire = comptes.principalAFaire;
      const aProposer = new Set(unknownBalanceProposals(ledger, computePlan(ledger, today)));
      return {
        states: vis,
        counts: countStates(tous, (a) => validityState(a, today)),
        hidden: tous.length - montres.length,
        cushion: ledger.settings.principalCushion,
        accounts: montres.map((a) => {
          const { id, ...champs } = a;
          const retenu = closedAccountUsers(ledger, a, today);
          return {
            accountId: id,
            ...champs,
            main: a.kind === 'principal',
            toFill: !hasOpeningBalance(a),
            state: validityState(a, today),
            ...(a.tracksSettlement
              ? { principalOwes: settlementBalance(a, ledger, idx, today) }
              : hasKnownBalance(ledger, a)
                ? { balance: accountBalance(a, ledger, today), unallocated: unallocated(a, ledger, idx, today) }
                : { balance: null, unallocated: null, unknownBalance: true, ...(aProposer.has(a.id) ? { enterBalance: true } : {}) }),
            ...(retenu.names.length ? { stillUsedBy: [...retenu.tirelires.map((t) => ({ tirelireId: t.id })), ...retenu.flows.map((f) => ({ flowId: f.id }))] } : {}),
            ...(consolidationOffered(ledger, a.id, today) ? { resumable: true } : {}),
          };
        }),
        proposals: {
          shortcuts: comptes.restantes,
          mainAccount: aFaire ? { toFill: aFaire, ...comptes.propositions.mainAccount } : null,
          help: comptes.aide ? { name: comptes.aide.name, kind: comptes.aide.kind, balance: comptes.aide.balance } : null,
          kinds: OTHER_ACCOUNT_KINDS,
        },
      };
    }),
  },
  {
    nom: 'flux-prevus',
    portee: { dit: 'Les flux prévus : revenus, charges fixes, échéances et virements' },
    rend:
      'ce que l’écran Flux prévus montre, à la date de lecture, sous les états retenus (D56) : « groups », les revenus et les charges fixes dans l’ordre du projet, puis les échéances et les virements par montant décroissant ; chaque flux avec ses champs, « state », « nextOccurrence » — ou « once », pour un flux qui n’arrive qu’une fois (#592) —, « standingOrder » (un ordre permanent, D57, D60) et, pour un ordre, « recentOccurrences », ses occurrences des trois derniers mois au pointage quand son compte suit ses opérations ; pour une échéance, « provision » : la tirelire qui la provisionne (« provided »), ou que la sienne ne porte aucun besoin d’échéance (« noNeed »), ou qu’aucune ne la provisionne (« none »). Un revenu qui saute des mois porte « spread » (#587) : « offered », il peut se répartir sur l’année, et « perPeriod », ce que cela donnerait par période ; « spread », il est réparti, avec sa réserve (« tirelireId »), ce qu’elle verse par période (« perPeriod »), et, dans « steps », ce qu’elle versera à partir d’une période à venir, le compte où l’argent attend (« placement »), les comptes offerts (« accounts ») et si ce choix se modifie là (« editable ») ; « elsewhere », il va déjà à d’autres tirelires. Un revenu saisonnier porte « season » (#626) : « annualTotal », son total de l’année, « months », ses mois dans l’ordre de la saison, et « label », ces mois en toutes lettres ; il est toujours réparti, et n’a pas de « nextOccurrence ». « counts », « hidden ». « proposals » : les raccourcis de l’exemple qui restent, par genre, chacun avec toutes ses versions (D51) ; la ligne d’aide de chaque formulaire (« help » : revenus et charges fixes, avec le compte qu’elle désigne ici et ses champs avancés ; échéance et virement, celle du panneau) ; ce que les menus du formulaire d’ajout offrent (« menus » : les comptes ouverts, les tirelires, et les catégories dans l’ordre du rangement, chaque sous-catégorie sous sa parente, avec « level », son niveau). Chaque flux porte aussi « menus », ce que les menus de sa ligne et de son panneau offrent : « accounts », les comptes ouverts plus celui qu’il désigne déjà, et « counterpartAccounts », ceux de la contrepartie, plus celle qu’il désigne déjà, sans son compte (D56). Une charge fixe qui se rattache à un matelas, ou qui l’est, porte « buffer » (D98) : la tirelire où elle est rattachée (null : aucune), « covered », le matelas de cette tirelire la couvre, et « menu », les tirelires où elle peut se rattacher.',
    arguments: [...SOURCE, DATE, ETATS],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, IncomeChargesSection, alive, validityState, countStates, stateShown, flowGroups, nextOccurrence, standingOrderTarget, recentOrderOccurrences, dueDateProvision, readChargeBuffer, isSeasonal, seasonMonthsLabel, openAccounts, categoryRows, aideFlux, aidesDeFluxPrevu, parNom, versionMontree, montantAide, parseDate, isOnce, onceLabel],
    lancer: lecture(['--etats'], ({ ledger }, lu, today) => {
      const vis = visibilite(lu);
      const { flux, cible } = sectionsLues(ledger, today);
      const principalId = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id ?? '';
      const tous = flux.flows;
      const montres = tous.filter((f) => stateShown(vis, validityState(f, today)));
      const aide = (genre: IncomeChargeKind) => {
        const a = flux.aide(genre);
        return a ? { name: a.name, amount: a.amount, interval: a.interval, unit: a.unit, day: a.day, date: flux.valeurs(genre).date || null, accountId: flux.compteDuFlux(a.version), advanced: flux.valeursAvancees(genre) } : null;
      };
      return {
        states: vis,
        counts: countStates(tous, (f) => validityState(f, today)),
        hidden: tous.length - montres.length,
        groups: flowGroups(montres).map((g) => ({
          kind: g.kind,
          flows: g.flows.map((f) => ({
            ...fluxRendu(ledger, f, today, principalId),
            ...repartitionRendue(flux, f),
            // Ce que les menus de la ligne et de son panneau offrent : les comptes ouverts, plus celui qu'elle désigne déjà (D56).
            menus: {
              accounts: flux.comptesDeLaLigne(f).map((a) => ({ accountId: a.id })),
              counterpartAccounts: openAccounts(flux.accounts, cible.asOf, f.counterpartAccountId)
                .filter((a) => a.id !== f.accountId)
                .map((a) => ({ accountId: a.id })),
            },
          })),
        })),
        proposals: {
          shortcuts: (['income', 'fixedCharge'] as const).map((genre) => ({ kind: genre, flows: flux.restants(genre).map((g) => ({ name: g.name, amount: flux.montantDuRaccourci(g), versions: g.versions.map((v) => ({ ...v, accountId: flux.compteDuFlux(v) })) })) })),
          help: { income: aide('income'), fixedCharge: aide('fixedCharge'), dueDate: aidesDeFluxPrevu('dueDate'), transfer: aidesDeFluxPrevu('transfer') },
          menus: {
            accounts: openAccounts(alive(ledger.accounts), cible.asOf).map((a) => ({ accountId: a.id })),
            tirelires: alive(ledger.tirelires).map((t) => ({ tirelireId: t.id })),
            categories: categoryRows(ledger).map(rangRendu),
          },
        },
      };
    }),
  },
  {
    nom: 'tirelires',
    portee: { dit: 'Les tirelires et leurs besoins, rangées par compte où elles dorment' },
    rend:
      'ce que l’écran Tirelires montre, à la date de lecture, sous les états retenus, aux deux niveaux de D56 (la tirelire, ses besoins) : « shelves », les cartes rangées par compte de placement (D94), et « orphans », à part, celles dont le compte où elles se rangent n’existe plus ; chaque carte avec « state », « balance », « placement » (voulu, D20), « position » (réelle, D38), « openingBalances » (le solde initial, un montant par compte, D19), « openingTotal » (sa somme, ce que la carte dit « déjà de côté »), « openingDate », « rollover », le report de la période lue, « rollovers », la liste de ses reports quand il y en a plusieurs, chacun après le premier avec « from », le jour d’où il vaut, « rolloverNotice », ce que la carte dit d’un report qui n’a pas commencé (#680), et « needs », ses besoins que les états retenus laissent voir — en vigueur, puis à venir, puis clos, chacun dans l’ordre de ses priorités —, avec leurs champs, « state » et, pour une échéance, « paidBy », le flux qui la paie, ou null, et, pour une charge à montant variable (#624), « annualTotal », son total de l’année, et, pour une dépense qui n’arrive qu’une fois (#592), « once » : ce qu’elle demande par période, et sur combien de périodes, et, pour un matelas (D98), « part », ce qu’il met de côté par période, 0 quand elle est arrêtée, et « charges », ce qu’il couvre — à venir, ce qu’il couvrira à son début, clos, ce qu’il couvrait à sa fin. « counts » : les cartes que fait paraître chaque état ; « hidden ». « proposals » : les raccourcis de l’exemple qui restent, chacun avec ses besoins et le flux de son échéance ; les lignes d’aide des formulaires d’ajout (budget, échéance, objectif, besoin d’une carte, panneaux) ; les comptes offerts au placement d’une tirelire nouvelle. Chaque carte porte aussi « menus » : « placementAccounts » et « openingAccounts », les comptes qu’offrent les menus de son placement et de son solde initial, les ouverts plus ceux qu’il désigne déjà (D56).',
    arguments: [...SOURCE, DATE, ETATS],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, placementText, TirelireSection, tirelireFilter, tirelireNeeds, tirelireShelves, tirelireValidityState, tirelireBalance, tirelireRealPosition, rolloverOn, rolloversOf, rolloverText, declaredRollover, needName, pendingRolloverText, openingTotal, dueDatePaidBy, variableChargeTotal, bufferPart, bufferCharges, validityState, activeAt, openAccounts, tirelireGenreOf, montantDeLaTirelire, besoinMontre, aideCourant, aidePeriodique, aideEpargne, aideBesoin, aidesDeTirelire, aidesDeBesoin, readAlerts, tirelireShelfAccount, divideCents, monthsOf, onceReadingOf, onceLabel],
    lancer: lecture(['--etats'], ({ ledger }, lu, today) => {
      const vis = visibilite(lu);
      const { tirelires } = sectionsLues(ledger, today);
      const filtre = tirelireFilter(ledger, vis, today);
      const rayons = tirelireShelves(ledger, today, filtre.visible);
      const idx = indexLedger(ledger);
      const carte = (t: Tirelire) => ({
        tirelireId: t.id,
        state: tirelireValidityState(t, idx, today),
        balance: tirelireBalance(t, idx, today),
        placement: t.placement,
        position: tirelireRealPosition(t, idx, today),
        openingBalances: t.openingBalances,
        openingTotal: openingTotal(t),
        openingDate: t.openingDate,
        rollover: rolloverOn(t, budgetPeriodContaining(today, ledger.settings.periodStartDay).start),
        ...(rolloversOf(t).length > 1 ? { rollovers: rolloversOf(t) } : {}),
        rolloverNotice: pendingRolloverText(t, today, ledger.settings.periodStartDay) || undefined,
        needs: filtre.needsShown(t).map((n) => besoinRendu(ledger, n, today)),
        // Les comptes qu'offre le menu de son placement : les ouverts, plus ceux qu'il désigne déjà (D56).
        menus: {
          placementAccounts: openAccounts(alive(ledger.accounts), today, ...t.placement.map((p) => p.accountId)).map((a) => ({ accountId: a.id })),
          // Ceux qu'offre le menu de son solde initial, au panneau : les ouverts, plus ceux qu'il désigne déjà (D56, #483).
          openingAccounts: openAccounts(alive(ledger.accounts), today, ...t.openingBalances.map((p) => p.accountId)).map((a) => ({ accountId: a.id })),
        },
      });
      const genres: TirelireGenre[] = ['everyday', 'periodic', 'savings'];
      return {
        states: vis,
        counts: filtre.counts,
        hidden: filtre.hidden,
        shelves: rayons.byAccount.map((g) => ({ accountId: g.account.id, tirelires: g.tirelires.map(carte) })),
        orphans: rayons.orphans.map(carte),
        proposals: {
          shortcuts: genres.flatMap((g) => tirelires.restantes(g).map((p) => tirelireProposee(p, today))),
          help: {
            everyday: tirelires.aideBudget ? { name: tirelires.aideBudget.name, amount: tirelires.aideBudget.amount, keep: tirelires.aideBudget.keep } : null,
            periodic: tirelires.aideEcheance ? { ...tirelires.aideEcheance, ligne: undefined, accountId: tirelires.compteNommeOuPrincipal(tirelires.aideEcheance.accountName) } : null,
            savings: tirelires.aideObjectif ? { name: tirelires.aideObjectif.name, monthly: tirelires.aideObjectif.monthly, target: tirelires.aideObjectif.target } : null,
            cardNeed: tirelires.aideBesoinAjoute ? { name: tirelires.aideBesoinAjoute.name, amount: tirelires.aideBesoinAjoute.amount } : null,
            tirelirePanel: aidesDeTirelire(),
            needPanel: Object.fromEntries(NEED_KINDS.map((k) => [k, aidesDeBesoin(k)])),
          },
          menus: { placementAccounts: openAccounts(alive(ledger.accounts), today).map((a) => ({ accountId: a.id })) },
        },
      };
    }),
  },
  {
    nom: 'categories',
    portee: { dit: 'Les catégories et leurs sous-catégories, avec leur tirelire par défaut' },
    rend:
      'ce que l’écran Catégories montre : « natures », les dépenses puis les revenus, chacune par ordre alphabétique, chaque sous-catégorie sous sa parente (« sub »), à tout niveau ; chaque catégorie avec « level », son niveau (1 : une catégorie principale), « parentId », « tirelireId », sa tirelire par défaut (D32), et « flows », les flux qui la portent. « proposals » : les raccourcis de l’exemple qui restent (D46, D61), chacun avec sa tirelire par défaut, les flux qu’elle porterait ici (« flowsHere ») et la catégorie d’ici sous laquelle elle se rangerait, ou null (« parentHere ») ; la ligne d’aide du formulaire, par nature ; ce que les menus offrent : par nature, les parentes possibles d’une catégorie nouvelle, et les tirelires. Chaque catégorie porte aussi « menus » : « parents », ses parentes possibles, de même nature, ni elle-même ni l’une de ses descendantes. Les parentes possibles viennent dans le même ordre, chacune avec son « level ».',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, CategorySection, categoryRows, possibleParents, categoryDescendants, aideCategorieDeNature, aideCategorie, aidesDeCategorie, ligneDAide, findCategoryByName],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const { categories } = sectionsLues(ledger, today);
      const natures: CategoryNature[] = ['expense', 'income'];
      return {
        natures: natures.map((nature) => ({
          nature,
          categories: categoryRows(ledger, nature).map(({ c, level }) => {
            const d = categories.details(c);
            return { categoryId: c.id, level, sub: level > 1, ...(c.parentId ? { parentId: c.parentId } : {}), ...(c.tirelireId ? { tirelireId: c.tirelireId } : {}), flows: d.flows.map((f) => ({ flowId: f.id })), menus: { parents: possibleParents(ledger, nature, c.id).map(rangRendu) } };
          }),
        })),
        proposals: {
          shortcuts: categories.restantes.map((p) => ({ ...p, flowsHere: categories.fluxLies(p).map((f) => ({ flowId: f.id })), parentHere: categories.parenteIci(p)?.id ?? null })),
          help: Object.fromEntries(natures.map((n) => [n, categories.aideDuFormulaire(n) ? { name: categories.aideDuFormulaire(n)!.name, nature: n } : null])),
          // Sans nature choisie, la ligne d'aide de l'assistant : le premier raccourci restant, à défaut la première catégorie de l'exemple (D43).
          helpAnyNature: aideCategorie(categories.restantes, categories.propositions) ?? null,
          exampleNames: Object.fromEntries(natures.map((n) => [n, aidesDeCategorie(n).name ?? null])),
          menus: {
            parents: Object.fromEntries(natures.map((n) => [n, possibleParents(ledger, n).map(rangRendu)])),
            tirelires: alive(ledger.tirelires).map((t) => ({ tirelireId: t.id })),
          },
        },
      };
    }),
  },
  {
    nom: 'prendre-exemple',
    portee: { dit: 'Crée la ligne que propose un raccourci de l’exemple' },
    rend:
      'le geste d’un raccourci de l’exemple (D46, principe 4) : crée ce que crée à l’écran le raccourci que la demande nomme, avec ses liens — un compte, avec son solde au début de la période et, s’il est clos, sa clôture la veille ; un revenu ou une charge fixe, avec toutes ses versions (D51), sur le compte que l’exemple nomme s’il existe, le compte principal sinon ; une tirelire, avec ses besoins et le flux de son échéance ; une catégorie, posée sur les flux du même nom qui n’en portent pas — ou, avec --principal, renseigne le compte principal sans remplacer un nom ni un solde déjà posés. Un raccourci qui ne reste plus, ou que la demande ne nomme pas, est refusé ; aucun n’est pris d’office. « shortfalls » : le manque des échéances écrites (principe 1.4).',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--ecran comptes|flux-prevus|tirelires|categories', dit: 'l’écran du raccourci' },
      { forme: '--nom <nom>', dit: 'le nom du raccourci, tel que la lecture de l’écran le rend' },
      { forme: '--nature expense|income', dit: 'pour une catégorie, si deux raccourcis portent le même nom' },
      { forme: '--principal', dit: 'renseigner le compte principal (écran comptes), au lieu d’un raccourci nommé' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, AccountsSection, IncomeChargesSection, TirelireSection, CategorySection, suggestedFlow, suggestedTirelire, suggestedNeed, suggestedCategory, readAlerts, writeEcriture],
    ecrit: { essai: async (dossier) => ['--date', (await configurationEssai(dossier)).date, '--ecran', 'categories', '--nom', budgetSuggestions().categories[0]!.name] },
    lancer: configuration(
      ['--ecran', '--nom', '--nature'],
      ({ cible, lu }) => {
        const ecran = parmi(lu, '--ecran', ['comptes', 'flux-prevus', 'tirelires', 'categories'] as const) ?? (() => { throw new MalAppelee('Donnez l’écran du raccourci : --ecran.'); })();
        const s = sectionsDe(cible);
        if (lu.options.has('--principal')) {
          if (ecran !== 'comptes') throw new MalAppelee('--principal ne vaut que pour l’écran comptes.');
          if (!s.comptes.appliquerPrincipal(s.comptes.propositions.mainAccount)) refuser('Le compte principal est déjà renseigné : son nom et son solde restent.');
          return { mainAccount: true };
        }
        const nom = requis(lu, '--nom', 'le nom du raccourci');
        const plusLa = () => refuser(`Le raccourci « ${nom} » ne reste plus : une ligne du même nom existe déjà.`);
        const inconnu = () => refuser(`Aucun raccourci de l’exemple ne s’appelle « ${nom} » à l’écran ${ecran}.`);
        if (ecran === 'comptes') {
          const p = s.comptes.restantes.find((x) => x.name === nom);
          if (p) return void s.comptes.appliquer(p);
          return s.comptes.propositions.accounts.some((x) => x.name === nom) ? plusLa() : inconnu();
        }
        if (ecran === 'flux-prevus') {
          const genres = (['income', 'fixedCharge'] as const).filter((g) => s.flux.exemple(g).some((x) => x.name === nom));
          if (!genres.length) return inconnu();
          const genre = genres[0]!;
          const g = s.flux.restants(genre).find((x) => x.name === nom);
          if (!g) return plusLa();
          return void s.flux.appliquer(g, genre);
        }
        if (ecran === 'tirelires') {
          const p = s.tirelires.propositions.tirelires.find((x) => x.name === nom);
          if (!p) return inconnu();
          if (s.tirelires.dejaPris(nom)) return plusLa();
          return void s.tirelires.appliquer(p);
        }
        const nature = parmi(lu, '--nature', CATEGORY_NATURES);
        const toutes = s.categories.propositions.filter((x) => x.name === nom && (!nature || x.nature === nature));
        if (!toutes.length) return inconnu();
        if (toutes.length > 1) refuser(`Deux raccourcis s’appellent « ${nom} » : précisez la nature (--nature).`);
        const p = s.categories.restantes.find((x) => x === toutes[0]);
        if (!p) return plusLa();
        s.categories.appliquer(p);
      },
      ['--principal'],
    ),
  },
  {
    nom: 'ajouter-compte',
    portee: { dit: 'Ajoute un compte' },
    rend: 'le formulaire « Ajouter un compte » de l’écran Comptes : un compte, avec son solde initial au début de la période s’il est saisi, sans solde initial sinon (#535) ; une saisie qui recopie la ligne d’aide crée ce que crée son raccourci (#214). Un nom vide : le message de l’écran.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--nom <nom>', dit: 'le nom du compte' }, { forme: '--genre courant|epargne', dit: 'le genre ; sans lui, celui de la ligne d’aide' }, { forme: '--solde <centimes>', dit: 'le solde initial, au début de la période ; sans lui, non saisi (#535)' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, AccountsSection, recopieCompte, writeEcriture],
    ecrit: { essai: async () => ['--nom', 'Compte d’essai', '--solde', '1000'] },
    lancer: configuration(['--nom', '--genre', '--solde'], ({ cible, lu }) => {
      const shortcut = ajoute(sectionsDe(cible).comptes.ajouter({ name: lu.options.get('--nom') ?? '', kind: genreDeCompte(lu), balance: montantLu(lu, '--solde') }));
      return { shortcut };
    }),
  },
  {
    nom: 'ajouter-flux',
    portee: { dit: 'Ajoute un revenu, une charge fixe, une échéance ou un virement prévu' },
    rend:
      'l’ajout d’un flux prévu à l’écran Flux prévus : pour un revenu ou une charge fixe, le formulaire de la section, avec ses champs avancés — le montant en positif ; « tous les 1 mois », la première occurrence au dernier jour passé de ce jour ; à tout autre rythme, à la date donnée (--le), sans laquelle il est refusé (#587) —, une saisie qui recopie la ligne d’aide créant ce que crée son raccourci (#214) ; un revenu qui saute des mois se répartit sur l’année (--repartir oui, #587) : sa réserve et son versement se créent avec lui, « spread » le rend ; un revenu saisonnier (--saisonnier oui, #626) se donne par son total de l’année et ses mois, sans montant, rythme ni date : il est toujours réparti, et « season » rend le total qui résulte de ses mois ; un total absent, nul ou négatif, aucun mois ou les douze sont refusés ; pour une échéance ou un virement, le panneau « Ajouter une échéance ou un virement ». Ce que le formulaire refuse — un nom vide, un montant absent ou non positif, un motif invalide, une échéance sans tirelire, un virement sans contrepartie — : le message de l’écran ; un compte clos, que les menus n’offrent pas, est refusé (D56). « shortcut » : la saisie recopiait la ligne d’aide.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--genre income|fixedCharge|dueDate|transfer', dit: 'le genre du flux' },
      { forme: '--nom <nom>', dit: 'le nom' },
      { forme: '--montant <centimes>', dit: 'le montant, en positif' },
      { forme: '--jour <n>', dit: 'revenu ou charge fixe, « tous les 1 mois » : le jour de la première occurrence ; sans lui, celui de la ligne d’aide' },
      { forme: '--tous-les <n>', dit: 'le rythme : tous les n…' },
      { forme: '--unite day|week|month|year', dit: '… jours, semaines, mois ou ans (D47)' },
      { forme: '--compte <id|nom>', dit: 'le compte ; sans lui, celui de la ligne d’aide, ou le compte principal' },
      { forme: '--tirelire <id|nom>', dit: 'échéance : la tirelire qui la paie' },
      { forme: '--contrepartie <id|nom>', dit: 'virement : le compte de contrepartie' },
      { forme: '--le AAAA-MM-JJ', dit: 'la première occurrence : d’un revenu ou d’une charge fixe à un autre rythme que « tous les 1 mois » ; d’une échéance ou d’un virement, sans elle, la date de lecture' },
      { forme: '--saisonnier oui|non', dit: 'un revenu saisonnier, donné par --total-annee et --mois (#626)' },
      ARG_TOTAL_SAISON,
      ARG_REPARTIR,
      ARG_ATTEND,
      ...ARGS_AVANCES,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, IncomeChargesSection, lastDayOnOrBefore, completerAvecLesChampsAvances, recopieFlux, newDueDateFlow, flowPanelFields, saveFlowPanel, closedAccountRefusal, monthlyRhythm, writeEcriture],
    ecrit: { essai: async () => ['--genre', 'fixedCharge', '--nom', 'Charge d’essai', '--montant', '2500', '--jour', '3'] },
    lancer: configuration(['--genre', '--nom', '--montant', '--jour', '--tous-les', '--unite', '--compte', '--tirelire', '--contrepartie', '--le', '--saisonnier', '--total-annee', '--repartir', '--attend-sur', ...OPTIONS_AVANCEES], ({ cible, lu, today }) => {
      const genre = parmi(lu, '--genre', PLANNED_FLOW_KINDS) ?? (() => { throw new MalAppelee('Donnez le genre du flux : --genre.'); })();
      const ledger = cible.ledger;
      if (genre === 'income' || genre === 'fixedCharge') {
        // Ce qu'un revenu ou une charge fixe n'emploie pas se vérifie aussi : une ligne inconnue ne se tait pas (#798).
        idDesigne(ledger.tirelires, lu, '--tirelire', (t) => t.name, 'tirelire');
        idDesigne(ledger.accounts, lu, '--contrepartie', (a) => a.name, 'compte');
        const flux = sectionsDe(cible).flux;
        const compte = idDesigne(ledger.accounts, lu, '--compte', (a) => a.name, 'compte');
        const deja = new Set(flux.flows.map((f) => f.id));
        const cree = () => flux.flows.find((f) => !deja.has(f.id))!;
        if (ouiNon(lu, '--saisonnier')) {
          refuserHorsSaison(lu, ['--repartir', '--variable', '--tolerance-montant', '--tolerance-pct']);
          const mois = moisDemandes(lu, { interval: 1, unit: 'month' });
          const avance = champsAvancesDemandes(ledger, lu, flux.valeursAvancees(genre), { interval: 1, unit: 'month' });
          const saisie = { name: lu.options.get('--nom') ?? '', amount: undefined, accountId: compte || undefined, seasonal: true, annualTotal: montantLu(lu, '--total-annee'), months: mois, waitAccountId: attendSur(ledger, lu) };
          const shortcut = ajoute(flux.ajouter(genre, saisie, avance));
          return { shortcut, ...repartitionRendue(flux, cree()) };
        }
        if (lu.options.has('--total-annee')) refuser('Le total de l’année ne se donne que pour un revenu saisonnier : --saisonnier oui.');
        const entree = { name: lu.options.get('--nom') ?? '', amount: montantLu(lu, '--montant'), interval: entierLu(lu, '--tous-les'), unit: parmi(lu, '--unite', UNITES), day: entierLu(lu, '--jour'), date: dateLue(lu, '--le'), accountId: compte || undefined, spread: ouiNon(lu, '--repartir') };
        const valeurs = flux.valeurs(genre, entree);
        const mensuel = monthlyRhythm({ interval: Math.max(1, valeurs.interval || 1), unit: valeurs.unit });
        if (mensuel && entree.date) refuser('Un rythme « tous les 1 mois » se donne par son jour (--jour).');
        if (!mensuel && entree.day !== undefined) refuser('Le jour ne se donne que pour un rythme « tous les 1 mois » ; pour un autre rythme, donnez la date (--le).');
        const attend = attendSur(ledger, lu);
        if (attend !== undefined && !entree.spread) refuser('Seul un revenu réparti sur l’année a un compte où son argent attend : --attend-sur se donne avec --repartir oui.');
        const avance = champsAvancesDemandes(ledger, lu, flux.valeursAvancees(genre), valeurs);
        const shortcut = ajoute(flux.ajouter(genre, entree, avance));
        if (!entree.spread) return { shortcut };
        if (attend !== undefined) siRefus(flux.changerCompteDAttente(cree(), attend));
        return { shortcut, ...repartitionRendue(flux, cree()) };
      }
      if (lu.options.has('--repartir') || lu.options.has('--attend-sur')) refuser('Seul un revenu se répartit sur l’année.');
      if (lu.options.has('--saisonnier') || lu.options.has('--total-annee')) refuser('Seul un revenu peut être saisonnier.');
      const nouveau = newDueDateFlow(ledger, uuidv7(), today);
      const form = panneauFluxDemande(ledger, lu, { ...flowPanelFields(nouveau), kind: genre, amount: undefined });
      const r = saveFlowPanel(ledger, today, nouveau, form);
      if (!r.ok) refuser(r.message);
      cible.upsert('plannedFlows', r.row);
      return { flowId: r.row.id };
    }),
  },
  {
    nom: 'ajouter-tirelire',
    portee: { dit: 'Ajoute une tirelire avec son premier besoin' },
    rend:
      'le formulaire « Ajouter une tirelire » de l’écran Tirelires, pour chacun de ses trois genres : un budget par période (montant par période, report), une dépense à échéance (montant de la facture, rythme en mois, prochaine échéance, avec ou sans son flux, son compte), un objectif d’épargne (montant par période, cible). Une saisie qui recopie la ligne d’aide crée ce que crée son raccourci (#214). Ce que le formulaire refuse — un nom vide, un montant absent ou non positif, une échéance sans date — : le message de l’écran ; un compte clos est refusé (D56). « Une seule fois » (#592), une échéance se répartit de la période en cours à celle de sa date ; « once » rend ce qu’elle demande par période (« perPeriod ») et sur combien de périodes (« periods ») ; une date passée est refusée. Donnée par son total de l’année (#624), une échéance reçoit pour montant la moyenne par facture, au centime ; « annual » la rend, avec ce qu’il faut mettre de côté par mois et le total de l’année qui en résulte (« amount », « perMonth », « annualTotal »), et son flux est marqué variable. « shortfalls » : le manque de l’échéance enregistrée (principe 1.4).',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--genre budget|echeance|objectif', dit: 'le genre de la tirelire' },
      { forme: '--nom <nom>', dit: 'le nom' },
      { forme: '--montant <centimes>', dit: 'budget : par période ; échéance : la facture' },
      TOTAL_ANNEE,
      { forme: '--garder oui|non', dit: 'budget : garder ce qui n’a pas été dépensé ; sans lui, comme la ligne d’aide' },
      { forme: '--tous-les-mois <n>', dit: 'échéance : le rythme, en mois' },
      UNE_SEULE_FOIS,
      { forme: '--echeance AAAA-MM-JJ', dit: 'échéance : la prochaine échéance, ou la date d’une dépense unique' },
      { forme: '--prelevement oui|non', dit: 'échéance : attendre un prélèvement (son flux)' },
      { forme: '--compte <id|nom>', dit: 'échéance : le compte du prélèvement' },
      { forme: '--mensualite <centimes>', dit: 'objectif : combien mettre de côté par période' },
      { forme: '--cible <centimes>', dit: 'objectif : la cible' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, recopieCourant, recopiePeriodique, recopieEpargne, readAnnualTotal, readAlerts, writeEcriture, readOnce, onceReadingOf, onceLabel],
    ecrit: { essai: async () => ['--genre', 'objectif', '--nom', 'Objectif d’essai', '--mensualite', '5000'] },
    lancer: configuration(
      ['--genre', '--nom', '--montant', '--total-annee', '--garder', '--tous-les-mois', '--echeance', '--prelevement', '--compte', '--mensualite', '--cible'],
      ({ cible, lu }) => {
        const genre = parmi(lu, '--genre', ['budget', 'echeance', 'objectif'] as const) ?? (() => { throw new MalAppelee('Donnez le genre de la tirelire : --genre.'); })();
        const t = sectionsDe(cible).tirelires;
        const name = lu.options.get('--nom') ?? '';
        const total = totalAnneeLu(lu);
        if (total && genre !== 'echeance') throw new MalAppelee(TOTAL_ECHEANCE_SEULE);
        const once = uneSeuleFois(lu, ['--tous-les-mois', '--total-annee']);
        if (once && genre !== 'echeance') throw new MalAppelee('--une-seule-fois ne se donne que pour une dépense à échéance.');
        // Avant les genres qui ne l'emploient pas : une ligne inconnue ne se tait pas (#798).
        const compte = idDesigne(cible.ledger.accounts, lu, '--compte', (a) => a.name, 'compte');
        if (genre === 'budget') return { shortcut: ajoute(t.addEveryday({ name, amount: montantLu(lu, '--montant'), keep: ouiNon(lu, '--garder') })) };
        if (genre === 'objectif') return { shortcut: ajoute(t.addSavings({ name, monthly: montantLu(lu, '--mensualite'), target: montantLu(lu, '--cible') })) };
        const echeance = dateLue(lu, '--echeance');
        const months = entierLu(lu, '--tous-les-mois');
        const lecture = lectureDuTotal(total, t.evEcheance({ months }).months);
        const avant = new Set(cible.ledger.needs.map((n) => n.id));
        const shortcut = ajoute(t.addPeriodic({ name, amount: montantLu(lu, '--montant'), ...total, months, once, ...(echeance !== undefined ? { dueDate: echeance } : {}), withFlow: ouiNon(lu, '--prelevement'), accountId: compte || undefined }));
        return { ...lecture, ...(once ? uniqueEcrit(cible.ledger, cible.ledger.needs.find((n) => !avant.has(n.id))?.id) : {}), shortcut };
      },
      ['--une-seule-fois'],
    ),
  },
  {
    nom: 'ajouter-besoin',
    portee: { dit: 'Ajoute un besoin à une tirelire' },
    rend:
      'l’ajout d’un besoin à une tirelire : sans --panneau, le formulaire de sa carte — un besoin par période, en vigueur dès la période en cours (sur une tirelire qui a un passé, à partir d’elle, sans doter les périodes closes, #677), à la priorité par défaut, une saisie qui recopie la ligne d’aide créant ce que crée son raccourci (#214) — ; avec --panneau, le panneau « Ajouter un besoin », de tout genre, à la priorité par défaut de son genre, ou une échéance qui n’arrive qu’une fois (#592), avec « once », ce qu’elle demande par période et sur combien de périodes ; sur une tirelire qui a un passé, le panneau commence à la période en cours, --debut le change, --debut aucune le vide, et « pastNotice » dit alors que le besoin compte dans des périodes passées (#677). Ce que le formulaire ou le panneau refusent : le message de l’écran. Donnée par son total de l’année (#624), une échéance reçoit pour montant la moyenne par facture, au centime ; « annual » la rend, avec ce qu’il faut mettre de côté par mois et le total de l’année qui en résulte (« amount », « perMonth », « annualTotal »). « shortfalls » : le manque d’une échéance enregistrée (principe 1.4).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--tirelire <id|nom>', dit: 'la tirelire' }, { forme: '--panneau', dit: 'par le panneau « Ajouter un besoin » plutôt que par la carte' }, UNE_SEULE_FOIS, ...ARGS_PANNEAU_BESOIN, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, recopieBesoin, newNeedPanel, addedNeedStart, addedNeedReachesPast, needKindDefaults, saveNeedPanel, readAnnualTotal, readAlerts, writeEcriture, readOnce, onceReadingOf, onceLabel],
    ecrit: { essai: async (dossier) => ['--tirelire', (await configurationEssai(dossier)).tirelire, '--nom', 'Besoin d’essai', '--montant', '1500'] },
    lancer: configuration(
      ['--tirelire', ...OPTIONS_PANNEAU_BESOIN],
      ({ cible, lu, today }) => {
        const t = uneTirelire(cible.ledger, lu);
        if (!lu.options.has('--panneau')) {
          if (lu.options.has('--une-seule-fois')) throw new MalAppelee('--une-seule-fois se donne avec --panneau : la carte n’ajoute qu’un besoin par période.');
          if (lu.options.has('--total-annee')) throw new MalAppelee('--total-annee se donne avec --panneau : la carte n’ajoute qu’un besoin par période.');
          const shortcut = ajoute(sectionsDe(cible).tirelires.addNeedTo(t, { name: lu.options.get('--nom') ?? '', amount: montantLu(lu, '--montant') }));
          return { tirelireId: t.id, shortcut };
        }
        const once = uneSeuleFois(lu, ['--tous-les', '--total-annee', '--debut', '--fin']);
        const panneau = { ...panneauBesoinDemande(lu, newNeedPanel(today, once ? '' : addedNeedStart(cible.ledger, t.id, today))), once };
        if (once && panneau.kind !== 'dueDate') throw new MalAppelee('--une-seule-fois ne se donne que pour une dépense à échéance (--genre dueDate).');
        const r = saveNeedPanel({ id: uuidv7(), tirelireId: t.id }, panneau, { ledger: cible.ledger, asOf: today });
        if (!r.ok) refuser(r.message);
        const passe = !once && addedNeedReachesPast(cible.ledger, today, t.id, panneau.activeFrom, panneau.activeTo);
        cible.upsert('needs', r.row);
        return { tirelireId: t.id, needId: r.row.id, ...(passe ? { pastNotice: ADDED_NEED_PAST_NOTICE } : {}), ...uniqueRendu(r.row), ...lectureDuTotal(totalAnneeLu(lu), panneau.interval) };
      },
      ['--panneau', '--une-seule-fois'],
    ),
  },
  {
    nom: 'ajouter-categorie',
    portee: { dit: 'Ajoute une catégorie de dépense ou de revenu' },
    rend:
      'le formulaire « Ajouter une catégorie » de l’écran Catégories : une catégorie, de sa nature, avec sa parente et sa tirelire par défaut (que seule une dépense porte, D32) ; avec le nom et la nature de la ligne d’aide, sans rien d’autre, elle crée ce que crée son raccourci, liens compris (#214). Un nom vide, un doublon de même nature (D61), une parente d’une autre nature : le message de l’écran.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--nom <nom>', dit: 'le nom' },
      { forme: '--nature expense|income', dit: 'la nature ; sans elle, celle de la ligne d’aide' },
      { forme: '--parente <id|nom>', dit: 'la catégorie parente' },
      { forme: '--tirelire <id|nom>', dit: 'la tirelire par défaut, pour une dépense (D32)' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, CategorySection, categoryDuplicate, recopieCategorie, writeEcriture],
    ecrit: { essai: async () => ['--nom', 'Catégorie ajoutée d’essai', '--nature', 'expense'] },
    lancer: configuration(['--nom', '--nature', '--parente', '--tirelire'], ({ cible, lu }) => {
      const ledger = cible.ledger;
      const parentId = idDesigne(ledger.categories, lu, '--parente', (c) => c.name, 'catégorie') || undefined;
      const tirelireId = idDesigne(ledger.tirelires, lu, '--tirelire', (t) => t.name, 'tirelire') || undefined;
      const shortcut = ajoute(sectionsDe(cible).categories.ajouter({ name: lu.options.get('--nom') ?? '', nature: parmi(lu, '--nature', CATEGORY_NATURES) }, { parentId, tirelireId }));
      return { shortcut };
    }),
  },
  {
    nom: 'corriger-compte',
    portee: { dit: 'Corrige le nom, la banque, le numéro, le genre ou le solde d’un compte' },
    rend:
      'la correction sur place d’une ligne de l’écran Comptes, avec ses règles : le nom, la banque, le numéro, le genre (pas celui du compte principal) et le solde — celui du début de la période ; la date d’ouverture ne change pas, sauf celle du compte principal encore à renseigner —, et, sur la ligne du compte principal, le coussin (D41). Un coussin négatif est refusé ; une correction qui ne change rien n’écrit rien.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--compte <id|nom>', dit: 'le compte' },
      { forme: '--nom <nom>', dit: 'le nom' },
      { forme: '--banque <banque>|aucune', dit: 'la banque' },
      { forme: '--numero <numéro>|aucun', dit: 'le numéro ou l’IBAN' },
      { forme: '--genre courant|epargne', dit: 'le genre' },
      { forme: '--solde <centimes>', dit: 'le solde au début de la période' },
      { forme: '--coussin <centimes>', dit: 'le coussin du compte principal' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, AccountsSection, openingFollowingPlacement, writeEcriture],
    ecrit: { essai: async (dossier) => ['--compte', (await configurationEssai(dossier)).compte, '--banque', 'Banque d’essai'] },
    lancer: configuration(['--compte', '--nom', '--banque', '--numero', '--genre', '--solde', '--coussin'], ({ cible, lu }) => {
      const s = sectionsDe(cible).comptes;
      const id = unCompte(cible.ledger, lu).id;
      const actuel = () => s.accounts.find((a) => a.id === id)!;
      const principal = actuel().kind === 'principal';
      const nom = lu.options.get('--nom');
      if (nom !== undefined) {
        if (!nom.trim()) refuser('Le nom d’un compte ne se vide pas.');
        s.editAccount(actuel(), 'name', nom);
      }
      const banque = texteLu(lu, '--banque');
      if (banque !== undefined) s.editAccount(actuel(), 'bank', banque);
      const numero = texteLu(lu, '--numero');
      if (numero !== undefined) s.editAccount(actuel(), 'accountNumber', numero);
      const genre = genreDeCompte(lu);
      if (genre !== undefined) {
        if (principal) refuser('Le genre du compte principal ne se corrige pas (D40).');
        s.editAccountKind(actuel(), genre);
      }
      const solde = montantLu(lu, '--solde');
      if (solde !== undefined) s.editAccountBalance(actuel(), solde);
      const coussin = montantLu(lu, '--coussin');
      if (coussin !== undefined) {
        if (!principal) refuser('Le coussin se corrige sur la ligne du compte principal (D41).');
        siRefus(s.editCoussin(coussin));
      }
      return { accountId: id };
    }),
  },
  {
    nom: 'corriger-flux',
    portee: { dit: 'Corrige le nom, le montant, le jour ou le rythme d’un revenu ou d’une charge fixe' },
    rend:
      'la correction sur place de la ligne d’un revenu ou d’une charge fixe, à l’écran Flux prévus : le nom, le montant — qui garde le signe de son genre —, le jour (rythme mensuel : il se pose dans le mois de la première occurrence) ou la date de la première occurrence (un autre rythme), le rythme (D47) et le compte — un compte clos qu’il ne désignait pas est refusé (D56). Les mois d’un flux « tous les 1 mois » se choisissent dans le panneau (panneau-flux --mois), pas sur la ligne ; ceux d’un revenu saisonnier s’y corrigent (--mois), comme son total de l’année (--total-annee) : les mois changés, le total reste, et la réserve suit ; « season » rend ce que la ligne en dit, et il ne se dérépartit pas (#626). Un revenu qui saute des mois se répartit sur l’année, ou ne se répartit plus (--repartir), et son argent attend sur le compte donné (--attend-sur) ; réparti, le versement de sa réserve suit son montant, sa date et son rythme tant qu’il est celui que le revenu donnait : sur place si aucune période finie n’a été versée, sinon à partir de la période suivante ; un rythme non concerné arrête la répartition ; répartir de nouveau dans la même période reprend la réserve arrêtée, sans en créer une seconde (#587) ; une occurrence de la période en cours ou de la suivante déjà rapprochée hors de la réserve reste au budget, et la répartition commence à la période d’après — « steps » en donne le jour (« from »), et « openedFlowId », quand la réserve est reprise, la version du revenu qui y va à partir de ce jour (#715). « spread » rend ce que la ligne en dit. Sur un flux qui a un passé, une correction qui change ce que comptent les périodes passées, au budget ou dans une tirelire (#721), demande depuis quand (--vaut) : sans réponse, rien ne s’écrit ; « suivante » clôt le flux à la fin de la période en cours et en ouvre un autre, « openedFlowId », qui reprend les occurrences d’après déjà rapprochées, corrigées ou masquées ; « aussi-le-passe » corrige en place, passé compris (#676). Une échéance ou un virement se corrige par son panneau (panneau-flux).',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--flux <id|nom>', dit: 'le revenu ou la charge fixe' },
      { forme: '--nom <nom>', dit: 'le nom' },
      { forme: '--montant <centimes>', dit: 'le montant' },
      { forme: '--jour <n>', dit: 'le jour du mois, pour un rythme mensuel' },
      { forme: '--le AAAA-MM-JJ', dit: 'la première occurrence, pour un autre rythme' },
      { forme: '--tous-les <n>', dit: 'tous les n…' },
      { forme: '--unite day|week|month|year', dit: '… jours, semaines, mois ou ans' },
      { forme: '--compte <id|nom>', dit: 'le compte' },
      ARG_TOTAL_SAISON,
      { forme: '--mois <liste>', dit: 'un revenu saisonnier : ses mois, des numéros de 1 à 12 séparés par des virgules (#626)' },
      ARG_REPARTIR,
      ARG_ATTEND,
      ARG_VAUT_FLUX,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, IncomeChargesSection, flowQuestion, flowQuestionText, flowHasPast, closedAccountRefusal, monthlyRhythm, longDate, writeEcriture],
    ecrit: { essai: async (dossier) => ['--flux', (await configurationEssai(dossier)).flux, '--montant', '51000', '--vaut', 'aussi-le-passe'] },
    lancer: configuration(['--flux', '--nom', '--montant', '--jour', '--le', '--tous-les', '--unite', '--compte', '--total-annee', '--mois', '--repartir', '--attend-sur', '--vaut'], ({ cible, lu }) => {
      const s = sectionsDe(cible).flux;
      const f0 = unFlux(cible.ledger, lu);
      if (f0.kind !== 'income' && f0.kind !== 'fixedCharge') refuser('Une échéance ou un virement se corrige par son panneau : panneau-flux.');
      const actuel = () => s.flows.find((f) => f.id === f0.id)!;
      const nom = lu.options.get('--nom');
      if (nom !== undefined) {
        if (!nom.trim()) refuser('Le nom d’un flux ne se vide pas.');
        s.renommer(actuel(), nom);
      }
      if (s.saison(actuel())) {
        refuserHorsSaison(lu);
        const total = montantLu(lu, '--total-annee');
        const mois = moisDemandes(lu, actuel().periodicity);
        if (total !== undefined || mois) siRefus(s.corrigerSaison(actuel(), { ...(total !== undefined ? { annualTotal: total } : {}), ...(mois ? { months: mois } : {}) }));
      } else {
        if (lu.options.has('--total-annee')) refuser('Le total de l’année ne se corrige que pour un revenu saisonnier.');
        if (lu.options.has('--mois')) refuser('Les mois de ce flux se choisissent dans son panneau : panneau-flux --mois.');
      }
      // Une seule correction, une seule question (#676) : le rythme d'abord, puis le jour ou la date qui s'y lit.
      const montant = montantLu(lu, '--montant');
      const tous = entierLu(lu, '--tous-les');
      const unite = parmi(lu, '--unite', UNITES);
      const correction: FlowChange = { ...(montant !== undefined ? { amount: montant } : {}), ...(tous !== undefined ? { interval: tous } : {}), ...(unite !== undefined ? { unit: unite } : {}) };
      const rythmee = s.ligneCorrigee(actuel(), correction);
      const mensuel = monthlyRhythm(rythmee.periodicity);
      const jour = entierLu(lu, '--jour');
      if (jour !== undefined) {
        if (!mensuel) refuser('Le jour se corrige pour un rythme mensuel ; pour un autre rythme, donnez la date (--le).');
        correction.anchorDate = s.dateDuJour(rythmee, jour);
      }
      const le = dateLue(lu, '--le');
      if (le) {
        if (mensuel) refuser('Un rythme mensuel se corrige par le jour (--jour).');
        correction.anchorDate = le;
      }
      const compte = idDesigne(cible.ledger.accounts, lu, '--compte', (a) => a.name, 'compte');
      if (compte) correction.accountId = compte;
      const repartir = ouiNon(lu, '--repartir');
      if (repartir !== undefined) correction.spread = repartir;
      const openedFlowId = siQuestion(s.corriger(actuel(), correction, vautLu(lu)));
      const vaut = () => s.flows.find((f) => f.id === (openedFlowId ?? f0.id))!;
      const attend = attendSur(cible.ledger, lu);
      if (attend !== undefined) siRefus(s.changerCompteDAttente(vaut(), attend));
      return { flowId: f0.id, ...(openedFlowId ? { openedFlowId } : {}), ...repartitionRendue(s, vaut()) };
    }),
  },
  {
    nom: 'corriger-tirelire',
    portee: { dit: 'Corrige le nom d’une tirelire, ou ce qui y est déjà mis de côté' },
    rend: 'la correction sur place d’une carte de l’écran Tirelires : le nom de la tirelire, ce qui y est déjà mis de côté (son solde initial, jamais négatif, sur son seul compte ou le compte par défaut ; porté par plusieurs comptes, il se corrige par panneau-tirelire, #483) et son report (garder ce qui n’a pas été dépensé). Un changement de report qui refait un solde passé demande sa réponse (--vaut) : « suivante » date le report au premier jour de la période suivante et laisse le passé, « aussi-le-passe » le change depuis l’ouverture ; sans elle, rien ne s’écrit (#677, #680). Redemander le dernier report déclaré n’écrit rien.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--tirelire <id|nom>', dit: 'la tirelire' }, { forme: '--nom <nom>', dit: 'le nom' }, { forme: '--solde-initial <centimes>', dit: 'ce qui y est déjà mis de côté' }, { forme: '--garder oui|non', dit: 'garder ce qui n’a pas été dépensé' }, ARG_REPORT, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, singleOpening, keepsRest, rolloverQuestion, tirelireQuestionText, writeEcriture],
    ecrit: { essai: async (dossier) => ['--tirelire', (await configurationEssai(dossier)).tirelire, '--solde-initial', '2000'] },
    lancer: configuration(['--tirelire', '--nom', '--solde-initial', '--garder', '--vaut'], ({ cible, lu }) => {
      const s = sectionsDe(cible).tirelires;
      const id = uneTirelire(cible.ledger, lu).id;
      const actuelle = () => s.tirelires.find((t) => t.id === id)!;
      const nom = lu.options.get('--nom');
      if (nom !== undefined) {
        if (!nom.trim()) refuser('Le nom d’une tirelire ne se vide pas.');
        s.editTirelireName(actuelle(), nom);
      }
      const solde = montantLu(lu, '--solde-initial');
      if (solde !== undefined) siRefus(s.editOpeningBalance(actuelle(), solde));
      const garder = ouiNon(lu, '--garder');
      const vaut = vautLu(lu);
      if (garder !== undefined) siReport(s.editRollover(actuelle(), garder, vaut));
      else if (vaut) refuser('--vaut ne se donne qu’avec --garder.');
      return { tirelireId: id };
    }),
  },
  {
    nom: 'corriger-besoin',
    portee: { dit: 'Corrige sur place le nom, le montant ou l’échéance d’un besoin' },
    rend:
      'la correction sur place d’une ligne de besoin : son nom propre (vide : celui de sa tirelire), son montant — le montant par période d’un objectif —, la cible d’un objectif, l’échéance d’une dépense à échéance, et son prélèvement attendu — coché, il crée son flux ; décoché, il retire les flux d’échéance de la tirelire, et demande sa réponse (--retrait supprimer) s’ils comptent dans des périodes passées : le refus donne le nombre de ces occurrences et leur montant prévu ; pour l’arrêter sans toucher au passé, supprimer-ligne --flux --retrait arreter (#721). Le montant ou la date d’une dépense qui n’arrive qu’une fois refont sa répartition depuis le début de sa validité, et son prélèvement suit tant qu’aucune opération n’en est rapprochée ; une date avant ce début est refusée ; « once » rend ce qu’elle demande par période, et sur combien de périodes (#592). Un montant négatif est refusé. Sur un besoin qui a un passé, changer le montant, la cible ou l’échéance demande depuis quand (--vaut) : sans réponse, rien ne s’écrit ; « suivante » ouvre une nouvelle version, « openedNeedId », et laisse le passé ; « aussi-le-passe » corrige en place, passé compris (#591). « shortfalls » : le manque d’une échéance enregistrée (principe 1.4).',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--besoin <id|nom>', dit: 'le besoin' },
      { forme: '--nom <nom>|aucun', dit: 'son nom propre' },
      { forme: '--montant <centimes>', dit: 'le montant, ou le montant par période d’un objectif' },
      { forme: '--cible <centimes>', dit: 'la cible d’un objectif' },
      { forme: '--echeance AAAA-MM-JJ', dit: 'l’échéance d’une dépense à échéance' },
      { forme: '--prelevement oui|non', dit: 'attendre un prélèvement pour cette échéance' },
      ARG_VAUT,
      ARG_RETRAIT_PRELEVEMENT,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, needQuestion, needQuestionText, flowRemovalQuestionText, needHasPast, needWithChange, firstPeriodFrom, closeNeed, longDate, readAlerts, writeEcriture],
    ecrit: { essai: async (dossier) => ['--besoin', (await configurationEssai(dossier)).besoin, '--montant', '6000', '--vaut', 'aussi-le-passe'] },
    lancer: configuration(['--besoin', '--nom', '--montant', '--cible', '--echeance', '--prelevement', '--vaut', '--retrait'], ({ cible, lu }) => {
      const s = sectionsDe(cible).tirelires;
      const id = unBesoin(cible.ledger, lu).id;
      const actuel = () => s.needs.find((n) => n.id === id)!;
      const nom = texteLu(lu, '--nom');
      if (nom !== undefined) s.editNeedOwnName(actuel(), nom);
      const montant = montantLu(lu, '--montant');
      const cibleMontant = montantLu(lu, '--cible');
      if (cibleMontant !== undefined && actuel().kind !== 'goal') refuser('Seul un objectif d’épargne porte une cible.');
      const echeance = dateLue(lu, '--echeance');
      if (echeance && actuel().kind !== 'dueDate') refuser('Seule une dépense à échéance porte une échéance.');
      // Une seule correction, une seule question (#591).
      const openedNeedId = siQuestion(
        s.correctNeed(actuel(), { ...(montant !== undefined ? { amount: montant } : {}), ...(cibleMontant !== undefined ? { target: cibleMontant } : {}), ...(echeance ? { dueDate: echeance } : {}) }, vautLu(lu)),
      );
      const vaut = openedNeedId ?? id;
      const prelevement = ouiNon(lu, '--prelevement');
      const retrait = retraitLu(lu);
      if (retrait && prelevement !== false) throw new MalAppelee('--retrait ne se donne qu’avec --prelevement non.');
      if (prelevement !== undefined) {
        const actuel = () => s.needs.find((n) => n.id === vaut)!;
        if (actuel().kind !== 'dueDate') refuser('Seule une dépense à échéance attend un prélèvement.');
        siRetrait(s.editPrelevement(s.tirelires.find((t) => t.id === actuel().tirelireId)!, actuel(), prelevement, retrait));
      }
      return { needId: id, ...(openedNeedId ? { openedNeedId } : {}), ...uniqueEcrit(cible.ledger, id) };
    }),
  },
  {
    nom: 'corriger-categorie',
    portee: { dit: 'Corrige le nom d’une catégorie' },
    rend: 'la correction sur place du nom d’une catégorie, à l’écran Catégories : un nom vide, ou déjà pris par une catégorie de même nature (D61), est refusé avec le message de l’écran.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--categorie <id|nom>', dit: 'la catégorie' }, { forme: '--nom <nom>', dit: 'son nouveau nom' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, CategorySection, categoryDuplicate, writeEcriture],
    ecrit: { essai: async (dossier) => ['--categorie', (await configurationEssai(dossier)).categorie, '--nom', 'Catégorie renommée'] },
    lancer: configuration(['--categorie', '--nom'], ({ cible, lu }) => {
      const c = uneCategorie(cible.ledger, lu);
      siRefus(sectionsDe(cible).categories.renommer(c, lu.options.get('--nom') ?? ''));
      return { categoryId: c.id };
    }),
  },
  {
    nom: 'panneau-compte',
    portee: { dit: 'Change les autres champs d’un compte : date du solde, seuil, ouverture, clôture' },
    rend:
      'le panneau « Modifier le compte » de l’écran Comptes (D59), depuis le compte tel qu’il est : la date du solde initial, le suivi d’un solde à régler (pas pour le compte principal), son seuil et son sens, l’ouverture et la clôture (D56). Une clôture avant l’ouverture : le message de l’écran.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--compte <id|nom>', dit: 'le compte' },
      { forme: '--solde-le AAAA-MM-JJ', dit: 'la date du solde initial' },
      { forme: '--suivi oui|non', dit: 'suivre un solde à régler avec le compte principal (D45)' },
      { forme: '--seuil <centimes>', dit: 'le seuil de règlement' },
      { forme: '--sens both|toThird|fromThird', dit: 'le sens autorisé des virements de règlement' },
      { forme: '--ouvert-le AAAA-MM-JJ|aucune', dit: 'l’ouverture du compte' },
      { forme: '--clos-le AAAA-MM-JJ|aucune', dit: 'la clôture du compte' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, accountPanelDefaults, saveAccountPanel, budgetPeriodContaining, writeEcriture],
    ecrit: { essai: async (dossier) => ['--compte', (await configurationEssai(dossier)).compte, '--clos-le', '2027-12-31'] },
    lancer: configuration(['--compte', '--solde-le', '--suivi', '--seuil', '--sens', '--ouvert-le', '--clos-le'], ({ cible, lu, today }) => {
      const a = unCompte(cible.ledger, lu);
      const form = accountPanelDefaults(a, cible.periodStart());
      const le = dateLue(lu, '--solde-le');
      if (le) form.openingDate = le;
      const suivi = ouiNon(lu, '--suivi');
      if (suivi !== undefined) {
        if (suivi && a.kind === 'principal') refuser('Le compte principal ne suit pas de solde à régler avec lui-même (D45).');
        form.tracksSettlement = suivi;
      }
      const seuil = montantLu(lu, '--seuil');
      if (seuil !== undefined) form.settlementThreshold = seuil;
      const sens = parmi(lu, '--sens', ['both', 'toThird', 'fromThird'] as const);
      if (sens !== undefined) form.settlementDirection = sens;
      const ouvert = dateLue(lu, '--ouvert-le');
      if (ouvert !== undefined) form.activeFrom = ouvert;
      const clos = dateLue(lu, '--clos-le');
      if (clos !== undefined) form.activeTo = clos;
      const r = saveAccountPanel(a, form);
      if (!r.ok) refuser(r.message);
      void today;
      cible.upsert('accounts', r.row);
      return { accountId: a.id };
    }),
  },
  {
    nom: 'panneau-flux',
    portee: { dit: 'Change les champs avancés d’un flux : catégorie, tolérances, motif, dates, mois' },
    rend:
      'le panneau d’un flux à l’écran Flux prévus (D59), depuis le flux tel qu’il est : pour un revenu ou une charge fixe, le panneau de ses champs avancés — son genre (revenu ou charge fixe), sa catégorie, sa fenêtre, ses tolérances, son motif, sa validité, son montant variable, son verrouillage, les mois d’un rythme « tous les 1 mois » — ; pour une échéance ou un virement, le panneau « Modifier le flux », tous ses champs, son genre parmi les quatre. Les parts de son action restent (#393, point 11) ; aucune opération rapprochée n’est réécrite (D24). Un flux qui n’arrive qu’une fois le reste tant que son rythme et sa fin ne changent pas : sa date déplace son occurrence (#592). La réserve d’un revenu réparti sur l’année suit ses mois et sa fin ; en faire une charge fixe arrête la répartition (#587). Un revenu saisonnier garde son genre et son montant variable, et son total quand ses mois changent (#626). Ce que le panneau refuse : le message de l’écran ; un compte clos qu’il ne désignait pas est refusé (D56). Sur un flux qui a un passé, changer ce que comptent les périodes passées, au budget ou dans une tirelire — son genre, ses mois, une catégorie qui le fait payer ailleurs, le montant, la date, le compte ou la tirelire d’une échéance (#721) — demande depuis quand (--vaut), comme corriger-flux ; « suivante » ouvre une nouvelle version qui porte toute la saisie, « openedFlowId » (#676).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--flux <id|nom>', dit: 'le flux' }, ...ARGS_PANNEAU_FLUX, ARG_VAUT_FLUX, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, IncomeChargesSection, flowQuestion, flowQuestionText, flowAdvancedFields, saveAdvancedFlowPanel, completerAvecLesChampsAvances, flowPanelFields, saveFlowPanel, closedAccountRefusal, monthlyRhythm, checkedMonths, writeEcriture],
    ecrit: { essai: async (dossier) => ['--flux', (await configurationEssai(dossier)).flux, '--fenetre', '9'] },
    lancer: configuration(['--flux', ...OPTIONS_PANNEAU_FLUX, '--vaut'], ({ cible, lu, today }) => {
      const ledger = cible.ledger;
      const s = sectionsDe(cible).flux;
      let r: ReturnType<typeof saveFlowPanel>;
      const f = unFlux(ledger, lu);
      if (f.kind === 'income' || f.kind === 'fixedCharge') {
        const horsPanneau = ['--nom', '--montant', '--compte', '--tirelire', '--contrepartie', '--tous-les', '--unite', '--le'].filter((o) => lu.options.has(o));
        if (horsPanneau.length) refuser(`${horsPanneau.join(', ')} : le panneau d’un revenu ou d’une charge fixe ne porte que ses champs avancés et son genre ; le reste se corrige sur la ligne (corriger-flux).`);
        const genre = parmi(lu, '--genre', ['income', 'fixedCharge'] as const) ?? f.kind;
        r = s.ligneDuPanneau(f, genre, champsAvancesDemandes(ledger, lu, flowAdvancedFields(f), f.periodicity));
      } else r = saveFlowPanel(ledger, today, f, panneauFluxDemande(ledger, lu, flowPanelFields(f)));
      if (!r.ok) refuser(r.message);
      const openedFlowId = siQuestion(s.enregistrerLigne(f, r.row, vautLu(lu)));
      return { flowId: f.id, ...(openedFlowId ? { openedFlowId } : {}) };
    }),
  },
  {
    nom: 'panneau-tirelire',
    portee: { dit: 'Change le placement, le solde initial ou le report d’une tirelire' },
    rend:
      'le panneau « Modifier la tirelire » de l’écran Tirelires, depuis la tirelire telle qu’elle est : son placement voulu (D20, D38), son solde initial par compte et sa date, son report (D05, D29). Deux lignes « le reste », une ligne sans compte, deux lignes du solde initial sur le même compte : le message de l’écran ; un compte clos qu’elle ne désignait pas est refusé (D56). Un changement de report qui refait un solde passé (#677), ou une date du solde initial qui change ce que des flux prévus comptent dans des périodes passées (#721), demande sa réponse (--vaut) ; sans elle, rien ne s’écrit, et le refus nomme ces flux et les réponses offertes. Le report seul se date au premier jour de la période suivante (« suivante », #680) ; avec la date du solde initial, « aussi-le-passe » est la seule réponse.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--tirelire <id|nom>', dit: 'la tirelire' },
      { forme: '--placement <json>|aucun', dit: 'le placement voulu : un tableau JSON, chaque ligne avec « accountId » et « kind » (fixed et « amount » en centimes, percent et « pct », ou variable : le reste)' },
      { forme: '--solde-initial <json>|aucun', dit: 'le solde initial, par compte (D19, #483) : un tableau JSON, chaque ligne avec « accountId » et « amount » en centimes' },
      { forme: '--solde-le AAAA-MM-JJ', dit: 'sa date' },
      { forme: '--report none|unlimited|capped', dit: 'le report de ce qui n’a pas été dépensé' },
      { forme: '--report-mois <n>', dit: 'pour un report plafonné, en mois' },
      ARG_PANNEAU_TIRELIRE,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, tirelirePanelFields, defaultOpeningAccount, saveTirelirePanel, readOpeningLines, closedAccountRefusal, rolloverQuestion, tirelireQuestionText, writeEcriture],
    ecrit: { essai: async (dossier) => ['--tirelire', (await configurationEssai(dossier)).tirelire, '--solde-initial', JSON.stringify([{ accountId: MAIN_ACCOUNT_ID, amount: 2000 }])] },
    lancer: configuration(['--tirelire', '--placement', '--solde-initial', '--solde-le', '--report', '--report-mois', '--vaut'], ({ cible, lu, today }) => {
      const t = uneTirelire(cible.ledger, lu);
      const form = tirelirePanelFields(t, alive(cible.ledger.accounts).find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID);
      const placement = placementDemande(cible.ledger, lu, t.placement);
      if (placement) form.placement = placement;
      const solde = soldeInitialDemande(cible.ledger, lu, t.openingBalances);
      if (solde) form.openingBalances = solde;
      const le = dateLue(lu, '--solde-le');
      if (le) form.openingDate = le;
      const report = parmi(lu, '--report', ['none', 'unlimited', 'capped'] as const);
      if (report !== undefined) form.rollover = report;
      const mois = entierLu(lu, '--report-mois');
      if (mois !== undefined) form.rolloverMonths = mois;
      const r = saveTirelirePanel(cible.ledger, today, t, form);
      if (!r.ok) refuser(r.message);
      siReport(sectionsDe(cible).tirelires.saveTirelireRow(t, r.row, vautLu(lu)));
      return { tirelireId: t.id };
    }),
  },
  {
    nom: 'panneau-besoin',
    portee: { dit: 'Change tous les champs d’un besoin : genre, montants, rythme, priorité, validité' },
    rend:
      'le panneau « Modifier le besoin » de l’écran Tirelires, depuis le besoin tel qu’il est : son genre, son nom, ses montants, son rythme, son échéance, sa priorité, sa validité (D50). Une fin de validité avant le début, un montant absent pour son genre : le message de l’écran. Une dépense qui n’arrive qu’une fois le reste : son montant ou sa date refont sa répartition, son prélèvement suit, et un rythme ou une date de validité sont refusés (#592). Sur un besoin qui a un passé, changer son genre, un montant, son rythme ou sa date demande depuis quand (--vaut), comme corriger-besoin ; « suivante » ouvre une nouvelle version qui porte toute la saisie, « openedNeedId » (#591). Donnée par son total de l’année (#624), une échéance reçoit pour montant la moyenne par facture, au centime ; « annual » la rend, avec ce qu’il faut mettre de côté par mois et le total de l’année qui en résulte (« amount », « perMonth », « annualTotal ») ; son flux ne change pas. « shortfalls » : le manque d’une échéance enregistrée (principe 1.4).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--besoin <id|nom>', dit: 'le besoin' }, ...ARGS_PANNEAU_BESOIN, ARG_VAUT, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, needPanelFields, needKindDefaults, saveNeedPanel, readAnnualTotal, readAlerts, writeEcriture],
    ecrit: { essai: async (dossier) => ['--besoin', (await configurationEssai(dossier)).besoin, '--priorite', '30'] },
    lancer: configuration(['--besoin', ...OPTIONS_PANNEAU_BESOIN, '--vaut'], ({ cible, lu, today }) => {
      const n = unBesoin(cible.ledger, lu);
      const panneau = panneauBesoinDemande(lu, needPanelFields(n, today));
      const r = saveNeedPanel(n, panneau, { ledger: cible.ledger, asOf: today });
      if (!r.ok) refuser(r.message);
      let ouvert: Id | undefined;
      // Une dépense unique se corrige sur place, sans question (#592).
      if (r.flows) {
        if (vautLu(lu) === 'suivante') refuser('Une dépense qui n’arrive qu’une fois ne pose pas la question : elle se corrige sur place.');
        cible.upsert('needs', r.row);
        for (const f of r.flows) cible.upsert('plannedFlows', f);
      } else ouvert = siQuestion(sectionsDe(cible).tirelires.saveNeedRow(n, r.row, vautLu(lu)));
      return { needId: n.id, ...(ouvert ? { openedNeedId: ouvert } : {}), ...uniqueRendu(r.row), ...lectureDuTotal(totalAnneeLu(lu), panneau.interval) };
    }),
  },
  {
    nom: 'rattacher-charge',
    portee: { dit: 'Rattache une charge fixe à la tirelire dont le matelas la couvre, ou l’en détache' },
    rend:
      'le rattachement d’une charge fixe à la tirelire dont le matelas la couvre (D98), ou son détachement : la charge reste comptée au budget pour son montant prévu, et seul ce qui le dépasse se prend sur la tirelire, quand une opération rapproche l’occurrence. Une charge fixe déjà payée par une tirelire, par son action ou par sa catégorie, et tout autre flux : refusés en le disant. Les opérations déjà rapprochées ne changent pas. « bufferTirelireId » : la tirelire, null quand la charge est détachée.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--flux <id|nom>', dit: 'la charge fixe' }, { forme: '--tirelire <id|nom>', dit: 'la tirelire du matelas' }, { forme: '--detacher', dit: 'détacher la charge, à la place de --tirelire' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, attachCharge, writeEcriture],
    ecrit: { essai: async (dossier) => { const e = await configurationEssai(dossier); return ['--flux', e.chargeFixe, '--tirelire', e.tirelire]; } },
    lancer: configuration(['--flux', '--tirelire'], ({ cible, lu }) => {
      const f = unFlux(cible.ledger, lu);
      const detacher = lu.options.has('--detacher');
      if (detacher === lu.options.has('--tirelire')) throw new MalAppelee('Donnez la tirelire (--tirelire) ou --detacher, l’un des deux.');
      const r = attachCharge(cible.ledger, f.id, detacher ? undefined : uneTirelire(cible.ledger, lu).id);
      if (!r.ok) refuser(r.message);
      cible.upsert('plannedFlows', r.row);
      return { flowId: f.id, bufferTirelireId: r.row.bufferTirelireId ?? null };
    }, ['--detacher']),
  },
  {
    nom: 'prevoir-matelas',
    portee: { dit: 'Prévoit un matelas pour des charges, dans une tirelire existante ou nouvelle' },
    rend:
      'le geste « Prévoir un matelas » (D98) : le crée, à la priorité de son genre, dans une tirelire qui n’en porte pas ou dans une nouvelle, et lui rattache les charges fixes retenues, en une seule proposition. Sans --montant, le montant proposé, calculé comme dans charges-sans-matelas sur les seules charges sans matelas qu’il couvrira ici : les échéances de sa tirelire et les charges fixes retenues ; sans --tirelire ni --nouvelle, la tirelire proposée, ou une nouvelle si aucune ne l’est ; sans --charges, toutes les charges fixes sans matelas. Sur une tirelire qui a un passé, il compte à partir de la période en cours (#677). Un second matelas dans la même tirelire, et une charge qui ne se rattache pas : refusés en le disant.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--montant <centimes>', dit: 'le montant pour l’année, qui est aussi le plafond' },
      { forme: '--tirelire <id|nom>', dit: 'la tirelire qui le porte' },
      { forme: '--nouvelle <nom>', dit: 'à la place de --tirelire : le nom de la tirelire à créer' },
      { forme: '--charges <id|nom>,…|aucune', dit: 'les charges fixes à lui rattacher ; une charge sans matelas encore rattachée à cette tirelire et qui n’y est pas nommée s’en détache (« detached »)' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, TirelireSection, readBufferProposal, proposedBufferAmount, writeEcriture],
    ecrit: { essai: async (dossier) => ['--date', (await configurationEssai(dossier)).date, '--montant', '6000'] },
    lancer: configuration(['--montant', '--tirelire', '--nouvelle', '--charges'], ({ cible, lu, today }) => {
      const ledger = cible.ledger;
      if (lu.options.has('--tirelire') && lu.options.has('--nouvelle')) throw new MalAppelee('Donnez --tirelire ou --nouvelle, l’une des deux.');
      const p = readBufferProposal(ledger, today);
      const tirelireId = lu.options.has('--tirelire') ? uneTirelire(ledger, lu).id : lu.options.has('--nouvelle') ? undefined : p?.tirelireId;
      const charges = idOuAucun(lu, '--charges');
      const flowIds =
        charges === undefined
          ? (p?.charges ?? []).filter((c) => c.kind === 'fixedCharge').map((c) => c.id)
          : charges.split(',').map((x) => x.trim()).filter(Boolean).map((x) => designer(ledger.plannedFlows, x, (f) => f.name, 'charge fixe', '--charges').id);
      const r = sectionsDe(cible).tirelires.prevoirMatelas({ amount: lu.options.has('--montant') ? montantLu(lu, '--montant') : p && proposedBufferAmount(p.charges, tirelireId, flowIds).amount, tirelireId, name: lu.options.get('--nouvelle') ?? BUFFER_TIRELIRE_NAME, flowIds });
      if (!r.ok) refuser(r.message);
      return { needId: r.needId, tirelireId: r.tirelireId, attached: flowIds.map((flowId) => ({ flowId })), detached: r.detached.map((flowId) => ({ flowId })) };
    }),
  },
  {
    nom: 'reviser-besoin',
    portee: { dit: 'Révise un besoin à partir de la période suivante, sans changer le passé' },
    rend:
      'le geste « Réviser » d’un besoin en vigueur (D50) : le besoin se clôt à la fin de la période en cours, et un besoin semblable s’ouvre au début de la suivante, avec les corrections données (celles du panneau du besoin) ; les deux s’écrivent par une seule proposition, et les périodes passées restent telles qu’elles étaient. Un besoin qui finit avant la période suivante, déjà révisé par exemple, ne se révise pas : la correction va à la version qui suit (#591) ; la nouvelle version garde la fin de validité du besoin. Un besoin qui n’est pas en vigueur ne se révise pas, ni une dépense qui n’arrive qu’une fois, qui se corrige sur place (#592). « openedNeedId » : le besoin ouvert. Donnée par son total de l’année (#624), une échéance reçoit pour montant la moyenne par facture, au centime ; « annual » la rend, avec ce qu’il faut mettre de côté par mois et le total de l’année qui en résulte (« amount », « perMonth », « annualTotal ») ; son flux ne change pas. « shortfalls » : le manque d’une échéance enregistrée (principe 1.4).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--besoin <id|nom>', dit: 'le besoin en vigueur' }, ...ARGS_PANNEAU_BESOIN, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, reviseNeed, endsBeforeNextPeriod, isOnce, needPanelFields, saveNeedPanel, readAnnualTotal, activeAt, readAlerts, writeEcriture, revisable],
    ecrit: { essai: async (dossier) => { const e = await configurationEssai(dossier); return ['--date', e.date, '--besoin', e.besoin, '--montant', '7000']; } },
    lancer: configuration(['--besoin', ...OPTIONS_PANNEAU_BESOIN], ({ cible, lu, today }) => {
      const n = unBesoin(cible.ledger, lu);
      if (!activeAt(n, today)) refuser('Seul un besoin en vigueur se révise : l’écran ne propose « Réviser » que pour lui.');
      if (isOnce(n)) refuser('Une dépense qui n’arrive qu’une fois ne se révise pas : corrigez son montant ou sa date (corriger-besoin, panneau-besoin).');
      if (!revisable(n, today, cible.ledger)) refuser(`Ce besoin s’arrête le ${longDate(n.activeTo!)}, avant la période suivante : corrigez la version qui suit.`);
      const { closed, opened } = reviseNeed(cible.ledger, n, today);
      const panneau = panneauBesoinDemande(lu, needPanelFields(opened, today));
      cible.upsert('needs', closed);
      const r = saveNeedPanel(opened, panneau, panneau.kind === 'buffer' ? { ledger: cible.ledger, asOf: today } : undefined);
      if (!r.ok) refuser(r.message);
      cible.upsert('needs', r.row);
      return { needId: n.id, openedNeedId: r.row.id, ...lectureDuTotal(totalAnneeLu(lu), panneau.interval) };
    }),
  },
  {
    nom: 'panneau-categorie',
    portee: { dit: 'Change la nature, la catégorie parente ou la tirelire par défaut d’une catégorie' },
    rend:
      'le panneau « Modifier la catégorie » de l’écran Catégories (D59), depuis la catégorie telle qu’elle est : sa nature, sa parente, sa tirelire par défaut, qu’une autre nature que la dépense ne porte pas (D32). Un doublon dans la nature choisie (D61), une parente qui est la catégorie ou l’une de ses sous-catégories, ou d’une autre nature : refusés en le disant. Quand il changerait où se paie un flux prévu dans une période close, il demande sa réponse (--vaut) : « suivante », ces flux gardent leur passé et se coupent à la période suivante ; « aussi-le-passe », le changement vaut pour toutes leurs dates ; sans elle, rien ne s’écrit et le refus nomme ces flux. « touched » : les flux prévus que le geste touche (#684), « destination », la tirelire où ils se paieront (absente : directement sur le compte), et « flows », chacun avec le nombre de ses occurrences touchées tombées dans une période close (« count »), leur montant prévu (« total ») et, s’il se coupe, le flux clos (« closedFlowId ») et celui qui s’ouvre (« openedFlowId ») ; « text », la phrase de l’écran.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--categorie <id|nom>', dit: 'la catégorie' },
      { forme: '--nature expense|income', dit: 'la nature' },
      { forme: '--parente <id|nom>|aucune', dit: 'la catégorie parente' },
      { forme: '--tirelire <id|nom>|aucune', dit: 'la tirelire par défaut' },
      ARG_VAUT_LIEN,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, CategorySection, saveCategoryPanel, categoryLinkQuestionText, touchedFlowsText, possibleParents, categoryDescendants, writeEcriture],
    ecrit: { essai: async (dossier) => ['--categorie', (await configurationEssai(dossier)).categorie, '--nature', 'income'] },
    lancer: configuration(['--categorie', '--nature', '--parente', '--tirelire', '--vaut'], ({ cible, lu }) => {
      const ledger = cible.ledger;
      const c = uneCategorie(ledger, lu);
      const form: CategoryPanel = { nature: parmi(lu, '--nature', CATEGORY_NATURES) ?? c.nature, parentId: c.parentId ?? '', tirelireId: c.tirelireId ?? '' };
      const parente = idDesigne(ledger.categories, lu, '--parente', (x) => x.name, 'catégorie');
      if (parente !== undefined) form.parentId = parente;
      const tirelire = idDesigne(ledger.tirelires, lu, '--tirelire', (t) => t.name, 'tirelire');
      if (tirelire !== undefined) form.tirelireId = tirelire;
      const { touched } = siLien(sectionsDe(cible).categories.enregistrerPanneau(c, form, vautLu(lu)));
      return { categoryId: c.id, touched };
    }),
  },
  {
    nom: 'supprimer-ligne',
    portee: { dit: 'Supprime un compte, un flux, une tirelire, un besoin ou une catégorie' },
    rend:
      'le geste « Supprimer » d’une ligne des écrans de Configuration, emportant ce qu’elle emporte à l’écran : un compte (jamais le compte principal, D40) ; un flux — un revenu réparti sur l’année, avec sa réserve si elle n’a jamais servi, sinon son versement se clôt à la fin de la période en cours (#587) — ; une tirelire, avec ses besoins et ses flux d’échéance, les catégories, les revenus répartis et les flux dont la catégorie a été déliée ou supprimée, qui la désignaient, n’y renvoyant plus ; un besoin, le dernier d’une tirelire emportant sa tirelire, le versement d’une réserve arrêtant la répartition du revenu qu’elle reçoit ; une catégorie, retirée des flux qui la portent, refusée tant qu’elle a des sous-catégories. Retirer un besoin qui a un passé demande sa réponse (--retrait) : « arreter » le clôt à la fin de la période en cours — le dernier versement d’une réserve rend au budget, à partir de la période suivante, le revenu qu’elle reçoit, et arrête avec lui un revenu saisonnier (D48) ; « cutIncomes » donne alors, pour chaque revenu coupé en deux versions, le flux clos (« closedFlowId ») et celui qui s’ouvre (« openedFlowId ») —, « supprimer » l’emporte, passé compris ; sans elle, rien ne s’écrit (#677). Le dernier besoin d’une tirelire, qui l’emporte, la demande aussi sans passé, quand le passé d’un flux prévu en changerait, et le refus nomme ces flux (#721). Le versement d’une réserve demande la même réponse, même sans passé, quand son retrait rendrait au budget une occurrence d’une période close allée à la réserve : le refus nomme les revenus, le nombre de ces occurrences et leur montant prévu (#715). Supprimer un revenu, une charge fixe ou une échéance qui a un passé demande la même réponse : le refus donne le nombre de ses occurrences tombées dans une période close et leur montant prévu ; « arreter » clôt le flux à la fin de la période en cours, et la réserve d’un revenu réparti avec lui (#682, #721). Supprimer une tirelire demande --retrait supprimer, sa seule réponse, quand elle change ce que des flux prévus, prélèvements attendus compris, comptent dans des périodes passées : le refus nomme ces flux, avec le nombre de leurs occurrences touchées et leur montant prévu (#721). Supprimer une catégorie : quand il changerait où se paie un flux prévu dans une période close, ce geste demande sa réponse (--vaut) : « suivante », ces flux gardent leur passé et se coupent à la période suivante ; « aussi-le-passe », le changement vaut pour toutes leurs dates ; sans elle, rien ne s’écrit et le refus nomme ces flux. Pour elle, « touched » : les flux prévus que le geste touche (#684), « destination », la tirelire où ils se paieront (absente : directement sur le compte), et « flows », chacun avec le nombre de ses occurrences touchées tombées dans une période close (« count »), leur montant prévu (« total ») et, s’il se coupe, le flux clos (« closedFlowId ») et celui qui s’ouvre (« openedFlowId ») ; « text », la phrase de l’écran. Les opérations ne sont pas touchées. La proposition rend chaque ligne supprimée ou modifiée (« changes »). Clore un compte (panneau-compte) garde son passé ; le supprimer l’emporte.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--compte <id|nom>', dit: 'un compte' },
      { forme: '--flux <id|nom>', dit: 'ou un flux' },
      { forme: '--tirelire <id|nom>', dit: 'ou une tirelire' },
      { forme: '--besoin <id|nom>', dit: 'ou un besoin' },
      { forme: '--categorie <id|nom>', dit: 'ou une catégorie' },
      ARG_RETRAIT,
      ARG_VAUT_LIEN,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, accountRemoval, TirelireSection, CategorySection, IncomeChargesSection, removalQuestionText, tirelireRemovalQuestionText, flowRemovalQuestion, flowRemovalQuestionText, categoryLinkQuestionText, touchedFlowsText, closeNeed, writeEcriture],
    ecrit: { essai: async (dossier) => ['--categorie', (await configurationEssai(dossier)).categorie] },
    lancer: configuration(['--compte', '--flux', '--tirelire', '--besoin', '--categorie', '--retrait', '--vaut'], ({ cible, lu }) => {
      const donnees = ['--compte', '--flux', '--tirelire', '--besoin', '--categorie'].filter((o) => lu.options.has(o));
      if (donnees.length !== 1) throw new MalAppelee('Désignez une seule ligne à supprimer : --compte, --flux, --tirelire, --besoin ou --categorie.');
      const retrait = retraitLu(lu);
      if (retrait && !['--besoin', '--flux', '--tirelire'].includes(donnees[0]!)) throw new MalAppelee('--retrait ne se donne qu’avec --besoin, --flux ou --tirelire.');
      const vaut = vautLu(lu);
      if (vaut && donnees[0] !== '--categorie') throw new MalAppelee('--vaut ne se donne qu’avec --categorie.');
      const ledger = cible.ledger;
      const s = sectionsDe(cible);
      switch (donnees[0]) {
        case '--compte': {
          const a = unCompte(ledger, lu);
          siRefus(accountRemoval(a));
          cible.remove('accounts', a.id);
          return { accountId: a.id };
        }
        case '--flux': {
          const f = unFlux(ledger, lu);
          siRetrait(s.flux.retirer(f, retrait));
          return { flowId: f.id };
        }
        case '--tirelire': {
          const t = uneTirelire(ledger, lu);
          siRetrait(s.tirelires.removeTirelire(t, retrait));
          return { tirelireId: t.id };
        }
        case '--besoin': {
          const n = unBesoin(ledger, lu);
          const { cut } = siRetrait(s.tirelires.removeNeed(n, retrait));
          return { needId: n.id, ...(cut ? { cutIncomes: cut.map((c) => ({ closedFlowId: c.closedId, openedFlowId: c.openedId })) } : {}) };
        }
        default: {
          const c = uneCategorie(ledger, lu);
          return { categoryId: c.id, ...siLien(s.categories.retirer(c, vaut)) };
        }
      }
    }),
  },
  {
    nom: 'enregistrer-ordre',
    portee: { dit: 'Enregistre l’ordre permanent proposé pour un compte, une fois posé chez la banque' },
    rend:
      'les gestes « Enregistrer mon ordre permanent » et « Confirmer mon nouvel ordre » de la carte d’un compte du Plan (D57, D60) : l’ordre au montant que le plan propose, avec la ventilation proposée pour ce montant ; l’ordre seul du compte garde son libellé et son ancrage, un ordre nouveau commence à la période en cours, et non à celle qu’on regarde, ou à la suivante quand le relevé ne montre pas le virement de la période (#28) : « postponed » le dit alors, « missed », la date de ce virement, et « start », celle du premier attendu. Enregistrer l’ordre met fin au choix de le garder tel quel. Un ordre se pose chez la banque d’abord : enregistrer, c’est noter ce qui y est posé. « gesture » : le geste fait ; « flowId » et « order » : l’ordre tel qu’il s’enregistre ; « allocation » : sa ventilation lue, chaque part avec son montant, en positif, et « unallocated », le non affecté sur le compte d’accueil, dont « forCharges », ce qui en sert aux charges fixes de ce compte ; « instruction » : sa consigne — « label », le libellé à recopier caractère pour caractère, ou « pattern », le motif que l’import reconnaît, « day », le jour du mois de son ancrage, « periodicity », « windowDays », l’écart de jours admis. Là où la carte n’offre aucun de ces gestes, la commande refuse. Vers un compte qui a plusieurs ordres, le geste vise celui que nomme --ordre, et n’écrit que lui (#844).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, COMPTE_CARTE, ORDRE_CARTE, PERIODE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, planCardGestures, orderCards, recordProposedOrder, orderPostponement, readOrderAllocation, orderInstruction],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier)).date, '--compte', LIVRET] },
    lancer: geste(['--compte', '--ordre', '--periode'], ({ store, ledger, lu, today }) => {
      const { plan, t } = carteVisee(ledger, lu, today);
      const gesture = gesteOffert(ledger, t, ['record', 'confirm']);
      const flow = recordProposedOrder(ledger, plan, t, uuidv7());
      if (!flow) refuser('Le plan n’enregistre aucun ordre vers ce compte.');
      const postponed = orderPostponement(ledger, plan, t, t.proposal!.amount);
      store.upsert('plannedFlows', flow);
      return { gesture, ...ordreRendu(flow, ledger, nomsDuFichier(ledger), chargesProposees(ledger, t)), ...(postponed ? { postponed } : {}) };
    }),
  },
  {
    nom: 'modifier-ordre',
    portee: { dit: 'Enregistre ou corrige un ordre permanent à un autre montant ou avec d’autres parts' },
    rend:
      'les gestes « Modifier avant d’enregistrer » (sur l’ordre que le plan propose, là où le compte n’a pas d’ordre) et « Corriger mon ordre » (sur l’ordre enregistré du compte) de la carte d’un compte du Plan (D60, #394) : l’ordre au montant donné — sans lui, celui que le panneau montre à son ouverture —, avec les parts données ; sans parts, la ventilation que le plan propose pour ce montant, ou, pour l’ordre enregistré, les siennes. L’ordre enregistré garde son libellé et son ancrage ; le choix de le garder tel quel prend fin. Une correction que le panneau refuse est refusée avec son message. La sortie est celle de enregistrer-ordre, « postponed » compris, et « partsAsTyped » : les parts données, lues telles qu’elles sont. Vers un compte qui a plusieurs ordres, le geste vise celui que nomme --ordre, et n’écrit que lui (#844).',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      COMPTE_CARTE,
      ORDRE_CARTE,
      PERIODE,
      { forme: '--montant <centimes>', dit: 'le montant de l’ordre, en positif' },
      { forme: '--parts <json>', dit: 'les parts de la ventilation, en positif : un tableau JSON, chacune avec « kind » (fixed et « amount » en centimes, percent et « pct », ou variable — une au plus), « tirelireId » ou « categoryId »' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [orderAllocation, verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, planCardGestures, orderCards, soleOrder, orderPanelStart, proposedOrderAllocation, orderPartsOf, checkOrderCorrection, typedOrderAllocation, recordOrderPanel, orderPostponement, withOrderAllocation, readOrderAllocation, orderInstruction],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier)).date, '--compte', LIVRET, '--montant', '62000'] },
    lancer: geste(['--compte', '--ordre', '--periode', '--montant', '--parts'], ({ store, ledger, lu, today }) => {
      const { plan, t } = carteVisee(ledger, lu, today);
      const gesture = gesteOffert(ledger, t, ['modifyBeforeRecord', 'correct']);
      const surProposition = gesture === 'modifyBeforeRecord';
      const depart = orderPanelStart(ledger, t, surProposition);
      const montant = centimes(lu, '--montant') ?? depart.amount;
      const donnees = partsOrdre(ledger, lu, '--parts', depart.allocation);
      const parts = donnees ?? orderPartsOf(surProposition ? proposedOrderAllocation(plan, t, montant) : depart.allocation);
      const names = nomsDuFichier(ledger);
      const c = checkOrderCorrection(montant, parts, names);
      if (!c.ok) refuser(c.message);
      const flow = recordOrderPanel(ledger, plan, t, uuidv7(), c.amount, c.allocation);
      if (!flow) refuser('Le plan n’enregistre aucun ordre vers ce compte.');
      const postponed = orderPostponement(ledger, plan, t, c.amount);
      store.upsert('plannedFlows', flow);
      return { gesture, ...(postponed ? { postponed } : {}), ...ordreRendu(flow, ledger, names, surProposition ? t.charges?.amount : undefined), ...(donnees ? { partsAsTyped: readOrderAllocation(montant, typedOrderAllocation(donnees), names) } : {}) };
    }),
  },
  {
    nom: 'diviser-ordre',
    portee: { dit: 'Répartit les tirelires d’un compte en plusieurs ordres permanents' },
    rend:
      'le geste « Diviser en plusieurs ordres » de la carte d’un compte du Plan, sous « Détail » (#25, D21, D60) : chaque tirelire à qui le budget y demande quelque chose, et la part des charges s’il y en a une, se range dans un ordre et un seul. On part du panneau à son ouverture — les ordres enregistrés, ou l’ordre proposé — ; --ordres dit ceux qui changent et les nouveaux, les autres gardent ce qu’aucun ne leur prend. Un ordre dont le rangement et le montant ne changent pas n’est pas réécrit ; un ordre vidé s’arrête la veille de la date de lecture, ou se supprime s’il n’a pas de passé. Tout s’écrit ensemble, ou rien, avec le refus que dirait le panneau. « bank », ce qui est à faire chez la banque : « change », un ordre à passer de « from » à « to » ; « create », un ordre à créer, avec son libellé, son jour, son montant et la date de son premier virement (« start ») ; « end », un ordre à supprimer. « orders », chaque ordre et son état : « kept », inchangé, « changed », « new », « ended », vidé, avec ce que le budget lui demande par période (« requested »), les tirelires qu’il nomme et s’il porte la part des charges (« charges ») ; « alreadySent » ou « missed » dit pourquoi un ordre nouveau commence à la période suivante. « flows », les ordres écrits, comme enregistrer-ordre ; « removedOrders », ceux qui sont supprimés faute de passé.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      COMPTE_CARTE,
      PERIODE,
      { forme: '--ordres <json>', dit: 'un tableau JSON, un élément par ordre : « flowId », un ordre enregistré (son identifiant ou son nom), ou rien pour un ordre nouveau ; « tirelires », celles qu’il porte (identifiants ou noms), et « charges », true s’il porte la part des charges ; « amount », son montant en centimes, sinon celui qui se propose ; pour un ordre nouveau, « label » et « day », son libellé et son jour du mois, sinon ceux qui se proposent' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, divisionStart, addDraftOrder, placeElement, readDivision, checkDivision, writeDivision, readOrderAllocation, orderInstruction],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier)).date, '--compte', LIVRET, '--ordres', JSON.stringify([{ tirelires: [premiereTirelireDuLivret()] }])] },
    lancer: geste(['--compte', '--periode', '--ordres'], ({ store, ledger, lu, today }) => {
      const { plan, t } = carteDe(ledger, lu, today);
      return diviser(store, ledger, plan, t, brouillonDeDivision(ledger, lu, plan, t));
    }),
  },
  {
    nom: 'regrouper-ordres',
    portee: { dit: 'Regroupe les ordres permanents d’un compte en un seul' },
    rend: 'le geste « Regrouper en un seul ordre » du même panneau (#25) : tout se range dans l’ordre enregistré dont la date de départ est la plus ancienne, qui garde son libellé et son départ ; les autres s’arrêtent la veille de la date de lecture, ou se suppriment s’ils n’ont pas de passé. Les opérations déjà rapprochées ne changent pas. La sortie est celle de diviser-ordre.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, COMPTE_CARTE, PERIODE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, regroupOrders, checkDivision, writeDivision],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, ledger) => {
          const plan = computePlan(ledger, EXEMPLE_DATE);
          const t = plan.transfers.find((x) => x.accountId === LIVRET)!;
          const nouveau = addDraftOrder(divisionStart(ledger, plan, t));
          const d = checkDivision(ledger, plan, t, placeElement(nouveau, premiereTirelireDuLivret(), nouveau.at(-1)!.key), uuidv7);
          if (d.ok) writeDivision(store, d);
        });
        return ['--date', e.date, '--compte', LIVRET];
      },
    },
    lancer: geste(['--compte', '--periode'], ({ store, ledger, lu, today }) => {
      const { plan, t } = carteDe(ledger, lu, today);
      return diviser(store, ledger, plan, t, regroupOrders(ledger, plan, t));
    }),
  },
  {
    nom: 'garder-ordre',
    portee: { dit: 'Garde un ordre permanent tel quel malgré l’écart avec le budget' },
    rend:
      'le geste « Garder mon ordre tel quel » de la carte d’un compte du Plan (D60, #205) : enregistre avec l’ordre ce que le budget en demande au geste, sans rien changer de son montant ni de sa ventilation. L’écart reste lisible, à surveiller ; la proposition revient s’il change de fond. « kept » : ce qui est enregistré avec l’ordre. Là où la carte ne l’offre pas — un écart qui ne se signale pas, un choix déjà fait —, la commande refuse. Vers un compte qui a plusieurs ordres, le geste vise celui que nomme --ordre, et n’écrit que lui (#844).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, COMPTE_CARTE, ORDRE_CARTE, PERIODE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, planCardGestures, orderCards, keepOrder, keepStandingOrder],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier)).date, '--compte', LIVRET] },
    lancer: geste(['--compte', '--ordre', '--periode'], ({ store, ledger, lu, today }) => {
      const { t } = carteVisee(ledger, lu, today);
      gesteOffert(ledger, t, ['keep']);
      const garde = keepOrder(ledger, t);
      if (!garde) refuser('L’ordre de ce compte ne se garde pas tel quel.');
      store.upsert('plannedFlows', garde);
      return { flowId: garde.id, kept: garde.kept };
    }),
  },
  {
    nom: 'reprendre-proposition',
    portee: { dit: 'Revient sur le choix de garder un ordre permanent tel quel' },
    rend: 'le geste « Revenir à la proposition » de la carte d’un compte du Plan (#205) : retire le choix de garder l’ordre tel quel, sans rien changer d’autre ; l’écart se propose de nouveau. Là où l’ordre n’est pas gardé tel quel, la commande refuse. Vers un compte qui a plusieurs ordres, le geste vise celui que nomme --ordre, et n’écrit que lui (#844).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, COMPTE_CARTE, ORDRE_CARTE, PERIODE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, planCardGestures, orderCards, resumeOrder, resumeStandingOrderProposal],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, ledger) => {
          const t = computePlan(ledger, EXEMPLE_DATE).transfers.find((x) => x.accountId === LIVRET)!;
          store.upsert('plannedFlows', keepOrder(ledger, t)!);
        });
        return ['--date', e.date, '--compte', LIVRET];
      },
    },
    lancer: geste(['--compte', '--ordre', '--periode'], ({ store, ledger, lu, today }) => {
      const { t } = carteVisee(ledger, lu, today);
      gesteOffert(ledger, t, ['resume']);
      const repris = resumeOrder(ledger, t);
      if (!repris) refuser('L’ordre de ce compte n’est pas gardé tel quel.');
      store.upsert('plannedFlows', repris);
      return { flowId: repris.id };
    }),
  },
  {
    nom: 'supprimer-ordre',
    portee: { dit: 'Retire un ordre permanent que le budget ne demande plus, une fois supprimé chez la banque' },
    rend: 'le geste « Supprimer l’ordre enregistré » de la carte d’un compte du Plan (D60) : là où le budget ne demande plus d’ordre vers ce compte, l’ordre enregistré se supprime, comme à l’écran. À faire une fois l’ordre supprimé chez la banque : sinon le virement continue d’arriver sans être reconnu. Là où le budget demande encore un ordre, la commande refuse. Vers un compte qui a plusieurs ordres, le geste vise celui que nomme --ordre, et n’écrit que lui (#844).',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, COMPTE_CARTE, ORDRE_CARTE, PERIODE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, periodReadingDate, computePlan, planCardGestures],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store) => {
          store.upsert('plannedFlows', newStandingOrder('acc-principal', { id: 'acc-livret-jeune', name: 'Livret Jeune' }, uuidv7(), 5000, '2026-08-28', [], 'VIR LIVRET JEUNE'));
        });
        return ['--date', e.date, '--compte', 'acc-livret-jeune'];
      },
    },
    lancer: geste(['--compte', '--ordre', '--periode'], ({ store, ledger, lu, today }) => {
      const { t } = carteVisee(ledger, lu, today);
      gesteOffert(ledger, t, ['remove']);
      const id = t.bankOrder!.flowId!;
      store.remove('plannedFlows', id);
      return { flowId: id };
    }),
  },
  {
    nom: 'reprendre-compte',
    portee: { dit: 'Reprend sur le compte principal les tirelires d’un autre compte' },
    rend: 'le geste « Reprendre ses tirelires » de l’écran Comptes (#514, D38), pour un compte dont les tirelires vivront désormais sur le compte principal : leur placement, les retours de ce compte que rien ne répartit et les factures qu’ils ont remboursées, les ordres permanents que le budget ne demande plus. Sans --valider, c’est la proposition que montre le panneau. « tirelires » : chaque tirelire placée sur le compte, son placement et le nouveau (« proposedPlacement » ; absent, un montant fixe et un pourcentage ne se réunissent pas, et elle ne se reprend pas). « returns » : chaque retour, la facture qu’il rembourse (« expense », « assigned » si elle a déjà sa tirelire ; « severalExpenses » si plusieurs lui répondent également, et aucune n’est retenue), la tirelire trouvée (« tirelireId » ; absente, « parts » n’est qu’une supposition, la répartition que repartir-virement proposerait), celles entre lesquelles choisir (« options »), ce qu’il leur reprend (« parts ») et ce qui reste sans part (« withoutPart », dont « fromUnallocated », du non affecté du compte). « checked » : la ligne s’écrit ; « nothingToWrite » : elle n’écrirait rien. « toConfirm » : les virements avec ce compte qui attendent d’être confirmés (confirmer-virements). Puis, comme si ces lignes étaient écrites : « balances », le solde des tirelires touchées, avant et après ; « endedOrders », les ordres qui s’arrêtent la veille de la date de lecture, ou se suppriment sans passé, à supprimer chez la banque ; « changedOrders », ceux que le budget demande encore, à un autre montant ; « toReturn », ce qui sera à ramener du compte, par tirelire et en non affecté, « estimated » d’après les seuls virements quand un solde est inconnu, celui des comptes « enterBalance » ; « flows », ce qui se paie encore de ce compte, à déplacer chez le créancier ; « missing », ce que les retours laissent sans part et que les tirelires ne tiennent pas : un solde initial manque peut-être ; « refused », les tirelires pour lesquelles la reprise répond « je vais les virer » (repondre-proposition, --reponse virer) : la question ne se pose pas aussitôt, et se repose à la deuxième période qui suit si rien n’est viré. Rien d’autre ne change. Sans rien à reprendre, ou rien de coché, la commande refuse.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--compte <id|nom>', dit: 'le compte dont les tirelires se reprennent' },
      { forme: '--tirelires <id,id>|aucune', dit: 'les tirelires cochées, les autres décochées ; sans elle, comme le panneau s’ouvre : toutes celles qui se reprennent' },
      { forme: '--retours <id,id>|aucun', dit: 'les retours cochés, par l’identifiant de leur opération, les autres décochés ; sans elle, comme le panneau s’ouvre' },
      { forme: '--tirelires-des-retours <json>', dit: 'en objet JSON, de l’identifiant d’un retour à celui de la tirelire choisie à la place de celle qui se propose, parmi ses « options »' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, consolidationOffered, readConsolidation, writeConsolidation],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier)).date, '--compte', LIVRET] },
    lancer: geste(['--compte', '--tirelires', '--retours', '--tirelires-des-retours'], ({ store, ledger, lu, today }) => {
      const compte = unCompte(ledger, lu);
      if (!consolidationOffered(ledger, compte.id, today)) refuser(`« ${compte.name} » n’a rien à reprendre sur le compte principal à cette date.`);
      const { write, ...lue } = repriseDemandee(ledger, lu, compte, today);
      if (!writeConsolidation(store, { ...(write ? { write } : {}) })) refuser('Rien n’est coché.');
      return lue;
    }),
  },
  {
    nom: 'enregistrer-fermeture',
    portee: { dit: 'Enregistre le virement de fermeture d’un compte clos vers le compte principal' },
    rend: 'le geste « Enregistrer le virement de fermeture » d’« À ajuster » (#12, D56), pour un compte clos qui porte encore un solde : une saisie ordinaire, un virement interne entre ce compte et le compte principal, de son solde, dans le sens qui le ramène à zéro, daté de la clôture ou, si c’est plus tard, du premier jour où il compte pour le compte et pour ses tirelires, avec la part entière de chaque tirelire et le reste sans tirelire. « operation » : la saisie, qui se corrige par saisir et ventiler, et se supprime par supprimer. a-ajuster dit d’avance ce qu’elle écrira (« warnings », closedAccountBalance, « transfer »). Là où ce geste n’est pas offert — un compte ouvert, tiers, au solde nul ou inconnu —, la commande refuse.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--compte <id|nom>', dit: 'le compte clos' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, closingTransfer, writeEcriture],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, l) => {
          store.upsert('accounts', { ...l.accounts.find((a) => a.id === 'acc-livret-jeune')!, openingBalance: 12000, openingDate: '2026-01-01' });
        });
        return ['--date', e.date, '--compte', 'acc-livret-jeune'];
      },
    },
    lancer: geste(['--compte'], ({ store, ledger, lu, today }) => {
      const compte = unCompte(ledger, lu);
      const f = closingTransfer(ledger, compte.id, today);
      if (!f) throw new Arret(1, `« À ajuster » n’offre pas « ${CLOSING_GESTURE} » pour « ${compte.name} » à cette date. Rien n’a été écrit.`);
      ecrire(store, f.ecriture, 'Le virement de fermeture ne change rien.');
      return { operation: f.operation };
    }),
  },
  {
    nom: 'enregistrer-choix-cesses',
    portee: { dit: 'Enregistre la fin des choix de garder un ordre tel quel que le plan dit cessés' },
    rend: 'enregistre, sans le choix de les garder tel quels, les ordres dont ce choix a cessé au plan de la date de lecture — ceux que la lecture plan nomme (« lapsedKeptOrders ») —, ce que l’application écrit à son chargement : un écart qui reviendrait se propose de nouveau. Aucune autre commande ne les écrit. « flowIds » : ces ordres. Sans choix qui ait cessé, la commande refuse.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, lapsedKeptOrders],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, ledger) => {
          const f = ledger.plannedFlows.find((x) => x.id === 'flow-vir-livret')!;
          store.upsert('plannedFlows', { ...f, kept: { amount: 10000 } });
        });
        return ['--date', e.date];
      },
    },
    lancer: geste([], ({ store, ledger, today }) => {
      const cesses = lapsedKeptOrders(ledger, today);
      if (!cesses.length) refuser('Aucun choix de garder un ordre tel quel n’a cessé.');
      for (const f of cesses) store.upsert('plannedFlows', f);
      return { flowIds: cesses.map((f) => f.id) };
    }),
  },
  {
    nom: 'attendu-non-recu',
    portee: { dit: 'Ce qui se propose pour un revenu ou un mouvement attendu et non reçu' },
    rend:
      'ce que le Bilan offre pour un attendu non reçu, désigné par son flux et sa date, tel que la lecture situation le rend dans « missing » ou « outsideWindow » à la même date de lecture (#549, #951). « missing » : l’attendu, avec les opérations qui se proposent encore pour lui, s’il y en a (« proposals ») ; « offered » : toutes les opérations que « Rapprocher une opération » offre, dans l’ordre de l’écran — celles qui se proposent d’abord, puis de la plus proche en montant à la plus éloignée —, chacune avec sa date, son libellé, son montant, l’écart avec le montant du flux (« gap »), l’écart en jours (« days »), si elle se propose (« proposed », avec « score » et « reasons »), et la commande qui la rapproche (« command ») : accepter-reprise pour une opération qui se propose, reprendre-occurrence pour une autre. Les deux autres gestes, « Saisir l’opération » et « N’aura pas lieu », se font par corriger-prevue. Une occurrence qui a eu sa réponse : « missing » nul, « offered » vide, et « answer », ce qui a été fait — resumed, une opération en est rapprochée ; entered, une saisie la corrige ; hidden, elle n’aura pas lieu —, l’opération qui le porte, et la commande inverse (« undo ») : defaire-reprise ou retirer-correction. Une occurrence ni non reçue ni répondue est refusée, code 1. Rien ne se choisit d’office, et cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, { forme: '--flux <id|nom>', dit: 'le flux de l’attendu' }, { forme: '--occurrence AAAA-MM-JJ', dit: 'la date attendue' }],
    sorties: { ...SORTIES_LECTURE, 1: `${SORTIES_LECTURE[1]} ; ou cette occurrence n’est ni attendue non reçue, ni répondue` },
    fait: [...OUVERTURE, readAlerts, missingFlowAlerts, offeredOperations, occurrenceAnswer],
    lancer: lecture(['--flux', '--occurrence'], ({ ledger }, lu, today) => {
      const flux = unFlux(ledger, lu);
      const date = lireDate(lu, '--occurrence', '' as ISODate);
      if (!date) throw new MalAppelee('Donnez la date attendue : --occurrence AAAA-MM-JJ.');
      const missing = attenduNonRecu(ledger, today, flux.id, date);
      const answer = occurrenceAnswer(ledger, flux.id, date);
      if (!missing && !answer) throw new Arret(1, `L’occurrence de « ${flux.name} » du ${date} n’est pas un attendu non reçu au ${today}.`);
      return {
        flowId: flux.id,
        date,
        amount: flux.amount,
        missing: missing ?? null,
        offered: (missing ? offeredOperations(ledger, flux.id, date) : []).map((o) => ({
          ...operationRendue(o.operation),
          gap: o.gap,
          days: o.days,
          proposed: !!o.proposal,
          ...(o.proposal ? { score: o.proposal.score, reasons: o.proposal.reasons } : {}),
          command: o.proposal ? 'accepter-reprise' : 'reprendre-occurrence',
        })),
        ...(answer ? { answer: { gesture: answer.gesture, operation: operationRendue(answer.operation), undo: answer.gesture === 'resumed' ? 'defaire-reprise' : 'retirer-correction' } } : {}),
      };
    }),
  },
  {
    nom: 'corriger-prevue',
    portee: { dit: 'Corrige ou masque une opération prévue dans le solde prévu' },
    rend:
      'les gestes « Corriger » et « Masquer » d’une opération prévue d’un flux, au solde prévu que le Bilan montre dans « Où j’en suis » (D88, #473) : une saisie qui la rapproche, au montant donné, en positif — zéro la masque —, dans le signe du flux, à la date donnée ; « Masquer » : au montant nul, à sa date. L’opération prévue se désigne par son flux et sa date, telle que la lecture situation la rend au solde prévu (« forecast », « correctable » vrai), ou parmi les attendus non reçus (« missing »), où ces gestes se nomment « Saisir l’opération » et « N’aura pas lieu » (#549) ; ailleurs, la commande refuse. Les vérifications de l’écran et les refus du cœur — une occurrence déjà rapprochée — sont rendus avec leur message. « operations » : la saisie, et l’autre côté d’un virement corrigé.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--flux <id|nom>', dit: 'le flux de l’opération prévue' },
      { forme: '--occurrence AAAA-MM-JJ', dit: 'la date de l’opération prévue' },
      { forme: '--montant <centimes>', dit: 'le montant, en positif ; zéro la masque' },
      { forme: '--jour AAAA-MM-JJ', dit: 'la date de la saisie ; sans lui, celle de l’opération prévue' },
      { forme: '--masquer', dit: 'masquer l’opération prévue, au lieu de --montant et --jour' },
      { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période dont le solde prévu montre l’opération ; sans elle, la période qui la contient, ou la première à venir ; sans objet pour un attendu non reçu' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, readAlerts, budgetPeriodContaining, nextPeriod, forecastFromReading, movementCorrection, plannedCorrectionStart, plannedCorrection, hidePlannedOperation, correctPlannedOperation, writeEcriture],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (_s, ledger) => premierePrevue(ledger));
        return ['--date', e.date, '--flux', e.r!.flowId, '--occurrence', e.r!.date, '--montant', '1234'];
      },
    },
    lancer: geste(
      ['--flux', '--occurrence', '--montant', '--jour', '--periode'],
      ({ store, ledger, lu, today }) => {
        const flux = unFlux(ledger, lu);
        const occurrence = lireDate(lu, '--occurrence', '' as ISODate);
        if (!occurrence) throw new MalAppelee('Donnez la date de l’opération prévue : --occurrence AAAA-MM-JJ.');
        const masquer = lu.options.has('--masquer');
        if (masquer && (lu.options.has('--montant') || lu.options.has('--jour'))) throw new MalAppelee('--masquer se donne sans --montant ni --jour.');
        const offerte =
          !!attenduNonRecu(ledger, today, flux.id, occurrence) ||
          mouvementsDe(prevuDe(ledger, lu, today, occurrence)).some((m) => m.flowId === flux.id && m.date === occurrence && movementCorrection(ledger, m).correctable);
        if (!offerte) refuser(`Ni le solde prévu ni les attendus non reçus ne montrent une opération prévue de « ${flux.name} » le ${occurrence}.`);
        if (masquer) {
          const r = hidePlannedOperation(ledger, flux.id, occurrence);
          if (r.message) refuser(r.message);
          ecrire(store, r.patch, 'Rien à masquer.');
          return { gesture: 'hide', operations: r.patch.operations.map(operationRendue) };
        }
        const depart = plannedCorrectionStart(ledger, flux.id, occurrence)!;
        if (!lu.options.has('--montant')) throw new MalAppelee('Donnez le montant : --montant, en centimes, en positif (zéro masque l’opération).');
        const jour = dateLue(lu, '--jour') ?? depart.day;
        const r = plannedCorrection(ledger, flux.id, occurrence, centimes(lu, '--montant'), jour);
        if (!r.ok) refuser(r.message);
        ecrire(store, r.patch, 'Rien à corriger.');
        return { gesture: 'correct', operations: r.patch.operations.map(operationRendue) };
      },
      ['--masquer'],
    ),
  },
  {
    nom: 'retirer-correction',
    portee: { dit: 'Retire la correction d’une opération prévue, ou la rétablit' },
    rend:
      'les gestes « Retirer la correction » et « Rétablir l’opération prévue » d’une saisie qui corrige ou masque une opération prévue, au solde prévu que le Bilan montre dans « Où j’en suis » (D88, #473) : la saisie, et l’autre côté d’un virement corrigé, par la suppression de toute opération ; l’opération prévue compte de nouveau. Une correction rapprochée d’une opération du relevé ne se retire pas tant que le rapprochement tient : la commande refuse en le disant, sauf avec --defaire-reprise, qui le défait d’abord, comme l’écran le propose. La saisie se désigne telle que la lecture situation la rend au solde prévu (« corrects »), ou, datée au plus tard de la date de lecture — déjà dans le solde réel, elle n’est plus au solde prévu —, telle que les lectures saisies et attendu-non-recu la rendent, par l’un ou l’autre de ses côtés pour un virement (#549) ; ailleurs, la commande refuse. « operationIds » : la saisie, et l’autre côté d’un virement.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--operation <id>', dit: 'la saisie qui corrige' }, { forme: '--defaire-reprise', dit: 'défaire d’abord le rapprochement qui la retient' }, { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période dont le solde prévu montre la saisie ; sans elle, la période qui la contient, ou la première à venir' }, VALIDER],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou la correction est rapprochée d’une opération, sans --defaire-reprise` },
    fait: [verifierFichier, LedgerStore, budgetPeriodContaining, nextPeriod, forecastFromReading, movementCorrection, plannedCorrectionOf, correctionRemovalIds, removalBlockers, removeOperations, undoResumption, unpairTransfer, writeEcriture],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, ledger) => {
          const p = premierePrevue(ledger);
          const r = plannedCorrection(ledger, p.flowId, p.date, 1234, p.date);
          if (!r.ok) throw new Error(r.message);
          writeEcriture(store, r.patch);
          return r.patch.operations[0]!.id;
        });
        return ['--date', e.date, '--operation', e.r!];
      },
    },
    lancer: geste(
      ['--operation', '--periode'],
      ({ store, ledger, lu, today }) => {
        const op = operationVivante(ledger, requis(lu, '--operation', 'la saisie'));
        // Datée au plus tard de la date de lecture, la saisie est dans le solde réel : elle se retire là où elle se lit (#549, points 8 et 11).
        const retirable =
          (op.date <= today && !!plannedCorrectionOf(ledger, op)) ||
          mouvementsDe(prevuDe(ledger, lu, today, op.date)).some((m) => m.operationId === op.id && movementCorrection(ledger, m).correction?.id === op.id);
        if (!retirable) refuser(`« ${shownLabel(op)} » du ${op.date} n’est ni montrée au solde prévu comme la correction d’une opération prévue, ni une telle correction datée au plus tard de la date de lecture.`);
        const ids = correctionRemovalIds(ledger, op);
        const r = removeOperations(ledger, ids, lu.options.has('--defaire-reprise'));
        if (!r.ecriture) {
          const qui = r.blockers.map((o) => `« ${shownLabel(o)} » du ${o.date} (${o.id})`).join(', ');
          throw new Arret(1, `Cette correction est rapprochée de ${qui}, qui compte à sa place : elle ne se retire pas tant que le rapprochement tient. Rien n’a été écrit ; pour défaire d’abord le rapprochement, ajoutez --defaire-reprise.`);
        }
        ecrire(store, r.ecriture, 'Rien à retirer.');
        return { gesture: op.amount === 0 ? 'restore' : 'withdraw', operationIds: ids, undone: r.blockers.map(operationRendue) };
      },
      ['--defaire-reprise'],
    ),
  },
  {
    nom: 'lisser',
    portee: { dit: 'Répartit dans le temps le manque d’une échéance' },
    rend:
      'les gestes « Lisser » et « Modifier » du manque d’une échéance (principe 1.4, D88, #184) : sans parts, le lissage que l’application propose ; avec, les parts données, chacune une date et un montant positif. Le lissage est une décision de l’utilisateur. « operation » : l’opération de montant nul qui porte le lissage ; « parts » : ses sous-opérations datées, et « total ». Une échéance qui a déjà sa réponse, ou à qui aucun lissage n’est proposé, ne se lisse pas : la commande refuse ; des parts que l’écran ou le cœur refusent sont refusées avec leur message.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--besoin <id|nom>', dit: 'le besoin de l’échéance' },
      { forme: '--echeance AAAA-MM-JJ', dit: 'la date de l’échéance' },
      { forme: '--parts <json>', dit: 'les parts modifiées : un tableau JSON, chacune avec « date » (AAAA-MM-JJ) et « amount » (en centimes, positif)' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, readAlerts, shortfallGestures, readSmoothingParts, smoothingAnswer, writeSmoothingAnswer, smoothingTotal],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, ledger) => writeWithdrawnAnswer(store, withdrawnAnswer(ledger, 'reponse:need-tf:2026-10-15')));
        return ['--date', e.date, '--besoin', 'need-tf', '--echeance', '2026-10-15'];
      },
    },
    lancer: geste(['--besoin', '--echeance', '--parts'], ({ store, ledger, lu, today }) => {
      const a = echeanceDe(ledger, lu, today);
      const donnees = partsLissage(lu);
      reponseOfferte(a, [donnees ? 'modify' : 'smooth']);
      let parts = a.proposal!;
      if (donnees) {
        const lues = readSmoothingParts(donnees);
        if (!lues.ok) refuser(lues.message);
        parts = lues.parts;
      }
      let w: AnswerWrite;
      try {
        w = smoothingAnswer(ledger, a.needId, a.dueDate, parts);
      } catch (err) {
        if (err instanceof EditError) refuser(err.message);
        throw err;
      }
      writeSmoothingAnswer(store, w);
      return { answerId: w.answer.id, operation: operationRendue(w.patch.operations[0]!), parts: w.patch.subOperations.map((s) => ({ date: s.date, amount: s.share.kind === 'fixed' ? s.share.amount : 0 })), total: smoothingTotal(parts) };
    }),
  },
  {
    nom: 'refuser-lissage',
    portee: { dit: 'Refuse de lisser le manque d’une échéance, qui reste signalé' },
    rend: 'le geste « Refuser » du manque d’une échéance (D88, #184) : la réponse s’enregistre, sans opération ; le manque reste signalé. Une échéance qui a déjà sa réponse, ou à qui aucun lissage n’est proposé, ne se refuse pas : la commande refuse.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--besoin <id|nom>', dit: 'le besoin de l’échéance' }, { forme: '--echeance AAAA-MM-JJ', dit: 'la date de l’échéance' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, readAlerts, shortfallGestures, refusalAnswer],
    ecrit: {
      essai: async (dossier) => {
        const e = await exempleEssai(dossier, (store, ledger) => writeWithdrawnAnswer(store, withdrawnAnswer(ledger, 'reponse:need-tf:2026-10-15')));
        return ['--date', e.date, '--besoin', 'need-tf', '--echeance', '2026-10-15'];
      },
    },
    lancer: geste(['--besoin', '--echeance'], ({ store, ledger, lu, today }) => {
      const a = echeanceDe(ledger, lu, today);
      reponseOfferte(a, ['refuse']);
      const r = refusalAnswer(a.needId, a.dueDate);
      store.upsert('shortfallAnswers', r);
      return { answerId: r.id };
    }),
  },
  {
    nom: 'retirer-reponse',
    portee: { dit: 'Retire le lissage d’une échéance, ou revient sur son refus' },
    rend: 'les gestes « Retirer le lissage » et « Revenir sur le refus » du manque d’une échéance (D88, #184) : la réponse, et, pour un lissage, son opération et ses parts ; la proposition revient. « answerId », « operationId », « subOperationIds » : ce qui se retire. Une échéance sans réponse n’a rien à retirer : la commande refuse.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, { forme: '--besoin <id|nom>', dit: 'le besoin de l’échéance' }, { forme: '--echeance AAAA-MM-JJ', dit: 'la date de l’échéance' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, readAlerts, shortfallGestures, withdrawnAnswer, writeWithdrawnAnswer],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier)).date, '--besoin', 'need-tf', '--echeance', '2026-10-15'] },
    lancer: geste(['--besoin', '--echeance'], ({ store, ledger, lu, today }) => {
      const a = echeanceDe(ledger, lu, today);
      const gesture = reponseOfferte(a, ['withdrawSmoothing', 'withdrawRefusal']);
      const w = withdrawnAnswer(ledger, a.answer!.answerId);
      writeWithdrawnAnswer(store, w);
      return { gesture, ...w };
    }),
  },
  {
    nom: 'repondre-proposition',
    portee: { dit: 'Répond à une proposition de « À ajuster » : accepter, refuser, y revenir, ou dire à quoi sert l’argent' },
    rend: 'la réponse à une proposition de « À ajuster » (D96), par l’un des gestes qu’elle offre (« options » dans a-ajuster) : l’accepter, arrêter la dotation d’un objectif atteint ou en relever la cible, la refuser, revenir sur ce refus, retirer le lissage qu’elle a écrit, pour un placement que l’argent ne suit pas (#930), dire à quoi sert l’argent — virer : « je vais les virer », seule la réponse s’enregistre ; accepter : il reste où il est, le placement change ; autre-chose, avec --tirelire : une saisie de montant nul le donne à une autre tirelire ou au non affecté, avec la même réponse —, ou, pour un flux dont l’occurrence n’est pas reçue et dont la seule opération reconnue est à une autre date, rapprocher cette opération cette fois seulement (#836 : rapprochée et marquée « ponctuelle », le flux ne change pas). « gesture » : le geste ; « message » : après une acceptation, ce qui a été écrit et où le revoir, la phrase de l’écran ; « answerId » : la réponse, absente quand on accepte ce que le réel contredit (#574, #575), qui ne s’enregistre qu’en refus (#748) ; « needs », « flows », « tirelires », « operations » : ce que l’accepter a écrit ; « operationId », « subOperationIds » : le lissage retiré. Une proposition qui ne naît pas à cette date, ou qui n’offre pas ce geste : la commande refuse.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--proposition <key>', dit: 'la proposition, par la « key » que rend a-ajuster' },
      { forme: `--reponse ${Object.keys(REPONSES_PROPOSITION).join('|')}`, dit: 'le geste ; virer, autre-chose : pour un placement ; arreter, relever : pour un objectif atteint ; une-fois : rapprocher cette fois seulement ; revenir : sur un refus ; retirer : le lissage' },
      { forme: '--cible <centimes>', dit: 'avec relever : la nouvelle cible' },
      { forme: '--tirelire <id|nom>|non-affecte', dit: 'avec autre-chose : la tirelire qui reçoit l’argent, ou le non affecté' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, answerAdjustment, acceptAdjustment, refuseAdjustment, withdrawnAdjustmentAnswer, writeAdjustmentReply, writeAdjustment, writeWithdrawnAdjustment],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier, reserveEssai)).date, '--proposition', 'payoutAdjustment:need-essai-reserve', '--reponse', 'refuser'] },
    lancer: geste(['--proposition', '--reponse', '--cible', '--tirelire'], ({ store, ledger, lu, today }) => {
      const key = requis(lu, '--proposition', 'la proposition');
      const reponse = parmi(lu, '--reponse', Object.keys(REPONSES_PROPOSITION) as Array<keyof typeof REPONSES_PROPOSITION>);
      if (!reponse) throw new MalAppelee(`Donnez la réponse : --reponse ${Object.keys(REPONSES_PROPOSITION).join(', ')}.`);
      const cible = montantLu(lu, '--cible');
      if ((reponse === 'relever') !== (cible !== undefined)) throw new MalAppelee('--cible se donne avec --reponse relever, et seulement avec elle.');
      const vers = lu.options.get('--tirelire');
      const destination = vers === undefined ? undefined : vers === 'non-affecte' ? null : uneTirelire(ledger, lu).id;
      if ((reponse === 'autre-chose') !== (vers !== undefined)) throw new MalAppelee('--tirelire se donne avec --reponse autre-chose, et seulement avec elle.');
      const answer = readRealProposals(ledger, today).find((p) => proposalKey(p.subject) === key)?.answer;
      if (answer && (reponse === 'retirer' ? answer.response === 'refused' : reponse === 'revenir' && answer.response === 'accepted')) refuser(`La réponse à cette proposition est ${answer.response === 'refused' ? 'un refus : --reponse revenir' : 'une acceptation : --reponse retirer'}.`);
      const r = parLeCoeur(() => answerAdjustment(ledger, today, key, REPONSES_PROPOSITION[reponse], cible, destination));
      writeAdjustmentReply(store, r);
      return { proposition: key, gesture: r.gesture, ...(r.message ? { message: r.message } : {}), ...(r.withdrawn ?? {}), ...(r.write ? acceptationRendue(r.write) : {}) };
    }),
  },
  {
    nom: 'simuler-propositions',
    portee: { dit: 'Ce que des propositions de « À ajuster » donneraient ensemble, sans rien écrire' },
    rend: 'ce que des propositions de « À ajuster » donneraient ensemble, sans rien écrire (#632) : la simulation que l’écran montre dès qu’une case est cochée, sur la période en cours et les trois suivantes. Les choix s’appliquent dans l’ordre de l’écran, la marge sous le coussin en dernier, chacun sur ce que les précédents ont changé ; un objectif atteint vaut « Arrêter la dotation ». « outcomes » : ce que devient chaque choix — written, il s’écrirait ; settled, les autres choix le règlent, il n’écrirait rien ; nothingLeft, plus aucune dotation ne peut être baissée —, et, pour la marge sous le coussin, les baisses qu’elle ferait alors (« cuts », « from », « remaining ») ; « cushion » : le coussin ; « margins » : la marge avant et après, à chaque période où elle change ; « orders » : par compte, l’ordre permanent que le budget demande, avant et après, et l’ordre enregistré (« recordedBefore », « recordedAfter »), à chaque période où l’un des deux change ; « obstacles » : ce qui gênerait après les choix — une marge sous le coussin (belowCushion), un besoin que les revenus ne couvrent pas, ou en partie (uncovered) —, avec « already », le montant sans les choix, quand c’était déjà vrai. Un choix inconnu, sans geste d’acceptation, déjà répondu, ou deux choix qui portent sur le même besoin : refusé en le disant, code 1.',
    arguments: [...SOURCE, DATE, ARG_CHOIX],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, simulateAdjustments, readAdjustmentChoices],
    lancer: lecture(['--propositions'], ({ ledger }, lu, today) => ({ ...parLeCoeur(() => simulateAdjustments(ledger, today, choixLus(lu))) })),
  },
  {
    nom: 'accepter-propositions',
    portee: { dit: 'Accepte ensemble plusieurs propositions de « À ajuster »' },
    rend: 'le geste « Accepter les choix cochés » de « À ajuster » (#632) : ces propositions acceptées ensemble, en une fois, telles que simuler-propositions les montre ; chaque acceptation, et sa réponse, comme repondre-proposition les écrirait. « outcomes » : ce que devient chaque choix ; « message » : ce qui a été écrit et où le revoir ; « acceptances » : pour chacune qui écrit, « answerId », « needs », « flows », « tirelires », « operations ». Un choix refusé, et rien n’est écrit.',
    arguments: [FICHIER_ECRIT, DATE_ECRITURE, ARG_CHOIX, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, acceptAdjustments, writeAdjustments],
    ecrit: { essai: async (dossier) => ['--date', (await exempleEssai(dossier, reserveEssai)).date, '--propositions', 'payoutAdjustment:need-essai-reserve'] },
    lancer: geste(['--propositions'], ({ store, ledger, lu, today }) => {
      const a = parLeCoeur(() => acceptAdjustments(ledger, today, choixLus(lu)));
      writeAdjustments(store, a);
      return { outcomes: a.outcomes, message: a.message, acceptances: a.writes.map(acceptationRendue) };
    }),
  },
  // ── L'assistant (#546) ──
  {
    nom: 'budget',
    portee: { dit: 'Le budget entier en budget JSON, avec les automatismes, le jour de début de période et le coussin', rend: rendDuBudget(FORMAT_A_LA_DEMANDE, 'l’application') },
    rend: rendDuBudget(`D93, ${LIEU.formatDuBudget}`, LIEU.lecteur),
    arguments: [...SOURCE, DATE, SECTION_ASSISTANT],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, ecrireBudgetJson, etatDuProjet, budgetDefiniEnJson, nomDuBrouillon],
    lancer: lectureDeBudget(['--section'], ({ ledger }, lu, today) => {
      const section = sectionDemandee(lu);
      const parts = section ? PARTIES_DES_SECTIONS[section] : PARTIES_ASSISTANT;
      return {
        ...(section ? { section } : {}),
        parts,
        fileName: nomDuBrouillon(today),
        budget: ecrireBudgetJson(ledger, parts),
      };
    }),
  },
  {
    nom: 'propositions-budget',
    portee: { dit: 'Ce que l’exemple propose pour construire un budget' },
    rend: 'ce que l’exemple propose pour le budget (D43, D46), comme l’assistant — complet, ou ouvert sur une section (--section) — le propose, sans rien écrire ni rien garnir d’office : « blankProject », le projet est-il vierge (D43) ; pour un projet vierge, « settings », les réglages que l’exemple propose, chacun encore à sa valeur par défaut — pour une section, seulement le sien —, et « mainAccount », ce qui reste à renseigner du compte principal ; « posed », les raccourcis posés ; « shortcuts », les raccourcis de l’exemple qui restent sur le budget proposé, chacun avec ce qu’il créerait — ce qu’une tirelire a déjà de côté, compte par compte (« openingBalances »), et la parente d’une sous-catégorie (« parentName ») compris — « accounts », « incomes », « fixedCharges », « tirelires », « categories » et, pour l’assistant complet, « orders », les ordres de l’exemple dont les deux comptes sont dans le budget proposé et dont aucun flux ne porte le nom — ; « incomeDay », le jour du plus gros revenu du budget proposé, comme début de période, s’il diffère du jour retenu, sinon null ; « budget », le budget JSON du projet pour ces parties, avec, posés dessus comme l’assistant les pose — liens compris —, les raccourcis que la demande nomme, ou tous ceux qui restent (--tous), et, pour un projet vierge, les réglages proposés et le compte principal renseigné. Aucun raccourci que la demande ne nomme pas n’y est posé ; un raccourci qui ne reste plus est refusé, code 1. « fileName » : le nom sous lequel l’assistant enregistre un brouillon à la date de lecture.',
    arguments: [
      ...SOURCE,
      DATE,
      SECTION_ASSISTANT,
      {
        forme: '--comptes <nom,nom>',
        dit: 'les raccourcis de comptes à poser, par leurs noms, séparés par des virgules',
      },
      {
        forme: '--flux <nom,nom>',
        dit: 'les raccourcis de revenus et de charges fixes à poser',
      },
      {
        forme: '--tirelires <nom,nom>',
        dit: 'les raccourcis de tirelires à poser',
      },
      {
        forme: '--categories <nom,nom>',
        dit: 'les raccourcis de catégories à poser',
      },
      {
        forme: '--ordres <nom,nom>',
        dit: 'les ordres de l’exemple à poser (assistant complet seulement)',
      },
      {
        forme: '--tous',
        dit: 'poser tous les raccourcis qui restent, comme l’assistant parcouru de sa première étape à son résumé sans autre geste',
      },
    ],
    sorties: {
      0: 'le document JSON est rendu',
      1: 'le fichier est refusé, ou un raccourci demandé ne reste plus ou n’existe pas',
      2: 'la commande est mal appelée, ou le fichier ne se lit pas sur le disque',
    },
    fait: [
      ...OUVERTURE,
      nouveauBrouillon,
      projetEstVierge,
      reglagesProposesDeLExemple,
      cibleDuBrouillon,
      sectionsDuBrouillon,
      raccourcisRestants,
      poserRaccourcis,
      semerEtape,
      brouillonSeSeme,
      ordresDeLExempleRestants,
      ordreDeLExemple,
      suggestedOrder,
      jourDuPlusGrosRevenu,
      debutDeLaPeriode,
      comptePrincipalMontre,
      montrerLeBrouillon,
      ecrireDansLeBrouillon,
      reglerDansLeBrouillon,
      fichierAEnregistrer,
      fichierInchange,
      budgetDefiniEnJson,
      nomDuBrouillon,
      AccountsSection,
      IncomeChargesSection,
      TirelireSection,
      CategorySection,
      budgetSuggestions,
      tirelireGenreOf,
      montantDeLaTirelire,
      versionMontree,
    ],
    lancer: lectureDeBudget(
      OPTIONS_PROPOSITIONS,
      ({ ledger }, lu, today) => {
        const section = sectionDemandee(lu);
        const tous = lu.options.has('--tous');
        const demandes: RaccourcisDemandes = tous
          ? 'tous'
          : {
              comptes: nomsDemandes(lu, '--comptes'),
              flux: nomsDemandes(lu, '--flux'),
              tirelires: nomsDemandes(lu, '--tirelires'),
              categories: nomsDemandes(lu, '--categories'),
              ordres: nomsDemandes(lu, '--ordres'),
            };
        if (tous && OPTIONS_PROPOSITIONS.slice(1).some((o) => lu.options.has(o))) throw new MalAppelee('--tous pose tous les raccourcis qui restent : ne nommez aucun raccourci avec lui.');
        const b: Brouillon = nouveauBrouillon(ledger, section);
        const cible = cibleDuBrouillon(ledger, b, today, () => uuidv7());
        const s = sectionsDuBrouillon(cible);
        const vierge = brouillonSeSeme(b);
        const aFaire = vierge && (!section || section === 'comptes') ? s.comptes.principalAFaire : undefined;
        const posed = tous ? undefined : demandes;
        try {
          poserRaccourcis(b, cible, demandes);
        } catch (err) {
          if (err instanceof RaccourciRefuse) throw new Arret(1, `${err.message} Rien n’est proposé.`);
          throw err;
        }
        const montre = cible.ledger;
        const jour = jourDuPlusGrosRevenu(montre);
        return {
          ...(section ? { section } : {}),
          blankProject: projetEstVierge(ledger),
          ...(vierge
            ? {
                settings: b.reglagesProposes,
                mainAccount: aFaire ? { toFill: aFaire, ...s.comptes.propositions.mainAccount } : null,
              }
            : {}),
          posed: tous ? 'all' : posed,
          shortcuts: raccourcisRendus(raccourcisRestants(b, cible), cible, today),
          incomeDay: jour !== undefined && jour !== montre.settings.periodStartDay ? jour : null,
          fileName: nomDuBrouillon(today),
          budget: budgetDefiniEnJson(fichierAEnregistrer(ledger, b)),
        };
      },
      ['--tous'],
    ),
  },
  {
    nom: 'appliquer-budget',
    portee: { dit: 'Applique un budget JSON : construire ou reprendre un budget d’ensemble', rend: rendDAppliquerBudget(`aux données de l’écran par sa différence (${FORMAT_A_LA_DEMANDE})`) },
    rend: rendDAppliquerBudget('au fichier par sa différence (D93)'),
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      {
        forme: '--budget <budget.json>',
        dit: `le budget JSON à appliquer, ${LIEU.horsDit} ; le document que rend la lecture du budget ou des propositions se prend par son budget ; ${AIDE_CHIFFRE}`,
        copilote: { forme: '--budget <json>', dit: 'le contenu du budget JSON à appliquer : le document lui-même, pas un chemin ; celui que rend la lecture du budget ou des propositions se prend par son budget' },
      },
      {
        forme: '--lecture <lecture.json>',
        dit: `la lecture du budget d’où il vient, gardée telle que la commande budget l’a rendue, ${LIEU.horsCourt} ; sans elle, l’état lu est le projet du moment, comme pour un budget tenu ailleurs ; chiffrée, elle s’ouvre comme le budget`,
        copilote: { forme: '--lecture <json>', dit: 'le contenu de la lecture du budget d’où il vient, tel que la commande budget l’a rendu : le document lui-même, pas un chemin ; sans elle, l’état lu est le projet du moment, comme pour un budget tenu ailleurs' },
      },
      {
        forme: '--placements <tirelire=compte,…>',
        dit: 'les réponses à « Où dort chaque tirelire ? », que pose « summary.placements » : pour chaque tirelire, par son identifiant, le compte où elle dort, par son identifiant, ou rien après « = » pour « Peu importe » (D38) ; seulement pour une tirelire dont le résumé le demande, et un compte qu’il offre. À redonner avec --valider',
        copilote: { forme: '--placements <tirelire=compte,…>', dit: 'les réponses à « Où dort chaque tirelire ? », que pose « summary.placements » : pour chaque tirelire, par son identifiant, le compte où elle dort, par son identifiant, ou rien après « = » pour « Peu importe » (D38) ; seulement pour une tirelire dont le résumé le demande, et un compte qu’il offre.' },
      },
      VALIDER,
    ],
    sorties: { ...SORTIES_ECRITURE, 1: `${SORTIES_ECRITURE[1]} ; ou le budget est chiffré, et le fichier n’est pas relié au même jeu de données` },
    fait: [
      verifierFichier,
      LedgerStore,
      readFileKind,
      datasetOpeningKeys,
      openSealedFile,
      lireBudgetJson,
      importerBudgetJson,
      brouillonDUnBudget,
      brouillonDuFichier,
      preparerValidation,
      differenceBudget,
      preparerApplication,
      appliquerBudget,
      validerLeBrouillon,
      avantDeValider,
      elaguerLesParts,
      recalerLesClotures,
      recalerLesReserves,
      partsDeLOrdre,
      retireesDuFichier,
      carteDeLOrdre,
      ordreEnregistre,
      montrerLeBrouillon,
      resumeDeLAssistant,
      differenceDeLAssistant,
      designationsDesRetraits,
      operationsReclassees,
      apercuDesOperations,
      projetUneFoisValide,
      previewAutomations,
      applyAutomations,
      automationLabel,
      ordresTouches,
      ordresEnregistresLaisses,
      conflictDifferences,
      planDuResume,
      orderedPlanWarnings,
      computePlan,
      dueDateShortfalls,
      shortfallsForPeriod,
      placementsDemandes,
      ordresMontres,
      demandeVersLeCompte,
      ordreAuResume,
      ordresAPoserDuResume,
      orderToPlace,
      orderInstruction,
      readOrderAllocation,
      // « Où dort chaque tirelire ? » : la réponse posée dans le brouillon comme le résumé de l'assistant la pose.
      comptesOuDort,
      tirelirePlaceeSur,
      tirelireEnregistree,
      ecrireDansLeBrouillon,
    ],
    ecrit: {
      essai: async (dossier) => ['--budget', await budgetEssai(dossier)],
    },
    lancer: ecriture(['--date', '--budget', '--lecture', '--placements'], async ({ store, lu, io }) => {
      const today = lireDate(lu, '--date', jourDeLecture(io));
      const chemin = lu.options.get('--budget');
      if (chemin === undefined) throw new MalAppelee(`Donnez le budget JSON à appliquer : ${io.page ? '--budget, puis le document lui-même' : '--budget <budget.json>'}.`);
      const { source, sealed } = await budgetDuChemin(chemin, io, lu.fichier!, store);
      const cheminLecture = lu.options.get('--lecture');
      const { source: lecture, sealed: lectureSealed } = cheminLecture === undefined ? { sealed: false } : await budgetDuChemin(cheminLecture, io, lu.fichier!, store);
      const projet = store.load();
      const lue = brouillonDUnBudget(projet, source, lecture);
      if (!lue.ok) {
        // Le budget se lit d'abord : la lecture n'est en cause que s'il se lit et qu'elle ne se lit pas.
        const luSeul = lireBudgetJson(source);
        const laLecture = lecture !== undefined && luSeul.ok ? lireBudgetJson(lecture) : undefined;
        const enCause = laLecture && !laLecture.ok ? '--lecture' : '--budget';
        if (sealed || lectureSealed) throw new Arret(1, `${enCause} : ${refusDuBudgetChiffre(enCause === '--lecture' ? cheminLecture! : chemin, laLecture && !laLecture.ok ? laLecture : luSeul)}`);
        throw new Arret(1, `${enCause} : ${lue.message} Rien n’a été écrit.`);
      }
      const b = lue.brouillon;
      poserLesPlacements(projet, b, today, lu.options.get('--placements'), sealed || lectureSealed);
      const resume = resumeDeLAssistant(projet, b, today);
      // « Valider mon budget » : un budget importé garde ses clôtures ; les parts des ordres que le projet ne porte pas s'élaguent.
      avantDeValider(projet, b, today);
      validerLeBrouillon(store, projet, b);
      return {
        // D'où viennent les documents ; le copilote en a donné le contenu.
        ...(io.page ? {} : { budget: { file: chemin, ...(cheminLecture !== undefined ? { reading: cheminLecture } : {}) } }),
        summary: nommer(resumeRendu(resume), resume.montre),
      };
    }, [], {
      async avant(lu, io) {
        if (!io.page) await budgetChiffreSansTravail([lu.options.get('--budget'), lu.options.get('--lecture')], lu.fichier!, io);
      },
    }),
  },
  // ── Le Bilan (#530, #473) ───────────────────────────────────────────────────────────────────
  {
    nom: 'situation',
    portee: { dit: 'Où en est l’utilisateur : soldes prévus, manques, attendus non reçus d’une période' },
    rend:
      'ce que l’écran Bilan montre dans « Où j’en suis » (#473), pour la période en cours ou l’une des trois suivantes. « figures » : le chiffre de chaque liste de l’écran (D110) — « count », le nombre de ses lignes, et « totals », son ou ses totaux ; « accounts » et « tirelires » : le total des soldes prévus à la fin de la période, avec leur signe, « withoutAmount », les soldes inconnus, et « short », le nombre en manque ; « dueDates » : les prochaines échéances, total de leurs montants ; « goals » : les objectifs, total de leurs montants (null quand l’écran ne conclut pas) ; « seasons » : total reçu ; « missing » et « toConfirm » : totaux par sens, « income » ce qui entre, « expense » ce qui sort ; « outsideWindow » : sans total ; « standingOrders » : les occurrences de tous les comptes, sans total, et « byState », leur nombre par état — matched (rapprochées), awaited (attendues), toConfirm (à confirmer), outsideWindow (arrivées hors de la fenêtre), missing (non reçues) — ; « hasBudget » : si la base porte un besoin ou un lissage décidé ; « showsGroups » : vrai si l’écran montre ses trois groupes, faux s’il montre son accueil — il les montre dès qu’il y a un besoin, un lissage décidé, une opération, un flux prévu ou un point à ajuster (#705 ; a-ajuster les compte) ; « periods » : les quatre périodes que l’écran laisse choisir ; « period » : la période lue ; « forecast » : pour chaque compte et chaque tirelire, le solde à la date de lecture (« start »), le solde prévu à la fin de la période (« end », D88), son manque s’il en a un (« shortfall », montant et date), les opérations qui le font, avec leur origine — « attente » pour ce que la banque annonce sans l’avoir comptabilisé, lu sur cette instance, qui ne se corrige, ne se masque ni ne se classe (#1099) ; pour une tirelire, « start » est le solde de son livre (I2), et une période finie dont ce qui est encore attendu change la libération y a une ligne « recalcul », datée de son dernier jour (#1050) ; une libération, datée du dernier jour de sa période, compte dans le solde à partir du lendemain —, « correctable » pour une opération prévue qui se corrige et se masque (corriger-prevue), « corrects » pour une saisie qui en corrige ou en masque une (retirer-correction), et, pour un compte, la part de chaque tirelire qu’il héberge (« hosted »), son non affecté prévu (« unallocated »), « unknownBalance » vrai pour un solde inconnu, et, pour un compte suivi, « knownUntil », la date jusqu’à laquelle il est connu — sa dernière opération importée, ou la date de lecture si elle est antérieure —, et « awaited », le nombre d’opérations prévues qui y comptent encore alors que leur fenêtre est close à la date de lecture ; « covers » : pour chaque compte en manque, les virements qui le couvrent et ce qu’il en reste, comme « cover » de la lecture a-ajuster (#590) ; « paths » : pour chaque compte au solde connu où une opération tombe sur ces jours, son solde prévu jour par jour, de la date de lecture (ou du début d’une période à venir, « from ») à la fin de la période (« to ») — « points », le solde à la fin du premier jour puis de chaque jour où une opération tombe ; « lowest », le plus bas et sa première date : négatif, c’est le manque — ; « curves » : la courbe que dessine le détail de chaque compte et de chaque tirelire (« kind » account ou tirelire, « id ») dont le solde bouge — son solde réel puis prévu, de « from », le premier jour de la période d’avant celle où l’on lit ou, s’il est plus tardif, le premier où son solde est connu, à « to », la fin de la période lue — : « real », le solde réel à la fin de ce premier jour puis de chaque jour où il bouge, jusqu’à la date de lecture (vide si le premier jour n’est pas avant elle) ; « planned », le solde prévu à la date de lecture, opérations prévues encore attendues comprises, puis à la fin de chaque jour où il bouge ; « searched », les jours où se cherche le manque, et « lowest », le plus bas du solde prévu sur ces jours et sa première date — ; « held » : ce que chaque besoin d’une tirelire retient au début de la période ; « dueDates » : les prochaines échéances de tout le projet, à la date de lecture, quelle que soit la période — les lignes du bloc upcomingDueDates du rapport : la date (« dueDate »), le montant (« amount »), ce que la tirelire retient pour le besoin à la date de lecture (« held ») et ce qui manquera à cette date (« shortfall », 0 quand le solde prévu y suffit) — ; « goals » : l’avancement des objectifs et des dépenses uniques en vigueur, sur tout le projet, à la date de lecture, quelle que soit la période — le bloc goalProgress du rapport avec ses options par défaut : « status », « values » et « missing » (null sans objectif) — ; « principalUnallocated » : le non affecté du compte principal à la date de lecture, quelle que soit la période, nul si son solde est inconnu (« principalUnknown ») ; « seasons » : la dernière saison commencée de chaque revenu saisonnier sur un compte suivi, jusqu’à la suivante (#626) — « season », son premier et son dernier jour, et ses mois (« label »), « payments », le nombre de versements, dont « toConfirm » à confirmer, « received », le reçu, « declared », le déclaré, « expected », ce qui reste attendu, et « finished », si elle est finie — ; « missing » : les attendus non reçus, chacun avec les opérations qui se proposent encore pour lui, s’il y en a (« proposals », #549 ; ses gestes : attendu-non-recu) — sans celui dont la correction du flux, dans a-ajuster, parle seule (#836 ; attendu-non-recu le prend encore), ni celui de « outsideWindow » ; « outsideWindow » : les attendus dont une opération est arrivée hors de la fenêtre (#951), avec les champs de l’alerte du même nom (« Rapprocher cette fois seulement » : reprendre-occurrence --une-fois ; attendu-non-recu les prend aussi) ; « toConfirm » : les attendus à confirmer qui seraient non reçus sans leur proposition, chacun avec les opérations proposées (« proposals » ; « Confirmer » : accepter-reprise), sans ceux d’un ordre permanent de « standingOrders » ni ceux qu’une correction du flux nomme ; « standingOrders » : pour chaque compte suivi qui a un ordre permanent, l’état de chacune de ses occurrences dans la période (pointee, attendue, nonRecue, aConfirmer, avec les opérations qui se proposent ; « knownUntil » sur une occurrence attendue dont la fenêtre est close à la date de lecture, la date jusqu’à laquelle le compte de son flux est connu ; « outsideWindow » sur une occurrence nonRecue, les opérations arrivées hors de sa fenêtre qui y répondent) ; « currentSpending » : « Dépenses de la période en cours » (#1045), à la date de lecture, quelle que soit la période choisie (null quand l’écran ne montre pas la section : sans budget, sans opération ou sans ligne) — « period », la période en cours ; « rows » : une ligne par tirelire qui n’a que des besoins récurrents dans cette période, et à laquelle une catégorie est reliée ou une dépense rattachée, dans l’ordre des lignes « Budget » de bilan : « perPeriod », son montant par période, « knownUntil », le jour jusqu’auquel ses dépenses sont connues (absent : aucune dépense connue), et « reading » (absent quand elles ne sont pas connues jusque dans la période : ligne sans barre) : « spent », le dépensé à ce jour, ponctuelles déduites, « oneOff », les ponctuelles, et la conclusion, « remaining », ce qui reste jusqu’à la fin de la période, ou « exceeded », de combien le montant est dépassé — ni l’un ni l’autre tant qu’une dépense reste à classer ou à rattacher à la tirelire — ; « unattached », le nombre et le total de ces dépenses à rattacher ; « toClassify » : le nombre et le total des dépenses de la période à classer ; « scale » : le bout de l’échelle commune des barres ; « figure » : le chiffre de la section (« count », les lignes ; « spent » et « budget », les totaux des lignes qui ont une barre ; « withoutAmount », les lignes sans barre ; « long » : la liste se replie). Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période à lire, l’une des quatre de l’écran ; sans elle, la période en cours' }],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, hasBudget, readBilanOpening, bilanPeriods, readSituation, situationFigures, readUpcomingDueDates, readGoalProgress, reviewSeasons, readCurrentSpending, forecastFromReading, computePlan, readAlerts, doubtedOccurrences, movementCorrection],
    lancer: lecture(['--periode'], ({ ledger }, lu, today) => {
      const periods = bilanPeriods(ledger, today);
      const jour = lireDate(lu, '--periode', today);
      const period = periods.find((p) => p.start <= jour && jour <= p.end);
      if (!period) throw new MalAppelee(`--periode attend une date de la période en cours ou de l’une des trois suivantes, du ${periods[0]!.start} au ${periods.at(-1)!.end} : « ${jour} » n’en est pas une.`);
      const s = readSituation(ledger, period, today);
      const goals = readGoalProgress(ledger, today);
      const seasons = reviewSeasons(ledger, today);
      const dueDates = readUpcomingDueDates(ledger, today);
      return {
        figures: situationFigures(s, goals?.status === 'read' ? goals.values.goals : null, seasons, dueDates),
        hasBudget: hasBudget(ledger),
        showsGroups: readBilanOpening(ledger, today).showsGroups,
        periods,
        period,
        forecast: prevuLu(ledger, s.forecast),
        covers: s.covers,
        paths: s.paths,
        curves: s.curves,
        held: s.plan.lines.filter((l) => l.needId).map((l) => ({ tirelireId: l.tirelireId, needId: l.needId, needName: l.name, held: l.held })),
        dueDates,
        goals: goals ? { status: goals.status, values: goals.status === 'read' ? goals.values : null, missing: goals.missing } : null,
        principalUnallocated: s.principalUnknown ? null : s.principalUnallocated,
        principalUnknown: s.principalUnknown,
        seasons,
        currentSpending: readCurrentSpending(ledger, today) ?? null,
        missing: s.missing,
        outsideWindow: s.outsideWindow,
        toConfirm: s.toConfirm,
        standingOrders: s.plan.transfers.filter((t) => t.occurrences?.length).map((t) => ({ accountId: t.accountId, accountName: t.accountName, occurrences: t.occurrences })),
      };
    }),
  },
  {
    nom: 'a-ajuster',
    portee: { dit: 'Ce qui est à ajuster : manques, virements à faire, propositions sur le budget' },
    rend:
      'ce que l’écran Bilan montre dans « À ajuster » (#473), sur la période en cours et les trois suivantes (« periods »), dans l’ordre de l’écran. « count » : le nombre de points que porte le bouton, tant qu’aucune série ni tirelire proposée n’est écartée (écarter ne s’enregistre pas) ; « dueDates » : les échéances en manque, ou déjà répondues, avec le lissage proposé, la réponse et les gestes offerts (lisser, refuser-lissage, retirer-reponse) ; « shortfalls » : le manque d’un solde prévu, une fois par compte (« kind » account) ou tirelire (« kind » tirelire), à sa première période, avec « recurs », le nombre des autres périodes où il revient une fois comptés les virements qui couvrent les manques, et, pour un compte, « cover », ce qui le couvre (#590 ; absent sans rien) — « transfers », les virements qui y amènent de l’argent d’ici sa date, chacun avec la tirelire, le compte d’où il part (« fromPrincipal » vrai : à virer du compte principal ; faux : à ramener), « amount », « before », sa date limite, et « late » vrai si elle est passée ; « remaining », ce qui reste du manque une fois ces virements faits (montant et date ; absent : il est couvert) — ; « awaitingReserves » : les réserves en attente (#665), une fois chacune, sans geste ni réponse — la tirelire, « part », la part de versement qu’elle avance par période, « advance » et « advanceDate », ce qu’elle avancera au plus et quand, « arrival », ce qu’elle attend (« amount ») et le jour où son solde prévu revient à zéro ou au-dessus (« date »), « season », si c’est une saison (#626), avec ses mois (« months ») et ce qui en reste à recevoir (« remaining »), « canSetAside » vrai si elle n’a rien reçu depuis son ouverture et qu’on peut indiquer ce qui est « Déjà de côté » ; son manque, le rattrapage de son déficit et la baisse de sa part ne se montrent pas ; « lifestyle » : le train de vie à tenir (#57), sans geste ni réponse — une tirelire dont la dotation a changé récemment et que les dépenses dépassent : « previousAllotment » et « allotment », la dotation par période avant et après (0 : arrêtée), « from », le premier jour de la nouvelle, « spending », la dépense lue, hors ponctuelles, moyenne de « periods » périodes d’avant le changement ou dépense de « period », « reduction », ce qu’il faut dépenser en moins par période, « needId », le besoin à modifier s’il en reste un, « current », la période en cours (dépensé, connu jusqu’à, reste) quand elle se lit, et son « message » ; « proposals » : les propositions que le réel fait au budget, chacune avec sa « key », qui la désigne, son message, ce qui la concerne (« subject »), sa réponse s’il y en a une, les gestes offerts (« options ») et celles qui portent sur le même besoin, avec lesquelles elle ne s’accepte pas (« notWith ») — une provision qui a sa cible (provisionAtTarget), un objectif atteint (goalReached), une réserve qui ne tiendra pas (payoutAdjustment), un déficit (deficitCatchUp), un matelas plein, dont la part s’arrêterait (bufferFull), un matelas entamé dont la part est arrêtée et reprendrait (bufferSpent, D98), une marge sous le coussin (cushionCut), pour les seules périodes qui n’ont pas commencé (celle de la période en cours ne se corrige plus par le budget, D96 ; ses baisses comptent le reste d’arrondi, D29), et ce que le réel contredit durablement (#574) : un besoin récurrent que les dépenses dépassent ou n’atteignent pas (recurringAdjustment), une échéance payée à un autre montant (dueDateAdjustment), un placement que l’argent ne suit pas (placementAdjustment), un flux prévu dont la dernière occurrence est arrivée à un autre montant, à une autre date, ou n’est pas arrivée (flowAdjustment, #575 ; « proposedAmount », « proposedDate », « stopsOn » : ce qui serait écrit), ces quatre-là sans réponse à enregistrer quand on les accepte ; le besoin récurrent et l’échéance se refusent, tant que l’écart ne change pas de fond (#748), pas le flux ; le placement, lui, demande à quoi sert l’argent (#930) : « transfer » (je vais les virer), « accept » (il reste où il est) et « elsewhere » (à autre chose, avec ses « destinations » ; « tirelireId » null : le non affecté), et ne se lit plus, une fois répondu, jusqu’à la deuxième période qui suit ; « magnitude » : l’ampleur de la proposition, absente pour le flux, négative pour une dotation ou une échéance à baisser ; chacune se répond par repondre-proposition ; plusieurs s’essaient ensemble par simuler-propositions, et s’acceptent ensemble par accepter-propositions ; « season » dit la saison finie où il a manqué de l’argent, et le total de l’année proposé (#626) — ; « transfers » : pour la période en cours, les virements tirés du réel, par compte — « remaining », ce qu’il reste à virer pour chaque tirelire (« status » watch : petit écart, à surveiller ; « before », la date limite d’un virement qu’appelle un prélèvement à venir, « late » vrai si elle est passée), « charges », la part des charges fixes payées de ce compte (null sans elles), et son « remaining », ce qu’il en reste à virer, « exceptional », le complément exceptionnel du mois, « settlement », le règlement (positif : le compte principal doit au compte), « surplus », le non affecté à rapatrier d’un compte autre qu’un compte tiers, quel que soit son genre (négatif : ce qui manque à son solde), et « surplusReading », ce qu’il dit (null s’il est nul) — « kind » : toReturn, à rapatrier, uncovered, des tirelires non couvertes par le solde, ou negativeBalance, un solde négatif à couvrir depuis le compte principal, sur un compte sans tirelire ; « status » watch : petit écart, à surveiller —, « netOut », le total net à sortir du compte principal, « leftAside », les comptes au solde inconnu qu’il laisse de côté, « back », ce qui est à ramener (#590) — la tirelire, le compte d’où l’argent part, celui où il va, « amount », « status », et, avant un prélèvement à venir, « before », la date limite, et « late » vrai si elle est passée —, « otherGaps », les autres écarts entre deux comptes, « waitingSplits », les virements et les retours dont la répartition attend (#845), par compte — « splits », de la plus ancienne à la plus récente, chacune avec les champs de l’alerte transferSplit ; une fois validées telles que proposées, ce que tout le reste de « transfers » suppose déjà ; le compte ne compte qu’un point —, et « advances », ce qui a été viré en avance pour une tirelire sur un compte, à surveiller : rien à faire, il restera d’autant moins à virer les mois suivants, et rien n’en compte dans « netOut » ni « count » ; « warnings » : les avertissements qui se lisent sur un solde, chacun avec sa période — dont, pour la période en cours, ce qu’il reste sur un compte clos (closedAccountBalance, #12) : sa clôture (« closedOn »), « kind » (balance, un solde ; unallocatedTransfer, plus de solde, mais des parts de tirelires, le virement de fermeture n’étant pas ventilé ; settlement, le solde à régler d’un compte tiers), « balance », « parts », la part de chaque tirelire, et « transfer », le virement de fermeture que enregistrer-fermeture écrirait (absent quand rien n’est à écrire) — ; « series » : les séries proposées, avec leur « key » (series-reperees en rend le détail) ; « tirelires » : les tirelires et les besoins proposés, avec leur « key » (tirelires-proposees en rend le détail). Sans opération importée vivante, « series » et « tirelires » sont vides et ne comptent pas, comme à l’écran. Une échéance ou une proposition déjà répondue se montre sans compter. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, bilanPeriods, readToAdjust, readAdjustmentChoices, proposalKey, readAlerts, computePlan, principalNetOut, principalNetOutLeftAside, transfersBack, gapsBetweenOtherAccounts, remainingToTransfer, surplusReading, smoothingTotal, shortfallGestures, hasImportedOperations, readDetectedSeries, seriesKey, readTirelireProposals],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const a = readToAdjust(ledger, today);
      const choix = readAdjustmentChoices(ledger, today, a.proposals);
      const nomDuCompte = (id: Id) => ledger.accounts.find((x) => x.id === id)?.name ?? id;
      const lues = readDetectedSeries(ledger, today);
      const { series } = lues;
      // Comme l'écran : sans opération importée vivante, aucune tirelire proposée, ni au nombre.
      const proposals = hasImportedOperations(ledger) ? readTirelireProposals(ledger, today, lues).proposals : [];
      return {
        periods: bilanPeriods(ledger, today),
        count: a.count + series.length + proposals.length,
        dueDates: a.dueDates.map(manqueLu),
        shortfalls: a.shortfalls.map(({ id, name, ...s }) => ({ ...s, ...(s.kind === 'account' ? { accountId: id, accountName: name } : { tirelireId: id, tirelireName: name }) })),
        awaitingReserves: a.awaitingReserves,
        lifestyle: a.lifestyle,
        proposals: a.proposals.map((p, i) => ({ key: proposalKey(p.subject), ...p, notWith: choix[i]!.conflicts.map((c) => c.key) })),
        transfers: {
          accounts: a.transfers.accounts.map((t) => ({
            accountId: t.accountId,
            accountName: t.accountName,
            // Celles que le compte dote, puis celles qu'un paiement à venir y amène (#590), comme l'écran.
            remaining: [...t.breakdown, ...t.orders.filter((o) => !t.breakdown.some((b) => b.tirelireId === o.tirelireId))].flatMap((b) => {
              const reste = remainingToTransfer(t, b.tirelireId);
              return reste ? [{ tirelireId: b.tirelireId, tirelireName: b.tirelireName, ...reste }] : [];
            }),
            charges: chargesRendues(t),
            exceptional: t.exceptional,
            settlement: t.settlement,
            surplus: t.surplus,
            surplusReading: a.transfers.surplusReadings[t.accountId] ?? null,
          })),
          netOut: a.transfers.netOut,
          leftAside: a.transfers.leftAside.map((id) => ({ accountId: id })),
          back: a.transfers.back.map((g) => ({ ...g, fromAccountName: nomDuCompte(g.fromAccountId), toAccountName: nomDuCompte(g.toAccountId) })),
          otherGaps: a.transfers.otherGaps,
          waitingSplits: a.transfers.waiting,
          advances: a.transfers.advances,
        },
        warnings: a.warnings,
        series: series.map((s) => ({ key: seriesKey(s), flow: s.flow })),
        tirelires: proposals.map(propositionRendue).map(({ key, kind, tirelire, amount }) => ({ key, kind, tirelire, amount })),
      };
    }),
  },
  {
    nom: 'matelas',
    portee: { dit: 'Le suivi des matelas : ce qu’ils ont mis de côté et ce qui en a été pris' },
    rend:
      'le suivi des matelas en vigueur à la date de lecture (D98). « buffers », un par matelas : son besoin, sa tirelire, « cap », son plafond, le montant pour l’année, « part », ce qu’il met de côté par période (0 quand « stopped » est vrai, sa part arrêtée), « held », ce qu’il retient à cette date, « charges », ce qu’il couvre — les échéances de sa tirelire (dueDate) et les charges fixes rattachées (fixedCharge) —, chacune avec son total de l’année, « annualTotal », « year », les totaux de l’année : les charges, le matelas et les deux, et « absorbed », ce qu’il a absorbé sur les douze dernières périodes : le total, et chaque dépassement, sa charge, sa date et son montant. « held » : ce que retiennent tous les matelas ensemble, à part des objectifs ; « figure » : le chiffre de la liste des matelas à l’écran Bilan (D110), « count », leur nombre, et « totals », ce qu’ils retiennent ; « year » : les totaux de l’année de tous.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readBuffers],
    lancer: lecture([], ({ ledger }, _lu, today) => ({ ...readBuffers(ledger, today) })),
  },
  {
    nom: 'charges-sans-matelas',
    portee: { dit: 'Les charges qu’aucun matelas ne couvre, et le matelas proposé pour elles' },
    rend:
      'les charges qu’aucun matelas ne couvre à la date de lecture, et celui que l’application propose pour elles (D98), comme l’écran Tirelires : « charges », les échéances (dueDate, avec leur tirelire) et les charges fixes (fixedCharge), chacune avec son total de l’année, « annualTotal », et « reach », ce que le matelas proposé en ferait — own : l’échéance de sa tirelire, couverte d’office ; attach : une charge fixe, à rattacher ou non ; other : l’échéance d’une autre tirelire, qui ne peut pas l’être, avec la raison (« reason ») — ; « annualTotal », leur total ; « proposal », null quand toutes en ont un : « amount », le montant proposé pour l’année, « coveredTotal », le total de l’année des charges qu’il couvrira — own et attach —, « ratePct », la part de ce total qu’il représente avant l’arrondi, « tirelireId », la tirelire proposée (null : une nouvelle), et « tirelires », celles qui peuvent le porter. S’en passer est légitime : ce n’est pas un avertissement, et rien n’en compte dans « À ajuster ». prevoir-matelas l’accepte.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readBufferProposal, bufferReach],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const p = readBufferProposal(ledger, today);
      return {
        charges: p ? bufferReach(p, p.tirelireId).map(({ charge, reach, reason }) => ({ ...charge, reach, ...(reason ? { reason } : {}) })) : [],
        annualTotal: p?.annualTotal ?? 0,
        proposal: p ? { amount: p.amount, coveredTotal: p.coveredTotal, ratePct: p.ratePct, tirelireId: p.tirelireId ?? null, tirelires: p.tirelires } : null,
      };
    }),
  },
  {
    nom: 'bilan',
    portee: { dit: 'Ce qui a été dépensé, face au budget, sur plusieurs périodes' },
    rend:
      'ce que l’écran Bilan montre dans « Ce qui a été dépensé », pour un nombre de périodes qu’il offre, avec ou sans les revenus ; et, pour le même nombre de périodes, le budget période par période, que l’écran Plan montre en bas (#473), et les automatismes, que l’onglet Opérations montre (#472). Les deux autres groupes du Bilan se lisent par situation (« Où j’en suis ») et a-ajuster (« À ajuster »). « horizon », « withIncome » : ce qui est lu ; « budget » : le budget période par période, depuis la période en cours, avec ses totaux (null sans budget) — dans « needs », une ligne sans « needId » est un lissage décidé qu’aucun besoin ne porte (« smoothing »), au nom de sa tirelire —, « uncovered », les lignes que les revenus ne couvrent pas ou qu’en partie, chacune dans sa période, et « dueDateShortfalls », les échéances en manque de l’horizon, qu’aucun écran ne montre sur cet horizon (« À ajuster » les montre sur ses quatre périodes) ; « periods » : les périodes de ce qui a été dépensé, jusqu’à celle en cours ; « rows » : ce qui a été dépensé, par catégorie et par tirelire, chaque période, avec son nombre d’opérations (« count »), « level », le niveau de la ligne (1 pour une catégorie principale et pour la ligne « Budget » d’une tirelire), « parentId », la catégorie sous laquelle elle se lit (absente au premier niveau) — la ligne d’une catégorie compte ses sous-catégories, à tout niveau, qui la suivent (#566) : une somme ne prend que les lignes de niveau 1 d’une même nature qui ont « categoryId » —, « withoutSubcategory », vrai pour la seule ligne « … sans sous-catégorie », ce qui est classé sur la catégorie elle-même (« categoryId ») quand elle a des sous-catégories, « average », la moyenne que l’écran retient pour ce nombre de périodes, « target », le montant par période du budget, « gap », l’écart de la moyenne à ce montant (null sans lui, ou sans dépense classée), « verdict », ce que l’écran en conclut (over : au-dessus du budget ; under : sous le budget ; none-classified : aucune dépense classée ; null : rien) — une catégorie qui a des sous-catégories ne se compare que si toutes les catégories liées à sa tirelire sont elle ou ses sous-catégories, et qu’aucune de celles-ci n’est liée à une autre tirelire —, « suggestion », le montant par période suggéré que l’écran montre — absente tant que des dépenses restent à classer sur ces périodes (#534), ou à rattacher à la tirelire de la ligne (#623) —, et, pour la ligne « Budget » d’une tirelire seulement, « adoption », avec une suggestion qui n’est pas déjà le montant du budget, ce que la ligne offre — adopt, le geste d’adopter-suggestion ; proposal, la proposition de recalibrage qui écrit la même chose (« proposition », à répondre par repondre-proposition) ; refused, et pourquoi (« message ») (#570) — ; « attachment », pourquoi elle ne se compare pas (#623), null si rien n’est à en dire : « reason » unattached, des dépenses de ces périodes, sans tirelire, sont dans une catégorie qui lui est reliée, avec leur nombre (« count »), leur somme (« total ») et leurs catégories (« categories »), et « toAttach », les mêmes catégories comptées à toute date, celles que « Les rattacher » offre ; no-category, aucune catégorie ne lui est reliée et aucune dépense ne lui est rattachée, à aucune date (rien n’est à faire si elle sert à épargner ou à alimenter un virement) ; no-spending, rien n’a été dépensé sur ces périodes ; « categoriesToLink » : les catégories de dépense qui ne sont reliées à aucune tirelire, celles que « Relier une catégorie » offre, chacune avec le nombre et la somme de ses dépenses sans tirelire, à toute date (relier-categories fait le geste) ; « toClassify » : ce qui reste à classer sur ces périodes, son nombre (« count ») et son total, quand une ligne a un montant par période (null sinon) ; « replenishments » : les renflouements ; « provisions » : les provisions, prévu face à payé ; « variableCharges » : chaque charge à montant variable (#624), une fois, sur les douze mois qui finissent à la date de lecture, quelle que soit la durée lue (« from », « to ») : « bills », le nombre de ses factures payées, « paid », leur somme, « planned », ce qui était prévu pour elles, « variance », l’écart, et « annualTotal », le total déclaré pour l’année (null si la charge n’est plus en vigueur) ; « automations » : les automatismes, dans leur rang, chacun avec son nom (« label ») et ce qu’il pose (« action »). Avec une durée donnée (--periodes, --tout, ou --du et --au), tout cela se lit sur ses périodes, et « summary » dit sa synthèse (#560) : pour chaque période (« periods » : « key », « label », « partial », « current ») et sur la durée (« total », avec « partialPeriods » et « currentLast »), « income », « expense » et « balance », les entrées, les sorties et leur solde, virements internes exclus, « setAside » et « takenBack », ce qui est mis de côté sur les comptes d’accueil et ce qui en est repris, « unclassifiedIncome » et « unclassifiedExpense », le nombre d’opérations et la somme de ce qui n’est pas classé ; « average » est alors la moyenne de la durée. « tirelires » (#816), « Vos tirelires, période par période », sur les périodes de « periods » : chaque tirelire qui a quelque chose à y montrer, par nom, avec « received », « paid » et « returned », ce qu’elle a reçu, payé et rendu sur ces périodes, « balance », ce qu’elle contient à la fin de la dernière montrée, et « periods », de la plus ancienne à la plus récente : « before », son solde au premier jour, avant sa dotation, « received », « paid », « returned » (ce qui est rendu au non affecté à la fin ; négatif, le déficit effacé), « after », à la fin, et « details », ce qui les fait — « kind » dotation, smoothing (lissage décidé), operation ou returned, « total », celui où il compte, « date », « label » (le besoin ou l’opération) et « amount ». Les moyennes, les suggestions et les séries repérées sont des propositions de l’application : cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, ...DUREE_BILAN, { forme: '--revenus', dit: 'avec les revenus, comme la case « revenus » de l’écran ; sans elle, les dépenses seules' }],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, lastPeriods, durationPeriods, readDurationTotals, readTirelireYears, readBudgetComparison, reviewCategories, readAdoption, readRealProposals, unclassifiedSpending, reviewRowShown, reviewAverage, reviewGap, reviewReplenishments, reviewProvisionsAt, reviewVariableCharges, readBudgetAhead, readReviewAlerts, automationsByRank, automationLabel, isTirelireLine, categoriesToLink, categoriesToAttach],
    lancer: lecture(
      ['--periodes', '--du', '--au'],
      ({ ledger }, lu, today) => {
        const duree = dureeBilan(lu, today);
        const periods = duree ? periodesDeLaDuree(ledger, today, duree) : lastPeriods(ledger, today, DEFAULT_REVIEW_HORIZON);
        const horizon = periods.length;
        const withIncome = lu.options.has('--revenus');
        const budget = readBudgetAhead(ledger, today, horizon);
        const alertes = readReviewAlerts(ledger, today, horizon, !!budget);
        const comparaison = readBudgetComparison(ledger, periods, horizon, today);
        const recalibrages = readRealProposals(ledger, today, ['recurringAdjustment']);
        return {
          horizon,
          withIncome,
          budget: budget ? { ...budget, uncovered: alertes.uncovered, dueDateShortfalls: alertes.dueDateShortfalls } : null,
          periods,
          tirelires: readTirelireYears(ledger, periods, today),
          ...(duree ? { summary: readDurationTotals(ledger, periods, today) } : {}),
          rows: comparaison.lines
            .filter((l) => reviewRowShown(l.review, withIncome))
            .map((l) => ({ l, ...l }))
            .map(({ l, review: { suggestion: _calculee, ...r }, average, gap, verdict, suggestion, attachment }) => ({
              ...r,
              average,
              gap: gap ?? null,
              verdict: verdict ?? null,
              ...(suggestion !== undefined ? { suggestion } : {}),
              ...adoptionRendue(readAdoption(ledger, l, recalibrages, today)),
              ...(isTirelireLine(r) ? { attachment: attachment?.reason === 'unattached' ? { ...attachment, toAttach: categoriesToAttach(ledger, r.tirelireId!) } : attachment ?? null } : {}),
            })),
          categoriesToLink: categoriesToLink(ledger),
          toClassify: comparaison.toClassify ?? null,
          replenishments: reviewReplenishments(ledger, periods),
          provisions: reviewProvisionsAt(ledger, today),
          variableCharges: reviewVariableCharges(ledger, today),
          automations: automationsByRank(ledger).map((a) => ({ automationId: a.id, label: automationLabel(a), selection: a.selection, action: a.action, rank: a.rank, ...(a.validFrom ? { validFrom: a.validFrom } : {}), ...(a.validTo ? { validTo: a.validTo } : {}) })),
        };
      },
      ['--revenus', '--tout'],
    ),
  },
  // ── Le rapport (#628) ──────────────────────────────────────────────────────────────────────
  {
    nom: 'rapport',
    portee: { dit: 'Le rapport du projet selon un modèle, bloc par bloc' },
    rend:
      'le rapport du projet selon un modèle (#628, D101) : une liste de blocs dans l’ordre du modèle, chaque valeur étant celle des lectures plan, situation, a-ajuster, bilan et alertes. « pattern » : le modèle lu ; « origin », sa sorte (« kind ») — provided : livré ; linked : le vôtre, lié au modèle livré que nomme « follows » ; personal : le vôtre, personnel —, absente d’un modèle de fichier ; « headline » : l’essentiel — « state », toDo : des points sont à faire ou à ajuster ; allInPlace : aucun, et tout est en place ; nothingKnown : aucun d’après ce que l’application connaît —, les blocs qui ont des points, leur nombre et leur partie (« blocks » : « part »), le nombre des points à faire (« toDo ») et celui des points à ajuster (« toAdjust »), à part, et ce qui manque pour en dire plus (« missing ») ; « blocks » : les blocs qui ont quelque chose à dire, chacun avec « block », son identifiant, « name », « part », la partie où il se range — observed : « Ce qui se constate », sans point ; toDo : « À faire » ; toAdjust : « À ajuster » —, « options », ses options, défauts compris, « status » — read : il conclut, ses valeurs sont dans « values » ; inconclusive : il ne peut pas conclure ; notApplicable : le périmètre du modèle ne s’y applique pas —, « missing », ce qui lui manque, avec son motif (« reason ») et sa phrase (« message »), « actions », son nombre de points, et, s’il a conclu, « figure », le chiffre de sa liste (D110) — « count », ce qu’il compte ; « totals », leurs totaux, un par sens quand les lignes sont de sens opposés, chacun nommé par « of » : income et expense, entrées et sorties ; setAside et takenBack, mis de côté et repris ; averagePerPeriod et refundedPerPeriod, dépenses et remboursements par période en moyenne ; « withoutAmount », les lignes sans montant ; « watch », celles qui sont seulement à surveiller ; « lines », toutes ses lignes, et « long », si l’écran la replie ; dans incomeSplit, le chiffre est « incomes », dans durationTotals « total », et dans standingTransfers « counts » le complète ; « leftAside » : ce que le modèle nomme et que cette version ne connaît pas, le modèle livré qu’il suit s’il manque, et les éléments de son périmètre qui ne sont plus dans le projet ; « actions » : le total des points, à faire et à ajuster, un bloc répété compté une fois ; « silent » : les blocs du modèle qui n’ont rien à dire à cette date, dans son ordre, chacun avec « block », son identifiant (catalogue-rapport dit à quelle condition il paraît). Les montants sont en centimes. Dans upcomingDueDates, chaque échéance porte « dueDate », sa date, « amount », son montant, « held », ce que sa tirelire retient pour elle à la date de lecture, et « shortfall », ce qui manquera à sa date (0 quand le solde prévu y suffit). Dans transfersToConfirm, « groups » réunit les virements par couple de comptes et par sens : « from » et « to », chacun un compte ou, dans « toChoose », les comptes proposés quand aucun n’est retenu ; « count », leur nombre ; « total », la somme de leurs montants sans signe ; « pairs » et « accounts », ceux qu’il réunit, par leurs opérations ; « operationIds », toutes ses opérations. Dans standingTransfers, « requested », « breakdown » et « recordedAmount » sont par mois ; « occurrence », pour un ordre qui n’est pas mensuel, dit le montant d’un virement et ce que le budget y demande, et « signaledParts » et « proposed » sont alors par virement. Ce que chaque bloc lit, quand il se montre et ses options : catalogue-rapport. Cette lecture n’écrit rien.',
    arguments: [
      ...SOURCE,
      DATE,
      { forme: '--patron <id>', dit: 'un modèle du projet, le vôtre ou livré, par son identifiant (patrons-rapport les donne) ; sans lui, le modèle général' },
      { forme: '--patron-fichier <patron.json>', dit: 'à la place, un modèle écrit dans un fichier JSON : « id », « name », « description », « blocks » — une liste de { "block": <id>, "options": { "periods": <nombre ou "all">, "countSpent": <true ou false> } } —, et, s’il en a un, « scope », des listes d’identifiants du projet : « categories », « tirelires », « accounts », « flows »', copilote: { forme: '--patron-fichier <json>', dit: 'à la place, le contenu d’un modèle, un document JSON, pas un chemin : « id », « name », « description », « blocks » — une liste de { "block": <id>, "options": { "periods": <nombre ou "all">, "countSpent": <true ou false> } } —, et, s’il en a un, « scope », des listes d’identifiants du projet : « categories », « tirelires », « accounts », « flows »' } },
      { forme: '--categories <id,id>', dit: 'le périmètre, sans écrire un modèle : ces catégories, avec leurs sous-catégories ; avec --tirelires, --comptes et --flux, il remplace celui du modèle. Les modèles dédiés (« requiresScope » dans catalogue-rapport) en demandent un' },
      { forme: '--tirelires <id,id>', dit: 'les tirelires du périmètre' },
      { forme: '--comptes <id,id>', dit: 'les comptes du périmètre' },
      { forme: '--flux <id,id>', dit: 'les flux du périmètre, avec les versions qui leur succèdent' },
    ],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readReport, findReportPattern, silentBlocks],
    lancer: async (args, io) => {
      const perimetre = OPTIONS_PERIMETRE.map(([option]) => option);
      const donne = lireArguments(args, ['--date', '--patron', '--patron-fichier', ...perimetre], undefined, [], io);
      const deFichier = await patronDeFichier(donne, io);
      return lecture(['--patron', '--patron-fichier', ...perimetre], ({ ledger }, _lu, today) => {
        try {
          const patron = avecPerimetre(deFichier ?? patronDuProjet(ledger, donne), donne);
          const rapport = readReport(ledger, patron, today);
          const muets = silentBlocks(ledger, patron, today);
          return { ...rapport, silent: rapport.pattern.blocks.filter((_, i) => muets[i]).map(({ block }) => ({ block })) };
        } catch (err) {
          if (err instanceof RangeError) throw new MalAppelee(err.message);
          throw err;
        }
      })(args, io);
    },
  },
  {
    nom: 'catalogue-rapport',
    portee: { dit: 'Les blocs, les options et les modèles livrés dont un rapport se compose' },
    rend:
      'ce dont un modèle de rapport se compose (#628, D101), sans lire de fichier. « blocks » : les blocs du catalogue, chacun avec « id », « name », « part », la partie où il se range (« parts » les nomme, dans l’ordre : observed, « Ce qui se constate » ; toDo, « À faire » ; toAdjust, « À ajuster » ; les blocs viennent partie par partie), « reads », ce qu’il lit, « shownWhen », la condition où il se montre, « inconclusiveWhen », quand il ne peut pas conclure et ce qu’il en dit, « options », ses options avec leur valeur par défaut, « mayStayUnset », celles qui peuvent rester sans valeur, et « acceptsScope », si un périmètre s’y applique ; « patterns » : les modèles livrés, chacun avec sa phrase (« description »), ses blocs, dans l’ordre du modèle, et « requiresScope », s’il demande un périmètre.',
    arguments: [],
    sorties: { 0: 'le catalogue est rendu', 2: 'la commande est mal appelée' },
    fait: [reportCatalogue],
    lancer: async (args, io) => {
      if (args.length) throw new MalAppelee('Cette commande ne prend pas d’argument.');
      io.sortie(JSON.stringify(reportCatalogue(), null, 2));
      return 0;
    },
  },
  // ── Les patrons de l'utilisateur (#630) ────────────────────────────────────────────────────
  {
    nom: 'patrons-rapport',
    portee: { dit: 'Les modèles de rapport de l’utilisateur et ceux que l’application livre' },
    rend:
      'les modèles de rapport du projet (#630, D101), dans « patterns » : les vôtres, par ordre alphabétique, puis ceux que l’application livre. Chacun avec « id », « name », sa sorte (« kind ») — linked : lié, il suit un modèle livré et ses mises à jour ; personal : personnel, aucune mise à jour ne le change ; provided : livré avec l’application, il ne se modifie pas —, « follows », le modèle livré que suit un modèle lié, et « missing », vrai si cette version ne le fournit pas, « description », sa phrase, « scope », son périmètre, des listes d’identifiants, et « scopeNames », les noms de ces éléments, dans le même ordre, « requiresScope », s’il demande un périmètre, « followsName », le nom du modèle livré qu’il suit, « scopeStart », le début de son périmètre par nom, « asksScope », s’il est livré et demandera ce qu’il doit lire, et « composition », sa phrase et ses blocs, options par défaut comprises, à la forme que creer-patron-rapport et modifier-patron-rapport lisent. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, reportPatterns, reportComposition, patternRequiresScope, patternSummary],
    lancer: lecture([], ({ ledger }) => ({ patterns: reportPatterns(ledger).map((p) => patronRendu(ledger, p)) })),
  },
  {
    nom: 'perimetre-rapport',
    portee: { dit: 'Ce qui peut entrer dans le périmètre d’un modèle de rapport' },
    rend:
      'ce que montre le panneau où l’on choisit le périmètre d’un modèle (#631), pour le périmètre donné : « empty », vrai s’il n’y a rien à retenir : ni catégorie, ni tirelire, ni flux, ni opération, et pas d’autre compte que le principal né avec la base ; « choices », ce qu’un périmètre peut porter — « kind », le genre (categories, tirelires, accounts, flows), « id », « name », « level » pour une catégorie, « closed », « retained », et « coveredBy », la catégorie retenue qui l’emporte ; un flux et ses versions (D51) n’y font qu’une ligne, sous le nom de la version en vigueur, avec toutes leurs identifiants dans « ids » — ; « retained », ce qui est retenu, « removed » pour ce qui n’est plus dans le projet et « subcategories », le nombre qu’une catégorie emporte ; « proposals », ce que les données relient au périmètre et qu’il ne couvre pas, avec « why » et « brings », ce qu’il ferait entrer d’autre. Rien n’y est ajouté de lui-même, et cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, ...PERIMETRE_ECRIT, { forme: '--recherche <texte>', dit: 'ne rend, dans « choices », que ce dont le nom contient ce texte, sans tenir compte de la casse ni des accents' }],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readScopePanel, nameMatches],
    lancer: lecture([...GENRES_PERIMETRE, '--recherche'], ({ ledger }, lu, today) => {
      const panel = readScopePanel(ledger, perimetreDonne(lu) ?? {}, today);
      const texte = lu.options.get('--recherche');
      return { ...panel, choices: texte === undefined ? panel.choices : panel.choices.filter((c) => nameMatches(c.name, texte)) };
    }),
  },
  {
    nom: 'creer-patron-rapport',
    portee: { dit: 'Crée un modèle de rapport' },
    rend: 'la création d’un modèle de rapport à vous (#630) : lié à un modèle livré, dont il suivra les mises à jour, ou personnel, à partir d’un modèle livré ou d’une composition. « pattern » : le modèle, comme patrons-rapport le rend.',
    arguments: [
      FICHIER_ECRIT,
      { forme: '--suit <id>', dit: 'un modèle lié à ce modèle livré' },
      { forme: '--depuis <id>', dit: 'ou un modèle personnel, qui part de ce modèle livré' },
      { ...COMPOSITION, dit: `${COMPOSITION.dit} ; seule, un modèle personnel ; avec --depuis, le modèle part du modèle livré avec cette composition : lié si c’est la sienne, personnel sinon` },
      { forme: '--nom <nom>', dit: 'son nom ; sans lui, celui du modèle livré' },
      ...PERIMETRE_ECRIT,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, createReportTemplate, createFromProvided],
    ecrit: { essai: async () => ['--suit', 'general', '--nom', 'Essai'] },
    lancer: gestePatron(['--suit', '--depuis', '--composition', '--nom', ...GENRES_PERIMETRE], async ({ store, lu, io, nouvelId }) => {
      const [suit, depuis, chemin] = ['--suit', '--depuis', '--composition'].map((o) => lu.options.get(o));
      const donnes = { name: lu.options.get('--nom'), scope: perimetreDonne(lu) };
      if (depuis !== undefined && chemin !== undefined && suit === undefined)
        return createFromProvided(store.load(), depuis, { ...donnes, composition: (await jsonLu(chemin, io)) as ReportComposition }, nouvelId);
      if ([suit, depuis, chemin].filter((x) => x !== undefined).length !== 1) throw new MalAppelee('Donnez ce dont naît le modèle : --suit, --depuis ou --composition, un seul des trois, ou --depuis avec --composition.');
      const source = suit !== undefined ? { follows: suit } : depuis !== undefined ? { from: depuis } : { composition: await jsonLu(chemin!, io) };
      return createReportTemplate(store.load(), source, donnes, nouvelId);
    }),
  },
  {
    nom: 'modifier-patron-rapport',
    portee: { dit: 'Change le nom, le périmètre ou la composition d’un modèle de rapport' },
    rend: 'la modification d’un de vos modèles de rapport (#630) : ce qui n’est pas donné reste. Le nom et le périmètre d’un modèle lié le laissent lié ; une autre composition le rend personnel, et la même ne change rien. « pattern » : le modèle, comme patrons-rapport le rend ; « unlinked » : le modèle livré qu’il ne suivra plus (« follows »), et la phrase qui le dit (« message »).',
    arguments: [
      FICHIER_ECRIT,
      PATRON_ECRIT,
      { forme: '--nom <nom>', dit: 'son nouveau nom' },
      COMPOSITION,
      ...PERIMETRE_ECRIT,
      { forme: '--sans-perimetre', dit: 'il lira tout le projet' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, editReportTemplate],
    ecrit: { essai: async (dossier) => [...(await patronEssai(dossier)), '--nom', 'Renommé'] },
    lancer: gestePatron(
      ['--patron', '--composition', '--nom', ...GENRES_PERIMETRE],
      async ({ store, lu, io }) => {
        const id = requis(lu, '--patron', 'le modèle à modifier');
        const chemin = lu.options.get('--composition');
        const donne = { name: lu.options.get('--nom'), scope: perimetreDonne(lu), composition: chemin === undefined ? undefined : await jsonLu(chemin, io) };
        if (Object.values(donne).every((v) => v === undefined)) throw new MalAppelee('Donnez ce qui change : --nom, --composition, un périmètre ou --sans-perimetre.');
        return editReportTemplate(store.load(), id, donne);
      },
      ['--sans-perimetre'],
    ),
  },
  {
    nom: 'personnaliser-patron-rapport',
    portee: { dit: 'Détache un modèle de rapport du modèle livré qu’il suit' },
    rend: 'un modèle lié rendu personnel, sans autre changement (#630) : les mêmes blocs, les mêmes options, le même identifiant ; aucune mise à jour ne le changera plus, et il n’y a pas de geste inverse. « pattern » : le modèle ; « unlinked » : le modèle livré qu’il ne suivra plus (« follows »), et la phrase qui le dit (« message »).',
    arguments: [FICHIER_ECRIT, PATRON_ECRIT, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, makeReportTemplatePersonal],
    ecrit: { essai: patronEssai },
    lancer: gestePatron(['--patron'], ({ store, lu }) => makeReportTemplatePersonal(store.load(), requis(lu, '--patron', 'le modèle à rendre personnel'))),
  },
  {
    nom: 'dupliquer-patron-rapport',
    portee: { dit: 'Copie un modèle de rapport' },
    rend: 'un second modèle, de même sorte et de même contenu qu’un des vôtres, sous un autre identifiant et le nom « … (copie) » (#630). « pattern » : le nouveau modèle.',
    arguments: [FICHIER_ECRIT, PATRON_ECRIT, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, duplicateReportTemplate],
    ecrit: { essai: patronEssai },
    lancer: gestePatron(['--patron'], ({ store, lu, nouvelId }) => duplicateReportTemplate(store.load(), requis(lu, '--patron', 'le modèle à dupliquer'), nouvelId)),
  },
  {
    nom: 'supprimer-patron-rapport',
    portee: { dit: 'Supprime un modèle de rapport' },
    rend: 'la suppression d’un de vos modèles de rapport (#630). « deleted » : son identifiant et son nom.',
    arguments: [FICHIER_ECRIT, PATRON_ECRIT, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, removeReportTemplate],
    ecrit: { essai: patronEssai },
    lancer: ecriture(['--patron'], ({ store, lu }) => {
      const r = removeReportTemplate(store.load(), requis(lu, '--patron', 'le modèle à supprimer'));
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      store.remove('reportTemplates', r.template.id);
      return { deleted: { id: r.template.id, name: r.template.name } };
    }),
  },
  {
    nom: 'series-reperees',
    portee: { dit: 'Les dépenses et revenus réguliers repérés dans les opérations, à garder comme flux prévus' },
    rend:
      'les séries que le Bilan propose dans « À ajuster » (#458, #473), dans son ordre, dans « series » : pour chacune, « key », ce qui l’identifie tant que ses opérations ne changent pas, « flow », le flux qu’elle propose, celui que le panneau du Bilan montre pour la garder, « operationIds », ses opérations, et « deviations », ses écarts isolés (#953), vide sans écart, chacun avec son opération (« operationId »), sa date et son montant, et, selon le cas, « expectedDate », la date attendue, quand elle tombe hors de la tolérance de la série, et « usualAmount », le montant habituel, quand elle en porte un autre ; « stopped » : à part, les séries arrêtées que le Bilan propose (#532), dans son ordre, chacune avec les mêmes champs, son flux portant pour date de fin (« activeTo ») sa fin présumée, la plus tardive de la date de sa dernière opération et de celle de l’occurrence qu’elle réalise ; « history », la profondeur de l’historique importé : « first », sa première date, « last », sa dernière, et « tooShortFor », les rythmes pour lesquels il est trop court (weekly, monthly, quarterly, yearly). Garder une série, c’est faire-flux sur ses opérations ; l’écarter ne s’enregistre pas. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readDetectedSeries, seriesKey],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const r = readDetectedSeries(ledger, today);
      const rendue = (s: (typeof r.series)[number]) => ({ key: seriesKey(s), flow: s.flow, operationIds: s.operations.map((o) => o.id), deviations: s.deviations.map(({ operation: o, ...d }) => ({ operationId: o.id, date: o.date, amount: o.amount, ...d })) });
      return {
        series: r.series.map(rendue),
        stopped: r.stopped.map(rendue),
        history: { first: r.first ?? null, last: r.last ?? null, tooShortFor: r.tooShortFor },
      };
    }),
  },
  {
    nom: 'tirelires-proposees',
    portee: { dit: 'Les tirelires et les besoins proposés d’après les dépenses observées' },
    rend:
      'les tirelires et les besoins que le Bilan propose dans « À ajuster », d’après les dépenses observées (#459, #473), dans son ordre, dans « proposals » : pour chacun, « key », ce qui le désigne ; « kind », un budget (recurring) ou une échéance (dueDate) ; « tirelire », nouvelle (« new » vrai) ou existante ; « amount », le montant proposé, et « cruise », ce que la tirelire recevrait par période ; « operations », les opérations qui le fondent, chacune avec ce qui en compte (« amount ») et son montant entier (« operationAmount »). Pour un budget : « categories », « average », la moyenne qui le fonde, « periodsRead », le nombre de périodes lues, « firstPeriod » et « lastPeriod », et, s’il touche des flux prévus (#684), « start » — « from », le premier jour de la période en cours, à partir duquel ils se paieront dans la tirelire, « flows », ces flux, « pastKept », vrai si l’un d’eux compte dans une période close, où il reste ce qu’il était, « text », la phrase de l’écran. Pour une échéance : le flux qui en deviendrait l’échéance (« flowId »), son compte, son rythme, « nextDueDate », la prochaine, « start », quand il le deviendrait — « from », le premier jour de la période en cours, et « pastKept », vrai s’il reste avant ce qu’il était, un nouveau flux s’ouvrant ce jour-là, « text », la phrase de l’écran (#682) —, et « existingNeed », le besoin de ce flux que sa tirelire porte déjà, au même rythme et à la même date à quinze jours près, s’il y en a un (aucun ne s’ajoute alors ; sinon, un besoin nouveau s’ajoute, même dans une tirelire qui porte d’autres échéances). Ce qui manque : « tooRecent », les catégories qui ont trop peu de périodes pour une moyenne ; « toClassify », les dépenses à classer des six dernières périodes terminées et complètes, leur nombre, leur total et leurs opérations, qui ne comptent dans aucun budget proposé ; « nothingClassified », vrai si aucune dépense n’est classée hors ce qu’un flux porte ; « seriesToKeep », le nombre de séries trimestrielles ou annuelles à garder d’abord (series-reperees) pour que leur provision se propose ; « history » : la première opération connue et le nombre de périodes terminées et complètes lues, 12 au plus. Écarter une proposition ne s’enregistre pas. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readTirelireProposals, dueDateStartText, budgetStartText],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const r = readTirelireProposals(ledger, today);
      return { ...r, proposals: r.proposals.map((p) => ({ ...propositionRendue(p), ...(p.kind === 'dueDate' ? { start: { ...p.start, text: dueDateStartText(p.flowName, p.start) } } : p.start ? { start: { ...p.start, text: budgetStartText(p.start) } } : {}) })), seriesToKeep: r.seriesToKeep.length, history: { first: r.history.first ?? null, completePeriods: r.history.completePeriods } };
    }),
  },
  {
    nom: 'garder-tirelire-proposee',
    portee: { dit: 'Garde une tirelire proposée d’après les dépenses observées' },
    rend:
      'les gestes « Garder » et « Modifier » d’une tirelire proposée au Bilan (#459), désignée par sa clé (tirelires-proposees, « key ») : telle qu’elle se lit, ou avec un autre montant et une autre tirelire, existante ou nouvelle. S’écrivent ensemble : la tirelire si elle est nouvelle, ouverte à zéro au premier jour de la période en cours ; le besoin, en vigueur à partir de ce jour ; pour un budget, la tirelire par défaut de ses catégories (D32) ; pour une échéance, le flux, qui en devient l’échéance à partir de la période en cours et que la tirelire paie (D53) ; si cela changeait le budget des périodes closes, il se clôt la veille, tel qu’il était, et un nouveau flux lui succède (#682) ; de même, les flux prévus des catégories d’un budget ne se paient dans la tirelire qu’à partir de la période en cours, chacun se coupant la veille si son passé en changeait (#684). Aucune opération n’est réécrite. « kept » : la proposition gardée ; « tirelireId » et « needId », la tirelire et le besoin, « newTirelire » et « newNeed », s’ils sont nouveaux, « amount », le montant du besoin ; « flowId », le flux devenu l’échéance, « dueDateFrom », le jour où il l’est devenu, et « closedFlowId », le flux clos, s’il y en a un ; pour un budget qui touche des flux prévus, « touched » : le jour où ils se paient dans la tirelire (« from »), « destination », et « flows », chacun avec « count » et « total », le nombre et le montant prévu des occurrences de périodes closes que la coupure garde telles qu’elles étaient, et, s’il se coupe, « closedFlowId » et « openedFlowId » ; « text », la phrase de l’écran. Une proposition inconnue ou qui ne se propose plus, un montant nul, négatif ou illisible, une tirelire inconnue ou un nom vide, un autre montant pour une échéance dont la tirelire porte déjà le besoin de ce flux : refusés en le disant.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--cle <clé>', dit: 'la proposition, par sa clé' },
      { forme: '--montant <centimes>', dit: 'un autre montant, en positif ; sans lui, celui de la proposition' },
      { forme: '--tirelire <id|nom>', dit: 'une autre tirelire, existante ; sans elle, celle de la proposition' },
      { forme: '--nouvelle-tirelire <nom>', dit: 'ou une tirelire nouvelle, de ce nom' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, keepTirelireProposal, dueDateStart, budgetStart, budgetStartText, writeEcriture],
    ecrit: { essai: tirelireProposeeEssai },
    lancer: geste(['--cle', '--montant', '--tirelire', '--nouvelle-tirelire'], ({ store, ledger, lu, today, nouvelId }) => {
      const cle = requis(lu, '--cle', 'la proposition à garder, par sa clé');
      const nom = lu.options.get('--nouvelle-tirelire');
      if (nom !== undefined && lu.options.has('--tirelire')) throw new MalAppelee('Donnez une tirelire existante (--tirelire) ou nouvelle (--nouvelle-tirelire), pas les deux.');
      const tirelire = nom !== undefined ? { name: nom } : lu.options.has('--tirelire') ? { existingId: uneTirelire(ledger, lu).id } : undefined;
      const r = keepTirelireProposal(ledger, today, cle, { amount: montantLu(lu, '--montant'), tirelire }, nouvelId);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      writeEcriture(store, r.ecriture);
      // Le début rendu est celui de la tirelire choisie (« dueDateFrom »), et non celui de la proposition telle quelle.
      const { operations: _operations, start: _start, ...kept } = propositionRendue(r.proposal) as ReturnType<typeof propositionRendue> & { start?: unknown };
      return { kept, tirelireId: r.tirelire.id, tirelireName: r.tirelire.name, needId: r.need.id, newTirelire: r.newTirelire, newNeed: r.newNeed, amount: r.need.amount, ...(r.dueDateFlow ? { flowId: r.dueDateFlow.flowId, dueDateFrom: r.dueDateFlow.from, ...(r.dueDateFlow.closedId ? { closedFlowId: r.dueDateFlow.closedId } : {}) } : {}), ...(r.budgetStart ? { touched: { ...r.budgetStart, text: budgetStartText(r.budgetStart) } } : {}) };
    }),
  },
  {
    nom: 'arbitrage',
    portee: { dit: 'Si les revenus permettent le budget et les tirelires proposées, période par période' },
    rend:
      'ce que le Bilan montre dans « Ce que vos revenus permettent », en tête des tirelires proposées (#460) : le budget enregistré, plus chaque proposition gardée telle qu’elle se lit, face aux revenus déclarés, sur la période en cours et les trois suivantes, chacune comme le Plan la lirait. « arbitration » : null sans proposition comptée — aucune, toutes laissées de côté, ou aucune opération importée —, comme à l’écran ; sinon, « verdict » — « kind » : noIncome, aucun revenu prévu dans aucune période lue ; holds, chaque période tient, aucun besoin n’y étant réduit ni non couvert ; short, non —, « shortPeriods », le nombre de périodes qui ne tiennent pas, et « worst », le plus grand total non couvert sur une période ; « periods », chaque période avec ses totaux (« incomes », les revenus prévus, « fixedCharges », les charges fixes, « requested », le demandé, « funded », le couvert par les revenus, « margin », la marge), « uncovered », ses lignes que les revenus ne couvrent pas entièrement, avec ce qui n’en est pas couvert (« uncovered ») et, pour un besoin qu’une proposition ajoute, la clé de celle-ci (« proposalKey », à la place de « needId »), et « totalUncovered », leur somme ; « proposals », les propositions dont le besoin n’est pas entièrement couvert, chacune par sa clé (tirelires-proposees, « key »), avec le nombre de périodes où il ne l’est pas (« periods ») et le plus grand montant non couvert sur l’une d’elles (« worst ») ; « creditSeries », le nombre de séries de crédit à garder d’abord (series-reperees) pour qu’elles comptent dans les revenus. « setAside » : les propositions laissées de côté. Garder toutes les propositions comptées donne au Plan ces mêmes montants, sauf quand en garder une en change ou en retire une autre. Rien ne se réduit ni ne s’écarte de soi-même : baisser un montant, laisser une proposition de côté, changer une priorité ou garder l’écart, c’est à l’utilisateur de le décider. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, { forme: '--sans <clé,clé>', dit: 'les propositions à laisser de côté, par leurs clés séparées par des virgules, comme si l’écran les avait écartées ; sans elle, toutes comptent' }],
    sorties: { ...SORTIES_LECTURE, 1: `${SORTIES_LECTURE[1]} ; ou une proposition à laisser de côté est inconnue` },
    fait: [...OUVERTURE, hasImportedOperations, readDetectedSeries, readTirelireProposals, withProposalsKept, readPeriodBudget, budgetLineReading, readArbitration],
    lancer: lecture(['--sans'], ({ ledger }, lu, today) => {
      const series = readDetectedSeries(ledger, today);
      const proposals = hasImportedOperations(ledger) ? readTirelireProposals(ledger, today, series).proposals : [];
      const setAside = lu.options.has('--sans') ? [...new Set(lu.options.get('--sans')!.split(',').map((c) => c.trim()))] : [];
      const inconnue = setAside.find((cle) => !proposals.some((p) => p.key === cle));
      if (inconnue !== undefined) throw new Arret(1, `Aucune tirelire proposée n’a la clé « ${inconnue} » à cette date.`);
      const a = readArbitration(ledger, today, proposals.filter((p) => !setAside.includes(p.key)), undefined, series);
      return { setAside, arbitration: a ? { ...a, creditSeries: a.creditSeries.length } : null };
    }),
  },
  {
    nom: 'relier-categories',
    portee: { dit: 'Relie des catégories à une tirelire et, si voulu, y rattache les opérations déjà classées' },
    rend:
      'le geste « Valider » du panneau « Relier une catégorie » ou « Les rattacher » d’une tirelire, au Bilan (#623) : chaque catégorie prend cette tirelire par défaut (D32) ; les opérations que les automatismes classent dans ces catégories la prennent aussitôt, comme à leur prochain passage, sans se verrouiller (D23) ; avec --passe oui, les autres dépenses de ces catégories, sans tirelire, à toute date, la prennent aussi, et leur opération se verrouille (D22). Aucune part qui porte déjà une tirelire, aucun virement interne, lissage, renflouement, flux ni automatisme n’est réécrit. « tirelireId », « categories » ; « concerned » : le nombre d’opérations de ces catégories qui ont une dépense sans tirelire ; « count », « total », « first », « last » : les opérations rattachées, leur nombre, leur somme (dépensé en positif), la date de la première et de la dernière ; « parts » : leurs parts, de la plus récente à la plus ancienne, chacune avec son montant (« amount ») et celui de l’opération (« operationAmount ») ; « byAutomations » : parmi elles, le nombre de celles que les automatismes classent, rattachées quel que soit le choix pour le passé ; « left » : le nombre de celles qui restent sans tirelire ; « balanceBefore », « balanceAfter » : le solde de la tirelire à la date de lecture, avant et après. Une tirelire ou une catégorie inconnue ou supprimée, une catégorie de revenu, une catégorie reliée à une autre tirelire : refusées en le disant. Quand il changerait où se paie un flux prévu dans une période close, il demande sa réponse (--vaut) : « suivante », ces flux gardent leur passé et se coupent à la période suivante ; « aussi-le-passe », le changement vaut pour toutes leurs dates ; sans elle, rien ne s’écrit et le refus nomme ces flux. « touched » : les flux prévus que le geste touche (#684), « destination », la tirelire où ils se paieront (absente : directement sur le compte), et « flows », chacun avec le nombre de ses occurrences touchées tombées dans une période close (« count »), leur montant prévu (« total ») et, s’il se coupe, le flux clos (« closedFlowId ») et celui qui s’ouvre (« openedFlowId ») ; « text », la phrase de l’écran.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--tirelire <id|nom>', dit: 'la tirelire' },
      { forme: '--categories <id|nom,id|nom>', dit: 'les catégories de dépense, par leur identifiant ou leur nom, séparées par des virgules ; un nom qui porte une virgule se désigne par son identifiant' },
      { forme: '--passe oui|non', dit: 'rattacher aussi les opérations déjà classées, ou non ; à donner, le choix est à l’utilisateur' },
      ARG_VAUT_LIEN,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, linkCategories, categoryLinkQuestionText, touchedFlowsText, writeEcriture],
    ecrit: { essai: relierEssai },
    lancer: geste(['--tirelire', '--categories', '--passe', '--vaut'], ({ store, ledger, lu, today, nouvelId }) => {
      const past = ouiNon(lu, '--passe');
      if (past === undefined) throw new MalAppelee('Donnez le choix pour les opérations déjà classées : --passe oui ou --passe non.');
      const tirelireId = uneTirelire(ledger, lu).id;
      const categoryIds = requis(lu, '--categories', 'les catégories à relier').split(',').map((x) => x.trim()).filter(Boolean).map((x) => designer(ledger.categories, x, (c) => c.name, 'catégorie', '--categories').id);
      const r = linkCategories(ledger, today, { tirelireId, categoryIds, past, answer: vautLu(lu) }, nouvelId);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      if (r.question) refuserSansReponse(categoryLinkQuestionText(r.question), r.question);
      ecrire(store, r.ecriture, 'Ces catégories sont déjà reliées à cette tirelire, et rien n’est à y rattacher.');
      const { ok: _ok, tirelire: _tirelire, categories, ecriture: _ecriture, touched, ...apercu } = r;
      return { tirelireId, categories: categories.map((c) => ({ categoryId: c.id })), past, ...apercu, touched: touchesRendus(touched) };
    }),
  },
  {
    nom: 'adopter-suggestion',
    portee: { dit: 'Adopte le montant suggéré pour un budget, à partir de la période suivante' },
    rend:
      'le geste « Adopter » d’un montant par période suggéré du Bilan (D50, D51) : le besoin récurrent en vigueur à la date de lecture qui pèse le plus, dans la tirelire de la ligne, se clôt à la fin de la période courante, et un besoin pareil s’ouvre au début de la suivante, au montant qui porte la dotation à la suggestion ; les périodes passées restent telles qu’elles étaient. « needId » : le besoin révisé ; « openedNeedId » : le besoin ouvert ; « amount », « interval » (en mois) et « effectiveFrom » : son montant nouveau, son rythme et la date où il prend effet, comme la question de l’écran ; « suggestion », « target » : le montant par période suggéré et celui du budget. Une ligne sans suggestion — dont celle que l’écran tait tant que des dépenses restent à classer sur ces périodes, avec leur nombre et leur somme —, sans tirelire, dont la suggestion est déjà le montant du budget, ou sans besoin récurrent en vigueur : refusée en le disant. Quand une proposition de recalibrage se lit pour la même tirelire, elle écrit la même dotation, et l’écran n’offre qu’elle (« adoption » dans bilan) : répondez-y par repondre-proposition.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--categorie <id|nom>', dit: 'la ligne d’une catégorie, ses sous-catégories comprises' },
      { forme: '--tirelire <id|nom>', dit: 'ou la ligne « Budget » d’une tirelire' },
      PERIODES_BILAN,
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, lastPeriods, readBudgetComparison, unclassifiedSpending, adoptSuggestion, reviseNeed],
    ecrit: { essai: async (dossier) => ['--date', (await bilanEssai(dossier)).date, '--categorie', 'cat-alim'] },
    lancer: geste(['--categorie', '--tirelire', '--periodes'], ({ store, ledger, lu, today, nouvelId }) => {
      const { ligne, periods } = ligneDuBilan(ledger, lu, today);
      const r = ligne.review;
      if (ligne.suggestion === undefined && r.suggestion !== undefined) {
        // Elle la tait aussi tant que des dépenses de ses catégories ne lui sont pas rattachées (#623).
        const a = ligne.attachment;
        if (a?.reason === 'unattached') throw new Arret(1, `Le Bilan ne propose pas de montant par période pour « ${r.name} » : ${a.count} dépense${a.count > 1 ? 's' : ''} de ses catégories, pour ${formatCents(a.total)}, ne ${a.count > 1 ? 'lui sont pas rattachées' : 'lui est pas rattachée'} sur ces périodes. Rien n’a été écrit.`);
        // L'écran tait la suggestion tant qu'une dépense reste à classer sur ces périodes (#534).
        const classer = unclassifiedSpending(ledger, periods, today);
        throw new Arret(1, `Le Bilan ne propose pas de montant par période pour « ${r.name} » : il reste ${classer.count} dépense${classer.count > 1 ? 's' : ''} à classer sur ces périodes, pour ${formatCents(classer.total)}. Rien n’a été écrit.`);
      }
      const a = adoptSuggestion(ledger, r, today);
      if (!a.ok) throw new Arret(1, `${a.message} Rien n’a été écrit.`);
      store.upsert('needs', a.closed);
      store.upsert('needs', a.opened);
      return { needId: a.need.id, openedNeedId: a.opened.id, amount: a.amount, interval: a.interval, effectiveFrom: a.effectiveFrom, suggestion: r.suggestion, target: r.target ?? null };
    }),
  },
  {
    nom: 'automatismes-proposes',
    portee: { dit: 'Les automatismes proposés d’après les opérations classées à la main' },
    rend:
      'les automatismes que l’écran « Automatismes » propose d’après les opérations classées à la main (#537), dans son ordre, de celui qui classerait le plus d’opérations à celui qui en classerait le moins, dans « proposals » : pour chacun, « key », ce qui l’identifie d’une lecture à l’autre ; « counterpart », la contrepartie lue, à défaut le motif de paiement ; « accountId » ; « sense », le sens (expense, income) ; « categoryId », la catégorie, et « parentCategoryId », sa parente, pour une sous-catégorie ; « selection » et « action », celles de l’automatisme, à passer à la commande automatisme pour le modifier avant de l’enregistrer (avec --regex, et --etat reconcile) ; « founders », les opérations qui le fondent ; « contradictions », celles classées autrement à la main, chacune avec ce qu’elle porte (« categoryIds ») ; « wouldClassify », celles qu’il classerait ; « bankCategory », la catégorie du fichier de celles-ci, si toutes celles qui en portent une portent la même : un indice, qui ne vaut pas classement. L’écarter ne s’enregistre pas. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, automationProposals],
    lancer: lecture([], ({ ledger }) => ({
      proposals: automationProposals(ledger).map(({ key, counterpart, accountId, sense, ...p }) => {
        const parentCategoryId = ledger.categories.find((c) => c.id === p.action.categoryId)?.parentId;
        return { key, counterpart, accountId, sense, categoryId: p.action.categoryId, ...(parentCategoryId ? { parentCategoryId } : {}), ...p };
      }),
    })),
  },
  {
    nom: 'garder-automatisme',
    portee: { dit: 'Garde un automatisme proposé' },
    rend:
      'le geste « Garder » d’un automatisme proposé (#537) : il s’enregistre tel quel, au dernier rang — les automatismes existants l’emportent sur lui —, et s’applique aussitôt, et aux opérations qui viendront. « automation » : l’automatisme ; « classified » : le nombre d’opérations qu’il classe ; « preview » : chaque opération qui change, son état avant et après. Une proposition que des opérations classées à la main contredisent, ou qui ne se propose plus : refusée en le disant.',
    arguments: [FICHIER_ECRIT, { forme: '--proposition <key>', dit: 'l’automatisme proposé, par la « key » que rend automatismes-proposes' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, keepAutomationProposal, writeEcriture],
    ecrit: { essai: async (dossier) => ['--proposition', await propositionEssai(dossier)] },
    lancer: geste(['--proposition'], ({ store, ledger, lu }) => {
      const r = keepAutomationProposal(ledger, requis(lu, '--proposition', 'l’automatisme proposé'));
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.ecriture, 'L’automatisme ne change rien.');
      return {
        automation: r.automation,
        classified: r.proposal.wouldClassify.length,
        preview: r.changes.map((d) => ({ operationId: d.operation.id, label: shownLabel(d.operation), before: d.before.state, after: d.leftAsIs ? d.before.state : d.after.state, ...coeur.relabelOf(d.operation, d.label?.after) })),
      };
    }),
  },
  {
    nom: 'operations-semblables',
    portee: { dit: 'Les opérations non traitées, les semblables réunies' },
    rend:
      'les opérations non traitées, chacune une fois, dans l’ordre de la liste « Non traitées » de l’écran Opérations, dans « entries » (#989). Des opérations semblables — même compte, même sens, même contrepartie et même motif de paiement stable (D95) — dont au moins deux sont non traitées se lisent en une entrée « kind » group, à la place de la première : « key », ce qui désigne le groupe pour classer-semblables ; « accountId » ; « sense » (expense, income) ; « counterpart », la contrepartie, à défaut le motif de paiement ; « operations », ses non traitées, « count » leur nombre et « total » la somme de leurs montants, en centimes ; « automation », l’automatisme que le groupe propose pour les prochaines — « selection », sa sélection, et « says », la même en clair —, null s’il n’en propose pas ; « proposedCategory », la catégorie proposée pour ses non traitées (#992), avec la tirelire qu’elle propose, et d’où elle vient (« from ») : classified, d’après les opérations du groupe classées à la main, « count » celles qui la portent, à défaut bank, d’après la catégorie du fichier quand toutes celles qui en portent une nomment la même ; null si rien ne se propose ; elle ne classe rien : classer-semblables demande toujours sa catégorie. Toute autre opération se lit seule, « kind » single, dans « operation ». Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readSimilarGroups, decidedCategories, partsByOperation, gatheringAutomation, gatheringSelection, selectionEnClair],
    lancer: lecture([], ({ ledger }) => ({ entries: readSimilarGroups(ledger) })),
  },
  {
    nom: 'semblables',
    portee: { dit: 'Les opérations non traitées semblables à une opération' },
    rend:
      'les opérations non traitées semblables à une opération vivante, quel que soit son état, elle exceptée (#989) : « operations », dans l’ordre de la liste « Non traitées », « count » leur nombre, « total » la somme de leurs montants en centimes ; « group », ce qui désigne le groupe pour classer-semblables (« key »), son compte, son sens, sa contrepartie et l’automatisme qu’il propose (« automation », avec sa sélection et sa phrase « says », null s’il n’en propose pas), null si l’opération n’est d’aucun groupe. Sans semblable, la liste est vide. Une opération inconnue ou supprimée : refusée en le disant. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, { forme: '--operation <id>', dit: 'l’opération' }],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readSimilarTo, gatheringAutomation, gatheringSelection, selectionEnClair],
    lancer: lecture(['--operation'], ({ ledger }, lu) => {
      const r = readSimilarTo(ledger, operationVivante(ledger, requis(lu, '--operation', 'l’opération')).id);
      if (!r.ok) throw new Arret(1, r.message);
      const { ok: _ok, ...lue } = r;
      return lue;
    }),
  },
  {
    nom: 'classer-semblables',
    portee: { dit: 'Classe d’un geste les opérations non traitées d’un groupe de semblables' },
    rend:
      'le geste qui classe un groupe d’opérations semblables (#989) : ses non traitées, moins celles que --retirer nomme, reçoivent la catégorie, la tirelire qu’elle propose (D32), et sont verrouillées (D22), comme par l’action groupée (D26). Avec --automatisme avec, l’automatisme que le groupe propose s’enregistre au dernier rang, avec pour action la catégorie et « Classer », et les automatismes se rejouent, le tout en une écriture. Ce geste ne donne qu’une catégorie, et son automatisme ne garde qu’elle : pour donner aussi une tirelire, une ventilation, « Ponctuelle » ou un libellé, comme le fait l’écran, passer par appliquer-choix. « classified » : les opérations qu’il classe, avant et après ; « automation » : l’automatisme (« rule »), sa sélection et sa phrase « says », null sans lui ; « others » : les autres opérations qui changent, les retirées comprises, avant et après. Refusé, sans rien écrire : un groupe qui n’existe pas ou plus, une catégorie inconnue ou supprimée, une opération retirée qui n’est pas une non traitée du groupe, « avec » quand le groupe ne propose pas d’automatisme, « sans » quand il ne reste rien à classer.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      { forme: '--groupe <key>', dit: 'le groupe, par la « key » que rendent operations-semblables et semblables' },
      { forme: '--categorie <id>', dit: 'la catégorie à poser' },
      { forme: '--retirer <id,id>', dit: 'les non traitées du groupe à ne pas classer par ce geste' },
      { forme: '--automatisme avec|sans', dit: 'garder ou non l’automatisme que le groupe propose ; rien ne se choisit d’office' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, classifySimilarGroup, actAndKeep, shownAction, validateGroupClassification, writeEcriture],
    ecrit: { essai: async (dossier) => ['--groupe', await semblablesEssai(dossier), '--categorie', 'cat-courses', '--automatisme', 'avec'] },
    lancer: geste(['--groupe', '--categorie', '--retirer', '--automatisme'], ({ store, ledger, lu }) => {
      const automatisme = parmi(lu, '--automatisme', ['avec', 'sans'] as const);
      if (!automatisme) throw new MalAppelee('Dites si l’automatisme proposé se garde : --automatisme avec ou --automatisme sans.');
      vivants(ledger, lu, { '--categorie': 'categorie' });
      const demande = {
        key: requis(lu, '--groupe', 'le groupe'),
        categoryId: requis(lu, '--categorie', 'la catégorie'),
        excluded: listeIds(lu, '--retirer') ?? [],
        withAutomation: automatisme === 'avec',
      };
      const vu = classifySimilarGroup(ledger, demande);
      const r = vu.ok ? validateGroupClassification(store, demande, vu) : vu;
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      return { classified: r.classified, automation: r.automation, others: r.others };
    }),
  },
  {
    nom: 'choix-operations',
    portee: { dit: 'Ce qui peut se faire sur des opérations désignées, et l’automatisme qui les réunit' },
    rend:
      'pour des opérations désignées une à une, une seule comprise (#1023, D26) : « choices », ce qui peut se faire sur elles toutes — « category », « tirelire », « allocation » (une ventilation), « oneOff » (opération ponctuelle), « unlock » (déverrouiller), « remove » (supprimer), « transfer » (virement interne), « occurrence » (rapprocher d’une opération prévue), « samePair » (« même opération » ou non), « label » (renommer : un libellé de l’utilisateur, à côté de celui de la banque, qu’un automatisme peut donner aussi, #1052 ; écarté s’il y a une saisie, dont le libellé se modifie par saisir). Chacun est offert (« offered ») s’il vaut pour chacune des opérations, sinon écarté avec sa raison : « refusal », un code, « count », combien des opérations désignées l’empêchent, et « message », la phrase. « automatable » : il se garde en automatisme. Offert, il porte ce qu’il faut pour le faire : « resumedBy », pour supprimer, les opérations dont le rapprochement est à défaire d’abord ; « accounts », les comptes du virement ; « flows », les flux dont rapprocher une occurrence, le plus proche en montant d’abord ; « pairs », les paires, chacune proposée ou dite différente (« status »), avec ce qui s’y peut (« gestures » : same, different, notDifferent) et s’il faut dire laquelle garde son classement (« keepOne »). Les cinq premiers, et « label » avec --nommer, se font par appliquer-choix ; les autres par supprimer, designer-virement, reprendre-occurrence ou reprendre-groupe, accepter-paire, refuser-paire ou retirer-paire-distincte, et libeller, pour renommer sans toucher à l’état. Une opération renommée porte, à côté de son libellé, celui de la banque (« bankLabel »). « gathering » : l’automatisme qui retient chacune des opérations désignées et chacune de leurs semblables, « automation » — « selection », sa sélection, et « says », la même en clair —, avec « others », les autres opérations qu’il retiendrait, dans l’ordre de la liste, « count », leur nombre, et « retained », toutes celles qu’il retient parmi les opérations présentes, les désignées comprises, chacune avec son état. Pour des opérations de plusieurs groupes de semblables, le critère est leur texte commun s’il ne retient rien hors d’elles et de leurs semblables, sinon l’un ou l’autre des textes de leurs groupes, cinq au plus (#1073) ; il n’est jamais fait du seul vocabulaire bancaire. « automation » est null quand aucun ne les réunit, et « refusal » et « message » disent pourquoi : noPattern, rien dans un libellé ne le reconnaît ; tooManyTexts, il faudrait plus de cinq textes ; established, il retiendrait une opération qui en rapproche une autre, ou un virement interne. Aucune opération désignée, une opération inconnue ou supprimée : refusé en le disant. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE, OPERATIONS],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readOperationChoices, readGatheringAutomation, gatheringAutomation, gatheringSelection, samePairReplacesProtected, selectionEnClair],
    lancer: lecture(['--operations'], ({ ledger }, lu) => {
      requis(lu, '--operations', 'les opérations désignées');
      const ids = listeIds(lu, '--operations')!;
      const lus = [readOperationChoices(ledger, ids), readGatheringAutomation(ledger, ids)] as const;
      if (!lus[0].ok) throw new Arret(1, lus[0].message);
      if (!lus[1].ok) throw new Arret(1, lus[1].message);
      const { ok: _choix, operationIds, ...choices } = lus[0];
      const { ok: _reunit, operationIds: _ids, ...gathering } = lus[1];
      return { operationIds, choices, gathering };
    }),
  },
  {
    nom: 'appliquer-choix',
    portee: { dit: 'Applique une action à des opérations désignées, et garde s’il le faut l’automatisme qui les réunit' },
    rend:
      'le geste qui applique une action à des opérations désignées une à une (#1023) : ce que l’action groupée leur écrit (D26, action-groupee), une catégorie, une tirelire, ou à leur place une ventilation (--parts), ponctuelle ou non, l’état, et, avec --nommer, leur libellé (#1052), comme libeller le donne, dans la même écriture. Avec --automatisme avec, l’automatisme que choix-operations rend pour elles s’enregistre au dernier rang, avec ce que l’action donne, libellé compris, et rien de ce que les opérations portaient déjà, et « Classer » — ou aucun état s’il ne fait que nommer : les opérations qu’il retient restent alors non traitées —, et les automatismes se rejouent, le tout en une écriture. « targets », les opérations désignées, « count », leur nombre, « action » et « preview », comme action-groupee ; « classified » : celles qui changent, avant et après, avec « relabel » si leur libellé change : celui de la banque (« bankLabel »), et le libellé montré avant et après ; « automation » : l’automatisme (« rule »), sa sélection, sa phrase « says » et ce qu’il pose, en mots (« effect »), null sans lui ; « others » : les autres opérations qui changent, de même. Refusé, sans rien écrire : une opération, une catégorie ou une tirelire inconnue ou supprimée ; une ventilation avec une catégorie ou une tirelire, sans part, ou dont les parts ne tiennent pas dans l’une des opérations ; un choix que choix-operations écarte, avec sa raison ; un libellé vide, ou qui porte un retour à la ligne ou une tabulation ; une action qui ne changerait rien ; « avec » quand aucun automatisme ne réunit les opérations, quand l’action ne classe ni ne nomme, ou avec l’état unlock.',
    arguments: [
      FICHIER_ECRIT,
      DATE_ECRITURE,
      OPERATIONS,
      ...ACTIONS,
      { forme: '--parts <json>', dit: 'une ventilation, à la place de --categorie et --tirelire, en tableau JSON : chaque part { "kind": "fixed", "amount": centimes signés comme l’opération } ou { "kind": "percent", "pct": n } ou { "kind": "variable" }, avec, s’il y a lieu, « categoryId » et « tirelireId »' },
      { forme: '--automatisme avec|sans', dit: 'garder ou non l’automatisme qui réunit ces opérations ; rien ne se choisit d’office' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, applyToOperations, actAndKeep, automationEffect, coeur.readUserLabel, shownAction, validateOperationsAction, bulkPreview, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operations', (await fichierEssai(dossier)).importee, '--ponctuelle', 'oui', '--automatisme', 'sans'] },
    lancer: geste(['--operations', ...OPTIONS_ACTIONS, '--parts', '--automatisme'], ({ store, ledger, lu }) => {
      const automatisme = parmi(lu, '--automatisme', ['avec', 'sans'] as const);
      if (!automatisme) throw new MalAppelee('Dites si l’automatisme qui réunit ces opérations se garde : --automatisme avec ou --automatisme sans.');
      requis(lu, '--operations', 'les opérations désignées');
      const allocation = lu.options.has('--parts') ? partsVentilation(ledger, lu, []) : undefined;
      if (allocation?.some((p) => p.id || p.replenishment || p.date)) throw new MalAppelee('--parts : une part ne porte ici que « kind », son montant ou son pourcentage, « categoryId » et « tirelireId ».');
      const demande = {
        operationIds: listeIds(lu, '--operations')!,
        action: { ...actionDemandee(ledger, lu), ...(allocation ? { allocation } : {}) },
        withAutomation: automatisme === 'avec',
      };
      const vu = applyToOperations(ledger, demande);
      const r = vu.ok ? validateOperationsAction(store, demande, vu) : vu;
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      return { targets: r.targets, count: r.targets.length, action: r.action, preview: r.preview, classified: r.classified, automation: r.automation, others: r.others };
    }),
  },
  {
    nom: 'libeller',
    portee: { dit: 'Donne à des opérations importées le libellé que l’utilisateur veut, ou le leur retire' },
    rend:
      'le geste qui renomme des opérations importées désignées une à une, une seule comprise (#1026) : avec --libelle, le même libellé pour toutes ; avec --retirer, elles reprennent celui de la banque. Le libellé de la banque ne change jamais, et c’est lui, et lui seul, que lisent la recherche, les automatismes, les flux, l’import et les opérations semblables : renommer ne change rien d’autre que le nom montré, ni l’état de l’opération (D22), et les automatismes ne se rejouent pas. Un automatisme peut donner un libellé (#1052) : celui que l’utilisateur donne ici, autre que le sien, il ne le remplace jamais ; celui qui se retire, il le redonne au prochain passage, et « message » le dit. Les espaces autour du texte sont retirés ; donner à une opération son libellé de la banque revient à retirer le sien. « label », le libellé donné, null s’il se retire ; « operations », chaque opération désignée, dans l’ordre de la liste de l’écran Opérations : sa date, son montant, son libellé de la banque (« bankLabel »), son libellé montré avant et après (« before », « after ») et si elle change (« changes ») ; « count », le nombre de celles qui changent ; « message », ce qui se dit de celles qui restent telles quelles et, avec --retirer, de l’automatisme qui redonnera son libellé, vide s’il n’y a rien à dire. Refusé, sans rien écrire : une opération inconnue ou supprimée ; une saisie, dont le libellé se modifie par saisir ; un texte vide, ou qui porte un retour à la ligne ou une tabulation ; une demande qui ne changerait aucune des opérations.',
    arguments: [
      FICHIER_ECRIT,
      OPERATIONS,
      { forme: '--libelle <texte>', dit: 'le libellé à leur donner' },
      { forme: '--retirer', dit: 'leur retirer leur libellé de l’utilisateur, au lieu de leur en donner un' },
      VALIDER,
    ],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, labelOperations, coeur.labelGivers, coeur.readUserLabel, writeEcriture],
    ecrit: { essai: async (dossier) => ['--operations', (await fichierEssai(dossier)).importee, '--libelle', 'Loyer de janvier'] },
    lancer: geste(
      ['--operations', '--libelle'],
      ({ store, ledger, lu }) => {
        requis(lu, '--operations', 'les opérations désignées');
        const label = lu.options.get('--libelle');
        if ((label !== undefined) === lu.options.has('--retirer')) throw new MalAppelee('Donnez un libellé, --libelle <texte>, ou --retirer : l’un des deux, et un seul.');
        const r = labelOperations(ledger, { operationIds: listeIds(lu, '--operations')!, label: label ?? null });
        if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
        ecrire(store, r.ecriture, 'Aucun libellé ne change.');
        const { ok: _ok, ecriture: _ecriture, ...rendu } = r;
        return rendu;
      },
      ['--retirer'],
    ),
  },
  {
    nom: 'supprimer-automatisme',
    portee: { dit: 'Retire un automatisme, et rend aux opérations qu’il classait ce qu’elles porteraient sans lui' },
    rend:
      'le geste « × » d’un automatisme, à l’écran des automatismes de l’onglet Opérations (D23, #472) : l’automatisme se retire et ceux qui restent se rejouent, d’un seul tenant (#802). Une opération non verrouillée qu’il classait, et que plus aucun ne classe, reprend ce que sa source lui donne aujourd’hui : sa copie d’une autre source, sinon le flux ou la saisie qu’elle rapproche, sinon rien (D33). S’il donnait un libellé (#1052), une opération non verrouillée qui le porte prend celui du suivant qui la nomme, sinon reprend celui de la banque ; un autre libellé reste. « automation » : l’automatisme retiré, avec son nom (« label ») et ce qu’il pose (« action ») ; « count » : le nombre d’opérations qui changent ; « preview » : l’aperçu de l’écran, chacune avec sa date, son libellé, son montant, et son classement avant et après — « state », « oneOff » (dépense ponctuelle), et ses « parts », à tous leurs niveaux —, et, si son libellé change, « relabel » : celui de la banque (« bankLabel »), et le libellé montré avant et après. Un automatisme inconnu : refusé en le disant.',
    arguments: [FICHIER_ECRIT, { forme: '--automatisme <id>', dit: 'l’automatisme, par son identifiant' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, removeAutomation, automationLabel, writeEcriture],
    ecrit: { essai: async (dossier) => ['--automatisme', (await bilanEssai(dossier)).automatisme] },
    lancer: geste(['--automatisme'], ({ store, ledger, lu }) => {
      const id = requis(lu, '--automatisme', 'l’automatisme');
      const r = removeAutomation(ledger, id);
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      ecrire(store, r.ecriture, 'L’automatisme est déjà retiré.');
      const a = r.automation;
      return { automation: { automationId: a.id, label: automationLabel(a), selection: a.selection, action: a.action }, count: r.changes.length, preview: r.changes };
    }),
  },
  {
    nom: 'automatismes',
    portee: { dit: 'Les automatismes en clair, par rang, avec les opérations qu’ils classent' },
    rend:
      'ce que l’écran « Automatismes » montre des automatismes enregistrés (#1012), du rang 1 au dernier, dans « automations » : pour chacun, « automationId » ; « rank », sa place, 1 en tête : quand deux automatismes posent la même chose sur une opération, celui du plus petit rang l’emporte ; « name », s’il en a un ; « selection » et « action », telles qu’elles sont enregistrées ; « validFrom » et « validTo », ses dates de validité, s’il en a ; « says », les phrases de l’écran — « title » (son nom, à défaut ce qu’il retient), « selection », « validity » s’il a des dates, « effect » (ce qu’il pose, libellé compris) — ; « classified », le nombre des opérations qu’il classe aujourd’hui, ou auxquelles il donne le libellé qu’elles portent (#1052) ; « lockedRetained », celui des opérations verrouillées qu’il retient, auxquelles il ne touche pas (D22) ; « overridden », celui des opérations non verrouillées qu’il retient sans les classer, d’autres de plus petit rang posant tout ce qu’il pose. Avec --automatisme, lui seul, et « operations », la liste entière de celles qu’il classe, de la plus récente à la plus ancienne ; inconnu : refusé en le disant. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, { forme: '--automatisme <id>', dit: 'un seul automatisme, avec la liste des opérations qu’il classe' }, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readAutomations, coeur.labelInWords, coeur.readLabelSearch],
    lancer: lecture(['--automatisme'], ({ ledger }, lu) => {
      const id = lu.options.get('--automatisme');
      const all = readAutomations(ledger);
      const chosen = id === undefined ? all : all.filter((r) => r.automation.id === id);
      if (id !== undefined && !chosen.length) throw new Arret(1, `Aucun automatisme n’a l’identifiant « ${id} ».`);
      return {
        automations: chosen.map(({ automation: a, rank, name, title, selection, validity, effect, classified, lockedRetained, overridden }) => ({
          automationId: a.id,
          rank,
          ...(name ? { name } : {}),
          selection: a.selection,
          action: a.action,
          ...(a.validFrom ? { validFrom: a.validFrom } : {}),
          ...(a.validTo ? { validTo: a.validTo } : {}),
          says: { title, selection, ...(validity ? { validity } : {}), effect },
          classified: classified.length,
          lockedRetained,
          overridden,
          ...(id === undefined ? {} : { operations: classified }),
        })),
      };
    }),
  },
  {
    nom: 'exporter-automatismes',
    portee: { dit: 'Les automatismes seuls, en budget JSON, pour les garder ou les reprendre' },
    rend:
      'le fichier que « Exporter les automatismes » enregistre à l’écran « Automatismes » (#1014) : « budget », un budget JSON qui ne porte que « format », « version » et « automations », celle que rend la commande budget : chaque automatisme dans son rang, le premier l’emportant, avec son identifiant, son nom s’il en a un, sa sélection, son action entière et ses dates de validité. Il est en clair ; les motifs de libellé peuvent dire où l’on achète. « fileName » : le nom que l’écran lui donne à la date de lecture. Il se reprend par appliquer-budget, ou par « Importer un budget (JSON) » : il remplace alors tous les automatismes, et rien d’autre du budget ne change ; sans aucun automatisme, il les retirerait tous. Cette lecture n’écrit rien.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, automationsBudget, automationsFileName],
    lancer: lectureDeBudget([], ({ ledger }, _lu, today) => ({ fileName: automationsFileName(today), budget: automationsBudget(ledger) })),
  },
  {
    nom: 'rang-automatisme',
    portee: { dit: 'Change le rang d’un automatisme, et rejoue les automatismes' },
    rend:
      'le geste du rang de l’écran « Automatismes » (#1012) : l’automatisme prend le rang demandé, de 1 au nombre des automatismes, les autres gardent leur ordre, et les automatismes se rejouent, d’un seul tenant ; seules des opérations non verrouillées changent (D22). « automation » : l’automatisme, son titre à l’écran (« title »), son rang d’avant (« from ») et le rang demandé (« to ») ; « count » : le nombre d’opérations qui changent, 0 compris — le rang s’écrit quand même — ; « preview » : l’aperçu de l’écran, chacune avec sa date, son libellé, son montant, et son classement avant et après, avec « relabel » si son libellé change : celui de la banque, et le libellé montré avant et après. Le rang qu’il a déjà : « message » le dit, et rien ne s’écrit. Un automatisme inconnu ou un rang hors des bornes : refusé en le disant.',
    arguments: [FICHIER_ECRIT, { forme: '--automatisme <id>', dit: 'l’automatisme, par son identifiant' }, { forme: '--rang <n>', dit: 'le rang voulu, 1 en tête' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, moveAutomation, writeEcriture],
    ecrit: { essai: rangEssai },
    lancer: geste(['--automatisme', '--rang'], ({ store, ledger, lu }) => {
      const id = requis(lu, '--automatisme', 'l’automatisme');
      const rang = requis(lu, '--rang', 'le rang voulu');
      if (!/^-?\d+$/.test(rang)) throw new MalAppelee(`--rang attend un nombre entier : « ${rang} » n’en est pas un.`);
      const r = moveAutomation(ledger, id, Number(rang));
      if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
      if (!r.message) ecrire(store, r.ecriture, 'L’automatisme est déjà à ce rang.');
      return { automation: { automationId: id, title: r.title, from: r.from, to: r.to }, ...(r.message ? { message: r.message } : {}), count: r.changes.length, preview: r.changes };
    }),
  },
  {
    nom: 'modifier-automatisme',
    portee: { dit: 'Modifie ce qu’un automatisme retient, ce qu’il pose ou son nom, et rejoue les automatismes' },
    rend:
      'le geste « Enregistrer les modifications » de « Modifier », à l’écran « Automatismes » (#1013) : ce que la commande donne remplace ce que l’automatisme portait, critère par critère et action par action ; ce qu’elle ne donne pas reste, et une valeur vide — --compte "", --categorie "", --nom "" — l’ôte. Le libellé donné remplace tout le critère de libellé, ses autres textes compris. Les options se lisent comme celles de la commande automatisme ; --regex va avec --libelle. Il garde son identifiant, son rang, ses dates de validité, et le libellé qu’il donne si --nommer n’en donne pas un autre : une opération non verrouillée qui porte l’ancien prend alors le nouveau, un libellé donné à la main reste (#1052). Une ventilation en parts est gardée telle quelle, et refuse une catégorie ou une tirelire. Les automatismes se rejouent, d’un seul tenant : une opération que plus aucun ne classe reprend ce que sa source lui donne (D33) ; une opération verrouillée ne change pas (D22). « automation » : l’automatisme modifié ; « title » et « selection », son titre à l’écran et ce qu’il retient, en clair ; « count » : le nombre d’opérations qui changent, 0 compris — l’automatisme s’écrit quand même — ; « preview » : l’aperçu de l’écran, chacune avec sa date, son libellé, son montant, et son classement avant et après, avec « relabel » si son libellé change. Rien ne diffère de l’automatisme enregistré : « message » le dit, et rien ne s’écrit. Un automatisme inconnu, plus aucun critère, un libellé vide ou de plusieurs lignes : refusé en le disant.',
    arguments: [FICHIER_ECRIT, { forme: '--automatisme <id>', dit: 'l’automatisme, par son identifiant' }, ...CRITERES, ...ACTIONS_MODIFIEES, { forme: '--nom <nom>', dit: 'le nom de l’automatisme ; vide, il n’en a plus' }, VALIDER],
    sorties: SORTIES_ECRITURE,
    fait: [verifierFichier, LedgerStore, searchSelection, editAutomation, validateAutomationEdit, coeur.readAutomationContent, coeur.readUserLabel, writeEcriture],
    ecrit: { essai: async (dossier) => ['--automatisme', (await bilanEssai(dossier)).automatisme, '--nom', 'Courses modifiées'] },
    lancer: geste(
      ['--automatisme', ...OPTIONS_CRITERES, ...OPTIONS_ACTIONS, '--nom'],
      ({ store, ledger, lu }) => {
        const demande = modificationDemandee(ledger, lu, requis(lu, '--automatisme', 'l’automatisme'));
        const vu = editAutomation(ledger, demande);
        const r = vu.ok ? validateAutomationEdit(store, demande, vu) : vu;
        if (!r.ok) throw new Arret(1, `${r.message} Rien n’a été écrit.`);
        return { automation: r.automation, title: r.title, selection: r.selection, ...(r.message ? { message: r.message } : {}), count: r.changes.length, preview: r.changes };
      },
      ['--regex'],
    ),
  },
];

// ── Les fonctions internes (#530, I12) ────────────────────────────────────────────────────────

/**
 * Pourquoi une fonction exportée du cœur n'est faite par aucune commande : elle n'est qu'afficher ou
 * saisir, ou elle est dans la dette d'I12, au registre, ou dans son exception — la synchronisation directe (#564),
 * protéger et ouvrir ce que l'appareil garde (#909) —, que leurs fonctions seules portent — seules raisons pour une fonction qu'un écran appelle
 * (#530, point 7) —, ou une autre raison, dite en clair.
 */
export type RaisonInterne = 'afficher' | 'saisir' | 'dette' | 'exception' | 'autre';

/** Des fonctions exportées du cœur, déclarées internes pour une même raison. */
export interface Interne {
  raison: RaisonInterne;
  /** La raison, en clair. */
  dit: string;
  fonctions: readonly Function[];
}

/**
 * Les fonctions exportées du cœur qu'aucune commande ne fait, chacune avec sa raison : le seul endroit
 * où elles se déclarent (#451, D78). Une fonction exportée est faite par une commande de la table
 * (`fait`) ou déclarée ici, jamais les deux ; un test le tranche.
 */
export const INTERNES: readonly Interne[] = [
  {
    raison: 'afficher',
    dit: 'ce que l’accueil réunit et range pour l’écran (#987) : les soldes, les manques et les dates de la lecture situation, pour la période en cours, ce que chaque tirelire a réuni face à ce qu’elle doit contenir, par un besoin choisi dans « dueDates » et « goals » de la même lecture (#1043), et les nombres de la liste « Non traitées » (operations) et des virements à confirmer (rapport, alertes)',
    fonctions: [coeur.readHome, coeur.readTirelireGauges],
  },
  {
    raison: 'afficher',
    dit: 'ce que l’écran dit avant toute requête vers Enable Banking (#1004) ; chaque commande qui sort le dit de la sienne, « willSend » et « readBy »',
    fonctions: [coeur.bankWarning],
  },
  {
    raison: 'saisir',
    dit: 'la liste des banques d’un pays, que l’écran resserre à ce que l’utilisateur tape (#1004) ; banques la rend entière',
    fonctions: [coeur.filterBanks],
  },
  {
    raison: 'saisir',
    dit: 'le geste d’accepter cet avertissement une fois (#1004), que --valider donne ici à chaque envoi ; et l’adresse de retour qu’Android donne à l’application, déjà servie ou non, que l’utilisateur donne ici en argument (terminer-accord)',
    fonctions: [coeur.acceptBank, coeur.bankReturnServed, coeur.markBankReturnServed],
  },
  {
    raison: 'afficher',
    dit: 'les formats d’avant qui se reprennent (#818, #1026), tels que l’écran et la ligne de commande les nomment, et ce que l’application dit une fois des données reprises d’un fichier au format 11, celui de Tirelire v0.4, retenu à côté d’elles jusqu’à ce qu’on l’ait vu ; remplacer-donnees le dit sur le moment, « converted »',
    fonctions: [
      coeur.noteTakeover, coeur.readTakeover, coeur.takeoverTexts, coeur.formerOrigin, coeur.formerFormatsText, coeur.TakeoverNeeded,
    ],
  },
  {
    raison: 'afficher',
    dit: 'une ventilation venue d’une version plus récente (D100, #43) : le geste refusé, et le nombre d’opérations laissées telles quelles, que toute commande qui écrit rend, « leftAsIs »',
    fonctions: [
      coeur.direLaissees, coeur.VentilationProtegee,
    ],
  },
  {
    raison: 'afficher',
    dit: 'un modèle de rapport dit à l’écran (#733) : les blocs que le panneau propose, un bloc et ses options en mots, ce qui sera enregistré lié ou personnel, et ce qu’une mise à jour a changé depuis ce que cet appareil a montré',
    fonctions: [
      coeur.composableBlocks, coeur.blockName, coeur.periodsInWords, coeur.optionsInWords, coeur.blockInWords,
      coeur.changesComposition, coeur.compositionDifferences,
    ],
  },
  {
    raison: 'afficher',
    dit: 'ce que la division des ordres d’un compte (#25), ou la reprise de ses tirelires (#514), a annoncé tient-il encore au moment de l’écrire ? sinon l’écran le redit ; en ligne de commande, --valider refuse de même une proposition qui a changé',
    fonctions: [coeur.sameDivision, coeur.sameConsolidation],
  },
  {
    raison: 'saisir',
    dit: 'un bloc ajouté au brouillon d’un modèle, ses options par défaut : la composition que creer-patron-rapport et modifier-patron-rapport lisent',
    fonctions: [
      coeur.newBlock,
    ],
  },
  {
    raison: 'afficher',
    dit: 'le grand livre vide que l’écran montre tant qu’aucun fichier n’est ouvert ; le refus d’un fichier, que l’écran montre (le verdict, la commande verifier-fichier le rend) ; celui d’un jeu où l’on a déjà écrit, devant lequel l’application montre l’autre à côté (#927)',
    fonctions: [
      coeur.emptyLedger, coeur.FormatRefused, coeur.OtherDatasetRefused, coeur.SealedFileRefused,
    ],
  },
  {
    raison: 'saisir',
    dit: 'l’identifiant d’une ligne que l’écran crée à la saisie ; le retrait d’une ligne du brouillon pendant une étape de l’assistant, une saisie du brouillon que le budget JSON sans cette ligne remplace (#546, point 7)',
    fonctions: [
      coeur.uuidv7, coeur.retirerDuBrouillon,
    ],
  },
  {
    raison: 'afficher',
    dit: 'le texte de l’offre et de la réponse du canal direct (#31, #948), que l’écran montre à copier ou en QR code',
    fonctions: [
      coeur.toBase64Url,
    ],
  },
  {
    raison: 'saisir',
    dit: 'la lecture de l’offre ou de la réponse du canal direct que l’on colle ou scanne (#31, #948), qui refuse une écriture inexacte',
    fonctions: [
      coeur.fromBase64Url,
    ],
  },
  {
    raison: 'exception',
    dit: 'la synchronisation directe, l’exception d’I12',
    fonctions: [
      coeur.runSync, coeur.memoryTransportPair, coeur.createEntryAnswer, coeur.readEntryAnswer, coeur.enterDirect, coeur.welcomeDirect,
    ],
  },
  {
    raison: 'afficher',
    dit: 'le service du copilote, tel qu’un bouton le nomme : l’hôte de son adresse, que la commande copilote rend entière',
    fonctions: [
      coeur.copilotService,
    ],
  },
  {
    raison: 'afficher',
    dit: 'la conversation avec le copilote (D103, #616) : un message et sa réponse, et ce qui a manqué ; ses lectures et ses propositions sont les commandes de cette table, et converser avec un LLM par la ligne de commande est l’usage U9',
    fonctions: [
      coeur.askCopilot, coeur.copilotExchangeText,
    ],
  },
  {
    raison: 'autre',
    dit: 'une erreur que le cœur lève ; les commandes la rendent en message, sur la sortie d’erreur, avec le code 1',
    fonctions: [
      coeur.RaccourciRefuse, coeur.ReleveRefuse, coeur.EditError, coeur.DivisionProtegee, coeur.FichierRefuse, coeur.RowRefused,
    ],
  },
  {
    raison: 'saisir',
    dit: 'reconnaître un code de secours : l’écran qui protège l’appareil vérifie celui que l’on y tape (#1060) ; toute commande refuse qu’on lui en donne un, code 2, sans le redire (#940)',
    fonctions: [coeur.isRescueCode],
  },
  {
    raison: 'autre',
    dit: 'l’erreur que le cœur lève quand le relais a fermé le salon (#913) ; synchroniser la rend en message, code 1 si rien n’a commencé, code 3 sinon',
    fonctions: [coeur.RelayRoomClosed],
  },
  {
    raison: 'exception',
    dit: 'protéger et ouvrir ce que l’appareil garde (D107), l’exception d’I12 : la ligne de commande ne l’ouvre pas',
    fonctions: [
      coeur.ProfileRefused, coeur.newRescueCode, coeur.newProfileKey, coeur.closeProfileKey, coeur.openProfileKey, coeur.profileOpeners,
      coeur.sealProfileData, coeur.openProfileData, coeur.sealProfileDataSync, coeur.openProfileDataSync, coeur.fileKeyFromSecret,
    ],
  },
  {
    raison: 'exception',
    dit: 'enregistrer un fichier chiffré (D107), l’exception d’I12 : la ligne de commande enregistre en clair, et n’ouvre un fichier chiffré que par la clé de son jeu',
    fonctions: [coeur.sealFile, coeur.datasetFileKeys],
  },
  {
    raison: 'afficher',
    dit: 'ce que l’écran Synchronisation dit d’une invitation et d’une radiation, en mots courants, le nombre en deux groupes, et l’invitation en cours montrée de nouveau (#925) ; inviter, rejoindre et radier disent la leur (« text »)',
    fonctions: [coeur.joinEntryText, coeur.removalTexts, coeur.numberInGroups, coeur.currentInvitationText],
  },
  {
    raison: 'afficher',
    dit: 'lequel des jeux de données du navigateur demande déjà à entrer dans celui d’une invitation (#965), pour y revenir ; en ligne de commande, un jeu est un fichier, que l’utilisateur nomme, et rejoindre dit si la demande était déjà faite, « alreadyAsked »',
    fonctions: [coeur.requestedDataset],
  },
  {
    raison: 'afficher',
    dit: 'l’annonce, une fois à l’écran, d’un appareil entré par une passkey (#927), retenue à côté des données jusqu’à ce qu’on l’ait vue ; la commande groupe dit de chaque membre par quoi il est entré, « enteredBy »',
    fonctions: [coeur.passkeyArrivals, coeur.dismissPasskeyArrivals],
  },
  {
    raison: 'afficher',
    dit: 'ce que l’aperçu d’une lecture de la banque dit, en une phrase, des opérations en attente et de celles laissées de côté (#1099) ; lire-banque et importer rendent chacune d’elles, « pending » et « leftAside »',
    fonctions: [coeur.bankPendingText, coeur.bankPendingFigure, coeur.bankLeftAsideText],
  },
  {
    raison: 'autre',
    dit: 'une étape de l’entrée dans un groupe ou de l’échange entre ses membres (#932, #933, #923), que les commandes du groupe font en entier ; aucun écran ne l’appelle',
    fonctions: [coeur.startGroup, coeur.mergeMemberLists, coeur.addMember, coeur.enterGroup, coeur.entryNumber, coeur.datasetKeys],
  },
  {
    raison: 'exception',
    dit: 'entrer dans un groupe par une passkey, et tenir au relais ce qui le permet (#944, #927), l’exception d’I12 : aucune commande ne demande ni n’accepte une passkey, et l’approbation l’y remplace',
    fonctions: [coeur.addPasskey, coeur.updateKeyring, coeur.keyringStatus, coeur.findByPasskey, coeur.enterByPasskey],
  },
  {
    raison: 'exception',
    dit: 'la lecture de la banque à l’ouverture de l’APK (D109, #1011) : l’accepter ou la couper, décider s’il faut lire, retenir l’heure, importer sans aperçu, et ce qui s’en dit. C’est l’exception d’I12 : la ligne de commande ne lit rien d’elle-même : lire-banque et importer restent deux validations, et importer --doublons-ouverts importe de même',
    fonctions: [
      coeur.acceptBankOpening, coeur.stopBankOpening, coeur.bankOpeningPlan, coeur.noteBankReadingStart, coeur.noteBankImported,
      coeur.importBankOpening, coeur.noteBankOpeningFailure, coeur.dismissBankArrivals, coeur.bankOpeningView,
    ],
  },
  {
    raison: 'autre',
    dit: 'un outil des calculs du cœur — dates, horloge, identifiants, montants — qui n’est ni une lecture ni un geste d’écran ; aucun écran ne l’appelle',
    fonctions: [
      coeur.addDays, coeur.addMonths, coeur.addUnits, coeur.compareDates, coeur.dateInMonth,
      coeur.daysInMonth, coeur.diffDays, coeur.formatDate, coeur.fromDayNumber, coeur.isLeap, coeur.jourExistant, coeur.maxDate,
      coeur.minDate, coeur.toDayNumber, coeur.HLC, coeur.formatTimestamp, coeur.parseTimestamp,
      coeur.normalizeLabel, coeur.operationKey, coeur.bankAccountId, coeur.fileAccountId, coeur.sha256Hex, coeur.withIdSource, coeur.euros, coeur.partKey, coeur.uuidv4, coeur.newSiteId, coeur.estIdentiteDeJeu,
      coeur.adjustmentAnswerId, coeur.adjustmentSubjectAnswerId,
    ],
  },
  {
    raison: 'autre',
    dit: 'une étape des calculs du cœur, exportée pour ses tests ou pour ses autres modules ; aucun écran ne l’appelle, et elle n’est ni une lecture ni un geste d’écran',
    fonctions: [
      coeur.resemblingPairs, coeur.partsFromOtherSide, coeur.actionAllocation, coeur.flowAllocation, coeur.automationApplies, coeur.outcomeFor, coeur.isUserLabel, coeur.withUserLabel, coeur.sourceVentilation, coeur.rankBetween,
      coeur.componentsOnAccount, coeur.dotationAccount, coeur.homeAccount, coeur.lineEffect,
      coeur.lineEffects, coeur.needCruise, coeur.attribution, coeur.secondBufferRefusal, coeur.withoutBuffer, coeur.isAttached, coeur.needRoundingIn, coeur.needSnapshots,
      coeur.periodDemand, coeur.periodSnapshot, coeur.placementGaps, coeur.placementGapsAt, coeur.componentsBeforeDotation, coeur.placementShares, coeur.settledForTirelire, coeur.closedAccountIds, coeur.placementInForce, coeur.withoutGap, coeur.closedAccountRemainders,
      coeur.smoothingPartsIn, coeur.rolloversWith, coeur.sameRollover, coeur.sameRollovers, coeur.askedRollover, coeur.wipesDeficit, coeur.deficitWiped, coeur.spentInPeriod, coeur.tirelireComponents, coeur.tirelireTimeline,
      coeur.unallocatedAmount, coeur.wantedComponents, coeur.differenceVide, coeur.etatLuDuProjet, coeur.ecrituresDesAutomatismes,
      coeur.identifiantDuNom, coeur.ligneBudgetDuModele, coeur.ligneBudgetVersModele,
      coeur.memesLignesBudget, coeur.partiesDe, coeur.commonLabelPattern, coeur.patternDistinguishes, coeur.isCardOperation, coeur.isCardLabel,
      coeur.nameFromCommonPattern, coeur.readCounterpart, coeur.readFieldPatterns, coeur.transferOrderPattern, coeur.transfersOrderPattern, coeur.counterpartGroups, coeur.seriesPattern, coeur.bottomRank, coeur.decodeBytes, coeur.detectDelimiter,
      coeur.parseCsv, coeur.lireCsv, coeur.added, coeur.refused, coeur.estExcel, coeur.newAccountRow, coeur.nomDeProfil, coeur.emptyEcriture,
      coeur.manualEdit, coeur.validateShares, coeur.canBecomeFlow, coeur.detectSeries,
      coeur.seriesFitsBetween, coeur.computeForecast, coeur.isPlannedOperation, coeur.plannedOperationId,
      coeur.withPlannedOperations, coeur.estHorodatage, coeur.feuillesDe, coeur.problemeDeForme,
      coeur.referencesDe, coeur.settingProblem, coeur.estObjet, coeur.estUnReglage, coeur.tableByName, coeur.bankMultiAccountProfile, coeur.guessColumns,
      coeur.guessDateFormat, coeur.guessHeaderRow, coeur.labelSimilarity, coeur.matchAccountByNumber, coeur.seulDeCeNom,
      coeur.newProfileFromRows, coeur.normalizeAccountNumber, coeur.isAccountNumber, coeur.accountValue, coeur.recognizedAccount, coeur.createdAccountId, coeur.inSeveralBanks, coeur.fileAccountName, coeur.parseDateCell, coeur.parseRows,
      coeur.prepareImport, coeur.readBudgetPeriod, coeur.hasRealTransfer, coeur.withProposedSplits, coeur.withZeroOpening, coeur.lowestHeld, coeur.endStandingOrder, coeur.shortfallsWithin,
      coeur.amountWithinTolerance, coeur.applyPatchToLedger, coeur.emptyPatch, coeur.flowOccurrences, coeur.knownUntil,
      coeur.flowOccurrencesThatCount, coeur.flowVentilation, coeur.freeOccurrence, coeur.labelCutScore,
      coeur.labelMatcher, coeur.labelRecognizer, coeur.labelScore, coeur.labelsRecognized, coeur.matchTirelireTransfers, coeur.recognizedDestinations,
      coeur.missingFlows, coeur.notReceivedFlows, coeur.outsideWindowFlows, coeur.outsideWindowOperations, coeur.withOutsideWindow, coeur.occurrenceIndex, coeur.occurrenceKey, coeur.pairInternalTransfers, coeur.pairDesignatedTransfers, coeur.foldName,
      coeur.proposeInternalTransfers, coeur.proposeMatches, coeur.readLabelPattern,
      coeur.refusDeRapprochement, coeur.refusPatch, coeur.resumerOf, coeur.resumersOf,
      coeur.resumesSomething, coeur.runPipeline, coeur.tracksOperations, coeur.countedOperations,
      coeur.defaultMainAccount, coeur.dueDateFlowForNeed, coeur.fixedShare, coeur.flowTirelire,
      coeur.flowTirelireIds, coeur.isLocked, coeur.needActive, coeur.needForDueDateFlow,
      coeur.realizedOccurrence, coeur.resumedOperationIds, coeur.shortfallAnswerId, coeur.dateOfx,
      coeur.decoderEntites, coeur.estOfx, coeur.lireOctetsOfx, coeur.lireOfx, coeur.montantOfx,
      coeur.octetsOfx, coeur.prepareOfxImport, coeur.orderFromTransfer, coeur.recordOrderFromTransfer,
      coeur.resumeFirstOccurrence, coeur.transferTarget, coeur.transfersToOrder, coeur.occurrencesBetween,
      coeur.periodsUntil, coeur.previousOccurrence, coeur.previousPeriod, coeur.monthCarried, coeur.withRhythm, coeur.withCheckedMonths, coeur.uncheckedMonthRefusal, coeur.fundByPriority, coeur.financingOrder,
      coeur.keptOrderHolds, coeur.monthlyEquivalent, coeur.namedTirelires, coeur.orderArrangement, coeur.orderProposal, coeur.requestAllocation, coeur.newOrderPostponement, coeur.occurrenceRequest, coeur.newStandingOrder, coeur.standingOrderFlows,
      coeur.tirelirePosition, coeur.transferLabel, coeur.cushionProposal, coeur.dateProposals,
      coeur.tirelirePath, coeur.balancePoints, coeur.lowestPoint, coeur.passagesBelowZero, coeur.reserveCycleEnd, coeur.reserveOutlook, coeur.readReserves, coeur.awaitingReserves,
      coeur.canResumeOccurrence, coeur.serveNearest, coeur.historyStart, coeur.recurringPerPeriod,
      coeur.reviewProvisions, coeur.createTableSQL, coeur.rowProblem, coeur.valueProblem, coeur.seriesWeight,
      coeur.proposeSmoothing, coeur.knowledgeCovers, coeur.knowledgeUnion, coeur.siteOf, coeur.descendantsOf, coeur.divisionOf,
      coeur.resolveShares, coeur.variableRest, coeur.entrySuggestions, coeur.exampleBalancesAtPeriodStart, coeur.orderPartsShown, coeur.lireBase,
      coeur.messageDeRefus, coeur.verifierLiens, coeur.transferEffectOn, coeur.occurrenceProposals,
      coeur.stoppedSeriesEnd, coeur.rhythmDates, coeur.transferDoubts, coeur.operationsAsRead, coeur.withRetainedTransfers,
      coeur.markAsRead, coeur.readPartAs, coeur.proposalsByOccurrence, coeur.withProposalsOf, coeur.smoothingPatch, coeur.upcomingCushionProposal, coeur.amountForCruise, coeur.accountBalanceStart,
      coeur.unknownBalanceAccounts, coeur.reviewedLines, coeur.dropLoneOwnRows, coeur.unattachedByCategory, coeur.completePeriods, coeur.calibrate, coeur.averagedSpending, coeur.provisionPayments, coeur.payingFlow,
      coeur.unclassifiedOperations, coeur.annualTotalOf, coeur.isVariableCharge, coeur.onceValidity, coeur.onceFlow, coeur.correctOnce, coeur.dueDateFlowsOf, coeur.onceDueDateFlow, coeur.flowMatchers, coeur.recognizedByFlow, coeur.newTirelire,
      coeur.flowVersionKey, coeur.needVersionKey, coeur.directPartReader, coeur.reservePartsReader, coeur.nextPeriodStart, coeur.currentPeriodStart,
      coeur.unePeriodeApres, coeur.cushionRefusal,
      coeur.crossedResumptions, coeur.distinctPair, coeur.resemblanceOf, coeur.bestCandidate, coeur.sameOperationPairs, coeur.datesDe, coeur.withCountedOtherSides,
      coeur.pairsAnsweredByImport, coeur.distinctPairsBetween,
      coeur.checkPattern, coeur.optionsRead, coeur.relayRoom, coeur.requestRest,
    ],
  },
  {
    raison: 'autre',
    dit: 'l’état d’une proposition d’ajustement, sa réponse et ses gestes (#547), que readAlerts lit et rend avec elle, et les étapes de son acceptation, que repondre-proposition et accepter-propositions font (#570)',
    fonctions: [coeur.adjustmentReading, coeur.adjustmentState, coeur.correctionState, coeur.refusableState, coeur.prepareAdjustment, coeur.cutNeeds, coeur.cutsFor],
  },
];

// ── L'aide, et le lancement ───────────────────────────────────────────────────────────────────

/** La ligne d'appel d'une commande : le fichier ou l'exemple, l'un ou l'autre ; les options entre crochets. */
export function synopsis(args: readonly Argument[]): string {
  const formes = args.map((a) => a.forme);
  const source = formes.includes('<fichier.sqlite>') && formes.includes('--exemple');
  return formes
    .filter((f) => !(source && f === '--exemple'))
    .map((f) => (source && f === '<fichier.sqlite>' ? '(<fichier.sqlite> | --exemple)' : f.startsWith('--') ? `[${f}]` : f))
    .join(' ');
}

/** Comment se lisent les valeurs d'un document rendu : l'aide le dit, et celle du copilote aussi. */
export const VALEURS_RENDUES =
  'les montants en centimes entiers signés, les dates en AAAA-MM-JJ ; chaque compte, tirelire, besoin, catégorie, flux et opération porte son identifiant et, à côté, le nom que l’application lui montre (pour une opération, son libellé). Un rythme mensuel qui ne porte que certains mois, « months », dit à côté lesquels, dans les mots de l’écran, « exceptMonths » : ceux qu’il saute (« sauf août et septembre »), ou ceux qu’il porte quand il en porte cinq ou moins (« seulement en janvier, avril et octobre »).';
/** Ce que porte une proposition : chaque ligne, et chaque colonne qui change. */
export const LIGNES_PROPOSEES = '« changes », chaque ligne, avec sa table (« table »), son identifiant (« id »), le nom que l’application lui montre (« name »), si elle est créée, modifiée ou supprimée (« change » : created, modified, deleted';
export const COLONNES_PROPOSEES = 'chaque colonne qui change, avec sa valeur avant (« before ») et après (« after »)';

/** L'aide, produite de la table : chaque commande, ce qu'elle rend, ses arguments et ses codes de sortie. */
export function aide(commandes: readonly Commande[] = COMMANDES): string {
  const lignes = [
    `La ligne de commande de Tirelire lit un fichier sur la machine, ou l’exemple de l’application, et rend ce que le cœur calcule. Les lectures n’écrivent rien ; les commandes qui écrivent dans le fichier l’écrivent comme une instance de l’application, et seulement ce qui a été validé. Neuf commandes sortent de la machine, chacune seulement sur validation. Trois vers le relais : synchroniser, dont rien ne part qui ne soit chiffré ; arreter-relais avec --effacer, qui ne porte aucune donnée du fichier, mais dépose, s’il en reste, l’annonce chiffrée d’une clé remplacée ; et inviter, seulement dans un groupe qui a un relais, qui y dépose d’abord ces données, chiffrées. Une, essayer-copilote, vers l’adresse du copilote renseigné, en clair et sans aucune donnée. Cinq vers Enable Banking, à ${coeur.BANK_SERVICE} et nulle part ailleurs, sans aucune donnée du fichier : banques, demander-accord, terminer-accord, lire-banque et retirer-banque. Des autres, rien ne sort de la machine.`,
    '',
    ...LIEU.aide,
    '',
    `Les lectures rendent un document JSON sur la sortie standard : ${VALEURS_RENDUES} « readingDate » : la date de lecture. Les erreurs vont sur la sortie d’erreur.`,
    '',
    `Les commandes qui écrivent dans le fichier (« Écrit dans le fichier : oui ») proposent, puis écrivent sur validation. Appelées sans --valider, elles n’écrivent rien et rendent ce qu’elles écriraient : ${LIGNES_PROPOSEES} ; removed, une ligne que le remplacement de toutes les données ôte du fichier), l’horloge qui la date (« hlc »), et ${COLONNES_PROPOSEES} ; « proposal », la proposition. Pour écrire, relancez la même commande, avec les mêmes arguments et --valider <proposition> : elle écrit exactement les lignes et les valeurs proposées (« written » vrai), ou refuse, code 1, sans rien écrire, si ce qui s’écrirait n’est plus ce qu’elle a rendu — le fichier a changé, la demande n’est plus la même, ou la proposition est déjà écrite — : il faut une nouvelle proposition. synchroniser se propose et se valide de même, mais sa proposition ne montre pas les lignes à recevoir : les connaître demanderait d’interroger le relais, ce qui ne se fait qu’une fois validé ; le résultat dit ce qui a été reçu. essayer-copilote aussi, sans rien écrire dans le fichier : la valider est accepter l’adresse, puis faire partir l’essai. Les cinq qui joignent Enable Banking de même : ce qui change se garde à côté du fichier, et ce que lire-banque a lu s’écrit dans un fichier à part, que importer prend.`,
    '',
    `La ligne de commande écrit comme une instance (D58) : ce qui la décrit — son identité, son horloge, ce qu’elle sait des autres, la clé du jeu de données, l’adresse du relais et ce qu’elle en a lu, le réglage du copilote et sa clé, la clé privée et les accords des banques renseignées, les jours de sa dernière sauvegarde et de sa dernière synchronisation — se garde à côté du fichier, dans <fichier.sqlite>.instance.json, jamais dans le fichier ni dans un paquet. Ce fichier se garde donc comme une clé : ni montré, ni partagé. Elle naît à la première commande qui écrit, nomme l’appareil, invite, fait un paquet, arrête le relais, renseigne un copilote ou sauvegarde, d’une identité qu’aucune ligne du fichier ne porte ; si le fichier n’est plus tel qu’elle l’a laissé — une sauvegarde remise à sa place, un autre export —, c’est une nouvelle instance qui l’ouvre : elle a une autre identité, garde l’horloge, le nom et la dernière synchronisation de la précédente et, si le jeu de données est le même, sa clé et les instances connues, déduit des lignes du fichier ce qu’elle sait, et n’a pas encore de sauvegarde. Un fichier, un paquet ou un état d’instance d’un autre format que celui de ${LIEU.celuiDuLieu} est refusé, code 1, sans rien écrire.`,
    `${UN_FICHIER_D_AVANT.replace(/^u/, 'U')}, se lit : chaque lecture le dit sur la sortie d’erreur, et rien n’y est écrit. Une commande qui écrirait, dedans ou à côté, est refusée, code 1 : convertissez-le d’abord dans un autre fichier, remplacer-donnees <nouveau fichier> --par-fichier ${FORMER_FORMATS.map((f) => `<fichier au format ${f.format}>`).join(' ou ')}.`,
    `Un fichier .tirelire est un fichier chiffré, un jeu de données ou un budget JSON que l’application a enregistré. Il ne s’ouvre ici que repris dans un fichier de travail relié au même jeu de données (rejoindre), par remplacer-donnees --par-fichier ou appliquer-budget --budget : jamais par un code de secours ni par une passkey, qui restent dans l’application ; un code donné en argument est refusé, code 2. Il reste tel quel ; ce que les commandes écrivent, le fichier de travail et ses copies comprises, est en clair.`,
    '',
    'Les commandes :',
  ];
  for (const c of commandes) {
    lignes.push('', `${c.nom} ${synopsis(c.arguments)}`.trimEnd(), `  Rend ${c.rend}`);
    lignes.push(`  Écrit dans le fichier : ${c.sort ?? c.propose ?? (c.ecrit ? 'oui — propose sans --valider, écrit avec' : 'non')}`);
    if (c.arguments.length) lignes.push('  Arguments :', ...c.arguments.map((a) => `    ${a.forme} : ${a.dit}`));
    lignes.push('  Codes de sortie :', ...Object.entries(c.sorties).map(([code, dit]) => `    ${code} : ${dit}`));
  }
  return lignes.join('\n');
}

/** Un refus dit : son message et son code de sortie ; rien pour une erreur que la commande n'a pas prévue. */
export function refusDit(err: unknown): { message: string; code: 1 | 2 | 3 } | undefined {
  if (err instanceof Arret) return { message: err.message, code: err.code };
  if (err instanceof MalAppelee) return { message: err.message, code: 2 };
  return undefined;
}

/**
 * Un code de secours est-il donné ? Par une option `--code`, quoi qu'elle porte ; ou parmi les arguments, écrit de toutes
 * les façons que l'application admet, y compris en plusieurs arguments, faute de guillemets autour de ses espaces.
 */
function porteUnCode(args: readonly string[]): boolean {
  return args.some((a, i) => {
    if (/^-{1,2}code(?![a-z])/i.test(a) || isRescueCode(a) || isRescueCode(a.slice(a.search(/[=:]/) + 1))) return true;
    // Le nom d'une option ne commence pas un code : avec l'identifiant qui le suit, il en prenait la forme.
    const option = /^--\w[\w-]*=?/.exec(a)?.[0];
    let suite = option ? a.slice(option.length) : a;
    if (option && !suite) return false;
    for (const b of args.slice(i + 1)) {
      if (/^--\w/.test(b) || suite.length > 200) return false;
      suite += ` ${b}`;
      if (isRescueCode(suite)) return true;
    }
    return false;
  });
}

/**
 * Lance la commande que nomment les arguments, et rend son code de sortie. Sans commande, ou pour
 * l'aide (`aide`, `--help`, `-h`) : l'aide, code 0 ; une commande inconnue : l'aide, code 2.
 */
export async function executer(args: readonly string[], io: Io, commandes: readonly Commande[] = COMMANDES): Promise<number> {
  const [nom, ...reste] = args;
  if (args.some((a) => a.includes('rejoindre='))) {
    // Ne pas le redire : une invitation porte la clé des données (D84).
    io.erreur('Une invitation ne se donne pas en argument : elle porte la clé des données. Posez-la dans un fichier et donnez son chemin. Rien n’a été écrit.');
    return 2;
  }
  if (args.some((a) => /(?:^|#)(?:entree|accueil|cle|reponse)=[\w-]{20,}/.test(a))) {
    // Ne pas le redire : une réponse et une annonce portent la clé, fermée pour un membre (#941).
    io.erreur('Une demande d’entrer, sa réponse et l’annonce d’une clé ne se donnent pas en argument. Posez ce texte dans un fichier et donnez son chemin. Rien n’a été écrit.');
    return 2;
  }
  if (porteUnCode(args)) {
    // Ne pas le redire : il ouvre le profil de l'utilisateur et ses fichiers (D107).
    io.erreur('Un code de secours ne sert pas ici : il reste dans l’application, et ne se donne à personne, ni à un LLM. La ligne de commande n’ouvre un fichier chiffré que dans un fichier de travail relié au même jeu de données (rejoindre). Rien n’a été lu ni écrit.');
    return 2;
  }
  if (nom === undefined || nom === 'aide' || nom === '--help' || nom === '-h') {
    io.sortie(aide(commandes));
    return 0;
  }
  const commande = commandes.find((c) => c.nom === nom);
  if (!commande) {
    io.erreur(`Commande inconnue : ${nom}.\n`);
    io.erreur(aide(commandes));
    return 2;
  }
  try {
    return await commande.lancer(reste, io);
  } catch (err) {
    if (err instanceof Arret) {
      io.erreur(err.message);
      return err.code;
    }
    if (!(err instanceof MalAppelee)) throw err;
    io.erreur(`${err.message} L’aide : ${APPEL} aide`);
    return 2;
  }
}
