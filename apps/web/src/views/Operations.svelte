<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { automatismesProposes } from '../lib/automatismesProposes.svelte';
  import { money, shortDate, centsToInput, inputToCents } from '../lib/format';
  import { supprimerOperations } from '../lib/suppression';
  import OptionsCategories from '../lib/OptionsCategories.svelte';
  import PanneauFlux from '../lib/PanneauFlux.svelte';
  import RepriseOccurrence from '../lib/RepriseOccurrence.svelte';
  import RepartitionVirement from '../lib/RepartitionVirement.svelte';
  import RepartitionsEnsemble from '../lib/RepartitionsEnsemble.svelte';
  import { lignesRepartition, texteRepartition } from '../lib/repartitionLue';
  import { montrerLaCible, revealed } from '../lib/actions';
  import { texteSaisie } from '../lib/saisieLue';
  import {
    alive,
    applyMatch,
    applyBulkOccurrence,
    doublesRapprochements,
    trancherDoubleRapprochement,
    bulkOccurrencePlan,
    bulkOfferedFlows,
    bulkTransferAccounts,
    bulkTransferPlan,
    type BulkTransferLine,
    entryCandidates,
    offeredFlows,
    operationsOfferedAFlow,
    resumeOccurrence,
    type BulkOccurrenceOutcome,
    type OfferedOccurrence,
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
    inferSelection,
    unlock,
    type SubOperationDraft,
    type MatchProposal,
    type Ledger,
    type Operation,
    type OperationState,
    flowFromOperations,
    flowForTargets,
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
    listedOperations,
    divisionLevel,
    draftAmounts,
    categoryTirelire,
    readProposedCategory,
    sourceCategoryText,
    saveDivision,
    resetOperation,
    bulkPreview as apercuGroupe,
    automationFromSearch,
    olderTransfersToSameAccount,
    bulkOccurrenceRefusalMessage,
    flowTargetsRefusalMessage,
    entryReading,
    readBilanOpening,
    readSimilarGroups,
    readSimilarTo,
    classifySimilarGroup,
    type AutomationProposalOperation,
    type ClassementDOperation,
    type PartDeClassement,
    type ProposedCategory,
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
   * `AutomationSelection`, et partent tels quels dans l'automatisme qu'on enregistre.
   */
  let sel = $state({ labelPattern: '', regex: false, accountId: '', amountMin: '', amountMax: '', dateFrom: '', dateTo: '' });
  let searchOpen = $state(true);
  /** Les autres critères (#838, point 5) : repliés à l'arrivée ; dès que l'un est rempli, ils se montrent, et aucun n'agit sans se voir. */
  let autresOuverts = $state(false);
  const autresRemplis = $derived(sel.regex || [sel.accountId, sel.amountMin, sel.amountMax, sel.dateFrom, sel.dateTo].some(Boolean));
  const autresMontres = $derived(autresOuverts || autresRemplis);
  // Ils restent ouverts quand on les vide à la main : le champ ne se dérobe pas sous les doigts.
  $effect(() => {
    if (autresRemplis) autresOuverts = true;
  });
  let editingId = $state<string | undefined>(undefined);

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
  /** L'opération ouverte depuis les semblables d'une autre (#991) : elle a sa ligne tant que son panneau est ouvert, même hors de ce que la liste montre. */
  let atteinte = $state<string | undefined>(undefined);
  let error = $state('');

  // Sélection pour action groupée (D26) : ne se conserve pas, seuls ses effets restent.
  let selected = $state<Set<string>>(new Set());
  let bulkOpen = $state(false);
  let bulkCategory = $state('');
  let bulkTirelire = $state('');
  let bulkState = $state<'lock' | 'reconcile' | 'none' | 'unlock'>('lock');
  let bulkOneOff = $state<'' | 'yes' | 'no'>('');
  let automationName = $state('');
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
  /** Le flux dont les cibles reprendraient une occurrence (#445, point 6) ; vide : l'action habituelle. */
  let bulkFlow = $state('');
  /** Le compte avec lequel confirmer les virements proposés (#637) ; vide : aucun n'est choisi d'office. */
  let bulkAccount = $state('');
  /** Les opérations que l'utilisateur a retirées du groupe (#637, point 4). Ne se conserve pas. */
  let retirees = $state<Set<string>>(new Set());
  /** Répartir comme montré les virements confirmés ensemble, ou les laisser tous non affectés (#877, point 9) ; vide : rien n'est choisi d'avance. */
  let bulkReponse = $state<'' | 'repartir' | 'laisser'>('');
  /**
   * Le panneau ouvert sous une ligne pour y reprendre une occurrence d'un flux, sans ouvrir
   * l'opération (#445, point 5) ; son titre, figé à l'ouverture, nomme l'opération (D59).
   */
  let repriseLigne = $state<{ id: string; titre: string } | undefined>(undefined);

  /**
   * L'opération cochée seule, dans la liste ou hors d'elle : sa ligne seule porte le geste de rapprochement
   * (#993, point 1) ; à plusieurs, « Actions sur … » l'offre pour toutes (#445, point 6).
   */
  const cocheeSeule = $derived.by(() => {
    const vivantes = [...selected].filter((id) => app.ledger.operations.some((o) => o.id === id && !o.deletedAt));
    return vivantes.length === 1 ? vivantes[0] : undefined;
  });
  // La ligne décochée, ou une seconde cochée : le panneau ouvert sous elle se referme avec son bouton.
  $effect(() => {
    if (repriseLigne && repriseLigne.id !== cocheeSeule) repriseLigne = undefined;
  });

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
  /** Les paires évidentes, à accepter d'un geste dès qu'il y en a deux (#578, point 12), et celles que l'utilisateur a décochées. */
  const evidentes = $derived(alertes.filter((a): a is SamePairProposalAlert => a.code === 'samePairProposal' && a.obvious));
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
    if (doute.sides.some((c) => c.operationId === editingId)) editingId = undefined;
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
    if (editingId !== undefined && ids.includes(editingId)) editingId = undefined;
  }

  function ecrireRepartition(id: string, r: { ok: true; patch: Patch } | { ok: false; message: string }) {
    refus = r.ok ? [] : [r.message];
    if (!r.ok) return;
    garderALEcran(id);
    if (!app.applyEcriture(r.patch)) return;
    repartitionOuverte = undefined;
    if (editingId === id) editingId = undefined;
  }

  /**
   * Un geste qui écrit un virement, dont la répartition se propose (#877) : rien n'est écrit avant la réponse. `ligne` :
   * l'opération d'où il part ; `lignes` : celles qui restent à l'écran ; `dit` : le virement ; `faire` : ce que le geste écrit.
   */
  interface GesteVirement {
    ligne: string;
    lignes: string[];
    dit: string;
    faire: (l: Ledger) => Patch;
  }
  let gesteVirement = $state.raw<GesteVirement | undefined>(undefined);
  const repartitionDuGeste = $derived(gesteVirement && transferGestureSplit(app.ledger, gesteVirement.faire(app.ledger), gesteVirement.ligne, app.asOf));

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
    if (editingId !== undefined && g.lignes.includes(editingId)) editingId = undefined;
  }

  /** Les opérations à qui le geste « Rapprocher d’une opération prévue » s'offre sur leur ligne cochée (#445, point 5) ; dans un projet sans flux, aucune (U5). */
  const avecGeste = $derived(operationsOfferedAFlow(app.ledger));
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
    searchSelection({ ...sel, amountMin: inputToCents(sel.amountMin), amountMax: inputToCents(sel.amountMax) }),
  );

  /** Ce que la recherche retourne, sous le filtre et la période : la liste du cœur (#527), où restent les opérations sur lesquelles on vient d'agir (#435). */
  const matching = $derived(listedOperations(app.ledger, { filter, periodOnly, selection, today: app.asOf, alerts: alertes, unclassified: app.nonClassees, only: app.operationsDuGroupe?.ids, keep: ecrite && ecrite === editingId ? new Set([...restent, ecrite]) : restent }));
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
  const groupesLus = $derived(reunies ? readSimilarGroups(app.ledger).flatMap((e) => (e.kind === 'group' ? [e] : [])) : []);
  const groupeDe = $derived(new Map(groupesLus.flatMap((g) => g.operations.map((o) => [o.operationId, g] as const))));
  /** Ce que l'utilisateur choisit avant le geste, sans rien écrire (I10) : garder l'automatisme, et les opérations qu'il retire. */
  type ChoixDuGeste = { automatisme: boolean; retirees: SvelteSet<string> };
  const aucunChoix = (): ChoixDuGeste => ({ automatisme: false, retirees: new SvelteSet() });
  /** Le panneau ouvert d'un groupe ; son titre est figé à l'ouverture (D59). Rien ne s'en conserve (I10). */
  let groupeOuvert = $state<(ChoixDuGeste & { key: string; titre: string; categoryId: string; proposee: ProposedCategory | null }) | undefined>(undefined);
  /** Les choix de la proposition que porte le panneau d'une opération (#991). */
  let choixSemblables = $state<ChoixDuGeste>(aucunChoix());
  let refusGroupe = $state('');

  /** Ce que la ligne d'une opération propose ne se cache pas dans un groupe (#990, point 1). */
  const porteUneProposition = (id: string) =>
    repartitions.has(id) || repartitionsEnDoute.has(id) || ordresProposes.has(id) || !!comptesProposes.get(id)?.length || pairesProposees.has(id) || memesProposees.has(id) || proposals.has(id);
  /** Une opération d'un groupe garde aussi sa ligne le temps qu'on agit sur elle : panneau ouvert, question posée, ou geste du rapport. */
  const sortie = (id: string) => porteUneProposition(id) || id === editingId || id === repriseLigne?.id || id === gesteVirement?.ligne || id === operationDemandee;

  /** La liste telle qu'elle se montre : un groupe à la place de la première de ses opérations, les autres à la leur. */
  type Entree = { groupe: SimilarGroup & { key: string } } | { op: Operation };
  const entrees = $derived.by(() => {
    const vus = new Set<string>();
    const liste: Entree[] = [];
    for (const op of operations) {
      const groupe = groupeDe.get(op.id);
      if (!groupe) liste.push({ op });
      else if (!vus.has(groupe.key)) {
        vus.add(groupe.key);
        liste.push({ groupe });
        // Sous lui, dans l'ordre de la lecture, celles dont la ligne reste, que le groupe soit ouvert ou fermé.
        for (const membre of groupe.operations) if (sortie(membre.operationId)) liste.push({ op: operationParId(membre.operationId) });
      }
    }
    // En tête quand la recherche, l'affichage ou la tranche ne la montrent pas (#991).
    if (atteinte && atteinte === editingId && !liste.some((e) => 'op' in e && e.op.id === atteinte)) liste.unshift({ op: operationParId(atteinte) });
    return liste;
  });

  function basculerGroupe(g: SimilarGroup) {
    refusGroupe = '';
    if (groupeOuvert?.key === g.key) {
      groupeOuvert = undefined;
      return;
    }
    // Un seul panneau à la fois, celui d'un groupe ou celui d'une opération.
    editingId = undefined;
    repriseLigne = undefined;
    panneauFlux = undefined;
    groupeOuvert = { key: g.key, titre: `Classer « ${g.counterpart} » — ${g.count} opérations semblables`, categoryId: g.proposedCategory?.categoryId ?? '', proposee: g.proposedCategory, ...aucunChoix() };
  }

  /** Les opérations classées à la main d'où vient une catégorie proposée (#992). */
  const vosClassements = (n: number) => (n === 1 ? 'une opération semblable que vous avez classée' : `${n} opérations semblables que vous avez classées`);

  function retirerDuGeste(choix: ChoixDuGeste, id: string) {
    refusGroupe = '';
    if (!choix.retirees.delete(id)) choix.retirees.add(id);
  }

  /** Ouvrir une opération depuis son groupe : le même panneau que depuis sa ligne. */
  function ouvrirDuGroupe(o: AutomationProposalOperation) {
    startEdit(operationParId(o.operationId));
  }

  /** De même depuis le panneau d'une semblable (#991) : sa ligne vient à l'écran. */
  async function ouvrirUneSemblable(o: AutomationProposalOperation) {
    startEdit(operationParId(o.operationId));
    atteinte = o.operationId;
    await tick();
    montrerLaCible('data-operation', o.operationId);
  }

  /**
   * Les semblables de l'opération ouverte (#991) : lues au cœur dès que son panneau l'a écrite en une seule
   * ligne qui porte une catégorie, celle du geste ; rien quand le groupe n'a ni non traitée ni automatisme.
   */
  const semblables = $derived.by(() => {
    if (!editingId || ecrite !== editingId || level !== undefined || operationsParId.get(editingId)?.state !== 'locked') return undefined;
    const [ligne, autre] = allocByOp.get(editingId) ?? [];
    if (!ligne?.categoryId || autre) return undefined;
    const lue = readSimilarTo(app.ledger, editingId);
    if (!lue.ok || !lue.group || (!lue.count && !lue.group.automation)) return undefined;
    return { ...lue.group, operations: lue.operations, count: lue.count, total: lue.total, categoryId: ligne.categoryId };
  });

  /** Ce que le geste demanderait, pour ce qui est choisi à cet instant : du panneau d'un groupe, ou de celui d'une opération. */
  const demandeGroupe = $derived.by(() => {
    const ouvert = groupeOuvert;
    const g = ouvert ? groupesLus.find((x) => x.key === ouvert.key) : semblables;
    if (!g) return undefined;
    const choix = ouvert ?? choixSemblables;
    return {
      key: g.key,
      categoryId: ouvert ? ouvert.categoryId : semblables!.categoryId,
      excluded: g.operations.map((o) => o.operationId).filter((id) => choix.retirees.has(id)),
      // Sans semblable à classer, le geste n'est que l'automatisme : son bouton le garde, sans case.
      withAutomation: !!g.automation && (choix.automatisme || !g.count),
      restantes: g.operations.filter((o) => !choix.retirees.has(o.operationId)).length,
      automatismeSeul: !g.count,
    };
  });
  /** La proposition du geste (#989, point 4), refaite à chaque changement ; rien n'est écrit. */
  const propositionGroupe = $derived(demandeGroupe?.categoryId ? classifySimilarGroup(app.ledger, demandeGroupe) : undefined);
  const classees = $derived(new Map(propositionGroupe?.ok ? propositionGroupe.classified.map((c) => [c.operationId, c]) : []));

  /** Le bouton du geste : le nombre d'opérations que sa proposition classe. */
  const classerDit = $derived.by(() => {
    const n = propositionGroupe?.ok ? propositionGroupe.classified.length : (demandeGroupe?.restantes ?? 0);
    return n === 1 ? 'Classer l’opération' : `Classer les ${n} opérations`;
  });

  /** Le classement en mots : catégorie, tirelire s'il y en a une, puis l'état comme à l'aperçu de l'action groupée. */
  function classementDit(c: ClassementDOperation): string {
    const feuilles = (parts: PartDeClassement[], c0?: string, t0?: string): string[] =>
      parts.flatMap((p) => {
        const categorie = p.categoryId ?? c0;
        const tirelire = p.tirelireId ?? t0;
        return p.parts ? feuilles(p.parts, categorie, tirelire) : [[categoryName(categorie), tirelireName(tirelire)].filter(Boolean).join(' / ')];
      });
    return `${feuilles(c.parts).filter(Boolean).join(' + ') || 'sans catégorie'} · ${stateLabel(c.state)}`;
  }

  /** Le geste écrit la proposition montrée, ou rien (#989, point 4). */
  function classerGroupe() {
    const demande = demandeGroupe;
    const vu = propositionGroupe;
    if (!demande || !vu?.ok) return;
    refusGroupe = '';
    const categorie = categoryName(demande.categoryId);
    const r = app.classerSemblables(demande, vu);
    if (!r) return;
    if (!r.ok) {
      refusGroupe = r.message;
      return;
    }
    const n = r.classified.length;
    const autres = r.others.length;
    saved = [
      demande.automatismeSeul ? '' : `${n} opération${n > 1 ? 's classées' : ' classée'} dans « ${categorie} ».`,
      r.automation ? `Automatisme enregistré : ${r.automation.says}.${autres ? ` Il a classé ${autres} autre${autres > 1 ? 's opérations' : ' opération'}.` : ''}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    groupeOuvert = undefined;
    editingId = undefined;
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
    const quoi = r.operation ? `${r.operation.origin === 'imported' ? 'l’opération importée' : 'la saisie'} « ${r.operation.label} » du ${shortDate(r.date)}` : `« ${r.flow?.name ?? '?'} » prévu le ${shortDate(r.date)}`;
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

  /** D22 : l'état dit qui a le droit d'écrire, pas ce que l'opération est. */
  function stateLabel(s: OperationState): string {
    return { untreated: 'non traitée', reconciled: 'classée automatiquement', locked: 'verrouillée' }[s];
  }

  function startEdit(op: Operation) {
    groupeOuvert = undefined;
    editingId = op.id;
    // L'opération ouverte offre elle-même la reprise d'une occurrence : un seul panneau à la fois.
    if (repriseLigne?.id === op.id) repriseLigne = undefined;
    if (panneauFlux) panneauFlux = undefined;
    openLevel(op, undefined);
    newCategory = '';
    oneOff = !!op.oneOff;
    ecrite = undefined;
    atteinte = undefined;
    choixSemblables = aucunChoix();
    refusGroupe = '';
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
    refusGroupe = '';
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
        editingId = undefined;
        return;
      }
      newCategory = '';
    }
    openLevel(op, level);
  }

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
  }

  function selectAllVisible() {
    selected = new Set(matching.map((o) => o.id));
  }

  /** Un geste : ne garder cochées que les opérations que la liste montre. */
  function retirerHorsListe() {
    selected = new Set([...selected].filter((id) => affichees.has(id)));
  }

  /** Cibles de l'action : les lignes cochées, sinon tout ce que la recherche retourne. */
  const targets = $derived(selected.size ? [...selected] : matching.map((o) => o.id));

  /** Les opérations dont la liste porte la ligne à cet instant, tranche comprise ; celles d'un groupe affiché le sont (#990). */
  const affichees = $derived(new Set(operations.flatMap((o) => [o.id, ...(groupeDe.get(o.id)?.operations.map((x) => x.operationId) ?? [])])));
  /** Les cibles de l'action dont la ligne n'est pas affichée : sorties du filtre, ou dans la tranche suivante (D26, D36 ; principe 4). */
  const horsListe = $derived(targets.filter((id) => !affichees.has(id)).length);
  const dontHorsListe = $derived(horsListe ? ` (dont ${horsListe} hors de la liste)` : '');
  /** Les opérations que « Tout cocher » cocherait et que la liste n'affiche pas encore. */
  const nbAffichees = $derived(matching.filter((o) => affichees.has(o.id)).length);
  const pasEncoreAffichees = $derived(matching.length - nbAffichees);
  /** Les lignes de la liste d'état « non traitée » qui n'ont pas cet état : elles s'y trouvent par une proposition (#435, #488). */
  const parProposition = $derived(filter === 'untreated' ? matching.filter((o) => o.state !== 'untreated').length : 0);

  function clearSelection() {
    selected = new Set();
    bulkOpen = false;
  }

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
   * Reprendre une occurrence d'un flux par l'action groupée (#445, point 6) : les flux offerts aux
   * cibles, ou pourquoi aucun ; le flux choisi, s'il est encore offert ; ce que chaque cible prendra.
   * Rien ne s'écrit avant « Appliquer » (I10, point 9).
   */
  const bulkFlux = $derived(bulkOpen ? bulkOfferedFlows(app.ledger, targets) : { flows: [] as PlannedFlow[] });
  const bulkFlowChoisi = $derived(bulkFlux.flows.some((f) => f.id === bulkFlow) ? bulkFlow : '');
  /*
   * Confirmer ensemble les virements proposés (#637) : les comptes proposés aux cibles, le compte choisi
   * s'il l'est encore, et l'aperçu calculé au cœur, qu'« Appliquer » écrit tel quel (I10, point 6).
   */
  const bulkComptes = $derived(bulkOpen ? bulkTransferAccounts(app.ledger, targets) : []);
  const bulkCompteChoisi = $derived(!bulkFlowChoisi && bulkComptes.some((c) => c.accountId === bulkAccount) ? bulkAccount : '');
  // Changer de compte ou de cibles recoche tout, et repose la question de la répartition.
  const groupeVise = $derived(`${bulkCompteChoisi} ${targets.join(' ')}`);
  $effect(() => {
    void groupeVise;
    untrack(() => {
      if (retirees.size) retirees = new Set();
      bulkReponse = '';
    });
  });
  const bulkVirements = $derived(bulkCompteChoisi ? bulkTransferPlan(app.ledger, targets, bulkCompteChoisi, retirees, app.asOf) : undefined);
  const aConfirmer = $derived(bulkVirements ? bulkVirements.lines.filter((l) => !retirees.has(l.operationId)).length : 0);
  function retirerDuGroupe(id: string) {
    const next = new Set(retirees);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    retirees = next;
  }
  const sensVirement = (l: BulkTransferLine) => `Virement ${l.direction} ${bulkVirements?.accountName ?? ''}`;
  const bulkReprises = $derived<BulkOccurrenceOutcome[]>(bulkOpen && bulkFlowChoisi ? bulkOccurrencePlan(app.ledger, targets, bulkFlowChoisi) : []);
  // Aucune cible concernée, ou un projet sans flux : le panneau ne parle pas de la reprise (U1, U5).
  const bulkRefus = $derived(bulkOccurrenceRefusalMessage(bulkFlux.refusal));
  /*
   * « En faire un flux prévu » depuis la sélection (#457, point 3) : les cibles concernées, et le flux
   * qu'elles donnent ensemble, ou pourquoi aucun. Sans ligne cochée ni critère de recherche, rien n'est
   * désigné : le panneau n'en parle pas.
   */
  const fluxDesCibles = $derived(bulkOpen && (selected.size > 0 || selectionActive) ? flowForTargets(app.ledger, targets, app.asOf, 'apercu') : { concerned: [] as string[] });
  const fluxRefus = $derived(flowTargetsRefusalMessage(fluxDesCibles.refusal));
  const operationsParId = $derived(new Map(app.ledger.operations.map((o) => [o.id, o])));
  const operationParId = (id: string) => operationsParId.get(id)!;

  /** Aperçu obligatoire (D26) : ce que l'action changerait, avant de l'appliquer. */
  const bulkPreview = $derived(
    !bulkOpen || bulkFlowChoisi || bulkCompteChoisi ? [] : apercuGroupe(app.ledger, targets, bulkActionValue()).map((p) => ({
      label: p.label,
      from: stateLabel(p.before),
      to: stateLabel(p.after),
      repartition: p.repartition ? [p.repartition.text, p.repartition.note].filter(Boolean).join('. ') : '',
    })),
  );

  /** « Appliquer » avec un compte choisi : les virements que montre l'aperçu, cochés, et eux seuls (#637). */
  function applyBulkVirements() {
    if (!bulkVirements || !aConfirmer) return;
    const { distributed } = bulkVirements;
    if (distributed && !bulkReponse) return;
    const reparties = distributed && bulkReponse === 'repartir' ? distributed : undefined;
    refus = reparties && !reparties.ok ? [`${reparties.message} Rien n’a été écrit.`] : [];
    if (refus.length) return;
    const n = aConfirmer;
    const nom = bulkVirements.accountName;
    if (n > 20 && !confirm(`Confirmer ${n} virements avec « ${nom} » ?`)) return;
    const confirmes = bulkVirements.lines.filter((l) => !retirees.has(l.operationId)).map((l) => l.operationId);
    const patch = reparties?.ok ? reparties.patch : bulkVirements.patch;
    restent = new Set([...restent, ...confirmes]);
    if (!app.applyPatch(patch)) return;
    bulkReponse = '';
    // Confirmée ici, fût-ce avec un autre compte, une opération n'attend plus la réponse de sa ligne.
    if (gesteVirement?.lignes.some((id) => confirmes.includes(id))) gesteVirement = undefined;
    saved = `${n} virement(s) confirmé(s) avec « ${nom} ».`;
    bulkAccount = '';
    clearSelection();
  }

  function applyBulk() {
    if (bulkCompteChoisi) {
      applyBulkVirements();
      return;
    }
    if (bulkFlowChoisi) {
      applyBulkReprise();
      return;
    }
    const n = targets.length;
    if (n > 20 && !confirm(`Appliquer à ${n} opérations ?`)) return;
    const patch = applyBulkAction(app.ledger, targets, bulkActionValue());
    if (!app.applyPatch(patch)) return;
    saved = `${n - (patch.protegees?.length ?? 0)} opération(s) modifiée(s).`;
    clearSelection();
  }

  /**
   * « Appliquer » avec un flux choisi : les reprises que montre l'aperçu, et elles seules — ni
   * catégorie, ni tirelire, ni état (#445, point 6). Les opérations reprises restent à l'écran, quel que
   * soit le filtre d'affichage : leur ligne dit ce qu'elles reprennent (point 7).
   */
  function applyBulkReprise() {
    const n = bulkReprises.filter((r) => r.occurrence).length;
    const nom = flowName(bulkFlowChoisi);
    if (n > 20 && !confirm(`Rapprocher ${n} opérations de « ${nom} » ?`)) return;
    const patch = applyBulkOccurrence(app.ledger, targets, bulkFlowChoisi, bulkReprises);
    restent = new Set([...restent, ...patch.operations.map((o) => o.id)]);
    if (!appliquer(patch)) return;
    const faites = n - (patch.refus?.length ?? 0);
    saved = `${faites} opération${faites > 1 ? 's rapprochées' : ' rapprochée'} de « ${nom} ».`;
    bulkFlow = '';
    clearSelection();
  }

  /** Ce qu'une cible reprendra : l'occurrence, ou la saisie qui la corrige ou la masque (D88). */
  function occurrenceText(flowId: string, occ: OfferedOccurrence): string {
    if (occ.season) return `la saison « ${flowName(flowId)}, ${occ.season.label} »`;
    const prevue = `« ${flowName(flowId)} » prévu le ${shortDate(occ.date)}`;
    return occ.entry ? `la saisie « ${occ.entry.label} » du ${shortDate(occ.entry.date)}, qui ${occ.entry.amount === 0 ? 'masque' : 'corrige'} ${prevue}` : prevue;
  }

  /**
   * Enregistrer la recherche et ses actions comme automatisme (D39) : la sélection part telle
   * quelle, sans inférence — c'est ce que l'utilisateur vient d'écrire. Jamais avec une reprise (D24 ;
   * #445, point 6).
   */
  function saveAutomation() {
    if (bulkFlowChoisi || bulkCompteChoisi) return;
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

  /** Chemin inverse (D26) : à partir des lignes cochées, remplir les champs de recherche. */
  function guessFilter() {
    const ops = app.ledger.operations.filter((o) => selected.has(o.id));
    const guess = inferSelection(ops);
    sel.labelPattern = guess.labelPattern ?? '';
    sel.regex = true;
    sel.accountId = guess.accountId ?? '';
    sel.amountMin = guess.amountMin !== undefined ? centsToInput(guess.amountMin) : '';
    sel.amountMax = guess.amountMax !== undefined ? centsToInput(guess.amountMax) : '';
    searchOpen = true;
  }

  /** « Modifier » un automatisme proposé (#537, point 8) : la recherche et les actions en sont remplies, l'aperçu ouvert. */
  const aModifier = app.automatismeAModifier;
  if (aModifier) {
    app.automatismeAModifier = undefined;
    app.nonClassees = app.operationsDuGroupe = undefined;
    filter = 'untreated';
    const s = aModifier.selection;
    sel = { labelPattern: s.labelPattern ?? '', regex: true, accountId: s.accountId ?? '', amountMin: centsToInput(s.amountMin), amountMax: centsToInput(s.amountMax), dateFrom: '', dateTo: '' };
    bulkCategory = aModifier.action.categoryId ?? '';
    bulkTirelire = aModifier.action.tirelireId ?? '';
    bulkState = aModifier.action.state ?? 'reconcile';
    bulkOpen = true;
  }

  function resetSearch() {
    sel = { labelPattern: '', regex: false, accountId: '', amountMin: '', amountMax: '', dateFrom: '', dateTo: '' };
    autresOuverts = false;
  }

  function acceptMatch(p: MatchProposal) {
    appliquer(applyMatch(app.ledger, p));
    editingId = undefined;
  }

  /** Désigner un virement est une modification manuelle : elle verrouille (D22), et s'apparie à l'autre côté s'il est seul candidat (#488, point 4). */
  function markTransfer(op: Operation, liste: HTMLSelectElement) {
    const accountId = liste.value;
    if (!accountId) return;
    liste.value = ''; // fermer le panneau, puis choisir le même compte, reste un choix
    ecrireVirement({ ligne: op.id, lignes: [op.id], dit: `Virement ${op.amount > 0 ? 'depuis' : 'vers'} ${accountName(accountId)}`, faire: (l) => designateTransfer(l, op.id, accountId) });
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
    repriseLigne = undefined;
    editingId = undefined;
  }

  /** Le geste de la ligne (#445, point 5) : ouvre sous elle, sans ouvrir l'opération, le panneau de la reprise ; le refermer n'écrit rien. */
  function basculerRepriseLigne(op: Operation) {
    if (repriseLigne?.id === op.id) {
      repriseLigne = undefined;
      return;
    }
    if (editingId === op.id) editingId = undefined;
    groupeOuvert = undefined;
    repriseLigne = { id: op.id, titre: `Rapprocher d’une opération prévue — ${op.label}` };
  }

  /** Déverrouiller : l'opération repart aux automatismes, sans rien perdre (D22). */
  function unlockOp(op: Operation) {
    app.upsert('operations', unlock(op));
  }

  /** L'opération bancaire reprend la saisie qui annonçait le même mouvement : l'utilisateur valide (D88, principe 4.4). */
  function acceptEntry(op: Operation, entry: Operation) {
    appliquer(resumeEntry(app.ledger, op.id, entry.id));
    editingId = undefined;
  }

  /** Défaire la reprise : ce que l'opération reprenait compte de nouveau (D88). */
  function undoReprise(op: Operation) {
    app.applyPatch(undoResumption(app.ledger, op.id));
    editingId = undefined;
  }

  /**
   * Repartir de zéro : plus de reprise, plus de virement, plus de ventilation. Appariée, l'opération
   * défait l'appariement des deux côtés : l'autre côté ne la désigne plus (#488, point 5).
   */
  function unlink(op: Operation) {
    app.applyEcriture(resetOperation(app.ledger, op.id));
    editingId = undefined;
  }

  /*
   * « En faire un flux prévu » (#457) : le panneau du flux que proposent l'opération ouverte, ou les
   * cibles concernées d'une sélection, un seul ouvert à la fois (point 4). Pour un virement vers un compte
   * où le budget demande un ordre, il est ouvert d'avance dans l'opération : c'est le bloc de #435
   * (points 1 et 11). Rien ne s'écrit avant son « Enregistrer » (I10, point 10).
   */
  let panneauFlux = $state<{ source: 'operation'; id: string; titre: string } | { source: 'selection'; ids: string[]; titre: string } | undefined>(undefined);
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
    panneauFlux = { source: 'operation', id: op.id, titre: `${ordre ? 'En faire votre ordre permanent' : 'En faire un flux prévu'} — ${op.label}` };
  }

  function ouvrirFluxSelection(ids: string[]) {
    editingId = undefined;
    panneauFlux = { source: 'selection', ids, titre: `En faire un flux prévu — ${ids.length} opérations` };
  }

  /**
   * Le flux et ses reprises s'écrivent dans le même geste (#456, point 8 ; #457, point 9). Les
   * opérations reprises restent à l'écran, quel que soit le filtre d'affichage : leur ligne dit ce
   * qu'elles reprennent.
   */
  function ecrireFlux(r: { flow: PlannedFlow; patch: Patch }) {
    const depuisSelection = panneauFlux?.source === 'selection';
    for (const o of r.patch.operations) garderALEcran(o.id);
    if (!app.applyEcriture({ ...r.patch, plannedFlows: [r.flow] })) return;
    const n = r.patch.operations.length;
    saved = `Flux prévu « ${r.flow.name} » enregistré · il rapproche ${n} opération${n > 1 ? 's' : ''}.`;
    panneauFlux = undefined;
    editingId = undefined;
    if (depuisSelection) clearSelection();
  }

  /** Une saisie reprise ne se supprime pas tant que la reprise tient (#306, point 9). */
  function remove(op: Operation) {
    const question = op.origin === 'imported' ? `Supprimer « ${op.label} » ? (un réimport la fera revenir)` : `Supprimer « ${op.label} » ?`;
    if (supprimerOperations([op.id], question)) editingId = undefined;
  }
</script>

<!-- Le geste sur des semblables, le même au panneau d'un groupe (#990) et à celui d'une opération (#991). -->
{#snippet operationsDuGeste(operations: AutomationProposalOperation[], choix: ChoixDuGeste, ouvrir: (o: AutomationProposalOperation) => void)}
  <div>
    {#each operations as o (o.operationId)}
      {@const change = classees.get(o.operationId)}
      <div class="row membre" data-membre={o.operationId}>
        <label class="cocher" aria-label="Classer l’opération {o.label} du {shortDate(o.date)}">
          <input type="checkbox" checked={!choix.retirees.has(o.operationId)} onchange={() => retirerDuGeste(choix, o.operationId)} />
        </label>
        <div class="label">
          <button class="ouvrir-operation" type="button" onclick={() => ouvrir(o)}>{o.label}</button>
          <span class="sub">{shortDate(o.date)}</span>
          {#if change}<span class="sub avant-apres">{classementDit(change.before)} → {classementDit(change.after)}</span>{/if}
        </div>
        <div class="num {o.amount > 0 ? 'pos' : ''}">{money(o.amount)}</div>
      </div>
    {/each}
  </div>
{/snippet}

{#snippet phraseDeLAutomatisme(says: string)}
  <p class="small muted phrase-automatisme" style="margin:0;overflow-wrap:anywhere">{says}</p>
{/snippet}

{#snippet caseDeLAutomatisme(says: string, choix: ChoixDuGeste)}
  <div>
    <label class="f check"><input type="checkbox" bind:checked={choix.automatisme} onchange={() => (refusGroupe = '')} /> Classer de même les prochaines opérations semblables</label>
    {@render phraseDeLAutomatisme(says)}
  </div>
{/snippet}

{#snippet autresEtRefus()}
  {#if propositionGroupe?.ok && propositionGroupe.automation && propositionGroupe.others.length}
    <div class="autres-classees">
      <h3 style="margin-top:0">L’automatisme classe aussi, sans les verrouiller</h3>
      {#each propositionGroupe.others as c (c.operationId)}
        <div class="row">
          <div class="label">{c.label}<span class="sub">{shortDate(c.date)}</span><span class="sub avant-apres">{classementDit(c.before)} → {classementDit(c.after)}</span></div>
          <div class="num {c.amount > 0 ? 'pos' : ''}">{money(c.amount)}</div>
        </div>
      {/each}
    </div>
  {/if}
  {#if propositionGroupe && !propositionGroupe.ok}<div class="err">{propositionGroupe.message}</div>{/if}
  {#if refusGroupe}<div class="err">{refusGroupe}</div>{/if}
{/snippet}

{#snippet ligneGroupe(g: SimilarGroup)}
  <!-- Des non traitées semblables, en une ligne (#990) : la frapper ouvre ou referme son panneau. -->
  <button class="row ligne-groupe" type="button" data-groupe={g.key} aria-expanded={groupeOuvert?.key === g.key} onclick={() => basculerGroupe(g)}>
    <span class="label"><strong>{g.counterpart}</strong><span class="sub">{accountName(g.accountId)} · {g.count} opérations semblables</span></span>
    <span class="num {g.total > 0 ? 'pos' : ''}">{money(g.total)}</span>
  </button>
  {#if groupeOuvert?.key === g.key && demandeGroupe}
    {@const ouvert = groupeOuvert}
    <form class="edit attached panneau-groupe" use:revealed onsubmit={(e) => { e.preventDefault(); classerGroupe(); }}>
      <p class="titre-panneau">{ouvert.titre}</p>
      {@render operationsDuGeste(g.operations, ouvert, ouvrirDuGroupe)}
      <label class="f">Catégorie
        <select bind:value={ouvert.categoryId} onchange={() => (refusGroupe = '')}>
          <option value="">—</option>
          <OptionsCategories />
        </select>
      </label>
      {#if ouvert.proposee}
        <!-- D'où vient la catégorie sur laquelle la liste s'est ouverte (#992) ; rien ne s'écrit avant le bouton. -->
        <p class="small muted" data-categorie-proposee style="margin:0;overflow-wrap:anywhere">Proposée : « {ouvert.proposee.name} », d’après {ouvert.proposee.from === 'classified' ? vosClassements(ouvert.proposee.count) : 'la catégorie de la banque'}.</p>
      {/if}
      {#if g.automation}{@render caseDeLAutomatisme(g.automation.says, ouvert)}{/if}
      {@render autresEtRefus()}
      <div class="actions" style="margin:0">
        <button class="btn primary" type="submit" disabled={!propositionGroupe?.ok}>{classerDit}</button>
        <button class="btn" type="button" onclick={() => (groupeOuvert = undefined)}>Fermer</button>
      </div>
    </form>
  {/if}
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
    <div class="grid recherche-libelle">
      <label class="f">Libellé contient
        <input bind:value={sel.labelPattern} placeholder="SUPERMARCHE" />
      </label>
    </div>
    <div class="grid" id="autres-criteres" hidden={!autresMontres} style:display={autresMontres ? null : 'none'}>
      <label class="f check"><input type="checkbox" bind:checked={sel.regex} /> Expression régulière</label>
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
        <button class="btn small" type="button" aria-expanded={autresMontres} aria-controls="autres-criteres" onclick={() => (autresOuverts = !autresOuverts)}>Expression régulière, compte, montants, dates</button>
      {/if}
      <!-- Rien à effacer à l'arrivée : la place va à la liste (#838, point 5). -->
      {#if sel.labelPattern || autresRemplis}<button class="btn small" onclick={resetSearch}>Effacer</button>{/if}
      {#if selected.size}<button class="btn small" onclick={guessFilter}>Deviner d’après la sélection</button>{/if}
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
  <button class="btn small primary" onclick={() => { bulkOpen = !bulkOpen; bulkAccount = ''; }}>
    {bulkOpen ? 'Masquer les actions' : `Actions sur ${targets.length} opération(s)${dontHorsListe}`}
  </button>
  <button class="btn small" onclick={selectAllVisible}>Tout cocher ({matching.length}{pasEncoreAffichees ? `, dont ${pasEncoreAffichees} pas encore affichée(s)` : ''})</button>
  {#if selected.size}<button class="btn small" onclick={clearSelection}>Décocher</button>{/if}
  {#if selected.size && horsListe}<button class="btn small retirer-hors-liste" onclick={retirerHorsListe}>Décocher les {horsListe} hors de la liste</button>{/if}
</div>
{#if parProposition}
  <p class="sub par-proposition" style="margin-top:0">La liste compte {matching.length} opération(s) : {matching.length - parProposition} non traitée(s) et {parProposition} à traiter par proposition (un ordre permanent{repartitions.size ? ', un virement ou un retour à répartir' : ''}{memesProposees.size ? ', un virement interne ou une même opération venue de deux relevés' : ' ou un virement interne'}).</p>
{/if}

{#if saved}<div class="card ok"><div class="sub">{saved}</div></div>{/if}

{#if refus.length}
  <div class="card refus-rapprochement" data-refus-rapprochement>
    {#each refus as message}<div class="err">{message}</div>{/each}
  </div>
{/if}

{#if doubles.length}
  <!-- Un double rapprochement (#481, point 3) : deux opérations rapprochent la même occurrence ou la même saisie, chacune de bon droit (I8). Rien n'est défait sans l'utilisateur (I10) : il choisit celle qui garde le rapprochement. -->
  <div class="card double-rapprochement" data-double-rapprochement>
    <h3 style="margin-top:0">Rapprochement en double</h3>
    {#each doubles as d (d.occurrence ? `${d.occurrence.flowId}|${d.occurrence.date}` : (d.entry?.id ?? d.operations.map((o) => o.id).join('|')))}
      <p class="sub" style="margin-top:0">
        {#if d.occurrence}L’occurrence « {d.occurrence.flow?.name ?? '?'} » du {shortDate(d.occurrence.date)} est rapprochée par plusieurs opérations, qui comptent chacune pour leur montant : choisissez celle qui garde le rapprochement.
        {:else if d.crossed}Ces opérations se rapprochent l’une l’autre : une seule compte, celle du {shortDate(d.operations.find((o) => o.id === d.crossed!.countedId)!.date)}, jusqu’à votre choix. Choisissez celle qui garde le rapprochement, et compte.
        {:else}{d.entry!.origin === 'imported' ? 'L’opération importée' : 'La saisie'} « {d.entry!.label} » du {shortDate(d.entry!.date)}, {money(d.entry!.amount)}, est rapprochée par plusieurs opérations, qui comptent chacune pour leur montant : choisissez celle qui garde le rapprochement.{/if}
      </p>
      {#each d.operations as o (o.id)}
        <div class="row" style="align-items:center">
          <span class="label"><strong>{o.label}</strong> <span class="small">{shortDate(o.date)} · {money(o.amount)}</span></span>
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
      {selected.size ? `${selected.size} opération(s) cochée(s)` : `les ${matching.length} opération(s) trouvée(s)`}{dontHorsListe}
      {#if selected.size && horsListe}<button class="btn small retirer-hors-liste" type="button" onclick={retirerHorsListe}>Décocher les {horsListe} hors de la liste</button>{/if}
    </p>
    {#if bulkCompteChoisi}
      <!-- Un compte choisi : un seul geste à la fois (#637, point 2). -->
    {:else if bulkFlux.flows.length}
      <label class="f">Rapprocher d’une opération prévue
        <select bind:value={bulkFlow}>
          <option value="">— (ne pas rapprocher)</option>
          {#each bulkFlux.flows as f (f.id)}<option value={f.id}>{f.name} · {money(f.amount)}</option>{/each}
        </select>
      </label>
    {:else if bulkRefus}
      <p class="sub reprise-refus" style="margin:0">Rapprocher d’une opération prévue : {bulkRefus}</p>
    {/if}
    {#if bulkComptes.length && !bulkFlowChoisi}
      <label class="f compte-virements">Confirmer les virements avec un compte
        <select bind:value={bulkAccount}>
          <option value="">— (ne pas confirmer)</option>
          {#each bulkComptes as c (c.accountId)}<option value={c.accountId}>{c.accountName} · {c.count} opération(s)</option>{/each}
        </select>
      </label>
    {/if}
    {#if bulkCompteChoisi}
      <p class="sub" style="margin:0">Chaque opération cochée devient un virement avec « {bulkVirements!.accountName} » et se verrouille. Seules ces confirmations s’appliquent : ni catégorie, ni tirelire, ni état.</p>
    {:else if bulkFlowChoisi}
      <p class="sub" style="margin:0">Chaque opération est rapprochée de l’occurrence libre de « {flowName(bulkFlowChoisi)} » la plus proche de sa date, et se verrouille : l’opération prévue ne compte plus, celle du relevé compte à sa place. Seuls ces rapprochements s’appliquent : ni catégorie, ni tirelire, ni état.</p>
    {:else}
    <div class="grid">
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
    {/if}
    {#if fluxDesCibles.proposal}
      <div class="actions flux-selection" style="margin:0">
        <button class="btn small" type="button" aria-expanded={panneauFlux?.source === 'selection'} onclick={() => (panneauFlux?.source === 'selection' ? (panneauFlux = undefined) : ouvrirFluxSelection(fluxDesCibles.concerned))}>En faire un flux prévu</button>
        <span class="sub">{fluxDesCibles.concerned.length} opération(s) concernée(s) sur {targets.length} visée(s)</span>
      </div>
    {:else if fluxRefus}
      <p class="sub flux-refus" style="margin:0">En faire un flux prévu : aucun flux, {fluxRefus} ({fluxDesCibles.concerned.length} opération(s) concernée(s) sur {targets.length} visée(s))</p>
    {/if}
    <h3>Aperçu</h3>
    {#if bulkVirements}
      <!-- Chaque opération concernée, nommée et retirable avant le geste (#637, points 3 et 4). -->
      <div class="card apercu-virements">
        {#each bulkVirements.lines as l (l.operationId)}
          <div class="row">
            <label class="cocher" aria-label="Confirmer l’opération {l.label}">
              <input type="checkbox" checked={!retirees.has(l.operationId)} onchange={() => retirerDuGroupe(l.operationId)} />
            </label>
            <div class="label">{l.label}
              <span class="sub">{shortDate(l.date)} · {l.accountName} · {sensVirement(l)}</span>
              {#if l.pairedWith}<span class="sub appariement">S’appariera avec « {l.pairedWith.label} » du {shortDate(l.pairedWith.date)}</span>{/if}
              {#if l.split}
                {#each lignesRepartition(l.split) as ligne}<span class="sub repartition-apercue">{ligne}</span>{/each}
              {/if}
              {#if l.otherAccounts.length}<span class="sub autres-comptes">Aussi proposée : {l.otherAccounts.map((a) => a.accountName).join(', ')}</span>{/if}
            </div>
            <div class="num {l.amount > 0 ? 'pos' : ''}" style="white-space:nowrap">{money(l.amount)}</div>
          </div>
        {/each}
        {#if bulkVirements.notConcerned.length}
          <p class="sub non-concernees" style="margin-bottom:0">{bulkVirements.notConcerned.length} opération(s) non concernée(s) par ce compte : elles ne changent pas.</p>
        {/if}
      </div>
      {#if bulkVirements.distributed}
        <fieldset class="reponse-repartition" style="border:0;margin:0;padding:0;min-width:0">
          <legend class="sub" style="padding:0">Ces virements peuvent se répartir entre les tirelires du compte. Pour en corriger un, décochez-le et confirmez-le seul.</legend>
          <label class="f check"><input type="radio" name="reponse-repartition" value="repartir" bind:group={bulkReponse} /><span>Les répartir comme montré</span></label>
          <label class="f check"><input type="radio" name="reponse-repartition" value="laisser" bind:group={bulkReponse} /><span>Les laisser tous non affectés</span></label>
        </fieldset>
      {/if}
    {:else if bulkFlowChoisi}
      <!-- Pour chaque cible, l'occurrence qu'elle prendra, avec l'écart, ou pourquoi elle n'en prend aucune (#445, point 6). -->
      <div class="card apercu-reprises">
        {#each bulkReprises as r (r.operationId)}
          {@const o = operationParId(r.operationId)}
          <div class="row">
            <div class="label">{o.label}
              <span class="sub">
                {shortDate(o.date)} · {money(o.amount)} ·
                {#if r.occurrence}
                  {stateLabel(o.state)} → rapprochée de {occurrenceText(bulkFlowChoisi, r.occurrence)}{r.occurrence.season ? '' : ` · écart ${r.occurrence.gap === 0 ? 'nul' : money(r.occurrence.gap)}`} · verrouillée
                {:else if r.refusal === 'notConcerned'}
                  non concernée : {o.origin === 'imported' ? 'elle est déjà rapprochée d’une autre' : 'c’est une saisie'}
                {:else}
                  aucune occurrence libre ne lui reste
                {/if}
              </span>
            </div>
          </div>
        {/each}
      </div>
    {:else}
    <div class="card">
      {#each bulkPreview.slice(0, 8) as p}
        <div class="row"><div class="label">{p.label}<span class="sub">{p.from} → {p.to}</span>{#if p.repartition}<span class="sub">{p.repartition}</span>{/if}</div></div>
      {/each}
      {#if bulkPreview.length > 8}<div class="sub">…et {bulkPreview.length - 8} autre(s).</div>{/if}
    </div>
    <label class="f">Nom de l’automatisme (facultatif) <input bind:value={automationName} placeholder="Courses du supermarché" /></label>
    {/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit" disabled={!!bulkCompteChoisi && (!aConfirmer || (!!bulkVirements?.distributed && !bulkReponse))}>Appliquer maintenant{bulkCompteChoisi ? ` : confirmer ${aConfirmer} virement(s)` : ''}</button>
      {#if !bulkFlowChoisi && !bulkCompteChoisi}<button class="btn primary" type="button" onclick={saveAutomation} disabled={!selectionActive}>Enregistrer l’automatisme</button>{/if}
      <button class="btn" type="button" onclick={() => { bulkOpen = false; bulkAccount = ''; }}>Fermer</button>
    </div>
    {#if !selectionActive && !bulkFlowChoisi && !bulkCompteChoisi}
      <p class="sub">Pour enregistrer un automatisme, renseignez au moins un critère de recherche : c’est lui qui dira à quelles opérations futures ces actions s’appliquent.</p>
    {/if}
  </form>
  {#if panneauFlux?.source === 'selection'}
    {#key panneauFlux}
      <PanneauFlux titre={panneauFlux.titre} ids={panneauFlux.ids} {noms} onenregistrer={ecrireFlux} onfermer={() => (panneauFlux = undefined)} />
    {/key}
  {/if}
{/if}

{#if refusGroupe && !demandeGroupe}<div class="card"><div class="err">{refusGroupe}</div></div>{/if}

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
    <div class="row" style="flex-wrap:wrap" data-operation={op.id} tabindex="-1">
      <!-- L'étiquette porte la cible : une case à cocher nue fait 13 px de côté, on la manque au doigt. -->
      <label class="cocher" aria-label="Sélectionner l’opération {op.label}">
        <input type="checkbox" checked={selected.has(op.id)} onchange={() => toggle(op.id)} />
      </label>
      <button class="label" style="text-align:left;border:0;background:none;padding:0;cursor:pointer;color:inherit;font:inherit" onclick={() => (editingId === op.id ? (editingId = undefined) : startEdit(op))}>
        {#if lue.kind !== 'smoothing'}<span class="num {op.amount > 0 ? 'pos' : ''}">{money(op.amount)}</span>{/if}
        <strong>{op.label}</strong>
        <span class="sub">
          {shortDate(op.date)} · {accountName(op.accountId)} · <span class="pill {op.state === 'untreated' ? 'catchUp' : 'ok'}">{stateLabel(op.state)}</span>
          {#if op.oneOff} · ponctuelle{/if}
          {#if lue.kind !== 'entry'} · <span class="saisie-lue">{texteSaisie(lue)}</span>{:else if repriseText(op)} · {repriseText(op)}{/if}
          {#if resumers.get(op.id)} · rapprochée de « {resumers.get(op.id)!.label} » du {shortDate(resumers.get(op.id)!.date)}, ne compte plus{/if}
          {#if op.transferAccountId} · → {accountName(op.transferAccountId)}{/if}
          {#if lue.kind !== 'smoothing' && counted(op).length} · {counted(op).map((l) => [categoryName(l.categoryId), tirelireName(l.tirelireId), counted(op).length > 1 ? money(l.amount) : ''].filter(Boolean).join(' / ')).join(' + ')}{/if}
          {#if sourceCategoryText(op) && !allocs.length} · banque : {sourceCategoryText(op)}{/if}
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
      {#if cocheeSeule === op.id && avecGeste.has(op.id)}
        <!-- Le geste de la ligne (#445, point 5), sur la ligne cochée seule (#993) : à part du bouton de la ligne, qui ouvre toujours l'opération. -->
        <button class="btn small reprendre-occurrence" type="button" aria-expanded={repriseLigne?.id === op.id} onclick={() => basculerRepriseLigne(op)}>Rapprocher d’une opération prévue</button>
      {/if}

      {#if gesteVirement?.ligne === op.id && repartitionDuGeste}
        <!-- Le geste qui écrit un virement montre sa répartition avant d'écrire (#877, point 5). -->
        {@const g = gesteVirement}
        {#key g}
          <div class="repartition-du-geste" style="width:100%" use:revealed>
            <RepartitionVirement split={repartitionDuGeste} virement={g.dit} onvalider={(choix) => repartirLeGeste(g, choix)} onlaisser={() => laisserLeGeste(g)} onfermer={() => (gesteVirement = undefined)} />
          </div>
        {/key}
      {:else if repartitionOuverte === op.id && repartitions.has(op.id)}
        <RepartitionVirement split={repartitions.get(op.id)!} onvalider={(choix) => repartir(op.id, choix)} onlaisser={() => laisserNonAffecte(op.id)} onfermer={() => (repartitionOuverte = undefined)} />
      {/if}

      {#if repriseLigne?.id === op.id}
        {@const offres = offeredFlows(app.ledger, op.id)}
        <form class="edit attached reprise-ligne" style="width:100%" use:revealed onsubmit={(e) => e.preventDefault()}>
          <p class="titre-panneau">{repriseLigne.titre}</p>
          {#if offres.length}
            <p class="small muted" style="margin:0">Rapprochée, cette opération compte à la place de celle qui était prévue, qui ne compte plus.</p>
            <RepriseOccurrence {offres} onreprendre={(f, d) => reprendreOccurrence(op, f, d)} />
          {:else}
            <p class="small muted" style="margin:0">Aucun flux n’est plus offert à cette opération.</p>
          {/if}
          <div class="actions" style="margin:0"><button class="btn" type="button" onclick={() => (repriseLigne = undefined)}>Fermer</button></div>
        </form>
      {/if}

      {#if editingId === op.id}
        {@const fluxPropose = fluxDe(op)}
        {@const proposee = readProposedCategory(app.ledger, op.id)}
        {@const fluxOffert = !ordresProposes.has(op.id) ? fluxPropose : undefined}
        {#if fluxPropose && ordresProposes.has(op.id)}
          <!-- Un virement vers un compte où le budget demande un ordre : le panneau, ouvert d'avance (#457, points 1 et 11 ; #435). -->
          {#key op.id}
            <PanneauFlux titre={`En faire votre ordre permanent — ${op.label}`} ids={[op.id]} {noms} ordre435={{ compte: accountName(ordresProposes.get(op.id)), anciens: plusAnciens(op) }} onenregistrer={ecrireFlux} />
          {/key}
        {:else if fluxPropose && panneauFlux?.source === 'operation' && panneauFlux.id === op.id}
          {#key panneauFlux}
            <PanneauFlux titre={panneauFlux.titre} ids={[op.id]} {noms} onenregistrer={ecrireFlux} onfermer={() => (panneauFlux = undefined)} />
          {/key}
        {/if}
        <form class="edit" style="width:100%" onsubmit={(e) => { e.preventDefault(); save(op); }}>
          <!-- La ligne coupe un long libellé à deux lignes (#993) : l'opération ouverte le montre en entier. -->
          <p class="libelle-entier">{op.label}</p>
          {#if op.details}<p class="small muted">{op.details}</p>{/if}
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
              <div class="label">{autre.label}<span class="sub">{shortDate(autre.date)} · {money(autre.amount)}</span></div>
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
              <p class="small" style="overflow-wrap:anywhere">{proposee.from === 'classified' ? `D’après ${vosClassements(proposee.count)}` : `Proposition de la banque : ${sourceCategoryText(op)}`}</p>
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
          <div class="grid">
            <label class="f">Nouvelle catégorie (si absente) <input bind:value={newCategory} /></label>
            <label class="f check"><input type="checkbox" bind:checked={oneOff} onchange={() => choisir(op)} /> Dépense ponctuelle (hors moyennes de budget)</label>
          </div>
          {#if semblables}
            <!-- L'opération classée, ses semblables et l'automatisme de leur groupe se proposent (#991) ; rien ne s'écrit avant le bouton. -->
            <div class="semblables">
              {#if semblables.count}
                <div class="row">
                  <h3 class="label" style="margin:0">Classer de même {semblables.count === 1 ? '1 opération semblable' : `les ${semblables.count} opérations semblables`}</h3>
                  <span class="num {semblables.total > 0 ? 'pos' : ''}">{money(semblables.total)}</span>
                </div>
                {@render operationsDuGeste(semblables.operations, choixSemblables, ouvrirUneSemblable)}
                {#if semblables.automation}{@render caseDeLAutomatisme(semblables.automation.says, choixSemblables)}{/if}
              {:else if semblables.automation}
                {@render phraseDeLAutomatisme(semblables.automation.says)}
              {/if}
              {@render autresEtRefus()}
              <button class="btn primary" type="button" disabled={!propositionGroupe?.ok} onclick={classerGroupe}>{semblables.count ? classerDit : 'Classer de même les prochaines opérations semblables'}</button>
            </div>
          {/if}
          {#if error}<div class="err">{error}</div>{/if}
          <div class="actions" style="margin:0">
            <button class="btn primary" type="submit">Enregistrer</button>
            <select class="btn" onchange={(e) => markTransfer(op, e.currentTarget)}>
              <option value="">Virement interne vers…</option>
              {#each accounts.filter((a) => a.id !== op.accountId) as a}<option value={a.id}>{a.name}</option>{/each}
            </select>
            {#if op.state === 'locked'}<button class="btn" type="button" onclick={() => unlockOp(op)}>Déverrouiller</button>{/if}
            {#if op.state !== 'untreated' || allocs.length}<button class="btn" type="button" onclick={() => unlink(op)}>Tout remettre à zéro</button>{/if}
            <button class="btn danger" type="button" onclick={() => remove(op)}>Supprimer</button>
            <button class="btn" type="button" onclick={() => (editingId = undefined)}>Fermer</button>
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
{/if}
