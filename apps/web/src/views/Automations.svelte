<script lang="ts">
  /*
   * Les automatismes, avec l'historique (#472, point 2, D96) : la section « Automatismes » du Bilan,
   * telle qu'elle était — sa phrase, chaque automatisme avec son effet, le geste qui le supprime. Il
   * ne liste que des automatismes : un flux n'en est pas un (D24). Ceux que l'application propose viennent
   * avant (#537).
   */
  import { app } from '../lib/state.svelte';
  import AutomatismesProposes from '../lib/AutomatismesProposes.svelte';
  import { alive, automationsByRank, automationLabel, type Automation } from '@tirelire/core';

  const rules = $derived(automationsByRank(app.ledger));
  const categories = $derived(alive(app.ledger.categories));
  const tirelires = $derived(alive(app.ledger.tirelires));

  function removeRule(rule: Automation) {
    if (confirm(`Supprimer l’automatisme « ${automationLabel(rule)} » ?`)) app.remove('automations', rule.id);
  }

  /** Ce que l'automatisme pose, en clair. */
  function ruleEffect(rule: Automation): string {
    const parts = [categoryName(rule.action.categoryId), tirelireName(rule.action.tirelireId) ? `tirelire ${tirelireName(rule.action.tirelireId)}` : undefined].filter(Boolean);
    const state = { lock: 'verrouille', reconcile: 'rapproche', none: 'ne change pas l’état', unlock: 'déverrouille' }[rule.action.state ?? 'none'];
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
      <button class="btn small danger" onclick={() => removeRule(rule)}>×</button>
    </div>
  {:else}
    <div class="muted">Aucun automatisme pour l'instant.</div>
  {/each}
</div>
