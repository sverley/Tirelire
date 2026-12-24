<!--
  Les opérations qu'un geste reclasse, avant et après (D23, I10) : le même aperçu pour la validation de l'assistant
  (#761) et pour le retrait d'un automatisme (#802). Le cœur les calcule ; `ledger` donne les noms.
-->
<script lang="ts">
  import type { Ledger, OperationReclassee } from '@tirelire/core';
  import { direReclassees, nommerDans } from './differenceAssistant';
  import { money, shortDate } from './format';

  let { operations, ledger }: { operations: OperationReclassee[]; ledger: Ledger } = $props();
</script>

{#each direReclassees(operations, nommerDans(ledger)) as o (o.id)}
  <div class="row">
    <div class="label">
      {o.libelle}
      <span class="sub">{shortDate(o.date)}</span>
      <span class="sub">Avant : {o.avant}</span>
      <span class="sub">Après : {o.apres}</span>
    </div>
    <div class="num">{money(o.montant)}</div>
  </div>
{/each}
