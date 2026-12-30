<!--
  Renommer les opérations sélectionnées (#1038) : le champ « Libellé », ouvert par le bouton de la tête du panneau, et
  « Reprendre le libellé de la banque ». Ce qui change et ce qui s'écrit est ce que rend `libeller` (D89). Pour une
  opération, « Enregistrer » ou le choix fermé écrit ; pour plusieurs, rien avant d'avoir lu l'avant et l'après (D97).
-->
<script lang="ts">
  import { labelOperations, shownLabel, type LabelChange, type OperationChoices } from '@tirelire/core';
  import { money, shortDate } from './format';
  import { app } from './state.svelte';

  let { ids, choix, texte = $bindable() }: { ids: string[]; choix: OperationChoices; texte: string | undefined } = $props();

  const n = $derived(ids.length);
  const plusieurs = $derived(n > 1);
  const nomActuel = $derived(plusieurs ? undefined : app.ledger.operations.filter((o) => o.id === ids[0]).map(shownLabel)[0]);
  const essai = $derived(texte === undefined || !choix.label.offered ? undefined : labelOperations(app.ledger, { operationIds: ids, label: texte }));
  /** Refusé quand aucune des opérations n'a de libellé à reprendre. */
  const retrait = $derived(choix.label.offered ? labelOperations(app.ledger, { operationIds: ids, label: null }) : undefined);
  /** À plusieurs : l'aperçu du retour au libellé de la banque est demandé. */
  let reprise = $state(false);
  let refus = $state('');
  let toutMontrer = $state(false);
  const PREMIERES = 8;

  $effect(() => {
    void texte;
    if (texte !== undefined) reprise = false;
  });

  function ecrire(label: string | null, vu: LabelChange) {
    const r = app.renommer({ operationIds: ids, label }, vu);
    refus = r.ok ? '' : r.message;
    if (!r.ok) return;
    texte = undefined;
    reprise = false;
  }

  function reprendre() {
    if (!retrait?.ok) return;
    refus = '';
    if (!plusieurs) return ecrire(null, retrait);
    texte = undefined;
    toutMontrer = false;
    reprise = true;
  }

  const prendreLeFocus = (champ: HTMLInputElement) => champ.focus();
  const compte = (k: number) => `${k} opération${k > 1 ? 's' : ''}`;
</script>

{#snippet apercu(r: LabelChange)}
  {@const changees = r.operations.filter((l) => l.changes)}
  <div class="card apercu-libelles" style="margin:0">
    {#each toutMontrer ? changees : changees.slice(0, PREMIERES) as l (l.operationId)}
      <div class="row" data-change={l.operationId}>
        <div class="label">
          <span class="sub">{shortDate(l.date)}</span>
          <span class="sub">Libellé de la banque : {l.bankLabel}</span>
          <span class="sub avant-apres">{l.before} → {l.after}</span>
        </div>
        <div class="num {l.amount > 0 ? 'pos' : ''}" style="white-space:nowrap">{money(l.amount)}</div>
      </div>
    {/each}
    {#if changees.length > PREMIERES && !toutMontrer}
      <button class="btn small" type="button" onclick={() => (toutMontrer = true)}>Montrer les {changees.length - PREMIERES} autres</button>
    {/if}
  </div>
  {#if r.message}<p class="small muted inchangees" style="margin:0">{r.message}</p>{/if}
{/snippet}

{#if texte !== undefined && choix.label.offered}
  <form class="renommage" onsubmit={(e) => { e.preventDefault(); if (essai?.ok) ecrire(texte!, essai); }}>
    <label class="f">Libellé <input bind:value={texte} oninput={() => (refus = '')} use:prendreLeFocus /></label>
    {#if plusieurs}
      {#if texte && essai?.ok}
        {@render apercu(essai)}
      {:else if texte && essai}
        <p class="small apercu-refuse" style="margin:0">{essai.message}</p>
      {/if}
    {:else if essai && !essai.ok && texte.trim() && texte.trim() !== nomActuel}
      <p class="small apercu-refuse" style="margin:0">{essai.message}</p>
    {/if}
    <div class="actions" style="margin:0">
      {#if !plusieurs}
        <button class="btn primary" type="submit" disabled={!essai?.ok}>Enregistrer</button>
      {:else if texte && essai?.ok}
        <button class="btn primary" type="submit">Renommer {compte(essai.count)}</button>
      {/if}
      <button class="btn" type="button" onclick={() => (texte = undefined)}>Annuler</button>
    </div>
  </form>
{/if}
{#if refus}<div class="err" role="alert">{refus}</div>{/if}
{#if !choix.label.offered && choix.label.count < n}<p class="small muted renommage-refuse">{choix.label.message}</p>{/if}
{#if retrait?.ok}
  <div class="renommage">
    <div class="actions" style="margin:0"><button class="btn small reprendre-libelle" type="button" onclick={reprendre}>Reprendre le libellé de la banque</button></div>
    {#if reprise}
      {@render apercu(retrait)}
      <div class="actions" style="margin:0">
        <button class="btn primary" type="button" onclick={() => ecrire(null, retrait)}>Reprendre pour {compte(retrait.count)}</button>
        <button class="btn" type="button" onclick={() => (reprise = false)}>Annuler</button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .renommage { display: grid; gap: 8px; margin-bottom: 10px; }
  .renommage .label { min-width: 0; overflow-wrap: anywhere; }
</style>
