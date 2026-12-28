<script lang="ts">
  /** Les données viennent d'un fichier en clair (#905) : dit une fois, sans rien bloquer. */
  import { app } from './state.svelte';

  async function copier() {
    if (await app.saveBackup()) app.fichierEnClair = false;
  }
</script>

<div class="card warn" role="status">
  <p style="margin-top:0"><strong>Le fichier que vous venez d’ouvrir n’est pas chiffré</strong> : qui l’a peut lire vos comptes. Tirelire ne peut pas l’effacer : faites-le vous-même si vous n’en avez plus besoin. Vous pouvez en garder une copie chiffrée à la place.</p>
  <div class="actions" style="margin-bottom:0">
    <button class="btn small primary" onclick={copier}>Enregistrer une copie chiffrée</button>
    <button class="btn small" onclick={() => (app.fichierEnClair = false)}>J’ai vu</button>
  </div>
</div>
