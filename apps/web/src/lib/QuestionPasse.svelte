<!--
  La question que pose la correction d'un besoin qui a un passé (#591), la même dans une carte et dans le
  panneau d'un besoin : ce qu'elle dit et les réponses offertes sont lus au cœur. Rien n'est écrit tant
  qu'on n'a pas répondu.
-->
<script lang="ts">
  import { longDate, needQuestionText, type NeedQuestion, type PastAnswer } from '@tirelire/core';

  let { question, repondre, annuler }: { question: NeedQuestion; repondre: (r: PastAnswer) => void; annuler: () => void } = $props();
</script>

<div class="question-passe" role="alert">
  <p class="small">{needQuestionText(question)}</p>
  <div class="actions" style="margin:0">
    {#if question.from}
      <button class="btn small primary" type="button" onclick={() => repondre('suivante')}>À partir du {longDate(question.from)}</button>
    {/if}
    <button class="btn small" type="button" onclick={() => repondre('aussi-le-passe')}>Corriger aussi le passé</button>
    <button class="btn small" type="button" onclick={annuler}>Annuler</button>
  </div>
</div>
