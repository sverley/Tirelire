<!-- Une moyenne en barre, et sa cible en repère quand il y en a une, à l'échelle que ses voisines partagent (#629, point 5 ; #475, point 8). -->
<script lang="ts">
  let { nom, moyenne, cible, haut }: { nom: string; moyenne: number; cible?: number | undefined; /** Le montant du bout de l'échelle. */ haut: number } = $props();
</script>

<div class="piste" role="img" aria-label={nom} data-graphique>
  {#if moyenne > 0}<div class="trace plein" style="width:{(moyenne / haut) * 100}%"></div>{/if}
  {#if cible !== undefined && cible >= 0}<div class="repere trait" style="left:{(cible / haut) * 100}%"></div>{/if}
</div>

<style>
  .piste { position: relative; height: 20px; padding: 4px 0; margin-right: 3px; background: linear-gradient(var(--surface-2), var(--surface-2)) center / 100% 12px no-repeat; }
  .piste .trace { height: 12px; min-width: 2px; }
  .repere { position: absolute; top: 0; bottom: 0; width: 0; }
</style>
