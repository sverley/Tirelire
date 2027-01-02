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

  let identifiant: HTMLInputElement | null;
  let motDePasse: HTMLInputElement | null;
  /**
   * Les deux champs portent toujours ce qui ouvrira, quoi qu'on y tape ou qu'un outil y pose (#1072). Ils ne sont pas en lecture
   * seule : les gestionnaires ignorent alors un champ. Écouté en capture, pour passer avant ceux qui lisent les champs dans la page.
   */
  function tenirLesChamps(formulaire: HTMLFormElement) {
    const remettre = () => {
      if (!identifiant || !motDePasse) return; // l'écran s'en va
      if (identifiant.value !== v.nom) identifiant.value = v.nom;
      if (motDePasse.value !== v.code) motDePasse.value = v.code;
    };
    // Entrée valide ; toute autre frappe n'a rien à changer.
    const retenir = (e: InputEvent) => {
      if (e.inputType !== 'insertLineBreak') e.preventDefault();
    };
    formulaire.addEventListener('beforeinput', retenir, true);
    for (const quand of ['input', 'change', 'focusout', 'click', 'submit']) formulaire.addEventListener(quand, remettre, true);
  }
</script>

<!-- Un gestionnaire de mots de passe garde ce formulaire : l'identifiant, puis le code, comme il remplira l'écran verrouillé. -->
<form use:tenirLesChamps onsubmit={(e) => { e.preventDefault(); void v.garder(); }}>
  <div class="code num" bind:this={montre}>{#each v.code.split('-') as groupe, i}{#if i}-<wbr />{/if}<span>{groupe}</span>{/each}</div>
  <div class="actions">
    <button class="btn" type="button" onclick={copierLeCode}>Copier le code</button>
    {#if copie}<span class="small etat" class:neg={copie === 'echec'} role="status">{copie === 'copie' ? 'Code copié.' : 'Rien n’a été copié : le code est sélectionné, copiez-le à la main.'}</span>{/if}
  </div>
  <ul class="small">
    <li>Il ouvre aussi les fichiers que vous enregistrerez depuis cet appareil : ils seront chiffrés.</li>
    <li>Ne le donnez à personne : qui l’a peut ouvrir cet appareil et ces fichiers.</li>
    {@render children()}
  </ul>
  <p class="small" id="deja-remplis">Votre gestionnaire de mots de passe peut garder ces deux champs, déjà remplis : rien à y taper. S’il ne propose pas de garder ce code, copiez-le et créez-y une entrée. Ou gardez-le écrit sur un papier rangé ailleurs que cet appareil.</p>
  <div class="champs">
    <label class="f">Identifiant<input type="text" name="username" autocomplete="username" spellcheck="false" aria-describedby="deja-remplis" value={v.nom} bind:this={identifiant} /></label>
    <label class="f">Mot de passe<input type="password" name="password" autocomplete="new-password" aria-describedby="deja-remplis" value={v.code} bind:this={motDePasse} /></label>
  </div>
  <div class="actions"><button class="btn primary" type="submit" disabled={v.occupe !== ''}>J’ai gardé ce code</button></div>
</form>

<style>
  ul { margin: 0 0 12px; padding-left: 20px; }
  ul :global(li) { margin-bottom: 4px; }
  .code { font-size: 20px; font-weight: 600; line-height: 1.5; padding: 10px 14px; margin-bottom: 10px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 10px; user-select: all; -webkit-user-select: all; }
  .code span { white-space: nowrap; }
  .etat { align-self: center; }
  .champs { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 8px 12px; margin-bottom: 12px; }
</style>
