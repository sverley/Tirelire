<!--
  Le formulaire d'ajout d'un revenu ou d'une charge fixe, avec ses aides (#214, #364) : « Quoi ? »,
  « Combien ? », le rythme, le jour — ou, à un autre rythme que « tous les 1 mois », la prochaine date (#587) —,
  le compte quand plus d'un compte est ouvert, et, pour un revenu qui saute des mois, la case « Le répartir sur
  l'année ». Une case fait du revenu un revenu saisonnier (#626) : son total de l'année et ses mois, avec le compte où
  son argent attend, y remplacent le montant, le rythme et la date. Écrit une fois ;
  l'assistant le garde sous les lignes de l'étape, l'écran Flux prévus l'ouvre sous le bouton du
  genre, intitulé (D59), avec en plus ses champs avancés (`avances`) et de quoi l'annuler.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ALL_MONTHS, MONTHS_FR, monthlyRhythm, type PeriodUnit } from '@tirelire/core';
  import { UNITS, money } from './format';
  import type { AideFlux } from './aides';
  import type { GenreDeFlux, SectionRevenusCharges } from './sectionRevenusCharges.svelte';

  let {
    s,
    genre,
    titre,
    avances,
    onajoute,
    onannule,
  }: {
    s: SectionRevenusCharges;
    genre: GenreDeFlux;
    titre?: string;
    /** Les champs avancés que l'endroit ajoute au formulaire (D59) : ils s'écrivent avec le flux. */
    avances?: Snippet;
    onajoute?: () => void;
    onannule?: () => void;
  } = $props();

  /** La ligne de l'exemple d'où viennent les aides du formulaire (D43). */
  const aide: AideFlux | undefined = $derived(s.aide(genre));
  const ev = $derived(s.valeurs(genre));
  const mensuel = $derived(monthlyRhythm({ interval: Math.max(1, Number(ev.interval) || 1), unit: ev.unit }));
  const repartition = $derived(s.repartitionSaisie(genre, !!avances));
  const saisonnier = $derived(genre === 'income' && !!s.saisies[genre].saisonnier);
  const mois = $derived(s.saisies[genre].mois ?? []);
  const saison = $derived(saisonnier ? s.saisonSaisie(genre) : undefined);
  const basculer = (m: number) => (s.saisies[genre].mois = ALL_MONTHS.filter((x) => (x === m) !== mois.includes(x)));
</script>

<form class="edit" data-ajout={genre} onsubmit={(e) => { e.preventDefault(); if (s.ajouter(genre, !!avances)) onajoute?.(); }}>
  {#if titre}<p class="titre-panneau">{titre}</p>{/if}
  <div class="grid">
    <label class="f">Quoi ? <input bind:value={s.saisies[genre].name} placeholder={aide?.name} /></label>
    {#if saisonnier}
      <label class="f">Total de l’année <input bind:value={s.saisies[genre].total} inputmode="decimal" /></label>
      <fieldset class="mois-saison">
        <legend>Les mois où il arrive</legend>
        {#each ALL_MONTHS as m (m)}
          <label><input type="checkbox" checked={mois.includes(m)} onchange={() => basculer(m)} /> {MONTHS_FR[m - 1]}</label>
        {/each}
      </fieldset>
    {:else}
    <label class="f">Combien ? <input bind:value={s.saisies[genre].amount} inputmode="decimal" placeholder={s.aideDuMontant(genre)} /></label>
    <label class="f">Tous les <input type="number" min="1" value={ev.interval} oninput={(e) => (s.saisies[genre].interval = e.currentTarget.value)} /></label>
    <label class="f">Unité
      <select value={ev.unit} onchange={(e) => (s.saisies[genre].unit = e.currentTarget.value as PeriodUnit)}>
        {#each Object.entries(UNITS) as [u, l]}<option value={u}>{Number(ev.interval) > 1 ? l.pluriel : l.un}</option>{/each}
      </select>
    </label>
    {#if mensuel}
      <label class="f">Vers le (jour) <input type="number" min="1" max="31" value={ev.day} oninput={(e) => (s.saisies[genre].day = e.currentTarget.value)} /></label>
    {:else}
      <label class="f">Prochaine date <input type="date" value={ev.date} oninput={(e) => (s.saisies[genre].date = e.currentTarget.value)} /></label>
    {/if}
    {/if}
    {#if s.comptesOuverts.length > 1}
      <label class="f">Sur quel compte ?
        <select value={ev.accountId} onchange={(e) => (s.saisies[genre].accountId = e.currentTarget.value)}>
          {#each s.comptesOuverts as a}<option value={a.id}>{a.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if saisonnier}
      <label class="f">L’argent attend sur
        <select value={s.saisies[genre].attendSur ?? ''} onchange={(e) => (s.saisies[genre].attendSur = e.currentTarget.value)}>
          <option value="">Peu importe</option>
          {#each s.comptesOuverts as a (a.id)}<option value={a.id}>{a.name}</option>{/each}
        </select>
      </label>
    {/if}
    {@render avances?.()}
    {#if genre === 'income'}
      <label class="f check"><input type="checkbox" checked={saisonnier} onchange={(e) => (s.saisies[genre].saisonnier = e.currentTarget.checked)} /> Revenu saisonnier</label>
      {#if saisonnier}
        <p class="muted small" style="margin:0;grid-column:1/-1">
          Une location d’été, un travail d’hiver : son total de l’année et ses mois suffisent, sans date ni montant de chaque versement. Le budget en compte un douzième par période.
          {#if saison}Soit <strong>{money(saison.perPeriod)}</strong> par période{#if saison.annualTotal !== s.totalSaisi(genre)}, et {money(saison.annualTotal)} par an : le total se partage entre les mois, au centime{/if}.{/if}
        </p>
      {/if}
    {/if}
    {#if repartition}
      <label class="f check"><input type="checkbox" checked={!!s.saisies[genre].repartir} onchange={(e) => (s.saisies[genre].repartir = e.currentTarget.checked)} /> Le répartir sur l’année</label>
      <p class="muted small" style="margin:0;grid-column:1/-1">Soit <strong>{money(repartition.perPeriod)}</strong> par période, au lieu de tout compter le mois où il arrive.</p>
    {/if}
  </div>
  {#if s.erreurs[genre]}<div class="err">{s.erreurs[genre]}</div>{/if}
  <div class="actions" style="margin:0">
    <button class="btn primary" type="submit">Ajouter</button>
    {#if onannule}<button class="btn" type="button" onclick={onannule}>Annuler</button>{/if}
  </div>
</form>

<style>
  .mois-saison { grid-column: 1 / -1; min-width: 0; margin: 0; padding: 0; border: 0; font-size: 13px; color: var(--ink-2); display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 0 8px; }
  .mois-saison legend { padding: 0; }
  .mois-saison label { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; color: var(--ink); }
</style>
