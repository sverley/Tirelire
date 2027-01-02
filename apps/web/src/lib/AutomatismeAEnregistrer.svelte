<!--
  L'automatisme qu'un bouton va enregistrer, entier sous les yeux (#1073, point 8 ; D36, D97) : ce qu'il retient, ce qu'il
  posera, et les opérations présentes qu'il retient. Le même pour une opération et pour plusieurs ; rien ne s'y écrit (I10).
-->
<script lang="ts">
  import type { SelectedOperation } from '@tirelire/core';
  import { money, shortDate } from './format';
  import { stateLabel } from './operationsEnMots';

  let { says, effect, retenues }: {
    says: string;
    /** Ce qu'il pose, dans les mots du cœur ; absent tant que le geste ne donne rien à garder. */
    effect: string | undefined;
    retenues: SelectedOperation[];
  } = $props();

  const PREMIERES = 8;
  let toutes = $state(false);
  const cachees = $derived(toutes ? 0 : Math.max(0, retenues.length - PREMIERES));
</script>

<div class="automatisme-a-enregistrer">
  <h3 style="margin:0">Automatisme à enregistrer</h3>
  <p class="small phrase-automatisme" style="margin:0;overflow-wrap:anywhere">{says}</p>
  {#if effect}<p class="small effet-automatisme" style="margin:0;overflow-wrap:anywhere">{effect}</p>{/if}
  <p class="small nombre-retenues" style="margin:0">Il retient {retenues.length === 1 ? '1 opération déjà présente' : `${retenues.length} opérations déjà présentes`}</p>
  <div class="retenues">
    {#each cachees ? retenues.slice(0, PREMIERES) : retenues as o (o.operationId)}
      <div class="row" data-retenue={o.operationId}>
        <div class="label">{o.label}<span class="sub">{shortDate(o.date)} · {stateLabel(o.state)}</span></div>
        <div class="num {o.amount > 0 ? 'pos' : ''}" style="white-space:nowrap">{money(o.amount)}</div>
      </div>
    {/each}
  </div>
  {#if cachees}<button class="btn small" type="button" onclick={() => (toutes = true)}>{cachees === 1 ? 'Montrer l’autre opération' : `Montrer les ${cachees} autres`}</button>{/if}
</div>
