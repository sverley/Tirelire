<script lang="ts">
  /** Une autre page du navigateur se sert de Tirelire (#593) : cette page le dit, et propose de continuer ici. */
  import { app } from './state.svelte';
</script>

<div class="card warn" role="alert">
  <h2 style="margin-top:0">Tirelire est déjà ouvert ailleurs dans ce navigateur</h2>
  {#if app.saisiesNonEnregistrees}
    <p>
      <strong>Vos dernières saisies ici n'ont pas été enregistrées</strong> : Tirelire a été utilisé
      ailleurs entre-temps. Ce qui a été enregistré ailleurs est intact ; il vous faudra ressaisir ce qui manque.
    </p>
  {/if}
  <p>
    On ne s'en sert qu'à un endroit à la fois, pour qu'aucune saisie ne se perde. Continuez dans l'autre
    onglet, l'autre fenêtre ou l'application installée, ou bien ici.
  </p>
  <p class="small">
    Si vous continuez ici, vous retrouverez tout ce qui est enregistré. Ce qui ne l'est pas encore
    ailleurs — un formulaire ouvert, un assistant que vous n'avez pas validé — sera abandonné.
  </p>
  <div class="actions" style="margin-bottom:0">
    <button class="btn primary" disabled={app.priseEnCours} onclick={() => app.utiliserIci()}>Utiliser Tirelire ici</button>
  </div>
</div>
