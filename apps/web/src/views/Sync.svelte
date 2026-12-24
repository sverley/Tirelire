<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { invitationEffect, invitationEffectText, KEY_CHANGE_WARNING, readInvitation, REFUSAL_MESSAGES, relayAddress, runSync, setRelayAddress, skippedDepositsText, TOO_RECENT_DEPOSIT_TEXT, UNANSWERED_REQUEST_TEXT, type DepositsResult, type SyncResult } from '@tirelire/core';
  import { WebRtcPeer } from '../lib/webrtc';
  import { relaySync } from '../lib/relay';
  import { adresseDeLApplication } from '../lib/invitation';
  import QRCode from 'qrcode';
  import Conflits from '../lib/Conflits.svelte';
  import HorlogesEnAvance from '../lib/HorlogesEnAvance.svelte';
  import { nomDeLAppareil, nommerLAppareil } from '../lib/nomDeLAppareil';

  // --- Appareil ---------------------------------------------------------------
  let deviceName = $state(nomDeLAppareil());
  function saveDevice() {
    msg = nommerLAppareil(deviceName);
  }

  // --- Relier un appareil (#740) ------------------------------------------------
  let invitation = $state('');
  let invitationQr = $state('');
  async function inviter() {
    msg = '';
    invitation = app.inviter();
    invitationQr = await qrDe(invitation);
  }
  /** « Changer la clé » (#742) : la nouvelle invitation se montre aussitôt, que le relais réponde ou non. */
  let changement = $state(false);
  async function changerLaCle() {
    const relais = relayAddress(app.store);
    // Une clé déjà remplacée ailleurs : `changeDatasetKey` n'annonce rien, son salon le sait.
    const previent = relais !== undefined && !app.cleRemplacee;
    const annonce = previent
      ? `Un message chiffré le dira aux autres appareils, par le relais ${relais}.`
      : app.cleRemplacee
        ? 'La clé de ce jeu a déjà été remplacée : aucun message ne partira. Les autres appareils n’apprendront pas d’eux-mêmes que vous la changez ; il faut les réinviter.'
        : 'Aucun relais n’est enregistré : rien ne préviendra les autres appareils.';
    if (!confirm(`Changer la clé de ces données ?\n${KEY_CHANGE_WARNING}\n${annonce}`)) return;
    changement = true;
    try {
      invitation = app.changerLaCle();
      msg = 'La clé est changée. Donnez cette nouvelle invitation aux appareils que vous gardez.';
      invitationQr = await qrDe(invitation);
      if (previent && !(await app.prevenirDuChangement())) msg += ' L’ancien relais n’a pas pu être prévenu : il le sera à une prochaine synchronisation.';
    } catch (err) {
      msg = err instanceof Error ? err.message : String(err);
    } finally {
      changement = false;
    }
  }
  function cacherLInvitation() {
    invitation = '';
    invitationQr = '';
  }
  /** Ce que « Rejoindre » fera de l'invitation reçue, ou pourquoi il ne fera rien. */
  const lue = $derived.by(() => {
    void app.ledger;
    if (!app.invitationRecue.trim()) return undefined;
    try {
      const i = readInvitation(app.invitationRecue);
      const effet = invitationEffect(app.store, i);
      return { possible: effet !== 'refused', dit: invitationEffectText(effet, i) };
    } catch (err) {
      return { possible: false, dit: err instanceof Error ? err.message : String(err) };
    }
  });
  function rejoindre() {
    try {
      const effet = app.rejoindre();
      cacherLInvitation();
      relayUrl = relayAddress(app.store) ?? adresseDuRelaisParDefaut();
      msg = effet === 'join' ? 'Jeu de données rejoint. Synchronisez pour recevoir les données.' : 'Clé enregistrée. Vos données n’ont pas changé.';
    } catch (err) {
      msg = err instanceof Error ? err.message : String(err);
    }
  }

  // --- Direct (WebRTC) --------------------------------------------------------
  type Phase = 'idle' | 'offering' | 'waitAnswer' | 'joining' | 'answered' | 'connecting' | 'syncing' | 'done' | 'error';
  let phase = $state<Phase>('idle');
  let myCode = $state('');
  let myQr = $state('');
  let theirCode = $state('');
  let peer: WebRtcPeer | undefined;
  let result = $state<SyncResult | undefined>(undefined);
  let msg = $state('');
  /** Ce que la caméra est en train de lire. */
  let scanning = $state<false | 'code' | 'invitation'>(false);
  let video: HTMLVideoElement | undefined = $state(undefined);
  let stream: MediaStream | undefined;

  // La main perdue (#593) : la synchronisation en cours s'arrête, la caméra aussi.
  app.arret.addEventListener('abort', () => {
    peer?.close(true);
    stopScan();
  });

  /** Le QR code d'un texte ; vide s'il ne tient pas dedans : le texte se copie. */
  async function qrDe(code: string): Promise<string> {
    try {
      return await QRCode.toDataURL(code, { errorCorrectionLevel: 'L', margin: 1, width: 320 });
    } catch {
      return '';
    }
  }

  async function propose() {
    try {
      phase = 'offering';
      peer = new WebRtcPeer('offer');
      const { code } = await peer.createOffer();
      myCode = code;
      myQr = await qrDe(code);
      phase = 'waitAnswer';
    } catch (err) {
      fail(err);
    }
  }

  async function join() {
    try {
      phase = 'joining';
      peer = new WebRtcPeer('answer');
      const { code } = await peer.acceptOffer(theirCode);
      myCode = code;
      myQr = await qrDe(code);
      phase = 'answered';
      await connectAndSync();
    } catch (err) {
      fail(err);
    }
  }

  async function finishOffer() {
    try {
      if (!peer) return;
      await peer.acceptAnswer(theirCode);
      phase = 'connecting';
      await connectAndSync();
    } catch (err) {
      fail(err);
    }
  }

  async function connectAndSync() {
    if (!peer) return;
    await peer.connected;
    phase = 'syncing';
    result = await runSync(app.store, peer.transport(), { ...(deviceName.trim() ? { name: deviceName.trim() } : {}), timeoutMs: 60_000, signal: app.arret });
    app.reload();
    app.noteSynchronisation('direct');
    app.showConflicts(result.conflicts);
    app.noteClock(result.peer, result.clockAhead);
    peer.close();
    peer = undefined;
    phase = 'done';
  }

  function fail(err: unknown) {
    msg = err instanceof Error ? err.message : String(err);
    phase = 'error';
    peer?.close();
    peer = undefined;
  }

  function resetDirect() {
    peer?.close();
    peer = undefined;
    phase = 'idle';
    myCode = '';
    myQr = '';
    theirCode = '';
    result = undefined;
    stopScan();
  }

  async function copier(texte: string, fait: string) {
    try {
      await navigator.clipboard.writeText(texte);
      msg = fait;
    } catch {
      msg = 'Copie impossible : sélectionnez le texte.';
    }
  }

  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

  async function startScan(pour: 'code' | 'invitation') {
    if (scanning) stopScan();
    try {
      scanning = pour;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      await new Promise((r) => setTimeout(r, 50));
      if (!video) return stopScan();
      video.srcObject = stream;
      await video.play();
      const Detector = (window as unknown as { BarcodeDetector: new (o: { formats: string[] }) => { detect(v: HTMLVideoElement): Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      const detector = new Detector({ formats: ['qr_code'] });
      const loop = async () => {
        if (scanning !== pour || !video) return;
        try {
          const codes = await detector.detect(video);
          if (codes[0]?.rawValue) {
            if (pour === 'invitation') app.invitationRecue = codes[0].rawValue;
            else theirCode = codes[0].rawValue;
            stopScan();
            return;
          }
        } catch {
          /* image pas prête */
        }
        setTimeout(loop, 250);
      };
      void loop();
    } catch (err) {
      msg = `Caméra indisponible : ${err instanceof Error ? err.message : String(err)}`;
      stopScan();
    }
  }
  function stopScan() {
    scanning = false;
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
  }

  // --- Relais -----------------------------------------------------------------
  let relayUrl = $state(relayAddress(app.store) ?? adresseDuRelaisParDefaut());
  let relayBusy = $state(false);
  /** Adresse du relais proposée par défaut : le site lui-même quand il est servi par un hébergement
   * (le dossier `apps/hebergement` y installe `relais.php` à côté de la PWA). */
  function adresseDuRelaisParDefaut(): string {
    return adresseDeLApplication().replace(/\/$/, '');
  }
  function saveRelay() {
    setRelayAddress(app.store, relayUrl);
    msg = 'Relais enregistré.';
  }
  async function doRelay() {
    relayBusy = true;
    /** Ce que chaque lecture a donné : c'est écrit, et se montre même si le dépôt échoue ensuite (I10). */
    const lectures: DepositsResult[] = [];
    const somme = (f: (l: DepositsResult) => number) => lectures.reduce((n, l) => n + f(l), 0);
    const recu = () => {
      const [conflits, passes] = [somme((l) => l.conflicts.length), somme((l) => l.skipped)];
      return {
        lignes: `${somme((l) => l.bundles)} paquets reçus, ${somme((l) => l.applied)} lignes mises à jour`,
        conflits: conflits ? `, ${conflits} modifiées des deux côtés (ci-dessus)` : '',
        aSavoir: `${passes ? ` ${skippedDepositsText(passes)}` : ''}${lectures.at(-1)?.tooRecent ? ` ${TOO_RECENT_DEPOSIT_TEXT}` : ''}`,
      };
    };
    try {
      const r = await relaySync(app.store, { url: relayUrl.trim() }, deviceName.trim() || undefined, app.arret, (l) => {
        lectures.push(l);
        app.reload();
        app.showConflicts(l.conflicts);
        for (const h of l.heard) app.noteClock(h.site, h.clockAhead);
      });
      app.reload();
      const { lignes, conflits, aSavoir } = recu();
      if (r.keyReplaced) {
        cacherLInvitation();
        msg = `Relais : ${lignes}, rien n’a été déposé. ${REFUSAL_MESSAGES['cle-remplacee']}${aSavoir}`;
        return;
      }
      // L'aller-retour a abouti : le relais a accepté notre dépôt, ou avait déjà tout ce que nous avons.
      app.noteSynchronisation('relais');
      msg = `Relais : ${r.pushed} lignes déposées, ${lignes}${conflits}.${aSavoir}`;
    } catch (err) {
      msg = err instanceof Error ? err.message : String(err);
      if (!lectures.length || app.arret.aborted) return;
      app.reload();
      const { lignes, conflits, aSavoir } = recu();
      msg = `Relais : ${lignes}${conflits}.${aSavoir} ${msg}`;
    } finally {
      relayBusy = false;
    }
  }
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ Configuration</a></p>
<h1>Synchronisation</h1>

<Conflits />
<HorlogesEnAvance />
{#if app.cleRemplacee}
  <div class="card"><p class="small" style="margin:0" role="status">{REFUSAL_MESSAGES['cle-remplacee']}</p></div>
{/if}
{#if app.donneesDemandees}
  <div class="card" role="status">
    <p class="small" style="margin:0">Il manque des données à cet appareil. Synchronisez un autre appareil, puis de nouveau celui-ci.</p>
    {#if app.demandeSansReponse}<p class="small" style="margin:8px 0 0">{UNANSWERED_REQUEST_TEXT}</p>{/if}
  </div>
{/if}

<h2>Cet appareil</h2>
<div class="card">
  <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end">
    <label class="f">Nom de l'appareil <input bind:value={deviceName} placeholder="Téléphone" /></label>
    <button class="btn" onclick={saveDevice}>Enregistrer</button>
  </div>
</div>

<h2>Relier un appareil</h2>
<div class="card">
  <p class="small muted">Deux appareils ne se synchronisent que s'ils ont la clé des mêmes données. Elle se transmet par une invitation : l'un invite, l'autre rejoint.</p>
  {#if invitation}
    <p class="small"><strong>Qui a cette invitation peut lire et modifier toutes ces données.</strong> Ne la donnez qu'aux personnes à qui vous voulez les montrer.</p>
    <p class="small">Sur l'autre appareil, scannez ce code, ouvrez cette adresse, ou collez ce texte dans Synchronisation, « Rejoindre ».</p>
    {#if invitationQr}<img src={invitationQr} alt="QR code de l'invitation" style="width:min(320px,100%);image-rendering:pixelated;background:#fff;padding:6px;border-radius:8px" />{/if}
    <label class="f">Invitation (texte) <textarea readonly rows="4" style="width:100%" value={invitation} onfocus={(e) => e.currentTarget.select()}></textarea></label>
    <div class="actions">
      <button class="btn primary" onclick={() => copier(invitation, 'Invitation copiée.')}>Copier l'invitation</button>
      <button class="btn" onclick={cacherLInvitation}>Cacher</button>
    </div>
  {:else if !app.cleRemplacee}
    <div class="actions"><button class="btn primary" onclick={inviter}>Inviter un autre appareil</button></div>
  {/if}
  <label class="f">Invitation reçue <textarea bind:value={app.invitationRecue} rows="3" style="width:100%" placeholder="Collez ici l'invitation de l'autre appareil"></textarea></label>
  {#if canScan}<div class="actions"><button class="btn" onclick={() => (scanning === 'invitation' ? stopScan() : startScan('invitation'))}>{scanning === 'invitation' ? 'Arrêter la caméra' : "Scanner l'invitation"}</button></div>{/if}
  {#if scanning === 'invitation'}<video bind:this={video} muted playsinline style="width:100%;max-height:320px;border-radius:8px"></video>{/if}
  {#if lue}<p class="small" aria-live="polite">{lue.dit}</p>{/if}
  <div class="actions" style="margin-bottom:0">
    <button class="btn" class:primary={lue?.possible} onclick={rejoindre} disabled={!lue?.possible}>Rejoindre</button>
  </div>
  {#if app.aLaCle}
    <p class="small muted" style="margin-top:14px">Quelqu'un quitte le groupe, ou un appareil est perdu : changez la clé, puis réinvitez les autres. Leurs données restent.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={changerLaCle} disabled={relayBusy || changement}>Changer la clé</button></div>
  {/if}
</div>

<h2>Direct, d'appareil à appareil</h2>
<div class="card">
  {#if !app.aLaCle}
    <p class="small muted">Sans serveur. Reliez d'abord les deux appareils : invitez l'autre appareil, ou rejoignez-le avec son invitation, ci-dessus.</p>
  {:else}
  <p class="small muted">Sans serveur, sur le même Wi‑Fi (et souvent au-delà). L'un propose et montre un QR code, l'autre le scanne et montre sa réponse, le premier la scanne : la connexion s'établit et les changements s'échangent.</p>
  {#if phase === 'idle'}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={propose}>Proposer</button>
      <button class="btn" onclick={() => (phase = 'joining')}>Répondre à un code</button>
    </div>
  {:else if phase === 'offering'}
    <p class="muted">Préparation de l'offre…</p>
  {:else if phase === 'waitAnswer' || phase === 'answered'}
    <p class="small">{phase === 'waitAnswer' ? '1. Faites scanner ce code par l’autre appareil (« Répondre à un code »).' : 'Faites scanner ce code par l’appareil qui a proposé.'}</p>
    {#if myQr}<img src={myQr} alt="QR code" style="width:min(320px,100%);image-rendering:pixelated;background:#fff;padding:6px;border-radius:8px" />{/if}
    <div class="actions"><button class="btn small" onclick={() => copier(myCode, 'Code copié.')}>Copier le code texte</button></div>
    {#if phase === 'waitAnswer'}
      <p class="small">2. Puis scannez (ou collez) la réponse de l'autre appareil :</p>
      {#if canScan}<div class="actions"><button class="btn" onclick={() => (scanning === 'code' ? stopScan() : startScan('code'))}>{scanning === 'code' ? 'Arrêter la caméra' : 'Scanner la réponse'}</button></div>{/if}
      {#if scanning === 'code'}<video bind:this={video} muted playsinline style="width:100%;max-height:320px;border-radius:8px"></video>{/if}
      <label class="f">Réponse (code texte) <textarea bind:value={theirCode} rows="3" style="width:100%"></textarea></label>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={finishOffer} disabled={!theirCode.trim()}>Connecter</button>
        <button class="btn" onclick={resetDirect}>Annuler</button>
      </div>
    {:else}
      <p class="muted">En attente de la connexion…</p>
    {/if}
  {:else if phase === 'joining'}
    <p class="small">Scannez (ou collez) le code de l'appareil qui propose :</p>
    {#if canScan}<div class="actions"><button class="btn" onclick={() => (scanning === 'code' ? stopScan() : startScan('code'))}>{scanning === 'code' ? 'Arrêter la caméra' : 'Scanner le code'}</button></div>{/if}
    {#if scanning === 'code'}<video bind:this={video} muted playsinline style="width:100%;max-height:320px;border-radius:8px"></video>{/if}
    <label class="f">Code (texte) <textarea bind:value={theirCode} rows="3" style="width:100%"></textarea></label>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={join} disabled={!theirCode.trim()}>Répondre</button>
      <button class="btn" onclick={resetDirect}>Annuler</button>
    </div>
  {:else if phase === 'connecting'}
    <p class="muted">Connexion…</p>
  {:else if phase === 'syncing'}
    <p class="muted">Échange des changements…</p>
  {:else if phase === 'done' && result}
    <div class="card accent" style="margin:0">
      <strong>Synchronisé avec {result.peerName ?? result.peer}</strong>
      <div class="row"><div class="label">Envoyés</div><div class="num">{result.sent}</div></div>
      <div class="row"><div class="label">Reçus / appliqués</div><div class="num">{result.received} / {result.applied}</div></div>
      {#if result.conflicts.length}<div class="row"><div class="label">Modifiées des deux côtés</div><div class="num">{result.conflicts.length}</div></div>{/if}
    </div>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={resetDirect}>Terminer</button></div>
  {:else if phase === 'error'}
    <div class="err">{msg}</div>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={resetDirect}>Réessayer</button></div>
  {/if}
  {/if}
</div>

<h2>Par un serveur privé (relais)</h2>
<div class="card">
  <p class="small muted">Un serveur à vous stocke des paquets chiffrés sans pouvoir les lire : soit le petit serveur Node (dossier <span class="num">apps/relay</span>), soit ce site lui-même quand il est installé sur un hébergement web (dossier <span class="num">apps/hebergement</span>, adresse proposée d'office). Donnez la même adresse sur tous les appareils reliés.</p>
  <div class="grid" style="display:grid;gap:10px">
    <label class="f">Adresse du relais <input bind:value={relayUrl} placeholder="https://maison.exemple.fr/tirelire" /></label>
  </div>
  {#if app.aLaCle}
    <p class="small">« Synchroniser maintenant » dépose à cette adresse vos données chiffrées : le serveur les garde sans pouvoir les lire, et seuls les appareils reliés le peuvent.</p>
  {:else}
    <p class="small">Reliez d'abord un appareil, ci-dessus : sans la clé, rien ne se synchronise et rien n'est envoyé.</p>
  {/if}
  <div class="actions" style="margin-bottom:0">
    <button class="btn" onclick={saveRelay}>Enregistrer</button>
    <button class="btn primary" onclick={doRelay} disabled={relayBusy || !relayUrl.trim() || !app.aLaCle}>{relayBusy ? 'Échange…' : 'Synchroniser maintenant'}</button>
  </div>
</div>

{#if msg && phase !== 'error'}<p class="small">{msg}</p>{/if}
