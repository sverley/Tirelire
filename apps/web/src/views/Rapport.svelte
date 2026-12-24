<!--
  Le rapport (#629, D101) : celui que rend le cœur (`readReport`), en pleine page — le patron lu et la date,
  l'essentiel en titre, puis les blocs, dans l'ordre reçu, chaque suite d'une même partie sous son nom. Rien ne se
  calcule ici (D89), et rien ne s'écrit dans le fichier (I10). Chaque geste mène où le point se règle ; « Retour »
  ramène au bloc quitté.
-->
<script lang="ts">
  import { onMount, tick, type Component } from 'svelte';
  import { readBilanOpening, readReport, REPORT_PARTS, type Report, type ReportBlock, type ReportPattern } from '@tirelire/core';
  import { app } from '../lib/state.svelte';
  import { shortDate } from '../lib/format';
  import { montrerLaCible } from '../lib/actions';
  import { AFFICHAGES } from '../lib/rapport/affichages';
  import { gestesDuBloc } from '../lib/rapport/gestes';
  import { dernierPatron, noterLePatron, patrons } from '../lib/rapport/patrons.svelte';
  import CeQuiManque from '../lib/rapport/CeQuiManque.svelte';
  import ChoixDuPatron from '../lib/rapport/ChoixDuPatron.svelte';

  const tous = $derived([...patrons.miens, ...patrons.livres]);
  /** Le patron affiché à l'ouverture (point 11) : celui qu'on lisait, sinon le dernier que l'appareil a gardé. */
  let choisi = $state(app.rapport.patron ?? dernierPatron());
  const patron = $derived<ReportPattern>(tous.find((p) => p.id === choisi) ?? tous.find((p) => p.id === 'general') ?? tous[0]!);
  let annonce = $state('');

  const lecture = $derived.by((): { rapport: Report } | { refus: string } => {
    try {
      return { rapport: readReport(app.ledger, patron, app.asOf) };
    } catch (e) {
      if (e instanceof RangeError) return { refus: e.message };
      throw e;
    }
  });
  const rapport = $derived('rapport' in lecture ? lecture.rapport : undefined);
  /** Un projet qui n'a encore rien à lire (I3, I5) : la condition est celle du Bilan. */
  const vierge = $derived(!readBilanOpening(app.ledger, app.asOf).showsGroups);

  /** Les blocs, chacun sous une clé qui dit lequel il est quand le patron le porte plusieurs fois, en suites d'une même partie. */
  const suites = $derived.by(() => {
    const vus = new Map<string, number>();
    const out: Array<{ part: ReportBlock['part']; blocs: Array<{ cle: string; b: ReportBlock }> }> = [];
    for (const b of rapport?.blocks ?? []) {
      const n = (vus.get(b.block) ?? 0) + 1;
      vus.set(b.block, n);
      if (out.at(-1)?.part !== b.part) out.push({ part: b.part, blocs: [] });
      out.at(-1)!.blocs.push({ cle: `${b.block}-${n}`, b });
    }
    return out;
  });

  const TITRES = { allInPlace: 'Tout est en place', nothingKnown: 'Rien à régler d’après ce que l’application connaît' };
  const titre = $derived.by(() => {
    if (!rapport) return 'Ce patron ne se lit pas';
    if (!rapport.blocks.length) return vierge ? 'Ce rapport n’a encore rien à lire' : 'Ce patron n’a rien à dire à cette date';
    const { state } = rapport.headline;
    return state === 'toDo' ? `${rapport.actions} point${rapport.actions > 1 ? 's' : ''} à faire` : TITRES[state];
  });

  function choisir(id: string) {
    choisi = id;
    app.rapport = { patron: id };
    noterLePatron(id);
    void tick().then(() => (annonce = `Patron affiché : ${patron.name}. ${titre}.`));
  }

  /** Les affichages, tels que la boucle les emploie : la table garantit que chacun reçoit son bloc. */
  const affichage = (b: ReportBlock) => AFFICHAGES[b.block] as unknown as Component<{ bloc: ReportBlock; gestes: ReturnType<typeof gestesDuBloc> }>;
  /** Ce qu'un affichage dit lui-même de ce qui manque ne se redit pas dessous : le non attribué, et la raison d'une tirelire qui ne se compare pas. */
  const resteADire = (b: ReportBlock) => (b.status === 'read' ? b.missing.filter((m) => m.reason !== 'unattributed') : b.missing);
  const phrases = (b: ReportBlock) => resteADire(b).filter((m) => !(b.status === 'read' && b.block === 'budgetComparison' && m.tirelireId));
  const duree = (b: ReportBlock) => (b.options.periods === undefined ? '' : b.options.periods === 'all' ? 'tout l’historique' : b.options.periods === 1 ? 'la période en cours' : `${b.options.periods} périodes, celle en cours comprise`);

  onMount(() => {
    app.rapport = { ...app.rapport, patron: patron.id };
    noterLePatron(patron.id);
    // Au retour d'un geste : le bloc quitté ; s'il n'a plus rien à dire, le titre, qui a changé.
    const { bloc } = app.rapport;
    if (bloc === undefined) return;
    app.rapport = { patron: patron.id };
    if (suites.some((s) => s.blocs.some((x) => x.cle === bloc))) montrerLaCible('data-cle', bloc);
    else {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    }
  });
</script>

<p class="small"><a href="#top" style="min-width:44px" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('review'); }}>‹ Bilan</a></p>
<ChoixDuPatron lu={patron} onchoisir={choisir} />
<p class="small muted" data-date-lue>Rapport lu au {shortDate(app.asOf)}</p>
<h1 tabindex="-1" data-titre-rapport={rapport?.headline.state}>{titre}</h1>
<p class="annonce" role="status">{annonce}</p>

{#if 'refus' in lecture}
  <div class="card warn">{lecture.refus}</div>
{:else if rapport}
  {#if rapport.headline.blocks.length}
    <ul class="points">
      {#each rapport.headline.blocks as x (x.block)}
        <li><button type="button" class="btn small" onclick={() => montrerLaCible('data-cle', `${x.block}-1`)}>{x.name} <strong class="num">{x.actions}</strong></button></li>
      {/each}
    </ul>
  {:else if rapport.blocks.length && rapport.headline.state === 'nothingKnown'}
    {#each rapport.headline.missing as m (m.message)}<p class="small" data-manque-titre={m.reason}>{m.message}</p>{/each}
  {/if}

  {#if !rapport.blocks.length && vierge}
    <div class="card accent" data-amorce>
      <p>Avec un budget, il dira les virements à mettre en place à la banque et les échéances qui viennent. Avec des opérations, importées ou saisies, il dira ce que les comptes montrent. L’un se lit sans l’autre.</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" type="button" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
        <button class="btn primary" type="button" onclick={() => app.go('import')}>Importer un relevé</button>
      </div>
    </div>
  {:else if !rapport.blocks.length}
    <div class="empty">Aucun des blocs de ce patron n’a quelque chose à dire de votre projet, tel qu’il est au {shortDate(app.asOf)}.</div>
  {/if}

  {#each suites as s, i (i)}
    <h2>{REPORT_PARTS[s.part]}</h2>
    {#each s.blocs as { cle, b } (cle)}
      {@const gestes = gestesDuBloc(cle, b.options.periods)}
      {@const dit = phrases(b)}
      <section class="card bloc" data-bloc={b.block} data-cle={cle} data-statut={b.status} tabindex="-1" aria-labelledby="titre-{cle}">
        <h3 id="titre-{cle}">{b.name}</h3>
        {#if b.status === 'read'}
          {@const Affichage = affichage(b)}
          {#if 'from' in b.values}<p class="small muted" data-duree-lue>Du {shortDate(b.values.from)} au {shortDate(b.values.to)} · {duree(b)}</p>{/if}
          <Affichage bloc={b} {gestes} />
        {:else if b.status === 'inconclusive'}
          <p class="small"><strong>Ce bloc ne peut pas encore conclure.</strong></p>
        {/if}
        {#if dit.length}<CeQuiManque missing={dit} {gestes} />{/if}
      </section>
    {/each}
  {/each}

  {#if rapport.leftAside.length}
    <h2>Laissé de côté</h2>
    <div class="card" data-laisse-de-cote>
      {#each rapport.leftAside as x, i (i)}<p class="small">{x.message}</p>{/each}
    </div>
  {/if}
{/if}

<style>
  h1 { margin: 4px 0 10px; font-size: 24px; overflow-wrap: anywhere; }
  h1:focus, .bloc:focus { outline: none; }
  .bloc:focus-visible, h1:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .points { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; padding: 0; }
  .points .btn { text-align: left; }
  .annonce { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .bloc { scroll-margin-top: 64px; }
  .bloc h3 { margin-top: 0; font-size: 17px; color: var(--ink); overflow-wrap: anywhere; }
  .bloc :global(.actions) { margin: 6px 0; }
  .bloc :global(p.small) { margin: 4px 0; }
  .bloc :global(details.explication > summary) { font-size: 14px; color: var(--accent); }
  .card > p:last-child { margin-bottom: 0; }

  /* Les tracés du rapport (point 14) : trois motifs, qui se distinguent sans la teinte. */
  .bloc { --trait: var(--ink-2); }
  .bloc :global(.trace) { display: block; border-radius: 2px; box-sizing: border-box; }
  .bloc :global(.trace.plein) { background-color: var(--accent); }
  .bloc :global(.trace.hachure) { background-image: repeating-linear-gradient(45deg, var(--trait) 0 2px, transparent 2px 5px); border: 1px solid var(--trait); }
  .bloc :global(.trace.creux) { border: 2px solid var(--trait); }
  .bloc :global(.repere-legende) { display: inline-block; width: 14px; height: 14px; margin-right: 6px; vertical-align: -2px; }
  .bloc :global(.zero.trait) { border-bottom: 1px solid var(--trait); }
  .bloc :global(.repere.trait) { border-left: 3px solid var(--ink); }
</style>
