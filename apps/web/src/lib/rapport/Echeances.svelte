<!-- `upcomingDueDates` (#629, point 5) : par date, le nom, le montant et ce qui est retenu. -->
<script lang="ts">
  import { money, shortDate } from '../format';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc }: PropsDuBloc<'upcomingDueDates'> = $props();
</script>

<ListeDuBloc {bloc} noms={['échéance', 'échéances']}>
  {#each bloc.values.dueDates as d (d.needId)}
    <div class="row">
      <div class="label">
        <strong>{d.name}</strong>
        <span class="sub">le {shortDate(d.dueDate)}{d.tirelireName !== d.name ? ` · ${d.tirelireName}` : ''}</span>
        {#if d.held !== null}<span class="sub">retenu : {money(d.held)}</span>{/if}
      </div>
      <div class="num">{money(d.amount)}</div>
    </div>
  {/each}
</ListeDuBloc>
