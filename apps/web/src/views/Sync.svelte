<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { app, dejaTenuDit, LectureInterrompue, PasEnregistre, RELAIS_ARRETE } from '../lib/state.svelte';
  import {
    approveEntry, cancelInvitation, COMMAND_LINE_ADDRESS, createEntryAnswer, currentEntryRequest, currentInvitation, currentInvitationText, DEVICE_LOST_WARNINGS, ENTRY_ROOM_CLOSED_TEXT, ENTRY_UNANSWERED_TEXT, enterDirect, entryReplyText, entryRequestText, FIRST_INVITATION_WARNING,
    FormatRefused, groupNeededText, inviteThroughRelay, inviteToGroup, joinEntryText, KEY_HASH, LLM_AS_DEVICE_WARNING, LLM_ASKING_TEXT, LLM_INVITATION_TEXT, LLM_WARNINGS, llmWaitingText, memberList, memberName, numberInGroups, readEntryAnswer, readEntryInvitation, readEntryReply, readEntryRequest, readKeyAnnouncement,
    refuseBeforeGroup, refuseEntry, REFUSAL_MESSAGES, replacedElsewhere, RELAY_ERASE_OFFER, RELAY_STOPPED_TEXT, relayAddressProblem, relayStoppedText, serveEntryThroughRelay, skippedDepositsText, syncGroup, TOO_RECENT_DEPOSIT_TEXT, UNANSWERED_REQUEST_TEXT, welcomeDirect,
    type DepositsResult, type DirectReceipt, type EntryAsking, type EntryReply, type GroupSyncResult, type SyncResult,
  } from '@tirelire/core';
  import { CADENCE, LIMITE } from '../lib/attente';
  import { veille } from '../lib/veille.svelte';
  import ChoixRelais from '../lib/ChoixRelais.svelte';
  import Confirmer from '../lib/Confirmer.svelte';
  import AilleursParPasskey from '../lib/AilleursParPasskey.svelte';
  import { demanderLaPasskey, passkeyPossible } from '../lib/passkey';
  import AppareilsDuGroupe from '../lib/AppareilsDuGroupe.svelte';
  import { WebRtcPeer } from '../lib/webrtc';
  import { adresseDeLApplication, relaisPropose } from '../lib/invitation';
  import { revealed } from '../lib/actions';
  import QRCode from 'qrcode';
  import NomsDesJeux from '../lib/NomsDesJeux.svelte';
  import { nomsProposes } from '../lib/jeux';
  import Conflits from '../lib/Conflits.svelte';
  import RecuDUnLlm from '../lib/RecuDUnLlm.svelte';
  import HorlogesEnAvance from '../lib/HorlogesEnAvance.svelte';
  import { nomDeLAppareil, nommerLAppareil } from '../lib/nomDeLAppareil';

  // --- Appareil ---------------------------------------------------------------
  let deviceName = $state(nomDeLAppareil());
  function saveDevice() {
    msg = nommerLAppareil(deviceName);
  }
  const monNom = () => deviceName.trim() || undefined;

  // --- Ce que l'écran dit -------------------------------------------------------
  let msg = $state('');
  /** L'écran est quitté : plus rien ne se lance de lui-même. */
  let quitte = false;
  const texteDe = (err: unknown) => (err instanceof Error ? err.message : String(err));
  /** Laisse l'écran se rendre avant un calcul qui l'arrêterait. */
  const apresLeRendu = async () => {
    await tick();
    await new Promise((r) => setTimeout(r, 20));
  };

  /** Le QR code d'un texte ; vide s'il ne tient pas dedans : le texte se copie. */
  async function qrDe(code: string): Promise<string> {
    try {
      return await QRCode.toDataURL(code, { errorCorrectionLevel: 'L', margin: 2, scale: 6 });
    } catch {
      return '';
    }
  }

  // --- Où l'on en est, d'après ce que l'appareil garde (#925) ------------------------
  const groupe = $derived(app.groupe);
  const demande = $derived(groupe.request);
  /** L'invitation en cours, tant qu'elle vaut. */
  const enCours = $derived(groupe.invitation?.until !== undefined ? groupe.invitation : undefined);
  /** Hors du groupe : rien ne s'échange, sauf ce que le cœur laisse à qui attend la nouvelle clé. */
  const dehors = $derived(groupe.standing);
  const peutSynchroniser = $derived(app.aLaCle && !app.aApprouver && (!dehors || dehors.status === 'waiting'));
  /** Cet appareil n'est entré que comme un LLM (#926) : il n'invite personne. */
  const jeSuisUnLlm = $derived(!!groupe.members?.some((m) => m.here && m.kind === 'assistant'));
  const peutInviter = $derived(jeSuisUnLlm ? false : app.aApprouver ? !app.cleRemplacee : dehors ? dehors.status === 'closed' : !app.cleRemplacee);
  const ceJeu = $derived(app.nomDuJeu ? `Cela ne vaut que pour le jeu de données « ${app.nomDuJeu} ».` : '');

  // --- L'échange par le relais ----------------------------------------------------
  let relayBusy = $state(false);
  interface Passage extends GroupSyncResult {
    /** Ce qui s'est passé, à montrer. */
    dit: string;
    issue: 'fait' | 'echec' | 'dehors';
    /** Lignes reçues et écrites, même si le dépôt a échoué ensuite. */
    recues: number;
    /** Un geste, ou l'écran quitté, l'a arrêté. */
    arrete: boolean;
  }
  /** Ce que des lectures du relais ont écrit : cela se montre à mesure, même si la suite échoue (I10). */
  function lecteur(enAttendant: boolean) {
    const { store } = app;
    const lectures: DepositsResult[] = [];
    const somme = (f: (l: DepositsResult) => number) => lectures.reduce((n, l) => n + f(l), 0);
    return {
      lectures,
      recues: () => somme((l) => l.applied),
      bilan() {
        const [conflits, passes] = [somme((l) => l.conflicts.length), somme((l) => l.skipped)];
        return {
          neuf: somme((l) => l.bundles + l.skipped + l.asking.length) > 0,
          lignes: `${somme((l) => l.bundles)} paquets reçus, ${somme((l) => l.applied)} lignes mises à jour${conflits ? `, ${conflits} modifiées des deux côtés (ci-dessus)` : ''}`,
          aSavoir: `${passes ? ` ${skippedDepositsText(passes)}` : ''}${lectures.at(-1)?.tooRecent ? ` ${TOO_RECENT_DEPOSIT_TEXT}` : ''}`,
        };
      },
      recevoir: (l: DepositsResult) => {
        lectures.push(l);
        if (!app.tient(store)) return;
        if (l.applied || !enAttendant) app.reload();
        app.showConflicts(l.conflicts);
        app.noteLlm(l);
        for (const h of l.heard) app.noteClock(h.site, h.clockAhead);
      },
    };
  }
  const options = (signal: AbortSignal, lu: ReturnType<typeof lecteur>) => {
    const { store } = app;
    return { name: monNom(), signal, held: app.tenuAilleurs, received: lu.recevoir, beforeSending: () => app.garderAvantDEnvoyer(store), show: (aVoir: Parameters<typeof app.montrerAvantDEcrire>[0], s?: AbortSignal) => app.montrerAvantDEcrire(aVoir, s) };
  };

  /** Tout ce qui attend, d'un seul appel (`syncGroup`) ; sans `url`, seulement ce qui fait entrer. `enAttendant` : l'un des passages répétés de l'attente (#31). */
  async function passer(url: string | undefined, enAttendant = false, arret: AbortSignal = app.arret): Promise<Passage> {
    app.aLire?.abandonner(); // un échange qui attendait d'être lu, lancé d'un écran quitté : celui-ci retrouve ses conflits
    app.finDeLEchange = '';
    const { store } = app;
    const lu = lecteur(enAttendant);
    const relais = app.signalDuRelais(arret);
    /** Arrêté par un geste (« Arrêter le relais », « Rejoindre ») : il n'y a rien à en dire. */
    const arrete = () => relais.signal.aborted;
    const rendre = (r: GroupSyncResult, issue: Passage['issue'], dit: string): Passage => ({ ...r, issue, dit, recues: lu.recues(), arrete: arrete() });
    let r: GroupSyncResult = { arrived: [] };
    let echec: unknown;
    try {
      if (!currentEntryRequest(store)?.relay) refuseBeforeGroup(store);
      r = await syncGroup(store, url?.trim(), options(relais.signal, lu));
      echec = r.failure?.err;
    } catch (err) {
      echec = err;
    } finally {
      relais.fini();
    }
    if (!app.tient(store)) return rendre(r, 'echec', '');
    const { lignes, aSavoir, neuf } = lu.bilan();
    if (lu.lectures.length && (!enAttendant || neuf)) app.reload();
    else app.lireDates();
    if (r.entry?.reply) await repondu(r.entry.reply, lu.recues());
    for (const n of r.sync?.toApproveAgain ?? []) if (!app.aReapprouver.includes(n || 'un appareil sans nom')) app.aReapprouver = [...app.aReapprouver, n || 'un appareil sans nom'];
    if (r.arrived.length) arriver(r.arrived.map((a) => a.name).join(', '), lu.recues());
    // Déjà membre, il n'arrive pas : il se revoit.
    else if (approuve?.parRelais && vuDe(approuve.id) !== approuve.vu) arriver(approuve.nom, lu.recues());
    if (r.host?.closed.length) msg = `La réponse n’a pas pu être remise à ${r.host.closed.map((n) => `« ${memberName(n)} »`).join(', ')} : l’invitation était déjà fermée au relais. Invitez-le de nouveau.`;
    if (!app.tient(store)) return rendre(r, 'fait', '');
    const recu = lu.lectures.length ? `Relais : ${lignes}.${aSavoir} ` : '';
    if (r.sync?.keyReplaced || r.sync?.standing) return rendre(r, 'dehors', `${recu}${r.sync.standing?.text ?? REFUSAL_MESSAGES['cle-remplacee']}`);
    if (echec !== undefined) {
      const seTaire = arrete() || (quitte && echec instanceof LectureInterrompue);
      return rendre(r, 'echec', `${recu}${seTaire ? '' : texteDe(echec)}`.trim());
    }
    // L'aller-retour a abouti : le relais a accepté notre dépôt, ou avait déjà tout ce que nous avons.
    if (r.sync && (!enAttendant || neuf || r.sync.pushed)) app.noteSynchronisation('relais');
    return rendre(r, 'fait', r.sync ? `Relais : ${r.sync.pushed} lignes déposées, ${lignes}.${aSavoir}` : '');
  }
  /** Le même, demandé par un geste : un seul à la fois. */
  async function passerSeul(url: string | undefined): Promise<Passage> {
    app.arreterLesEchangesParLeRelais(); // le dernier geste l'emporte : un échange qui attend encore ne reprend pas (#851)
    relayBusy = true;
    try {
      const e = await passer(url);
      if (quitte) app.direLaFin(e.dit);
      return e;
    } finally {
      relayBusy = false;
    }
  }
  async function synchroniser() {
    msg = (await passerSeul(app.relais!)).dit;
  }
  /** La coupure d'une radiation est en cours : rien ne relance un échange à sa place, mais le relais se quitte et un autre geste l'arrête (#851). */
  let coupure = $state(false);
  /** Après une radiation : la coupure part aussitôt. Ce qui en reste, la liste le dit. */
  async function couper() {
    app.arreterLesEchangesParLeRelais();
    coupure = true;
    try {
      const e = await passer(app.relais);
      if (e.issue !== 'fait' && !e.arrete) msg = e.dit;
      if (quitte) app.direLaFin(e.dit);
    } finally {
      coupure = false;
    }
  }

  /** Avec qui cet appareil vient d'être relié. */
  let lien = $state<{ nom: string; recues: number; envoyees?: number; conflits?: number } | undefined>(undefined);
  function arriver(nom: string, recues: number, plus: { envoyees?: number; conflits?: number } = {}) {
    lien = { nom, recues, ...plus };
    if (approuve?.nom === nom || !approuve || approuve.parRelais) approuve = undefined;
  }

  // --- Attendre l'autre appareil (#31, #925) -----------------------------------------
  /** Celui que l'on vient d'approuver, jusqu'à ce qu'il arrive. */
  let approuve = $state<{ nom: string; parRelais: boolean; id: string; vu: number | undefined; llm: boolean } | undefined>(undefined);
  /** Le relais n'a pas répondu à la dernière lecture : l'attente continue. */
  let muet = $state('');
  let visible = $state(typeof document === 'undefined' || !document.hidden);
  const vuDe = (id: string) => app.groupe.members?.find((m) => m.id === id)?.lastSeen;
  const reponsesAuRelais = $derived(groupe.replies.some((r) => r.relay));
  /**
   * Ce que l'écran attend du relais : la réponse à la demande d'ici ; qui demande à entrer ; l'arrivée de qui est approuvé, ou des données demandées en entrant.
   * L'écran ouvert, et rien d'autre (C6) : caché, quitté ou verrouillé, l'attente s'arrête, et reprend d'elle-même.
   */
  const attente = $derived.by(() => {
    if (!visible || veille.ferme) return undefined;
    if (demande?.relay && !demande.expired) return 'reponse' as const;
    if (reponsesAuRelais || (approuve?.parRelais && app.relais)) return 'arrivee' as const;
    if (enCours?.relay && enCours.status !== 'several') return 'demande' as const;
    return vientDEntrer && app.donneesDemandees && app.relais ? ('donnees' as const) : undefined;
  });
  /** Cet appareil vient d'entrer : ce qui lui manque encore s'attend. */
  let vientDEntrer = $state(false);
  $effect(() => {
    if (!attente) return;
    const quoi = attente;
    const arret = new AbortController();
    void untrack(() => boucle(quoi, arret.signal));
    return () => arret.abort();
  });
  async function boucle(quoi: 'reponse' | 'arrivee' | 'demande' | 'donnees', arret: AbortSignal) {
    // Chaque passage tient encore l'écran : ce qui change ce que l'on attend arrête celui-ci, qui finit alors ce qu'il faisait.
    const fini = performance.now() + LIMITE;
    while (!arret.aborted && !quitte && !passages.signal.aborted) {
      if (performance.now() > fini) {
        // Personne n'est venu : la suite se fera à une synchronisation.
        [approuve, vientDEntrer] = [undefined, false];
        return;
      }
      if (!relayBusy && !coupure && !app.aLire && !confirmation) {
        const e = await passer(quoi === 'arrivee' || quoi === 'donnees' ? app.relais : undefined, true, passages.signal);
        if (quitte) return;
        if (!e.arrete) muet = e.issue === 'echec' ? e.dit : '';
        if (e.issue === 'dehors') msg = e.dit;
        if (e.entry?.status === 'closed') return void renoncerALaDemande(ENTRY_ROOM_CLOSED_TEXT);
      }
      await new Promise<void>((suite) => {
        const reveil = setTimeout(suite, CADENCE);
        arret.addEventListener('abort', () => (clearTimeout(reveil), suite()), { once: true });
      });
    }
    muet = '';
  }

  // La main perdue (#593), ou un autre jeu qui s'ouvre (#299) : ce qui s'échange s'arrête, la caméra aussi. L'écran quitté, de même.
  const passages = new AbortController();
  const toutArreter = () => {
    passages.abort();
    arretDuDirect?.abort();
    peer?.close(true);
    stopScan();
  };
  $effect(() => {
    const { arret } = app;
    arret.addEventListener('abort', toutArreter);
    return () => arret.removeEventListener('abort', toutArreter);
  });
  onDestroy(() => {
    quitte = true;
    app.finDeLEchange = '';
    toutArreter();
  });

  // --- Inviter (#740, #31, #925) ------------------------------------------------------
  /** `llm` : ce qu'autoriser un LLM entraîne ; `avertissement` : la première invitation d'un jeu d'avant ; `perdu` : le même, sans l'appareil qui en a changé la clé (#965) ; `choix` : la question du relais ; `envoi` : les données partent, ou la connexion se prépare. */
  let etape = $state<'repos' | 'llm' | 'avertissement' | 'perdu' | 'choix' | 'envoi' | 'echec'>('repos');
  let echec = $state('');
  /** L'invitation montrée : son texte, et son QR code. */
  let invitation = $state('');
  let invitationQr = $state('');
  /** L'offre de l'invitation en cours, tant que la connexion qu'elle propose est ouverte. */
  let offre = $state('');
  const proposee = relaisPropose();
  /** L'adresse que l'on accepterait, et si on la saisit. */
  let adresse = $state(app.relais ?? proposee);
  let saisie = $state(false);
  const adresseBonne = $derived(!!adresse.trim() && !relayAddressProblem(adresse));
  const heure = (ms: number) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  /** Celui que l'on invite est un LLM (#926) : ni QR code, ni connexion directe, et son invitation n'est pas une adresse à ouvrir. */
  let pourUnLlm = $state(false);
  const monAdresse = (llm: boolean) => (llm ? {} : { appAddress: adresseDeLApplication() });
  /** L'utilisateur a dit que l'appareil qui a changé la clé est perdu (#965). Une fois le groupe commencé, cela ne sert plus. */
  let perdu = $state(false);
  const peutDirePerdu = $derived(app.aApprouver && app.cleRemplacee);
  const pourInviter = () => ({ kind: pourUnLlm ? ('assistant' as const) : ('appareil' as const), name: monNom(), ...monAdresse(pourUnLlm), ...(perdu && replacedElsewhere(app.store) ? { deviceLost: true } : {}) });
  /** L'invitation montrée, ou la dernière, est celle d'un LLM. */
  const inviteUnLlm = $derived(groupe.invitation?.kind === 'assistant');

  // Rechargée, déverrouillée ou de retour sur l'écran, l'invitation se retrouve (#925) ; périmée ou servie, elle s'efface.
  $effect(() => {
    const attend = enCours?.status === 'waiting';
    untrack(() => {
      if (!attend) return void ([invitation, invitationQr] = ['', '']);
      if (invitation) return;
      void montrer(currentInvitationText(app.store, { name: monNom(), ...monAdresse(inviteUnLlm) }) ?? '');
    });
  });
  // Périmée, une connexion directe que personne n'a prise ne mène plus à rien.
  $effect(() => {
    if (groupe.invitation?.status === 'expired') untrack(() => invitant && direct === 'non' && fermerLeDirect());
  });
  async function montrer(texte: string) {
    invitation = texte;
    invitationQr = texte && !inviteUnLlm ? await qrDe(texte) : '';
    if (invitation !== texte) invitationQr = '';
  }
  async function repartir() {
    msg = echec = '';
    lien = approuve = dejaTenu = undefined;
    perdu = false;
    confirmation = undefined;
    versLesPaquets = false;
    fermerLeDirect();
    pourUnLlm = false; // la nature d'une invitation d'avant ne vaut pas pour la suivante (#926)
    etape = 'repos';
  }
  function choisir(autre = false) {
    adresse = app.relais ?? (adresse || proposee);
    saisie = autre;
    etape = 'choix';
  }
  async function inviter() {
    await repartir();
    await inviterMaintenant();
  }
  /** « Autoriser un LLM » : ce que cela entraîne d'abord, avant qu'aucune invitation n'existe. */
  async function autoriser() {
    await repartir();
    pourUnLlm = true;
    etape = 'llm';
  }
  /** La nature de la dernière invitation, si elle est périmée : c'est elle que l'on refait. */
  const perimee = $derived(groupe.invitation?.status === 'expired' ? (groupe.invitation.kind ?? 'appareil') : undefined);
  async function inviterMaintenant() {
    if (app.aApprouver) etape = 'avertissement';
    else await inviterParLaVoieChoisie();
  }
  /** « Je n’ai plus cet appareil » : ce que cela fait, d'abord. */
  async function direPerdu() {
    await repartir();
    etape = 'perdu';
  }
  async function commencerSansLui() {
    perdu = true;
    await inviterParLaVoieChoisie();
  }
  async function inviterParLaVoieChoisie() {
    if (app.relais) await inviterParLeRelais(app.relais);
    else if (app.sansRelais) await inviterEnDirect();
    else choisir();
  }
  /** Dépose tout ce que tient cet appareil, puis montre l'invitation : l'autre aura tout, même si celui-ci se ferme. La première commence le groupe. */
  async function inviterParLeRelais(url: string) {
    parInternet = false;
    adresse = url.trim();
    etape = 'envoi';
    app.arreterLesEchangesParLeRelais();
    relayBusy = true;
    const { store } = app;
    const lu = lecteur(false);
    const relais = app.signalDuRelais(app.arret);
    try {
      const texte = await inviteThroughRelay(store, adresse, { ...pourInviter(), ...options(relais.signal, lu) });
      if (!app.tient(store)) return;
      invitation = '';
      app.noteSynchronisation('relais');
      app.reload();
      etape = 'repos';
      await montrer(texte);
      const { lignes, aSavoir } = lu.bilan();
      if (lu.recues() || aSavoir) msg = `Relais : ${lignes}.${aSavoir}`;
    } catch (err) {
      if (!app.tient(store)) return;
      app.reload();
      if (relais.signal.aborted) return void (etape = 'repos');
      const dehorsMaintenant = app.groupe.standing?.text ?? (app.cleRemplacee && !perdu ? (groupNeededText(store) ?? REFUSAL_MESSAGES['cle-remplacee']) : undefined);
      if (dehorsMaintenant) {
        etape = 'repos';
        msg = `${dehorsMaintenant} Aucune invitation n’est faite.`;
        return;
      }
      echec = texteDe(err);
      etape = 'echec';
    } finally {
      relais.fini();
      relayBusy = false;
    }
  }
  /** Sans relais : le choix se retient, sauf si ce jeu en a déjà un, qu'il garde. */
  async function inviterSansRelais() {
    if (!app.relais) app.refuserLeRelais();
    await inviterEnDirect();
  }
  function annulerLInvitation() {
    cancelInvitation(app.store);
    app.arreterLesEchangesParLeRelais();
    fermerLeDirect();
    confirmation = undefined;
    app.lireDates();
    msg = 'L’invitation est annulée : plus personne ne peut entrer avec elle.';
    void app.suivreLaPasskey(); // ce geste a pu arrêter ce qu'elle déposait (#927)
  }

  // --- Approuver, refuser (#925, points 6 à 8) -----------------------------------------
  /** La demande que l'on confirme : celle que l'on a vue. */
  let confirmation = $state<EntryAsking | undefined>(undefined);
  /** Rend la main à la connexion directe, qui attend la décision. */
  let decider: (() => void) | undefined;
  /** Confirmé : relit d'abord qui demande, car un autre a pu se présenter entre-temps. */
  async function approuver(vu: EntryAsking) {
    const { store } = app;
    const { relay } = enCours ?? {};
    if (relay) {
      app.arreterLesEchangesParLeRelais();
      const relais = app.signalDuRelais(app.arret);
      const trop = setTimeout(() => app.arreterLesEchangesParLeRelais(), 5000);
      await serveEntryThroughRelay(store, { signal: relais.signal, name: monNom() }).catch(() => undefined);
      clearTimeout(trop);
      relais.fini();
    }
    if (!app.tient(store)) return;
    try {
      approveEntry(store, vu);
    } catch (err) {
      if (!(err instanceof FormatRefused)) throw err;
      confirmation = undefined;
      app.lireDates();
      msg = err.message;
      return;
    }
    confirmation = undefined;
    app.lireDates();
    await remettre(vu, true);
  }
  async function refuser(vu: EntryAsking) {
    try {
      refuseEntry(app.store, vu);
    } catch (err) {
      msg = texteDe(err);
      app.lireDates();
      return;
    }
    app.lireDates();
    await remettre(vu, false);
  }
  /** La réponse qui n'a pas pu partir, et ce que l'écran en dit : une fois partie, cela ne se dit plus. */
  let nonPartie = $state<{ id: string; dit: string } | undefined>(undefined);
  $effect(() => {
    if (!nonPartie || app.groupe.replies.some((r) => r.id === nonPartie!.id)) return;
    if (msg === nonPartie.dit) msg = '';
    nonPartie = undefined;
  });
  /** Donne la réponse : par la connexion directe qui l'attend, par le relais, ou par un texte que l'écran propose. */
  async function remettre({ id, name }: EntryAsking, accorde: boolean) {
    const due = app.groupe.replies.find((r) => r.id === id);
    const nom = memberName(name, due?.kind);
    msg = accorde ? '' : `« ${nom} » est refusé : rien ne lui a été donné.`;
    if (accorde) approuve = { nom, parRelais: !!due?.relay, id, vu: vuDe(id), llm: due?.kind === 'assistant' };
    if (decider) return decider();
    if (!due?.relay) return;
    const e = await passerSeul(app.relais);
    if (quitte || !app.tient(app.store)) return;
    if (app.groupe.replies.some((r) => r.id === id)) nonPartie = { id, dit: (msg = `La réponse à « ${nom} » n’a pas pu partir : elle partira à la prochaine synchronisation. ${e.dit}`) };
    else if (e.issue !== 'fait') msg = e.dit;
  }

  /** La réponse à remettre par un texte : celle de qui n'est passé ni par le relais, ni en direct. */
  let reponseTexte = $state<{ id: string; texte: string; accorde: boolean; remise: () => void } | undefined>(undefined);
  /** Une fois la réponse donnée ou lue, les données passent par un paquet, dans chaque sens. */
  let versLesPaquets = $state<false | 'appareil' | 'llm'>(false);
  async function copierLaReponse(id: string) {
    const r = await entryReplyText(app.store, id);
    if (!r) return void app.lireDates();
    reponseTexte = { id, texte: r.text, accorde: r.accepted, remise: r.delivered };
    await copier(r.text, 'Réponse copiée.');
  }
  function reponseDonnee() {
    const llm = app.groupe.replies.find((r) => r.id === reponseTexte?.id)?.kind === 'assistant';
    versLesPaquets = reponseTexte?.accorde ? (llm ? 'llm' : 'appareil') : false;
    reponseTexte?.remise();
    reponseTexte = approuve = undefined;
    app.lireDates();
  }

  /** Ce que l'autre appareil a rendu, collé par qui invite : la réponse d'une connexion directe, ou une demande. */
  let recuDeLAutre = $state('');
  let refusDuTexte = $state('');
  async function lireCeQuIlRend() {
    refusDuTexte = '';
    try {
      if (peer && offre && !/#entree=/.test(recuDeLAutre)) return await connecter();
      await readEntryRequest(app.store, recuDeLAutre);
      recuDeLAutre = '';
      app.lireDates();
    } catch (err) {
      refusDuTexte = texteDe(err);
    }
  }

  // --- Rejoindre (#740, #31, #925) -------------------------------------------------------
  /** Ce que « Rejoindre » fera de l'invitation reçue, ou pourquoi il ne fera rien. Une annonce de clé se colle au même endroit. */
  const lue = $derived.by(() => {
    void app.ledger;
    const texte = app.invitationRecue;
    if (!texte.trim()) return undefined;
    if (texte.replace(/\s+/g, '').includes(KEY_HASH)) return { possible: true, annonce: true, dit: 'C’est l’annonce qu’un de vos appareils a donnée, après en avoir radié un. Lisez-la pour continuer avec lui.' };
    try {
      const i = readEntryInvitation(texte);
      const effet = app.effetDInvitation(i.dataset);
      const tenu = effet === 'other' ? app.jeuTenu(i.dataset) : undefined;
      const attend = effet === 'waiting' ? app.jeuQuiAttend(i.dataset) : undefined;
      const membre = effet === 'key' && !dehors && !!i.offer && !!memberList(app.store)?.members.some((m) => m.id === i.by);
      return { possible: effet !== 'refused', dit: joinEntryText(effet, { host: i.name, heldName: (tenu ?? attend)?.nom, memberHere: membre }), i, effet, membre, jeu: effet === 'key' ? app.nomDuJeu : tenu?.nom };
    } catch (err) {
      return { possible: false, dit: texteDe(err) };
    }
  });
  const offreLue = $derived(!!lue?.i?.offer);
  async function lireLAnnonce() {
    msg = '';
    try {
      const r = await readKeyAnnouncement(app.store, app.invitationRecue);
      app.invitationRecue = '';
      if (r.toApproveAgain?.length) app.aReapprouver = r.toApproveAgain.map((n) => n || 'un appareil sans nom');
      app.reload();
      msg = r.standing ? '' : r.outcome === 'known' ? 'Cet appareil le savait déjà : rien ne change.' : 'C’est fait : cet appareil continue avec les autres. Il n’a rien d’autre à faire.';
    } catch (err) {
      msg = texteDe(err);
    }
  }
  async function rejoindre(parRelais: boolean) {
    if (lue?.annonce) return lireLAnnonce();
    const { i, effet } = lue ?? {};
    if (!i) return;
    app.arreterLesEchangesParLeRelais(); // celui qui attendait portait sur ce que l'on quitte peut-être (#224)
    const internet = choixDInternet();
    await repartir();
    relayBusy = true;
    try {
      await apresLeRendu();
      if (effet === 'join') await app.relireLesJeux(); // une autre page a pu y demander depuis (#965)
      if (effet !== 'key' && (effet !== 'join' || app.effetDInvitation(i.dataset) !== 'join')) {
        // Un autre jeu s'ouvre (#299) : la suite se fait dans son écran, monté neuf.
        await app.rejoindreACote(parRelais, noms, internet);
        return;
      }
      app.rejoindre(parRelais);
    } catch (err) {
      msg = texteDe(err);
      return;
    } finally {
      relayBusy = false;
    }
    if (!parRelais && i.offer) await repondre(i.offer, internet);
  }
  /** Les noms des jeux, quand l'invitation en ajoute un (#299). */
  let noms = $state(nomsProposes(app.jeux));
  let nomsRefuses = $state(false);
  const besoinDeNoms = $derived(lue?.effet === 'beside' && nomsRefuses);
  onMount(() => {
    const suite = app.suiteDeRejoindre;
    app.suiteDeRejoindre = undefined;
    if (suite?.dit) msg = suite.dit;
    if (suite?.offre) void repondre(suite.offre, suite.parInternet);
    // Une connexion directe entre deux membres, interrompue en quittant l'écran : rien n'attend plus.
    else if (demande && !demande.relay && !demande.number) void app.renoncerAEntrer('');
    const proposes = JSON.stringify(noms);
    void app.relireLesJeux().then(() => JSON.stringify(noms) === proposes && (noms = nomsProposes(app.jeux))); // ce qui est déjà saisi reste
    const voir = () => (visible = !document.hidden);
    document.addEventListener('visibilitychange', voir);
    return () => document.removeEventListener('visibilitychange', voir);
  });
  /** Le jeu qui tient déjà les données où l'on vient d'être approuvé (#965). */
  let dejaTenu = $state<{ id: string; nom: string } | undefined>(undefined);
  async function ouvrirLeTenu(id: string) {
    if (!(await app.ouvrirJeu(id).catch((err: unknown) => void (msg = texteDe(err))))) return;
    app.switchTab(app.racine);
  }
  /** La réponse de l'hôte est lue, par quelque voie que ce soit : tout suit d'un trait, ou rien n'a changé. */
  async function repondu(r: EntryReply, recues = 0) {
    [demandeTexte, reponseDeLHote] = ['', ''];
    if (r.accepted) {
      vientDEntrer = true;
      lien = { nom: memberName(r.host), recues };
    } else if (r.reason === 'held') {
      const tenu = app.jeuTenu(r.dataset);
      if (tenu) dejaTenu = { id: tenu.id, nom: tenu.nom };
      else msg = r.text;
    } else msg = r.text;
    await app.apresLaReponse(r);
  }
  async function renoncerALaDemande(dit = 'La demande est annulée : tout est comme avant.') {
    app.arreterLesEchangesParLeRelais();
    fermerLeDirect();
    [demandeTexte, reponseDeLHote] = ['', ''];
    msg = dit;
    try {
      await app.renoncerAEntrer(dit);
    } catch (err) {
      msg = texteDe(err);
    }
  }
  /** Encore une lecture, l'invitation périmée : une réponse déjà donnée se lit toujours. */
  async function regarderEncore() {
    const e = await passerSeul(undefined);
    if (e.entry?.status === 'closed') return renoncerALaDemande(ENTRY_ROOM_CLOSED_TEXT);
    if (!e.entry?.reply) msg = e.dit || 'Toujours pas de réponse.';
  }

  /** Par texte seul (C2) : la demande à donner, et la réponse à coller. */
  let demandeTexte = $state('');
  let reponseDeLHote = $state('');
  async function copierLaDemande() {
    try {
      demandeTexte = await entryRequestText(app.store);
      app.lireDates();
      await copier(demandeTexte, 'Demande copiée.');
    } catch (err) {
      msg = texteDe(err);
    }
  }
  async function lireLaReponse() {
    refusDuTexte = '';
    try {
      const r = await readEntryReply(app.store, reponseDeLHote, { held: app.tenuAilleurs });
      app.arreterLesEchangesParLeRelais();
      fermerLeDirect();
      await repondu(r);
      versLesPaquets = r.accepted && !app.relais ? 'appareil' : false;
      if (r.accepted && app.relais) await synchroniser();
    } catch (err) {
      refusDuTexte = texteDe(err);
    }
  }

  // --- Entrer par la passkey (#927) ---------------------------------------------------------
  let parPasskey = $state(false);
  let demandeDePasskey = $state(false);
  let refusDePasskey = $state('');
  /** L'adresse et son avertissement sont montrés : la passkey se demande, à chaque fois, puis le relais. */
  async function retrouver(url: string) {
    refusDePasskey = '';
    demandeDePasskey = true;
    try {
      const r = await demanderLaPasskey();
      if (quitte) return;
      if ('secret' in r) {
        parPasskey = false;
        void app.arrivee.partir(r.secret, url);
      } else
        refusDePasskey =
          r.refus === 'sans-secret'
            ? 'Cette passkey ne donne pas à Tirelire de quoi retrouver vos données : l’appareil ou le gestionnaire qui la garde ne le permet pas. Essayez-en une autre. Rien n’a changé.'
            : 'Aucune passkey n’a été donnée à Tirelire : la fenêtre s’est fermée, ou n’a pas abouti. Rien n’a changé.';
    } finally {
      demandeDePasskey = false;
    }
  }

  // --- En direct (WebRTC, #31) ------------------------------------------------------------
  /** `reponse` : cet appareil rejoint, et montre sa réponse ; `joint` : connecté, l'approbation s'attend ou les changements s'échangent. */
  let direct = $state<'non' | 'reponse' | 'connexion' | 'joint' | 'echange' | 'echec'>('non');
  /** Cet appareil invite-t-il, dans l'échange direct en cours ? */
  let invitant = $state(false);
  let maReponse = $state('');
  let maReponseQr = $state('');
  let peer: WebRtcPeer | undefined;
  /** Passer par Internet pour se relier (D106) : décoché, proposé avant chaque connexion directe, et jamais enregistré. */
  let parInternet = $state(false);
  /** Le dernier essai a-t-il interrogé le serveur public ? */
  let avecInternet = $state(false);
  /** Les deux appareils ne se sont pas trouvés, au dernier essai. */
  let introuvable = $state(false);
  /** Le choix fait à l'écran ; il ne vaut que pour cette fois. */
  function choixDInternet(): boolean {
    const choix = parInternet;
    parInternet = false;
    return choix;
  }
  /** Arrête l'échange direct en cours : ce qui attend encore d'être lu ne s'écrit pas (#224). */
  let arretDuDirect: AbortController | undefined;

  function fermerLeDirect() {
    arretDuDirect?.abort();
    arretDuDirect = undefined;
    decider = undefined;
    peer?.close();
    peer = undefined;
    direct = 'non';
    offre = maReponse = maReponseQr = recuDeLAutre = refusDuTexte = '';
    stopScan();
  }
  /** Par texte seul (C2) : l'invitation d'un LLM quand aucun relais ne sert. */
  function inviterParTexte() {
    fermerLeDirect();
    try {
      const texte = inviteToGroup(app.store, { ...pourInviter(), withoutRelay: true });
      invitation = '';
      app.lireDates();
      etape = 'repos';
      void montrer(texte);
    } catch (err) {
      etape = 'repos';
      msg = texteDe(err);
    }
  }
  async function inviterEnDirect() {
    if (pourUnLlm) return inviterParTexte();
    avecInternet = choixDInternet();
    introuvable = false;
    fermerLeDirect();
    etape = 'envoi';
    const { store } = app;
    let code = '';
    try {
      const p = (peer = new WebRtcPeer('offer', avecInternet));
      ({ code } = await p.createOffer());
      if (peer !== p || quitte) return;
    } catch {
      // Ce navigateur ne sait pas se connecter en direct : l'invitation passe par texte (C2).
      if (quitte) return;
      fermerLeDirect();
    }
    if (!app.tient(store)) return;
    try {
      const texte = inviteToGroup(store, { ...pourInviter(), withoutRelay: true, ...(code ? { offer: code } : {}) });
      invitant = true;
      offre = code;
      invitation = '';
      app.lireDates();
      etape = 'repos';
      await montrer(texte);
      if (!code) msg = 'La connexion directe n’est pas possible sur cet appareil : reliez-les en copiant les textes d’un appareil à l’autre.';
    } catch (err) {
      etape = 'repos';
      fermerLeDirect();
      msg = texteDe(err);
    }
  }
  /** Rend la réponse à l'offre de l'invitation, puis attend que l'autre appareil la lise. */
  async function repondre(offer: string, internet = false) {
    avecInternet = internet;
    introuvable = false;
    let p: WebRtcPeer | undefined;
    try {
      invitant = false;
      p = peer = new WebRtcPeer('answer', internet);
      const { code } = await p.acceptOffer(offer).catch(() => {
        throw new Error('Cette invitation ne permet pas, ou plus, de se connecter à l’autre appareil.');
      });
      const texte = await createEntryAnswer(app.store, code);
      const qr = await qrDe(texte);
      if (peer !== p || quitte) return;
      [maReponse, maReponseQr] = [texte, qr];
      direct = 'reponse';
      await echangerEnDirect(p);
    } catch (err) {
      if (peer === p) directRate(err);
    }
  }
  /** Lit la réponse de l'autre. Refusée, l'invitation reste valable et l'on recommence. */
  async function connecter() {
    const p = peer;
    if (!p || direct !== 'non') return;
    direct = 'connexion';
    try {
      const code = await readEntryAnswer(app.store, recuDeLAutre);
      if (peer !== p) return;
      await p.acceptAnswer(code);
    } catch (err) {
      if (peer !== p) return;
      direct = 'non';
      refusDuTexte = err instanceof FormatRefused ? err.message : 'Cette réponse ne permet pas de se connecter : demandez-en une nouvelle à l’autre appareil.';
      return;
    }
    try {
      await echangerEnDirect(p);
    } catch (err) {
      if (peer === p) directRate(err);
    }
  }
  async function echangerEnDirect(p: WebRtcPeer) {
    try {
      await p.connected;
    } catch (err) {
      if (peer === p) introuvable = true;
      throw err;
    }
    if (peer !== p) return;
    direct = 'joint';
    const { store } = app;
    const arret = (arretDuDirect = new AbortController());
    if (app.arret.aborted) arret.abort();
    /** Ce qui est écrit : cela se montre, même si l'échange échoue ensuite (I10). */
    let ecrit: DirectReceipt | undefined;
    const received = (l: DirectReceipt) => {
      ecrit = l;
      if (!app.tient(store)) return;
      app.reload();
      app.showConflicts(l.conflicts);
      app.noteLlm(l);
      app.noteClock(l.peer, l.clockAhead);
    };
    const nom = monNom();
    const commun = { ...(nom ? { name: nom } : {}), timeoutMs: 60_000, signal: arret.signal, received, show: (aVoir: Parameters<typeof app.montrerAvantDEcrire>[0], signal?: AbortSignal) => app.montrerAvantDEcrire(aVoir, signal) };
    let sync: SyncResult | undefined;
    let hote: string | undefined;
    try {
      if (invitant)
        ({ sync } = await welcomeDirect(store, p.transport(), {
          ...commun,
          decide: async () => {
            app.lireDates();
            await new Promise<void>((decide) => (decider = decide));
            decider = undefined;
            direct = 'echange';
          },
        }));
      else
        ({ sync } = await enterDirect(store, p.transport(), {
          ...commun,
          held: app.tenuAilleurs,
          asked: () => app.lireDates(),
          entered: (r) => {
            hote = r.host;
            if (r.accepted) direct = 'echange';
            if (app.tient(store)) void repondu(r);
          },
        }));
    } catch (err) {
      if (!ecrit) throw err;
      const n = ecrit.conflicts.length;
      throw new Error(`Connexion directe : ${ecrit.applied} lignes reçues${n ? `, ${n} modifiées des deux côtés (ci-dessus)` : ''}. L’échange n’a pas abouti. ${texteDe(err).replace(' Rien n’a été écrit.', '')}`);
    }
    if (!app.tient(store)) return;
    // Refusé : les deux l'ont dit, et rien n'est parti.
    if (!sync) return fermerLeDirect();
    app.lireDates();
    app.noteSynchronisation('direct');
    app.noteClock(sync.peer, sync.clockAhead);
    approuve = undefined;
    arriver(memberName(sync.peerName ?? hote), sync.applied, { envoyees: sync.sent, conflits: sync.conflicts.length });
    fermerLeDirect();
  }
  function directRate(err: unknown) {
    if (quitte) return;
    fermerLeDirect();
    confirmation = undefined;
    // Qui demande, et le nombre qu'il a montré, restent : la suite peut se faire par texte. Sinon, rien n'attend plus.
    if (invitant && currentInvitation(app.store)?.status === 'waiting') cancelInvitation(app.store);
    if (!invitant && demande && !demande.number) void app.renoncerAEntrer(texteDe(err));
    app.lireDates();
    msg = texteDe(err);
    direct = 'echec';
  }

  // --- La section du relais (#31, point 5) ---------------------------------------------------
  let activation = $state(false);
  let sectionRelais: HTMLElement | undefined = $state(undefined);
  function preparerLeRelais(autre = false) {
    adresse = app.relais ?? (adresse || proposee);
    saisie = autre;
    activation = true;
    sectionRelais?.scrollIntoView();
  }
  async function activerLeRelais() {
    app.arreterLesEchangesParLeRelais(); // avant tout : plus rien ne part vers le relais quitté (#851)
    await repartir();
    msg = (await passerSeul(adresse)).dit;
    if (app.relais === adresse.trim()) activation = false;
  }
  async function arreterLeRelais() {
    app.arreterLesEchangesParLeRelais(RELAIS_ARRETE); // avant tout : « Continuer » ne doit plus rien pouvoir envoyer (#224)
    await repartir();
    app.refuserLeRelais();
    msg = RELAY_STOPPED_TEXT;
  }
  /** Le même, en faisant d'abord effacer ce que le relais garde (#913) : il s'arrête, que cela ait abouti ou non. */
  async function arreterEtEffacer() {
    app.arreterLesEchangesParLeRelais(RELAIS_ARRETE);
    relayBusy = true;
    try {
      await repartir();
      const abouti = await app.effacerAuRelais();
      if (abouti === undefined) return;
      app.refuserLeRelais();
      msg = relayStoppedText(abouti);
      if (quitte) app.direLaFin(msg);
    } finally {
      relayBusy = false;
    }
  }

  // --- Copier, scanner --------------------------------------------------------------------------
  async function copier(texte: string, fait: string) {
    try {
      await navigator.clipboard.writeText(texte);
      msg = fait;
    } catch {
      msg = 'Copie impossible : sélectionnez le texte.';
    }
  }

  /** Ce que la caméra est en train de lire. */
  let scanning = $state<false | 'reponse' | 'invitation'>(false);
  let video: HTMLVideoElement | undefined = $state(undefined);
  let stream: MediaStream | undefined;
  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

  async function startScan(pour: 'reponse' | 'invitation') {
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
          if (scanning !== pour) return;
          if (codes[0]?.rawValue) {
            stopScan();
            if (pour === 'invitation') app.invitationRecue = codes[0].rawValue;
            else {
              recuDeLAutre = codes[0].rawValue;
              void lireCeQuIlRend();
            }
            return;
          }
        } catch {
          /* image pas prête */
        }
        setTimeout(loop, 250);
      };
      void loop();
    } catch (err) {
      if (scanning === pour) msg = `Caméra indisponible : ${texteDe(err)}`;
      stopScan();
    }
  }
  // Verrouillée, la page ne regarde plus rien (#906).
  $effect(() => {
    if (veille.ferme) untrack(stopScan);
  });
  function stopScan() {
    scanning = false;
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
  }
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ Configuration</a></p>
<h1>Synchronisation</h1>

<Conflits />
<RecuDUnLlm />
<HorlogesEnAvance />
{#each groupe.waiting ?? [] as w (w.id)}
  <div class="card warn" role="status"><p class="small" style="margin:0;overflow-wrap:anywhere">{llmWaitingText(w)}</p></div>
{/each}
{#if app.aApprouver}
  <section class="card accent" aria-label="Vos appareils sont à approuver">
    <p style="margin-top:0"><strong>Vos appareils sont à approuver, une fois</strong></p>
    <p class="small" style="margin-bottom:0">{app.groupe && groupNeededText(app.store)} D’ici là, ces données ne se synchronisent plus, et les paquets ne s’échangent pas.</p>
  </section>
{:else if dehors}
  <div class="card warn" role="status">
    <p style="margin:0">{dehors.text}</p>
    {#if dehors.passkeyText && passkeyPossible()}<p style="margin:8px 0 0">{dehors.passkeyText}</p>{/if}
  </div>
{:else if app.cleRemplacee}
  <div class="card"><p class="small" style="margin:0" role="status">{REFUSAL_MESSAGES['cle-remplacee']}</p></div>
{/if}
{#if app.passkeys.arrivees.length}
  <!-- Entrés sans que personne les approuve (#927) : dit une fois sur chaque appareil, jusqu'à « J’ai vu ». -->
  <section class="card warn" aria-label="Entrés par une passkey">
    {#each app.passkeys.arrivees as arrive (arrive.id)}
      <p style="margin-top:0;overflow-wrap:anywhere"><strong>« {arrive.name} » est entré dans ce groupe</strong> le {new Date(`${arrive.enteredOn}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}, par la passkey « {arrive.passkey.name} ».</p>
    {/each}
    <p class="small">Personne n’a eu à l’approuver : la passkey suffit. Si ce n’est pas vous, ni quelqu’un avec qui vous partagez ces données, radiez cet appareil et la passkey, dans « Appareils et LLM », ci-dessous.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn small" onclick={() => app.dismissArrivees()}>J’ai vu</button></div>
  </section>
{/if}
{#if app.aReapprouver.length}
  <div class="card warn" role="status">
    <p class="small" style="margin:0">{app.aReapprouver.map((n) => `« ${n} »`).join(', ')} : à approuver de nouveau. Invitez {app.aReapprouver.length > 1 ? 'chacun' : 'cet appareil'} depuis celui-ci ; ce qui y est saisi n’est pas perdu.</p>
    <div class="actions" style="margin:6px 0 0"><button class="btn small" onclick={() => app.dismissAReapprouver()}>J’ai vu</button></div>
  </div>
{/if}
{#if app.donneesDemandees && !app.aApprouver && !dehors}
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

{#snippet code(qr: string, alt: string, libelle: string, texte: string)}
  {#if qr}
    <img src={qr} {alt} style="width:min(400px,100%);image-rendering:pixelated;background:#fff;padding:6px;border-radius:8px" />
  {:else}
    <p class="small">Ce texte est trop long pour un QR code : copiez-le.</p>
  {/if}
  <label class="f">{libelle} <textarea readonly rows="4" style="width:100%" value={texte} onfocus={(e) => e.currentTarget.select()}></textarea></label>
{/snippet}
{#snippet scanner(pour: 'reponse' | 'invitation', libelle: string)}
  {#if canScan}<div class="actions"><button class="btn" onclick={() => (scanning === pour ? stopScan() : startScan(pour))}>{scanning === pour ? 'Arrêter la caméra' : libelle}</button></div>{/if}
  {#if scanning === pour}<video bind:this={video} muted playsinline style="width:100%;max-height:320px;border-radius:8px"></video>{/if}
{/snippet}
{#snippet choixInternet()}
  <label class="small" style="display:flex;gap:8px;align-items:flex-start;padding:10px 0">
    <input type="checkbox" bind:checked={parInternet} />
    <span>Passer par Internet, cette fois : pour relier sans relais deux appareils qui ne sont pas sur le même réseau. <span class="muted">Le serveur public de Google verra l'adresse internet de cet appareil, et aucune de vos données. À cocher sur les deux appareils.</span></span>
  </label>
{/snippet}

{#snippet leNombre(number: string)}
  <p class="nombre" aria-label={`Nombre : ${number.slice(0, 4)} ${number.slice(4)}`}>{numberInGroups(number)}</p>
{/snippet}

{#if groupe.members}
  <h2>Appareils et LLM</h2>
  <AppareilsDuGroupe {couper} {copier} synchroniser={app.relais && peutSynchroniser ? synchroniser : undefined} />
{/if}

<h2>Relier un appareil</h2>
{#if lien}
  <div class="card accent" role="status">
    <strong>Relié avec {lien.nom}</strong>
    <p class="small" style="margin:6px 0 0">{lien.recues} lignes reçues{lien.envoyees !== undefined ? `, ${lien.envoyees} envoyées` : ''}{lien.conflits ? `, ${lien.conflits} modifiées des deux côtés (ci-dessus)` : ''}.</p>
  </div>
{/if}
{#if approuve}
  <div class="card accent" role="status">
    <strong>« {approuve.nom} » est approuvé.</strong>
    <p class="small" style="margin:6px 0 0">{approuve.parRelais ? (reponsesAuRelais ? 'La réponse part…' : `La réponse est au relais${approuve.llm ? ' : dites-lui, dans la conversation, que vous l’avez approuvé. Cet' : ' : cet'} écran dira quand il arrive.`) : direct === 'non' ? 'Donnez-lui la réponse, ci-dessous.' : 'Les deux appareils échangent leurs données…'}</p>
  </div>
{/if}
{#if dejaTenu}
  {@const { id, nom } = dejaTenu}
  <div class="card accent" role="status">
    <p style="margin-top:0;overflow-wrap:anywhere">{dejaTenuDit(nom)}</p>
    <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => ouvrirLeTenu(id)}>Ouvrir « {nom} »</button></div>
  </div>
{/if}
{#if attente === 'donnees'}
  <p class="small" role="status">Il manque encore des données : cet appareil les a demandées, et attend la réponse. Gardez l'écran ouvert ici, et synchronisez l'autre appareil.</p>
{/if}
{#if muet}<p class="err" role="status">{muet} Nouvel essai dans quelques secondes.</p>{/if}
{#each groupe.replies as due (due.id)}
  {#if due.relay}
    {#if !attente}<p class="small" role="status">La réponse à « {due.name} » n’est pas encore partie : elle partira à la prochaine synchronisation.</p>{/if}
  {:else if direct === 'non' || direct === 'echec'}
    <div class="card" role="status">
      <p class="small" style="margin-top:0">Réponse à « {due.name} », {due.accepted ? 'approuvé' : 'refusé'} : copiez-la, et collez-la {due.kind === 'assistant' ? 'dans la conversation avec lui' : 'sur l’autre appareil, là où il montre le nombre'}. Lui seul peut la lire.</p>
      {#if reponseTexte?.id === due.id}
        <label class="f">Réponse (texte) <textarea readonly rows="3" style="width:100%" value={reponseTexte.texte} onfocus={(e) => e.currentTarget.select()}></textarea></label>
      {/if}
      <div class="actions" style="margin-bottom:0">
        <button class="btn" class:primary={reponseTexte?.id !== due.id} onclick={() => copierLaReponse(due.id)}>Copier la réponse</button>
        {#if reponseTexte?.id === due.id}<button class="btn primary" onclick={reponseDonnee}>C’est donné</button>{/if}
      </div>
    </div>
  {/if}
{/each}
{#if versLesPaquets}
  <div class="card accent" role="status">
    <p class="small" style="margin-top:0">{versLesPaquets === 'llm' ? 'Pour qu’il ait vos données, exportez un paquet ici, et donnez-le-lui. Quand il aura écrit, il vous en rendra un : importez-le ici. Rien d’autre ne passe entre vous.' : 'Pour que les deux appareils aient tout, échangez un paquet dans chaque sens : exportez-en un sur chacun, et importez-le sur l’autre.'}</p>
    <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => app.go('settings')}>Ouvrir les paquets, dans Réglages</button></div>
  </div>
{/if}
{#if direct === 'echec'}
  <div class="card warn" role="alert">
    <p class="small" style="margin:0">{msg} Rien n'est perdu. {invitant ? '' : demande ? 'Vous pouvez encore finir par texte, ci-dessous. ' : "Pour recommencer, demandez une nouvelle invitation à l'autre appareil. "}{introuvable && !avecInternet ? "S'ils ne sont pas sur le même réseau, recommencez en passant par Internet : le choix se coche sur chacun des deux appareils avant de les relier. " : ''}Vous pouvez aussi passer par un relais.</p>
    {#if invitant && !offreLue}{@render choixInternet()}{/if}
    <div class="actions" style="margin-bottom:0">
      {#if invitant}<button class="btn primary" onclick={async () => { const choix = parInternet; await repartir(); parInternet = choix; await inviterEnDirect(); }}>Recommencer</button>{/if}
      {#if invitant}<button class="btn" onclick={async () => { await repartir(); choisir(); }}>Passer par le relais</button>{:else}<button class="btn" onclick={() => (direct = 'non')}>Compris</button>{/if}
    </div>
  </div>
{/if}
<div class="card">
  {#if demande}
    <!-- Cet appareil demande à entrer (#925, points 11 et 16). -->
    {#if demande.expired}
      <p style="margin-top:0" role="status">{demande.text ?? ENTRY_UNANSWERED_TEXT}</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={() => renoncerALaDemande('Tout est comme avant la demande.')}>Recommencer</button>
        {#if demande.relay}<button class="btn" onclick={regarderEncore} disabled={relayBusy}>Regarder encore une fois</button>{/if}
      </div>
    {:else}
      {#if demande.number}
        <p style="margin-top:0"><strong>Comparez ce nombre avec celui que montre {demande.host ? `« ${demande.host} »` : 'l’appareil qui invite'}.</strong></p>
        {@render leNombre(demande.number)}
        <p class="small">S’il est le même, choisissez « Approuver » là-bas ; sinon, « Refuser ». D’ici là, rien ne change ici : ni vos données, ni vos appareils.</p>
      {/if}
      {#if attente === 'reponse'}
        <p class="small" role="status">En attente d’être approuvé… Cet écran continue de lui-même.</p>
      {:else if direct === 'joint'}
        <p class="small" role="status">Les deux appareils sont reliés. En attente d’être approuvé…</p>
      {:else if direct === 'echange'}
        <p class="muted" role="status">Échange des changements…</p>
      {:else if direct === 'reponse'}
        <p class="small"><strong>Montrez d’abord cette réponse à l'appareil qui invite.</strong> Il la scanne, ou vous collez ce texte dans son écran Synchronisation. Gardez les deux appareils ouverts : la connexion se fait d'elle-même.</p>
        {@render code(maReponseQr, 'QR code de la réponse', 'Réponse (texte)', maReponse)}
        <div class="actions"><button class="btn primary" onclick={() => copier(maReponse, 'Réponse copiée.')}>Copier la réponse</button></div>
        <p class="small">Rien ne se passe ? L'invitation ne vaut que tant que l'écran de l'autre appareil reste ouvert. Demandez-en une nouvelle{avecInternet ? '' : ", en passant par Internet si les deux appareils ne sont pas sur le même réseau"}, ou finissez par texte.</p>
      {/if}
      {#if demande.number && direct !== 'joint' && direct !== 'echange'}
        {#snippet parTexte()}
          <p class="small">1. Copiez votre demande, et collez-la sur l’appareil qui invite, là où il montre l’invitation.</p>
          {#if demandeTexte}<label class="f">Votre demande (texte) <textarea readonly rows="3" style="width:100%" value={demandeTexte} onfocus={(e) => e.currentTarget.select()}></textarea></label>{/if}
          <div class="actions"><button class="btn" class:primary={!demandeTexte && !demande.relay && direct !== 'reponse'} onclick={copierLaDemande}>Copier ma demande</button></div>
          <p class="small">2. Une fois approuvée, il donne une réponse : collez-la ici.</p>
          <label class="f">Réponse de l’appareil qui invite <textarea bind:value={reponseDeLHote} rows="3" style="width:100%"></textarea></label>
          {#if refusDuTexte}<p class="err" role="alert">{refusDuTexte}</p>{/if}
          <div class="actions"><button class="btn" class:primary={!!demandeTexte} onclick={lireLaReponse} disabled={!reponseDeLHote.trim()}>Lire la réponse</button></div>
        {/snippet}
        {#if demande.relay || direct === 'reponse'}
          <details><summary class="small">Finir par texte, sans {demande.relay ? 'le relais' : 'connexion directe'}</summary>{@render parTexte()}</details>
        {:else}{@render parTexte()}{/if}
      {/if}
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => renoncerALaDemande()}>Annuler la demande</button></div>
    {/if}
  {:else if etape === 'llm'}
    <!-- Avant toute invitation (#926, point 2). -->
    <section aria-label="Autoriser un LLM">
      <p style="margin-top:0"><strong>Autoriser un LLM à lire et à modifier ces données</strong></p>
      {#if ceJeu}<p class="small">{ceJeu}</p>{/if}
      <ul class="small">{#each LLM_WARNINGS as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
      <p class="small" style="overflow-wrap:anywhere">Où la trouver : <a href={COMMAND_LINE_ADDRESS} target="_blank" rel="noopener noreferrer" class="lien">{COMMAND_LINE_ADDRESS}</a> Tirelire n’envoie rien à ce LLM : c’est vous qui la lui donnez.</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={inviterMaintenant}>Continuer</button>
        <button class="btn" onclick={() => (etape = 'repos')}>Renoncer</button>
      </div>
    </section>
  {:else if etape === 'avertissement'}
    <p style="margin-top:0"><strong>Avant d’inviter</strong></p>
    <p class="small">{FIRST_INVITATION_WARNING}</p>
    {#if app.relais}<p class="small" style="overflow-wrap:anywhere">Ce que vos autres appareils ont déposé au relais {app.relais} est d’abord lu ici. Ils apprendront là qu’il leur faut une nouvelle invitation.</p>{/if}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={inviterParLaVoieChoisie}>Continuer</button>
      <button class="btn" onclick={() => (etape = 'repos')}>Renoncer</button>
    </div>
  {:else if etape === 'perdu'}
    <section aria-label="Commencer sans cet appareil">
      <p style="margin-top:0"><strong>Commencer d’ici, sans l’appareil perdu</strong></p>
      {#if ceJeu}<p class="small">{ceJeu}</p>{/if}
      <ul class="small">{#each DEVICE_LOST_WARNINGS as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={commencerSansLui}>Continuer</button>
        <button class="btn" onclick={() => (etape = 'repos')}>Renoncer</button>
      </div>
    </section>
  {:else if etape === 'choix'}
    {#snippet parLeRelais()}
      <h3>Par un relais</h3>
      <p class="small">{pourUnLlm ? 'Il reçoit ces données et rend ce qu’il change, même quand cet appareil n’est pas ouvert.' : 'Vos appareils restent à jour même quand ils ne sont pas ouverts ensemble.'}</p>
      <ChoixRelais bind:adresse bind:saisie />
      <div class="actions"><button class="btn" class:primary={!!proposee} onclick={() => inviterParLeRelais(adresse)} disabled={!adresseBonne}>Utiliser ce relais</button></div>
    {/snippet}
    {#snippet sansLeRelais()}
      <h3>Sans relais</h3>
      {#if pourUnLlm}<p class="small">Tout passe par la conversation : des textes pour entrer, puis un paquet dans chaque sens, à chaque fois.</p>
      {:else}<p class="small">Les deux appareils se connectent l'un à l'autre, ouverts en même temps, à chaque synchronisation.</p>{@render choixInternet()}{/if}
      <div class="actions"><button class="btn" class:primary={!proposee} onclick={inviterSansRelais}>{pourUnLlm ? 'Continuer sans relais' : 'Relier sans relais'}</button></div>
    {/snippet}
    <p style="margin-top:0"><strong>{pourUnLlm ? 'Comment échanger avec ce LLM ?' : 'Comment garder vos appareils à jour ?'}</strong></p>
    {#if proposee}{@render parLeRelais()}{@render sansLeRelais()}{:else}{@render sansLeRelais()}{@render parLeRelais()}{/if}
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => { parInternet = false; etape = 'repos'; }}>Annuler</button></div>
  {:else if etape === 'envoi'}
    <p class="muted" role="status">{relayBusy ? 'Vos données chiffrées partent au relais…' : 'Préparation de l’invitation…'}</p>
  {:else if etape === 'echec'}
    <p class="err" role="alert">{echec}</p>
    <p class="small">Rien n'est perdu, et l'invitation n'est pas encore faite.{app.aApprouver ? ' Rien n’a commencé.' : ''}</p>
    {#if !pourUnLlm}{@render choixInternet()}{/if}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => inviterParLeRelais(adresse)}>Réessayer</button>
      {#if !app.aApprouver || perdu}<button class="btn" onclick={() => choisir(true)}>Changer d'adresse</button>{/if}
      <button class="btn" onclick={inviterSansRelais}>Continuer sans relais</button>
      <button class="btn" onclick={() => (etape = 'repos')}>Renoncer</button>
    </div>
  {:else if enCours?.status === 'several'}
    <p class="err" role="alert" style="margin-top:0">{enCours.text}</p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={async () => { const encore = inviteUnLlm; annulerLInvitation(); await (encore ? autoriser() : inviter()); }}>Refaire l’invitation</button>
      <button class="btn" onclick={annulerLInvitation}>Annuler l’invitation</button>
    </div>
  {:else if enCours?.asking}
    <!-- Un appareil demande à entrer (#925, points 6 et 7). -->
    {@const qui = enCours.asking}
    {@const llm = enCours.kind === 'assistant'}
    {@const nom = memberName(qui.name, enCours.kind)}
    <p style="margin-top:0;overflow-wrap:anywhere"><strong>« {nom} » demande à entrer{llm ? ', comme LLM' : ''}.</strong>{ceJeu ? ` ${ceJeu}` : ''}</p>
    {@render leNombre(qui.number)}
    {#if qui.removed}
      <p class="small">{llm ? 'Ce LLM' : 'Cet appareil'} a été radié de ce groupe : il ne peut qu’être refusé. Il pourra ensuite demander de nouveau, avec une nouvelle invitation.</p>
    {:else if llm}
      <p class="small">{LLM_ASKING_TEXT}{qui.member === 'assistant' ? ' Il est déjà de ce groupe, comme LLM, et le reste.' : qui.member ? ' Il est déjà de vos appareils.' : ''}</p>
      <p class="small"><strong>Vous a-t-il donné le même nombre, dans la conversation ?</strong> Comparez-les vous-même.</p>
      <ul class="small">
        <li>« Approuver » si le nombre est le même.</li>
        <li>« Refuser » s’il est différent, ou si vous n’attendiez pas ce LLM : rien ne lui est donné.</li>
      </ul>
    {:else}
      <p class="small"><strong>{LLM_AS_DEVICE_WARNING}</strong></p>
      <p class="small"><strong>L’autre appareil montre-t-il le même nombre ?</strong>{qui.member ? ' Il est déjà de vos appareils : l’approuver de nouveau ne change rien pour les autres.' : ''}</p>
      <ul class="small">
        <li>« Approuver » si le nombre est le même, et que cet appareil est bien le vôtre ou celui de quelqu’un avec qui vous partagez ces données : il les lira et les modifiera toutes, et pourra faire entrer et radier d’autres appareils.</li>
        <li>« Refuser » s’il est différent, ou si vous n’attendiez personne : rien ne lui est donné.</li>
      </ul>
    {/if}
    {#if confirmation}
      <Confirmer quoi={`Approuver « ${nom} »${llm ? ', un LLM' : ''}.`} faire={() => approuver(confirmation!)} renoncer={() => (confirmation = undefined)} />
    {:else}
      <div class="actions" style="margin-bottom:0">
        {#if !qui.removed}<button class="btn primary" onclick={() => (confirmation = qui)} disabled={relayBusy}>Approuver</button>{/if}
        <button class="btn" onclick={() => refuser(qui)}>Refuser</button>
      </div>
    {/if}
  {:else if enCours && inviteUnLlm}
    <!-- L'invitation d'un LLM (#926, point 3) : un texte à coller dans la conversation, et rien d'autre. -->
    <p class="small"><strong>{LLM_INVITATION_TEXT}</strong> Il vaut pour un seul LLM, jusqu’à {heure(enCours.until!)}.{ceJeu ? ` ${ceJeu}` : ''}</p>
    {#if invitation}<label class="f">Invitation (texte) <textarea readonly rows="4" style="width:100%" value={invitation} onfocus={(e) => e.currentTarget.select()}></textarea></label>{/if}
    <div class="actions">
      <button class="btn primary" onclick={() => copier(invitation, 'Invitation copiée.')}>Copier l'invitation</button>
      <button class="btn" onclick={annulerLInvitation}>Annuler l’invitation</button>
    </div>
    {#if enCours.relay}<p class="small" role="status">En attente de sa demande…</p>{/if}
    {#snippet saDemande()}
      <p class="small">Il vous donne alors sa demande, un texte : collez-la ici.</p>
      <label class="f">Demande du LLM <textarea bind:value={recuDeLAutre} rows="3" style="width:100%"></textarea></label>
      {#if refusDuTexte}<p class="err" role="alert">{refusDuTexte}</p>{/if}
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={lireCeQuIlRend} disabled={!recuDeLAutre.trim()}>Lire la demande</button></div>
    {/snippet}
    {#if enCours.relay}<details><summary class="small">Il ne joint pas le relais</summary>{@render saDemande()}</details>{:else}{@render saDemande()}{/if}
  {:else if enCours}
    <p class="small"><strong>Ce texte ne donne accès à rien sans votre approbation.</strong> Il vaut pour un seul appareil, jusqu’à {heure(enCours.until!)}.{ceJeu ? ` ${ceJeu}` : ''}</p>
    <p class="small">{offre ? '1. ' : ''}Sur l'autre appareil, scannez ce code, ouvrez cette adresse, ou collez ce texte dans Synchronisation, puis choisissez « Rejoindre ».</p>
    {#if invitation}{@render code(invitationQr, "QR code de l'invitation", 'Invitation (texte)', invitation)}{/if}
    <div class="actions">
      <button class="btn" class:primary={!offre} onclick={() => copier(invitation, 'Invitation copiée.')}>Copier l'invitation</button>
      <button class="btn" onclick={annulerLInvitation}>Annuler l’invitation</button>
    </div>
    {#if enCours.relay}<p class="small" role="status">En attente de l'autre appareil…</p>{/if}
    {#snippet ceQuIlRend(libelle: string)}
      <label class="f">{libelle} <textarea bind:value={recuDeLAutre} rows="3" style="width:100%"></textarea></label>
      {#if refusDuTexte}<p class="err" role="alert">{refusDuTexte}</p>{/if}
      <div class="actions" style="margin-bottom:0"><button class="btn" class:primary={!enCours?.relay} onclick={lireCeQuIlRend} disabled={!recuDeLAutre.trim()}>{offre ? 'Relier' : 'Lire la demande'}</button></div>
    {/snippet}
    {#if offre}
      <p class="small">2. Gardez Tirelire ouvert sur cet écran : l'autre appareil montre sa réponse, scannez-la ou collez-la ici. S’il ne peut pas se connecter, collez ici la demande qu’il donne.</p>
      {#if direct === 'non'}
        {@render scanner('reponse', 'Scanner la réponse')}
        {@render ceQuIlRend("Réponse de l'autre appareil")}
      {:else}
        <p class="muted" role="status">{direct === 'connexion' ? 'Connexion…' : 'Les deux appareils sont reliés…'}</p>
      {/if}
    {:else if enCours.relay}
      <details><summary class="small">L’autre appareil ne joint pas le relais</summary>
        <p class="small">Il peut copier sa demande : collez-la ici.</p>
        {@render ceQuIlRend('Demande de l’autre appareil')}
      </details>
    {:else}
      <p class="small">L’autre appareil montre ensuite sa demande : collez-la ici.</p>
      {@render ceQuIlRend('Demande de l’autre appareil')}
    {/if}
  {:else if invitant && (direct === 'connexion' || direct === 'joint' || direct === 'echange')}
    <p class="muted" role="status">Échange des changements…</p>
  {:else}
    {#if groupe.invitation?.status === 'expired'}<p class="small" role="status">L’invitation est périmée : elle valait dix minutes, et personne n’est entré avec elle. Vous pouvez la refaire.</p>{/if}
    <p class="small muted">Pour partager ces données avec un autre appareil, le vôtre ou celui d’une autre personne, l’un invite et l’autre rejoint ; celui qui invite approuve.{app.sansRelais && groupe.members ? " Sans relais, invitez aussi l'autre appareil à chaque synchronisation : une fois approuvés, ils n'échangent que les changements." : ''}</p>
    {#if peutInviter}
      {#if ceJeu}<p class="small">{ceJeu}</p>{/if}
      <div class="actions">
        <button class="btn primary" onclick={inviter} disabled={relayBusy || coupure}>{perimee === 'appareil' ? 'Refaire l’invitation' : 'Inviter un autre appareil'}</button>
        <button class="btn" onclick={autoriser} disabled={relayBusy || coupure}>{perimee === 'assistant' ? 'Refaire l’invitation du LLM' : 'Autoriser un LLM'}</button>
        {#if app.relais && !app.aApprouver}<button class="btn" onclick={async () => { const choix = parInternet; await repartir(); parInternet = choix; await inviterEnDirect(); }} disabled={relayBusy}>Synchroniser en direct, sans le relais</button>{/if}
      </div>
      {#if !offreLue && (app.relais || app.sansRelais) && !(direct === 'echec' && invitant)}{@render choixInternet()}{/if}
    {/if}
    {@render scanner('invitation', "Scanner l'invitation")}
    <label class="f">Invitation reçue <textarea bind:value={app.invitationRecue} rows="3" style="width:100%" placeholder="Collez ici l'invitation de l'autre appareil"></textarea></label>
    {#if lue}<p class="small" aria-live="polite" style="overflow-wrap:anywhere">{lue.dit}{lue.jeu ? ` Cela ne vaut que pour le jeu de données « ${lue.jeu} ».` : ''}</p>{/if}
    {#if lue?.effet === 'beside'}<NomsDesJeux bind:noms bind:refuses={nomsRefuses} />{/if}
    {#if lue?.possible && lue.i?.offer && !lue.i.relay}
      <p class="small">Vous montrerez ensuite une réponse à l'appareil qui invite : gardez les deux ouverts.</p>
    {/if}
    {#if lue?.possible && lue.i?.relay}
      <p class="small">L'autre appareil n'a pas besoin de rester ouvert une fois qu’il vous a approuvé : l'échange passe par un relais.</p>
      <ChoixRelais adresse={lue.i.relay} fixe />
    {:else if lue?.possible && lue.i?.relayRefused}
      <p class="err" role="alert">L'adresse du relais que porte cette invitation est écartée. {lue.i.relayRefused}</p>
    {/if}
    {#if offreLue}{@render choixInternet()}{/if}
    <div class="actions" style="margin-bottom:0">
      {#if !lue?.i?.relayRefused}<button class="btn" class:primary={lue?.possible} onclick={() => rejoindre(!!lue?.i?.relay)} disabled={relayBusy || !lue?.possible || besoinDeNoms}>{relayBusy ? 'Échange…' : lue?.annonce ? 'Lire l’annonce' : lue?.membre ? 'Accepter la synchronisation' : 'Rejoindre'}</button>{/if}
      {#if lue?.possible && (lue.i?.relay || lue.i?.relayRefused)}<button class="btn" onclick={() => rejoindre(false)} disabled={relayBusy || besoinDeNoms}>Rejoindre sans relais</button>{/if}
      {#if passkeyPossible() && !parPasskey}<button class="btn" onclick={() => { refusDePasskey = ''; parPasskey = true; }} disabled={relayBusy || app.arrivee.occupe}>J’ai déjà Tirelire ailleurs</button>{/if}
    </div>
    {#if parPasskey}
      <section aria-label="Retrouver par la passkey" style="margin-top:12px" use:revealed>
        <h3>Retrouver vos comptes ici</h3>
        <AilleursParPasskey protege relais={app.relais} occupe={demandeDePasskey || app.arrivee.occupe} manque={refusDePasskey ? 'donner' : ''} donner={retrouver} revenir={() => (parPasskey = false)}>
          {#if refusDePasskey}<p class="err" role="alert">{refusDePasskey}</p>{/if}
        </AilleursParPasskey>
      </section>
    {:else if !passkeyPossible()}
      <p class="small muted">Vous avez déjà Tirelire ailleurs ? Faites approuver cet appareil : l’autre l’invite, et vous collez l’invitation ici.</p>
    {/if}
    {#if peutDirePerdu}
      <p class="small muted" style="margin:14px 0 0">Aucun appareil ne peut plus vous inviter ?</p>
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={direPerdu} disabled={relayBusy}>Je n’ai plus cet appareil</button></div>
    {/if}
  {/if}
</div>

<h2 bind:this={sectionRelais}>Relais</h2>
<div class="card">
  <p class="small muted">Un relais est un site qui garde un temps vos données chiffrées, sans pouvoir les lire : vos appareils s'y synchronisent même quand ils ne sont pas ouverts ensemble.</p>
  {#if app.relais && !activation}
    <p class="small" style="overflow-wrap:anywhere">Ces données passent par le relais : <strong>{app.relais}</strong></p>
    {#if !app.aLaCle}<p class="small">Reliez d'abord un appareil, ci-dessus : d’ici là, rien ne se synchronise et rien n'est envoyé.</p>
    {:else if !peutSynchroniser}<p class="small">Rien ne s’y synchronise tant que {app.aApprouver ? 'vos appareils ne sont pas approuvés' : 'cet appareil n’est pas approuvé de nouveau'}, ci-dessus.</p>{/if}
    {#if groupe.cuts.length}<p class="small">Si vous arrêtez le relais avant la fin de la coupure, un appareil radié peut encore y lire ce que l’ancien salon garde.</p>{/if}
    <div class="actions" style="margin-bottom:0">
      {#if peutSynchroniser}
        <button class="btn primary" onclick={synchroniser} disabled={relayBusy || coupure || !!app.aLire}>{relayBusy ? 'Échange…' : 'Synchroniser maintenant'}</button>
        <button class="btn" onclick={() => preparerLeRelais(true)} disabled={relayBusy}>Changer d'adresse</button>
      {/if}
      <button class="btn" onclick={arreterLeRelais} disabled={relayBusy}>Arrêter le relais</button>
    </div>
    {#if app.aLaCle && !app.cleRemplacee && !dehors}
      <p class="small muted" style="margin-top:14px">{RELAY_ERASE_OFFER}</p>
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={arreterEtEffacer} disabled={relayBusy}>Arrêter et effacer</button></div>
    {/if}
  {:else if !peutSynchroniser}
    <p class="small">{app.aLaCle ? 'Aucun relais pour ces données. ' : ''}{app.aApprouver ? 'Approuvez d’abord vos appareils, ci-dessus.' : dehors ? 'Cet appareil est d’abord à approuver de nouveau.' : "Reliez d'abord un appareil, ci-dessus : d’ici là, rien ne se synchronise et rien n'est envoyé."}</p>
  {:else if activation}
    <ChoixRelais bind:adresse bind:saisie />
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={activerLeRelais} disabled={relayBusy || !adresseBonne}>{relayBusy ? 'Échange…' : 'Activer ce relais'}</button>
      <button class="btn" onclick={() => (activation = false)}>Annuler</button>
    </div>
  {:else}
    <p class="small">Aucun relais pour ces données : rien ne part vers un serveur de dépôt.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => preparerLeRelais()}>Activer un relais</button></div>
  {/if}
</div>

{#if app.finDeLEchange}<p class="small" role="status">{app.finDeLEchange}</p>{/if}
{#if msg && direct !== 'echec'}<p class="small" role="status">{msg}</p>{/if}

<style>
  .nombre { font-size: 32px; font-weight: 700; letter-spacing: 2px; font-variant-numeric: tabular-nums; margin: 8px 0 12px; white-space: nowrap; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  summary::before { content: '▸'; margin-right: 8px; }
  details[open] > summary::before { content: '▾'; }
  .lien { display: flex; align-items: center; min-height: 44px; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 6px; }
</style>
