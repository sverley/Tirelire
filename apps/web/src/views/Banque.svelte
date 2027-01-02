<script lang="ts">
  /**
   * Lire la banque depuis l'APK (D109, #1004) : mettre en place, accepter, donner l'accord, rattacher, renouveler et
   * retirer ; accepter aussi, ou couper, la lecture à l'ouverture (#1011). Ici, aucune requête ne part sans un geste, et l'écran ne remontre ni la clé, ni une session, ni une adresse reçue.
   */
  import {
    acceptBank, alive, BANK_CARD_WARNING, BANK_OPENING_TERMS, bankAccountNamesake, bankAccountsQuestion, bankSettledText, settleBankAccounts, bankAccessEnded, bankAccessEndsSoon, bankAppIdFromFileName, bankRedirectProblem, bankSkippedText, bankWarning, filterBanks,
    createBankAccount, hasKnownBalance, linkBankAccount, readBankKey, saveBankApp,
    type Bank, type BankName, type ListedBank,
  } from '@tirelire/core';
  import { onMount } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { montrerLaCible, revealed } from '../lib/actions';
  import { isNative } from '../lib/platform';
  import { direLEchec } from '../lib/banque.svelte';
  import { RETOUR_PROPOSE } from '../lib/pageDeRetour';
  import LibelleACopier from '../lib/LibelleACopier.svelte';
  import LireLaBanque from '../lib/LireLaBanque.svelte';
  import JournalDeLaBanque from '../lib/JournalDeLaBanque.svelte';

  const reglage = $derived(app.banque.reglage);
  const accepte = $derived(!!reglage?.accepted);
  const enCours = $derived(app.banque.enCours);
  const ouverture = $derived(app.banque.vue);
  const comptes = $derived(alive(app.ledger.accounts));
  const meme = (a: BankName, b: BankName) => a.name === b.name && a.country === b.country;

  let msg = $state('');
  let erreur = $state('');
  const REFUS = 'Votre appareil refuse de l’enregistrer : cela ne vaut que jusqu’à la fermeture de Tirelire. Si la place manque, libérez-en.';
  const REFUS_D_EFFACER = 'Votre appareil refuse d’enregistrer cet effacement : ce qui est retiré reviendrait si vous fermiez Tirelire maintenant. Si la place manque, libérez-en : Tirelire réessaie de lui-même.';

  /** Joue un geste : ce qu'il dit, ou ce qui l'a empêché. */
  async function geste(faire: () => Promise<string>) {
    msg = erreur = '';
    try {
      msg = await faire();
    } catch (err) {
      erreur = direLEchec(err, 'Demande arrêtée.');
    }
  }

  // --- Mettre en place ----------------------------------------------------------
  let adresse = $state(app.banque.reglage?.redirectUrl ?? RETOUR_PROPOSE ?? '');
  let identifiant = $state(app.banque.reglage?.appId ?? '');
  let cle = $state.raw('');
  let nomDuFichier = $state('');
  let refus = $state.raw<{ champ: 'key' | 'appId' | 'redirectUrl'; message: string } | undefined>(undefined);
  let modifier = $state(false);

  async function choisirLaCle(e: Event) {
    const input = e.target as HTMLInputElement;
    const fichier = input.files?.[0];
    if (!fichier) return;
    refus = undefined;
    cle = nomDuFichier = '';
    try {
      // Une clé tient en quelques milliers de caractères : un fichier choisi par erreur ne se lit pas en entier.
      const lue = await readBankKey(await fichier.slice(0, 65_536).text());
      if (!lue.ok) return void (refus = { champ: 'key', message: lue.message });
      cle = lue.key;
      nomDuFichier = fichier.name;
      identifiant = bankAppIdFromFileName(fichier.name) ?? '';
    } catch (err) {
      refus = { champ: 'key', message: err instanceof Error ? err.message : String(err) };
    } finally {
      input.value = '';
    }
  }

  async function enregistrer() {
    msg = erreur = '';
    const gardee = reglage && identifiant.trim().toLowerCase() === reglage.appId ? reglage.key : '';
    if (!cle && !gardee) return void (refus = { champ: 'key', message: 'Choisissez le fichier .pem de cette application.' });
    app.banque.arreterLOuverture();
    const r = saveBankApp(app.store, { appId: identifiant, key: cle || gardee, redirectUrl: adresse });
    refus = r.ok ? undefined : { champ: r.field, message: r.message };
    if (!r.ok) return;
    const nouvelle = !!cle;
    cle = nomDuFichier = '';
    modifier = false;
    await geste(async () => {
      const garde = await app.garderLaBanque();
      identifiant = app.banque.reglage?.appId ?? '';
      if (!garde) return REFUS;
      return nouvelle ? 'La clé est gardée sur cet appareil. Vous pouvez supprimer le fichier .pem de ce téléphone.' : 'C’est enregistré.';
    });
  }

  const accepter = () =>
    geste(async () => {
      acceptBank(app.store);
      return (await app.garderLaBanque()) ? 'Votre accord est enregistré.' : REFUS;
    });

  // --- Donner l'accord ----------------------------------------------------------
  /** Les pays d'Europe où les banques s'ouvrent à ces services ; la France d'abord. */
  const noms = new Intl.DisplayNames('fr', { type: 'region' });
  const PAYS = 'AT BE BG HR CY CZ DK EE FI DE GR HU IS IE IT LV LI LT LU MT NL NO PL PT RO SK SI ES SE GB'
    .split(' ')
    .map((code) => ({ code, nom: noms.of(code) ?? code }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  let pays = $state('FR');
  let liste = $state.raw<ListedBank[] | undefined>(undefined);
  let filtre = $state('');
  const trouvees = $derived(filterBanks(liste ?? [], filtre));
  /** La banque chez qui l'on s'apprête à aller. */
  let depart = $state.raw<BankName | undefined>(undefined);
  let collee = $state('');

  const voirLesBanques = () =>
    geste(async () => {
      liste = undefined;
      filtre = '';
      const lue = await app.banque.lister(pays);
      liste = lue;
      return lue.length ? '' : 'Enable Banking ne donne aucune banque pour ce pays.';
    });
  const choisir = (b: BankName) => {
    msg = erreur = '';
    depart = { name: b.name, country: b.country };
  };
  const partir = (b: BankName) =>
    geste(async () => {
      await app.banque.demanderLAccord(b);
      depart = liste = undefined;
      return `La page de ${b.name} s’est ouverte dans votre navigateur.`;
    });
  const dit = ({ bank, replaced, garde }: { bank: Bank; replaced?: Bank; garde: boolean }) =>
    garde
      ? `${bank.name} a donné son accord.${replaced && !bankAccessEnded(replaced, Date.now()) ? ' L’accord d’avant ne sert plus ici ; il se retire chez Enable Banking ou à la banque, ou finit de lui-même.' : ''}`
      : REFUS;
  const finir = () => geste(async () => avecLesComptes(dit(await app.banque.finirLeRetour())));
  const finirParCollage = () =>
    geste(async () => {
      const fini = await app.banque.finirLAccord(collee);
      collee = '';
      return avecLesComptes(dit(fini));
    });

  // --- Créer et rattacher d'office (#1086) ---------------------------------------
  const question = $derived((void reglage, accepte ? bankAccountsQuestion(app.store, app.ledger) : undefined));
  /** De chaque compte de Tirelire sans numéro à la clé du compte de la banque qu'il est ; vide : aucun. */
  let reponses = $state<Record<string, string>>({});
  /** Crée et rattache ce qui peut l'être ; rend ce qui a été fait. Rien ne part. */
  async function ranger(answers?: Record<string, string>): Promise<string> {
    const r = settleBankAccounts(app.store, app.ledger, answers);
    if (!r.ok) throw new Error(r.message);
    const fait = bankSettledText(r.settled);
    if (!fait) return '';
    app.reload();
    return (await app.garderLaBanque()) ? fait : REFUS;
  }
  const avecLesComptes = async (avant: string) => [avant, await ranger()].filter(Boolean).join(' ');
  const repondre = () => {
    const donnees = Object.fromEntries((question?.accounts ?? []).flatMap((a) => (a.main && reponses[a.accountId] === undefined ? [] : [[a.accountId, reponses[a.accountId] ?? '']])));
    void geste(async () => {
      const fait = await ranger(donnees);
      reponses = {};
      return fait;
    });
  };

  // --- Rattacher ----------------------------------------------------------------
  /** Le choix de la liste qui crée le compte ; aucun compte de Tirelire n'a cet identifiant. */
  const CREER = 'creer';
  function rattacher(b: Bank, key: string, e: Event) {
    const select = e.target as HTMLSelectElement;
    app.banque.arreterLOuverture();
    msg = erreur = '';
    if (select.value === CREER) return creer(b, key, select);
    const probleme = linkBankAccount(app.store, app.ledger, b, key, select.value);
    if (probleme) {
      erreur = probleme;
      select.value = lie(b, key);
      return;
    }
    void geste(async () => ((await app.garderLaBanque()) ? '' : REFUS));
  }
  function creer(b: Bank, key: string, select: HTMLSelectElement) {
    void geste(async () => {
      select.value = lie(b, key); // un refus laisse le choix d'avant
      const r = createBankAccount(app.store, app.ledger, b, key, app.newId());
      if (!r.ok) throw new Error(r.message);
      app.reload();
      return (await app.garderLaBanque()) ? `« ${r.account.name} » est créé dans Tirelire, et rattaché. Son solde est inconnu tant que vous ne l’avez pas saisi.` : REFUS;
    });
  }
  /** Amène les comptes d'une banque à l'écran, là où ils se rattachent. */
  const montrer = (b: BankName) => (question ? montrerLaCible('data-question-comptes', '', 'select') : montrerLaCible('data-banque', b.name, 'select'));
  onMount(() => {
    // Un accord déjà donné : ses comptes se créent à l'affichage.
    if (isNative && accepte && reglage?.banks.length) void geste(() => ranger());
    const b = app.banque.aMontrer;
    app.banque.aMontrer = undefined;
    if (b) montrer(b);
  });
  // --- Lire à l'ouverture (#1011) ----------------------------------------------
  const lireALOuverture = () => geste(async () => ((await app.banque.accepterLOuverture()) ? 'C’est accepté : Tirelire lira la banque à son ouverture.' : REFUS));
  const nePlusLire = () => geste(async () => ((await app.banque.couperLOuverture()) ? 'C’est coupé : Tirelire ne lira la banque que sur un geste de vous.' : REFUS));

  const lie = (b: Bank, key: string) => comptes.find((a) => a.id === b.links[key])?.id ?? '';

  // --- Retirer ------------------------------------------------------------------
  const nommer = (ms: BankName[]) => ms.map((b) => b.name).join(', ');
  async function retirer(quoi: BankName | 'all') {
    const tout = quoi === 'all';
    const visees = (reglage?.banks ?? []).filter((b) => tout || meme(b, quoi));
    const demande = visees.length && accepte ? 'La fin de l’accord sera demandée à Enable Banking, puis ' : '';
    const efface = tout ? 'la clé, l’identifiant, les accords, les comptes rattachés et votre acceptation seront effacés de cet appareil.' : 'son accord, ses comptes et leurs liens seront effacés de cet appareil.';
    if (!confirm(`Retirer ${tout ? 'tout ce qui concerne la banque' : `« ${quoi.name} »`} ? ${demande}${efface} Les opérations déjà importées restent.`)) return;
    const demandee = accepte;
    await geste(async () => {
      const { stillOpen, garde } = await app.banque.retirer(quoi);
      if (tout && !app.banque.reglage) {
        adresse = RETOUR_PROPOSE ?? '';
        identifiant = '';
        modifier = false;
      }
      depart = liste = undefined;
      collee = '';
      return [
        !garde ? REFUS_D_EFFACER : tout && app.banque.reglage ? 'Ce qui était là est retiré ; ce qui a été renseigné entre-temps reste.' : 'C’est effacé de cet appareil. Les opérations importées restent.',
        ...(stillOpen.length ? [`L’accord reste à retirer chez Enable Banking ou à la banque (${nommer(stillOpen)})${demandee ? ` : ${stillOpen[0]!.failure.message}` : '.'}`] : []),
      ].join(' ');
    });
  }
  const jour = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('import'); }}>‹ Import</a></p>
<h1>Lire la banque</h1>

{#snippet avantDePartir(b: BankName)}
  <div class="card accent" data-depart use:revealed>
    <p style="margin-top:0"><strong>Avant d’aller chez {b.name}</strong></p>
    <p>La page de la banque s’ouvrira dans votre navigateur. Après votre accord, une page de Tirelire s’y ouvrira : son bouton « Revenir dans Tirelire » vous ramènera ici, pour finir.</p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => partir(b)} disabled={!!enCours}>Aller chez {b.name}</button>
      <button class="btn" onclick={() => (depart = undefined)} disabled={!!enCours}>Annuler</button>
    </div>
  </div>
{/snippet}

{#snippet miseEnPlace()}
  <h2>Mettre en place</h2>
  <div class="card">
    <ol>
      <li>Créez un compte sur <a href="https://enablebanking.com/" rel="noreferrer">enablebanking.com</a>, le service qui sait parler aux banques. Lisez ses conditions, et d’abord « Restriction of Use » : l’usage est personnel et non commercial.</li>
      <li>Dans son panneau, déclarez une application, en « Production », et donnez-lui cette adresse de retour :
        {#if !bankRedirectProblem(adresse.trim())}<LibelleACopier quoi="retour" libelle={adresse.trim()} />{:else}<span class="small muted"> celle que vous écrirez ci-dessous.</span>{/if}
        Le panneau demande aussi une description, une adresse électronique et deux adresses de pages, confidentialité et conditions.</li>
      <li>Votre navigateur enregistre alors un fichier <strong>.pem</strong> : c’est la clé de votre application. Gardez-le, et ne le donnez à personne.</li>
      <li>Dans le panneau, liez vos comptes à l’application : elle ne lira que ceux-là.</li>
      <li>Donnez ce fichier à Tirelire, ci-dessous.</li>
    </ol>
  </div>
  <form class="edit" onsubmit={(e) => { e.preventDefault(); void enregistrer(); }}>
    <div>
      <label class="f">Adresse de retour <input bind:value={adresse} inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid={refus?.champ === 'redirectUrl'} aria-describedby="banque-adresse" /></label>
      {#if refus?.champ === 'redirectUrl'}<p class="err" role="alert">{refus.message}</p>{/if}
      <p class="small muted" id="banque-adresse">{RETOUR_PROPOSE ? '' : 'Cette version n’en propose aucune : donnez l’adresse de votre site Tirelire, suivie de banque.html. '}Le serveur de cette adresse verra passer le code de votre accord, et aucune opération. Rien n’ouvre ce code sans la clé, qui reste sur ce téléphone.</p>
    </div>
    <div>
      <label class="btn">{nomDuFichier || reglage ? 'Choisir un autre fichier .pem…' : 'Choisir le fichier .pem…'} <input type="file" onchange={choisirLaCle} hidden /></label>
      {#if refus?.champ === 'key'}<p class="err" role="alert">{refus.message}</p>{/if}
      <p class="small muted">{nomDuFichier ? `Lu : ${nomDuFichier}. Il ne quitte pas ce téléphone.` : reglage ? 'Une clé est gardée ; elle ne se remontre pas. Un nouveau fichier la remplace.' : 'Tirelire le lit sur ce téléphone, et ne l’envoie nulle part.'}</p>
    </div>
    {#if nomDuFichier || reglage}
      <div>
        <label class="f">Identifiant de l’application <input bind:value={identifiant} autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid={refus?.champ === 'appId'} /></label>
        {#if refus?.champ === 'appId'}<p class="err" role="alert">{refus.message}</p>{/if}
        <p class="small muted">Il se lit dans le nom du fichier. Corrigez-le si ce n’est pas celui que montre le panneau.</p>
      </div>
    {/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit" disabled={!!enCours}>Enregistrer</button>
      {#if reglage}<button class="btn" type="button" onclick={() => { modifier = false; refus = undefined; cle = nomDuFichier = ''; }}>Annuler</button>{/if}
    </div>
    <p class="small muted" style="margin:0">Enregistrer ne fait rien partir.</p>
  </form>
{/snippet}

{#if !isNative}
  <p>L’application Android sait lire la banque. Ce qu’elle lit arrive ici par la synchronisation, une fois comptabilisé par la banque.</p>
{:else}
  {#if app.banque.retour}
    <div class="card" class:accent={'banque' in app.banque.retour} class:warn={'refus' in app.banque.retour} role="status" data-retour use:revealed>
      {#if 'banque' in app.banque.retour}
        <p style="margin-top:0"><strong>Vous revenez de {app.banque.retour.banque}.</strong> Il reste à finir l’accord : le code qu’elle a donné partira à Enable Banking, qui ouvrira vos comptes à cette application.</p>
        <div class="actions" style="margin-bottom:0">
          <button class="btn primary" onclick={finir} disabled={!!enCours}>Finir l’accord</button>
          <button class="btn" onclick={() => void app.banque.ecarterLeRetour()} disabled={!!enCours}>Ne pas finir</button>
        </div>
      {:else}
        <p style="margin-top:0">{app.banque.retour.refus}</p>
        <div class="actions" style="margin-bottom:0"><button class="btn small" onclick={() => void app.banque.ecarterLeRetour()}>Fermer</button></div>
      {/if}
    </div>
  {/if}

  {#if enCours && enCours !== 'lecture'}
    <div class="card" role="status">
      <p style="margin-top:0">{enCours === 'liste' ? 'Demande de la liste des banques…' : enCours === 'demande' ? 'Demande d’accord en cours…' : enCours === 'accord' ? 'L’accord se finit…' : 'Retrait en cours…'}</p>
      {#if enCours !== 'accord'}<div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => app.banque.interrompre()}>{enCours === 'retrait' ? 'Effacer sans attendre' : 'Arrêter'}</button></div>{/if}
    </div>
  {/if}
  {#if msg}<p role="status" use:revealed>{msg}</p>{/if}
  {#if erreur}
    <p class="err" role="alert" use:revealed>{erreur}</p>
    <p class="small muted">En attendant, l’import d’un fichier de la banque reste possible.</p>
  {/if}

  {#if !reglage}
    <div class="card">
      <p style="margin-top:0">Tirelire peut demander vos nouvelles opérations à votre banque, au lieu de lire un fichier que vous téléchargez. Vous les voyez avant qu’elles s’importent.</p>
      <p style="margin-bottom:0">C’est une voie avancée et facultative : elle demande de créer un compte chez un service, Enable Banking. L’import d’un fichier fait la même chose sans rien mettre en place.</p>
    </div>
    {@render miseEnPlace()}
  {:else if modifier}
    {@render miseEnPlace()}
  {:else if !accepte}
    <h2>Avant toute demande</h2>
    <div class="card warn" data-avertissement>
      <ul>{#each bankWarning(reglage) as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
      <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={accepter}>J’accepte</button></div>
    </div>
  {:else}
    {#if depart}{@render avantDePartir(depart)}{/if}
    {#if reglage.request}
      {@const demande = reglage.request}
      <h2>Accord demandé à {demande.name}</h2>
      <div class="card" data-demande>
        <p style="margin-top:0">Une fois votre accord donné, touchez « Revenir dans Tirelire » dans le navigateur. Si ce bouton n’ouvre rien, copiez l’adresse de la page et collez-la ici.</p>
        <label class="f">Adresse de la page de retour <input bind:value={collee} inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" /></label>
        <div class="actions" style="margin-bottom:0">
          <button class="btn" class:primary={!!collee.trim()} onclick={finirParCollage} disabled={!!enCours || !collee.trim()}>Finir avec cette adresse</button>
          <button class="btn" onclick={() => choisir(demande)} disabled={!!enCours}>Refaire la demande</button>
          {#if !reglage.banks.some((b) => meme(b, demande))}<button class="btn" onclick={() => retirer(demande)} disabled={!!enCours}>Abandonner</button>{/if}
        </div>
      </div>
    {/if}

    {#if reglage.banks.length}
      <h2>Lire</h2>
      <LireLaBanque rattacher={montrer} renouveler={choisir} />
    {/if}
    {#if question}
      <h2>Vos comptes</h2>
      <form class="edit" data-question-comptes="" onsubmit={(e) => { e.preventDefault(); repondre(); }}>
        <p style="margin:0">{question.text}</p>
        {#each question.accounts as a (a.accountId)}
          <label class="f">{a.name}{a.main ? ' (compte principal)' : ''}
            <select bind:value={() => reponses[a.accountId] ?? (a.main ? '?' : ''), (v) => (reponses[a.accountId] = v)} disabled={!!enCours}>
              {#if a.main}<option value="?" disabled>— choisissez</option>{/if}
              <option value="">Aucun des comptes de la banque</option>
              {#each question.candidates as c (c.key)}<option value={c.key}>{c.name} · {c.number}</option>{/each}
            </select>
          </label>
        {/each}
        <div class="actions" style="margin:0"><button class="btn primary" type="submit" disabled={!!enCours}>Valider, et créer les autres</button></div>
      </form>
    {/if}

    {#each reglage.banks as b (b.name + b.country)}
      {@const fini = bankAccessEnded(b, Date.now())}
      {@const bientot = bankAccessEndsSoon(b, Date.now())}
      <h2>{b.name}</h2>
      <div class="card" class:warn={fini || bientot} data-banque={b.name}>
        <p style="margin-top:0">
          {#if fini}Votre accord est fini : cette banque ne se lit plus. Les comptes rattachés le restent.
          {:else if bientot}Votre accord finit bientôt, le {jour(b.validUntil)}. Le renouveler garde tout ce qui est en place.
          {:else}Votre accord vaut jusqu’au {jour(b.validUntil)}.{/if}
        </p>
        {#each b.accounts as c (c.key)}
          <div class="compte">
            {#if c.currency === 'EUR'}
              {@const lieA = comptes.find((a) => a.id === b.links[c.key])}
              {@const porteur = lieA ? undefined : bankAccountNamesake(app.ledger, c)}
              <!-- Un compte de Tirelire qui porte déjà ce numéro se propose, et aucun ne se crée. -->
              {#if c.card}<p class="small" style="margin:0 0 4px" data-carte>{BANK_CARD_WARNING}</p>{/if}
              <label class="f">{c.name}{c.number && c.number !== c.name ? ` · ${c.number}` : ''}{c.card ? ' · carte' : ''}
                <select value={lie(b, c.key)} onchange={(e) => rattacher(b, c.key, e)} disabled={!!enCours}>
                  <option value="">— ne pas lire</option>
                  {#if porteur}<option value={porteur.id}>{porteur.name} — porte déjà ce numéro</option>
                  {:else if !lieA}<option value={CREER}>Créer ce compte dans Tirelire</option>{/if}
                  {#each comptes.filter((a) => a !== porteur) as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
                </select>
              </label>
              {#if lieA && !hasKnownBalance(app.ledger, lieA)}
                <div class="actions" style="margin:4px 0 0"><span class="small muted">Solde inconnu.</span><button class="btn small" onclick={() => app.saisirSoldeDuCompte(lieA.id)}>Saisir le solde</button></div>
              {/if}
            {:else}
              <div>{c.name}<p class="small muted" style="margin:2px 0 0">{bankSkippedText('currency', c)}</p></div>
            {/if}
          </div>
        {/each}
        <div class="actions" style="margin-bottom:0">
          <button class="btn" class:primary={fini || bientot} onclick={() => choisir(b)} disabled={!!enCours}>Renouveler l’accord</button>
          <button class="btn danger" onclick={() => retirer(b)} disabled={!!enCours}>Retirer cette banque</button>
        </div>
      </div>
    {/each}

    {#if reglage.banks.length}
      {#if ouverture && (ouverture.on || ouverture.offered || ouverture.last.length)}
        <h2>Lire la banque à l’ouverture de Tirelire</h2>
        <div class="card" data-lecture-a-l-ouverture>
          {#each ouverture.last as ligne, i (i)}{#if !app.banque.litALOuverture || i < ouverture.last.length - 1}<p class="small" style="margin-top:0">{ligne}</p>{/if}{/each}
          {#if ouverture.on}
            {#if ouverture.next && !app.banque.litALOuverture}<p class="small">{ouverture.next}</p>{/if}
            {#if ouverture.waiting.length}<p class="small">À lire d’abord par « Lire la banque », ci-dessus, pour vérifier avant d’importer : {ouverture.waiting.join(', ')}. Tirelire les lira ensuite de lui-même.</p>{/if}
            <div class="actions" style="margin-bottom:0"><button class="btn" onclick={nePlusLire}>Ne plus lire à l’ouverture</button></div>
          {:else if ouverture.offered}
            <ul class="small">{#each BANK_OPENING_TERMS as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
            {#if ouverture.waiting.length}<p class="small">La première lecture d’un compte reste un geste, avec son aperçu. Elle reste à faire pour : {ouverture.waiting.join(', ')}.</p>{/if}
            <div class="actions" style="margin-bottom:0"><button class="btn" onclick={lireALOuverture}>Lire la banque à l’ouverture</button></div>
          {/if}
        </div>
      {/if}
    {/if}

    <h2>{reglage.banks.length ? 'Ajouter une banque' : 'Choisir votre banque'}</h2>
    <div class="card">
      <label class="f">Pays
        <select bind:value={pays} onchange={() => (liste = undefined)} disabled={!!enCours}>
          <option value="FR">France</option>
          {#each PAYS as p (p.code)}<option value={p.code}>{p.nom}</option>{/each}
        </select>
      </label>
      {#if liste}
        <label class="f" style="margin-top:10px">Nom de la banque <input bind:value={filtre} autocomplete="off" spellcheck="false" /></label>
        <div class="liste" data-banques>
          {#each trouvees as b (b.name)}<button class="btn" onclick={() => choisir(b)} disabled={!!enCours}>{b.name}</button>{:else}<p class="small muted">Aucune banque de ce nom dans ce pays.</p>{/each}
        </div>
      {:else}
        <div class="actions" style="margin-bottom:0"><button class="btn" class:primary={!reglage.banks.length && !reglage.request} onclick={voirLesBanques} disabled={!!enCours}>Voir les banques</button></div>
      {/if}
    </div>

    <details>
      <summary class="small">Ce qui part, et ce qui ne part jamais</summary>
      <ul class="small">{#each bankWarning(reglage) as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
    </details>
  {/if}

  {#if reglage && !modifier}
    <h2>Votre application chez Enable Banking</h2>
    <div class="card">
      <p class="small" style="margin-top:0;overflow-wrap:anywhere">Identifiant : {reglage.appId}<br />Adresse de retour : {reglage.redirectUrl}</p>
      <p class="small muted">La clé est gardée sur cet appareil ; elle ne se remontre pas.</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn" onclick={() => { adresse = reglage.redirectUrl; identifiant = reglage.appId; modifier = true; }} disabled={!!enCours}>Modifier</button>
        <button class="btn danger" onclick={() => retirer('all')} disabled={!!enCours}>Tout retirer</button>
      </div>
    </div>
    <JournalDeLaBanque />
  {/if}
{/if}

<style>
  ol, ul { margin: 0; padding-left: 20px; display: grid; gap: 8px; overflow-wrap: anywhere; }
  .compte { padding: 8px 0; border-top: 1px dashed var(--line); overflow-wrap: anywhere; }
  .liste { display: grid; gap: 6px; margin-top: 10px; max-height: 50vh; overflow-y: auto; }
  .btn { overflow-wrap: anywhere; }
  form p { margin: 4px 0 0; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
</style>
