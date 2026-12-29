<!--
  Lire la banque (D109, #1004) : ce qui sera lu, le geste, et ce qui n'a pas pu l'être. Ce qui est lu va à l'écran Import,
  par `app.banque.aImporter` ; rien ne s'écrit ici.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { bankSkippedText } from '@tirelire/core';
  import { app } from './state.svelte';
  import { shortDate } from './format';
  import CeQueLaBanqueADonne from './CeQueLaBanqueADonne.svelte';
  import { direLEchec, type LectureDeLaBanque } from './banque.svelte';

  let depuis = $state('');
  let erreur = $state('');
  let manquee = $state.raw<LectureDeLaBanque | undefined>(undefined);

  // Le plan se lit au dépôt : il se refait quand ce qui concerne la banque ou les données changent.
  const plans = $derived((void app.banque.reglage, void app.ledger, app.banque.plan(depuis || undefined)));
  const aLire = $derived(plans.filter((p) => !p.skipped));
  const nomDuCompte = (id: string | undefined) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';

  async function lire() {
    erreur = '';
    manquee = undefined;
    const { arret } = app;
    try {
      const lecture = await app.banque.lire(depuis || undefined);
      if (arret.aborted) return;
      if (!lecture.lus.length) return void (manquee = lecture);
      app.banque.aImporter = lecture;
      if (app.view !== 'import') app.rejoindreEcran('import');
    } catch (err) {
      erreur = direLEchec(err, 'Lecture arrêtée : rien n’est importé.');
    }
  }
  onDestroy(() => app.banque.enCours === 'lecture' && app.banque.interrompre());
</script>

<div class="card" data-lire-la-banque>
  {#if app.banque.enCours === 'lecture'}
    <p role="status" style="margin-top:0">Lecture de la banque en cours… Elle peut prendre une minute ou deux.</p>
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => app.banque.interrompre()}>Arrêter la lecture</button></div>
  {:else}
    {#each aLire as p (p.bank.name + p.account.key)}
      <div class="row"><div class="label">{nomDuCompte(p.accountId)}<span class="sub">{p.bank.name} · {p.account.name} · {p.from ? `depuis le ${shortDate(p.from)}` : 'tout ce que la banque donne'}</span></div></div>
    {/each}
    {#each plans.filter((p) => p.skipped) as p (p.bank.name + p.account.key)}
      <div class="row"><div class="label">{p.bank.name} · {p.account.name}<span class="sub">{bankSkippedText(p.skipped!, p.account)}</span></div></div>
    {/each}
    {#if aLire.length}
      <details>
        <summary class="small">Remonter plus loin, pour combler un trou</summary>
        <label class="f">Lire depuis le <input type="date" bind:value={depuis} /></label>
        <p class="small muted">Une date plus récente que celle qui est dite ci-dessus ne change rien.</p>
      </details>
      <p class="small muted">Rien ne s’importe avant que vous l’ayez vu. Beaucoup de banques limitent ces lectures à quatre par jour.</p>
      <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={lire} disabled={!!app.banque.enCours}>Lire la banque</button></div>
    {/if}
  {/if}
  {#if erreur}<p class="err" role="alert">{erreur}</p>{/if}
  {#if manquee}
    <div role="alert">
      <CeQueLaBanqueADonne lecture={manquee} />
      <p class="small">Aucun compte n’a pu être lu en entier : rien n’est importé. En attendant, le relevé téléchargé chez votre banque s’importe par « Choisir un fichier… », dans Import.</p>
    </div>
  {/if}
</div>

<style>
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
</style>
