<!--
  « Dépenses de la période en cours », dans « Où j'en suis » (#1045) : par tirelire, ce qui est dépensé à ce jour face au
  montant par période, en mots puis par la barre et le trait de « Ce qui a été dépensé » (D104). Tout vient du cœur
  (`readCurrentSpending`, D89) ; rien ne s'écrit (I10).
-->
<script lang="ts">
  import type { CurrentSpending, CurrentSpendingRow } from '@tirelire/core';
  import { app } from './state.svelte';
  import { money, shortDate } from './format';
  import BarreEtCible from './graphiques/BarreEtCible.svelte';
  import ListeDuBloc from './rapport/ListeDuBloc.svelte';
  import { nombre } from './rapport/chiffre';

  let { depenses }: { depenses: CurrentSpending } = $props();
  /** Le repli, fermé à l'arrivée. */
  let ouvert = $state(false);

  const f = $derived(depenses.figure);
  const debut = $derived(shortDate(depenses.period.start));
  const chiffre = $derived(
    [nombre(f.count, ['tirelire', 'tirelires']), ...(f.spent === null ? [] : [`${money(f.spent)} dépensés sur ${money(f.budget!)}`])].join(' · ') +
      (f.withoutAmount ? `, dont ${f.withoutAmount} sans montant` : ''),
  );
  const haut = $derived(Math.max(1, depenses.scale));

  const conclusion = (l: CurrentSpendingRow) =>
    l.reading?.exceeded !== undefined
      ? `budget dépassé de ${money(l.reading.exceeded)}`
      : l.reading?.remaining !== undefined
        ? `il reste ${money(l.reading.remaining)} jusqu’au ${shortDate(depenses.period.end)}`
        : undefined;

  function texte(l: CurrentSpendingRow): string {
    if (!l.reading) {
      return `${money(l.perPeriod)} par période · ${l.knownUntil ? `dépenses connues jusqu’au ${shortDate(l.knownUntil)} : rien ne se lit encore de cette période.` : 'aucune dépense connue.'}`;
    }
    const fin = conclusion(l);
    const ponctuel = l.reading.oneOff ? `, hors ${money(l.reading.oneOff)} de dépenses ponctuelles` : '';
    return `${money(l.reading.spent)} dépensés sur ${money(l.perPeriod)}, connus jusqu’au ${shortDate(l.knownUntil!)}${fin ? ` · ${fin}` : ''}${ponctuel}`;
  }

  function nomDeLaBarre(l: CurrentSpendingRow): string {
    const fin = conclusion(l);
    return `${l.name} : ${money(l.reading!.spent)} dépensés sur ${money(l.perPeriod)} par période, connus jusqu’au ${shortDate(l.knownUntil!)}${fin ? `, ${fin}` : ''}`;
  }

  function ouvrirLeDetail() {
    app.lecture = 'depense';
    window.scrollTo(0, 0);
  }
</script>

{#snippet aClasser()}
  {#if depenses.toClassify}
    {@const c = depenses.toClassify}
    <p class="small" data-a-classer>{c.count > 1 ? `${c.count} dépenses de cette période, pour ${money(c.total)}, restent` : `1 dépense de cette période, pour ${money(c.total)}, reste`} à classer : ce qui reste d’un budget ne se dit pas avant.</p>
  {/if}
{/snippet}

<!-- La durée lue suit le chiffre (D110), comme aux échéances et aux objectifs ; la ligne, quand la liste n'en a qu'une. -->
{#snippet sousLeChiffre()}
  <p class="muted small">Du {debut} au {shortDate(depenses.today)}, quelle que soit la période choisie.</p>
  {#if f.lines > 1}{@render aClasser()}{/if}
{/snippet}

<h2>Dépenses de la période en cours</h2>
<div class="card" data-depenses-en-cours>
  <!-- Une liste d'une ligne n'a pas de chiffre à part : la phrase passe alors avant elle. -->
  {#if f.lines === 1}{@render aClasser()}{/if}
  <ListeDuBloc bloc={{ figure: f, options: {}, values: {} }} noms={['tirelire', 'tirelires']} texte={chiffre} apres={sousLeChiffre} bind:ouvert>
    {#each depenses.rows as l (l.tirelireId)}
      <div class="tirelire" data-depense={l.tirelireId}>
        <div class="row">
          <div class="label">
            <strong>{l.name}</strong>
            <span class="sub">{texte(l)}</span>
            {#if l.unattached}
              {@const u = l.unattached}
              <span class="sub">{u.count > 1 ? `${u.count} dépenses de cette période, pour ${money(u.total)}, ne sont pas rattachées` : `1 dépense de cette période, pour ${money(u.total)}, n’est pas rattachée`} à cette tirelire</span>
            {/if}
          </div>
        </div>
        {#if l.reading}
          <BarreEtCible nom={nomDeLaBarre(l)} moyenne={l.reading.spent} cible={l.perPeriod} {haut} />
        {/if}
      </div>
    {/each}
    {#if f.spent !== null}
      <p class="small muted" style="margin:6px 0">La barre est ce qui a été dépensé depuis le {debut} ; le trait vertical, le montant par période. Toutes les lignes ont la même échelle.</p>
    {/if}
  </ListeDuBloc>
</div>
<div class="actions"><button class="btn small" type="button" onclick={ouvrirLeDetail}>Ouvrir « Ce qui a été dépensé »</button></div>

<style>
  .tirelire { padding-bottom: 10px; }
  .tirelire .row { border-bottom: 0; padding-bottom: 2px; }
  .label { overflow-wrap: anywhere; }
</style>
