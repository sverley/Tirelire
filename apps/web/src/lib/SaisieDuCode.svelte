<script lang="ts">
  /** Taper ou coller un code de secours, le relire, l'envoyer par Entrée ou par le bouton : sur l'écran verrouillé (#909) et pour ouvrir un fichier (#905). */
  let { bouton, primaire, occupe, envoyer }: { bouton: string; primaire: boolean; occupe: boolean; envoyer: (code: string) => unknown } = $props();
  /** Lu en validant : un gestionnaire peut le remplir sans annoncer de frappe (#1072). */
  let champ: HTMLInputElement;
  let lisible = $state(false);
</script>

<form onsubmit={(e) => { e.preventDefault(); void envoyer(champ.value); }}>
  <input class="cache" type="text" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" />
  <label class="f">Code de secours
    <input type={lisible ? 'text' : 'password'} name="password" autocomplete="current-password" autocapitalize="characters" spellcheck="false" bind:this={champ} />
  </label>
  <label class="lisible"><input type="checkbox" bind:checked={lisible} /> Montrer ce que je tape</label>
  <div class="actions" style="margin-bottom:0"><button class="btn" class:primary={primaire} type="submit" disabled={occupe}>{bouton}</button></div>
</form>

<style>
  form { position: relative; }
  /* Présent pour le gestionnaire de mots de passe, qui ignore ce qui n'est pas affiché ; hors de la vue et de la tabulation. */
  .cache { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; pointer-events: none; }
  .lisible { display: flex; align-items: center; gap: 8px; min-height: 44px; }
</style>
