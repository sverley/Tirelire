<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { app, type View } from './lib/state.svelte';
  import { shortDate } from './lib/format';
  import { isNative, saveFile } from './lib/platform';
  import { texteSauvegarde, texteSynchronisation } from './lib/sauvegarde';
  import { relierAuNavigateur, type Navigation } from './lib/retourNavigateur';
  import { direHorlogeEnAvance } from './lib/horlogesEnAvance';
  import { miseAJour } from './lib/miseAJour.svelte';
  import { installation } from './lib/installation.svelte';
  import { BETA, nomDeLaCopie, readAlerts, TEXTE_DU_RAPPEL } from '@tirelire/core';

  /**
   * L'historique en retard (#463, point 5) : le cœur dit quand la dernière opération connue est trop
   * loin derrière la date de lecture, sa date et le nombre de jours ; l'accueil l'affiche.
   */
  const enRetard = $derived(readAlerts(app.ledger, { today: app.asOf }, ['staleHistory'])[0]);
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
  import Review from './views/Review.svelte';
  import Rapport from './views/Rapport.svelte';
  import Automations from './views/Automations.svelte';
  import Wizard from './views/Wizard.svelte';
  import ChoixAssistant from './views/ChoixAssistant.svelte';
  import Sync from './views/Sync.svelte';
  import Jeux from './views/Jeux.svelte';
  import OuvertAilleurs from './lib/OuvertAilleurs.svelte';
  import RefusEnregistrement from './lib/RefusEnregistrement.svelte';
  import ImportBudget from './views/ImportBudget.svelte';
  import Copilote from './views/Copilote.svelte';

  const tabs: Array<{ id: View; label: string; ico: string; group: View[] }> = [
    { id: 'plan', label: 'Plan', ico: '▤', group: ['plan'] },
    { id: 'operations', label: 'Opérations', ico: '☰', group: ['operations', 'entries', 'automations'] },
    { id: 'import', label: 'Import', ico: '⇩', group: ['import'] },
    { id: 'review', label: 'Bilan', ico: '◔', group: ['review', 'report'] },
    { id: 'more', label: 'Plus', ico: '⋯', group: ['more', 'accounts', 'tirelires', 'categories', 'flows', 'settings', 'sync', 'jeux', 'wizard', 'importBudget', 'copilot'] },
  ];

  // Geste « retour » Android : revient à l'écran précédent au lieu de quitter l'appli
  // tant qu'il reste quelque chose dans la pile de navigation (voir `app.go`/`app.back`).
  onMount(() => {
    if (!isNative) return;
    let handle: { remove(): void } | undefined;
    import('@capacitor/app').then(({ App: CapacitorApp }) => {
      CapacitorApp.addListener('backButton', () => {
        if (!app.back()) CapacitorApp.exitApp();
      }).then((h) => (handle = h));
    });
    return () => handle?.remove();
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
    untrack(() => navigation?.suivre());
  });
</script>

<header class="topbar">
  {#if app.page === 'active' && app.history.length > 0}
    <button class="back" aria-label="Retour" onclick={() => app.back()}>‹</button>
  {/if}
  <div class="brand"><img src="{import.meta.env.BASE_URL}icon.svg" alt="" /> Tirelire</div>
  {#if app.nomDuJeu}<div class="jeu" title={app.nomDuJeu}>{app.nomDuJeu}</div>{/if}
  <div class="spacer"></div>
  {#if app.page === 'active'}
    <label class="small muted">
      au
      <input type="date" bind:value={app.asOf} />
    </label>
  {/if}
</header>

{#if app.page === 'attente'}
  <main><OuvertAilleurs /></main>
{:else if app.page === 'ouverture'}
  <main><p class="muted">Ouverture de la base…</p></main>
{:else}
<main>
{#key app.ouverture}
  {#if miseAJour.prete && !miseAJour.masquee}
    <!-- Une version plus récente attend (#142) : l'utilisateur choisit quand recharger ; rien ne
         se recharge de soi-même. Le signal ne bloque aucun écran. -->
    <div class="card accent" role="status" aria-live="polite">
      <div class="row">
        <div class="label">
          <strong>Une nouvelle version de Tirelire est prête</strong>
          <span class="sub">
            Rechargez pour l'utiliser : vos données restent sur cet appareil. Sinon, elle s'ouvrira la
            prochaine fois que vous ouvrirez Tirelire.
          </span>
        </div>
      </div>
      <div class="actions" style="margin:6px 0 0">
        <button class="btn small primary" onclick={() => miseAJour.recharger(() => app.ecrireMaintenant())}>Recharger</button>
        <button class="btn small" onclick={() => (miseAJour.masquee = true)}>Plus tard</button>
      </div>
    </div>
  {/if}
  {#if app.view === 'jeux'}
    <Jeux />
  {:else if app.refused}
    <div class="card warn" role="alert">
      <h2 style="margin-top:0">Ces données ne s'ouvrent pas ici</h2>
      <p>{app.refused.message}</p>
      <p class="small">Rien n'a été effacé. Enregistrez-les d'abord si vous voulez les garder, telles quelles, puis repartez d'un fichier neuf ou de l'exemple : c'est seulement à ce moment qu'elles seront remplacées.</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn" onclick={() => saveFile(nomDeLaCopie('ancien-format', app.nomDuJeu), app.refused!.bytes, 'application/x-sqlite3')}>Enregistrer ces données telles quelles</button>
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
    {#if enRetard}
      <div class="card warn">
        <div class="row">
          <div class="label">
            <strong>Dernière opération connue le {shortDate(enRetard.lastOperationDate)}</strong>
            <span class="sub">
              Il y a {enRetard.days} jours. Les soldes s'arrêtent à cette opération, et les opérations
              prévues depuis restent attendues : mettez vos opérations à jour, en important un relevé
              ou en les saisissant, ou lisez à cette date.
            </span>
          </div>
        </div>
        <!-- Importer et saisir au même rang (#321) : l'import n'est qu'un des deux moyens (D57). -->
        <div class="actions" style="margin:6px 0 0">
          <button class="btn small primary" onclick={() => app.switchTab('import')}>Importer un relevé</button>
          <button class="btn small primary" onclick={() => app.go('entries')}>Saisir une opération</button>
          <button class="btn small" onclick={() => (app.asOf = enRetard.lastOperationDate)}>Lire au {shortDate(enRetard.lastOperationDate)}</button>
        </div>
      </div>
    {/if}
    {#if (app.effacable || app.rappelSauvegarde) && app.view === 'plan' && !app.signalDonneesMasque && !app.enregistrementRefuse}
      <!-- Un seul signal sur la sûreté des données (#41) : ce que le navigateur peut effacer (C4,
           #42), la sauvegarde à faire et les deux dates (C5). Il ne bloque rien, et se masque
           pour cette ouverture. Il laisse la place au message d'un enregistrement refusé (#594). -->
      <div class="card warn" aria-live="polite">
        <div class="row">
          <div class="label">
            {#if app.effacable}
              <strong>Vos données peuvent être effacées par le navigateur</strong>
              <span class="sub">
                {app.persistance === 'impossible'
                  ? 'Ce navigateur ne permet pas de les mettre à l’abri'
                  : 'Votre navigateur n’a pas accepté de les mettre à l’abri'} : s'il manque de place, il
                peut les effacer sans prévenir. Une copie du fichier, enregistrée sur votre appareil, vous
                permet de tout retrouver.
              </span>
            {:else}
              <strong>Pensez à enregistrer une copie de vos données</strong>
              <span class="sub">
                {app.rappelSauvegarde && TEXTE_DU_RAPPEL[app.rappelSauvegarde]} Elles ne vivent que sur vos
                appareils : si vous perdez celui-ci, une copie du fichier vous permet de tout retrouver.
              </span>
            {/if}
          </div>
        </div>
        <div class="small">Dernière sauvegarde : {texteSauvegarde(app.sauvegarde)}</div>
        <div class="small">Dernière synchronisation : {texteSynchronisation(app.synchronisation)}</div>
        {#if BETA}
          <p class="small" style="margin:6px 0 0">
            Version bêta : à la version suivante de Tirelire, un fichier d'aujourd'hui peut ne plus
            s'ouvrir. La copie que vous enregistrez garde vos données telles quelles.
          </p>
        {/if}
        <div class="actions" style="margin:6px 0 0">
          <button class="btn small primary" onclick={() => app.saveBackup()}>Enregistrer une copie</button>
          <button class="btn small" onclick={() => (app.signalDonneesMasque = true)}>Masquer</button>
        </div>
      </div>
    {/if}
    {#if app.conflicts.length && app.view !== 'sync'}
      <div class="card warn">
        <div class="row">
          <div class="label"><strong>{app.conflicts.length === 1 ? 'Une ligne modifiée' : `${app.conflicts.length} lignes modifiées`} des deux côtés à la synchronisation</strong><span class="sub">Une version a été retenue, l'autre écartée : voyez lesquelles.</span></div>
          <button class="btn small primary" onclick={() => app.go('sync')}>Voir</button>
        </div>
      </div>
    {/if}
    {#if app.view !== 'sync'}
      {#each app.clocksAhead as s (s.site)}
        <div class="card warn">
          <div class="row">
            <div class="label small">{direHorlogeEnAvance(s)}</div>
            <button class="btn small primary" onclick={() => app.go('sync')}>Voir</button>
          </div>
        </div>
      {/each}
    {/if}
    {#if !app.readingToday}
      <div class="card">
        <div class="row">
          <div class="label sub">Lecture au {shortDate(app.asOf)}, pas aujourd'hui : tous les écrans suivent cette date.</div>
          <button class="btn small" onclick={() => app.backToToday()}>Revenir à aujourd'hui</button>
        </div>
      </div>
    {/if}
    {#if app.view === 'plan'}
      <Plan />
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
    {:else if app.view === 'operations'}
      <Operations />
    {:else if app.view === 'import'}
      <Import />
    {:else if app.view === 'review'}
      <Review />
    {:else if app.view === 'report'}
      <Rapport />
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
    {:else if app.view === 'copilot'}
      <Copilote />
    {:else}
      <Settings />
    {/if}
  {/if}
{/key}
</main>

<div class="bas">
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
