<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Un signal du haut de l'écran (#279) : une ligne avec son titre et son geste ; toucher le titre
   * ouvre ou ferme le détail. Ouvert ou fermé ne vit que tant que le signal est affiché : rien ne
   * s'enregistre.
   */
  let {
    avertit = true,
    annonce,
    titre,
    geste,
    detail,
  }: { avertit?: boolean; annonce?: 'polite'; titre: Snippet; geste: Snippet; detail: Snippet } = $props();

  let ouvert = $state(false);
  const id = $props.id();
</script>

<div class="card signal" class:warn={avertit} aria-live={annonce}>
  <div class="signal-ligne">
    <!-- Un vrai bouton : Entrée et Espace l'actionnent, un lecteur d'écran lit le titre et l'état. -->
    <button type="button" class="signal-titre" aria-expanded={ouvert} aria-controls={ouvert ? id : undefined} onclick={() => (ouvert = !ouvert)}>
      <span class="signal-repere" aria-hidden="true">{ouvert ? '▾' : '▸'}</span>
      <strong>{@render titre()}</strong>
    </button>
    <div class="signal-gestes">{@render geste()}</div>
  </div>
  {#if ouvert}
    <div class="signal-detail" {id}>{@render detail()}</div>
  {/if}
</div>
