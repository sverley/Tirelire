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
  import {
    flowFromOperations,
    historyOccurrences,
    liveSubOperations,
    recordFlowFromOperations,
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
  } from '@tirelire/core';
  import { app } from './state.svelte';
  import { revealed } from './actions';
  import { UNITS, centsToInput, inputToCents, money, shortDate, validityLabel } from './format';
  import ConsigneOrdre from './ConsigneOrdre.svelte';
  import PanneauVentilation from './PanneauVentilation.svelte';
  import VentilationOrdre from './VentilationOrdre.svelte';
  import { allocationDeSaisie, avecVentilation, enSaisie, validerCorrection, type Noms, type PartEnSaisie } from './ventilationOrdre';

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
  const APERCU = 'apercu-flux';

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
  let fenetre = $state(depart ? String(depart.dateWindowDays) : '');
  let motif = $state(depart?.labelPattern ?? '');
  let parts = $state<PartEnSaisie[]>(enSaisie(depart?.action?.allocation));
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

  type Lecture = { ok: true; flow: ProposedFlow } | { ok: false; message: string };

  /** Le flux tel que le panneau le montre : la proposition, avec les corrections saisies (point 6), ou le refus qui nomme ce qui ne va pas (D85). */
  function lire(): Lecture {
    const b = base;
    if (!b) return { ok: false, message: '' };
    if (ordre435 && !b.gap) {
      // Le bloc de #435 : son montant et ses parts, corrigés par son propre panneau.
      if (!corrige435) return { ok: true, flow: b.flow };
      const suivi = flowFromOperations(app.ledger, ids, app.asOf, APERCU, corrige435.montant) ?? b;
      return { ok: true, flow: avecVentilation(suivi.flow as PlannedFlow, corrige435.montant, corrige435.allocation) };
    }
    const m = inputToCents(montant);
    if (m === undefined || m <= 0) return { ok: false, message: 'Indiquez le montant du flux, en euros, plus grand que zéro.' };
    const n = nom.trim();
    if (!n) return { ok: false, message: 'Indiquez le nom du flux.' };
    // Tant qu'aucune part n'est touchée, la ventilation suit le montant, comme le cœur la propose pour lui (#434, point 3).
    const suivi = !partsTouchees && m !== Math.abs(b.flow.amount) ? (flowFromOperations(app.ledger, ids, app.asOf, APERCU, m) ?? b) : b;
    let amountTolerance = tolerance.trim() === pctDepart ? b.flow.amountTolerance : undefined;
    if (tolerance.trim() !== pctDepart && tolerance.trim()) {
      const pct = pourcentage(tolerance);
      if (pct === undefined) return { ok: false, message: 'Indiquez la tolérance du montant en pourcentage, plus grande que zéro.' };
      amountTolerance = { pct };
    }
    if (variable && !amountTolerance) return { ok: false, message: 'Un montant variable demande sa tolérance, en pourcentage.' };
    const mo = motif.trim();
    if (!mo) return { ok: false, message: 'Indiquez le motif de libellé : c’est lui qui reconnaît les opérations du flux.' };
    try {
      new RegExp(mo, 'i');
    } catch {
      return { ok: false, message: 'Motif de libellé invalide (expression régulière).' };
    }
    const f = String(fenetre ?? '').trim();
    if (!/^\d+$/.test(f)) return { ok: false, message: 'Indiquez la fenêtre en jours, un nombre entier.' };
    const anchorDate = b.flow.periodicity.anchorDate;
    let periodicity: ProposedFlow['periodicity'];
    if (String(intervalle ?? '').trim() === '' && unite === '') periodicity = { anchorDate };
    else {
      const k = Number(intervalle);
      if (!Number.isInteger(k) || k < 1 || !unite) return { ok: false, message: 'Indiquez le rythme : tous les combien de jours, de semaines, de mois ou d’années.' };
      periodicity = { interval: k, unit: unite, anchorDate };
    }
    let flow: ProposedFlow = { ...suivi.flow, name: n, amount: sens * m, labelPattern: mo, dateWindowDays: Number(f), periodicity };
    if (amountTolerance) flow.amountTolerance = amountTolerance;
    else delete flow.amountTolerance;
    if (variable) flow.variable = true;
    else delete flow.variable;
    if (partsTouchees) {
      const v = validerCorrection(centsToInput(m), parts, noms);
      if (!v.ok) return v;
      flow = avecVentilation(flow as PlannedFlow, m, v.allocation);
    }
    return { ok: true, flow };
  }

  /**
   * « La série continue » : le refus de la fin présumée d'une série arrêtée, qui garde le flux sans date
   * de fin (#532, point 3). Rien ne s'écrit avant le bouton primaire.
   */
  let serieContinue = $state(false);
  /** Le flux d'une série arrêtée se clôt à sa date de fin, quelles que soient les corrections, sauf si la série continue (#532, point 3). */
  function clos(l: Lecture): Lecture {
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
  const occurrences = $derived(flux ? historyOccurrences(app.ledger, flux, ids).reverse() : []);
  // svelte-ignore state_referenced_locally
  let coches = $state<Set<Id>>(new Set(ids));
  let vues = $state(TRANCHE);
  // Une occurrence qui n'est plus proposée sort de la liste, et de ce qui est coché : revenue, elle est nouvelle, donc non cochée.
  $effect(() => {
    const proposees = new Set(occurrences.map((o) => o.operation.id));
    if ([...coches].some((id) => !proposees.has(id))) coches = new Set([...coches].filter((id) => proposees.has(id)));
  });
  const cochees = $derived(occurrences.filter((o) => coches.has(o.operation.id)));
  const toutCoche = $derived(occurrences.length > 0 && cochees.length === occurrences.length);

  function basculer(id: Id) {
    const s = new Set(coches);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    coches = s;
  }
  function toutBasculer() {
    coches = toutCoche ? new Set() : new Set(occurrences.map((o) => o.operation.id));
  }

  // Ce que l'enregistrement ferait (point 9) : de quoi dire le jour où le flux commencera, sans rien écrire.
  const apercu = $derived(flux && rythmeConnu ? recordFlowFromOperations(app.ledger, flux, [...coches]) : undefined);
  const debut = $derived.by(() => {
    if (apercu) return apercu.flow.periodicity.anchorDate;
    const plusAncienne = cochees[cochees.length - 1];
    return plusAncienne ? (plusAncienne.expectedDate ?? plusAncienne.operation.date) : flux?.periodicity.anchorDate;
  });
  const decocheesAvant = $derived(debut ? occurrences.filter((o) => !coches.has(o.operation.id) && (o.expectedDate ?? o.operation.date) < debut).length : 0);

  // Ce que l'enregistrement fait de la ventilation des opérations cochées (point 7).
  const avecLaSienne = $derived.by(() => {
    const ventilees = new Set(liveSubOperations(app.ledger.subOperations).map((s) => s.operationId));
    return cochees.filter((o) => ventilees.has(o.operation.id)).length;
  });
  const ventilation = $derived(flux?.action?.allocation ?? []);

  const genre = $derived(
    !flux ? '' : flux.kind === 'transfer' ? `Ordre permanent de « ${compteDe(flux.accountId)} » vers « ${compteDe(flux.counterpartAccountId)} »` : `${flux.kind === 'income' ? 'Revenu' : 'Charge fixe'} sur « ${compteDe(flux.accountId)} »`,
  );

  function rythmeEnMots(p: { interval: number; unit: PeriodUnit }): string {
    if (p.interval === 1) return { day: 'tous les jours', week: 'toutes les semaines', month: 'tous les mois', year: 'tous les ans' }[p.unit];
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
    if (!rhythmKnown(l.flow)) return void (erreur = 'Choisissez le rythme du flux avant de l’enregistrer.');
    erreur = '';
    const r = recordFlowFromOperations(app.ledger, { ...l.flow, id: app.newId() }, [...coches]);
    if (!r) return void (erreur = 'Ce flux ne peut pas s’enregistrer avec ces occurrences.');
    onenregistrer(r);
  }

  const libelleEnregistrer = $derived(estOrdre ? 'Enregistrer mon ordre permanent' : 'Enregistrer ce flux prévu');
  const ventileesSaisie = $derived(allocationDeSaisie(parts));
</script>

{#snippet listeOccurrences()}
  <div class="occurrences">
    <h4>Occurrences passées</h4>
    {#if occurrences.length}
      <p class="small" style="margin:4px 0">
        {cochees.length} cochée(s) sur {occurrences.length} : chacune cochée reprendra une occurrence du flux, à son enregistrement ; aucune autre n’est reprise.
        {#if debut}Le flux commencera le {shortDate(debut)}{decocheesAvant ? ` : ${decocheesAvant > 1 ? `les ${decocheesAvant} occurrences décochées plus anciennes ne seront pas reprises` : 'l’occurrence décochée plus ancienne ne sera pas reprise'}` : ''}.{/if}
      </p>
      <div class="actions" style="margin:0">
        <button class="btn small tout-cocher" type="button" onclick={toutBasculer}>{toutCoche ? `Tout décocher (${occurrences.length})` : `Tout cocher (${occurrences.length})`}</button>
      </div>
      {#each occurrences.slice(0, vues) as o (o.operation.id)}
        <div class="row occurrence">
          <label class="cocher" aria-label="Reprendre « {o.operation.label} » du {shortDate(o.operation.date)}">
            <input type="checkbox" checked={coches.has(o.operation.id)} onchange={() => basculer(o.operation.id)} />
          </label>
          <div class="label">{o.operation.label}
            <span class="sub">
              {shortDate(o.operation.date)} · {{ untreated: 'non traitée', reconciled: 'rapprochée', locked: 'verrouillée' }[o.operation.state]}
              {#if o.expectedDate} · reprendrait l’occurrence du {shortDate(o.expectedDate)} · écart de {o.days} jour(s){/if}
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
      <p class="small muted" style="margin:4px 0">Aucune opération n’est reconnue comme occurrence de ce flux : il s’enregistrera sans reprise.</p>
    {/if}
  </div>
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
      <VentilationOrdre montant={Math.abs(ordre.amount)} allocation={ordre.action?.allocation} compte={ordre435.compte} {noms} />
      <ConsigneOrdre {ordre} constate />
      <p class="small" style="margin:4px 0">
        L’enregistrer fait de cette opération la première occurrence de l’ordre, qu’elle reprend :
        {liveSubOperations(app.ledger.subOperations).some((s) => s.operationId === op.id) ? 'elle garde sa propre ventilation, et ne prend pas les parts de l’ordre.' : 'elle prend ses parts.'}
      </p>
      {#if ordre435.anciens.length && coches.size === 1 && coches.has(op.id)}
        {@const anciens = ordre435.anciens}
        <p class="small" style="margin:4px 0">
          L’ordre commencera avec ce virement du {shortDate(op.date)} : {anciens.length > 1 ? `les ${anciens.length} virements plus anciens` : 'le virement plus ancien'} vers « {ordre435.compte} » ({anciens.map((o) => shortDate(o.date)).join(', ')}) ne {anciens.length > 1 ? 'seront' : 'sera'} pas repris.
        </p>
      {/if}
      {@render listeOccurrences()}
      {#if erreur}<div class="err" role="alert">{erreur}</div>{/if}
      {#if !panneau435}
        <div class="actions" style="margin:6px 0 0">
          <button class="btn primary" type="button" onclick={() => enregistrer()}>Enregistrer mon ordre permanent</button>
          <button class="btn small" type="button" onclick={() => (panneau435 = true)}>Modifier avant d’enregistrer</button>
        </div>
      {:else}
        <PanneauVentilation
          titre={`Enregistrer mon ordre permanent — ${ordre435.compte}`}
          montant={Math.abs(ordre.amount)}
          allocation={ordre.action?.allocation}
          compte={ordre435.compte}
          {noms}
          suivre={(m) => flowFromOperations(app.ledger, ids, app.asOf, APERCU, m)?.flow.action?.allocation ?? []}
          onenregistrer={(m, al) => {
            corrige435 = { montant: m, allocation: al };
            enregistrer();
          }}
          onannuler={() => (panneau435 = false)}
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
        <VentilationOrdre montant={Math.abs(flux.amount)} allocation={ventileesSaisie} compte={compteDe(flux.counterpartAccountId)} {noms} reste={estOrdre} modifier={(i) => (ouverte = i)} {ouverte}>
          {#snippet edition(i)}
            {@const p = parts[i]!}
            <fieldset class="part-saisie" data-part={i}>
              <legend>Part {i + 1}</legend>
              <div class="grid">
                <label class="f">Tirelire
                  <select bind:value={p.tirelireId} onchange={toucher}>
                    <option value="">—</option>
                    {#each noms.tirelires as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
                  </select>
                </label>
                <label class="f">Catégorie
                  <select bind:value={p.categoryId} onchange={toucher}>
                    <option value="">—</option>
                    {#each noms.categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
                  </select>
                </label>
                <label class="f">Forme
                  <select bind:value={p.forme} onchange={toucher}>
                    <option value="fixed">Part fixe (€)</option>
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
        {#if !parts.length}<p class="small muted aucune-ventilation" style="margin:4px 0">Aucune ventilation : rien n’a été choisi.</p>{/if}
        <div class="actions" style="margin:0"><button class="btn small" type="button" onclick={ajouter}>Ajouter une part</button></div>
      {:else if ventilation.length}
        <VentilationOrdre montant={Math.abs(flux.amount)} allocation={ventilation} compte={compteDe(flux.counterpartAccountId)} {noms} reste={estOrdre} />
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
            <label class="f">Fenêtre (jours) <input type="number" min="0" bind:value={fenetre} /></label>
            <label class="f">Motif de libellé (expression régulière) <input bind:value={motif} /></label>
          </div>
          <p class="small muted" style="margin:4px 0">Le compte, le genre et le sens sont ceux de {ids.length > 1 ? 'ces opérations' : 'cette opération'}.</p>
        </fieldset>
      {/if}
      {@render listeOccurrences()}
      {#if !lecture.ok && lecture.message}<div class="err" role="alert">{lecture.message}</div>{:else if erreur}<div class="err" role="alert">{erreur}</div>{/if}
      <div class="actions" style="margin:6px 0 0">
        <button class="btn primary" type="submit" disabled={!rythmeConnu || !lecture.ok}>{libelleEnregistrer}</button>
        {#if !enCorrection}<button class="btn small" type="button" onclick={() => ouvrirEdition()}>Modifier avant d’enregistrer</button>{/if}
        {#if onfermer}<button class="btn" type="button" onclick={onfermer}>Fermer</button>{/if}
      </div>
      {#if !rythmeConnu}<p class="small muted pourquoi-inactif" style="margin:0">Choisissez le rythme pour enregistrer : aucune série ne le constate.</p>{/if}
    </form>
  {/if}
{/if}

<style>
  .panneau-flux h4 { margin: 8px 0 2px; font-size: 14px; }
  .panneau-flux .motif { font-family: monospace; overflow-wrap: anywhere; }
  .occurrence { align-items: flex-start; }
  .correction, .part-saisie { border: 1px solid var(--line, #ddd); border-radius: 8px; padding: 6px 8px; margin: 6px 0; min-width: 0; }
  .part-saisie select, .part-saisie input, .correction input { max-width: 100%; }
  .part-saisie .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
</style>
