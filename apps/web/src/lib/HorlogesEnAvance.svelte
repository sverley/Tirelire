<script lang="ts">
  /**
   * Les appareils dont l'heure était très en avance au dernier échange (#604, D58) : l'échange a abouti,
   * rien n'est corrigé d'office (I10). Comme les conflits, la liste ne vit que la session.
   */
  import { app } from './state.svelte';
  import { direHorlogeEnAvance } from './horlogesEnAvance';
</script>

{#if app.clocksAhead.length}
  <h2>Heure en avance</h2>
  {#each app.clocksAhead as s (s.site)}
    <div class="card warn">
      <p class="small">{direHorlogeEnAvance(s)}</p>
      <div class="actions" style="margin:6px 0 0"><button class="btn small" onclick={() => app.dismissClockAhead(s.site)}>J’ai vu</button></div>
    </div>
  {/each}
{/if}
