<!--
  Le journal des échanges avec Enable Banking (#1092), replié en bas de l'écran de la banque. « Copier » copie ce qui se
  lit, caractère pour caractère ; sans presse-papiers, le geste le dit et sélectionne le texte (C2). Rien d'autre ne le sort d'ici.
-->
<script lang="ts">
  import { BANK_LOG_ABOUT, BANK_LOG_EMPTY, clearBankLog } from '@tirelire/core';
  import { onMount } from 'svelte';
  import { montrerLaCible } from './actions';
  import { copierTexte } from './consigneOrdre';
  import { app } from './state.svelte';

  const journal = $derived(app.banque.journal);
  let dit = $state('');
  let texte = $state<HTMLElement | undefined>(undefined);

  /** « Voir le journal », depuis l'aperçu d'une lecture (#1099) : déplié, et à l'écran. */
  let ouvert = $state(app.banque.prendreADeplier('journal'));
  onMount(() => void (ouvert && montrerLaCible('data-journal-de-la-banque', '', 'summary')));

  async function copier() {
    if (await copierTexte(journal)) return void (dit = 'Journal copié.');
    dit = 'Rien n’a été copié : le journal est sélectionné, copiez-le à la main.';
    if (texte) window.getSelection()?.selectAllChildren(texte);
  }
  async function effacer() {
    clearBankLog(app.store);
    dit = (await app.garderLaBanque()) ? 'Journal effacé.' : 'Votre appareil refuse d’enregistrer cet effacement : le journal reviendrait si vous fermiez Tirelire maintenant. Si la place manque, libérez-en.';
  }
</script>

<details data-journal-de-la-banque="" bind:open={ouvert}>
  <summary class="small">Journal des échanges avec Enable Banking</summary>
  <p class="small muted">{BANK_LOG_ABOUT}</p>
  {#if journal}
    <div class="actions">
      <button class="btn small" type="button" onclick={copier}>Copier</button>
      <button class="btn small" type="button" onclick={effacer}>Effacer</button>
    </div>
  {:else}
    <p class="small">{BANK_LOG_EMPTY}</p>
  {/if}
  {#if dit}<p class="small" role="status">{dit}</p>{/if}
  {#if journal}<pre bind:this={texte}>{journal}</pre>{/if}
</details>

<style>
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  p { margin: 4px 0; }
  pre { margin: 0 0 8px; font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
</style>
