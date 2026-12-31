<!--
  L'aperçu d'un geste sur un automatisme (D23, I10) : combien d'opérations changeront, et chacune avant et après, par
  tranches. Le même au retrait (#802), au changement de rang (#1012) et à la modification (#1013).
-->
<script lang="ts">
  import type { Ledger, OperationReclassee } from '@tirelire/core';
  import OperationsReclassees from './OperationsReclassees.svelte';

  /** Au plus ce nombre d'opérations se pose d'un coup ; les suivantes se demandent. */
  const TRANCHE = 50;
  let { operations, ledger }: { operations: OperationReclassee[]; ledger: Ledger } = $props();
  let vues = $state(TRANCHE);
  const n = $derived(operations.length);
</script>

<p class="small">{n === 0 ? 'Aucune opération ne changera.' : n === 1 ? '1 opération changera :' : `${n} opérations changeront :`}</p>
<OperationsReclassees operations={operations.slice(0, vues)} {ledger} />
{#if n > vues}
  <div class="actions"><button class="btn small" type="button" onclick={() => (vues += TRANCHE)}>Afficher {Math.min(TRANCHE, n - vues)} de plus</button></div>
{/if}
