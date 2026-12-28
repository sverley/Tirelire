<script lang="ts">
  /**
   * Revenir en arrière sur ce qu'un LLM a changé (#926, D58) : tout, ou depuis un jour. Ce que le retour ferait se montre, et « Confirmer » écrit
   * exactement cela, ou rien : si les données ont changé entre-temps, le nouveau retour se montre à son tour. Tout se calcule sur l'appareil.
   */
  import { onDestroy, tick } from 'svelte';
  import { memberName, planRollback, ROLLBACK_LIMITS, ROLLBACK_NEXT, ROLLBACK_STILL_THERE, ROLLBACK_SYNC_FIRST, rollBack, rollbackEmptyText, rollbackIsEmpty, todayISO, type AssistantChanges, type RollbackPlan } from '@tirelire/core';
  import { app } from './state.svelte';
  import { shortDate } from './format';
  import { nomsDuProjet } from './enMots';
  import { revealed } from './actions';
  import LignesChangees from './LignesChangees.svelte';

  /** `radier` mène à la radiation, s'il est encore du groupe ; `synchroniser`, s'il y a un relais. */
  let { de, radier, synchroniser, fermer }: { de: AssistantChanges; radier?: (() => void) | undefined; synchroniser?: (() => Promise<void>) | undefined; fermer: () => void } = $props();

  // svelte-ignore state_referenced_locally — celui sur qui l'on revient ne change pas tant que l'écran est ouvert
  const { id, name } = de;
  const nom = memberName(name, 'assistant');
  /** Le jour le plus ancien, à l'ouverture : il reste dit une fois le retour fait. */
  // svelte-ignore state_referenced_locally
  const ancien = de.oldest;
  const ceJour = todayISO();
  let portee = $state<'tout' | 'jour'>('tout');
  let depuis = $state(ancien ?? ceJour);
  let plan = $state.raw<RollbackPlan | undefined>(undefined);
  /** Ce que valaient les noms quand le retour s'est calculé. */
  const nommer = $derived(nomsDuProjet(app.ledger));
  let dit = $state('');
  let refus = $state('');
  let occupe = $state(false);
  let fait = $state<{ remises: number; retirees: number; laissees: number } | undefined>(undefined);
  let quitte = false;
  onDestroy(() => (quitte = true));

  const lignes = (n: number) => `${n} ligne${n > 1 ? 's' : ''}`;
  const jourBon = $derived(portee === 'tout' || (!!depuis && depuis >= (ancien ?? ceJour) && depuis <= ceJour));
  const choix = () => ({ assistant: id, ...(portee === 'jour' ? { since: depuis } : {}) });

  /** Laisse l'écran se rendre avant un calcul qui l'arrêterait. */
  async function occuper(faire: () => void) {
    occupe = true;
    refus = '';
    await tick();
    await new Promise((r) => setTimeout(r, 20));
    try {
      if (!quitte) faire();
    } catch (err) {
      plan = undefined;
      refus = err instanceof Error ? err.message : String(err);
    } finally {
      occupe = false;
    }
  }
  const montrer = () => ((dit = ''), jourBon ? occuper(() => (plan = planRollback(app.store, choix()))) : void (plan = undefined));
  void montrer();

  const confirmer = () =>
    occuper(() => {
      const r = rollBack(app.store, plan!);
      if (!r.done) {
        plan = r.plan;
        dit = 'Ces données ont changé depuis : rien n’est écrit. Voici le retour tel qu’il serait maintenant.';
        return;
      }
      fait = { remises: r.plan.restored.length, retirees: r.plan.removed.length, laissees: r.plan.kept.length };
      plan = undefined;
      app.reload();
    });
  async function dAbordSynchroniser() {
    plan = undefined;
    await synchroniser!();
    if (!quitte) await montrer();
  }
</script>

<section class="card warn" aria-label={`Revenir en arrière sur ${nom}`} use:revealed>
  <p style="margin-top:0;overflow-wrap:anywhere"><strong>Revenir en arrière sur « {nom} »</strong></p>
  {#if fait}
    <p role="status"><strong>C’est fait : {lignes(fait.remises)} {fait.remises > 1 ? 'remises' : 'remise'}, {fait.retirees} {fait.retirees > 1 ? 'retirées' : 'retirée'}, {fait.laissees} {fait.laissees > 1 ? 'laissées' : 'laissée'}.</strong></p>
    <p class="small">{ROLLBACK_NEXT}</p>
    <div class="actions" style="margin-bottom:0">
      {#if synchroniser}<button class="btn primary" onclick={synchroniser}>Synchroniser les autres appareils</button>{:else if (app.groupe.members?.length ?? 0) > 1}<button class="btn" onclick={() => app.go('settings')}>Faire un paquet, dans Réglages</button>{/if}
      {#if radier}<button class="btn" onclick={radier}>Radier ce LLM…</button>{/if}
      <button class="btn" onclick={fermer}>Terminé</button>
    </div>
  {:else}
    {#if radier}
      <p class="small">{ROLLBACK_STILL_THERE}</p>
      <div class="actions"><button class="btn small" onclick={radier} disabled={occupe}>Le radier d’abord…</button></div>
    {/if}
    <p class="small">{ROLLBACK_SYNC_FIRST}</p>
    {#if synchroniser}<div class="actions"><button class="btn small" onclick={dAbordSynchroniser} disabled={occupe}>Synchroniser d’abord</button></div>{/if}
    <fieldset disabled={occupe}>
      <legend class="small"><strong>Sur quoi revenir ?</strong></legend>
      <label class="case"><input type="radio" name="portee" value="tout" bind:group={portee} onchange={montrer} /> Tout ce qu’il a changé</label>
      <label class="case"><input type="radio" name="portee" value="jour" bind:group={portee} onchange={montrer} disabled={!ancien} /> Ce qu’il a changé depuis un jour</label>
      {#if portee === 'jour'}<label class="f">Depuis le <input type="date" min={ancien} max={ceJour} bind:value={depuis} onchange={montrer} /></label>{/if}
      {#if ancien}<p class="small muted" style="margin:4px 0 0">Le plus loin où l’on peut revenir : le {shortDate(ancien)}.</p>{/if}
      {#if !jourBon}<p class="err" role="alert">Choisissez un jour entre le {shortDate(ancien ?? ceJour)} et aujourd’hui.</p>{/if}
    </fieldset>
    {#if dit}<p class="small" role="alert"><strong>{dit}</strong></p>{/if}
    {#if refus}<p class="err" role="alert">{refus}</p>{/if}
    {#if occupe}
      <p class="muted" role="status">Calcul du retour…</p>
    {:else if plan}
      {#if rollbackIsEmpty(plan)}
        <p role="status">{rollbackEmptyText(plan)}</p>
      {:else}
        {#if plan.restored.length}
          <h3>{lignes(plan.restored.length)} {plan.restored.length > 1 ? 'seront remises' : 'sera remise'}</h3>
          <LignesChangees lignes={plan.restored.map(({ now, back, ...l }) => ({ ...l, avant: now, apres: back }))} {nommer} mots={['maintenant', 'redeviendra']} />
        {/if}
        {#if plan.removed.length}
          <h3>{lignes(plan.removed.length)} {plan.removed.length > 1 ? 'seront retirées' : 'sera retirée'}</h3>
          <LignesChangees lignes={plan.removed.map(({ now, ...l }) => ({ ...l, avant: now, apres: Array.isArray(now) ? [] : null }))} {nommer} />
        {/if}
      {/if}
      {#if plan.kept.length}
        <h3>{lignes(plan.kept.length)} {plan.kept.length > 1 ? 'resteront' : 'restera'}</h3>
        <LignesChangees lignes={plan.kept.map(({ now, text, ...l }) => ({ ...l, avant: now, apres: now, raison: text }))} {nommer} seulement />
      {/if}
      {#if !rollbackIsEmpty(plan)}
        <p class="small" style="margin-bottom:0"><strong>Ce que le retour ne défait pas :</strong></p>
        <ul class="small">{#each ROLLBACK_LIMITS as l (l)}<li>{l}</li>{/each}</ul>
      {/if}
    {/if}
    <div class="actions" style="margin-bottom:0">
      {#if plan && !rollbackIsEmpty(plan)}<button class="btn primary" onclick={confirmer} disabled={occupe}>Confirmer</button>{/if}
      <button class="btn" onclick={fermer} disabled={occupe}>{plan && rollbackIsEmpty(plan) ? 'Fermer' : 'Renoncer'}</button>
    </div>
  {/if}
</section>

<style>
  fieldset { border: 0; margin: 0 0 12px; padding: 0; min-width: 0; }
  .case { display: flex; align-items: center; gap: 8px; min-height: 44px; }
  ul { margin: 4px 0 12px; padding-left: 20px; }
</style>
