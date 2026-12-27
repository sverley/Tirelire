<script lang="ts">
  /*
   * Les automatismes, avec l'historique (#472, point 2, D96) : la section « Automatismes » du Bilan,
   * telle qu'elle était — sa phrase, chaque automatisme avec son effet, le geste qui le supprime, après avoir
   * montré les opérations qu'il change (#802). Il
   * ne liste que des automatismes : un flux n'en est pas un (D24). Ceux que l'application propose viennent
   * avant (#537).
   */
  import { app } from '../lib/state.svelte';
  import AutomatismesProposes from '../lib/AutomatismesProposes.svelte';
  import OperationsReclassees from '../lib/OperationsReclassees.svelte';
  import { alive, automationsByRank, automationLabel, removeAutomation, type Automation, type Ledger } from '@tirelire/core';

  const rules = $derived(automationsByRank(app.ledger));
  const categories = $derived(alive(app.ledger.categories));
  const tirelires = $derived(alive(app.ledger.tirelires));

  /** Au plus ce nombre d'opérations se pose d'un coup dans l'aperçu ; les suivantes se demandent. */
  const TRANCHE = 50;
  /** L'automatisme dont le « × » est pressé : son aperçu est ouvert, rien n'est écrit (#802, I10). */
  let aRetirer = $state<string>();
  let vues = $state(TRANCHE);
  let refus = $state('');
  /** Ce que son retrait changera, relu si les données changent pendant qu'on lit : ce qui s'écrit est ce qui se montre. */
  const retrait = $derived.by(() => {
    if (!aRetirer) return undefined;
    const r = removeAutomation($state.snapshot(app.ledger) as Ledger, aRetirer);
    return r.ok ? r : undefined;
  });

  function ouvrir(rule: Automation) {
    aRetirer = rule.id;
    vues = TRANCHE;
    refus = '';
  }

  function retirer() {
    if (!retrait) return;
    try {
      if (app.applyEcriture(retrait.ecriture)) aRetirer = undefined;
    } catch (err) {
      refus = `Rien n’a été écrit, l’automatisme est toujours là : ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  /** L'aperçu s'ouvre sous l'automatisme : le clavier et le lecteur d'écran y vont. */
  const prendreLeFocus = (e: HTMLElement) => e.focus();

  /** Ce que l'automatisme pose, en clair. */
  function ruleEffect(rule: Automation): string {
    const parts = [categoryName(rule.action.categoryId), tirelireName(rule.action.tirelireId) ? `tirelire ${tirelireName(rule.action.tirelireId)}` : undefined].filter(Boolean);
    const state = { lock: 'verrouille', reconcile: 'classe automatiquement', none: 'ne change pas l’état', unlock: 'déverrouille' }[rule.action.state ?? 'none'];
    return [parts.join(' · ') || 'rien', state].join(' · ');
  }
  const categoryName = (id: string | undefined) => categories.find((c) => c.id === id)?.name;
  const tirelireName = (id: string | undefined) => tirelires.find((e) => e.id === id)?.name;
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('operations'); }}>‹ Opérations</a></p>
<h1>Automatismes</h1>
<AutomatismesProposes />
<p class="muted small">Rejoués sur les opérations non verrouillées, du rang le plus élevé au rang 1 : le plus haut écrit en dernier. On les crée depuis l'écran Opérations : on cherche, on ajoute des actions, on enregistre.</p>
<div class="card">
  {#each rules as rule (rule.id)}
    <div class="row">
      <div class="label">
        <span class="num">{automationLabel(rule)}</span>
        <span class="sub">→ {ruleEffect(rule)}{rule.validTo ? ` · archivée le ${rule.validTo}` : ''}</span>
      </div>
      <button class="btn small danger" onclick={() => ouvrir(rule)}>×</button>
    </div>
    {#if aRetirer === rule.id && retrait}
      {@const n = retrait.changes.length}
      <div class="retrait" role="group" aria-label="Supprimer l’automatisme « {automationLabel(rule)} »" tabindex="-1" use:prendreLeFocus>
        <p><strong>Supprimer l’automatisme « {automationLabel(rule)} » ?</strong></p>
        <p class="small">{n === 0 ? 'Aucune opération ne changera.' : n === 1 ? '1 opération changera :' : `${n} opérations changeront :`}</p>
        <OperationsReclassees operations={retrait.changes.slice(0, vues)} ledger={app.ledger} />
        {#if n > vues}
          <div class="actions"><button class="btn small" type="button" onclick={() => (vues += TRANCHE)}>Afficher {Math.min(TRANCHE, n - vues)} de plus</button></div>
        {/if}
        {#if refus}<p class="err" role="alert">{refus}</p>{/if}
        <div class="actions">
          <button class="btn danger" type="button" onclick={retirer}>Supprimer</button>
          <button class="btn" type="button" onclick={() => (aRetirer = undefined)}>Annuler</button>
        </div>
      </div>
    {/if}
  {:else}
    <div class="muted">Aucun automatisme pour l'instant.</div>
  {/each}
</div>

<style>
  .retrait { background: var(--surface-2); border-radius: 10px; padding: 12px 14px; margin: 6px 0 12px; overflow-wrap: anywhere; }
  .retrait p { margin: 0 0 6px; }
</style>
