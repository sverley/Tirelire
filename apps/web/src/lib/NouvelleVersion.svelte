<script lang="ts">
  /**
   * Une version plus récente attend (#142) : l'utilisateur choisit quand recharger ; rien ne se recharge de soi-même. Le
   * signal ne bloque aucun écran, et paraît aussi sur l'écran verrouillé (#909) : une protection plus récente que cette
   * version demande de la mettre à jour.
   */
  import { app } from './state.svelte';
  import { miseAJour } from './miseAJour.svelte';
</script>

{#if miseAJour.prete && !miseAJour.masquee}
  <div class="card accent" role="status" aria-live="polite">
    <div class="row">
      <div class="label">
        <strong>Une nouvelle version de Tirelire est prête</strong>
        <span class="sub">
          Rechargez pour l'utiliser : vos données restent sur cet appareil. Sinon, elle s'ouvrira la
          prochaine fois que vous ouvrirez Tirelire.
        </span>
      </div>
    </div>
    <div class="actions" style="margin:6px 0 0">
      <button class="btn small primary" onclick={() => miseAJour.recharger(() => app.ecrireMaintenant())}>Recharger</button>
      <button class="btn small" onclick={() => (miseAJour.masquee = true)}>Plus tard</button>
    </div>
  </div>
{/if}
