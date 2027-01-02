<!--
  « Tirelires proposées » (#459) : dans « À ajuster », au Bilan (#473), sous « Séries repérées », les tirelires et les besoins que
  les dépenses observées demanderaient (`readTirelireProposals`), un par un. Le bloc est fermé à l'arrivée
  (I4) ; son bouton ouvre la liste (I5 : l'onglet Bilan, « À ajuster », puis ce bouton). Une proposition se garde telle
  qu'elle se lit, se modifie dans un panneau sous sa ligne (D59), ou s'écarte le temps de la session, sans
  rien enregistrer (`propositionsEcartees`). Le cœur calcule — les propositions, leur ordre, ce qui manque,
  ce que garder écrit (`keepTirelireProposal`) —, le bloc affiche (D89). Rien ne s'écrit avant « Garder »
  ou le bouton primaire du panneau (I10).
  En tête de la liste, « Ce que vos revenus permettent » (#460) : les propositions non écartées, face aux
  revenus (`readArbitration`, `ArbitrageRevenus`) ; fermé, le bloc n'en dit que ce qui ne tient pas.
-->
<script lang="ts">
  import { alive, budgetStart, budgetStartText, dueDateStart, dueDateStartText, keepTirelireProposal, readArbitration, readDetectedSeries, readTirelireProposals, type Id, type ProposalChoice, type ProposalOperation, type TirelireProposal } from '@tirelire/core';
  import { app } from './state.svelte';
  import { centsToInput, inputToCents, money, periodicityLabel, shortDate } from './format';
  import { propositionsEcartees, propositionsProposees } from './propositionsEcartees.svelte';
  import { seriesEcartees } from './seriesEcartees.svelte';
  import { revealedEntier } from './actions';
  import ArbitrageRevenus from './ArbitrageRevenus.svelte';

  /** `onouvrir` : un panneau s'ouvre ici ; l'écran ferme celui des autres blocs, un seul s'ouvrant à la fois (point 9). */
  let { onouvrir }: { onouvrir?: () => void } = $props();

  /** Une tranche de la liste, et de celle des opérations (points 7, 8 et 11). */
  const TRANCHE = 12;
  const NOUVELLE = '';

  const series = $derived(readDetectedSeries(app.ledger, app.asOf));
  const lecture = $derived(readTirelireProposals(app.ledger, app.asOf, series));
  const proposees = $derived(propositionsProposees(lecture.proposals));
  const nbEcartees = $derived(lecture.proposals.length - proposees.length);
  const seriesAGarder = $derived(lecture.seriesToKeep.filter((cle) => !seriesEcartees.cles.includes(cle)).length);
  const aClasser = $derived(lecture.toClassify);

  /** L'arbitrage des propositions comptées, face aux revenus (#460) ; absent sans proposition comptée. */
  const arbitrage = $derived(readArbitration(app.ledger, app.asOf, proposees, undefined, series));
  const seriesDeCredit = $derived(arbitrage?.creditSeries.filter((cle) => !seriesEcartees.cles.includes(cle)).length ?? 0);
  const nonCouvertes = $derived(new Map(arbitrage?.proposals.map((p) => [p.key, p])));
  const verdict = $derived.by(() => {
    if (!arbitrage) return '';
    const { kind, shortPeriods, worst } = arbitrage.verdict;
    const n = arbitrage.periods.length;
    const [ces, telles] = proposees.length > 1 ? ['ces propositions', 'gardées telles quelles'] : ['cette proposition', 'gardée telle quelle'];
    if (kind === 'noIncome')
      return `Aucun revenu n’est prévu sur les ${n} périodes lues. Votre budget et ${ces} se comparent ici aux revenus que vous avez déclarés : pour en déclarer un, gardez une série de crédit dans « Séries repérées », ou saisissez un revenu dans l’écran Flux prévus.`;
    if (kind === 'holds') return `Votre budget et ${ces}, ${telles}, tiennent dans vos revenus déclarés sur les ${n} périodes lues.`;
    return `Votre budget et ${ces}, ${telles}, ne tiennent pas dans vos revenus déclarés dans ${shortPeriods} période${pluriel(shortPeriods)} sur ${n} : jusqu’à ${money(worst)} non couverts sur une période.`;
  });

  let ouverte = $state(false);
  let vues = $state(TRANCHE);
  /** Combien d'opérations se voient, par proposition dépliée ; sous `A_CLASSER`, les dépenses à classer. */
  let operationsVues = $state<Record<string, number>>({});
  const A_CLASSER = 'a-classer';
  /** Le panneau « Modifier » : sa proposition, son titre figé à l'ouverture, et sa saisie. */
  let panneau = $state<{ cle: string; titre: string; montant: string; tirelireId: Id | typeof NOUVELLE; nom: string } | undefined>(undefined);
  /** Ce qui est enregistré depuis l'arrivée sur l'écran (point 12), et le refus du dernier geste. */
  let enregistrees = $state<string[]>([]);
  let refus = $state<{ cle: string; message: string } | undefined>(undefined);

  const tirelires = $derived(alive(app.ledger.tirelires).sort((a, b) => a.name.localeCompare(b.name, 'fr')));
  const compteDe = (id: Id) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';
  const pluriel = (n: number) => (n > 1 ? 's' : '');
  const enumerer = (noms: string[]) => (noms.length > 1 ? `${noms.slice(0, -1).map((n) => `« ${n} »`).join(', ')} et « ${noms[noms.length - 1]} »` : `« ${noms[0] ?? ''} »`);

  const combien = $derived(proposees.length === 0 ? 'Aucune proposition' : `${proposees.length} proposition${pluriel(proposees.length)}`);
  const ouElleIrait = (p: TirelireProposal) => (p.tirelire.existingId ? `dans la tirelire « ${p.tirelire.name} »` : `nouvelle tirelire « ${p.tirelire.name} »`);

  /** L'écran ferme le panneau quand un autre bloc ouvre le sien, sans rien écrire. */
  export function fermerPanneau(): void {
    panneau = undefined;
  }

  function basculerOperations(cle: string) {
    const { [cle]: vu, ...reste } = operationsVues;
    operationsVues = vu === undefined ? { ...operationsVues, [cle]: TRANCHE } : reste;
  }

  function modifier(p: TirelireProposal) {
    refus = undefined;
    if (panneau?.cle === p.key) {
      panneau = undefined;
      return;
    }
    panneau = {
      cle: p.key,
      titre: `Modifier puis garder ${p.kind === 'recurring' ? 'le budget' : 'l’échéance'} « ${p.kind === 'recurring' ? p.tirelire.name : p.flowName} »`,
      montant: centsToInput(p.amount),
      tirelireId: p.tirelire.existingId ?? NOUVELLE,
      nom: p.tirelire.existingId ? '' : p.tirelire.name,
    };
    onouvrir?.();
  }

  /** La tirelire du flux porte déjà le besoin de ce flux, et le panneau la garde : aucun besoin ne s'ajoute, donc aucun montant ne s'enregistre. */
  const besoinDejaLa = (p: TirelireProposal) => p.kind === 'dueDate' && !!p.existingNeed && panneau?.tirelireId === p.tirelire.existingId;

  /** Quand le flux deviendra l'échéance de la tirelire (#682, point 12) : celle de la proposition, ou celle que choisit le panneau ouvert. */
  const debutDe = (p: Extract<TirelireProposal, { kind: 'dueDate' }>): string =>
    dueDateStartText(p.flowName, dueDateStart(app.ledger, app.asOf, p, panneau?.cle === p.key ? choixDuPanneau(panneau) : undefined));
  /** Les flux prévus que le budget ferait payer par la tirelire (#684, point 11), de même ; rien s'il n'en touche aucun. */
  const fluxDe = (p: Extract<TirelireProposal, { kind: 'recurring' }>): string => {
    const start = panneau?.cle === p.key ? budgetStart(app.ledger, app.asOf, p, choixDuPanneau(panneau)) : p.start;
    return start ? budgetStartText(start) : '';
  };
  const choixDuPanneau = (x: NonNullable<typeof panneau>) => (x.tirelireId === NOUVELLE ? { name: x.nom } : { existingId: x.tirelireId });

  function garder(p: TirelireProposal, choix: ProposalChoice) {
    const r = keepTirelireProposal(app.ledger, app.asOf, p.key, choix, () => app.newId());
    if (!r.ok) {
      refus = { cle: p.key, message: r.message };
      return;
    }
    refus = undefined;
    if (!app.applyEcriture(r.ecriture)) return;
    panneau = undefined;
    const tirelire = `${r.newTirelire ? 'nouvelle tirelire' : 'tirelire'} « ${r.tirelire.name} »`;
    const besoin =
      p.kind === 'recurring'
        ? `budget de ${money(r.need.amount ?? 0)} par période`
        : r.newNeed
          ? `échéance « ${p.flowName} » de ${money(r.need.amount ?? 0)}`
          : `le flux « ${p.flowName} » est l’échéance « ${r.need.name ?? r.tirelire.name} », de ${money(r.need.amount ?? 0)}, qu’elle portait déjà`;
    const echeance = p.kind === 'dueDate' && r.dueDateFlow ? ` ${dueDateStartText(p.flowName, r.dueDateFlow, true)}` : r.budgetStart ? ` ${budgetStartText(r.budgetStart)}` : '';
    enregistrees = [...enregistrees, `Enregistré : ${tirelire}, ${besoin}.${echeance}`];
  }

  function enregistrer(e: SubmitEvent, p: TirelireProposal) {
    e.preventDefault();
    if (!panneau) return;
    const amount = besoinDejaLa(p) ? undefined : inputToCents(panneau.montant);
    if (!besoinDejaLa(p) && amount === undefined) {
      refus = { cle: p.key, message: 'Indiquez un montant plus grand que zéro.' };
      return;
    }
    garder(p, { amount, tirelire: choixDuPanneau(panneau) });
  }

  function ecarter(p: TirelireProposal) {
    if (panneau?.cle === p.key) panneau = undefined;
    propositionsEcartees.cles = [...propositionsEcartees.cles, p.key];
  }
  function remettre() {
    propositionsEcartees.cles = [];
  }
</script>

{#snippet listeOperations(operations: ProposalOperation[], cle: string)}
  {@const nb = operationsVues[cle]!}
  <div class="operations-proposition">
    {#each operations.slice(0, nb) as o (o.operationId)}
      <div class="row operation-proposition">
        <div class="label">{o.label}<span class="sub">{shortDate(o.date)}{o.amount !== o.operationAmount ? ` · une part des ${money(o.operationAmount)} de l’opération` : ''}</span></div>
        <div class="num {o.amount > 0 ? 'pos' : ''}">{money(o.amount)}</div>
      </div>
    {:else}
      <p class="small muted" style="margin:4px 0">Aucune opération rapprochée.</p>
    {/each}
    {#if operations.length > nb}
      <div class="row">
        <div class="label sub">{nb} affichées sur {operations.length}</div>
        <button class="btn small" type="button" onclick={() => (operationsVues = { ...operationsVues, [cle]: nb + TRANCHE })}>Afficher {Math.min(TRANCHE, operations.length - nb)} de plus</button>
      </div>
    {/if}
  </div>
{/snippet}

<div class="card tirelires-proposees">
  <h2 style="margin-top:0">Tirelires proposées</h2>
  <p class="small" style="margin:4px 0">
    Des tirelires et des objectifs que vos dépenses observées demanderaient. En garder un l’enregistre dans votre budget ; rien ne s’enregistre ni ne compte avant.
  </p>
  <p class="small combien" style="margin:4px 0">{combien}{nbEcartees ? ` · ${nbEcartees} écartée${pluriel(nbEcartees)}` : ''}.</p>
  {#if lecture.history.completePeriods < 2 && lecture.history.first}
    <p class="small profondeur" style="margin:4px 0">Votre historique remonte au {shortDate(lecture.history.first)} : il faut deux périodes terminées et entières pour proposer un budget.</p>
  {/if}
  {#if lecture.nothingClassified}
    <p class="small rien-de-classe" style="margin:4px 0">Aucune dépense n’est classée, hors celles d’un flux prévu : les budgets par catégorie se proposeront une fois vos dépenses classées, dans l’écran Opérations.</p>
  {/if}
  {#if lecture.tooRecent.length}
    <p class="small trop-recentes" style="margin:4px 0">Trop récent pour une moyenne, il faut deux périodes terminées et entières : {enumerer(lecture.tooRecent.map((c) => c.name))}.</p>
  {/if}
  {#if aClasser.count}
    <p class="small a-classer" style="margin:4px 0">
      {aClasser.count} dépense{pluriel(aClasser.count)} des six dernières périodes terminées et entières {aClasser.count > 1 ? 'restent' : 'reste'} à classer, pour {money(aClasser.total)}. Tant qu’{aClasser.count > 1 ? 'elles ne sont pas classées' : 'elle n’est pas classée'}, dans l’écran Opérations, {aClasser.count > 1 ? 'elles ne comptent' : 'elle ne compte'} dans aucun budget proposé : les montants ne lisent que les dépenses classées, et en classer d’autres peut les relever.
    </p>
  {/if}
  {#if seriesAGarder}
    <p class="small series-a-garder" style="margin:4px 0">
      {seriesAGarder} série{pluriel(seriesAGarder)} trimestrielle{pluriel(seriesAGarder)} ou annuelle{pluriel(seriesAGarder)} {seriesAGarder > 1 ? 'attendent' : 'attend'} dans « Séries repérées » : en garder une là fait proposer ici sa dépense à échéance.
    </p>
  {/if}
  {#if !ouverte && arbitrage?.verdict.kind === 'short'}<p class="small neg ne-tient-pas" style="margin:4px 0">{verdict}</p>{/if}
  {#each enregistrees as m, i (i)}<p class="small saved enregistre" role="status" style="margin:4px 0">{m}</p>{/each}
  <div class="actions" style="margin:6px 0 0">
    {#if proposees.length}
      <button class="btn small ouvrir-propositions" type="button" aria-expanded={ouverte} onclick={() => (ouverte = !ouverte)}>
        {ouverte ? 'Masquer les propositions' : `Voir les propositions (${proposees.length})`}
      </button>
    {/if}
    {#if aClasser.count}
      <button class="btn small voir-a-classer" type="button" aria-expanded={operationsVues[A_CLASSER] !== undefined} onclick={() => basculerOperations(A_CLASSER)}>
        {operationsVues[A_CLASSER] !== undefined ? 'Masquer les dépenses à classer' : `Voir les dépenses à classer (${aClasser.count})`}
      </button>
    {/if}
    {#if nbEcartees}
      <button class="btn small remettre" type="button" onclick={remettre}>Remettre les propositions écartées ({nbEcartees})</button>
    {/if}
  </div>
  {#if aClasser.count && operationsVues[A_CLASSER] !== undefined}{@render listeOperations(aClasser.operations, A_CLASSER)}{/if}

  {#if ouverte && proposees.length}
    <div class="liste-propositions">
      {#if arbitrage}<ArbitrageRevenus {arbitrage} {verdict} {seriesDeCredit} />{/if}
      {#each proposees.slice(0, vues) as p (p.key)}
        {@const manque = nonCouvertes.get(p.key)}
        <div class="proposition" data-proposition={p.key}>
          <div class="row">
            <div class="label">{p.kind === 'recurring' ? 'Budget' : 'Échéance'} · {ouElleIrait(p)}
              {#if p.kind === 'recurring'}
                <span class="sub">moyenne de {money(p.average)} par période, sur {p.periodsRead} périodes, de {p.firstPeriod.label} à {p.lastPeriod.label}</span>
                <span class="sub">Les prochaines dépenses classées dans {enumerer(p.categories.map((c) => c.name))} iront dans cette tirelire.</span>
                {#if fluxDe(p)}<span class="sub" data-flux-touches>{fluxDe(p)}</span>{/if}
              {:else}
                <span class="sub">{periodicityLabel(p.periodicity)} · sur « {compteDe(p.accountId)} » · prochaine le {shortDate(p.nextDueDate)}</span>
                {#if p.existingNeed}
                  <span class="sub">La tirelire porte déjà l’échéance « {p.existingNeed.name} », au rythme et à la date de ce flux, et reçoit pour elle {money(p.cruise)} par période : aucun objectif ne s’ajoute. {debutDe(p)}</span>
                {:else}
                  <span class="sub">La tirelire recevra {money(p.cruise)} par période pour cette échéance. {debutDe(p)}</span>
                {/if}
                {#if !p.tirelire.existingId}
                  <span class="sub">Elle part de zéro : ce qui ne sera pas réuni avant la prochaine échéance s’annoncera ici, dans « À ajuster », comme un manque.</span>
                {/if}
              {/if}
              {#if manque && arbitrage}
                <span class="sub neg" data-non-couverte>Non couverte par vos revenus dans {manque.periods} période{pluriel(manque.periods)} sur {arbitrage.periods.length} : jusqu’à {money(manque.worst)} non couverts sur une période.</span>
              {/if}
            </div>
            <div class="num">{money(p.amount)}{#if p.kind === 'recurring'}<span class="sub">par période</span>{/if}</div>
          </div>
          <div class="actions" style="margin:4px 0 0">
            <button class="btn small primary garder" type="button" onclick={() => garder(p, {})}>Garder</button>
            <button class="btn small modifier" type="button" aria-expanded={panneau?.cle === p.key} onclick={() => modifier(p)}>Modifier</button>
            <button class="btn small voir-operations" type="button" aria-expanded={operationsVues[p.key] !== undefined} onclick={() => basculerOperations(p.key)}>
              {operationsVues[p.key] !== undefined ? 'Masquer les opérations' : `Ses opérations (${p.operations.length})`}
            </button>
            <button class="btn small ecarter" type="button" onclick={() => ecarter(p)}>Écarter</button>
          </div>
          {#if refus?.cle === p.key && panneau?.cle !== p.key}<div class="err" role="alert">{refus.message}</div>{/if}
          {#if operationsVues[p.key] !== undefined}{@render listeOperations(p.operations, p.key)}{/if}
          {#if panneau?.cle === p.key}
            <form class="edit attached panneau-proposition" onsubmit={(e) => enregistrer(e, p)} use:revealedEntier>
              <p class="titre-panneau">{panneau.titre}</p>
              <div class="grid">
                <label class="f">{p.kind === 'recurring' ? 'Montant par période (€)' : 'Montant de l’échéance (€)'} <input class="montant" bind:value={panneau.montant} inputmode="decimal" disabled={besoinDejaLa(p)} /></label>
                <label class="f">Tirelire
                  <select class="tirelire" bind:value={panneau.tirelireId}>
                    <option value={NOUVELLE}>Nouvelle tirelire</option>
                    {#each tirelires as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
                  </select>
                </label>
                {#if panneau.tirelireId === NOUVELLE}<label class="f">Nom de la nouvelle tirelire <input class="nom" bind:value={panneau.nom} /></label>{/if}
              </div>
              {#if besoinDejaLa(p)}<p class="small muted" style="margin:0">Cette tirelire porte déjà l’objectif de ce flux : son montant se modifie sur l’écran Tirelires.</p>{/if}
              {#if refus?.cle === p.key}<div class="err" role="alert">{refus.message}</div>{/if}
              <div class="actions" style="margin:6px 0 0">
                <button class="btn primary" type="submit">Enregistrer</button>
                <button class="btn" type="button" onclick={() => (panneau = undefined)}>Fermer</button>
              </div>
            </form>
          {/if}
        </div>
      {/each}
      {#if proposees.length > vues}
        <div class="row">
          <div class="label sub">{vues} propositions affichées sur {proposees.length}</div>
          <button class="btn small plus-de-propositions" type="button" onclick={() => (vues += TRANCHE)}>Afficher {Math.min(TRANCHE, proposees.length - vues)} de plus</button>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .proposition { border-top: 1px solid var(--line, #ddd); padding: 6px 0; }
  .proposition .label { min-width: 0; overflow-wrap: anywhere; }
  .proposition .sub { display: block; }
  .operations-proposition { margin: 4px 0 0 8px; }
  .panneau-proposition { margin-top: 8px; }
</style>
