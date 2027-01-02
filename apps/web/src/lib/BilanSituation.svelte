<!--
  « Où j'en suis », le premier groupe du Bilan (#473, point 2) : pour la période choisie — la période en
  cours, ou l'une des trois suivantes —, chaque liste sous son chiffre, repliée quand elle est longue (D110, #1030) : le solde réel et le solde prévu des comptes et des tirelires,
  leur manque et les virements qui le couvrent (#590), leur courbe, réelle jusqu'à la date de lecture puis prévue (#1044), les opérations qui les font et leurs corrections ; le non affecté du compte principal à la
  date de lecture ; ce qui est dépensé dans la période en cours face au montant par période (#1045) ; ce que chaque prochaine échéance a réuni et ce qui lui manquera (#1043) ; l'avancement des objectifs (#475) ; ce que chaque saison a donné (#626) ; les attendus non reçus, et ceux qu'une opération paie hors de la fenêtre (#951) ; l'état des occurrences des ordres. Ce que le Plan montrait,
  sur les mêmes fonctions du cœur (`readSituation`, D89) ; les gestes écrivent les mêmes lignes.

  Le choix de la période est un curseur de ce groupe : il ne déplace pas la date de lecture (D52).
-->
<script lang="ts">
  import { app } from './state.svelte';
  import { money, moneyClass, shortDate } from './format';
  import { revealed } from './actions';
  import { centsToInput, inputToCents } from './format';
  import CourbeDeSolde from './graphiques/CourbeDeSolde.svelte';
  import BarreVersMontant from './graphiques/BarreVersMontant.svelte';
  import Echeances from './rapport/Echeances.svelte';
  import Objectifs from './rapport/Objectifs.svelte';
  import DepensesEnCours from './DepensesEnCours.svelte';
  import AttendusNonRecus from './AttendusNonRecus.svelte';
  import BilanMatelas from './BilanMatelas.svelte';
  import RemedeManque from './RemedeManque.svelte';
  import ListeDuBloc from './rapport/ListeDuBloc.svelte';
  import { chiffreEnMots, nombre } from './rapport/chiffre';
  import { supprimerOperations } from './suppression';
  import { alive, applyMatch, resumeOccurrenceOnce, bilanPeriods, correctionRemovalIds, hidePlannedOperation, movementCorrection, plannedCorrection, plannedCorrectionStart, readGoalProgress, readCurrentSpending, readSituation, readUpcomingDueDates, reviewSeasons, situationFigures, ORDER_STATES, type BalanceFigure, type ForecastMovement, type ListFigure, type OrderState, type Operation } from '@tirelire/core';

  const periodes = $derived(bilanPeriods(app.ledger, app.asOf));
  let choisie = $state<string | undefined>(undefined);
  /** La période choisie ; la période en cours au départ, et quand la date de lecture fait sortir la choisie de la fenêtre. */
  const periode = $derived(periodes.find((p) => p.key === choisie) ?? periodes[0]!);
  const situation = $derived(readSituation(app.ledger, periode, app.asOf));
  const f = $derived(situation.forecast);
  /** La dernière saison commencée de chaque revenu saisonnier, à la date de lecture. */
  const saisons = $derived(reviewSeasons(app.ledger, app.asOf));
  /** L'avancement des objectifs (#475, point 4) : à la date de lecture, quelle que soit la période choisie. */
  const objectifs = $derived(readGoalProgress(app.ledger, app.asOf));
  /** Les prochaines échéances (#1043) : de même, à la date de lecture. */
  const echeances = $derived(readUpcomingDueDates(app.ledger, app.asOf));
  /** Les dépenses de la période en cours (#1045) : de même. */
  const enCours = $derived(readCurrentSpending(app.ledger, app.asOf));
  const ordres = $derived(situation.plan.transfers.filter((t) => t.occurrences?.length));

  /* Le chiffre de chaque liste, lu au cœur (D110, D89). */
  const chiffres = $derived(situationFigures(situation, objectifs?.status === 'read' ? objectifs.values.goals : null, saisons, echeances));
  /** Les replis ouverts : fermés à l'arrivée, gardés tant que la lecture reste à l'écran (#1030, point 7). */
  let ouverts = $state({ comptes: false, tirelires: false, echeances: false, objectifs: false, saisons: false, horsFenetre: false, aConfirmer: false, ordres: false });
  const soldes = (f: BalanceFigure, noms: readonly [string, string]) => `${chiffreEnMots(f, noms)}${f.short ? ` · ${f.short} en manque` : ''}`;
  const ETATS: Record<OrderState, readonly [string, string]> = {
    matched: ['rapprochée', 'rapprochées'],
    awaited: ['attendue', 'attendues'],
    toConfirm: ['à confirmer', 'à confirmer'],
    outsideWindow: ['arrivée hors de la fenêtre', 'arrivées hors de la fenêtre'],
    missing: ['non reçue', 'non reçues'],
  };
  const etats = $derived(ORDER_STATES.filter((e) => chiffres.standingOrders.byState[e]).map((e) => nombre(chiffres.standingOrders.byState[e], ETATS[e])).join(', '));
  const lu = (figure: ListFigure) => ({ figure, options: {}, values: {} });

  /*
   * Le solde prévu (D52, D88) : un chiffre par compte et par tirelire, et, sur demande seulement, ce
   * qui le fait — replié par défaut, sans quoi quatre mois de flux noieraient le chiffre qu'on vient chercher.
   */
  let deplies = $state<string[]>([]);
  function basculerSolde(cle: string) {
    deplies = deplies.includes(cle) ? deplies.filter((x) => x !== cle) : [...deplies, cle];
  }
  const ORIGINES: Record<ForecastMovement['origin'], string> = {
    flux: 'opération prévue par ce flux',
    dotation: 'dotation de la tirelire',
    liberation: 'ce qui n’a pas été dépensé, rendu au non affecté',
    recalcul: 'ce que cette période a rendu au non affecté, ou remis à zéro, change avec ce qui en est encore attendu',
    saisie: 'saisie',
    releve: 'relevé',
    ouverture: 'solde initial',
    attente: 'en attente à la banque',
  };
  const avecTirelire = $derived(alive(app.ledger.tirelires).length > 0);
  const tirelireNom = $derived(new Map(app.ledger.tirelires.map((t) => [t.id, t.name])));
  /** Les besoins d'une tirelire dans la période, avec ce qu'elle en retient (« retenu ») au début de la période. */
  const besoinsDe = (tirelireId: string) => situation.plan.lines.filter((l) => l.needId && l.tirelireId === tirelireId);

  /*
   * Corriger ou masquer une opération prévue (D88, porteur, 30/09) : une saisie qui la reprend — elle
   * vaudra tel montant, à telle date ; zéro, elle n'aura pas lieu. La retirer fait compter de nouveau
   * l'opération prévue. Rien de cela ne demande d'import.
   */
  let correction = $state<{ cle: string; flowId: string; date: string; montant: string; jour: string } | undefined>(undefined);
  let titreCorrection = $state('');
  let erreurCorrection = $state('');
  /** La raison du refus de masquer une occurrence déjà rapprochée (#481, point 1). */
  let refusMasquer = $state<{ cle: string; message: string } | undefined>(undefined);

  function ouvrirCorrection(cle: string, m: ForecastMovement) {
    const depart = m.flowId ? plannedCorrectionStart(app.ledger, m.flowId, m.date) : undefined;
    const flux = depart && app.ledger.plannedFlows.find((x) => x.id === depart.flowId);
    if (!depart || !flux) return;
    correction = { cle, flowId: depart.flowId, date: depart.date, montant: centsToInput(depart.amount), jour: depart.day };
    titreCorrection = `Corriger l’opération prévue — ${flux.name}, ${shortDate(m.date)}`;
    erreurCorrection = '';
  }

  function enregistrerCorrection(e: Event) {
    e.preventDefault();
    if (!correction) return;
    const r = plannedCorrection(app.ledger, correction.flowId, correction.date, inputToCents(correction.montant), correction.jour);
    if (!r.ok) return void (erreurCorrection = r.message);
    if (app.applyPatch(r.patch)) correction = undefined;
  }

  function masquer(cle: string, m: ForecastMovement) {
    if (!m.flowId) return;
    const r = hidePlannedOperation(app.ledger, m.flowId, m.date);
    refusMasquer = r.message ? { cle, message: r.message } : undefined;
    app.applyPatch(r.patch);
  }

  /**
   * Retirer la correction : la saisie, et l'autre côté d'un virement corrigé ; l'opération prévue
   * compte de nouveau. Reprise par une opération du relevé, elle ne se retire qu'une fois la reprise
   * défaite (#306, point 9).
   */
  function retirerCorrection(op: Operation) {
    supprimerOperations(correctionRemovalIds(app.ledger, op));
  }
</script>

<div class="actions" style="margin-top:0">
  {#each periodes as p, i (p.key)}
    <button class="btn small" class:primary={p.key === periode.key} aria-pressed={p.key === periode.key} onclick={() => (choisie = p.key)}>{p.label}{i === 0 ? ' · en cours' : ''}</button>
  {/each}
</div>

<h2>Soldes prévus au {shortDate(f.period.end)}</h2>
{#snippet mouvements(liste: ForecastMovement[], contexte: string)}
  <div class="orders">
    {#each liste as m, i (i)}
      {@const { correctable, correction: corrigee, correctedDate } = movementCorrection(app.ledger, m)}
      {@const cle = `${contexte}|${m.flowId}|${m.date}`}
      <div class="row">
        <div class="label">
          {m.label}<span class="sub">{shortDate(m.date)} · {ORIGINES[m.origin]}</span>
          {#if corrigee}<span class="sub">{corrigee.amount === 0 ? 'masque' : 'corrige'} l’opération prévue du {shortDate(correctedDate!)}</span>{/if}
        </div>
        <div class="{moneyClass(m.amount)}">{money(m.amount)}</div>
      </div>
      {#if correctable}
        <div class="actions" style="margin:0 0 6px">
          <button class="btn small" onclick={() => ouvrirCorrection(cle, m)}>Corriger</button>
          <button class="btn small" onclick={() => masquer(cle, m)}>Masquer</button>
        </div>
        {#if refusMasquer?.cle === cle}<div class="err">{refusMasquer.message}</div>{/if}
      {:else if corrigee}
        <div class="actions" style="margin:0 0 6px">
          <button class="btn small" onclick={() => retirerCorrection(corrigee)}>{corrigee.amount === 0 ? 'Rétablir l’opération prévue' : 'Retirer la correction'}</button>
        </div>
      {/if}
      {#if correction?.cle === cle}
        <form class="edit attached" use:revealed onsubmit={enregistrerCorrection}>
          <p class="titre-panneau">{titreCorrection}</p>
          <div class="grid">
            <label class="f">Montant <input bind:value={correction.montant} inputmode="decimal" /></label>
            <label class="f">Date <input type="date" bind:value={correction.jour} /></label>
          </div>
          {#if erreurCorrection}<div class="err">{erreurCorrection}</div>{/if}
          <div class="actions" style="margin:0">
            <button class="btn primary" type="submit">Enregistrer</button>
            <button class="btn" type="button" onclick={() => (correction = undefined)}>Annuler</button>
          </div>
        </form>
      {/if}
    {:else}
      <div class="muted small">Aucune opération d’ici la fin de la période.</div>
    {/each}
  </div>
{/snippet}
<h3>Comptes</h3>
<div class="card">
  <ListeDuBloc bloc={lu(chiffres.accounts)} noms={['compte', 'comptes']} texte={soldes(chiffres.accounts, ['compte', 'comptes'])} bind:ouvert={ouverts.comptes}
    explication="Le solde au {shortDate(f.today)}, plus les opérations saisies, les opérations prévues par les flux enregistrés et celles que la banque annonce, lues sur cet appareil, jusqu’à la fin de la période. Un virement proposé mais pas enregistré ne compte pas. Une opération prévue se corrige ou se masque depuis le détail.">
  {#each f.accounts as a (a.id)}
    {@const cle = `compte:${a.id}`}
    {@const courbe = situation.curves.find((c) => c.kind === 'account' && c.id === a.id)}
    <div class="row">
      <div class="label">
        {a.name}
        {#if a.unknownBalance}
          <span class="sub">Solde inconnu : ni solde saisi, ni opération importée</span>
        {:else}
          <span class="sub">au {shortDate(f.today)} : <span class="num">{money(a.start)}</span>{a.hosted.length ? ` · non affecté prévu ${money(a.unallocated)}` : ''}</span>
        {/if}
        {#if a.knownUntil}<span class="sub">relevé importé jusqu'au {shortDate(a.knownUntil)}</span>{/if}
        {#if a.awaited}<span class="sub">{a.awaited > 1 ? `${a.awaited} opérations prévues depuis, encore attendues` : '1 opération prévue depuis, encore attendue'}</span>{/if}
        {#if a.shortfall}<span class="sub neg">Manque : <span class="num">{money(a.shortfall.amount)}</span> le {shortDate(a.shortfall.date)}</span><RemedeManque cover={situation.covers.find((c) => c.accountId === a.id)} />{/if}
      </div>
      {#if a.unknownBalance}<div class="muted">Solde inconnu</div>{:else}<div class="{moneyClass(a.end)}" style="font-size:17px">{money(a.end)}</div>{/if}
    </div>
    {#if a.awaited}
      <div class="actions" style="margin:0 0 6px">
        <button class="btn small" onclick={() => app.switchTab('import')}>Importer la suite</button>
      </div>
    {/if}
    {#if a.movements.length || a.hosted.length || courbe}
      <div class="actions" style="margin:0 0 6px">
        <button class="btn small" aria-expanded={deplies.includes(cle)} onclick={() => basculerSolde(cle)}>{deplies.includes(cle) ? 'Masquer le détail' : `Détail · ${a.movements.length} opération${a.movements.length > 1 ? 's' : ''}`}</button>
      </div>
    {/if}
    {#if deplies.includes(cle)}
      {#if courbe}<CourbeDeSolde nom={a.name} {courbe} lecture={f.today} />{/if}
      {@render mouvements(a.movements, cle)}
      {#if a.hosted.length}
        <div class="orders">
          {#each a.hosted as h (h.tirelireId)}
            <div class="row"><div class="label">{tirelireNom.get(h.tirelireId) ?? '?'}<span class="sub">part de la tirelire sur ce compte, prévue</span></div><div class="num">{money(h.amount)}</div></div>
          {/each}
          {#if !a.unknownBalance}<div class="row"><div class="label">Non affecté prévu</div><div class="num">{money(a.unallocated)}</div></div>{/if}
        </div>
      {/if}
    {/if}
  {/each}
  </ListeDuBloc>
</div>
{#if f.tirelires.length}
<h3>Tirelires</h3>
<div class="card">
  <ListeDuBloc bloc={lu(chiffres.tirelires)} noms={['tirelire', 'tirelires']} texte={soldes(chiffres.tirelires, ['tirelire', 'tirelires'])} bind:ouvert={ouverts.tirelires}>
  {#each f.tirelires as t (t.id)}
    {@const cle = `tirelire:${t.id}`}
    {@const courbe = situation.curves.find((c) => c.kind === 'tirelire' && c.id === t.id)}
    {@const besoins = besoinsDe(t.id)}
    <div class="row">
      <div class="label">
        {t.name}
        <span class="sub">au {shortDate(f.today)} : <span class="num">{money(t.start)}</span></span>
        {#if t.shortfall}<span class="sub neg">Manque : <span class="num">{money(t.shortfall.amount)}</span> le {shortDate(t.shortfall.date)}</span>{/if}
      </div>
      <div class="{moneyClass(t.end)}" style="font-size:17px">{money(t.end)}</div>
    </div>
    {#if t.movements.length || besoins.length || courbe}
      <div class="actions" style="margin:0 0 6px">
        <button class="btn small" aria-expanded={deplies.includes(cle)} onclick={() => basculerSolde(cle)}>{deplies.includes(cle) ? 'Masquer le détail' : `Détail · ${t.movements.length} opération${t.movements.length > 1 ? 's' : ''}`}</button>
      </div>
    {/if}
    {#if deplies.includes(cle)}
      {#if courbe}<CourbeDeSolde nom={t.name} {courbe} lecture={f.today} />{/if}
      {@render mouvements(t.movements, cle)}
      {#if besoins.length}
        <div class="orders">
          {#each besoins as l (l.needId)}
            <div class="row"><div class="label">{l.name}<span class="sub">besoin de la tirelire · au début de la période</span></div><div class="num">retenu <span class={l.held < 0 ? 'neg' : ''}>{money(l.held)}</span></div></div>
          {/each}
        </div>
      {/if}
    {/if}
  {/each}
  </ListeDuBloc>
</div>
{/if}

<!-- Sans tirelire, le non affecté est le solde, que la carte du compte montre déjà (#39). -->
{#if avecTirelire}
  {#if situation.principalUnknown}
    <p class="muted small">Non affecté sur le compte principal au {shortDate(app.asOf)} : solde inconnu.</p>
  {:else}
    <p class="muted small">Non affecté sur le compte principal au {shortDate(app.asOf)} : <span class="num">{money(situation.principalUnallocated)}</span>.</p>
  {/if}
{/if}

{#if enCours}
  <DepensesEnCours depenses={enCours} />
{/if}

{#snippet aLaDateDeLecture()}<p class="muted small">Au {shortDate(app.asOf)}, quelle que soit la période choisie.</p>{/snippet}
{#if echeances.length}
  <h2>Prochaines échéances</h2>
  <div class="card" data-echeances>
    <Echeances bloc={{ values: { dueDates: echeances }, options: {}, figure: chiffres.dueDates }} apres={aLaDateDeLecture} bind:ouvert={ouverts.echeances} />
  </div>
{/if}
{#if objectifs}
  <h2>Objectifs</h2>
  <div class="card" data-objectifs>
    {#if objectifs.status === 'read'}
      <Objectifs bloc={{ values: objectifs.values, missing: objectifs.missing, options: {}, figure: chiffres.goals! }} apres={aLaDateDeLecture} bind:ouvert={ouverts.objectifs} />
    {:else}
      {@render aLaDateDeLecture()}
      {#each objectifs.missing as m (m.needId)}<p class="small" style="margin:4px 0;overflow-wrap:anywhere">{m.message}</p>{/each}
    {/if}
  </div>
{/if}

<BilanMatelas />

{#if saisons.length}
  <h2>Revenus saisonniers</h2>
  <div class="card">
    <ListeDuBloc bloc={lu(chiffres.seasons)} noms={['revenu saisonnier', 'revenus saisonniers']} texte="{chiffreEnMots(chiffres.seasons, ['revenu saisonnier', 'revenus saisonniers'])} reçus" bind:ouvert={ouverts.saisons}>
    {#each saisons as x (x.flowId)}
      <div class="row" style="border-bottom:0" data-saison={x.flowId}>
        <div class="label">
          {x.name}, {x.season.label}
          <span class="sub">{x.payments === 0 ? 'aucun versement' : `${x.payments} versement${x.payments > 1 ? 's' : ''}`}{x.toConfirm ? `, dont ${x.toConfirm} à confirmer` : ''}{x.expected > 0 ? ` · ${money(x.expected)} encore attendus` : ''}</span>
        </div>
        <div class="num">{money(x.received)} sur {money(x.declared)}</div>
      </div>
      <div style="padding-bottom:10px"><BarreVersMontant nom="{x.name}, {x.season.label} : {money(x.received)} reçus sur {money(x.declared)}" montant={x.received} sur={x.declared} /></div>
    {/each}
    </ListeDuBloc>
  </div>
{/if}

<AttendusNonRecus missing={situation.missing} figure={chiffres.missing} />

{#if situation.outsideWindow.length}
  <!-- Hors de la fenêtre (#951) : ni non reçu, ni à confirmer ; le message et le geste viennent du cœur. -->
  <h2>Attendus, arrivés hors de la fenêtre</h2>
  <div class="card">
    <ListeDuBloc bloc={lu(chiffres.outsideWindow)} noms={['attendu hors de la fenêtre', 'attendus hors de la fenêtre']} bind:ouvert={ouverts.horsFenetre}>
    {#each situation.outsideWindow as m (`${m.flowId}|${m.expectedDate}`)}
      <div class="row" data-hors-fenetre="{m.flowId}|{m.expectedDate}">
        <div class="label" style="flex-basis:100%">{m.message}</div>
      </div>
      <div class="actions" style="margin:0 0 6px">
        {#each m.options as o (o.operationId)}
          <button class="btn small" type="button" onclick={() => app.applyPatch(resumeOccurrenceOnce(app.ledger, o.operationId, m.flowId, m.expectedDate))}>{o.label}</button>
        {/each}
      </div>
    {/each}
    </ListeDuBloc>
  </div>
{/if}

{#if situation.toConfirm.length}
  <!-- À confirmer (#836) : la fenêtre est close, et la seule proposition tient lieu de paiement tant qu'on n'a pas répondu. -->
  <h2>Attendus, à confirmer</h2>
  <div class="card">
    {#snippet ceQueConfirmerEcrit()}<p class="muted small">Confirmer rapproche l’opération proposée de celle qui était prévue, et la compte à sa place.</p>{/snippet}
    <ListeDuBloc bloc={lu(chiffres.toConfirm)} noms={['attendu à confirmer', 'attendus à confirmer']} apres={ceQueConfirmerEcrit} bind:ouvert={ouverts.aConfirmer}>
    {#each situation.toConfirm as m (`${m.flowId}|${m.expectedDate}`)}
      <div class="row" data-a-confirmer="{m.flowId}|{m.expectedDate}">
        <div class="label">{m.name}<span class="sub">attendu le {shortDate(m.expectedDate)}, fenêtre close le {shortDate(m.windowEnd)} · à confirmer</span></div>
        <div class="num">{money(m.amount)}</div>
      </div>
      {#each m.proposals as p (p.operationId)}
        <div class="row operation-offerte">
          <div class="label">{p.operationLabel}<span class="sub">proposée · {shortDate(p.operationDate)}</span></div>
          <div class={moneyClass(p.operationAmount)}>{money(p.operationAmount)}</div>
          <button class="btn small" type="button" onclick={() => app.applyPatch(applyMatch(app.ledger, p))}>Confirmer</button>
        </div>
      {/each}
    {/each}
    </ListeDuBloc>
  </div>
{/if}

{#if ordres.length}
  <h2>Ordres permanents</h2>
  {#snippet ceQueConfirmerEcritDUnOrdre()}
    {#if chiffres.standingOrders.byState.toConfirm}<p class="muted small">Confirmer rapproche l’opération proposée de celle qui était prévue, et la compte à sa place.</p>{/if}
  {/snippet}
  <ListeDuBloc bloc={lu(chiffres.standingOrders)} noms={['occurrence', 'occurrences']} texte="{nombre(chiffres.standingOrders.count, ['occurrence', 'occurrences'])} · {etats}" apres={ceQueConfirmerEcritDUnOrdre} bind:ouvert={ouverts.ordres}
    explication="Chaque occurrence des ordres vers un compte suivi, dans la période : rapprochée d’une opération du relevé, attendue, ou attendue et non reçue ; une opération peut aussi être arrivée hors de la fenêtre.">
  {#each ordres as t (t.accountId)}
    <div class="card" data-ordres-compte={t.accountId}>
      <div class="row"><div class="label"><strong>{t.accountName}</strong></div></div>
      <!-- Chaque occurrence de chaque ordre, lue sur son flux et nommée par lui (D12, #183, #393) :
           seulement avec suivi des opérations ; sans suivi, rien ne se pointe et rien ne s'en dit. -->
      {#each t.occurrences ?? [] as o (`${o.flowId}|${o.date}`)}
        {#if o.status === 'aConfirmer' && o.proposals}
          <!-- À confirmer (#512, point 7) : une ligne par opération qui se propose, avec son geste. -->
          {#each o.proposals as p (p.operationId)}
            <div class="row">
              <div class="label">{o.flowName} du {shortDate(o.date)}
                <span class="sub">à confirmer : l’opération du {shortDate(p.operationDate)} de {money(p.operationAmount)} se propose ({p.reasons.join(', ')})</span>
              </div>
              <div class="num">?</div>
              <div class="actions" style="margin:0">
                <button class="btn small" onclick={() => app.applyPatch(applyMatch(app.ledger, p))}>Confirmer</button>
              </div>
            </div>
          {/each}
        {:else}
          <div class="row">
            <div class="label">{o.flowName} du {shortDate(o.date)}
              <span class="sub">{o.status === 'pointee'
                ? 'rapproché d’une opération du relevé'
                : o.status === 'attendue'
                  ? o.knownUntil
                    ? `attendu : relevé importé jusqu'au ${shortDate(o.knownUntil)}`
                    : `attendu, jusqu'au ${shortDate(o.windowEnd)}`
                  : o.outsideWindow
                    ? `arrivé hors de la fenêtre : l’opération du ${o.outsideWindow.map((x) => shortDate(x.operationDate)).join(', ou celle du ')} y répond`
                    : `attendu, non reçu : fenêtre close le ${shortDate(o.windowEnd)}`}</span>
            </div>
            <div class="num {o.status === 'nonRecue' && !o.outsideWindow ? 'neg' : ''}">{o.status === 'pointee' ? '✓' : o.status === 'attendue' ? '…' : '!'}</div>
          </div>
        {/if}
      {/each}
    </div>
  {/each}
  </ListeDuBloc>
{/if}
