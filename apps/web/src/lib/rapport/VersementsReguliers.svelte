<!-- `regularTransfers` (#629, point 5) : par destination, le total et une barre par période ; les chiffres dépliés. -->
<script lang="ts">
  import { money } from '../format';
  import BarresParPeriode from '../graphiques/BarresParPeriode.svelte';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc }: PropsDuBloc<'regularTransfers'> = $props();
</script>

<ListeDuBloc {bloc} noms={['destination', 'destinations']}>
  {#each bloc.values.destinations as d ('tirelireId' in d ? `t:${d.tirelireId}` : `a:${d.accountId}`)}
    <div class="destination" data-destination={'tirelireId' in d ? d.tirelireId : d.accountId}>
      <div class="row">
        <div class="label"><strong>{d.name}</strong><span class="sub">{'tirelireId' in d ? 'tirelire' : 'compte, sans tirelire'} · versé sur la durée, reprises non déduites</span></div>
        <div class="num">{money(d.total)}</div>
      </div>
      <BarresParPeriode nom="Versements réguliers vers « {d.name} », par période" series={[{ nom: 'Versé', motif: 'plein' }]} groupes={d.periods.map((p) => ({ cle: p.key, label: p.label, montants: [p.amount] }))} />
      <details class="explication">
        <summary>Chaque période de « {d.name} »</summary>
        <div class="tbl"><table>
          <thead><tr><th>Période</th><th class="n">Versé</th></tr></thead>
          <tbody>{#each [...d.periods].reverse() as p (p.key)}<tr><td>{p.label}</td><td class="n">{money(p.amount)}</td></tr>{/each}</tbody>
        </table></div>
      </details>
    </div>
  {/each}
</ListeDuBloc>

<style>
  .destination + .destination { border-top: 1px solid var(--line); margin-top: 8px; padding-top: 2px; }
  summary { overflow-wrap: anywhere; }
</style>
