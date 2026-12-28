<script lang="ts">
  /** Ce qu'une réception vient d'apporter d'un LLM (#926, I10) : combien de lignes, celles qui sont écartées, et de quoi voir lesquelles, jusqu'à « J'ai vu ». */
  import { llmReceiptText, llmSetAsideText } from '@tirelire/core';
  import { app } from './state.svelte';
</script>

{#if app.llmRecu.receipts.length || app.llmRecu.setAside}
  <section class="card warn" aria-label="Changé par un LLM">
    {#each app.llmRecu.receipts as r (r.id)}
      <p style="margin-top:0;overflow-wrap:anywhere" role="status"><strong>{llmReceiptText(r)}</strong></p>
      <div class="actions"><button class="btn small" aria-label={`Voir ce que ${r.name || 'ce LLM'} a changé`} onclick={() => (app.llmAMontrer = r.id)}>Voir ce qu’il a changé</button></div>
    {/each}
    {#if app.llmRecu.setAside}<p class="small" role="status">{llmSetAsideText(app.llmRecu.setAside)}</p>{/if}
    <div class="actions" style="margin-bottom:0"><button class="btn small" onclick={() => app.dismissLlm()}>J’ai vu</button></div>
  </section>
{/if}
