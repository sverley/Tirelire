<!--
  Ce qui manque à un bloc pour conclure, ou pour conclure en entier (#629, point 6) : la phrase du cœur, puis le
  geste qui y répond, une fois chacun. Importer et saisir s'offrent au même rang (#321).
-->
<script lang="ts">
  import type { ReportMissing } from '@tirelire/core';
  import { app } from '../state.svelte';
  import type { Gestes } from './gestes';

  let { missing, gestes }: { missing: ReportMissing[]; gestes: Gestes } = $props();
  const a = (...motifs: ReportMissing['reason'][]) => missing.some((m) => motifs.includes(m.reason));
  const aRelier = $derived(a('unattached', 'noCategory', 'noneClassified'));
  const compte = (id: string) => app.ledger.accounts.find((x) => x.id === id)?.name ?? id;
</script>

{#each missing as m, i (i)}
  <p class="small manque" data-manque={m.reason}>{m.message}</p>
  {#if m.reason === 'unknownBalance' && m.accountId}
    {@const id = m.accountId}
    <div class="actions"><button class="btn small" type="button" aria-label="Saisir le solde de « {compte(id)} »" onclick={() => gestes.solde(id)}>Saisir le solde</button></div>
  {/if}
{/each}
{#if a('completePeriods', 'toClassify') || aRelier}
  <div class="actions">
    {#if a('completePeriods')}
      <button class="btn small" type="button" onclick={gestes.importer}>Importer un relevé</button>
      <button class="btn small" type="button" onclick={gestes.saisir}>Saisir une opération</button>
    {/if}
    {#if a('toClassify')}<button class="btn small" type="button" onclick={() => gestes.nonClassees(-1)}>Classer ces dépenses</button>{/if}
    {#if aRelier}<button class="btn small" type="button" onclick={gestes.depense}>Relier une catégorie</button>{/if}
  </div>
{/if}

<style>
  .manque { margin: 8px 0 4px; overflow-wrap: anywhere; }
</style>
