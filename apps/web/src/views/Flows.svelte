<script lang="ts">
  import { app } from '../lib/state.svelte';
  import RetourConfiguration from '../lib/RetourConfiguration.svelte';
  import { onMount } from 'svelte';
  import { montrerLaCible, revealed } from '../lib/actions';
  import FiltreEtat from '../lib/FiltreEtat.svelte';
  import SectionRevenusCharges from '../lib/SectionRevenusCharges.svelte';
  import FormulaireFlux from '../lib/FormulaireFlux.svelte';
  import MatelasDeLaCharge from '../lib/MatelasDeLaCharge.svelte';
  import ChampMois from '../lib/ChampMois.svelte';
  import OptionsCategories from '../lib/OptionsCategories.svelte';
  import QuestionPasse from '../lib/QuestionPasse.svelte';
  import { reponsesDeCorrection, reponsesDeRetrait } from '../lib/reponsesPasse';
  import {
    GENRES_DE_FLUX,
    SectionRevenusCharges as SectionDesFlux,
    champsAvancesMontres,
    type GenreDeFlux,
    type ValeursAvancees,
  } from '../lib/sectionRevenusCharges.svelte';
  import { money, shortDate, centsToInput, inputToCents, openAccounts, FLOW_KINDS, FLOW_GROUP_TITLES, periodicityLabel, UNITS, validityLabel, validityBadge } from '../lib/format';
  import { aidesDeFluxPrevu } from '../lib/aides';
  import {
    ALL_MONTHS,
    alive,
    countStates,
    dueDateProvision,
    flowAdvancedFields,
    flowGroups,
    flowPanelFields,
    flowQuestionText,
    flowRemovalQuestionText,
    monthlyRhythm,
    newDueDateFlow,
    recentOrderOccurrences,
    saveFlowPanel,
    standingOrderTarget,
    isOnce,
    nextOccurrence,
    stateShown,
    validityState,
    DEFAULT_VISIBILITY,
    MAIN_ACCOUNT_ID,
    type FlowPanel,
    type FlowQuestion,
    type PastAnswer,
    type PlannedFlow,
    type PlannedFlowKind,
    type PeriodUnit,
    type StateVisibility,
  } from '@tirelire/core';

  /*
   * Les revenus et les charges fixes sont les lignes de la section Revenus et charges fixes (#364), la
   * même que celle de l'assistant : corrigées sur place, elles s'écrivent ici aussitôt dans le projet.
   * L'écran garde ce qui lui est propre (D94) : le filtre d'état (D56) ; le panneau des champs avancés
   * (D59) ; la confirmation avant de supprimer ; les boutons qui ouvrent, sous eux, le formulaire
   * d'ajout de chaque genre ; et les échéances et les virements, avec leur panneau d'aujourd'hui.
   */
  const section = new SectionDesFlux({
    get ledger() {
      return app.ledger;
    },
    upsert: (key, row) => app.upsert(key, row),
    remove: (key, id) => app.remove(key, id),
    newId: () => app.newId(),
    get asOf() {
      return app.asOf;
    },
    mainAccountId: () => principalId || MAIN_ACCOUNT_ID,
  });
  const GENRES: GenreDeFlux[] = ['income', 'fixedCharge'];
  const estDeLaSection = (k: PlannedFlowKind): k is GenreDeFlux => k === 'income' || k === 'fixedCharge';
  /** Le bouton, et le titre du formulaire qu'il ouvre (D59). */
  const AJOUTER: Record<GenreDeFlux, string> = { income: 'Ajouter un revenu', fixedCharge: 'Ajouter une charge fixe' };
  const AJOUTER_AUTRE = 'Ajouter une échéance ou un virement';

  /** Le formulaire d'ajout de la section, ouvert sous le bouton de son genre. */
  let ajout = $state<GenreDeFlux | undefined>(undefined);

  /** Le panneau des champs avancés d'un revenu ou d'une charge fixe (D59), ouvert par « Modifier » sous sa ligne. */
  let avance = $state<PlannedFlow | undefined>(undefined);
  /** Ce qu'annonce le panneau : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titreAvance = $state('');
  /** Le genre du flux, entre revenu et charge fixe seulement (#364, point 4). */
  let genreAvance = $state<GenreDeFlux>('income');
  let formAvance = $state<ValeursAvancees>({
    categoryId: '',
    dateWindowDays: '',
    toleranceAbs: '',
    tolerancePct: '',
    labelPattern: '',
    activeFrom: '',
    activeTo: '',
    variable: false,
    locks: false,
    months: [...ALL_MONTHS],
  });
  let errorAvance = $state('');
  /** La question que pose le panneau ouvert, s'il change ce que comptent les périodes closes (#676, #721) : un seul panneau, une seule question ; toucher à la saisie l'efface. */
  let question = $state<FlowQuestion | undefined>(undefined);

  /** Le panneau d'une échéance ou d'un virement : celui d'aujourd'hui (#364, point 7). */
  let editing = $state<PlannedFlow | undefined>(undefined);
  /** Ce qu'annonce le panneau : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titre = $state('');
  let form = $state({
    name: '',
    kind: 'income' as PlannedFlowKind,
    amount: '',
    accountId: '',
    tirelireId: '',
    categoryId: '',
    counterpartAccountId: '',
    interval: '1',
    unit: 'month' as PeriodUnit,
    months: [...ALL_MONTHS],
    anchorDate: app.asOf,
    dateWindowDays: '3',
    toleranceAbs: '',
    tolerancePct: '',
    labelPattern: '',
    variable: false,
    locks: false,
    activeFrom: '',
    activeTo: '',
  });
  let error = $state('');
  let etatsVisibles = $state<StateVisibility>({ ...DEFAULT_VISIBILITY });
  /** Les aides des champs (D43) : le nom, le montant et le motif d'un même flux de l'exemple, du type choisi. */
  const aides = $derived(aidesDeFluxPrevu(form.kind));

  const accounts = $derived(alive(app.ledger.accounts));
  const tirelires = $derived(alive(app.ledger.tirelires));
  const flows = $derived(alive(app.ledger.plannedFlows));
  const principalId = $derived(accounts.find((a) => a.kind === 'principal')?.id ?? '');
  /** Un ordre permanent : un flux de virement du compte principal vers un autre compte (D57, D60). */
  const estOrdre = (f: PlannedFlow) => standingOrderTarget(f, principalId) !== undefined;
  const états = $derived(countStates(flows, (f) => validityState(f, app.asOf)));
  const visibles = $derived(flows.filter((f) => stateShown(etatsVisibles, validityState(f, app.asOf))));
  const masqués = $derived(flows.length - visibles.length);
  /**
   * Les groupes : les revenus et les charges fixes, toujours là, chacun dans l'ordre du projet comme
   * dans l'assistant ; les échéances et les virements, quand l'écran en montre, par montant décroissant.
   */
  const groups = $derived(flowGroups(visibles));
  /** Les lignes de la section que l'écran montre : celles que le filtre d'état laisse voir (D56). */
  const ranger = (genre: GenreDeFlux) => visibles.filter((f) => f.kind === genre);
  /** Comptes offerts aux menus : les vivants, plus celui que la ligne désigne déjà (D56). */
  const comptesChoisis = $derived(openAccounts(accounts, app.asOf, form.accountId));
  const comptesContrepartie = $derived(openAccounts(accounts, app.asOf, form.counterpartAccountId).filter((a) => a.id !== form.accountId));

  /**
   * Une échéance est payée le jour venu par ce flux, mais provisionnée d'avance par une tirelire.
   * La liste le dit maintenant, et signale les deux cas où la provision manque : pas de tirelire
   * désignée, ou une tirelire qui ne porte aucun besoin d'échéance.
   */
  function provisionText(f: PlannedFlow): string {
    const p = dueDateProvision(app.ledger, f, app.asOf);
    if (!p) return '';
    if (p.status === 'none') return '⚠ aucune tirelire ne met de côté pour elle';
    return p.status === 'provided' ? `« ${p.tirelire.name} » met de côté pour elle` : `⚠ « ${p.tirelire.name} » ne porte aucune dépense à échéance`;
  }

  /** Les champs du panneau, mis en texte pour leur saisie. */
  function formDe(c: FlowPanel) {
    return {
      ...c,
      amount: centsToInput(c.amount),
      interval: String(c.interval),
      months: [...(c.months ?? ALL_MONTHS)],
      dateWindowDays: String(c.dateWindowDays),
      toleranceAbs: centsToInput(c.toleranceAbs),
      tolerancePct: c.tolerancePct !== undefined ? String(c.tolerancePct) : '',
    };
  }

  /** Ferme tout panneau ouvert : un seul à la fois. */
  function fermer() {
    ajout = undefined;
    avance = undefined;
    editing = undefined;
    question = undefined;
  }

  /** « Ajouter une échéance ou un virement » : le panneau d'aujourd'hui, son type limité à ces deux genres (#364, point 7). */
  function startNew() {
    fermer();
    editing = newDueDateFlow(app.ledger, app.newId(), app.asOf);
    form = { ...formDe(flowPanelFields(editing)), amount: '' };
    titre = AJOUTER_AUTRE;
    error = '';
  }
  /** Le flux qu'on crée par ce panneau n'a pas encore de ligne. */
  const nouveau = $derived(!!editing && !flows.some((f) => f.id === editing?.id));
  /** Les types qu'offre le panneau : les quatre pour un flux qui existe, comme aujourd'hui ; l'échéance et le virement pour en ajouter un. */
  const typesOfferts = $derived(Object.entries(FLOW_KINDS).filter(([k]) => !nouveau || !estDeLaSection(k as PlannedFlowKind)));

  /** « Ajouter un revenu », « Ajouter une charge fixe » : le formulaire d'ajout de la section, ouvert sous son bouton. */
  function ouvrirAjout(genre: GenreDeFlux) {
    fermer();
    section.vider(genre);
    ajout = genre;
  }

  /** « Modifier » sur la ligne d'un revenu ou d'une charge fixe : le panneau de ce que la ligne ne corrige pas (#364, point 4). */
  function ouvrirAvance(f: PlannedFlow) {
    fermer();
    avance = f;
    genreAvance = f.kind === 'fixedCharge' ? 'fixedCharge' : 'income';
    formAvance = champsAvancesMontres(flowAdvancedFields(f));
    titreAvance = `Modifier le flux — ${f.name}`;
    errorAvance = '';
  }
  /**
   * Enregistre les champs avancés et le genre, sur le flux tel qu'il est maintenant : ce que la ligne a
   * corrigé, panneau ouvert, reste, comme les parts de son action (#393, point 11). Changer de genre
   * garde le flux, donc ses occurrences reprises (D88) ; aucune opération déjà reprise n'est réécrite (D24).
   * La réserve d'un revenu réparti le suit (#587) : la section l'écrit avec lui.
   */
  function saveAvance(e: Event | undefined, reponse?: PastAnswer) {
    e?.preventDefault();
    if (!avance) return;
    const actuel = flows.find((f) => f.id === avance!.id) ?? avance;
    // Les mois d'un revenu saisonnier se corrigent sur sa ligne, panneau ouvert compris (#626).
    const r = section.ligneDuPanneau(actuel, genreAvance, section.saison(actuel) ? { ...formAvance, months: actuel.periodicity.months ?? [] } : formAvance);
    errorAvance = r.ok ? enregistrer(actuel, r.row, reponse) : r.message;
    if (!errorAvance && !question) avance = undefined;
  }
  /** Écrit la ligne d'un panneau, ou pose sa question ; rend le refus, ou rien. */
  function enregistrer(f: PlannedFlow, row: PlannedFlow, reponse?: PastAnswer): string {
    const fait = section.enregistrerLigne(f, row, reponse);
    question = fait.ok ? undefined : fait.question;
    return fait.ok || fait.question ? '' : fait.message;
  }
  function supprimerDeLaSection(f: PlannedFlow) {
    // Un flux qui a un passé pose sa question sous sa ligne, à la place de la confirmation et de celle du panneau (#682).
    if (avance?.id === f.id) question = undefined;
    section.retirer(f, () => confirm(`Supprimer « ${f.name} » ?`));
    if (avance?.id === f.id && !flows.some((x) => x.id === f.id)) avance = undefined;
  }

  /** Le panneau ouvert sur un flux que sa question vient d'arrêter ou de supprimer se ferme, sans rien écrire (#682). */
  function apresRetrait(f: PlannedFlow) {
    if (avance?.id === f.id) (avance = undefined), (question = undefined);
  }

  /** Un flux unique dont le rythme n'a pas été touché le reste (#592, point 7) : sa fin de validité est sa date. */
  const resteUnique = $derived(!!editing && isOnce(editing) && Number(form.interval) === editing.periodicity.interval && form.unit === editing.periodicity.unit);

  function startEdit(f: PlannedFlow) {
    fermer();
    editing = f;
    form = formDe(flowPanelFields(f));
    titre = `Modifier le flux — ${f.name}`;
    error = '';
  }

  function save(e: Event | undefined, reponse?: PastAnswer) {
    e?.preventDefault();
    if (!editing) return;
    const { tolerancePct: pct, ...saisi } = form;
    const tolPct = pct.trim() ? Number(pct) : undefined;
    const r = saveFlowPanel(app.ledger, app.asOf, editing, {
      ...saisi,
      amount: inputToCents(form.amount),
      interval: Number(form.interval),
      dateWindowDays: Number(form.dateWindowDays),
      toleranceAbs: inputToCents(form.toleranceAbs),
      ...(tolPct !== undefined ? { tolerancePct: tolPct } : {}),
    });
    if (!r.ok) return void (error = r.message);
    const row = r.row;
    // D24 : modifier un flux ne réécrit aucune opération déjà reprise ; il vaut pour celles qu'il reprendra.
    error = '';
    if (nouveau) app.upsert('plannedFlows', row);
    else error = enregistrer(flows.find((f) => f.id === row.id)!, row, reponse);
    if (!error && !question) editing = undefined;
  }

  /** Supprimer une échéance ou un virement ; l'échéance qui a un passé pose sa question sous sa ligne, à la place de la confirmation (#721). */
  function remove(f: PlannedFlow) {
    if (editing?.id === f.id) question = undefined;
    section.retirer(f, () => confirm(`Supprimer « ${f.name} » ?`));
    if (!flows.some((x) => x.id === f.id)) fermerRetire(f);
  }
  /** Le panneau d'une échéance qu'on vient d'arrêter ou de supprimer se ferme, sans rien écrire. */
  function fermerRetire(f: PlannedFlow) {
    if (editing?.id === f.id) (editing = undefined), (question = undefined);
  }

  /** Le rythme en cours dans un panneau choisit-il ses mois (#550) ? Un intervalle vide s'enregistre à 1. */
  const choisitSesMois = (interval: number | string, unit: PeriodUnit) => monthlyRhythm({ interval: Math.max(1, Number(interval) || 1), unit });
  /** Le flux du panneau « Modifier » d'un revenu ou d'une charge fixe, tel que sa ligne le dit maintenant : son rythme est sur la ligne. */
  const ligneAvance = $derived(avance ? (flows.find((f) => f.id === avance!.id) ?? avance) : undefined);

  const saisonAvance = $derived(!!ligneAvance && !!section.saison(ligneAvance));

  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? '?';

  /* Ce qu'un avertissement du Plan demande (#548) : le formulaire d'ajout d'un revenu, ou la ligne d'un ordre, son état allumé (D56). */
  const demande = app.aCorriger;
  app.aCorriger = undefined;
  function montrerLEtat(id: string) {
    const f = flows.find((x) => x.id === id);
    if (f) etatsVisibles[validityState(f, app.asOf)] = true;
  }
  if (demande?.quoi === 'ordre' || demande?.quoi === 'flux') montrerLEtat(demande.id);
  // Un flux qui désigne un compte clos (#12) : un revenu ou une charge fixe se corrige sur sa ligne, un autre dans son panneau.
  if (demande?.quoi === 'flux') {
    const f = flows.find((x) => x.id === demande.id);
    if (f && !estDeLaSection(f.kind)) startEdit(f);
  }
  if (demande?.quoi === 'revenu') ouvrirAjout('income');
  onMount(() => {
    if (demande?.quoi === 'revenu') montrerLaCible('data-ajout', 'income', 'input');
    if (demande?.quoi === 'ordre') montrerLaCible('data-flux', demande.id);
    if (demande?.quoi === 'flux') montrerLaCible('data-flux', demande.id, 'select.cpt');
  });
</script>

<RetourConfiguration />
<h1>Flux prévus</h1>
<!-- L'assistant, ouvert sur la seule section de cet écran (D94, #363, #364) : toujours offert, base vide comprise. -->
<p class="actions"><a class="btn" href="#top" onclick={(e) => { e.preventDefault(); app.demanderAssistant('revenus'); }}>Compléter avec l’assistant</a></p>
<p class="muted small">Revenus, charges fixes, échéances payées par une tirelire. Le montant se saisit en positif.</p>
<!-- Le texte de la section, replié ici (D94), avec ce que l'écran explique de la sélection d'un flux (U3) et de l'ordre permanent. -->
<details class="explication muted small">
  <summary>Comment ça marche ?</summary>
  {#each GENRES as genre}<p>{GENRES_DE_FLUX[genre].explication}</p>{/each}
  <p>Le compte, le motif de libellé, la tolérance de montant et la fenêtre de dates sont les critères du flux : eux seuls reconnaissent l’opération du relevé qui réalise chaque opération prévue. Le flux la classe et l’en rapproche : l’opération prévue ne compte plus, celle du relevé compte à sa place. Un virement du compte principal vers un autre compte est un <strong>ordre permanent</strong> : le Plan le compare à ce que le budget demande, et propose de l’enregistrer avec sa ventilation.</p>
</details>

<FiltreEtat bind:value={etatsVisibles} counts={états} quoi="les flux" />
{#if flows.length === 0}
  <div class="empty">Aucun flux prévu. Commencez par les revenus, puis les charges fixes.</div>
{/if}

<!-- Les champs avancés d'un revenu ou d'une charge fixe (D59), dans son panneau et dans le formulaire d'ajout de l'écran ; `mensuel` : son rythme choisit ses mois (#550). -->
{#snippet champsAvances(v: ValeursAvancees, poser: <K extends keyof ValeursAvancees>(k: K, val: ValeursAvancees[K]) => void, mensuel: boolean, aide: { toleranceAbs: string | undefined; labelPattern: string | undefined } | undefined, saison = false)}
  <!-- Un revenu saisonnier (#626) a ses mois sur sa ligne ou dans son formulaire, et son montant est toujours variable. -->
  {#if mensuel && !saison}<ChampMois mois={v.months} poser={(m) => poser('months', m)} />{/if}
  <label class="f">Catégorie
    <select value={v.categoryId} onchange={(e) => poser('categoryId', e.currentTarget.value)}>
      <option value="">—</option>
      <OptionsCategories />
    </select>
  </label>
  <label class="f">Fenêtre de dates (± jours) <input type="number" min="0" value={v.dateWindowDays} oninput={(e) => poser('dateWindowDays', e.currentTarget.value)} /></label>
  {#if !saison}
  <label class="f">Tolérance de montant (€) <input value={v.toleranceAbs} inputmode="decimal" placeholder={aide?.toleranceAbs} oninput={(e) => poser('toleranceAbs', e.currentTarget.value)} /></label>
  <label class="f">Tolérance de montant (%) <input type="number" min="0" value={v.tolerancePct} oninput={(e) => poser('tolerancePct', e.currentTarget.value)} /></label>
  {/if}
  <label class="f">Motif de libellé (expression régulière) <input value={v.labelPattern} placeholder={aide?.labelPattern} oninput={(e) => poser('labelPattern', e.currentTarget.value)} /></label>
  <label class="f">Actif à partir du <input type="date" value={v.activeFrom} oninput={(e) => poser('activeFrom', e.currentTarget.value)} /></label>
  <label class="f">Actif jusqu'au <input type="date" value={v.activeTo} oninput={(e) => poser('activeTo', e.currentTarget.value)} /></label>
  {#if !saison}<label class="f check"><input type="checkbox" checked={v.variable} onchange={(e) => poser('variable', e.currentTarget.checked)} /> Montant variable (rapprochement à confirmer)</label>{/if}
  <label class="f check"><input type="checkbox" checked={v.locks} onchange={(e) => poser('locks', e.currentTarget.checked)} /> Verrouiller les opérations que ce flux rapproche</label>
{/snippet}

{#snippet questionDuPanneau(q: FlowQuestion, repondre: (r: PastAnswer) => void)}
  <QuestionPasse texte={flowQuestionText(q)} reponses={reponsesDeCorrection(q, repondre)} annuler={() => (question = undefined)} />
{/snippet}

{#snippet editeurAvance()}
  <form class="edit attached" use:revealed onsubmit={saveAvance} oninput={() => (question = undefined)} onchange={() => (question = undefined)}>
    <p class="titre-panneau">{titreAvance}</p>
    <div class="grid">
      {#if !saisonAvance}
      <label class="f">Type
        <select bind:value={genreAvance}>
          {#each GENRES as k}<option value={k}>{FLOW_KINDS[k]}</option>{/each}
        </select>
      </label>
      {/if}
      {@render champsAvances(formAvance, (k, val) => (formAvance[k] = val), !!ligneAvance && monthlyRhythm(ligneAvance.periodicity), undefined, saisonAvance)}
    </div>
    {#if errorAvance}<div class="err">{errorAvance}</div>{/if}
    {#if question}{@render questionDuPanneau(question, (r) => saveAvance(undefined, r))}{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (avance = undefined)}>Annuler</button>
    </div>
  </form>
{/snippet}

{#snippet avancesAjout()}
  {#if ajout}
    {@const genre = ajout}
    {@const rythme = section.valeurs(genre)}
    {@render champsAvances(section.valeursAvancees(genre), (k, val) => (section.avancees[genre][k] = val), choisitSesMois(rythme.interval, rythme.unit), section.saisies[genre].saisonnier ? undefined : section.aidesAvancees(genre), genre === 'income' && !!section.saisies[genre].saisonnier)}
  {/if}
{/snippet}

{#snippet actionsSection(f: PlannedFlow)}
  <div class="actions" style="margin:0">
    <button class="btn small" onclick={() => ouvrirAvance(f)}>Modifier</button>
    <button class="btn small danger" onclick={() => supprimerDeLaSection(f)}>Supprimer</button>
  </div>
{/snippet}

{#snippet apresLigne(f: PlannedFlow)}
  <MatelasDeLaCharge {f} />
  {#if avance?.id === f.id}
    {@render editeurAvance()}
  {/if}
{/snippet}

{#snippet editeur()}
  <form class="edit attached" use:revealed onsubmit={save} oninput={() => (question = undefined)} onchange={() => (question = undefined)}>
    <p class="titre-panneau">{titre}</p>
    <div class="grid">
      <label class="f">Nom <input bind:value={form.name} placeholder={aides.name} /></label>
      <label class="f">Type
        <select bind:value={form.kind}>
          {#each typesOfferts as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
      </label>
      <label class="f">Montant <input bind:value={form.amount} inputmode="decimal" placeholder={aides.amount} /></label>
      <label class="f">Compte
        <select bind:value={form.accountId}>
          {#each comptesChoisis as a}<option value={a.id}>{a.name}</option>{/each}
        </select>
      </label>
      {#if form.kind === 'dueDate'}
        <label class="f">Tirelire qui paie
          <select bind:value={form.tirelireId}>
            <option value="">—</option>
            {#each tirelires as e}<option value={e.id}>{e.name}</option>{/each}
          </select>
        </label>
      {/if}
      {#if form.kind === 'transfer'}
        <label class="f">Compte de contrepartie
          <select bind:value={form.counterpartAccountId}>
            <option value="">—</option>
            {#each comptesContrepartie as a}<option value={a.id}>{a.name}</option>{/each}
          </select>
        </label>
      {/if}
      <label class="f">Catégorie
        <select bind:value={form.categoryId}>
          <option value="">—</option>
          <OptionsCategories />
        </select>
      </label>
      <label class="f">Tous les <input type="number" min="1" bind:value={form.interval} /></label>
      <label class="f">Unité
        <select bind:value={form.unit}>
          {#each Object.entries(UNITS) as [u, l]}<option value={u}>{l.pluriel}</option>{/each}
        </select>
      </label>
      {#if choisitSesMois(form.interval, form.unit)}<ChampMois mois={form.months} poser={(m) => (form.months = m)} />{/if}
      <label class="f">Première date <input type="date" bind:value={form.anchorDate} /></label>
      <label class="f">Fenêtre de dates (± jours) <input type="number" min="0" bind:value={form.dateWindowDays} /></label>
      <label class="f">Tolérance de montant (€) <input bind:value={form.toleranceAbs} inputmode="decimal" /></label>
      <label class="f">Tolérance de montant (%) <input type="number" min="0" bind:value={form.tolerancePct} /></label>
      <label class="f">Motif de libellé (expression régulière) <input bind:value={form.labelPattern} placeholder={aides.labelPattern} /></label>
      <label class="f">Actif à partir du <input type="date" bind:value={form.activeFrom} /></label>
      {#if resteUnique}
        <p class="muted small" style="grid-column:1/-1;margin:0">Ce flux arrive une seule fois, à sa première date. Changer son rythme le fait se répéter.</p>
      {:else}
        <label class="f">Actif jusqu'au <input type="date" value={editing && isOnce(editing) && form.activeTo === editing.activeTo ? '' : form.activeTo} oninput={(e) => (form.activeTo = e.currentTarget.value)} /></label>
      {/if}
      <label class="f check"><input type="checkbox" bind:checked={form.variable} /> Montant variable (rapprochement à confirmer)</label>
      <label class="f check"><input type="checkbox" bind:checked={form.locks} /> Verrouiller les opérations que ce flux rapproche</label>
    </div>
    {#if error}<div class="err">{error}</div>{/if}
    {#if question}{@render questionDuPanneau(question, (r) => save(undefined, r))}{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (editing = undefined)}>Annuler</button>
    </div>
  </form>
{/snippet}

{#each groups as g (g.kind)}
  <h2>{FLOW_GROUP_TITLES[g.kind]}</h2>
  {#if estDeLaSection(g.kind)}
    {@const genre = g.kind}
    <SectionRevenusCharges s={section} {genre} explication={false} titre={false} formulaire={false} detailAvance enEdition={avance?.id} {ranger} actions={actionsSection} {apresLigne} {apresRetrait} />
    <div class="actions">
      <button class="btn small" onclick={() => ouvrirAjout(genre)}>{AJOUTER[genre]}</button>
    </div>
    <!-- Le formulaire d'ajout de la section suit le bouton de son genre, intitulé comme lui et avec les champs avancés (D59). -->
    {#if ajout === genre}
      <div use:revealed>
        <FormulaireFlux s={section} {genre} titre={AJOUTER[genre]} avances={avancesAjout} onajoute={() => (ajout = undefined)} onannule={() => (ajout = undefined)} />
      </div>
    {/if}
  {:else}
    <div class="card">
      {#each g.flows as f (f.id)}
        {@const badge = validityBadge(f, app.asOf)}
        {@const validite = validityLabel(f)}
        {@const provision = provisionText(f)}
        <div class="row {badge ? 'dormant' : ''}" class:editing={editing?.id === f.id} data-flux={f.id} tabindex="-1">
          <div class="label">
            <strong>{f.name}</strong>{f.variable ? ' (variable)' : ''}{f.action?.state === 'lock' ? ' · verrouille' : ''}
            {#if badge}<span class="pill dim">{badge}</span>{/if}
            {#if estOrdre(f)}<span class="pill dim">ordre permanent</span>{/if}
            <span class="sub">{accountName(f.accountId)} · {isOnce(f) ? validite : `${periodicityLabel(f.periodicity)} · prochaine : ${shortDate(nextOccurrence(f.periodicity, app.asOf))}`}{validite && !isOnce(f) ? ` · ${validite}` : ''}</span>
            {#if provision}<span class="sub">{provision}</span>{/if}
            {#if estOrdre(f)}<span class="sub">montant de l’ordre permanent chez la banque</span>{/if}
            {#if estOrdre(f)}
              <!-- Les dernières occurrences de l'ordre, au pointage (D12, #183) ; sans suivi des
                   opérations, rien ne se pointe et rien ne se dit. -->
              {@const occurrences = recentOrderOccurrences(app.ledger, f, principalId, app.asOf)}
              {#if occurrences.length}
                <span class="sub">{occurrences
                  .map((o) => `${shortDate(o.date)} : ${o.status === 'pointee' ? 'rapproché' : o.status === 'aConfirmer' ? 'à confirmer' : o.status === 'attendue' ? 'attendu' : o.outsideWindow ? 'arrivé hors de la fenêtre' : 'attendu, non reçu'}`)
                  .join(' · ')}</span>
              {/if}
            {/if}
          </div>
          <div class="num {f.amount < 0 ? '' : 'pos'}">{money(f.amount)}</div>
          <div class="actions" style="margin:0">
            {#if estOrdre(f)}
              <button class="btn small" onclick={() => app.switchTab('plan')}>Voir dans le Plan</button>
            {/if}
            <button class="btn small" onclick={() => startEdit(f)}>Modifier</button>
            <button class="btn small danger" onclick={() => remove(f)}>Supprimer</button>
          </div>
        </div>
        {#if section.questionDeRetrait(f)}
          {@const retrait = section.questionDeRetrait(f)!}
          <QuestionPasse texte={flowRemovalQuestionText(retrait)} reponses={reponsesDeRetrait(retrait, (r) => { section.repondreAuRetrait(f, r); fermerRetire(f); })} annuler={() => section.abandonner(f.id)} />
        {/if}
        {#if editing?.id === f.id}
          {@render editeur()}
        {/if}
      {/each}
    </div>
  {/if}
{/each}

<div class="actions">
  <button class="btn small" onclick={startNew} disabled={accounts.length === 0}>{AJOUTER_AUTRE}</button>
</div>
<!-- Une échéance ou un virement qu'on crée n'a pas encore de ligne : son panneau suit le bouton qui l'ouvre. -->
{#if nouveau}
  {@render editeur()}
{/if}
{#if flows.length > 0 && visibles.length === 0}
  <div class="empty">Tout est masqué par le filtre : {masqués} flux rangé(s).</div>
{/if}
