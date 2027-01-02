<!--
  Ce que la lecture de la banque a rendu, compte par compte (#1004, points 11 et 12) : depuis quand elle porte et pourquoi, ce qui
  est en attente ou laissé de côté (#1099), ce qui manque, et pourquoi ; et où aller pour remonter plus loin ou lire le journal.
-->
<script lang="ts">
  import { bankFromText, bankLeftAsideText, bankPendingFigure, bankPendingText, bankSkippedText } from '@tirelire/core';
  import { app } from './state.svelte';
  import ListeDuBloc from './rapport/ListeDuBloc.svelte';
  import { money, moneyClass, shortDate } from './format';
  import type { LectureDeLaBanque } from './banque.svelte';

  /** `remonter` : ferme cet aperçu et mène au choix de la date ; sans lui, rien ne l'offre. */
  let { lecture, remonter }: { lecture: LectureDeLaBanque; remonter?: () => void } = $props();
  const aussiLoin = $derived(lecture.lus.every((l) => !l.plan.from || l.shortened));
  const aExpliquer = $derived(lecture.lus.some((l) => l.statement.leftAside.length || !l.statement.accounts.some((a) => a.transactions.length)));
  function voirLeJournal() {
    app.banque.aDeplier = 'journal';
    app.go('bank');
  }
  const nom = (id: string | undefined) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';
</script>

<div class="card" data-lecture-de-la-banque>
  {#each lecture.lus as { plan, statement, shortened } (plan.bank.name + plan.account.key)}
    <div class="row">
      <div class="label">{nom(plan.accountId)}<span class="sub">{plan.bank.name} · {plan.account.name}</span>
        {#if shortened}
          <span class="sub">La banque a refusé de remonter : la lecture partait {bankFromText(plan)}. {shortened.firstDay ? `La lecture porte depuis le ${shortDate(shortened.firstDay)}.` : 'Elle n’a donné aucune opération.'}{shortened.gapSince ? ` Des opérations peuvent manquer depuis le ${shortDate(shortened.gapSince)}, la dernière importée : importez un fichier de la banque pour les combler.` : ''}</span>
        {:else}
          <span class="sub">Lu {bankFromText(plan)}.{#if !statement.accounts.some((a) => a.transactions.length)} La banque n’a donné aucune opération.{/if}</span>
        {/if}
        {#if statement.pending.length}<span class="sub">{bankPendingText(statement.pending.length)}</span>{/if}
        {#if statement.leftAside.length}<span class="sub">{bankLeftAsideText(statement.leftAside)}</span>{/if}
      </div>
      <div class="num">{statement.lecture.rows.length}</div>
    </div>
    {#if statement.pending.length}
      <div data-en-attente>
        <ListeDuBloc bloc={{ figure: bankPendingFigure(statement.pending), options: {}, values: {} }} noms={['opération en attente', 'opérations en attente']}>
          {#each statement.pending as o, i (i)}
            <div class="row"><div class="label">{o.label}<span class="sub">{shortDate(o.date)} · en attente</span></div><div class={moneyClass(o.amount)}>{money(o.amount)}</div></div>
          {/each}
        </ListeDuBloc>
      </div>
    {/if}
  {/each}
  {#each lecture.manques as { plan, failure } (plan.bank.name + plan.account.key)}
    <div class="row" data-compte-manque><div class="label">{nom(plan.accountId)} : pas lu<span class="sub">{plan.bank.name} · {plan.account.name}</span><span class="sub">{failure.message}</span></div></div>
  {/each}
  {#each lecture.passes as p (p.bank.name + p.account.key)}
    <div class="row"><div class="label">{p.bank.name} · {p.account.name}<span class="sub">{bankSkippedText(p.skipped!, p.account)}</span></div></div>
  {/each}
  {#if remonter && ((lecture.lus.length && !aussiLoin) || aExpliquer)}
    <div class="actions" style="margin-bottom:0">
      {#if !aussiLoin}<button class="btn small" onclick={remonter}>Remonter plus loin</button>{/if}
      {#if aExpliquer}<button class="btn small" onclick={voirLeJournal}>Voir le journal</button>{/if}
    </div>
  {/if}
</div>
{#if lecture.statement.lecture.errors.length}
  <div class="warnings">
    {#each lecture.statement.lecture.errors as e (e.line)}<div>Opération n°{e.line}, illisible : {e.message}</div>{/each}
  </div>
{/if}
