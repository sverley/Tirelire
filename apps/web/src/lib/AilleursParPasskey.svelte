<script lang="ts">
  /**
   * « J'ai déjà Tirelire ailleurs » (#927) : ce que la passkey va faire, l'adresse du relais et son avertissement (I7), avant le geste qui la demande. Au premier
   * lancement, elle protégera aussi l'appareil ; une fois l'application ouverte, ce qui l'ouvre ne change pas.
   */
  import { relayAddressProblem } from '@tirelire/core';
  import ChoixRelais from './ChoixRelais.svelte';
  import { relaisPropose } from './invitation';
  import { app } from './state.svelte';

  /** `protege` : l'application est ouverte, l'appareil protégé ou non par choix (#983). `donner` : demande la passkey pour cette adresse. `sansDemander` : la prend sans rien demander au relais. `creer` : en créer une à la place, une fois un essai manqué. `manque` : le geste qui vient de manquer ; recommencer le refait, lui et pas un autre. */
  let { protege, relais, occupe, manque = '', donner, sansDemander, creer, revenir, children }: {
    protege: boolean;
    relais?: string | undefined;
    occupe: boolean;
    manque?: '' | 'donner' | 'sansDemander' | 'creer';
    donner: (adresse: string) => void;
    sansDemander?: (() => void) | undefined;
    creer?: (() => void) | undefined;
    revenir: () => void;
    children?: import('svelte').Snippet;
  } = $props();
  // svelte-ignore state_referenced_locally
  let adresse = $state(relais ?? relaisPropose());
  let saisie = $state(false);
  const gestes = $derived.by(() => {
    const tous = [
      { id: 'donner', libelle: 'Donner ma passkey', faire: () => donner(adresse), refuse: !bonne },
      ...(sansDemander ? [{ id: 'sansDemander', libelle: 'Prendre ma passkey sans rien demander au relais', faire: sansDemander, refuse: false }] : []),
      ...(creer && manque ? [{ id: 'creer', libelle: 'Créer ma passkey', faire: creer, refuse: false }] : []),
    ];
    return [...tous.filter((g) => g.id === manque), ...tous.filter((g) => g.id !== manque)];
  });
  const bonne = $derived(!!adresse.trim() && !relayAddressProblem(adresse));
</script>

{#if protege}
  <p>Donnez la passkey qui ouvre Tirelire sur un autre appareil : les données qu’elle y fait retrouver arriveront ici par le relais, sans qu’un autre appareil ait à vous approuver.</p>
  <ul>
    <li>{app.sansChiffrement ? 'Vos données restent sans chiffrement sur cet appareil : elle ne servira pas à l’ouvrir.' : 'Ce qui ouvre cet appareil ne change pas.'}</li>
    <li>Vos données d’ici ne sont pas remplacées : ce que vous retrouvez se range à côté, ou les rejoint si ce sont les mêmes.</li>
  </ul>
{:else}
  <p>Donnez la passkey qui ouvre Tirelire sur un autre appareil :</p>
  <ul>
    <li><strong>elle protégera aussi cet appareil</strong>, avec un code de secours neuf ;</li>
    <li><strong>vos comptes arriveront par le relais</strong>, une fois cet appareil protégé, sans qu’un autre appareil ait à vous approuver.</li>
  </ul>
{/if}
<ChoixRelais bind:adresse bind:saisie />
<p class="small muted">Rien n’est demandé à cette adresse avant que vous donniez votre passkey{protege ? '' : ' et que cet appareil soit protégé'}. La passkey elle-même n’y est jamais envoyée.</p>
{@render children?.()}
<div class="actions">
  {#each gestes as g, i (g.id)}<button class="btn" class:primary={i === 0} onclick={g.faire} disabled={occupe || g.refuse}>{g.id === manque ? 'Recommencer' : g.libelle}</button>{/each}
</div>
<p class="small">Votre passkey n’est pas sur cet appareil ? {protege ? 'Faites-le approuver depuis un autre : là-bas, « Inviter un autre appareil », dans Synchronisation ; ici, collez l’invitation, puis « Rejoindre ».' : 'Revenez, et protégez-le autrement ; puis faites-le approuver depuis un autre, qui l’invite dans son écran Synchronisation.'}</p>
<div class="actions" style="margin-bottom:0"><button class="btn" onclick={revenir} disabled={occupe}>Revenir</button></div>

<style>
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 6px; }
</style>
