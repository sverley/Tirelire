<script lang="ts" generics="Geste extends string">
  /** Le code neuf, montré une fois, et où le garder (#909). Le contenu : ce que perdre le code entraîne ici, un ou plusieurs `li`. */
  import type { Snippet } from 'svelte';
  import { copierTexte } from './consigneOrdre';
  import type { SecretsNeufs } from './secretsNeufs.svelte';

  let { v, children }: { v: SecretsNeufs<Geste> & { garder(): Promise<void> }; children: Snippet } = $props();

  let copie = $state<'' | 'copie' | 'echec'>('');
  let montre = $state<HTMLElement | undefined>(undefined);
  async function copierLeCode() {
    copie = (await copierTexte(v.code)) ? 'copie' : 'echec';
    if (copie === 'echec' && montre) window.getSelection()?.selectAllChildren(montre);
  }
</script>

<!-- Un gestionnaire de mots de passe garde ce formulaire : l'identifiant, puis le code, comme il remplira l'écran verrouillé. -->
<form onsubmit={(e) => { e.preventDefault(); void v.garder(); }}>
  <div class="code num" bind:this={montre}>{#each v.code.split('-') as groupe, i}{#if i}-<wbr />{/if}<span>{groupe}</span>{/each}</div>
  <input class="cache" type="text" name="username" autocomplete="username" value={v.nom} readonly tabindex="-1" aria-hidden="true" />
  <input class="cache" type="password" name="password" autocomplete="new-password" value={v.code} readonly tabindex="-1" aria-hidden="true" />
  <div class="actions"><button class="btn" type="button" onclick={copierLeCode}>Copier le code</button></div>
  {#if copie}
    <p class="small" class:neg={copie === 'echec'} role="status">{copie === 'copie' ? 'Code copié.' : 'Rien n’a été copié : le code est sélectionné, copiez-le à la main.'}</p>
  {/if}
  <ul class="small">
    <li>Gardez-le dans votre gestionnaire de mots de passe, ou écrit sur un papier rangé ailleurs que cet appareil.</li>
    <li>Il ouvre aussi les fichiers que vous enregistrerez depuis cet appareil : ils seront chiffrés.</li>
    <li>Ne le donnez à personne : qui l’a peut ouvrir cet appareil et ces fichiers.</li>
    {@render children()}
  </ul>
  <div class="actions"><button class="btn primary" type="submit" disabled={v.occupe !== ''}>J’ai gardé ce code</button></div>
</form>

<style>
  form { position: relative; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  ul :global(li) { margin-bottom: 6px; }
  .code { font-size: 20px; font-weight: 600; line-height: 1.7; padding: 12px 14px; margin-bottom: 10px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 10px; user-select: all; -webkit-user-select: all; }
  .code span { white-space: nowrap; }
  /* Présents pour le gestionnaire de mots de passe, qui ignore ce qui n'est pas affiché ; hors de la vue et de la tabulation. */
  .cache { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; pointer-events: none; }
</style>
