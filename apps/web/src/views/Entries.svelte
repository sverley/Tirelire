<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { revealed } from '../lib/actions';
  import { supprimerOperations } from '../lib/suppression';
  import { money, shortDate, centsToInput, inputToCents, openAccounts } from '../lib/format';
  import { aidesDeSaisie } from '../lib/aides';
  import { alive, liveSubOperations, categoryTirelire, entryNature, entryPart, entryReading, entryUnlinks, manualEntries, saveEntry, type SubOperation, type Operation } from '@tirelire/core';
  import { texteSaisie } from '../lib/saisieLue';
  import OptionsCategories from '../lib/OptionsCategories.svelte';

  type Nature = 'expense' | 'income' | 'transfer';

  let showForm = $state(false);
  /** Ce qu'annonce le panneau : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titre = $state('');
  let editingId = $state<string | undefined>(undefined);
  let form = $state({
    accountId: '',
    date: app.asOf,
    label: '',
    nature: 'expense' as Nature,
    amount: '',
    categoryId: '',
    newCategory: '',
    tirelireId: '',
    transferAccountId: '',
  });
  let error = $state('');
  /** Les aides des champs (D43) : le libellé, le montant et la catégorie d'une même opération saisie de l'exemple, de la nature choisie. */
  const aides = $derived(aidesDeSaisie(form.nature));

  const accounts = $derived(alive(app.ledger.accounts));
  const tirelires = $derived(alive(app.ledger.tirelires));
  const categories = $derived(alive(app.ledger.categories));
  /** La liste de la Saisie, la plus récente d'abord (au cœur, #527). */
  const operations = $derived(manualEntries(app.ledger));
  /** Sous-opérations vivantes par opération, à tous les niveaux (D88). */
  const subsByOp = $derived.by(() => {
    const m = new Map<string, SubOperation[]>();
    for (const a of liveSubOperations(app.ledger.subOperations)) {
      const arr = m.get(a.operationId);
      if (arr) arr.push(a);
      else m.set(a.operationId, [a]);
    }
    return m;
  });
  /** La division de l'opération elle-même. */
  const topOf = (id: string | undefined) => (id ? (subsByOp.get(id) ?? []).filter((a) => !a.parentId) : []);
  /**
   * La saisie règle une catégorie et une tirelire, celles de la seule part de l'opération ; une
   * opération divisée en plusieurs parts se ventile dans l'écran Opérations, et la saisie garde
   * ses parts telles quelles (#297).
   */
  const lineOf = (id: string | undefined) => entryPart(app.ledger, id);
  /** La répartition du virement que porte l'autre ligne, tant que la saisie en cours ne défait pas ce virement (#857). */
  const reparti = $derived(entryPart(app.ledger, editingId, form)?.repartition);
  /** Ce que la saisie en cours ne rapprochera plus, dit avant d'enregistrer (#866). */
  const detache = $derived(entryUnlinks(app.ledger, editingId, form));
  const divided = $derived(topOf(editingId).length > 1);
  const accountName = (id: string | undefined) => accounts.find((a) => a.id === id)?.name ?? '?';
  /** Une saisie neuve ne vise pas un compte clos (D56) ; celui déjà choisi reste offert. */
  const comptesSaisie = $derived(openAccounts(accounts, app.asOf, form.accountId));
  const comptesContrepartie = $derived(openAccounts(accounts, app.asOf, form.transferAccountId).filter((a) => a.id !== form.accountId));
  const tirelireName = (id: string | undefined) => tirelires.find((e) => e.id === id)?.name;
  const categoryName = (id: string | undefined) => categories.find((c) => c.id === id)?.name;

  function startNew() {
    const third = accounts.find((a) => a.tracksSettlement);
    form = { accountId: third?.id ?? accounts[0]?.id ?? '', date: app.asOf, label: '', nature: 'expense', amount: '', categoryId: '', newCategory: '', tirelireId: '', transferAccountId: '' };
    editingId = undefined;
    titre = 'Saisir une opération';
    showForm = true;
    error = '';
  }

  function startEdit(op: Operation) {
    const al = lineOf(op.id);
    form = {
      accountId: op.accountId,
      date: op.date,
      label: op.label,
      nature: entryNature(app.ledger, op),
      amount: centsToInput(Math.abs(op.amount)),
      categoryId: al?.categoryId ?? '',
      newCategory: '',
      tirelireId: al?.tirelireId ?? '',
      transferAccountId: op.transferAccountId ?? '',
    };
    editingId = op.id;
    titre = `Modifier l'opération — ${op.label}`;
    showForm = true;
    error = '';
  }

  function onCategoryPick() {
    // Quand on choisit une catégorie liée à un budget, proposer la tirelire correspondante ; pas sur un virement déjà réparti (#857).
    if (reparti) return;
    const t = categoryTirelire(app.ledger, form.categoryId);
    if (t && !form.tirelireId) form.tirelireId = t;
  }

  /** « Enregistrer » : le cœur compose et vérifie l'opération saisie et sa part (#527, D22, #297) ; l'écran n'en lit que le montant saisi en texte. */
  function save(e: Event) {
    e.preventDefault();
    const r = saveEntry(
      app.ledger,
      {
        accountId: form.accountId,
        date: form.date,
        label: form.label,
        nature: form.nature,
        ...(inputToCents(form.amount) !== undefined ? { amount: inputToCents(form.amount)! } : {}),
        categoryId: form.categoryId,
        newCategory: form.newCategory,
        tirelireId: form.tirelireId,
        transferAccountId: form.transferAccountId,
      },
      editingId,
    );
    if (!r.ok) return void (error = r.message);
    if (!app.applyEcriture(r.ecriture)) return;
    showForm = false;
    editingId = undefined;
  }

  /** Une saisie reprise ne se supprime pas tant que la reprise tient (#306, point 9). */
  function remove(op: Operation) {
    supprimerOperations([op.id], `Supprimer « ${op.label} » ?`);
  }
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('operations'); }}>‹ Opérations</a></p>
<h1>Saisie manuelle</h1>
<p class="muted small">Dépenses et revenus non importables (comptes avec un solde à régler, espèces), et virements internes faits depuis le compte principal. {tirelires.length ? 'Une catégorie et une tirelire par opération' : 'Une catégorie par opération'} ; pour la diviser en plusieurs parts, à tout niveau, ouvrez-la dans l'écran Opérations.</p>

<div class="actions">
  <button class="btn primary" onclick={startNew} disabled={accounts.length === 0}>Saisir une opération</button>
</div>

{#snippet editeur()}
  <form class="edit attached" use:revealed onsubmit={save}>
    <p class="titre-panneau">{titre}</p>
    <div class="grid">
      <label class="f">Compte
        <select bind:value={form.accountId}>
          {#each comptesSaisie as a}<option value={a.id}>{a.name}</option>{/each}
        </select>
      </label>
      <label class="f">Nature
        <select bind:value={form.nature}>
          <option value="expense">Dépense</option>
          <option value="income">Revenu</option>
          <option value="transfer">Virement vers un autre compte</option>
        </select>
      </label>
      <label class="f">Date <input type="date" bind:value={form.date} /></label>
      <label class="f">Libellé <input bind:value={form.label} placeholder={aides.label} /></label>
      <label class="f">Montant <input bind:value={form.amount} inputmode="decimal" placeholder={aides.amount} /></label>
      {#if form.nature === 'transfer'}
        <label class="f">Vers le compte
          <select bind:value={form.transferAccountId}>
            <option value="">—</option>
            {#each comptesContrepartie as a}<option value={a.id}>{a.name}</option>{/each}
          </select>
        </label>
      {/if}
      {#if divided}
        <p class="small muted">Cette opération est divisée en {topOf(editingId).length} parts : sa ventilation se règle dans l'écran Opérations, et cette saisie la garde.</p>
      {:else}
      <label class="f">Catégorie
        <select bind:value={form.categoryId} onchange={onCategoryPick}>
          <option value="">—</option>
          <OptionsCategories />
        </select>
      </label>
      <label class="f">ou nouvelle catégorie <input bind:value={form.newCategory} placeholder={aides.newCategory} /></label>
      {#if tirelires.length}
      <label class="f">Tirelire
        <select bind:value={form.tirelireId}>
          <option value="">{reparti ? '— (répartition gardée)' : '— (sans tirelire)'}</option>
          {#each tirelires as e}<option value={e.id}>{e.name}</option>{/each}
        </select>
      </label>
      {#if reparti}
        <!-- L'autre ligne du virement porte sa répartition, entre plusieurs tirelires (#857). -->
        <p class="small muted">Ce virement est réparti : {reparti}. En choisir une ici lui donne tout le virement ; pour corriger les parts, ouvrez-le dans l'écran Opérations.</p>
      {/if}
      {/if}
      {/if}
    </div>
    {#if detache}<p class="card warn small" role="status">{detache.message}</p>{/if}
    {#if error}<div class="err">{error}</div>{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (showForm = false)}>Annuler</button>
    </div>
  </form>
{/snippet}

<!-- Une saisie neuve n'a pas encore de ligne : son formulaire suit le bouton qui l'ouvre. -->
{#if showForm && !editingId}
  {@render editeur()}
{/if}

<div class="card">
  {#each operations as op (op.id)}
    {@const al = lineOf(op.id)}
    <!-- Une correction ou un lissage se décide au Plan (#472, point 6) : la ligne le dit, sans « Modifier ». -->
    {@const lue = entryReading(app.ledger, op)}
    <div class="row" class:editing={showForm && editingId === op.id}>
      <div class="label">
        <strong>{op.label}</strong>
        <span class="sub">
          {shortDate(op.date)} · {accountName(op.accountId)}{op.transferAccountId ? ` → ${accountName(op.transferAccountId)}` : ''}
          {#if lue.kind === 'smoothing'}
            <!-- Ses parts se lisent ci-dessous. -->
          {:else if topOf(op.id).length > 1}
            · divisée en {topOf(op.id).length} parts
          {:else if al?.categoryId || al?.tirelireId || al?.repartition}
            · {[categoryName(al.categoryId), tirelireName(al.tirelireId) ? `tirelire ${tirelireName(al.tirelireId)}` : al.repartition].filter(Boolean).join(' · ')}
          {/if}
        </span>
        {#if lue.kind !== 'entry'}
          <span class="sub saisie-lue">{texteSaisie(lue)} · son montant se décide au Plan</span>
        {/if}
      </div>
      <!-- Un lissage n'a pas de montant à lui (glossaire, « Sous-opération ») : ses parts le disent. -->
      {#if lue.kind !== 'smoothing'}<div class="num {op.amount < 0 ? '' : 'pos'}">{money(op.amount)}</div>{/if}
      <div class="actions" style="margin:0">
        {#if lue.kind === 'entry'}<button class="btn small" onclick={() => startEdit(op)}>Modifier</button>{/if}
        <button class="btn small danger" onclick={() => remove(op)}>×</button>
      </div>
    </div>
    {#if showForm && editingId === op.id}
      {@render editeur()}
    {/if}
  {:else}
    <div class="muted">Aucune opération saisie.</div>
  {/each}
</div>
