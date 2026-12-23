<!--
  Ce qui couvre le manque d'un compte (#590, point 8) : chaque virement que le cœur nomme, avec sa date
  limite, puis « couvert », ou ce qui reste. Rien sans virement. Le Bilan le montre dans ses deux groupes.
-->
<script lang="ts">
  import { money, shortDate } from './format';
  import type { ShortfallCover } from '@tirelire/core';

  let { cover }: { cover: ShortfallCover | undefined } = $props();
</script>

{#if cover}
  <span class="sub" data-remede={cover.remaining ? 'partiel' : 'couvert'}>
    {cover.remaining ? 'Couvert en partie par' : 'Couvert par'}
    {#each cover.transfers as x, i (i)}{i ? ', et ' : ' '}{money(x.amount)} {x.fromPrincipal ? 'à virer' : 'à ramener'} de « {x.fromAccountName} » pour « {x.tirelireName} » avant le {shortDate(x.before)}{x.late ? ' (en retard)' : ''}{/each}.
    {#if cover.remaining}Il reste {money(cover.remaining.amount)} le {shortDate(cover.remaining.date)}.{/if}
  </span>
{/if}
