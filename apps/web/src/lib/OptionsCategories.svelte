<!--
  Les catégories offertes par une liste où l'on en choisit une (#565) : dans l'ordre et au niveau que
  le cœur leur donne, chaque sous-catégorie juste sous sa parente, un cran plus à droite, comme à
  l'écran Catégories. À défaut de `lignes`, toutes les catégories du projet. L'endroit garde ses choix
  qui ne sont pas des catégories, en tête de la liste.
-->
<script lang="ts">
  import { categoryRows, type CategoryRow } from '@tirelire/core';
  import { app } from './state.svelte';

  let { lignes }: { lignes?: CategoryRow[] } = $props();
  const offertes = $derived(lignes ?? categoryRows(app.ledger));

  /** Une liste du navigateur n'a pas de marge par choix : le cran est fait d'espaces insécables, qu'elle garde. */
  const CRAN = '\u00A0'.repeat(3);
</script>

{#each offertes as { c, level } (c.id)}<option value={c.id}>{CRAN.repeat(level - 1)}{c.name}</option>{/each}
