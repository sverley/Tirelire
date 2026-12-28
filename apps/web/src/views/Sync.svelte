<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { app, LectureInterrompue, RELAIS_ARRETE } from '../lib/state.svelte';
  import { createAnswer, FormatRefused, holdsInvitation, invitationEffect, invitationEffectText, KEY_CHANGE_WARNING, KEY_REPLACED_NOTICE, replacesKey, readAnswer, readInvitation, REFUSAL_MESSAGES, RELAY_ERASE_OFFER, RELAY_STOPPED_TEXT, relayAddressProblem, relayStoppedText, relaySync, runSync, skippedDepositsText, TOO_RECENT_DEPOSIT_TEXT, UNANSWERED_REQUEST_TEXT, type DepositsResult, type DirectReceipt, type SyncResult } from '@tirelire/core';
  import { relire } from '../lib/attente';
  import { veille } from '../lib/veille.svelte';
  import ChoixRelais from '../lib/ChoixRelais.svelte';
  import { WebRtcPeer } from '../lib/webrtc';
  import { relaisPropose } from '../lib/invitation';
  import QRCode from 'qrcode';
  import NomsDesJeux from '../lib/NomsDesJeux.svelte';
  import { nomsProposes } from '../lib/jeux';
  import Conflits from '../lib/Conflits.svelte';
  import HorlogesEnAvance from '../lib/HorlogesEnAvance.svelte';
  import { nomDeLAppareil, nommerLAppareil } from '../lib/nomDeLAppareil';

  // --- Appareil ---------------------------------------------------------------
  let deviceName = $state(nomDeLAppareil());
  function saveDevice() {
    msg = nommerLAppareil(deviceName);
  }

  // --- Ce que l'écran dit -------------------------------------------------------
  let msg = $state('');
  /** L'écran est quitté : plus rien ne se lance de lui-même. */
  let quitte = false;
  const texteDe = (err: unknown) => (err instanceof Error ? err.message : String(err));

  /** Le QR code d'un texte ; vide s'il ne tient pas dedans : le texte se copie. */
  async function qrDe(code: string): Promise<string> {
    try {
      return await QRCode.toDataURL(code, { errorCorrectionLevel: 'L', margin: 2, scale: 6 });
    } catch {
      return '';
    }
  }

  // --- L'échange par le relais ----------------------------------------------------
  let relayBusy = $state(false);
  interface Echange {
    /** Ce qui s'est passé, à montrer. */
    dit: string;
    issue: 'fait' | 'echec' | 'cle-remplacee';
    /** Lignes reçues et écrites, même si le dépôt a échoué ensuite. */
    recues: number;
    /** Quelque chose a été reçu ou déposé. */
    neuf: boolean;
    /** Le dernier appareil dont une demande a été lue : il vient d'arriver, ou il lui manque des données. */
    arrive?: { name?: string };
  }
  /** Un aller-retour par le relais. `enAttendant` : l'une des lectures répétées de l'attente (#31). */
  async function echanger(url: string, arret: AbortSignal = app.arret, enAttendant = false): Promise<Echange> {
    app.aLire?.abandonner(); // un échange qui attendait d'être lu, lancé d'un écran quitté : celui-ci retrouve ses conflits
    app.finDeLEchange = '';
    const { store } = app;
    /** Ce que chaque lecture a donné : c'est écrit, et se montre même si le dépôt échoue ensuite (I10). */
    const lectures: DepositsResult[] = [];
    const somme = (f: (l: DepositsResult) => number) => lectures.reduce((n, l) => n + f(l), 0);
    const recu = () => {
      const [conflits, passes] = [somme((l) => l.conflicts.length), somme((l) => l.skipped)];
      const arrive = lectures.flatMap((l) => l.asking).at(-1);
      return {
        lignes: `${somme((l) => l.bundles)} paquets reçus, ${somme((l) => l.applied)} lignes mises à jour`,
        conflits: conflits ? `, ${conflits} modifiées des deux côtés (ci-dessus)` : '',
        aSavoir: `${passes ? ` ${skippedDepositsText(passes)}` : ''}${lectures.at(-1)?.tooRecent ? ` ${TOO_RECENT_DEPOSIT_TEXT}` : ''}`,
        bilan: { recues: somme((l) => l.applied), neuf: somme((l) => l.bundles + l.skipped + l.asking.length) > 0, ...(arrive ? { arrive } : {}) },
      };
    };
    const relais = app.signalDuRelais(arret);
    /** Arrêté par un geste (« Arrêter le relais », « Rejoindre ») : il n'y a rien à en dire. */
    const arrete = () => relais.signal.aborted && !arret.aborted;
    try {
      const lue = (l: DepositsResult) => {
        lectures.push(l);
        if (!app.tient(store)) return;
        if (l.applied || !enAttendant) app.reload();
        app.showConflicts(l.conflicts);
        for (const h of l.heard) app.noteClock(h.site, h.clockAhead);
      };
      const r = await relaySync(store, { url: url.trim() }, deviceName.trim() || undefined, relais.signal, lue, !enAttendant, undefined, (aVoir, signal) => app.montrerAvantDEcrire(aVoir, signal));
      const { lignes, conflits, aSavoir, bilan } = recu();
      if (!app.tient(store)) return { ...bilan, issue: 'echec', dit: '' };
      if (r.keyReplaced) {
        app.reload();
        cacherLInvitation();
        return { ...bilan, issue: 'cle-remplacee', dit: `Relais : ${lignes}, rien n’a été déposé. ${REFUSAL_MESSAGES['cle-remplacee']}${aSavoir}` };
      }
      // L'aller-retour a abouti : le relais a accepté notre dépôt, ou avait déjà tout ce que nous avons.
      if (!enAttendant || bilan.neuf || r.pushed) app.noteSynchronisation('relais');
      return { ...bilan, issue: 'fait', dit: `Relais : ${r.pushed} lignes déposées, ${lignes}${conflits}.${aSavoir}` };
    } catch (err) {
      const { lignes, conflits, aSavoir, bilan } = recu();
      if (!lectures.length || !app.tient(store)) return { ...bilan, issue: 'echec', dit: arrete() || (quitte && err instanceof LectureInterrompue) ? '' : texteDe(err) };
      app.reload();
      return { ...bilan, issue: 'echec', dit: `Relais : ${lignes}${conflits}.${aSavoir}${arrete() ? '' : ` ${texteDe(err)}`}` };
    } finally {
      relais.fini();
    }
  }
  /** Le même, demandé par un geste : un seul à la fois. */
  async function echangerSeul(url: string): Promise<Echange> {
    app.arreterLesEchangesParLeRelais(); // le dernier geste l'emporte : un échange qui attend encore ne reprend pas (#851)
    relayBusy = true;
    try {
      const e = await echanger(url);
      // Un autre relais mis en service : « Réessayer » ne ramène pas celui d'avant.
      if (e.issue === 'fait' && arrivee && arrivee.relais !== url.trim()) arrivee = undefined;
      if (quitte) app.direLaFin(e.dit);
      relierSiArrive(e);
      return e;
    } finally {
      relayBusy = false;
    }
  }
  async function synchroniser() {
    if (arrivee) return arriver(arrivee.nom, app.relais!);
    msg = (await echangerSeul(app.relais!)).dit;
  }

  // --- Attendre l'autre appareil (#31, points 8 et 9) -------------------------------
  type Cote = 'inviter' | 'rejoindre';
  let attente = $state<Cote | undefined>(undefined);
  let attenteArretee = $state<Cote | undefined>(undefined);
  /** Le relais n'a pas répondu à la dernière lecture : l'attente continue. */
  let attenteMuette = $state('');
  /** Ce que l'attente a déjà vu, même si le relais a manqué ensuite ou qu'on la reprend. */
  let vu: { arrive?: { name?: string }; recues: number } = { recues: 0 };
  let enAttente: { arret: AbortController; fin: Promise<unknown> } | undefined;
  /** Avec qui cet appareil vient d'être relié. */
  let lien = $state<{ nom: string; recues: number; envoyees?: number; conflits?: number } | undefined>(undefined);
  const nomDe = (nom: string | undefined) => nom || 'un autre appareil';

  /**
   * L'invitation affichée, l'autre appareil est arrivé : le dit et la retire, quel que soit l'échange qui l'a lu.
   * Rend faux sinon. L'invitation d'une connexion directe attend une réponse, pas le relais.
   */
  function relierSiArrive(e: Echange): boolean {
    if (!invitation || offre) return false;
    vu = { recues: vu.recues + e.recues, ...((e.arrive ?? vu.arrive) ? { arrive: e.arrive ?? vu.arrive } : {}) };
    if (e.issue !== 'fait') return false;
    aDeposer = false;
    if (!vu.arrive) return false;
    lien = { nom: nomDe(vu.arrive.name), recues: vu.recues };
    attenteArretee = undefined;
    // Une attente reprise pendant cet échange n'a plus rien à attendre.
    enAttente?.arret.abort();
    cacherLInvitation();
    return true;
  }

  async function attendre(cote: Cote) {
    await cesserDAttendre();
    if (quitte || app.arret.aborted) return;
    attente = cote;
    const arret = new AbortController();
    const fin = relire(async (signal) => {
      const e = await echanger(app.relais!, signal, true);
      const lie = cote === 'inviter' && relierSiArrive(e);
      if (cote === 'rejoindre' && lien) lien = { ...lien, recues: lien.recues + e.recues };
      if (signal.aborted && e.issue !== 'fait') return false;
      attenteMuette = e.issue === 'echec' ? e.dit : '';
      if (e.issue === 'cle-remplacee') {
        arret.abort();
        msg = e.dit;
        return false;
      }
      if (e.issue === 'echec') return false;
      return cote === 'rejoindre' ? !app.donneesDemandees : lie;
    }, arret.signal);
    const moi = (enAttente = { arret, fin });
    const abouti = await fin;
    if (enAttente !== moi) return;
    enAttente = undefined;
    attente = undefined;
    attenteMuette = '';
    if (!abouti && !arret.signal.aborted) attenteArretee = cote;
  }
  /** Arrête l'attente, et laisse finir ce qui s'échangeait. */
  async function cesserDAttendre() {
    attente = attenteArretee = undefined;
    attenteMuette = '';
    const { arret, fin } = enAttente ?? {};
    enAttente = undefined;
    arret?.abort();
    await fin;
  }

  // La main perdue (#593), ou un autre jeu qui s'ouvre (#299) : ce qui s'échange s'arrête, la caméra aussi. L'écran quitté, de même.
  const toutArreter = () => {
    enAttente?.arret.abort();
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

  // --- Inviter (#740, #31) -----------------------------------------------------------
  /** `choix` : la question du relais ; `envoi` : les données partent, ou la connexion se prépare. */
  let etape = $state<'repos' | 'choix' | 'envoi' | 'echec' | 'montree'>('repos');
  let invitation = $state('');
  let invitationQr = $state('');
  let echec = $state('');
  /** L'invitation se montre avant que les données soient au relais : après un changement de clé, s'il n'a pas répondu. */
  let aDeposer = $state(false);
  const proposee = relaisPropose();
  /** L'adresse que l'on accepterait, et si on la saisit. */
  let adresse = $state(app.relais ?? proposee);
  let saisie = $state(false);
  const adresseBonne = $derived(!!adresse.trim() && !relayAddressProblem(adresse));

  async function montrer(texte: string) {
    invitationQr = await qrDe(texte);
    invitation = texte;
    etape = 'montree';
  }
  function cacherLInvitation() {
    invitation = '';
    invitationQr = '';
    offre = '';
    etape = 'repos';
  }
  async function repartir() {
    msg = '';
    lien = undefined;
    aDeposer = false;
    fermerLeDirect();
    cacherLInvitation();
    await cesserDAttendre();
    vu = { recues: 0 };
  }
  function choisir(autre = false) {
    adresse = app.relais ?? (adresse || proposee);
    saisie = autre;
    etape = 'choix';
  }
  async function inviter() {
    await repartir();
    if (app.relais) await inviterParLeRelais(app.relais);
    else if (app.sansRelais) await inviterEnDirect();
    else choisir();
  }
  /** Dépose tout ce que tient cet appareil, puis montre l'invitation : l'autre aura tout, même si celui-ci se ferme. */
  async function inviterParLeRelais(url: string) {
    parInternet = false;
    adresse = url.trim();
    etape = 'envoi';
    try {
      app.inviter(); // le salon se tire de la clé
      const e = await echangerSeul(adresse);
      if (quitte) return;
      if (e.issue === 'cle-remplacee') return void (msg = e.dit);
      if (e.issue === 'echec') {
        echec = e.dit;
        return void (etape = 'echec');
      }
      msg = e.dit;
      await montrer(app.inviter());
      void attendre('inviter');
    } catch (err) {
      etape = 'repos';
      msg = texteDe(err);
    }
  }
  /** Sans relais : le choix se retient, sauf si ce jeu en a déjà un, qu'il garde. */
  async function inviterSansRelais() {
    if (!app.relais) app.refuserLeRelais();
    await inviterEnDirect();
  }

  /** « Changer la clé » (#742) : la nouvelle invitation se montre aussitôt, que le relais réponde ou non. */
  let changement = $state(false);
  async function changerLaCle() {
    const relais = app.relais;
    // Une clé déjà remplacée ailleurs : `changeDatasetKey` n'annonce rien, son salon le sait.
    const previent = relais !== undefined && !app.cleRemplacee;
    const annonce = previent
      ? `Un message chiffré le dira aux autres appareils, par le relais ${relais}.`
      : app.cleRemplacee
        ? 'La clé de ce jeu a déjà été remplacée : aucun message ne partira. Les autres appareils n’apprendront pas d’eux-mêmes que vous la changez ; il faut les réinviter.'
        : 'Aucun relais n’est enregistré : rien ne préviendra les autres appareils.';
    if (!confirm(`Changer la clé de ces données ?\n${KEY_CHANGE_WARNING}\n${annonce}`)) return;
    changement = true;
    // Quitter le relais pendant que l'ancien salon est prévenu (#851) : le changement ne reprend pas sur lui.
    app.arreterLesEchangesParLeRelais();
    const { arret } = app;
    const cours = app.signalDuRelais(arret);
    try {
      await repartir();
      const nouvelle = app.changerLaCle();
      const changee = 'La clé est changée. Donnez une nouvelle invitation aux appareils que vous gardez.';
      if (!relais) {
        if (app.sansRelais) await inviterEnDirect();
        else choisir();
        msg = changee;
        return;
      }
      msg = changee;
      await montrer(nouvelle);
      const prevenu = !previent || (await app.prevenirDuChangement(cours.signal));
      if (cours.signal.aborted) {
        // Relais arrêté : rien ne partira. Un autre geste dit lui-même ce qu'il fait.
        if (!prevenu && !arret.aborted && cours.signal.reason === RELAIS_ARRETE) direSansEnvoi();
        return;
      }
      if (!prevenu) msg += ' L’ancien relais n’a pas pu être prévenu : il le sera à une prochaine synchronisation.';
      if (quitte) return;
      const e = await echangerSeul(relais);
      if (e.issue === 'echec') {
        aDeposer = true;
        msg += ` ${e.dit}`;
      }
      if (invitation) void attendre('inviter');
    } catch (err) {
      msg = texteDe(err);
    } finally {
      cours.fini();
      changement = false;
    }
  }
  /** Le relais arrêté avant que les autres appareils aient été prévenus : rien ne le fera plus de soi-même. */
  function direSansEnvoi() {
    const dit = 'Les autres appareils n’ont peut-être pas été prévenus : réinvitez-les.';
    // Écran quitté : elle attend qu'on y revienne, où qu'on soit.
    if (quitte) app.finDeLEchange = dit;
    else msg = `${RELAY_STOPPED_TEXT} ${dit}`;
  }

  // --- Rejoindre (#740, #31) -----------------------------------------------------------
  /** Une adresse de relais donnée à la place de celle que l'invitation portait, écartée. */
  let autreRelais = $state('');
  let autreSaisie = $state(true);
  let donnerUnRelais = $state(false);
  /** Ce que « Rejoindre » fera de l'invitation reçue, ou pourquoi il ne fera rien. */
  const lue = $derived.by(() => {
    void app.ledger;
    if (!app.invitationRecue.trim()) return undefined;
    try {
      const i = readInvitation(app.invitationRecue);
      const effet = invitationEffect(app.store, i, app.autresIdentites);
      const { relayRefused, ...reste } = i;
      const syncs = !!(i.relay ?? i.offer) || (!!relayRefused && donnerUnRelais);
      const held = holdsInvitation(app.store, i);
      const tenu = effet === 'other' ? app.jeuTenu(i.dataset) : undefined;
      const possible = effet !== 'refused';
      return { possible, dit: invitationEffectText(effet, reste, { syncs, held, replaces: replacesKey(app.store, i), ...(tenu?.nom ? { heldName: tenu.nom } : {}) }), i, effet, enDirect: possible && !i.relay && !!i.offer, held, relais: possible ? i.relay : undefined, ecarte: possible ? relayRefused : undefined };
    } catch (err) {
      return { possible: false, dit: texteDe(err) };
    }
  });
  /** L'invitation reçue permet de se relier en direct : par « Rejoindre », ou « Rejoindre sans relais » si elle porte aussi un relais. */
  const offreLue = $derived(!!lue?.possible && !!lue.i?.offer);
  /** Le dernier geste « Rejoindre », pour le refaire si le relais n'a pas répondu. */
  let arrivee = $state<{ nom: string; relais: string; echec: string } | undefined>(undefined);
  /** `relais` : celui à prendre à la place de celui de l'invitation ; faux, aucun. */
  async function rejoindre(relais?: string | false) {
    const { i, effet: prevu } = lue ?? {};
    if (!i) return;
    app.arreterLesEchangesParLeRelais(); // celui qui attendait portait sur l'ancien relais, ou l'ancienne clé (#224)
    const internet = choixDInternet();
    try {
      await repartir();
      if (prevu === 'other' || prevu === 'beside') {
        // Un autre jeu s'ouvre à côté (#299) : la suite se fait dans son écran, monté neuf.
        relayBusy = true;
        try {
          await app.rejoindreACote(relais, noms, internet);
        } finally {
          relayBusy = false;
        }
        return;
      }
      arrivee = undefined;
      const effet = app.rejoindre(relais);
      donnerUnRelais = false;
      const par = relais === false ? undefined : (relais ?? i.relay);
      if (par) return await arriver(nomDe(i.name), par);
      if (i.offer) return await repondre(i.offer, internet);
      msg = `${effet === 'join' ? 'Jeu de données rejoint.' : 'Clé enregistrée. Vos données n’ont pas changé.'} Rien n’a été envoyé.`;
    } catch (err) {
      msg = texteDe(err);
    }
  }
  /** Les noms des jeux, quand l'invitation en ajoute un (#299). */
  let noms = $state(nomsProposes(app.jeux));
  let nomsRefuses = $state(false);
  const besoinDeNoms = $derived(lue?.effet === 'beside' && nomsRefuses);
  onMount(() => {
    const suite = app.suiteDeRejoindre;
    app.suiteDeRejoindre = undefined;
    if (suite?.relais) void arriver(nomDe(suite.nom), suite.relais);
    else if (suite?.offre) void repondre(suite.offre, suite.parInternet);
    else if (suite) msg = 'Jeu de données rejoint. Rien n’a été envoyé.';
    void app.relireLesJeux().then(() => (noms = nomsProposes(app.jeux)));
  });
  /** Reçoit ce que l'autre a déposé, et lui dit que cet appareil est là. */
  async function arriver(nom: string, relais: string) {
    const e = await echangerSeul(relais);
    if (quitte) return;
    arrivee = undefined;
    if (e.issue === 'cle-remplacee') return void (msg = e.dit);
    if (e.issue === 'echec') return void (arrivee = { nom, relais, echec: e.dit });
    msg = e.dit;
    lien = { nom, recues: e.recues };
    if (app.donneesDemandees) void attendre('rejoindre');
  }

  // --- En direct (WebRTC, #31) ------------------------------------------------------------
  /** `reponse` : cet appareil a rejoint, et montre sa réponse. */
  let direct = $state<'non' | 'reponse' | 'connexion' | 'echange' | 'echec'>('non');
  /** Cet appareil invite-t-il, dans l'échange direct en cours ? */
  let invitant = $state(false);
  let offre = $state('');
  let maReponse = $state('');
  let maReponseQr = $state('');
  let reponseRecue = $state('');
  let reponseRefusee = $state('');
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
    peer?.close();
    peer = undefined;
    direct = 'non';
    maReponse = maReponseQr = reponseRecue = reponseRefusee = '';
    stopScan();
  }
  async function inviterEnDirect() {
    avecInternet = choixDInternet();
    introuvable = false;
    fermerLeDirect();
    await cesserDAttendre();
    etape = 'envoi';
    try {
      const p = (peer = new WebRtcPeer('offer', avecInternet));
      const { code } = await p.createOffer();
      if (peer !== p || quitte) return;
      invitant = true;
      offre = code;
      await montrer(app.inviter(code));
    } catch {
      if (quitte) return;
      // Ce navigateur ne sait pas se connecter en direct : l'invitation donne quand même la clé (C2).
      fermerLeDirect();
      offre = '';
      try {
        await montrer(app.inviter());
        msg = 'La connexion directe n’est pas possible sur cet appareil. L’invitation donne quand même la clé : échangez les données ensuite par un relais, ou par un paquet (Réglages).';
      } catch (err) {
        etape = 'repos';
        msg = texteDe(err);
      }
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
      const texte = await createAnswer(app.store, offer, code);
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
    reponseRefusee = '';
    direct = 'connexion';
    try {
      const code = await readAnswer(app.store, offre, reponseRecue);
      if (peer !== p) return;
      await p.acceptAnswer(code);
    } catch (err) {
      if (peer !== p) return;
      direct = 'non';
      reponseRefusee = err instanceof FormatRefused ? err.message : 'Cette réponse ne permet pas de se connecter : demandez-en une nouvelle à l’autre appareil.';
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
    direct = 'echange';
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
      app.noteClock(l.peer, l.clockAhead);
    };
    let r: SyncResult;
    try {
      r = await runSync(store, p.transport(), { ...(deviceName.trim() ? { name: deviceName.trim() } : {}), timeoutMs: 60_000, signal: arret.signal, received, show: (aVoir, signal) => app.montrerAvantDEcrire(aVoir, signal) });
    } catch (err) {
      if (!ecrit) throw err;
      const n = ecrit.conflicts.length;
      throw new Error(`Connexion directe : ${ecrit.applied} lignes reçues${n ? `, ${n} modifiées des deux côtés (ci-dessus)` : ''}. L’échange n’a pas abouti. ${texteDe(err).replace(' Rien n’a été écrit.', '')}`);
    }
    if (!app.tient(store)) return;
    app.noteSynchronisation('direct');
    app.noteClock(r.peer, r.clockAhead);
    lien = { nom: nomDe(r.peerName), recues: r.applied, envoyees: r.sent, conflits: r.conflicts.length };
    fermerLeDirect();
    cacherLInvitation();
  }
  function directRate(err: unknown) {
    if (quitte) return;
    fermerLeDirect();
    cacherLInvitation();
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
    if (arrivee) await arriver(arrivee.nom, adresse);
    else msg = (await echangerSeul(adresse)).dit;
    if (app.relais === adresse.trim()) activation = false;
  }
  async function arreterLeRelais() {
    app.arreterLesEchangesParLeRelais(RELAIS_ARRETE); // avant tout : « Continuer » ne doit plus rien pouvoir envoyer (#224)
    await repartir();
    arrivee = undefined;
    app.refuserLeRelais();
    msg = RELAY_STOPPED_TEXT;
  }
  /** Le même, en faisant d'abord effacer ce que le relais garde (#913) : il s'arrête, que cela ait abouti ou non. */
  async function arreterEtEffacer() {
    app.arreterLesEchangesParLeRelais(RELAIS_ARRETE);
    relayBusy = true;
    try {
      await repartir();
      arrivee = undefined;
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
              reponseRecue = codes[0].rawValue;
              void connecter();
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
<HorlogesEnAvance />
{#if app.cleRemplacee}
  <div class="card"><p class="small" style="margin:0" role="status">{REFUSAL_MESSAGES['cle-remplacee']}</p></div>
{/if}
{#if app.autreClePrise}
  <div class="card warn" role="status">
    <p class="small" style="margin:0">{KEY_REPLACED_NOTICE}</p>
    <div class="actions" style="margin:6px 0 0"><button class="btn small" onclick={() => app.dismissAutreCle()}>J’ai vu</button></div>
  </div>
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

<h2>Relier un appareil</h2>
{#if lien}
  <div class="card accent" role="status">
    <strong>Relié avec {lien.nom}</strong>
    <p class="small" style="margin:6px 0 0">{lien.recues} lignes reçues{lien.envoyees !== undefined ? `, ${lien.envoyees} envoyées` : ''}{lien.conflits ? `, ${lien.conflits} modifiées des deux côtés (ci-dessus)` : ''}.</p>
  </div>
{/if}
{#if attente === 'rejoindre'}
  <p class="small" role="status">Il manque encore des données : cet appareil les a demandées, et attend la réponse. Gardez l'écran ouvert ici, et synchronisez l'autre appareil.</p>
{/if}
{#if attenteArretee}
  <div class="card" role="status">
    <p class="small" style="margin:0">{attenteArretee === 'inviter' ? "Cet appareil n'attend plus l'arrivée de l'autre." : "Cet appareil n'attend plus les données qui lui manquent."}</p>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => attendre(attenteArretee!)}>Reprendre l'attente</button></div>
  </div>
{/if}
{#if attenteMuette}<p class="err" role="status">{attenteMuette} Nouvel essai dans quelques secondes.</p>{/if}
{#if arrivee}
  <div class="card warn" role="alert">
    <p class="small" style="margin:0">Cet appareil a la clé, mais n'a pas pu se synchroniser. Rien n'est perdu. {arrivee.echec}</p>
    <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => arriver(arrivee!.nom, arrivee!.relais)} disabled={relayBusy || changement}>Réessayer</button></div>
  </div>
{/if}
{#if direct === 'echec'}
  <div class="card warn" role="alert">
    <p class="small" style="margin:0">{msg} Cet appareil garde la clé, et rien n'est perdu. {invitant ? '' : "Pour recommencer, demandez une nouvelle invitation à l'autre appareil. "}{introuvable && !avecInternet ? "S'ils ne sont pas sur le même réseau, recommencez en passant par Internet : le choix se coche sur chacun des deux appareils avant de les relier. " : ''}Vous pouvez aussi passer par un relais, ou par un fichier (un paquet, dans Réglages).</p>
    {#if invitant && !offreLue}{@render choixInternet()}{/if}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => (invitant ? inviterEnDirect() : repartir())}>Recommencer</button>
      <button class="btn" onclick={async () => {
        await repartir();
        if (invitant) choisir();
        else preparerLeRelais();
      }}>Passer par le relais</button>
    </div>
  </div>
{/if}
<div class="card">
  {#if etape === 'choix'}
    {#snippet parLeRelais()}
      <h3>Par un relais</h3>
      <p class="small">Vos appareils restent à jour même quand ils ne sont pas ouverts ensemble.</p>
      <ChoixRelais bind:adresse bind:saisie />
      <div class="actions"><button class="btn" class:primary={!!proposee} onclick={() => inviterParLeRelais(adresse)} disabled={!adresseBonne}>Utiliser ce relais</button></div>
    {/snippet}
    {#snippet sansLeRelais()}
      <h3>Sans relais</h3>
      <p class="small">Les deux appareils se connectent l'un à l'autre, ouverts en même temps, à chaque synchronisation.</p>
      {@render choixInternet()}
      <div class="actions"><button class="btn" class:primary={!proposee} onclick={inviterSansRelais}>Relier sans relais</button></div>
    {/snippet}
    <p style="margin-top:0"><strong>Comment garder vos appareils à jour ?</strong></p>
    {#if proposee}{@render parLeRelais()}{@render sansLeRelais()}{:else}{@render sansLeRelais()}{@render parLeRelais()}{/if}
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => { parInternet = false; cacherLInvitation(); }}>Annuler</button></div>
  {:else if etape === 'envoi'}
    <p class="muted" role="status">{relayBusy ? 'Vos données chiffrées partent au relais…' : 'Préparation de l’invitation…'}</p>
  {:else if etape === 'echec'}
    <p class="err" role="alert">{echec}</p>
    <p class="small">Rien n'est perdu, et l'invitation n'est pas encore faite.</p>
    {@render choixInternet()}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => inviterParLeRelais(adresse)}>Réessayer</button>
      <button class="btn" onclick={() => choisir(true)}>Changer d'adresse</button>
      <button class="btn" onclick={inviterSansRelais}>Continuer sans relais</button>
    </div>
  {:else if etape === 'montree'}
    <p class="small"><strong>Qui a cette invitation peut lire et modifier toutes ces données.</strong> Ne la donnez qu'aux personnes à qui vous voulez les montrer.</p>
    <p class="small">{offre ? '1. ' : ''}Sur l'autre appareil, scannez ce code, ouvrez cette adresse, ou collez ce texte dans Synchronisation, puis choisissez « Rejoindre ».</p>
    {@render code(invitationQr, "QR code de l'invitation", 'Invitation (texte)', invitation)}
    <div class="actions">
      <button class="btn" class:primary={!offre} onclick={() => copier(invitation, 'Invitation copiée.')}>Copier l'invitation</button>
      <button class="btn" onclick={repartir}>Cacher</button>
    </div>
    {#if aDeposer}<p class="err" role="status">Vos données ne sont pas encore au relais : gardez cet écran ouvert jusqu'à ce qu'il réponde.</p>{/if}
    {#if attente === 'inviter'}<p class="small" role="status">En attente de l'autre appareil…</p>{/if}
    {#if offre}
      <p class="small">2. Gardez Tirelire ouvert sur cet écran : l'autre appareil montre sa réponse, scannez-la ou collez-la ici.</p>
      {#if direct === 'non'}
        {@render scanner('reponse', 'Scanner la réponse')}
        <label class="f">Réponse de l'autre appareil <textarea bind:value={reponseRecue} rows="3" style="width:100%"></textarea></label>
        {#if reponseRefusee}<p class="err" role="alert">{reponseRefusee}</p>{/if}
        <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={connecter} disabled={!reponseRecue.trim()}>Relier</button></div>
      {:else}
        <p class="muted" role="status">{direct === 'connexion' ? 'Connexion…' : 'Échange des changements…'}</p>
      {/if}
    {/if}
  {:else if direct === 'reponse' || direct === 'echange'}
    {#if direct === 'reponse'}
      <p class="small"><strong>Montrez cette réponse à l'appareil qui invite.</strong> Il la scanne, ou vous collez ce texte dans son écran Synchronisation. Gardez les deux appareils ouverts : la connexion se fait d'elle-même.</p>
      {@render code(maReponseQr, 'QR code de la réponse', 'Réponse (texte)', maReponse)}
      <div class="actions"><button class="btn primary" onclick={() => copier(maReponse, 'Réponse copiée.')}>Copier la réponse</button></div>
      <p class="small">Rien ne se passe ? L'invitation ne vaut que tant que l'écran de l'autre appareil reste ouvert. Demandez-en une nouvelle{avecInternet ? '' : ", en passant par Internet si les deux appareils ne sont pas sur le même réseau"}, ou passez par un relais.</p>
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={repartir}>Recommencer</button><button class="btn" onclick={async () => { await repartir(); preparerLeRelais(); }}>Passer par le relais</button></div>
    {:else}
      <p class="muted" role="status">Échange des changements…</p>
    {/if}
  {:else}
    <p class="small muted">Deux appareils ne se synchronisent que s'ils ont la clé des mêmes données. Elle se transmet par une invitation : l'un invite, l'autre rejoint. Chacun des deux peut être à une autre personne.{app.sansRelais ? " Sans relais, invitez aussi l'autre appareil à chaque synchronisation : seuls les changements s'échangent." : ''}</p>
    {#if !app.cleRemplacee}
      <div class="actions">
        <button class="btn primary" onclick={inviter} disabled={relayBusy}>Inviter un autre appareil</button>
        {#if app.relais}<button class="btn" onclick={async () => { await repartir(); await inviterEnDirect(); }} disabled={relayBusy}>Synchroniser en direct, sans le relais</button>{/if}
      </div>
      {#if !offreLue && (app.relais || app.sansRelais) && !(direct === 'echec' && invitant)}{@render choixInternet()}{/if}
    {/if}
    {@render scanner('invitation', "Scanner l'invitation")}
    <label class="f">Invitation reçue <textarea bind:value={app.invitationRecue} rows="3" style="width:100%" placeholder="Collez ici l'invitation de l'autre appareil"></textarea></label>
    {#if lue}<p class="small" aria-live="polite">{lue.dit}</p>{/if}
    {#if lue?.effet === 'beside'}<NomsDesJeux bind:noms bind:refuses={nomsRefuses} />{/if}
    {#if lue?.enDirect}
      <p class="small">Vous montrerez ensuite une réponse à l'appareil qui invite : gardez les deux ouverts.</p>
    {/if}
    {#if lue?.relais}
      <p class="small">L'autre appareil n'a pas besoin de rester ouvert : l'échange passe par un relais.</p>
      <ChoixRelais adresse={lue.relais} fixe />
    {:else if lue?.ecarte}
      <p class="err" role="alert">L'adresse du relais que porte cette invitation est écartée. {lue.ecarte}</p>
      {#if donnerUnRelais}<ChoixRelais bind:adresse={autreRelais} bind:saisie={autreSaisie} />{:else}
        <div class="actions"><button class="btn small" onclick={() => (donnerUnRelais = true)}>Utiliser une autre adresse</button></div>
      {/if}
    {/if}
    {#if offreLue}{@render choixInternet()}{/if}
    <div class="actions" style="margin-bottom:0">
      {#if lue?.ecarte}
        {#if donnerUnRelais}<button class="btn primary" onclick={() => rejoindre(autreRelais.trim())} disabled={relayBusy || !autreRelais.trim() || !!relayAddressProblem(autreRelais) || besoinDeNoms}>Rejoindre</button>{/if}
      {:else}
        <button class="btn" class:primary={lue?.possible} onclick={() => rejoindre()} disabled={relayBusy || !lue?.possible || besoinDeNoms}>{relayBusy ? 'Échange…' : lue?.enDirect && lue.held ? 'Accepter la synchronisation' : 'Rejoindre'}</button>
      {/if}
      {#if lue?.relais || lue?.ecarte}<button class="btn" onclick={() => rejoindre(false)} disabled={relayBusy || besoinDeNoms}>Rejoindre sans relais</button>{/if}
    </div>
  {/if}
  {#if app.aLaCle && etape !== 'choix'}
    <p class="small muted" style="margin-top:14px">Quelqu'un quitte le groupe, ou un appareil est perdu : changez la clé, puis réinvitez les autres. Leurs données restent.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={changerLaCle} disabled={relayBusy || changement}>Changer la clé</button></div>
  {/if}
</div>

<h2 bind:this={sectionRelais}>Relais</h2>
<div class="card">
  <p class="small muted">Un relais est un site qui garde un temps vos données chiffrées, sans pouvoir les lire : vos appareils s'y synchronisent même quand ils ne sont pas ouverts ensemble.</p>
  {#if app.relais && !activation}
    <p class="small" style="overflow-wrap:anywhere">Ces données passent par le relais : <strong>{app.relais}</strong></p>
    {#if !app.aLaCle}<p class="small">Reliez d'abord un appareil, ci-dessus : sans la clé, rien ne se synchronise et rien n'est envoyé.</p>{/if}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={synchroniser} disabled={relayBusy || changement || !!app.aLire || !!attente || !app.aLaCle}>{relayBusy ? 'Échange…' : 'Synchroniser maintenant'}</button>
      <button class="btn" onclick={() => preparerLeRelais(true)} disabled={relayBusy}>Changer d'adresse</button>
      <button class="btn" onclick={arreterLeRelais} disabled={relayBusy}>Arrêter le relais</button>
    </div>
    {#if app.aLaCle && !app.cleRemplacee}
      <p class="small muted" style="margin-top:14px">{RELAY_ERASE_OFFER}</p>
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={arreterEtEffacer} disabled={relayBusy || changement}>Arrêter et effacer</button></div>
    {/if}
  {:else if !app.aLaCle}
    <p class="small">Reliez d'abord un appareil, ci-dessus : sans la clé, rien ne se synchronise et rien n'est envoyé.</p>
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
