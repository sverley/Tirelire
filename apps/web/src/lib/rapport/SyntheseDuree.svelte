<!-- `durationTotals` (#629, point 5) : la synthèse du Bilan (#563) sur la durée du bloc, avec ses périodes en barres. -->
<script lang="ts">
  import { durationPeriods } from '@tirelire/core';
  import { app } from '../state.svelte';
  import BilanSynthese from '../BilanSynthese.svelte';
  import SyntheseParPeriode from '../graphiques/SyntheseParPeriode.svelte';
  import type { PropsDuBloc } from './affichages';
  import DureeLue from './DureeLue.svelte';

  let { bloc, gestes }: PropsDuBloc<'durationTotals'> = $props();
  const v = $derived(bloc.values);
  const periods = $derived(durationPeriods(app.ledger, app.asOf, bloc.options.periods === 'all' ? { all: true } : { periods: bloc.options.periods! }));
</script>

<!-- Les totaux d'abord (D110), puis la durée et le graphique, puis le détail. -->
<BilanSynthese totaux={v} {periods} attendLeClassement={false} onnonclasse={gestes.nonClassees}>
  {#snippet sousLesTotaux()}<DureeLue {bloc} /><SyntheseParPeriode periodes={v.periods} />{/snippet}
</BilanSynthese>
