<!-- `incomeSplit` (#629, point 5) : les totaux du Plan, et leur barre partagée quand la marge et chaque part s'y dessinent. -->
<script lang="ts">
  import { money, moneyClass } from '../format';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'incomeSplit'> = $props();
  const v = $derived(bloc.values);
  const parts = $derived([
    { cle: 'charges', nom: 'Charges fixes', montant: v.fixedCharges, motif: 'hachure' },
    { cle: 'dotations', nom: 'Dotations couvertes', montant: v.funded, motif: 'plein' },
    { cle: 'marge', nom: 'Marge', montant: v.margin, motif: 'creux' },
  ]);
  const barre = $derived(v.incomes > 0 && parts.every((p) => p.montant >= 0));
</script>

<div class="row"><div class="label"><strong>Revenus prévus</strong><span class="sub">{v.period.label}</span></div><div class="num">{money(v.incomes)}</div></div>
{#if barre}
  <div class="partage" role="img" aria-label="Partage des revenus prévus : {parts.map((p) => `${p.nom.toLowerCase()} ${money(p.montant)}`).join(', ')}" data-graphique>
    {#each parts.filter((p) => p.montant > 0) as p (p.cle)}<span class="trace {p.motif}" style="flex-grow:{p.montant}" title="{p.nom} : {money(p.montant)}"></span>{/each}
  </div>
{/if}
{#each parts as p (p.cle)}
  <div class="row" data-part-revenu={p.cle}>
    <div class="label">
      {#if barre}<span class="trace repere-legende {p.motif}" aria-hidden="true"></span>{/if}{p.nom}
      {#if p.cle === 'dotations'}<span class="sub">demandées : {money(v.requested)}</span>{/if}
      {#if p.cle === 'marge' && v.cushion}<span class="sub" class:neg={v.underCushion}>{v.underCushion ? 'sous la ' : ''}marge minimum de {money(v.cushion)}</span>{/if}
    </div>
    <div class={p.cle === 'marge' ? moneyClass(p.montant) : 'num'}>{money(p.montant)}</div>
  </div>
{/each}
<div class="actions"><button class="btn small" type="button" onclick={() => gestes.plan()}>Voir le Plan</button></div>

<style>
  .partage { display: flex; gap: 2px; height: 28px; margin: 10px 0; }
  .partage .trace { flex-basis: 0; min-width: 3px; }
</style>
