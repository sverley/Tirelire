<script lang="ts">
  /**
   * Un jeu de données arrive (#299) : son nom et, si l'autre était seul, celui de l'autre. Proposés, ils se
   * changent ou se laissent. `refuses` : ils ne vont pas, et l'écran dit pourquoi.
   */
  import { app, type NomsDonnes } from './state.svelte';
  import { LONGUEUR_DU_NOM, problemeDeNom } from './jeux';
  let { noms = $bindable(), refuses = $bindable(false) }: { noms: NomsDonnes; refuses?: boolean } = $props();
  const autres = $derived(noms.nomDuSeul === undefined ? app.jeux.map((j) => j.nom) : [noms.nomDuSeul]);
  const probleme = $derived((noms.nomDuSeul === undefined ? undefined : problemeDeNom(noms.nomDuSeul, [])) ?? problemeDeNom(noms.nom, autres));
  $effect(() => void (refuses = !!probleme));
</script>

{#if noms.nomDuSeul !== undefined}
  <label class="f">Nom du jeu ouvert maintenant <input bind:value={noms.nomDuSeul} maxlength={LONGUEUR_DU_NOM} /></label>
{/if}
<label class="f">Nom du nouveau jeu <input bind:value={noms.nom} maxlength={LONGUEUR_DU_NOM} /></label>
<p class="small muted">Ces noms servent à vous y retrouver sur cet appareil : ils ne partent jamais vers les autres.</p>
{#if probleme}<p class="err" role="alert">{probleme}</p>{/if}
