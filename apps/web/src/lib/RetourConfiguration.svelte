<!-- Le lien « ‹ » d'un écran de Configuration ; ouvert par un avertissement du Plan, il y ramène et le dit (#548, point 4). -->
<script lang="ts">
  import { app } from './state.svelte';
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ {app.ouvertDuPlan ? 'Plan' : 'Configuration'}</a></p>
