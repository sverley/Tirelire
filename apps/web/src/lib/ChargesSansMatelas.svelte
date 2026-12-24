<!--
  Les charges qu'aucun matelas ne couvre, et le matelas que l'application propose pour elles (D98, #757) :
  leur liste, leur total de l'année, et le formulaire qui arrive avec un montant et des charges retenues,
  à corriger avant d'enregistrer. Rien ne s'écrit avant. Ce n'est pas un avertissement : le bloc reste
  replié tant qu'on ne l'ouvre pas, à l'écran Tirelires et à l'étape des échéances de l'assistant. Tout se
  calcule au cœur (`readBufferProposal`, D89).
-->
<script lang="ts">
  import { BUFFER_TIRELIRE_NAME, bufferPart, bufferReach, proposedBufferAmount } from '@tirelire/core';
  import { centsToInput, inputToCents, money } from './format';
  import { MATELAS } from './explicationTirelires';
  import type { SectionTirelires } from './sectionTirelires.svelte';

  let { s }: { s: SectionTirelires } = $props();

  const p = $derived(s.matelasAPrevoir);
  /** Le formulaire ouvert : ses valeurs de départ sont celles de la proposition. `montant` : le montant saisi ; absent, le proposé, qui suit la tirelire et les charges retenues. `sans` : les charges fixes qu'on ne retient pas. */
  let form = $state<{ montant?: string; tirelireId: string; nom: string; sans: string[] } | undefined>(undefined);
  let erreur = $state('');
  let fait = $state('');
  const portees = $derived(p ? bufferReach(p, form ? form.tirelireId || undefined : p.tirelireId) : []);
  const retenues = $derived(portees.filter((x) => x.reach === 'attach' && !form?.sans.includes(x.charge.id)).map((x) => x.charge.id));
  const propose = $derived(proposedBufferAmount(p?.charges ?? [], form ? form.tirelireId || undefined : p?.tirelireId, retenues));
  const montant = $derived(form?.montant === undefined ? propose.amount : inputToCents(form.montant));

  function ouvrir() {
    if (!p) return;
    form = { tirelireId: p.tirelireId ?? '', nom: BUFFER_TIRELIRE_NAME, sans: [] };
    erreur = '';
    fait = '';
  }
  function retenir(id: string, oui: boolean) {
    if (form) form.sans = oui ? form.sans.filter((x) => x !== id) : [...form.sans, id];
  }
  function enregistrer(e: Event) {
    e.preventDefault();
    if (!form) return;
    const r = s.prevoirMatelas({ amount: montant, tirelireId: form.tirelireId || undefined, name: form.nom, flowIds: retenues });
    if (!r.ok) return void (erreur = r.message);
    form = undefined;
    fait = 'Matelas ajouté.';
  }
</script>

{#if p}
  <details class="explication small" data-charges-sans-matelas>
    <summary class="muted">Charges sans matelas : {money(p.annualTotal)} par an</summary>
    <p class="muted">{MATELAS} S’en passer est possible.</p>
    {#if form}
      <form class="edit" onsubmit={enregistrer}>
        <p class="titre-panneau">Prévoir un matelas</p>
        <div class="grid">
          <label class="f">Montant pour l’année <input value={form.montant ?? centsToInput(propose.amount)} inputmode="decimal" oninput={(e) => form && (form.montant = e.currentTarget.value)} /></label>
          <label class="f">Dans quelle tirelire ?
            <select bind:value={form.tirelireId}>
              {#each p.tirelires as t (t.tirelireId)}<option value={t.tirelireId}>{t.tirelireName}</option>{/each}
              <option value="">Une nouvelle tirelire</option>
            </select>
          </label>
          {#if !form.tirelireId}<label class="f">Nom de la tirelire <input bind:value={form.nom} /></label>{/if}
        </div>
        <p class="muted" style="margin:0">
          Proposé : {money(propose.amount)}, soit {p.ratePct} % des {money(propose.coveredTotal)} par an des charges qu’il couvrira, celles qui sont cochées, arrondi à la dizaine d’euros.{#if montant !== undefined && montant > 0} {money(bufferPart(montant))} à mettre de côté par période.{/if}
        </p>
        <div>
          {#each portees as { charge: c, reach, reason } (c.id)}
            <div class="row" data-charge={c.id}>
              <label class="label check">
                <input type="checkbox" checked={reach === 'own' || (reach === 'attach' && !form.sans.includes(c.id))} disabled={reach !== 'attach'} onchange={(e) => retenir(c.id, e.currentTarget.checked)} />
                <span>{c.name}{#if reason}<span class="sub">{reason}</span>{:else if reach === 'own'}<span class="sub">échéance de cette tirelire</span>{/if}</span>
              </label>
              {@render parAn(c.annualTotal)}
            </div>
          {/each}
        </div>
        {#if erreur}<div class="err" role="alert">{erreur}</div>{/if}
        <div class="actions" style="margin:0">
          <button class="btn primary" type="submit">Enregistrer</button>
          <button class="btn" type="button" onclick={() => (form = undefined)}>Annuler</button>
        </div>
      </form>
    {:else}
      {#each p.charges as c (c.id)}
        <div class="row" data-charge={c.id}>
          <div class="label">{c.name}<span class="sub">{c.kind === 'dueDate' ? 'échéance' : 'charge fixe'}</span></div>
          {@render parAn(c.annualTotal)}
        </div>
      {/each}
      <div class="actions">
        <button class="btn small" type="button" onclick={ouvrir}>Prévoir un matelas</button>
      </div>
    {/if}
  </details>
{/if}
{#if fait}<p class="small saved" role="status">{fait}</p>{/if}

{#snippet parAn(total: number)}<div class="num">{money(total)}<span class="sub">par an</span></div>{/snippet}

<style>
  .check { display: flex; gap: 8px; align-items: flex-start; }
</style>
