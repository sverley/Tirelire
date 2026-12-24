<!-- Les revenus prévus, partagés entre charges fixes, dotations couvertes et marge (#629, point 5 ; #475, point 1). -->
<script lang="ts">
  import { money } from '../format';
  import { partageDessinable, partsDesRevenus, type TotauxDuPlan } from './partage';

  let { totaux, legende = false }: { totaux: TotauxDuPlan; /** Quand les montants ne sont pas dits en regard de leur motif. */ legende?: boolean } = $props();
  const parts = $derived(partsDesRevenus(totaux));
</script>

{#if partageDessinable(totaux)}
  <div class="partage" role="img" aria-label="Partage des revenus prévus : {parts.map((p) => `${p.nom.toLowerCase()} ${money(p.montant)}`).join(', ')}" data-graphique>
    {#each parts.filter((p) => p.montant > 0) as p (p.cle)}<span class="trace {p.motif}" style="flex-grow:{p.montant}" title="{p.nom} : {money(p.montant)}"></span>{/each}
  </div>
  {#if legende}<p class="small legende">{#each parts as p (p.cle)}<span><span class="trace repere-legende {p.motif}" aria-hidden="true"></span>{p.nom}</span>{/each}</p>{/if}
{/if}

<style>
  .partage { display: flex; gap: 2px; height: 28px; margin: 10px 0; }
  .partage .trace { flex-basis: 0; min-width: 3px; }
  .legende { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 6px 0; }
</style>
