<!--
  « Ce que vos revenus permettent » (#460) : en tête des propositions ouvertes de « Tirelires proposées »,
  ce que le budget et ces propositions, gardées telles quelles, demanderaient, face aux revenus déclarés, sur
  la période en cours et les trois suivantes. Le cœur calcule (`readArbitration`, D89), la partie affiche, avec
  les rubriques du « budget, période par période ». Rien ne s'y écrit ni ne s'y tranche (I10) : elle dit les
  gestes, qui sont ceux du bloc, des écrans Tirelires et Flux prévus.
-->
<script lang="ts">
  import type { ArbitrationReading } from '@tirelire/core';
  import { app } from './state.svelte';
  import { money, moneyClass, shortDate } from './format';

  /** `verdict` : la phrase du bloc ; `seriesDeCredit` : celles que « Séries repérées » propose encore, sans les écartées. */
  let { arbitrage, verdict, seriesDeCredit }: { arbitrage: ArbitrationReading; verdict: string; seriesDeCredit: number } = $props();
  const pluriel = (n: number) => (n > 1 ? 's' : '');
</script>

<section class="arbitrage" aria-label="Ce que vos revenus permettent">
  <h3 style="margin:8px 0 4px">Ce que vos revenus permettent</h3>
  <p class="verdict" class:neg={arbitrage.verdict.kind === 'short'} style="margin:4px 0">{verdict}</p>
  {#if seriesDeCredit}
    <p class="small series-de-credit" style="margin:4px 0">
      {seriesDeCredit} série{pluriel(seriesDeCredit)} de crédit {seriesDeCredit > 1 ? 'attendent' : 'attend'} dans « Séries repérées » : en garder une là la fait compter ici, dans vos revenus.
    </p>
  {/if}
  {#if arbitrage.verdict.kind === 'short'}
    <div class="small trancher">
      <p style="margin:4px 0">Rien ne se réduit sans vous. Pour trancher :</p>
      <ul>
        <li>baissez le montant d’une proposition, ou changez sa tirelire, avec « Modifier » ;</li>
        <li>écartez-la, ou gardez-la quand même : le Plan nommera alors ce que vos revenus ne couvrent pas ;</li>
        <li>pour un objectif déjà enregistré, changez son montant ou sa priorité sur l’écran Tirelires ;</li>
        <li>ou déclarez un revenu qui manque, dans « Séries repérées » ou dans l’écran Flux prévus.</li>
      </ul>
    </div>
    <div class="actions" style="margin:6px 0">
      <button class="btn small vers-tirelires" type="button" onclick={() => app.go('tirelires')}>Ouvrir l’écran Tirelires</button>
    </div>
  {/if}
  {#each arbitrage.periods as p, i (p.period.key)}
    <div class="periode-arbitrage" data-periode-arbitrage={p.period.key}>
      <div class="row">
        <div class="label"><strong>Du {shortDate(p.period.start)} au {shortDate(p.period.end)}</strong>{#if i === 0}<span class="sub"> · période en cours</span>{/if}</div>
        <div class="num {moneyClass(p.totals.margin)}">{money(p.totals.margin)}<span class="sub">Reste disponible</span></div>
      </div>
      <div class="small">
        {#each [['Revenus prévus', p.totals.incomes], ['Charges fixes', p.totals.fixedCharges], ['À mettre de côté', p.totals.requested], ['Couvert par les revenus', p.totals.funded]] as const as [k, v] (k)}
          <div class="rubrique"><span class="muted">{k}</span><span class="num">{money(v)}</span></div>
        {/each}
      </div>
      {#each p.uncovered as n, j (j)}
        <div class="row non-couvert">
          <div class="label">
            {n.name}{#if n.name !== n.tirelireName}<span class="sub"> dans {n.tirelireName}</span>{/if}
            <span class="sub">{n.proposalKey ? 'proposé · ' : ''}{n.kind ? '' : 'lissage décidé · '}à mettre de côté {money(n.requested)} · couvert {money(n.funded)}</span>
          </div>
          <div class="num neg">{money(n.uncovered)}<span class="sub">non couverts</span></div>
        </div>
      {/each}
    </div>
  {/each}
</section>

<style>
  .arbitrage { border-top: 1px solid var(--line, #ddd); margin-top: 8px; padding-bottom: 8px; }
  .trancher ul { margin: 4px 0; padding-left: 20px; }
  .periode-arbitrage { border-top: 1px solid var(--line, #ddd); padding: 6px 0; }
  .rubrique { display: flex; justify-content: space-between; gap: 8px; }
  .non-couvert .label { min-width: 0; overflow-wrap: anywhere; }
  .num .sub { display: block; }
</style>
