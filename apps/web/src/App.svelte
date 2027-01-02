<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { app, type View } from './lib/state.svelte';
  import { mesurerEntete, montrerLaCible, revealed } from './lib/actions';
  import { shortDate } from './lib/format';
  import { isNative } from './lib/platform';
  import { adresseDuLien } from './lib/pageDeRetour';
  import { texteSauvegarde, texteSynchronisation } from './lib/sauvegarde';
  import { relierAuNavigateur, type Navigation } from './lib/retourNavigateur';
  import { direHorlogeEnAvance } from './lib/horlogesEnAvance';
  import { installation } from './lib/installation.svelte';
  import { alive, BETA, formerOrigin, FORMAT_VERSION, llmReceiptText, llmSetAsideText, readAlerts, takeoverTexts, TEXTE_DU_RAPPEL } from '@tirelire/core';

  /**
   * L'historique en retard (#463, point 5) : le cœur dit quand la dernière opération connue est trop
   * loin derrière la date de lecture, sa date et le nombre de jours ; l'accueil l'affiche.
   */
  const enRetard = $derived(readAlerts(app.ledger, { today: app.asOf }, ['staleHistory'])[0]);
  import Accueil from './views/Accueil.svelte';
  import Plan from './views/Plan.svelte';
  import Accounts from './views/Accounts.svelte';
  import Tirelires from './views/Tirelires.svelte';
  import Categories from './views/Categories.svelte';
  import Flows from './views/Flows.svelte';
  import Entries from './views/Entries.svelte';
  import Settings from './views/Settings.svelte';
  import Operations from './views/Operations.svelte';
  import Import from './views/Import.svelte';
  import More from './views/More.svelte';
  import Bilan from './views/Bilan.svelte';
  import Automations from './views/Automations.svelte';
  import Wizard from './views/Wizard.svelte';
  import ChoixAssistant from './views/ChoixAssistant.svelte';
  import Sync from './views/Sync.svelte';
  import Jeux from './views/Jeux.svelte';
  import OuvertAilleurs from './lib/OuvertAilleurs.svelte';
  import NouvelleVersion from './lib/NouvelleVersion.svelte';
  import Protection from './views/Protection.svelte';
  import Arrivee from './lib/Arrivee.svelte';
  import RefusEnregistrement from './lib/RefusEnregistrement.svelte';
  import Signal from './lib/Signal.svelte';
  import LigneDesSignaux from './lib/LigneDesSignaux.svelte';
  import FichierLisible from './lib/FichierLisible.svelte';
  import ImportBudget from './views/ImportBudget.svelte';
  import Copilote from './views/Copilote.svelte';
  import Banque from './views/Banque.svelte';
  import Conversation from './views/Conversation.svelte';

  /*
   * Les signaux présents sur l'écran affiché (#279, #994) : leurs conditions, dites une fois, pour les montrer et les
   * compter.
   */
  const surete = $derived((app.effacable || app.rappelSauvegarde) && app.view === app.racine && !app.signalDonneesMasque && !app.enregistrementRefuse);
  const titreSurete = $derived(app.effacable ? 'Le navigateur peut effacer vos données' : 'Sauvegarde à faire');
  const horsSynchronisation = $derived(app.view !== 'sync');
  const synchro = $derived(horsSynchronisation && !!(app.aLire || app.conflicts.length));
  const llm = $derived(horsSynchronisation && !!(app.llmRecu.receipts.length || app.llmRecu.setAside));
  const horloges = $derived(horsSynchronisation ? app.clocksAhead : []);
  const nombreDeSignaux = $derived([app.reprise, enRetard, surete, synchro, llm, !app.readingToday].filter(Boolean).length + horloges.length);
  /** La ligne des signaux avertit dès qu'un des signaux comptés avertit : la reprise et la date de lecture, non. */
  const avertit = $derived(!!(enRetard || surete || synchro || llm || horloges.length));

  const tabs: Array<{ id: View; label: string; ico: string; group: View[] }> = [
    { id: 'plan', label: 'Plan', ico: '▤', group: ['plan'] },
    { id: 'operations', label: 'Opérations', ico: '☰', group: ['operations', 'entries', 'automations'] },
    { id: 'import', label: 'Import', ico: '⇩', group: ['import', 'bank'] },
    { id: 'review', label: 'Bilan', ico: '◔', group: ['review', 'report'] },
    { id: 'more', label: 'Plus', ico: '⋯', group: ['more', 'accounts', 'tirelires', 'categories', 'flows', 'settings', 'sync', 'jeux', 'wizard', 'importBudget', 'copilot', 'conversation'] },
  ];

  /** « Protection », dans Réglages. */
  function voirLaProtection() {
    if (app.view === 'settings') montrerLaCible('data-reglage', 'protection');
    else app.corriger('settings', undefined, { quoi: 'protection' });
  }

  // Geste « retour » Android : revient à l'écran précédent au lieu de quitter l'appli
  // tant qu'il reste quelque chose dans la pile de navigation (voir `app.go`/`app.back`).
  onMount(() => {
    if (!isNative) return;
    const handles: Array<{ remove(): void }> = [];
    const revenir = () => app.revenirAuPremierPlan();
    document.addEventListener('visibilitychange', revenir);
    import('@capacitor/app').then(({ App: CapacitorApp }) => {
      // Le bouton de la page de retour (#1004), application fermée ou non : Android garde le lien jusqu'à cette écoute.
      CapacitorApp.addListener('appUrlOpen', ({ url }) => {
        const adresse = adresseDuLien(url);
        if (adresse !== undefined) app.banque.recevoir(adresse);
      }).then((h) => handles.push(h));
      // Le premier et l'arrière-plan (#1011) : Android les dit ici, la page pouvant se croire encore visible quand elle quitte l'écran.
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        app.banque.suivreAndroid(isActive);
        if (isActive) revenir();
      }).then((h) => handles.push(h));
      CapacitorApp.addListener('backButton', () => {
        // Verrouillée, l'application quitte l'écran sans rien perdre de ce qui était en cours (#906).
        if (app.verrouillee) void CapacitorApp.minimizeApp();
        // Sans donnée, pas d'accueil où remonter : la pile vide, le retour quitte (#987, point 2).
        else if (!(app.porteDesDonnees ? app.retourner() : app.back())) CapacitorApp.exitApp();
      }).then((h) => handles.push(h));
    });
    return () => {
      document.removeEventListener('visibilitychange', revenir);
      handles.forEach((h) => h.remove());
    };
  });

  // Une adresse de retour reçue avant que les données soient montrées, ou verrouillées, attend jusque-là.
  $effect(() => {
    if (app.montree) untrack(() => void app.banque.suivreLeRetour());
  });
  // Les données viennent de se montrer : au lancement, au déverrouillage, ou d'un autre jeu (#1011).
  $effect(() => {
    void app.ouverture;
    if (app.montree) untrack(() => void app.banque.lireALOuverture());
  });

  // Le même geste dans l'application web (#658) : l'historique du navigateur suit l'écran affiché.
  let navigation = $state.raw<Navigation | undefined>(undefined);
  onMount(() => {
    if (isNative) return;
    navigation = relierAuNavigateur(() => app.profondeur, () => app.retourner());
    return () => navigation?.arreter();
  });
  $effect(() => {
    void app.profondeur;
    void app.verrouillee;
    untrack(() => navigation?.suivre());
  });
</script>

{#snippet copieImpossible()}
  {#if app.copieImpossible}
    <!-- Rien n'a pu fermer le fichier demandé (#905) : il n'est pas sorti ; un appareil protégé n'en remet jamais en clair. -->
    <div class="card warn" role="alert" use:revealed>
      <p style="margin-top:0">{app.copieImpossible}</p>
      <div class="actions" style="margin-bottom:0"><button class="btn small" onclick={() => (app.copieImpossible = '')}>Fermer</button></div>
    </div>
  {/if}
{/snippet}

{#snippet signaux()}
    {#if app.reprise}
      <!-- Les données viennent d'être reprises du format 11 (#818) : dit une fois, jusqu'à « J’ai vu ». -->
      <Signal avertit={false}>
        {#snippet titre()}Vos données sont reprises{/snippet}
        {#snippet geste()}
          <button class="btn small" onclick={() => app.dismissReprise()}>J’ai vu</button>
        {/snippet}
        {#snippet detail()}
          {#each takeoverTexts(app.reprise!) as texte}<p>{texte}</p>{/each}
        {/snippet}
      </Signal>
    {/if}
    {#if enRetard}
      <Signal>
        {#snippet titre()}Dernière opération le {shortDate(enRetard.lastOperationDate)}{/snippet}
        {#snippet geste()}
          <!-- Importer et saisir au même rang (#321) : l'import n'est qu'un des deux moyens (D57). -->
          <button class="btn small primary" aria-label="Importer un relevé" onclick={() => app.switchTab('import')}>Importer</button>
          <button class="btn small primary" onclick={() => app.go('entries')}>Saisie manuelle</button>
        {/snippet}
        {#snippet detail()}
          <p>
            Il y a {enRetard.days} jours. Les soldes s'arrêtent à cette opération{alive(app.ledger.plannedFlows).length ? ', et les opérations prévues depuis restent attendues' : ''} : mettez vos opérations à jour, en important un relevé
            ou en les saisissant, ou lisez à cette date.
          </p>
          <div class="actions">
            <button class="btn small" onclick={() => (app.asOf = enRetard.lastOperationDate)}>Lire au {shortDate(enRetard.lastOperationDate)}</button>
          </div>
        {/snippet}
      </Signal>
    {/if}
    {#if surete}
      <!-- Un seul signal sur la sûreté des données (#41) : ce que le navigateur peut effacer (C4,
           #42), la sauvegarde à faire et les deux dates (C5). Il ne bloque rien, et se masque
           pour cette ouverture. Il laisse la place au message d'un enregistrement refusé (#594). -->
      <Signal annonce="polite">
        {#snippet titre()}{titreSurete}{/snippet}
        {#snippet geste()}
          <button class="btn small primary" onclick={() => app.saveBackup()}>Enregistrer une copie</button>
        {/snippet}
        {#snippet detail()}
          {#if app.effacable}
            <p>
              {app.persistance === 'impossible'
                ? 'Ce navigateur ne permet pas de les mettre à l’abri'
                : 'Votre navigateur n’a pas accepté de les mettre à l’abri'} : s'il manque de place, il
              peut les effacer sans prévenir. Une copie{app.sansChiffrement ? '' : ' chiffrée'}, enregistrée sur votre appareil, vous
              permet de tout retrouver{app.sansChiffrement ? '' : ', avec votre passkey ou votre code de secours'}.
            </p>
          {:else}
            <p>
              {app.rappelSauvegarde && TEXTE_DU_RAPPEL[app.rappelSauvegarde]} Elles ne vivent que sur vos
              appareils : si vous perdez celui-ci, une copie rangée ailleurs vous permet de tout retrouver{app.sansChiffrement
                ? ' ; elle n’est pas chiffrée'
                : ', avec votre passkey ou votre code de secours'}.
            </p>
          {/if}
          <div>Dernière sauvegarde : {texteSauvegarde(app.sauvegarde)}</div>
          <div>Dernière synchronisation : {texteSynchronisation(app.synchronisation)}</div>
          {#if BETA}
            <p>
              Version bêta : la version suivante de Tirelire ouvrira un fichier d'aujourd'hui ; une version
              plus lointaine peut le refuser. La copie que vous enregistrez garde vos données telles quelles.
            </p>
          {/if}
          <div class="actions">
            <button class="btn small" onclick={() => (app.signalDonneesMasque = true)}>Masquer</button>
          </div>
        {/snippet}
      </Signal>
    {/if}
    {#if synchro && app.aLire}
      {@const n = app.aLire.conflicts.length}
      <Signal>
        {#snippet titre()}La synchronisation attend&nbsp;: {n === 1 ? 'une ligne modifiée' : `${n} lignes modifiées`} des deux côtés{/snippet}
        {#snippet geste()}
          <button class="btn small primary" onclick={() => app.go('sync')}>Voir</button>
        {/snippet}
        {#snippet detail()}
          <p>Rien de ce qui a été reçu n'est encore écrit : voyez la version qui sera retenue et celle qui sera écartée, puis continuez.</p>
        {/snippet}
      </Signal>
    {:else if synchro}
      <Signal>
        {#snippet titre()}{app.conflicts.length === 1 ? 'Une ligne modifiée' : `${app.conflicts.length} lignes modifiées`} des deux côtés{/snippet}
        {#snippet geste()}
          <button class="btn small primary" onclick={() => app.go('sync')}>Voir</button>
        {/snippet}
        {#snippet detail()}
          <p>Cela vient de la synchronisation. Une version a été retenue, l'autre écartée : voyez lesquelles.</p>
        {/snippet}
      </Signal>
    {/if}
    {#if llm}
      {@const { receipts, setAside } = app.llmRecu}
      <Signal>
        {#snippet titre()}{receipts.length === 1 ? 'Un LLM a changé vos données' : receipts.length ? `${receipts.length} LLM ont changé vos données` : 'Des lignes d’un LLM sont écartées'}{/snippet}
        {#snippet geste()}
          <button class="btn small primary" onclick={() => app.go('sync')}>Voir</button>
        {/snippet}
        {#snippet detail()}
          {#each receipts as r (r.id)}<p>{llmReceiptText(r)}</p>{/each}
          {#if setAside}<p>{llmSetAsideText(setAside)}</p>{/if}
        {/snippet}
      </Signal>
    {/if}
    {#each horloges as s (s.site)}
        <Signal>
          <!-- Seul le nom de l'appareil peut être abrégé ; le détail le donne en entier. -->
          {#snippet titre()}« <span class="signal-nom">{s.name ?? s.site}</span> »&nbsp;: {s.days} jour{s.days > 1 ? 's' : ''} d'avance{/snippet}
          {#snippet geste()}
            <button class="btn small primary" onclick={() => app.go('sync')}>Voir</button>
          {/snippet}
          {#snippet detail()}
            <p>{direHorlogeEnAvance(s)}</p>
          {/snippet}
        </Signal>
    {/each}
    {#if !app.readingToday}
      <Signal avertit={false}>
        {#snippet titre()}Lecture au {shortDate(app.asOf)}{/snippet}
        {#snippet geste()}
          <button class="btn small" onclick={() => app.backToToday()}>Revenir à aujourd'hui</button>
        {/snippet}
        {#snippet detail()}
          <p>Tous les écrans suivent cette date, pas celle d'aujourd'hui.</p>
        {/snippet}
      </Signal>
    {/if}
{/snippet}

{#snippet proposerDInstaller()}
  {#if installation.proposee}
    <!-- La proposition d'installer (#194) : sous l'accueil, pas parmi les signaux du haut de
         l'écran (#279). Elle ne bloque rien ; écartée, elle ne revient plus d'elle-même et
         reste dans Plus. -->
    <div class="card accent" role="status">
      <div class="row">
        <div class="label">
          <strong>Installer Tirelire sur cet appareil</strong>
          <span class="sub">
            Elle s'ouvrira comme une application, depuis votre écran d'accueil ou votre bureau.
            Vous pourrez aussi l'installer plus tard, depuis Plus.
          </span>
        </div>
      </div>
      <div class="actions" style="margin:6px 0 0">
        <button class="btn small primary" onclick={() => installation.installer()}>Installer</button>
        <button class="btn small" onclick={() => installation.ecarter()}>Plus tard</button>
      </div>
    </div>
  {/if}
{/snippet}

<!-- Verrouillée (#906), la page n'a que l'en-tête et l'écran du verrou pour qui regarde, écoute, cherche ou imprime. Ce qui était
     en cours reste monté dans les « ouvert », caché en entier, et revient tel quel. -->
<header class="topbar" use:mesurerEntete>
  <div class="ouvert" hidden={app.verrouillee} inert={app.verrouillee}>
    {#if app.page === 'active' && app.history.length > 0}
      <button class="back" aria-label="Retour" onclick={() => app.back()}>‹</button>
    {/if}
  </div>
  <!-- Dès que la base porte des données, la marque mène à l'accueil et le dit (#987, point 2). L'icône reste le même
       élément : elle ne se redemande pas (#905). -->
  <div class="brand">
    <img src="{import.meta.env.BASE_URL}icon.svg" alt="" />
    {#if app.page === 'active' && app.porteDesDonnees && !app.verrouillee}
      <button type="button" class="accueil-entree" title="L’état de vos tirelires et de vos comptes, et ce qui attend" aria-current={app.view === 'accueil' ? 'page' : undefined} onclick={() => app.switchTab('accueil')}>Accueil</button>
    {:else}
      Tirelire
    {/if}
  </div>
  <div class="ouvert" hidden={app.verrouillee} inert={app.verrouillee}>
    {#if app.nomDuJeu}<div class="jeu" title={app.nomDuJeu}>{app.nomDuJeu}</div>{/if}
    <div class="spacer"></div>
    {#if app.page === 'active'}
      <label class="small muted">
        au
        <input type="date" bind:value={app.asOf} />
      </label>
    {/if}
  </div>
</header>

{#if app.verrouillee}<main><Protection /></main>{/if}

<div class="ouvert" hidden={app.verrouillee} inert={app.verrouillee}>
{#if app.page === 'attente'}
  <main>{@render copieImpossible()}<OuvertAilleurs /></main>
{:else if app.page === 'protection'}
  <main><Protection /></main>
{:else if app.page === 'ouverture'}
  <main>
    <p class="muted">Ouverture de la base…</p>
    {#if app.verrou.baseAttendue}
      <div class="card warn" role="alert">
        <p style="margin:0"><strong>Fermez les autres pages de Tirelire</strong> : onglets, fenêtres, application installée. L’une d’elles empêche celle-ci de s’ouvrir. Dès qu’elle sera fermée, Tirelire s’ouvrira ici de lui-même.</p>
      </div>
    {/if}
  </main>
{:else}
<main>
{#key app.ouverture}
  <NouvelleVersion />
  {@render copieImpossible()}
  <Arrivee />
  {#if app.view === 'jeux'}
    <Jeux />
  {:else if app.aReprendre && app.formatDAvant}
    <!-- Ce que ce navigateur garde dans un format d'avant (#818, #1026) : rien n'en change avant « Ouvrir mes données ». -->
    <div class="card accent" role="status">
      <h2 style="margin-top:0">Vos données sont {formerOrigin(app.formatDAvant)}</h2>
      <p>Elles vont être reprises au format {FORMAT_VERSION}, celui de cette version, sans rien perdre. Rien ne change dans ce navigateur avant que vous les ouvriez.</p>
      <p class="small">Vous pouvez d'abord en enregistrer une copie. {app.sansChiffrement ? 'Elle n’est pas chiffrée, comme ces données ici.' : `Elle est chiffrée, et s’ouvre avec cette version de Tirelire${app.formatDAvant.format === 11 ? ', pas avec l\'ancienne' : ''} : il y faut la passkey ou le code de secours de cet appareil.`}</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn" onclick={() => app.copierSansReprendre()}>Enregistrer une copie</button>
        <button class="btn primary" onclick={() => app.ouvrirMesDonnees()} disabled={app.repriseEnCours}>Ouvrir mes données</button>
        {#if app.nomDuJeu}<button class="btn" onclick={() => app.go('jeux')} disabled={app.repriseEnCours}>Jeux de données</button>{/if}
      </div>
    </div>
  {:else if app.refused}
    <div class="card warn" role="alert">
      <h2 style="margin-top:0">Ces données ne s'ouvrent pas ici</h2>
      <p>{app.refused.message}</p>
      <p class="small">Rien n'a été effacé. Enregistrez-les d'abord si vous voulez les garder, telles quelles, puis repartez d'un fichier neuf ou de l'exemple : c'est seulement à ce moment qu'elles seront remplacées.</p>
      <p class="small">{app.sansChiffrement ? 'Cette copie n’est pas chiffrée : seule une version de Tirelire qui lit leur format la rouvrira.' : 'Cette copie est chiffrée : seule une version de Tirelire qui lit leur format, et les fichiers chiffrés, la rouvrira.'}</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn" onclick={() => app.copierLeRefus()}>Enregistrer ces données telles quelles</button>
        <button class="btn primary" onclick={() => app.startOver(false)}>Repartir d'un fichier neuf</button>
        <button class="btn" onclick={() => app.startOver(true)}>Repartir de l'exemple</button>
      </div>
      <p class="small">Ce choix ne touche que ce jeu de données. Vous pouvez aussi laisser celui-ci tel quel et en ouvrir un autre.</p>
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => app.go('jeux')}>Jeux de données</button></div>
    </div>
  {:else if app.error}
    <div class="card warn">Impossible d'ouvrir la base : {app.error}
      <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => app.go('jeux')}>Jeux de données</button></div>
    </div>
  {:else if !app.ready}
    <p class="muted">Ouverture de la base…</p>
  {:else}
    {#if app.importEnAttente !== undefined}
      <!-- Une adresse porte un budget alors que l'assistant a des changements non validés (#367) : rien ne les remplace sans accord. -->
      <div class="card warn" role="alert">
        <h2 style="margin-top:0">Importer le budget de l'adresse ?</h2>
        <p>L'assistant a déjà préparé des changements que vous n'avez pas validés. Importer ce budget les remplace : ils seront perdus. Rien d'enregistré dans votre budget n'est effacé.</p>
        <div class="actions" style="margin-bottom:0">
          <button class="btn primary" onclick={() => app.repondreImportEnAttente(true)}>Remplacer par ce budget</button>
          <button class="btn" onclick={() => app.repondreImportEnAttente(false)}>Garder mes changements</button>
        </div>
      </div>
    {/if}
    {#if app.fichierEnClair && app.view !== 'settings'}<FichierLisible />{/if}
    {#if app.abriIllisible}
      <!-- Une saisie mise à l'abri à la fermeture n'a pas pu être relue (#908) : dit une fois, sans rien bloquer. -->
      <div class="card warn" role="alert">
        <p style="margin-top:0">Votre dernière saisie, faite juste avant de fermer Tirelire, n’a pas pu être relue : vérifiez qu’elle est là, et refaites-la s’il le faut. Le reste de vos données est intact.</p>
        <div class="actions" style="margin-bottom:0">
          <button class="btn small" onclick={() => (app.abriIllisible = false)}>J’ai vu</button>
        </div>
      </div>
    {/if}
    {#if app.refaireProposee}
      <!-- Ouvert par le code alors qu'une passkey ouvre aussi (#906) : dit une fois, sans rien bloquer. -->
      <div class="card accent" role="status">
        <p style="margin-top:0"><strong>Vous avez ouvert Tirelire avec le code de secours.</strong> Si votre passkey est perdue, refaites la protection de cet appareil : vous aurez une nouvelle passkey et un nouveau code.</p>
        <div class="actions" style="margin-bottom:0">
          <button class="btn small primary" onclick={voirLaProtection}>Voir la protection</button>
          <button class="btn small" onclick={() => app.ecarterLaProposition()}>Fermer</button>
        </div>
      </div>
    {/if}
    {#if app.avisVentilation}
      <!-- Une ventilation venue d'une version plus récente (D100, #43) : un geste l'a laissée telle quelle, ou a été refusé. -->
      <div class="card warn" role="alert">
        <p style="margin-top:0">{app.avisVentilation}</p>
        <div class="actions" style="margin-bottom:0">
          <button class="btn small" onclick={() => (app.avisVentilation = undefined)}>Fermer</button>
        </div>
      </div>
    {/if}
    {#if app.refusAdresse}
      <!-- Un budget JSON porté par l'adresse d'ouverture, refusé (#367) : l'assistant ne s'est pas ouvert et rien n'a changé. -->
      <div class="card warn" role="alert">
        <h2 style="margin-top:0">Le budget de l'adresse n'a pas été importé</h2>
        <p>{app.refusAdresse}</p>
        <p class="small">Rien n'a changé dans vos données.</p>
        <div class="actions" style="margin-bottom:0">
          <button class="btn small" onclick={() => (app.refusAdresse = undefined)}>Fermer</button>
        </div>
      </div>
    {/if}
    <!-- Les signaux (#279, #994) : un seul paraît sur sa ligne ; à plusieurs, une seule ligne dit leur nombre et ouvre le
         panneau qui les montre tous. Rien n'est retiré ni caché (I10). -->
    {#if nombreDeSignaux > 1}
      <LigneDesSignaux nombre={nombreDeSignaux} titreNomme={surete ? titreSurete : undefined} {avertit} annonce={surete ? 'polite' : undefined}>
        <!-- Le refus d'une copie demandée depuis le panneau s'y lit aussi. -->
        {@render copieImpossible()}
        {@render signaux()}
      </LigneDesSignaux>
    {:else}
      {@render signaux()}
    {/if}
    {#if app.view === 'accueil'}
      <Accueil />
      {@render proposerDInstaller()}
    {:else if app.view === 'plan'}
      <Plan />
      {#if !app.porteDesDonnees}{@render proposerDInstaller()}{/if}
    {:else if app.view === 'operations'}
      <Operations />
    {:else if app.view === 'import'}
      <Import />
    {:else if app.view === 'review' || app.view === 'report'}
      <Bilan />
    {:else if app.view === 'more'}
      <More />
    {:else if app.view === 'wizard'}
      {#if app.choixAssistant}
        <!-- Un autre assistant a des changements non validés : rien ne les remplace sans accord (#363, point 7). -->
        <ChoixAssistant />
      {:else}
        {#key app.versionAssistant}<Wizard />{/key}
      {/if}
    {:else if app.view === 'accounts'}
      <Accounts />
    {:else if app.view === 'tirelires'}
      <Tirelires />
    {:else if app.view === 'categories'}
      <Categories />
    {:else if app.view === 'flows'}
      <Flows />
    {:else if app.view === 'entries'}
      <Entries />
    {:else if app.view === 'automations'}
      <Automations />
    {:else if app.view === 'sync'}
      <Sync />
    {:else if app.view === 'importBudget'}
      <ImportBudget />
    {:else if app.view === 'bank'}
      <Banque />
    {:else if app.view === 'copilot'}
      <Copilote />
    {:else if app.view === 'conversation'}
      <Conversation />
    {:else}
      <Settings />
    {/if}
  {/if}
{/key}
</main>

<div class="bas">
  {#if app.ready && app.copilotePret && app.view !== 'conversation'}
    <!-- Le copilote (#616), un geste d'où qu'on soit : au-dessus des onglets, où il ne prend la place de rien
         de ce que portent l'en-tête et la barre du bas. Sans copilote prêt, il n'existe pas. -->
    <button class="btn primary ouvrir-copilote" title="Lui parler de vos comptes et de votre budget" onclick={() => app.go('conversation')}><span aria-hidden="true">✦</span> Copilote</button>
  {/if}
  {#if app.enregistrementRefuse}<RefusEnregistrement />{/if}
  <nav class="tabbar">
    {#each tabs as t (t.id)}
      <button class:active={t.group.includes(app.view)} onclick={() => app.switchTab(t.id)} aria-label={t.label}>
        <span class="ico" aria-hidden="true">{t.ico}</span>{t.label}
      </button>
    {/each}
  </nav>
</div>
{/if}
</div>

<style>
  /* Un simple repère : il ne change rien à la mise en page. Verrouillée, il ôte tout de l'écran, du clavier et de l'impression. */
  .ouvert { display: contents; }
  .ouvert[hidden] { display: none; }
</style>
