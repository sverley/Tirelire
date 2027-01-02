<!--
  Les propositions que le réel fait au budget (D96, #570, #632) : chacune avec ses gestes, sur place, et la case qui
  l'ajoute aux choix que l'on envisage. Dès une case cochée, la carte du bas dit ce que ces choix donnent ensemble,
  avant de les accepter ; cocher n'écrit rien (I10). Les gestes, leur nom et leur ordre, ce qui se coche, ce qui se
  contredit, la simulation et les phrases viennent du cœur (D89) : l'écran ne connaît pas les genres de propositions.
-->
<script lang="ts">
  import { app } from './state.svelte';
  import { revealed } from './actions';
  import { inputToCents, money } from './format';
  import { proposalKey, readAdjustmentChoices, simulateAdjustments, type AdjustmentOption, type AdjustmentSimulation, type RealProposal } from '@tirelire/core';

  let { propositions, ouvrir }: { propositions: RealProposal[]; ouvrir?: string | undefined } = $props();

  const choix = $derived(readAdjustmentChoices(app.ledger, app.asOf, propositions));
  /** Les propositions cochées ; celle qui ne se lit plus, ou qui a sa réponse, sort des choix. */
  let cochees = $state.raw<string[]>([]);
  $effect(() => {
    const restent = cochees.filter((k) => choix.some((c) => c.key === k && c.option));
    if (restent.length !== cochees.length) cochees = restent;
  });
  const retenues = $derived(
    choix.reduce<string[]>((dites, c) => (c.option && cochees.includes(c.key) && !c.conflicts.some((x) => dites.includes(x.key)) ? [...dites, c.key] : dites), []),
  );
  /** Ce que les choix donnent ensemble, ou le refus du cœur. */
  const essai = $derived.by((): { simulation?: AdjustmentSimulation; erreur?: string } => {
    if (!retenues.length) return {};
    try {
      return { simulation: simulateAdjustments(app.ledger, app.asOf, retenues) };
    } catch (err) {
      return { erreur: err instanceof Error ? err.message : String(err) };
    }
  });
  const simulation = $derived(essai.simulation);

  /** Ce que la dernière acceptation a écrit, et le refus d'un geste, sous sa ligne ou sous l'ensemble. */
  let fait = $state('');
  let refus = $state<{ key: string; message: string } | undefined>(undefined);
  /** Le panneau d'un geste qui demande un choix — une nouvelle cible, ou où va l'argent —, un à la fois ; son titre est figé à l'ouverture (D59). */
  let panneau = $state<{ key: string; titre: string; destinations?: NonNullable<AdjustmentOption['destinations']> } | undefined>(undefined);
  let cible = $state('');
  /** Le rang de la destination choisie ; vide tant que rien n'est choisi. */
  let destination = $state('');

  const ENSEMBLE = 'ensemble';
  const conflit = (i: number) => choix[i]!.conflicts.find((x) => retenues.includes(x.key));

  function cocher(key: string) {
    fait = '';
    refus = undefined;
    cochees = cochees.includes(key) ? cochees.filter((k) => k !== key) : [...cochees, key];
  }

  let dit = $state<HTMLElement>();
  function suite(key: string, r: { message?: string; erreur?: string }) {
    refus = r.erreur ? { key, message: r.erreur } : undefined;
    fait = r.message ?? '';
    if (!r.erreur) panneau = undefined;
    if (fait) dit?.scrollIntoView({ block: 'nearest' });
  }

  function repondre(p: RealProposal, { gesture, label, destinations }: AdjustmentOption) {
    const key = proposalKey(p.subject);
    if (gesture !== 'raiseTarget' && !destinations) return suite(key, app.repondreProposition(key, gesture));
    // Un champ libre attend « Enregistrer » (D97) ; la destination aussi : rien ne s'écrit avant le choix.
    const nom = 'needName' in p && p.needName ? p.needName : 'tirelireName' in p ? p.tirelireName : '';
    panneau = { key, titre: `${label} — ${nom}`, ...(destinations ? { destinations } : {}) };
    cible = '';
    destination = '';
    refus = undefined;
  }

  function enregistrer(e: Event, key: string) {
    e.preventDefault();
    const vers = panneau?.destinations;
    if (!vers) return suite(key, app.repondreProposition(key, 'raiseTarget', inputToCents(cible)));
    suite(key, app.repondreProposition(key, 'elsewhere', undefined, vers[Number(destination)]!.tirelireId));
  }

  /** Amène à l'écran la proposition où une ligne du Bilan mène, et y pose le focus. */
  function montree(node: HTMLElement, voulue: boolean) {
    if (!voulue) return;
    node.scrollIntoView({ block: 'center' });
    node.focus({ preventScroll: true });
  }
</script>

{#if propositions.length || fait}
  <h2>Propositions sur le budget</h2>
  <p class="small saved" role="status" style="margin:0" data-fait bind:this={dit}>{fait}</p>
  <div class="card">
    {#each propositions as p, i (proposalKey(p.subject))}
      {@const key = choix[i]!.key}
      {@const option = choix[i]!.option}
      {@const contredite = conflit(i)}
      {@const devenir = simulation?.outcomes.find((o) => o.key === key)?.message}
      <div class="row" data-proposition={p.code} id="proposition-{key}" tabindex="-1" use:montree={ouvrir === key}>
        <div class="label">
          {p.message}
        </div>
      </div>
      <div class="actions" style="margin:0 0 6px" data-gestes={key}>
        {#if option}
          <label class="btn small essai">
            <input type="checkbox" checked={retenues.includes(key)} disabled={!!contredite} onchange={() => cocher(key)} aria-describedby="proposition-{key}{contredite ? ` contredite-${key}` : ''}" />
            Envisager « {option.label} »
          </label>
        {/if}
        {#each p.options as o (o.gesture)}
          <button class="btn small" type="button" aria-describedby="proposition-{key}" onclick={() => repondre(p, o)}>{o.label}</button>
        {/each}
      </div>
      {#if contredite}<p class="small muted" style="margin:0 0 6px" id="contredite-{key}">{contredite.reason}</p>{/if}
      {#if devenir}<p class="small" style="margin:0 0 6px" data-devenir={key}>{devenir}</p>{/if}
      {#if refus?.key === key && panneau?.key !== key}<div class="err" role="alert">{refus.message}</div>{/if}
      {#if panneau?.key === key}
        <form class="edit attached" use:revealed onsubmit={(e) => enregistrer(e, key)}>
          <p class="titre-panneau">{panneau.titre}</p>
          {#if panneau.destinations}
            <label class="f">Où va l’argent ?
              <select bind:value={destination} required>
                <option value="" disabled>Choisir…</option>
                {#each panneau.destinations as d, i (d.tirelireId)}<option value={String(i)}>{d.label}</option>{/each}
              </select>
            </label>
          {:else}
            <label class="f">Nouvelle cible (€) <input bind:value={cible} inputmode="decimal" /></label>
          {/if}
          {#if refus?.key === key}<div class="err" role="alert">{refus.message}</div>{/if}
          <div class="actions" style="margin:0">
            <button class="btn primary" type="submit" disabled={!!panneau.destinations && destination === ''}>Enregistrer</button>
            <button class="btn" type="button" onclick={() => ((panneau = undefined), (refus = undefined))}>Annuler</button>
          </div>
        </form>
      {/if}
    {/each}
  </div>
{/if}

{#if essai.erreur}<div class="err" role="alert">{essai.erreur}</div>{/if}
{#if simulation}
  {@const n = retenues.length}
  <section class="card accent" aria-label="Ce que donnent vos choix" data-simulation>
    <h3 style="margin-top:0">Ce que donnent vos choix</h3>
    <p class="muted small">Sur la période en cours et les trois suivantes. Rien n’est écrit tant que vous n’acceptez pas.</p>

    <div data-marges>
      {#if simulation.margins.length}
        <p style="margin:6px 0"><strong>Reste disponible</strong> <span class="small muted">minimum à garder de {money(simulation.cushion)}</span></p>
        {#each simulation.margins as m (m.period.key)}
          <div class="row"><div class="label">{m.period.label}</div><div class="num avant-apres">{money(m.before)} → <strong>{money(m.after)}</strong></div></div>
        {/each}
      {:else}
        <p>Le reste disponible ne change dans aucune de ces périodes.</p>
      {/if}
    </div>

    <div data-ordres>
      {#if simulation.orders.length}
        {#each simulation.orders as t (t.accountId)}
          <p style="margin:12px 0 6px"><strong>Ordre permanent vers {t.accountName}</strong></p>
          {#each t.periods as x (x.period.key)}
            <div class="row">
              <div class="label">
                {x.period.label}
                {#if x.recordedBefore !== x.recordedAfter}
                  <span class="sub">ordre enregistré : {x.recordedBefore === undefined ? 'aucun' : money(x.recordedBefore)} → {x.recordedAfter === undefined ? 'aucun' : money(x.recordedAfter)}</span>
                {:else if x.recordedAfter !== undefined}
                  <span class="sub">ordre enregistré : {money(x.recordedAfter)}</span>
                {/if}
              </div>
              <div class="num avant-apres">{#if x.before === x.after}{money(x.after)}{:else}{money(x.before)} → <strong>{money(x.after)}</strong>{/if}</div>
            </div>
          {/each}
        {/each}
      {:else}
        <p>Aucun ordre permanent ne change.</p>
      {/if}
    </div>

    {#if simulation.obstacles.length}
      <div class="warnings" style="margin-top:12px" data-gene>
        {#each simulation.obstacles as g, i (i)}<div>{g.message}</div>{/each}
      </div>
    {/if}
    {#if refus?.key === ENSEMBLE}<div class="err" role="alert">{refus.message}</div>{/if}
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" type="button" onclick={() => suite(ENSEMBLE, app.accepterPropositions(retenues))}>{n === 1 ? 'Accepter le choix coché' : `Accepter les ${n} choix cochés`}</button>
    </div>
  </section>
{/if}

<style>
  .essai { display: flex; gap: 6px; align-items: center; text-align: left; white-space: normal; }
  .avant-apres { text-align: right; }
  /* Un nom de compte ou de tirelire long passe à la ligne dans son bouton (#930). */
  [data-gestes] .btn { white-space: normal; text-align: left; }
</style>
