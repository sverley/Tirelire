<!-- La phrase des virements permanents, sans total : au bloc du rapport et en tête du Plan (#629, #1029). -->
<script lang="ts">
  import type { OrderCounts } from '@tirelire/core';

  let { n }: { n: OrderCounts } = $props();
</script>

<strong>{n.toUpdate ? `${n.toUpdate} à mettre à jour` : 'Aucun à mettre à jour'}</strong>, {n.inPlace} en place{n.kept ? `, ${n.kept} gardé${n.kept > 1 ? 's' : ''} tel${n.kept > 1 ? 's' : ''} quel${n.kept > 1 ? 's' : ''}` : ''}.
