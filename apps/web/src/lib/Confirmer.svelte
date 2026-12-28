<script lang="ts">
  /**
   * Confirmer un geste par la passkey ou le code qui ouvre le profil de la page (#925, D107). La fenêtre de la passkey s'ouvre avec
   * l'écran ; le code sert toujours. Rien ne part, et le secret donné ne se garde pas. Sans chiffrement (#983), il n'y a rien à donner : un bouton confirme.
   */
  import { onMount } from 'svelte';
  import type { ProfileSecret } from '@tirelire/core';
  import { app } from './state.svelte';
  import { demanderLaPasskey, passkeyPossible } from './passkey';
  import SaisieDuCode from './SaisieDuCode.svelte';

  /** `faire` : le geste, une fois confirmé ; ce qu'il lève se dit ici, et l'on recommence. */
  let { quoi, faire, renoncer }: { quoi: string; faire: () => void | Promise<void>; renoncer: () => void } = $props();
  const parPasskey = $derived(passkeyPossible() && !!app.protection?.par.includes('passkey'));
  let occupe = $state(false);
  let refus = $state('');
  let parti = false;

  async function confirmer(donner?: () => Promise<ProfileSecret | undefined>) {
    if (occupe) return;
    occupe = true;
    refus = '';
    try {
      if (donner) {
        const secret = await donner();
        if (!secret || parti) return;
        await app.confirmer(secret);
      } else if (!app.sansChiffrement) return; // protégé entre-temps : il faut la passkey ou le code
      if (!parti) await faire();
    } catch (err) {
      refus = err instanceof Error ? err.message : String(err);
    } finally {
      occupe = false;
    }
  }
  const passkey = () =>
    confirmer(async () => {
      const r = await demanderLaPasskey();
      if ('secret' in r) return { passkey: r.secret };
      refus =
        r.refus === 'sans-secret'
          ? 'Cette passkey ne donne pas à Tirelire de quoi confirmer : rien n’est fait. Essayez-en une autre, ou le code de secours.'
          : 'Rien n’est confirmé, et rien n’est fait : la fenêtre s’est fermée. Recommencez, ou donnez le code de secours.';
      return undefined;
    });
  onMount(() => {
    if (parPasskey) void passkey();
    return () => (parti = true);
  });
</script>

<section aria-label="Confirmer" class="confirmer">
  <p style="margin-top:0"><strong>{quoi}</strong>{#if !app.sansChiffrement}{' '}Confirmez par {parPasskey ? 'votre passkey ou votre code de secours' : 'votre code de secours'}, ce qui ouvre Tirelire sur cet appareil.{/if}</p>
  {#if refus}<p class="err" role="alert">{refus}</p>{/if}
  {#if app.sansChiffrement}
    <div class="actions"><button class="btn primary" onclick={() => confirmer()} disabled={occupe}>Confirmer</button></div>
  {:else if parPasskey}
    <div class="actions"><button class="btn primary" onclick={passkey} disabled={occupe}>Confirmer avec la passkey</button></div>
    <details><summary class="small">Avec le code de secours</summary><SaisieDuCode bouton="Confirmer avec le code" primaire={false} {occupe} envoyer={(code) => confirmer(async () => ({ code }))} /></details>
  {:else}
    <SaisieDuCode bouton="Confirmer avec le code" primaire {occupe} envoyer={(code) => confirmer(async () => ({ code }))} />
  {/if}
  <div class="actions" style="margin-bottom:0"><button class="btn" onclick={renoncer}>Renoncer</button></div>
</section>

<style>
  .confirmer { margin-top: 12px; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  summary::before { content: '▸'; margin-right: 8px; }
  details[open] > summary::before { content: '▾'; }
</style>
