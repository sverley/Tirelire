<!--
  Les avertissements du budget (#548), au Plan et au résumé de l'assistant : la phrase de chacun, ce qu'il manque ou
  ce que les revenus ne couvrent pas, et, s'il en a un, le geste qui mène à ce qui le corrige. Il ne force rien (I10).
-->
<script lang="ts">
  import type { PlanWarningAlert } from '@tirelire/core';
  import { money } from './format';
  import type { GesteDAvertissement } from './avertissements';

  let { avertissements, geste }: { avertissements: PlanWarningAlert[]; geste?: ((a: PlanWarningAlert) => GesteDAvertissement | undefined) | undefined } = $props();
</script>

{#if avertissements.length}
  <div class="warnings">
    {#each avertissements as a}
      {@const g = geste?.(a)}
      <div class="avertissement" data-avertissement={a.code}>
        <span class="texte">{a.message}</span>
        {#if a.code === 'negativeMargin'}<span class="montant num neg">il manque {money(a.missing)}</span>{/if}
        {#if a.code === 'unfunded' || a.code === 'reduced'}<span class="montant num neg">{money(a.uncovered)} non couverts</span>{/if}
        {#if g}<button class="btn small" type="button" aria-label={g.nom} onclick={g.aller}>{g.texte}</button>{/if}
      </div>
    {/each}
  </div>
{/if}
