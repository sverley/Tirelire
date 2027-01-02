<script lang="ts">
  import type { Snippet } from 'svelte';
  import Surimpression from './Surimpression.svelte';

  /**
   * Deux signaux ou plus (#994) : une seule ligne dit leur nombre et ouvre un panneau en surimpression, qui les montre
   * tous. Le panneau ne s'ouvre que sur ce geste ; son état ne s'enregistre pas. La ligne n'est montée que tant qu'il y
   * a au moins deux signaux : sous ce nombre, le panneau s'en va avec elle.
   */
  let {
    nombre,
    titreNomme,
    avertit,
    annonce,
    children,
  }: { nombre: number; titreNomme?: string | undefined; avertit: boolean; annonce?: 'polite' | undefined; children: Snippet } = $props();

  let ouvert = $state(false);
  let ligne: HTMLButtonElement;
</script>

<button bind:this={ligne} type="button" class="card signal signaux-ligne" class:warn={avertit} aria-haspopup="dialog" aria-live={annonce} onclick={() => (ouvert = true)}>
  <strong>{nombre} signaux{#if titreNomme}, dont «&nbsp;{titreNomme}&nbsp;»{/if}</strong>
  <span class="signaux-repere" aria-hidden="true">›</span>
</button>

<Surimpression bind:ouvert nom="signaux" titre="Signaux" retour={() => ligne}>
  {@render children()}
</Surimpression>
