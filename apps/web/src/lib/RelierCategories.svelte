<!--
  Le panneau « Relier une catégorie » et « Les rattacher » d'une tirelire, sous sa ligne de « Ce qui a été
  dépensé » (#623) : les catégories à cocher, ce que deviendront les prochaines opérations, et l'aperçu de ce
  qui serait rattaché. Le cœur dit quelles catégories s'offrent, calcule l'aperçu et compose l'écriture
  (`linkCategories`, D89) ; rien ne s'écrit avant « Valider » (I10).
-->
<script lang="ts">
  import { categoriesToAttach, categoriesToLink, categoryLinkQuestionText, linkCategories, touchedFlowsText, type Id, type PastAnswer } from '@tirelire/core';
  import { app } from './state.svelte';
  import { money, shortDate } from './format';
  import { revealedEntier } from './actions';
  import QuestionPasse from './QuestionPasse.svelte';
  import { reponsesDeLien } from './reponsesPasse';

  /** `rattacher` : ouvert par « Les rattacher », sur les catégories déjà reliées. `titre` et `nom` : figés à l'ouverture (D59). */
  let { tirelireId, nom, titre, rattacher, onfermer }: { tirelireId: Id; nom: string; titre: string; rattacher: boolean; onfermer: (message?: string) => void } = $props();

  const TRANCHE = 12;
  const offertes = $derived(rattacher ? categoriesToAttach(app.ledger, tirelireId) : categoriesToLink(app.ledger));
  /** Ce que l'utilisateur a coché ou décoché ; d'avance, tout est coché pour rattacher, rien pour relier. */
  let choix = $state<Record<Id, boolean>>({});
  let reprendre = $state(true);
  let ouverte = $state(false);
  let vues = $state(TRANCHE);
  let refus = $state<string | undefined>(undefined);
  /** « Valider » a posé la question des flux prévus qui ont un passé (#684) : elle reste jusqu'à sa réponse, ou jusqu'à une autre saisie. */
  let attend = $state(false);

  const cochees = $derived(offertes.filter((c) => choix[c.categoryId] ?? rattacher).map((c) => c.categoryId));
  const lire = (answer?: PastAnswer) => linkCategories(app.ledger, app.asOf, { tirelireId, categoryIds: cochees, past: rattacher || reprendre, answer }, () => app.newId());
  const lien = $derived(cochees.length ? lire() : undefined);
  const apercu = $derived(lien?.ok ? lien : undefined);
  const s = (n: number) => (n > 1 ? 's' : '');

  function valider(e: SubmitEvent) {
    e.preventDefault();
    if (lien?.ok && lien.question) attend = true;
    else ecrire(lien);
  }
  function ecrire(lien: ReturnType<typeof lire> | undefined) {
    attend = false;
    if (!lien) return;
    if (!lien.ok) {
      refus = lien.message;
      return;
    }
    const noms = lien.categories.map((c) => `« ${c.name} »`).join(', ');
    const rattachees = lien.count ? ` ${lien.count} opération${s(lien.count)} rattachée${s(lien.count)}, pour ${money(lien.total)}.` : '';
    const message = `Enregistré : ${noms} ${lien.categories.length > 1 ? 'reliées' : 'reliée'} à la tirelire « ${nom} ».${rattachees}`;
    if (!app.applyEcriture(lien.ecriture)) return;
    // Rien ne s'est écrit quand toutes les opérations à rattacher ont été laissées telles quelles (D100) : l'avis le dit.
    onfermer(lien.count || lien.ecriture.categories?.length ? message : undefined);
  }
</script>

<form class="edit attached relier-categories" onsubmit={valider} onchange={() => (attend = false)} use:revealedEntier>
  <p class="titre-panneau">{titre}</p>
  {#if offertes.length}
    <div class="choix-categories">
      {#each offertes as c (c.categoryId)}
        <label class="choix">
          <input type="checkbox" value={c.categoryId} checked={choix[c.categoryId] ?? rattacher} onchange={(e) => (choix = { ...choix, [c.categoryId]: e.currentTarget.checked })} />
          <span>{c.name}<span class="sub">{c.count ? `${c.count} dépense${s(c.count)} sans tirelire, pour ${money(c.total)}` : 'aucune dépense sans tirelire'}</span></span>
        </label>
      {/each}
    </div>
    <p class="small" style="margin:0" data-prochaines>Les prochaines opérations classées dans ces catégories iront dans cette tirelire, sauf si un automatisme, un flux ou vous-même leur en donnez une autre.</p>
    <p class="small muted" style="margin:0" data-partager>Une catégorie n’a qu’une tirelire par défaut. Pour en partager une entre plusieurs tirelires : créez une sous-catégorie par tirelire, faites un automatisme qui donne la tirelire, ou choisissez la tirelire sur l’opération.</p>
    {#if apercu?.touched.flows.length}<p class="small" style="margin:0" data-flux-touches>{touchedFlowsText(apercu.touched)}</p>{/if}
    {#if apercu?.concerned}
      {#if !rattacher}
        <label class="choix"><input type="checkbox" class="reprendre" bind:checked={reprendre} /> <span>Rattacher aussi les opérations déjà classées</span></label>
      {/if}
      <div class="small apercu" data-apercu>
        {#if apercu.count}
          <p style="margin:0">{apercu.count} opération{s(apercu.count)} {apercu.count > 1 ? 'seront rattachées' : 'sera rattachée'}, pour <span class="num">{money(apercu.total)}</span>, {apercu.first === apercu.last ? `le ${shortDate(apercu.first!)}` : `du ${shortDate(apercu.first!)} au ${shortDate(apercu.last!)}`}.</p>
        {/if}
        {#if apercu.byAutomations}
          <p style="margin:0" data-automatismes>{apercu.byAutomations} {apercu.byAutomations > 1 ? 'sont classées' : 'est classée'} par vos automatismes : {apercu.byAutomations > 1 ? 'elles seront rattachées' : 'elle sera rattachée'}{rattacher ? '' : ', que la case soit cochée ou non'}, sans être {apercu.byAutomations > 1 ? 'verrouillées' : 'verrouillée'}.</p>
        {/if}
        {#if apercu.count > apercu.byAutomations}
          <p style="margin:0" data-verrouillees>{apercu.count - apercu.byAutomations} {apercu.count - apercu.byAutomations > 1 ? 'seront verrouillées' : 'sera verrouillée'}, comme toute opération modifiée à la main.</p>
        {/if}
        {#if apercu.left}
          <p style="margin:0" data-laissees>{apercu.left} {apercu.byAutomations ? `autre${s(apercu.left)} ` : ''}opération{s(apercu.left)} déjà classée{s(apercu.left)} {apercu.left > 1 ? 'resteront' : 'restera'} sans tirelire.</p>
        {/if}
        <p style="margin:0" data-solde>Solde de la tirelire au {shortDate(app.asOf)} : <span class="num">{money(apercu.balanceBefore)}</span> avant, <span class="num">{money(apercu.balanceAfter)}</span> après.</p>
        {#if apercu.count}
          <button class="btn small voir-operations" type="button" aria-expanded={ouverte} onclick={() => (ouverte = !ouverte)}>{ouverte ? 'Masquer les opérations' : `Voir les opérations (${apercu.count})`}</button>
          {#if ouverte}
            {#each apercu.parts.slice(0, vues) as p, i (i)}
              <div class="row operation-rattachee">
                <div class="label">{p.label}<span class="sub">{shortDate(p.date)}{p.amount !== p.operationAmount ? ` · une part des ${money(p.operationAmount)} de l’opération` : ''}</span></div>
                <div class="num {p.amount > 0 ? 'pos' : ''}">{money(p.amount)}</div>
              </div>
            {/each}
            {#if apercu.parts.length > vues}
              <div class="row">
                <div class="label sub">{vues} affichées sur {apercu.parts.length}</div>
                <button class="btn small plus" type="button" onclick={() => (vues += TRANCHE)}>Afficher {Math.min(TRANCHE, apercu.parts.length - vues)} de plus</button>
              </div>
            {/if}
          {/if}
        {/if}
      </div>
    {/if}
  {:else}
    <p class="small" style="margin:0" data-rien-a-relier>Aucune catégorie de dépense n’est à relier : chacune a déjà sa tirelire, ou il n’y en a pas encore. Elles s’ajoutent et se modifient à l’écran Catégories.</p>
  {/if}
  {#if refus}<div class="err" role="alert">{refus}</div>{/if}
  {#if attend && apercu?.question}
    <QuestionPasse texte={categoryLinkQuestionText(apercu.question)} reponses={reponsesDeLien(apercu.question, (r) => ecrire(lire(r)))} annuler={() => (attend = false)} />
  {/if}
  <div class="actions" style="margin:6px 0 0">
    {#if offertes.length}
      <button class="btn primary" type="submit" disabled={!cochees.length}>Valider</button>
    {:else}
      <button class="btn primary" type="button" onclick={() => app.go('categories')}>Ouvrir l’écran Catégories</button>
    {/if}
    <button class="btn" type="button" onclick={() => onfermer()}>Fermer</button>
  </div>
</form>

<style>
  .relier-categories .sub { display: block; }
  .choix-categories { display: grid; gap: 2px; }
  .choix { display: flex; gap: 10px; align-items: center; min-height: 44px; font-size: 14px; cursor: pointer; overflow-wrap: anywhere; }
  .choix > span { min-width: 0; }
  .apercu { display: grid; gap: 6px; justify-items: start; }
  .apercu .row { width: 100%; }
  .apercu .label { min-width: 0; overflow-wrap: anywhere; }
</style>
