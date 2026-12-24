<script lang="ts">
  /** Ce qu'une commande a rendu au copilote, entier et tel quel (D103, #616), sous une ligne qui l'ouvre. `donnes` : ses arguments, quand la ligne ne les montre pas en entier. */
  import type { Snippet } from 'svelte';

  let { titre, rendu, donnes, detail }: { titre: string; rendu: unknown; donnes?: string | undefined; detail?: Snippet } = $props();
  // Un rendu peut être long : il n'entre dans la page qu'ouvert.
  let ouvert = $state(false);
</script>

<details bind:open={ouvert}>
  <summary><span class="titre">{titre}{#if detail}{' '}{@render detail()}{/if}</span></summary>
  {#if ouvert}
    {#if donnes}<p class="small muted">Ce que le copilote lui a donné :</p><pre>{donnes}</pre>{/if}
    <p class="small muted">Tel que le moteur l'a rendu, et tel que le copilote l'a reçu : les montants y sont en centimes.</p>
    <pre>{JSON.stringify(rendu, null, 2)}</pre>
  {/if}
</details>

<style>
  summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; gap: 6px; font-size: 13px; }
  summary::before { content: '▸'; flex: none; }
  details[open] > summary::before { content: '▾'; }
  .titre { min-width: 0; overflow-wrap: anywhere; }
  p { margin: 0 0 4px; }
  pre { margin: 0 0 8px; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
