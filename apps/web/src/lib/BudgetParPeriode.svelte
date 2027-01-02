<!--
  « Le budget, période par période » (#320, D57 : le budget d'abord), au bas du Plan depuis #473 (point 5),
  avec les mots du Plan (#474) : la période en cours et les suivantes, autant que son propre choix du
  nombre de périodes en demande, chacune telle que le Plan la dit (D06, D29, D52). Sans moyenne : les
  montants du budget, période par période. Absent sans besoin ni lissage décidé (U5, #666).
-->
<script lang="ts">
  import { app } from './state.svelte';
  import type { GesteDAvertissement } from './avertissements';
  import { money, moneyClass, shortDate } from './format';
  import { nombre, poignee } from './rapport/chiffre';
  import BarresParPeriode from './graphiques/BarresParPeriode.svelte';
  import { DEFAULT_REVIEW_HORIZON, REVIEW_HORIZONS, readBudgetAhead, readReviewAlerts, budgetAheadFigure, type PlanWarningAlert, type ReviewHorizon } from '@tirelire/core';

  let {
    geste,
    periodeRegardee,
  }: {
    /** Le geste qui mène à ce qui corrige un besoin non couvert, le même qu'en haut du Plan (#548, point 5). */
    geste: (a: PlanWarningAlert) => GesteDAvertissement | undefined;
    /** La période que le Plan regarde : en changer referme les replis (#1029, point 7). */
    periodeRegardee: string;
  } = $props();

  let horizon = $state<number>(DEFAULT_REVIEW_HORIZON);
  const budget = $derived(readBudgetAhead(app.ledger, app.asOf, horizon));
  /*
   * Ses alertes, lues au cœur sur le même horizon (#463) : dans chaque période, les besoins que les
   * revenus ne couvrent pas entièrement, avec ce qui n'en est pas couvert, comme le Plan les signale.
   */
  const alertes = $derived(readReviewAlerts(app.ledger, app.asOf, horizon, !!budget).uncovered);
  const nonCouverts = (cle: string) => alertes.filter((a) => a.period.key === cle);
  let periodesDepliees = $state<string[]>([]);
  $effect.pre(() => {
    periodeRegardee;
    periodesDepliees = [];
  });
  const chiffre = $derived(budgetAheadFigure(app.ledger, app.asOf, horizon as ReviewHorizon));
  function basculerPeriode(cle: string) {
    periodesDepliees = periodesDepliees.includes(cle) ? periodesDepliees.filter((x) => x !== cle) : [...periodesDepliees, cle];
  }
  /** La clé d'une ligne : son besoin, ou sa tirelire pour la ligne propre d'un lissage décidé (#666). */
  const cleDe = (n: { needId?: string; tirelireId: string }) => n.needId ?? `lissage:${n.tirelireId}`;
  /** Ce que dit le bouton du détail : le nombre des besoins, sans les lignes propres aux tirelires (#666). */
  const detail = (besoins: number) => (besoins ? `Détail · ${besoins} objectif${besoins > 1 ? 's' : ''}` : 'Détail');
  /** Ce que le Plan dit d'un besoin que les revenus ne couvrent pas entièrement. */
  const nonCouvert = (n: Extract<PlanWarningAlert, { code: 'unfunded' | 'reduced' }>) =>
    n.code === 'unfunded' ? `« ${n.needName ?? n.tirelireName} » n’est pas couverte par les revenus` : `« ${n.needName ?? n.tirelireName} » n’est couverte qu’en partie par les revenus`;
</script>

{#snippet periodes()}
  {#each budget!.periods as p, i (p.period.key)}
    {@const cle = p.period.key}
    {@const signales = nonCouverts(cle)}
    <div class="card" class:warn={signales.length > 0} data-periode={cle}>
      <div class="row">
        <div class="label">
          <strong>Du {shortDate(p.period.start)} au {shortDate(p.period.end)}</strong>{#if i === 0}<span class="sub"> · période en cours</span>{/if}
        </div>
        <div style="text-align:right">
          <div class="{moneyClass(p.totals.margin)}" style="font-size:17px">{money(p.totals.margin)}</div>
          <div class="sub">Reste disponible</div>
        </div>
      </div>
      <div class="small">
        {#each [['Revenus prévus', p.totals.incomes], ['Charges fixes', p.totals.fixedCharges], ['À mettre de côté', p.totals.requested], ['Couvert par les revenus', p.totals.funded]] as [k, v] (k)}
          <div style="display:flex;justify-content:space-between;gap:8px"><span class="muted">{k}</span><span class="num">{money(v as number)}</span></div>
        {/each}
      </div>
      {#each signales as n (cleDe(n))}
        {@const g = geste(n)}
        <div class="row">
          <div class="label neg">{nonCouvert(n)}</div>
          <div class="num neg">{money(n.uncovered)}<span class="sub"> non couverts</span></div>
        </div>
        {#if g}<div class="actions" style="margin:6px 0"><button class="btn small" aria-label="{g.nom}, {p.period.label}" onclick={g.aller}>{g.texte}</button></div>{/if}
      {/each}
      {#if p.needs.length}
        <div class="actions" style="margin:6px 0 0">
          <button class="btn small" aria-expanded={periodesDepliees.includes(cle)} onclick={() => basculerPeriode(cle)}>{periodesDepliees.includes(cle) ? 'Masquer le détail' : detail(p.needs.filter((n) => n.needId).length)}</button>
        </div>
      {/if}
      {#if periodesDepliees.includes(cle)}
        <div class="orders">
          {#each p.needs as n (cleDe(n))}
            <div class="row">
              <div class="label">
                {n.name}{#if n.name !== n.tirelireName}<span class="sub"> dans {n.tirelireName}</span>{/if}
                <span class="sub">{n.needId ? '' : 'lissage décidé · '}{!n.needId && n.requested < 0 ? `rend au budget ${money(-n.requested)}` : n.kind === 'payout' ? `verse au budget ${money(-n.requested)}` : `à mettre de côté ${money(n.requested)} · couvert ${money(n.funded)}`}</span>
              </div>
              {#if n.uncovered > 0}<div class="num neg">{money(n.uncovered)}<span class="sub"> non couverts</span></div>{:else if n.requested >= 0 && n.kind !== 'payout'}<div class="sub">couvert</div>{/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/each}
{/snippet}

{#if budget}
  <h2>Le budget, période par période</h2>
  <p class="chiffre" data-chiffre>{nombre(chiffre!.count, ['période', 'périodes'])}{chiffre!.uncovered ? `, dont ${chiffre!.uncovered} où un objectif n’est pas couvert` : ''}</p>
  {#key periodeRegardee}
    <details class="explication" data-explication>
      <summary>Comment lire ce chiffre</summary>
      <p class="small">La période en cours et les suivantes : ce qu’il faut mettre de côté dans chacune, ce que les revenus prévus en couvrent et le reste disponible. Des montants du budget, pas des moyennes.</p>
    </details>
  {/key}
  <div class="actions" style="margin-top:0">
    {#each REVIEW_HORIZONS as n}
      <button class="btn small" class:primary={horizon === n} onclick={() => (horizon = n)}>{n} périodes</button>
    {/each}
  </div>
  <h3>Reste disponible de chaque période</h3>
  <BarresParPeriode chaque nom="Reste disponible du budget, par période" series={[{ nom: 'Reste disponible', motif: 'plein' }]} groupes={budget.periods.map((p) => ({ cle: p.period.key, label: p.period.label, montants: [p.totals.margin] }))} />
  {#if chiffre!.long}
    {#key periodeRegardee}
      <details class="explication" data-repli>
        <summary>{poignee(chiffre!.count, ['période', 'périodes'])}</summary>
        {@render periodes()}
      </details>
    {/key}
  {:else}
    {@render periodes()}
  {/if}
{/if}

<style>
  .chiffre { margin: 4px 0; font-weight: 600; overflow-wrap: anywhere; }
</style>
