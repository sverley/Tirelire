<!-- `durationTotals` (#629, point 5) : la synthèse du Bilan (#563) sur la durée du bloc, avec ses périodes en barres. -->
<script lang="ts">
  import { durationPeriods } from '@tirelire/core';
  import { app } from '../state.svelte';
  import BilanSynthese from '../BilanSynthese.svelte';
  import SyntheseParPeriode from '../graphiques/SyntheseParPeriode.svelte';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'durationTotals'> = $props();
  const v = $derived(bloc.values);
  const periods = $derived(durationPeriods(app.ledger, app.asOf, bloc.options.periods === 'all' ? { all: true } : { periods: bloc.options.periods! }));
</script>

<SyntheseParPeriode periodes={v.periods} />
<BilanSynthese totaux={v} {periods} attendLeClassement={false} onnonclasse={gestes.nonClassees} dansUnBloc />
