<!--
  Reprendre sur le compte principal les tirelires d'un autre compte (#514, D38) : le panneau s'ouvre sous la ligne
  du compte et le nomme (D59). Il montre les tirelires qui changent de placement, les retours de ce compte et les
  factures qu'ils ont remboursées, puis ce qui en découle et ce qui est à faire chez la banque. Tout se calcule au
  cœur (`readConsolidation`) ; rien ne s'écrit avant « Enregistrer » (D97), et alors exactement ce qui est montré.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { readConsolidation, sameConsolidation, writeConsolidation, type Account, type Consolidation, type ConsolidationChoices, type ConsolidationReturn } from '@tirelire/core';
  import { revealed } from './actions';
  import { money, placementLisible, shortDate } from './format';
  import { app } from './state.svelte';

  let { compte, onfermer, onsaisirsolde }: { compte: Account; onfermer: () => void; onsaisirsolde: (accountId: string) => void } = $props();

  // Figé à l'ouverture (D59).
  const titre = untrack(() => `Reprendre ses tirelires — ${compte.name}`);
  let choix = $state.raw<ConsolidationChoices>({});
  const relire = (c: ConsolidationChoices = choix) => readConsolidation(app.ledger, compte.id, app.asOf, c);
  let vue = $state.raw<Consolidation | undefined>(untrack(() => relire()));
  /** Les données ont changé depuis que le panneau les a lues : il se relit, et le dit, avant d'écrire (point 13). */
  let relu = $state(false);
  let erreur = $state('');

  const nomCompte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? 'compte supprimé';

  function changer(suite: ConsolidationChoices) {
    choix = suite;
    erreur = '';
    relu = false;
    vue = relire(suite);
  }
  const cocherTirelire = (id: string, oui: boolean) => changer({ ...choix, tirelires: { ...choix.tirelires, [id]: oui } });
  const changerRetour = (id: string, x: { checked: boolean }) => changer({ ...choix, returns: { ...choix.returns, [id]: { ...choix.returns?.[id], ...x } } });
  /** Choisir une tirelire coche la ligne ; revenir à « aucune » rend la proposition d'origine. */
  function choisirTirelire(r: ConsolidationReturn, tirelireId: string) {
    const { [r.operationId]: _, ...returns } = choix.returns ?? {};
    changer({ ...choix, returns: tirelireId ? { ...returns, [r.operationId]: { tirelireId } } : returns });
  }

  function enregistrer(e: Event) {
    e.preventDefault();
    if (!vue?.write) return;
    const lue = relire();
    if (!sameConsolidation(vue, lue)) {
      vue = lue;
      relu = true;
      return;
    }
    try {
      writeConsolidation(app.store, lue!);
    } catch (err) {
      return void (erreur = err instanceof Error ? err.message : String(err));
    }
    app.reload();
    onfermer();
  }
</script>

{#snippet cible(p: { tirelireName: string; amount: number }, i: number)}{i ? ', ' : ''}{p.tirelireName} <strong class="num">{money(p.amount)}</strong>{/snippet}

<form class="edit attached reprise" use:revealed onsubmit={enregistrer} data-reprise={compte.id}>
  <p class="titre-panneau">{titre}</p>
  {#if relu}<p class="small" role="status"><strong>Vos données ont changé entre-temps, et rien n’est encore enregistré.</strong> Relisez ce qui suit.</p>{/if}
  {#if vue}
    {@const c = vue}
    <p class="muted small">Ce qui est coché vivra désormais sur « {c.principalName} ». Le passé ne change pas : l’argent encore sur « {c.accountName} » y reste jusqu’à ce que vous le viriez.</p>
    {#if c.toConfirm}
      <div class="small a-confirmer">
        <p>{c.toConfirm > 1 ? `${c.toConfirm} virements avec ce compte attendent encore d’être confirmés, et ne se proposent pas ici.` : 'Un virement avec ce compte attend encore d’être confirmé, et ne se propose pas ici.'}</p>
        <button class="btn small" type="button" onclick={() => app.switchTab('operations')}>Voir les opérations</button>
      </div>
    {/if}

    {#if c.tirelires.length}
      <fieldset>
        <legend>Les tirelires</legend>
        {#each c.tirelires as t (t.tirelireId)}
          <div data-reprise-tirelire={t.tirelireId}>
            <label class="f check">
              <input type="checkbox" checked={t.checked} disabled={!t.proposedPlacement} onchange={(e) => cocherTirelire(t.tirelireId, e.currentTarget.checked)} />
              <span><strong>{t.tirelireName}</strong><span class="sub">{placementLisible(t.placement, nomCompte)}{t.proposedPlacement ? ` → ${placementLisible(t.proposedPlacement, nomCompte)}` : ''}</span></span>
            </label>
            {#if !t.proposedPlacement}
              <p class="small">Un montant fixe et un pourcentage ne se réunissent pas : changez d’abord son placement.</p>
              <button class="btn small" type="button" onclick={() => app.corriger('tirelires', undefined, { quoi: 'placement', id: t.tirelireId })}>Modifier « {t.tirelireName} »</button>
            {/if}
          </div>
        {/each}
      </fieldset>
    {/if}

    {#if c.returns.length}
      <fieldset>
        <legend>L’argent revenu de ce compte</legend>
        {#each c.returns as r (r.operationId)}
          <div data-reprise-retour={r.operationId}>
            <label class="f check">
              <input type="checkbox" checked={r.checked} disabled={r.nothingToWrite} onchange={(e) => changerRetour(r.operationId, { checked: e.currentTarget.checked })} />
              <span><strong>{r.label}</strong><span class="sub">{shortDate(r.date)} · {money(r.amount)}</span></span>
            </label>
            {#if r.expense}
              <p class="small">Rembourse « {r.expense.label} » du {shortDate(r.expense.date)}{r.expense.assigned ? ', déjà donnée à sa tirelire.' : r.tirelireId ? ', qui ira en entier à cette tirelire.' : '.'}</p>
            {:else if r.severalExpenses}
              <p class="small">Plusieurs factures lui répondent également : aucune n’est retenue.</p>
            {/if}
            {#if r.options.length}
              <label class="f">Tirelire
                <select value={r.tirelireId ?? ''} aria-label="Tirelire de « {r.label} » du {shortDate(r.date)}" onchange={(e) => choisirTirelire(r, e.currentTarget.value)}>
                  {#if !r.tirelireId || choix.returns?.[r.operationId]?.tirelireId}<option value="">{r.tirelireId ? 'Comme proposé' : 'Répartition proposée'}</option>{/if}
                  {#each r.options as o (o.tirelireId)}<option value={o.tirelireId}>{o.tirelireName}</option>{/each}
                </select>
              </label>
            {/if}
            {#if r.nothingToWrite}
              <p class="small">Rien à en reprendre : cette tirelire ne tient rien sur ce compte.</p>
            {:else}
              <p class="small">
                {#if r.parts.length}Repris à : {#each r.parts as p, i (p.tirelireId)}{@render cible(p, i)}{/each}.{/if}
                {#if r.withoutPart}<strong class="num">{money(r.withoutPart)}</strong> sans part{r.fromUnallocated === r.withoutPart ? ', de l’argent hors tirelires de ce compte' : r.fromUnallocated ? `, dont ${money(r.fromUnallocated)} de l’argent hors tirelires de ce compte` : ''}.{/if}
                {#if !r.tirelireId}Rien ne dit à quelle tirelire il revient : ce n’est qu’une supposition.{/if}
              </p>
            {/if}
          </div>
        {/each}
      </fieldset>
    {/if}

    {#if c.missing}<p class="small" data-reprise-manque><strong class="num">{money(c.missing)}</strong> de ces retours restent sans part : il manque peut-être un solde initial, à une tirelire ou à ce compte.</p>{/if}

    {#if c.write}
      {#if c.balances.length}
        <div class="small" data-reprise-soldes>
          <p>Solde des tirelires au {shortDate(c.date)} :</p>
          <ul>
            {#each c.balances as b (b.tirelireId)}<li>{b.tirelireName} : {#if b.before === b.after}<span class="num">{money(b.after)}</span>, inchangé{:else}de <span class="num">{money(b.before)}</span> à <strong class="num">{money(b.after)}</strong>{/if}</li>{/each}
          </ul>
        </div>
      {/if}
      <div class="small" data-reprise-banque>
        <p>À faire chez votre banque :</p>
        <ul>
          {#each c.endedOrders as o (o.flowId)}<li>Supprimer l’ordre « {o.name} » de <strong class="num">{money(o.amount)}</strong>{o.label ? `, libellé « ${o.label} »` : ''}. Il s’arrête aussi ici ; ses virements passés ne changent pas.</li>{/each}
          {#if c.toReturn.total}
            <li>
              {c.toReturn.estimated ? 'D’après vos virements, ramener' : 'Ramener'} <strong class="num">{money(c.toReturn.total)}</strong> de « {c.accountName} » vers « {c.principalName} » :
              {#each c.toReturn.parts as p, i (p.tirelireId)}{@render cible(p, i)}{/each}{#if c.toReturn.unallocated}{c.toReturn.parts.length ? ', ' : ''}hors tirelires <strong class="num">{money(c.toReturn.unallocated)}</strong>{/if}.
            </li>
          {:else if !c.endedOrders.length}
            <li>{c.toReturn.estimated ? 'Rien, d’après vos virements.' : 'Rien.'}</li>
          {/if}
        </ul>
        {#each c.toReturn.enterBalance as a (a.accountId)}
          <p>« {a.accountName} » : solde inconnu. Saisissez le solde de ce compte à une date, ou importez ses opérations.</p>
          <button class="btn small" type="button" aria-label="Saisir le solde de « {a.accountName} »" onclick={() => onsaisirsolde(a.accountId)}>Saisir le solde</button>
        {/each}
      </div>
      {#each c.changedOrders as o (o.flowIds.join())}
        <p class="small" data-reprise-ordre>{o.names.map((n) => `« ${n} »`).join(', ')} : le budget demandera <strong class="num">{money(o.requested)}</strong>, et l’ordre est de <strong class="num">{money(o.amount)}</strong>. Il ne change pas ici : le Plan en proposera l’évolution.</p>
      {/each}
      {#if c.flows.length}
        <div class="small" data-reprise-flux>
          <p>Se paient encore de ce compte, et ne changent pas ; leur prélèvement est à déplacer chez le créancier :</p>
          <ul>{#each c.flows as f (f.flowId)}<li>{f.name} : <span class="num">{money(f.amount)}</span></li>{/each}</ul>
        </div>
      {/if}
      {#if c.refused.length}<p class="small" data-reprise-refus>L’application note que vous allez virer l’argent encore sur ce compte, pour : {c.refused.map((x) => x.tirelireName).join(', ')}. Elle ne demandera pas aussitôt à quoi il sert ; si rien n’est viré, la question se reposera à la deuxième période qui suit.</p>{/if}
    {/if}
  {:else}
    <p class="small">Il n’y a plus rien à reprendre de ce compte.</p>
  {/if}
  {#if erreur}<div class="err" role="alert">{erreur}</div>{/if}
  <div class="actions" style="margin:0">
    <button class="btn primary" type="submit" disabled={!vue?.write}>Enregistrer</button>
    <button class="btn" type="button" onclick={onfermer}>Annuler</button>
  </div>
</form>

<style>
  .reprise { grid-template-columns: minmax(0, 1fr); overflow-wrap: anywhere; }
  .reprise p { margin: 0; }
  .reprise fieldset { border: 1px solid var(--line-strong); border-radius: 8px; padding: 6px 8px; margin: 0; min-width: 0; display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr); }
  .reprise legend { max-width: 100%; font-weight: 600; }
  .reprise fieldset > div, .reprise div.small { display: grid; gap: 6px; grid-template-columns: minmax(0, 1fr); justify-items: start; }
  .reprise label.f { width: 100%; }
  .reprise label.f strong { color: var(--ink); font-size: 15px; }
  .reprise label .sub { display: block; }
  .reprise input[type='checkbox'] { flex: none; }
  .reprise ul { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
</style>
