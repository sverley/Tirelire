<!--
  Le champ « Mois » (#550, D47) : les mois qui portent une occurrence d'un flux « tous les 1 mois ». Écrit une
  fois, pour les panneaux de l'écran Flux prévus et celui d'un flux proposé ; l'endroit ne le montre que
  si le rythme en cours est celui-là (`monthlyRhythm`), et garde les cases (`mois`) d'un rythme à l'autre.
  Replié à l'ouverture (I4), il dit les mois en vigueur ; déplié, douze cases, et « Tous les mois » qui les
  recoche. Rien ne s'écrit ici (D97) : `poser` rend les cases cochées au panneau, que son bouton enregistre.
-->
<script lang="ts">
  import { ALL_MONTHS, MONTHS_FR, exceptMonths } from '@tirelire/core';

  let { mois, poser }: { mois: readonly number[]; poser: (mois: number[]) => void } = $props();

  const dits = $derived(mois.length ? `tous les mois${exceptMonths({ months: [...mois] })}` : 'aucun mois coché');
  const basculer = (m: number) => poser(ALL_MONTHS.filter((x) => (x === m) !== mois.includes(x)));
</script>

<details class="champ-mois">
  <summary>Mois : {dits}</summary>
  <div class="cases" role="group" aria-label="Mois">
    {#each ALL_MONTHS as m (m)}
      <label><input type="checkbox" checked={mois.includes(m)} onchange={() => basculer(m)} /> {MONTHS_FR[m - 1]}</label>
    {/each}
  </div>
  <button class="btn small" type="button" onclick={() => poser([...ALL_MONTHS])}>Tous les mois</button>
</details>

<style>
  .champ-mois { grid-column: 1 / -1; min-width: 0; font-size: 13px; color: var(--ink-2); }
  summary { cursor: pointer; padding: 12px 0; min-height: 44px; box-sizing: border-box; overflow-wrap: anywhere; }
  .cases { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 0 8px; margin-bottom: 6px; }
  label { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; color: var(--ink); }
</style>
