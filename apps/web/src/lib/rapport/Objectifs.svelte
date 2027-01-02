<!--
  `goalProgress` (#734, point 12) : par besoin, ce qui est retenu sur le montant, ce qui est déjà dépensé, ce qui
  reste à réunir et la période où ce sera réuni, ou pourquoi il n'y a pas de date. Aucun geste.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { GoalAdvance } from '@tirelire/core';
  import { money } from '../format';
  import BarreVersMontant from '../graphiques/BarreVersMontant.svelte';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let {
    bloc,
    apres,
    ouvert = $bindable(false),
  }: {
    /** Le bloc du rapport, ou la même lecture au Bilan (#475, point 4). */
    bloc: Pick<PropsDuBloc<'goalProgress'>['bloc'], 'values' | 'missing' | 'options' | 'figure'>;
    apres?: Snippet;
    ouvert?: boolean;
  } = $props();
  const objectifs = $derived(bloc.values.goals);
  const pourquoi = (id: string) => bloc.missing.filter((m) => m.needId === id).map((m) => m.message);
  /** Ce qui est dépensé compte dans le reste : l'option le dit, et la tirelire ne porte pas d'autre besoin. */
  const compte = (g: GoalAdvance) => bloc.options.countSpent === true && g.spent > 0 && !bloc.missing.some((m) => m.needId === g.needId && m.reason === 'sharedSpending');
</script>

{#snippet liste()}
{#each objectifs as g (g.needId)}
  <div class="objectif" data-objectif={g.needId}>
    <div class="row">
      <div class="label">
        <strong>{g.name}</strong>
        {#if g.tirelireName !== g.name}<span class="sub">{g.tirelireName}</span>{/if}
        <span class="sub">retenu : {money(g.held)}{g.target !== null ? ` sur ${money(g.target)}` : ''}</span>
        <span class="sub">déjà dépensé : {money(g.spent)}</span>
        {#if g.remaining !== null}<span class="sub">reste à réunir : {money(g.remaining)}</span>{/if}
        {#if g.reached}<span class="sub pos">atteint</span>
        {:else if g.reachedOn}<span class="sub">réuni au début de {g.reachedOn.label}, au rythme du budget : {money(g.perPeriod)} par période, {g.periodsLeft} période{g.periodsLeft! > 1 ? 's' : ''}</span>{/if}
        {#each pourquoi(g.needId) as message (message)}<span class="sub">{message}</span>{/each}
      </div>
      {#if g.target !== null}<div class="num">{money(g.target)}</div>{/if}
    </div>
    {#if g.target !== null}
      <BarreVersMontant nom="{g.name} : {money(g.held)} retenus{compte(g) ? ` et ${money(g.spent)} dépensés` : ''} sur {money(g.target)}" montant={g.held} sur={g.target} depense={compte(g) ? g.spent : 0} />
    {/if}
  </div>
{/each}
{#if objectifs.some((g) => compte(g))}<p class="small muted" style="margin:6px 0">La partie pleine est retenue ; la partie hachurée, déjà dépensée.</p>{/if}
{/snippet}

<ListeDuBloc {bloc} noms={['objectif d’épargne', 'objectifs d’épargne']} explication={bloc.values.note} {apres} bind:ouvert>{@render liste()}</ListeDuBloc>

<style>
  .objectif { padding-bottom: 10px; }
  .objectif .row { border-bottom: 0; padding-bottom: 2px; }
</style>
