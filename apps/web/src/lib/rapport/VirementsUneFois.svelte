<!-- `oneOffTransfers` (#629, point 5) : d'où, vers où, combien, pourquoi, et la date limite. Une répartition qui attend et une avance s'y disent sans être à faire (#845). -->
<script lang="ts">
  import type { OneOffTransfer } from '@tirelire/core';
  import { app } from '../state.svelte';
  import { money, shortDate } from '../format';
  import type { PropsDuBloc } from './affichages';
  import ListeDuBloc from './ListeDuBloc.svelte';

  let { bloc, gestes }: PropsDuBloc<'oneOffTransfers'> = $props();
  const compte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? 'compte principal';
  const tirelire = (id: string | undefined) => app.ledger.tirelires.find((t) => t.id === id)?.name;
  const POURQUOI: Record<OneOffTransfer['kind'], string> = {
    exceptional: 'Complément exceptionnel, en plus du virement permanent',
    settlement: 'Règlement entre les deux comptes',
    toReturn: 'Hors tirelires sur ce compte, à rapatrier',
    uncovered: 'Tirelires non couvertes par le solde du compte',
    negativeBalance: 'Solde du compte négatif, à couvrir',
    back: 'À ramener avant un paiement',
    betweenAccounts: 'L’argent de cette tirelire n’est pas sur le compte où vous la placez',
    waitingSplit: 'Déjà viré : la répartition de ce virement attend',
    advance: 'Viré en avance, à surveiller : il restera d’autant moins à virer les mois suivants',
  };
</script>

<ListeDuBloc {bloc} noms={['virement', 'virements']} compte={['virement à faire', 'virements à faire']}>
  {#each bloc.values.transfers as t, i (i)}
    <div class="row" data-virement={t.kind}>
      <div class="label" style="min-width:0;overflow-wrap:anywhere">
        <strong>{compte(t.fromAccountId)} → {compte(t.toAccountId)}</strong>
        <span class="sub">{POURQUOI[t.kind]}{t.date ? ` · « ${t.label} » du ${shortDate(t.date)}` : ''}{tirelire(t.tirelireId) ? ` · ${tirelire(t.tirelireId)}` : ''}</span>
        {#if t.before}<span class="sub" class:neg={t.late}>avant le {shortDate(t.before)}{t.late ? ', en retard' : ''}</span>{/if}
        {#if t.status === 'watch' && t.kind !== 'waitingSplit' && t.kind !== 'advance'}<span class="sub">petit écart, à surveiller</span>{/if}
      </div>
      <div class="num">{money(t.amount)}</div>
    </div>
  {/each}
</ListeDuBloc>
<div class="actions"><button class="btn small" type="button" onclick={gestes.aAjuster}>Ouvrir « À ajuster »</button></div>
