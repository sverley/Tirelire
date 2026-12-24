<!--
  Ce que donne un total de l'année, avant d'enregistrer (#624) : la facture moyenne, ce qu'il faut
  mettre de côté par période, et, quand le total ne se divise pas au centime, celui qui en résulte. Le
  calcul est au cœur (`readAnnualTotal`).
-->
<script lang="ts">
  import type { AnnualTotalReading, Cents } from '@tirelire/core';
  import { money } from './format';

  let { lecture, saisi }: { lecture: AnnualTotalReading; saisi: Cents | undefined } = $props();
</script>

<p class="small" style="margin:0;grid-column:1/-1">
  Soit <strong>{money(lecture.amount)}</strong> par facture en moyenne, et <strong>{money(lecture.perMonth)}</strong> à mettre de côté par période.
  {#if lecture.annualTotal !== saisi}Le montant par facture est arrondi au centime : le total enregistré est de {money(lecture.annualTotal)} par an.{/if}
</p>
