<script lang="ts">
  import { onMount } from 'svelte';
  import { ouverture as patronDOuverture } from '../lib/rapport/patrons.svelte';
  import { app } from '../lib/state.svelte';
  import { montrerLaCible } from '../lib/actions';
  import RetourConfiguration from '../lib/RetourConfiguration.svelte';
  import { money, moneyClass, shortDate } from '../lib/format';
  import BilanSituation from '../lib/BilanSituation.svelte';
  import BilanAjuster from '../lib/BilanAjuster.svelte';
  import RelierCategories from '../lib/RelierCategories.svelte';
  import { seriesProposees } from '../lib/seriesEcartees.svelte';
  import { propositionsProposees } from '../lib/propositionsEcartees.svelte';
  import { alive, durationPeriods, readDurationTotals, readBudgetComparison, reviewProvisionsAt, reviewReplenishments, reviewRowShown, reviewVariableCharges, adoptSuggestion, proposalKey, readAdoption, readBilanOpening, hasImportedOperations, readDetectedSeries, readTirelireProposals, readToAdjust, REVIEW_HORIZONS, DEFAULT_REVIEW_HORIZON, isTirelireLine, type CategoryReview, type BudgetLine, type Duration } from '@tirelire/core';
  import BarreEtCible from '../lib/graphiques/BarreEtCible.svelte';
  import BarresParPeriode from '../lib/graphiques/BarresParPeriode.svelte';
  import BilanSynthese from '../lib/BilanSynthese.svelte';
  import TirelireParPeriode from '../lib/TirelireParPeriode.svelte';

  /*
   * Les trois groupes du Bilan (#473, point 1, D96) : un seul affiché à la fois, « Où j'en suis » à
   * chaque ouverture de l'écran. Le choix est un curseur de l'écran : il ne change pas la date de
   * lecture et ne se garde pas d'une visite à l'autre.
   */
  type Groupe = 'situation' | 'ajuster' | 'depense';
  // Sauf au retour de la liste qu'une ligne « non classé » a ouverte (#563, point 9) : la même durée, au même groupe.
  const auRetour = app.bilanAuRetour;
  app.bilanAuRetour = undefined;
  // Ou ouvert par un geste du rapport, sur le groupe et la durée qu'il nomme (#629, point 7).
  const duRapport = auRetour ? undefined : app.groupeDuBilan;
  app.groupeDuBilan = undefined;
  // Ouvert par un avertissement du Plan (#548) : le focus est sur le groupe qu'il nomme, à cette ouverture-là
  // seulement, pas quand on revient au Bilan d'un autre écran.
  const demande = app.aCorriger;
  app.aCorriger = undefined;
  onMount(() => montrerLaCible('data-groupe', demande?.quoi === 'ajuster' ? 'ajuster' : undefined));
  let groupe = $state<Groupe>(auRetour ? 'depense' : (duRapport?.groupe ?? 'situation'));

  /*
   * La durée lue par « Ce qui a été dépensé » (#563) : ses périodes sont celles du cœur (#560). Une durée
   * que le cœur ne lit pas ne remplace jamais la précédente ; si la date de lecture change et la rend
   * illisible, les 6 périodes par défaut sont lues.
   */
  let duree = $state.raw<Duration>(auRetour?.duree ?? duRapport?.duree ?? { periods: DEFAULT_REVIEW_HORIZON });
  let showIncome = $state(auRetour?.showIncome ?? false);
  let openKey = $state<string | undefined>(undefined);

  const periods = $derived.by(() => {
    try {
      return durationPeriods(app.ledger, app.asOf, duree);
    } catch {
      return durationPeriods(app.ledger, app.asOf, { periods: DEFAULT_REVIEW_HORIZON });
    }
  });
  const totaux = $derived(readDurationTotals(app.ledger, periods, app.asOf));

  /** Les champs « du » et « au », montrés par « Dates… » et préremplis par la durée lue à cet instant. */
  let du = $state('from' in (auRetour?.duree ?? {}) ? (auRetour!.duree as { from: string }).from : '');
  let au = $state('from' in (auRetour?.duree ?? {}) ? (auRetour!.duree as { to: string }).to : '');
  let erreurDates = $state('');
  const parDates = $derived('from' in duree);
  function choisirDuree(d: Duration) {
    duree = d;
    erreurDates = '';
  }
  function choisirDates() {
    du = periods[0]!.start;
    au = periods.at(-1)!.end;
    choisirDuree({ from: du, to: au });
  }
  function saisirDates() {
    // Pendant la frappe de l'année, le champ ne porte pas encore une date.
    if (!du || !au || du < '1900' || au < '1900') return;
    try {
      durationPeriods(app.ledger, app.asOf, { from: du, to: au });
    } catch (e) {
      erreurDates = (e as Error).message;
      return;
    }
    choisirDuree({ from: du, to: au });
  }

  /** La ligne « non classé » mène aux opérations qu'elle compte (#563, point 8). */
  function voirNonClassees(sign: 1 | -1) {
    app.nonClassees = { sign, periods };
    app.bilanAuRetour = { duree, showIncome };
    app.go('operations');
  }
  /** L'entrée du rapport (#629, point 1) : il s'ouvre en haut. */
  function ouvrirLeRapport() {
    app.rapport = app.rapport.patron && !patronDOuverture.id ? { patron: app.rapport.patron } : {};
    app.go('report');
    window.scrollTo(0, 0);
  }
  /** La comparaison au budget, lue au cœur (D89, #534) : ce que chaque ligne peut conclure, et ce qui reste à classer. */
  const comparaison = $derived(readBudgetComparison(app.ledger, periods, periods.length, app.asOf));
  const rows = $derived(comparaison.lines.filter((l) => reviewRowShown(l.review, showIncome)));
  /*
   * Les barres des lignes (#475, point 8) : la moyenne d'une dépense, si elle est positive, à une seule échelle pour
   * toutes les lignes, cibles comprises ; la cible en repère, quand la ligne se compare au budget.
   */
  const enBarre = (l: BudgetLine) => l.review.nature === 'expense' && l.verdict !== 'none-classified' && l.average > 0;
  const cibleDe = (l: BudgetLine) => (l.gap !== undefined ? l.review.target : undefined);
  const barres = $derived(rows.filter(enBarre));
  const haut = $derived(Math.max(1, ...barres.flatMap((l) => [l.average, cibleDe(l) ?? 0])));
  const provisions = $derived(reviewProvisionsAt(app.ledger, app.asOf));
  /** Les charges à montant variable, l'année face au total déclaré (#624, point 5). */
  const chargesVariables = $derived(reviewVariableCharges(app.ledger, app.asOf));
  const renflouements = $derived(reviewReplenishments(app.ledger, periods));
  const tirelires = $derived(alive(app.ledger.tirelires));
  const hasOps = $derived(app.ledger.operations.some((o) => !o.deletedAt));
  /** Les blocs « Séries repérées » (#458, point 1) et « Tirelires proposées » (#459, point 1) : la condition est lue au cœur. */
  const hasImported = $derived(hasImportedOperations(app.ledger));
  /** Les trois groupes ou l'accueil, et si un budget a été commencé (#705) : lu au cœur. */
  const ouverture = $derived(readBilanOpening(app.ledger, app.asOf));

  /** « À ajuster », lu au cœur (#473, point 3), et son nombre de points, séries (vi) et tirelires (vii) proposées comprises. */
  const aAjuster = $derived(readToAdjust(app.ledger, app.asOf));
  const seriesLues = $derived(hasImported ? readDetectedSeries(app.ledger, app.asOf) : undefined);
  const nbSeries = $derived(seriesLues ? seriesProposees(seriesLues.series).length : 0);
  const nbTirelires = $derived(seriesLues ? propositionsProposees(readTirelireProposals(app.ledger, app.asOf, seriesLues).proposals).length : 0);
  const nbAAjuster = $derived(aAjuster.count + nbSeries + nbTirelires);

  const keyOf = (l: BudgetLine) => { const r = l.review; return `${r.categoryId ?? ''}|${r.tirelireId ?? ''}|${r.withoutSubcategory ?? ''}`; };
  const tirelireName = (id: string | undefined) => tirelires.find((e) => e.id === id)?.name;

  /**
   * Le panneau qui relie des catégories à une tirelire, ou lui rattache des dépenses (#623, point 2) : un
   * seul à la fois, sous sa ligne ; son titre est figé à l'ouverture (D59). Puis ce que le dernier a enregistré.
   */
  let relier = $state<{ tirelireId: string; nom: string; titre: string; rattacher: boolean } | undefined>(undefined);
  let relie = $state<{ tirelireId: string; message: string } | undefined>(undefined);
  function ouvrirRelier(tirelireId: string, rattacher: boolean) {
    relie = undefined;
    if (relier?.tirelireId === tirelireId && relier.rattacher === rattacher) {
      relier = undefined;
      return;
    }
    const nom = tirelireName(tirelireId) ?? '';
    relier = { tirelireId, nom, rattacher, titre: rattacher ? `Rattacher des dépenses à la tirelire « ${nom} »` : `Relier une catégorie à la tirelire « ${nom} »` };
  }
  function fermerRelier(message?: string) {
    relie = relier && message ? { tirelireId: relier.tirelireId, message } : undefined;
    relier = undefined;
  }
  const noms = (liste: { name: string }[]) => liste.map((c) => `« ${c.name} »`).join(', ');

  /**
   * « Adopter » une cible suggérée (D50, D51) : le cœur choisit le besoin récurrent à réviser, son
   * montant et la coupure, la même que « Réviser » de l'écran Tirelires (`adoptSuggestion`).
   */
  /** La proposition que « À ajuster » montre d'abord, quand une ligne y mène (#570, point 12). */
  let propositionOuverte = $state<string | undefined>(undefined);
  function choisirGroupe(g: Groupe, proposition?: string) {
    propositionOuverte = proposition;
    groupe = g;
  }

  function adopt(r: CategoryReview) {
    const a = adoptSuggestion(app.ledger, r, app.asOf);
    if (!a.ok) return;
    const rythme = a.interval === 1 ? 'par période' : `tous les ${a.interval} mois`;
    if (!confirm(`Réviser « ${a.need.name ?? tirelireName(r.tirelireId)} » à ${money(a.amount)} ${rythme} à partir du ${shortDate(a.effectiveFrom)} ?`)) return;
    app.upsert('needs', a.closed);
    app.upsert('needs', a.opened);
  }

</script>

{#snippet boutonRelier(id: string)}
  <button class="btn small" type="button" aria-expanded={relier?.tirelireId === id && !relier.rattacher} onclick={() => ouvrirRelier(id, false)}>Relier une catégorie</button>
{/snippet}

{#snippet entreeDuRapport()}
  <div data-entree-rapport>
    <button class="card entree-rapport" type="button" onclick={ouvrirLeRapport}>
      <span><strong>Rapport</strong><span class="sub small muted">Ce qu’il faut mettre en place à la banque, ce que disent les comptes et ce qu’il y aurait à ajuster, sur une page.</span></span>
      <span class="muted" aria-hidden="true">›</span>
    </button>
  </div>
{/snippet}

{#if app.ouvertDuPlan}<RetourConfiguration />{/if}
<h1 style="margin-bottom:10px">Bilan</h1>

{#if !ouverture.showsGroups}
  <div class="card accent">
    <p style="margin-top:0">Le Bilan lira votre budget, période par période, dès qu’il y en aura un ; et ce que vous avez dépensé dès qu’il y aura des opérations, importées ou saisies.</p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
      <button class="btn" onclick={() => app.switchTab('import')}>Importer un relevé</button>
    </div>
  </div>
  {@render entreeDuRapport()}
{:else}
  {@render entreeDuRapport()}
  <div class="actions groupes" style="margin-top:0" data-groupes>
    <button class="btn" class:primary={groupe === 'situation'} aria-pressed={groupe === 'situation'} onclick={() => choisirGroupe('situation')}>Où j’en suis</button>
    <button class="btn" data-groupe="ajuster" class:primary={groupe === 'ajuster'} aria-pressed={groupe === 'ajuster'} onclick={() => choisirGroupe('ajuster')}>À ajuster{nbAAjuster > 0 ? ` · ${nbAAjuster}` : ''}</button>
    <button class="btn" class:primary={groupe === 'depense'} aria-pressed={groupe === 'depense'} onclick={() => choisirGroupe('depense')}>Ce qui a été dépensé</button>
  </div>

  {#if groupe === 'situation'}
    <BilanSituation />
  {:else if groupe === 'ajuster'}
    <BilanAjuster {aAjuster} nbPoints={nbAAjuster} {hasImported} ouvrir={propositionOuverte} />
  {:else if hasOps}
    <div class="actions" style="margin-top:0">
      {#each REVIEW_HORIZONS as n}
        {@const choisi = 'periods' in duree && duree.periods === n}
        <button class="btn small" class:primary={choisi} aria-pressed={choisi} onclick={() => choisirDuree({ periods: n })}>{n} périodes</button>
      {/each}
      <button class="btn small" class:primary={'all' in duree} aria-pressed={'all' in duree} onclick={() => choisirDuree({ all: true })}>Tout l’historique</button>
      <button class="btn small" class:primary={parDates} aria-pressed={parDates} onclick={choisirDates}>Dates…</button>
    </div>
    {#if parDates}
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(130px, 1fr));gap:10px;margin-bottom:12px" data-dates>
        <label class="f">du <input type="date" bind:value={du} onchange={saisirDates} /></label>
        <label class="f">au <input type="date" bind:value={au} onchange={saisirDates} /></label>
      </div>
      {#if erreurDates}<p class="err" role="alert">{erreurDates}</p>{/if}
    {/if}
    <BilanSynthese {totaux} {periods} attendLeClassement={!!comparaison.toClassify} onnonclasse={voirNonClassees} />
    <p class="muted small">Dépensé par période de paie et par catégorie, hors virements internes ; les dépenses ponctuelles sont exclues des moyennes. Une période « partielle » commence avant la première opération connue : la comparer aux autres serait trompeur.</p>
    <div class="actions" style="margin-top:0">
      <label class="btn small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" bind:checked={showIncome} /> revenus</label>
    </div>

  {#if barres.length}
    <p class="small muted" data-legende-barres>{barres.some((l) => cibleDe(l) !== undefined) ? 'La barre est la moyenne dépensée par période ; le trait vertical, le montant par période.' : 'La barre est la moyenne dépensée par période.'} Toutes les lignes ont la même échelle.</p>
  {/if}
  <div class="card" style="padding:0">
    {#each rows as l (keyOf(l))}
      {@const r = l.review}
      {@const g = l.gap}
      <div class="ligne-bilan" style:--crans={r.level - 1} data-niveau={r.level}>
        <button class="row" style="width:100%;min-height:44px;border:0;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit;padding:0" onclick={() => (openKey = openKey === keyOf(l) ? undefined : keyOf(l))}>
          <div class="label">
            <strong>{r.name}</strong>
            <span class="sub num">
              {#if r.target !== undefined}{money(r.target)} par période · {/if}{#if l.verdict === 'none-classified'}aucune dépense classée{:else}moy. {money(l.average)} · de {money(r.min)} à {money(r.max)}{/if}
            </span>
            {#if g !== undefined && l.verdict === 'over'}
              <span class="sub neg">{`en moyenne ${money(g)} au-dessus du budget`}</span>
            {:else if g !== undefined && l.verdict === 'under'}
              <span class="sub pos">{`en moyenne ${money(-g)} sous le budget`}</span>
            {/if}
          </div>
          {#if l.verdict !== 'none-classified'}<div class="num" style="font-size:17px">{money(r.last)}</div>{/if}
        </button>
        {#if enBarre(l)}
          {@const cible = cibleDe(l)}
          <div class="barre-de-ligne"><BarreEtCible nom="{r.name} : {money(l.average)} dépensés en moyenne par période{cible !== undefined ? `, pour ${money(cible)} par période au budget` : ''}" moyenne={l.average} {cible} {haut} /></div>
        {/if}
        {#if l.attachment && r.tirelireId}
          {@const a = l.attachment}
          {@const id = r.tirelireId}
          <div class="small" style="padding-bottom:6px" data-attache={a.reason}>
            {#if a.reason === 'unattached'}
              <p style="margin:2px 0">{a.count} dépense{a.count > 1 ? 's' : ''} de ces périodes, pour {money(a.total)}, {a.count > 1 ? 'sont classées' : 'est classée'} dans {noms(a.categories)} et ne {a.count > 1 ? 'sont pas rattachées' : 'est pas rattachée'} à cette tirelire.</p>
              <button class="btn small" type="button" aria-expanded={relier?.tirelireId === id && relier.rattacher} onclick={() => ouvrirRelier(id, true)}>Les rattacher</button>
            {:else if a.reason === 'no-category'}
              <p style="margin:2px 0">Aucune dépense n’est rattachée à cette tirelire : aucune catégorie ne lui est reliée. Si elle sert à épargner ou à alimenter un virement, rien n’est à faire.</p>
              {@render boutonRelier(id)}
            {:else}
              <p style="margin:2px 0">Rien n’a été dépensé sur ces périodes.</p>
            {/if}
          </div>
        {/if}
        {#if openKey === keyOf(l)}
          {#if r.nature === 'expense' && l.verdict !== 'none-classified' && r.periods.length > 1}
            <BarresParPeriode nom="Dépensé, « {r.name} », par période" series={[{ nom: 'Dépensé', motif: 'plein' }]} groupes={r.periods.map((p) => ({ cle: p.key, label: p.label, montants: [p.spent] }))} />
          {/if}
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
            {@const offre = readAdoption(app.ledger, l, aAjuster.proposals, app.asOf)}
            <div class="actions" style="margin:8px 0 0">
              <span class="small">Montant par période suggéré (moyenne + 5 %, arrondie) : <strong class="num">{money(l.suggestion)}</strong></span>
              {#if offre?.kind === 'adopt'}
                <button class="btn small primary" onclick={() => adopt(r)}>Adopter</button>
              {:else if offre?.kind === 'proposal'}
                <button class="btn small primary" onclick={() => choisirGroupe('ajuster', proposalKey(offre.proposal.subject))}>Voir la proposition</button>
              {/if}
            </div>
            {#if offre?.kind === 'refused'}<p class="small muted" style="margin:4px 0 0">{offre.message}</p>{/if}
          {/if}
          {#if isTirelireLine(r) && l.attachment?.reason !== 'no-category'}
            <div class="actions" style="margin:8px 0 0">{@render boutonRelier(r.tirelireId!)}</div>
          {/if}
        {/if}
        {#if isTirelireLine(r)}
          {#if relie?.tirelireId === r.tirelireId}<p class="small saved" role="status" style="margin:4px 0">{relie!.message}</p>{/if}
          {#if relier && relier.tirelireId === r.tirelireId}
            {@const p = relier}
            {#key p}
              <RelierCategories {...p} onfermer={fermerRelier} />
            {/key}
          {/if}
        {/if}
      </div>
    {:else}
      <div class="muted" style="padding:16px">Aucune dépense classée sur ces périodes.</div>
    {/each}
  </div>

  <TirelireParPeriode {periods} />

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
              {r.fromOutside ? `${money(r.fromOutside)} venus d’ailleurs` : ''}{r.fromOutside && r.fromInside ? ' · ' : ''}{r.fromInside ? `${money(r.fromInside)} déjà à vous` : ''}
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
      {#each chargesVariables as c (c.needId)}
        <div class="row">
          <div class="label">{c.name}<span class="sub">sur douze mois : {c.bills} facture{c.bills > 1 ? 's' : ''} · prévu {money(c.planned)}{c.annualTotal !== null ? ` · ${money(c.annualTotal)} déclarés par an` : ''}</span></div>
          <div class="num {c.variance > 0 ? 'neg' : ''}">{money(c.paid)} ({c.variance === 0 ? 'aucun écart' : `${c.variance > 0 ? '+' : ''}${money(c.variance)}`})</div>
        </div>
      {/each}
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
    <div class="empty">Avec des opérations, importées ou saisies, le Bilan ajoutera ici ce qui a été dépensé{ouverture.budgetStarted ? ', face à ce budget' : ''}.</div>
  {/if}
{/if}

<style>
  .entree-rapport { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; min-height: 44px; text-align: left; cursor: pointer; }
  .entree-rapport .sub { display: block; }
  /* La barre d'une sous-catégorie part du même bord que celle d'une catégorie principale : une même longueur dit partout le même montant. */
  .barre-de-ligne { margin-left: calc(-1 * min(var(--crans, 0), 3) * 20px); }
</style>
