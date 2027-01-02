<script lang="ts">
  /** « Protection », dans Réglages (D107, #906) : par quoi l'appareil s'ouvre, quand la page se verrouille, refaire la protection, la retirer, ou protéger un appareil qui ne l'est pas (#983). */
  import { onDestroy, onMount } from 'svelte';
  import { revealed } from './actions';
  import CeQueVeutDireSans from './CeQueVeutDireSans.svelte';
  import ChoixDeLaPasskey from './ChoixDeLaPasskey.svelte';
  import CodeNeuf from './CodeNeuf.svelte';
  import Confirmer from './Confirmer.svelte';
  import { DELAIS, type Delai } from './profil';
  import { app } from './state.svelte';
  import Protection from '../views/Protection.svelte';

  const r = app.refaire;
  const v = app.verrou;
  const occupe = $derived(r.occupe !== '');
  const duree = (d: Delai) => (d === 0 ? 'Seulement à l’ouverture' : d === 1 ? 'Après 1 minute sans geste' : `Après ${d} minutes sans geste`);

  // Une autre page a pu la refaire, ou changer le délai.
  onMount(() => void app.relireLaProtection());
  // Quitter l'écran avant la fin y renonce.
  onDestroy(() => {
    r.quitter();
    v.renoncer();
    app.protectionChangee = '';
  });

  /** La radiation se montre et se confirme là où est la liste (#927). */
  function radierLAncienne() {
    [app.aRadier] = app.passkeys.anciennes;
    app.go('sync');
  }

  // --- Retirer le chiffrement (#983) ---
  let retrait = $state<'' | 'annonce' | 'confirmer'>('');
  /** Une passkey de cet appareil est membre du jeu ouvert : elle y reste, à radier à part. */
  const passkeyMembre = $derived(!!app.passkeys.statut?.member || app.passkeys.anciennes.length > 0);

  let refus = $state('');
  let enCours = $state(false);
  async function choisirLeDelai(e: Event & { currentTarget: HTMLSelectElement }) {
    const { currentTarget: liste } = e;
    refus = '';
    enCours = true;
    try {
      await app.changerLeDelai(Number(liste.value) as Delai);
    } catch (err) {
      refus = err instanceof Error ? err.message : String(err);
    } finally {
      enCours = false;
      liste.value = String(app.delai); // refusé, l'ancien vaut
    }
  }
</script>

{#if app.protection}
  <h2>Protection</h2>
  <div class="card" data-reglage="protection">
    {#if app.protection.etat === 'abimee'}
      <p><strong>Ce qui protège cet appareil est abîmé.</strong> Il s’est ouvert cette fois ; la passkey ou le code, l’un des deux, pourrait ne plus l’ouvrir. Refaites la protection : vos données ne changent pas, et elle sera intacte.</p>
    {:else if app.protection.etat === 'recente'}
      <p>Une version plus récente de Tirelire a refait la protection de cet appareil : mettez Tirelire à jour pour la voir ou la refaire d’ici.</p>
    {:else if app.protection.par.includes('passkey')}
      <p>Cet appareil s’ouvre par votre passkey, ou par votre code de secours.</p>
    {:else}
      <p>Cet appareil s’ouvre par votre code de secours seul : il n’a pas de passkey.</p>
    {/if}

    {#if app.protectionChangee === 'faite'}<p role="status"><strong>Cet appareil est protégé.</strong> Vos données y sont chiffrées, telles que vous les aviez.</p>{/if}

    {#if retrait}
      {#key retrait}
        <section aria-label="Retirer le chiffrement" use:revealed>
          <h3>Retirer le chiffrement</h3>
          {#if retrait === 'annonce'}
            <ul>
              <CeQueVeutDireSans />
              <li>Vos données ne changent pas, ni vos autres appareils. Tirelire s’ouvrira ici sans rien demander.</li>
              <li>{app.parPasskey ? 'Votre passkey et votre code n’ouvriront' : 'Votre code n’ouvrira'} plus rien sur cet appareil. Gardez-{app.parPasskey ? 'les' : 'le'} tant que vous gardez des fichiers enregistrés avant : ailleurs, il les faut pour les ouvrir.</li>
              {#if passkeyMembre}<li>La passkey de cet appareil fera toujours entrer un appareil neuf dans vos données. Pour qu’elle n’y fasse plus entrer, radiez-la : <a href="#top" onclick={(e) => { e.preventDefault(); app.go('sync'); }}>vos appareils, dans Synchronisation</a>.</li>{/if}
            </ul>
            <div class="actions" style="margin-bottom:0">
              <button class="btn primary" onclick={() => (retrait = 'confirmer')}>Continuer</button>
              <button class="btn" onclick={() => (retrait = '')}>Renoncer</button>
            </div>
          {:else}
            <Confirmer quoi="Retirer le chiffrement de vos données sur cet appareil." faire={() => app.retirerLeChiffrement()} renoncer={() => (retrait = '')} />
          {/if}
        </section>
      {/key}
    {:else if r.etape === ''}
      <label class="f">Verrouiller Tirelire
        <select value={String(app.delai)} onchange={choisirLeDelai} disabled={enCours}>
          {#each DELAIS as d (d)}<option value={String(d)}>{duree(d)}</option>{/each}
        </select>
      </label>
      {#if app.delai === 0}
        <p class="small">Une application restée en arrière-plan se rouvre alors sans rien demander, même longtemps après.</p>
      {:else}
        <p class="small muted">Il faut alors votre passkey ou votre code pour continuer, et vous retrouvez tout où vous l’aviez laissé, ce que vous étiez en train de saisir compris. Le temps passé hors de Tirelire compte.</p>
      {/if}
      {#if refus}<p class="err" role="alert">{refus}</p>{/if}
      <div class="actions" style="margin-bottom:0">
        <button class="btn" onclick={() => app.verrouillerPartout()}>Verrouiller maintenant</button>
        {#if app.protection.etat !== 'recente'}<button class="btn" onclick={() => r.commencer()} disabled={occupe}>Refaire la protection…</button>
          <button class="btn" onclick={() => (retrait = 'annonce')} disabled={occupe}>Retirer le chiffrement…</button>{/if}
      </div>
      {#if r.avis}<p class="err" role="alert">{r.avis}</p>{/if}
    {:else}
      {#key r.etape}
        <section aria-label="Refaire la protection" use:revealed>
          {#if r.avis}<div class="card warn" role="alert"><p style="margin:0">{r.avis}</p></div>{/if}
          {#if r.etape === 'annonce'}
            <h3>Refaire la protection</h3>
            <ul>
              <li>Vous aurez une nouvelle passkey et un nouveau code de secours pour cet appareil, ou ce code seul si vous le choisissez.</li>
              <li>Les anciens ne l’ouvriront plus. Ils ouvriront toujours les fichiers que vous avez enregistrés avant.</li>
              <li>Vos données ne changent pas.</li>
              <li>Aucun autre appareil, ni aucun LLM, n’est écarté de ces données, et la protection des autres appareils ne change pas.</li>
            </ul>
            <p class="small">Un appareil perdu, ou qui n’est plus à vous ? <a href="#top" onclick={(e) => { e.preventDefault(); app.go('sync'); }}>Vos appareils, dans Synchronisation</a> : vous pouvez y radier celui-là.</p>
            <div class="actions"><button class="btn primary" onclick={() => r.continuer()}>Continuer</button></div>
          {:else if r.etape === 'passkey'}
            <h3>Votre nouvelle passkey</h3>
            <ChoixDeLaPasskey v={r}>Rien ne change avant que vous ayez gardé le nouveau code. Pour ouvrir cet appareil, il faudra ce que vous donnez maintenant.</ChoixDeLaPasskey>
          {:else if r.etape === 'code'}
            <h3>Gardez votre nouveau code de secours</h3>
            <p>
              {#if r.avecPasskey}
                Ce code ouvrira Tirelire sur cet appareil quand la nouvelle passkey manque.
              {:else}
                Ce code ouvrira Tirelire sur cet appareil. <strong>Sans passkey, il sera l’unique moyen de l’ouvrir.</strong>
              {/if}
              <strong>Il ne se montrera plus.</strong> L’ancienne protection vaut jusqu’à ce que vous disiez l’avoir gardé.
            </p>
            <CodeNeuf v={r}>
              <li>Ne jetez pas l’ancien code : il ouvre toujours les fichiers enregistrés avant.</li>
              <li>{r.avecPasskey ? 'Passkey et code perdus' : 'Ce code perdu'}, ce que garde cet appareil est perdu, sauf sur un autre appareil relié.</li>
            </CodeNeuf>
            {#if r.occupe === 'protection'}<p class="muted" role="status">Tirelire refait la protection…</p>{/if}
          {:else}
            <h3>La protection est refaite</h3>
            <p role="status">Dès maintenant, {app.protection.par.includes('passkey') ? 'la nouvelle passkey et le nouveau code ouvrent' : 'le nouveau code ouvre'} cet appareil, et les anciens ne l’ouvrent plus.</p>
            <p>Gardez l’ancien code, et l’ancienne passkey s’il y en avait une, tant que vous gardez des fichiers enregistrés avant : ailleurs qu’ici, eux seuls les ouvrent. Vous pouvez en enregistrer dès maintenant une copie neuve, que les nouveaux ouvriront.</p>
            {#if app.jeux.length > 1}<p>Cette copie porte le jeu ouvert, « {app.nomDuJeu} ». Pour vos autres jeux de données, ouvrez chacun, puis enregistrez-en une copie.</p>{/if}
            {#if app.groupe.members}
              {#if !app.parPasskey}<p>Cet appareil n’a plus de passkey : <strong>plus aucune passkey d’ici ne fait entrer un appareil neuf</strong> dans vos données. Un nouvel appareil devra être approuvé.</p>{/if}
              {#if app.passkeys.anciennes.length}
                <div class="card" data-reglage="ancienne-passkey">
                  <p style="margin-top:0"><strong>L’ancienne passkey fait encore entrer un appareil neuf dans vos données.</strong> Si elle est perdue ou volée, radiez-la : qui l’a pourrait retrouver vos comptes sans que personne l’approuve.</p>
                  <p class="small">D’autres de vos appareils s’en servent peut-être encore : ils s’ouvriront toujours avec elle, mais elle n’y fera plus entrer. Vous pouvez aussi le faire plus tard, depuis la liste des appareils, dans Synchronisation.</p>
                  <div class="actions" style="margin-bottom:0"><button class="btn" onclick={radierLAncienne}>Radier l’ancienne passkey…</button></div>
                </div>
              {/if}
            {/if}
            <div class="actions">
              <button class="btn primary" onclick={() => app.saveBackup()}>Enregistrer une copie neuve</button>
              <button class="btn" onclick={() => r.renoncer()}>Terminer</button>
            </div>
          {/if}
          {#if r.etape !== 'fait'}<div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => r.renoncer()} disabled={r.occupe === 'protection'}>Renoncer</button></div>{/if}
        </section>
      {/key}
    {/if}
  </div>
{:else if app.sansChiffrement}
  <h2>Protection</h2>
  <div class="card" data-reglage="protection">
    {#if v.depuisReglages}
      <section aria-label="Chiffrer mes données" use:revealed>
        <Protection />
        <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => v.renoncer()} disabled={v.occupe === 'protection'}>Renoncer</button></div>
      </section>
    {:else}
      {#if app.protectionChangee === 'retiree'}<p role="status"><strong>Le chiffrement est retiré de cet appareil.</strong> Vos données sont là, telles que vous les aviez.</p>{/if}
      <p><strong>Vos données ne sont pas chiffrées sur cet appareil</strong>, mais elles ne sont accessibles que depuis lui. Tirelire s’y ouvre sans rien demander, et les fichiers que vous enregistrez d’ici ne sont pas chiffrés non plus.</p>
      <p class="small muted">Ce qui s’échange entre vos appareils reste chiffré.</p>
      {#if app.passkeys.anciennes.length}
        <div class="card" data-reglage="ancienne-passkey">
          <p style="margin-top:0"><strong>La passkey qui protégeait cet appareil fait encore entrer un appareil neuf dans vos données.</strong> Pour qu’elle n’y fasse plus entrer, radiez-la.{#if app.nomDuJeu}{' '}Cela vaut pour le jeu ouvert, « {app.nomDuJeu} » : chacun de vos jeux de données a sa liste d’appareils.{/if}</p>
          <div class="actions" style="margin-bottom:0"><button class="btn" onclick={radierLAncienne}>Radier cette passkey…</button></div>
        </div>
      {/if}
      {#if v.avis}<p class="err" role="alert">{v.avis}</p>{/if}
      <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => v.protegerDepuisReglages()} disabled={v.occupe !== ''}>Chiffrer mes données…</button></div>
    {/if}
  </div>
{/if}

<style>
  h3 { margin-top: 0; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 6px; }
</style>
