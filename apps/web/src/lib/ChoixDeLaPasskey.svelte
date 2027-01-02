<script lang="ts" generics="Geste extends string">
  /** L'écran de la passkey : en créer une, en choisir une, ou se protéger par le code seul quand aucune ne convient (#909). Le contenu : à quoi elle sert ici. */
  import type { Snippet } from 'svelte';
  import type { SecretsNeufs } from './secretsNeufs.svelte';

  /** `ailleurs` : au premier lancement, ce que fait qui a déjà Tirelire sur un autre appareil (#927), à la place de choisir une passkey ici. `dejaUnCode` : donner le code que l'on a, là où un code protège seul (#1060) ; refaire la protection en tire toujours un neuf. */
  let { v, children, ailleurs, dejaUnCode }: { v: SecretsNeufs<Geste>; children: Snippet; ailleurs?: (() => void) | undefined; dejaUnCode?: (() => void) | undefined } = $props();
  const occupe = $derived(v.occupe !== '');
</script>

{#if v.sansPasskey}
  <p>{@render children()}</p>
  {#if v.sansPasskey.raison === 'page'}
    <p>D’ici, Tirelire ne peut pas demander de passkey : ce navigateur ou cette application ne le permet pas. Un code de secours protégera donc cet appareil à lui seul.</p>
  {:else}
    <p>Cette passkey ne donne pas à Tirelire de quoi protéger vos données : l’appareil ou le gestionnaire qui la garde ne le permet pas. Un code de secours protégera donc cet appareil à lui seul.</p>
    {#if v.sansPasskey.aRetirer}
      <p>Elle ne servira à rien : vous pouvez la retirer de vos passkeys, où elle se trouve sous le nom <strong class="nom">{v.sansPasskey.aRetirer}</strong></p>
    {/if}
  {/if}
  <div class="actions">
    <button class="btn primary" onclick={() => v.montrerLeCode()}>Continuer avec un code</button>
    {#if dejaUnCode}<button class="btn" onclick={dejaUnCode}>J’ai déjà un code de secours</button>{/if}
  </div>
{:else}
  <p>{@render children()} Une passkey le fait du même geste que votre téléphone ou votre ordinateur : l’empreinte, le visage ou le code de l’appareil.</p>
  <p class="small muted">Votre appareil peut vous la demander deux fois de suite&nbsp;: pour la créer, puis pour la donner à Tirelire. Elle reste chez vous, et rien n’en est envoyé.</p>
  <div class="actions">
    {#if v.echoue === 'choisir'}
      <button class="btn primary" onclick={() => v.choisir()} disabled={occupe}>Recommencer</button>
      <button class="btn" onclick={() => v.creer()} disabled={occupe}>Créer ma passkey</button>
    {:else}
      <button class="btn primary" onclick={() => v.creer()} disabled={occupe}>{v.echoue ? 'Recommencer' : 'Créer ma passkey'}</button>
      {#if ailleurs}<button class="btn" onclick={ailleurs} disabled={occupe}>J’ai déjà Tirelire ailleurs</button>
      {:else}<button class="btn" onclick={() => v.choisir()} disabled={occupe}>Choisir une passkey déjà faite pour Tirelire</button>{/if}
    {/if}
    {#if v.echoue}
      <button class="btn" onclick={() => v.montrerLeCode()} disabled={occupe}>Protéger par un code seul</button>
      {#if dejaUnCode}<button class="btn" onclick={dejaUnCode} disabled={occupe}>J’ai déjà un code de secours</button>{/if}
    {/if}
  </div>
{/if}

<style>
  .nom { overflow-wrap: anywhere; }
</style>
