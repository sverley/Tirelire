<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { app } from '../lib/state.svelte';
  import AutomatismeAEnregistrer from '../lib/AutomatismeAEnregistrer.svelte';
  import { automatismesProposes } from '../lib/automatismesProposes.svelte';
  import { money, shortDate, centsToInput, inputToCents } from '../lib/format';
  import { supprimerOperations } from '../lib/suppression';
  import OptionsCategories from '../lib/OptionsCategories.svelte';
  import PanneauFlux from '../lib/PanneauFlux.svelte';
  import RepriseOccurrence from '../lib/RepriseOccurrence.svelte';
  import RepartitionVirement from '../lib/RepartitionVirement.svelte';
  import RepartitionsEnsemble from '../lib/RepartitionsEnsemble.svelte';
  import { texteRepartition } from '../lib/repartitionLue';
  import { montrerLaCible, revealed } from '../lib/actions';
  import ApercuReclassees from '../lib/ApercuReclassees.svelte';
  import ApercuReprises from '../lib/ApercuReprises.svelte';
  import ApercuVirements from '../lib/ApercuVirements.svelte';
  import PanneauPlusieurs from '../lib/PanneauPlusieurs.svelte';
  import Renommer from '../lib/Renommer.svelte';
  import { GestesGroupes } from '../lib/gestesGroupes.svelte';
  import { automatismeDit, changementDit, etEnregistrer, neFaitQueNommer, stateLabel, vosClassements } from '../lib/operationsEnMots';
  import { amarrer, montrerHorsDuPanneau } from '../lib/panneauFixe';
  import { texteSaisie } from '../lib/saisieLue';
  import {
    alive,
    applyMatch,
    applyBulkOccurrence,
    doublesRapprochements,
    trancherDoubleRapprochement,
    bulkOfferedFlows,
    entryCandidates,
    offeredFlows,
    resumeOccurrence,
    resumeEntry,
    resumptionOf,
    undoResumption,
    budgetPeriodContaining,
    type SubOperation,
    type Category,
    applyBulkAction,
    editDivision,
    keepTransferRepartition,
    linesAsRead,
    liveSubOperations,
    transferRepartitions,
    type TransferRepartitionDoubtAlert,
    subOperationAmount,
    type AutomationSelection,
    unlock,
    type SubOperationDraft,
    type MatchProposal,
    type Ledger,
    type Operation,
    flowFromOperations,
    readAlerts,
    operationsToProcess,
    PROCESS_ALERT_CODES,
    acceptInternalTransfer,
    designateTransfer,
    confirmTransferAccount,
    acceptTransferSplit,
    acceptTransferSplits,
    acceptTransferGesture,
    transferGestureSplit,
    leaveTransferUnallocated,
    type TransferSplitChoice,
    type TransferPairProposalAlert,
    acceptSamePair,
    acceptSamePairs,
    refuseSamePair,
    distinctOperationsOf,
    withdrawDistinctPair,
    type SamePairOperation,
    type SamePairProposalAlert,
    type Patch,
    type PlannedFlow,
    searchSelection,
    hasWordlessText,
    readLabelSearch,
    WORDLESS_TEXT,
    listedOperations,
    divisionLevel,
    draftAmounts,
    categoryTirelire,
    readProposedCategory,
    hasUnvalidatedCategory,
    sourceMarksReader,
    unvalidatedCategoryText,
    saveDivision,
    resetOperation,
    bulkPreview as apercuGroupe,
    automationFromSearch,
    automationsClassifying,
    automationEffect,
    selectionEnClair,
    editAutomation,
    type AutomationReading,
    olderTransfersToSameAccount,
    bulkOccurrenceRefusalMessage,
    flowTargetsRefusalMessage,
    entryReading,
    readBilanOpening,
    readSimilarGroups,
    readGatheringAutomation,
    readSimilarTo,
    readOperationChoices,
    shownLabel,
    bankLabelOf,
    type OperationChoices,
    applyToOperations,
    type AutomationAction,
    type OperationsActionRequest,
    type AutomationProposalOperation,
    type SimilarGroup,
  } from '@tirelire/core';
  import { SvelteSet } from 'svelte/reactivity';

  type Filter = 'untreated' | 'all' | 'reconciled' | 'locked' | 'transfer';
  let filter = $state<Filter>('untreated');
  let periodOnly = $state(false);
  // Arrivé depuis une ligne « non classé » du Bilan (#563) : toutes les opérations qu'elle compte, quel que soit leur état ; de même pour un groupe de virements du rapport (D110).
  if (app.nonClassees || app.operationsDuGroupe) filter = 'all';
  /** L'opération qu'un geste du rapport a nommée (#629, point 7) : la liste s'ouvre sur elle, avec la question qui l'attend. */
  const operationDemandee = app.operationAMontrer;
  app.operationAMontrer = undefined;
  function oterRestriction() {
    app.nonClassees = app.operationsDuGroupe = undefined;
    filter = 'untreated';
  }

  /**
   * Recherche = sélection d'un automatisme (D36, D39) : ces champs sont exactement ceux d'une
   * `AutomationSelection`, et partent tels quels dans l'automatisme qu'on enregistre. `textes` : l'un ou l'autre (#1073), un
   * seul à l'arrivée ; floue, la recherche y cherche des mots ; `exacte`, chacun est une expression régulière (#1075).
   */
  const sansCritere = () => ({ textes: [''], exacte: false, accountId: '', amountMin: '', amountMax: '', dateFrom: '', dateTo: '' });
  let sel = $state(sansCritere());
  let searchOpen = $state(true);
  /** Les autres critères (#838, point 5) : repliés à l'arrivée ; dès que l'un est rempli, ils se montrent, et aucun n'agit sans se voir. */
  let autresOuverts = $state(false);
  const autresRemplis = $derived([sel.accountId, sel.amountMin, sel.amountMax, sel.dateFrom, sel.dateTo].some(Boolean));
  const autresMontres = $derived(autresOuverts || autresRemplis);
  // Ils restent ouverts quand on les vide à la main : le champ ne se dérobe pas sous les doigts.
  $effect(() => {
    if (autresRemplis) autresOuverts = true;
  });

  /**
   * Les opérations sélectionnées (#1024) : frappées ou cochées, elles ont leur panneau, un seul, ouvert tant qu'il y en a
   * une. Ne se conserve pas, seuls ses effets restent (D26) ; une opération supprimée ne l'est plus.
   */
  let selected = $state<Set<string>>(new Set());
  const operationsParId = $derived(new Map(app.ledger.operations.map((o) => [o.id, o])));
  const operationParId = (id: string) => operationsParId.get(id)!;
  const choisies = $derived([...selected].filter((id) => operationsParId.has(id) && !operationsParId.get(id)!.deletedAt));
  /** La seule opération sélectionnée : le panneau la range (D97) ; à plusieurs, il n'offre que ce qui vaut pour toutes. */
  const editingId = $derived(choisies.length === 1 ? choisies[0] : undefined);
  const choix = $derived.by(() => {
    const lus = choisies.length ? readOperationChoices(app.ledger, choisies) : undefined;
    return lus?.ok ? lus : undefined;
  });

  /**
   * Formulaire de ventilation : une division à la fois, celle de l'opération ou d'une de ses
   * sous-opérations (`level`), à tout niveau (D88) ; chaque ligne porte une part (D27).
   */
  let level = $state<string | undefined>(undefined);
  /** `date` : la date propre d'une part (#184), que seul un lissage écrit ; vide pour les autres. */
  type LineForm = { id?: string; categoryId: string; tirelireId: string; kind: 'fixed' | 'percent' | 'variable'; value: string; replenishment: '' | 'internal' | 'external'; date: string };
  let lines = $state<LineForm[]>([]);
  let newCategory = $state('');
  let oneOff = $state(false);
  /** L'opération que son panneau a écrite depuis son ouverture : sa ligne reste listée tant qu'il est ouvert (#81, point 2), et ses semblables s'y proposent (#991). */
  let ecrite = $state<string | undefined>(undefined);
  /**
   * Ce que l'opération portait quand son panneau s'est ouvert sur elle, et s'il a écrit sa division depuis : le geste
   * de cette opération (#1054) est ce qu'il lui a écrit, et rien de ce qu'elle portait déjà.
   */
  let aLOuverture = $state<{ id: string; oneOff: boolean; userLabel: string | undefined; divisee: boolean } | undefined>(undefined);
  /** L'opération ouverte depuis les semblables d'une autre (#991) : elle a sa ligne tant que son panneau est ouvert, même hors de ce que la liste montre. */
  let atteinte = $state<string | undefined>(undefined);
  let error = $state('');

  /*
   * « En faire un flux prévu » (#457) : le panneau du flux que proposent l'opération ouverte, ou les
   * cibles concernées d'une sélection, un seul ouvert à la fois (point 4). Pour un virement vers un compte
   * où le budget demande un ordre, il est ouvert d'avance dans l'opération : c'est le bloc de #435
   * (points 1 et 11). Rien ne s'écrit avant son « Enregistrer » (I10, point 10).
   */
  let panneauFlux = $state<{ source: 'operation'; id: string; titre: string } | { source: 'selection'; ids: string[]; titre: string } | undefined>(undefined);

  // Le formulaire de la recherche (D36, D39) : il vise ce qu'elle retourne, jamais les opérations sélectionnées.
  let bulkOpen = $state(false);
  let bulkCategory = $state('');
  let bulkTirelire = $state('');
  let bulkState = $state<'lock' | 'reconcile' | 'none' | 'unlock'>('lock');
  let bulkOneOff = $state<'' | 'yes' | 'no'>('');
  let automationName = $state('');
  /**
   * L'automatisme enregistré que ce formulaire modifie (#1013), tel qu'il était à l'ouverture : tant qu'elle dure, un seul geste,
   * celui qui le modifie. Une opération sélectionnée la masque sans l'abandonner ; quitter l'écran l'abandonne.
   */
  let modification = $state.raw<AutomationReading | undefined>(undefined);
  let refusModification = $state('');
  /** Les critères de la modification, gardés pendant qu'une sélection la masque : ce que l'on cherche alors n'y entre pas. */
  let criteresMasques: typeof sel | undefined;
  let saved = $state('');
  /** Les gestes de rapprochement refusés par le cœur, avec leur raison (#481, point 1) : ce qui est déjà rapproché ne l'est pas deux fois. */
  let refus = $state<string[]>([]);
  /** Applique un geste de rapprochement : ce que le cœur refuse ne change rien, et sa raison s'affiche (#481). Faux si le dépôt refuse tout. */
  function appliquer(patch: Patch): boolean {
    refus = (patch.refus ?? []).map((r) => r.message);
    return app.applyPatch(patch);
  }
  /** Les doubles rapprochements du fichier, tant qu'ils durent (#481, point 3) : l'utilisateur tranche. */
  const doubles = $derived(doublesRapprochements(app.ledger));
  /** Celles dont le rapprochement, croisé avec un autre, ne se lit pas tant que l'utilisateur n'a pas tranché (#578, point 6). */
  const croisees = $derived(new Set(doubles.flatMap((d) => (d.crossed ? d.operations.filter((o) => o.id !== d.crossed!.countedId).map((o) => o.id) : []))));
  function trancher(operationId: string) {
    garderALEcran(operationId);
    app.applyPatch(trancherDoubleRapprochement(app.ledger, operationId));
  }
  const accounts = $derived(alive(app.ledger.accounts));
  /** Les tirelires vivantes ; sans aucune, l'écran n'en propose pas le choix (U5, #39). */
  const tirelires = $derived(alive(app.ledger.tirelires));
  const categories = $derived(alive(app.ledger.categories));
  const flows = $derived(alive(app.ledger.plannedFlows));
  const period = $derived(budgetPeriodContaining(app.asOf, app.ledger.settings.periodStartDay));
  /** Sous-opérations vivantes par opération, à tous les niveaux. */
  const allocByOp = $derived.by(() => {
    const m = new Map<string, SubOperation[]>();
    for (const a of liveSubOperations(app.ledger.subOperations)) {
      const arr = m.get(a.operationId);
      if (arr) arr.push(a);
      else m.set(a.operationId, [a]);
    }
    return m;
  });
  /** Les étiquettes et le numéro de chèque que la source donne de chacune (#1098). */
  const marques = $derived(sourceMarksReader(app.ledger));
  /** L'opération qui reprend chacune, quand une autre la reprend (D88) : elle ne compte plus. */
  const resumers = $derived.by(() => {
    const m = new Map<string, Operation>();
    for (const o of alive(app.ledger.operations)) if (o.resumedOperationId && !croisees.has(o.id)) m.set(o.resumedOperationId, o);
    return m;
  });
  /*
   * Les alertes de l'écran, lues au cœur à la date de lecture (#463) : les opérations non traitées,
   * les reprises proposées, les paires de virement interne à confirmer (#488, point 3), et les virements
   * importés qui peuvent devenir un ordre permanent, chacun avec son compte d'accueil, le plan lu à la
   * date de lecture (#435, point 1 ; #434, D52). Rien ne s'écrit avant le geste (I10).
   */
  const alertes = $derived(readAlerts(app.ledger, { today: app.asOf }, PROCESS_ALERT_CODES));
  /** La liste « Non traitées », filtre par défaut, composée au cœur (#435, point 2 ; #488, point 3 ; #464). */
  const aTraiter = $derived(new Set(operationsToProcess(app.ledger, alertes).map((x) => x.operation.id)));
  /** Pour chaque opération, les paires de virement interne qu'elle peut former, chacune avec l'autre côté (#488, point 3). */
  const pairesProposees = $derived.by(() => {
    const m = new Map<string, Array<{ p: TransferPairProposalAlert; autre: TransferPairProposalAlert['debit'] }>>();
    for (const a of alertes) {
      if (a.code !== 'transferPairProposal') continue;
      m.set(a.debitId, [...(m.get(a.debitId) ?? []), { p: a, autre: a.credit }]);
      m.set(a.creditId, [...(m.get(a.creditId) ?? []), { p: a, autre: a.debit }]);
    }
    return m;
  });
  /** Pour chaque opération d'une paire proposée, l'autre : peut-être la même, importée d'une autre source (#578, point 1). */
  const memesProposees = $derived.by(() => {
    const m = new Map<string, { p: SamePairProposalAlert; autre: SamePairOperation }>();
    for (const a of alertes) {
      if (a.code !== 'samePairProposal') continue;
      m.set(a.firstId, { p: a, autre: a.operations[1] });
      m.set(a.secondId, { p: a, autre: a.operations[0] });
    }
    return m;
  });
  const pairesMemes = $derived(alertes.filter((a) => a.code === 'samePairProposal'));
  /** Les paires évidentes, à accepter d'un geste dès qu'il y en a deux (#578, point 12), et celles que l'utilisateur a décochées. */
  const evidentes = $derived(pairesMemes.filter((a) => a.obvious));
  const clePaire = (p: SamePairProposalAlert) => `${p.firstId}|${p.secondId}`;
  let pairesDecochees = $state(new Set<string>());
  function basculerPaire(cle: string) {
    const s = new Set(pairesDecochees);
    if (!s.delete(cle)) s.add(cle);
    pairesDecochees = s;
  }
  const evidentesCochees = $derived(evidentes.filter((p) => !pairesDecochees.has(clePaire(p))));
  // Une opération peut avoir plusieurs reprises proposées : dans le doute, chacun des flux (#488, point 8).
  const proposals = $derived(
    alertes.reduce((m, a) => (a.code === 'matchProposal' ? m.set(a.operationId, [...(m.get(a.operationId) ?? []), a]) : m), new Map<string, MatchProposal[]>()),
  );
  /** Les comptes du foyer que le libellé de chaque opération désigne, le plus probable d'abord (#533, point 8). */
  const comptesProposes = $derived(new Map(alertes.flatMap((a) => (a.code === 'transferAccountProposal' ? [[a.operationId, a.options] as const] : []))));
  const ordresProposes = $derived(new Map(alertes.filter((a) => a.code === 'transferToOrder').map((a) => [a.operationId, a.accountId])));
  /** Les virements à répartir entre les tirelires de leur compte (#817), et les retours de ce compte (#823) ; `repartitionOuverte` : celui dont le détail est ouvert sous la ligne. */
  const repartitions = $derived(new Map(alertes.flatMap((a) => (a.code === 'transferSplit' ? [[a.operationId, a] as const] : []))));
  let repartitionOuverte = $state<string | undefined>(undefined);
  /** La répartition de chaque virement apparié, la même depuis ses deux lignes (#857, point 6), et ce que chaque ligne en dit. */
  const repartitionsLues = $derived(transferRepartitions(app.ledger));
  /** Les lignes comptées de chaque opération, telles que les soldes les lisent. */
  const lignesLues = $derived(linesAsRead(app.ledger));
  /** Les virements dont les deux lignes ont été réparties autrement (#857, point 12), pour chacune de leurs lignes. */
  const repartitionsEnDoute = $derived.by(() => {
    const m = new Map<string, TransferRepartitionDoubtAlert>();
    for (const a of alertes) if (a.code === 'transferRepartitionDoubt') for (const c of a.sides) m.set(c.operationId, a);
    return m;
  });
  /** « Garder celle-ci » : cette répartition devient celle du virement ; ses deux lignes se verrouillent et restent à l'écran. */
  function garderRepartition(doute: TransferRepartitionDoubtAlert, id: string) {
    const r = keepTransferRepartition(app.ledger, id);
    refus = r.ok ? [] : [r.message];
    if (!r.ok) return;
    for (const c of doute.sides) garderALEcran(c.operationId);
    if (!app.applyEcriture(r.patch)) return;
    if (doute.sides.some((c) => c.operationId === editingId)) fermer();
  }

  /** « Valider la répartition » (#817, point 9) : telle quelle depuis la ligne, ou corrigée dans le détail. L'opération reste à l'écran. */
  function repartir(id: string, choix: TransferSplitChoice = {}) {
    const r = acceptTransferSplit(app.ledger, id, app.asOf, choix);
    ecrireRepartition(id, r);
  }

  /** « Laisser non affecté » : l'opération garde les parts qu'elle a, et ne se propose plus. */
  function laisserNonAffecte(id: string) {
    ecrireRepartition(id, leaveTransferUnallocated(app.ledger, id, app.asOf));
  }

  /** « Valider » de la carte « Virements à répartir » (#823) : celles qui sont cochées, en une fois ; elles restent à l'écran. */
  function repartirEnsemble(ids: string[]) {
    const r = acceptTransferSplits(app.ledger, ids, app.asOf);
    refus = r.ok ? [] : [`${r.message} Rien n’a été écrit.`];
    if (!r.ok) return;
    restent = new Set([...restent, ...ids]);
    app.applyEcriture(r.patch);
    repartitionOuverte = undefined;
    if (editingId !== undefined && ids.includes(editingId)) fermer();
  }

  function ecrireRepartition(id: string, r: { ok: true; patch: Patch } | { ok: false; message: string }) {
    refus = r.ok ? [] : [r.message];
    if (!r.ok) return;
    garderALEcran(id);
    if (!app.applyEcriture(r.patch)) return;
    repartitionOuverte = undefined;
    if (editingId === id) fermer();
  }

  /**
   * Un geste qui écrit un virement, dont la répartition se propose (#877) : rien n'est écrit avant la réponse. `ligne` :
   * l'opération d'où il part ; `lignes` : celles qui restent à l'écran ; `dit` : le virement ; `faire` : ce que le geste écrit ;
   * `panneau` : le geste vient du panneau de l'opération, où la question se pose tant qu'il est ouvert.
   */
  interface GesteVirement {
    ligne: string;
    lignes: string[];
    dit: string;
    faire: (l: Ledger) => Patch;
    panneau?: boolean;
  }
  let gesteVirement = $state.raw<GesteVirement | undefined>(undefined);
  const repartitionDuGeste = $derived(gesteVirement && transferGestureSplit(app.ledger, gesteVirement.faire(app.ledger), gesteVirement.ligne, app.asOf));

  /** La question se pose dans le panneau d'où part le geste ; refermé, sur la ligne de l'opération. */
  const questionAuPanneau = $derived(!!gesteVirement?.panneau && gesteVirement.ligne === editingId);

  // Plus rien à répondre, le virement étant écrit autrement : la question se ferme, et ne revient pas sans un geste (#877, point 8).
  $effect(() => {
    if (gesteVirement && !repartitionDuGeste) gesteVirement = undefined;
  });

  /** Montrer la répartition du virement que ce geste écrirait ; sans elle, l'écrire aussitôt, comme avant (#877, point 1). */
  function ecrireVirement(g: GesteVirement) {
    refus = [];
    gesteVirement = g;
    if (!repartitionDuGeste) laisserLeGeste(g);
  }
  /** « Laisser non affecté » : le virement s'écrit seul. */
  function laisserLeGeste(g: GesteVirement) {
    gesteVirement = undefined;
    for (const id of g.lignes) garderALEcran(id); // elle ne quitte pas l'écran : si elle se propose alors, sa proposition s'y lit (#435, point 2)
    app.applyPatch(g.faire(app.ledger));
  }
  /** « Valider la répartition » : le virement et sa répartition s'écrivent ensemble, ou rien avec le refus. */
  function repartirLeGeste(g: GesteVirement, choix: TransferSplitChoice) {
    const r = acceptTransferGesture(app.ledger, g.faire(app.ledger), g.ligne, app.asOf, choix);
    refus = r.ok ? [] : [r.message];
    if (!r.ok) return;
    for (const id of g.lignes) garderALEcran(id);
    if (!app.applyEcriture(r.patch)) return;
    gesteVirement = undefined;
    repartitionOuverte = undefined;
    if (editingId !== undefined && g.lignes.includes(editingId)) fermer();
  }

  /**
   * Les opérations sur lesquelles l'utilisateur vient d'agir sans quitter l'écran — désignées à la main
   * comme virement, ou devenues un ordre — : elles y restent, quel que soit le filtre d'affichage
   * (#435, points 2 et 4). Ne se conserve pas.
   */
  let restent = $state<Set<string>>(new Set());
  function garderALEcran(id: string) {
    if (!restent.has(id)) restent = new Set([...restent, id]);
  }

  /** Les champs de recherche, convertis en sélection par le cœur (#527) ; l'écran n'en lit que les montants saisis en texte. */
  const selection = $derived<AutomationSelection>(
    searchSelection({ ...sel, labelPattern: sel.textes, regex: sel.exacte, amountMin: inputToCents(sel.amountMin), amountMax: inputToCents(sel.amountMax) }),
  );

  /** Ce que la recherche retourne, sous le filtre et la période : la liste du cœur (#527), où restent les opérations sur lesquelles on vient d'agir (#435). */
  const matching = $derived(listedOperations(app.ledger, { filter, periodOnly, selection, today: app.asOf, alerts: alertes, unclassified: app.nonClassees, only: app.operationsDuGroupe?.ids, keep: ecrite && selected.has(ecrite) ? new Set([...restent, ecrite]) : restent }));
  /** Les répartitions qui se proposent parmi les opérations que montre « Non traitées », de la plus ancienne à la plus récente (#823, point 1). */
  const repartitionsMontrees = $derived.by(() => {
    if (filter !== 'untreated' || repartitions.size < 2) return [];
    const montrees = new Set(matching.map((o) => o.id));
    return [...repartitions.values()].filter((x) => montrees.has(x.operationId));
  });
  /**
   * La liste se coupait à 300 lignes sans le dire : après l'import de plusieurs années, on voyait
   * les 300 plus récentes et rien n'indiquait que le reste existait. On affiche par tranches, on
   * annonce combien il en reste, et le compteur de recherche rappelle toujours le total connu.
   */
  const PAGE = 300;
  let shown = $state(PAGE);
  const operations = $derived(matching.slice(0, shown));
  const selectionActive = $derived(Object.keys(selection).length > 0);

  /*
   * Les non traitées semblables (#990) : lues au cœur (#989), réunies dans la seule liste « Non traitées »,
   * sans critère de recherche, sans la case de la période ni la restriction du Bilan.
   */
  const reunies = $derived(filter === 'untreated' && !periodOnly && !selectionActive && !app.nonClassees && !app.operationsDuGroupe);
  /** La lecture des groupes, quoi que montre la liste : le panneau s'y réfère aussi (#1025). */
  const lecture = $derived(readSimilarGroups(app.ledger).flatMap((e) => (e.kind === 'group' ? [e] : [])));
  const groupesLus = $derived(reunies ? lecture : []);
  const groupeDe = $derived(new Map(groupesLus.flatMap((g) => g.operations.map((o) => [o.operationId, g] as const))));
  /**
   * Le groupe ouvert (#1025) : ses non traitées, sélectionnées en le frappant, ont leur ligne sous la sienne, tant que
   * l'une d'elles est sélectionnée. Son panneau est celui des opérations sélectionnées ; rien ne s'en conserve (I10).
   */
  let cleOuverte = $state<string | undefined>(undefined);
  const groupeOuvert = $derived(cleOuverte === undefined ? undefined : groupesLus.find((g) => g.key === cleOuverte && g.operations.some((o) => selected.has(o.operationId))));
  /** Le groupe dont toutes les opérations sélectionnées sont des non traitées, quel que soit le geste qui les a sélectionnées (D102). */
  const groupeDesChoisies = $derived.by(() => {
    if (choisies.length < 2) return undefined;
    return lecture.find((g) => {
      const siennes = new Set(g.operations.map((o) => o.operationId));
      return choisies.every((id) => siennes.has(id));
    });
  });
  /** La catégorie que l'utilisateur a choisie au panneau de plusieurs opérations ; gardée d'une case à l'autre tant qu'il reste ouvert. */
  let categorieChoisie = $state<string | undefined>(undefined);
  /** Celle du groupe ouvert, mise de côté à une seule cochée : elle ne revient que sur des opérations de ce groupe, jamais sur une sélection mêlée. */
  let categorieDeCote: string | undefined;
  /** Change à chaque ouverture d'un groupe : son panneau ne garde rien de ce que portait le précédent. */
  let ouverture = $state(0);
  // Avant le rendu : un groupe refermé ne se rouvre pas de lui-même, et le panneau suivant n'hérite pas de son choix.
  $effect.pre(() => {
    if (!groupeOuvert) {
      cleOuverte = undefined;
      categorieDeCote = undefined;
      if (choisies.length < 2) categorieChoisie = undefined;
    } else if (choisies.length < 2) {
      categorieDeCote = categorieChoisie ?? categorieDeCote;
      categorieChoisie = undefined;
    } else if (categorieChoisie !== undefined) {
      categorieDeCote = undefined;
    } else if (groupeDesChoisies && categorieDeCote !== undefined) {
      categorieChoisie = categorieDeCote;
    }
  });

  /** Ce que l'utilisateur choisit pour les semblables d'une opération (#991), sans rien écrire (I10) : garder l'automatisme, et les opérations qu'il retire. */
  const aucunChoix = () => ({ automatisme: false, retirees: new SvelteSet<string>() });
  let choixSemblables = $state(aucunChoix());
  let refusSemblables = $state('');

  /** Ce que la ligne d'une opération propose ne se cache pas dans un groupe (#990, point 1). */
  const porteUneProposition = (id: string) =>
    repartitions.has(id) || repartitionsEnDoute.has(id) || ordresProposes.has(id) || !!comptesProposes.get(id)?.length || pairesProposees.has(id) || memesProposees.has(id) || proposals.has(id);
  /** Une opération d'un groupe fermé garde aussi sa ligne le temps qu'on agit sur elle : sélectionnée seule, question posée, ou geste du rapport. */
  const sortie = (id: string) => porteUneProposition(id) || id === editingId || (sorties.has(id) && selected.has(id)) || id === gesteVirement?.ligne || id === operationDemandee;

  /** La liste telle qu'elle se montre : un groupe à la place de la première de ses opérations, les autres à la leur. */
  type Entree = { groupe: SimilarGroup & { key: string } } | { op: Operation; duGroupe?: boolean };
  const entrees = $derived.by(() => {
    const vus = new Set<string>();
    const liste: Entree[] = [];
    for (const op of operations) {
      const groupe = groupeDe.get(op.id);
      if (!groupe) liste.push({ op });
      else if (!vus.has(groupe.key)) {
        vus.add(groupe.key);
        liste.push({ groupe });
        // Sous lui, dans l'ordre de la lecture : toutes quand il est ouvert, celles dont la ligne reste quand il est fermé.
        const duGroupe = groupe.key === groupeOuvert?.key;
        for (const membre of groupe.operations) if (duGroupe || sortie(membre.operationId)) liste.push({ op: operationParId(membre.operationId), duGroupe });
      }
    }
    // En tête quand la recherche, l'affichage ou la tranche ne la montrent pas (#991).
    if (atteinte && choisies.includes(atteinte) && !liste.some((e) => 'op' in e && e.op.id === atteinte)) liste.unshift({ op: operationParId(atteinte) });
    return liste;
  });

  /** Frapper la ligne d'un groupe (#1025, point 1) : ses non traitées deviennent les seules sélectionnées ; ouvert, plus aucune ne l'est. */
  function basculerGroupe(g: SimilarGroup) {
    derniereTouchee = g.key;
    if (groupeOuvert?.key === g.key) {
      fermer();
    } else {
      panneauFlux = undefined;
      categorieChoisie = undefined;
      categorieDeCote = undefined;
      ouverture += 1;
      sorties = new Set();
      cleOuverte = g.key;
      selected = new Set(g.operations.map((o) => o.operationId));
      // Ses lignes aussi viennent au-dessus du panneau, autant que la sienne, montrée ensuite, y laisse de place.
      montrerHorsDuPanneau(g.operations.at(-1)!.operationId);
    }
    montrerHorsDuPanneau(g.key);
  }

  function retirerDuGeste(id: string) {
    refusSemblables = '';
    if (!choixSemblables.retirees.delete(id)) choixSemblables.retirees.add(id);
  }

  /** Ouvrir une semblable depuis le panneau d'une opération (#991) : le même panneau que depuis sa ligne, qui vient à l'écran. */
  async function ouvrirUneSemblable(o: AutomationProposalOperation) {
    selectionnerSeule(o.operationId);
    atteinte = o.operationId;
    await tick();
    montrerLaCible('data-operation', o.operationId);
  }

  /**
   * Ce que le geste de l'opération ouverte donne (#1054, point 1) : son classement au premier niveau dès que le panneau a
   * écrit sa division, « Ponctuelle » et le libellé s'ils ont changé depuis son ouverture. `undefined` quand il ne donne
   * rien, ou quand elle porte une ventilation qu'une action ne dit pas.
   */
  const geste = $derived.by((): AutomationAction | undefined => {
    if (!editingId || aLOuverture?.id !== editingId || level !== undefined) return undefined;
    const op = operationParId(editingId);
    if ((allocByOp.get(op.id) ?? []).some((a) => a.parentId || a.replenishment || a.date)) return undefined;
    const aGarder: AutomationAction = {};
    if (aLOuverture.divisee && op.state === 'locked') {
      const parts = partsMontrees(op, undefined);
      const classement = (p: SubOperationDraft) => ({
        ...(p.categoryId ? { categoryId: p.categoryId } : {}),
        ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}),
      });
      if (parts.length > 1) aGarder.allocation = parts.map((p) => ({ ...classement(p), share: p.share }));
      else if (parts[0]) {
        const { categoryId, tirelireId } = parts[0];
        if (categoryId) aGarder.categoryId = categoryId;
        // La tirelire que la catégorie propose ne se garde pas : l'automatisme la suit (D32).
        if (tirelireId && tirelireId !== (categoryId ? categoryTirelire(app.ledger, categoryId) : undefined)) aGarder.tirelireId = tirelireId;
      }
    }
    if (!!op.oneOff !== aLOuverture.oneOff) aGarder.oneOff = !!op.oneOff;
    if (op.userLabel !== undefined && op.userLabel !== aLOuverture.userLabel) aGarder.userLabel = op.userLabel;
    return Object.keys(aGarder).length ? aGarder : undefined;
  });
  const nommeSeulement = $derived(!!geste && neFaitQueNommer(geste));
  const verbe = $derived(nommeSeulement ? 'Nommer' : 'Classer');

  /** Les semblables de l'opération ouverte (#991), lues au cœur dès que le geste donne quelque chose ; rien quand le groupe n'a ni non traitée ni automatisme. */
  const semblables = $derived.by(() => {
    if (!editingId || !geste) return undefined;
    const lue = readSimilarTo(app.ledger, editingId);
    if (!lue.ok || !lue.group || (!lue.count && !lue.group.automation)) return undefined;
    return { ...lue.group, operations: lue.operations, count: lue.count, total: lue.total };
  });

  /**
   * Ce que le bouton demande (#1054, point 3) : le geste d'opérations désignées, sur les semblables non retirées, ou sur
   * l'opération ouverte quand il n'en reste aucune.
   */
  const demandeSemblables = $derived.by((): (OperationsActionRequest & { restantes: number; automatismeSeul: boolean }) | undefined => {
    const g = semblables;
    if (!g || !geste || !editingId) return undefined;
    const { retirees, automatisme } = choixSemblables;
    const restantes = g.operations.map((o) => o.operationId).filter((id) => !retirees.has(id));
    const classe = !!(geste.categoryId || geste.tirelireId || geste.allocation);
    return {
      operationIds: restantes.length ? restantes : [editingId],
      action: { ...geste, state: classe ? 'lock' : 'none' },
      // Sans semblable, le geste n'est que l'automatisme : son bouton le garde, sans case.
      withAutomation: !!g.automation && (automatisme || !g.count),
      restantes: restantes.length,
      automatismeSeul: !g.count,
    };
  });
  /** Ce que le geste changerait, ou pourquoi le cœur le refuse, refait à chaque changement ; rien n'est écrit. */
  const propositionSemblables = $derived.by(() => {
    const d = demandeSemblables;
    if (!d) return undefined;
    // Toutes retirées et la case décochée : le bouton n'a rien à écrire, pas même à l'opération ouverte.
    if (!d.restantes && !d.withAutomation) return { ok: false as const, message: `Il ne reste aucune opération à ${verbe.toLowerCase()}.` };
    return applyToOperations(app.ledger, d);
  });
  const classees = $derived(new Map(propositionSemblables?.ok ? propositionSemblables.classified.map((c) => [c.operationId, c]) : []));
  /** Ce que l'automatisme gardé posera, dans les mots du cœur (point 5) ; rien tant qu'il n'est pas gardé. */
  const effetGarde = $derived(propositionSemblables?.ok ? propositionSemblables.automation?.effect : undefined);

  /** Les opérations présentes que l'automatisme du groupe retient (#1073, point 8) ; lues au cœur quand elles se montrent. */
  const retenues = $derived.by(() => {
    if (!editingId || !demandeSemblables?.withAutomation) return [];
    const lue = readGatheringAutomation(app.ledger, [editingId]);
    return lue.ok && lue.automation ? lue.retained : [];
  });

  /** Le bouton du geste : le nombre d'opérations que sa proposition change, et l'automatisme qu'il enregistre (#1073, points 9 et 10). */
  const classerDit = $derived.by(() => {
    const d = demandeSemblables;
    if (d?.withAutomation && !d.restantes) return 'Enregistrer l’automatisme';
    const n = propositionSemblables?.ok ? propositionSemblables.classified.length : (d?.restantes ?? 0);
    return `${n === 1 ? `${verbe} l’opération` : `${verbe} les ${n} opérations`}${d?.withAutomation ? etEnregistrer : ''}`;
  });

  /** Le geste écrit la proposition montrée, ou rien (#989, point 4). */
  function classerSemblables() {
    const demande = demandeSemblables;
    const vu = propositionSemblables;
    if (!demande || !vu?.ok) return;
    refusSemblables = '';
    const { categoryId } = demande.action;
    const categorie = categoryId ? categoryName(categoryId) : undefined;
    const nomme = nommeSeulement;
    const r = app.appliquerAuxOperations(demande, vu);
    if (!r) return;
    if (!r.ok) {
      refusSemblables = r.message;
      return;
    }
    const n = r.classified.length;
    const autres = r.others.length;
    const fait = `${nomme ? 'nommée' : 'classée'}${n > 1 ? 's' : ''}${categorie ? ` dans « ${categorie} »` : ''}`;
    saved = [
      demande.automatismeSeul ? '' : `${n} opération${n > 1 ? 's' : ''} ${fait}.`,
      r.automation ? automatismeDit(r.automation.says, autres, nomme) : '',
    ]
      .filter(Boolean)
      .join(' ');
    fermer();
  }
  const totalOps = $derived(alive(app.ledger.operations).length);
  const nbProposes = $derived(automatismesProposes().length);
  const untreatedCount = $derived(alertes.find((a) => a.code === 'untreatedOperations')?.count ?? 0);
  // Changer de critère repart de la première tranche : sinon on hérite du « voir plus » d'avant.
  $effect(() => {
    void selection;
    void filter;
    void periodOnly;
    void app.nonClassees;
    void app.operationsDuGroupe;
    shown = PAGE;
  });
  onMount(() => {
    if (operationDemandee === undefined) return;
    if (!matching.some((o) => o.id === operationDemandee)) filter = 'all';
    // Après l'effet ci-dessus, qui repart de la première tranche.
    void tick().then(async () => {
      shown = Math.max(PAGE, matching.findIndex((o) => o.id === operationDemandee) + 1);
      await tick();
      montrerLaCible('data-operation', operationDemandee);
    });
  });

  const accountName = (id: string | undefined) => accounts.find((a) => a.id === id)?.name ?? '?';
  const tirelireName = (id: string | undefined) => tirelires.find((e) => e.id === id)?.name;
  const categoryName = (id: string | undefined) => categories.find((c) => c.id === id)?.name;
  const flowName = (id: string | undefined) => flows.find((f) => f.id === id)?.name;

  /** Ce qu'une opération reprend (D88), et l'écart de montant entre les deux. */
  function repriseText(op: Operation): string {
    if (croisees.has(op.id)) return '';
    const r = resumptionOf(app.ledger, op);
    if (!r) return '';
    if (r.season) return `rejoint la saison « ${r.flow?.name ?? '?'}, ${r.season.label} »`;
    const quoi = r.operation ? `${r.operation.origin === 'imported' ? 'l’opération importée' : 'la saisie'} « ${shownLabel(r.operation)} » du ${shortDate(r.date)}` : `« ${r.flow?.name ?? '?'} » prévu le ${shortDate(r.date)}`;
    // Une opération importée d'une autre source garde ce qu'elle reprenait (#577) : la ligne le dit à la suite.
    const suite = r.operation?.origin === 'imported' ? repriseText(r.operation) : '';
    return `rapprochée de ${quoi} · écart ${r.gap === 0 ? 'nul' : money(r.gap)}${suite ? `, elle-même ${suite}` : ''}`;
  }

  /** Ce que propose un flux : l'occurrence qu'il reconnaît, ou la saisie qui la corrige déjà. */
  function propositionText(p: MatchProposal): string {
    if (p.season) return `la saison « ${flowName(p.flowId)}, ${p.season.label} »`;
    const quoi = `« ${flowName(p.flowId)} » prévu le ${shortDate(p.expectedDate)}`;
    return p.resumedOperationId ? `la saisie qui corrige ${quoi}` : quoi;
  }

  /** Celles qu'un groupe de semblables a laissées sortir : elles gardent leur ligne tant qu'elles sont sélectionnées. */
  let sorties = $state<Set<string>>(new Set());

  /** Frapper une ligne, ou ouvrir une opération d'ailleurs : elle devient la seule sélectionnée (#1024, point 1). */
  function selectionnerSeule(id: string) {
    derniereTouchee = id;
    sorties = new Set([id]);
    selected = new Set([id]);
    montrerHorsDuPanneau(id);
  }
  /** La ligne de la seule opération sélectionnée la désélectionne. */
  function frapper(id: string) {
    if (editingId !== id) return selectionnerSeule(id);
    fermer();
    const la = ligneRestante(id);
    montrerHorsDuPanneau(la);
    // Sa ligne s'en va avec le groupe qui se referme : le focus passe à celle du groupe.
    if (la !== id) allerALaLigne(la);
  }
  /** Plus aucune opération sélectionnée : le panneau se ferme. */
  function fermer() {
    selected = new Set();
  }

  /** Au clavier : de la ligne au panneau, et du panneau à la ligne d'où l'on vient, sans traverser le reste de la liste. */
  let derniereTouchee: string | undefined;
  /** Où revenir : la ligne de cette opération ou de ce groupe ; à défaut, celle du groupe fermé qui réunit l'opération. */
  function ligneRestante(id: string): string {
    const g = groupeDe.get(id);
    return g && g.key !== groupeOuvert?.key && !sortie(id) ? g.key : id;
  }
  function allerAuPanneau() {
    document.querySelector<HTMLElement>('.panneau-selection button')?.focus();
  }
  function allerALaLigne(id = derniereTouchee) {
    const lignes = [...document.querySelectorAll<HTMLElement>('main [data-operation], main [data-groupe]')];
    const ligne = lignes.find((e) => (e.dataset['operation'] ?? e.dataset['groupe']) === id) ?? lignes.find((e) => selected.has(e.dataset['operation'] ?? ''));
    (ligne?.matches('button') ? ligne : (ligne ?? document.querySelector('.liste-operations'))?.querySelector<HTMLElement>('button'))?.focus();
  }
  function fermerDepuisLePanneau() {
    fermer();
    allerALaLigne(derniereTouchee && ligneRestante(derniereTouchee));
  }

  /*
   * Quand les opérations sélectionnées changent : un seul panneau à la fois, le formulaire de la recherche se referme sans
   * rien perdre, et celui d'une opération repart de ce qu'elle porte. Avant le rendu : il ne montre jamais l'état d'une autre.
   */
  const cleDeSelection = $derived(choisies.join(' '));
  /** Le champ « Libellé » du panneau (#1038) : son texte, `undefined` tant qu'il est fermé. */
  let renommage = $state<string | undefined>(undefined);
  $effect.pre(() => {
    void cleDeSelection;
    untrack(() => {
      renommage = undefined;
      if (ecrite && !selected.has(ecrite)) ecrite = undefined;
      if (atteinte && !selected.has(atteinte)) atteinte = undefined;
      if (!choisies.length) {
        if (panneauFlux && !bulkOpen) panneauFlux = undefined;
        if (criteresMasques) sel = criteresMasques;
        criteresMasques = undefined;
        return;
      }
      if (modification) criteresMasques ??= $state.snapshot(sel);
      bulkOpen = false;
      panneauFlux = undefined;
      saved = '';
      refus = [];
      if (editingId !== undefined) preparer(operationParId(editingId));
    });
  });

  function preparer(op: Operation) {
    openLevel(op, undefined);
    newCategory = '';
    oneOff = !!op.oneOff;
    aLOuverture = { id: op.id, oneOff: !!op.oneOff, userLabel: op.userLabel, divisee: false };
    choixSemblables = aucunChoix();
    refusSemblables = '';
  }

  /** Ouvre la division d'un niveau : celle de l'opération (`undefined`) ou d'une sous-opération. */
  function openLevel(op: Operation, parentId: string | undefined) {
    level = parentId;
    const existing = partsMontrees(op, parentId);
    lines = existing.length
      ? existing.map((a) => ({
          ...(a.id ? { id: a.id } : {}),
          categoryId: a.categoryId ?? '',
          tirelireId: a.tirelireId ?? '',
          kind: a.share.kind,
          value: a.share.kind === 'fixed' ? centsToInput(a.share.amount) : a.share.kind === 'percent' ? String(a.share.pct) : '',
          replenishment: a.replenishment ?? '',
          date: a.date ?? '',
        }))
      // Toute division a par défaut une ligne unique variable, qui prend l'intégralité du montant.
      : [{ categoryId: '', tirelireId: '', kind: 'variable' as const, value: '', replenishment: '' as const, date: '' }];
    error = '';
  }

  /** Les sous-opérations que contient un niveau. */
  function division(op: Operation, parentId: string | undefined): SubOperation[] {
    return (allocByOp.get(op.id) ?? []).filter((a) => (a.parentId ?? undefined) === parentId);
  }

  /** Les parts que montre l'éditeur d'un niveau (au cœur) : la répartition d'un virement se corrige depuis l'une ou l'autre de ses lignes (#857). */
  function partsMontrees(op: Operation, parentId: string | undefined): SubOperationDraft[] {
    return divisionLevel(app.ledger, op.id, parentId)?.parts ?? [];
  }

  /** Les niveaux qui mènent au niveau ouvert, du premier sous l'opération jusqu'à lui (au cœur). */
  function levelChain(op: Operation): SubOperation[] {
    return divisionLevel(app.ledger, op.id, level)?.chain ?? [];
  }

  /** Montant du niveau ouvert : celui de l'opération, ou de la sous-opération qu'on divise (au cœur, #527). */
  function levelAmount(op: Operation): number {
    return divisionLevel(app.ledger, op.id, level)?.amount ?? 0;
  }

  /** Ce qui vaut pour le niveau ouvert, pris du niveau qui le contient, de proche en proche (au cœur). */
  function inherited(op: Operation): { categoryId?: string; tirelireId?: string } {
    return divisionLevel(app.ledger, op.id, level)?.inherited ?? {};
  }

  /** Décrit un niveau : son montant et ce qui vaut pour lui. */
  function describe(s: SubOperation, op: Operation): string {
    const amount = subOperationAmount(op, allocByOp.get(op.id) ?? [], s.id) ?? 0;
    return [money(amount), categoryName(s.categoryId), tirelireName(s.tirelireId)].filter(Boolean).join(' · ');
  }

  /** La division saisie diffère-t-elle de celle qui est enregistrée ? */
  function dirty(op: Operation): boolean {
    const stored = partsMontrees(op, level);
    const typed = drafts();
    if (stored.length === 0) return !(typed.length === 1 && typed[0]!.share.kind === 'variable' && !typed[0]!.categoryId && !typed[0]!.tirelireId);
    if (stored.length !== typed.length) return true;
    return typed.some((d, i) => {
      const a = stored[i]!;
      return d.id !== a.id || (d.categoryId ?? '') !== (a.categoryId ?? '') || (d.tirelireId ?? '') !== (a.tirelireId ?? '') || (d.replenishment ?? '') !== (a.replenishment ?? '') || JSON.stringify(d.share) !== JSON.stringify(a.share);
    });
  }

  /** Diviser une sous-opération enregistrée : on ouvre son niveau, sans rien écrire. */
  function divide(op: Operation, id: string) {
    if (dirty(op)) {
      error = 'Enregistrez d’abord cette division, puis divisez la part.';
      return;
    }
    openLevel(op, id);
  }

  /** Revenir au niveau qui contient celui qu'on divise. */
  function up(op: Operation) {
    if (dirty(op)) {
      error = 'Enregistrez d’abord cette division avant de remonter.';
      return;
    }
    const parent = (allocByOp.get(op.id) ?? []).find((x) => x.id === level)?.parentId;
    openLevel(op, parent);
  }

  /** Lignes comptées d'une opération : ce qui ne se divise plus, avec ce qui vaut pour lui. */
  function counted(op: Operation) {
    return (lignesLues.get(op.id) ?? []).filter((l) => l.categoryId || l.tirelireId);
  }

  function addLine(op: Operation) {
    // Ajouter une ligne réduit d'autant la ligne variable ; s'il n'y en a pas, la nouvelle l'est.
    const hasVariable = lines.some((l) => l.kind === 'variable');
    lines.push(
      hasVariable
        ? { categoryId: '', tirelireId: '', kind: 'fixed', value: centsToInput(rest(op)), replenishment: '', date: '' }
        : { categoryId: '', tirelireId: '', kind: 'variable', value: '', replenishment: '', date: '' },
    );
  }

  /** Parts saisies, converties pour le cœur. */
  function drafts(): SubOperationDraft[] {
    return lines.map((l) => ({
      ...(l.id ? { id: l.id } : {}),
      ...(l.categoryId ? { categoryId: l.categoryId } : {}),
      ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}),
      ...(l.replenishment ? { replenishment: l.replenishment } : {}),
      ...(l.date ? { date: l.date } : {}),
      share:
        l.kind === 'fixed'
          ? ({ kind: 'fixed', amount: inputToCents(l.value) ?? 0 } as const)
          : l.kind === 'percent'
            ? ({ kind: 'percent', pct: Number(l.value.replace(',', '.')) || 0 } as const)
            : ({ kind: 'variable' } as const),
    }));
  }

  /** Ce que valent les parts saisies sur le niveau ouvert : chacune, la part variable (D27), le non affecté (au cœur, #527). */
  function montants(op: Operation) {
    return draftAmounts(levelAmount(op), drafts());
  }

  /** Ce que prendrait la part variable en l'état de la saisie (D27). */
  function rest(op: Operation): number {
    return montants(op).variableRest;
  }

  /** Ce que les lignes laissent du montant, de signe contraire à celui de l'opération quand elles le dépassent. */
  const nonAffecte = (op: Operation) => montants(op).unallocated;

  function lineAmount(op: Operation, l: LineForm): number {
    return montants(op).amounts[lines.indexOf(l)] ?? 0;
  }

  /** La tirelire que la catégorie choisie propose, remplie d'avance si la part n'en a pas (D32). */
  function onCategory(i: number) {
    const t = categoryTirelire(app.ledger, lines[i]!.categoryId);
    if (t && !lines[i]!.tirelireId) lines[i]!.tirelireId = t;
  }

  /**
   * Compose par le cœur la division du niveau ouvert, telle que le panneau la montre, et l'écrit ;
   * l'opération se verrouille (#527, D22). Refusée, rien ne s'écrit et le panneau dit pourquoi.
   */
  function ecrireDivision(op: Operation, newCategoryName: string): boolean {
    error = '';
    refusSemblables = '';
    const r = saveDivision(app.ledger, op.id, drafts(), {
      oneOff,
      ...(level !== undefined ? { level } : {}),
      newCategory: newCategoryName,
    });
    if (!r.ok) {
      error = r.message;
      return false;
    }
    if (!app.applyEcriture(r.ecriture)) return false;
    ecrite = op.id;
    if (aLOuverture?.id === op.id) aLOuverture.divisee = true;
    return true;
  }

  /** Un choix fermé écrit aussitôt ; le panneau reste ouvert au même niveau (#81). Un champ libre attend « Enregistrer ». */
  function choisir(op: Operation) {
    if (ecrireDivision(op, '')) openLevel(op, level);
  }

  /**
   * Accepter la catégorie proposée, d'après les classements ou la banque (#992 ; #487, point 17) : ce qu'écrit le choix de cette catégorie
   * dans la liste de la première ligne, ce que les lignes portent d'autre n'étant pas enregistré.
   */
  function accepterCategorie(op: Operation, categoryId: string) {
    openLevel(op, undefined);
    lines[0]!.categoryId = categoryId;
    onCategory(0);
    choisir(op);
  }

  /** « Enregistrer » : avec la catégorie nouvelle ; au premier niveau, le panneau se referme, sauf quand les semblables s'y proposent (#991). */
  function save(op: Operation) {
    if (!ecrireDivision(op, newCategory)) return;
    if (level === undefined) {
      if (!semblables) {
        fermer();
        return;
      }
      newCategory = '';
    }
    openLevel(op, level);
  }

  function toggle(id: string) {
    derniereTouchee = id;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
    const la = ligneRestante(id);
    montrerHorsDuPanneau(la);
    if (la !== id) allerALaLigne(la);
  }

  function selectAllVisible() {
    sorties = new Set();
    selected = new Set(matching.map((o) => o.id));
  }

  /** Un geste : ne garder cochées que les opérations que la liste montre. */
  function retirerHorsListe() {
    selected = new Set([...selected].filter((id) => affichees.has(id)));
  }

  /** Ce que vise le formulaire de la recherche : tout ce qu'elle retourne. */
  const targets = $derived(matching.map((o) => o.id));

  /** Les opérations dont la liste porte la ligne à cet instant, tranche comprise ; celles d'un groupe affiché le sont (#990). */
  const affichees = $derived(new Set(entrees.flatMap((e) => ('op' in e ? [e.op.id] : e.groupe.operations.map((x) => x.operationId)))));
  /** Les opérations sélectionnées dont la ligne n'est pas affichée : sorties du filtre, ou dans la tranche suivante (D26, D36 ; principe 4). */
  const horsListe = $derived(choisies.filter((id) => !affichees.has(id)).length);
  /** Les opérations que « Tout cocher » cocherait et que la liste n'affiche pas encore. */
  const nbAffichees = $derived(matching.filter((o) => affichees.has(o.id)).length);
  const pasEncoreAffichees = $derived(matching.length - nbAffichees);
  /** Les lignes de la liste d'état « non traitée » qui n'ont pas cet état : elles s'y trouvent par une proposition (#435, #488). */
  const parProposition = $derived(filter === 'untreated' ? matching.filter((o) => o.state !== 'untreated').length : 0);

  /** Action de l'aperçu et de l'application : les mêmes champs qu'un automatisme, plus Déverrouiller. */
  function bulkActionValue() {
    return {
      ...(bulkCategory ? { categoryId: bulkCategory } : {}),
      ...(bulkTirelire ? { tirelireId: bulkTirelire } : {}),
      ...(bulkOneOff ? { oneOff: bulkOneOff === 'yes' } : {}),
      state: bulkState,
    };
  }

  /*
   * Ce qu'une action peut faire à la place d'un classement (#445, point 6 ; #637 ; #457, point 3), pour ce que la recherche
   * retourne — `PanneauPlusieurs` a les siens, pour les opérations sélectionnées ; rien ne s'écrit avant « Appliquer » (I10).
   * Sans critère de recherche, rien n'est désigné : le formulaire ne parle pas d'un nouveau flux.
   */
  const bulkFlux = $derived(bulkOpen && !modification ? bulkOfferedFlows(app.ledger, targets) : { flows: [] as PlannedFlow[] });
  const deLaRecherche = new GestesGroupes({ ouvert: () => bulkOpen && !modification, ids: () => targets, flux: () => bulkFlux.flows, designees: () => selectionActive });
  // Aucune cible concernée, ou un projet sans flux : le formulaire ne parle pas de la reprise (U1, U5).
  const bulkRefus = $derived(bulkOccurrenceRefusalMessage(bulkFlux.refusal));
  const fluxRefus = $derived(flowTargetsRefusalMessage(deLaRecherche.nouveauFlux.refusal));

  /** Aperçu obligatoire (D26) : ce que l'action changerait, avant de l'appliquer. */
  const bulkPreview = $derived(
    !bulkOpen || modification || deLaRecherche.seul ? [] : apercuGroupe(app.ledger, targets, bulkActionValue()).map((p) => ({
      label: p.label,
      from: stateLabel(p.before),
      to: stateLabel(p.after),
      repartition: p.repartition ? [p.repartition.text, p.repartition.note].filter(Boolean).join('. ') : '',
    })),
  );

  function fermerLaRecherche() {
    bulkOpen = false;
    deLaRecherche.compte = '';
  }

  /** Le geste fait : ce qu'il visait se referme. */
  function gesteFait() {
    bulkOpen = false;
    fermer();
  }

  /** « Appliquer » avec un compte choisi : les virements que montre l'aperçu, cochés, et eux seuls (#637). */
  function appliquerLesVirements(g: GestesGroupes) {
    const { virements, reponse, aConfirmer: n } = g;
    if (!virements || g.enAttente) return;
    const { distributed } = virements;
    const reparties = distributed && reponse === 'repartir' ? distributed : undefined;
    refus = reparties && !reparties.ok ? [`${reparties.message} Rien n’a été écrit.`] : [];
    if (refus.length) return;
    const nom = virements.accountName;
    if (n > 20 && !confirm(`Confirmer ${n} virements avec « ${nom} » ?`)) return;
    const confirmes = virements.lines.filter((l) => !g.retirees.has(l.operationId)).map((l) => l.operationId);
    const patch = reparties?.ok ? reparties.patch : virements.patch;
    restent = new Set([...restent, ...confirmes]);
    if (!app.applyPatch(patch)) return;
    // Confirmée ici, fût-ce avec un autre compte, une opération n'attend plus la réponse de sa ligne.
    if (gesteVirement?.lignes.some((id) => confirmes.includes(id))) gesteVirement = undefined;
    saved = `${n} virement(s) confirmé(s) avec « ${nom} ».`;
    g.compte = g.reponse = '';
    gesteFait();
  }

  /**
   * « Appliquer » avec un flux choisi : les reprises que montre l'aperçu, et elles seules — ni
   * catégorie, ni tirelire, ni état (#445, point 6). Les opérations reprises restent à l'écran, quel que
   * soit le filtre d'affichage : leur ligne dit ce qu'elles reprennent (point 7).
   */
  function appliquerLesReprises(g: GestesGroupes) {
    const n = g.reprises.filter((r) => r.occurrence).length;
    const nom = flowName(g.fluxChoisi);
    if (n > 20 && !confirm(`Rapprocher ${n} opérations de « ${nom} » ?`)) return;
    const patch = applyBulkOccurrence(app.ledger, g.ids, g.fluxChoisi, g.reprises);
    restent = new Set([...restent, ...patch.operations.map((o) => o.id)]);
    if (!appliquer(patch)) return;
    const faites = n - (patch.refus?.length ?? 0);
    saved = `${faites} opération${faites > 1 ? 's rapprochées' : ' rapprochée'} de « ${nom} ».`;
    g.flux = '';
    gesteFait();
  }

  const appliquerLeGeste = (g: GestesGroupes) => (g.compteChoisi ? appliquerLesVirements(g) : appliquerLesReprises(g));

  /** « Appliquer maintenant », du formulaire de la recherche. */
  function applyBulk() {
    if (deLaRecherche.seul) return appliquerLeGeste(deLaRecherche);
    const n = targets.length;
    if (n > 20 && !confirm(`Appliquer à ${n} opérations ?`)) return;
    const patch = applyBulkAction(app.ledger, targets, bulkActionValue());
    if (!app.applyPatch(patch)) return;
    saved = `${n - (patch.protegees?.length ?? 0)} opération(s) modifiée(s).`;
    gesteFait();
  }

  /** « Supprimer les N opérations », comme « Supprimer » d'une seule ; un réimport fait revenir celles d'un relevé. */
  function supprimerLesSelectionnees() {
    const n = choisies.length;
    const importees = choisies.some((id) => operationParId(id).origin === 'imported');
    if (!supprimerOperations(choisies, `Supprimer les ${n} opérations ?${importees ? ' (un réimport fera revenir celles d’un relevé)' : ''}`, true)) return;
    saved = `${n} opérations supprimées.`;
    fermer();
  }

  /**
   * Enregistrer la recherche et ses actions comme automatisme (D39) : la sélection part telle
   * quelle, sans inférence — c'est ce que l'utilisateur vient d'écrire. Jamais avec une reprise (D24 ;
   * #445, point 6).
   */
  function saveAutomation() {
    if (deLaRecherche.seul) return;
    const r = automationFromSearch(app.ledger, selection, bulkActionValue(), automationName);
    if (!r.ok) {
      error = r.message;
      return;
    }
    // Un automatisme s'applique dès qu'il existe : il n'attend pas le prochain import.
    if (!app.applyEcriture(r.ecriture)) return;
    saved = `Automatisme enregistré · ${r.touched} opération${r.touched > 1 ? 's classées' : ' classée'}.`;
    automationName = '';
    bulkOpen = false;
  }

  /** La recherche remplie de la sélection d'un automatisme, telle quelle. */
  function remplirLaRecherche(s: AutomationSelection) {
    app.nonClassees = app.operationsDuGroupe = undefined;
    const { texts, exact } = readLabelSearch(s.labelPattern);
    sel = { textes: texts.length ? texts : [''], exacte: exact, accountId: s.accountId ?? '', amountMin: centsToInput(s.amountMin), amountMax: centsToInput(s.amountMax), dateFrom: s.dateFrom ?? '', dateTo: s.dateTo ?? '' };
  }

  /**
   * « Chercher ces opérations » (#1018, point 4) : la liste montre ce que l'automatisme retient, et elles seules ; les
   * opérations sélectionnées le restent, et rien ne s'écrit.
   */
  function chercherCesOperations(s: AutomationSelection) {
    remplirLaRecherche(s);
    searchOpen = true;
    filter = 'all';
    periodOnly = false;
    restent = new Set();
    atteinte = undefined;
  }

  /**
   * « Modifier » un automatisme, proposé (#537, point 8) ou enregistré, et « Nouvel automatisme » (#1013) : la recherche et les
   * actions en sont remplies, l'aperçu ouvert.
   */
  const aModifier = app.automatismeAModifier;
  if (aModifier) {
    app.automatismeAModifier = undefined;
    const { selection: s, action, existant } = aModifier;
    const nouveau = !Object.keys(s).length;
    // Un automatisme proposé se lit parmi les non traitées ; pour les deux autres, la liste montre tout ce qu'il retient.
    filter = existant || nouveau ? 'all' : 'untreated';
    remplirLaRecherche(s);
    bulkCategory = action.categoryId ?? '';
    bulkTirelire = action.tirelireId ?? '';
    bulkOneOff = action.oneOff === undefined ? '' : action.oneOff ? 'yes' : 'no';
    // Un état absent ne fait rien, comme « Ne rien faire » (D23).
    bulkState = action.state ?? (existant ? 'none' : nouveau ? 'lock' : 'reconcile');
    automationName = existant?.name ?? '';
    modification = existant;
    bulkOpen = !existant;
    if (existant) onMount(() => montrerLaCible('data-modification', existant.automation.id));
  }

  /** Ce que le formulaire demande de l'automatisme (#1013) ; ses parts et son libellé, que le formulaire ne porte pas, sont gardés par le cœur. */
  const demandeModification = $derived.by(() => {
    if (!modification) return undefined;
    const { categoryId, tirelireId, ...reste } = bulkActionValue();
    const action = modification.automation.action.allocation ? reste : { ...reste, ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}) };
    return { automationId: modification.automation.id, selection, action, name: automationName };
  });
  /** L'aperçu de la modification, relu à chaque changement ; rien n'est écrit. */
  const apercuModification = $derived(demandeModification && !choisies.length ? editAutomation($state.snapshot(app.ledger) as Ledger, demandeModification) : undefined);
  // Un critère ou un champ changé : le refus d'avant ne vaut plus.
  $effect.pre(() => {
    void demandeModification;
    refusModification = '';
  });

  /** Ce que l'automatisme retiendra et posera, quand cela change : aucune opération peut n'en changer, la règle si. */
  const regleModifiee = $derived.by(() => {
    if (!apercuModification?.ok) return [];
    const { previous, automation } = apercuModification;
    const change = (verbe: string, lire: (a: typeof previous) => string) => {
      const [avant, apres] = [lire(previous), lire(automation)];
      return avant === apres ? [] : [`Il ${verbe} : ${apres}, au lieu de : ${avant}.`];
    };
    return [
      ...change('retiendra', (a) => selectionEnClair(a.selection, app.ledger.accounts).text),
      ...change('posera', (a) => automationEffect(app.ledger, a.action)),
    ];
  });

  /** « Enregistrer les modifications » : ce que montre l'aperçu, ou rien, en le disant. La recherche garde ses critères. */
  function enregistrerLaModification() {
    const demande = demandeModification;
    const vu = apercuModification;
    if (!demande || !vu?.ok) return;
    if (vu.message) {
      refusModification = `${vu.message} Rien n’a été écrit.`;
      return;
    }
    let r: ReturnType<typeof app.modifierUnAutomatisme>;
    try {
      r = app.modifierUnAutomatisme(demande, vu);
    } catch (err) {
      refusModification = `Rien n’a été écrit, l’automatisme n’a pas changé : ${err instanceof Error ? err.message : String(err)}`;
      return;
    }
    if (!r?.ok) {
      refusModification = r?.message ?? `Rien n’a été écrit. ${app.avisVentilation ?? ''}`;
      return;
    }
    const n = r.changes.length;
    saved = `Automatisme modifié : ${r.selection}. ${n} opération${n > 1 ? 's ont' : ' a'} changé.`;
    modification = undefined;
    bulkCategory = bulkTirelire = bulkOneOff = automationName = '';
    bulkState = 'lock';
  }

  /** « Annuler » : rien n'est écrit, et l'on revient à l'automatisme. */
  function annulerLaModification() {
    app.automatismeAMontrer = modification?.automation.id;
    app.rejoindreEcran('automations');
  }

  /** « Classée par l'automatisme » (#1013) : l'écran Automatismes, sur lui. */
  function allerALAutomatisme(id: string) {
    app.automatismeAMontrer = id;
    app.go('automations');
  }

  let champsDuLibelle = $state<HTMLElement>();
  /** Un champ du libellé de plus ou de moins ; le clavier reste dans ces champs. */
  async function changerLesTextes(textes: string[], champ: number) {
    sel.textes = textes;
    await tick();
    champsDuLibelle?.querySelectorAll('input')[champ]?.focus();
  }

  function resetSearch() {
    sel = sansCritere();
    autresOuverts = false;
  }

  function acceptMatch(p: MatchProposal) {
    appliquer(applyMatch(app.ledger, p));
    fermer();
  }

  /** Désigner un virement est une modification manuelle : elle verrouille (D22), et s'apparie à l'autre côté s'il est seul candidat (#488, point 4). */
  function markTransfer(op: Operation, liste: HTMLSelectElement) {
    const accountId = liste.value;
    if (!accountId) return;
    liste.value = ''; // fermer le panneau, puis choisir le même compte, reste un choix
    ecrireVirement({ ligne: op.id, lignes: [op.id], dit: `Virement ${op.amount > 0 ? 'depuis' : 'vers'} ${accountName(accountId)}`, faire: (l) => designateTransfer(l, op.id, accountId), panneau: true });
  }

  /** « Virement depuis … » : l'utilisateur lève le doute, l'opération est désignée et se verrouille (#533, point 5 ; D22). Elle reste à l'écran. */
  function confirmerCompte(op: Operation, c: { accountId: string; accountName: string; direction: string }) {
    ecrireVirement({ ligne: op.id, lignes: [op.id], dit: `Virement ${c.direction} ${c.accountName}`, faire: (l) => confirmTransferAccount(l, op.id, c.accountId) });
  }

  /** « Apparier » : les deux côtés se lient et se verrouillent (#488, point 3 ; D22). Ils restent à l'écran. `op` : la ligne d'où part le geste. */
  function apparier(p: TransferPairProposalAlert, op: Operation, autre: { label: string; date: string; accountId: string }) {
    ecrireVirement({ ligne: op.id, lignes: [p.debitId, p.creditId], dit: `Virement ${op.amount > 0 ? 'depuis' : 'vers'} ${accountName(autre.accountId)}, apparié à « ${autre.label} » du ${shortDate(autre.date)}`, faire: (l) => acceptInternalTransfer(l, { debitId: p.debitId, creditId: p.creditId }) });
  }

  /** « Même opération » : l'une rapproche l'autre et compte à sa place (#578, point 5) ; `gardee` porte le classement gardé, quand il faut choisir. Les deux restent à l'écran. */
  function memeOperation(p: SamePairProposalAlert, gardee?: string) {
    garderALEcran(p.firstId);
    garderALEcran(p.secondId);
    const r = acceptSamePair(app.ledger, p.firstId, p.secondId, gardee);
    if (r.ok) appliquer(r.patch);
    else refus = [r.message];
  }

  /** Les paires évidentes cochées, d'un seul geste (#578, point 12) ; une paire décochée reste proposée. */
  function accepterEvidentes() {
    const paires = evidentesCochees.map((p): [string, string] => [p.firstId, p.secondId]);
    for (const id of paires.flat()) garderALEcran(id);
    const r = acceptSamePairs(app.ledger, paires);
    if (r.ok) appliquer(r.patch);
    else refus = [r.message];
  }

  /** « Deux opérations différentes » : la paire ne se propose plus, ni ici ni sur une autre instance (#578, point 7). */
  function operationsDifferentes(p: SamePairProposalAlert) {
    app.applyPatch(refuseSamePair(app.ledger, p.firstId, p.secondId));
  }

  /** Ce qui classe une opération d'une paire : son virement et sa ventilation. */
  function classementText(o: SamePairOperation): string {
    const parts = o.parts.map((l) => [categoryName(l.categoryId), tirelireName(l.tirelireId), o.parts.length > 1 ? money(l.amount) : ''].filter(Boolean).join(' / '));
    return [o.transferAccountId ? `→ ${accountName(o.transferAccountId)}` : '', parts.join(' + ')].filter(Boolean).join(' · ') || 'sans catégorie ni tirelire';
  }

  /**
   * L'opération reprend l'occurrence choisie (#445, point 7) : comme une proposition acceptée de ce
   * flux à cette date, et verrouillée (D22). Elle reste à l'écran, quel que soit le filtre d'affichage :
   * sa ligne dit aussitôt ce qu'elle reprend, avec l'écart.
   */
  function reprendreOccurrence(op: Operation, flowId: string, date: string) {
    garderALEcran(op.id);
    appliquer(resumeOccurrence(app.ledger, op.id, flowId, date));
    fermer();
  }

  /** Déverrouiller : l'opération repart aux automatismes, sans rien perdre (D22). */
  function unlockOp(op: Operation) {
    app.upsert('operations', unlock(op));
  }

  /** L'opération bancaire reprend la saisie qui annonçait le même mouvement : l'utilisateur valide (D88, principe 4.4). */
  function acceptEntry(op: Operation, entry: Operation) {
    appliquer(resumeEntry(app.ledger, op.id, entry.id));
    fermer();
  }

  /** Défaire la reprise : ce que l'opération reprenait compte de nouveau (D88). */
  function undoReprise(op: Operation) {
    app.applyPatch(undoResumption(app.ledger, op.id));
    fermer();
  }

  /**
   * Repartir de zéro : plus de reprise, plus de virement, plus de ventilation. Appariée, l'opération
   * défait l'appariement des deux côtés : l'autre côté ne la désigne plus (#488, point 5).
   */
  function unlink(op: Operation) {
    app.applyEcriture(resetOperation(app.ledger, op.id));
    fermer();
  }

  const noms = $derived({ tirelires, categories, retirees: app.ledger.tirelires.filter((t) => t.deletedAt), sansChoixDeTirelire: tirelires.length === 0 });

  /** Le flux que le cœur propose pour cette opération seule (#456, point 1) ; un aperçu, que rien n'écrit. */
  function fluxDe(op: Operation) {
    return flowFromOperations(app.ledger, [op.id], app.asOf, 'apercu');
  }

  /** Les virements importés plus anciens vers le même compte qui se proposent aussi (#434, point 7). */
  function plusAnciens(op: Operation): Operation[] {
    return olderTransfersToSameAccount(app.ledger, op.id, alertes);
  }

  /** Le titre du panneau, figé à l'ouverture (point 4). */
  function ouvrirFluxOperation(op: Operation, ordre: boolean) {
    if (panneauFlux?.source === 'operation' && panneauFlux.id === op.id) {
      panneauFlux = undefined;
      return;
    }
    panneauFlux = { source: 'operation', id: op.id, titre: `${ordre ? 'En faire votre ordre permanent' : 'En faire un flux prévu'} — ${shownLabel(op)}` };
  }

  function basculerFluxSelection(ids: string[]) {
    if (panneauFlux?.source === 'selection') {
      panneauFlux = undefined;
      return;
    }
    panneauFlux = { source: 'selection', ids, titre: `En faire un flux prévu — ${ids.length} opérations` };
  }

  /**
   * Le flux et ses reprises s'écrivent dans le même geste (#456, point 8 ; #457, point 9). Les
   * opérations reprises restent à l'écran, quel que soit le filtre d'affichage : leur ligne dit ce
   * qu'elles reprennent.
   */
  function ecrireFlux(r: { flow: PlannedFlow; patch: Patch }) {
    for (const o of r.patch.operations) garderALEcran(o.id);
    if (!app.applyEcriture({ ...r.patch, plannedFlows: [r.flow] })) return;
    const n = r.patch.operations.length;
    saved = `Flux prévu « ${r.flow.name} » enregistré · il rapproche ${n} opération${n > 1 ? 's' : ''}.`;
    panneauFlux = undefined;
    gesteFait();
  }

  /** Une saisie reprise ne se supprime pas tant que la reprise tient (#306, point 9). */
  function remove(op: Operation) {
    const question = op.origin === 'imported' ? `Supprimer « ${shownLabel(op)} » ? (un réimport la fera revenir)` : `Supprimer « ${shownLabel(op)} » ?`;
    if (supprimerOperations([op.id], question)) fermer();
  }
</script>

<!-- Le geste sur les semblables d'une opération, dans son panneau (#991). -->
{#snippet operationsDuGeste(operations: AutomationProposalOperation[])}
  <div>
    {#each operations as o (o.operationId)}
      {@const change = classees.get(o.operationId)}
      <div class="row membre" data-membre={o.operationId}>
        <label class="cocher" aria-label="{verbe} l’opération {o.label} du {shortDate(o.date)}">
          <input type="checkbox" checked={!choixSemblables.retirees.has(o.operationId)} onchange={() => retirerDuGeste(o.operationId)} />
        </label>
        <div class="label">
          <button class="ouvrir-operation" type="button" onclick={() => ouvrirUneSemblable(o)}>{o.label}</button>
          <span class="sub">{shortDate(o.date)}</span>
          {#if change}<span class="sub avant-apres">{changementDit(app.ledger, change)}</span>{/if}
        </div>
        <div class="num {o.amount > 0 ? 'pos' : ''}">{money(o.amount)}</div>
      </div>
    {/each}
  </div>
{/snippet}

{#snippet automatismeMontre(says: string)}
  <AutomatismeAEnregistrer {says} effect={effetGarde} {retenues} />
{/snippet}

{#snippet caseDeLAutomatisme(says: string)}
  <div>
    <label class="f check"><input type="checkbox" bind:checked={choixSemblables.automatisme} onchange={() => (refusSemblables = '')} /> {verbe} de même les prochaines opérations semblables</label>
    {#if choixSemblables.automatisme}
      {@render automatismeMontre(says)}
    {:else}
      <p class="small muted phrase-automatisme" style="margin:0;overflow-wrap:anywhere">{says}</p>
    {/if}
  </div>
{/snippet}

{#snippet autresEtRefus()}
  {#if propositionSemblables?.ok && propositionSemblables.automation && propositionSemblables.others.length}
    <div class="autres-classees">
      <h3 style="margin-top:0">{verbe === 'Nommer' ? 'L’automatisme nomme aussi' : 'L’automatisme classe aussi'}, sans les verrouiller</h3>
      {#each propositionSemblables.others as c (c.operationId)}
        <div class="row">
          <div class="label">{c.label}<span class="sub">{shortDate(c.date)}</span><span class="sub avant-apres">{changementDit(app.ledger, c)}</span></div>
          <div class="num {c.amount > 0 ? 'pos' : ''}">{money(c.amount)}</div>
        </div>
      {/each}
    </div>
  {/if}
  {#if propositionSemblables && !propositionSemblables.ok}<div class="err">{propositionSemblables.message}</div>{/if}
  {#if refusSemblables}<div class="err">{refusSemblables}</div>{/if}
{/snippet}

{#snippet ligneGroupe(g: SimilarGroup)}
  <!-- Des non traitées semblables, en une ligne (#990) : la frapper sélectionne ses non traitées, dont les lignes suivent la sienne, ou les désélectionne (#1025). -->
  <button class="row ligne-groupe" type="button" data-groupe={g.key} aria-expanded={groupeOuvert?.key === g.key} onclick={() => basculerGroupe(g)}>
    <span class="label"><strong>{g.counterpart}</strong><span class="sub">{accountName(g.accountId)} · {g.count} opérations semblables</span></span>
    <span class="num {g.total > 0 ? 'pos' : ''}">{money(g.total)}</span>
  </button>
{/snippet}

<!-- Le geste qui écrit un virement montre sa répartition avant d'écrire (#877, point 5) : là d'où il part, la ligne ou le panneau. -->
{#snippet questionDuGeste()}
  {#if gesteVirement && repartitionDuGeste}
    {@const g = gesteVirement}
    {#key g}
      <div class="repartition-du-geste" style="width:100%" use:revealed>
        <RepartitionVirement split={repartitionDuGeste} virement={g.dit} onvalider={(choix) => repartirLeGeste(g, choix)} onlaisser={() => laisserLeGeste(g)} onfermer={() => (gesteVirement = undefined)} />
      </div>
    {/key}
  {/if}
{/snippet}

<!-- Les champs de l'action et du nom d'un automatisme : à la création comme à la modification (#1013). `classer` : avec la catégorie et la tirelire. -->
{#snippet champsDeLAction(classer: boolean)}
    <div class="grid">
      {#if classer}
      <label class="f">Catégorie
        <select bind:value={bulkCategory}>
          <option value="">— (ne pas toucher)</option>
          <OptionsCategories />
        </select>
      </label>
      {#if tirelires.length}
      <label class="f">Tirelire
        <select bind:value={bulkTirelire}>
          <option value="">— (ne pas toucher)</option>
          {#each tirelires as e}<option value={e.id}>{e.name}</option>{/each}
        </select>
      </label>
      {/if}
      {/if}
      <label class="f">État
        <select bind:value={bulkState}>
          <option value="lock">Verrouiller</option>
          <option value="reconcile">Classer automatiquement</option>
          <option value="none">Ne rien faire</option>
          <option value="unlock">Déverrouiller</option>
        </select>
      </label>
      <label class="f">Ponctuelle
        <select bind:value={bulkOneOff}>
          <option value="">— (ne pas toucher)</option>
          <option value="yes">Oui</option>
          <option value="no">Non</option>
        </select>
      </label>
    </div>
{/snippet}

{#snippet champDuNom()}
    <label class="f">Nom de l’automatisme (facultatif) <input bind:value={automationName} placeholder="Courses du supermarché" /></label>
{/snippet}

{#snippet fluxDeSelection()}
  {#if panneauFlux?.source === 'selection'}
    {#key panneauFlux}
      <PanneauFlux titre={panneauFlux.titre} ids={panneauFlux.ids} {noms} onenregistrer={ecrireFlux} onfermer={() => (panneauFlux = undefined)} />
    {/key}
  {/if}
{/snippet}

{#snippet lesRefus()}
  {#if refus.length}
    <div class="card refus-rapprochement" data-refus-rapprochement>
      {#each refus as message}<div class="err">{message}</div>{/each}
    </div>
  {/if}
{/snippet}

<!-- Le panneau d'une seule opération sélectionnée (D97) : un choix fermé écrit au clic, un champ libre attend « Enregistrer ». -->
{#snippet panneauDUneOperation(op: Operation, choix: OperationChoices)}
  {@const allocs = allocByOp.get(op.id) ?? []}
  {@const props = proposals.get(op.id) ?? []}
  {@const fluxPropose = fluxDe(op)}
  {@const proposee = readProposedCategory(app.ledger, op.id)}
  {@const automatismes = automationsClassifying(app.ledger, op.id)}
  {@const fluxOffert = !ordresProposes.has(op.id) ? fluxPropose : undefined}
  {#if fluxPropose && ordresProposes.has(op.id)}
    <!-- Un virement vers un compte où le budget demande un ordre : le panneau, ouvert d'avance (#457, points 1 et 11 ; #435). -->
    {#key op.id}
      <PanneauFlux titre={`En faire votre ordre permanent — ${shownLabel(op)}`} ids={[op.id]} {noms} ordre435={{ compte: accountName(ordresProposes.get(op.id)), anciens: plusAnciens(op) }} onenregistrer={ecrireFlux} />
    {/key}
  {:else if fluxPropose && panneauFlux?.source === 'operation' && panneauFlux.id === op.id}
    {#key panneauFlux}
      <PanneauFlux titre={panneauFlux.titre} ids={[op.id]} {noms} onenregistrer={ecrireFlux} onfermer={() => (panneauFlux = undefined)} />
    {/key}
  {/if}
  {#if questionAuPanneau}{@render questionDuGeste()}{/if}
  <form class="edit" onsubmit={(e) => { e.preventDefault(); save(op); }}>
    {#if op.details}<p class="small muted">{op.details}</p>{/if}
    {#if automatismes.length}
      <!-- Une lecture, et un bouton qui mène ailleurs (#1013, D97) : rien ne s'y compose. -->
      <div class="classee-par">
        <span class="small">{automatismes.length > 1 ? 'Classée par les automatismes' : 'Classée par l’automatisme'}</span>
        {#each automatismes as a (a.automationId)}
          <button class="btn small" type="button" onclick={() => allerALAutomatisme(a.automationId)}>{a.title}</button>
        {/each}
      </div>
    {/if}
    {#if (props.length && op.state !== 'locked') || fluxOffert}
      <div class="actions" style="margin:0">
        {#if op.state !== 'locked'}
          {#each props as prop (prop.flowId)}
            <button class="btn primary" type="button" onclick={() => acceptMatch(prop)}>Rapprocher de {propositionText(prop)}</button>
          {/each}
        {/if}
        {#if fluxOffert}
          <!-- #457, point 1 : un bouton, rien ne se déplie à l'ouverture de l'opération. -->
          {@const ordre = fluxOffert.flow.kind === 'transfer'}
          <button class="btn small en-faire-un-flux" type="button" aria-expanded={panneauFlux?.source === 'operation' && panneauFlux.id === op.id} onclick={() => ouvrirFluxOperation(op, ordre)}>{ordre ? 'En faire votre ordre permanent' : 'En faire un flux prévu'}</button>
        {/if}
      </div>
      {#if op.state !== 'locked' && props.some((p) => !p.season)}<p class="small muted" style="margin:0">Rapprochée, cette opération compte à la place de celle qui était prévue, qui ne compte plus.</p>{/if}
    {/if}
    {#if repriseText(op)}
      <h3>Rapprochement</h3>
      <p class="small">Cette opération {resumptionOf(app.ledger, op)?.season ? '' : 'est '}{repriseText(op)} : elle compte {resumptionOf(app.ledger, op)?.season ? '' : 'à sa place, '}pour son propre montant.</p>
      <div class="actions" style="margin:0"><button class="btn" type="button" onclick={() => undoReprise(op)}>Défaire le rapprochement</button></div>
    {/if}
    {#each distinctOperationsOf(app.ledger, op.id) as { pairId, operation: autre }, i (pairId)}
      {#if !i}<h3>Opérations différentes</h3>{/if}
      <div class="row paire-distincte">
        <div class="label">{shownLabel(autre)}<span class="sub">{shortDate(autre.date)} · {money(autre.amount)}</span></div>
        <button class="btn small" type="button" onclick={() => app.applyPatch(withdrawDistinctPair(app.ledger, op.id, autre.id))}>Ne plus les dire différentes</button>
      </div>
    {/each}
    {#if op.origin === 'imported'}
      <!-- Une opération qui reprend sa copie d'une autre source peut encore reprendre une saisie ou une occurrence (#577). -->
      {@const saisies = entryCandidates(app.ledger, op.id).slice(0, 3)}
      {#if saisies.length}
        <h3>Rapprocher d’une saisie</h3>
        <p class="small muted">Une saisie qui annonçait ce mouvement : rapprochée, elle ne compte plus, et l’opération du relevé compte à sa place.</p>
        {#each saisies as e (e.id)}
          <div class="row">
            <div class="label">{e.label}<span class="sub">{shortDate(e.date)} · {money(e.amount)} · écart {e.amount === op.amount ? 'nul' : money(op.amount - e.amount)}</span></div>
            <button class="btn small" type="button" onclick={() => acceptEntry(op, e)}>Rapprocher</button>
          </div>
        {/each}
      {/if}
    {/if}
    <h3>Ventilation</h3>
    {#if !choix.allocation.offered}
      <!-- Une ventilation venue d'une version plus récente (D100) : ni catégorie, ni tirelire, ni parts ne s'y offrent. -->
      <p class="small muted ventilation-protegee" style="margin:0">{choix.allocation.message}</p>
    {:else}
    {#if level !== undefined}
      {@const herite = inherited(op)}
      <p class="small">
        Opération ›
        {#each levelChain(op) as s, k (s.id)}{#if k > 0}{' › '}{/if}<strong>{describe(s, op)}</strong>{/each}
      </p>
      <p class="small muted">
        Vous divisez cette part de {money(levelAmount(op))}.
        {#if herite.categoryId || herite.tirelireId}Une ligne sans catégorie ou sans tirelire prend {[categoryName(herite.categoryId), tirelireName(herite.tirelireId)].filter(Boolean).join(' et ')}.{/if}
      </p>
      <div class="actions" style="margin:0"><button class="btn small" type="button" onclick={() => up(op)}>Remonter d’un niveau</button></div>
    {/if}
    {#if proposee}
      <div data-categorie-proposee data-categorie-banque={proposee.from === 'bank' ? '' : undefined}>
        <p class="small" style="overflow-wrap:anywhere">{proposee.from === 'classified' ? `D’après ${vosClassements(proposee.count)}` : unvalidatedCategoryText(op)}</p>
        <button class="btn small" type="button" style="max-width:100%;overflow-wrap:anywhere" onclick={() => accepterCategorie(op, proposee.categoryId)}>Classer dans « {proposee.name} »</button>
      </div>
    {/if}
    {#each lines as l, i (i)}
      {@const herite = inherited(op)}
      {@const contenu = l.id ? division(op, l.id).length : 0}
      <div class="grid">
        <label class="f">Catégorie
          <select bind:value={l.categoryId} onchange={() => { onCategory(i); choisir(op); }}>
            <option value="">{herite.categoryId ? `— (${categoryName(herite.categoryId)})` : '—'}</option>
            <OptionsCategories />
          </select>
        </label>
        {#if tirelires.length}
        <label class="f">Tirelire
          <select bind:value={l.tirelireId} onchange={() => choisir(op)}>
            <option value="">{herite.tirelireId ? `— (${tirelireName(herite.tirelireId)})` : '— (sans tirelire)'}</option>
            {#each tirelires as e}<option value={e.id}>{e.name}</option>{/each}
          </select>
        </label>
        {/if}
        {#if l.tirelireId}
          <label class="f">Renflouement
            <select bind:value={l.replenishment} onchange={() => choisir(op)}>
              <option value="">Non (mouvement normal)</option>
              <option value="internal">De l’argent déjà à vous</option>
              <option value="external">De l’argent venu d’ailleurs (cadeau, remboursement)</option>
            </select>
          </label>
        {/if}
        <label class="f">Part
          <!-- « Montant fixe » et « Pourcentage » vont avec la valeur à taper : seul « Le reste » écrit (#81, point 3). -->
          <select bind:value={l.kind} onchange={() => { if (l.kind === 'variable') choisir(op); }}>
            <option value="variable">Le reste</option>
            <option value="fixed">Montant fixe</option>
            <option value="percent">Pourcentage</option>
          </select>
        </label>
        {#if l.kind !== 'variable'}
          <label class="f">{l.kind === 'percent' ? '%' : 'Montant'} <input bind:value={l.value} inputmode="decimal" /></label>
        {/if}
        {#if l.date}
          <!-- Une part qui a sa propre date — une part de lissage (#184) — compte à cette date
               dans sa tirelire ; le compte bouge à la date de l'opération. -->
          <label class="f">Compte dans la tirelire le <input type="date" bind:value={l.date} required /></label>
        {/if}
        <div class="f"><span class="sub">soit {money(lineAmount(op, l))}{#if contenu} · divisée en {contenu}{/if}</span></div>
        {#if l.id}<button class="btn small" type="button" style="align-self:end" onclick={() => divide(op, l.id!)}>{contenu ? 'Voir sa division' : 'Diviser'}</button>{/if}
        {#if lines.length > 1}<button class="btn small danger" type="button" style="align-self:end" onclick={() => { lines.splice(i, 1); choisir(op); }}>{contenu ? 'Retirer, avec sa division' : 'Retirer'}</button>{/if}
      </div>
    {/each}
    <div class="actions" style="margin:0">
      <button class="btn small" type="button" onclick={() => addLine(op)}>Ajouter une ligne</button>
      {#if !lines.some((l) => l.kind === 'variable') && nonAffecte(op) !== 0}
        {@const reste = nonAffecte(op)}
        <!-- Rouge seulement quand les lignes dépassent le montant : le reste est alors de signe contraire à celui de l'opération. -->
        <span class="small" class:neg={reste * levelAmount(op) < 0}>{level === undefined ? 'reste à ventiler' : 'reste de la part'} : {money(reste)}</span>
      {/if}
    </div>
    {/if}
    <div class="grid">
      {#if choix.category.offered}<label class="f">Nouvelle catégorie (si absente) <input bind:value={newCategory} /></label>{/if}
      <label class="f check"><input type="checkbox" bind:checked={oneOff} onchange={() => choisir(op)} /> Dépense ponctuelle (hors moyennes de budget)</label>
    </div>
    {#if semblables}
      <!-- L'opération classée, ses semblables et l'automatisme de leur groupe se proposent (#991) ; rien ne s'écrit avant le bouton. -->
      <div class="semblables">
        {#if semblables.count}
          <div class="row">
            <h3 class="label" style="margin:0">{verbe} de même {semblables.count === 1 ? '1 opération semblable' : `les ${semblables.count} opérations semblables`}</h3>
            <span class="num {semblables.total > 0 ? 'pos' : ''}">{money(semblables.total)}</span>
          </div>
          {@render operationsDuGeste(semblables.operations)}
          {#if semblables.automation}{@render caseDeLAutomatisme(semblables.automation.says)}{/if}
        {:else if semblables.automation}
          {@render automatismeMontre(semblables.automation.says)}
        {/if}
        {@render autresEtRefus()}
        <button class="btn primary" type="button" disabled={!propositionSemblables?.ok} onclick={classerSemblables}>{classerDit}</button>
      </div>
    {/if}
    {#if error}<div class="err">{error}</div>{/if}
    <div class="actions" style="margin:0">
      {#if choix.allocation.offered}<button class="btn primary" type="submit">Enregistrer</button>{/if}
      {#if choix.transfer.offered}
        <select class="btn" onchange={(e) => markTransfer(op, e.currentTarget)}>
          <option value="">Virement interne vers…</option>
          {#each choix.transfer.accounts as a (a.accountId)}<option value={a.accountId}>{a.name}</option>{/each}
        </select>
      {/if}
      {#if op.state === 'locked'}<button class="btn" type="button" onclick={() => unlockOp(op)}>Déverrouiller</button>{/if}
      {#if op.state !== 'untreated' || allocs.length}<button class="btn" type="button" onclick={() => unlink(op)}>Tout remettre à zéro</button>{/if}
      <button class="btn danger" type="button" onclick={() => remove(op)}>Supprimer</button>
      <!-- À sa place de toujours, avec les gestes de l'opération ; celui de la tête reste visible quand le panneau défile. -->
      <button class="btn" type="button" onclick={fermerDepuisLePanneau}>Fermer</button>
    </div>
    {#if op.origin === 'imported'}
      <!-- Après le classement, qui est ce qu'on vient faire ici le plus souvent (#838, point 8). -->
      {@const offres = offeredFlows(app.ledger, op.id)}
      {#if offres.length}
        <!-- #445, point 4 : l'utilisateur dit que cette opération est l'occurrence d'un flux, hors de sa fenêtre et de sa tolérance. -->
        <h3>Rapprocher d’une opération prévue</h3>
        <p class="small muted">Une occurrence d’un flux prévu que cette opération réalise, même hors de sa fenêtre ou de sa tolérance : l’opération prévue ne compte plus, celle-ci compte à sa place, avec ce que le flux lui donne, et se verrouille.</p>
        <RepriseOccurrence {offres} onreprendre={(f, d) => reprendreOccurrence(op, f, d)} />
      {/if}
    {/if}
  </form>
{/snippet}

<h1>Opérations {#if untreatedCount}<span class="pill catchUp">{untreatedCount} non traitées</span>{/if}</h1>

<!-- L'historique rassemble ses écrans (#472, D96) : la Saisie et les automatismes s'ouvrent d'ici, avec
     comme sans opération, à côté du bloc `data-sans-operation`. -->
<div class="card entrees-historique" style="padding:0;margin-top:8px">
  {#each [{ vue: 'entries' as const, nom: 'Saisie manuelle', dit: 'Les opérations que vous entrez à la main : comptes tiers, espèces, virements faits' }, { vue: 'automations' as const, nom: 'Automatismes', dit: `Ce qui classe vos opérations : les relire, en supprimer${nbProposes ? ` · ${nbProposes} automatisme${nbProposes > 1 ? 's' : ''} proposé${nbProposes > 1 ? 's' : ''}` : ''}` }] as e (e.vue)}
    <button class="row" style="width:100%;min-height:44px;border-width:0 0 1px;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit" onclick={() => app.go(e.vue)}>
      <div class="label"><strong>{e.nom}</strong><span class="sub">{e.dit}</span></div>
      <div class="muted">›</div>
    </button>
  {/each}
</div>

{#if totalOps === 0}
<!-- Sans opération (#321) : le budget s'en passe (D57). L'écran offre les deux moyens d'en avoir, au
     même rang, et rien d'autre : la recherche et les actions n'auraient rien à traiter. -->
<div class="card" style="margin-top:8px" data-sans-operation>
  <p style="margin-top:0">
    Aucune opération pour l'instant : votre budget et votre plan se tiennent sans elles ; des
    opérations, importées d'un relevé ou saisies, les confronteront au réel{readBilanOpening(app.ledger, app.asOf).withoutBudget ? " ; sans budget, elles se classent et s'analysent par catégorie" : ''}.
  </p>
  <div class="actions" style="margin:0">
    <button class="btn primary" onclick={() => app.switchTab('import')}>Importer un relevé</button>
    <button class="btn primary" onclick={() => app.go('entries')}>Saisie manuelle</button>
  </div>
</div>
{:else}
<!-- Recherche = sélection d'un automatisme (D36, D39) : ces champs partent tels quels. -->
{#if app.nonClassees || app.operationsDuGroupe}
  {@const n = app.nonClassees}
  {@const g = app.operationsDuGroupe}
  <div class="card accent" style="margin-top:8px" role="status" data-restriction>
    {#if g}<p style="margin:0 0 8px;overflow-wrap:anywhere">Seulement les opérations des virements proposés, {g.de} → {g.vers}.</p>{/if}
    {#if n}<p style="margin:0 0 8px">Seulement les opérations non classées en {n.sign === 1 ? 'entrées' : 'sorties'}, du {shortDate(n.periods[0]!.start)} au {shortDate(n.periods.at(-1)!.end)}.</p>{/if}
    <button class="btn small" type="button" onclick={oterRestriction}>Ôter cette restriction</button>
  </div>
{/if}

<div class="card recherche" style="margin-top:8px">
  <div class="row">
    <button class="label" style="text-align:left;border:0;background:none;padding:0;cursor:pointer;color:inherit;font:inherit" onclick={() => (searchOpen = !searchOpen)}>
      <strong>Recherche</strong>
      <span class="sub">{matching.length} opération(s) sur {totalOps} connues{selectionActive ? '' : ' · aucun critère de recherche'}</span>
    </button>
    <span class="num">{searchOpen ? '▾' : '▸'}</span>
  </div>
  {#if searchOpen}
    <div class="recherche-libelle">
      <div class="textes-du-libelle" bind:this={champsDuLibelle}>
        {#each sel.textes as _, i}
          <div class="texte-du-libelle">
            <label class="f">{i ? 'ou' : 'Libellé'}
              <input bind:value={sel.textes[i]} placeholder={i ? undefined : 'SUPERMARCHE'} aria-label={i ? `ou, texte ${i + 1} du libellé` : undefined} />
            </label>
            {#if sel.textes.length > 1}<button class="btn small" type="button" aria-label={`Retirer le texte ${i + 1}`} onclick={() => changerLesTextes(sel.textes.filter((_, j) => j !== i), Math.max(0, i - 1))}>Retirer</button>{/if}
          </div>
        {/each}
      </div>
      <div class="lecture-du-libelle">
        <label class="f check"><input type="checkbox" bind:checked={sel.exacte} /> Recherche exacte (expression régulière)</label>
        {#if !sel.exacte && sel.textes.some((x) => x.trim())}<button class="btn small" type="button" onclick={() => changerLesTextes([...sel.textes, ''], sel.textes.length)}>Ou un autre texte</button>{/if}
      </div>
      {#if hasWordlessText(selection.labelPattern)}<p class="sub sans-mot" role="status" style="margin:0">{WORDLESS_TEXT}</p>{/if}
    </div>
    <div class="grid" id="autres-criteres" hidden={!autresMontres} style:display={autresMontres ? null : 'none'}>
      <label class="f">Compte
        <select bind:value={sel.accountId}>
          <option value="">Tous</option>
          {#each accounts as a}<option value={a.id}>{a.name}</option>{/each}
        </select>
      </label>
      <label class="f">Montant de <input bind:value={sel.amountMin} inputmode="decimal" placeholder="-100,00" /></label>
      <label class="f">à <input bind:value={sel.amountMax} inputmode="decimal" placeholder="-10,00" /></label>
      <label class="f">Date du <input type="date" bind:value={sel.dateFrom} /></label>
      <label class="f">au <input type="date" bind:value={sel.dateTo} /></label>
    </div>
    <div class="actions recherche-gestes" style="margin:6px 0 0">
      {#if !autresRemplis}
        <button class="btn small" type="button" aria-expanded={autresMontres} aria-controls="autres-criteres" onclick={() => (autresOuverts = !autresOuverts)}>Compte, montants, dates</button>
      {/if}
      <!-- Rien à effacer à l'arrivée : la place va à la liste (#838, point 5). -->
      {#if sel.exacte || sel.textes.length > 1 || sel.textes[0] || autresRemplis}<button class="btn small" onclick={resetSearch}>Effacer</button>{/if}
    </div>
    <div class="affichage">
      <div class="sub" style="margin-top:6px">Affichage seulement, jamais enregistré dans un automatisme :</div>
      <div class="actions" style="margin:4px 0 0">
        <select bind:value={filter} class="btn">
          <option value="untreated">Non traitées</option>
          <option value="all">Toutes</option>
          <option value="reconciled">Classées automatiquement</option>
          <option value="locked">Verrouillées</option>
          <option value="transfer">Virements internes</option>
        </select>
        <label class="btn" style="display:flex;gap:6px;align-items:center"><input type="checkbox" bind:checked={periodOnly} /> {period.label}</label>
      </div>
    </div>
  {/if}
</div>

<div class="actions" style="margin-top:0">
  {#if !choisies.length && !modification}
    <button class="btn small primary" onclick={() => (bulkOpen ? fermerLaRecherche() : (bulkOpen = true))}>
      {bulkOpen ? 'Masquer les actions' : `Actions sur la recherche (${targets.length}${pasEncoreAffichees ? `, dont ${pasEncoreAffichees} pas encore affichée(s)` : ''})`}
    </button>
  {/if}
  <button class="btn small" onclick={selectAllVisible}>Tout cocher ({matching.length}{pasEncoreAffichees ? `, dont ${pasEncoreAffichees} pas encore affichée(s)` : ''})</button>
  {#if choisies.length}<button class="btn small" onclick={fermer}>Décocher</button>{/if}
</div>
{#if parProposition}
  <p class="sub par-proposition" style="margin-top:0">La liste compte {matching.length} opération(s) : {matching.length - parProposition} non traitée(s) et {parProposition} à traiter par proposition (un ordre permanent{repartitions.size ? ', un virement ou un retour à répartir' : ''}{memesProposees.size ? ', un virement interne ou une même opération venue de deux relevés' : ' ou un virement interne'}).</p>
{/if}

<!-- Le panneau refermé, la page reste où elle est : ce qui vient d'être fait se lit sans remonter en haut de l'écran. -->
{#if saved}<div class="card ok" class:acquis={!choisies.length} role="status"><div class="sub">{saved}</div></div>{/if}

<!-- À plusieurs, le refus se lit dans le panneau, d'où part le geste. -->
{#if choisies.length < 2}{@render lesRefus()}{/if}

{#if doubles.length}
  <!-- Un double rapprochement (#481, point 3) : deux opérations rapprochent la même occurrence ou la même saisie, chacune de bon droit (I8). Rien n'est défait sans l'utilisateur (I10) : il choisit celle qui garde le rapprochement. -->
  <div class="card double-rapprochement" data-double-rapprochement>
    <h3 style="margin-top:0">Rapprochement en double</h3>
    {#each doubles as d (d.occurrence ? `${d.occurrence.flowId}|${d.occurrence.date}` : (d.entry?.id ?? d.operations.map((o) => o.id).join('|')))}
      <p class="sub" style="margin-top:0">
        {#if d.occurrence}L’occurrence « {d.occurrence.flow?.name ?? '?'} » du {shortDate(d.occurrence.date)} est rapprochée par plusieurs opérations, qui comptent chacune pour leur montant : choisissez celle qui garde le rapprochement.
        {:else if d.crossed}Ces opérations se rapprochent l’une l’autre : une seule compte, celle du {shortDate(d.operations.find((o) => o.id === d.crossed!.countedId)!.date)}, jusqu’à votre choix. Choisissez celle qui garde le rapprochement, et compte.
        {:else}{d.entry!.origin === 'imported' ? 'L’opération importée' : 'La saisie'} « {shownLabel(d.entry!)} » du {shortDate(d.entry!.date)}, {money(d.entry!.amount)}, est rapprochée par plusieurs opérations, qui comptent chacune pour leur montant : choisissez celle qui garde le rapprochement.{/if}
      </p>
      {#each d.operations as o (o.id)}
        <div class="row" style="align-items:center">
          <span class="label"><strong>{shownLabel(o)}</strong> <span class="small">{shortDate(o.date)} · {money(o.amount)}</span></span>
          <button class="btn small" type="button" onclick={() => trancher(o.id)}>Garder celle-ci</button>
        </div>
      {/each}
    {/each}
  </div>
{/if}

{#if repartitionsMontrees.length > 1}
  <RepartitionsEnsemble splits={repartitionsMontrees} onvalider={repartirEnsemble} />
{/if}

{#if evidentes.length > 1}
  <!-- Les paires évidentes (#578, point 12) : cochées d'avance, comme à l'étape des doublons de l'import, et acceptées d'un geste. -->
  <div class="card" data-paires-evidentes>
    <h3 style="margin-top:0">Peut-être les mêmes opérations</h3>
    <p class="sub" style="margin-top:0">Chaque ligne réunit deux opérations venues de deux relevés. En attendant votre réponse, les deux comptent. Cochées, elles deviennent une seule opération ; décochées, elles restent proposées.</p>
    {#each evidentes as p (clePaire(p))}
      {@const [a, b] = p.operations}
      <div class="row">
        <label class="label" style="display:flex;gap:8px;align-items:flex-start">
          <input type="checkbox" checked={!pairesDecochees.has(clePaire(p))} onchange={() => basculerPaire(clePaire(p))} />
          <span>« {a.label} » du {shortDate(a.date)}<span class="sub">et « {b.label} » du {shortDate(b.date)} · {accountName(a.accountId)}</span></span>
        </label>
        <div class="num">{money(a.amount)}</div>
      </div>
    {/each}
    <div class="actions" style="margin:0"><button class="btn small accepter-evidentes" type="button" disabled={!evidentesCochees.length} onclick={accepterEvidentes}>Mêmes opérations ({evidentesCochees.length})</button></div>
  </div>
{/if}

{#if bulkOpen}
  <form class="edit" onsubmit={(e) => { e.preventDefault(); applyBulk(); }}>
    <h3 style="margin-top:0">Actions à appliquer</h3>
    <p class="sub" style="margin-top:0">
      les {matching.length} opération(s) trouvée(s){pasEncoreAffichees ? ` (dont ${pasEncoreAffichees} hors de la liste)` : ''}
    </p>
    {#if deLaRecherche.compteChoisi}
      <!-- Un compte choisi : un seul geste à la fois (#637, point 2). -->
    {:else if bulkFlux.flows.length}
      <label class="f">Rapprocher d’une opération prévue
        <select bind:value={deLaRecherche.flux}>
          <option value="">— (ne pas rapprocher)</option>
          {#each bulkFlux.flows as f (f.id)}<option value={f.id}>{f.name} · {money(f.amount)}</option>{/each}
        </select>
      </label>
    {:else if bulkRefus}
      <p class="sub reprise-refus" style="margin:0">Rapprocher d’une opération prévue : {bulkRefus}</p>
    {/if}
    {#if deLaRecherche.comptes.length && !deLaRecherche.fluxChoisi}
      <label class="f compte-virements">Confirmer les virements avec un compte
        <select bind:value={deLaRecherche.compte}>
          <option value="">— (ne pas confirmer)</option>
          {#each deLaRecherche.comptes as c (c.accountId)}<option value={c.accountId}>{c.accountName} · {c.count} opération(s)</option>{/each}
        </select>
      </label>
    {/if}
    {#if deLaRecherche.compteChoisi}
      <p class="sub" style="margin:0">Chaque opération cochée devient un virement avec « {deLaRecherche.virements!.accountName} » et se verrouille. Seules ces confirmations s’appliquent : ni catégorie, ni tirelire, ni état.</p>
    {:else if deLaRecherche.fluxChoisi}
      <p class="sub" style="margin:0">Chaque opération est rapprochée de l’occurrence libre de « {flowName(deLaRecherche.fluxChoisi)} » la plus proche de sa date, et se verrouille : l’opération prévue ne compte plus, celle du relevé compte à sa place. Seuls ces rapprochements s’appliquent : ni catégorie, ni tirelire, ni état.</p>
    {:else}
    {@render champsDeLAction(true)}
    {/if}
    {#if deLaRecherche.nouveauFlux.proposal}
      <div class="actions flux-selection" style="margin:0">
        <button class="btn small" type="button" aria-expanded={panneauFlux?.source === 'selection'} onclick={() => basculerFluxSelection(deLaRecherche.nouveauFlux.concerned)}>En faire un flux prévu</button>
        <span class="sub">{deLaRecherche.nouveauFlux.concerned.length} opération(s) concernée(s) sur {targets.length} visée(s)</span>
      </div>
    {:else if fluxRefus}
      <p class="sub flux-refus" style="margin:0">En faire un flux prévu : aucun flux, {fluxRefus} ({deLaRecherche.nouveauFlux.concerned.length} opération(s) concernée(s) sur {targets.length} visée(s))</p>
    {/if}
    <h3>Aperçu</h3>
    {#if deLaRecherche.compteChoisi}
      <ApercuVirements g={deLaRecherche} />
    {:else if deLaRecherche.fluxChoisi}
      <ApercuReprises g={deLaRecherche} />
    {:else}
    <div class="card">
      {#each bulkPreview.slice(0, 8) as p}
        <div class="row"><div class="label">{p.label}<span class="sub">{p.from} → {p.to}</span>{#if p.repartition}<span class="sub">{p.repartition}</span>{/if}</div></div>
      {/each}
      {#if bulkPreview.length > 8}<div class="sub">…et {bulkPreview.length - 8} autre(s).</div>{/if}
    </div>
    {@render champDuNom()}
    {/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit" disabled={deLaRecherche.enAttente}>Appliquer maintenant{deLaRecherche.compteChoisi ? ` : confirmer ${deLaRecherche.aConfirmer} virement(s)` : ''}</button>
      {#if !deLaRecherche.seul}<button class="btn primary" type="button" onclick={saveAutomation} disabled={!selectionActive}>Enregistrer l’automatisme</button>{/if}
      <button class="btn" type="button" onclick={fermerLaRecherche}>Fermer</button>
    </div>
    {#if !selectionActive && !deLaRecherche.seul}
      <p class="sub">Pour enregistrer un automatisme, renseignez au moins un critère de recherche : c’est lui qui dira à quelles opérations futures ces actions s’appliquent.</p>
    {/if}
  </form>
  {@render fluxDeSelection()}
{/if}

{#if modification && !choisies.length}
  {@const { automation, title, effect, validity } = modification}
  {@const enParts = !!automation.action.allocation}
  <form class="edit modification" data-modification={automation.id} aria-label="Modifier l’automatisme « {title} »" tabindex="-1" onsubmit={(e) => { e.preventDefault(); enregistrerLaModification(); }}>
    <h3 style="margin-top:0">Modifier l’automatisme « {title} »</h3>
    <p class="sub" style="margin-top:0">Ce qu’il retient se change dans la recherche, au-dessus.</p>
    {#if enParts}<p class="small" style="margin:0">Il pose → {effect}. Ses parts sont gardées telles quelles.</p>{/if}
    {#if automation.action.userLabel !== undefined}<p class="small" style="margin:0">Il donne le libellé « {automation.action.userLabel} », gardé tel quel.</p>{/if}
    {#if validity}<p class="small" style="margin:0">{validity}. Ces dates sont gardées telles quelles.</p>{/if}
    {@render champsDeLAction(!enParts)}
    {@render champDuNom()}
    <h3>Aperçu</h3>
    {#if apercuModification?.ok}
      <div class="card">
        {#if apercuModification.message}<p class="small">{apercuModification.message}</p>{/if}
        {#if regleModifiee.length}<p class="small"><strong>L’automatisme changera.</strong> {regleModifiee.join(' ')}</p>{/if}
        <ApercuReclassees operations={apercuModification.changes} ledger={app.ledger} />
      </div>
    {:else if apercuModification}
      <p class="err" role="alert">{apercuModification.message}</p>
    {/if}
    {#if refusModification}<p class="err" role="alert">{refusModification}</p>{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit" disabled={!apercuModification?.ok}>Enregistrer les modifications</button>
      <button class="btn" type="button" onclick={annulerLaModification}>Annuler</button>
    </div>
  </form>
{/if}

{#if refusSemblables && !demandeSemblables}<div class="card"><div class="err">{refusSemblables}</div></div>{/if}

<div class="card liste-operations">
  {#each entrees as entree ('groupe' in entree ? `groupe:${entree.groupe.key}` : entree.op.id)}
    {#if 'groupe' in entree}
      {@render ligneGroupe(entree.groupe)}
    {:else}
    {@const op = entree.op}
    {@const allocs = allocByOp.get(op.id) ?? []}
    <!-- Une correction, un lissage : la ligne dit ce qu'ils sont (#472, points 4 et 5), le même texte qu'à la Saisie. -->
    {@const lue = entryReading(app.ledger, op)}
    {@const props = proposals.get(op.id) ?? []}
    {@const donne = marques(op)}
    <div class="row" class:selectionnee={selected.has(op.id)} class:du-groupe={entree.duGroupe} style="flex-wrap:wrap" data-operation={op.id} tabindex="-1">
      <!-- L'étiquette porte la cible : une case à cocher nue fait 13 px de côté, on la manque au doigt. -->
      <label class="cocher" aria-label="Sélectionner l’opération {shownLabel(op)}">
        <input type="checkbox" checked={selected.has(op.id)} onchange={() => toggle(op.id)} />
      </label>
      <button class="label" style="text-align:left;border:0;background:none;padding:0;cursor:pointer;color:inherit;font:inherit" onclick={() => frapper(op.id)}>
        {#if lue.kind !== 'smoothing'}<span class="num {op.amount > 0 ? 'pos' : ''}">{money(op.amount)}</span>{/if}
        <strong class:renomme={bankLabelOf(op).bankLabel !== undefined}>{shownLabel(op)}</strong>
        <span class="sub">
          {shortDate(op.date)} · {accountName(op.accountId)} · <span class="pill {op.state === 'untreated' ? 'catchUp' : 'ok'}">{stateLabel(op.state)}</span>
          {#if op.oneOff} · ponctuelle{/if}
          {#if lue.kind !== 'entry'} · <span class="saisie-lue">{texteSaisie(lue)}</span>{:else if repriseText(op)} · {repriseText(op)}{/if}
          {#if resumers.get(op.id)} · rapprochée de « {shownLabel(resumers.get(op.id)!)} » du {shortDate(resumers.get(op.id)!.date)}, ne compte plus{/if}
          {#if op.transferAccountId} · → {accountName(op.transferAccountId)}{/if}
          {#if lue.kind !== 'smoothing' && counted(op).length} · {counted(op).map((l) => [categoryName(l.categoryId), tirelireName(l.tirelireId), counted(op).length > 1 ? money(l.amount) : ''].filter(Boolean).join(' / ')).join(' + ')}{/if}
          {#if hasUnvalidatedCategory(op, allocByOp)} · <span data-non-validee>{unvalidatedCategoryText(op)}</span>{/if}
          {#if donne.tagsText} · <span data-etiquettes style="overflow-wrap:anywhere">{donne.tagsText}</span>{/if}
          {#if donne.checkNumberText} · <span data-cheque style="overflow-wrap:anywhere">{donne.checkNumberText}</span>{/if}
        </span>
        {#if repartitionsLues.get(op.id)?.parts.length}
          <!-- Un virement importé des deux côtés n'a qu'une répartition (#857, points 6 et 10) : chaque ligne la montre, et le dit. -->
          <span class="sub repartition-virement">{repartitionsLues.get(op.id)!.note}</span>
        {/if}
        {#if repartitionsEnDoute.has(op.id)}
          <span class="sub repartition-en-doute" style="color:var(--accent)">{repartitionsEnDoute.get(op.id)!.message}</span>
        {/if}
        {#if ordresProposes.has(op.id)}
          <span class="sub proposition-ordre" style="color:var(--accent)">Proposition : en faire votre ordre permanent vers « {accountName(ordresProposes.get(op.id))} »</span>
        {/if}
        {#if repartitions.has(op.id)}
          <span class="sub proposition-repartition" style="color:var(--accent)">Proposition : répartir ce {repartitions.get(op.id)!.takenBack ? 'retour' : 'virement'} : {texteRepartition(repartitions.get(op.id)!)}</span>
        {/if}
        {#each comptesProposes.get(op.id) ?? [] as c (c.accountId)}
          <span class="sub proposition-compte" style="color:var(--accent)">Virement {c.direction} {c.accountName} ? ({c.reasons.join(', ')})</span>
        {/each}
        {#each pairesProposees.get(op.id) ?? [] as { autre } (autre.id)}
          <span class="sub proposition-virement" style="color:var(--accent)">Virement avec {accountName(autre.accountId)} du {shortDate(autre.date)} ?</span>
        {/each}
        {#if memesProposees.has(op.id)}
          <!-- La même opération, peut-être, venue d'un autre relevé (#578, point 1) : en attendant la réponse, les deux comptent, et la ligne le dit. -->
          {@const { autre } = memesProposees.get(op.id)!}
          <span class="sub proposition-meme" style="color:var(--accent)">Même opération que « {autre.label} » du {shortDate(autre.date)} · {accountName(autre.accountId)} · {money(autre.amount)} ? En attendant votre réponse, les deux comptent.</span>
        {/if}
        {#if op.state !== 'locked'}
          {#each props as prop (prop.flowId)}
            <span class="sub" style="color:var(--accent)">Proposition : rapprocher de {propositionText(prop)} ({prop.season ? '' : `${Math.round(prop.score * 100)} %, `}{prop.reasons.join(', ')})</span>
          {/each}
        {/if}
      </button>
      {#if selected.has(op.id)}<span class="vers-panneau"><button class="btn small au-clavier" type="button" onclick={allerAuPanneau}>Aller au panneau</button></span>{/if}
      {#each repartitionsEnDoute.get(op.id)?.sides ?? [] as c (c.operationId)}
        <!-- Deux répartitions décidées pour un même virement (#857, point 12) : un geste par répartition. -->
        <button class="btn small garder-repartition" type="button" style="max-width:100%;white-space:normal;overflow-wrap:anywhere" onclick={() => garderRepartition(repartitionsEnDoute.get(op.id)!, c.operationId)}>{c.operationId === op.id ? 'Garder celle-ci' : 'Garder l’autre'} : {c.text}</button>
      {/each}
      {#if repartitions.has(op.id)}
        <!-- Un virement à répartir (#817) : valider d'un geste, laisser, ou ouvrir le détail pour corriger. -->
        <button class="btn small valider-repartition" type="button" onclick={() => repartir(op.id)}>Valider la répartition</button>
        <button class="btn small laisser-non-affecte" type="button" onclick={() => laisserNonAffecte(op.id)}>Laisser non affecté</button>
        <button class="btn small detail-repartition" type="button" aria-expanded={repartitionOuverte === op.id} onclick={() => (repartitionOuverte = repartitionOuverte === op.id ? undefined : op.id)}>Voir et corriger</button>
      {/if}
      {#each comptesProposes.get(op.id) ?? [] as c (c.accountId)}
        <!-- Un compte du foyer que le libellé désigne (#533, point 8) : un bouton par compte, le plus probable d'abord. -->
        <button class="btn small confirmer-compte" type="button" onclick={() => confirmerCompte(op, c)}>Virement {c.direction} {c.accountName}</button>
      {/each}
      {#each pairesProposees.get(op.id) ?? [] as { p, autre } (autre.id)}
        <!-- Une paire de virement interne à confirmer (#488, point 3) : un bouton par candidat, à part du bouton de la ligne. -->
        <button class="btn small apparier" type="button" aria-label="Apparier avec « {autre.label} » du {shortDate(autre.date)} sur {accountName(autre.accountId)}" onclick={() => apparier(p, op, autre)}>Apparier</button>
      {/each}
      {#if memesProposees.has(op.id)}
        {@const { p } = memesProposees.get(op.id)!}
        {#if p.choice}
          <!-- Verrouillées et classées autrement : un geste par classement (#578, point 4). -->
          {#each p.operations as o (o.id)}
            <button class="btn small meme-operation" type="button" onclick={() => memeOperation(p, o.id)}>Même opération, garder « {classementText(o)} » ({shortDate(o.date)})</button>
          {/each}
        {:else}
          <button class="btn small meme-operation" type="button" onclick={() => memeOperation(p)}>Même opération</button>
        {/if}
        <button class="btn small operations-differentes" type="button" onclick={() => operationsDifferentes(p)}>Deux opérations différentes</button>
      {/if}
      {#if gesteVirement?.ligne === op.id && !questionAuPanneau}
        {@render questionDuGeste()}
      {:else if repartitionOuverte === op.id && repartitions.has(op.id)}
        <RepartitionVirement split={repartitions.get(op.id)!} onvalider={(choix) => repartir(op.id, choix)} onlaisser={() => laisserNonAffecte(op.id)} onfermer={() => (repartitionOuverte = undefined)} />
      {/if}
    </div>
    {/if}
  {:else}
    <div class="muted">
      Rien à afficher{filter === 'untreated' ? ' : tout est traité.' : '.'}
      {#if matching.length === 0}
        <span class="sub">Le dépôt contient {totalOps} opération(s) : élargissez la recherche ou passez le filtre d'affichage sur « Toutes ».</span>
      {/if}
    </div>
  {/each}
  {#if pasEncoreAffichees}
    <div class="row">
      <div class="label sub">{nbAffichees} affichée(s) sur {matching.length}</div>
      <button class="btn small" onclick={() => (shown += PAGE)}>Afficher {Math.min(PAGE, pasEncoreAffichees)} de plus</button>
    </div>
  {/if}
</div>

{#if choisies.length && choix}
  <!-- Le panneau des opérations sélectionnées (#1024, D59, D97) : fixé à la fenêtre, en bas sur téléphone, à droite sur
       ordinateur. Il n'est pas modal : la liste reste utilisable, et le focus n'y entre pas tout seul. -->
  <section class="panneau-selection" aria-label="Opérations sélectionnées" use:amarrer>
    <div class="panneau-tete">
      <div class="panneau-nom">
        {#if editingId}
          <!-- La ligne coupe un long libellé à deux lignes (#993) : le panneau le montre en entier. -->
          {@const op = operationParId(editingId)}
          {@const banque = bankLabelOf(op).bankLabel}
          <p class="libelle-entier">{shownLabel(op)}</p>
          {#if banque !== undefined}<p class="small muted libelle-banque">Libellé de la banque : {banque}</p>{/if}
        {:else}
          <p class="libelle-entier">{choisies.length} opérations sélectionnées{horsListe ? `, dont ${horsListe} hors de la liste` : ''}</p>
        {/if}
      </div>
      <button class="btn small" type="button" onclick={fermerDepuisLePanneau}>Fermer</button>
      <!-- Après « Fermer », premier bouton du panneau ; il se montre avant lui, près du nom. -->
      {#if choix.label.offered}
        <button class="btn small renommer" type="button" aria-expanded={renommage !== undefined} onclick={() => (renommage ??= editingId ? shownLabel(operationParId(editingId)) : '')}>Renommer</button>
      {/if}
    </div>
    {#key editingId ?? ouverture}
      <div class="panneau-corps">
        <!-- Renommer (#1038) : le champ, fermé jusqu'au bouton de la tête, et le retour au libellé de la banque. -->
        {#key cleDeSelection}
          <Renommer ids={choisies} {choix} bind:texte={renommage} />
        {/key}
        {#if editingId}
          {@render panneauDUneOperation(operationParId(editingId), choix)}
        {:else}
          {#if horsListe}<button class="btn small retirer-hors-liste" type="button" onclick={retirerHorsListe}>Décocher les {horsListe} hors de la liste</button>{/if}
          <PanneauPlusieurs
            ids={choisies}
            {choix}
            groupe={groupeDesChoisies}
            bind:choisie={categorieChoisie}
            libelle={renommage}
            paire={pairesMemes.find((p) => choisies.includes(p.firstId) && choisies.includes(p.secondId))}
            {classementText}
            fluxOuvert={panneauFlux?.source === 'selection'}
            onapplique={(n, suite) => { saved = [`${n} opération(s) modifiée(s).`, suite].filter(Boolean).join(' '); fermer(); }}
            onchercher={chercherCesOperations}
            ongestegroupe={appliquerLeGeste}
            onflux={basculerFluxSelection}
            onmeme={memeOperation}
            ondifferentes={(a, b) => app.applyPatch(refuseSamePair(app.ledger, a, b))}
            onplusdifferentes={(a, b) => app.applyPatch(withdrawDistinctPair(app.ledger, a, b))}
            onsupprimer={supprimerLesSelectionnees}
          />
          {@render fluxDeSelection()}
          {@render lesRefus()}
        {/if}
      </div>
    {/key}
    <button class="btn small au-clavier" type="button" onclick={() => allerALaLigne()}>Revenir à la liste</button>
  </section>
{/if}
{/if}
