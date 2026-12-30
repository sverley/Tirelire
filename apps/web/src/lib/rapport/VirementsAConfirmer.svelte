<!--
  `transfersToConfirm` (#629, points 5 et 7 ; D110) : les virements proposés, par couple de comptes et par sens. Un
  groupe se confirme dans Opérations, ouvert sur ses seules opérations ; chaque virement y mène aussi, à la question
  qui l'attend. Quand la liste est longue, chaque groupe se montre replié.
-->
<script lang="ts">
  import type { AlertOperation, TransferGroup } from '@tirelire/core';
  import { app } from '../state.svelte';
  import { money, shortDate } from '../format';
  import type { PropsDuBloc } from './affichages';
  import { nombre, poignee } from './chiffre';
  import { coteDuGroupe } from './gestes';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc, gestes }: PropsDuBloc<'transfersToConfirm'> = $props();
  const NOMS = ['virement', 'virements'] as const;
  const compte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? '?';
  const paires = $derived(new Map(bloc.values.pairs.map((p) => [`${p.debitId}|${p.creditId}`, p])));
  const seules = $derived(new Map(bloc.values.accounts.map((p) => [p.operationId, p])));
  const cle = (g: TransferGroup) => JSON.stringify([g.from, g.to]);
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

{#snippet virements(g: TransferGroup)}
  {#each g.pairs as { debitId, creditId } (`${debitId}|${creditId}`)}
    {@const p = paires.get(`${debitId}|${creditId}`)!}
    {@render proposition(p.debit, `${compte(p.debit.accountId)} → ${compte(p.credit.accountId)}`, `« ${p.debit.label} » du ${shortDate(p.debit.date)}, « ${p.credit.label} » du ${shortDate(p.credit.date)}`)}
  {/each}
  {#each g.accounts as id (id)}
    {@const p = seules.get(id)!}
    {@const autres = p.options.map((o) => o.accountName).join(' ou ')}
    {@render proposition(p.operation, p.operation.amount > 0 ? `${autres} → ${compte(p.operation.accountId)}` : `${compte(p.operation.accountId)} → ${autres}`, `« ${p.operation.label} » du ${shortDate(p.operation.date)}`)}
  {/each}
{/snippet}

<ListeDuBloc {bloc} noms={NOMS} compte={['virement à confirmer', 'virements à confirmer']} repli={false}>
  {#each bloc.values.groups as g (cle(g))}
    {@const titre = `${coteDuGroupe(g.from)} → ${coteDuGroupe(g.to)}`}
    <div class="groupe" data-groupe-virements={titre}>
      <div class="row">
        <div class="label"><strong>{titre}</strong><span class="sub">{nombre(g.count, NOMS)}</span></div>
        <div class="num">{money(g.total)}</div>
      </div>
      <div class="actions">
        <button class="btn small" type="button" aria-label="Confirmer dans Opérations : {titre}" onclick={() => gestes.virements(g)}>Confirmer dans Opérations</button>
      </div>
      {#if bloc.figure!.long}
        <details class="explication" data-repli>
          <summary>{poignee(g.count, NOMS)}</summary>
          {@render virements(g)}
        </details>
      {:else}
        <div class="virements">{@render virements(g)}</div>
      {/if}
    </div>
  {/each}
</ListeDuBloc>

<style>
  .groupe + .groupe { border-top: 1px solid var(--line-strong); margin-top: 12px; padding-top: 6px; }
  .label { min-width: 0; overflow-wrap: anywhere; }
  .virements { padding-left: 12px; }
</style>
