<script lang="ts">
  /**
   * Le réglage du copilote (D103, #614) : renseigner, accepter, essayer, retirer. Le cœur tient le réglage,
   * l'accord et l'envoi ; cet écran n'envoie rien sans geste, et ne remontre jamais la clé.
   */
  import { onDestroy } from 'svelte';
  import {
    acceptCopilot, copilotAccepted, copilotCalledAddress, copilotService, copilotTrialText, copilotWarning,
    removeCopilot, saveCopilot, tryCopilot, type CopilotTrial,
  } from '@tirelire/core';
  import { app } from '../lib/state.svelte';
  import { accesMachineRefuse } from '../lib/accesMachine';
  import LibelleACopier from '../lib/LibelleACopier.svelte';

  const reglage = $derived(app.copilote);
  const accepte = $derived(!!reglage && copilotAccepted(reglage));

  // --- La saisie : trois champs qui attendent « Enregistrer » (D97) -------------
  let adresse = $state('');
  let modele = $state('');
  let cle = $state('');
  let refus = $state.raw<{ field: 'address' | 'key'; message: string } | undefined>(undefined);
  function montrer() {
    adresse = app.copilote?.address ?? '';
    modele = app.copilote?.model ?? '';
    cle = '';
    refus = undefined;
  }
  montrer();
  const enSaisie = $derived(adresse !== (reglage?.address ?? '') || modele !== (reglage?.model ?? '') || cle !== '');
  /** La saisie appelle une autre adresse : la clé enregistrée ne la suivra pas. */
  const autreAdresse = $derived.by(() => {
    const appelee = copilotCalledAddress(adresse);
    return !!reglage && !!appelee && appelee !== copilotCalledAddress(reglage.address);
  });

  // --- Ce que le dernier geste a fait, ou que le navigateur a refusé (#594) ------
  let msg = $state('');
  /** Ce qui se dira quand l'enregistrement que le navigateur a refusé aura abouti. */
  let aDire = $state('');
  $effect(() => {
    if (!aDire || app.enregistrementRefuse) return;
    msg = aDire;
    aDire = '';
  });
  async function garder(fait: string, refuse: string) {
    msg = aDire = '';
    let garde: boolean;
    try {
      garde = await app.garderLeCopilote();
    } catch {
      return; // une autre page a pris la main : l'application le dit
    }
    msg = garde ? fait : refuse;
    if (!garde) aDire = fait;
  }

  async function enregistrer() {
    const avant = JSON.stringify(reglage);
    const r = saveCopilot(app.store, { address: adresse, model: modele, key: cle });
    msg = '';
    refus = r.ok ? undefined : r;
    if (!r.ok) return;
    const garde = garder(
      r.moved ? 'Réglage enregistré. L’adresse a changé : votre accord et l’ancienne clé sont effacés.' : 'Réglage enregistré.',
      'Votre navigateur refuse d’enregistrer ce réglage : il sera perdu si vous fermez Tirelire. Si la place manque sur votre appareil, libérez-en.',
    );
    if (JSON.stringify(app.copilote) !== avant) oublierLEssai();
    montrer();
    await garde;
  }

  async function accepter() {
    acceptCopilot(app.store);
    await garder('Votre accord est enregistré.', 'Votre navigateur refuse d’enregistrer votre accord : il ne vaut que jusqu’à la fermeture de Tirelire.');
  }

  async function retirer() {
    if (!confirm('Retirer le copilote ? Son adresse, son modèle de langage, sa clé et votre accord seront effacés de cet appareil.')) return;
    oublierLEssai();
    removeCopilot(app.store);
    const garde = garder(
      'Copilote retiré : son réglage et sa clé sont effacés de cet appareil.',
      'Votre navigateur refuse d’effacer : le copilote ne sert plus dans cette page, mais son réglage et sa clé restent sur cet appareil, et reviendraient si vous fermiez Tirelire maintenant. Si la place manque, libérez-en : Tirelire réessaie de lui-même.',
    );
    montrer();
    await garde;
  }

  // --- L'essai, un à la fois ----------------------------------------------------
  let enCours = $state.raw<AbortController | undefined>(undefined);
  let essai = $state.raw<CopilotTrial | undefined>(undefined);
  const dit = $derived(essai && copilotTrialText(essai));

  /** Interrompt l'essai en cours : une réponse tardive ne change plus rien. */
  function interrompre() {
    enCours?.abort();
    enCours = undefined;
  }
  function oublierLEssai() {
    interrompre();
    essai = undefined;
  }
  onDestroy(interrompre);
  app.arret.addEventListener('abort', interrompre);
  onDestroy(() => app.arret.removeEventListener('abort', interrompre));

  async function essayer() {
    if (enCours || !reglage) return;
    const arret = (enCours = new AbortController());
    msg = '';
    essai = undefined;
    try {
      const resultat = await tryCopilot(reglage, { signal: arret.signal, machineRefusee: accesMachineRefuse });
      if (enCours === arret) essai = resultat;
    } catch (err) {
      if (!arret.signal.aborted) msg = err instanceof Error ? err.message : String(err);
    } finally {
      if (enCours === arret) enCours = undefined;
    }
  }
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ Configuration</a></p>
<h1>Copilote</h1>

{#if !reglage}
  <div class="card">
    <p style="margin-top:0">
      Un copilote est un LLM — une intelligence artificielle à qui l'on écrit — qui lit ce que Tirelire
      calcule, vous l'explique et vous propose des changements, que vous validez ou non.
    </p>
    <p>
      C'est un réglage avancé et facultatif : Tirelire fait tout sans lui. Il faut déjà avoir un compte
      chez un service qui en propose un, ou un LLM qui tourne sur cet appareil.
    </p>
    <p class="small muted" style="margin-bottom:0">Pour le brancher, renseignez son adresse ci-dessous. Enregistrer ne fait rien partir.</p>
  </div>
{/if}
{#if accepte}
  <div class="actions"><button class="btn primary" onclick={() => app.rejoindreEcran('conversation')}>Ouvrir la conversation</button></div>
{/if}

<h2>Le service</h2>
<div class="card">
  <div class="champs">
    <div>
      <label class="f">Adresse <input bind:value={adresse} inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="https://service.exemple.fr/v1" aria-invalid={refus?.field === 'address'} aria-describedby="copilote-adresse" /></label>
      {#if refus?.field === 'address'}<p class="err" role="alert">{refus.message} Rien n'a été enregistré.</p>{/if}
      <p class="small muted" id="copilote-adresse">Celle que la documentation du service appelle «&nbsp;compatible OpenAI&nbsp;».</p>
    </div>
    <div>
      <label class="f">Modèle de langage (facultatif) <input bind:value={modele} autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="copilote-modele" /></label>
      <p class="small muted" id="copilote-modele">Son nom exact, dans la liste des modèles du service. La plupart des services en demandent un.</p>
    </div>
    <div>
      <label class="f">Clé (facultative) <input type="password" bind:value={cle} autocomplete="off" placeholder={reglage?.key && !autreAdresse ? 'Laissez vide pour garder la clé enregistrée' : ''} aria-invalid={refus?.field === 'key'} aria-describedby="copilote-cle" /></label>
      {#if refus?.field === 'key'}<p class="err" role="alert">{refus.message} Rien n'a été enregistré.</p>{/if}
      <p class="small muted" id="copilote-cle">
        {#if reglage?.key && autreAdresse}
          La clé enregistrée est celle de l'autre adresse : elle sera effacée. Donnez celle de ce service, s'il en demande une.
        {:else if reglage?.key}
          Une clé est enregistrée ; elle ne se remontre pas. Une nouvelle la remplace.
        {:else}
          Si le service en demande une, elle se crée dans votre compte chez lui, souvent sous le nom «&nbsp;clé API&nbsp;».
        {/if}
      </p>
    </div>
  </div>
  <div class="actions" style="margin-bottom:0">
    <button class="btn" class:primary={!reglage || enSaisie} onclick={enregistrer}>Enregistrer</button>
  </div>
</div>

{#if msg}<p class="small" role="status">{msg}</p>{/if}

{#if reglage}
  {#if accepte}
    <h2>Votre accord</h2>
    <div class="card">
      <p style="margin:0">Vous avez accepté que vos échanges partent à <span class="num">{copilotCalledAddress(reglage.address)}</span></p>
      <details>
        <summary class="small">Ce qui part, et ce qui ne part jamais</summary>
        <ul class="small">{#each copilotWarning(reglage) as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
      </details>
    </div>

    <h2>L'essai</h2>
    <div class="card">
      <p class="small muted" style="margin-top:0">Une seule requête part, sans aucune de vos données : l'application demande au service d'appeler une commande factice.</p>
      {#if enCours}
        <p role="status">Essai en cours… Un LLM sur votre appareil peut mettre du temps à démarrer.</p>
        <div class="actions" style="margin-bottom:0"><button class="btn" onclick={interrompre}>Arrêter l'essai</button></div>
      {:else if enSaisie}
        <p class="small" style="margin-bottom:0">Enregistrez d'abord ce que vous avez changé : l'essai porte sur le réglage enregistré.</p>
      {:else}
        <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={essayer}>{essai ? 'Refaire l’essai' : 'Essayer le copilote'}</button></div>
      {/if}
      {#if essai && dit}
        <div role="status" data-essai={essai.outcome}>
          <p><strong>{dit.title}</strong> {dit.todo}</p>
          {#if essai.message}<p class="small">Le service dit : « <span class="du-service">{essai.message}</span> »</p>{/if}
          {#if essai.outcome === 'unreadable'}<LibelleACopier quoi="adresse" libelle={location.origin} />{/if}
        </div>
      {/if}
    </div>
  {:else}
    <h2>Avant de l'utiliser</h2>
    <div class="card warn">
      <ul>{#each copilotWarning(reglage) as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={accepter}>Accepter d'échanger avec {copilotService(reglage)}</button>
      </div>
    </div>
  {/if}

  <h2>Retirer</h2>
  <div class="card">
    <p class="small muted" style="margin-top:0">Le retrait efface de cet appareil l'adresse, le modèle de langage, la clé et votre accord.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn danger" onclick={retirer}>Retirer le copilote</button></div>
  </div>
{/if}

<style>
  .champs { display: grid; gap: 12px; }
  .champs p { margin: 4px 0 0; }
  ul { margin: 0; padding-left: 20px; display: grid; gap: 6px; overflow-wrap: anywhere; }
  [data-essai] { margin-top: 10px; }
  details ul { margin-top: 6px; }
  summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
  .btn { overflow-wrap: anywhere; }
  .du-service { overflow-wrap: anywhere; }
</style>
