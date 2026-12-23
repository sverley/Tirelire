<!-- Ce que demande une dépense qui n'arrive qu'une fois, avant d'enregistrer (#592). Le calcul est au cœur (`readOnce`). -->
<script lang="ts">
  import type { OnceReading } from '@tirelire/core';
  import { money } from './format';

  let { lecture }: { lecture: OnceReading } = $props();
</script>

<p class="small" style="margin:0;grid-column:1/-1">
  Soit <strong>{money(lecture.perPeriod)}</strong> à mettre de côté par période, sur {lecture.periods} période{lecture.periods > 1 ? 's' : ''}.
</p>
