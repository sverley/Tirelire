<script lang="ts">
  import { app, type View } from '../lib/state.svelte';
  import { VERSION, texteVersion } from '../lib/version';
  import { installation } from '../lib/installation.svelte';
  const items: Array<{ id: View; label: string; desc: string }> = [
    { id: 'accounts', label: 'Comptes', desc: 'Compte principal, autres comptes, soldes à régler' },
    { id: 'tirelires', label: 'Tirelires', desc: 'Vos tirelires et ce qu’elles doivent financer' },
    { id: 'categories', label: 'Catégories', desc: 'Classement des dépenses et revenus' },
    { id: 'flows', label: 'Flux prévus', desc: 'Revenus, charges fixes, échéances' },
    { id: 'importBudget', label: 'Importer un budget (JSON)', desc: 'Un fichier ou un texte : il s’ouvre dans l’assistant, pour le valider' },
    { id: 'sync', label: 'Synchronisation', desc: 'Par un relais, ou en direct d’appareil à appareil' },
    { id: 'jeux', label: 'Jeux de données', desc: 'Tenir à part un autre budget : un pot commun de vacances, une colocation' },
    { id: 'settings', label: 'Réglages', desc: 'Début de la période budgétaire, minimum à garder, sauvegarde, protection' },
    { id: 'copilot', label: 'Copilote', desc: 'Avancé et facultatif : brancher un LLM que vous avez déjà' },
  ];
</script>

<h1>Configuration</h1>

<div class="card accent">
  <div class="row">
    <div class="label">
      <strong>Construire mon budget</strong>
      <span class="sub">Quelques questions simples, et vos tirelires se créent toutes seules</span>
    </div>
    <button class="btn primary" onclick={() => app.demanderAssistant()}>Lancer</button>
  </div>
</div>

<p class="muted small">Ou modifiez directement une partie :</p>
<div class="card" style="padding:0">
  {#each items as it (it.id)}
    <button class="row" style="width:100%;border:0;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit;padding:12px 16px" onclick={() => app.go(it.id)}>
      <div class="label"><strong>{it.label}</strong><span class="sub">{it.desc}</span></div>
      <div class="muted">›</div>
    </button>
  {/each}
</div>

{#if installation.offerte}
  <!-- L'installation, tant que le navigateur la permet et qu'elle n'est pas faite (#194) : la
       proposition écartée sur l'accueil reste atteignable ici, en deux gestes depuis l'accueil. -->
  <div class="card">
    <div class="row">
      <div class="label">
        <strong>Installer Tirelire</strong>
        <span class="sub">Comme une application, depuis votre écran d'accueil ou votre bureau</span>
      </div>
      <button class="btn" onclick={() => installation.installer()}>Installer</button>
    </div>
  </div>
{/if}

<!-- La version que cette page exécute (#142) : à relier à une vérification ou un signalement. -->
<p class="muted small">{texteVersion(VERSION)}</p>
