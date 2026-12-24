<!--
  Le matelas dont dépend une charge fixe (D98, #757), sous sa ligne de l'écran Flux prévus : on l'y rattache
  ou l'en détache sur place. Une charge qui ne peut pas l'être n'offre pas le geste. Le cœur dit ce qui se
  montre et ce qui s'écrit (`readChargeBuffer`, `attachCharge`).
-->
<script lang="ts">
  import { app } from './state.svelte';
  import { attachCharge, readChargeBuffer, type PlannedFlow } from '@tirelire/core';

  let { f }: { f: PlannedFlow } = $props();
  const m = $derived(readChargeBuffer(app.ledger, f, app.asOf));
  let refus = $state('');

  function choisir(tirelireId: string) {
    const r = attachCharge(app.ledger, f.id, tirelireId || undefined);
    refus = r.ok ? '' : r.message;
    if (r.ok) app.upsert('plannedFlows', r.row);
  }
</script>

{#if m}
  <div class="small matelas-charge" data-matelas-charge={f.id}>
    {#if m.tirelires.length}
      <label class="f">Matelas
        <select value={m.tirelireId ?? ''} onchange={(e) => { choisir(e.currentTarget.value); e.currentTarget.value = m?.tirelireId ?? ''; }}>
          <option value="">Aucun</option>
          {#each m.tirelires as t (t.tirelireId)}<option value={t.tirelireId}>{t.tirelireName}</option>{/each}
        </select>
      </label>
      <span class="muted">{m.covered ? `Ce qui dépasse le montant prévu se prend sur le matelas de « ${m.tirelireName} ».` : m.tirelireId ? `« ${m.tirelireName} » n’a pas de matelas en ce moment : rien ne couvre cette charge.` : 'Aucun matelas ne couvre cette charge.'}</span>
    {:else}
      <span class="muted">Rattachée au matelas de « {m.tirelireName} », sans effet : une tirelire paie déjà cette charge.</span>
      <button class="btn small" type="button" onclick={() => choisir('')}>Détacher</button>
    {/if}
    {#if refus}<div class="err" role="alert">{refus}</div>{/if}
  </div>
{/if}

<style>
  .matelas-charge { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; margin: 4px 0 8px; }
</style>
