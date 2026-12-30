<!--
  Les matelas au suivi (D98, #757, point 4) : pour chacun, ce qu'il retient sur son plafond, ce qu'il a
  absorbé sur les douze dernières périodes et les dépassements en cause ; puis ce qu'ils retiennent
  ensemble, à part des objectifs, qui est le total de leur chiffre (D110, #1030). À la date de lecture, lu au cœur (`readBuffers`) ; absent sans matelas.
-->
<script lang="ts">
  import { app } from './state.svelte';
  import { money, shortDate } from './format';
  import BarreVersMontant from './graphiques/BarreVersMontant.svelte';
  import ListeDuBloc from './rapport/ListeDuBloc.svelte';
  import { readBuffers } from '@tirelire/core';

  const lus = $derived(readBuffers(app.ledger, app.asOf));
  let ouvert = $state(false);
</script>

{#if lus.buffers.length}
  <h2>Matelas</h2>
  <div class="card" data-matelas>
    <ListeDuBloc bloc={{ figure: lus.figure, options: {}, values: {} }} noms={['matelas', 'matelas']} explication="Ce que chaque matelas retient au {shortDate(app.asOf)} pour les aléas des charges, à part de l’épargne des objectifs." bind:ouvert>
      {#each lus.buffers as b (b.needId)}
        <div class="row" style="border-bottom:0" data-matelas-de={b.tirelireId}>
          <div class="label">
            {b.needName}<span class="sub"> dans {b.tirelireName}{b.stopped ? ' · part arrêtée' : ''}</span>
            <span class="sub">{b.absorbed.total ? `${money(b.absorbed.total)} absorbés sur les douze dernières périodes` : 'rien d’absorbé sur les douze dernières périodes'}</span>
            {#each b.absorbed.overruns as o (o.operationId + o.date)}
              <span class="sub num" data-depassement={o.operationId}>{o.name}, {shortDate(o.date)} : {money(o.amount)}</span>
            {/each}
          </div>
          <div class="num">{money(b.held)}<span class="sub">sur {money(b.cap)}</span></div>
        </div>
        <div style="padding-bottom:10px"><BarreVersMontant nom="{b.needName}, dans {b.tirelireName} : {money(b.held)} retenus sur {money(b.cap)}" montant={b.held} sur={b.cap} /></div>
      {/each}
    </ListeDuBloc>
  </div>
{/if}
