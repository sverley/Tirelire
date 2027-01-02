<!--
  Lire la banque (D109, #1004, #1086) : où en est la lecture et ce qu'il y a à faire, ce qui sera lu, le geste, et ce qui
  n'a pas pu l'être. Ce qui est lu va à l'écran Import,
  par `app.banque.aImporter` ; rien ne s'écrit ici.
-->
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { bankFromText, bankSkippedText, type BankAccountPlan, type BankName } from '@tirelire/core';
  import { app } from './state.svelte';
  import { montrerLaCible } from './actions';
  import CeQueLaBanqueADonne from './CeQueLaBanqueADonne.svelte';
  import { direLEchec, type LectureDeLaBanque } from './banque.svelte';

  /** L'écran de la banque y fait lui-même ce qui précède toute lecture ; ailleurs, le geste y mène. */
  let { rattacher, renouveler }: { rattacher?: (b: BankName) => void; renouveler?: (b: BankName) => void } = $props();
  function faire(kind: 'link' | 'renew', b: BankName) {
    const ici = kind === 'link' ? rattacher : renouveler;
    if (ici) return ici(b);
    if (kind === 'link') app.banque.aMontrer = b;
    app.go('bank');
  }
  const etat = $derived(app.banque.etat);

  let depuis = $state('');
  let erreur = $state('');
  let manquee = $state.raw<LectureDeLaBanque | undefined>(undefined);

  // Le plan se lit au dépôt : il se refait quand ce qui concerne la banque ou les données changent.
  const plans = $derived((void app.banque.reglage, void app.ledger, app.banque.plan(depuis || undefined)));
  const aLire = $derived(plans.filter((p) => !p.skipped));
  /** Ceux qui ne se lisent pas, sauf ce que la phrase d'état dit déjà. */
  const passes = $derived(plans.filter((p) => p.skipped && !(etat?.state === 'notLinked' && p.skipped === 'notLinked') && !(etat?.state === 'ended' && p.skipped === 'ended')));
  const nomDuCompte = (id: string | undefined) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';

  async function lire(seul?: BankAccountPlan) {
    erreur = '';
    manquee = undefined;
    const { arret } = app;
    try {
      const lecture = await app.banque.lire(depuis || undefined, seul);
      if (arret.aborted) return;
      if (!lecture.lus.length) return void (manquee = lecture);
      app.banque.aImporter = lecture;
      if (app.view !== 'import') app.rejoindreEcran('import');
    } catch (err) {
      erreur = direLEchec(err, 'Lecture arrêtée : rien n’est importé.');
    }
  }
  /** « Remonter plus loin », depuis l'aperçu (#1099) : la date à choisir est dépliée et à l'écran. Rien ne se lit. */
  let remonter = $state(app.banque.prendreADeplier('date'));
  onMount(() => void (remonter && montrerLaCible('data-remonter', '', 'input')));
  onDestroy(() => app.banque.enCours === 'lecture' && app.banque.interrompre());
</script>

<div class="card" data-lire-la-banque>
  {#if etat}<p role="status" style="margin-top:0" data-etat-de-la-lecture={etat.state}>{etat.text}</p>{/if}
  {#if app.banque.enCours === 'lecture'}
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={() => app.banque.interrompre()}>Arrêter la lecture</button></div>
  {:else}
    {#if app.banque.litALOuverture}
      <div class="actions"><button class="btn" onclick={() => app.banque.arreterLOuverture()}>Arrêter cette lecture</button></div>
    {:else if etat?.action}
      {@const { kind, bank } = etat.action}
      <div class="actions">
        <button class="btn primary" onclick={() => faire(kind, bank)} disabled={!!app.banque.enCours}>{kind === 'link' ? 'Choisir les comptes' : 'Renouveler l’accord'}</button>
      </div>
    {/if}
    {#each aLire as p (p.bank.name + p.account.key)}
      <div class="row"><div class="label">{nomDuCompte(p.accountId)}<span class="sub">{p.bank.name} · {p.account.name} · {bankFromText(p)}</span></div>
        {#if aLire.length > 1}<button class="btn small" onclick={() => lire(p)} disabled={!!app.banque.enCours} aria-label={`Lire ce compte : ${nomDuCompte(p.accountId)}`}>Lire ce compte</button>{/if}
      </div>
    {/each}
    {#each passes as p (p.bank.name + p.account.key)}
      <div class="row"><div class="label">{p.bank.name} · {p.account.name}<span class="sub">{bankSkippedText(p.skipped!, p.account)}</span></div></div>
    {/each}
    {#if aLire.length}
      <details data-remonter="" bind:open={remonter}>
        <summary class="small">Remonter plus loin, pour combler un trou</summary>
        <label class="f">Lire depuis le <input type="date" bind:value={depuis} /></label>
        <p class="small muted">Une date plus récente que celle qui est dite ci-dessus ne change rien.</p>
      </details>
      <p class="small muted">Rien ne s’importe avant que vous l’ayez vu. Beaucoup de banques limitent ces lectures à quatre par jour.</p>
      <div class="actions" style="margin-bottom:0"><button class="btn primary" onclick={() => lire()} disabled={!!app.banque.enCours}>Lire la banque</button></div>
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
