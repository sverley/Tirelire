<!--
  « Vos tirelires, période par période » (#816), sous les lignes de « Ce qui a été dépensé » : chaque tirelire
  en une ligne, puis ses périodes, la plus récente en haut, puis ce qui les fait. Chaque nombre est celui de la
  lecture du cœur (`readTirelireYears`, D89) : rien ne se calcule ici. Sans tirelire à montrer, rien ne paraît.
-->
<script lang="ts">
  import { money, shortDate } from './format';
  import { app } from './state.svelte';
  import BarresParPeriode from './graphiques/BarresParPeriode.svelte';
  import { readTirelireYears, type Period, type TirelireYearLine } from '@tirelire/core';

  let { periods }: { periods: Period[] } = $props();

  const tirelires = $derived(readTirelireYears(app.ledger, periods, app.asOf));
  let ouverte = $state<string | undefined>(undefined);
  let periode = $state<string | undefined>(undefined);
  function deplier(id: string) {
    ouverte = ouverte === id ? undefined : id;
    periode = undefined;
  }
  const rendu = (c: number) => `rendu ${money(c)}${c < 0 ? ' (déficit effacé)' : ''}`;
  const nom = (l: TirelireYearLine) => (l.kind === 'smoothing' ? 'Lissage décidé' : l.kind === 'returned' ? (l.amount < 0 ? 'Déficit effacé' : 'Rendu au non affecté') : l.label);
  const sens = (l: TirelireYearLine) => (l.total === 'received' ? 'reçu' : l.total === 'paid' ? 'payé' : 'rendu');
</script>

{#if tirelires.length}
  <h2>Vos tirelires, période par période</h2>
  <p class="muted small">Un virement vers un compte d’accueil n’est ni reçu ni payé : il déplace l’argent, il ne change pas le solde.</p>
  <div class="card" style="padding:0" data-tirelires-periodes>
    {#each tirelires as t (t.tirelireId)}
      {@const depliee = ouverte === t.tirelireId}
      <div class="bloc" data-tirelire={t.tirelireId}>
        <button type="button" class="ligne" aria-expanded={depliee} onclick={() => deplier(t.tirelireId)}>
          <strong class="nom">{t.name}</strong>
          <span class="chiffres small num">
            <span data-recu>reçu {money(t.received)}</span>
            <span data-paye>payé {money(t.paid)}</span>
            <span data-fin>à la fin {money(t.balance)}</span>
          </span>
        </button>
        {#if depliee}
          {#if t.periods.length > 1}
            <BarresParPeriode nom="Solde à la fin, « {t.name} », par période" series={[{ nom: 'Solde à la fin', motif: 'plein' }]} groupes={t.periods.map((p) => ({ cle: p.key, label: p.label, montants: [p.after] }))} />
          {/if}
          {#each [...t.periods].reverse() as p (p.key)}
            {@const detail = periode === p.key}
            <div class="periode" data-periode={p.key}>
              <button type="button" class="ligne" aria-expanded={detail} onclick={() => (periode = detail ? undefined : p.key)}>
                <span class="nom">{p.label}</span>
                <span class="chiffres small num">
                  <span data-debut>au début {money(p.before)}</span>
                  <span data-recu>reçu {money(p.received)}</span>
                  <span data-paye>payé {money(p.paid)}</span>
                  {#if p.returned !== 0}<span data-rendu>{rendu(p.returned)}</span>{/if}
                  <span data-fin>à la fin {money(p.after)}</span>
                </span>
              </button>
              {#if detail}
                <ul class="detail small">
                  {#each p.details as l, i (i)}
                    <li>
                      <span class="quoi">{nom(l)}<span class="sub muted">{shortDate(l.date)} · {l.kind === 'dotation' ? 'dotation, ' : ''}{sens(l)}</span></span>
                      <span class="num montant">{money(l.amount)}</span>
                    </li>
                  {:else}
                    <li class="muted">Rien sur cette période.</li>
                  {/each}
                </ul>
              {/if}
            </div>
          {/each}
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .bloc { border-bottom: 1px solid var(--trait); padding: 0 12px; }
  .bloc:last-child { border-bottom: 0; }
  .ligne { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 2px 12px; width: 100%; min-height: 44px; padding: 8px 0; border: 0; background: none; text-align: left; cursor: pointer; color: inherit; font: inherit; }
  .nom { min-width: 0; overflow-wrap: anywhere; }
  .chiffres { display: flex; flex-wrap: wrap; gap: 2px 12px; min-width: 0; }
  .chiffres span, .montant { white-space: nowrap; }
  .periode { border-top: 1px dashed var(--trait); padding-left: 8px; }
  .detail { list-style: none; margin: 0 0 8px; padding: 0 0 0 8px; }
  .detail li { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 3px 0; }
  .quoi { min-width: 0; overflow-wrap: anywhere; }
  .quoi .sub { display: block; }
</style>
