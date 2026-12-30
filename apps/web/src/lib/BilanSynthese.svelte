<!--
  La synthèse en tête de « Ce qui a été dépensé » (#563) : ce qui est entré, sorti, mis de côté, repris et
  resté à classer sur la durée lue, puis, sur demande, période par période. Chaque nombre est celui de la
  lecture du cœur (`readDurationTotals`, D89) : rien ne se calcule ici.
-->
<script lang="ts">
  import { money, moneyClass, shortDate } from './format';
  import SyntheseParPeriode from './graphiques/SyntheseParPeriode.svelte';
  import type { Snippet } from 'svelte';
  import type { DurationTotals, Period, Totals } from '@tirelire/core';

  let {
    totaux,
    periods,
    attendLeClassement,
    onnonclasse,
    sousLesTotaux,
  }: { totaux: DurationTotals; periods: Period[]; attendLeClassement: boolean; onnonclasse: (sign: 1 | -1) => void; /** Donné par un bloc du rapport (#629), qui a déjà sa carte : sa durée et son graphique, sous les totaux (D110). */ sousLesTotaux?: Snippet } = $props();

  const dansUnBloc = $derived(!!sousLesTotaux);
  let detail = $state(false);
  const operations = (n: number) => `${n} opération${n > 1 ? 's' : ''}`;
  const lignes = (t: Totals) => [
    { cle: 'entrees', nom: 'Entrées', montant: t.income, classe: 'num' },
    { cle: 'sorties', nom: 'Sorties', montant: t.expense, classe: 'num' },
    { cle: 'solde', nom: 'Solde', montant: t.balance, classe: moneyClass(t.balance) },
    { cle: 'mis-de-cote', nom: 'Mis de côté', montant: t.setAside, classe: 'num' },
    { cle: 'revenu', nom: 'Repris sur ce qui a été mis de côté', montant: t.takenBack, classe: 'num' },
  ];
  const nonClasses = (t: Totals) => [
    { cle: 'non-classe-entrees', nom: 'Non classé en entrées', sign: 1 as const, ...t.unclassifiedIncome },
    { cle: 'non-classe-sorties', nom: 'Non classé en sorties', sign: -1 as const, ...t.unclassifiedExpense },
  ];
</script>

<div class:card={!dansUnBloc} data-synthese>
  {#if !dansUnBloc}<p class="small muted" style="margin:0 0 4px" data-duree>Du {shortDate(periods[0]!.start)} au {shortDate(periods.at(-1)!.end)} · {periods.length} période{periods.length > 1 ? 's' : ''}</p>{/if}
  {#if !dansUnBloc && totaux.periods.length > 1}<SyntheseParPeriode periodes={totaux.periods} />{/if}
  {#each lignes(totaux.total) as l (l.cle)}
    <div class="row" data-ligne={l.cle}>
      <div class="label">{l.nom}</div>
      <div class={l.classe}>{money(l.montant)}</div>
    </div>
  {/each}
  {#each nonClasses(totaux.total) as l (l.cle)}
    {@const attend = l.sign === -1 && attendLeClassement && l.count > 0}
    {#snippet contenu()}
      <span class="label">
        {l.nom}
        <span class="sub">{operations(l.count)}</span>
        {#if attend}<span class="sub">La comparaison au budget attend leur classement.</span>{/if}
      </span>
      <span class="num">{money(l.total)}{#if l.count > 0}<span class="muted" aria-hidden="true"> ›</span>{/if}</span>
    {/snippet}
    {#if l.count > 0}
      <button class="row" type="button" data-ligne={l.cle} data-a-classer={attend ? '' : undefined} style="width:100%;min-height:44px;border-width:0 0 1px;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit;padding:6px 0" onclick={() => onnonclasse(l.sign)}>{@render contenu()}</button>
    {:else}
      <div class="row" data-ligne={l.cle}>{@render contenu()}</div>
    {/if}
  {/each}
  {@render sousLesTotaux?.()}
  <div class="actions" style="margin:8px 0 0">
    <button class="btn small" type="button" aria-expanded={detail} onclick={() => (detail = !detail)}>{detail ? 'Masquer le détail par période' : 'Détail par période'}</button>
  </div>
  {#if detail}
    <div data-detail>
      {#each [...totaux.periods].reverse() as p (p.key)}
        <div style="margin-top:12px" data-periode={p.key}>
          <strong>{p.label}</strong>{#if p.partial}<span class="muted small" title="historique incomplet"> · partiel</span>{/if}
          {#each lignes(p) as l (l.cle)}
            <div class="row small" data-ligne={l.cle}>
              <div class="label">{l.nom}</div>
              <div class={l.classe}>{money(l.montant)}</div>
            </div>
          {/each}
          {#each nonClasses(p) as l (l.cle)}
            <div class="row small" data-ligne={l.cle}>
              <div class="label">{l.nom}<span class="sub">{operations(l.count)}</span></div>
              <div class="num">{money(l.total)}</div>
            </div>
          {/each}
        </div>
      {/each}
    </div>
  {/if}
</div>
