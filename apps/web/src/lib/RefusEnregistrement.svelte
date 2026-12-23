<script lang="ts">
  /**
   * Le navigateur refuse d'enregistrer (#594, principe 4, C4) : ce message reste au-dessus des onglets, sur
   * tous les écrans, tant que des modifications ne sont pas enregistrées. Il ne se masque pas ; il s'en va
   * de lui-même dès qu'un enregistrement réussit.
   */
  import { app } from './state.svelte';
  import { miseAJour } from './miseAJour.svelte';

  /**
   * Réserve la hauteur du message au bas de la page et du défilement (`app.css`). S'il paraît, ou grandit,
   * par-dessus le champ où l'on écrit, le champ remonte au-dessus de lui.
   */
  function reserver(message: HTMLElement) {
    const racine = document.documentElement;
    const mesurer = () => {
      racine.style.setProperty('--refus-hauteur', `${message.offsetHeight}px`);
      const champ = document.activeElement;
      if (champ instanceof HTMLElement && champ.matches('input, select, textarea')) champ.scrollIntoView({ block: 'nearest' });
    };
    mesurer();
    const observateur = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(mesurer);
    observateur?.observe(message);
    return {
      destroy() {
        observateur?.disconnect();
        racine.style.removeProperty('--refus-hauteur');
      },
    };
  }
</script>

<div class="refus-enregistrement" role="alert" use:reserver>
  <div class="texte">
    <strong>Vos dernières modifications ne sont pas enregistrées.</strong>
    {#if miseAJour.retenue}La nouvelle version attend : recharger maintenant les perdrait.{/if}
    Votre navigateur les refuse, et elles seront perdues si vous fermez Tirelire. Enregistrez une copie
    et, si la place manque sur votre appareil, libérez-en.
  </div>
  <div class="actions" style="margin:0">
    <button class="btn small primary" onclick={() => app.saveBackup()}>Enregistrer une copie</button>
  </div>
</div>
