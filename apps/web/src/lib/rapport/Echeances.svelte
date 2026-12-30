<!--
  `upcomingDueDates` (#629, point 5 ; #1043) : par date, le nom, le montant, ce qui est retenu à la date de lecture et ce
  qui manquera, en chiffres puis en barre. « Où j'en suis » montre les mêmes lignes.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { money, shortDate } from '../format';
  import BarreVersMontant from '../graphiques/BarreVersMontant.svelte';
  import { manqueMarque, reuniEnMots } from '../graphiques/manque';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let {
    bloc,
    apres,
    ouvert = $bindable(false),
  }: {
    /** Le bloc du rapport, ou la même lecture dans « Où j'en suis ». */
    bloc: Pick<PropsDuBloc<'upcomingDueDates'>['bloc'], 'values' | 'options' | 'figure'>;
    apres?: Snippet;
    ouvert?: boolean;
  } = $props();
</script>

<ListeDuBloc {bloc} noms={['échéance', 'échéances']} {apres} bind:ouvert>
  {#each bloc.values.dueDates as d (d.needId)}
    <div class="echeance" data-echeance={d.needId}>
      <div class="row">
        <div class="label">
          <strong>{d.name}</strong>
          <span class="sub">le {shortDate(d.dueDate)}{d.tirelireName !== d.name ? ` · ${d.tirelireName}` : ''}</span>
          <span class="sub">retenu : {money(d.held)}</span>
          {#if d.shortfall > 0}<span class="sub neg">il manquera {money(d.shortfall)}</span>{/if}
        </div>
        <div class="num">{money(d.amount)}</div>
      </div>
      <BarreVersMontant nom={reuniEnMots(d.name, d.held, d.amount, d.dueDate, d.shortfall)} montant={d.held} sur={d.amount} manque={d.shortfall} />
    </div>
  {/each}
  {#if bloc.values.dueDates.some((d) => manqueMarque(d.held, d.amount, d.shortfall))}<p class="small muted" style="margin:6px 0">La partie pleine est retenue ; la partie encadrée, au bout, est ce qui manquera à la date.</p>{/if}
</ListeDuBloc>

<style>
  .echeance { padding-bottom: 10px; }
  .echeance .row { border-bottom: 0; padding-bottom: 2px; }
</style>
