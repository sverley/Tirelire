<script lang="ts">
  import { app, LectureInterrompue } from '../lib/state.svelte';
  import { DejaTenu, nomsProposes, type Jeu } from '../lib/jeux';
  import { filtre, FichierDonne } from '../lib/fichierDonne.svelte';
  import { veille } from '../lib/veille.svelte';
  import SectionProtection from '../lib/SectionProtection.svelte';
  import FichierAOuvrir from '../lib/FichierAOuvrir.svelte';
  import FichierLisible from '../lib/FichierLisible.svelte';
  import NomsDesJeux from '../lib/NomsDesJeux.svelte';
  import RetourConfiguration from '../lib/RetourConfiguration.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { montrerLaCible } from '../lib/actions';
  import { centsToInput, inputToCents } from '../lib/format';
  import { bundleFileName, groupNeededText, knownPeers, llmReceiptText, llmSetAsideText, makeBundleFile, formerOrigin, type FormerFormat, receiveBundleFile, regler, type DemandeDeReglages } from '@tirelire/core';
  import { saveFile } from '../lib/platform';
  import { texteSauvegarde, texteSynchronisation } from '../lib/sauvegarde';
  import { nomDeLAppareil, nommerLAppareil } from '../lib/nomDeLAppareil';
  import { installation } from '../lib/installation.svelte';

  let deviceName = $state(nomDeLAppareil());
  let peerFilter = $state('');
  function saveDeviceName() {
    msg = nommerLAppareil(deviceName);
  }
  const peers = $derived(app.ready ? knownPeers(app.store) : []);
  async function exportChanges() {
    try {
      const paquet = await makeBundleFile(app.store, peerFilter || undefined, deviceName.trim() || undefined);
      await saveFile(bundleFileName(app.store.siteId), new TextEncoder().encode(paquet.text), 'application/json');
      msg = `${paquet.rows} lignes exportées.`;
    } catch (err) {
      msg = `Export impossible : ${err instanceof Error ? err.message : String(err)}`;
    }
  }
  /** L'écran est quitté : ce qu'a donné l'import se dit alors dans Synchronisation, où il attendait d'être lu (#224). */
  let quitte = false;
  onDestroy(() => (quitte = true));
  async function importChanges(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = ''; // le même fichier peut se rouvrir pendant que celui-ci attend d'être lu
    const { store } = app;
    try {
      const r = await receiveBundleFile(store, await file.text(), app.arret, (aVoir, signal) => {
        msg = 'Des lignes de ce paquet ont été modifiées des deux côtés : voyez-les dans Synchronisation, puis continuez. Rien n’est encore écrit.';
        return app.montrerAvantDEcrire(aVoir, signal);
      });
      if (!app.tient(store)) return;
      app.reload();
      app.noteSynchronisation('paquet');
      app.showConflicts(r.conflicts);
      app.noteLlm(r);
      app.noteClock(r.site, r.clockAhead);
      msg = `Paquet de ${r.name ?? r.site} : ${r.applied} lignes mises à jour, ${r.ignored} déjà connues, ${r.stale} plus anciennes que les nôtres${r.conflicts.length ? `, ${r.conflicts.length} modifiées des deux côtés (voir Synchronisation)` : ''}.${(r.assistants ?? []).map((a) => ` ${llmReceiptText(a)}`).join('')}${r.setAside ? ` ${llmSetAsideText(r.setAside)}` : ''}${r.assistants ? ' Voyez lesquelles dans Synchronisation.' : ''}`;
      if (quitte) app.direLaFin(msg);
    } catch (err) {
      if (err instanceof LectureInterrompue && app.aLire) return; // un autre paquet attend à sa place, et le message en parle
      msg = `Import impossible : ${err instanceof Error ? err.message : String(err)}`;
      if (quitte) app.direLaFin(msg);
    }
  }

  let msg = $state('');
  /** Pourquoi aucun paquet ne s'échange d'ici : des appareils pas encore approuvés, ou cet appareil hors du groupe (#925). */
  const sansPaquet = $derived(app.aApprouver ? groupNeededText(app.store) : app.groupe.standing?.text);

  // Chaque champ suit son réglage, et lui seul : une saisie pas encore enregistrée reste tant que ce
  // réglage-là ne change pas dans le projet (#643). Le projet se relit en entier à chaque écriture ;
  // `$derived` ne prévient que d'une valeur nouvelle.
  const jourDuProjet = $derived(app.ledger.settings.periodStartDay);
  const coussinDuProjet = $derived(app.ledger.settings.principalCushion);
  const arrondiDuProjet = $derived(app.ledger.settings.orderRounding);
  let startDay = $state('');
  let cushion = $state('');
  let arrondi = $state('');
  const montrerLeJour = () => (startDay = String(jourDuProjet));
  const montrerLeCoussin = () => (cushion = centsToInput(coussinDuProjet));
  const montrerLArrondi = () => (arrondi = centsToInput(arrondiDuProjet));
  $effect.pre(() => void montrerLeJour());
  $effect.pre(() => void montrerLeCoussin());
  $effect.pre(() => void montrerLArrondi());

  /** Règle par le cœur, puis montre la valeur retenue ; refusée, son message, et la saisie reste. */
  function enregistrer(demande: DemandeDeReglages, montrer: () => void, fait = '') {
    const r = regler({ settings: app.ledger.settings, setSetting: (k, v) => app.setSetting(k, v) }, demande);
    if (!r.ok) return void (msg = r.message);
    montrer();
    msg = fait;
  }
  // « Changer la marge minimum », depuis un avertissement du Plan (#548).
  const demande = app.aCorriger;
  app.aCorriger = undefined;
  onMount(() => montrerLaCible('data-reglage', demande?.quoi === 'marge' || demande?.quoi === 'protection' ? demande.quoi : undefined, 'input'));

  // Un jour laissé vide se lit 1.
  const saveStartDay = () => enregistrer({ periodStartDay: Number(startDay) || 1 }, montrerLeJour);
  const saveCushion = () => enregistrer({ principalCushion: inputToCents(cushion) }, montrerLeCoussin, 'Minimum à garder enregistré.');
  const saveArrondi = () => enregistrer({ orderRounding: inputToCents(arrondi) }, montrerLArrondi, 'Pas d’arrondi enregistré.');

  async function exportFile() {
    await app.saveBackup();
  }

  async function importFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    msg = '';
    tenu = autresDonnees = undefined;
    try {
      await donne.prendre(new Uint8Array(await file.arrayBuffer()));
    } catch (err) {
      refuser(err);
    }
    input.value = '';
  }
  /** Le fichier donné ; chiffré, il attend sous les boutons ce qui l’ouvre, et la suite est la même. */
  const donne = new FichierDonne('dataset', lire, () => app.clesPourOuvrir());
  async function lire(bytes: Uint8Array, enClair: boolean) {
    try {
      const lu = await app.lireUnFichierDonne(bytes);
      if (lu.tenu && lu.tenu.id !== app.jeu) throw new DejaTenu(lu.tenu);
      if (lu.effet === 'other') {
        noms = nomsProposes(app.jeux);
        autresDonnees = { bytes, enClair };
        formatDAvant = lu.previous;
        return;
      }
      await veille.quandOuvert(); // une confirmation ne paraît pas sur une page verrouillée (#906)
      if (confirm(`Remplacer toutes les données ${duJeu} par ce fichier ?${lu.previous ? ` ${seraRepris(lu.previous)}` : ''}`)) await remplacer(bytes, enClair);
    } catch (err) {
      refuser(err);
    }
  }
  /** Le jeu ouvert, nommé quand il y en a plusieurs (#299, point 14). */
  const duJeu = $derived(app.nomDuJeu ? `du jeu « ${app.nomDuJeu} »` : 'de cet appareil');
  const seulement = $derived(app.nomDuJeu ? ' Vos autres jeux de données ne changent pas.' : ' Seul le jeu de données ouvert est touché.');
  /** Le fichier donné est d'un autre jeu, ou ne dit pas duquel : l'ouvrir à côté, ou remplacer ? Rien ne change avant. */
  let autresDonnees = $state.raw<{ bytes: Uint8Array; enClair: boolean } | undefined>(undefined);
  /** Il est d'un format d'avant (#818, #1026). */
  let formatDAvant = $state.raw<FormerFormat | undefined>(undefined);
  const seraRepris = (de: FormerFormat) => `Il est ${formerOrigin(de)} : ses données seront reprises, sans rien perdre, et lui ne changera pas.`;
  let noms = $state(nomsProposes(app.jeux));
  let nomsRefuses = $state(false);
  let enCours = $state(false);
  /** Le jeu, déjà tenu, dont était le fichier donné. */
  let tenu = $state<Jeu | undefined>(undefined);
  function refuser(err: unknown) {
    if (err instanceof DejaTenu) tenu = err.jeu;
    msg = err instanceof DejaTenu ? err.message : `Import impossible : ${err instanceof Error ? err.message : String(err)} Vos données n’ont pas changé.`;
  }
  async function remplacer(bytes: Uint8Array, enClair: boolean) {
    msg = (await app.importFile(bytes, enClair)) ? 'Fichier importé.' : 'Le fichier est ouvert, mais votre navigateur a refusé de l’enregistrer.';
  }
  async function choisir(geste: (bytes: Uint8Array, enClair: boolean) => Promise<unknown>) {
    if (!autresDonnees || enCours) return;
    enCours = true;
    try {
      if ((await geste(autresDonnees.bytes, autresDonnees.enClair)) !== false) autresDonnees = undefined;
    } catch (err) {
      refuser(err);
    } finally {
      enCours = false;
    }
  }
  async function ouvrirLeTenu({ id }: Jeu) {
    try {
      await app.ouvrirJeu(id);
    } catch (err) {
      msg = err instanceof Error ? err.message : String(err);
    }
  }

  async function erase() {
    const avecLeCopilote = app.copilote ? ' Votre copilote sera retiré aussi, avec sa clé et votre accord.' : '';
    const avecLaBanque = app.banque.reglage ? ` Ce qui concerne votre banque sera effacé aussi : la clé de votre application, votre accord et les comptes rattachés.${app.banque.reglage.banks.length ? ' Rien ne partira pour cela : l’accord donné à la banque restera à retirer chez Enable Banking ou à la banque.' : ''}` : '';
    if (!confirm(`Effacer toutes les données ${duJeu} ?${seulement} (pensez à en enregistrer une copie avant)${avecLeCopilote}${avecLaBanque}`)) return;
    try {
      await app.eraseAll();
      msg = 'Données effacées.';
    } catch (err) {
      msg = err instanceof Error ? err.message : String(err);
    }
  }

  async function loadExample() {
    if (app.ledger.accounts.length && !confirm(`Remplacer toutes les données ${duJeu} par l’exemple ?${seulement}`)) return;
    await app.loadExample();
    app.switchTab('plan');
  }
</script>

<RetourConfiguration />
<h1>Réglages</h1>

<h2>Début de la période budgétaire</h2>
<div class="card">
  <p class="small muted">
    Jour du mois où commence une période. Beaucoup de foyers le calent sur leur paie, pour savoir si
    l'argent tient jusqu'à la prochaine ; <strong>1</strong> redonne le mois calendaire. C'est un
    choix d'analyse, indépendant de la date réelle de vos revenus, qui reste portée par chaque flux.
  </p>
  <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end">
    <label class="f">Jour <input type="number" min="1" max="31" bind:value={startDay} /></label>
    <button class="btn" onclick={saveStartDay}>Enregistrer</button>
  </div>
</div>

<h2>Minimum à garder</h2>
<div class="card">
  <p class="small muted">Le montant sous lequel le reste disponible d’une période ne devrait pas descendre : le Plan vous avertit quand il passe en dessous.</p>
  <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end">
    <label class="f" data-reglage="marge">Minimum à garder <input bind:value={cushion} inputmode="decimal" /></label>
    <button class="btn" onclick={saveCushion}>Enregistrer</button>
  </div>
</div>

<h2>Arrondi des ordres permanents</h2>
<div class="card">
  <p class="small muted">Un ordre permanent se pose rond chez une banque. Le Plan propose donc le multiple au-dessus de ce que le budget demande, et ne signale pas un ordre arrondi au-dessus dans ce pas : il couvre ce qui est demandé. Un ordre trop court, lui, est toujours signalé. Mettez 0 pour proposer le montant au centime près.</p>
  <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end">
    <label class="f">Pas d’arrondi <input bind:value={arrondi} inputmode="decimal" /></label>
    <button class="btn" onclick={saveArrondi}>Enregistrer</button>
  </div>
</div>

<h2>Données</h2>
<div class="card">
  <p class="small muted">Tout est stocké dans ce navigateur. Enregistrez-en une copie régulièrement : c'est votre sauvegarde. {app.sansChiffrement
      ? 'Elle n’est pas chiffrée, comme vos données sur cet appareil : elle se rouvre partout, sans rien demander.'
      : 'Elle est chiffrée : votre passkey ou le code de secours de cet appareil l’ouvre, et un appareil relié à ces données l’ouvre sans rien demander.'}</p>
  <p class="small muted">La sauvegarde la plus sûre est un second appareil relié : {app.sansChiffrement ? 'il garde vos données si vous perdez celui-ci.' : "passkey et code perdus, il est le seul moyen de retrouver vos données, et d'ouvrir vos copies."}</p>
  {#if app.persistance === 'accordee'}
    <p class="small"><strong>Données gardées par le navigateur.</strong> Il a accepté de les conserver, même quand il manque de place. Vider le navigateur ou désinstaller l'application les retire toujours : une copie enregistrée reste votre sauvegarde.</p>
  {:else if app.effacable}
    <p class="small"><strong>Vos données peuvent être effacées par le navigateur.</strong>
      {app.persistance === 'impossible'
        ? 'Ce navigateur ne permet pas de les mettre à l’abri'
        : 'Votre navigateur n’a pas accepté de les mettre à l’abri'} : s'il manque de place, il peut les effacer sans prévenir.
      Enregistrez une copie régulièrement pour tout retrouver.{app.persistance === 'refusee'
        ? installation.offerte
          ? ' La demande se refait à chaque ouverture ; une application installée l’obtient plus souvent, et vous pouvez installer Tirelire d’ici.'
          : ' La demande se refait à chaque ouverture ; une application installée depuis le menu du navigateur l’obtient plus souvent.'
        : ''}</p>
    {#if app.persistance === 'refusee' && installation.offerte}
      <!-- Là où l'installation est conseillée, elle se propose directement (#194, point 4). -->
      <div class="actions"><button class="btn" onclick={() => installation.installer()}>Installer l'application</button></div>
    {/if}
  {/if}
  <div class="small">Dernière sauvegarde : {texteSauvegarde(app.sauvegarde)}</div>
  <div class="small">Dernière synchronisation : {texteSynchronisation(app.synchronisation)}</div>
  <p class="small muted">Ces dates sont celles de cet appareil. Une synchronisation ne remplace pas la sauvegarde, qui est une copie que vous gardez vous-même.</p>
  <div class="actions">
    <button class="btn primary" onclick={exportFile}>Enregistrer une copie</button>
    <label class="btn">Importer un fichier… <input type="file" accept={filtre('.sqlite,.db,application/x-sqlite3')} onchange={importFile} hidden /></label>
    <button class="btn" onclick={loadExample}>Charger l'exemple</button>
    <button class="btn danger" onclick={erase}>Tout effacer</button>
  </div>
  <p class="small muted">« Charger l'exemple » et « Tout effacer » ne touchent que le jeu de données ouvert{app.nomDuJeu ? ` : « ${app.nomDuJeu} »` : ''}.</p>
  <FichierAOuvrir {donne} />
  {#if app.fichierEnClair}<FichierLisible />{/if}
  {#if autresDonnees}
    <div class="card warn" role="alert">
      <h3 style="margin-top:0">Ce fichier porte d'autres données</h3>
      <p class="small">Ce ne sont pas celles qui sont ouvertes{app.nomDuJeu ? ` (« ${app.nomDuJeu} »)` : ''} : elles ne se mélangent pas. Ouvrez-les à côté, dans leur propre jeu de données, et rien ne change ici ; ou remplacez les données ouvertes par celles du fichier : elles sont alors effacées de cet appareil.</p>
      {#if formatDAvant}<p class="small">{seraRepris(formatDAvant)}</p>{/if}
      <NomsDesJeux bind:noms bind:refuses={nomsRefuses} />
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={() => choisir((b, enClair) => app.creerJeu(noms, b, enClair))} disabled={enCours || nomsRefuses}>Ouvrir à côté</button>
        <button class="btn danger" onclick={() => choisir(remplacer)} disabled={enCours}>Remplacer les données ouvertes</button>
        <button class="btn" onclick={() => (autresDonnees = undefined)} disabled={enCours}>Annuler</button>
      </div>
    </div>
  {/if}
  {#if tenu && tenu.id !== app.jeu}
    <div class="actions"><button class="btn primary" onclick={() => ouvrirLeTenu(tenu!)}>Ouvrir « {tenu.nom} »</button></div>
  {/if}
  <p class="small muted">Appareil : <span class="num">{app.ledger.settings.siteId}</span>. La copie enregistrée porte les données, pas l'appareil : ouverte ailleurs, ou réimportée ici, elle donne une nouvelle instance.</p>
</div>

<SectionProtection />

<h2>Synchronisation entre appareils</h2>
<div class="card">
  <p class="small muted">Sans réseau : exportez un paquet ici, importez-le sur l'autre appareil, et inversement. Chaque appareil retient ce que les autres savaient au dernier échange ; les paquets peuvent se recouvrir sans risque. Un paquet est chiffré : seuls vos appareils reliés le lisent. Ce n'est pas une sauvegarde : enregistrez pour cela une copie.</p>
  {#if sansPaquet}
    <p class="small" role="status">{sansPaquet}</p>
    <div class="actions"><button class="btn" onclick={() => app.go('sync')}>Ouvrir Synchronisation</button></div>
  {:else if !app.aLaCle}
    <p class="small">Cet appareil n'est encore relié à aucun autre : invitez l'autre appareil, ou rejoignez-le avec son invitation, avant d'échanger un paquet.</p>
    <div class="actions"><button class="btn" onclick={() => app.go('sync')}>Relier un appareil</button></div>
  {/if}
  <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end">
    <label class="f">Nom de cet appareil <input bind:value={deviceName} placeholder="Téléphone" /></label>
    <button class="btn" onclick={saveDeviceName}>Enregistrer</button>
  </div>
  {#if !sansPaquet}<div class="actions">
    <select class="btn" bind:value={peerFilter}>
      <option value="">Toutes les données</option>
      {#each peers as p (p.site)}<option value={p.site}>Depuis le dernier échange avec {p.name ?? p.site}</option>{/each}
    </select>
    <button class="btn primary" onclick={exportChanges}>Exporter un paquet</button>
    <label class="btn">Importer un paquet… <input type="file" accept=".json,application/json" onchange={importChanges} hidden /></label>
  </div>
  {/if}
</div>

{#if msg}<p class="small">{msg}</p>{/if}
