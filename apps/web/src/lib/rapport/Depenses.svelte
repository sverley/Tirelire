<!--
  `categorySpending` (#629, point 5) : la part non classée d'abord, puis les catégories de la plus forte moyenne à
  la plus faible, les suivantes repliées au-delà de huit. Une moyenne négative — plus de remboursements que de
  dépenses — reste en chiffres. Les sous-catégories suivent leur catégorie, en retrait, dans l'ordre du cœur (#566) :
  seules les catégories de premier niveau se trient par moyenne ; le repli compte les lignes.
-->
<script lang="ts">
  import { money } from '../format';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'categorySpending'> = $props();
  const PREMIERES = 8;
  const v = $derived(bloc.values);
  type Ligne = (typeof v.categories)[number];
  /** Chaque catégorie de premier niveau avec ce que le cœur range sous elle. */
  const groupes = $derived(
    v.categories
      .reduce<Ligne[][]>((faits, c) => {
        if (c.level === 1) faits.push([c]);
        else faits.at(-1)!.push(c);
        return faits;
      }, [])
      .sort((a, b) => b[0]!.average - a[0]!.average),
  );
  const rangees = $derived(groupes.flat());
  const haut = $derived(Math.max(0, ...rangees.map((c) => c.average)));
  /** La ligne « sans sous-catégorie » partage l'identifiant de sa catégorie. */
  const cle = (c: Ligne) => `${c.categoryId}|${c.withoutSubcategory ?? ''}`;
</script>

{#snippet lignes(categories: Ligne[])}
  {#each categories as c (cle(c))}
    <div class="categorie" data-categorie={c.categoryId} data-niveau={c.level} style:--crans={c.level - 1}>
      <div class="row">
        <div class="label">{c.name}<span class="sub">total {money(c.total)}</span></div>
        <div class="num">{money(c.average)}<span class="sub">par période</span></div>
      </div>
      {#if c.average > 0}<div class="piste" role="img" aria-label="{c.name} : {money(c.average)} par période en moyenne" data-graphique><div class="trace plein" style="width:{(c.average / haut) * 100}%"></div></div>{/if}
    </div>
  {/each}
{/snippet}

{#if v.unclassified.count}
  <div class="row" data-non-classe>
    <div class="label"><strong>Non classé</strong><span class="sub">{v.unclassified.count} opération{v.unclassified.count > 1 ? 's' : ''} en sorties : les autres montants sont donc des minimums</span></div>
    <div class="num">{money(v.unclassified.total)}</div>
  </div>
  <div class="actions"><button class="btn small" type="button" onclick={() => gestes.nonClassees(-1)}>Classer ces opérations</button></div>
{/if}
{@render lignes(rangees.slice(0, PREMIERES))}
{#if rangees.length > PREMIERES}
  <details class="explication">
    <summary>{rangees.length === PREMIERES + 1 ? 'La catégorie suivante' : `Les ${rangees.length - PREMIERES} catégories suivantes`}</summary>
    {@render lignes(rangees.slice(PREMIERES))}
  </details>
{/if}
{#if rangees.length}
  <details class="explication">
    <summary>Chaque période, catégorie par catégorie</summary>
    <div class="tbl"><table>
      <thead><tr><th>Catégorie</th>{#each [...rangees[0]!.periods].reverse() as p (p.key)}<th class="n">{p.label}{#if p.partial}<br />partiel{/if}</th>{/each}</tr></thead>
      <tbody>{#each rangees as c (cle(c))}<tr><td style:--crans={c.level - 1}>{c.name}</td>{#each [...c.periods].reverse() as p (p.key)}<td class="n">{money(p.spent)}</td>{/each}</tr>{/each}</tbody>
    </table></div>
  </details>
{/if}
<div class="actions"><button class="btn small" type="button" onclick={gestes.depense}>Ouvrir « Ce qui a été dépensé »</button></div>

<style>
  .categorie { padding-left: calc(min(var(--crans, 0), 3) * 20px); }
  td:first-child { text-indent: calc(min(var(--crans, 0), 3) * 12px); }
  .categorie { padding-bottom: 8px; }
  .categorie .row { border-bottom: 0; padding-bottom: 2px; }
  .num .sub { display: block; font-family: var(--sans); font-size: 12px; color: var(--muted); text-align: right; }
  .piste { height: 12px; }
  .piste .trace { height: 100%; min-width: 2px; }
</style>
