<script lang="ts">
  /** Ce qu'un écran dit d'un fichier donné (`fichierDonne.svelte.ts`, #905) : ce qui l'ouvre quand rien d'ici ne l'ouvre, ou pourquoi il ne s'ouvre pas. */
  import { onDestroy } from 'svelte';
  import { revealed } from './actions';
  import type { FichierDonne } from './fichierDonne.svelte';
  import SaisieDuCode from './SaisieDuCode.svelte';
  import { app } from './state.svelte';

  let { donne }: { donne: FichierDonne } = $props();
  onDestroy(() => donne.oublier());
</script>

{#if donne.demande}
  {#key donne.demande}
    <section class="card accent" aria-label="Ouvrir un fichier chiffré" use:revealed>
      <h3 style="margin-top:0">Ce fichier est chiffré</h3>
      <p>
        {#if donne.demande.passkey && donne.demande.code}
          Ouvrez-le avec la passkey ou le code de secours de l’appareil qui l’a enregistré.
        {:else if donne.demande.passkey}
          Ouvrez-le avec la passkey de l’appareil qui l’a enregistré.
        {:else}
          Ouvrez-le avec le code de secours de l’appareil qui l’a enregistré.{#if donne.demande.passkeyAilleurs}{' '}Sa passkey l’ouvre aussi, mais d’ici Tirelire ne peut pas la demander.{/if}
        {/if}
        {#if !app.sansChiffrement}Ce n’est pas forcément {donne.demande.code ? 'le code' : 'la passkey'} d’ici.{/if}
      </p>
      {#if donne.demande.passkey}
        <div class="actions"><button class="btn primary" onclick={() => donne.parPasskey()} disabled={donne.occupe}>Ouvrir avec la passkey</button></div>
      {/if}
      {#if donne.demande.code}
        <SaisieDuCode bouton="Ouvrir avec le code" primaire={!donne.demande.passkey} occupe={donne.occupe} envoyer={(code) => donne.parCode(code)} />
      {/if}
      {#if donne.avis}<p class="err" role="alert">{donne.avis}</p>{/if}
      <p class="small muted" style="margin-top:12px">Pour donner ces données à une autre personne, invitez-la depuis Synchronisation : ne lui donnez ni ce fichier, ni son code.</p>
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => donne.oublier()}>Renoncer</button></div>
    </section>
  {/key}
{:else if donne.avis}
  <div class="card warn" role="alert" use:revealed><p style="margin:0">{donne.avis}</p></div>
{/if}
