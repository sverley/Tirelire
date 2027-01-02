<!--
  La répartition proposée d'un virement entre les tirelires de son compte (#817), ou d'un retour de ce compte
  vers le compte principal (#823), ouverte sous sa ligne :
  d'où vient chaque part, le non affecté qui se relit à mesure qu'on corrige, et les occurrences que le
  virement couvre, chacune à garder ou à écarter. Ouverte par un geste qui écrit le virement (#877), elle dit aussi ce
  virement, qui ne s'écrit qu'à la réponse. Rien ne s'écrit avant le geste (I10) ; ce qui se
  calcule est au cœur (D89) : l'écran ne fait que lire les montants saisis.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { checkTransferSplit, type TransferSplit, type TransferSplitChoice } from '@tirelire/core';
  import { centsToInput, inputToCents, money, shortDate } from './format';
  import { texteDuSansPart } from './repartitionLue';

  let { split, virement, onvalider, onlaisser, onfermer }: { split: TransferSplit; virement?: string; onvalider: (choix: TransferSplitChoice) => void; onlaisser: () => void; onfermer: () => void } = $props();

  // Les montants proposés, à l'ouverture du panneau : ce que l'utilisateur corrige ensuite est à lui.
  let saisies = $state<Record<string, string>>(untrack(() => Object.fromEntries(split.parts.map((p) => [p.tirelireId, centsToInput(p.amount)]))));
  let gardees = $state<Record<string, boolean>>(untrack(() => Object.fromEntries(split.occurrences.map((o) => [o.key, true]))));

  const parts = $derived(split.parts.map((p) => ({ tirelireId: p.tirelireId, amount: inputToCents(saisies[p.tirelireId] ?? '') })));
  const lecture = $derived(checkTransferSplit(split, parts));
  const avance = $derived(split.parts.some((p) => p.advance > 0));
  const reprend = $derived(split.occurrences.find((o) => o.gesture === 'resumed'));

  function valider() {
    if (!lecture.ok) return;
    onvalider({ parts, declined: split.occurrences.filter((o) => !gardees[o.key]).map((o) => o.key) });
  }
</script>

<form class="edit attached repartition" style="width:100%" onsubmit={(e) => { e.preventDefault(); valider(); }}>
  <p class="titre-panneau">Répartir {money(split.amount)} {split.takenBack ? 'revenus de' : 'vers'} « {split.accountName} » — {split.operationLabel}</p>
  {#if virement}<p class="sub virement-a-ecrire" style="margin:0">{virement}, à écrire avec votre réponse : répartie, ou laissée hors tirelires, l’opération se verrouille. Fermer n’écrit rien.</p>{/if}
  {#each split.parts as p (p.tirelireId)}
    <label class="f part-repartie">{p.tirelireName}
      <input inputmode="decimal" bind:value={saisies[p.tirelireId]} />
      {#if split.takenBack}<span class="sub">{(p.toReturn ?? 0) > 0 ? `${money(p.toReturn ?? 0)} à ramener` : 'rien à ramener'} · tient {money(p.held ?? 0)} sur ce compte</span>
      {:else if !split.closedAccount}<span class="sub">
        {[
          p.filled > 0 ? `${money(p.filled)} comblent ce qui restait à virer` : '',
          p.advance > 0 ? `${money(p.advance)} ${split.unknownBalanceNote ? 'en plus' : 'd’avance'}` : '',
          p.missing > 0 ? `il manque encore ${split.unknownBalanceNote ? 'au moins ' : ''}${money(p.missing)}` : '',
        ].filter(Boolean).join(' · ') || 'rien à virer pour elle'}
      </span>{/if}
    </label>
  {/each}
  {#if lecture.ok}
    <p class="sub non-affecte-repartition" style="margin:0" role="status">
      {#if split.takenBack}Sans part : {money(lecture.unallocated)}{texteDuSansPart(split, lecture.unallocated)}.
      {:else}Hors tirelires : {money(lecture.unallocated)}{lecture.forCharges > 0 ? `, dont ${money(lecture.forCharges)} pour les charges de ce compte` : ''}.{/if}
    </p>
    {#if lecture.beyondReturnNote}<p class="sub au-dela-du-retour" style="margin:0">{lecture.beyondReturnNote}</p>{/if}
  {:else}
    <p class="err" style="margin:0" role="alert">{lecture.message}</p>
  {/if}
  {#if split.unknownBalanceNote}
    <p class="sub solde-inconnu-repartition" style="margin:0">{split.unknownBalanceNote}</p>
  {:else if avance}
    <p class="sub avance-repartition" style="margin:0">L’avance est de l’argent viré plus tôt : vos tirelires n’en contiennent pas plus, et il restera d’autant moins à virer les mois suivants.</p>
  {/if}
  {#each split.occurrences as o (o.key)}
    <label class="f check occurrence-couverte">
      <input type="checkbox" bind:checked={gardees[o.key]} />
      <span>
        {#if o.gesture === 'resumed'}{o.already ? 'Déjà rapprochée' : 'Rapprocher'} de l’opération prévue « {o.flowName} » du {shortDate(o.date)}, de {money(o.amount)}{o.already ? '' : ' : ce virement compte à sa place'}
        {:else}L’opération prévue « {o.flowName} » du {shortDate(o.date)}, de {money(o.amount)}, n’aura pas lieu : ce virement la couvre{/if}
      </span>
    </label>
  {/each}
  {#if split.oneOff && reprend && gardees[reprend.key]}
    <p class="sub ponctuelle-repartition" style="margin:0">Son montant n’est pas celui {split.takenBack ? 'du flux' : 'de l’ordre'} : l’opération sera marquée « ponctuelle », et {split.takenBack ? 'le flux' : 'l’ordre'} enregistré ne change pas.</p>
  {/if}
  <div class="actions" style="margin:0">
    <button class="btn primary" type="submit" disabled={!lecture.ok}>Valider la répartition</button>
    <button class="btn" type="button" onclick={onlaisser}>Laisser hors tirelires</button>
    <button class="btn" type="button" onclick={onfermer}>Fermer</button>
  </div>
</form>
