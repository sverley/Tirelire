<!-- `tirelireTransfers` (#629, points 5 et 15) : une évolution depuis une date, par tirelire, jamais un solde. -->
<script lang="ts">
  import { money, shortDate } from '../format';
  import CourbeEnEscalier from '../graphiques/CourbeEnEscalier.svelte';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc }: PropsDuBloc<'tirelireTransfers'> = $props();
  const v = $derived(bloc.values);
  const n = $derived(v.unattributed);
  const explication = $derived(`Ce que vous avez mis de côté, moins ce que vous avez repris, depuis le ${shortDate(v.from)}. Le zéro est le niveau de ce jour-là, pas un compte vide : la différence n’est pas ce que la tirelire contient.`);
</script>

<ListeDuBloc {bloc} noms={['tirelire', 'tirelires']} {explication}>
  {#each v.tirelires as t (t.tirelireId)}
    <div class="tirelire" data-evolution={t.tirelireId}>
      <div class="row">
        <div class="label"><strong>{t.name}</strong><span class="sub">mis de côté {money(t.setAside)}</span><span class="sub">repris {money(t.takenBack)}</span></div>
        <div class="num" class:neg={t.difference < 0}>{money(t.difference, true)}</div>
      </div>
      {#if t.points}
        <CourbeEnEscalier nom={t.name} from={v.from} to={v.to} points={t.points.map((p) => ({ date: p.date, montant: p.cumulative }))} />
        <details class="explication">
          <summary>Chaque mouvement de « {t.name} »</summary>
          <div class="tbl"><table>
            <thead><tr><th>Date</th><th class="n">Mouvement</th><th class="n">Depuis le départ</th></tr></thead>
            <tbody>{#each [...t.points].reverse() as p (p.date)}<tr><td>{shortDate(p.date)}</td><td class="n">{money(p.change, true)}</td><td class="n">{money(p.cumulative, true)}</td></tr>{/each}</tbody>
          </table></div>
        </details>
      {/if}
    </div>
  {/each}
</ListeDuBloc>
{#if n.count}
  <div class="row" data-non-attribues>
    <div class="label">Non attribué<span class="sub">{n.count} virement{n.count > 1 ? 's' : ''} sans tirelire, en tout ou en partie : dans aucune évolution ci-dessus</span></div>
    <div class="num"><span class="cote">mis de côté {money(n.setAside)}</span> <span class="cote">repris {money(n.takenBack)}</span></div>
  </div>
{/if}

<style>
  .tirelire + .tirelire { border-top: 1px solid var(--line); margin-top: 8px; padding-top: 2px; }
  .cote { display: block; font-size: 13px; text-align: right; }
  summary { overflow-wrap: anywhere; }
</style>
