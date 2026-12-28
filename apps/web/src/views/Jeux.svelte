<script lang="ts">
  /** Les jeux de données que ce navigateur tient (#299) : en créer un, en ouvrir un autre, renommer, retirer. */
  import { onMount } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { DejaTenu, LONGUEUR_DU_NOM, nomsProposes, type Jeu } from '../lib/jeux';
  import { filtre, FichierDonne } from '../lib/fichierDonne.svelte';
  import FichierAOuvrir from '../lib/FichierAOuvrir.svelte';
  import NomsDesJeux from '../lib/NomsDesJeux.svelte';
  import { texteSauvegarde, texteSynchronisation } from '../lib/sauvegarde';

  let msg = $state('');
  let occupe = $state(false);
  let creation = $state(false);
  let noms = $state(nomsProposes(app.jeux));
  let nomsRefuses = $state(false);
  /** Le jeu, déjà tenu, dont était le fichier donné. */
  let tenu = $state<Jeu | undefined>(undefined);
  let renomme = $state<{ id: string; nom: string } | undefined>(undefined);
  const plusieurs = $derived(app.jeux.length > 1);

  onMount(() => void app.relireLesJeux());

  /** Un geste à la fois ; ce qui l'empêche se dit, et rien n'a changé. */
  async function faire(geste: () => Promise<unknown>) {
    if (occupe) return;
    occupe = true;
    msg = '';
    tenu = undefined;
    try {
      await geste();
    } catch (err) {
      msg = err instanceof Error ? err.message : String(err);
      if (err instanceof DejaTenu) tenu = err.jeu;
    } finally {
      occupe = false;
    }
  }
  function preparer() {
    noms = nomsProposes(app.jeux);
    creation = true;
    msg = '';
    tenu = undefined;
  }
  const creerVide = () => faire(() => app.creerJeu(noms));
  async function creerDUnFichier(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    // Chiffré, il attend sous les boutons ce qui l'ouvre ; rien ne se crée avant.
    await faire(async () => donne.prendre(new Uint8Array(await file.arrayBuffer())));
    input.value = '';
  }
  const donne = new FichierDonne('dataset', (octets, enClair) => (occupe ? app.creerJeu(noms, octets, enClair) : faire(() => app.creerJeu(noms, octets, enClair))), () => app.clesPourOuvrir());
  const renommer = () =>
    faire(async () => {
      if (!renomme) return;
      await app.renommerJeu(renomme.id, renomme.nom);
      renomme = undefined;
    });
  /** Un jeu abîmé que la page n'a pas pu ouvrir se retire aussi, même seul : rien d'autre ne le remplacerait (#909). */
  const retirable = (j: Jeu) => (plusieurs && j.id !== app.jeu) || (!!j.abime && !app.ready);
  const retirer = (j: Jeu) =>
    faire(async () => {
      if (!plusieurs) {
        if (!confirm('Effacer ces données de cet appareil ?\nElles ne se lisent plus ici. Si d’autres appareils les tiennent, ils gardent leur copie. Sans sauvegarde ni autre appareil, tout sera perdu. Un jeu vide les remplace.')) return;
        await app.retirerJeu(j.id);
        return;
      }
      if (
        !confirm(
          `Retirer « ${j.nom} » de cet appareil ?\nDernière sauvegarde : ${texteSauvegarde(j.sauvegarde)}.\nSes données, sa clé et ses réglages s’effacent de ce navigateur. Si d’autres appareils le tiennent, ils gardent leur copie. Sans sauvegarde ni autre appareil, tout sera perdu.`,
        )
      )
        return;
      await app.retirerJeu(j.id);
      msg = `« ${j.nom} » est retiré de cet appareil.`;
    });
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ Configuration</a></p>
<h1>Jeux de données</h1>
<p class="small muted">Un jeu par groupe : le budget de votre foyer, le pot commun de vos vacances. Chacun a ses données, sa clé et ses appareils, et rien ne passe de l'un à l'autre. Un seul est ouvert à la fois dans cette page.</p>

{#each app.jeux as j (j.id)}
  <div class="card">
    <div class="row">
      <div class="label">
        <strong style="overflow-wrap:anywhere">{plusieurs ? j.nom : 'Vos données'}</strong>
        <span class="sub">{j.id === app.jeu && !j.abime ? 'Ouvert ici' : j.abime ? 'Abîmé' : 'Fermé'}</span>
      </div>
    </div>
    {#if j.abime}<p class="err" style="margin:0">{j.abime}</p>{/if}
    <div class="small">Dernière sauvegarde : {texteSauvegarde(j.sauvegarde)}</div>
    <div class="small">Dernière synchronisation : {texteSynchronisation(j.synchronisation)}</div>
    {#if plusieurs}
      {#if renomme?.id === j.id}
        <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:end;margin-top:8px">
          <label class="f">Nouveau nom <input bind:value={renomme.nom} maxlength={LONGUEUR_DU_NOM} /></label>
          <button class="btn primary" onclick={renommer} disabled={occupe}>Enregistrer</button>
        </div>
      {/if}
      <div class="actions" style="margin-bottom:0">
        {#if j.id !== app.jeu}<button class="btn primary" aria-label={`Ouvrir « ${j.nom} »`} onclick={() => faire(() => app.ouvrirJeu(j.id))} disabled={occupe}>Ouvrir</button>{/if}
        <button class="btn" aria-label={`Renommer « ${j.nom} »`} onclick={() => (renomme = renomme?.id === j.id ? undefined : { id: j.id, nom: j.nom })}>{renomme?.id === j.id ? 'Annuler' : 'Renommer'}</button>
        {#if retirable(j)}<button class="btn danger" aria-label={`Retirer « ${j.nom} » de cet appareil`} onclick={() => retirer(j)} disabled={occupe}>Retirer de cet appareil</button>{/if}
      </div>
      {#if j.id === app.jeu && !retirable(j)}<p class="small muted" style="margin-bottom:0">Pour retirer ce jeu, ouvrez-en un autre d'abord.</p>{/if}
    {:else if retirable(j)}
      <div class="actions" style="margin-bottom:0"><button class="btn danger" onclick={() => retirer(j)} disabled={occupe}>Effacer ces données et repartir d'un jeu vide</button></div>
    {/if}
  </div>
{/each}

{#if msg}
  <div class="card" role="status">
    <p class="small" style="margin:0">{msg}</p>
    {#if tenu && tenu.id !== app.jeu}
      <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => { const { id } = tenu!; void faire(() => app.ouvrirJeu(id)); }}>Ouvrir « {tenu.nom} »</button></div>
    {/if}
  </div>
{/if}

<h2>Un autre jeu de données</h2>
<div class="card">
  {#if creation}
    <NomsDesJeux bind:noms bind:refuses={nomsRefuses} />
    <p class="small">Le nouveau jeu est ouvert aussitôt. Celui d'aujourd'hui ne change pas : vous le retrouvez ici.</p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={creerVide} disabled={occupe || nomsRefuses}>Créer un jeu vide</button>
      <label class="btn">Créer depuis un fichier… <input type="file" accept={filtre('.sqlite,.db,application/x-sqlite3')} onchange={creerDUnFichier} disabled={occupe || nomsRefuses} hidden /></label>
      <button class="btn" onclick={() => (creation = false)}>Annuler</button>
    </div>
    <div style="margin-top:12px"><FichierAOuvrir {donne} /></div>
  {:else}
    <p class="small muted" style="margin-top:0">Créez-en un vide, ou depuis un fichier que vous avez enregistré. Pour en rejoindre un qui est sur un autre appareil, il vous faut son invitation.</p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn" class:primary={!plusieurs} onclick={preparer}>Créer un jeu de données</button>
      {#if app.ready}<button class="btn" onclick={() => app.go('sync')}>Rejoindre avec une invitation</button>{/if}
    </div>
  {/if}
</div>
