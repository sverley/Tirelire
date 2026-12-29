<!-- Ce que la lecture de la banque a rendu, compte par compte (#1004, points 11 et 12) : depuis quand elle porte, ce qui manque, et pourquoi. -->
<script lang="ts">
  import { bankSkippedText } from '@tirelire/core';
  import { app } from './state.svelte';
  import { shortDate } from './format';
  import type { LectureDeLaBanque } from './banque.svelte';

  let { lecture }: { lecture: LectureDeLaBanque } = $props();
  const nom = (id: string | undefined) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';
</script>

<div class="card" data-lecture-de-la-banque>
  {#each lecture.lus as { plan, statement, shortened } (plan.bank.name + plan.account.key)}
    <div class="row">
      <div class="label">{nom(plan.accountId)}<span class="sub">{plan.bank.name} · {plan.account.name}</span>
        {#if shortened}
          <span class="sub">La banque a refusé de remonter jusqu’au {shortDate(plan.from!)}. {shortened.firstDay ? `La lecture porte depuis le ${shortDate(shortened.firstDay)}.` : 'Elle n’a donné aucune opération.'}{shortened.gapSince ? ` Des opérations peuvent manquer depuis le ${shortDate(shortened.gapSince)}, la dernière importée : importez un fichier de la banque pour les combler.` : ''}</span>
        {:else}
          <span class="sub">{plan.from ? `Lu depuis le ${shortDate(plan.from)}` : 'Lu aussi loin que la banque le donne'}</span>
        {/if}
        {#if statement.notBooked}<span class="sub">{statement.notBooked === 1 ? 'Une opération pas encore comptabilisée est laissée de côté' : `${statement.notBooked} opérations pas encore comptabilisées sont laissées de côté`}.</span>{/if}
      </div>
      <div class="num">{statement.lecture.rows.length}</div>
    </div>
  {/each}
  {#each lecture.manques as { plan, failure } (plan.bank.name + plan.account.key)}
    <div class="row" data-compte-manque><div class="label">{nom(plan.accountId)} : pas lu<span class="sub">{plan.bank.name} · {plan.account.name}</span><span class="sub">{failure.message}</span></div></div>
  {/each}
  {#each lecture.passes as p (p.bank.name + p.account.key)}
    <div class="row"><div class="label">{p.bank.name} · {p.account.name}<span class="sub">{bankSkippedText(p.skipped!, p.account)}</span></div></div>
  {/each}
</div>
{#if lecture.statement.lecture.errors.length}
  <div class="warnings">
    {#each lecture.statement.lecture.errors as e (e.line)}<div>Opération n°{e.line}, illisible : {e.message}</div>{/each}
  </div>
{/if}
