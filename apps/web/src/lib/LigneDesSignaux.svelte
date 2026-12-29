<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { app } from './state.svelte';

  /**
   * Deux signaux ou plus (#994) : une seule ligne dit leur nombre et ouvre un panneau en surimpression, qui les montre
   * tous. Le panneau ne s'ouvre que sur ce geste ; son état ne s'enregistre pas. La ligne n'est montée que tant qu'il y
   * a au moins deux signaux : sous ce nombre, le panneau s'en va avec elle.
   */
  let {
    nombre,
    titreNomme,
    avertit,
    annonce,
    children,
  }: { nombre: number; titreNomme?: string | undefined; avertit: boolean; annonce?: 'polite' | undefined; children: Snippet } = $props();

  let ouvert = $state(false);
  let ligne: HTMLButtonElement;
  const id = $props.id();

  // L'écran affiché change, ou l'application se verrouille : le panneau se ferme.
  $effect(() => {
    void app.view;
    void app.verrouillee;
    ouvert = false;
  });

  /** « Fermer », Échap ou un toucher hors du panneau : le clavier revient à la ligne. */
  async function fermer() {
    ouvert = false;
    await tick();
    ligne.focus({ preventScroll: true });
  }

  /** En surimpression : la boîte de dialogue modale du navigateur, qui met le reste de la page hors d'atteinte. */
  function surimpression(boite: HTMLDialogElement) {
    if (boite.showModal) boite.showModal();
    else boite.setAttribute('open', '');
    boite.querySelector<HTMLElement>('button')?.focus();
  }

  const ATTEIGNABLES = 'button:not(:disabled), [href], input:not(:disabled), select, textarea';

  /** Échap ferme ; la tabulation tourne dans le panneau sans en sortir. */
  function auClavier(e: KeyboardEvent & { currentTarget: HTMLDialogElement }) {
    if (e.key === 'Escape') {
      e.preventDefault();
      void fermer();
    } else if (e.key === 'Tab') {
      const cibles = [...e.currentTarget.querySelectorAll<HTMLElement>(ATTEIGNABLES)];
      const bout = e.shiftKey ? cibles[0] : cibles.at(-1);
      if (document.activeElement !== bout && e.currentTarget.contains(document.activeElement)) return;
      e.preventDefault();
      cibles.at(e.shiftKey ? -1 : 0)?.focus();
    }
  }
</script>

<button bind:this={ligne} type="button" class="card signal signaux-ligne" class:warn={avertit} aria-haspopup="dialog" aria-live={annonce} onclick={() => (ouvert = true)}>
  <strong>{nombre} signaux{#if titreNomme}, dont «&nbsp;{titreNomme}&nbsp;»{/if}</strong>
  <span class="signaux-repere" aria-hidden="true">›</span>
</button>

{#if ouvert}
  <!-- Le toucher hors du panneau tombe sur la boîte elle-même : tout son contenu est dans ses deux blocs. -->
  <dialog
    class="signaux-panneau"
    aria-labelledby={id}
    use:surimpression
    onkeydown={auClavier}
    onclick={(e) => e.target === e.currentTarget && fermer()}
    oncancel={(e) => (e.preventDefault(), fermer())}
    onclose={() => (ouvert = false)}
  >
    <div class="signaux-tete">
      <h2 {id}>Signaux</h2>
      <button type="button" class="btn small" onclick={fermer}>Fermer</button>
    </div>
    <div class="signaux-corps">{@render children()}</div>
  </dialog>
{/if}
