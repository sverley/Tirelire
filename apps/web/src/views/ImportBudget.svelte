<!--
  Importer un budget (JSON) (#367) : un fichier choisi sur l'appareil, ou le texte collé. Le budget
  accepté ouvre l'assistant sur son résumé, où rien n'est enregistré avant la validation ; refusé, il
  ne change rien et l'écran dit le premier problème. Le fichier est lu sur cet appareil et n'est
  envoyé nulle part (I7). Chiffré, il s’ouvre d'abord (#905). Coller le texte est la voie sans capacité propre à une plateforme (C2).
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { filtre } from '../lib/fichierDonne.svelte';
  import FichierAOuvrir from '../lib/FichierAOuvrir.svelte';

  let texte = $state('');
  let lecture = $state(false);
  onDestroy(() => (app.refusBudget = ''));

  async function importer(lire: () => Uint8Array | Promise<Uint8Array>) {
    app.refusBudget = '';
    await app.budgetDonne.prendre(await lire());
  }

  async function choisirFichier(e: Event) {
    const input = e.target as HTMLInputElement;
    const fichier = input.files?.[0];
    if (!fichier) return;
    lecture = true;
    try {
      await importer(async () => new Uint8Array(await fichier.arrayBuffer()));
    } catch {
      app.refusBudget = 'Ce fichier ne se lit pas : choisissez un autre fichier, ou collez son texte ci-dessous.';
    } finally {
      lecture = false;
      input.value = '';
    }
  }
</script>

<h1>Importer un budget (JSON)</h1>

<p class="muted small">
  Un budget tenu ailleurs — comptes, tirelires et leurs objectifs, flux prévus, catégories,
  automatismes — se retrouve ici sans refaire l'assistant. Il arrive dans l'assistant, sur son résumé : vous le relisez, le
  corrigez si besoin, puis vous le validez. Il est lu sur cet appareil et n'est envoyé nulle part.
  Un budget que Tirelire a enregistré (<span class="num">.tirelire</span>) s’ouvre ici aussi.
</p>

{#if app.assistantPrepare}
  <div class="card warn" role="status">
    <p style="margin:0">
      <strong>L'assistant a déjà préparé des changements que vous n'avez pas validés.</strong> Importer un
      budget les remplace : ils seront perdus. Rien d'enregistré dans votre budget n'est effacé.
    </p>
  </div>
{/if}

<FichierAOuvrir donne={app.budgetDonne} />

<div class="card">
  <label class="f">
    Un fichier de votre appareil
    <input type="file" accept={filtre('.json,application/json,text/plain')} onchange={choisirFichier} />
  </label>
  {#if lecture}<p class="muted small">Lecture…</p>{/if}
</div>

<div class="card">
  <label class="f">
    Ou collez le texte du budget
    <textarea rows="8" bind:value={texte} spellcheck="false" autocapitalize="off" style="width:100%;padding:7px 8px;border:1px solid var(--line-strong);border-radius:6px;background:var(--surface);font-family:monospace;font-size:13px"></textarea>
  </label>
  <div class="actions" style="margin:6px 0 0">
    <button class="btn primary" disabled={!texte.trim()} onclick={() => importer(() => new TextEncoder().encode(texte))}>Importer ce texte</button>
  </div>
</div>

{#if app.refusBudget}
  <div class="card warn" role="alert">
    <p style="margin:0">{app.refusBudget}</p>
    <p class="small" style="margin:6px 0 0">Rien n'a changé dans vos données, et l'assistant ne s'est pas ouvert.</p>
  </div>
{/if}
