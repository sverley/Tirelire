<!--
  La section Revenus et charges fixes (#364), pour un genre : le texte qui l'explique, les lignes de
  ses flux sous leur en-tête de colonnes, corrigées sur place — nom, montant, jour ou date de la
  première occurrence, « Tous les », unité, compte quand plus d'un compte est ouvert —, avec ce
  qu'elles disent dessous (prochaine occurrence, dates de validité, D51 ; pour un revenu qui saute des mois, s'il
  se répartit sur l'année et où son argent attend, #587 ; pour un revenu saisonnier, son total de l'année et ses mois,
  corrigés là, sans date, #626) ; la question qui précède une correction qui changerait le passé (#676), ou une suppression qui l'effacerait (#682) ; leur retrait ; les
  raccourcis de l'exemple (D46) ; le formulaire d'ajout et ses aides (#214). Écrite une fois ; l'endroit
  qui l'emploie donne la section (où elle écrit) et ce qu'il garde en propre : si le texte et le titre
  sont affichés (l'assistant) ou non (l'écran, qui replie le texte), les lignes qu'il montre (`ranger`),
  les gestes de la ligne à la place du « × » (`actions`) et ce qui la suit (`apresLigne`), si la ligne
  dit ses champs avancés (`detailAvance`, D59), et si le formulaire d'ajout est toujours là
  (l'assistant) ou ouvert à la demande (un écran).
-->
<script lang="ts">
  import OrigineDesRaccourcis from './OrigineDesRaccourcis.svelte';
  import { onDestroy, type Snippet } from 'svelte';
  import { exceptMonths, flowQuestionText, flowRemovalQuestionText, isOnce, longDate, nextOccurrence, parseDate, type PlannedFlow, type SeasonRow, type SpreadReading, type SpreadStep } from '@tirelire/core';
  import { UNITS, centsToInput, money, placementLisible, shortDate, validityBadge, validityLabel } from './format';
  import ChampMois from './ChampMois.svelte';
  import FormulaireFlux from './FormulaireFlux.svelte';
  import QuestionPasse from './QuestionPasse.svelte';
  import { reponsesDeCorrection, reponsesDeRetrait } from './reponsesPasse';
  import { GENRES_DE_FLUX, type GenreDeFlux, type SectionRevenusCharges } from './sectionRevenusCharges.svelte';

  let {
    s,
    genre,
    explication = true,
    titre = true,
    formulaire = true,
    detailAvance = false,
    enEdition,
    ranger,
    actions,
    apresLigne,
    apresRetrait,
  }: {
    s: SectionRevenusCharges;
    genre: GenreDeFlux;
    /** Le texte qui explique le genre, affiché : l'endroit qui le replie le montre lui-même. */
    explication?: boolean;
    /** Le titre des lignes : l'endroit qui a le sien le retire d'ici. */
    titre?: boolean;
    /** Le formulaire d'ajout sous les lignes : l'endroit qui l'ouvre à la demande le retire d'ici. */
    formulaire?: boolean;
    /** La ligne dit ses champs avancés que l'endroit montre (D59) : montant variable, verrouillage. */
    detailAvance?: boolean;
    /** Le flux dont l'endroit ouvre un panneau sous sa ligne. */
    enEdition?: string | undefined;
    /** Les lignes que l'endroit montre, dans l'ordre de la destination. À défaut, toutes. */
    ranger?: (genre: GenreDeFlux) => PlannedFlow[];
    /** Les gestes de la ligne, à la place du « × » de la section. */
    actions?: Snippet<[PlannedFlow]>;
    apresLigne?: Snippet<[PlannedFlow]>;
    /** Un flux vient d'être arrêté ou supprimé par la réponse à sa question : l'endroit ferme ce qu'il ouvrait sur lui. */
    apresRetrait?: (f: PlannedFlow) => void;
  } = $props();

  const g = $derived(GENRES_DE_FLUX[genre]);
  const lignes = $derived(ranger?.(genre) ?? s.deGenre(genre));
  /** Quitter l'écran ou l'étape sans répondre n'écrit rien, et la question ne reste pas (#676). */
  onDestroy(() => lignes.forEach((f) => s.abandonner(f.id)));
  /** Le compte se choisit dès qu'il y en a un autre à choisir : une ligne qui désigne encore un compte clos le montre aussi (#12). */
  const avecCompte = $derived(s.comptesOuverts.length > 1 || lignes.some((f) => s.comptesDeLaLigne(f).length > 1));
  const restants = $derived(s.restants(genre));
  /** Ce que la ligne dit de ses champs avancés, là où l'endroit les montre (D59). */
  const avance = (f: PlannedFlow) => [f.variable ? 'montant variable' : '', f.action?.state === 'lock' ? 'verrouille les opérations reprises' : ''].filter(Boolean).join(' · ');
  /** Ce qu'un revenu réparti donne par période, maintenant, puis à chaque changement qui vient. */
  const parPeriode = (steps: SpreadStep[]) => steps.map((e) => `${money(e.perPeriod)} par période${e.from ? ` à partir du ${longDate(e.from)}` : ''}`).join(', puis ');
  /** Les mois d'un revenu saisonnier en cours de correction, et le refus de sa ligne (#626) : rien ne s'écrit avant « Enregistrer les mois ». */
  let moisSaisis = $state<Record<string, number[] | undefined>>({});
  let refusSaison = $state<Record<string, string>>({});
  function corrigerTotal(f: PlannedFlow, champ: HTMLInputElement) {
    refusSaison[f.id] = s.changerTotal(f, champ.value);
    const enregistre = s.flows.find((x) => x.id === f.id);
    champ.value = centsToInput(enregistre ? s.saison(enregistre)?.annualTotal : undefined);
  }
  function enregistrerMois(f: PlannedFlow) {
    refusSaison[f.id] = s.changerMois(f, moisSaisis[f.id]!);
    if (!refusSaison[f.id]) moisSaisis[f.id] = undefined;
  }
  const nomDuCompte = (id: string) => s.accounts.find((a) => a.id === id)?.name ?? '?';
</script>

{#snippet attente(f: PlannedFlow, r: Extract<SpreadReading, { status: 'spread' }>)}
  {#if s.attendEnUnLieu(r.tirelire)}
    <label>L’argent attend sur
      <select onchange={(e) => s.changerCompteDAttente(f, e.currentTarget.value)}>
        <option value="" selected={r.tirelire.placement.length === 0}>Peu importe</option>
        {#each s.comptesDAttente(r.tirelire) as a (a.id)}<option value={a.id} selected={r.tirelire.placement[0]?.accountId === a.id}>{a.name}</option>{/each}
      </select>
    </label>
  {:else}
    <span class="muted">L’argent attend sur : {placementLisible(r.tirelire.placement, nomDuCompte)}</span>
  {/if}
{/snippet}

{#snippet saisonnier(f: PlannedFlow, x: SeasonRow)}
  {@const r = s.repartition(f)}
  <div class="suite small repartition" data-saison={f.id}>
    <span class="muted">Revenu saisonnier : {money(x.annualTotal)} par an, {x.monthsLabel}{r?.status === 'spread' ? ` · ${parPeriode(r.steps)}` : ''}</span>
    {#if r?.status === 'spread'}{@render attente(f, r)}{/if}
  </div>
  <div class="suite small">
    <ChampMois saison mois={moisSaisis[f.id] ?? x.months} poser={(m) => (moisSaisis[f.id] = m)} />
    {#if moisSaisis[f.id]}
      <div class="actions" style="margin:0">
        <button class="btn small primary" type="button" onclick={() => enregistrerMois(f)}>Enregistrer les mois</button>
        <button class="btn small" type="button" onclick={() => { moisSaisis[f.id] = undefined; refusSaison[f.id] = ''; }}>Annuler</button>
      </div>
    {/if}
    {#if refusSaison[f.id]}<div class="err">{refusSaison[f.id]}</div>{/if}
  </div>
{/snippet}

{#snippet repartition(f: PlannedFlow, r: SpreadReading)}
  <div class="suite small repartition">
    {#if r.status === 'elsewhere'}
      <p class="muted" style="margin:0">Mis de côté dans {r.tirelires.map((t) => `« ${t.name} »`).join(', ')}.</p>
    {:else}
      <!-- Refusée ou non, la case dit ce qui est enregistré, ou ce que la question attend. -->
      <label class="check"><input type="checkbox" checked={s.caseRepartie(f)} onchange={(e) => { s.repartir(f, e.currentTarget.checked); e.currentTarget.checked = s.caseRepartie(s.flows.find((x) => x.id === f.id) ?? f); }} /> Le répartir sur l’année</label>
      {#if r.status === 'offered'}
        <span class="muted">Soit {money(r.perPeriod)} par période</span>
      {:else}
        <span class="muted">Réparti : {parPeriode(r.steps)}</span>
        {#if s.comptesOuverts.length > 1}{@render attente(f, r)}{/if}
      {/if}
    {/if}
  </div>
{/snippet}

{#if explication}
  <p class="muted small">
    {g.explication}
  </p>
{/if}

{#if titre}<h3>{g.titre}</h3>{/if}
<div class="tete tete-flux" class:avec-compte={avecCompte} class:avec-actions={!!actions}><span>Quoi ?</span><span class="d">Combien</span><span>Le</span><span>Tous les</span><span>Unité</span>{#if avecCompte}<span>Compte</span>{/if}{#if !actions}<span></span>{/if}</div>
{#each lignes as f (f.id)}
  {@const saison = s.saison(f)}
  {@const v = s.vu(f)}
  {@const q = s.questionDe(f)}
  {@const retrait = s.questionDeRetrait(f)}
  <div class="card ligne ligne-flux" class:avec-compte={avecCompte} class:avec-actions={!!actions} class:editing={enEdition === f.id} data-flux={f.id}>
    <input class="nom" value={f.name} aria-label="Nom" onchange={(e) => s.renommer(f, e.currentTarget.value)} />
    {#if saison}
      <input class="mt" value={centsToInput(saison.annualTotal)} inputmode="decimal" aria-label="Total de l’année" onchange={(e) => corrigerTotal(f, e.currentTarget)} />
      <span class="saison-rythme muted small">par an</span>
    {:else}
    <input class="mt" value={centsToInput(Math.abs(v.amount))} inputmode="decimal" aria-label="Montant" onchange={(e) => s.changerMontant(f, e.currentTarget.value)} />
    {#if v.periodicity.unit === 'month' && v.periodicity.interval === 1}
      <input class="jour" type="number" min="1" max="31" value={parseDate(v.periodicity.anchorDate).d} aria-label="Jour du mois" onchange={(e) => s.changerJour(f, e.currentTarget.value)} />
    {:else}
      <input class="date" type="date" value={v.periodicity.anchorDate} aria-label="Première échéance" onchange={(e) => s.changerDate(f, e.currentTarget.value)} title="Première échéance ; les suivantes en découlent" />
    {/if}
    <input class="jour" type="number" min="1" value={v.periodicity.interval} aria-label="Tous les" onchange={(e) => s.changerRythme(f, 'interval', e.currentTarget.value)} />
    <select class="unite" value={v.periodicity.unit} aria-label="Unité" onchange={(e) => s.changerRythme(f, 'unit', e.currentTarget.value)}>
      {#each Object.entries(UNITS) as [u, l]}<option value={u}>{v.periodicity.interval > 1 ? l.pluriel : l.un}</option>{/each}
    </select>
    {/if}
    {#if avecCompte}
      <select class="cpt" value={v.accountId} aria-label="Compte" onchange={(e) => s.changerCompte(f, e.currentTarget.value)}>
        {#each s.comptesDeLaLigne(f) as a}<option value={a.id}>{a.name}</option>{/each}
      </select>
    {/if}
    {#if actions}
      {@render actions(f)}
    {:else}
      <button class="btn small danger" onclick={() => s.retirer(f)}>×</button>
    {/if}
    {#if retrait}
      <div class="suite"><QuestionPasse texte={flowRemovalQuestionText(retrait)} reponses={reponsesDeRetrait(retrait, (r) => { s.repondreAuRetrait(f, r); apresRetrait?.(f); })} annuler={() => s.abandonner(f.id)} /></div>
    {:else if q}
      <div class="suite"><QuestionPasse texte={flowQuestionText(q)} reponses={reponsesDeCorrection(q, (r) => s.repondre(f, r))} annuler={() => s.abandonner(f.id)} /></div>
    {/if}
    {#if saison}
      {@render saisonnier(f, saison)}
    {:else if isOnce(f)}
      <!-- Sa seule date se dit plus bas, à la place d'une validité (#592). -->
    {:else if v.periodicity.unit !== 'month' || v.periodicity.interval !== 1}
      <p class="muted small suite">Prochaine : {shortDate(nextOccurrence(v.periodicity, s.asOf))}</p>
    {:else if v.periodicity.months}
      <p class="muted small suite">Tous les mois{exceptMonths(v.periodicity)} · prochaine : {shortDate(nextOccurrence(v.periodicity, s.asOf))}</p>
    {/if}
    {#if validityLabel(f)}
      <!-- Une ligne que l'exemple borne le dit, avec sa date : deux versions d'un flux sont deux lignes du même nom (D51). -->
      <p class="muted small suite">
        {#if validityBadge(f, s.asOf)}<span class="pill dim">{validityBadge(f, s.asOf)}</span> {/if}{validityLabel(f)}
      </p>
    {/if}
    {#if !saison && s.repartition(f)}{@render repartition(f, s.repartition(f)!)}{/if}
    {#if detailAvance && avance(f)}
      <p class="muted small suite">{avance(f)}</p>
    {/if}
  </div>
  {@render apresLigne?.(f)}
{/each}
{#if restants.length}
  <p class="eyebrow" style="margin:12px 0 6px">Ajouter en un geste</p>
  <div class="propositions">
    {#each restants as p (p.name)}
      <button class="prop" onclick={() => s.appliquer(p, genre)}>
        <span class="n">+ {p.name}</span><span class="v num">{money(s.montantDuRaccourci(p))}</span>
      </button>
    {/each}
  </div>
  <OrigineDesRaccourcis />
{/if}
{#if formulaire}
  <FormulaireFlux {s} {genre} />
{/if}
