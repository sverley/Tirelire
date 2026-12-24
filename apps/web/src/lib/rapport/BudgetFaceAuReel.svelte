<!-- `budgetComparison` (#629, point 5) : par tirelire, la moyenne en barre, la cible en repère, et le verdict en mots. -->
<script lang="ts">
  import type { TirelireComparison } from '@tirelire/core';
  import { money } from '../format';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'budgetComparison'> = $props();
  const lignes = $derived(bloc.values.tirelires);
  const haut = $derived(Math.max(1, ...lignes.filter((t) => t.gap !== undefined).flatMap((t) => [t.average, t.target])));
  const attend = $derived(bloc.missing.some((m) => m.reason === 'toClassify'));
  const pourquoi = (id: string) => bloc.missing.find((m) => m.tirelireId === id)?.message;

  function verdict(t: TirelireComparison): string {
    if (t.gap === undefined) return 'ne se compare pas';
    if (t.verdict === 'over') return `en moyenne ${money(t.gap)} au-dessus du budget`;
    if (t.verdict === 'under') return `en moyenne ${money(-t.gap)} sous le budget`;
    return `écart de ${money(t.gap, true)} : ${attend && t.gap < 0 ? 'sans conclusion tant que des dépenses restent à classer' : 'proche du budget'}`;
  }
</script>

{#each lignes as t (t.tirelireId)}
  <div class="tirelire" data-comparaison={t.tirelireId}>
    <div class="row">
      <div class="label">
        <strong>{t.name}</strong>
        <span class="sub" class:neg={t.verdict === 'over'} class:pos={t.verdict === 'under'}>{verdict(t)}</span>
        <span class="sub">cible {money(t.target)}{t.suggestion !== undefined ? ` · cible suggérée ${money(t.suggestion)}` : ''}</span>
        {#if pourquoi(t.tirelireId)}<span class="sub">{pourquoi(t.tirelireId)}</span>{/if}
      </div>
      <div class="num">{money(t.average)}</div>
    </div>
    {#if t.gap !== undefined}
      <div class="piste" role="img" aria-label="{t.name} : {money(t.average)} dépensés en moyenne, pour une cible de {money(t.target)}" data-graphique>
        {#if t.average > 0}<div class="trace plein" style="width:{(t.average / haut) * 100}%"></div>{/if}
        {#if t.target >= 0}<div class="repere trait" style="left:{(t.target / haut) * 100}%"></div>{/if}
      </div>
    {/if}
  </div>
{/each}
<p class="small muted" style="margin:6px 0">La barre est la moyenne dépensée par période ; le trait vertical, la cible.</p>
<div class="actions"><button class="btn small" type="button" onclick={gestes.depense}>Ouvrir « Ce qui a été dépensé »</button></div>

<style>
  .tirelire { padding-bottom: 10px; }
  .tirelire .row { border-bottom: 0; padding-bottom: 2px; }
  .piste { position: relative; height: 20px; padding: 4px 0; margin-right: 3px; background: linear-gradient(var(--surface-2), var(--surface-2)) center / 100% 12px no-repeat; }
  .piste .trace { height: 12px; min-width: 2px; }
  .repere { position: absolute; top: 0; bottom: 0; width: 0; }
</style>
