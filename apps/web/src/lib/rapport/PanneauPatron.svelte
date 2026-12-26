<!--
  Le panneau d'un patron (#631, #733) : son nom, sa sorte, son périmètre et ses blocs. Le cœur dit ce que le périmètre peut porter, ce qui y
  est retenu et ce qui va avec (`readScopePanel`) ; l'écran le montre et le saisit (D89). Rien ne s'ajoute ni ne
  s'enregistre sans geste (I10).
-->
<script lang="ts">
  import { nameMatches, readScopePanel, SCOPE_KINDS, type Id, type ScopeChoice, type ScopeKind } from '@tirelire/core';
  import { app } from '../state.svelte';
  import type { BrouillonDePatron } from './brouillonDePatron';
  import CompositionPatron from './CompositionPatron.svelte';

  let {
    brouillon,
    lit,
    sorte,
    suivi,
    toutLeProjet,
    muets,
    erreur,
    onchange,
    onenregistrer,
    onannuler,
  }: {
    brouillon: BrouillonDePatron;
    /** La phrase du patron : ce qu'il lit. */
    lit: string;
    /** Ce que sera le patron enregistré. */
    sorte: 'linked' | 'personal';
    /** Le nom du patron fourni suivi, ou dont il part. */
    suivi: string | undefined;
    /** Sans rien retenir, le rapport lit tout le projet. */
    toutLeProjet: boolean;
    muets: boolean[];
    erreur: string;
    onchange: (b: BrouillonDePatron) => void;
    onenregistrer: () => void;
    onannuler: () => void;
  } = $props();

  const TITRES: Record<ScopeKind, string> = { categories: 'Catégories', tirelires: 'Tirelires', accounts: 'Comptes', flows: 'Flux' };
  const GENRES: Record<ScopeKind, string> = { categories: 'Catégorie', tirelires: 'Tirelire', accounts: 'Compte', flows: 'Flux' };
  const CLOS: Record<ScopeKind, string> = { categories: 'close', tirelires: 'close', accounts: 'clos', flows: 'clos' };

  const panneau = $derived(readScopePanel(app.ledger, brouillon.scope, app.asOf));
  let recherche = $state('');
  let ouverts = $state<Partial<Record<ScopeKind, boolean>>>({});
  let annonce = $state('');
  let retenus = $state<HTMLElement>();

  const groupes = $derived(
    SCOPE_KINDS.map((kind) => {
      const tous = panneau.choices.filter((c) => c.kind === kind);
      return { kind, tous, lignes: tous.filter((c) => nameMatches(c.name, recherche)) };
    }).filter((g) => g.tous.length),
  );
  const trouves = $derived(groupes.reduce((n, g) => n + g.lignes.length, 0));

  function ecrire(kind: ScopeKind, ids: Id[], dit: string) {
    annonce = dit;
    onchange({ ...brouillon, scope: { ...brouillon.scope, [kind]: ids }, touche: true });
  }
  const retenir = (kind: ScopeKind, id: Id, nom: string) => ecrire(kind, [...brouillon.scope[kind], id], `« ${nom} » retenu au périmètre.`);
  const retirer = (kind: ScopeKind, ids: Id[], nom: string) => ecrire(kind, brouillon.scope[kind].filter((x) => !ids.includes(x)), `« ${nom} » retiré du périmètre.`);

  /** Le bouton pressé disparaît : le focus reste sur ce qui est retenu. */
  function depuisLaListe(geste: () => void) {
    geste();
    retenus?.focus({ preventScroll: true });
  }

  const basculer = (c: ScopeChoice) => {
    if (c.coveredBy) return;
    if (c.retained) retirer(c.kind, c.ids, c.name);
    else retenir(c.kind, c.id, c.name);
  };
</script>

<form class="edit panneau" aria-label={brouillon.titre} onsubmit={(e) => { e.preventDefault(); onenregistrer(); }}>
  <label class="f">Nom du modèle
    <input value={brouillon.nom} oninput={(e) => onchange({ ...brouillon, nom: e.currentTarget.value })} />
  </label>

  <p class="small" style="margin:0" data-sorte-brouillon={sorte}>
    {#if !brouillon.id && suivi}« {suivi} » ne change pas : vous créez le vôtre.{/if}
    {#if sorte === 'linked'}
      Modèle lié à « {suivi} » : il suivra les mises à jour de l’application.
    {:else if suivi && brouillon.id}
      Modèle personnel : il ne suivra plus les mises à jour de « {suivi} ».
    {:else if suivi}
      Modèle personnel : il ne suivra pas les mises à jour de « {suivi} ».
    {:else}
      Modèle personnel : les mises à jour de l’application ne le changent pas.
    {/if}
  </p>

  {#if sorte === 'personal' && brouillon.composition}
    <label class="f">Phrase du modèle, à quoi il répond
      <input value={brouillon.composition.description} oninput={(e) => onchange({ ...brouillon, composition: { ...brouillon.composition!, description: e.currentTarget.value } })} />
    </label>
  {:else if lit}<p class="small" style="margin:0">{lit}</p>{/if}

  {#if panneau.empty}
    <div data-rien-a-retenir>
      <p class="small">Votre projet n’a encore ni catégorie, ni tirelire, ni compte, ni flux : il n’y a rien à retenir.</p>
      <div class="actions" style="margin:0">
        <button class="btn primary" type="button" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
        <button class="btn primary" type="button" onclick={() => app.go('import')}>Importer un relevé</button>
      </div>
    </div>
  {:else}
    <section aria-labelledby="titre-perimetre" data-retenus>
      <h2 id="titre-perimetre" tabindex="-1" bind:this={retenus}>Périmètre</h2>
      {#if !panneau.retained.length}
        <p class="small muted">Rien n’est retenu. Un périmètre se compose de catégories, de tirelires, de comptes et de flux.{toutLeProjet ? ' Le rapport lit tout le projet.' : ''}</p>
      {:else}
        <ul class="lignes">
          {#each panneau.retained as r (r.kind + r.id)}
            <li class="ligne-perimetre" data-retenu={r.id}>
              <span class="texte">
                <span class="nom">{r.name}</span>
                <span class="small muted">{GENRES[r.kind]}{#if r.subcategories} · avec {r.subcategories > 1 ? `ses ${r.subcategories} sous-catégories` : 'sa sous-catégorie'}{/if}{#if r.closed} · {CLOS[r.kind]}{/if}{#if r.removed} · supprimé du projet{/if}</span>
              </span>
              <button class="btn small" type="button" aria-label="Retirer « {r.name} »" onclick={() => depuisLaListe(() => retirer(r.kind, r.ids, r.name))}>Retirer</button>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    {#if panneau.proposals.length}
      <section aria-labelledby="titre-propositions" data-propositions>
        <h3 id="titre-propositions">Ce qui va avec</h3>
        <ul class="lignes">
          {#each panneau.proposals as p (p.kind + p.id)}
            <li class="ligne-perimetre" data-proposition={p.id}>
              <span class="texte">
                <span class="nom">{p.name} <span class="small muted">{GENRES[p.kind]}</span></span>
                <span class="small">{p.why}</span>
                {#if p.brings.length}<span class="small muted">Ferait aussi entrer : {p.brings.join(', ')}.</span>{/if}
              </span>
              <button class="btn small" type="button" aria-label="Ajouter « {p.name} »" onclick={() => depuisLaListe(() => retenir(p.kind, p.id, p.name))}>Ajouter</button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <label class="f">Chercher par le nom
      <input type="search" bind:value={recherche} onkeydown={(e) => e.key === 'Enter' && e.preventDefault()} />
    </label>
    <div data-choix>
      {#if recherche.trim() && !trouves}<p class="small muted">Aucun élément ne porte « {recherche.trim()} ».</p>{/if}
      {#each groupes as g (g.kind)}
        {#if g.lignes.length}
          <details class="explication" data-genre={g.kind} open={recherche.trim() ? true : ouverts[g.kind]} ontoggle={(e) => { if (!recherche.trim()) ouverts[g.kind] = e.currentTarget.open; }}>
            <summary>{TITRES[g.kind]} ({g.lignes.length})</summary>
            <ul class="lignes">
              {#each g.lignes as c (c.id)}
                <li>
                  <button class="choix" type="button" aria-pressed={c.retained || !!c.coveredBy} aria-disabled={c.coveredBy ? 'true' : undefined} style="padding-left:{8 + Math.min(c.level ?? 0, 3) * 18}px" data-element={c.id} onclick={() => basculer(c)}>
                    <span class="nom">{c.name}</span>
                    {#if c.closed}<span class="pill dim">{CLOS[c.kind]}</span>{/if}
                    {#if c.coveredBy}<span class="small muted">comprise avec « {c.coveredBy} »</span>{:else if c.retained}<span class="pill ok">✓ retenu</span>{/if}
                  </button>
                </li>
              {/each}
            </ul>
          </details>
        {/if}
      {/each}
    </div>
  {/if}

  <p class="annonce" role="status">{annonce}</p>

  {#if brouillon.composition}
    <CompositionPatron blocs={brouillon.composition.blocks} cles={brouillon.cles} {muets} replie={!!brouillon.replie} onchange={(blocks, cles) => onchange({ ...brouillon, composition: { ...brouillon.composition!, blocks }, cles })} />
  {:else}
    <p class="small" data-blocs-inconnus>Cette version de l’application ne connaît pas le modèle « {suivi} » que celui-ci suit : il n’y a ni blocs ni options à changer, et il ne peut pas devenir personnel. Son nom et son périmètre se modifient.</p>
  {/if}

  {#if brouillon.id && brouillon.composition && (brouillon.delier || sorte === 'linked')}
    <div>
      <button class="btn" type="button" aria-pressed={!!brouillon.delier} onclick={() => onchange({ ...brouillon, delier: !brouillon.delier })}>{brouillon.delier ? 'Le garder lié' : 'Le rendre personnel'}</button>
      <p class="small muted" style="margin:4px 0 0">Sans rien changer à ce qu’il montre.</p>
    </div>
  {/if}

  {#if erreur}<div class="err" role="alert">{erreur}</div>{/if}
  <div class="actions" style="margin:0">
    <button class="btn primary" type="submit">Enregistrer</button>
    <button class="btn" type="button" onclick={onannuler}>Annuler</button>
  </div>
</form>

<style>
  .panneau h2 { margin: 4px 0; font-size: 16px; }
  .panneau h2:focus { outline: none; }
  .panneau h3 { margin: 4px 0; }
  .lignes { list-style: none; margin: 0; padding: 0; }
  .ligne-perimetre { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--line); }
  .texte { display: grid; gap: 2px; flex: 1; min-width: 0; }
  .nom { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
  .choix { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; width: 100%; min-height: 44px; padding: 6px 8px; border: 0; border-radius: 8px; background: none; text-align: left; cursor: pointer; }
  .choix .nom { font-weight: 400; }
  .choix[aria-pressed='true'] { background: var(--accent-soft); }
  .choix[aria-pressed='true'] .muted { color: var(--ink-2); }
  .choix[aria-disabled] { cursor: default; }
  .annonce { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
