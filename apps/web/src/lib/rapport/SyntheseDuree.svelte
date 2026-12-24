<!-- `durationTotals` (#629, point 5) : la synthèse du Bilan (#563) sur la durée du bloc, avec ses périodes en barres. -->
<script lang="ts">
  import { durationPeriods } from '@tirelire/core';
  import { app } from '../state.svelte';
  import BilanSynthese from '../BilanSynthese.svelte';
  import BarresParPeriode from './BarresParPeriode.svelte';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'durationTotals'> = $props();
  const v = $derived(bloc.values);
  const periods = $derived(durationPeriods(app.ledger, app.asOf, bloc.options.periods === 'all' ? { all: true } : { periods: bloc.options.periods! }));
</script>

<BarresParPeriode
  nom="Entrées, sorties et mis de côté, par période"
  series={[{ nom: 'Entrées', motif: 'plein' }, { nom: 'Sorties', motif: 'hachure' }, { nom: 'Mis de côté', motif: 'creux' }]}
  groupes={v.periods.map((p) => ({ cle: p.key, label: p.label, montants: [p.income, p.expense, p.setAside] }))}
/>
<BilanSynthese totaux={v} {periods} attendLeClassement={false} onnonclasse={gestes.nonClassees} dansUnBloc />
