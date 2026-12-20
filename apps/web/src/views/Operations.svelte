<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { money, shortDate, centsToInput, inputToCents } from '../lib/format';
  import { supprimerOperations } from '../lib/suppression';
  import PanneauFlux from '../lib/PanneauFlux.svelte';
  import RepriseOccurrence from '../lib/RepriseOccurrence.svelte';
  import { revealed } from '../lib/actions';
  import {
    alive,
    applyMatch,
    applyBulkOccurrence,
    doublesRapprochements,
    trancherDoubleRapprochement,
    bulkOccurrencePlan,
    bulkOfferedFlows,
    entryCandidates,
    offeredFlows,
    operationsOfferedAFlow,
    resumeOccurrence,
    type BulkOccurrenceOutcome,
    type OfferedOccurrence,
    findCategoryByName,
    resumeEntry,
    resumptionOf,
    undoResumption,
    budgetPeriodContaining,
    type SubOperation,
    type Category,
    applyAutomations,
    applyBulkAction,
    editDivision,
    countedLines,
    liveSubOperations,
    subOperationAmount,
    selects,
    type AutomationSelection,
    inferSelection,
    previewAutomations,
    suggestPattern,
    topRank,
    unlock,
    variableRest,
    type SubOperationDraft,
    type MatchProposal,
    type Operation,
    type OperationState,
    type Automation,
    flowFromOperations,
    flowForTargets,
    readAlerts,
    operationsToProcess,
    PROCESS_ALERT_CODES,
    operationListOrder,
    acceptInternalTransfer,
    designateTransfer,
    confirmTransferAccount,
    unpairTransfer,
    type TransferPairProposalAlert,
    type Patch,
    type PlannedFlow,
  } from '@tirelire/core';

  type Filter = 'untreated' | 'all' | 'reconciled' | 'locked' | 'transfer';
  let filter = $state<Filter>('untreated');
  let periodOnly = $state(false);

  /**
   * Recherche = sélection d'un automatisme (D36, D39) : ces champs sont exactement ceux d'une
   * `AutomationSelection`, et partent tels quels dans l'automatisme qu'on enregistre.
   */
  let sel = $state({ labelPattern: '', regex: false, accountId: '', amountMin: '', amountMax: '', dateFrom: '', dateTo: '' });
  let searchOpen = $state(true);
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
  let makeRule = $state(false);
  let rulePattern = $state('');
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
  /** Applique un geste de rapprochement : ce que le cœur refuse ne change rien, et sa raison s'affiche (#481). */
  function appliquer(patch: Patch) {
    refus = (patch.refus ?? []).map((r) => r.message);
    app.applyPatch(patch);
  }
  /** Les doubles rapprochements du fichier, tant qu'ils durent (#481, point 3) : l'utilisateur tranche. */
  const doubles = $derived(doublesRapprochements(app.ledger));
  function trancher(operationId: string) {
    garderALEcran(operationId);
    app.applyPatch(trancherDoubleRapprochement(app.ledger, operationId));
  }
  /** Le flux dont les cibles reprendraient une occurrence (#445, point 6) ; vide : l'action habituelle. */
  let bulkFlow = $state('');
  /**
   * Le panneau ouvert sous une ligne pour y reprendre une occurrence d'un flux, sans ouvrir
   * l'opération (#445, point 5) ; son titre, figé à l'ouverture, nomme l'opération (D59).
   */
  let repriseLigne = $state<{ id: string; titre: string } | undefined>(undefined);

  const accounts = $derived(alive(app.ledger.accounts));
  const tirelires = $derived(alive(app.ledger.tirelires));
  const categories = $derived(alive(app.ledger.categories).sort((a, b) => a.name.localeCompare(b.name, 'fr')));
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
    for (const o of alive(app.ledger.operations)) if (o.resumedOperationId) m.set(o.resumedOperationId, o);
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
  // Une opération peut avoir plusieurs reprises proposées : dans le doute, chacun des flux (#488, point 8).
  const proposals = $derived(
    alertes.reduce((m, a) => (a.code === 'matchProposal' ? m.set(a.operationId, [...(m.get(a.operationId) ?? []), a]) : m), new Map<string, MatchProposal[]>()),
  );
  /** Les comptes du foyer que le libellé de chaque opération désigne, le plus probable d'abord (#533, point 8). */
  const comptesProposes = $derived(new Map(alertes.flatMap((a) => (a.code === 'transferAccountProposal' ? [[a.operationId, a.options] as const] : []))));
  const ordresProposes = $derived(new Map(alertes.filter((a) => a.code === 'transferToOrder').map((a) => [a.operationId, a.accountId])));
  /** Les opérations dont la ligne porte le geste « Reprendre une occurrence » (#445, point 5) ; dans un projet sans flux, aucune (U5). */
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

  /** Les champs de recherche, convertis en sélection pour le cœur. Vide = critère absent. */
  const selection = $derived.by<AutomationSelection>(() => {
    const out: AutomationSelection = {};
    const pattern = sel.labelPattern.trim();
    // Sans la case « expression régulière », on cherche le texte littéral : les caractères
    // spéciaux sont échappés pour que « CAFÉ (2) » ne soit pas lu comme un motif.
    if (pattern) out.labelPattern = sel.regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (sel.accountId) out.accountId = sel.accountId;
    const min = inputToCents(sel.amountMin);
    const max = inputToCents(sel.amountMax);
    if (min !== undefined) out.amountMin = min;
    if (max !== undefined) out.amountMax = max;
    if (sel.dateFrom) out.dateFrom = sel.dateFrom;
    if (sel.dateTo) out.dateTo = sel.dateTo;
    return out;
  });

  /** Ce que la recherche retourne : les critères d'un automatisme, plus ceux de consultation. */
  const matching = $derived(
    alive(app.ledger.operations)
      .filter((o) => selects(selection, o))
      // « Non traitées » : la liste à traiter du cœur, où une opération qui se propose comme ordre, ou comme côté d'un virement interne, est quel que soit son état (#435, point 2 ; #488, point 3).
      .filter((o) => restent.has(o.id) || (filter === 'all' ? true : filter === 'transfer' ? !!o.transferAccountId : filter === 'untreated' ? aTraiter.has(o.id) : o.state === filter))
      .filter((o) => !periodOnly || (o.date >= period.start && o.date <= period.end))
      .sort(operationListOrder),
  );
  /**
   * La liste se coupait à 300 lignes sans le dire : après l'import de plusieurs années, on voyait
   * les 300 plus récentes et rien n'indiquait que le reste existait. On affiche par tranches, on
   * annonce combien il en reste, et le compteur de recherche rappelle toujours le total connu.
   */
  const PAGE = 300;
  let shown = $state(PAGE);
  const operations = $derived(matching.slice(0, shown));
  const selectionActive = $derived(Object.keys(selection).length > 0);
  const totalOps = $derived(alive(app.ledger.operations).length);
  const untreatedCount = $derived(alertes.find((a) => a.code === 'untreatedOperations')?.count ?? 0);
  // Changer de critère repart de la première tranche : sinon on hérite du « voir plus » d'avant.
  $effect(() => {
    void selection;
    void filter;
    void periodOnly;
    shown = PAGE;
  });

  const accountName = (id: string | undefined) => accounts.find((a) => a.id === id)?.name ?? '?';
  const tirelireName = (id: string | undefined) => tirelires.find((e) => e.id === id)?.name;
  const categoryName = (id: string | undefined) => categories.find((c) => c.id === id)?.name;
  const flowName = (id: string | undefined) => flows.find((f) => f.id === id)?.name;

  /** Ce qu'une opération reprend (D88), et l'écart de montant entre les deux. */
  function repriseText(op: Operation): string {
    const r = resumptionOf(app.ledger, op);
    if (!r) return '';
    const quoi = r.operation ? `la saisie « ${r.operation.label} » du ${shortDate(r.date)}` : `l’opération prévue « ${r.flow?.name ?? '?'} » du ${shortDate(r.date)}`;
    return `reprend ${quoi} · écart ${r.gap === 0 ? 'nul' : money(r.gap)}`;
  }

  /** Ce que propose un flux : l'occurrence qu'il reconnaît, ou la saisie qui la corrige déjà. */
  function propositionText(p: MatchProposal): string {
    const quoi = `l’opération prévue « ${flowName(p.flowId)} » du ${shortDate(p.expectedDate)}`;
    return p.resumedOperationId ? `${quoi}, par la saisie qui la corrige` : quoi;
  }

  /** D22 : l'état dit qui a le droit d'écrire, pas ce que l'opération est. */
  function stateLabel(s: OperationState): string {
    return { untreated: 'non traitée', reconciled: 'rapprochée', locked: 'verrouillée' }[s];
  }

  function startEdit(op: Operation) {
    editingId = op.id;
    // L'opération ouverte offre elle-même la reprise d'une occurrence : un seul panneau à la fois.
    if (repriseLigne?.id === op.id) repriseLigne = undefined;
    if (panneauFlux) panneauFlux = undefined;
    openLevel(op, undefined);
    newCategory = '';
    oneOff = !!op.oneOff;
    makeRule = false;
    rulePattern = suggestPattern(op);
  }

  /** Ouvre la division d'un niveau : celle de l'opération (`undefined`) ou d'une sous-opération. */
  function openLevel(op: Operation, parentId: string | undefined) {
    level = parentId;
    const existing = division(op, parentId);
    lines = existing.length
      ? existing.map((a) => ({
          id: a.id,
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

  /** Les niveaux qui mènent au niveau ouvert, du premier sous l'opération jusqu'à lui. */
  function levelChain(op: Operation): SubOperation[] {
    const subs = allocByOp.get(op.id) ?? [];
    const chain: SubOperation[] = [];
    for (let s = subs.find((x) => x.id === level); s; s = subs.find((x) => x.id === s!.parentId)) chain.unshift(s);
    return chain;
  }

  /** Montant du niveau ouvert : celui de l'opération, ou de la sous-opération qu'on divise. */
  function levelAmount(op: Operation): number {
    return level === undefined ? op.amount : (subOperationAmount(op, allocByOp.get(op.id) ?? [], level) ?? 0);
  }

  /** Ce qui vaut pour le niveau ouvert, pris du niveau qui le contient, de proche en proche. */
  function inherited(op: Operation): { categoryId?: string; tirelireId?: string } {
    const out: { categoryId?: string; tirelireId?: string } = {};
    for (const s of levelChain(op)) {
      if (s.categoryId) out.categoryId = s.categoryId;
      if (s.tirelireId) out.tirelireId = s.tirelireId;
    }
    return out;
  }

  /** Décrit un niveau : son montant et ce qui vaut pour lui. */
  function describe(s: SubOperation, op: Operation): string {
    const amount = subOperationAmount(op, allocByOp.get(op.id) ?? [], s.id) ?? 0;
    return [money(amount), categoryName(s.categoryId), tirelireName(s.tirelireId)].filter(Boolean).join(' · ');
  }

  /** La division saisie diffère-t-elle de celle qui est enregistrée ? */
  function dirty(op: Operation): boolean {
    const stored = division(op, level);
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
    return countedLines(op, allocByOp.get(op.id) ?? []).filter((l) => l.categoryId || l.tirelireId);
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

  /** Ce que prendrait la part variable en l'état de la saisie (D27). */
  function rest(op: Operation): number {
    return variableRest(levelAmount(op), drafts());
  }

  /** Ce que les lignes laissent du montant, de signe contraire à celui de l'opération quand elles le dépassent. */
  const nonAffecte = (op: Operation) => levelAmount(op) - lines.reduce((s, l) => s + lineAmount(op, l), 0);

  function lineAmount(op: Operation, l: LineForm): number {
    if (l.kind === 'fixed') return inputToCents(l.value) ?? 0;
    if (l.kind === 'percent') return Math.round((levelAmount(op) * (Number(l.value.replace(',', '.')) || 0)) / 100);
    return rest(op);
  }

  function onCategory(i: number) {
    const c = categories.find((x) => x.id === lines[i]!.categoryId);
    if (c?.tirelireId && !lines[i]!.tirelireId) lines[i]!.tirelireId = c.tirelireId;
  }

  function save(op: Operation) {
    error = '';
    let createdCategory: Category | undefined;
    if (newCategory.trim()) {
      const nature = op.amount < 0 ? 'expense' : 'income';
      createdCategory = findCategoryByName(categories, newCategory, nature);
      if (!createdCategory) {
        createdCategory = { id: app.newId(), name: newCategory.trim(), nature };
        app.store.upsert('categories', createdCategory);
      }
    }
    const drafted = drafts().map((d) => (createdCategory && !d.categoryId ? { ...d, categoryId: createdCategory!.id } : d));
    try {
      // Le cœur valide les parts et verrouille l'opération : c'est la modification qui change l'état.
      app.applyPatch(editDivision(app.ledger, op.id, drafted, { oneOff }, level));
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
      return;
    }
    // Un automatisme ne pose qu'une division, celle de l'opération (D23) : il naît du premier niveau.
    if (level === undefined && makeRule && rulePattern.trim()) {
      const first = drafted[0];
      const rule: Automation = {
        id: app.newId(),
        selection: { labelPattern: rulePattern.trim() },
        action: {
          state: 'reconcile',
          ...(first?.categoryId ? { categoryId: first.categoryId } : {}),
          ...(first?.tirelireId ? { tirelireId: first.tirelireId } : {}),
        },
        rank: topRank(app.ledger),
      };
      app.store.upsert('automations', rule);
    }
    app.reload();
    if (level === undefined) editingId = undefined;
    else openLevel(op, level);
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

  /** Les opérations dont la liste porte la ligne à cet instant, tranche comprise. */
  const affichees = $derived(new Set(operations.map((o) => o.id)));
  /** Les cibles de l'action dont la ligne n'est pas affichée : sorties du filtre, ou dans la tranche suivante (D26, D36 ; principe 4). */
  const horsListe = $derived(targets.filter((id) => !affichees.has(id)).length);
  const dontHorsListe = $derived(horsListe ? ` (dont ${horsListe} hors de la liste)` : '');
  /** Les opérations que « Tout cocher » cocherait et que la liste n'affiche pas encore. */
  const pasEncoreAffichees = $derived(matching.length - operations.length);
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
  const bulkReprises = $derived<BulkOccurrenceOutcome[]>(bulkOpen && bulkFlowChoisi ? bulkOccurrencePlan(app.ledger, targets, bulkFlowChoisi) : []);
  // Aucune cible concernée, ou un projet sans flux : le panneau ne parle pas de la reprise (U1, U5).
  const bulkRefus = $derived(
    bulkFlux.refusal === 'mixed'
      ? 'aucun flux n’est offert, les opérations visées ne partagent pas un même compte et un même sens.'
      : bulkFlux.refusal === 'noFree'
        ? 'aucun flux de ce compte et de ce sens n’a d’occurrence libre.'
        : '',
  );
  /*
   * « En faire un flux prévu » depuis la sélection (#457, point 3) : les cibles concernées, et le flux
   * qu'elles donnent ensemble, ou pourquoi aucun. Sans ligne cochée ni critère de recherche, rien n'est
   * désigné : le panneau n'en parle pas.
   */
  const fluxDesCibles = $derived(bulkOpen && (selected.size > 0 || selectionActive) ? flowForTargets(app.ledger, targets, app.asOf, 'apercu') : { concerned: [] as string[] });
  const fluxRefus = $derived(
    fluxDesCibles.refusal === 'accountOrSign'
      ? 'les opérations concernées ne sont pas toutes du même compte et du même sens.'
      : fluxDesCibles.refusal === 'transfers'
        ? 'les opérations concernées mêlent des virements vers des comptes d’accueil et d’autres opérations, ou des virements vers plusieurs comptes.'
        : fluxDesCibles.refusal === 'pattern'
          ? 'aucun motif de libellé ne reconnaît toutes les opérations concernées.'
          : '',
  );
  const operationsParId = $derived(new Map(app.ledger.operations.map((o) => [o.id, o])));
  const operationParId = (id: string) => operationsParId.get(id)!;

  /** Aperçu obligatoire (D26) : ce que l'action changerait, avant de l'appliquer. */
  const bulkPreview = $derived.by(() => {
    if (!bulkOpen || bulkFlowChoisi) return [];
    const patch = applyBulkAction(app.ledger, targets, bulkActionValue());
    return patch.operations.map((next) => {
      const before = app.ledger.operations.find((o) => o.id === next.id)!;
      return { label: before.label, from: stateLabel(before.state), to: stateLabel(next.state) };
    });
  });

  function applyBulk() {
    if (bulkFlowChoisi) {
      applyBulkReprise();
      return;
    }
    const n = targets.length;
    if (n > 20 && !confirm(`Appliquer à ${n} opérations ?`)) return;
    app.applyPatch(applyBulkAction(app.ledger, targets, bulkActionValue()));
    saved = `${n} opération(s) modifiée(s).`;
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
    if (n > 20 && !confirm(`Reprendre ${n} occurrences de « ${nom} » ?`)) return;
    const patch = applyBulkOccurrence(app.ledger, targets, bulkFlowChoisi, bulkReprises);
    restent = new Set([...restent, ...patch.operations.map((o) => o.id)]);
    appliquer(patch);
    saved = `${n - (patch.refus?.length ?? 0)} opération(s) reprennent une occurrence de « ${nom} ».`;
    bulkFlow = '';
    clearSelection();
  }

  /** Ce qu'une cible reprendra : l'occurrence, ou la saisie qui la corrige ou la masque (D88). */
  function occurrenceText(flowId: string, occ: OfferedOccurrence): string {
    const prevue = `l’opération prévue « ${flowName(flowId)} » du ${shortDate(occ.date)}`;
    return occ.entry ? `la saisie « ${occ.entry.label} » du ${shortDate(occ.entry.date)}, qui ${occ.entry.amount === 0 ? 'masque' : 'corrige'} ${prevue}` : prevue;
  }

  /**
   * Enregistrer la recherche et ses actions comme automatisme (D39) : la sélection part telle
   * quelle, sans inférence — c'est ce que l'utilisateur vient d'écrire. Jamais avec une reprise (D24 ;
   * #445, point 6).
   */
  function saveAutomation() {
    if (bulkFlowChoisi) return;
    if (!selectionActive) {
      error = 'Renseignez au moins un critère de recherche avant d’enregistrer.';
      return;
    }
    const automation: Automation = {
      id: app.newId(),
      selection,
      action: bulkActionValue(),
      rank: topRank(app.ledger),
      ...(automationName.trim() ? { name: automationName.trim() } : {}),
    };
    const touched = previewAutomations(app.ledger, automation).filter((d) => d.changed).length;
    app.upsert('automations', automation);
    // Un automatisme s'applique dès qu'il existe : il n'attend pas le prochain import.
    app.applyPatch(applyAutomations(app.ledger));
    saved = `Automatisme enregistré · ${touched} opération(s) reprises.`;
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

  function resetSearch() {
    sel = { labelPattern: '', regex: false, accountId: '', amountMin: '', amountMax: '', dateFrom: '', dateTo: '' };
  }

  function acceptMatch(p: MatchProposal) {
    appliquer(applyMatch(app.ledger, p));
    editingId = undefined;
  }

  function markTransfer(op: Operation, accountId: string) {
    if (!accountId) return;
    garderALEcran(op.id); // elle ne quitte pas l'écran : si elle se propose alors, sa proposition s'y lit (#435, point 2)
    // Désigner un virement est une modification manuelle : elle verrouille (D22), et s'apparie à l'autre côté s'il est seul candidat (#488, point 4).
    app.applyPatch(designateTransfer(app.ledger, op.id, accountId));
  }

  /** « Virement depuis … » : l'utilisateur lève le doute, l'opération est désignée et se verrouille (#533, point 5 ; D22). Elle reste à l'écran. */
  function confirmerCompte(op: Operation, accountId: string) {
    garderALEcran(op.id);
    app.applyPatch(confirmTransferAccount(app.ledger, op.id, accountId));
  }

  /** « Apparier » : les deux côtés se lient et se verrouillent (#488, point 3 ; D22). Ils restent à l'écran. */
  function apparier(p: TransferPairProposalAlert) {
    garderALEcran(p.debitId);
    garderALEcran(p.creditId);
    app.applyPatch(acceptInternalTransfer(app.ledger, { debitId: p.debitId, creditId: p.creditId }));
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
    repriseLigne = { id: op.id, titre: `Reprendre une occurrence d’un flux — ${op.label}` };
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
    for (const o of unpairTransfer(app.ledger, op.id).operations) if (o.id !== op.id) app.upsert('operations', o);
    const next: Operation = { ...op, state: 'untreated' };
    delete next.plannedFlowId;
    delete next.plannedDate;
    delete next.resumedOperationId;
    delete next.transferAccountId;
    delete next.transferOperationId;
    for (const a of allocByOp.get(op.id) ?? []) app.store.remove('subOperations', a.id);
    app.upsert('operations', next);
    editingId = undefined;
  }

  /*
   * « En faire un flux prévu » (#457) : le panneau du flux que proposent l'opération ouverte, ou les
   * cibles concernées d'une sélection, un seul ouvert à la fois (point 4). Pour un virement vers un compte
   * où le budget demande un ordre, il est ouvert d'avance dans l'opération : c'est le bloc de #435
   * (points 1 et 11). Rien ne s'écrit avant son « Enregistrer » (I10, point 10).
   */
  let panneauFlux = $state<{ source: 'operation'; id: string; titre: string } | { source: 'selection'; ids: string[]; titre: string } | undefined>(undefined);
  const noms = $derived({ tirelires, categories, retirees: app.ledger.tirelires.filter((t) => t.deletedAt) });

  /** Le flux que le cœur propose pour cette opération seule (#456, point 1) ; un aperçu, que rien n'écrit. */
  function fluxDe(op: Operation) {
    return flowFromOperations(app.ledger, [op.id], app.asOf, 'apercu');
  }

  /** Les virements importés plus anciens vers le même compte qui se proposent aussi (#434, point 7). */
  function plusAnciens(op: Operation): Operation[] {
    const vers = ordresProposes.get(op.id);
    return alive(app.ledger.operations).filter((o) => o.id !== op.id && ordresProposes.get(o.id) === vers && o.date < op.date);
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
    app.store.upsert('plannedFlows', r.flow);
    app.applyPatch(r.patch);
    // Sans reprise, le patch est vide et applyPatch ne relit rien : le flux enregistré se relit ici, comme au redémarrage.
    app.reload();
    const n = r.patch.operations.length;
    saved = `Flux prévu « ${r.flow.name} » enregistré · il reprend ${n} opération(s).`;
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

<h1>Opérations {#if untreatedCount}<span class="pill catchUp">{untreatedCount} non traitées</span>{/if}</h1>

{#if totalOps === 0}
<!-- Sans opération (#321) : le budget s'en passe (D57). L'écran offre les deux moyens d'en avoir, au
     même rang, et rien d'autre : la recherche et les actions n'auraient rien à traiter. -->
<div class="card" style="margin-top:8px" data-sans-operation>
  <p style="margin-top:0">
    Aucune opération pour l'instant : votre budget et votre plan se tiennent sans elles ; des
    opérations, importées d'un relevé ou saisies, les confronteront au réel.
  </p>
  <div class="actions" style="margin:0">
    <button class="btn primary" onclick={() => app.switchTab('import')}>Importer un relevé</button>
    <button class="btn primary" onclick={() => app.go('entries')}>Saisir une opération</button>
  </div>
</div>
{:else}
<!-- Recherche = sélection d'un automatisme (D36, D39) : ces champs partent tels quels. -->
<div class="card" style="margin-top:8px">
  <div class="row">
    <button class="label" style="text-align:left;border:0;background:none;padding:0;cursor:pointer;color:inherit;font:inherit" onclick={() => (searchOpen = !searchOpen)}>
      <strong>Recherche</strong>
      <span class="sub">{matching.length} opération(s) sur {totalOps} connues{selectionActive ? '' : ' · aucun critère de recherche'}</span>
    </button>
    <span class="num">{searchOpen ? '▾' : '▸'}</span>
  </div>
  {#if searchOpen}
    <div class="grid">
      <label class="f">Libellé contient
        <input bind:value={sel.labelPattern} placeholder="SUPERMARCHE" />
      </label>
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
    <div class="actions" style="margin:6px 0 0">
      <button class="btn small" onclick={resetSearch}>Effacer</button>
      {#if selected.size}<button class="btn small" onclick={guessFilter}>Deviner d’après la sélection</button>{/if}
    </div>
    <div class="sub" style="margin-top:6px">Affichage seulement, jamais enregistré dans un automatisme :</div>
    <div class="actions" style="margin:4px 0 0">
      <select bind:value={filter} class="btn">
        <option value="untreated">Non traitées</option>
        <option value="all">Toutes</option>
        <option value="reconciled">Rapprochées</option>
        <option value="locked">Verrouillées</option>
        <option value="transfer">Virements internes</option>
      </select>
      <label class="btn" style="display:flex;gap:6px;align-items:center"><input type="checkbox" bind:checked={periodOnly} /> {period.label}</label>
    </div>
  {/if}
</div>

<div class="actions" style="margin-top:0">
  <button class="btn small primary" onclick={() => (bulkOpen = !bulkOpen)}>
    {bulkOpen ? 'Masquer les actions' : `Actions sur ${targets.length} opération(s)${dontHorsListe}`}
  </button>
  <button class="btn small" onclick={selectAllVisible}>Tout cocher ({matching.length}{pasEncoreAffichees ? `, dont ${pasEncoreAffichees} pas encore affichée(s)` : ''})</button>
  {#if selected.size}<button class="btn small" onclick={clearSelection}>Décocher</button>{/if}
  {#if selected.size && horsListe}<button class="btn small retirer-hors-liste" onclick={retirerHorsListe}>Décocher les {horsListe} hors de la liste</button>{/if}
</div>
{#if parProposition}
  <p class="sub par-proposition" style="margin-top:0">La liste compte {matching.length} opération(s) : {matching.length - parProposition} non traitée(s) et {parProposition} à traiter par proposition (un ordre permanent ou un virement interne).</p>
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
    {#each doubles as d (d.occurrence ? `${d.occurrence.flowId}|${d.occurrence.date}` : d.entry!.id)}
      <p class="sub" style="margin-top:0">
        {#if d.occurrence}L’occurrence « {d.occurrence.flow?.name ?? '?'} » du {shortDate(d.occurrence.date)} est rapprochée par plusieurs opérations, qui comptent chacune pour leur montant : choisissez celle qui garde le rapprochement.
        {:else}La saisie « {d.entry!.label} » du {shortDate(d.entry!.date)}, {money(d.entry!.amount)}, est rapprochée par plusieurs opérations, qui comptent chacune pour leur montant : choisissez celle qui garde le rapprochement.{/if}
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

{#if bulkOpen}
  <form class="edit" onsubmit={(e) => { e.preventDefault(); applyBulk(); }}>
    <h3 style="margin-top:0">Actions à appliquer</h3>
    <p class="sub" style="margin-top:0">
      {selected.size ? `${selected.size} opération(s) cochée(s)` : `les ${matching.length} opération(s) trouvée(s)`}{dontHorsListe}
      {#if selected.size && horsListe}<button class="btn small retirer-hors-liste" type="button" onclick={retirerHorsListe}>Décocher les {horsListe} hors de la liste</button>{/if}
    </p>
    {#if bulkFlux.flows.length}
      <label class="f">Reprendre une occurrence d’un flux
        <select bind:value={bulkFlow}>
          <option value="">— (ne pas reprendre)</option>
          {#each bulkFlux.flows as f (f.id)}<option value={f.id}>{f.name} · {money(f.amount)}</option>{/each}
        </select>
      </label>
    {:else if bulkRefus}
      <p class="sub reprise-refus" style="margin:0">Reprendre une occurrence d’un flux : {bulkRefus}</p>
    {/if}
    {#if bulkFlowChoisi}
      <p class="sub" style="margin:0">Chaque opération reprend l’occurrence libre de « {flowName(bulkFlowChoisi)} » la plus proche de sa date, et se verrouille. Seules ces reprises s’appliquent : ni catégorie, ni tirelire, ni état.</p>
    {:else}
    <div class="grid">
      <label class="f">Catégorie
        <select bind:value={bulkCategory}>
          <option value="">— (ne pas toucher)</option>
          {#each categories as c}<option value={c.id}>{c.name}</option>{/each}
        </select>
      </label>
      <label class="f">Tirelire
        <select bind:value={bulkTirelire}>
          <option value="">— (ne pas toucher)</option>
          {#each tirelires as e}<option value={e.id}>{e.name}</option>{/each}
        </select>
      </label>
      <label class="f">État
        <select bind:value={bulkState}>
          <option value="lock">Verrouiller</option>
          <option value="reconcile">Rapprocher</option>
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
    {#if bulkFlowChoisi}
      <!-- Pour chaque cible, l'occurrence qu'elle prendra, avec l'écart, ou pourquoi elle n'en prend aucune (#445, point 6). -->
      <div class="card apercu-reprises">
        {#each bulkReprises as r (r.operationId)}
          {@const o = operationParId(r.operationId)}
          <div class="row">
            <div class="label">{o.label}
              <span class="sub">
                {shortDate(o.date)} · {money(o.amount)} ·
                {#if r.occurrence}
                  {stateLabel(o.state)} → reprend {occurrenceText(bulkFlowChoisi, r.occurrence)} · écart {r.occurrence.gap === 0 ? 'nul' : money(r.occurrence.gap)} · verrouillée
                {:else if r.refusal === 'notConcerned'}
                  non concernée : {o.origin === 'imported' ? 'elle reprend déjà une opération' : 'c’est une saisie'}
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
        <div class="row"><div class="label">{p.label}<span class="sub">{p.from} → {p.to}</span></div></div>
      {/each}
      {#if bulkPreview.length > 8}<div class="sub">…et {bulkPreview.length - 8} autre(s).</div>{/if}
    </div>
    <label class="f">Nom de l’automatisme (facultatif) <input bind:value={automationName} placeholder="Courses du supermarché" /></label>
    {/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Appliquer maintenant</button>
      {#if !bulkFlowChoisi}<button class="btn primary" type="button" onclick={saveAutomation} disabled={!selectionActive}>Enregistrer l’automatisme</button>{/if}
      <button class="btn" type="button" onclick={() => (bulkOpen = false)}>Fermer</button>
    </div>
    {#if !selectionActive && !bulkFlowChoisi}
      <p class="sub">Pour enregistrer un automatisme, renseignez au moins un critère de recherche : c’est lui qui dira à quelles opérations futures ces actions s’appliquent.</p>
    {/if}
  </form>
  {#if panneauFlux?.source === 'selection'}
    {#key panneauFlux}
      <PanneauFlux titre={panneauFlux.titre} ids={panneauFlux.ids} {noms} onenregistrer={ecrireFlux} onfermer={() => (panneauFlux = undefined)} />
    {/key}
  {/if}
{/if}

<div class="card">
  {#each operations as op (op.id)}
    {@const allocs = allocByOp.get(op.id) ?? []}
    {@const props = proposals.get(op.id) ?? []}
    <div class="row" style="flex-wrap:wrap">
      <!-- L'étiquette porte la cible : une case à cocher nue fait 13 px de côté, on la manque au doigt. -->
      <label class="cocher" aria-label="Sélectionner l’opération {op.label}">
        <input type="checkbox" checked={selected.has(op.id)} onchange={() => toggle(op.id)} />
      </label>
      <button class="label" style="text-align:left;border:0;background:none;padding:0;cursor:pointer;color:inherit;font:inherit" onclick={() => (editingId === op.id ? (editingId = undefined) : startEdit(op))}>
        <strong>{op.label}</strong>
        <span class="sub">
          {shortDate(op.date)} · {accountName(op.accountId)} · <span class="pill {op.state === 'untreated' ? 'catchUp' : 'ok'}">{stateLabel(op.state)}</span>
          {#if op.oneOff} · ponctuelle{/if}
          {#if repriseText(op)} · {repriseText(op)}{/if}
          {#if resumers.get(op.id)} · reprise par « {resumers.get(op.id)!.label} » du {shortDate(resumers.get(op.id)!.date)}, ne compte plus{/if}
          {#if op.transferAccountId} · → {accountName(op.transferAccountId)}{/if}
          {#if counted(op).length} · {counted(op).map((l) => [categoryName(l.categoryId), tirelireName(l.tirelireId), counted(op).length > 1 ? money(l.amount) : ''].filter(Boolean).join(' / ')).join(' + ')}{/if}
          {#if op.suggestedCategory && !allocs.length} · banque : {op.suggestedCategory}{/if}
        </span>
        {#if ordresProposes.has(op.id)}
          <span class="sub proposition-ordre" style="color:var(--accent)">Proposition : en faire votre ordre permanent vers « {accountName(ordresProposes.get(op.id))} »</span>
        {/if}
        {#each comptesProposes.get(op.id) ?? [] as c (c.accountId)}
          <span class="sub proposition-compte" style="color:var(--accent)">Virement {c.direction} {c.accountName} ? ({c.reasons.join(', ')})</span>
        {/each}
        {#each pairesProposees.get(op.id) ?? [] as { autre } (autre.id)}
          <span class="sub proposition-virement" style="color:var(--accent)">Virement avec {accountName(autre.accountId)} du {shortDate(autre.date)} ?</span>
        {/each}
        {#if op.state !== 'locked'}
          {#each props as prop (prop.flowId)}
            <span class="sub" style="color:var(--accent)">Proposition : reprendre {propositionText(prop)} ({Math.round(prop.score * 100)} %, {prop.reasons.join(', ')})</span>
          {/each}
        {/if}
      </button>
      <div class="num {op.amount > 0 ? 'pos' : ''}">{money(op.amount)}</div>
      {#each comptesProposes.get(op.id) ?? [] as c (c.accountId)}
        <!-- Un compte du foyer que le libellé désigne (#533, point 8) : un bouton par compte, le plus probable d'abord. -->
        <button class="btn small confirmer-compte" type="button" onclick={() => confirmerCompte(op, c.accountId)}>Virement {c.direction} {c.accountName}</button>
      {/each}
      {#each pairesProposees.get(op.id) ?? [] as { p, autre } (autre.id)}
        <!-- Une paire de virement interne à confirmer (#488, point 3) : un bouton par candidat, à part du bouton de la ligne. -->
        <button class="btn small apparier" type="button" aria-label="Apparier avec « {autre.label} » du {shortDate(autre.date)} sur {accountName(autre.accountId)}" onclick={() => apparier(p)}>Apparier</button>
      {/each}
      {#if avecGeste.has(op.id)}
        <!-- Le geste de la ligne (#445, point 5) : à part du bouton de la ligne, qui ouvre toujours l'opération. -->
        <button class="btn small reprendre-occurrence" type="button" aria-expanded={repriseLigne?.id === op.id} onclick={() => basculerRepriseLigne(op)}>Reprendre une occurrence</button>
      {/if}

      {#if repriseLigne?.id === op.id}
        {@const offres = offeredFlows(app.ledger, op.id)}
        <form class="edit attached reprise-ligne" style="width:100%" use:revealed onsubmit={(e) => e.preventDefault()}>
          <p class="titre-panneau">{repriseLigne.titre}</p>
          {#if offres.length}
            <RepriseOccurrence {offres} onreprendre={(f, d) => reprendreOccurrence(op, f, d)} />
          {:else}
            <p class="small muted" style="margin:0">Aucun flux n’est plus offert à cette opération.</p>
          {/if}
          <div class="actions" style="margin:0"><button class="btn" type="button" onclick={() => (repriseLigne = undefined)}>Fermer</button></div>
        </form>
      {/if}

      {#if editingId === op.id}
        {@const fluxPropose = fluxDe(op)}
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
          {#if op.details}<p class="small muted">{op.details}</p>{/if}
          {#if (props.length && op.state !== 'locked') || fluxOffert}
            <div class="actions" style="margin:0">
              {#if op.state !== 'locked'}
                {#each props as prop (prop.flowId)}
                  <button class="btn primary" type="button" onclick={() => acceptMatch(prop)}>Reprendre {propositionText(prop)}</button>
                {/each}
              {/if}
              {#if fluxOffert}
                <!-- #457, point 1 : un bouton, rien ne se déplie à l'ouverture de l'opération. -->
                {@const ordre = fluxOffert.flow.kind === 'transfer'}
                <button class="btn small en-faire-un-flux" type="button" aria-expanded={panneauFlux?.source === 'operation' && panneauFlux.id === op.id} onclick={() => ouvrirFluxOperation(op, ordre)}>{ordre ? 'En faire votre ordre permanent' : 'En faire un flux prévu'}</button>
              {/if}
            </div>
          {/if}
          {#if repriseText(op)}
            <h3>Reprise</h3>
            <p class="small">Cette opération {repriseText(op)} : elle compte à sa place, pour son propre montant.</p>
            <div class="actions" style="margin:0"><button class="btn" type="button" onclick={() => undoReprise(op)}>Défaire la reprise</button></div>
          {:else if op.origin === 'imported'}
            {@const saisies = entryCandidates(app.ledger, op.id).slice(0, 3)}
            {#if saisies.length}
              <h3>Reprendre une saisie</h3>
              <p class="small muted">Une saisie qui annonçait ce mouvement : l’opération du relevé la reprend et compte à sa place.</p>
              {#each saisies as e (e.id)}
                <div class="row">
                  <div class="label">{e.label}<span class="sub">{shortDate(e.date)} · {money(e.amount)} · écart {e.amount === op.amount ? 'nul' : money(op.amount - e.amount)}</span></div>
                  <button class="btn small" type="button" onclick={() => acceptEntry(op, e)}>Reprendre</button>
                </div>
              {/each}
            {/if}
            {@const offres = offeredFlows(app.ledger, op.id)}
            {#if offres.length}
              <!-- #445, point 4 : l'utilisateur dit que cette opération est l'occurrence d'un flux, hors de sa fenêtre et de sa tolérance. -->
              <h3>Reprendre une occurrence d’un flux</h3>
              <p class="small muted">Une occurrence d’un flux prévu que cette opération réalise, même hors de sa fenêtre ou de sa tolérance : elle la reprend, avec ce que le flux lui donne, et se verrouille.</p>
              <RepriseOccurrence {offres} onreprendre={(f, d) => reprendreOccurrence(op, f, d)} />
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
          {#each lines as l, i (i)}
            {@const herite = inherited(op)}
            {@const contenu = l.id ? division(op, l.id).length : 0}
            <div class="grid">
              <label class="f">Catégorie
                <select bind:value={l.categoryId} onchange={() => onCategory(i)}>
                  <option value="">{herite.categoryId ? `— (${categoryName(herite.categoryId)})` : '—'}</option>
                  {#each categories as c}<option value={c.id}>{c.name}</option>{/each}
                </select>
              </label>
              <label class="f">Tirelire
                <select bind:value={l.tirelireId}>
                  <option value="">{herite.tirelireId ? `— (${tirelireName(herite.tirelireId)})` : '— (non affecté)'}</option>
                  {#each tirelires as e}<option value={e.id}>{e.name}</option>{/each}
                </select>
              </label>
              {#if l.tirelireId}
                <label class="f">Renflouement
                  <select bind:value={l.replenishment}>
                    <option value="">Non (mouvement normal)</option>
                    <option value="internal">Repris ailleurs chez nous</option>
                    <option value="external">Venu du dehors (cadeau, remboursement)</option>
                  </select>
                </label>
              {/if}
              <label class="f">Part
                <select bind:value={l.kind}>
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
              {#if lines.length > 1}<button class="btn small danger" type="button" style="align-self:end" onclick={() => lines.splice(i, 1)}>{contenu ? 'Retirer, avec sa division' : 'Retirer'}</button>{/if}
            </div>
          {/each}
          <div class="actions" style="margin:0">
            <button class="btn small" type="button" onclick={() => addLine(op)}>Ajouter une ligne</button>
            {#if !lines.some((l) => l.kind === 'variable') && nonAffecte(op) !== 0}
              {@const reste = nonAffecte(op)}
              <!-- Rouge seulement quand les lignes dépassent le montant : le reste est alors de signe contraire à celui de l'opération. -->
              <span class="small" class:neg={reste * levelAmount(op) < 0}>{level === undefined ? 'non affecté' : 'reste de la part'} : {money(reste)}</span>
            {/if}
          </div>
          <div class="grid">
            <label class="f">Nouvelle catégorie (si absente) <input bind:value={newCategory} /></label>
            <label class="f check"><input type="checkbox" bind:checked={oneOff} /> Dépense ponctuelle (hors moyennes de budget)</label>
          </div>
          {#if level === undefined}<label class="f check"><input type="checkbox" bind:checked={makeRule} /> Créer un automatisme pour les prochaines opérations semblables</label>{/if}
          {#if level === undefined && makeRule}<label class="f">Motif (regex, insensible à la casse) <input bind:value={rulePattern} /></label>{/if}
          {#if error}<div class="err">{error}</div>{/if}
          <div class="actions" style="margin:0">
            <button class="btn primary" type="submit">Enregistrer</button>
            <select class="btn" onchange={(e) => markTransfer(op, (e.target as HTMLSelectElement).value)}>
              <option value="">Virement interne vers…</option>
              {#each accounts.filter((a) => a.id !== op.accountId) as a}<option value={a.id}>{a.name}</option>{/each}
            </select>
            {#if op.state === 'locked'}<button class="btn" type="button" onclick={() => unlockOp(op)}>Déverrouiller</button>{/if}
            {#if op.state !== 'untreated' || allocs.length}<button class="btn" type="button" onclick={() => unlink(op)}>Tout remettre à zéro</button>{/if}
            <button class="btn danger" type="button" onclick={() => remove(op)}>Supprimer</button>
            <button class="btn" type="button" onclick={() => (editingId = undefined)}>Fermer</button>
          </div>
        </form>
      {/if}
    </div>
  {:else}
    <div class="muted">
      Rien à afficher{filter === 'untreated' ? ' : tout est traité.' : '.'}
      {#if matching.length === 0}
        <span class="sub">Le dépôt contient {totalOps} opération(s) : élargissez la recherche ou passez le filtre d'affichage sur « Toutes ».</span>
      {/if}
    </div>
  {/each}
  {#if matching.length > operations.length}
    <div class="row">
      <div class="label sub">{operations.length} affichée(s) sur {matching.length}</div>
      <button class="btn small" onclick={() => (shown += PAGE)}>Afficher {Math.min(PAGE, matching.length - operations.length)} de plus</button>
    </div>
  {/if}
</div>
{/if}
