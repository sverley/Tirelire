<!-- `incomeSplit` (#629, point 5) : les totaux du Plan, et leur barre partagée quand la marge et chaque part s'y dessinent. -->
<script lang="ts">
  import { money, moneyClass } from '../format';
  import BarrePartagee from '../graphiques/BarrePartagee.svelte';
  import { partageDessinable, partsDesRevenus } from '../graphiques/partage';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'incomeSplit'> = $props();
  const v = $derived(bloc.values);
  const parts = $derived(partsDesRevenus(v));
  const barre = $derived(partageDessinable(v));
</script>

<div class="row" data-chiffre><div class="label"><strong>Revenus prévus</strong><span class="sub">{v.period.label}</span></div><div class="num">{money(v.incomes)}</div></div>
<BarrePartagee totaux={v} />
{#each parts as p (p.cle)}
  <div class="row" data-part-revenu={p.cle}>
    <div class="label">
      {#if barre}<span class="trace repere-legende {p.motif}" aria-hidden="true"></span>{/if}{p.nom}
      {#if p.cle === 'dotations'}<span class="sub">demandées : {money(v.requested)}</span>{/if}
      {#if p.cle === 'marge' && v.cushion}<span class="sub" class:neg={v.underCushion}>{v.underCushion ? 'sous le ' : ''}minimum à garder de {money(v.cushion)}</span>{/if}
    </div>
    <div class={p.cle === 'marge' ? moneyClass(p.montant) : 'num'}>{money(p.montant)}</div>
  </div>
{/each}
<div class="actions"><button class="btn small" type="button" onclick={() => gestes.plan()}>Voir le Plan</button></div>
