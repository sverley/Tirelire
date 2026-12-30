<!--
  Ce qui est réuni, rempli vers son montant (#734, point 12 ; #475, points 4 et 6) : vide sans rien, pleine au montant et
  au-delà ; `depense`, ce qui est déjà dépensé, à la suite et hachuré ; `manque`, ce qui manquera à l'échéance, creux au
  bout de la barre, dans ce que le plein laisse (#1043). Sans montant, pas de barre.
-->
<script lang="ts">
  import { manqueMarque } from './manque';

  let { nom, montant, sur, depense = 0, manque = 0 }: { nom: string; montant: number; sur: number; depense?: number; manque?: number } = $props();
  const part = (m: number) => Math.min(100, (Math.max(0, m) / sur) * 100);
</script>

{#if sur > 0}
  <div class="piste" role="img" aria-label={nom} data-graphique>
    {#if montant > 0}<div class="trace plein" style="width:{part(montant)}%"></div>{/if}
    {#if depense > 0}<div class="trace hachure" style="width:{Math.min(part(depense), 100 - part(montant))}%"></div>{/if}
    {#if manqueMarque(montant, sur, manque)}<div class="trace creux" style="width:{Math.min(part(manque), 100 - part(montant))}%"></div>{/if}
  </div>
{/if}

<style>
  .piste { display: flex; gap: 2px; height: 12px; background: var(--surface-2); }
  .piste .trace { height: 100%; min-width: 2px; }
  .piste .creux { margin-left: auto; }
</style>
