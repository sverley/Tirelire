<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { revealed } from '../lib/actions';
  import FiltreEtat from '../lib/FiltreEtat.svelte';
  import RepriseCompte from '../lib/RepriseCompte.svelte';
  import SectionComptes from '../lib/SectionComptes.svelte';
  import { SectionComptes as SectionDesComptes } from '../lib/sectionComptes.svelte';
  import { money, moneyClass, shortDate, centsToInput, inputToCents } from '../lib/format';
  import {
    accountBalance,
    budgetPeriodContaining,
    countStates,
    indexLedger,
    settlementBalance,
    stateShown,
    unallocated,
    alive,
    validityState,
    hasKnownBalance,
    hasOpeningBalance,
    unknownBalanceProposals,
    DEFAULT_VISIBILITY,
    accountPanelDefaults,
    accountRemoval,
    closedAccountUsers,
    consolidationOffered,
    saveAccountPanel,
    MAIN_ACCOUNT_ID,
    type Account,
    type SettlementDirection,
    type StateVisibility,
  } from '@tirelire/core';

  /**
   * Les lignes des comptes, leur correction sur place, les raccourcis de l'exemple, le formulaire
   * d'ajout et l'explication sont la section Comptes (#362), la même que celle de l'assistant : elle
   * écrit ici dans le projet. L'écran garde ce qui lui est propre — le filtre d'état, les soldes
   * reconstruits, ce qui désigne encore un compte clos, le panneau des champs avancés et la
   * suppression confirmée.
   */
  const section = new SectionDesComptes({
    get ledger() {
      return app.ledger;
    },
    upsert: (key, row) => app.upsert(key, row),
    remove: (key, id) => app.remove(key, id),
    newId: () => app.newId(),
    get asOf() {
      return app.asOf;
    },
    periodStart: () => budgetPeriodContaining(app.asOf, app.ledger.settings.periodStartDay).start,
    mainAccountId: () => alive(app.ledger.accounts).find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID,
    get coussin() {
      return app.ledger.settings.principalCushion;
    },
    setCoussin: (c) => app.setSetting('principalCushion', c),
  });

  let editing = $state<Account | undefined>(undefined);
  /** Ce qu'annonce le panneau : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titre = $state('');
  /** Les champs avancés : le nom, la banque, le numéro, le solde et le type se corrigent sur la ligne (D59). */
  let form = $state({
    /** Le solde initial, offert ici seulement à un compte qui n'en a pas de saisi (#535) ; vide, il le reste. */
    balance: '',
    openingDate: app.asOf,
    tracksSettlement: false,
    settlementThreshold: '10,00',
    settlementDirection: 'both' as SettlementDirection,
    activeFrom: '',
    activeTo: '',
  });
  let error = $state('');
  let etatsVisibles = $state<StateVisibility>({ ...DEFAULT_VISIBILITY });

  const accounts = $derived(alive(app.ledger.accounts));
  const idx = $derived(indexLedger(app.ledger));
  /** Le compte principal existe dans toute base, unique (D40) : l'écran n'en crée pas, il le renseigne. */
  const isMain = (a: Account) => accountRemoval(a) !== '';
  /**
   * Les comptes au solde inconnu à qui l'écran propose de saisir le solde ou d'importer les opérations
   * (#535, point 3) : ceux qui hébergent une tirelire ou vers lesquels le plan propose un virement.
   */
  const aProposer = $derived(new Set(unknownBalanceProposals(app.ledger, app.plan)));
  /** Les comptes dont les tirelires peuvent se reprendre sur le compte principal (#514) : le cœur le lit. */
  const reprenables = $derived(new Set(accounts.filter((a) => consolidationOffered(app.ledger, a.id, app.asOf)).map((a) => a.id)));
  const nomPrincipal = $derived(accounts.find((a) => a.kind === 'principal')?.name ?? '');
  /** Le compte dont le panneau de reprise est ouvert ; un seul panneau à la fois sur l'écran. */
  let reprise = $state<string | undefined>(undefined);
  function ouvrirReprise(a: Account) {
    editing = undefined;
    reprise = a.id;
  }
  function saisirSolde(id: string) {
    const a = accounts.find((x) => x.id === id);
    if (a) startEdit(a, 'Saisir le solde');
  }

  // Venue d'une proposition d'un autre écran (le Plan) : le formulaire du compte s'ouvre.
  $effect(() => {
    const id = app.compteASaisir;
    if (id === undefined) return;
    app.compteASaisir = undefined;
    const a = accounts.find((x) => x.id === id);
    if (a) startEdit(a, 'Saisir le solde');
  });

  // Venu de « À ajuster », pour un compte tiers clos (#12, point 11) : son panneau s'ouvre, son état allumé (D56).
  const demande = app.aCorriger;
  app.aCorriger = undefined;
  if (demande?.quoi === 'compte') {
    const a = alive(app.ledger.accounts).find((x) => x.id === demande.id);
    if (a) {
      etatsVisibles[validityState(a, app.asOf)] = true;
      onMount(() => startEdit(a));
    }
  }

  // Un compte n'a pas de besoins : son état est celui de ses propres dates d'ouverture et de
  // clôture (D56).
  const états = $derived(countStates(accounts, (a) => validityState(a, app.asOf)));
  const visibles = $derived(accounts.filter((a) => stateShown(etatsVisibles, validityState(a, app.asOf))));
  const masqués = $derived(accounts.length - visibles.length);

  /** Ce qui retient encore un compte clos (D56) : le cœur le lit (#544). */
  const stillUsed = (a: Account): string[] => closedAccountUsers(app.ledger, a, app.asOf).names;

  /** `annonce` : ce que l'action qui ouvre le panneau annonce ; deux actions ne s'annoncent pas pareil (D59). */
  function startEdit(a: Account, annonce: 'Modifier le compte' | 'Saisir le solde' = 'Modifier le compte') {
    reprise = undefined;
    editing = a;
    const champs = accountPanelDefaults(a, budgetPeriodContaining(app.asOf, app.ledger.settings.periodStartDay).start);
    form = { ...champs, balance: '', settlementThreshold: centsToInput(champs.settlementThreshold) };
    titre = `${annonce} — ${a.name}`;
    error = '';
  }

  function save(e: Event) {
    e.preventDefault();
    if (!editing) return;
    // Le compte tel qu'il est maintenant : une correction faite sur la ligne, panneau ouvert, ne se perd pas.
    const courant = accounts.find((a) => a.id === editing?.id) ?? editing;
    // Le solde initial, offert au seul compte qui n'en a pas (#535) : vide, il le reste ; le cœur dit ce que le panneau écrit.
    const balance = form.balance.trim() ? inputToCents(form.balance) : undefined;
    if (form.balance.trim() && balance === undefined) return void (error = 'Solde invalide.');
    const r = saveAccountPanel(courant, { ...form, balance, settlementThreshold: inputToCents(form.settlementThreshold) ?? 0 });
    if (!r.ok) return void (error = r.message);
    const row = r.row;
    try {
      app.upsert('accounts', row);
    } catch (err) {
      return void (error = err instanceof Error ? err.message : String(err));
    }
    editing = undefined;
  }

  function remove(a: Account) {
    if (isMain(a)) return;
    if (confirm(`Supprimer le compte « ${a.name} » ?`)) app.remove('accounts', a.id);
  }
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ Configuration</a></p>
<h1>Comptes</h1>
<!-- L'assistant, ouvert sur la seule section de cet écran (D94, #363) : toujours offert, base vide comprise. -->
<p class="actions"><a class="btn" href="#top" onclick={(e) => { e.preventDefault(); app.demanderAssistant('comptes'); }}>Compléter avec l’assistant</a></p>

{#snippet filtre()}
  <FiltreEtat bind:value={etatsVisibles} counts={états} quoi="les comptes" />
{/snippet}

{#snippet editeur()}
  <form class="edit attached" use:revealed onsubmit={save}>
    <p class="titre-panneau">{titre}</p>
    <div class="grid">
      {#if editing && !hasOpeningBalance(accounts.find((a) => a.id === editing?.id) ?? editing)}
        <label class="f">Solde initial <input bind:value={form.balance} inputmode="decimal" placeholder="à renseigner" /></label>
      {/if}
      <label class="f">Date du solde initial <input type="date" bind:value={form.openingDate} /></label>
      <p class="muted small" style="grid-column:1/-1;margin:0">
        Clore un compte ne le supprime pas : ses opérations restent, donc son passé dans les soldes
        et les bilans. Il quitte seulement les listes et les menus du jour.
      </p>
      <label class="f">Compte ouvert à partir du <input type="date" bind:value={form.activeFrom} /></label>
      <label class="f">Compte clos le <input type="date" bind:value={form.activeTo} /></label>
      {#if editing && !isMain(editing)}
        <label class="f check" style="grid-column:1/-1">
          <input type="checkbox" bind:checked={form.tracksSettlement} />
          Suivre un solde à régler avec le compte principal
        </label>
      {/if}
      {#if form.tracksSettlement}
        <label class="f">Seuil de règlement <input bind:value={form.settlementThreshold} inputmode="decimal" /></label>
        <label class="f">Sens autorisé
          <select bind:value={form.settlementDirection}>
            <option value="both">Dans les deux sens</option>
            <option value="toThird">Principal → ce compte seulement</option>
            <option value="fromThird">Ce compte → principal seulement</option>
          </select>
        </label>
      {/if}
    </div>
    {#if error}<div class="err">{error}</div>{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (editing = undefined)}>Annuler</button>
    </div>
  </form>
{/snippet}

{#snippet suiteCompte(a: Account)}
  {@const retenues = stillUsed(a)}
  <div class="row">
    <div class="label">
      {#if a.kind !== 'principal'}<span class="pill">accueil</span>{/if}
      <!-- Sans solde saisi (#535), comme le compte principal à sa naissance (D40), le solde initial est à renseigner. -->
      <span class="sub">{hasOpeningBalance(a) ? `solde initial ${money(a.openingBalance)} au ${shortDate(a.openingDate)}` : 'solde initial à renseigner'}</span>
      {#if retenues.length}<span class="sub">⚠ compte clos, encore désigné par : {retenues.join(', ')}</span>{/if}
    </div>
    <div class="actions" style="margin:0">
      <button class="btn small" onclick={() => startEdit(a)}>Modifier</button>
      {#if !isMain(a)}<button class="btn small danger" onclick={() => remove(a)}>Supprimer</button>{/if}
    </div>
  </div>
  {#if section.estTiers(a)}
    {@const owes = settlementBalance(a, app.ledger, idx, app.asOf)}
    <div class="row">
      <div class="label">{owes >= 0 ? 'Le compte principal lui doit' : 'Il doit au compte principal'}</div>
      <div class="num">{money(Math.abs(owes))}</div>
    </div>
  {:else if hasKnownBalance(app.ledger, a)}
    <div class="row"><div class="label">Solde reconstruit au {shortDate(app.asOf)}</div><div class="num">{money(accountBalance(a, app.ledger, app.asOf))}</div></div>
    <!-- Sans tirelire, le non affecté est le solde : il ne se répète pas (#39). -->
    {#if alive(app.ledger.tirelires).length}<div class="row"><div class="label">Non affecté (solde − tirelires hébergées)</div><div class="{moneyClass(unallocated(a, app.ledger, idx, app.asOf))}">{money(unallocated(a, app.ledger, idx, app.asOf))}</div></div>{/if}
  {:else}
    <!-- Ni solde saisi, ni opération importée (#535) : le solde est inconnu, et rien ne s'en tire. -->
    <div class="row"><div class="label">Solde au {shortDate(app.asOf)}</div><div class="num muted">Solde inconnu</div></div>
    {#if aProposer.has(a.id)}
      <div class="row solde-inconnu">
        <div class="label sub">Saisissez le solde de ce compte à une date, ou importez ses opérations.</div>
        <div class="actions" style="margin:0"><button class="btn small" onclick={() => startEdit(a, 'Saisir le solde')}>Saisir le solde</button></div>
      </div>
    {/if}
  {/if}
  {#if reprenables.has(a.id)}
    <div class="actions" style="margin:0"><button class="btn small" onclick={() => ouvrirReprise(a)}>Reprendre ses tirelires sur « {nomPrincipal} »</button></div>
  {/if}
{/snippet}

{#snippet apresCompte(a: Account)}
  {#if editing?.id === a.id}
    {@render editeur()}
  {:else if reprise === a.id}
    {#key a.id}<RepriseCompte compte={a} onfermer={() => (reprise = undefined)} onsaisirsolde={saisirSolde} />{/key}
  {/if}
{/snippet}

{#snippet vide()}
  <div class="empty">
    {#if masqués > 0}Tout est masqué par le filtre : {masqués} compte(s) rangé(s).{:else}Aucun compte.{/if}
  </div>
{/snippet}

<SectionComptes s={section} comptes={visibles} explicationRepliee carte retrait={false} enEdition={editing?.id ?? reprise} entete={filtre} {suiteCompte} {apresCompte} {vide} />
