<script lang="ts">
  /**
   * Protéger l'appareil au premier lancement, ou s'en passer (#983), puis l'ouvrir (D107, #909) : ce que la page montre tant qu'aucun profil n'est ouvert, ou quand
   * elle s'est verrouillée (#906). Dans Réglages, les écrans du premier lancement protègent un appareil qui ne l'était pas.
   */
  import { app } from '../lib/state.svelte';
  import AilleursParPasskey from '../lib/AilleursParPasskey.svelte';
  import ChoixDeLaPasskey from '../lib/ChoixDeLaPasskey.svelte';
  import CodeNeuf from '../lib/CodeNeuf.svelte';
  import NouvelleVersion from '../lib/NouvelleVersion.svelte';
  import CeQueVeutDireSans from '../lib/CeQueVeutDireSans.svelte';
  import SaisieDuCode from '../lib/SaisieDuCode.svelte';

  const v = app.verrou;
  const occupe = $derived(v.occupe !== '');
  const donnees = $derived(v.copies.length > 0);
  const titre = $derived(v.depuisReglages ? 'h3' : 'h1');
</script>

{#snippet sEnPasser()}
  {#if !v.depuisReglages}<div class="actions"><button class="btn" onclick={() => v.versSans()} disabled={occupe}>Continuer sans chiffrement…</button></div>{/if}
{/snippet}

{#if v.ecran === 'verrouille'}
  <NouvelleVersion />
{/if}

{#if v.avis}
  <div class="card warn" role="alert"><p style="margin:0">{v.avis}</p></div>
{/if}

{#if v.ecran === 'panne'}
  <h1>Tirelire ne s’ouvre pas</h1>
  <p>Votre navigateur n’a pas donné accès à ce que cet appareil garde. Rien n’a été effacé.</p>
  <div class="actions"><button class="btn primary" onclick={() => v.recommencer()} disabled={occupe}>Recommencer</button></div>
{:else if v.ecran === 'passkey'}
  <svelte:element this={titre}>Protégez Tirelire sur cet appareil</svelte:element>
  {#if donnees}
    <div class="card accent">
      <p style="margin:0"><strong>Rien ne sera perdu.</strong> Vos données sont déjà là, et vous les retrouverez telles quelles.{#if !v.depuisReglages}{' '}Cet écran paraît parce que cette version de Tirelire peut les chiffrer sur l’appareil, ce que les précédentes ne faisaient pas.{/if}</p>
    </div>
  {/if}
  <ChoixDeLaPasskey {v} ailleurs={v.depuisReglages ? undefined : () => v.versAilleurs()} dejaUnCode={() => v.versSaisie()}>Vos comptes et votre budget se gardent chiffrés sur cet appareil : pour les lire, il faudra ce qui les ouvre.</ChoixDeLaPasskey>
  {#if v.sansPasskey?.raison === 'page' && !v.depuisReglages}<p class="small">Vous avez déjà Tirelire ailleurs ? Ouvrez-le d’abord ici, protégé ou sans chiffrement ; faites-le ensuite approuver par un autre, qui l’invite depuis son écran Synchronisation.</p>{/if}
  {@render sEnPasser()}
{:else if v.ecran === 'sans'}
  <h1>Sans chiffrement sur cet appareil</h1>
  {#if donnees}<div class="card accent"><p style="margin:0"><strong>Rien ne sera perdu.</strong> Vos données sont déjà là, et vous les retrouverez telles quelles.</p></div>{/if}
  <p>Tirelire s’ouvrira sans rien vous demander, et ne se verrouillera pas.</p>
  <ul>
    <CeQueVeutDireSans />
    <li>Ce choix ne vaut que pour cet appareil.</li>
  </ul>
  {#if v.avecPasskey}<p class="small">La passkey que vous venez de donner ne servira pas ici.</p>{/if}
  {#if v.code}<p class="small">Le code que vous venez de voir n’ouvrira rien : ne le gardez pas.</p>{/if}
  <div class="actions">
    <button class="btn primary" onclick={() => v.continuerSans()} disabled={occupe}>Ouvrir sans chiffrement</button>
    <button class="btn" onclick={() => v.quitterSans()} disabled={occupe}>Revenir</button>
  </div>
{:else if v.ecran === 'ailleurs'}
  <h1>Retrouver vos comptes ici</h1>
  {#if donnees}<div class="card accent"><p style="margin:0"><strong>Rien ne sera perdu.</strong> Les données déjà sur cet appareil y restent.</p></div>{/if}
  {#if v.sansPasskey}
    <ChoixDeLaPasskey {v} dejaUnCode={() => v.versSaisie()}>Vos comptes ne peuvent pas arriver par cette passkey : une fois cet appareil protégé, faites-le approuver par un autre, qui l’invite depuis son écran Synchronisation.</ChoixDeLaPasskey>
    <div class="actions"><button class="btn" onclick={() => v.revenir()} disabled={occupe}>Revenir</button></div>
  {:else}
    <AilleursParPasskey protege={false} {occupe} manque={v.echoue === 'choisir' ? (v.demanderAuRelais ? 'donner' : 'sansDemander') : v.echoue} donner={(adresse) => v.prendreLaPasskey(adresse)} sansDemander={() => v.prendreLaPasskey('')} creer={() => v.creerPlutot()} revenir={() => v.revenir()}>
      {#if v.echoue}
        <div class="actions">
          <button class="btn" onclick={() => v.montrerLeCode()} disabled={occupe}>Protéger par un code seul</button>
          <button class="btn" onclick={() => v.versSaisie()} disabled={occupe}>J’ai déjà un code de secours</button>
        </div>
      {/if}
    </AilleursParPasskey>
  {/if}
{:else if v.ecran === 'code'}
  <svelte:element this={titre}>Gardez votre code de secours</svelte:element>
  <p>
    {#if v.avecPasskey}
      Ce code ouvre Tirelire sur cet appareil quand la passkey manque.
    {:else}
      Ce code ouvre Tirelire sur cet appareil. <strong>Sans passkey, il est l’unique moyen de l’ouvrir.</strong>
    {/if}
    <strong>Il ne se montrera plus.</strong>
  </p>
  <CodeNeuf {v}>
    <li>{v.avecPasskey ? 'Passkey et code perdus' : 'Ce code perdu'}, ce que garde cet appareil est perdu, sauf sur un autre appareil relié. Une copie enregistrée d’ici ne s’ouvrirait plus, elle aussi, que sur un autre appareil relié au même jeu de données.</li>
  </CodeNeuf>
  {@render sEnPasser()}
  {#if v.occupe === 'protection'}<p class="muted" role="status">Tirelire protège cet appareil…</p>{/if}
{:else if v.ecran === 'saisie'}
  <svelte:element this={titre}>Donnez votre code de secours</svelte:element>
  <p>Donnez le code de secours que Tirelire vous a donné sur un autre appareil, ou ici auparavant. Il protégera cet appareil à lui seul, sans code neuf.</p>
  <ul>
    <li>Il ouvrira Tirelire sur cet appareil, et les copies enregistrées qu’il ouvre déjà. <strong>Sans passkey, il sera l’unique moyen d’ouvrir cet appareil.</strong></li>
    <li>Ce code perdu, ce que garde cet appareil est perdu, sauf sur un autre appareil relié.</li>
    <li>Il ne fait pas venir les données d’un autre appareil. Pour les retrouver, une fois cet appareil protégé : ouvrez une copie enregistrée, ou faites approuver cet appareil par un autre, qui l’invite depuis son écran Synchronisation.</li>
    <li>Qui a ce code ouvre tous les appareils qu’il protège : si quelqu’un d’autre a pu le voir, mieux vaut un code neuf.</li>
  </ul>
  <div class="card"><SaisieDuCode bouton="Continuer avec ce code" primaire {occupe} envoyer={(code) => v.donner(code)} /></div>
  <div class="actions"><button class="btn" onclick={() => v.quitterSaisie()} disabled={occupe}>Revenir</button></div>
  {#if v.occupe === 'protection'}<p class="muted" role="status">Tirelire protège cet appareil…</p>{/if}
{:else if v.ecran === 'copie'}
  <svelte:element this={titre}>Protéger vos données</svelte:element>
  <p>Rien n’a encore changé sur cet appareil. Avant de protéger vos données, vous pouvez en enregistrer une copie, que Tirelire saura rouvrir.</p>
  <p class="small">Cette copie est chiffrée : {v.codeRepris ? 'le code que vous venez de donner l’ouvrira' : v.avecPasskey ? 'votre passkey et le code que vous venez de garder l’ouvriront' : 'le code que vous venez de garder l’ouvrira'}, même si vous vous arrêtez ici, avant de protéger.</p>
  <div class="actions">
    {#each v.copies as c (c.id)}
      <button class="btn" onclick={() => v.copier(c.id)} disabled={occupe}>{c.nom ? `Enregistrer une copie de « ${c.nom} »` : 'Enregistrer une copie'}</button>
    {/each}
  </div>
  <div class="actions"><button class="btn primary" onclick={() => v.proteger()} disabled={occupe}>Protéger mes données</button></div>
  {#if v.occupe === 'protection'}<p class="muted" role="status">Tirelire protège vos données…</p>{/if}
{:else}
  <h1>Tirelire est verrouillé</h1>
  {#if v.raison}
    <p role="status">
      {#if v.raison.quoi === 'delai'}
        {v.raison.minutes === 1 ? 'Une minute a passé' : `${v.raison.minutes} minutes ont passé`} sans geste de votre part.
      {:else if v.raison.quoi === 'horloge'}
        L’heure de cet appareil a reculé : Tirelire ne sait plus depuis quand vous êtes parti.
      {:else}
        Vous avez demandé à le verrouiller.
      {/if}
      Une fois ouvert, vous retrouverez ce qui était en cours.
    </p>
    {#if app.enregistrementRefuse || app.copieGardee}
      <div class="card warn" role="alert">
        <p style="margin:0">
          <strong>Des modifications ne sont pas enregistrées.</strong>
          {#if app.enregistrementRetenu}
            Gardez cette page ouverte, et fermez les autres pages de Tirelire : l’une d’elles les fait attendre.
          {:else}
            Gardez cette page ouverte : la fermer les perdrait. Ouvrez Tirelire pour en enregistrer une copie.
          {/if}
        </p>
      </div>
    {/if}
  {/if}
  {#if v.parPasskey}
    <p>Ouvrez-le avec votre passkey, ou avec le code de secours de cet appareil.</p>
    <div class="actions"><button class="btn primary" onclick={() => v.ouvrirParPasskey()} disabled={occupe}>Ouvrir avec ma passkey</button></div>
  {:else}
    <p>Ici, seul le code de secours de cet appareil l’ouvre : il n’y a pas de passkey, ou d’ici Tirelire ne peut pas la demander.</p>
  {/if}
  <div class="card"><SaisieDuCode bouton="Ouvrir avec le code" primaire={!v.parPasskey} {occupe} envoyer={(code) => v.ouvrirParCode(code)} /></div>
  {#if v.occupe === 'ouverture'}<p class="muted" role="status">Ouverture…</p>{/if}
  <details class="card" bind:open={v.perdu}>
    <summary>J’ai perdu ma passkey et mon code</summary>
    <p>Rien d’autre n’ouvre ce que garde cet appareil : ni un compte, ni un service ne peut le faire pour vous. Il reste :</p>
    <ul>
      <li>un autre appareil relié : il a vos données, et peut inviter celui-ci de nouveau ;</li>
      <li>une copie chiffrée, enregistrée d’ici : sans passkey ni code, elle ne s’ouvre plus que sur un autre appareil relié au même jeu de données ;</li>
      <li>une copie non chiffrée (<span class="nom">.sqlite</span>), enregistrée d’une version d’avant ou d’un appareil sans chiffrement : elle se rouvre toujours, ici aussi une fois cet appareil effacé.</li>
    </ul>
    <p>Pour vous resservir de Tirelire ici, effacez d’abord ce que cet appareil garde. C’est sans retour.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn danger" onclick={() => v.effacer()} disabled={occupe}>Effacer ce que garde cet appareil…</button></div>
  </details>
{/if}

<style>
  h1 { margin-bottom: 12px; }
  h3 { margin-top: 0; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 6px; }
  .nom { overflow-wrap: anywhere; }
  summary { padding: 11px 0; cursor: pointer; }
</style>
