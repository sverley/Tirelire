<!--
  Valider ensemble plusieurs répartitions proposées (#823, partie A), au-dessus de la liste « Non traitées » :
  fermé, il dit combien elles sont ; ouvert, il les montre toutes, cochées, de la plus ancienne à la plus
  récente, avec ce que chacune écrira. Décocher ne recalcule rien ; corriger se fait sur la ligne de
  l'opération. Rien ne s'écrit avant le geste (I10).
-->
<script lang="ts">
  import type { Id, TransferSplit } from '@tirelire/core';
  import { money, shortDate } from './format';
  import { lignesRepartition } from './repartitionLue';

  let { splits, onvalider }: { splits: TransferSplit[]; onvalider: (ids: Id[]) => void } = $props();

  let ouvert = $state(false);
  let decochees = $state(new Set<Id>());
  const cochees = $derived(splits.filter((s) => !decochees.has(s.operationId)));

  function basculer(id: Id) {
    const s = new Set(decochees);
    if (!s.delete(id)) s.add(id);
    decochees = s;
  }
</script>

<div class="card" data-repartitions-ensemble>
  <button class="btn small ouvrir-ensemble" type="button" aria-expanded={ouvert} onclick={() => (ouvert = !ouvert)}>{ouvert ? 'Masquer les répartitions' : `Valider ensemble ${splits.length} répartitions`}</button>
  {#if ouvert}
    <h3>Virements à répartir</h3>
    <p class="sub" style="margin-top:0">Cochées, ces répartitions s’écrivent telles quelles. Décochée, une opération n’est pas touchée et reste proposée ; pour la corriger, passez par sa ligne.</p>
    {#each splits as s (s.operationId)}
      <div class="row" style="flex-wrap:nowrap" data-repartition={s.operationId}>
        <label class="label" style="display:flex;gap:8px;align-items:flex-start;min-width:0">
          <input type="checkbox" checked={!decochees.has(s.operationId)} onchange={() => basculer(s.operationId)} />
          <span style="min-width:0;overflow-wrap:anywhere">« {s.operationLabel} » du {shortDate(s.date)}, {s.takenBack ? 'depuis' : 'vers'} « {s.accountName} »
            {#each lignesRepartition(s) as ligne}<span class="sub">{ligne}</span>{/each}
          </span>
        </label>
        <div class="num">{money(s.takenBack ? s.amount : -s.amount)}</div>
      </div>
    {/each}
    <div class="actions" style="margin:0"><button class="btn primary valider-ensemble" type="button" disabled={!cochees.length} onclick={() => onvalider(cochees.map((s) => s.operationId))}>Valider {cochees.length} {cochees.length > 1 ? 'répartitions' : 'répartition'}</button></div>
  {/if}
</div>
