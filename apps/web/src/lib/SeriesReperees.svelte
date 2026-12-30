<!--
  « Séries repérées » (#458) : dans « À ajuster », au Bilan (#473), les séries que le cœur repère dans l'historique importé
  (`readDetectedSeries`), lues une par une. Le bloc est fermé à l'arrivée (I4) ; son bouton ouvre la
  liste (I5 : l'onglet Bilan, « À ajuster », puis ce bouton). Chaque série se garde ou se modifie par le panneau de
  #457 (`PanneauFlux`), le même, monté sous sa ligne ; elle s'écarte le temps de la session, sans rien
  enregistrer (`seriesEcartees`). Le cœur calcule — la liste, l'ordre, l'exclusion, la profondeur —,
  le bloc affiche (D89). Rien ne s'écrit avant le bouton primaire du panneau (I10).

  Les séries arrêtées (#532) ne se proposent pas comme des flux en cours : le bloc ne les compte pas, et
  leur liste, à part, ne s'ouvre qu'à la demande (I4). Leurs gestes sont les mêmes ; gardée, une série
  arrêtée donne un flux clos à la date de fin que le cœur lui donne (`activeTo`, D50).
-->
<script lang="ts">
  import { alive, nextOccurrence, readDetectedSeries, seriesKey, shownLabel, type DetectedSeries, type SeriesDeviation, type Id, type Patch, type PlannedFlow, type SeriesRhythm } from '@tirelire/core';
  import { app } from './state.svelte';
  import { money, periodicityLabel, shortDate } from './format';
  import { seriesEcartees, seriesProposees } from './seriesEcartees.svelte';
  import PanneauFlux from './PanneauFlux.svelte';
  import { revealedEntier } from './actions';

  /** `onouvrir` : un panneau s'ouvre ici ; l'écran ferme celui des autres blocs, un seul s'ouvrant à la fois (point 8). */
  let { onouvrir }: { onouvrir?: () => void } = $props();

  /** Une tranche de la liste des séries, et de celle des opérations d'une série (points 5 et 6). */
  const TRANCHE = 12;

  const lecture = $derived(readDetectedSeries(app.ledger, app.asOf));
  const ecartees = $derived(new Set(seriesEcartees.cles));
  const proposees = $derived(seriesProposees(lecture.series));
  const arretees = $derived(lecture.stopped.filter((s) => !ecartees.has(seriesKey(s))));
  // Les séries écartées qui seraient encore proposées, en cours ou arrêtées : celles dont les opérations n'ont pas changé.
  const nbEcartees = $derived(lecture.series.length + lecture.stopped.length - proposees.length - arretees.length);

  let ouverte = $state(false);
  let vues = $state(TRANCHE);
  /** La liste des séries arrêtées, ouverte à la demande seulement (#532, point 2). */
  let ouverteArretees = $state(false);
  let vuesArretees = $state(TRANCHE);
  /** Les séries dont les opérations sont dépliées, et combien de leurs opérations se voient. */
  let operationsVues = $state<Record<string, number>>({});
  /** Le seul panneau ouvert sur l'écran (point 8) : sa série, son titre figé, et s'il s'ouvre en correction. */
  let panneau = $state<{ cle: string; ids: Id[]; titre: string; corriger: boolean } | undefined>(undefined);
  let messageEnregistre = $state('');

  const tirelires = $derived(alive(app.ledger.tirelires));
  const categories = $derived(alive(app.ledger.categories));
  const noms = $derived({ tirelires, categories, retirees: app.ledger.tirelires.filter((t) => t.deletedAt) });
  const compteDe = (id: Id | undefined) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';

  const MOTS: Record<SeriesRhythm, string> = { weekly: 'hebdomadaires', monthly: 'mensuelles', quarterly: 'trimestrielles', yearly: 'annuelles' };
  function enumerer(mots: string[]): string {
    return mots.length > 1 ? `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}` : (mots[0] ?? '');
  }
  const profondeur = $derived.by(() => {
    const { first, tooShortFor } = lecture;
    if (!first || !tooShortFor.length) return '';
    const depuis = `Votre historique importé remonte au ${shortDate(first)}`;
    if (tooShortFor.length === 4) return `${depuis} : il est trop court pour repérer une série, quel qu’en soit le rythme. Importez des relevés plus anciens pour qu’elles se repèrent.`;
    return `${depuis} : il est trop court pour repérer les séries ${enumerer(tooShortFor.map((r) => MOTS[r]))}. Importez des relevés plus anciens pour qu’elles se repèrent.`;
  });

  const combien = $derived(proposees.length === 0 ? 'Aucune série proposée' : proposees.length === 1 ? '1 série proposée' : `${proposees.length} séries proposées`);

  function genre(f: PlannedFlow): string {
    if (f.kind === 'transfer') return `Ordre permanent vers « ${compteDe(f.counterpartAccountId)} »`;
    return f.kind === 'income' ? 'Revenu' : 'Charge fixe';
  }
  function montant(f: PlannedFlow): string {
    return f.variable ? `variable : ${money(f.amount)} en moyenne, à ${f.amountTolerance?.pct ?? 0} % près` : `fixe : ${money(f.amount)}`;
  }

  /** Un écart isolé, tel que le cœur le rend (#953) : ce qui est tombé, au lieu de ce qui était attendu. */
  function ecart({ operation: o, expectedDate, usualAmount }: SeriesDeviation): string {
    const somme = (c: number) => money(Math.abs(c));
    if (usualAmount === undefined) return `Écart : le ${shortDate(o.date)}, au lieu du ${shortDate(expectedDate!)}`;
    return `Écart : ${somme(o.amount)} le ${shortDate(o.date)}, au lieu de ${somme(usualAmount)}${expectedDate ? ` le ${shortDate(expectedDate)}` : ''}`;
  }

  function basculerOperations(cle: string) {
    const { [cle]: vu, ...reste } = operationsVues;
    operationsVues = vu === undefined ? { ...operationsVues, [cle]: TRANCHE } : reste;
  }

  function ouvrirPanneau(s: DetectedSeries, corriger: boolean) {
    const cle = seriesKey(s);
    messageEnregistre = '';
    if (panneau?.cle === cle && panneau.corriger === corriger) {
      panneau = undefined;
      return;
    }
    // En ouvrir un ferme celui qui l'était, sans rien écrire (point 8).
    panneau = { cle, ids: s.operations.map((o) => o.id), titre: `${corriger ? 'Modifier puis garder' : 'Garder'} la série « ${s.flow.name} »`, corriger };
    onouvrir?.();
  }
  /** L'écran ferme le panneau quand un autre bloc ouvre le sien, sans rien écrire. */
  export function fermerPanneau(): void {
    panneau = undefined;
  }

  function ecarter(s: DetectedSeries) {
    const cle = seriesKey(s);
    if (panneau?.cle === cle) panneau = undefined;
    seriesEcartees.cles = [...seriesEcartees.cles, cle];
  }
  function remettre() {
    seriesEcartees.cles = [];
  }

  /**
   * Le flux et ses reprises s'écrivent dans le même geste (#456, point 8 ; #457, point 9), puis le projet
   * se relit, même sans reprise : la série sort aussitôt de la liste (point 9).
   */
  function ecrireFlux(r: { flow: PlannedFlow; patch: Patch }) {
    if (!app.applyEcriture({ ...r.patch, plannedFlows: [r.flow] })) return;
    const n = r.patch.operations.length;
    messageEnregistre = `Flux prévu « ${r.flow.name} » enregistré · il rapproche ${n} opération${n > 1 ? 's' : ''}.`;
    panneau = undefined;
  }
</script>

{#snippet liste(series: DetectedSeries[], n: number, plus: () => void)}
  {#each series.slice(0, n) as s (seriesKey(s))}
    {@const cle = seriesKey(s)}
    {@const f = s.flow}
    {@const derniere = s.operations[s.operations.length - 1]!}
    {@const arretee = !!f.activeTo}
    <div class="serie" class:arretee data-serie={cle}>
      <div class="row">
        <div class="label">{f.name}
          <span class="sub">{genre(f)} · sur « {compteDe(f.accountId)} »</span>
          <span class="sub">{periodicityLabel(f.periodicity)} · {montant(f)}</span>
          {#if arretee}
            <span class="sub">arrêtée · {s.operations.length} opérations · dernière le {shortDate(derniere.date)}</span>
          {:else}
            <span class="sub">{s.operations.length} opérations · dernière le {shortDate(derniere.date)} · prochaine le {shortDate(nextOccurrence(f.periodicity, app.asOf))}</span>
          {/if}
          {#each s.deviations as d (d.operation.id)}
            <span class="sub ecart">{ecart(d)}</span>
          {/each}
        </div>
        <div class="num {f.amount > 0 ? 'pos' : ''}">{money(f.amount)}</div>
      </div>
      <div class="actions" style="margin:4px 0 0">
        <button class="btn small primary garder" type="button" onclick={() => ouvrirPanneau(s, false)}>Garder</button>
        <button class="btn small modifier" type="button" onclick={() => ouvrirPanneau(s, true)}>Modifier</button>
        <button class="btn small voir-operations" type="button" aria-expanded={operationsVues[cle] !== undefined} onclick={() => basculerOperations(cle)}>
          {operationsVues[cle] !== undefined ? 'Masquer les opérations' : `Ses opérations (${s.operations.length})`}
        </button>
        <button class="btn small ecarter" type="button" onclick={() => ecarter(s)}>Écarter</button>
      </div>
      {#if operationsVues[cle] !== undefined}
        {@const nb = operationsVues[cle]!}
        <div class="operations-serie">
          {#each s.operations.slice(0, nb) as o (o.id)}
            <div class="row operation-serie">
              <div class="label">{shownLabel(o)}<span class="sub">{shortDate(o.date)}</span></div>
              <div class="num {o.amount > 0 ? 'pos' : ''}">{money(o.amount)}</div>
            </div>
          {/each}
          {#if s.operations.length > nb}
            <div class="row">
              <div class="label sub">{nb} affichée(s) sur {s.operations.length}</div>
              <button class="btn small" type="button" onclick={() => (operationsVues = { ...operationsVues, [cle]: nb + TRANCHE })}>Afficher {Math.min(TRANCHE, s.operations.length - nb)} de plus</button>
            </div>
          {/if}
        </div>
      {/if}
      {#if panneau?.cle === cle}
        {#key panneau}
          <div use:revealedEntier>
            <PanneauFlux titre={panneau.titre} ids={panneau.ids} {noms} corriger={panneau.corriger} activeTo={f.activeTo} onenregistrer={ecrireFlux} onfermer={() => (panneau = undefined)} />
          </div>
        {/key}
      {/if}
    </div>
  {/each}
  {#if series.length > n}
    <div class="row">
      <div class="label sub">{n} série(s) affichée(s) sur {series.length}</div>
      <button class="btn small" type="button" onclick={plus}>Afficher {Math.min(TRANCHE, series.length - n)} de plus</button>
    </div>
  {/if}
{/snippet}

<div class="card series-reperees">
  <h2 style="margin-top:0">Séries repérées</h2>
  <p class="small" style="margin:4px 0">
    Des opérations importées qui reviennent au même libellé, au même rythme. En garder une en fait un flux prévu ; rien ne s’enregistre ni ne compte avant.
  </p>
  <p class="small combien" style="margin:4px 0">{combien}{nbEcartees ? ` · ${nbEcartees} écartée${nbEcartees > 1 ? 's' : ''}` : ''}.</p>
  {#if profondeur}<p class="small profondeur" style="margin:4px 0">{profondeur}</p>{/if}
  {#if messageEnregistre}<p class="small saved enregistre" role="status" style="margin:4px 0">{messageEnregistre}</p>{/if}
  <div class="actions" style="margin:6px 0 0">
    {#if proposees.length}
      <button class="btn small ouvrir-series" type="button" aria-expanded={ouverte} onclick={() => (ouverte = !ouverte)}>
        {ouverte ? 'Masquer les séries' : `Voir les séries (${proposees.length})`}
      </button>
    {/if}
    {#if arretees.length}
      <button class="btn small ouvrir-arretees" type="button" aria-expanded={ouverteArretees} onclick={() => (ouverteArretees = !ouverteArretees)}>
        {ouverteArretees ? 'Masquer les séries arrêtées' : `Voir les séries arrêtées (${arretees.length})`}
      </button>
    {/if}
    {#if nbEcartees}
      <button class="btn small remettre" type="button" onclick={remettre}>Remettre les séries écartées ({nbEcartees})</button>
    {/if}
  </div>

  {#if ouverte && proposees.length}
    <div class="liste-series">
      {@render liste(proposees, vues, () => (vues += TRANCHE))}
    </div>
  {/if}
  {#if ouverteArretees && arretees.length}
    <div class="liste-series-arretees">
      <h3 style="margin:8px 0 2px; font-size:15px">Séries arrêtées</h3>
      <p class="small" style="margin:4px 0">Leurs dernières occurrences attendues manquent : elles ne courent plus. En garder une en fait un flux clos à sa dernière occurrence.</p>
      {@render liste(arretees, vuesArretees, () => (vuesArretees += TRANCHE))}
    </div>
  {/if}
</div>

<style>
  .serie { border-top: 1px solid var(--line, #ddd); padding: 6px 0; }
  .serie .label { min-width: 0; overflow-wrap: anywhere; }
  .serie .sub { display: block; }
  .operations-serie { margin: 4px 0 0 8px; }
</style>
