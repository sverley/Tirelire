<script lang="ts">
  /** Où en est la recherche des jeux que la passkey fait retrouver (#927), puis ce qui est arrivé, jeu par jeu, et quoi faire de ce qui manque. */
  import { relayAddressProblem } from '@tirelire/core';
  import { revealed } from './actions';
  import type { LigneDArrivee } from './arrivee.svelte';
  import ChoixRelais from './ChoixRelais.svelte';
  import Conflits from './Conflits.svelte';
  import { app } from './state.svelte';

  const a = app.arrivee;
  let adresse = $state('');
  let autreRelais = $state(false);
  const bonne = $derived(!!adresse.trim() && !relayAddressProblem(adresse));
  const jour = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const nomDe = (l: LigneDArrivee) => app.jeux.find((j) => j.id === l.jeu)?.nom ?? '';
  const arrives = $derived(a.lignes.filter((l) => l.issue === 'arrive').length);
  const aReprendre = $derived(a.lignes.some((l) => l.issue === 'incomplet' || l.issue === 'echec'));
  const aApprouver = $derived(a.lignes.some((l) => l.issue === 'refuse'));
  const DITS: Record<LigneDArrivee['issue'], string> = {
    arrive: 'Toutes les données sont là.',
    incomplet: 'Tout n’est pas encore là.',
    deja: 'Cet appareil y est déjà : rien ne change.',
    refuse: 'Cet appareil n’y entre pas.',
    echec: 'Ces données ne sont pas arrivées.',
  };

  async function meFaireApprouver() {
    await a.fermer();
    app.switchTab('more');
    app.go('sync');
  }
  function changerDeRelais() {
    adresse = a.adresse;
    autreRelais = true;
  }
  async function chercherLa() {
    autreRelais = false;
    await a.reprendre(adresse);
  }
</script>

{#snippet lesJeux()}
  {#if a.lignes.length}
    <ul class="jeux">
      {#each a.lignes as l (l.dataset)}
        <li>
          <strong>{nomDe(l) ? `« ${nomDe(l)} »` : l.jeu ? 'Vos données' : 'Un jeu de données'}</strong>{l.jeu === app.jeu ? ' · ouvert ici' : ''}
          <div>{DITS[l.issue]}{l.dit ? ` ${l.dit}` : ''}</div>
          {#if l.dernier}<div class="small muted">Dernier envoi d’un autre appareil : le {jour(l.dernier)}.</div>{/if}
          {#if l.jeu && l.jeu !== app.jeu && !a.occupe}<button class="btn small" onclick={() => app.ouvrirJeu(l.jeu!)}>Ouvrir{nomDe(l) ? ` « ${nomDe(l)} »` : ''}</button>{/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#if a.etape}
  {#key a.etape}
    <section class="card accent" aria-label="Retrouver vos données par la passkey" use:revealed>
      {#if a.etape === 'cherche'}
        <h2 style="margin-top:0">Vos comptes se cherchent…</h2>
        <p style="margin-bottom:0;overflow-wrap:anywhere" role="status">Tirelire demande au relais {a.adresse} ce que votre passkey fait retrouver. Gardez cette page ouverte.</p>
      {:else if a.etape === 'entree'}
        <h2 style="margin-top:0">Vos comptes arrivent…</h2>
        <p role="status">{a.compte.sur > 1 ? `${a.compte.sur} jeux de données sont retrouvés : le ${a.compte.rang === 1 ? '1er' : `${a.compte.rang}e`} arrive.` : 'Un jeu de données est retrouvé : il arrive.'} Gardez cette page ouverte.</p>
        {#if app.aLire && app.view !== 'sync'}<Conflits />{/if}
        {@render lesJeux()}
      {:else if a.etape === 'fait'}
        <h2 style="margin-top:0">{arrives ? (arrives > 1 ? 'Vos données sont là' : 'Vos comptes sont là') : 'Ce que votre passkey a retrouvé'}</h2>
        <div role="status">{@render lesJeux()}</div>
        {#if aApprouver}<p class="small">Pour entrer là où votre passkey ne fait pas entrer, faites approuver cet appareil par un autre qui a ces données : il l’invite depuis son écran Synchronisation.</p>{/if}
        {#if a.avis}<p class="err" role="alert">{a.avis}</p>{/if}
        <div class="actions" style="margin-bottom:0">
          <button class="btn" class:primary={!aReprendre && !aApprouver} onclick={() => a.fermer()} disabled={a.occupe}>Continuer</button>
          {#if aReprendre}<button class="btn primary" onclick={() => a.reprendre()} disabled={a.occupe}>Réessayer</button>{/if}
          {#if aApprouver}<button class="btn" onclick={meFaireApprouver} disabled={a.occupe}>Me faire approuver</button>{/if}
        </div>
      {:else if a.etape === 'interrompue'}
        <h2 style="margin-top:0">L’arrivée de vos données s’est arrêtée</h2>
        <p role="status">Ce qui est arrivé reste{app.sansChiffrement ? '' : ', et cet appareil est protégé'}. Pour la suite, donnez de nouveau votre passkey : rien n’entrera deux fois.</p>
        {@render lesJeux()}
        {#if a.avis}<p class="err" role="alert">{a.avis}</p>{/if}
        <div class="actions" style="margin-bottom:0">
          <button class="btn primary" onclick={() => a.reprendre()} disabled={a.occupe}>Reprendre avec ma passkey</button>
          <button class="btn" onclick={() => a.fermer()} disabled={a.occupe}>Fermer</button>
        </div>
      {:else}
        <h2 style="margin-top:0">{a.statut === 'unreachable' ? 'Le relais n’a pas répondu' : 'Rien n’est retrouvé pour l’instant'}</h2>
        <p role="status" style="overflow-wrap:anywhere">{a.dit}</p>
        {#if a.statut === 'none' || a.statut === 'gone'}
          <p>Cela peut venir :</p>
          <ul>
            <li>d’une autre passkey que celle qui ouvre Tirelire sur vos autres appareils ;</li>
            <li>d’une autre adresse de Tirelire : une passkey ne sert qu’à l’adresse où elle est née ;</li>
            <li>d’un autre relais que {a.adresse} ;</li>
            <li>de vos appareils : aucun ne s’est synchronisé depuis 90 jours, et le relais ne garde rien plus longtemps ;</li>
            <li>de données qui n’ont jamais été reliées à un relais.</li>
          </ul>
          <p>Vos données sont toujours sur l’appareil où vous les avez.</p>
        {/if}
        {#if a.avis}<p class="err" role="alert">{a.avis}</p>{/if}
        {#if autreRelais}
          <ChoixRelais bind:adresse saisie />
          <div class="actions">
            <button class="btn primary" onclick={chercherLa} disabled={a.occupe || !bonne}>Chercher à cette adresse</button>
            <button class="btn" onclick={() => (autreRelais = false)}>Annuler</button>
          </div>
        {/if}
        <div class="actions" style="margin-bottom:0">
          <button class="btn" class:primary={!autreRelais} onclick={() => a.reprendre()} disabled={a.occupe}>Réessayer</button>
          {#if !autreRelais}<button class="btn" onclick={changerDeRelais} disabled={a.occupe}>Changer de relais</button>{/if}
          <button class="btn" onclick={meFaireApprouver} disabled={a.occupe}>Me faire approuver</button>
          <button class="btn" onclick={() => a.fermer()} disabled={a.occupe}>Commencer ici</button>
        </div>
      {/if}
    </section>
  {/key}
{/if}

<style>
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 6px; overflow-wrap: anywhere; }
  .jeux { list-style: none; padding: 0; }
  .jeux li { padding: 8px 0; }
</style>
