<!-- La durée qu'un bloc a lue : elle suit son chiffre et reste visible (#1027, point 14). -->
<script lang="ts">
  import type { ReportBlock } from '@tirelire/core';
  import { shortDate } from '../format';

  let { bloc }: { bloc: { options: ReportBlock['options']; values: object } } = $props();
  const lue = $derived('from' in bloc.values ? (bloc.values as { from: string; to: string }) : undefined);
  const duree = $derived.by(() => {
    const n = bloc.options.periods;
    return n === undefined ? '' : n === 'all' ? 'tout l’historique' : n === 1 ? 'la période en cours' : `${n} périodes, celle en cours comprise`;
  });
</script>

{#if lue}<p class="small muted" data-duree-lue>Du {shortDate(lue.from)} au {shortDate(lue.to)} · {duree}</p>{/if}
