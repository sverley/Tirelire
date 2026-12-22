<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { money, moneyClass, shortDate } from '../lib/format';
  import BilanSituation from '../lib/BilanSituation.svelte';
  import BilanAjuster from '../lib/BilanAjuster.svelte';
  import { seriesProposees } from '../lib/seriesEcartees.svelte';
  import { alive, monthsOf, lastPeriods, readBudgetComparison, reviewProvisions, reviewReplenishments, addMonths, budgetPeriodContaining, minDate, needActive, needCruise, nextPeriod, automationsByRank, automationLabel, hasBudget, readDetectedSeries, readToAdjust, type CategoryReview, type BudgetLine, type Automation, type Need } from '@tirelire/core';

  /*
   * Les trois groupes du Bilan (#473, point 1, D96) : un seul affiché à la fois, « Où j'en suis » à
   * chaque ouverture de l'écran. Le choix est un curseur de l'écran : il ne change pas la date de
   * lecture et ne se garde pas d'une visite à l'autre.
   */
  type Groupe = 'situation' | 'ajuster' | 'depense';
  let groupe = $state<Groupe>('situation');

  let horizon = $state(6);
  let showIncome = $state(false);
  let openKey = $state<string | undefined>(undefined);

  const periods = $derived(lastPeriods(app.ledger, app.asOf, horizon));
  /** La comparaison au budget, lue au cœur (D89, #534) : ce que chaque ligne peut conclure, et ce qui reste à classer. */
  const comparaison = $derived(readBudgetComparison(app.ledger, periods, horizon, app.asOf));
  const rows = $derived(comparaison.lines.filter((l) => showIncome || l.review.nature === 'expense'));
  const provisions = $derived(reviewProvisions(app.ledger, addMonths(app.asOf, -24), app.asOf));
  const renflouements = $derived(reviewReplenishments(app.ledger, periods));
  const rules = $derived(automationsByRank(app.ledger));
  const categories = $derived(alive(app.ledger.categories));
  const tirelires = $derived(alive(app.ledger.tirelires));
  const hasOps = $derived(app.ledger.operations.some((o) => !o.deletedAt));
  /** Le bloc « Séries repérées » (#458, point 1) : dès qu'une opération importée vivante existe. */
  const hasImported = $derived(app.ledger.operations.some((o) => !o.deletedAt && o.origin === 'imported'));
  const budget = $derived(hasBudget(app.ledger));

  /** « À ajuster », lu au cœur (#473, point 3), et son nombre de points, séries proposées comprises (vi). */
  const aAjuster = $derived(readToAdjust(app.ledger, app.asOf));
  const nbSeries = $derived(hasImported ? seriesProposees(readDetectedSeries(app.ledger, app.asOf).series).length : 0);
  const nbAAjuster = $derived(aAjuster.count + nbSeries);

  const keyOf = (l: BudgetLine) => { const r = l.review; return `${r.categoryId ?? ''}|${r.tirelireId ?? ''}`; };

  /**
   * Adopter une cible : la suggestion porte sur la dotation par période, donc sur les besoins
   * récurrents de la tirelire (D28). S'il y en a plusieurs, on ajuste celui qui pèse le plus.
   *
   * Deux règles héritées de D50. On ne calibre que sur un besoin **en vigueur** à la date de
   * lecture : un budget clos l'an dernier n'est plus la cible d'aujourd'hui. Et on ne change pas
   * son montant en place — cela recalculerait les dotations des périodes déjà écoulées au montant
   * d'aujourd'hui, et le Bilan comparerait le passé à une cible qui n'était pas la sienne. On clôt
   * donc l'ancien besoin la veille de la période courante, et on en ouvre un nouveau.
   */
  function adopt(r: CategoryReview, suggestion: number) {
    if (!r.tirelireId) return;
    const e = tirelires.find((x) => x.id === r.tirelireId);
    if (!e) return;
    const recurring = alive(app.ledger.needs)
      .filter((n) => n.tirelireId === e.id && n.kind === 'recurring' && needActive(n, app.asOf))
      .sort((a, b) => needCruise(b) - needCruise(a));
    const need = recurring[0];
    if (!need) return;
    const others = recurring.slice(1).reduce((s, n) => s + needCruise(n), 0);
    const interval = need.periodicity ? monthsOf(need.periodicity) : 1;
    const amount = Math.max(0, suggestion - others) * interval;
    const rythme = interval === 1 ? 'par période' : `tous les ${interval} mois`;
    const startDay = app.ledger.settings.periodStartDay;
    const courante = budgetPeriodContaining(app.asOf, startDay);
    const suivante = nextPeriod(courante, startDay);
    if (!confirm(`Réviser « ${need.name ?? e.name} » à ${money(amount)} ${rythme} à partir du ${shortDate(suivante.start)} ?`)) return;
    // Même coupure que le bouton « Réviser » de l'écran Tirelires (D51) : à la frontière de
    // période, parce qu'une dotation est un tout (D29) et qu'on ne redote pas une période entamée.
    app.upsert('needs', { ...need, activeTo: need.activeTo ? minDate(need.activeTo, courante.end) : courante.end });
    const { activeTo: _fin, ...reste } = need;
    const suivant: Need = { ...reste, id: app.newId(), amount, activeFrom: suivante.start };
    app.upsert('needs', suivant);
  }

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

<h1>Bilan</h1>

{#if !budget && !hasOps}
  <div class="card accent">
    <p style="margin-top:0">Le Bilan lira votre budget, période par période, dès qu’il y en aura un ; et ce que vous avez dépensé dès qu’il y aura des opérations, importées ou saisies.</p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
    </div>
  </div>
{:else}
  <div class="actions groupes" style="margin-top:0" data-groupes>
    <button class="btn" class:primary={groupe === 'situation'} aria-pressed={groupe === 'situation'} onclick={() => (groupe = 'situation')}>Où j’en suis</button>
    <button class="btn" class:primary={groupe === 'ajuster'} aria-pressed={groupe === 'ajuster'} onclick={() => (groupe = 'ajuster')}>À ajuster{nbAAjuster > 0 ? ` · ${nbAAjuster}` : ''}</button>
    <button class="btn" class:primary={groupe === 'depense'} aria-pressed={groupe === 'depense'} onclick={() => (groupe = 'depense')}>Ce qui a été dépensé</button>
  </div>

  {#if groupe === 'situation'}
    <BilanSituation />
  {:else if groupe === 'ajuster'}
    <BilanAjuster {aAjuster} {nbSeries} {hasImported} />
  {:else if hasOps}
    <div class="actions" style="margin-top:0">
      {#each [3, 6, 12] as n}
        <button class="btn small" class:primary={horizon === n} onclick={() => (horizon = n)}>{n} périodes</button>
      {/each}
    </div>
    <p class="muted small">Dépensé par période de paie et par catégorie, hors virements internes ; les dépenses ponctuelles sont exclues des moyennes. Une période « partielle » commence avant la première opération connue : la comparer aux autres serait trompeur.</p>
    {#if comparaison.toClassify}
      <p class="small" data-a-classer>Il reste {comparaison.toClassify.count} opération{comparaison.toClassify.count > 1 ? 's' : ''} à classer sur ces périodes, pour {money(comparaison.toClassify.total)} : la comparaison au budget attend leur classement.</p>
    {/if}
    <div class="actions" style="margin-top:0">
      <label class="btn small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" bind:checked={showIncome} /> revenus</label>
    </div>

  <div class="card" style="padding:0">
    {#each rows as l (keyOf(l))}
      {@const r = l.review}
      {@const g = l.gap}
      <div style="padding:10px 16px;border-bottom:1px solid var(--line)">
        <button class="row" style="width:100%;min-height:44px;border:0;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit;padding:0" onclick={() => (openKey = openKey === keyOf(l) ? undefined : keyOf(l))}>
          <div class="label">
            <strong>{r.name}</strong>
            <span class="sub num">
              {#if r.target !== undefined}cible {money(r.target)} · {/if}{#if l.verdict === 'none-classified'}aucune dépense classée{:else}moy. {money(l.average)} · de {money(r.min)} à {money(r.max)}{/if}
            </span>
            {#if g !== undefined && l.verdict === 'over'}
              <span class="sub neg">{`en moyenne ${money(g)} au-dessus du budget`}</span>
            {:else if g !== undefined && l.verdict === 'under'}
              <span class="sub pos">{`en moyenne ${money(-g)} sous le budget`}</span>
            {/if}
          </div>
          {#if l.verdict !== 'none-classified'}<div class="num" style="font-size:17px">{money(r.last)}</div>{/if}
        </button>
        {#if openKey === keyOf(l)}
          <div class="tbl" style="margin-top:8px">
            <table>
              <thead><tr><th>Période</th><th class="n">Dépensé</th><th class="n">dont ponctuel</th><th class="n">Opérations</th></tr></thead>
              <tbody>
                {#each [...r.periods].reverse() as p (p.key)}
                  <tr><td>{p.label}{#if p.partial}<span class="sub" title="historique incomplet"> · partiel</span>{/if}</td><td class="n">{money(p.spent)}</td><td class="n">{p.oneOff ? money(p.oneOff) : ''}</td><td class="n">{p.count}</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if l.suggestion !== undefined && r.tirelireId}
            <div class="actions" style="margin:8px 0 0">
              <span class="small">Cible suggérée (moyenne + 5 %, arrondie) : <strong class="num">{money(l.suggestion)}</strong></span>
              {#if l.suggestion !== r.target}<button class="btn small primary" onclick={() => adopt(r, l.suggestion!)}>Adopter</button>{/if}
            </div>
          {/if}
        {/if}
      </div>
    {:else}
      <div class="muted" style="padding:16px">Aucune dépense classée sur ces périodes.</div>
    {/each}
  </div>

  {#if renflouements.length}
    <h2>Renflouements</h2>
    <p class="muted small">
      Ramener de l'argent dans une tirelire est ce que le plan sert à éviter : si c'est arrivé, la
      dotation était trop basse ou la dépense n'était pas prévue. Ces montants sont tenus à l'écart
      des moyennes ci-dessus. À vous de juger si c'était un accident isolé ou un manque durable.
    </p>
    <div class="card">
      {#each renflouements as r (r.tirelireId)}
        <div class="row">
          <div class="label">
            {r.name}
            <span class="sub">
              {r.count} fois sur {periods.length} périodes ·
              {r.fromOutside ? `${money(r.fromOutside)} du dehors` : ''}{r.fromOutside && r.fromInside ? ' · ' : ''}{r.fromInside ? `${money(r.fromInside)} repris ailleurs` : ''}
              {#if r.cruise}· dotation actuelle {money(r.cruise)}{/if}
            </span>
          </div>
          <div class="num neg">{money(r.total)}</div>
        </div>
        {#if r.suggested > 0}
          <div class="row">
            <div class="label small muted" style="padding-left:8px">
              Pour ne plus avoir à renflouer, il aurait fallu doter {money(r.suggested)} de plus par période.
            </div>
          </div>
        {/if}
      {/each}
    </div>
  {/if}

  {#if provisions.length}
    <h2>Provisions : prévu vs payé</h2>
    <div class="card">
      {#each provisions as p (p.tirelireId + p.dueDate)}
        <div class="row">
          <div class="label">{p.name}<span class="sub">échéance {shortDate(p.dueDate)} · provisionné {money(p.provisioned)} pour {money(p.target)}</span></div>
          <div class="num {p.variance > 0 ? 'neg' : ''}">{p.paid ? money(p.paid) : 'non payé'}{p.paid && p.variance !== 0 ? ` (${p.variance > 0 ? '+' : ''}${money(p.variance)})` : ''}</div>
        </div>
      {/each}
    </div>
  {/if}
  {:else}
    <h2>Ce qui a été dépensé</h2>
    <div class="empty">Avec des opérations, importées ou saisies, le Bilan ajoutera ici ce qui a été dépensé, face à ce budget.</div>
  {/if}
{/if}

<h2>Automatismes</h2>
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
