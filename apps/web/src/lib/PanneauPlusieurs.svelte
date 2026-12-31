<!--
  Le panneau de plusieurs opérations sélectionnées (#1024, point 5) : ce qui vaut pour toutes, d'après la lecture du cœur
  (#1023), un choix écarté disant sa raison quand elle aide. Rien ne s'y écrit au clic : chaque geste montre ce qu'il
  changera, opération par opération, puis attend son bouton (D26, D97, I10).
-->
<script lang="ts">
  import { alive, applyToOperations, categoryRows, flowTargetsRefusalMessage, readGatheringAutomation, type AutomationSelection, type OperationChoices, type OperationReclassee, type OperationsActionRequest, type AllocationLine, type SamePairProposalAlert, type SamePairOperation, type SimilarGroup } from '@tirelire/core';
  import ApercuReprises from './ApercuReprises.svelte';
  import ApercuVirements from './ApercuVirements.svelte';
  import { inputToCents, money, shortDate } from './format';
  import { GestesGroupes } from './gestesGroupes.svelte';
  import { automatismeDit, changementDit, neFaitQueNommer, stateLabel, vosClassements } from './operationsEnMots';
  import OptionsCategories from './OptionsCategories.svelte';
  import { app } from './state.svelte';

  let {
    ids,
    choix,
    groupe,
    choisie = $bindable(),
    libelle,
    paire,
    classementText,
    fluxOuvert,
    onapplique,
    onchercher,
    ongestegroupe,
    onflux,
    onmeme,
    ondifferentes,
    onplusdifferentes,
    onsupprimer,
  }: {
    ids: string[];
    choix: OperationChoices;
    /** Le groupe d'opérations semblables dont toutes sont des non traitées (#1025). */
    groupe: SimilarGroup | undefined;
    /** La catégorie que l'utilisateur a choisie, vide comprise ; `undefined` tant qu'il n'a rien choisi. */
    choisie: string | undefined;
    /** Le texte du champ « Libellé » ouvert par « Renommer » (#1038) ; rempli, il fait partie du geste (#1054, point 4). */
    libelle: string | undefined;
    /** La proposition des deux opérations, quand elles sont peut-être la même. */
    paire: SamePairProposalAlert | undefined;
    classementText: (o: SamePairOperation) => string;
    fluxOuvert: boolean;
    /** `suite` : ce qui se dit de l'automatisme enregistré ; vide sans lui. */
    onapplique: (changees: number, suite: string) => void;
    /** « Chercher ces opérations » : porter dans la recherche la sélection de l'automatisme qui les réunit (#1018). */
    onchercher: (selection: AutomationSelection) => void;
    /** Rapprocher, ou confirmer les virements : ce que ces gestes montrent. */
    ongestegroupe: (g: GestesGroupes) => void;
    onflux: (ids: string[]) => void;
    onmeme: (p: SamePairProposalAlert, gardee?: string) => void;
    ondifferentes: (firstId: string, secondId: string) => void;
    onplusdifferentes: (firstId: string, secondId: string) => void;
    onsupprimer: () => void;
  } = $props();

  const n = $derived(ids.length);
  // Né avec le panneau, comme ses champs : à chaque ouverture, ni flux ni compte n'est choisi d'avance (point 5).
  const g = new GestesGroupes({
    ouvert: () => true,
    ids: () => ids,
    flux: () => (choix.occurrence.offered ? choix.occurrence.flows.map((f) => ({ id: f.flowId })) : []),
    designees: () => true,
  });
  const tirelires = $derived(alive(app.ledger.tirelires));
  const lignesDeCategories = $derived(categoryRows(app.ledger));

  const proposee = $derived(groupe?.proposedCategory);
  /** Le champ s'ouvre sur la catégorie que le groupe propose (#1025 ; D99, D102), et sur aucune sans elle. */
  const categorie = $derived(choisie ?? proposee?.categoryId ?? '');
  let tirelire = $state('');
  let ponctuelle = $state<'' | 'yes' | 'no'>('');
  let etatVoulu = $state<'lock' | 'reconcile' | 'none' | 'unlock'>('lock');
  const etat = $derived(etatVoulu === 'unlock' && !choix.unlock.offered ? 'lock' : etatVoulu);
  /** Une ventilation, à la place de la catégorie et de la tirelire ; sans aucune part, il n'y en a pas. */
  type Part = { categoryId: string; tirelireId: string; kind: 'variable' | 'fixed' | 'percent'; value: string };
  let parts = $state<Part[]>([]);
  const ventile = $derived(choix.allocation.offered && parts.length > 0);

  function ventiler() {
    parts = [{ categoryId: categorie, tirelireId: tirelire, kind: 'variable', value: '' }];
    choisie = undefined;
    tirelire = '';
  }
  const ajouterUnePart = () => parts.push({ categoryId: '', tirelireId: '', kind: parts.some((p) => p.kind === 'variable') ? 'fixed' : 'variable', value: '' });

  /** Le nombre tapé pour une part ; `undefined` tant qu'il manque ou ne se lit pas. */
  function nombre(p: Part): number | undefined {
    if (p.kind === 'fixed') return inputToCents(p.value);
    const pct = Number(p.value.replace(',', '.'));
    return p.value.trim() && Number.isFinite(pct) ? pct : undefined;
  }
  const incomplete = $derived(ventile && parts.some((p) => p.kind !== 'variable' && nombre(p) === undefined));

  /*
   * L'automatisme qui réunit les opérations sélectionnées (#1018 ; D26) : le cœur seul le devine, et `undefined` quand
   * aucun ne les réunit, sans rien en dire. La case n'est cochée que pour les opérations sous les yeux.
   */
  const reunion = $derived.by(() => {
    const lue = readGatheringAutomation(app.ledger, ids);
    return lue.ok && lue.automation ? lue : undefined;
  });
  let garder = $state(false);
  let retenuesMontrees = $state(false);
  const cleDesIds = $derived(ids.join(' '));
  $effect.pre(() => {
    void cleDesIds;
    garder = false;
    retenuesMontrees = false;
  });

  const demande = $derived.by((): OperationsActionRequest => {
    const classe = (c: { categoryId: string; tirelireId: string }) => ({
      ...(c.categoryId ? { categoryId: c.categoryId } : {}),
      ...(c.tirelireId && choix.tirelire.offered ? { tirelireId: c.tirelireId } : {}),
    });
    const allocation = (): AllocationLine[] =>
      parts.map((p) => ({ ...classe(p), share: p.kind === 'variable' ? { kind: 'variable' } : p.kind === 'fixed' ? { kind: 'fixed', amount: nombre(p) ?? 0 } : { kind: 'percent', pct: nombre(p) ?? 0 } }));
    return {
      operationIds: ids,
      action: {
        ...(ventile ? { allocation: allocation() } : choix.category.offered ? classe({ categoryId: categorie, tirelireId: tirelire }) : {}),
        ...(ponctuelle ? { oneOff: ponctuelle === 'yes' } : {}),
        ...(libelle?.trim() ? { userLabel: libelle } : {}),
        state: etat,
      },
      withAutomation: garder && !!reunion,
    };
  });
  const nommeSeulement = $derived(neFaitQueNommer(demande.action));
  /** Ce que le geste changerait, ou pourquoi le cœur le refuse ; rien n'est écrit. */
  const vu = $derived(g.seul ? undefined : incomplete ? { ok: false as const, message: 'Donnez le montant ou le pourcentage de chaque part.' } : applyToOperations(app.ledger, demande));
  const repartitions = $derived(new Map(vu?.ok ? vu.preview.flatMap((p) => (p.repartition ? [[p.operationId, [p.repartition.text, p.repartition.note].filter(Boolean).join('. ')] as const] : [])) : []));

  const PREMIERES = 8;
  let toutMontrer = $state(false);
  let refus = $state('');
  // Une autre demande, ou d'autres opérations : le refus d'avant ne parle plus d'elle.
  // La case, non `withAutomation` : si la réunion disparaît sous le geste, le refus reste à lire.
  const cle = $derived(JSON.stringify([demande.operationIds, demande.action, garder]));
  $effect(() => {
    void cle;
    refus = '';
  });

  /** Écrit exactement l'aperçu montré, ou rien, en le disant (#1023, point 3). */
  function appliquer() {
    if (g.seul) return ongestegroupe(g);
    const montre = vu;
    if (!montre?.ok) return;
    // Des opérations semblables se lisent d'un regard, et l'aperçu les montre : leur nombre ne demande rien de plus (#1025, point 4).
    if (n > 20 && !groupe && !confirm(`Appliquer à ${n} opérations ?`)) return;
    // Refusé, le geste garde sa catégorie : la relecture peut en proposer une autre, et le refus parle de celle-ci.
    const voulue = categorie;
    const nomme = nommeSeulement;
    const r = app.appliquerAuxOperations(demande, montre);
    if (!r) return;
    if (r.ok) onapplique(r.classified.length, r.automation ? automatismeDit(r.automation.says, r.others.length, nomme) : '');
    else {
      if (!ventile) choisie = voulue;
      refus = r.message;
    }
  }

  const nomDuFlux = $derived(app.ledger.plannedFlows.find((f) => f.id === g.fluxChoisi)?.name);
  const montantDuFlux = (id: string) => app.ledger.plannedFlows.find((f) => f.id === id)?.amount ?? 0;
  const sansFlux = $derived(flowTargetsRefusalMessage(g.nouveauFlux.refusal));
  /** Une raison qui tient à une partie seulement des opérations se dit ; à toutes, le choix est simplement absent. */
  const raisonDuRapprochement = $derived.by(() => {
    const o = choix.occurrence;
    if (o.offered) return '';
    return o.refusal === 'mixed' || o.refusal === 'noFree' || (o.refusal === 'notConcerned' && o.count < n) ? o.message : '';
  });
</script>

{#snippet changement(c: OperationReclassee)}
  <div class="row" data-change={c.operationId}>
    <div class="label">{c.label}
      <span class="sub">{shortDate(c.date)}</span>
      <span class="sub avant-apres">{changementDit(app.ledger, c)}</span>
      {#if repartitions.has(c.operationId)}<span class="sub">{repartitions.get(c.operationId)}</span>{/if}
    </div>
    <div class="num {c.amount > 0 ? 'pos' : ''}" style="white-space:nowrap">{money(c.amount)}</div>
  </div>
{/snippet}

{#snippet choixDeTirelire(valeur: string, vide: string, onchoix: (v: string) => void)}
  <label class="f">Tirelire
    <select value={valeur} onchange={(e) => onchoix(e.currentTarget.value)}>
      <option value="">{vide}</option>
      {#each tirelires as x (x.id)}<option value={x.id}>{x.name}</option>{/each}
    </select>
  </label>
{/snippet}

<form class="edit plusieurs" onsubmit={(e) => { e.preventDefault(); appliquer(); }}>
  {#if !g.seul}
    <h3 style="margin:0">Classer</h3>
    {#if !choix.category.offered}
      <p class="small muted ventilation-protegee" style="margin:0">{choix.category.message}</p>
    {:else if !ventile}
      <div class="grid" style="align-items:start">
        <div>
          <label class="f">Catégorie
            <select bind:value={() => categorie, (v) => (choisie = v)}>
              <option value="">— (ne pas toucher)</option>
              <OptionsCategories lignes={lignesDeCategories} />
            </select>
          </label>
          {#if proposee}
            <!-- D'où vient la catégorie sur laquelle le champ s'est ouvert (#992) ; rien ne s'écrit avant le bouton. -->
            <p class="small muted" data-categorie-proposee style="margin:4px 0 0;overflow-wrap:anywhere">Proposée : « {proposee.name} », d’après {proposee.from === 'classified' ? vosClassements(proposee.count) : 'la catégorie de la banque'}.</p>
          {/if}
        </div>
        {#if choix.tirelire.offered}{@render choixDeTirelire(tirelire, '— (ne pas toucher)', (v) => (tirelire = v))}{/if}
      </div>
      {#if choix.allocation.offered}<div class="actions" style="margin:0"><button class="btn small" type="button" onclick={ventiler}>Ventiler en parts</button></div>{/if}
    {:else}
      {#each parts as p, i (i)}
        <div class="grid part">
          <label class="f">Catégorie
            <select bind:value={p.categoryId}>
              <option value="">—</option>
              <OptionsCategories lignes={lignesDeCategories} />
            </select>
          </label>
          {#if choix.tirelire.offered}{@render choixDeTirelire(p.tirelireId, '— (sans tirelire)', (v) => (p.tirelireId = v))}{/if}
          <label class="f">Part
            <select bind:value={p.kind}>
              <option value="variable">Le reste</option>
              <option value="fixed">Montant fixe</option>
              <option value="percent">Pourcentage</option>
            </select>
          </label>
          {#if p.kind !== 'variable'}
            <label class="f">{p.kind === 'percent' ? '%' : 'Montant'} <input bind:value={p.value} inputmode="decimal" placeholder={p.kind === 'percent' ? '50' : '-10,00'} /></label>
          {/if}
          <button class="btn small danger" type="button" style="align-self:end" onclick={() => parts.splice(i, 1)}>Retirer</button>
        </div>
      {/each}
      <div class="actions" style="margin:0">
        <button class="btn small" type="button" onclick={ajouterUnePart}>Ajouter une ligne</button>
        <button class="btn small" type="button" onclick={() => (parts = [])}>Ne pas ventiler</button>
      </div>
    {/if}
    <div class="grid">
      <label class="f">Ponctuelle
        <select bind:value={ponctuelle}>
          <option value="">— (ne pas toucher)</option>
          <option value="yes">Oui</option>
          <option value="no">Non</option>
        </select>
      </label>
      <label class="f">État
        <select value={etat} onchange={(e) => (etatVoulu = e.currentTarget.value as typeof etatVoulu)}>
          <option value="lock">Verrouiller</option>
          <option value="reconcile">Classer automatiquement</option>
          <option value="none">Ne rien faire</option>
          {#if choix.unlock.offered}<option value="unlock">Déverrouiller</option>{/if}
        </select>
      </label>
    </div>
    {#if !choix.unlock.offered && choix.unlock.count < n}<p class="small muted non-verrouillees" style="margin:0">{choix.unlock.message}</p>{/if}

    {#if reunion}
      <!-- Le filtre que proposent les opérations sélectionnées (#1018), dans les mots du panneau d'un groupe (#990). -->
      <div class="reunion">
        <label class="f check"><input type="checkbox" bind:checked={garder} /> {nommeSeulement ? 'Nommer' : 'Classer'} de même les prochaines opérations semblables</label>
        <p class="small muted phrase-automatisme" style="margin:0;overflow-wrap:anywhere">{reunion.automation.says}</p>
        {#if vu?.ok && vu.automation}<p class="small effet-automatisme" style="margin:0;overflow-wrap:anywhere">{vu.automation.effect}</p>{/if}
        <div class="actions" style="margin:6px 0 0">
          {#if reunion.count}
            <button class="btn small aussi-retenues" type="button" aria-expanded={retenuesMontrees} onclick={() => (retenuesMontrees = !retenuesMontrees)}>Il retient aussi {reunion.count === 1 ? '1 autre opération' : `${reunion.count} autres opérations`}</button>
          {/if}
          <button class="btn small chercher-operations" type="button" onclick={() => onchercher(reunion.automation.selection)}>Chercher ces opérations</button>
        </div>
        {#if retenuesMontrees && reunion.count}
          <div class="retenues">
            {#each reunion.others as o (o.operationId)}
              <div class="row" data-retenue={o.operationId}>
                <div class="label">{o.label}<span class="sub">{shortDate(o.date)} · {stateLabel(o.state)}</span></div>
                <div class="num {o.amount > 0 ? 'pos' : ''}" style="white-space:nowrap">{money(o.amount)}</div>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <h3 style="margin:0">Ce qui changera</h3>
    {#if vu?.ok}
      <div class="card apercu-classement" style="margin:0">
        {#each toutMontrer ? vu.classified : vu.classified.slice(0, PREMIERES) as c (c.operationId)}{@render changement(c)}{/each}
        {#if vu.classified.length > PREMIERES && !toutMontrer}
          <button class="btn small" type="button" onclick={() => (toutMontrer = true)}>Montrer les {vu.classified.length - PREMIERES} autres</button>
        {/if}
        {#if vu.others.length && vu.automation}
          <div class="autres-classees">
            <h3>{nommeSeulement ? 'L’automatisme nomme aussi' : 'L’automatisme classe aussi'}, sans les verrouiller</h3>
            {#each vu.others as c (c.operationId)}{@render changement(c)}{/each}
          </div>
        {:else if vu.others.length}
          <!-- L'autre ligne d'un virement apparié suit la sienne (#857, point 8) : elle se voit avant, elle aussi. -->
          <p class="small muted" style="margin:6px 0 0">Change aussi, sans être sélectionnée :</p>
          {#each vu.others as c (c.operationId)}{@render changement(c)}{/each}
        {/if}
      </div>
      {#if n > vu.classified.length}
        {@const k = n - vu.classified.length}
        <p class="small muted inchangees" style="margin:0">{k} opération{k > 1 ? 's sélectionnées ne changent' : ' sélectionnée ne change'} pas.</p>
      {/if}
    {:else if vu}
      <p class="small apercu-refuse" style="margin:0">{vu.message}</p>
    {/if}
    {#if refus}<div class="err" role="alert">{refus}</div>{/if}
    <div class="actions" style="margin:0"><button class="btn primary" type="submit" disabled={!vu?.ok}>Appliquer à {n} opérations</button></div>
  {/if}

  {#if g.compteChoisi}
    <!-- Un compte choisi : un seul geste à la fois (#637, point 2). -->
  {:else if choix.occurrence.offered}
    <label class="f">Rapprocher d’une opération prévue
      <select bind:value={g.flux}>
        <option value="">— (ne pas rapprocher)</option>
        {#each choix.occurrence.flows as f (f.flowId)}<option value={f.flowId}>{f.name} · {money(montantDuFlux(f.flowId))}</option>{/each}
      </select>
    </label>
  {:else if raisonDuRapprochement}
    <p class="sub reprise-refus" style="margin:0">Rapprocher d’une opération prévue. {raisonDuRapprochement}</p>
  {/if}
  {#if g.comptes.length && !g.fluxChoisi}
    <label class="f compte-virements">Confirmer les virements avec un compte
      <select bind:value={g.compte}>
        <option value="">— (ne pas confirmer)</option>
        {#each g.comptes as c (c.accountId)}<option value={c.accountId}>{c.accountName} · {c.count} opération(s)</option>{/each}
      </select>
    </label>
  {/if}
  {#if g.seul}
    {#if g.fluxChoisi}
      <p class="sub" style="margin:0">Chaque opération est rapprochée de l’occurrence libre de « {nomDuFlux} » la plus proche de sa date, et se verrouille : l’opération prévue ne compte plus, celle du relevé compte à sa place. Seuls ces rapprochements s’appliquent : ni catégorie, ni tirelire, ni état.</p>
      <ApercuReprises {g} />
    {:else}
      <p class="sub" style="margin:0">Chaque opération cochée devient un virement avec « {g.virements?.accountName} » et se verrouille. Seules ces confirmations s’appliquent : ni catégorie, ni tirelire, ni état.</p>
      <ApercuVirements {g} />
    {/if}
    <div class="actions" style="margin:0"><button class="btn primary" type="submit" disabled={g.enAttente}>Appliquer maintenant{g.compteChoisi ? ` : confirmer ${g.aConfirmer} virement(s)` : ''}</button></div>
  {:else}
    {#if g.nouveauFlux.proposal}
      <div class="actions flux-selection" style="margin:0">
        <button class="btn small" type="button" aria-expanded={fluxOuvert} onclick={() => onflux(g.nouveauFlux.concerned)}>En faire un flux prévu</button>
        <span class="sub">{g.nouveauFlux.concerned.length} opération(s) concernée(s) sur {n} visée(s)</span>
      </div>
    {:else if sansFlux}
      <p class="sub flux-refus" style="margin:0">En faire un flux prévu : aucun flux, {sansFlux} ({g.nouveauFlux.concerned.length} opération(s) concernée(s) sur {n} visée(s))</p>
    {/if}
    {#if choix.samePair.offered}
      {#each choix.samePair.pairs as p (p.status)}
        {@const [a, b] = p.operations}
        <div class="actions paire-selectionnee" style="margin:0">
          {#if p.gestures.includes('same') && paire}
            {#if p.keepOne}
              {#each paire.operations as o (o.id)}
                <button class="btn small meme-operation" type="button" onclick={() => onmeme(paire, o.id)}>Même opération, garder « {classementText(o)} » ({shortDate(o.date)})</button>
              {/each}
            {:else}
              <button class="btn small meme-operation" type="button" onclick={() => onmeme(paire)}>Même opération</button>
            {/if}
          {/if}
          {#if p.gestures.includes('different')}<button class="btn small operations-differentes" type="button" onclick={() => ondifferentes(a.operationId, b.operationId)}>Deux opérations différentes</button>{/if}
          {#if p.gestures.includes('notDifferent')}<button class="btn small" type="button" onclick={() => onplusdifferentes(a.operationId, b.operationId)}>Ne plus les dire différentes</button>{/if}
        </div>
      {/each}
    {/if}
    <div class="actions" style="margin:0"><button class="btn danger" type="button" onclick={onsupprimer}>Supprimer les {n} opérations</button></div>
  {/if}
</form>
