<!--
  La question qui précède une écriture qui toucherait le passé : la correction d'un besoin (#591), son
  retrait et le changement de report (#677), la correction d'un flux (#676) et sa suppression (#682), le lien d'une
  catégorie et de sa tirelire (#684), la date et la suppression d'une tirelire, un prélèvement qu'on n'attend plus
  (#721), la même dans une carte et dans un panneau. Ce qu'elle dit et les
  réponses offertes sont lus au cœur. Rien n'est écrit tant qu'on n'a pas répondu.
-->
<script lang="ts">
  let { texte, reponses, annuler }: { texte: string; reponses: Array<{ libelle: string; principale?: boolean; choisir: () => void }>; annuler: () => void } = $props();
</script>

<div class="question-passe" role="alert">
  <p class="small">{texte}</p>
  <div class="actions" style="margin:0">
    {#each reponses as r (r.libelle)}
      <button class="btn small" class:primary={r.principale} type="button" onclick={r.choisir}>{r.libelle}</button>
    {/each}
    <button class="btn small" type="button" onclick={annuler}>Annuler</button>
  </div>
</div>
