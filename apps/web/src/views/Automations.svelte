<script lang="ts">
  /*
   * Les automatismes, avec l'historique (#472, point 2, D96) : chaque automatisme en clair, avec les opérations
   * qu'il classe et son rang (#1012), les gestes qui le modifient (#1013) et le suppriment (#802). Le cœur lit et compose, l'écran
   * affiche (D89) ; rien ne s'écrit avant validation (I10). Il ne liste que des automatismes : un flux n'en
   * est pas un (D24). Ceux que l'application propose viennent avant (#537).
   */
  import { onMount } from 'svelte';
  import { montrerLaCible } from '../lib/actions';
  import ApercuReclassees from '../lib/ApercuReclassees.svelte';
  import { app } from '../lib/state.svelte';
  import AutomatismesProposes from '../lib/AutomatismesProposes.svelte';
  import { enregistrerLesAutomatismes } from '../lib/fichierChiffre';
  import { money, shortDate } from '../lib/format';
  import { moveAutomation, readAutomations, removeAutomation, todayISO, type AutomationReading, type Ledger, type OperationReclassee } from '@tirelire/core';

  const automatismes = $derived(readAutomations($state.snapshot(app.ledger) as Ledger));

  /** Au plus ce nombre d'opérations se pose d'un coup ; les suivantes se demandent. */
  const TRANCHE = 50;
  /** Les listes ouvertes, par automatisme : combien de leurs opérations se voient. */
  let ouvertes = $state<Record<string, number>>({});
  /** Le panneau ouvert, un à la fois : un retrait (« × »), ou un rang demandé. Rien n'est écrit (I10). */
  let panneau = $state<{ id: string; rang?: number }>();
  let refus = $state('');
  /** Ce que le geste changera, relu si les données changent pendant qu'on lit : ce qui s'écrit est ce qui se montre. */
  const retrait = $derived.by(() => {
    if (!panneau || panneau.rang !== undefined) return undefined;
    const r = removeAutomation($state.snapshot(app.ledger) as Ledger, panneau.id);
    return r.ok ? r : undefined;
  });
  const deplacement = $derived(panneau?.rang === undefined ? undefined : moveAutomation($state.snapshot(app.ledger) as Ledger, panneau.id, panneau.rang));

  function ouvrir(id: string, rang?: number) {
    panneau = rang === undefined ? { id } : { id, rang };
    refus = '';
  }

  function ecrire(ecriture: Parameters<typeof app.applyEcriture>[0], reste: string) {
    try {
      if (app.applyEcriture(ecriture)) panneau = undefined;
      else refus = `Rien n’a été écrit, ${reste}. ${app.avisVentilation ?? ''}`;
    } catch (err) {
      refus = `Rien n’a été écrit, ${reste} : ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  /** « Modifier » (#1013) : la recherche de l'écran Opérations, le seul formulaire d'un automatisme (D39), s'ouvre remplie du sien. */
  function modifier(a: AutomationReading) {
    app.automatismeAModifier = { selection: a.automation.selection, action: a.automation.action, enregistre: a };
    app.go('operations');
  }

  /** « Nouvel automatisme » : la même recherche, vide. */
  function nouveau() {
    app.automatismeAModifier = { selection: {}, action: {} };
    app.go('operations');
  }

  /** L'automatisme que le panneau d'une opération a nommé, ou dont la modification s'annule : à l'écran, avec le focus. */
  const demande = app.automatismeAMontrer;
  app.automatismeAMontrer = undefined;
  onMount(() => montrerLaCible('data-automatisme', demande));

  function basculer(id: string) {
    const { [id]: vu, ...autres } = ouvertes;
    ouvertes = vu === undefined ? { ...ouvertes, [id]: TRANCHE } : autres;
  }

  /** « Exporter les automatismes » (#1014) : d'un appareil protégé, l'avertissement se confirme à chaque fois avant que le fichier sorte en clair. */
  let avertissement = $state(false);
  let compteRendu = $state('');
  let exportRefuse = $state('');
  async function exporter(averti: boolean) {
    compteRendu = exportRefuse = '';
    avertissement = !averti && !app.sansChiffrement;
    if (avertissement) return;
    try {
      const nom = await enregistrerLesAutomatismes($state.snapshot(app.ledger) as Ledger, todayISO(), averti);
      compteRendu = `Automatismes enregistrés sur cet appareil : ${nom}. Il n’est pas chiffré.`;
    } catch {
      exportRefuse = 'Le fichier des automatismes n’a pas pu être enregistré sur cet appareil.';
    }
  }

  /** Le panneau s'ouvre sous l'automatisme : le clavier et le lecteur d'écran y vont. */
  const prendreLeFocus = (e: HTMLElement) => e.focus();
  const s = (n: number) => (n > 1 ? 's' : '');
</script>

{#snippet apercu(operations: OperationReclassee[])}
  <ApercuReclassees {operations} ledger={app.ledger} />
  {#if refus}<p class="err" role="alert">{refus}</p>{/if}
{/snippet}

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('operations'); }}>‹ Opérations</a></p>
<h1>Automatismes</h1>
<AutomatismesProposes />
<p class="muted small">Rejoués sur les opérations non verrouillées. Quand deux automatismes posent la même chose sur une opération, celui du haut de la liste (rang 1) l’emporte. On les crée depuis l’écran Opérations : on cherche, on ajoute des actions, on enregistre.</p>
<div class="actions"><button class="btn" type="button" onclick={nouveau}>Nouvel automatisme</button></div>
<div class="fichier">
  <p class="small">Le fichier des automatismes les porte tous, dans leur rang. Repris, il remplace tous les automatismes, après vous avoir montré ce qui change.</p>
  <div class="actions">
    {#if automatismes.length}<button class="btn small" type="button" onclick={() => exporter(false)}>Exporter les automatismes</button>{/if}
    <a class="btn small" href="#top" onclick={(e) => { e.preventDefault(); app.go('importBudget'); }}>Importer des automatismes</a>
  </div>
  {#if avertissement && automatismes.length}
    <div class="panneau" role="group" aria-label="Exporter les automatismes en clair" tabindex="-1" use:prendreLeFocus>
      <p>Ce fichier ne sera pas chiffré. Qui l’ouvre y lit vos automatismes : leurs noms, leurs motifs de libellé, qui peuvent dire où vous achetez, leurs montants et leurs dates, et les identifiants de vos comptes, catégories et tirelires. Il ne porte ni opération, ni solde.</p>
      <div class="actions">
        <button class="btn" type="button" onclick={() => exporter(true)}>Enregistrer en clair</button>
        <button class="btn" type="button" onclick={() => (avertissement = false)}>Annuler</button>
      </div>
    </div>
  {/if}
  {#if compteRendu}<p class="small" role="status">{compteRendu}</p>{/if}
  {#if exportRefuse}<p class="err" role="alert">{exportRefuse}</p>{/if}
</div>
<div class="card">
  {#each automatismes as a (a.automation.id)}
    {@const id = a.automation.id}
    {@const n = a.classified.length}
    {@const vuesDeLaListe = ouvertes[id]}
    <div class="automatisme" data-automatisme={id} role="group" aria-label={a.title} tabindex="-1">
      <div class="row">
        <div class="label">
          <strong>{a.title}</strong>
          <span class="sub">Rang {a.rank} sur {automatismes.length}</span>
          {#if a.name}<span class="sub">{a.selection}</span>{/if}
          {#if a.validity}<span class="sub">{a.validity}</span>{/if}
          <span class="sub">→ {a.effect}</span>
        </div>
        <button class="btn small danger" type="button" aria-label="Supprimer l’automatisme « {a.title} »" onclick={() => ouvrir(id)}>×</button>
      </div>
      <div class="actions nombres">
        <button class="btn small" type="button" aria-label="Modifier l’automatisme « {a.title} »" onclick={() => modifier(a)}>Modifier</button>
        {#if n}
          <button class="btn small classees" type="button" aria-expanded={vuesDeLaListe !== undefined} onclick={() => basculer(id)}>{n} opération{s(n)} classée{s(n)}</button>
        {:else}
          <span class="small">0 opération classée</span>
        {/if}
        {#if a.lockedRetained}<span class="small">{a.lockedRetained} verrouillée{s(a.lockedRetained)} retenue{s(a.lockedRetained)}, sans y toucher</span>{/if}
        {#if a.overridden}<span class="small">{a.overridden} retenue{s(a.overridden)} sans {a.overridden > 1 ? 'les' : 'la'} classer : plus haut, on pose tout ce qu’il pose</span>{/if}
        {#if automatismes.length > 1}
          <label class="small rang">Rang
            <select value={String(panneau?.id === id && panneau.rang !== undefined ? panneau.rang : a.rank)} onchange={(e) => ouvrir(id, Number(e.currentTarget.value))}>
              {#each automatismes as _, i (i)}<option value={String(i + 1)}>{i + 1}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
      {#if vuesDeLaListe !== undefined && n}
        <div class="operations">
          {#each a.classified.slice(0, vuesDeLaListe) as o (o.operationId)}
            <div class="row">
              <div class="label">{o.label}<span class="sub">{shortDate(o.date)}</span></div>
              <div class="num {o.amount > 0 ? 'pos' : ''}">{money(o.amount)}</div>
            </div>
          {/each}
          {#if n > vuesDeLaListe}
            <button class="btn small" type="button" onclick={() => (ouvertes = { ...ouvertes, [id]: vuesDeLaListe + TRANCHE })}>Afficher {Math.min(TRANCHE, n - vuesDeLaListe)} de plus</button>
          {/if}
        </div>
      {/if}
      {#if panneau?.id === id && retrait}
        <div class="panneau retrait" role="group" aria-label="Supprimer l’automatisme « {a.title} »" tabindex="-1" use:prendreLeFocus>
          <p><strong>Supprimer l’automatisme « {a.title} » ?</strong></p>
          {@render apercu(retrait.changes)}
          <div class="actions">
            <button class="btn danger" type="button" onclick={() => ecrire(retrait.ecriture, 'l’automatisme est toujours là')}>Supprimer</button>
            <button class="btn" type="button" onclick={() => (panneau = undefined)}>Annuler</button>
          </div>
        </div>
      {:else if panneau?.id === id && panneau.rang !== undefined && deplacement}
        <!-- Un panneau par rang demandé : il reprend le focus quand le rang change. -->
        {#key panneau.rang}
          <div class="panneau deplacement" role="group" aria-label="Placer l’automatisme « {a.title} » au rang {panneau.rang}" tabindex="-1" use:prendreLeFocus>
            <p><strong>Placer l’automatisme « {a.title} » au rang {panneau.rang} ?</strong></p>
            {#if !deplacement.ok || deplacement.message}
              <p class="small" role="status">{deplacement.message}</p>
            {:else}
              {@render apercu(deplacement.changes)}
            {/if}
            <div class="actions">
              {#if deplacement.ok && !deplacement.message}
                <button class="btn primary" type="button" onclick={() => ecrire(deplacement.ecriture, 'le rang n’a pas changé')}>Valider</button>
              {/if}
              <button class="btn" type="button" onclick={() => (panneau = undefined)}>Annuler</button>
            </div>
          </div>
        {/key}
      {/if}
    </div>
  {:else}
    <div class="muted">Aucun automatisme pour l'instant. « Nouvel automatisme » en crée un depuis une recherche.</div>
  {/each}
</div>

<style>
  .fichier { margin: 0 0 12px; overflow-wrap: anywhere; }
  .fichier > p { margin: 0 0 6px; }
  .automatisme { border-bottom: 1px solid var(--line); padding: 4px 0 8px; overflow-wrap: anywhere; }
  .automatisme:last-child { border-bottom: 0; }
  .automatisme > .row { border-bottom: 0; }
  .nombres { align-items: center; margin: 2px 0 0; }
  .rang { display: inline-flex; align-items: center; gap: 6px; }
  .rang select { width: auto; }
  .operations { margin: 4px 0 0 8px; }
  .panneau { background: var(--surface-2); border-radius: 10px; padding: 12px 14px; margin: 6px 0 4px; }
  .panneau p { margin: 0 0 6px; }
</style>
