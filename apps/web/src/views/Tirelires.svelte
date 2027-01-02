<script lang="ts">
  import { app } from '../lib/state.svelte';
  import RetourConfiguration from '../lib/RetourConfiguration.svelte';
  import { onMount } from 'svelte';
  import { montrerLaCible, revealed } from '../lib/actions';
  import FiltreEtat from '../lib/FiltreEtat.svelte';
  import Manque from '../lib/Manque.svelte';
  import PrecisionTotalAnnee from '../lib/PrecisionTotalAnnee.svelte';
  import PrecisionUnique from '../lib/PrecisionUnique.svelte';
  import CarteTirelire from '../lib/CarteTirelire.svelte';
  import QuestionPasse from '../lib/QuestionPasse.svelte';
  import { reponsesDeCorrection, reponsesDeReport } from '../lib/reponsesPasse';
  import FormulaireTirelire from '../lib/FormulaireTirelire.svelte';
  import RaccourcisTirelires from '../lib/RaccourcisTirelires.svelte';
  import ChargesSansMatelas from '../lib/ChargesSansMatelas.svelte';
  import { EXPLICATION, MATELAS } from '../lib/explicationTirelires';
  import { SectionTirelires as Section, type GenreDeLaSection } from '../lib/sectionTirelires.svelte';
  import { money, centsToInput, inputToCents, openAccounts, NEED_KINDS, NEED_KINDS_SHORT, ROLLOVER_LABELS, placementLisible } from '../lib/format';
  import { aidesDeBesoin } from '../lib/aides';
  import type { LigneSoldeInitial } from '../lib/soldeInitial';
  import {
    alive,
    budgetPeriodContaining,
    bufferPart,
    tirelireBalance,
    tirelireRealPosition,
    tirelireValidityState,
    indexLedger,
    dueDatePaidBy,
    isOnce,
    needKindDefaults,
    needPanelFields,
    type NeedQuestion,
    type TirelireQuestion,
    needQuestionText,
    tirelireQuestionText,
    longDate,
    rolloversOf,
    rolloverText,
    addedNeedStart,
    addedNeedReachesPast,
    ADDED_NEED_PAST_NOTICE,
    type PastAnswer,
    newNeedPanel,
    readAlerts,
    readAnnualTotal,
    onceLabel,
    reviseNeed as reviser,
    revisable,
    saveNeedPanel,
    saveTirelirePanel,
    tirelireFilter,
    tirelireNeeds,
    tirelirePanelFields,
    tirelireShelves,
    validityState,
    DEFAULT_PRIORITY,
    DEFAULT_VISIBILITY,
    MAIN_ACCOUNT_ID,
    type AmountBy,
    type Tirelire,
    type Need,
    type NeedKind,
    type NeedPanel,
    type StateVisibility,
  } from '@tirelire/core';

  // Tirelire : placement voulu (D20), solde initial, report (D05/D29) — ce que la carte ne corrige pas sur place.
  let editing = $state<Tirelire | undefined>(undefined);
  /** Ce qu'annoncent les panneaux : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titre = $state('');
  type PlacementForm = { accountId: string; kind: 'fixed' | 'percent' | 'variable'; value: string };
  let form = $state({
    placement: [] as PlacementForm[],
    openingBalance: [] as LigneSoldeInitial[],
    openingDate: app.asOf,
    rollover: 'unlimited' as 'none' | 'unlimited' | 'capped',
    rolloverMonths: '3',
  });
  let error = $state('');
  /** La question que « Enregistrer » pose quand le report refait un solde passé (#677), ou que la date du solde initial change le passé d'un flux (#721) ; la saisie qui change l'efface. */
  let reportQuestion = $state<TirelireQuestion | undefined>(undefined);

  // Besoin : un ou plusieurs par tirelire (D28).
  let editingNeed = $state<{ need: Need; isNew: boolean } | undefined>(undefined);
  let needTitre = $state('');
  let needForm = $state({
    name: '',
    kind: 'recurring' as NeedKind,
    amount: '',
    amountBy: 'bill' as AmountBy,
    annualTotal: '',
    interval: '1',
    once: false,
    anchorDate: app.asOf,
    monthlyAmount: '',
    priority: '20',
    activeFrom: '',
    activeTo: '',
  });
  let needError = $state('');
  /** La question que « Enregistrer » pose à un besoin qui a un passé (#591) ; la saisie qui change l'efface. */
  let needQuestion = $state<NeedQuestion | undefined>(undefined);
  /**
   * Les aides des champs (D43) : le nom d'une tirelire de l'exemple ; pour un besoin, les valeurs d'un
   * besoin de l'exemple du type choisi. Un type que l'exemple ne porte pas — le versement — n'a pas d'aide.
   */
  const aidesBesoin = $derived(aidesDeBesoin(needForm.kind));

  /** La section Tirelires, la même que l'assistant (#361), qui écrit ici dans le projet. */
  const section = new Section({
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
    mainAccountId: () => principalId(),
  });
  const principalId = () => accounts.find((a) => a.kind === 'principal')?.id ?? MAIN_ACCOUNT_ID;
  /** L'ajout d'une tirelire : le formulaire de la section, ouvert à la demande, pour le genre choisi. */
  let ajout = $state(false);
  let genreAjout = $state<GenreDeLaSection>('everyday');
  const GENRES: Array<[GenreDeLaSection, string]> = [['everyday', 'Budget par période'], ['periodic', 'Dépense à échéance'], ['savings', 'Objectif d\'épargne']];

  const accounts = $derived(alive(app.ledger.accounts));
  const tirelires = $derived(alive(app.ledger.tirelires));
  const needs = $derived(alive(app.ledger.needs));
  const idx = $derived(indexLedger(app.ledger));
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? '?';
  /** En vigueur d'abord, puis ce qui vient, puis ce qui est clos : le cœur les range (#544). */
  const needsOf = (e: Tirelire) => tirelireNeeds(app.ledger, e, app.asOf);

  // Filtre d'état (D56). Une tirelire n'a pas de dates : elle est retenue si son propre état est
  // allumé, ou si l'un de ses besoins l'est — sans cette seconde branche, allumer « Clos » ne
  // montrerait rien, puisque le budget clos d'hier vit sur une tirelire bien en vigueur.
  let etatsVisibles = $state<StateVisibility>({ ...DEFAULT_VISIBILITY });
  const filtre = $derived(tirelireFilter(app.ledger, etatsVisibles, app.asOf));
  const besoinsVisibles = (e: Tirelire) => filtre.needsShown(e);
  const visible = (e: Tirelire) => filtre.visible(e);
  // Le compte d'un interrupteur = les cartes qu'il fait apparaître à lui seul.
  const états = $derived(filtre.counts);
  const masquées = $derived(filtre.hidden);

  /** Ce qu'on écrit quand une tirelire n'affiche aucun besoin : le vide du filtre n'est pas le vide. */
  const sansBesoin = (e: Tirelire) =>
    needsOf(e).length === 0
      ? 'Aucun objectif : cette tirelire ne demande rien au plan.'
      : `Ses ${needsOf(e).length} objectif(s) sont masqués par le filtre.`;

  /**
   * Le compte sous lequel une tirelire se range : son premier compte de placement (D38) ; sans
   * placement voulu, le compte principal, où restent ses dotations (D29) — un budget entier tient
   * sans placement, qui ne produit aucun écart (D40, D38).
   */
  const rayons = $derived(tirelireShelves(app.ledger, app.asOf, visible));
  const byPlacement = $derived(rayons.byAccount);
  /*
   * Les alertes de l'écran, lues au cœur à la date de lecture (#463) : à part, en alerte, la tirelire
   * dont le compte où elle se range n'existe plus, que le filtre d'état laisse voir (D56) ; et
   * l'échéance en manque, ou déjà répondue, qu'on vient d'enregistrer (plus bas).
   */
  const alertes = $derived(readAlerts(app.ledger, { today: app.asOf }, ['orphanTirelire', 'dueDateShortfall']));
  const orphans = $derived(rayons.orphans);
  /** Comptes offerts au placement : les vivants, plus ceux que la tirelire désigne déjà (D56). */
  const comptesPlacement = $derived(openAccounts(accounts, app.asOf, ...form.placement.map((p) => p.accountId)));
  /** Comptes offerts au solde initial : les vivants, plus ceux qu'il désigne déjà (D56). */
  const comptesSolde = $derived(openAccounts(accounts, app.asOf, ...form.openingBalance.map((p) => p.accountId)));

  const placementText = (e: Tirelire): string => (e.placement.length === 0 ? 'libre, aucun écart proposé' : placementLisible(e.placement, accountName));

  function startEdit(e: Tirelire) {
    editing = e;
    const c = tirelirePanelFields(e, principalId());
    form = {
      placement: c.placement.map((p) => ({
        accountId: p.accountId,
        kind: p.share.kind,
        value: p.share.kind === 'fixed' ? centsToInput(p.share.amount) : p.share.kind === 'percent' ? String(p.share.pct) : '',
      })),
      openingBalance: c.openingBalances.map((l) => ({ accountId: l.accountId, value: centsToInput(l.amount ?? 0) })),
      openingDate: c.openingDate,
      rollover: c.rollover,
      rolloverMonths: String(c.rolloverMonths),
    };
    titre = `Modifier la tirelire — ${e.name}`;
    error = '';
    reportQuestion = undefined;
  }

  function save(ev: Event | undefined, reponse?: PastAnswer) {
    ev?.preventDefault();
    if (!editing) return;
    // La carte corrige le nom sur place : le panneau repart de la tirelire telle qu'elle est maintenant.
    const actuelle = tirelires.find((x) => x.id === editing!.id) ?? editing;
    const r = saveTirelirePanel(app.ledger, app.asOf, actuelle, {
      placement: form.placement.map((p) => ({
        accountId: p.accountId,
        share:
          p.kind === 'fixed'
            ? ({ kind: 'fixed', amount: inputToCents(p.value) ?? 0 } as const)
            : p.kind === 'percent'
              ? ({ kind: 'percent', pct: Number(p.value.replace(',', '.')) || 0 } as const)
              : ({ kind: 'variable' } as const),
      })),
      openingBalances: form.openingBalance.map((l) => ({ accountId: l.accountId, amount: inputToCents(l.value) })),
      openingDate: form.openingDate,
      rollover: form.rollover,
      rolloverMonths: Number(form.rolloverMonths),
    });
    if (!r.ok) return void (error = r.message);
    const row = r.row;
    // Ce qui changerait le passé demande d'abord sa réponse (#677, #721).
    reportQuestion = reponse ? undefined : section.questionDuPanneauTirelire(actuelle, row);
    if (reportQuestion) return;
    const fait = section.enregistrerTirelire(actuelle, row, reponse && section.questionDuPanneauTirelire(actuelle, row) ? reponse : undefined);
    if (!fait.ok) return void (error = fait.message);
    editing = undefined;
  }

  /** L'ajout d'un besoin de tout type — échéance, objectif, versement — sur une tirelire existante, par un panneau nommé (D59). */
  function startNewNeed(e: Tirelire) {
    editingNeed = { need: { id: app.newId(), tirelireId: e.id, kind: 'recurring', priority: DEFAULT_PRIORITY.recurring }, isNew: true };
    needForm = needFormDe(newNeedPanel(app.asOf, addedNeedStart(app.ledger, e.id, app.asOf)));
    needTitre = `Ajouter un objectif — ${e.name}`;
    needError = '';
    needQuestion = undefined;
  }

  /** Les champs du panneau d'un besoin, mis en texte pour leur saisie. */
  const needFormDe = (c: NeedPanel) => ({ ...c, once: !!c.once, amount: centsToInput(c.amount), amountBy: c.amountBy ?? ('bill' as AmountBy), annualTotal: centsToInput(c.annualTotal), interval: String(c.interval), monthlyAmount: centsToInput(c.monthlyAmount), priority: String(c.priority) });

  function startEditNeed(n: Need) {
    editingNeed = { need: n, isNew: false };
    needForm = needFormDe(needPanelFields(n, app.asOf));
    // Une tirelire peut porter plusieurs besoins (D28) : le panneau nomme les deux.
    const tirelire = tirelires.find((t) => t.id === n.tirelireId);
    const lequel = n.name && n.name !== tirelire?.name ? ` « ${n.name} »` : '';
    needTitre = `Modifier l’objectif${lequel} — ${tirelire?.name ?? '?'}`;
    needError = '';
    needQuestion = undefined;
  }

  /**
   * Le geste de D50 : changer un budget, c'est clore l'ancien besoin et en ouvrir un nouveau, jamais
   * éditer le montant en place — sinon les périodes déjà écoulées seraient redotées au montant
   * d'aujourd'hui. La coupure tombe à la frontière de période, parce qu'une dotation est un tout.
   */
  function reviseNeed(n: Need) {
    const { closed, opened: copie } = reviser(app.ledger, n, app.asOf);
    app.upsert('needs', closed);
    app.upsert('needs', copie);
    section.abandonner(n.id);
    startEditNeed(copie);
    needTitre = needTitre.replace('Modifier l’objectif', 'Réviser l’objectif');
  }

  function onNeedKindChange() {
    const d = needKindDefaults(needForm.kind);
    needForm.priority = String(d.priority);
    needForm.interval = String(d.interval);
    // La mensualité d'un objectif n'est pas la part d'un matelas, qui se déduit de son montant (D98).
    if (needForm.kind === 'buffer') needForm.monthlyAmount = editingNeed?.need.kind === 'buffer' ? centsToInput(editingNeed.need.monthlyAmount) : '';
    // La case n'est que d'une échéance. Revenue à « Échéance », une dépense unique qui existe retrouve sa case
    // et ce que son panneau ne montre pas : rythme, validité, priorité (#592).
    const sienne = needForm.kind === 'dueDate' && editingNeed && !editingNeed.isNew && isOnce(editingNeed.need) ? needFormDe(needPanelFields(editingNeed.need, app.asOf)) : undefined;
    // Quitter « Une seule fois » sur un besoin qu'on ajoute lui rend son début (#677).
    if (needForm.once && !sienne && editingNeed?.isNew) needForm.activeFrom = addedNeedStart(app.ledger, editingNeed.need.tirelireId, app.asOf);
    needForm.once = !!sienne;
    if (sienne) Object.assign(needForm, { priority: sienne.priority, interval: sienne.interval, activeFrom: sienne.activeFrom, activeTo: sienne.activeTo });
  }
  /** « Une seule fois », à la déclaration : ni rythme, ni total de l'année, ni validité à donner (#592). */
  function onceChange(once: boolean) {
    const debut = !once && editingNeed?.isNew ? addedNeedStart(app.ledger, editingNeed.need.tirelireId, app.asOf) : '';
    Object.assign(needForm, { once, amountBy: 'bill', activeFrom: debut, activeTo: '' });
  }
  const unique = $derived(needForm.kind === 'dueDate' && needForm.once);
  const lectureUnique = $derived(unique && editingNeed?.isNew ? section.lectureUnique(needForm.amount, needForm.anchorDate, editingNeed.need.tirelireId) : undefined);

  /** Le besoin qu'on ajoute doterait-il des périodes passées (#677) ? */
  const ajoutDansLePasse = $derived(!!editingNeed?.isNew && !unique && addedNeedReachesPast(app.ledger, app.asOf, editingNeed.need.tirelireId, needForm.activeFrom, needForm.activeTo));

  const lectureAn = $derived(needForm.kind === 'dueDate' && needForm.amountBy === 'year' ? readAnnualTotal(inputToCents(needForm.annualTotal), Number(needForm.interval)) : undefined);

  /** Le matelas saisi : son montant pour l'année, et sa part, arrêtée ou non (D98). */
  const montantMatelas = $derived(needForm.kind === 'buffer' ? inputToCents(needForm.amount) : undefined);
  const partArretee = $derived(needForm.kind === 'buffer' && inputToCents(needForm.monthlyAmount) === 0);

  function saveNeed(ev: Event | undefined, reponse?: PastAnswer) {
    ev?.preventDefault();
    if (!editingNeed) return;
    const r = saveNeedPanel(editingNeed.need, {
      ...needForm,
      amount: inputToCents(needForm.amount),
      annualTotal: inputToCents(needForm.annualTotal),
      interval: Number(needForm.interval),
      monthlyAmount: inputToCents(needForm.monthlyAmount),
      priority: Number(needForm.priority),
    }, { ledger: app.ledger, asOf: app.asOf });
    if (!r.ok) return void (needError = r.message);
    const row = r.row;
    let ouvert: string | undefined;
    if (editingNeed.isNew || r.flows) {
      app.upsert('needs', row);
      // Le prélèvement d'une dépense unique suit sa correction (#592, point 6).
      for (const f of r.flows ?? []) app.upsert('plannedFlows', f);
    } else {
      // Un besoin qui a un passé demande d'abord depuis quand le changement vaut (#591).
      const enregistre = needs.find((n) => n.id === editingNeed!.need.id) ?? editingNeed.need;
      needQuestion = reponse ? undefined : section.questionDuPanneau(enregistre, row);
      if (needQuestion) return;
      const fait = section.enregistrerBesoin(enregistre, row, reponse);
      if (!fait.ok) return void (needError = fait.message);
      ouvert = fait.openedId;
    }
    editingNeed = undefined;
    // Une échéance enregistrée trop près de sa date se dit aussitôt (principe 1.4, #184).
    section.derniereEcheance = row.kind === 'dueDate' ? (ouvert ?? row.id) : undefined;
  }

  /*
   * L'échéance qu'on vient d'enregistrer, nouvelle ou qui en remplace une autre (D50) : si elle est
   * en manque, l'application dit aussitôt le montant qui manquera et sa date, à côté de ce que
   * l'ordre permanent demande par période, avec la proposition de lisser (#184, point 3).
   */
  const annonceManque = $derived(
    section.derniereEcheance ? alertes.filter((a) => a.code === 'dueDateShortfall').find((s) => s.needId === section.derniereEcheance) : undefined,
  );

  /**
   * L'autre face d'une échéance : le flux qui la paiera le jour venu. Le dire ici évite d'avoir à
   * deviner, depuis l'écran Tirelires, si la provision qu'on regarde correspond bien au
   * prélèvement attendu — et signale l'échéance provisionnée que rien ne viendra payer.
   */
  function paidByText(n: Need): string {
    const f = dueDatePaidBy(app.ledger, n, app.asOf);
    if (f === undefined) return '';
    return f ? `payée par le flux « ${f.name} »` : 'aucun flux ne paie cette échéance';
  }

  /** Position réelle : où l'argent se trouve vraiment, comparé au placement voulu (D19, D20). */
  function positionOf(e: Tirelire): Array<{ accountId: string; amount: number }> {
    return tirelireRealPosition(e, idx, app.asOf);
  }

  /*
   * Le besoin qu'un avertissement du Plan nomme (#548, point 3) : son panneau s'ouvre, l'état qui le masquerait
   * s'allume (D56). Supprimé entre-temps, il n'ouvre rien.
   */
  const demande = app.aCorriger;
  app.aCorriger = undefined;
  function ouvrirLeBesoin(id: string) {
    const n = needs.find((x) => x.id === id && tirelires.some((t) => t.id === x.tirelireId));
    if (!n) return;
    etatsVisibles[validityState(n, app.asOf)] = true;
    startEditNeed(n);
  }
  /** Le placement d'une tirelire qui vise encore un compte clos (#12) : le panneau de la tirelire s'ouvre. */
  function ouvrirLePlacement(id: string) {
    const e = tirelires.find((x) => x.id === id);
    if (!e) return;
    etatsVisibles[tirelireValidityState(e, idx, app.asOf)] = true;
    startEdit(e);
  }
  if (demande?.quoi === 'besoin') ouvrirLeBesoin(demande.id);
  if (demande?.quoi === 'placement') ouvrirLePlacement(demande.id);
  onMount(() => {
    montrerLaCible('data-panneau-besoin', demande?.quoi === 'besoin' ? demande.id : undefined, 'select, input');
    montrerLaCible('data-panneau-tirelire', demande?.quoi === 'placement' ? demande.id : undefined, 'select, input');
  });
</script>

<RetourConfiguration />
<h1>Tirelires</h1>
<!-- L'assistant, ouvert sur la seule section de cet écran (D94, #363) : toujours offert, base vide comprise. -->
<p class="actions"><a class="btn" href="#top" onclick={(e) => { e.preventDefault(); app.demanderAssistant('tirelires'); }}>Compléter avec l’assistant</a></p>

<details class="explication muted small">
  <summary>Comment ça marche ?</summary>
  {#each [...Object.values(EXPLICATION), MATELAS] as texte}<p>{texte}</p>{/each}
</details>

<div class="actions">
  <button class="btn primary" onclick={() => (ajout = !ajout)} aria-expanded={ajout}>Ajouter une tirelire</button>
</div>
{#if ajout}
  <div use:revealed>
  <FormulaireTirelire s={section} genre={genreAjout} titre="Ajouter une tirelire" onajoute={() => (ajout = false)} onannule={() => (ajout = false)}>
    {#snippet avant()}
      <label class="f">Quelle sorte ?
        <select value={genreAjout} onchange={(ev) => (genreAjout = (ev.currentTarget as HTMLSelectElement).value as GenreDeLaSection)}>
          {#each GENRES as [g, nom]}<option value={g}>{nom}</option>{/each}
        </select>
      </label>
    {/snippet}
  </FormulaireTirelire>
  </div>
{/if}
<RaccourcisTirelires s={section} genres={['everyday', 'periodic', 'savings']} />
<ChargesSansMatelas s={section} />

<FiltreEtat bind:value={etatsVisibles} counts={états} quoi="les tirelires" />

{#snippet editeurTirelire()}
  <form class="edit attached" data-panneau-tirelire={editing?.id} use:revealed onsubmit={(e) => save(e)} oninput={() => (reportQuestion = undefined)} onchange={() => (reportQuestion = undefined)}>
    <p class="titre-panneau">{titre}</p>
    <div class="grid">
      <div class="f" style="grid-column:1/-1">
        <span class="sub">Placement voulu — où cet argent devrait dormir. Plusieurs comptes possibles : un montant fixe, un pourcentage, et « le reste ».</span>
        {#each form.placement as p, i (i)}
          <div class="grid" style="align-items:end">
            <label class="f">Compte
              <select value={p.accountId} onchange={(ev) => (form.placement[i]!.accountId = (ev.currentTarget as HTMLSelectElement).value)}>
                <option value="">—</option>
                {#each comptesPlacement as a}<option value={a.id}>{a.name}</option>{/each}
              </select>
            </label>
            <label class="f">Part
              <select value={p.kind} onchange={(ev) => (form.placement[i]!.kind = (ev.currentTarget as HTMLSelectElement).value as 'fixed' | 'percent' | 'variable')}>
                <option value="variable">Le reste</option>
                <option value="fixed">Montant fixe</option>
                <option value="percent">Pourcentage</option>
              </select>
            </label>
            {#if p.kind !== 'variable'}
              <label class="f">{p.kind === 'percent' ? '%' : 'Montant'}
                <input value={p.value} inputmode="decimal" oninput={(ev) => (form.placement[i]!.value = (ev.currentTarget as HTMLInputElement).value)} />
              </label>
            {/if}
            <button class="btn small danger" type="button" onclick={() => form.placement.splice(i, 1)}>Retirer</button>
          </div>
        {/each}
        <button class="btn small" type="button" onclick={() => form.placement.push({ accountId: '', kind: form.placement.some((x) => x.kind === 'variable') ? 'fixed' : 'variable', value: '' })}>
          Ajouter un compte
        </button>
      </div>
      <div class="f solde-initial" style="grid-column:1/-1">
        <span class="sub">Déjà de côté — le solde initial de la tirelire, compte par compte, là où l'argent est.</span>
        {#each form.openingBalance as l, i (i)}
          <div class="grid" style="align-items:end">
            <label class="f">Compte
              <select value={l.accountId} onchange={(ev) => (form.openingBalance[i]!.accountId = (ev.currentTarget as HTMLSelectElement).value)}>
                <option value="">—</option>
                {#each comptesSolde as a}<option value={a.id}>{a.name}</option>{/each}
              </select>
            </label>
            <label class="f">Montant
              <input value={l.value} inputmode="decimal" oninput={(ev) => (form.openingBalance[i]!.value = (ev.currentTarget as HTMLInputElement).value)} />
            </label>
            <button class="btn small danger" type="button" onclick={() => form.openingBalance.splice(i, 1)}>Retirer</button>
          </div>
        {/each}
        <button class="btn small" type="button" onclick={() => form.openingBalance.push({ accountId: '', value: '' })}>Ajouter un compte au solde initial</button>
      </div>
      <label class="f">Date du solde initial <input type="date" bind:value={form.openingDate} /></label>
      <label class="f">Report : ce qui n’a pas été dépensé en fin de période
        <select bind:value={form.rollover}>
          {#each Object.entries(ROLLOVER_LABELS) as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
      </label>
      {#if form.rollover === 'capped'}
        <label class="f">Plafond (périodes de mise de côté) <input type="number" min="1" bind:value={form.rolloverMonths} /></label>
      {/if}
      {#if editing && rolloversOf(editing).length > 1}
        <!-- Plusieurs reports : chacun depuis sa date (#680, point 9) ; le menu porte le dernier. -->
        <div class="f" style="grid-column:1/-1">
          <span class="sub">Ce qui n’a pas été dépensé, selon la date</span>
          <ul class="small">
            {#each rolloversOf(editing) as r (r.from ?? '')}<li>{r.from ? `À partir du ${longDate(r.from)}` : 'Depuis l’ouverture'} : {rolloverText(r)}</li>{/each}
          </ul>
        </div>
      {/if}
    </div>
    {#if error}<div class="err">{error}</div>{/if}
    {#if reportQuestion}<QuestionPasse texte={tirelireQuestionText(reportQuestion)} reponses={reponsesDeReport(reportQuestion, (r) => save(undefined, r))} annuler={() => (reportQuestion = undefined)} />{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (editing = undefined)}>Annuler</button>
    </div>
  </form>
{/snippet}

{#snippet caseUnique()}
  <label class="f check"><input type="checkbox" checked={needForm.once} onchange={(e) => onceChange(e.currentTarget.checked)} /> Une seule fois</label>
{/snippet}

{#snippet editeurBesoin()}
  <form class="edit attached" data-panneau-besoin={editingNeed?.need.id} use:revealed onsubmit={saveNeed} oninput={() => (needQuestion = undefined)} onchange={() => (needQuestion = undefined)}>
    <p class="titre-panneau">{needTitre}</p>
    <div class="grid">
      <label class="f">Type
        <select bind:value={needForm.kind} onchange={onNeedKindChange}>
          {#each Object.entries(NEED_KINDS) as [k, label]}<option value={k}>{label}</option>{/each}
        </select>
      </label>
      <label class="f">Nom (facultatif) <input bind:value={needForm.name} placeholder={aidesBesoin.name} /></label>
      {#if unique}
        {#if editingNeed?.isNew}{@render caseUnique()}{:else if editingNeed}<p class="muted small" style="grid-column:1/-1;margin:0">Cette dépense arrive {onceLabel(editingNeed.need.activeTo ?? needForm.anchorDate)}. Changer son montant ou sa date refait sa répartition depuis le début ; pour qu'elle se répète, retirez-la et déclarez-la à nouveau.</p>{/if}
        <label class="f">Montant de la dépense <input bind:value={needForm.amount} inputmode="decimal" placeholder={aidesBesoin.amount} /></label>
        <label class="f">Date de la dépense <input type="date" bind:value={needForm.anchorDate} /></label>
        {#if lectureUnique}<PrecisionUnique lecture={lectureUnique} />{/if}
      {:else if needForm.kind === 'dueDate'}
        {#if editingNeed?.isNew}{@render caseUnique()}{/if}
        <label class="f">Ce que vous connaissez
          <select bind:value={needForm.amountBy}>
            <option value="bill">Le montant de la facture</option>
            <option value="year">Le total de l'année (factures variables)</option>
          </select>
        </label>
        {#if needForm.amountBy === 'year'}
          <label class="f">Total de l'année <input bind:value={needForm.annualTotal} inputmode="decimal" /></label>
        {:else}
          <label class="f">Montant de l'échéance <input bind:value={needForm.amount} inputmode="decimal" placeholder={aidesBesoin.amount} /></label>
        {/if}
        <label class="f">Tous les (mois) <input type="number" min="1" bind:value={needForm.interval} /></label>
        <label class="f">Première échéance <input type="date" bind:value={needForm.anchorDate} /></label>
        {#if lectureAn}<PrecisionTotalAnnee lecture={lectureAn} saisi={inputToCents(needForm.annualTotal)} />{/if}
      {:else if needForm.kind === 'recurring'}
        <label class="f">Montant <input bind:value={needForm.amount} inputmode="decimal" placeholder={aidesBesoin.amount} /></label>
        <label class="f">Par période de (mois) <input type="number" min="1" bind:value={needForm.interval} /></label>
        <label class="f">Depuis le <input type="date" bind:value={needForm.anchorDate} /></label>
      {:else if needForm.kind === 'payout'}
        <p class="muted small" style="grid-column:1/-1;margin:0">
          Une réserve qui alimente le budget au lieu de le consommer : les revenus d'une saison,
          encaissés en quelques mois, reversés régulièrement le reste de l'année.
        </p>
        <label class="f">Montant à reverser <input bind:value={needForm.amount} inputmode="decimal" placeholder={aidesBesoin.amount} /></label>
        <label class="f">Réparti sur (mois) <input type="number" min="1" bind:value={needForm.interval} /></label>
        <label class="f">Depuis le <input type="date" bind:value={needForm.anchorDate} /></label>
      {:else if needForm.kind === 'buffer'}
        <p class="muted small" style="grid-column:1/-1;margin:0">{MATELAS}</p>
        <label class="f">Montant pour l'année <input bind:value={needForm.amount} inputmode="decimal" placeholder={aidesBesoin.amount} />
          {#if montantMatelas !== undefined && montantMatelas > 0 && !partArretee}<span class="muted small">soit {money(bufferPart(montantMatelas))} à mettre de côté par période</span>{/if}
        </label>
        <label class="f">Depuis le <input type="date" bind:value={needForm.anchorDate} /></label>
        {#if !editingNeed?.isNew}<label class="f check"><input type="checkbox" checked={partArretee} onchange={(e) => (needForm.monthlyAmount = e.currentTarget.checked ? centsToInput(0) : '')} /> Arrêter sa part : garder ce qu'il retient, sans plus rien y mettre</label>{/if}
      {:else}
        <label class="f">Montant par période <input bind:value={needForm.monthlyAmount} inputmode="decimal" placeholder={aidesBesoin.monthlyAmount} /></label>
        <label class="f">Cible (facultatif) <input bind:value={needForm.amount} inputmode="decimal" placeholder={aidesBesoin.amount} /></label>
      {/if}
      <label class="f">Priorité (petit = servi d'abord) <input type="number" min="0" bind:value={needForm.priority} /></label>
      {#if !unique}
      <p class="muted small" style="grid-column:1/-1;margin:0">
        Quand cet objectif compte déjà dans des périodes passées, « Enregistrer » demande depuis quand
        le changement vaut : à partir de la période suivante, le passé restant tel qu'il était, ou
        aussi pour le passé, pour corriger une erreur. « Réviser » ouvre directement la suite.
      </p>
      <label class="f">En vigueur à partir du <input type="date" bind:value={needForm.activeFrom} />
        {#if ajoutDansLePasse}<span class="muted small" role="status">{ADDED_NEED_PAST_NOTICE}</span>{/if}
      </label>
      <label class="f">En vigueur jusqu'au <input type="date" bind:value={needForm.activeTo} /></label>
      {/if}
    </div>
    {#if needError}<div class="err">{needError}</div>{/if}
    {#if needQuestion}<QuestionPasse texte={needQuestionText(needQuestion)} reponses={reponsesDeCorrection(needQuestion, (r) => saveNeed(undefined, r))} annuler={() => (needQuestion = undefined)} />{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (editingNeed = undefined)}>Annuler</button>
    </div>
  </form>
{/snippet}


{#snippet carte(e: Tirelire, alerte: boolean)}
  <CarteTirelire
    s={section}
    t={e}
    besoins={besoinsVisibles(e)}
    reliquat
    ajoutBesoin
    entetes
    confirmer
    alerte={alerte}
    editing={editing?.id === e.id}
    sansBesoin={sansBesoin(e)}
  >
    {#snippet enTete(e)}
      {#if alerte}
        <div class="sub">son placement vise un compte qui n'existe plus : modifiez-le pour dire où cet argent doit dormir</div>
      {:else}
        {@const bal = tirelireBalance(e, idx, app.asOf)}
        {@const pos = positionOf(e)}
        <div class="row">
          <div class="label">
            <span class="sub">
              voulu : {placementText(e)}
              <br />réel : {pos.length ? pos.map((c) => `${money(c.amount)} sur ${accountName(c.accountId)}`).join(', ') : 'rien'}
            </span>
          </div>
          <div class="num {bal < 0 ? 'neg' : ''}" style="font-size:18px">{money(bal)}</div>
        </div>
      {/if}
    {/snippet}
    {#snippet parBesoin(n)}
      {@const paidBy = paidByText(n)}
      <span class="pill">{NEED_KINDS_SHORT[n.kind]}</span>
      <span class="sub">priorité {n.priority}{#if paidBy} · {paidBy}{/if}</span>
      <span class="actions" style="margin:0">
        {#if revisable(n, app.asOf, app.ledger)}
          <button class="btn small" onclick={() => reviseNeed(n)} title="Clore ce budget à la fin de la période et en ouvrir un nouveau">Réviser</button>
        {/if}
        <button class="btn small" onclick={() => startEditNeed(n)}>Modifier</button>
      </span>
    {/snippet}
    {#snippet apresBesoin(n)}
      {#if editingNeed && !editingNeed.isNew && editingNeed.need.id === n.id}
        {@render editeurBesoin()}
      {/if}
    {/snippet}
    {#snippet pied(e)}
      <div class="actions" style="margin:6px 0 0">
        <button class="btn small" onclick={() => startNewNeed(e)}>Ajouter un objectif d'un autre type</button>
        <button class="btn small" onclick={() => startEdit(e)}>Modifier</button>
      </div>
      {#if editingNeed?.isNew && editingNeed.need.tirelireId === e.id}
        {@render editeurBesoin()}
      {/if}
      {#if annonceManque && annonceManque.tirelireId === e.id}
        <div class="card warn" style="margin:8px 0 0" role="status">
          <Manque manque={annonceManque} />
          <div class="actions" style="margin:0"><button class="btn small" onclick={() => (section.derniereEcheance = undefined)}>Fermer</button></div>
        </div>
      {/if}
    {/snippet}
  </CarteTirelire>
  {#if editing?.id === e.id}
    {@render editeurTirelire()}
  {/if}
{/snippet}

{#each byPlacement as g (g.account.id)}
  <h2>{g.account.name}</h2>
  {#each g.tirelires as e (e.id)}
    {@render carte(e, false)}
  {/each}
{/each}
{#if orphans.length}
  <h2>Sans compte de placement</h2>
  {#each orphans as e (e.id)}
    {@render carte(e, true)}
  {/each}
{/if}
{#if tirelires.length === 0}
  <div class="empty">Aucune tirelire pour l'instant : les raccourcis ci-dessus, ou « Ajouter une tirelire », en créent une.</div>
{:else if masquées === tirelires.length}
  <div class="empty">Tout est masqué par le filtre : {masquées} tirelire(s) rangée(s).</div>
{/if}
