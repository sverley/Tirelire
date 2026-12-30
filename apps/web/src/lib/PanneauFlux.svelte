<!--
  « En faire un flux prévu » (#457) : le panneau du flux qu'une opération, ou plusieurs désignées
  ensemble, proposent. Un seul panneau, pour l'opération ouverte et pour la sélection des actions
  groupées, et c'est celui de l'ordre permanent de #435 (point 11, principe 13) ; écrit pour servir tel
  quel à #458, depuis une série repérée.

  Il montre le flux tel que le cœur le propose (`flowFromOperations`, #456) et tel qu'il
  s'enregistrera (point 5) ; ses corrections restent derrière « Modifier avant d'enregistrer » (point 6,
  I4) ; il liste les occurrences passées que le flux reconnaîtrait (`historyOccurrences`), par tranches
  de 12, les opérations désignées seules cochées (point 8) ; son bouton primaire enregistre le flux et
  les reprises cochées ensemble (`recordFlowFromOperations`, point 9). Rien ne s'écrit avant ce geste
  (I10, point 10) : le panneau rend ce qui s'enregistre à `onenregistrer`, qui l'écrit.

  `ordre435`, pour un virement vers un compte où le budget demande un ordre et qu'aucune série ne fonde
  (point 11) : le bloc de #435, ses textes et son panneau de correction, tels quels, et la liste des
  occurrences en plus.
-->
<script lang="ts">
  import { orderAllocation,
    FLOW_PREVIEW_ID,
    ALL_MONTHS,
    MONTHS_FR,
    checkedMonths,
    liveSubOperations,
    exceptMonths,
    monthlyRhythm,
    flowFromOperations,
    flowPanelOccurrences,
    orderPatternReading,
    alsoRecognizedSays,
    readFlowPanel,
    recordFlowPanel,
    rhythmKnown,
    type AllocationLine,
    type Cents,
    type Id,
    type ISODate,
    type Operation,
    type Patch,
    type PeriodUnit,
    type PlannedFlow,
    type ProposedFlow,
    shownLabel,
  } from '@tirelire/core';
  import { app } from './state.svelte';
  import { revealed } from './actions';
  import { UNITS, centsToInput, inputToCents, money, shortDate, validityLabel } from './format';
  import ChampMois from './ChampMois.svelte';
  import ConsigneOrdre from './ConsigneOrdre.svelte';
  import OptionsCategories from './OptionsCategories.svelte';
  import PanneauVentilation from './PanneauVentilation.svelte';
  import VentilationOrdre from './VentilationOrdre.svelte';
  import { allocationDeSaisie, enSaisie, lirePartsSaisies, type Noms, type PartEnSaisie } from './ventilationOrdre';

  let {
    titre,
    ids,
    noms,
    ordre435,
    corriger = false,
    activeTo,
    onenregistrer,
    onfermer,
  }: {
    /** Le titre, figé à l'ouverture (point 4) ; absent pour le bloc de #435, qui a le sien. */
    titre?: string;
    /** Les opérations désignées, dont on fait le flux. */
    ids: Id[];
    noms: Noms;
    /** Le bloc de #435 (point 11) : le compte d'accueil, et les virements plus anciens vers lui. */
    ordre435?: { compte: string; anciens: Operation[] } | undefined;
    /** Ouvert avec ses corrections ouvertes (point 6) : « Modifier » d'une série repérée (#458, point 8). */
    corriger?: boolean;
    /** La date de fin du flux (`activeTo`, D50) : celle d'une série arrêtée qu'on garde (#532, point 3). */
    activeTo?: ISODate | undefined;
    onenregistrer: (r: { flow: PlannedFlow; patch: Patch }) => void;
    onfermer?: (() => void) | undefined;
  } = $props();

  /** Une tranche de la liste des occurrences (point 8). */
  const TRANCHE = 12;
  /** L'identifiant d'un flux montré, qui ne s'enregistre pas : l'enregistrement lui en donne un nouveau. */
  const APERCU = FLOW_PREVIEW_ID;

  // Le flux que le cœur propose (points 2 à 5), recalculé si le projet change sous le panneau.
  const base = $derived(flowFromOperations(app.ledger, ids, app.asOf, APERCU));
  const compteDe = (id: Id | undefined) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';

  // Les champs de la correction, remplis à l'ouverture (point 6), puis ne suivant que la saisie.
  // svelte-ignore state_referenced_locally
  const depart = base?.flow;
  const pctDepart = depart?.amountTolerance?.pct !== undefined ? String(depart.amountTolerance.pct).replace('.', ',') : '';
  // svelte-ignore state_referenced_locally
  let enCorrection = $state(corriger);
  let nom = $state(depart?.name ?? '');
  let montant = $state(depart ? centsToInput(Math.abs(depart.amount)) : '');
  let variable = $state(!!depart?.variable);
  let tolerance = $state(pctDepart);
  let intervalle = $state(depart && 'interval' in depart.periodicity ? String(depart.periodicity.interval) : '');
  let unite = $state<PeriodUnit | ''>(depart && 'unit' in depart.periodicity ? depart.periodicity.unit : '');
  /** Les mois cochés du champ « Mois » (#550) : ils restent d'un rythme à l'autre, jusqu'à l'enregistrement. */
  let mois = $state<number[]>(depart ? checkedMonths(depart.periodicity) : [...ALL_MONTHS]);
  let fenetre = $state(depart ? String(depart.dateWindowDays) : '');
  let motif = $state(depart?.labelPattern ?? '');
  let parts = $state<PartEnSaisie[]>(enSaisie(depart && orderAllocation(depart, app.ledger.categories)));
  let partsTouchees = $state(false);
  let ouverte = $state<number | undefined>(undefined);
  let erreur = $state('');
  /** Le panneau de correction de #435, pour son bloc (point 11). */
  let panneau435 = $state(false);
  let corrige435 = $state<{ montant: Cents; allocation: AllocationLine[] } | undefined>(undefined);

  const rythmeConnuAuDepart = !!depart && rhythmKnown(depart);
  const sens = depart && depart.amount < 0 ? -1 : 1;

  function pourcentage(s: string): number | undefined {
    const t = s.trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
    const n = Number(t);
    return n > 0 ? n : undefined;
  }

  /**
   * Le flux tel que le panneau le montre : le cœur le compose de la proposition et des corrections
   * saisies, ou rend le refus qui nomme ce qui ne va pas (`readFlowPanel`, #527 ; points 5 et 6, D85).
   * L'écran n'en lit que la saisie en texte.
   */
  function lire() {
    const t = tolerance.trim();
    const f = String(fenetre ?? '').trim();
    return readFlowPanel(app.ledger, ids, app.asOf, noms, {
      order: !!ordre435,
      ...(corrige435 ? { correction: { amount: corrige435.montant, allocation: corrige435.allocation } } : {}),
      fields: {
        name: nom,
        ...(inputToCents(montant) !== undefined ? { amount: inputToCents(montant)! } : {}),
        variable,
        tolerance: t === pctDepart ? 'kept' : t === '' ? 'none' : { ...(pourcentage(t) !== undefined ? { pct: pourcentage(t)! } : {}) },
        labelPattern: motif,
        ...(/^\d+$/.test(f) ? { windowDays: Number(f) } : {}),
        rhythm: String(intervalle ?? '').trim() === '' && unite === '' ? null : { interval: Number(intervalle), unit: unite },
        months: [...mois],
        ...(partsTouchees ? { parts: lirePartsSaisies(parts) } : {}),
      },
    });
  }

  /**
   * « La série continue » : le refus de la fin présumée d'une série arrêtée, qui garde le flux sans date
   * de fin (#532, point 3). Rien ne s'écrit avant le bouton primaire.
   */
  let serieContinue = $state(false);
  /** Le flux d'une série arrêtée se clôt à sa date de fin, quelles que soient les corrections, sauf si la série continue (#532, point 3). */
  function clos(l: ReturnType<typeof lire>): ReturnType<typeof lire> {
    return l.ok && activeTo && !serieContinue ? { ok: true, flow: { ...l.flow, activeTo } } : l;
  }

  const lecture = $derived(clos(lire()));
  /** Le dernier flux valable : la liste ne se refait pas sur une saisie refusée. */
  let valable = $state<ProposedFlow | undefined>(undefined);
  $effect(() => {
    if (lecture.ok) valable = lecture.flow;
  });
  const flux = $derived(lecture.ok ? lecture.flow : (valable ?? base?.flow));
  const rythmeConnu = $derived(!!flux && rhythmKnown(flux));
  const estOrdre = $derived(flux?.kind === 'transfer');

  // Les occurrences passées (point 8), de la plus récente à la plus ancienne ; les désignées seules cochées à l'ouverture.
  // svelte-ignore state_referenced_locally
  let coches = $state<Set<Id>>(new Set(ids));
  let vues = $state(TRANCHE);
  // Ce que le cœur en dit (#527) : les occurrences, les cochées, le jour où le flux commencera, les décochées avant lui, les reprises qui gardent leur ventilation (points 7 à 9).
  const passees = $derived(flux ? flowPanelOccurrences(app.ledger, flux, ids, [...coches]) : undefined);
  const occurrences = $derived(passees?.occurrences ?? []);
  // Une occurrence qui n'est plus proposée sort de la liste, et de ce qui est coché : revenue, elle est nouvelle, donc non cochée.
  $effect(() => {
    const proposees = new Set(occurrences.map((o) => o.operation.id));
    if ([...coches].some((id) => !proposees.has(id))) coches = new Set([...coches].filter((id) => proposees.has(id)));
  });
  const cochees = $derived(passees?.checked ?? []);
  // Ce que le motif de l'ordre prendrait aussi (#874) : il suit le dernier flux valable, et rien ne s'écrit.
  const motifLu = $derived(flux && flux.kind === 'transfer' ? orderPatternReading(app.ledger, flux, ids, cochees.map((o) => o.operation.id)) : undefined);
  const aussi = $derived(motifLu?.others ?? []);
  let vuesAussi = $state(TRANCHE);
  /** Celles qui ont une occurrence à reprendre : une opération désignée d'un mois décoché n'en a pas (#550, point 5). */
  const reprenables = $derived(occurrences.filter((o) => o.uncheckedMonth === undefined));
  const toutCoche = $derived(reprenables.length > 0 && reprenables.every((o) => coches.has(o.operation.id)));
  /** Une opération cochée d'un mois que le flux ne porte pas : l'enregistrement est refusé, et le panneau dit pourquoi. */
  const refusMois = $derived(passees?.refusal ?? '');

  function basculer(id: Id) {
    const s = new Set(coches);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    coches = s;
  }
  function toutBasculer() {
    coches = toutCoche ? new Set() : new Set(reprenables.map((o) => o.operation.id));
  }

  const debut = $derived(passees?.start);
  const decocheesAvant = $derived(passees?.uncheckedBefore ?? 0);
  const avecLaSienne = $derived(passees?.keepOwnAllocation ?? 0);
  const ventilation = $derived((flux && orderAllocation(flux, app.ledger.categories)) ?? []);

  const genre = $derived(
    !flux ? '' : flux.kind === 'transfer' ? `Ordre permanent de « ${compteDe(flux.accountId)} » vers « ${compteDe(flux.counterpartAccountId)} »` : `${flux.kind === 'income' ? 'Revenu' : 'Charge fixe'} sur « ${compteDe(flux.accountId)} »`,
  );

  function rythmeEnMots(p: { interval: number; unit: PeriodUnit; months?: number[] }): string {
    if (p.interval === 1) return { day: 'tous les jours', week: 'toutes les semaines', month: `tous les mois${exceptMonths(p)}`, year: 'tous les ans' }[p.unit];
    return `tous les ${p.interval} ${UNITS[p.unit].pluriel}`;
  }
  const origineDuRythme = $derived(
    !base ? '' : base.gap ? `constaté sur une série de ${base.founders.length} opérations` : rythmeConnuAuDepart ? 'celui d’un ordre permanent' : 'inconnu',
  );

  function ouvrirEdition(ajouterUnePart = false) {
    enCorrection = true;
    if (ajouterUnePart) ajouter();
  }
  function toucher() {
    partsTouchees = true;
  }
  function ajouter() {
    toucher();
    parts = [...parts, { tirelireId: '', categoryId: '', forme: 'fixed', valeur: '' }];
    ouverte = parts.length - 1;
  }
  function retirer(i: number) {
    toucher();
    parts = parts.filter((_, j) => j !== i);
    ouverte = undefined;
  }

  /** Le bouton primaire : le flux tel que le panneau le montre et les reprises cochées, ensemble (point 9). */
  function enregistrer(e?: Event) {
    e?.preventDefault();
    const l = clos(lire());
    if (!l.ok) return void (erreur = l.message);
    const r = recordFlowPanel(app.ledger, l.flow, [...coches]);
    if (!r.ok) return void (erreur = r.message);
    erreur = '';
    const { plannedFlows: _flux, ...patch } = r.ecriture;
    onenregistrer({ flow: r.flow, patch });
  }

  const libelleEnregistrer = $derived(estOrdre ? 'Enregistrer mon ordre permanent' : 'Enregistrer ce flux prévu');
  const ventileesSaisie = $derived(allocationDeSaisie(parts));
</script>

{#snippet listeOccurrences()}
  <div class="occurrences">
    <h4>Occurrences passées</h4>
    {#if occurrences.length}
      <p class="small" style="margin:4px 0">
        {cochees.length} cochée(s) sur {occurrences.length} : chacune cochée sera rapprochée d’une occurrence du flux, à son enregistrement, et comptera à sa place ; aucune autre n’est rapprochée.
        {#if debut}Le flux commencera le {shortDate(debut)}{decocheesAvant ? ` : ${decocheesAvant > 1 ? `les ${decocheesAvant} occurrences décochées plus anciennes ne seront pas rapprochées` : 'l’occurrence décochée plus ancienne ne sera pas rapprochée'}` : ''}.{/if}
      </p>
      {#if reprenables.length}
        <div class="actions" style="margin:0">
          <button class="btn small tout-cocher" type="button" onclick={toutBasculer}>{toutCoche ? `Tout décocher (${cochees.length})` : `Tout cocher (${reprenables.length})`}</button>
        </div>
      {/if}
      {#each occurrences.slice(0, vues) as o (o.operation.id)}
        <div class="row occurrence">
          <label class="cocher" aria-label="Rapprocher « {shownLabel(o.operation)} » du {shortDate(o.operation.date)}">
            <input type="checkbox" checked={coches.has(o.operation.id)} onchange={() => basculer(o.operation.id)} />
          </label>
          <div class="label">{shownLabel(o.operation)}
            <span class="sub">
              {shortDate(o.operation.date)} · {{ untreated: 'non traitée', reconciled: 'classée automatiquement', locked: 'verrouillée' }[o.operation.state]}
              {#if o.expectedDate} · serait rapprochée de l’occurrence du {shortDate(o.expectedDate)} · écart de {o.days} jour(s){/if}
              {#if o.uncheckedMonth !== undefined} · {MONTHS_FR[o.uncheckedMonth - 1]} n’est pas coché : aucune occurrence à rapprocher{/if}
              · écart de montant {o.gap === 0 ? 'nul' : money(o.gap)}
            </span>
          </div>
          <div class="num {o.operation.amount > 0 ? 'pos' : ''}">{money(o.operation.amount)}</div>
        </div>
      {/each}
      {#if occurrences.length > vues}
        <div class="row">
          <div class="label sub">{vues} affichée(s) sur {occurrences.length}</div>
          <button class="btn small" type="button" onclick={() => (vues += TRANCHE)}>Afficher {Math.min(TRANCHE, occurrences.length - vues)} de plus</button>
        </div>
      {/if}
    {:else}
      <p class="small muted" style="margin:4px 0">Aucune opération n’est reconnue comme occurrence de ce flux : il s’enregistrera sans rapprochement.</p>
    {/if}
  </div>
{/snippet}

{#snippet aussiReconnues()}
  {#if motifLu?.missesDesignated}
    <p class="small motif-manque" style="margin:4px 0">Le motif ne reconnaît plus un des virements dont on fait l’ordre : les virements suivants au même libellé ne seraient pas reconnus.</p>
  {/if}
  {#if aussi.length}
    <div class="aussi-reconnues">
      <h4>Le motif reconnaît aussi {aussi.length > 1 ? `${aussi.length} autres opérations déjà importées` : '1 autre opération déjà importée'}</h4>
      {#each aussi.slice(0, vuesAussi) as o (o.operation.id)}
        <div class="row aussi" style="align-items:flex-start">
          <div class="label">{shownLabel(o.operation)}
            <span class="sub">{shortDate(o.operation.date)} · {alsoRecognizedSays(o, compteDe(flux?.counterpartAccountId))}</span>
          </div>
          <div class="num">{money(o.operation.amount)}</div>
        </div>
      {/each}
      {#if aussi.length > vuesAussi}
        <div class="row">
          <div class="label sub">{vuesAussi} affichée(s) sur {aussi.length}</div>
          <button class="btn small" type="button" onclick={() => (vuesAussi += TRANCHE)}>Afficher {Math.min(TRANCHE, aussi.length - vuesAussi)} de plus</button>
        </div>
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet effetVentilation()}
  {#if cochees.length}
    {@const sans = cochees.length - avecLaSienne}
    {@const pluriel = sans > 1}
    {@const phraseSans = `${sans} opération${pluriel ? 's' : ''} cochée${pluriel ? 's' : ''} sans ventilation ${ventilation.length ? (pluriel ? 'prennent celle du flux' : 'prend celle du flux') : (pluriel ? 'restent sans ventilation' : 'reste sans ventilation')}`}
    {@const phraseGardent = `${avecLaSienne} ${avecLaSienne > 1 ? 'gardent la leur' : 'garde la sienne'}`}
    <p class="small effet-ventilation" style="margin:4px 0">
      À l’enregistrement, {[sans ? phraseSans : '', avecLaSienne ? phraseGardent : ''].filter(Boolean).join(' ; ')}.
    </p>
  {/if}
{/snippet}

{#if base && flux}
  {#if ordre435 && !base.gap}
    {@const ordre = flux as PlannedFlow}
    {@const op = base.operations[0]!}
    <!-- Le bloc de #435 (point 11) : l'ordre que le plan propose de faire de ce virement, tel qu'il s'enregistrera. -->
    <div class="edit ordre-depuis-operation panneau-flux" style="width:100%">
      <h3 style="margin-top:0">En faire votre ordre permanent</h3>
      <div class="row"><div class="label">Ordre permanent vers « {ordre435.compte} »<span class="sub">le montant de cette opération</span></div><div class="num">{money(Math.abs(ordre.amount))}</div></div>
      <VentilationOrdre montant={Math.abs(ordre.amount)} allocation={orderAllocation(ordre, app.ledger.categories)} compte={ordre435.compte} {noms} charges={base.charges} />
      <ConsigneOrdre {ordre} constate />
      <p class="small" style="margin:4px 0">
        L’enregistrer rapproche cette opération de la première occurrence de l’ordre, et elle compte à sa place :
        {liveSubOperations(app.ledger.subOperations).some((s) => s.operationId === op.id) ? 'elle garde sa propre ventilation, et ne prend pas les parts de l’ordre.' : 'elle prend ses parts.'}
      </p>
      {#if ordre435.anciens.length && coches.size === 1 && coches.has(op.id)}
        {@const anciens = ordre435.anciens}
        <p class="small" style="margin:4px 0">
          L’ordre commencera avec ce virement du {shortDate(op.date)} : {anciens.length > 1 ? `les ${anciens.length} virements plus anciens` : 'le virement plus ancien'} vers « {ordre435.compte} » ({anciens.map((o) => shortDate(o.date)).join(', ')}) ne {anciens.length > 1 ? 'seront' : 'sera'} pas {anciens.length > 1 ? 'rapprochés' : 'rapproché'}.
        </p>
      {/if}
      {@render listeOccurrences()}
      {@render aussiReconnues()}
      {#if !lecture.ok && lecture.message}<div class="err" role="alert">{lecture.message}</div>{:else if erreur}<div class="err" role="alert">{erreur}</div>{/if}
      {#if !panneau435}
        <div class="actions" style="margin:6px 0 0">
          <button class="btn primary" type="button" onclick={() => enregistrer()}>Enregistrer mon ordre permanent</button>
          <button class="btn small" type="button" onclick={() => (panneau435 = true)}>Modifier avant d’enregistrer</button>
        </div>
      {:else}
        <label class="f">Motif de libellé (expression régulière) <input class="motif-ordre" bind:value={motif} oninput={() => (erreur = '')} /></label>
        <PanneauVentilation
          titre={`Enregistrer mon ordre permanent — ${ordre435.compte}`}
          montant={Math.abs(ordre.amount)}
          allocation={orderAllocation(ordre, app.ledger.categories)}
          compte={ordre435.compte}
          {noms}
          charges={base.charges}
          suivre={(m) => flowFromOperations(app.ledger, ids, app.asOf, APERCU, m)?.flow.action?.allocation ?? []}
          onenregistrer={(m, al) => {
            corrige435 = { montant: m, allocation: al };
            enregistrer();
          }}
          onannuler={() => {
            panneau435 = false;
            motif = depart?.labelPattern ?? '';
            corrige435 = undefined;
            erreur = '';
          }}
        />
      {/if}
    </div>
  {:else}
    <form class="edit attached panneau-flux" style="width:100%" onsubmit={enregistrer}>
      <!-- Le titre, et non tout le panneau, est amené dans le champ de vision : le panneau, avec sa liste, dépasse la hauteur d'un téléphone (D59). -->
      <p class="titre-panneau" use:revealed>{titre ?? ''}</p>
      <div class="row"><div class="label">{genre}<span class="sub">le genre, le compte et le sens de {ids.length > 1 ? 'ces opérations' : 'cette opération'}</span></div></div>
      <div class="row"><div class="label">Nom<span class="sub">{flux.name}</span></div></div>
      <div class="row"><div class="label">Motif de libellé<span class="sub motif">{flux.labelPattern ?? '—'}</span></div></div>
      <div class="row">
        <div class="label">Montant<span class="sub">{flux.variable ? `variable, à ${flux.amountTolerance?.pct ?? 0} % près` : 'fixe'}{!flux.variable && flux.amountTolerance?.pct ? `, reconnu à ${flux.amountTolerance.pct} % près` : ''}</span></div>
        <div class="num {flux.amount > 0 ? 'pos' : ''}">{money(flux.amount)}</div>
      </div>
      <div class="row rythme">
        <div class="label">Rythme
          <span class="sub">
            {#if rhythmKnown(flux)}{rythmeEnMots(flux.periodicity)}, à {flux.dateWindowDays} jour(s) près{:else}inconnu : choisissez-le ci-dessous{/if}
            · {origineDuRythme === 'inconnu' ? 'aucune série ne le constate' : origineDuRythme}
          </span>
        </div>
      </div>
      {#if !rythmeConnuAuDepart || enCorrection}
        <div class="grid">
          <label class="f">Tous les <input type="number" min="1" bind:value={intervalle} /></label>
          <label class="f">Unité
            <select bind:value={unite}>
              <option value="">—</option>
              {#each Object.entries(UNITS) as [u, l] (u)}<option value={u}>{Number(intervalle) > 1 ? l.pluriel : l.un}</option>{/each}
            </select>
          </label>
          {#if unite && monthlyRhythm({ interval: Number(intervalle), unit: unite })}<ChampMois {mois} poser={(m) => (mois = m)} />{/if}
        </div>
      {/if}
      {#if activeTo}
        <div class="row fin-flux">
          {#if serieContinue}
            <div class="label">Fin du flux<span class="sub">aucune : la série continue, le flux compte comme celui d’une série en cours</span></div>
            <button class="btn small" type="button" onclick={() => (serieContinue = false)}>Revenir à la fin du {shortDate(activeTo)}</button>
          {:else}
            <div class="label">Fin du flux<span class="sub">le flux sera actif {validityLabel({ activeTo })} : la série s’est arrêtée, il ne compte plus ensuite</span></div>
            <button class="btn small" type="button" onclick={() => (serieContinue = true)}>La série continue</button>
          {/if}
        </div>
      {/if}
      {#if debut}<div class="row"><div class="label">Début du flux<span class="sub">{shortDate(debut)} : la plus ancienne occurrence cochée{cochees.length ? '' : ', à défaut la plus ancienne des opérations qui le fondent'}</span></div></div>{/if}
      <h4>Ventilation</h4>
      {#if enCorrection}
        <VentilationOrdre montant={Math.abs(flux.amount)} allocation={ventileesSaisie} compte={compteDe(flux.counterpartAccountId)} {noms} charges={base.charges} reste={estOrdre} modifier={(i) => (ouverte = i)} {ouverte}>
          {#snippet edition(i)}
            {@const p = parts[i]!}
            <fieldset class="part-saisie" data-part={i}>
              <legend>Part {i + 1}</legend>
              <div class="grid">
                {#if !noms.sansChoixDeTirelire || p.tirelireId}
                <label class="f">Tirelire
                  <select bind:value={p.tirelireId} onchange={toucher}>
                    <option value="">—</option>
                    {#each noms.tirelires as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
                  </select>
                </label>
                {/if}
                <label class="f">Catégorie
                  <select bind:value={p.categoryId} onchange={toucher}>
                    <option value="">—</option>
                    <OptionsCategories />
                  </select>
                </label>
                <label class="f">Forme
                  <select bind:value={p.forme} onchange={toucher}>
                    <option value="fixed">Montant fixe</option>
                    <option value="percent">Pourcentage</option>
                    <option value="variable">Le reste</option>
                  </select>
                </label>
                {#if p.forme !== 'variable'}
                  <label class="f">{p.forme === 'fixed' ? 'Montant (€)' : 'Pourcentage (%)'} <input bind:value={p.valeur} inputmode="decimal" oninput={toucher} /></label>
                {/if}
              </div>
              <div class="actions" style="margin:6px 0 0">
                <button class="btn small" type="button" onclick={() => (ouverte = undefined)}>Refermer</button>
                <button class="btn small danger" type="button" onclick={() => retirer(i)}>Retirer cette part</button>
              </div>
            </fieldset>
          {/snippet}
        </VentilationOrdre>
        {#if !parts.length && !base.charges}<p class="small muted aucune-ventilation" style="margin:4px 0">Aucune ventilation : rien n’a été choisi.</p>{/if}
        <div class="actions" style="margin:0"><button class="btn small" type="button" onclick={ajouter}>Ajouter une part</button></div>
      {:else if ventilation.length || base.charges}
        <VentilationOrdre montant={Math.abs(flux.amount)} allocation={ventilation} compte={compteDe(flux.counterpartAccountId)} {noms} charges={base.charges} reste={estOrdre} />
      {:else}
        <p class="small muted aucune-ventilation" style="margin:4px 0">Aucune ventilation : rien n’a été choisi. Le flux s’enregistre aussi sans ; les tirelires viennent ensuite.</p>
        <div class="actions" style="margin:0"><button class="btn small" type="button" onclick={() => ouvrirEdition(true)}>Ajouter une part</button></div>
      {/if}
      {@render effetVentilation()}
      {#if enCorrection}
        <fieldset class="correction">
          <legend>Modifier avant d’enregistrer</legend>
          <div class="grid">
            <label class="f">Nom <input bind:value={nom} /></label>
            <label class="f">Montant (€) <input bind:value={montant} inputmode="decimal" /></label>
            <label class="f check"><input type="checkbox" bind:checked={variable} /> Montant variable</label>
            <label class="f">Tolérance du montant (%) <input bind:value={tolerance} inputmode="decimal" /></label>
            <label class="f">Fenêtre de dates (± jours) <input type="number" min="0" bind:value={fenetre} /></label>
            <label class="f">Motif de libellé (expression régulière) <input bind:value={motif} /></label>
          </div>
          <p class="small muted" style="margin:4px 0">Le compte, le genre et le sens sont ceux de {ids.length > 1 ? 'ces opérations' : 'cette opération'}.</p>
        </fieldset>
      {/if}
      {@render listeOccurrences()}
      {@render aussiReconnues()}
      {#if !lecture.ok && lecture.message}<div class="err" role="alert">{lecture.message}</div>{:else if refusMois}<div class="err" role="alert">{refusMois}</div>{:else if erreur}<div class="err" role="alert">{erreur}</div>{/if}
      <div class="actions" style="margin:6px 0 0">
        <button class="btn primary" type="submit" disabled={!rythmeConnu || !lecture.ok || !!refusMois}>{libelleEnregistrer}</button>
        {#if !enCorrection}<button class="btn small" type="button" onclick={() => ouvrirEdition()}>Modifier avant d’enregistrer</button>{/if}
        {#if onfermer}<button class="btn" type="button" onclick={onfermer}>Fermer</button>{/if}
      </div>
      {#if !rythmeConnu}<p class="small muted pourquoi-inactif" style="margin:0">Choisissez le rythme pour enregistrer : aucune série ne le constate.</p>{/if}
    </form>
  {/if}
{/if}

<style>
  .panneau-flux h4 { margin: 8px 0 2px; font-size: 14px; }
  .aussi-reconnues .label { min-width: 0; overflow-wrap: anywhere; }
  .motif-ordre { max-width: 100%; }
  .panneau-flux .motif { font-family: monospace; overflow-wrap: anywhere; }
  .occurrence { align-items: flex-start; }
  .correction, .part-saisie { border: 1px solid var(--line, #ddd); border-radius: 8px; padding: 6px 8px; margin: 6px 0; min-width: 0; }
  .part-saisie select, .part-saisie input, .correction input { max-width: 100%; }
  .part-saisie .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
</style>
