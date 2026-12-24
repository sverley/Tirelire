<!-- Les entrées, les sorties et le mis de côté de chaque période : au bloc `durationTotals` du rapport (#629) et à la synthèse du Bilan (#475, point 7). -->
<script lang="ts">
  import type { DurationTotals } from '@tirelire/core';
  import BarresParPeriode from './BarresParPeriode.svelte';

  let { periodes }: { periodes: DurationTotals['periods'] } = $props();
</script>

<BarresParPeriode
  nom="Entrées, sorties et mis de côté, par période"
  series={[{ nom: 'Entrées', motif: 'plein' }, { nom: 'Sorties', motif: 'hachure' }, { nom: 'Mis de côté', motif: 'creux' }]}
  groupes={periodes.map((p) => ({ cle: p.key, label: p.label, montants: [p.income, p.expense, p.setAside] }))}
/>
