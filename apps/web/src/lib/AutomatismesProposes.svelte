<!--
  « Automatismes proposés » (#537) : ce que les opérations classées à la main permettent de classer
  d'elles-mêmes. Le cœur calcule la liste, l'ordre et ce que chacun classerait ; l'écran l'affiche (D89).
  Rien ne s'écrit avant « Garder » (I10) ; « Modifier » passe par l'écran Opérations, le seul chemin de
  création d'un automatisme (D36, D39) ; « Écarter » vaut le temps de la session.
-->
<script lang="ts">
  import { keepAutomationProposal, type AutomationProposal, type Ledger, type ProposalContradiction, type AutomationProposalOperation } from '@tirelire/core';
  import { app } from './state.svelte';
  import { automatismesEcartes, automatismesProposes } from './automatismesProposes.svelte';
  import { money, shortDate } from './format';

  const TRANCHE = 12;
  type Liste = 'founders' | 'contradictions' | 'wouldClassify';
  const LISTES: Array<{ liste: Liste; nom: string }> = [
    { liste: 'founders', nom: 'Classées à la main' },
    { liste: 'contradictions', nom: 'Classées autrement' },
    { liste: 'wouldClassify', nom: 'À classer' },
  ];

  const proposes = $derived(automatismesProposes());
  let vus = $state(TRANCHE);
  /** Les listes dépliées, par proposition et par liste : combien de leurs opérations se voient. */
  let depliees = $state<Record<string, number>>({});
  let message = $state('');

  const compte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';
  const tirelire = (id: string) => app.ledger.tirelires.find((t) => t.id === id)?.name ?? '?';
  /** Une catégorie, une sous-catégorie avec sa parente. */
  function categorie(id: string): string {
    const c = app.ledger.categories.find((x) => x.id === id);
    const parente = c?.parentId ? app.ledger.categories.find((x) => x.id === c.parentId) : undefined;
    return `${parente ? `${parente.name} › ` : ''}${c?.name ?? '?'}`;
  }
  const s = (n: number) => (n > 1 ? 's' : '');
  function compter(p: AutomationProposal): string {
    const f = p.founders.length;
    const c = p.contradictions.length;
    const n = p.wouldClassify.length;
    return [
      `${f} opération${s(f)} classée${s(f)} ainsi à la main`,
      c ? `${c} classée${s(c)} autrement` : 'aucune classée autrement',
      n ? `en classerait ${n}` : 'n’en classerait aucune aujourd’hui, seulement les prochaines',
    ].join(' · ');
  }
  /** Ce que porte une opération qui contredit : ses catégories. */
  const porte = (o: AutomationProposalOperation | ProposalContradiction) => ('categoryIds' in o ? ` · ${o.categoryIds.map(categorie).join(', ') || 'plusieurs parts, sans catégorie'}` : '');

  function basculer(cle: string) {
    const { [cle]: vu, ...reste } = depliees;
    depliees = vu === undefined ? { ...depliees, [cle]: TRANCHE } : reste;
  }

  function garder(p: AutomationProposal) {
    const r = keepAutomationProposal($state.snapshot(app.ledger) as Ledger, p.key);
    if (!r.ok) {
      message = r.message;
      return;
    }
    const laissees = new Set(r.ecriture.protegees);
    const n = r.proposal.wouldClassify.filter((o) => !laissees.has(o.operationId)).length;
    if (!app.applyEcriture(r.ecriture)) return;
    message = `Automatisme « ${p.counterpart} » enregistré · ${n} opération${s(n)} classée${s(n)} en « ${categorie(p.action.categoryId)} ».`;
  }

  function modifier(p: AutomationProposal) {
    app.automatismeAModifier = { selection: p.selection, action: p.action };
    app.go('operations');
  }

  function ecarter(p: AutomationProposal) {
    automatismesEcartes.cles = [...automatismesEcartes.cles, p.key];
  }
</script>

<section class="automatismes-proposes">
  <div class="card">
    <h2 style="margin-top:0">Automatismes proposés</h2>
    {#if message}<p class="small saved" role="status" style="margin:4px 0">{message}</p>{/if}
    {#if proposes.length}
      <p class="small" style="margin:4px 0">
        Ils viennent des opérations que vous avez classées à la main. Rien ne s’applique sans « Garder ».
      </p>
    {:else}
      <p class="small" style="margin:4px 0">
        Aucun automatisme proposé. Pour en faire naître un, classez à la main au moins trois opérations d’une même contrepartie dans une même catégorie.
      </p>
    {/if}
    {#each proposes.slice(0, vus) as p (p.key)}
      <div class="proposition" data-proposition={p.key}>
        <div class="label"><strong>{p.counterpart}</strong> → {categorie(p.action.categoryId)}
          <span class="sub">{p.sense === 'expense' ? 'Dépenses' : 'Recettes'} de « {compte(p.accountId)} »{p.action.tirelireId ? ` · tirelire ${tirelire(p.action.tirelireId)}` : ''}{p.bankCategory ? ` · ${p.bankCategory}, non validée` : ''}</span>
          <span class="sub">{compter(p)}</span>
        </div>
        <div class="actions" style="margin:4px 0 0">
          {#if !p.contradictions.length}<button class="btn small primary garder" type="button" onclick={() => garder(p)}>Garder</button>{/if}
          <button class="btn small modifier" type="button" onclick={() => modifier(p)}>Modifier</button>
          <button class="btn small ecarter" type="button" onclick={() => ecarter(p)}>Écarter</button>
        </div>
        <div class="actions" style="margin:4px 0 0">
          {#each LISTES as { liste, nom } (liste)}
            {#if p[liste].length}
              <button class="btn small deplier" type="button" aria-expanded={depliees[`${p.key}|${liste}`] !== undefined} onclick={() => basculer(`${p.key}|${liste}`)}>{nom} ({p[liste].length})</button>
            {/if}
          {/each}
        </div>
        {#each LISTES as { liste, nom } (liste)}
          {@const cle = `${p.key}|${liste}`}
          {@const nb = depliees[cle]}
          {#if nb !== undefined && p[liste].length}
            <div class="operations" data-liste={liste}>
              <div class="sub">{nom}</div>
              {#each p[liste].slice(0, nb) as o (o.operationId)}
                <div class="row">
                  <div class="label">{o.label}<span class="sub">{shortDate(o.date)}{porte(o)}</span></div>
                  <div class="num {o.amount > 0 ? 'pos' : ''}">{money(o.amount)}</div>
                </div>
              {/each}
              {#if p[liste].length > nb}
                <button class="btn small" type="button" onclick={() => (depliees = { ...depliees, [cle]: nb + TRANCHE })}>Afficher {Math.min(TRANCHE, p[liste].length - nb)} de plus</button>
              {/if}
            </div>
          {/if}
        {/each}
      </div>
    {/each}
    {#if proposes.length > vus}
      <div class="actions" style="margin:6px 0 0">
        <button class="btn small suivants" type="button" onclick={() => (vus += TRANCHE)}>Afficher {Math.min(TRANCHE, proposes.length - vus)} automatismes proposés de plus</button>
      </div>
    {/if}
  </div>
</section>

<style>
  .proposition { border-top: 1px solid var(--line, #ddd); padding: 6px 0; }
  .label { min-width: 0; overflow-wrap: anywhere; }
  .label .sub { display: block; }
  .operations { margin: 4px 0 0 8px; }
</style>
