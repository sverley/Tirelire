<!-- `transfersToConfirm` (#629, points 5 et 7) : chaque virement proposé, et l'opération où la question attend. -->
<script lang="ts">
  import type { AlertOperation } from '@tirelire/core';
  import { app } from '../state.svelte';
  import { money, shortDate } from '../format';
  import type { PropsDuBloc } from './affichages';

  let { bloc, gestes }: PropsDuBloc<'transfersToConfirm'> = $props();
  const compte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';
</script>

{#snippet proposition(op: AlertOperation, comptes: string, detail: string)}
  <div class="row">
    <div class="label"><strong>{comptes}</strong><span class="sub">{detail}</span></div>
    <div class="num">{money(Math.abs(op.amount))}</div>
  </div>
  <div class="actions" data-proposition-virement={op.id}>
    <button class="btn small" type="button" aria-label="Répondre pour « {op.label} » du {shortDate(op.date)}" onclick={() => gestes.operation(op.id)}>Répondre dans Opérations</button>
  </div>
{/snippet}

{#each bloc.values.pairs as p (`${p.debitId}|${p.creditId}`)}
  {@render proposition(p.debit, `${compte(p.debit.accountId)} → ${compte(p.credit.accountId)}`, `« ${p.debit.label} » du ${shortDate(p.debit.date)}, « ${p.credit.label} » du ${shortDate(p.credit.date)}`)}
{/each}
{#each bloc.values.accounts as p (p.operationId)}
  {@const autres = p.options.map((o) => o.accountName).join(' ou ')}
  {@render proposition(p.operation, p.operation.amount > 0 ? `${autres} → ${compte(p.operation.accountId)}` : `${compte(p.operation.accountId)} → ${autres}`, `« ${p.operation.label} » du ${shortDate(p.operation.date)}`)}
{/each}
