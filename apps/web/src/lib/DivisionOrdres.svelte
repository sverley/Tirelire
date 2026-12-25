<!--
  Diviser le virement permanent d'un compte en plusieurs ordres, ou les regrouper (#25, D21, D60) : le panneau
  s'ouvre dans la carte du compte, le nomme (D59), et compose un brouillon (D97) — chaque tirelire, et la part des
  charges, dans un ordre et un seul. Ce qu'il montre et ce qu'il écrit se calculent au cœur (`readDivision`,
  `checkDivision`) ; « Enregistrer » dit d'abord ce qui est à faire chez la banque, puis tout s'écrit ensemble.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { addDraftOrder, checkDivision, divisionStart, isPlainLabel, placeElement, readDivision, regroupOrders, sameDivision, writeDivision, type DividedOrder, type DivisionCheck, type DivisionDraft, type Plan, type PlanTransfer } from '@tirelire/core';
  import { revealed } from './actions';
  import { centsToInput, inputToCents, money, shortDate } from './format';
  import { app } from './state.svelte';
  import LibelleACopier from './LibelleACopier.svelte';

  let { plan, t, onfermer }: { plan: Plan; t: PlanTransfer; onfermer: () => void } = $props();

  // Figés à l'ouverture (D59) : le panneau ne relit pas ce dont il est parti.
  const titre = untrack(() => `Diviser en plusieurs ordres — ${t.accountName}`);
  let rangement = $state.raw<DivisionDraft>(untrack(() => divisionStart(app.ledger, plan, t)));
  /** Ce que l'utilisateur a tapé, par ordre ; sans rien, ce que le cœur propose. */
  let saisies = $state<Record<string, { montant?: string; libelle?: string; jour?: string }>>({});
  let erreur = $state('');
  let aFaire = $state.raw<Extract<DivisionCheck, { ok: true }> | undefined>(undefined);
  /** Ce qui est à faire a changé depuis qu'il a été dit : il se redit avant de s'écrire (point 5). */
  let redit = $state(false);

  const brouillon = $derived<DivisionDraft>(
    rangement.map((o) => {
      const s = saisies[o.key] ?? {};
      return {
        ...o,
        ...(s.montant !== undefined ? { amount: inputToCents(s.montant) ?? null } : {}),
        ...(s.libelle !== undefined ? { label: s.libelle } : {}),
        ...(s.jour !== undefined ? { day: /^\s*\d{1,2}\s*$/.test(s.jour) ? Number(s.jour) : null } : {}),
      };
    }),
  );
  const lecture = $derived(readDivision(app.ledger, plan, t, brouillon));
  const aRanger = $derived(lecture.elements.filter((e) => !e.orderKey));
  const regroupable = $derived(rangement.some((o) => o.flowId) && (rangement.length > 1 || aRanger.length > 0));

  /** Le nom d'un ordre au panneau : le sien, ou, pour un ordre nouveau, son rang. */
  const nomDe = (o: DividedOrder) => (o.flowId ? o.name : o.key === 'propose' ? 'Ordre proposé' : `Nouvel ordre ${o.key.replace('nouveau-', '')}`);

  function changer(suite: DivisionDraft) {
    rangement = suite;
    erreur = '';
  }
  function saisir(cle: string, champ: 'montant' | 'libelle' | 'jour', valeur: string) {
    saisies[cle] = { ...saisies[cle], [champ]: valeur };
    erreur = '';
  }
  function regrouper() {
    saisies = {};
    changer(regroupOrders(app.ledger, plan, t));
  }
  function retirer(cle: string) {
    delete saisies[cle];
    changer(rangement.filter((o) => o.key !== cle));
  }

  function enregistrer(e: Event) {
    e.preventDefault();
    const lu = checkDivision(app.ledger, plan, t, brouillon, () => app.newId());
    if (!lu.ok) return void (erreur = lu.message);
    erreur = '';
    redit = !!aFaire && !sameDivision(app.ledger, aFaire, lu);
    if (!aFaire || redit) return void (aFaire = lu);
    writeDivision(app.store, lu);
    app.reload();
    onfermer();
  }
</script>

<form class="edit attached division" use:revealed onsubmit={enregistrer} data-division={t.accountId}>
  <p class="titre-panneau">{titre}</p>
  {#if aFaire}
    <!-- Ce qui est à faire chez la banque, avant d'écrire quoi que ce soit (point 5). -->
    <div class="a-faire" role="status">
      {#if redit}<p class="small" style="margin:0"><strong>Votre budget ou vos ordres ont changé entre-temps, et rien n’est encore enregistré.</strong> Relisez ce qui est à faire.</p>{/if}
      {#if aFaire.bank.length}
        <p class="small" style="margin:0">À faire chez votre banque :</p>
        <ul>
          {#each aFaire.bank as x, i (i)}
            <li>
              {#if x.kind === 'change'}
                Passer l’ordre « {x.name} » de {money(x.from)} à <strong>{money(x.to)}</strong>{x.label ? `, libellé « ${x.label} »` : ''}.
              {:else if x.kind === 'create'}
                Créer un ordre de <strong>{money(x.amount)}</strong>, le {x.day === 1 ? '1er' : x.day} de chaque mois, s’il n’y est pas déjà. Premier virement le {shortDate(x.start)}.
                {#if isPlainLabel(x.label)}<LibelleACopier libelle={x.label} />{:else}Libellé : « {x.label} ».{/if}
              {:else}
                Supprimer l’ordre « {x.name} » de {money(x.amount)}{x.label ? `, libellé « ${x.label} »` : ''}.
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="small" style="margin:0">Rien à faire chez votre banque.</p>
      {/if}
      <p class="muted small" style="margin:0">Tout s’enregistre ensemble ici ; vos opérations déjà importées ne changent pas.</p>
    </div>
    {#if erreur}<div class="err" role="alert">{erreur}</div>{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Tout enregistrer</button>
      <button class="btn" type="button" onclick={() => ((aFaire = undefined), (redit = false))}>Revenir</button>
    </div>
  {:else}
    <p class="muted small" style="margin:0">Choisissez l’ordre de chaque tirelire. Un ordre où rien n’est rangé s’arrête.</p>
    <div class="elements">
      {#each lecture.elements as e (e.id)}
        <label class="f element" data-element={e.id}>
          <span>{e.name} · <span class="num">{money(e.requested)}</span> par période</span>
          <select value={e.orderKey ?? ''} onchange={(ev) => changer(placeElement(rangement, e.id, ev.currentTarget.value || undefined))}>
            <option value="">À ranger</option>
            {#each lecture.orders as o (o.key)}<option value={o.key}>{nomDe(o)}</option>{/each}
          </select>
        </label>
      {/each}
    </div>
    <div class="actions" style="margin:0">
      <button class="btn small" type="button" onclick={() => changer(addDraftOrder(rangement))}>Ajouter un ordre</button>
      {#if regroupable}<button class="btn small" type="button" onclick={regrouper}>Regrouper en un seul ordre</button>{/if}
    </div>
    {#each lecture.orders as o (o.key)}
      <fieldset class="ordre-divise" data-ordre-divise={o.key}>
        <legend>{nomDe(o)}</legend>
        {#if o.status === 'ended'}
          <p class="small" style="margin:0">Rien n’y est rangé : cet ordre s’arrête aujourd’hui, et garde ses virements passés.</p>
        {:else if o.status === 'empty'}
          <p class="muted small" style="margin:0">Rien n’y est rangé : il ne s’enregistrera pas.</p>
          <div class="actions" style="margin:0"><button class="btn small" type="button" aria-label="Retirer « {nomDe(o)} »" onclick={() => retirer(o.key)}>Retirer</button></div>
        {:else if !o.elements.length}
          <p class="muted small" style="margin:0">Le budget ne demande rien à cet ordre : il ne change pas ici.</p>
        {:else}
          <p class="small" style="margin:0">
            {o.elements.map((e) => e.name).join(', ')} : le budget demande {money(o.requested)} par période{o.requestedPerOccurrence !== undefined ? `, soit ${money(o.requestedPerOccurrence)} par virement` : ''}.
          </p>
          <div class="champs">
            <label class="f">Montant (€)
              <input inputmode="decimal" aria-label="Montant de « {nomDe(o)} », en euros" value={saisies[o.key]?.montant ?? centsToInput(o.amount)} oninput={(ev) => saisir(o.key, 'montant', ev.currentTarget.value)} />
            </label>
            {#if o.flowId}
              <p class="f lu">Jour du mois<span>{o.day}</span></p>
              <p class="f lu large">Libellé<span>{o.label ?? 'aucun à recopier'}</span></p>
            {:else}
              <label class="f">Jour du mois
                <input inputmode="numeric" aria-label="Jour du mois de « {nomDe(o)} »" value={saisies[o.key]?.jour ?? String(o.day ?? '')} oninput={(ev) => saisir(o.key, 'jour', ev.currentTarget.value)} />
              </label>
              <label class="f large">Libellé chez votre banque
                <input aria-label="Libellé de « {nomDe(o)} »" value={saisies[o.key]?.libelle ?? o.label ?? ''} oninput={(ev) => saisir(o.key, 'libelle', ev.currentTarget.value)} />
              </label>
            {/if}
          </div>
          {#if o.start}
            <p class="small premier-virement" style="margin:0">
              Premier virement le {shortDate(o.start)}{o.alreadySent ? ` : pour cette période, l’argent est parti avec l’ordre du ${shortDate(o.alreadySent)}` : o.missed ? ` : le relevé ne montre pas celui du ${shortDate(o.missed)}` : ''}.
            </p>
          {/if}
        {/if}
      </fieldset>
    {/each}
    <p class="somme small" data-somme>
      Le budget demande <strong class="num">{money(lecture.requested)}</strong> par période vers ce compte{#if aRanger.length}, dont <strong class="num">{money(aRanger.reduce((s, e) => s + e.requested, 0))}</strong> à ranger{/if}.
    </p>
    {#if erreur}<div class="err" role="alert">{erreur}</div>{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={onfermer}>Annuler</button>
    </div>
  {/if}
</form>

<style>
  .division { grid-template-columns: minmax(0, 1fr); overflow-wrap: anywhere; }
  .elements { display: grid; gap: 8px; }
  .element select { max-width: 100%; }
  .ordre-divise { border: 1px solid var(--line-strong); border-radius: 8px; padding: 6px 8px; margin: 0; min-width: 0; display: grid; gap: 6px; grid-template-columns: minmax(0, 1fr); }
  .ordre-divise legend { max-width: 100%; font-weight: 600; }
  /* Montant et jour côte à côte, le libellé dessous : rien ne passe l'écran d'un téléphone (C9). */
  .champs { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .champs .large { grid-column: 1 / -1; }
  .lu { display: grid; gap: 3px; margin: 0; font-size: 13px; color: var(--ink-2); align-content: start; }
  .lu span { color: var(--ink); font-size: 15px; }
  /* La demande du compte reste sous les yeux pendant qu'on range (point 4), au-dessus de la barre d'onglets. */
  .somme { position: sticky; bottom: 76px; margin: 0; padding: 6px 8px; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; }
  .a-faire { display: grid; gap: 6px; }
  .a-faire ul { margin: 0; padding-left: 18px; display: grid; gap: 6px; }
</style>
