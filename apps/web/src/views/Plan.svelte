<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { ACCOUNT_KINDS, money, moneyClass, shortDate, STATUS_LABELS, NEED_KINDS_SHORT } from '../lib/format';
  import { onMount, untrack } from 'svelte';
  import { montrerLaCible } from '../lib/actions';
  import { centsToInput, inputToCents } from '../lib/format';
  import Aide from '../lib/Aide.svelte';
  import DivisionOrdres from '../lib/DivisionOrdres.svelte';
  import VentilationOrdre from '../lib/VentilationOrdre.svelte';
  import PanneauVentilation from '../lib/PanneauVentilation.svelte';
  import ExplicationVentilation from '../lib/ExplicationVentilation.svelte';
  import ConsigneOrdre from '../lib/ConsigneOrdre.svelte';
  import LibelleACopier from '../lib/LibelleACopier.svelte';
  import MotifReconnu from '../lib/MotifReconnu.svelte';
  import ExplicationSuite from '../lib/ExplicationSuite.svelte';
  import AnneeDesMatelas from '../lib/AnneeDesMatelas.svelte';
  import BudgetParPeriode from '../lib/BudgetParPeriode.svelte';
  import BarrePartagee from '../lib/graphiques/BarrePartagee.svelte';
  import AvertissementsDuBudget from '../lib/AvertissementsDuBudget.svelte';
  import { gesteDuPlan } from '../lib/avertissements';
  import { etatEnMots } from '../lib/etatOrdre';
  import PhraseDesOrdres from '../lib/PhraseDesOrdres.svelte';
  import { chiffreEnMots, nombre, poignee } from '../lib/rapport/chiffre';
  import { alive, budgetPeriodContaining, computePlan, longDate, periodsAround, periodReadingDate, proposedOrderAllocation, readAlerts, readPlanScreenWarnings, unknownBalanceProposals, hasUserData, readBilanOpening, isPlainLabel, soleOrder, recordedOrders, signaledPartRequests, hasOrderInstruction, bankOrderStatus, orderCards, proposedCharges, planCardGestures, proposedOrder, proposalShown, recordProposedOrder, orderPanelStart, orderAllocation, recordOrderPanel, orderPostponement, keepOrder, resumeOrder, transfersToOrderByAccount, divisionOffered, planScreenFigures, listFigure, type ListFigure, type Period, type OrderReading, type PlanTransfer, type PlanWarningAlert, type AllocationLine } from '@tirelire/core';

  const accountsById = $derived(new Map(app.ledger.accounts.map((a) => [a.id, a])));
  const periods = $derived(periodsAround(app.ledger, app.asOf, 2, 3));
  /** La base porte-t-elle quelque chose de l'utilisateur ? Au cœur (`hasUserData`, #545). */
  const hasData = $derived(hasUserData(app.ledger));
  /** Ni tirelire, ni besoin, ni flux prévu, ni lissage décidé (#39) : lu au cœur, à chaque changement des données. */
  const sansBudget = $derived(readBilanOpening(app.ledger, app.asOf).withoutBudget);
  const avecOperations = $derived(alive(app.ledger.operations).length > 0);
  /** Le Bilan, ouvert sur « Ce qui a été dépensé » (#39, point 2). */
  function voirLesDepenses() {
    app.groupeDuBilan = { groupe: 'depense' };
    app.go('review');
    window.scrollTo(0, 0);
  }

  /*
   * Deux dates, à ne pas confondre (D52). La **date de lecture** (`app.asOf`) dit jusqu'où les
   * soldes sont connus ; elle appartient à toute l'application et l'en-tête la montre. La
   * **période regardée** n'est qu'un curseur de cet écran : la parcourir ne doit pas faire croire
   * aux autres écrans qu'on lit à une autre date. Le curseur se remet en place tout seul quand la
   * date de lecture le fait sortir de la fenêtre affichée.
   */
  // Au retour d'un écran qu'un avertissement a ouvert, la période qui était regardée (#548, point 4).
  let choisie = $state<Period | undefined>(app.periodeAuPlan);
  app.periodeAuPlan = undefined;

  /** La carte du compte qu'un geste du rapport a nommé, dans la période en cours (#629, point 7). */
  const compteDemande = app.compteAuPlan;
  app.compteAuPlan = undefined;
  onMount(() => montrerLaCible('data-compte-plan', compteDemande));
  const periode = $derived(
    (choisie && periods.find((p) => p.key === choisie!.key)) ?? budgetPeriodContaining(app.asOf, app.ledger.settings.periodStartDay),
  );
  // Dans la période où l'on lit, on lit à la date de lecture ; ailleurs, au premier jour (D52).
  const periodeAsOf = $derived(periodReadingDate(periode, app.asOf));
  const plan = $derived(computePlan(app.ledger, periodeAsOf, app.asOf));

  function goTo(p: Period) {
    choisie = p;
  }

  /*
   * À faire d'abord, ce qui est en place replié (#1029, D110). Le cœur dit chaque carte et compte ; l'écran
   * ne garde que ce qui est ouvert. `figees` : le côté d'une carte sur laquelle un geste a porté, tant que
   * l'écran reste sur la même période, pour qu'un geste ne la replie ni ne la déplace.
   */
  const chiffres = $derived(planScreenFigures(app.ledger, plan));
  const aFaireAuCoeur = $derived(new Map(chiffres.cards.map((c) => [c.accountId, c])));
  const estAFaire = (id: string) => !!aFaireAuCoeur.get(id)?.toDo;
  let figees = $state<Record<string, boolean>>({});
  const coteAFaire = (id: string) => figees[id] ?? estAFaire(id);
  function figer(id: string) {
    if (!(id in figees)) figees[id] = estAFaire(id);
  }
  // La carte nommée par « Voir au Plan » arrive dépliée, et sa liste aussi (point 7).
  let ouvertes = $state<string[]>(compteDemande ? [compteDemande] : []);
  let listeOuverte = $state(untrack(() => !!compteDemande && !estAFaire(compteDemande)));
  let periodeLue: string | undefined;
  $effect.pre(() => {
    const cle = periode.key;
    untrack(() => {
      if (periodeLue !== undefined && periodeLue !== cle) {
        figees = {};
        ouvertes = [];
        listeOuverte = false;
        detaille = [];
        divise = undefined;
        ordreEdite = undefined;
      }
      periodeLue = cle;
    });
  });
  function basculerCarte(id: string) {
    ouvertes = ouvertes.includes(id) ? ouvertes.filter((x) => x !== id) : [...ouvertes, id];
  }
  /** Les ordres d'un compte lus un par un, comme sa ligne les dit (point 4). */
  function ordresEnPlace(id: string): string {
    const etats = aFaireAuCoeur.get(id)?.states ?? [];
    const enPlace = etats.filter((x) => x === 'inPlace').length;
    const gardes = etats.filter((x) => x === 'kept').length;
    return [enPlace ? nombre(enPlace, ['ordre en place', 'ordres en place']) : '', gardes ? nombre(gardes, ['ordre gardé tel quel', 'ordres gardés tels quels']) : ''].filter(Boolean).join(', ');
  }
  /** Les besoins et les lignes propres à un lissage décidé, comme le « Détail » d'une période les compte (#666). */
  const lignesTirelires = $derived(
    [chiffres.tirelires.count ? nombre(chiffres.tirelires.count, ['objectif', 'objectifs']) : '', chiffres.tirelires.smoothings ? nombre(chiffres.tirelires.smoothings, ['lissage décidé', 'lissages décidés']) : ''].filter(Boolean).join(' et '),
  );

  /*
   * Les alertes de la période regardée, lues au cœur (#463) : la date de lecture, et la période
   * regardée pour seule période lue. Ses avertissements, sauf les trois qui se lisent sur un solde et
   * que le Bilan montre (#473, point 6), chacun avec le geste qui mène à ce qui le corrige (#548) ; les
   * virements qui peuvent devenir un ordre. Les échéances en manque, les soldes prévus et les attendus
   * non reçus sont au Bilan (#473).
   */
  const alertes = $derived(readAlerts(app.ledger, { today: app.asOf, from: periode.start }, ['transferToOrder']));
  const avertissements = $derived(readPlanScreenWarnings(app.ledger, app.asOf, periode.start));
  const geste = (a: PlanWarningAlert) => gesteDuPlan(a, plan, periode);

  const virtualLines = $derived(plan.lines.filter((l) => l.virtual));
  const transferLines = $derived(plan.lines.filter((l) => !l.virtual));
  /*
   * Une carte de compte qui ne porterait plus que ce qui part au Bilan — ce qu'il reste à virer, le
   * complément, le règlement, le non affecté à rapatrier — ne se montre pas (#473, point 6).
   */
  const cartes = $derived(plan.transfers.filter((t) => t.permanent > 0 || t.bankOrder || t.proposal));
  const cartesAFaire = $derived(cartes.filter((t) => coteAFaire(t.accountId)));
  const cartesEnPlace = $derived(cartes.filter((t) => !coteAFaire(t.accountId)));
  const nomDuCompte = (id: string) => app.ledger.accounts.find((a) => a.id === id)?.name ?? id;
  const soldeInconnu = (id: string) => (plan.unknownBalances ?? []).includes(id);
  /** Une proposition par compte au solde inconnu qui héberge une tirelire ou reçoit un virement du plan (#535, point 3). */
  const aSaisir = $derived(unknownBalanceProposals(app.ledger, plan));
  /*
   * Enregistrer un ordre permanent, c'est écrire un **fait** (D57, D60) : le montant que la banque
   * exécute vraiment. L'application ne peut ni le connaître ni le changer là-bas, d'où la saisie —
   * proposée à la dizaine au-dessus de ce que le budget demande, parce qu'un ordre se pose rond,
   * puis corrigeable pour coller à ce qui a réellement été posé. Ce que le budget demande, lui, se
   * recalcule seul. L'ordre s'enregistre avec la ventilation que le plan propose pour le montant
   * validé (D21, D60, #393) ; un compte qui a plusieurs ordres ne se voit proposer aucun
   * enregistrement (#393, point 10), sauf quand chacun se lit pour lui-même : ses gestes sont alors les
   * siens (`orderCards`, #844). `ordreEdite` : le compte, ou cet ordre.
   */
  let ordreEdite = $state<string | undefined>(undefined);
  /** Ce qu'annonce le panneau (D59) : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titreOrdre = $state('');

  const pasArrondi = $derived(app.ledger.settings.orderRounding);

  /*
   * La carte montre une somme, pas la liste des tirelires : quatre lignes de plus sur un téléphone
   * noient le seul chiffre qu'on vient chercher. « Détail » les rend à qui les demande, et offre de
   * diviser le virement en plusieurs ordres (#25).
   */
  let detaille = $state<string[]>([]);
  /** Le compte dont le panneau de division est ouvert (#25). */
  let divise = $state<string | undefined>(undefined);

  function basculerDetail(t: PlanTransfer) {
    detaille = detaille.includes(t.accountId) ? detaille.filter((x) => x !== t.accountId) : [...detaille, t.accountId];
  }

  /** L'ordre ouvert dans le panneau de correction : sur la proposition, ou l'ordre enregistré du compte. */
  let surProposition = $state(false);
  /** Les noms des parts : les tirelires vivantes, et les retirées qu'un ordre enregistré nomme encore (#407, point 5). */
  const noms = $derived({ tirelires: alive(app.ledger.tirelires), categories: alive(app.ledger.categories), retirees: app.ledger.tirelires.filter((t) => t.deletedAt) });

  function ouvrirOrdre(t: PlanTransfer, proposition: boolean, cle: string) {
    ordreEdite = cle;
    surProposition = proposition;
    const existant = soleOrder(app.ledger, t);
    titreOrdre = proposition ? `Enregistrer mon ordre permanent — ${t.accountName}` : `Corriger mon ordre — ${existant?.name ?? t.accountName}`;
  }

  /*
   * Ce que la carte d'un compte montre et offre vient du cœur (#545) : ses ordres enregistrés, les
   * parts dont l'écart se signale, l'état de l'ordre chez la banque, l'ordre proposé et sa consigne,
   * et les gestes qu'elle offre (#545).
   */
  const gestes = (t: PlanTransfer) => planCardGestures(app.ledger, t);

  /** Ce qu'une carte dit à côté du nom de son compte : son genre, clos, retiré, solde inconnu. */
  const genreDeCarte = (t: PlanTransfer) =>
    `${ACCOUNT_KINDS[t.accountKind]}${t.accountRetired ? ' · compte retiré : le budget n’y demande rien' : t.accountClosedOn ? ` · compte clos le ${longDate(t.accountClosedOn)} : le budget n’y demande rien` : ''}${!plan.simulated && soldeInconnu(t.accountId) ? ' · Solde inconnu' : ''}`;

  /** Le nom d'un geste pour un lecteur d'écran : il nomme l'ordre, quand la carte en a plusieurs (#844). */
  const nomDuGeste = (texte: string, ordre?: OrderReading) => (ordre ? `${texte} : « ${ordre.flowName} »` : undefined);

  /** Garde l'ordre tel quel, en un geste : rien de son montant ni de sa ventilation ne change (#205, points 1 et 2, I10). */
  function garderOrdre(t: PlanTransfer) {
    const garde = keepOrder(app.ledger, t);
    if (garde) app.upsert('plannedFlows', garde);
  }
  /** Rend l'écart à faire, avec sa proposition (#205, point 5). */
  function reprendreProposition(t: PlanTransfer) {
    const repris = resumeOrder(app.ledger, t);
    if (repris) app.upsert('plannedFlows', repris);
  }

  /** Enregistre l'ordre proposé tel qu'il est montré, en un geste (points 2 et 5) ; rien ne s'écrit avant (I10). */
  function validerProposition(t: PlanTransfer) {
    const flow = recordProposedOrder(app.ledger, plan, t, app.newId());
    if (flow) app.upsert('plannedFlows', flow);
  }

  /*
   * Les virements importés qui peuvent devenir l'ordre d'un compte, le plan lu à la date de lecture
   * comme l'écran Opérations les propose (#435, points 1 et 9 ; #463, point 9) : par compte
   * d'accueil, du plus ancien au plus récent, comme le cœur les rend. Rien ne s'écrit (I10).
   */
  const virementsQuiSeProposent = $derived(transfersToOrderByAccount(alertes));

  /** Le premier virement d'un ordre nouveau reporté à la période suivante, et pourquoi (#28, point 6). */
  const premierVirement = (r: { start: string; missed: string }) => `Premier virement attendu le ${shortDate(r.start)} : le relevé ne montre pas celui du ${shortDate(r.missed)}.`;

  /** Ce que le panneau dit du premier virement quand il diffère de ce que dit la carte, au montant saisi (#28, point 6). */
  function avisDuPanneau(t: PlanTransfer, montant: number): string | undefined {
    const carte = proposedOrder(app.ledger, plan, t)?.postponed;
    const saisi = orderPostponement(app.ledger, plan, t, montant);
    if (saisi?.start === carte?.start) return undefined;
    if (saisi) return premierVirement(saisi);
    return `Premier virement attendu le ${shortDate(carte!.missed)} : à ce montant, un débit du relevé peut être ce virement.`;
  }

  /** Ce que montre le panneau, exactement (point 4). */
  function enregistrerPanneau(t: PlanTransfer, montant: number, allocation: AllocationLine[]) {
    const flow = recordOrderPanel(app.ledger, plan, t, app.newId(), montant, allocation);
    if (!flow) return;
    app.upsert('plannedFlows', flow);
    ordreEdite = undefined;
  }

  function supprimerOrdre(t: PlanTransfer, nom?: string) {
    const id = t.bankOrder?.flowId;
    if (!id) return;
    if (!confirm(`Supprimer l'ordre permanent ${nom ? `« ${nom} » ` : ''}vers « ${t.accountName} » ?\n\nÀ faire une fois qu'il est supprimé chez votre banque — sinon le virement continuera d'arriver sans être reconnu.`)) return;
    app.remove('plannedFlows', id);
  }

</script>

{#snippet soldesASaisir()}
  {#if aSaisir.length}
    <!-- Les comptes au solde inconnu (#535, point 3) : une proposition par compte, qui ne bloque rien. -->
    <div class="card solde-inconnu">
      {#if aSaisir.length > 1}
        <!-- À partir de deux, une seule ligne, la liste d'un geste et l'explication une fois (#838, point 6). -->
        <details>
          <summary>{aSaisir.length} comptes au solde inconnu</summary>
          <p class="muted small">Saisissez le solde de chaque compte à une date, ou importez ses opérations : sans lui, rien ne se calcule sur son solde.</p>
          {#each aSaisir as id (id)}
            <div class="row">
              <div class="label">{nomDuCompte(id)}</div>
              <div class="actions" style="margin:0"><button class="btn small" onclick={() => app.saisirSoldeDuCompte(id)}>Saisir le solde</button></div>
            </div>
          {/each}
        </details>
      {:else}
        {#each aSaisir as id (id)}
          <div class="row">
            <div class="label">{nomDuCompte(id)} · Solde inconnu<span class="sub">Saisissez le solde de ce compte à une date, ou importez ses opérations : sans lui, rien ne se calcule sur son solde.</span></div>
            <div class="actions" style="margin:0"><button class="btn small" onclick={() => app.saisirSoldeDuCompte(id)}>Saisir le solde</button></div>
          </div>
        {/each}
      {/if}
    </div>
  {/if}
{/snippet}

{#snippet boutonDetail(t: PlanTransfer)}
  <button class="btn small" onclick={() => basculerDetail(t)}>{detaille.includes(t.accountId) ? 'Masquer le détail' : 'Détail'}</button>
{/snippet}

<!-- L'ordre d'un compte, ou la somme des siens ; avec `ordre`, un de ses ordres lu pour lui-même (`orderCards`, #844). -->
{#snippet ordrePermanent(t: PlanTransfer, ordre?: OrderReading)}
  {@const offerts = gestes(t)}
  {@const cle = ordre?.flowId ?? t.accountId}
  {#if t.bankOrder}
    {@const etat = bankOrderStatus(t, pasArrondi)}
    {@const occurrence = t.bankOrder.occurrence}
    <div class="row">
      <div class="label">{#if ordre}<strong>{ordre.flowName}</strong>{:else}Ordre permanent chez la banque{/if}
        {#if ordre && t.permanent > 0}<span class="sub">le budget lui demande {money(t.permanent)} par période</span>{/if}
        <span class="sub">
          {etatEnMots(etat, t.permanent, occurrence)}
        </span>
        {#if occurrence}<span class="sub">montant d’un virement, soit {money(t.bankOrder.amount)} par période</span>{/if}
      </div>
      <div class="num {t.bankOrder.drift === 0 || t.bankOrder.kept ? '' : 'neg'}">{money(occurrence?.amount ?? t.bankOrder.amount)}</div>
    </div>
    <!-- Chaque ordre enregistré, son nom, son montant et sa ventilation telle qu'elle est enregistrée (#394, point 3). -->
    {#each recordedOrders(app.ledger, t) as f (f.id)}
      <div class="ordre-enregistre">
        {#if !ordre}<div class="row"><div class="label">{f.name}<span class="sub">enregistré</span></div><div class="num">{money(Math.abs(f.amount))}</div></div>{/if}
        <VentilationOrdre montant={Math.abs(f.amount)} allocation={orderAllocation(f, app.ledger.categories)} compte={t.accountName} {noms} ecarts={signaledPartRequests(t)} parVirement={!!occurrence} />
        <ConsigneOrdre ordre={f} />
      </div>
    {/each}
  {/if}
  {#if t.proposal && proposalShown(t)}
    <!-- L'ordre que le plan propose (#394, points 2 et 5) : rien ne s'écrit avant le geste (I10). -->
    <div class="proposition">
      <div class="row"><div class="label">{t.bankOrder ? 'Ordre que le plan propose' : 'Ordre permanent proposé'}<span class="sub">arrondi au pas au-dessus de {money(t.bankOrder?.occurrence?.requested ?? t.permanent)}{#if t.bankOrder?.occurrence} par virement, soit {money(t.permanent)} par période{/if}</span></div><div class="num">{money(t.proposal.amount)}</div></div>
      <VentilationOrdre montant={t.proposal.amount} allocation={t.proposal.allocation} compte={t.accountName} {noms} charges={proposedCharges(app.ledger, t)} />
      {#each [proposedOrder(app.ledger, plan, t)].filter((x) => !!x) as aPoser (aPoser.flow.id)}<ConsigneOrdre ordre={aPoser.flow} libelleDejaDit={aPoser.labelAlreadyShown} />
        {#if aPoser.postponed}<p class="small premier-virement" style="margin:0">{premierVirement(aPoser.postponed)}</p>{/if}
      {/each}
      {#if !t.bankOrder && virementsQuiSeProposent.get(t.accountId)?.length}
        {@const virements = virementsQuiSeProposent.get(t.accountId)!}
        <!-- Un virement importé vers ce compte peut devenir l'ordre (#435, point 9) : il se lit, avec sa proposition, sur l'écran Opérations. -->
        <div class="virements-ordre">
          <p class="small" style="margin:6px 0 2px">
            {virements.length > 1 ? 'Ces virements importés vers' : 'Ce virement importé vers'} « {t.accountName} » {virements.length > 1 ? 'peuvent' : 'peut'} devenir votre ordre permanent :
          </p>
          {#each virements as v (v.operationId)}
            <div class="row"><div class="label">{v.operationLabel}<span class="sub">du {shortDate(v.date)}</span></div><div class="num">{money(-v.amount)}</div></div>
          {/each}
          <div class="actions" style="margin:4px 0 0">
            <button class="btn small" onclick={() => app.switchTab('operations')}>{virements.length > 1 ? 'Voir ces virements dans les opérations' : 'Voir ce virement dans les opérations'}</button>
          </div>
        </div>
      {/if}
    </div>
  {/if}
  <div class="actions" style="margin:6px 0 0">
    {#if ordreEdite !== cle}
      {#if offerts.includes('record')}
        <button class="btn primary" onclick={() => validerProposition(t)}>Enregistrer mon ordre permanent</button>
      {/if}
      {#if offerts.includes('modifyBeforeRecord')}
        <button class="btn small" onclick={() => ouvrirOrdre(t, true, cle)}>Modifier avant d’enregistrer</button>
      {/if}
      {#if offerts.includes('confirm')}
        <button class="btn primary" aria-label={nomDuGeste('Confirmer mon nouvel ordre', ordre)} onclick={() => validerProposition(t)}>Confirmer mon nouvel ordre</button>
      {/if}
    {/if}
    {#if offerts.includes('keep') && ordreEdite !== cle}
      <button class="btn small" aria-label={nomDuGeste('Garder mon ordre tel quel', ordre)} onclick={() => garderOrdre(t)}>Garder mon ordre tel quel</button>
    {:else if offerts.includes('resume')}
      <button class="btn small" aria-label={nomDuGeste('Revenir à la proposition', ordre)} onclick={() => reprendreProposition(t)}>Revenir à la proposition</button>
    {/if}
    {#if !ordre && (t.breakdown.length || t.charges)}{@render boutonDetail(t)}{/if}
    {#if offerts.includes('correct') && ordreEdite !== cle}
      <button class="btn small" aria-label={nomDuGeste('Corriger mon ordre', ordre)} onclick={() => ouvrirOrdre(t, false, cle)}>Corriger mon ordre</button>
    {:else if offerts.includes('remove')}
      <button class="btn small danger" aria-label={nomDuGeste('Supprimer l’ordre enregistré', ordre)} onclick={() => supprimerOrdre(t, ordre?.flowName)}>Supprimer l’ordre enregistré</button>
    {/if}
  </div>
  {#if !ordre && (t.bankOrder || t.proposal)}<ExplicationVentilation repliee />{/if}
  {#if !ordre && hasOrderInstruction(app.ledger, t)}<ExplicationSuite repliee />{/if}
  {#if ordreEdite === cle}
    {@const depart = orderPanelStart(app.ledger, t, surProposition)}
    <PanneauVentilation
      titre={titreOrdre}
      montant={depart.amount}
      allocation={depart.allocation}
      compte={t.accountName}
      {noms}
      charges={surProposition ? t.charges : undefined}
      suivre={surProposition ? (m) => proposedOrderAllocation(plan, t, m) : undefined}
      avis={surProposition ? (m) => avisDuPanneau(t, m) : undefined}
      onenregistrer={(m, al) => enregistrerPanneau(t, m, al)}
      onannuler={() => (ordreEdite = undefined)}
    >
      {#snippet aide()}
        <p class="muted small" style="margin:0">
          Le montant que <strong>votre ordre exécute chez votre banque</strong> — pas ce que le budget demande, qui se recalcule tout seul.
          Proposé arrondi au-dessus de {money(t.bankOrder?.occurrence?.requested ?? t.permanent)} ; corrigez-le pour coller à ce que vous avez réellement posé.
        </p>
      {/snippet}
    </PanneauVentilation>
  {/if}
{/snippet}

{#snippet enTeteDeCarte(t: PlanTransfer)}
    <span class="label">
      <strong>{t.accountName}</strong>
      <span class="sub">{genreDeCarte(t)}</span>
    </span>
    <span class="{moneyClass(-t.permanent)}" style="font-size:18px">{money(t.permanent)}</span>
{/snippet}

<!-- La ligne d'une carte en place (point 4) : le compte, ce que le budget y demande, l'état de son ordre et son montant. -->
{#snippet ligneDeCarte(t: PlanTransfer)}
    <span class="label">
      <strong>{t.accountName}</strong>
      <span class="sub">{genreDeCarte(t)}</span>
      <span class="sub">le budget demande {money(t.permanent)} par période</span>
      {#if t.perOrder}
        <span class="sub">{ordresEnPlace(t.accountId)}</span>
      {:else if t.bankOrder}
        <span class="sub">{etatEnMots(bankOrderStatus(t, pasArrondi), t.permanent, t.bankOrder.occurrence)}</span>
      {/if}
    </span>
    {#if !t.perOrder && t.bankOrder}<span class="num">{money(t.bankOrder.occurrence?.amount ?? t.bankOrder.amount)}</span>{/if}
{/snippet}

<!-- Une carte : entière, ou, en place et de ce côté, réduite à une ligne qui la rouvre (#1029). Une carte à faire ne se replie jamais. -->
{#snippet carte(t: PlanTransfer)}
  {@const pliable = !coteAFaire(t.accountId) && !estAFaire(t.accountId)}
  {@const ouverte = !pliable || ouvertes.includes(t.accountId)}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div class="card" data-compte-plan={t.accountId} tabindex="-1" onclickcapture={() => figer(t.accountId)}>
    {#if pliable}
      <button type="button" class="row ligne-compte" aria-expanded={ouverte} onclick={() => basculerCarte(t.accountId)}>
        {#if ouverte}{@render enTeteDeCarte(t)}{:else}{@render ligneDeCarte(t)}{/if}
      </button>
    {:else}
      <div class="row">{@render enTeteDeCarte(t)}</div>
    {/if}
    {#if ouverte}
      <!-- Le libellé se lit avec chaque ordre, sa copie et son jour (#13, points 5 et 6) ; une carte sans ordre ni proposition le dit ici. -->
      {#if !hasOrderInstruction(app.ledger, t)}
        {#each t.labels as l (l)}{#if isPlainLabel(l)}<LibelleACopier libelle={l} />{:else}<MotifReconnu motif={l} />{/if}{/each}
      {/if}
      {#if t.permanent > 0 || t.bankOrder}
        <div class="row">
          <div class="label">Virement permanent</div>
          <div class="num">{money(t.permanent)}</div>
        </div>
        <details class="explication" data-explication>
          <summary>Comment lire ce chiffre</summary>
          <p class="small">somme des montants par période des tirelires placées là et des charges fixes payées de ce compte, moins les revenus qui y arrivent, recalculée</p>
        </details>
        {#if detaille.includes(t.accountId)}
          <div class="orders">
            {#each t.charges?.lines ?? [] as c (c.flowId)}
              <div class="row" data-charge={c.flowId}>
                <div class="label">{c.name}<span class="sub">{c.amount < 0 ? 'revenu de ce compte' : 'charge fixe payée de ce compte'}</span></div>
                <div class="num">{money(c.amount)}</div>
              </div>
            {/each}
            {#each t.breakdown as b (b.tirelireId)}
              <div class="row">
                <div class="label">{b.tirelireName}</div>
                <div class="num">{money(b.cruise)}</div>
              </div>
            {/each}
            {#if divise !== t.accountId && divisionOffered(plan, t)}
              <div class="actions" style="margin:6px 0 0"><button class="btn small" onclick={() => (divise = t.accountId)}>Diviser en plusieurs ordres</button></div>
            {/if}
          </div>
        {/if}
        {#if divise === t.accountId}<DivisionOrdres {plan} {t} onfermer={() => (divise = undefined)} />{/if}
        {#if t.inSeveralOrders}
          <p class="small ordres-meme-tirelire">
            {t.inSeveralOrders.length > 1 ? 'Ces tirelires sont chacune dans plusieurs ordres' : 'Cette tirelire est dans plusieurs ordres'} vers ce compte : {t.inSeveralOrders.map((x) => `« ${x.tirelireName} »`).join(', ')}.
            {#if !t.perOrder}Ces ordres se lisent en somme : aucun ne se compare pour lui-même.{/if}
            Si le même ordre est enregistré deux fois, supprimez celui en trop{t.perOrder ? '' : ' à l’écran Flux prévus'}.
          </p>
        {/if}
        {#if t.perOrder}
          <!-- Chaque ordre du compte pour lui-même (#844) : sa demande, son état et ses gestes, dans son propre cadre. -->
          {#each orderCards(t) as o, i (t.perOrder[i]!.flowId)}
            <div class="ordre-du-compte" role="group" aria-label="Ordre « {t.perOrder[i]!.flowName} »" data-ordre-plan={t.perOrder[i]!.flowId}>
              {@render ordrePermanent(o, t.perOrder[i])}
            </div>
          {/each}
          {#each t.inNoOrder ?? [] as x (x.tirelireId)}
            <div class="small dans-aucun-ordre" class:neg={x.signaled} data-tirelire={x.tirelireId}>
              {x.tirelireName} : {money(x.amount)} par période, dans aucun ordre.
              {#if divise !== t.accountId && divisionOffered(plan, t)}<div class="actions" style="margin:4px 0 0"><button class="btn small" aria-label="Ranger « {x.tirelireName} »" onclick={() => (divise = t.accountId)}>Ranger</button></div>{/if}
            </div>
          {/each}
          {#if t.breakdown.length || t.charges}
            <div class="actions" style="margin:6px 0 0">{@render boutonDetail(t)}</div>
          {/if}
          <ExplicationVentilation repliee />
          <ExplicationSuite repliee />
        {:else}
          {@render ordrePermanent(t)}
        {/if}
      {/if}
    {/if}
  </div>
{/snippet}

<!--
  Une section (points 11 et 12) : son chiffre d'abord, avec le total qu'elle montrait en dernière ligne,
  puis ses lignes, repliées quand la liste est longue. Une seule ligne n'a pas de chiffre à part.
-->
{#snippet section(f: ListFigure, texte: string, noms: string, lignes: import('svelte').Snippet)}
  {#if f.lines > 1}<p class="chiffre" data-chiffre>{texte}</p>{/if}
  {#if f.long}
    <details class="explication" data-repli>
      <summary>Voir les {noms}</summary>
      <div class="card">{@render lignes()}</div>
    </details>
  {:else}
    <div class="card">{@render lignes()}</div>
  {/if}
{/snippet}

{#snippet lignesDesTirelires()}
    {#each [...transferLines, ...virtualLines] as l (l.needId ?? `lissage:${l.tirelireId}`)}
      <div class="row">
        <div class="label">
          <strong>{l.name}</strong>{#if l.name !== l.tirelireName}<span class="sub"> dans {l.tirelireName}</span>{/if} <span class="pill {l.status}">{STATUS_LABELS[l.status]}</span>
          <span class="sub">
            {l.kind ? NEED_KINDS_SHORT[l.kind] : 'lissage décidé'} · {accountsById.get(l.accountId)?.name ?? '?'}{l.virtual ? ' (sur le compte principal)' : ''}{l.dueDate ? ` · échéance ${shortDate(l.dueDate)}` : ''}{l.target !== undefined && l.kind !== 'recurring' ? ` · cible ${money(l.target)}` : ''}
          </span>
          <span class="sub num">
            {#if l.kind === 'payout'}verse au budget {money(-l.requested)}{:else if l.needId}{money(l.cruise)} par période{l.requested !== l.cruise ? ` · à mettre de côté ${money(l.requested)}` : ''}{l.smoothing ? ` · dont lissage décidé ${money(l.smoothing)}` : ''}{:else if l.smoothing < 0}rend au budget {money(-l.smoothing)}{:else}à mettre de côté {money(l.requested)}{/if}
          </span>
        </div>
        <div class="num" style="font-size:17px">{money(l.funded)}</div>
      </div>
    {/each}
{/snippet}

{#snippet lignesDesRevenus()}
    {#each plan.incomes as f (f.flowId)}
      <div class="row">
        <div class="label">{f.name}{f.variable ? ' (variable)' : ''}<span class="sub">{f.dates.map(shortDate).join(', ')}</span>{#if f.reserve}<span class="sub num">Mis de côté : {f.reserve.map((p) => `${money(Math.abs(p.amount))} « ${p.tirelireName} »`).join(', ')}</span>{/if}</div>
        <div class="num pos">{money(f.amount)}</div>
      </div>
    {/each}
{/snippet}

{#snippet lignesDesCharges()}
    {#each plan.fixedCharges as f (f.flowId)}
      <div class="row">
        <div class="label">{f.name}{f.variable ? ' (variable)' : ''}<span class="sub">{f.dates.map(shortDate).join(', ')}</span>{#if f.reserve}<span class="sub num">Payé par tirelire : {f.reserve.map((p) => `${money(Math.abs(p.amount))} « ${p.tirelireName} »`).join(', ')}</span>{/if}</div>
        <div class="num">{money(f.amount)}</div>
      </div>
    {/each}
{/snippet}

{#if !hasData}
  <div class="card accent">
    <div class="titre-aide">
      <h2>Bienvenue dans Tirelire</h2>
      <Aide titre="Par où commencer">
        <p>Une tirelire est une somme réservée à un usage précis, avec son propre solde : les vacances, la taxe foncière, les courses.</p>
        <p><strong>Construire mon budget</strong> : répondez à quelques questions, et Tirelire construit votre budget : ce qui rentre, ce qui part, et ce qu'il faut mettre de côté pour les dépenses qui ne tombent pas tous les mois.</p>
        <p><strong>Charger l'exemple</strong> : un budget inventé, pour voir le plan tout de suite.</p>
        <p><strong>Importer un relevé</strong> : pour seulement suivre vos dépenses. Vos relevés se classent par catégorie ; ni budget ni tirelire n'est nécessaire.</p>
        <p><strong>Importer une sauvegarde</strong> : pour reprendre une copie que vous avez enregistrée depuis Tirelire.</p>
        {#snippet plus()}
          <p>Un budget et des relevés vont ensemble : une fois vos virements permanents en place, Tirelire vérifie sur vos relevés qu'ils ont eu lieu.</p>
        {/snippet}
      </Aide>
    </div>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
      <button class="btn" onclick={() => app.loadExample()}>Charger l'exemple</button>
      <button class="btn" onclick={() => app.switchTab('import')}>Importer un relevé</button>
      <button class="btn" onclick={() => app.go('settings')}>Importer une sauvegarde</button>
    </div>
  </div>
{:else if sansBudget}
  <!-- Sans budget (U5, #39), le Plan n'a rien à montrer : il dit ce que l'usage fait, puis ce qu'un budget ajouterait. -->
  <div class="card accent" data-sans-budget>
    <h2 style="margin-top:0">Pas de budget pour l'instant</h2>
    {#if avecOperations}
      <p>Vos opérations se classent et s'analysent sans budget. Si vous en construisez un, le Plan dira, période par période, ce qu'il faut mettre de côté et virer.</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={voirLesDepenses}>Voir ce qui a été dépensé</button>
        <button class="btn" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
      </div>
    {:else}
      <p>Si vous en construisez un, le Plan dira, période par période, ce qu'il faut mettre de côté et virer.</p>
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={() => app.demanderAssistant()}>Construire mon budget</button>
        <button class="btn" onclick={() => app.switchTab('import')}>Importer un relevé</button>
      </div>
    {/if}
  </div>
  {@render soldesASaisir()}
{:else}
  <div class="actions" style="margin-top:0">
    {#each periods as p (p.key)}
      <button class="btn small" class:primary={p.key === plan.period.key} onclick={() => goTo(p)}>{p.label}</button>
    {/each}
  </div>
  <div class="stats">
    <div class="stat"><div class="v">{money(plan.totals.incomes)}</div><div class="k">Revenus prévus</div></div>
    <div class="stat"><div class="v">{money(plan.totals.fixedCharges)}</div><div class="k">Charges fixes</div></div>
    <div class="stat"><div class="v">{money(plan.totals.requested)}</div><div class="k">À mettre de côté</div></div>
    <div class="stat"><div class="v">{money(plan.totals.funded)}</div><div class="k">Couvert par les revenus</div></div>
    <div class="stat">
      <div class="v {moneyClass(plan.totals.margin)}">{money(plan.totals.margin)}</div>
      <div class="k">Reste disponible{plan.totals.cushion ? ` (minimum ${money(plan.totals.cushion)})` : ''}</div>
    </div>
  </div>
  <BarrePartagee totaux={plan.totals} legende />
  <p class="muted small">
    Période du {shortDate(plan.period.start)} au {shortDate(plan.period.end)} : ce que votre budget prévoit pour elle.
  </p>

  <AvertissementsDuBudget {avertissements} {geste} />

  <!-- Recréés avec la période : tout repli y est fermé à chaque changement (#1029, point 7). -->
  {#key plan.period.key}
  {@render soldesASaisir()}

  {#if cartes.length || plan.transfers.length === 0}<h2>Virements permanents depuis le compte principal</h2>{/if}
  {#if plan.transfers.length === 0}
    <div class="empty">Aucun virement : toutes les tirelires sont sur le compte principal.</div>
  {/if}
  {#if cartes.length}<p class="chiffre" data-chiffre data-virements><PhraseDesOrdres n={chiffres.transfers} /></p>{/if}
  {#each cartesAFaire as t (t.accountId)}{@render carte(t)}{/each}
  {#if listFigure(cartesEnPlace.length).long}
    <details class="explication" data-repli bind:open={listeOuverte}>
      <summary>{poignee(cartesEnPlace.length, ['compte en place', 'comptes en place'])}</summary>
      {#each cartesEnPlace as t (t.accountId)}{@render carte(t)}{/each}
    </details>
  {:else}
    {#each cartesEnPlace as t (t.accountId)}{@render carte(t)}{/each}
  {/if}

    <h2>Tirelires</h2>
    {#if plan.lines.length === 0}
      <p class="muted">Aucune tirelire ne demande rien sur cette période : aucun objectif de votre budget n’y est en vigueur.</p>
    {:else}
      {@render section(chiffres.tirelires, `${lignesTirelires} · couvert par les revenus ${money(plan.totals.funded)}`, lignesTirelires, lignesDesTirelires)}
    {/if}

    <h2>Revenus</h2>
    {#if plan.incomes.length === 0}
      <div class="card"><div class="muted">Aucun revenu prévu.</div></div>
    {:else}
      {@render section(chiffres.incomes, chiffreEnMots(chiffres.incomes, ['revenu', 'revenus']), nombre(plan.incomes.length, ['revenu', 'revenus']), lignesDesRevenus)}
    {/if}

    <h2>Charges fixes de la période</h2>
    {#if plan.fixedCharges.length === 0}
      <div class="card"><div class="muted">Aucune charge fixe.</div></div>
    {:else}
      {@render section(chiffres.fixedCharges, chiffreEnMots(chiffres.fixedCharges, ['charge fixe', 'charges fixes']), nombre(plan.fixedCharges.length, ['charge fixe', 'charges fixes']), lignesDesCharges)}
    {/if}
  {/key}

  <AnneeDesMatelas date={periodeAsOf} />

  <BudgetParPeriode {geste} periodeRegardee={plan.period.key} />
{/if}

<style>
  .chiffre { margin: 4px 0 8px; font-weight: 600; overflow-wrap: anywhere; }
  .ligne-compte { width: 100%; min-height: 44px; border-width: 0 0 1px; background: none; padding-inline: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .row strong { overflow-wrap: anywhere; }
  .ordre-du-compte { border: 1px solid var(--line-strong); border-radius: 8px; padding: 6px 8px; margin: 8px 0; min-width: 0; overflow-wrap: anywhere; }
  .dans-aucun-ordre, .ordres-meme-tirelire { margin: 6px 0; overflow-wrap: anywhere; }
</style>
