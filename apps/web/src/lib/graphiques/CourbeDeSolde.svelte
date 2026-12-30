<!--
  Le solde d'un compte ou d'une tirelire dans le temps, réel puis prévu, et ses chiffres en texte (#475, point 3 ; #1044) :
  la courbe que lit le cœur (`BalanceCurve`, D89), la même pour les deux (D104). Son point le plus bas, quand il est
  négatif, est le manque dit sur la ligne.
-->
<script lang="ts">
  import type { BalanceCurve, BalancePoint } from '@tirelire/core';
  import { money, shortDate } from '../format';
  import CourbeEnEscalier from './CourbeEnEscalier.svelte';

  let { nom, courbe, lecture }: { nom: string; courbe: BalanceCurve; lecture: string } = $props();

  const point = (p: BalancePoint) => ({ date: p.date, montant: p.amount });
</script>

<div data-solde-prevu={courbe.id}>
  <p class="small" style="margin:4px 0" class:neg={courbe.lowest.amount < 0}>Au plus bas du {shortDate(courbe.searched.from)} au {shortDate(courbe.searched.to)} : <span class="num">{money(courbe.lowest.amount)}</span> le {shortDate(courbe.lowest.date)}</p>
  {#if courbe.real.length}<p class="small" style="margin:4px 0" data-premier-jour>Au {shortDate(courbe.from)} : <span class="num">{money(courbe.real[0]!.amount)}</span></p>{/if}
  <CourbeEnEscalier nom="{courbe.kind === 'account' ? 'du compte' : 'de la tirelire'} « {nom} »" from={courbe.from} to={courbe.to} points={courbe.real.map(point)} solde={{ prevu: courbe.planned.map(point), lecture, bas: point(courbe.lowest) }} />
</div>
