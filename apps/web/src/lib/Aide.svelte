<script lang="ts">
  import type { Snippet } from 'svelte';
  import Surimpression from './Surimpression.svelte';

  /**
   * L'aide (#1063, D111) : son repère « ? », à la suite du titre ou du libellé qu'il explique, et le panneau qu'il
   * ouvre par-dessus la page. L'aide porte un texte et, s'il y a lieu, « Pour aller plus loin » ; aucun geste que
   * « Fermer ».
   */
  let { titre, children, plus }: { titre: string; children: Snippet; plus?: Snippet } = $props();

  let ouvert = $state(false);
  let repere: HTMLButtonElement;
</script>

<button bind:this={repere} type="button" class="aide-repere" aria-label="Aide : {titre}" aria-haspopup="dialog" onclick={() => (ouvert = true)}>?</button>

<Surimpression bind:ouvert nom="aide" {titre} retour={() => repere}>
  {@render children()}
  {#if plus}
    <h3>Pour aller plus loin</h3>
    {@render plus()}
  {/if}
</Surimpression>
