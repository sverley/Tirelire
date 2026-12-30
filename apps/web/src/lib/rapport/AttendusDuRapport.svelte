<!-- `missingFlows` (#629, point 5) : ce qui était attendu et n'est pas reconnu. -->
<script lang="ts">
  import { money, shortDate } from '../format';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc, gestes }: PropsDuBloc<'missingFlows'> = $props();
</script>

<ListeDuBloc {bloc} noms={['attendu', 'attendus']} compte={['attendu non reconnu', 'attendus non reconnus']}>
  {#each bloc.values.flows as f (f.flowId + f.expectedDate)}
    <div class="row">
      <div class="label"><strong>{f.name}</strong><span class="sub">attendu le {shortDate(f.expectedDate)}{f.flowAmount !== undefined ? ` · la part que retient le périmètre, sur ${money(f.flowAmount)}` : ''}</span></div>
      <div class="num">{money(f.amount)}</div>
    </div>
  {/each}
</ListeDuBloc>
<div class="actions"><button class="btn small" type="button" onclick={gestes.situation}>Ouvrir « Où j’en suis »</button></div>
