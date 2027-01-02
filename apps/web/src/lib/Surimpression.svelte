<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { app } from './state.svelte';

  /**
   * Le panneau qui s'ouvre par-dessus la page (#1063, D111) : celui de l'aide et celui de la ligne des signaux (#994).
   * Une boîte de dialogue modale, qui porte son titre, « Fermer » et son contenu ; fermée, rien d'elle n'est dans la page.
   */
  let {
    ouvert = $bindable(),
    nom,
    titre,
    retour,
    children,
  }: {
    ouvert: boolean;
    /** Préfixe des classes propres à ce panneau : `aide` ou `signaux`. */
    nom: string;
    titre: string;
    /** Ce qui a ouvert le panneau : le clavier y revient. */
    retour: () => HTMLElement;
    children: Snippet;
  } = $props();

  const id = $props.id();

  // L'écran affiché change, ou l'application se verrouille : le panneau se ferme.
  $effect(() => {
    void app.view;
    void app.verrouillee;
    ouvert = false;
  });

  /** « Fermer », Échap ou un toucher hors du panneau : le clavier revient à ce qui l'a ouvert. */
  async function fermer() {
    ouvert = false;
    await tick();
    retour().focus({ preventScroll: true });
  }

  /** En surimpression : la boîte de dialogue modale du navigateur, qui met le reste de la page hors d'atteinte. */
  function surimpression(boite: HTMLDialogElement) {
    if (boite.showModal) boite.showModal();
    else boite.setAttribute('open', '');
    boite.querySelector<HTMLElement>('button')?.focus();
    // Un texte plus haut que son panneau se fait aussi défiler au clavier : il s'atteint alors par la tabulation.
    const corps = boite.querySelector<HTMLElement>('.surimpression-corps')!;
    if (corps.scrollHeight > corps.clientHeight && !corps.querySelector(ATTEIGNABLES)) corps.tabIndex = 0;
  }

  const ATTEIGNABLES = 'button:not(:disabled), [href], input:not(:disabled), select, textarea, [tabindex="0"]';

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

{#if ouvert}
  <!-- Le toucher hors du panneau tombe sur la boîte elle-même : tout son contenu est dans ses deux blocs. -->
  <dialog
    class="surimpression {nom}-panneau"
    aria-labelledby={id}
    use:surimpression
    onkeydown={auClavier}
    onclick={(e) => e.target === e.currentTarget && fermer()}
    oncancel={(e) => (e.preventDefault(), fermer())}
    onclose={() => (ouvert = false)}
  >
    <div class="surimpression-tete {nom}-tete">
      <h2 {id}>{titre}</h2>
      <button type="button" class="btn small" onclick={fermer}>Fermer</button>
    </div>
    <div class="surimpression-corps {nom}-corps">{@render children()}</div>
  </dialog>
{/if}
