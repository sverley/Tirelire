<!-- `adjustments` (#629, point 5) : chaque point d'« À ajuster » qui touche les montants du budget, avec son message. -->
<script lang="ts">
  import { money, shortDate } from '../format';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc, gestes }: PropsDuBloc<'adjustments'> = $props();
  const v = $derived(bloc.values);
  const points = $derived([
    ...v.dueDates.map((x) => ({ genre: 'dueDates', message: x.message, repondu: !!x.answer })),
    ...v.shortfalls.map((x) => ({ genre: 'shortfalls', message: `${x.kind === 'account' ? 'Le compte' : 'La tirelire'} « ${x.name} » : solde prévu de ${money(x.amount)} le ${shortDate(x.date)}${x.recurs ? `, et de nouveau en manque dans ${x.recurs === 1 ? 'une autre période' : `${x.recurs} autres périodes`}` : ''}.`, repondu: false })),
    ...v.awaitingReserves.map((x) => ({ genre: 'awaitingReserves', message: x.message, repondu: false })),
    ...v.lifestyle.map((x) => ({ genre: 'lifestyle', message: x.message, repondu: false })),
    ...v.proposals.map((x) => ({ genre: 'proposals', message: x.message, repondu: !!x.answer })),
    ...v.warnings.map((x) => ({ genre: 'warnings', message: `${x.message} · ${x.period.label}`, repondu: false })),
  ]);
</script>

<ListeDuBloc {bloc} noms={['point', 'points']}>
  {#each points as p, i (i)}
    <div class="row" data-ajustement={p.genre}><div class="label">{p.message}{#if p.repondu}<span class="sub">Vous y avez déjà répondu.</span>{/if}</div></div>
  {/each}
</ListeDuBloc>
<div class="actions"><button class="btn small" type="button" onclick={gestes.aAjuster}>Ouvrir « À ajuster »</button></div>
