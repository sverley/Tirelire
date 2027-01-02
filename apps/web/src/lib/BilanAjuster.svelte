<!--
  « À ajuster », le deuxième groupe du Bilan (#473, point 3) : sur la période en cours et les trois
  suivantes, dans cet ordre, les échéances en manque et leur réponse, les manques des soldes prévus, les
  réserves en attente (#665), le train de vie à tenir (#57), les propositions que le réel fait au budget, les virements tirés du réel de la période en cours, ce qui est à ramener d'abord (#590), puis, par compte, les répartitions qui attendent, ce qui a été viré en avance (#845) et le reste, les
  avertissements qui se lisent sur un solde, puis les séries repérées et les tirelires proposées. Le cœur les lit et les compte
  (`readToAdjust`, D89) ; ce groupe les affiche ; les propositions ont leurs gestes et leur simulation dans `PropositionsBudget` (#570).
-->
<script lang="ts">
  import { app } from './state.svelte';
  import { money, shortDate } from './format';
  import Manque from './Manque.svelte';
  import RemedeManque from './RemedeManque.svelte';
  import PropositionsBudget from './PropositionsBudget.svelte';
  import SeriesReperees from './SeriesReperees.svelte';
  import TireliresProposees from './TireliresProposees.svelte';
  import { CLOSING_GESTURE, closingTransfer, remainingToTransfer, type BalanceWarningAlert, type PlanTransfer, type SurplusReading, type ToAdjust } from '@tirelire/core';

  /** `ouvrir` : la proposition que montre d'abord l'écran, par sa clé (#570, point 12). */
  let { aAjuster, nbPoints, hasImported, ouvrir }: { aAjuster: ToAdjust; nbPoints: number; hasImported: boolean; ouvrir?: string | undefined } = $props();

  type ResteDuCompteClos = Extract<BalanceWarningAlert, { code: 'closedAccountBalance' }>;
  /** Le virement de fermeture d'un compte clos, tel que le point le dit : une saisie, écrite d'un geste (#12, point 9). */
  function enregistrerLaFermeture(accountId: string) {
    const f = closingTransfer(app.ledger, accountId, app.asOf);
    if (f) app.applyEcriture(f.ecriture);
  }

  /** Les deux blocs qui ouvrent un panneau : un seul à la fois sur l'écran (#458, point 8 ; #459, point 9). */
  let series = $state<ReturnType<typeof SeriesReperees>>();
  let proposees = $state<ReturnType<typeof TireliresProposees>>();

  const v = $derived(aAjuster.transfers);
  const accountsById = $derived(new Map(app.ledger.accounts.map((a) => [a.id, a])));
  const vide = $derived(nbPoints === 0);
  const nomDuCompte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? id;

  /** Ce que dit le non affecté d'un compte (#589, point 8). */
  const NON_AFFECTE: Record<SurplusReading['kind'], string> = {
    toReturn: 'Hors tirelires sur ce compte, à rapatrier',
    uncovered: 'Tirelires non couvertes par le solde',
    negativeBalance: 'Solde du compte négatif, à couvrir depuis le compte principal',
  };

  /** Ce qu'il reste à virer pour cette tirelire dans la période, comme le Plan le disait. */
  function aVirer(t: PlanTransfer, tirelireId: string): string | undefined {
    const reste = remainingToTransfer(t, tirelireId);
    if (!reste) return undefined;
    return `à virer : ${money(reste.amount)}${limite(reste)}${reste.status === 'watch' ? ' · petit écart, à surveiller' : ''}`;
  }
  /** La date limite d'un virement qu'appelle un paiement à venir (#590). */
  const limite = (x: { before?: string; late?: true }) => (x.before ? ` avant le ${shortDate(x.before)}${x.late ? ', en retard' : ''}` : '');
  /** Les tirelires d'un virement : celles que le compte dote, puis celles qu'un paiement à venir y amène. */
  const tireliresDe = (t: PlanTransfer) => [
    ...t.breakdown.map((b) => ({ tirelireId: b.tirelireId, tirelireName: b.tirelireName })),
    ...t.orders.filter((o) => !t.breakdown.some((b) => b.tirelireId === o.tirelireId)),
  ];
  /** L'écran Opérations, sur celle dont la répartition attend (#845). */
  function ouvrirLaRepartition(id: string) {
    app.operationAMontrer = id;
    app.go('operations');
  }
  /** La carte d'un compte dont le seul virement est à ramener n'aurait rien à dire : ce qui est à ramener a ses lignes. */
  const cartes = $derived(v.accounts.filter((t) => (t.charges?.remaining ?? 0) > 0 || t.exceptional > 0 || t.settlement !== 0 || t.surplus !== 0 || t.orders.some((o) => remainingToTransfer(t, o.tirelireId))));
  /** Les comptes qui ont une carte : un virement tiré du réel à y lire, une répartition qui attend, ou une avance (#845). */
  const comptes = $derived([
    ...cartes.map((t) => ({ accountId: t.accountId, accountName: t.accountName, t: t as PlanTransfer | undefined })),
    ...[...new Map([...v.waiting, ...v.advances].map((x) => [x.accountId, x.accountName]))].filter(([id]) => !cartes.some((t) => t.accountId === id)).map(([accountId, accountName]) => ({ accountId, accountName, t: undefined })),
  ]);
</script>

{#if vide}
  <div class="empty" data-rien-a-ajuster>
    Rien à ajuster pour l’instant. Ce groupe se remplit quand une échéance ne sera pas réunie à temps par les virements permanents, quand un solde prévu passe sous zéro, quand une réserve avance sa part en attendant un revenu, quand vos dépenses dépassent une mise de côté que vous avez changée, quand le réel fait une proposition au budget ou quand un virement est à faire ce mois-ci{hasImported ? ', et quand des séries se repèrent dans vos opérations importées ou que vos dépenses demandent une tirelire' : ''}.
  </div>
{/if}

{#if aAjuster.dueDates.length}
  <h2>Échéances en manque</h2>
  <p class="muted small">Ce qui ne sera pas réuni à temps par les virements permanents, sur la période en cours et les trois suivantes. Rien ne se lisse sans vous : acceptez, modifiez ou refusez la proposition.</p>
  <div class="card warn">
    {#each aAjuster.dueDates as m (m.needId + m.dueDate)}
      <Manque manque={m} />
    {/each}
  </div>
{/if}

{#if aAjuster.shortfalls.length}
  <h2>Soldes prévus en manque</h2>
  <div class="card warn">
    {#each aAjuster.shortfalls as s (`${s.kind}|${s.id}`)}
      <div class="row" data-manque-solde={s.id}>
        <div class="label">
          {s.name}<span class="sub">{s.kind === 'account' ? 'compte' : 'tirelire'} · {s.period.label}</span>
          <span class="sub neg">Manque : <span class="num">{money(s.amount)}</span> le {shortDate(s.date)}</span>
          <RemedeManque cover={s.cover} />
          {#if s.recurs}<span class="sub" data-manque-revient={s.recurs}>Revient dans {s.recurs === 1 ? 'une autre période' : `${s.recurs} autres périodes`} du Bilan.</span>{/if}
        </div>
        <div class="num neg">{money(s.amount)}</div>
      </div>
    {/each}
  </div>
{/if}

{#if aAjuster.awaitingReserves.length}
  <h2>Réserves en attente</h2>
  <div class="card">
    {#each aAjuster.awaitingReserves as r (r.tirelireId)}
      <div class="row" data-reserve-en-attente={r.tirelireId}>
        <div class="label">{r.message}</div>
      </div>
    {/each}
  </div>
{/if}

{#if aAjuster.lifestyle.length}
  <h2>Train de vie à tenir</h2>
  <div class="card">
    {#each aAjuster.lifestyle as x (x.tirelireId)}
      <div class="row" data-train-de-vie={x.tirelireId}>
        <div class="label">
          {x.message}
          {#if x.needId}
            <span class="actions"><button class="btn small" type="button" aria-label={`Modifier cet objectif : « ${x.tirelireName} »`} onclick={() => app.corriger('tirelires', undefined, { quoi: 'besoin', id: x.needId! })}>Modifier cet objectif</button></span>
          {/if}
        </div>
      </div>
    {/each}
  </div>
{/if}

<PropositionsBudget propositions={aAjuster.proposals} {ouvrir} />

{#if comptes.length || v.accounts.length || v.back.length || v.otherGaps.length}
  <h2>Virements à faire ce mois-ci</h2>
  <p class="muted small">Lus sur les soldes au {shortDate(app.asOf)}, pour la période en cours : à faire chez votre banque.</p>
  {#if v.back.length}
    <div class="card" data-a-ramener>
      {#each v.back as g (g.tirelireId + g.fromAccountId + g.toAccountId)}
        <div class="row" data-retour={g.tirelireId}>
          <div class="label">
            {g.tirelireName}
            <span class="sub">à ramener de « {nomDuCompte(g.fromAccountId)} » vers « {nomDuCompte(g.toAccountId)} »{limite(g)}{g.status === 'watch' ? ' · petit écart, à surveiller' : ''}</span>
          </div>
          <div class="num">{money(g.amount)}</div>
        </div>
      {/each}
    </div>
  {/if}
  {#each comptes as { accountId, accountName, t } (accountId)}
    <div class="card" data-virements-compte={accountId}>
      <div class="row"><div class="label"><strong>{accountName}</strong></div></div>
      {#each v.waiting.find((w) => w.accountId === accountId)?.splits ?? [] as s (s.operationId)}
        <div class="row" data-repartition-attend={s.operationId}>
          <div class="label" style="min-width:0;overflow-wrap:anywhere">
            La répartition de ce {s.takenBack ? 'retour' : 'virement'} attend
            <span class="sub">« {s.operationLabel} » du {shortDate(s.date)} · déjà compté ici comme réparti</span>
            <span class="actions"><button class="btn small" type="button" aria-label={`Voir la répartition : « ${s.operationLabel} » du ${shortDate(s.date)}`} onclick={() => ouvrirLaRepartition(s.operationId)}>Voir la répartition</button></span>
          </div>
          <div class="num">{money(s.amount)}</div>
        </div>
      {/each}
      {#each v.advances.filter((x) => x.accountId === accountId) as x (x.tirelireId)}
        <div class="row" data-avance={x.tirelireId}>
          <div class="label" style="min-width:0;overflow-wrap:anywhere">{x.tirelireName}<span class="sub">viré en avance, à surveiller : rien à faire, il restera d’autant moins à virer les mois suivants</span></div>
          <div class="num">{money(x.amount)}</div>
        </div>
      {/each}
      {#if t}
      {#each tireliresDe(t) as b (b.tirelireId)}
        {@const texte = aVirer(t, b.tirelireId)}
        {#if texte}
          <div class="row"><div class="label">{b.tirelireName}<span class="sub">{texte}</span></div></div>
        {/if}
      {/each}
      {#if t.charges && t.charges.remaining > 0}
        <div class="row" data-reste-charges><div class="label">Charges fixes payées de ce compte<span class="sub">à virer : {money(t.charges.remaining)}{t.charges.status === 'watch' ? ' · petit écart, à surveiller' : ''}</span></div></div>
      {/if}
      {#if t.exceptional > 0}
        <div class="row"><div class="label">Complément exceptionnel ce mois</div><div class="num neg">{money(t.exceptional)}</div></div>
      {/if}
      {#if t.settlement !== 0}
        <div class="row">
          <div class="label">{t.settlement > 0 ? `Règlement : le compte principal doit à ${t.accountName}` : `Règlement : ${t.accountName} doit au compte principal`}</div>
          <div class="num">{money(Math.abs(t.settlement))}</div>
        </div>
      {/if}
      {#if t.surplus !== 0}
        {@const lu = v.surplusReadings[t.accountId]!}
        <div class="row" data-non-affecte={lu.kind}>
          <div class="label">{NON_AFFECTE[lu.kind]}{#if lu.status === 'watch'}<span class="sub">petit écart, à surveiller</span>{/if}</div>
          <div class="num">{money(Math.abs(t.surplus))}</div>
        </div>
      {/if}
      {/if}
    </div>
  {/each}
  {#if v.accounts.length || comptes.length}
    <div class="row total">
      <div class="label">Total net à sortir du compte principal{#if v.leftAside.length}<span class="sub">sans ce qui se lirait sur le solde de {v.leftAside.map(nomDuCompte).join(', ')}, inconnu : seule la part permanente y est comptée</span>{/if}</div>
      <div class="num">{money(v.netOut)}</div>
    </div>
  {/if}
  {#if v.otherGaps.length}
    <h3>Écarts entre deux comptes</h3>
    <div class="card">
      {#each v.otherGaps as g (g.tirelireId + g.fromAccountId)}
        <div class="row">
          <div class="label">
            {g.tirelireName}
            <span class="sub">{accountsById.get(g.fromAccountId)?.name ?? '?'} → {accountsById.get(g.toAccountId)?.name ?? '?'} · {g.status === 'watch' ? 'à surveiller' : 'à faire'}</span>
          </div>
          <div class="num">{money(g.amount)}</div>
        </div>
      {/each}
    </div>
  {/if}
{/if}

<!-- Ce qu'il reste sur un compte clos (#12, points 8 à 11) : son message dit ce que le geste écrira, avant tout clic (I10). -->
{#snippet gesteDuCompteClos(w: ResteDuCompteClos)}
  <div class="actions" style="margin:6px 0 0" data-compte-clos={w.accountId}>
    {#if w.transfer}
      <button class="btn small primary" type="button" aria-label={`${CLOSING_GESTURE} : « ${w.accountName} »`} onclick={() => enregistrerLaFermeture(w.accountId)}>{CLOSING_GESTURE}</button>
    {:else if w.kind === 'unallocatedTransfer'}
      <button class="btn small" type="button" aria-label={`Voir les opérations : « ${w.accountName} »`} onclick={() => app.go('operations')}>Voir les opérations</button>
    {:else}
      <button class="btn small" type="button" aria-label={`Ouvrir le compte : « ${w.accountName} »`} onclick={() => app.ouvrirLeCompte(w.accountId)}>Ouvrir le compte</button>
    {/if}
  </div>
{/snippet}

{#if aAjuster.warnings.length}
  <div class="warnings">
    {#each aAjuster.warnings as w, i (i)}
      <div data-periode-avertie={w.period.key}>{w.message}<span class="sub">{` · ${w.period.label}`}</span>{#if w.code === 'closedAccountBalance'}{@render gesteDuCompteClos(w)}{/if}</div>
    {/each}
  </div>
{/if}

{#if hasImported}
  <SeriesReperees bind:this={series} onouvrir={() => proposees?.fermerPanneau()} />
  <TireliresProposees bind:this={proposees} onouvrir={() => series?.fermerPanneau()} />
{/if}
