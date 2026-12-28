<script lang="ts">
  /** Une autre page du navigateur se sert de Tirelire (#593) : cette page le dit, et propose de continuer ici. */
  import { app } from './state.svelte';

  const autres = $derived(app.jeux.length > 1 ? app.jeux.filter((j) => j.id !== app.jeu) : []);
  /** Un seul geste à la fois : continuer ici, ou ouvrir un autre jeu. */
  const occupe = $derived(app.priseEnCours || app.changementsDeJeu > 0);
  let refus = $state('');
  /** Se servir ici d'un autre jeu de données, pendant que l'autre page garde celui-ci (#299). */
  async function ouvrir(id: string) {
    refus = '';
    try {
      await app.ouvrirJeu(id);
    } catch (err) {
      refus = err instanceof Error ? err.message : String(err);
    }
  }
</script>

{#snippet ceQuiManque()}
  {#if app.copieGardee}
    <!-- Ce que le navigateur avait refusé d'enregistrer avant que la main ne passe (#594) : une copie reste possible. -->
    <p>
      <strong>Vos dernières modifications ici ne sont pas enregistrées</strong> : votre navigateur les a
      refusées avant que Tirelire ne serve ailleurs. Elles ne sont plus que dans cette page, et seront
      perdues si vous la fermez. Pour les garder, enregistrez-en une copie{app.sansChiffrement ? ', qui ne sera pas chiffrée' : ''}.
    </p>
    <div class="actions">
      <button class="btn primary" onclick={() => app.saveBackup()}>Enregistrer une copie</button>
    </div>
  {:else if app.saisiesNonEnregistrees}
    <p>
      <strong>Vos dernières saisies ici n'ont pas été enregistrées</strong> : Tirelire a été utilisé
      ailleurs entre-temps. Ce qui a été enregistré ailleurs est intact ; il vous faudra ressaisir ce qui manque.
    </p>
  {/if}
{/snippet}

{#if app.effaceAilleurs}
  <!-- Tout ce que cette page tenait a été effacé de l'appareil, depuis l'écran verrouillé d'une autre (#909). -->
  <div class="card warn" role="alert">
    <h2 style="margin-top:0">Ces données ont été effacées de cet appareil</h2>
    <p>Une autre page de Tirelire vient de les effacer : rien ne s’enregistre plus ici.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => window.location.reload()}>Repartir</button></div>
  </div>
{:else if app.retireeAilleurs}
  <div class="card warn" role="alert">
    <h2 style="margin-top:0">Vos données ne sont plus chiffrées sur cet appareil</h2>
    <p>Une autre page de Tirelire vient d’en retirer le chiffrement. Elles sont toujours là, et s’ouvrent sans passkey ni code.</p>
    {@render ceQuiManque()}
    <div class="actions" style="margin-bottom:0"><button class="btn" class:primary={!app.copieGardee} onclick={() => window.location.reload()}>Ouvrir Tirelire</button></div>
  </div>
{:else}
<div class="card warn" role="alert">
  <h2 style="margin-top:0">Tirelire est déjà ouvert ailleurs dans ce navigateur</h2>
  {#if app.nomDuJeu}<p>Une autre page se sert de votre jeu de données « {app.nomDuJeu} ».</p>{/if}
  {@render ceQuiManque()}
  <p>
    On ne s'en sert qu'à un endroit à la fois, pour qu'aucune saisie ne se perde. Continuez dans l'autre
    onglet, l'autre fenêtre ou l'application installée, ou bien ici.
  </p>
  <p class="small">
    Si vous continuez ici, vous retrouverez tout ce qui est enregistré. Ce qui ne l'est pas encore
    ailleurs — un formulaire ouvert, un assistant que vous n'avez pas validé — sera abandonné.
    {#if app.copieGardee}<strong>Les modifications non enregistrées de cette page seront abandonnées aussi.</strong>{/if}
  </p>
  <div class="actions" style="margin-bottom:0">
    <button class="btn" class:primary={!app.copieGardee} disabled={occupe} onclick={() => app.utiliserIci()}>Utiliser Tirelire ici</button>
  </div>
  {#if autres.length}
    <p>Ou ouvrez ici un autre de vos jeux de données : les deux pages servent alors en même temps.</p>
    <div class="actions" style="margin-bottom:0">
      {#each autres as j (j.id)}<button class="btn" disabled={occupe} onclick={() => ouvrir(j.id)}>Ouvrir « {j.nom} »</button>{/each}
    </div>
    {#if refus}<p class="err" role="alert">{refus}</p>{/if}
  {/if}
</div>
{/if}
