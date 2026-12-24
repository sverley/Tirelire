<!--
  `goalProgress` (#734, point 12) : par besoin, ce qui est retenu sur le montant, ce qui est déjà dépensé, ce qui
  reste à réunir et la période où ce sera réuni, ou pourquoi il n'y a pas de date. Aucun geste.
-->
<script lang="ts">
  import type { GoalAdvance } from '@tirelire/core';
  import { money } from '../format';
  import type { PropsDuBloc } from './affichages';

  let { bloc }: PropsDuBloc<'goalProgress'> = $props();
  const objectifs = $derived(bloc.values.goals);
  const pourquoi = (id: string) => bloc.missing.filter((m) => m.needId === id).map((m) => m.message);
  /** Ce qui est dépensé compte dans le reste : l'option le dit, et la tirelire ne porte pas d'autre besoin. */
  const compte = (g: GoalAdvance) => bloc.options.countSpent === true && g.spent > 0 && !bloc.missing.some((m) => m.needId === g.needId && m.reason === 'sharedSpending');
  const part = (montant: number, sur: number) => Math.min(100, (Math.max(0, montant) / sur) * 100);
</script>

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
    {#if g.target !== null && g.target > 0}
      <div class="piste" role="img" aria-label="{g.name} : {money(g.held)} retenus{compte(g) ? ` et ${money(g.spent)} dépensés` : ''} sur {money(g.target)}" data-graphique>
        {#if g.held > 0}<div class="trace plein" style="width:{part(g.held, g.target)}%"></div>{/if}
        {#if compte(g)}<div class="trace hachure" style="width:{Math.min(part(g.spent, g.target), 100 - part(g.held, g.target))}%"></div>{/if}
      </div>
    {/if}
  </div>
{/each}
{#if objectifs.some((g) => compte(g))}<p class="small muted" style="margin:6px 0">La partie pleine est retenue ; la partie hachurée, déjà dépensée.</p>{/if}
<p class="small muted" style="margin:6px 0">{bloc.values.note}</p>

<style>
  .objectif { padding-bottom: 10px; }
  .objectif .row { border-bottom: 0; padding-bottom: 2px; }
  .piste { display: flex; gap: 2px; height: 12px; background: var(--surface-2); }
  .piste .trace { height: 100%; min-width: 2px; }
</style>
