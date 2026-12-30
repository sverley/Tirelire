<!--
  « Attendus, non reçus », dans « Où j'en suis » du Bilan (#549, D12) : chaque attendu, et les trois
  gestes qui le résolvent sans quitter l'écran — reprendre une opération offerte, saisir l'opération,
  dire qu'il n'aura pas lieu. Aucun n'est imposé : une ligne laissée sans réponse reste dite (I10, D96).
  Les options, leur ordre et ce qu'un geste écrit viennent du cœur (D89) ; rien ne s'écrit avant le geste.

  Une ligne répondue reste dans le bloc, avec son geste inverse, tant que l'écran n'est pas quitté : ces
  lignes ne se gardent que dans ce composant, et ce qu'elles disent se lit sur le grand livre.
-->
<script lang="ts">
  import { applyMatch, correctionRemovalIds, hidePlannedOperation, isChargeFlow, occurrenceAnswer, offeredOperations, plannedCorrection, plannedCorrectionStart, resumeOccurrence, shownLabel, undoOccurrence, type ListFigure, type MissingFlowAlert, type OccurrenceAnswer, type OfferedOperation, type Patch } from '@tirelire/core';
  import { app } from './state.svelte';
  import { centsToInput, inputToCents, money, moneyClass, shortDate } from './format';
  import { revealed } from './actions';
  import { supprimerOperations } from './suppression';
  import ListeDuBloc from './rapport/ListeDuBloc.svelte';
  import { chiffreEnMots } from './rapport/chiffre';

  /** `figure` compte les attendus qui restent non reçus, lus au cœur (#1030). */
  let { missing, figure }: { missing: MissingFlowAlert[]; figure: ListFigure } = $props();
  let ouvert = $state(false);

  /** Le nombre d'opérations offertes montrées d'abord (point 3). */
  const PREMIERES = 5;

  const cleDe = (m: MissingFlowAlert) => `${m.flowId}|${m.expectedDate}`;

  /** Les attendus répondus depuis l'ouverture de l'écran, tels que la ligne les disait. */
  let repondus = $state<MissingFlowAlert[]>([]);
  /** L'ordre des lignes au dernier geste : une ligne répondue garde sa place. */
  let ordre = $state<string[]>([]);

  const lignes = $derived.by(() => {
    const attendus = new Set(missing.map(cleDe));
    const toutes = [
      ...missing.map((m) => ({ m, cle: cleDe(m), reponse: undefined as OccurrenceAnswer | undefined })),
      ...repondus.filter((m) => !attendus.has(cleDe(m))).map((m) => ({ m, cle: cleDe(m), reponse: occurrenceAnswer(app.ledger, m.flowId, m.expectedDate) })).filter((l) => l.reponse),
    ];
    const rang = (cle: string) => (ordre.includes(cle) ? ordre.indexOf(cle) : ordre.length);
    return toutes.sort((a, b) => b.m.expectedDate.localeCompare(a.m.expectedDate) || rang(a.cle) - rang(b.cle));
  });

  const offertes = $derived(new Map(missing.map((m) => [cleDe(m), offeredOperations(app.ledger, m.flowId, m.expectedDate)])));

  /** Les attendus d'une charge, qui se disent « pas encore payé » (#838, point 1). */
  const charges = $derived(new Set(app.ledger.plannedFlows.filter(isChargeFlow).map((f) => f.id)));

  /** Le panneau ouvert, un seul à la fois ; son titre, figé à l'ouverture, nomme le flux et la date (D59). */
  let panneau = $state<{ cle: string; geste: 'reprendre' | 'saisir'; titre: string; montant: string; jour: string; toutes: boolean } | undefined>(undefined);
  /** Le refus d'un geste, sous la ligne qu'il visait. */
  let erreur = $state<{ cle: string; message: string } | undefined>(undefined);

  function basculer(m: MissingFlowAlert, geste: 'reprendre' | 'saisir') {
    const cle = cleDe(m);
    erreur = undefined;
    if (panneau?.cle === cle && panneau.geste === geste) return void (panneau = undefined);
    const depart = plannedCorrectionStart(app.ledger, m.flowId, m.expectedDate);
    if (!depart) return;
    panneau = {
      cle,
      geste,
      titre: `${geste === 'reprendre' ? 'Rapprocher une opération' : 'Saisir l’opération'} — ${m.name}, ${shortDate(m.expectedDate)}`,
      montant: centsToInput(depart.amount),
      jour: depart.day,
      toutes: false,
    };
  }

  /** Écrit la réponse à un attendu, ou dit pourquoi elle est refusée ; la ligne garde sa place. */
  function repondre(m: MissingFlowAlert, patch: Patch) {
    const cle = cleDe(m);
    if (patch.refus?.length) return void (erreur = { cle, message: patch.refus.map((r) => r.message).join(' ') });
    const places = lignes.map((l) => l.cle);
    if (!app.applyPatch(patch)) return;
    ordre = places;
    repondus = [...repondus.filter((x) => cleDe(x) !== cle), m];
    panneau = undefined;
    erreur = undefined;
  }

  /** Une opération qui se propose se confirme, comme sur l'écran Opérations ; une autre reprend l'occurrence désignée (#445). */
  function reprendre(m: MissingFlowAlert, o: OfferedOperation) {
    repondre(m, o.proposal ? applyMatch(app.ledger, o.proposal) : resumeOccurrence(app.ledger, o.operation.id, m.flowId, m.expectedDate));
  }

  function enregistrer(e: Event, m: MissingFlowAlert) {
    e.preventDefault();
    if (!panneau) return;
    const r = plannedCorrection(app.ledger, m.flowId, m.expectedDate, inputToCents(panneau.montant), panneau.jour);
    if (!r.ok) return void (erreur = { cle: cleDe(m), message: r.message });
    repondre(m, r.patch);
  }

  const INVERSES: Record<OccurrenceAnswer['gesture'], string> = { resumed: 'Défaire le rapprochement', entered: 'Retirer la saisie', hidden: 'Rétablir l’opération prévue' };

  function reponseDite({ gesture, operation }: OccurrenceAnswer): string {
    if (gesture === 'hidden') return 'n’aura pas lieu';
    return gesture === 'resumed' ? `rapprochée de l’opération du ${shortDate(operation.date)} de ${money(operation.amount)}` : `saisie le ${shortDate(operation.date)} pour ${money(operation.amount)}`;
  }

  function revenir(m: MissingFlowAlert, { gesture, operation }: OccurrenceAnswer) {
    ordre = lignes.map((l) => l.cle);
    if (gesture === 'resumed') {
      if (!app.applyPatch(undoOccurrence(app.ledger, operation.id))) return;
    } else if (!supprimerOperations(correctionRemovalIds(app.ledger, operation))) return;
    repondus = repondus.filter((x) => cleDe(x) !== cleDe(m));
  }
</script>

{#if lignes.length}
  <h2>Attendus, non reçus</h2>
  <div class="card" class:warn={missing.length > 0}>
    <ListeDuBloc bloc={{ figure: { ...figure, lines: lignes.length }, options: {}, values: {} }} noms={['attendu', 'attendus']} texte={chiffreEnMots(figure, ['attendu non reçu', 'attendus non reçus'])} bind:ouvert>
    {#each lignes as { m, cle, reponse } (cle)}
      {@const options = offertes.get(cle) ?? []}
      <div class="row" data-attendu={cle}>
        <div class="label">{m.name}<span class="sub">{!reponse && charges.has(m.flowId) ? 'pas encore payé · ' : ''}attendu le {shortDate(m.expectedDate)}, fenêtre close le {shortDate(m.windowEnd)}</span>
          {#if reponse}<span class="sub attendu-reponse">{reponseDite(reponse)}</span>
          {:else if m.proposals?.length}<span class="sub">{m.proposals.length > 1 ? `${m.proposals.length} opérations se proposent` : '1 opération se propose'}</span>{/if}
        </div>
        <div class="num">{money(m.amount)}</div>
      </div>
      <div class="actions" style="margin:0 0 6px" data-gestes-attendu={cle}>
        {#if reponse}
          <button class="btn small" type="button" onclick={() => revenir(m, reponse)}>{INVERSES[reponse.gesture]}</button>
        {:else}
          {#if options.length}
            <button class="btn small" type="button" aria-expanded={panneau?.cle === cle && panneau.geste === 'reprendre'} onclick={() => basculer(m, 'reprendre')}>Rapprocher une opération</button>
          {/if}
          <button class="btn small" type="button" aria-expanded={panneau?.cle === cle && panneau.geste === 'saisir'} onclick={() => basculer(m, 'saisir')}>Saisir l’opération</button>
          <button class="btn small" type="button" onclick={() => repondre(m, hidePlannedOperation(app.ledger, m.flowId, m.expectedDate).patch)}>N’aura pas lieu</button>
        {/if}
      </div>
      {#if !reponse && panneau?.cle === cle && panneau.geste === 'reprendre'}
        <form class="edit attached" use:revealed onsubmit={(e) => e.preventDefault()}>
          <p class="titre-panneau">{panneau.titre}</p>
          <p class="small muted" style="margin:0">L’opération choisie compte à la place de l’opération prévue, qui ne compte plus.</p>
          {#each panneau.toutes ? options : options.slice(0, PREMIERES) as o (o.operation.id)}
            <div class="row operation-offerte">
              <div class="label">{shownLabel(o.operation)}
                <span class="sub">{shortDate(o.operation.date)} · écart {o.gap === 0 ? 'nul' : money(o.gap)}</span>
                {#if o.proposal}<span class="sub">se propose ({Math.round(o.proposal.score * 100)} %, {o.proposal.reasons.join(', ')})</span>{/if}
              </div>
              <div class={moneyClass(o.operation.amount)}>{money(o.operation.amount)}</div>
              <button class="btn small" type="button" onclick={() => reprendre(m, o)}>Rapprocher</button>
            </div>
          {/each}
          {#if erreur?.cle === cle}<div class="err">{erreur.message}</div>{/if}
          <div class="actions" style="margin:0">
            {#if !panneau.toutes && options.length > PREMIERES}
              <button class="btn" type="button" onclick={() => panneau && (panneau.toutes = true)}>{options.length - PREMIERES > 1 ? `Voir les ${options.length - PREMIERES} autres` : 'Voir l’autre'}</button>
            {/if}
            <button class="btn" type="button" onclick={() => (panneau = undefined)}>Fermer</button>
          </div>
        </form>
      {:else if !reponse && panneau?.cle === cle}
        <form class="edit attached" use:revealed onsubmit={(e) => enregistrer(e, m)}>
          <p class="titre-panneau">{panneau.titre}</p>
          <div class="grid">
            <label class="f">Montant <input bind:value={panneau.montant} inputmode="decimal" /></label>
            <label class="f">Date <input type="date" bind:value={panneau.jour} /></label>
          </div>
          {#if erreur?.cle === cle}<div class="err">{erreur.message}</div>{/if}
          <div class="actions" style="margin:0">
            <button class="btn primary" type="submit">Enregistrer</button>
            <button class="btn" type="button" onclick={() => (panneau = undefined)}>Annuler</button>
          </div>
        </form>
      {:else if erreur?.cle === cle}<div class="err">{erreur.message}</div>{/if}
    {/each}
    </ListeDuBloc>
  </div>
{/if}
