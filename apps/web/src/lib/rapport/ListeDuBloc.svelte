<!--
  La liste d'un bloc du rapport sous son chiffre (D110) : le nombre de ses lignes et leur total, lus au cœur, puis la
  durée lue et l'explication, puis les lignes, repliées quand la liste est longue. Une liste d'une ligne n'a pas de
  chiffre à part : sa ligne passe d'abord. Un repli s'ouvre fermé. « Où j'en suis » montre ses listes de la même
  façon (#1030), avec un repli dont l'écran garde l'état.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { ListFigure, ReportBlock } from '@tirelire/core';
  import { chiffreEnMots, poignee } from './chiffre';
  import DureeLue from './DureeLue.svelte';

  let {
    bloc,
    noms,
    compte = noms,
    chiffre,
    explication,
    repli = true,
    texte,
    apres,
    ouvert = $bindable(false),
    children,
  }: {
    bloc: { figure?: ListFigure; options: ReportBlock['options']; values: object };
    /** Une ligne et des lignes, telles que la poignée les nomme. */
    noms: readonly [string, string];
    /** Ce que le chiffre compte, quand ce n'est pas le nom des lignes. */
    compte?: readonly [string, string];
    /** Le chiffre d'un bloc qui le dit autrement. */
    chiffre?: Snippet;
    /** Ce qui explique comment le chiffre se lit : replié. */
    explication?: string;
    /** Faux : l'affichage replie ses lignes lui-même. */
    repli?: boolean;
    /** Le chiffre en mots, quand ce n'est pas celui de `chiffreEnMots`. */
    texte?: string;
    /** Une phrase qui reste visible après le chiffre ; après la ligne, quand la liste n'en a qu'une. */
    apres?: Snippet | undefined;
    /** Le repli est ouvert. */
    ouvert?: boolean;
    children: Snippet;
  } = $props();
  const f = $derived(bloc.figure!);
  const enTete = $derived(!!chiffre || f.lines > 1);
</script>

{#snippet lecture()}
  <DureeLue {bloc} />
  {@render apres?.()}
  {#if explication}
    <details class="explication" data-explication>
      <summary>Comment lire ce chiffre</summary>
      <p class="small">{explication}</p>
    </details>
  {/if}
{/snippet}

{#if enTete}
  {#if chiffre}{@render chiffre()}{:else}<p class="chiffre" data-chiffre>{texte ?? chiffreEnMots(f, compte)}</p>{/if}
  {@render lecture()}
{/if}
{#if repli && f.long}
  <details class="explication" data-repli bind:open={ouvert}>
    <summary>{poignee(f.lines, noms)}</summary>
    {@render children()}
  </details>
{:else}
  {@render children()}
{/if}
{#if !enTete}{@render lecture()}{/if}

<style>
  .chiffre { margin: 4px 0; font-weight: 600; overflow-wrap: anywhere; }
</style>
