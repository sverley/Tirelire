<!-- Pour chaque opération, l'occurrence qu'elle prendra du flux choisi, avec l'écart, ou pourquoi elle n'en prend aucune (#445, point 6). -->
<script lang="ts">
  import { shownLabel } from '@tirelire/core';
  import { money, shortDate } from './format';
  import type { GestesGroupes } from './gestesGroupes.svelte';
  import { occurrenceText, stateLabel } from './operationsEnMots';
  import { app } from './state.svelte';

  let { g }: { g: GestesGroupes } = $props();
  const parId = $derived(new Map(app.ledger.operations.map((o) => [o.id, o])));
  const nom = $derived(app.ledger.plannedFlows.find((f) => f.id === g.fluxChoisi)?.name ?? '?');
</script>

<div class="card apercu-reprises">
  {#each g.reprises as r (r.operationId)}
    {@const o = parId.get(r.operationId)!}
    <div class="row">
      <div class="label">{shownLabel(o)}
        <span class="sub">
          {shortDate(o.date)} · {money(o.amount)} ·
          {#if r.occurrence}
            {stateLabel(o.state)} → rapprochée de {occurrenceText(nom, r.occurrence)}{r.occurrence.season ? '' : ` · écart ${r.occurrence.gap === 0 ? 'nul' : money(r.occurrence.gap)}`} · verrouillée
          {:else if r.refusal === 'notConcerned'}
            non concernée : {o.origin === 'imported' ? 'elle est déjà rapprochée d’une autre' : 'c’est une saisie'}
          {:else}
            aucune occurrence libre ne lui reste
          {/if}
        </span>
      </div>
    </div>
  {/each}
</div>
