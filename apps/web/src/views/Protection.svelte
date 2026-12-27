<script lang="ts">
  /** Protéger l'appareil au premier lancement, puis l'ouvrir (D107, #909) : ce que la page montre tant qu'aucun profil n'est ouvert. */
  import { app } from '../lib/state.svelte';
  import { copierTexte } from '../lib/consigneOrdre';
  import NouvelleVersion from '../lib/NouvelleVersion.svelte';

  const v = app.verrou;
  const occupe = $derived(v.occupe !== '');
  const donnees = $derived(v.copies.length > 0);

  let copie = $state<'' | 'copie' | 'echec'>('');
  let montre = $state<HTMLElement | undefined>(undefined);
  async function copierLeCode() {
    copie = (await copierTexte(v.code)) ? 'copie' : 'echec';
    if (copie === 'echec' && montre) window.getSelection()?.selectAllChildren(montre);
  }

  let tape = $state('');
  let lisible = $state(false);
  const soumettre = (faire: () => unknown) => (e: SubmitEvent) => {
    e.preventDefault();
    void faire();
  };
</script>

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
  <h1>Protégez Tirelire sur cet appareil</h1>
  {#if donnees}
    <div class="card accent">
      <p style="margin:0"><strong>Rien ne sera perdu.</strong> Vos données sont déjà là, et vous les retrouverez telles quelles. Cet écran paraît parce que cette version de Tirelire les protège sur l’appareil, ce que les précédentes ne faisaient pas.</p>
    </div>
  {/if}
  {#if v.sansPasskey}
    <p>Vos comptes et votre budget se gardent chiffrés sur cet appareil : pour les lire, il faudra ce qui les ouvre.</p>
    {#if v.sansPasskey.raison === 'page'}
      <p>D’ici, Tirelire ne peut pas demander de passkey : ce navigateur ou cette application ne le permet pas. Un code de secours protégera donc cet appareil à lui seul.</p>
    {:else}
      <p>Cette passkey ne donne pas à Tirelire de quoi protéger vos données : l’appareil ou le gestionnaire qui la garde ne le permet pas. Un code de secours protégera donc cet appareil à lui seul.</p>
      {#if v.sansPasskey.aRetirer}
        <p>Elle ne servira à rien : vous pouvez la retirer de vos passkeys, où elle se trouve sous le nom <strong class="nom">{v.sansPasskey.aRetirer}</strong></p>
      {/if}
    {/if}
    <div class="actions"><button class="btn primary" onclick={() => v.montrerLeCode()}>Continuer avec un code</button></div>
  {:else}
    <p>Vos comptes et votre budget se gardent chiffrés sur cet appareil : pour les lire, il faudra ce qui les ouvre. Une passkey le fait du même geste que votre téléphone ou votre ordinateur : l’empreinte, le visage ou le code de l’appareil.</p>
    <p class="small muted">Votre appareil peut vous la demander deux fois de suite&nbsp;: pour la créer, puis pour la donner à Tirelire. Elle reste chez vous, et rien n’en est envoyé.</p>
    <div class="actions">
      {#if v.echoue === 'choisir'}
        <button class="btn primary" onclick={() => v.choisir()} disabled={occupe}>Recommencer</button>
        <button class="btn" onclick={() => v.creer()} disabled={occupe}>Créer ma passkey</button>
      {:else}
        <button class="btn primary" onclick={() => v.creer()} disabled={occupe}>{v.echoue ? 'Recommencer' : 'Créer ma passkey'}</button>
        <button class="btn" onclick={() => v.choisir()} disabled={occupe}>Choisir une passkey déjà faite pour Tirelire</button>
      {/if}
      {#if v.echoue}<button class="btn" onclick={() => v.montrerLeCode()} disabled={occupe}>Protéger par un code seul</button>{/if}
    </div>
  {/if}
{:else if v.ecran === 'code'}
  <h1>Gardez votre code de secours</h1>
  <p>
    {#if v.avecPasskey}
      Ce code ouvre Tirelire sur cet appareil quand la passkey manque.
    {:else}
      Ce code ouvre Tirelire sur cet appareil. <strong>Sans passkey, il est l’unique moyen de l’ouvrir.</strong>
    {/if}
    <strong>Il ne se montrera plus.</strong>
  </p>
  <!-- Un gestionnaire de mots de passe garde ce formulaire : l'identifiant, puis le code, comme il remplira l'écran verrouillé. -->
  <form onsubmit={soumettre(() => v.garder())}>
    <div class="code num" bind:this={montre}>{#each v.code.split('-') as groupe, i}{#if i}-<wbr />{/if}<span>{groupe}</span>{/each}</div>
    <input class="cache" type="text" name="username" autocomplete="username" value={v.nom} readonly tabindex="-1" aria-hidden="true" />
    <input class="cache" type="password" name="password" autocomplete="new-password" value={v.code} readonly tabindex="-1" aria-hidden="true" />
    <div class="actions"><button class="btn" type="button" onclick={copierLeCode}>Copier le code</button></div>
    {#if copie}
      <p class="small" class:neg={copie === 'echec'} role="status">{copie === 'copie' ? 'Code copié.' : 'Rien n’a été copié : le code est sélectionné, copiez-le à la main.'}</p>
    {/if}
    <ul class="small">
      <li>Gardez-le dans votre gestionnaire de mots de passe, ou écrit sur un papier rangé ailleurs que cet appareil.</li>
      <li>Ne le donnez à personne : qui l’a peut ouvrir cet appareil.</li>
      <li>{v.avecPasskey ? 'Passkey et code perdus' : 'Ce code perdu'}, ce que garde cet appareil est perdu, sauf sur un autre appareil relié, ou dans une copie que vous avez enregistrée.</li>
    </ul>
    <div class="actions"><button class="btn primary" type="submit" disabled={occupe}>J’ai gardé ce code</button></div>
  </form>
  {#if v.occupe === 'protection'}<p class="muted" role="status">Tirelire protège cet appareil…</p>{/if}
{:else if v.ecran === 'copie'}
  <h1>Protéger vos données</h1>
  <p>Rien n’a encore changé sur cet appareil. Avant de protéger vos données, vous pouvez en enregistrer une copie, que Tirelire saura rouvrir.</p>
  <p class="small">Cette copie n’est pas chiffrée : qui a le fichier peut le lire. Rangez-la dans un endroit sûr.</p>
  <div class="actions">
    {#each v.copies as c (c.id)}
      <button class="btn" onclick={() => v.copier(c.id)} disabled={occupe}>{c.nom ? `Enregistrer une copie de « ${c.nom} »` : 'Enregistrer une copie'}</button>
    {/each}
  </div>
  <div class="actions"><button class="btn primary" onclick={() => v.proteger()} disabled={occupe}>Protéger mes données</button></div>
  {#if v.occupe === 'protection'}<p class="muted" role="status">Tirelire protège vos données…</p>{/if}
{:else}
  <h1>Tirelire est verrouillé</h1>
  {#if v.parPasskey}
    <p>Ouvrez-le avec votre passkey, ou avec le code de secours de cet appareil.</p>
    <div class="actions"><button class="btn primary" onclick={() => v.ouvrirParPasskey()} disabled={occupe}>Ouvrir avec ma passkey</button></div>
  {:else}
    <p>Ici, seul le code de secours de cet appareil l’ouvre : il n’y a pas de passkey, ou d’ici Tirelire ne peut pas la demander.</p>
  {/if}
  <form class="card" onsubmit={soumettre(() => v.ouvrirParCode(tape))}>
    <input class="cache" type="text" name="username" autocomplete="username" tabindex="-1" aria-hidden="true" />
    <label class="f">Code de secours
      <input type={lisible ? 'text' : 'password'} name="password" autocomplete="current-password" autocapitalize="characters" spellcheck="false" bind:value={tape} />
    </label>
    <label class="lisible"><input type="checkbox" bind:checked={lisible} /> Montrer ce que je tape</label>
    <div class="actions" style="margin-bottom:0"><button class="btn" class:primary={!v.parPasskey} type="submit" disabled={occupe}>Ouvrir avec le code</button></div>
  </form>
  {#if v.occupe === 'ouverture'}<p class="muted" role="status">Ouverture…</p>{/if}
  <details class="card" bind:open={v.perdu}>
    <summary>J’ai perdu ma passkey et mon code</summary>
    <p>Rien d’autre n’ouvre ce que garde cet appareil : ni un compte, ni un service ne peut le faire pour vous. Il reste :</p>
    <ul>
      <li>un autre appareil relié : il a vos données, et peut inviter celui-ci de nouveau ;</li>
      <li>une copie que vous avez enregistrée : elle se rouvre dans Tirelire.</li>
    </ul>
    <p>Pour vous resservir de Tirelire ici, effacez d’abord ce que cet appareil garde. C’est sans retour.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn danger" onclick={() => v.effacer()} disabled={occupe}>Effacer ce que garde cet appareil…</button></div>
  </details>
{/if}

<style>
  h1 { margin-bottom: 12px; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 6px; }
  .nom { overflow-wrap: anywhere; }
  .code { font-size: 20px; font-weight: 600; line-height: 1.7; padding: 12px 14px; margin-bottom: 10px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 10px; user-select: all; -webkit-user-select: all; }
  .code span { white-space: nowrap; }
  /* Présents pour le gestionnaire de mots de passe, qui ignore ce qui n'est pas affiché ; hors de la vue et de la tabulation. */
  .cache { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; pointer-events: none; }
  form { position: relative; }
  .lisible { display: flex; align-items: center; gap: 8px; min-height: 44px; }
  summary { padding: 11px 0; cursor: pointer; }
</style>
