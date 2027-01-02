<!--
  La carte d'une tirelire (#361, #369) : son nom, ce qui y est déjà mis de côté, son reliquat ; ses
  besoins, chacun avec les champs de son genre, corrigés sur place ; l'ajout d'un besoin ; le
  prélèvement attendu d'une échéance. Écrite une fois : l'assistant la montre par genre de besoin, l'écran
  Tirelires avec tous les besoins de la tirelire. Ce que l'écran y ajoute lui est donné en fragments
  (`enTete`, `parBesoin`, `apresBesoin`, `pied`) ; la carte ne sait pas où elle est.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { bufferPart, divideCents, isOnce, monthsOf, flowRemovalQuestionText, needQuestionText, removalQuestionText, tirelireQuestionText, tirelireRemovalQuestionText, onceReadingOf, openingTotal, todayISO, validityState, type Cents, type Need, type NeedKind, type Tirelire } from '@tirelire/core';
  import { money, centsToInput, validityBadge, validityLabel } from './format';
  import { montantAide } from './aides';
  import EnTeteDesBesoins from './EnTeteDesBesoins.svelte';
  import QuestionPasse from './QuestionPasse.svelte';
  import { reponsesDeCorrection, reponsesDeReport, reponsesDeRetrait } from './reponsesPasse';
  import { onDestroy } from 'svelte';
  import type { SectionTirelires } from './sectionTirelires.svelte';

  let {
    s,
    t,
    besoins,
    reliquat = false,
    ajoutBesoin = false,
    entetes = false,
    confirmer = false,
    editing = false,
    alerte = false,
    sansBesoin,
    enTete,
    parBesoin,
    apresBesoin,
    pied,
  }: {
    s: SectionTirelires;
    t: Tirelire;
    besoins: Need[];
    /** Montrer le choix de garder ce qui n'a pas été dépensé. */
    reliquat?: boolean;
    /** Montrer le formulaire d'ajout d'un besoin. */
    ajoutBesoin?: boolean;
    /** Chaque genre de besoin porte son en-tête de colonnes dans la carte (la carte mêle les genres). */
    entetes?: boolean;
    /** Demander confirmation avant de retirer une tirelire ou un besoin (un écran qui écrit dans le projet). */
    confirmer?: boolean;
    editing?: boolean;
    alerte?: boolean;
    /** Ce qu'on écrit quand la carte n'a aucun besoin à montrer. */
    sansBesoin?: string;
    enTete?: Snippet<[Tirelire]>;
    parBesoin?: Snippet<[Need]>;
    apresBesoin?: Snippet<[Need]>;
    pied?: Snippet<[Tirelire]>;
  } = $props();

  const perPeriod = (amount: Cents, months: number) => divideCents(amount, Math.max(1, months));
  const ORDRE: NeedKind[] = ['recurring', 'dueDate', 'buffer', 'goal', 'payout'];
  const groupes = $derived(ORDRE.map((kind) => ({ kind, lignes: besoins.filter((n) => n.kind === kind) })).filter((g) => g.lignes.length > 0));
  /** Les échéances dont la carte règle le prélèvement : la première de celles qui se répètent, pour la tirelire, et chaque dépense unique, pour elle-même (#592). */
  const aPrelever = $derived([...besoins.filter((n) => n.kind === 'dueDate' && !isOnce(n)).slice(0, 1), ...besoins.filter(isOnce)]);
  /** Quitter l'écran ou l'étape sans répondre n'écrit rien, et la question ne reste pas (#591). */
  onDestroy(() => {
    besoins.forEach((n) => s.abandonner(n.id));
    s.abandonnerReport(t.id);
  });

  const retirerTirelire = () => {
    // Quand elle change le passé d'un flux, la question remplace la confirmation (#721).
    if (!s.demanderSuppression(t) && (!confirmer || confirm(`Supprimer la tirelire « ${t.name} » et ses objectifs ?`))) s.removeTirelire(t);
  };
  const retirerBesoin = (n: Need) => {
    // Un besoin qui a un passé pose sa question sous sa ligne, à la place de la confirmation (#677).
    if (!s.demanderRetrait(n) && (!confirmer || confirm('Supprimer cet objectif ?'))) s.removeNeed(n);
  };
</script>

{#snippet quoi(n: Need, seul: string)}
  <!-- Un besoin qui porte son nom le montre, modifiable : c'est un besoin de la tirelire (D28). -->
  {#if n.name !== undefined}
    <input class="besoin" value={n.name} aria-label="Nom de l’objectif" onchange={(e) => s.editNeedOwnName(n, e.currentTarget.value)} />
  {:else}
    <span class="quoi muted small">{seul}</span>
  {/if}
{/snippet}

{#snippet question(n: Need)}
  {@const q = s.questionDe(n)}
  {@const retrait = s.questionDeRetrait(n)}
  {#if retrait}
    <div class="suite"><QuestionPasse texte={removalQuestionText(retrait)} reponses={reponsesDeRetrait(retrait, (r) => s.repondreAuRetrait(n, r))} annuler={() => s.abandonner(n.id)} /></div>
  {:else if q}
    <div class="suite"><QuestionPasse texte={needQuestionText(q)} reponses={reponsesDeCorrection(q, (r) => s.repondre(n, r))} annuler={() => s.abandonner(n.id)} /></div>
  {/if}
{/snippet}

{#snippet suiteBesoin(n: Need)}
  {#if besoins.length > 1}
    <button class="btn small danger" title="Retirer cet objectif" onclick={() => retirerBesoin(n)}>×</button>
  {:else}
    <span></span>
  {/if}
  {#if validityLabel(n)}
    <!-- Une ligne que l'exemple borne le dit, avec sa date : deux versions d'un besoin sont deux lignes (D51). -->
    <p class="muted small suite">
      {#if validityBadge(n, s.asOf)}<span class="pill dim">{validityBadge(n, s.asOf)}</span> {/if}{validityLabel(n)}
    </p>
  {/if}
  {@render question(n)}
  {#if parBesoin}<div class="suite par-besoin">{@render parBesoin(n)}</div>{/if}
{/snippet}

<div class="card tirelire" class:editing class:warn={alerte}>
  <!-- La tirelire : son nom, ce qui y est déjà mis de côté, son reliquat ; ses besoins suivent. -->
  <div class="ligne-tirelire">
    <input class="nom" value={t.name} aria-label="Nom de la tirelire" onchange={(e) => s.editTirelireName(t, e.currentTarget.value)} />
    <label class="deja small">Déjà de côté
      {#if s.soldeSurPlusieursComptes(t)}
        <!-- Sur plusieurs comptes, la somme se lit ici et se modifie par le formulaire de la tirelire (#483, point 4). -->
        <input class="mt" value={centsToInput(openingTotal(t))} readonly aria-describedby={`plusieurs-${t.id}`} />
      {:else}
        <input class="mt" value={centsToInput(openingTotal(t))} inputmode="decimal" onchange={(e) => s.editOpeningBalance(t, e.currentTarget.value)} />
      {/if}
    </label>
    {#if reliquat}
      <label class="garde small" title="Garder ce qui n’a pas été dépensé en fin de période">
        <input type="checkbox" checked={s.gardeAffichee(t)} onchange={(e) => s.editRollover(t, e.currentTarget.checked)} /> garder
      </label>
    {/if}
    <button class="btn small danger" title="Retirer cette tirelire" onclick={retirerTirelire}>×</button>
  </div>
  {#if s.reportAVenir(t)}<p class="muted small">{s.reportAVenir(t)}</p>{/if}
  {#if s.questionDeSuppression(t)}
    <QuestionPasse texte={tirelireRemovalQuestionText(s.questionDeSuppression(t)!)} reponses={reponsesDeRetrait({}, (r) => s.removeTirelire(t, r))} annuler={() => s.abandonnerReport(t.id)} />
  {/if}
  {#if s.questionDuReport(t)}
    <QuestionPasse texte={tirelireQuestionText(s.questionDuReport(t)!)} reponses={reponsesDeReport(s.questionDuReport(t)!, (r) => s.repondreAuReport(t, r))} annuler={() => s.abandonnerReport(t.id)} />
  {/if}
  {#if s.soldeSurPlusieursComptes(t)}
    <p class="muted small" id={`plusieurs-${t.id}`}>Déjà de côté sur plusieurs comptes : il se modifie par le formulaire de la tirelire, dans l’écran Tirelires (« Modifier »).</p>
  {/if}
  {#if enTete}{@render enTete(t)}{/if}
  {#each groupes as { kind, lignes } (kind)}
    {#if entetes}<EnTeteDesBesoins {kind} />{/if}
    {#each lignes as n (n.id)}
      {#if kind === 'recurring'}
        <div class="ligne ligne-courant" data-besoin={n.id}>
          {@render quoi(n, 'Par période')}
          <input class="mt" value={centsToInput(s.vu(n).amount ?? 0)} inputmode="decimal" aria-label="Par période" onchange={(e) => s.editNeedAmount(n, e.currentTarget.value)} />
          <span class="vide"></span>
          {@render suiteBesoin(n)}
        </div>
      {:else if kind === 'dueDate'}
        {@const unique = onceReadingOf(n)}
        <div class="ligne ligne-echeance" data-besoin={n.id}>
          {@render quoi(n, 'La facture')}
          <input class="mt" value={centsToInput(s.vu(n).amount ?? 0)} inputmode="decimal" aria-label="Montant" onchange={(e) => s.editNeedAmount(n, e.currentTarget.value)} />
          <input class="date" type="date" value={s.vu(n).periodicity?.anchorDate ?? todayISO()} aria-label={isOnce(n) ? 'Date de la dépense' : 'Prochaine échéance'} onchange={(e) => { s.editNeedDueDate(n, e.currentTarget.value); if (s.refusDuBesoin[n.id]) e.currentTarget.value = n.periodicity?.anchorDate ?? ''; }} />
          {@render suiteBesoin(n)}
          {#if s.refusDuBesoin[n.id]}<div class="err suite" role="alert">{s.refusDuBesoin[n.id]}</div>{/if}
          <p class="muted small suite">
            {#if unique}
            {money(unique.perPeriod)} à mettre de côté par période, sur {unique.periods} période{unique.periods > 1 ? 's' : ''}.
            {#if s.aUnPasse(n)}Changer son montant ou sa date refait sa répartition depuis le début.{/if}
            {:else}
            {money(perPeriod(n.amount ?? 0, n.periodicity ? monthsOf(n.periodicity) : 12))} à mettre de côté par période{s.totalDeLAnnee(n) !== undefined ? ` · factures variables, ${money(s.totalDeLAnnee(n)!)} par an` : ''}.
            {/if}
          </p>
        </div>
      {:else if kind === 'goal'}
        <div class="ligne ligne-epargne" data-besoin={n.id}>
          {@render quoi(n, 'Par période, et la cible')}
          <input class="mt" value={centsToInput(s.vu(n).monthlyAmount ?? 0)} inputmode="decimal" aria-label="Par période" onchange={(e) => s.editNeedAmount(n, e.currentTarget.value)} />
          <input class="mt" value={s.vu(n).amount ? centsToInput(s.vu(n).amount) : ''} inputmode="decimal" placeholder="cible" aria-label="Cible" onchange={(e) => s.editNeedTarget(n, e.currentTarget.value)} />
          {@render suiteBesoin(n)}
        </div>
      {:else if kind === 'buffer'}
        {@const couvertes = s.chargesCouvertes(n)}
        {@const etat = validityState(n, s.asOf)}
        <div class="ligne ligne-courant">
          {@render quoi(n, 'Matelas')}
          <input class="mt" value={centsToInput(s.vu(n).amount ?? 0)} inputmode="decimal" aria-label="Pour l’année" onchange={(e) => s.editNeedAmount(n, e.currentTarget.value)} />
          <span class="vide"></span>
          {@render suiteBesoin(n)}
          {#if s.refusDuBesoin[n.id]}<div class="err suite" role="alert">{s.refusDuBesoin[n.id]}</div>{/if}
          <p class="muted small suite" data-matelas={n.id}>
            {#if !entetes}Pour l’année. {/if}{n.monthlyAmount === 0 ? 'Sa part est arrêtée : il ne demande plus rien.' : `${money(bufferPart(s.vu(n).amount ?? 0))} à mettre de côté par période.`}
            {#if couvertes.length}<br />{etat === 'upcoming' ? 'Couvrira' : etat === 'closed' ? 'Couvrait' : 'Couvre'} : {couvertes.map((c) => `${c.name} (${c.kind === 'dueDate' ? 'échéance' : 'charge fixe'})`).join(', ')}.{:else if etat !== 'closed'}<br />Ne couvre encore aucune charge : une charge fixe s’y rattache depuis Flux prévus.{/if}
          </p>
        </div>
      {:else}
        <div class="ligne ligne-echeance" data-besoin={n.id}>
          {@render quoi(n, 'La réserve')}
          <input class="mt" value={centsToInput(s.vu(n).amount ?? 0)} inputmode="decimal" aria-label="Montant à reverser" onchange={(e) => s.editNeedAmount(n, e.currentTarget.value)} />
          <input class="date" type="date" value={s.vu(n).periodicity?.anchorDate ?? todayISO()} aria-label="Depuis le" onchange={(e) => s.editNeedDueDate(n, e.currentTarget.value)} />
          {@render suiteBesoin(n)}
        </div>
      {/if}
      {#if apresBesoin}{@render apresBesoin(n)}{/if}
    {/each}
  {/each}
  {#if besoins.length === 0 && sansBesoin}
    <div class="sub" style="padding-left:8px">{sansBesoin}</div>
  {/if}
  {#if ajoutBesoin}
    <!-- Un besoin de plus sur cette tirelire (D28) : un nom et un montant par période. -->
    <form class="ajout-besoin" onsubmit={(e) => { e.preventDefault(); s.addNeedTo(t); }}>
      <input class="besoin-nom" aria-label="Nom de l’objectif à ajouter" value={s.saisieDuBesoin(t).name} placeholder={s.aideBesoinAjoute?.name} oninput={(e) => (s.ajoutBesoin[t.id] = { ...s.saisieDuBesoin(t), name: e.currentTarget.value })} />
      <input class="mt" aria-label="Montant par période de l’objectif à ajouter" inputmode="decimal" value={s.saisieDuBesoin(t).amount} placeholder={s.aideBesoinAjoute ? montantAide(s.aideBesoinAjoute.amount) : undefined} oninput={(e) => (s.ajoutBesoin[t.id] = { ...s.saisieDuBesoin(t), amount: e.currentTarget.value })} />
      <button class="btn small" type="submit">Ajouter un objectif</button>
      {#if s.saisieDuBesoin(t).error}<div class="err">{s.saisieDuBesoin(t).error}</div>{/if}
    </form>
  {/if}
  {#each aPrelever as n (n.id)}
    {@const siens = s.prelevementsDuBesoin(n)}
    <!-- L'étape dit, pour chaque échéance, si un prélèvement y est attendu (D40). -->
    <label class="prelevement small">
      <input type="checkbox" checked={s.prelevementAffiche(n)} onchange={(e) => s.editPrelevement(t, n, e.currentTarget.checked)} />
      {#if aPrelever.length > 1}{n.name ?? t.name} — {/if}
      {#if siens.length}
        Prélèvement attendu : {#each siens as f, i (f.id)}{i ? ', ' : ''}« {f.name} », {money(Math.abs(f.amount))} sur {s.nomDuCompte(f.accountId)}{/each}
      {:else}
        Aucun prélèvement attendu
      {/if}
    </label>
    {#if s.questionDuPrelevement(n)}
      <QuestionPasse texte={flowRemovalQuestionText(s.questionDuPrelevement(n)!)} reponses={reponsesDeRetrait({}, (r) => s.editPrelevement(t, n, false, r))} annuler={() => s.abandonner(n.id)} />
    {/if}
  {/each}
  {#if pied}{@render pied(t)}{/if}
</div>
