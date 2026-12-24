<!--
  Le rapport (#629, D101) : celui que rend le cœur (`readReport`), en pleine page — le patron lu et la date,
  l'essentiel en titre, puis les blocs, dans l'ordre reçu, chaque suite d'une même partie sous son nom. Rien ne se
  calcule ici (D89), et rien ne s'écrit dans le fichier (I10). Chaque geste mène où le point se règle ; « Retour »
  ramène au bloc quitté.
-->
<script lang="ts">
  import { onMount, tick, type Component } from 'svelte';
  import {
    changesComposition,
    compositionDifferences,
    createFromProvided,
    createReportTemplate,
    duplicateReportTemplate,
    editReportTemplate,
    makeReportTemplatePersonal,
    reportComposition,
    silentBlocks,
    patternRequiresScope,
    readBilanOpening,
    readReport,
    removeReportTemplate,
    REPORT_PARTS,
    SCOPE_KINDS,
    type CompositionDifferences,
    type Report,
    type ReportBlock,
    type ReportPattern,
  } from '@tirelire/core';
  import { app } from '../lib/state.svelte';
  import { shortDate } from '../lib/format';
  import { montrerLaCible } from '../lib/actions';
  import { AFFICHAGES } from '../lib/rapport/affichages';
  import { gestesDuBloc } from '../lib/rapport/gestes';
  import { blocsVus, dernierPatron, noterLePatron, noterLesBlocs, ouverture, patrons } from '../lib/rapport/patrons.svelte';
  import CeQuiManque from '../lib/rapport/CeQuiManque.svelte';
  import ChoixDuPatron from '../lib/rapport/ChoixDuPatron.svelte';
  import PanneauPatron from '../lib/rapport/PanneauPatron.svelte';
  import type { BrouillonDePatron } from '../lib/rapport/brouillonDePatron';

  const tous = $derived([...patrons.miens, ...patrons.livres]);
  ouverture.relire();
  /**
   * Le patron affiché à l'ouverture : celui qu'on lisait, sinon celui que l'appareil désigne (#733, point 11),
   * sinon le dernier qu'il a gardé.
   */
  let choisi = $state(app.rapport.patron ?? [ouverture.id, dernierPatron()].find((id) => [...patrons.miens, ...patrons.livres].some((p) => p.id === id)));
  /** Un patron fourni dédié ne se lit pas sans périmètre : il ouvre le panneau (#631, point 2). */
  const demande = (p: ReportPattern) => (p.origin?.kind ?? 'provided') === 'provided' && patternRequiresScope(p);
  const patron = $derived<ReportPattern>(tous.find((p) => p.id === choisi && !demande(p)) ?? tous.find((p) => p.id === 'general') ?? tous[0]!);
  const aMoi = $derived(patron.origin?.kind === 'linked' || patron.origin?.kind === 'personal');
  let annonce = $state('');

  const brouillon = $derived(app.rapport.brouillon);
  let erreur = $state('');
  /** Le patron que le brouillon compose : le fourni, lié, ou celui qu'on modifie. */
  const base = $derived(brouillon ? tous.find((p) => p.id === (brouillon.id ?? brouillon.fourni)) : undefined);
  /** Lié ou personnel : ce que sera le patron enregistré (#733, points 6 et 7). */
  const sorte = $derived.by((): 'linked' | 'personal' => {
    if (!brouillon) return 'linked';
    const { composition, id, fourni, delier } = brouillon;
    if (!id && !fourni) return 'personal';
    if (id && base?.origin?.kind === 'personal') return 'personal';
    return delier || (base && composition && changesComposition(base, composition)) ? 'personal' : 'linked';
  });
  /** Le patron fourni que le brouillon suit, ou dont il part. */
  const fourni = (p: ReportPattern) => (p.origin?.kind ?? 'provided') === 'provided';
  const suivi = $derived.by(() => {
    const id = base && (fourni(base) ? base.id : base.origin!.follows);
    return id === undefined ? undefined : (patrons.livres.find((p) => p.id === id)?.name ?? id);
  });
  const apercu = $derived.by((): ReportPattern | undefined => {
    if (!brouillon || (!base && (brouillon.id || brouillon.fourni))) return undefined;
    const follows = base && (fourni(base) ? base.id : base.origin!.follows);
    return {
      id: base?.id ?? 'nouveau',
      name: brouillon.nom.trim() || base?.name || 'Nouveau patron',
      description: brouillon.composition?.description ?? base?.description ?? '',
      blocks: brouillon.composition?.blocks ?? base?.blocks ?? [],
      scope: brouillon.scope,
      origin: sorte === 'personal' ? { kind: 'personal' } : { kind: 'linked', follows: follows!, ...(base?.origin?.missing ? { missing: true as const } : {}) },
    };
  });
  /** Rien n'est encore retenu : un patron qui demande un périmètre n'a rien à montrer, et ne s'en plaint pas (point 6). */
  const enAttente = $derived(!!apercu && patternRequiresScope(apercu) && SCOPE_KINDS.every((k) => !brouillon!.scope[k].length));
  const lu = $derived(apercu ?? patron);

  const lecture = $derived.by((): { rapport: Report } | { refus: string } | { attente: true } => {
    if (enAttente) return { attente: true };
    try {
      return { rapport: readReport(app.ledger, lu, app.asOf) };
    } catch (e) {
      if (e instanceof RangeError) return { refus: e.message };
      throw e;
    }
  });
  const rapport = $derived('rapport' in lecture ? lecture.rapport : undefined);
  const muets = $derived(apercu && !enAttente && rapport ? silentBlocks(app.ledger, apercu, app.asOf) : []);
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

  const LISTES = [['added', 'Blocs ajoutés'], ['removed', 'Blocs retirés'], ['moved', 'Blocs déplacés']] as const;

  const TITRES = { allInPlace: 'Tout est en place', nothingKnown: 'Rien à régler d’après ce que l’application connaît' };
  const titre = $derived.by(() => {
    if (!rapport) return 'Ce patron ne se lit pas';
    if (rapport.origin?.missing) return 'Cette version de l’application ne connaît pas ce patron';
    if (!rapport.blocks.length) return vierge ? 'Ce rapport n’a encore rien à lire' : 'Ce patron n’a rien à dire à cette date';
    const { state } = rapport.headline;
    return state === 'toDo' ? `${rapport.actions} point${rapport.actions > 1 ? 's' : ''} à faire` : TITRES[state];
  });

  function choisir(id: string) {
    choisi = id;
    maj = undefined;
    app.rapport = { patron: id };
    noterLePatron(id);
    void tick().then(() => (annonce = `Patron affiché : ${patron.name}. ${titre}.`));
  }

  const vide = () => Object.fromEntries(SCOPE_KINDS.map((k) => [k, [] as string[]])) as BrouillonDePatron['scope'];

  function composer(b: BrouillonDePatron) {
    app.rapport = { ...app.rapport, brouillon: b };
  }
  async function ouvrir(b: BrouillonDePatron) {
    erreur = '';
    composer(b);
    await tick();
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
  }
  function fermer() {
    erreur = '';
    app.rapport = { patron: patron.id };
    void tick().then(() => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true }));
  }

  /** Ce que la composition d'un patron devient dans un brouillon ; rien pour un patron lié dont le patron fourni manque. */
  function composition(p: ReportPattern): Pick<BrouillonDePatron, 'composition' | 'cles'> {
    const c = reportComposition(p);
    if (!c) return { cles: [] };
    return { composition: { description: c.description ?? '', blocks: c.blocks }, cles: c.blocks.map((_, i) => i) };
  }

  /** Depuis la liste : un patron dédié ouvre le panneau ; un autre s'affiche, comme avant (#631, point 2). */
  function toucher(id: string) {
    const p = tous.find((x) => x.id === id);
    if (p && demande(p)) void ouvrir({ titre: `Nouveau rapport : ${p.name}`, fourni: p.id, nom: p.name, scope: vide(), touche: true, ...composition(p), replie: true });
    else choisir(id);
  }

  function partirDeRien() {
    void ouvrir({ titre: 'Nouveau patron', nom: '', scope: vide(), touche: true, composition: { description: '', blocks: [] }, cles: [] });
  }

  function modifier() {
    const scope = Object.fromEntries(SCOPE_KINDS.map((k) => [k, [...((patron.scope?.[k] as string[] | undefined) ?? [])]])) as BrouillonDePatron['scope'];
    const origine = aMoi ? { id: patron.id, touche: false } : { fourni: patron.id, touche: true };
    void ouvrir({ titre: `Modifier « ${patron.name} »`, nom: patron.name, scope, ...origine, ...composition(patron) });
  }

  function enregistrer() {
    const b = brouillon!;
    const given = { name: b.nom, scope: b.scope };
    const nouvelId = () => app.newId();
    let r;
    if (b.id) r = editReportTemplate(app.ledger, b.id, { name: b.nom, ...(b.touche ? { scope: b.scope } : {}), ...(b.composition && changesComposition(base!, b.composition) ? { composition: b.composition } : {}) });
    else if (b.fourni) r = createFromProvided(app.ledger, b.fourni, { ...given, composition: b.composition! }, nouvelId);
    else r = createReportTemplate(app.ledger, { composition: b.composition }, given, nouvelId);
    if (!r.ok) {
      erreur = r.message;
      return;
    }
    app.upsert('reportTemplates', r.template);
    if (b.delier && r.template.follows !== undefined) {
      const p = makeReportTemplatePersonal(app.ledger, r.template.id);
      if (p.ok) app.upsert('reportTemplates', p.template);
    }
    erreur = '';
    montrer(r.template.id);
  }

  function montrer(id: string) {
    choisir(id);
    window.scrollTo(0, 0);
    void tick().then(() => document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true }));
  }

  function dupliquer() {
    const r = duplicateReportTemplate(app.ledger, patron.id, () => app.newId());
    if (!r.ok) return;
    app.upsert('reportTemplates', r.template);
    montrer(r.template.id);
  }

  function supprimer() {
    const r = removeReportTemplate(app.ledger, patron.id);
    if (!r.ok || !confirm(`Supprimer le patron « ${patron.name} » ?`)) return;
    app.remove('reportTemplates', patron.id);
    // Le patron désigné, s'il existe encore ; sinon le général.
    choisir(tous.find((p) => p.id === ouverture.id)?.id ?? 'general');
  }

  /** Ce qu'une mise à jour a changé au patron lié affiché, dit une fois sur cet appareil (#733, point 12). */
  let maj = $state.raw<{ id: string; differences: CompositionDifferences } | undefined>(undefined);
  $effect(() => {
    if (brouillon || patron.origin?.kind !== 'linked') return;
    const blocs = reportComposition(patron)?.blocks;
    if (!blocs) return;
    const vus = blocsVus(patron.id);
    const differences = vus && compositionDifferences(vus, blocs);
    if (differences) maj = { id: patron.id, differences };
    noterLesBlocs(patron.id, blocs);
  });

  function garderPersonnel() {
    const r = makeReportTemplatePersonal(app.ledger, patron.id);
    if (!r.ok) return;
    app.upsert('reportTemplates', r.template);
    maj = undefined;
    annonce = `« ${patron.name} » est devenu personnel.`;
  }

  /** Les affichages, tels que la boucle les emploie : la table garantit que chacun reçoit son bloc. */
  const affichage = (b: ReportBlock) => AFFICHAGES[b.block] as unknown as Component<{ bloc: ReportBlock; gestes: ReturnType<typeof gestesDuBloc> }>;
  /** Ce qu'un affichage dit lui-même de ce qui manque ne se redit pas dessous : le non attribué, et la raison d'une tirelire qui ne se compare pas. */
  const resteADire = (b: ReportBlock) => (b.status === 'read' ? b.missing.filter((m) => m.reason !== 'unattributed') : b.missing);
  const phrases = (b: ReportBlock) => resteADire(b).filter((m) => !(b.status === 'read' && b.block === 'budgetComparison' && m.tirelireId));
  const duree = (b: ReportBlock) => (b.options.periods === undefined ? '' : b.options.periods === 'all' ? 'tout l’historique' : b.options.periods === 1 ? 'la période en cours' : `${b.options.periods} périodes, celle en cours comprise`);

  onMount(() => {
    // Un brouillon ne se retrouve qu'au retour d'un geste du rapport qu'il montrait.
    const { bloc, brouillon: garde } = app.rapport;
    app.rapport = { patron: patron.id, ...(bloc !== undefined && garde ? { brouillon: garde } : {}) };
    noterLePatron(patron.id);
    // Au retour d'un geste : le bloc quitté ; s'il n'a plus rien à dire, le titre, qui a changé.
    if (bloc === undefined) return;
    if (suites.some((s) => s.blocs.some((x) => x.cle === bloc))) montrerLaCible('data-cle', bloc);
    else {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    }
  });
</script>

<p class="small"><a href="#top" style="min-width:44px" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('review'); }}>‹ Bilan</a></p>
<ChoixDuPatron lu={patron} onchoisir={toucher} onvide={partirDeRien} />
<p class="small muted" data-date-lue>Rapport lu au {shortDate(app.asOf)}</p>
{#if brouillon}
  <h1 tabindex="-1" data-titre-panneau>{brouillon.titre}</h1>
  <PanneauPatron {brouillon} lit={base?.description ?? ''} {sorte} {suivi} toutLeProjet={!!apercu && !patternRequiresScope(apercu)} {muets} {erreur} onchange={composer} onenregistrer={enregistrer} onannuler={fermer} />
  {#if !enAttente}<p class="titre-apercu" data-titre-rapport={rapport?.headline.state}>{titre}</p>{/if}
{:else}
  <h1 tabindex="-1" data-titre-rapport={rapport?.headline.state}>{titre}</h1>
  <div class="actions gestes" data-gestes-patron>
    <button class="btn small" type="button" onclick={modifier}>Modifier ce patron</button>
    {#if aMoi}
      <button class="btn small" type="button" onclick={dupliquer}>Dupliquer</button>
      <button class="btn small danger" type="button" onclick={supprimer}>Supprimer</button>
    {/if}
    <button class="btn small" type="button" aria-pressed={ouverture.id === patron.id} data-ouvrir-d-office onclick={() => (ouverture.id = ouverture.id === patron.id ? undefined : patron.id)}>{ouverture.id === patron.id ? '✓ Le rapport s’ouvre sur ce patron' : 'Ouvrir le rapport sur ce patron'}</button>
  </div>
  {#if maj && maj.id === patron.id && patron.origin?.kind === 'linked'}
    <div class="card warn" data-mise-a-jour>
      <p><strong>Une mise à jour de l’application a changé la composition de ce patron.</strong></p>
      {#each LISTES as [cle, nom] (cle)}
        {#if maj.differences[cle].length}<p class="small">{nom} : {maj.differences[cle].join(', ')}.</p>{/if}
      {/each}
      {#each maj.differences.options as o, i (i)}<p class="small">{o.name} : {o.before}, devenu {o.after}.</p>{/each}
      <p class="small muted">Devenu personnel, il reste tel qu’il est maintenant et ne suit plus les mises à jour.</p>
      <div class="actions" style="margin:0"><button class="btn small" type="button" onclick={garderPersonnel}>Le garder ainsi, en patron personnel</button></div>
    </div>
  {/if}
{/if}
<p class="annonce" role="status">{annonce}</p>

{#if 'refus' in lecture}
  <div class="card warn">
    <p>{lecture.refus}</p>
    {#if aMoi && !brouillon && patternRequiresScope(patron)}<button class="btn primary" type="button" onclick={modifier}>Choisir ce qu’il doit lire</button>{/if}
  </div>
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

  {#if rapport.origin?.missing}
    {#each rapport.leftAside as x, i (i)}{#if x.kind === 'pattern'}<div class="card warn" data-patron-inconnu>{x.message}</div>{/if}{/each}
  {:else if !rapport.blocks.length && vierge}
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

  {@const reste = rapport.leftAside.filter((x) => x.kind !== 'pattern')}
  {#if reste.length}
    <h2>Laissé de côté</h2>
    <div class="card" data-laisse-de-cote>
      {#each reste as x, i (i)}<p class="small">{x.message}</p>{/each}
    </div>
  {/if}
{/if}

<style>
  h1 { margin: 4px 0 10px; font-size: 24px; overflow-wrap: anywhere; }
  .titre-apercu { margin: 4px 0 10px; font-size: 20px; font-weight: 600; overflow-wrap: anywhere; }
  h1:focus, .bloc:focus { outline: none; }
  .bloc:focus-visible, h1:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .gestes .btn { min-height: 44px; }
  .card p { overflow-wrap: anywhere; }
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
