<script lang="ts">
  /**
   * Une proposition du copilote (D103, #616), dans les mots de l'application : chaque ligne, chaque colonne qui
   * change, avant et après. « Valider » écrit exactement cela, ou rien ; « Refuser » n'écrit rien (I10).
   */
  import { app } from './state.svelte';
  import type { PropositionMontree } from './conversation.svelte';
  import type { LigneDite } from './enMots';
  import RenduTelQuel from './RenduTelQuel.svelte';

  let { proposition: p }: { proposition: PropositionMontree } = $props();

  /** Au-delà, les lignes se déplient. */
  const MONTREES = 10;
  const n = $derived(p.lignes.length);
  const nombre = $derived(`${n} ligne${n > 1 ? 's' : ''}`);
  const occupe = $derived(!!app.conversation.enCours);
</script>

{#snippet ligne(l: LigneDite)}
  <li>
    <div><strong>{l.quoi} « {l.nom} »</strong> <span class="sort">ligne {l.sort}{l.sort.startsWith('créée') ? ' (rien avant)' : ''}</span></div>
    {#each l.colonnes as c, i (i)}
      <div class="colonne">
        <span class="nom">{c.nom}</span>
        {#if l.sort.startsWith('créée')}
          <span class="valeur">{c.apres}</span>
        {:else}
          <span class="valeur">avant : {c.avant}</span>
          <span class="valeur">après : <strong>{c.apres}</strong></span>
        {/if}
      </div>
    {:else}
      {#if l.sort === 'modifiée'}<div class="colonne">Récrite avec les mêmes valeurs.</div>{/if}
    {/each}
  </li>
{/snippet}

<section class="card proposition" class:accent={p.etat === 'attente'} aria-label="Proposition du copilote" data-proposition={p.etat}>
  <h3>Le copilote propose</h3>
  <ul>{#each p.lignes.slice(0, MONTREES) as l, i (i)}{@render ligne(l)}{/each}</ul>
  {#if n > MONTREES}
    <details>
      <summary>Voir {n - MONTREES > 1 ? `les ${n - MONTREES} lignes suivantes` : 'la ligne suivante'}</summary>
      <ul>{#each p.lignes.slice(MONTREES) as l, i (i)}{@render ligne(l)}{/each}</ul>
    </details>
  {/if}
  {#if p.reste}
    <RenduTelQuel titre="Ce que la commande rend en plus de ces lignes" rendu={p.reste} />
  {/if}

  {#if p.etat === 'attente'}
    <p class="small" style="margin-bottom:0">
      Rien n'est écrit : cette proposition compte {nombre}.
      {#if occupe}Vous pourrez y répondre quand la réponse sera finie.{/if}
    </p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" disabled={occupe} onclick={() => app.conversation.valider(p)}>Valider</button>
      <button class="btn" disabled={occupe} onclick={() => app.conversation.refuser(p)}>Refuser</button>
    </div>
  {:else}
    <div role="status">
      {#if p.etat === 'ecrite'}
        <p><strong>Proposition écrite</strong> ({nombre}) : elle se voit dans vos écrans, et s'y modifie comme le reste.</p>
        {#each p.ordres as nom, i (i)}
          <p>Vous aviez choisi de garder l'ordre permanent « {nom} » tel quel. Ce changement met fin à ce choix : le Plan peut de nouveau proposer de l'ajuster.</p>
        {/each}
      {:else if p.etat === 'nonEcrite'}
        <p><strong>Proposition non écrite.</strong> {p.raison}</p>
      {:else if p.etat === 'refusee'}
        <p><strong>Proposition refusée</strong> : rien n'a été écrit.</p>
      {:else}
        <p><strong>Proposition remplacée</strong> par une plus récente : elle ne se valide plus, et rien n'en a été écrit.</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  h3 { margin: 0 0 6px; font-size: 15px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 8px 0; border-top: 1px dashed var(--line); overflow-wrap: anywhere; }
  li:first-child { border-top: 0; }
  .sort { font-size: 13px; color: var(--muted); }
  .colonne { margin-top: 4px; font-size: 14px; }
  .colonne .nom { display: block; font-size: 13px; color: var(--muted); }
  .colonne .valeur { display: block; }
  summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
  [role='status'] p { margin: 8px 0 0; overflow-wrap: anywhere; }
</style>
