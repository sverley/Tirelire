<!--
  Le seul bouton de l'en-tête du Bilan (#895) : il porte le nom du bilan affiché et ouvre la liste — les patrons de
  l'utilisateur, ceux de l'application, les lectures « En détail », puis « Nouveau patron vide ». Elle se parcourt aux
  flèches ou à la tabulation, Échap la ferme, et le focus revient au bouton (#629, point 12).
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { patternSummary, type PatternSummary, type ReportPattern } from '@tirelire/core';
  import { app } from '../state.svelte';
  import { patrons } from './patrons.svelte';
  import { LECTURES, pointsAAjuster, titreDeLecture, type Lecture } from './bilans';

  let { patron, lecture, onpatron, onlecture, onvide }: { patron: ReportPattern; lecture: Lecture | undefined; onpatron: (id: string) => void; onlecture: (l: Lecture) => void; onvide: () => void } = $props();
  const affiche = $derived(lecture ? titreDeLecture(lecture) : patron.name);
  const estAffiche = (id: string) => !lecture && id === patron.id;

  let ouverte = $state(false);
  let nom = $state<HTMLButtonElement>();
  let liste = $state<HTMLElement>();
  const groupes = $derived([{ cle: 'miens', titre: 'Vos modèles', liste: patrons.miens }, { cle: 'livres', titre: 'Modèles de l’application', liste: patrons.livres }].filter((g) => g.liste.length));
  const points = $derived(ouverte ? pointsAAjuster(app.ledger, app.asOf).nombre : 0);

  /** Ce qu'un patron suit, le début de son périmètre, ou ce qu'il demandera (#631, point 1). */
  const precisions = (s: PatternSummary) => [s.followsName && `Suit « ${s.followsName} »`, s.scopeStart, s.asksScope && 'Demande ce qu’il doit lire'].filter(Boolean).join(' · ');

  async function basculer() {
    ouverte = !ouverte;
    if (!ouverte) return;
    await tick();
    liste?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
  }
  function fermer() {
    ouverte = false;
    nom?.focus();
  }
  function choisir(geste: () => void) {
    fermer();
    geste();
  }
  /** Fourni ou personnel ; un patron lié se dit par celui qu'il suit (#733, point 9). */
  const SORTES = { provided: 'Fourni', personal: 'Personnel', linked: '' };

  function auClavier(e: KeyboardEvent) {
    if (!ouverte) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      return fermer();
    }
    const boutons = [...(liste?.querySelectorAll('button') ?? [])];
    const i = boutons.indexOf(document.activeElement as HTMLButtonElement);
    const vers = { ArrowDown: i + 1, ArrowUp: Math.max(i - 1, 0), Home: 0, End: boutons.length - 1 }[e.key];
    if (vers === undefined) return;
    e.preventDefault();
    boutons[Math.min(vers, boutons.length - 1)]?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="choix" onkeydown={auClavier}>
  <button class="btn" type="button" bind:this={nom} aria-expanded={ouverte} aria-controls="liste-des-bilans" aria-label="Bilan affiché : {affiche}. Choisir un autre bilan" onclick={basculer} data-bilan-affiche><span>{affiche}</span> <span aria-hidden="true">{ouverte ? '▴' : '▾'}</span></button>
  {#if ouverte}
    <div class="card" id="liste-des-bilans" bind:this={liste}>
      {#each groupes as g (g.cle)}
        <p class="eyebrow" id="patrons-{g.cle}">{g.titre}</p>
        <ul aria-labelledby="patrons-{g.cle}">
          {#each g.liste as p (p.id)}
            <li>
              <button type="button" aria-current={estAffiche(p.id) ? 'true' : undefined} data-patron={p.id} onclick={() => choisir(() => onpatron(p.id))}>
                <span class="nom">{p.name}{#if estAffiche(p.id)}<span class="pill ok">✓ affiché</span>{/if}</span>
                {#if SORTES[p.origin?.kind ?? 'provided']}<span class="small muted sorte" data-sorte>{SORTES[p.origin?.kind ?? 'provided']}</span>{/if}
                {#if p.description?.trim()}<span class="small muted phrase">{p.description}</span>{/if}
                {#if precisions(patternSummary(app.ledger, p))}<span class="small muted phrase" data-precisions>{precisions(patternSummary(app.ledger, p))}</span>{/if}
              </button>
            </li>
          {/each}
        </ul>
      {/each}
      <p class="eyebrow" id="bilans-en-detail">En détail</p>
      <ul aria-labelledby="bilans-en-detail">
        {#each LECTURES as l (l.id)}
          <li>
            <button type="button" aria-current={lecture === l.id ? 'true' : undefined} data-lecture={l.id} onclick={() => choisir(() => onlecture(l.id))}>
              <span class="nom">{l.titre}{l.id === 'ajuster' && points > 0 ? ` · ${points}` : ''}{#if lecture === l.id}<span class="pill ok">✓ affiché</span>{/if}</span>
              <span class="small muted phrase">{l.phrase}</span>
            </button>
          </li>
        {/each}
      </ul>
      <button class="btn" type="button" data-patron-vide onclick={() => choisir(onvide)}>Nouveau modèle vide</button>
    </div>
  {/if}
</div>

<style>
  .choix { margin: 0 0 8px; }
  .choix > .btn { font-weight: 600; min-height: 44px; max-width: 100%; overflow-wrap: anywhere; text-align: left; }
  .choix > .card { margin: 8px 0 12px; padding: 12px 8px; }
  .eyebrow { margin: 4px 8px; }
  [data-patron-vide] { min-height: 44px; }
  ul { list-style: none; margin: 0 0 8px; padding: 0; }
  li button { width: 100%; min-height: 44px; border: 0; border-radius: 8px; background: none; text-align: left; padding: 8px; cursor: pointer; overflow-wrap: anywhere; }
  li button[aria-current] { background: var(--accent-soft); }
  li button[aria-current] .phrase { color: var(--ink-2); }
  .nom { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-weight: 600; }
  .nom .pill { font-weight: 400; }
  .phrase, .sorte { display: block; }
  li button[aria-current] .sorte { color: var(--ink-2); }
</style>
