<script lang="ts">
  /** L'adresse d'un relais et son avertissement, avant le bouton qui l'accepte (#31, points 2, 3 et 14 ; I7). */
  import { relayAddressProblem, relayWarning } from '@tirelire/core';

  let { adresse = $bindable(), saisie = $bindable(false), fixe = false }: { adresse: string; saisie?: boolean; fixe?: boolean } = $props();
  const probleme = $derived(adresse.trim() ? relayAddressProblem(adresse) : undefined);
</script>

{#if !fixe && (saisie || !adresse)}
  <label class="f">Adresse du relais <input bind:value={adresse} oninput={() => (saisie = true)} inputmode="url" autocapitalize="off" placeholder="https://maison.exemple.fr/tirelire" /></label>
{:else}
  <p class="small" style="overflow-wrap:anywhere">Adresse du relais : <strong>{adresse}</strong></p>
  {#if !fixe}<div class="actions"><button class="btn small" onclick={() => (saisie = true)}>Utiliser une autre adresse</button></div>{/if}
{/if}
{#if probleme}
  <p class="err" role="alert">{probleme}</p>
{:else}
  {#each relayWarning(adresse) as ligne (ligne)}<p class="small" style="overflow-wrap:anywhere">{ligne}</p>{/each}
{/if}
