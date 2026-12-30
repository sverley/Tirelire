<!-- Le total de l'année au Plan (#757, point 3) : les charges qu'un matelas couvre, ce que les matelas y ajoutent, et l'ensemble. Lu au cœur (`readBuffers`) ; absent sans matelas. -->
<script lang="ts">
  import { app } from './state.svelte';
  import { money } from './format';
  import { readBuffers } from '@tirelire/core';

  /** La date où l'on lit la période regardée. */
  let { date }: { date: string } = $props();
  const lus = $derived(readBuffers(app.ledger, date));
</script>

{#if lus.buffers.length}
  <h2>L’année des charges qui ont un matelas</h2>
  <div class="card" data-annee-matelas>
    <div class="row ensemble"><div class="label">Ensemble</div><div class="num">{money(lus.year.total)}</div></div>
    <div class="row"><div class="label">Charges</div><div class="num">{money(lus.year.charges)}</div></div>
    <div class="row"><div class="label">Matelas{#if lus.buffers.some((b) => b.stopped)}<span class="sub">une part arrêtée n’y met rien</span>{/if}</div><div class="num">{money(lus.year.buffer)}</div></div>
  </div>
{/if}

<style>
  .ensemble { font-weight: 600; }
</style>
