<!--
  Assistant de configuration (D40) : construire un budget en répondant à des questions simples,
  pas en remplissant les écrans de configuration. Chaque réponse prépare les objets du modèle
  (tirelires, besoins, flux prévus) sans que l'utilisateur ait à connaître ces mots.
  L'assistant n'écrit dans le projet qu'à sa validation, au résumé : jusque-là il lit et écrit son
  brouillon (`app.assistantLedger`, `app.assistantUpsert`…), jamais le projet. Quitter l'assistant
  sans valider n'enregistre rien.
  Le compte principal existe dans toute base : l'assistant en renseigne les informations, il ne le
  crée pas ; les autres comptes sont proposés, jamais imposés.
  Depuis l'écran de sa partie, l'assistant s'ouvre sur sa seule section (D94, #363) : ses étapes,
  puis un résumé qui ne valide qu'elle ; le reste de l'assistant est celui de l'assistant complet.
-->
<script lang="ts">
  import OrigineDesRaccourcis from '../lib/OrigineDesRaccourcis.svelte';
  import { demandeEnMots, etatEnMots } from '../lib/etatOrdre';
  import { tick, untrack } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { montrerLaCible } from '../lib/actions';
  import AvertissementsDuBudget from '../lib/AvertissementsDuBudget.svelte';
  import { gesteDuResume } from '../lib/avertissements';
  import Manque from '../lib/Manque.svelte';
  import SectionTirelires from '../lib/SectionTirelires.svelte';
  import SectionComptes from '../lib/SectionComptes.svelte';
  import SectionCategories from '../lib/SectionCategories.svelte';
  import SectionRevenusCharges from '../lib/SectionRevenusCharges.svelte';
  import VentilationOrdre from '../lib/VentilationOrdre.svelte';
  import ExplicationVentilation from '../lib/ExplicationVentilation.svelte';
  import ConsigneOrdre from '../lib/ConsigneOrdre.svelte';
  import ExplicationSuite from '../lib/ExplicationSuite.svelte';
  import { SectionTirelires as Section } from '../lib/sectionTirelires.svelte';
  import { SectionComptes as SectionDesComptes } from '../lib/sectionComptes.svelte';
  import { SectionCategories as SectionDesCategories } from '../lib/sectionCategories.svelte';
  import { SectionRevenusCharges as SectionDesFlux } from '../lib/sectionRevenusCharges.svelte';
  import { carteDeLOrdre, fichierAEnregistrer, ordreEnregistre, tirelireEnregistree, preparerValidation, titreDeLAssistant, type SectionAssistant } from '../lib/brouillon';
  import { direDifference, nommerDans } from '../lib/differenceAssistant';
  import OperationsReclassees from '../lib/OperationsReclassees.svelte';
  import { nomChiffre } from '../lib/fichierChiffre';
  import {
    apercuDesOperations,
    avantDeValider,
    budgetDefiniEnJson,
    debutDeLaPeriode,
    ordreAuResume,
    jourDuPlusGrosRevenu,
    nomDuBrouillon,
    ordreDeLExemple,
    ordresAPoserDuResume,
    ordresDeLExempleRestants,
    ordresEnregistresLaisses,
    ordresMontres,
    placementsDemandes,
    planDuResume,
    recalerLesClotures,
    designationsDesRetraits,
    recalerLesReserves,
    brouillonSeSeme,
    semerEtape,
    tirelirePlaceeSur,
    comptesOuDort,
    type EtapeSemee,
  } from '@tirelire/core';
  import { money, periodicityLabel, shortDate, centsToInput } from '../lib/format';
  import { alive, exceptMonths, parseDate, todayISO, MAIN_ACCOUNT_ID, type OrderSuggestion, type Tirelire, type PlannedFlow } from '@tirelire/core';
  import { aideCategorie } from '../lib/aides';

  type Step = 'intro' | 'income' | 'fixed' | 'everyday' | 'periodic' | 'savings' | 'categories' | 'accounts' | 'summary';

  const TOUTES_LES_ETAPES: Array<{ id: Step; label: string }> = [
    { id: 'intro', label: 'Le principe' },
    { id: 'accounts', label: 'Comptes' },
    { id: 'income', label: 'Revenus' },
    { id: 'fixed', label: 'Charges fixes' },
    { id: 'everyday', label: 'Budgets' },
    { id: 'periodic', label: 'Pas tous les mois' },
    { id: 'savings', label: 'Épargne' },
    { id: 'categories', label: 'Catégories' },
    { id: 'summary', label: 'Résumé' },
  ];

  /** Les étapes de chaque section, quand l'assistant s'ouvre sur elle seule (#363) : puis le résumé. */
  const ETAPES_DES_SECTIONS: Record<SectionAssistant, Step[]> = {
    comptes: ['accounts', 'summary'],
    tirelires: ['everyday', 'periodic', 'savings', 'summary'],
    categories: ['categories', 'summary'],
    revenus: ['income', 'fixed', 'summary'],
  };

  /**
   * Le brouillon : ce que l'assistant prépare, tenu par l'application. On y retrouve, en revenant, ce
   * qui a été préparé et l'étape où l'on s'était arrêté ; il n'entre dans le projet qu'à la validation.
   */
  const brouillon = app.ouvrirAssistant();

  /**
   * La section sur laquelle l'assistant est ouvert, depuis l'écran de sa partie (#363) ; absente,
   * l'assistant complet. Ses étapes sont celles de l'assistant complet, montrées et maniées de même.
   */
  const sectionOuverte = brouillon.section;
  const STEPS = sectionOuverte ? TOUTES_LES_ETAPES.filter((s) => ETAPES_DES_SECTIONS[sectionOuverte].includes(s.id)) : TOUTES_LES_ETAPES;
  /** L'écran d'où l'assistant ouvert sur une section a été ouvert, et où il ramène (#363, point 6). */
  const ECRAN_DE_LA_SECTION = {
    comptes: { vue: 'accounts', retour: 'Revenir aux comptes' },
    tirelires: { vue: 'tirelires', retour: 'Revenir aux tirelires' },
    categories: { vue: 'categories', retour: 'Revenir aux catégories' },
    revenus: { vue: 'flows', retour: 'Revenir aux flux prévus' },
  } as const;
  function revenirALEcran() {
    if (!sectionOuverte) return;
    const { vue } = ECRAN_DE_LA_SECTION[sectionOuverte];
    if (!app.back() || app.view !== vue) {
      app.switchTab('more');
      app.go(vue);
    }
  }

  let step = $state<Step>(untrack(() => brouillon.etape as Step));
  const stepIndex = $derived(STEPS.findIndex((s) => s.id === step));
  /** Le budget est validé : il est entré dans le projet, et l'assistant n'a plus rien à préparer. */
  let valide = $state(false);
  let erreurValidation = $state('');

  const accounts = $derived(alive(app.assistantLedger.accounts));
  const tirelires = $derived(alive(app.assistantLedger.tirelires));
  const flows = $derived(alive(app.assistantLedger.plannedFlows));
  const categories = $derived(alive(app.assistantLedger.categories));
  const principal = $derived(accounts.find((a) => a.kind === 'principal'));
  const plan = $derived(app.assistantPlan);
  const totals = $derived(plan.totals);
  /**
   * Ce que le Plan de la période en cours annoncera une fois l'assistant validé : ses annonces, et ses
   * échéances en manque, lues comme le Plan les lit (`Plan.svelte`) mais sur ce que la validation laissera.
   * Le résumé les dit toutes : rien ne se cache (principe 4), et il ne dit « Tout est finançable » que
   * si le Plan n'en annonce aucune.
   */
  const resume = $derived(planDuResume(app.assistantValide, app.asOf, plan));
  const manques = $derived(resume.manques);
  const nbAnnonces = $derived(resume.annonces);

  /**
   * Date d'ouverture d'une tirelire : le début de la période en cours. La chronologie ne
   * démarre qu'à la première période entièrement postérieure à l'ouverture ; ouvrir « aujourd'hui »
   * priverait donc le budget de sa toute première période.
   */
  const periodStart = () => debutDeLaPeriode(app.asOf, Number(startDay) || 1);

  /**
   * Le compte principal existe dans toute base, sous la même identité partout (D40, D58) :
   * l'assistant ne le crée jamais, il y rattache ce qu'il écrit et en renseigne les informations.
   */
  function mainAccountId(): string {
    return principal?.id ?? MAIN_ACCOUNT_ID;
  }

  function goStep(s: Step) {
    sectionCategories.effacerErreurs();
    step = s;
    brouillon.etape = s;
    semer(s);
  }
  /**
   * Mène, depuis un avertissement du résumé, à l'étape et au champ qui le corrigent (#548, point 6). Le brouillon
   * n'en change pas : une étape jamais visitée ne se garnit pas des raccourcis de l'exemple, ni alors ni plus tard,
   * mais les offre toujours (D46).
   */
  async function corrigerIci(etape: Step, attribut: string, valeur: string, champ: string) {
    if (!brouillon.semees.includes(etape)) brouillon.semees.push(etape);
    goStep(etape);
    await tick();
    montrerLaCible(attribut, valeur, champ);
  }
  function next() {
    if (stepIndex < STEPS.length - 1) goStep(STEPS[stepIndex + 1]!.id);
  }
  function prev() {
    if (stepIndex > 0) goStep(STEPS[stepIndex - 1]!.id);
  }

  // --- Début de la période budgétaire : un choix du foyer, pas un champ de compte (D44) ---
  // Valeur initiale volontairement figée : le champ est ensuite piloté par la saisie.
  let startDay = $state(untrack(() => String(app.assistantLedger.settings.periodStartDay)));
  function saveStartDay() {
    const d = Math.min(31, Math.max(1, Number(startDay) || 1));
    startDay = String(d);
    if (app.assistantLedger.settings.periodStartDay !== d) app.assistantSetSetting('periodStartDay', d);
    recalerLesClotures_();
    // Une réserve créée à cette étape suit le début de période qui s'y choisit (#587).
    recalerLesReserves(app.ledger, brouillon, app.asOf);
  }
  /** Jour du plus gros revenu déclaré : ce que l'assistant propose comme début de période. */
  const jourDuRevenu = $derived(jourDuPlusGrosRevenu(app.assistantLedger));

  // --- Revenus et charges fixes : la section, écrite une fois (#364), qui écrit ici dans le brouillon (#210) ---
  const sectionFlux = new SectionDesFlux({
    get ledger() {
      return app.assistantLedger;
    },
    upsert: (key, row) => app.assistantUpsert(key, row),
    remove: (key, id) => app.assistantRemove(key, id),
    newId: () => app.newId(),
    get asOf() {
      return app.asOf;
    },
    mainAccountId,
    tirelireEnregistree: (id) => tirelireEnregistree(app.ledger, id),
    fluxEnregistre: (id) => ordreEnregistre(app.ledger, id),
  });

  // --- Tirelires : la section, écrite une fois (#361), qui écrit ici dans le brouillon (#210) ---
  const section = new Section({
    get ledger() {
      return app.assistantLedger;
    },
    upsert: (key, row) => app.assistantUpsert(key, row),
    remove: (key, id) => app.assistantRemove(key, id),
    newId: () => app.newId(),
    get asOf() {
      return app.asOf;
    },
    periodStart,
    mainAccountId,
    fluxEnregistre: (id) => ordreEnregistre(app.ledger, id),
  });

  // --- Comptes : la section, écrite une fois (#362), qui écrit ici dans le brouillon (#210) ---
  const sectionComptes = new SectionDesComptes({
    get ledger() {
      return app.assistantLedger;
    },
    upsert: (key, row) => app.assistantUpsert(key, row),
    remove: (key, id) => app.assistantRemove(key, id),
    newId: () => app.newId(),
    get asOf() {
      return app.asOf;
    },
    periodStart,
    mainAccountId,
    get coussin() {
      return app.assistantLedger.settings.principalCushion;
    },
    setCoussin: (c) => app.assistantSetSetting('principalCushion', c),
    ordreEnregistre: (id) => enregistre(id),
    tirelireEnregistree: (id) => tirelireEnregistree(app.ledger, id),
  });

  // --- Catégories : la section, écrite une fois (#365), qui écrit ici dans le brouillon (#210) ---
  const sectionCategories = new SectionDesCategories(
    {
      get ledger() {
        return app.assistantLedger;
      },
      upsert: (key, row) => app.assistantUpsert(key, row),
      remove: (key, id) => app.assistantRemove(key, id),
      newId: () => app.newId(),
      get asOf() {
        return app.asOf;
      },
      fluxEnregistre: (id) => ordreEnregistre(app.ledger, id),
    },
    // L'aide du formulaire : la ligne du premier raccourci restant de l'étape, à défaut la première de l'exemple (D43).
    (restantes, toutes) => aideCategorie(restantes, toutes),
  );

  // --- Placement des réserves ---
  /** La valeur de l'option qui nomme plusieurs comptes : aucun identifiant de compte ne la prend. */
  const PLUSIEURS = '*';
  const surPlusieursComptes = (placement: Tirelire['placement']): boolean => new Set(placement.map((p) => p.accountId)).size > 1;
  const nomsDuPlacement = (placement: Tirelire['placement']): string[] =>
    [...new Set(placement.map((p) => p.accountId))].flatMap((id) => accounts.find((a) => a.id === id)?.name ?? []);
  /**
   * L'option qui nomme les comptes d'un placement sur plusieurs (#955), dans son ordre : le placement
   * montré, ou celui qu'une réponse a remplacé, tant que tous ses comptes sont encore là.
   */
  function optionPlusieurs(e: Tirelire): string | undefined {
    const origine = brouillon.placementsDorigine?.[e.id]?.placement;
    const placement = surPlusieursComptes(e.placement) ? e.placement : origine?.every((p) => accounts.some((a) => a.id === p.accountId)) ? origine : undefined;
    if (!placement) return undefined;
    const noms = nomsDuPlacement(placement);
    return noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : noms[0];
  }
  /** Placement voulu d'une tirelire (D38) : tout sur un compte, rien de déclaré, ou le retour à plusieurs comptes. */
  function setPlacement(e: Tirelire, valeur: string) {
    if (surPlusieursComptes(e.placement))
      brouillon.placementsDorigine = { ...brouillon.placementsDorigine, [e.id]: $state.snapshot({ placement: e.placement, openingBalances: e.openingBalances }) };
    const choix = valeur === PLUSIEURS ? brouillon.placementsDorigine?.[e.id] : valeur;
    if (choix === undefined) return;
    app.assistantUpsert('tirelires', tirelirePlaceeSur(e, $state.snapshot(choix), tirelireEnregistree(app.ledger, e.id) ? undefined : { principalId: mainAccountId() }));
  }
  // --- Ordres permanents déjà posés chez la banque (D60) : ce qu'ils exécutent est un fait, le seul montant qui s'enregistre ---
  const ordres = $derived(ordresMontres(app.assistantLedger, mainAccountId(), app.asOf));
  /** Un ordre enregistré : le projet le porte (#407 ; `ordreEnregistre`). */
  const enregistre = (id: string): boolean => ordreEnregistre(app.ledger, id);
  /** Ce que montre la carte d'un ordre — ses comptes, ses parts, retirés compris et marqués (#407, point 8 ; #409, points 5 et 7). */
  const carte = (f: PlannedFlow) => carteDeLOrdre(app.ledger, app.assistantLedger, brouillon, f, mainAccountId());
  /**
   * Les ordres à poser chez la banque (#13, points 1 à 4) : pour chaque compte d'accueil vers lequel
   * le budget que l'assistant montre demande un ordre, et vers lequel aucun ordre n'est montré, l'ordre
   * que l'écran Plan proposera une fois l'assistant validé — son montant, sa ventilation, son libellé
   * et son jour, lus sur le même calcul, au cœur (`orderToPlace`). Rien ne s'enregistre ici (D43, D60, I10) :
   * l'ordre s'enregistre sur l'écran Plan, une fois posé chez la banque (#394).
   */
  const aPoser = $derived(ordresAPoserDuResume(app.assistantPlan, ordres, mainAccountId()));

  /*
   * Les propositions ne s'offrent que sur un projet vierge (D43), tel qu'il était à l'ouverture de
   * l'assistant : l'état est figé dans le brouillon (`brouillonSeSeme`, au cœur), sinon la première
   * ligne préparée ferait disparaître les propositions suivantes.
   */

  // --- Propositions (D43) : elles ne se présentent que dans l'assistant, rien n'entre d'office dans le projet (D40) ---
  // Les raccourcis sont toujours offerts : l'interface ne change pas d'un projet à l'autre (D46).
  /** Un ordre de l'exemple ne se propose que si ses deux comptes sont ici, et qu'aucun flux ne porte déjà son nom (D46) : au cœur. */
  const restantsOrdres = $derived(ordresDeLExempleRestants(app.assistantLedger, mainAccountId()));

  /** L'ordre de l'exemple, déjà posé chez la banque : il s'enregistre à la validation, comme ce que la banque exécute (D60). */
  function appliquerOrdre(p: OrderSuggestion) {
    const f = ordreDeLExemple(app.assistantLedger, p, app.newId(), mainAccountId());
    if (f) app.assistantUpsert('plannedFlows', f);
  }
  /**
   * Recale la clôture des comptes clos que l'assistant a lui-même créés sur le début de période qu'il
   * retient maintenant, au cœur (`recalerLesClotures`) : à chaque changement de ce jour, et à la validation.
   */
  function recalerLesClotures_() {
    recalerLesClotures(app.ledger, brouillon, sectionComptes.clotureDeLExemple());
  }
  /**
   * Projet vierge : on présente d'office tous les raccourcis de l'étape, dans l'assistant — comme si
   * l'utilisateur les avait touchés un par un —, il n'a plus qu'à corriger et retrancher. Une seule
   * fois par étape : sans cette mémoire, tout supprimer les ferait repousser au retour sur l'étape.
   * La mémoire est celle du brouillon : elle se retrouve en revenant dans l'assistant.
   */
  function semer(etape: Step) {
    if (!brouillonSeSeme(brouillon) || brouillon.semees.includes(etape)) return;
    brouillon.semees.push(etape);
    if (etape === 'intro') return;
    // Ce que chaque étape sème, au cœur (`semerEtape`) : ses raccourcis, les catégories après les flux et les tirelires
    // vers lesquels elles se lient (D32), et, au résumé de l'assistant complet seulement, les ordres de l'exemple (#363, point 4).
    semerEtape(brouillon, etape as EtapeSemee, { comptes: sectionComptes, flux: sectionFlux, tirelires: section, categories: sectionCategories }, {
      get ledger() {
        return app.assistantLedger;
      },
      upsert: (key, row) => app.assistantUpsert(key, row),
      newId: () => app.newId(),
      mainAccountId,
    });
  }
  // Ouvert sur une section, l'assistant arrive sur sa première étape, qui se garnit comme si on y était allé (D46).
  if (sectionOuverte) untrack(() => semer(step));

  /**
   * Ce que la validation va changer au projet du moment (#379, point 3) : la différence entre le
   * brouillon et ce que l'assistant a lu, dite partie par partie, et les lignes changées des deux côtés.
   */
  const aValider = $derived.by(() => {
    const { difference, preparation } = preparerValidation(app.ledger, brouillon);
    const montre = app.assistantLedger;
    const nommer = nommerDans(montre);
    // Les ordres enregistrés que la validation laisse en place, tels que l'assistant les montre (#407, point 7).
    const enregistres = ordresEnregistresLaisses(app.ledger, montre, mainAccountId());
    const designations = preparation.ok ? designationsDesRetraits(difference, app.ledger, preparation) : [];
    return {
      ...direDifference(difference, preparation.ok ? preparation.conflits : [], nommer, enregistres, designations),
      // Les opérations que les automatismes changés reclasseront, avant et après (#761, D23), lues au cœur.
      operations: preparation.ok ? apercuDesOperations(difference, montre, app.ledger) : [],
    };
  });
  /** L'aperçu des opérations est-il ouvert ? Un premier import de règles peut en changer des milliers : elles ne se posent dans la page qu'ouvertes. */
  let apercuOuvert = $state(false);

  /**
   * Enregistre le brouillon sur l'appareil, en budget JSON version 2, chiffré (#905) si l'appareil est protégé, nommé avec la date (#379,
   * point 5) : rien n'est validé, rien ne quitte l'appareil (I7).
   */
  let enregistrement = $state('');
  async function enregistrerBrouillon() {
    const json = budgetDefiniEnJson(fichierAEnregistrer(app.ledger, $state.snapshot(brouillon)));
    const nom = nomDuBrouillon(todayISO());
    try {
      const remis = await app.remettre(nom, new TextEncoder().encode(JSON.stringify(json, null, 2) + '\n'), await app.clesPourFermer());
      enregistrement = remis
        ? app.sansChiffrement
          ? `Brouillon enregistré sur cet appareil : ${nom}. Il n’est pas chiffré. Rien n’est validé.`
          : `Brouillon enregistré sur cet appareil : ${nomChiffre(nom)}. Il est chiffré : votre passkey ou votre code de secours l’ouvre. Rien n’est validé.`
        : 'Le brouillon n’a pas été enregistré.';
    } catch {
      enregistrement = 'Le brouillon n’a pas pu être enregistré sur cet appareil.';
    }
  }

  /**
   * La validation : seul geste qui écrit dans le projet, et il n'y applique que la différence entre le
   * brouillon et ce que l'assistant a lu, tout en une fois (D40, #379). Refusée, elle n'écrit rien, dit
   * le premier problème et le nombre des autres, et garde le brouillon.
   */
  function valider() {
    try {
      // Au cœur : le recalage des clôtures (un budget importé garde celles que le JSON dit), puis l'élagage des parts.
      avantDeValider(app.ledger, brouillon, app.asOf, sectionComptes.clotureDeLExemple());
      app.validerAssistant();
      valide = true;
      erreurValidation = '';
    } catch (err) {
      erreurValidation = `Votre budget n’a pas été validé : ${err instanceof Error ? err.message : String(err)} Vos réponses sont toujours là : corrigez-les, puis validez de nouveau.`;
    }
  }
</script>

<p class="small">
  <!-- Ouvert sur une section, « ‹ Retour » ramène à son écran, sans rien enregistrer (#363, point 6). -->
  <a href="#top" onclick={(e) => { e.preventDefault(); if (sectionOuverte) revenirALEcran(); else if (!app.back()) app.switchTab('more'); }}>‹ Retour</a>
</p>
<h1>{titreDeLAssistant(sectionOuverte)}</h1>

{#if !valide}
  <div class="wizard-steps">
    {#each STEPS as s, i (s.id)}
      <button class="wstep" class:active={s.id === step} class:done={i < stepIndex} onclick={() => goStep(s.id)}>{s.label}</button>
    {/each}
  </div>
{/if}

{#if !valide && step !== 'intro' && step !== 'accounts' && !(sectionOuverte && step === 'summary')}
  <div class="stats">
    <div class="stat"><div class="v num pos">{money(totals.incomes)}</div><div class="k">Revenus prévus</div></div>
    <div class="stat"><div class="v num">{money(-totals.fixedCharges)}</div><div class="k">Charges fixes</div></div>
    <div class="stat"><div class="v num">{money(totals.requested)}</div><div class="k">À mettre de côté</div></div>
    <div class="stat"><div class="v num {totals.margin < 0 ? 'neg' : 'pos'}">{money(totals.margin)}</div><div class="k">Reste disponible</div></div>
  </div>
{/if}

{#if step === 'intro'}
  <div class="card accent">
    <h2 style="margin-top:0">Le problème que Tirelire résout</h2>
    <p>
      Certaines dépenses ne tombent pas tous les mois : l'assurance, les impôts, les vacances. Le mois
      où elles arrivent, le compte pique du nez — alors que la dépense était prévisible.
    </p>
    <p>
      Une <strong>tirelire</strong> met de l'argent de côté pour une de ces dépenses. Vous en mettez un peu
      à chaque paie, et l'argent est là le jour venu. Tirelire calcule combien : une facture de 1 200 €
      par an, c'est 100 € par mois. L'argent ne bouge pas de votre compte — la tirelire dit seulement
      quelle part est déjà mise de côté, et ce qui reste vraiment disponible.
    </p>
    <p class="muted small">
      Les questions qui suivent préparent ce budget : il n’est enregistré que lorsque vous le validez,
      à la fin. Rien n’est définitif : tout se modifie ensuite dans Configuration, et vous pouvez
      sauter une étape qui ne vous concerne pas.
    </p>
    <div class="actions" style="margin-bottom:0">
      <button class="btn primary" onclick={next}>Commencer</button>
    </div>
  </div>
  <p class="muted small">
    Vous avez enregistré un budget (JSON) ?
    <button class="btn small" onclick={() => app.go('importBudget')}>Importer un budget (JSON)</button>
  </p>
{:else if step === 'income'}
  <h2>Qu'est-ce qui rentre, et quand ?</h2>
  <SectionRevenusCharges s={sectionFlux} genre="income" />

  <h3>Début de la période budgétaire</h3>
  <p class="muted small">
    Une période budgétaire n'est pas forcément le mois calendaire. Beaucoup de foyers la font
    commencer au jour de leur paie, pour savoir si l'argent tient jusqu'à la prochaine.
  </p>
  <div class="propositions">
    {#if jourDuRevenu !== undefined && Number(startDay) !== jourDuRevenu}
      <button class="prop" onclick={() => { startDay = String(jourDuRevenu); saveStartDay(); }}>
        <span class="n">Commencer au jour de ma paie</span><span class="v num">le {jourDuRevenu}</span>
      </button>
    {/if}
    {#if Number(startDay) !== 1}
      <button class="prop" onclick={() => { startDay = '1'; saveStartDay(); }}>
        <span class="n">Suivre le mois calendaire</span><span class="v num">le 1er</span>
      </button>
    {/if}
  </div>
  <form class="edit" onsubmit={(e) => { e.preventDefault(); saveStartDay(); }}>
    <div class="grid">
      <label class="f">La période commence le (jour) <input type="number" min="1" max="31" bind:value={startDay} onchange={saveStartDay} /></label>
    </div>
  </form>

{:else if step === 'fixed'}
  <h2>Qu'est-ce qui part tout seul, au même montant ?</h2>
  <SectionRevenusCharges s={sectionFlux} genre="fixedCharge" />
{:else if step === 'everyday'}
  <h2>Sur quoi voulez-vous vous tenir à un montant ?</h2>
  <SectionTirelires s={section} genre="everyday" cartes={section.parTirelire('everyday')} />
{:else if step === 'periodic'}
  <h2>Qu'est-ce qui ne tombe pas tous les mois ?</h2>
  <SectionTirelires s={section} genre="periodic" cartes={section.parTirelire('periodic')} />
{:else if step === 'savings'}
  <h2>Que voulez-vous mettre de côté ?</h2>
  <SectionTirelires s={section} genre="savings" cartes={section.parTirelire('savings')} />
{:else if step === 'categories'}
  <h2>Comment classer vos dépenses et vos revenus ?</h2>
  <SectionCategories s={sectionCategories} />
{:else if step === 'accounts'}
  <h2>Vos comptes en banque</h2>
  <SectionComptes s={sectionComptes} />

{:else if step === 'summary' && sectionOuverte}
  <!-- Le résumé de l'assistant ouvert sur une section (#363, point 4) : ce qu'il montre, et rien d'autre. -->
  <h2>{valide ? 'Vos changements sont enregistrés' : 'Ce que vous avez préparé'}</h2>
  {#if valide}
    <p class="muted small">Ils sont entrés dans votre budget, et se modifient ensuite depuis l’écran comme d’habitude.</p>
    <div class="actions">
      <button class="btn primary" onclick={revenirALEcran}>{ECRAN_DE_LA_SECTION[sectionOuverte].retour}</button>
    </div>
  {:else}
    <div class="card">
      <p style="margin:0">
        <strong>Rien n’est encore enregistré.</strong> Vos changements n’entrent dans l’application que
        lorsque vous les validez ci-dessous. Si vous fermez ou rechargez l’application avant, ce que
        vous avez préparé ici est perdu.
      </p>
    </div>
    {@render ouDortChaqueTirelire()}
    {@render ceQueLaValidationVaChanger('Valider')}
  {/if}
{:else if step === 'summary'}
  <h2>{valide ? 'Votre budget est enregistré' : 'Votre budget'}</h2>
  {#if !valide && brouillon.budgetImporte}
    <div class="card accent">
      <p style="margin:0">
        <strong>Ce budget vient d’un import.</strong> Rien n’est enregistré avant que vous le validiez
        ci-dessous. Chaque étape montre les lignes importées : vous pouvez les corriger comme d’habitude
        avant de valider.
      </p>
    </div>
  {/if}
  {#if !valide}
    <div class="card">
      <p style="margin:0">
        <strong>Rien n’est encore enregistré.</strong> Votre budget n’entre dans l’application que
        lorsque vous le validez ci-dessous. Si vous fermez ou rechargez l’application avant, ce que
        vous avez préparé ici est perdu.
      </p>
    </div>
  {/if}
  <p class="muted small">
    Période du {shortDate(plan.period.start)} au {shortDate(plan.period.end)} : ce que le Plan dira de cette
    période une fois votre budget validé.
  </p>
  {#if nbAnnonces === 0}
    <div class="card accent">
      <p style="margin:0">
        Tout est finançable, et il vous reste <strong>{money(totals.margin)}</strong> par période une fois
        l'argent de vos tirelires mis de côté.
      </p>
    </div>
  {:else}
    <div class="card warn">
      <p style="margin:0">
        <strong>Le plan annonce {nbAnnonces} point{nbAnnonces > 1 ? 's' : ''} à regarder.</strong> Ce n'est pas
        une erreur de votre part : c'est exactement ce que l'application est là pour montrer. Baissez un
        budget, étalez une échéance, ou mettez une épargne en attente.
      </p>
    </div>
  {/if}

  <div class="card">
    <div class="row"><div class="label">Revenus prévus{#if resume.revenusEnReserve}<span class="sub num">Mis de côté : {money(resume.revenusEnReserve.total)} ({resume.revenusEnReserve.tirelires.map((t) => `« ${t.tirelireName} » ${money(t.amount)}`).join(', ')})</span>{/if}</div><div class="num pos">{money(totals.incomes)}</div></div>
    <div class="row"><div class="label">Charges fixes{#if resume.chargesPayeesParTirelires}<span class="sub num">Payé par des tirelires : {money(resume.chargesPayeesParTirelires.total)} ({resume.chargesPayeesParTirelires.tirelires.map((t) => `« ${t.tirelireName} » ${money(t.amount)}`).join(', ')})</span>{/if}</div><div class="num">{money(totals.fixedCharges)}</div></div>
    <div class="row"><div class="label">À mettre de côté ({resume.besoinsEnVigueur})</div><div class="num">{money(totals.requested)}</div></div>
    <div class="row"><div class="label">Couvert par les revenus</div><div class="num">{money(totals.funded)}</div></div>
    <div class="row total"><div class="label">Reste disponible{totals.cushion ? ` (minimum ${money(totals.cushion)})` : ''}</div><div class="num {totals.margin < 0 ? 'neg' : 'pos'}">{money(totals.margin)}</div></div>
  </div>

  <AvertissementsDuBudget avertissements={resume.signales} geste={valide ? undefined : (a) => gesteDuResume(a, app.assistantLedger, resume.plan, corrigerIci)} />

  {#if manques.length}
    <h3>Échéances en manque</h3>
    <p class="muted small">Ce qui ne sera pas réuni à temps par les virements permanents. Rien ne se lisse sans vous : le Bilan vous propose de lisser, une fois votre budget validé.</p>
    <div class="card warn">
      {#each manques as m (m.needId + m.dueDate)}
        <Manque manque={m} repondre={false} />
      {/each}
    </div>
  {/if}

  {@render ouDortChaqueTirelire()}
  {#if !valide && (ordres.length || restantsOrdres.length)}
    <h3>Vos virements permanents déjà en place</h3>
    <p class="muted small">
      Un virement que vous avez déjà programmé chez votre banque. Indiquez ce qu'il vire vraiment : le
      plan le compare à ce que votre budget demande, et vous dit quand le modifier.
    </p>
    <ExplicationVentilation />
    {#each ordres as f (f.id)}
      {@const c = carte(f)}
      {@const lu = ordreAuResume(app.assistantPlan, f, app.assistantLedger.settings.orderRounding)}
      <div class="card ordre" data-ordre={f.id}>
        <div class="row">
          <div class="label">
            <strong>{f.name}</strong>
            <div class="muted small">
              {f.periodicity.unit === 'month' && f.periodicity.interval === 1 ? `Le ${parseDate(f.periodicity.anchorDate).d} de chaque mois${exceptMonths(f.periodicity)}` : periodicityLabel(f.periodicity)},
              de {c.de} vers {c.vers}{f.labelPattern ? ` · libellé « ${f.labelPattern} »` : ''}.
            </div>
          </div>
          <input class="mt" value={centsToInput(Math.abs(f.amount))} inputmode="decimal" aria-label="Ce que la banque vire" onchange={(e) => sectionFlux.changerMontant(f, e.currentTarget.value)} />
          <button class="btn small danger" title="Retirer ce virement" onclick={() => sectionFlux.retirer(f)}>×</button>
        </div>
        <VentilationOrdre {...c.ventilation} />
        <p class="muted small" style="margin:4px 0 0">
          {#if lu.pourLui}
            Votre budget demande <strong class="num">{demandeEnMots(lu.demande, lu.occurrence)}</strong>{lu.occurrence ? ',' : ' par période'} à cet ordre : {etatEnMots(lu.etat, lu.demande, lu.occurrence)}.
          {:else}
            Votre budget demande <strong class="num">{demandeEnMots(lu.demande, lu.occurrence)}</strong>{lu.occurrence ? ',' : ' par période'} pour {c.vers}.
          {/if}
        </p>
      </div>
    {/each}
    {#if restantsOrdres.length}
      <p class="eyebrow" style="margin:12px 0 6px">Ajouter en un geste</p>
      <div class="propositions">
        {#each restantsOrdres as p (p.name)}
          <button class="prop" onclick={() => appliquerOrdre(p)}>
            <span class="n">+ {p.name}</span><span class="v num">{money(p.amount)}</span>
          </button>
        {/each}
      </div>
      <OrigineDesRaccourcis />
    {/if}
  {/if}

  {#if !valide && (tirelires.length || aPoser.length)}
    {#if aPoser.length}
      <h3>Vos ordres permanents à poser</h3>
      <p class="muted small">
        Votre budget demande un virement permanent du compte principal vers {aPoser.length > 1 ? 'ces comptes' : 'ce compte'}.
        L’application n’a pas accès à votre banque : posez-y l’ordre vous-même, avec ce montant, ce libellé et ce jour.
        Rien n’est enregistré ici : une fois votre budget validé et l’ordre posé, enregistrez-le sur l’écran Plan, qui le propose tel quel.
      </p>
      {#if !(ordres.length || restantsOrdres.length)}<ExplicationVentilation />{/if}
      {#each aPoser as o (o.t.accountId)}
        <div class="card ordre-a-poser">
          <div class="row">
            <div class="label"><strong>{o.t.accountName}</strong><span class="sub">ordre permanent à poser, chaque mois</span></div>
            <div class="num">{money(o.proposal.amount)}</div>
          </div>
          <VentilationOrdre montant={o.proposal.amount} allocation={o.proposal.allocation} compte={o.t.accountName} noms={{ tirelires, categories }} charges={o.t.charges} />
          <ConsigneOrdre ordre={o.ordre} />
        </div>
      {/each}
      <ExplicationSuite />
    {:else}
      <p class="muted small rien-a-poser">
        {ordres.length
          ? 'Aucun autre ordre permanent à poser chez votre banque : votre budget ne demande de virement permanent que vers les comptes qui en ont déjà un.'
          : 'Aucun ordre permanent à poser chez votre banque : votre budget ne demande aucun virement permanent du compte principal vers un autre compte.'}
      </p>
    {/if}
  {/if}

  {#if valide}
    <h3>Et maintenant</h3>
    {#if aPoser.length}
      <p class="small ordres-sur-le-plan">
        <strong>Vos ordres permanents se mettent en place sur l’écran Plan.</strong> Posez chacun chez votre banque,
        puis enregistrez-le sur le Plan, qui le propose avec son montant, sa ventilation, son libellé et son jour.
      </p>
    {/if}
    <p class="muted small">
      Le Plan détaille période par période ce qu'il faut mettre de côté et les virements à faire.
      Dans Configuration, vous pouvez affiner ce que l'assistant a créé : les objectifs de chaque
      tirelire et leurs priorités de financement, la ventilation des dépenses par catégorie. L'import d'un relevé
      vous permettra ensuite de comparer vos opérations réelles à ce budget.
    </p>
    <div class="actions">
      <button class="btn primary" onclick={() => app.switchTab('plan')}>Voir le plan</button>
      <button class="btn" onclick={() => app.switchTab('more')}>Configuration</button>
      <button class="btn" onclick={() => app.switchTab('import')}>Importer un relevé</button>
    </div>
  {:else}
    {@render ceQueLaValidationVaChanger('Valider mon budget')}
    <p class="muted small">
      Pour le reprendre plus tard ou sur un autre appareil, sans rien valider :
      <button class="btn small" onclick={enregistrerBrouillon}>Enregistrer ce brouillon (JSON)</button>
      {#if brouillon.fichier.tables.automations?.length}Le fichier contient aussi vos automatismes et les libellés qu’ils reconnaissent.{/if}
    </p>
    {#if enregistrement}<p class="small" role="status">{enregistrement}</p>{/if}
  {/if}
{/if}

{#if step !== 'summary'}
  <div class="actions">
    {#if stepIndex > 0}<button class="btn" onclick={prev}>‹ Précédent</button>{/if}
    <button class="btn primary" onclick={next}>{step === 'intro' ? 'Commencer' : 'Suivant'} ›</button>
  </div>
{/if}

{#snippet ouDortChaqueTirelire()}
<!-- La question de l'assistant complet, aux mêmes conditions ; ouvert sur la section Comptes ou Catégories, il ne la pose pas (#363, point 4 ; #365, point 7). -->
{#if !valide && placementsDemandes(app.assistantLedger, app.asOf, sectionOuverte).length}
  <h3>Où dort chaque tirelire ?</h3>
  <p class="muted small">Le compte où son argent est mis de côté. Laissez « Peu importe » si vous ne savez pas : ça se change à tout moment.</p>
  {#each tirelires as e (e.id)}
    <div class="card" data-placement={e.id}>
      <div class="row">
        <div class="label"><strong>{e.name}</strong></div>
        <!-- Borné à sa ligne : un nom de compte long ne fait pas déborder le résumé à 375 px (C9, #13). -->
        <select style="max-width:55%;min-width:0" onchange={(ev) => setPlacement(e, (ev.currentTarget as HTMLSelectElement).value)}>
          <option value="" selected={e.placement.length === 0}>Peu importe</option>
          {#each comptesOuDort(app.assistantLedger, e, app.asOf) as a}
            <option value={a.id} selected={!surPlusieursComptes(e.placement) && e.placement[0]?.accountId === a.id}>{a.name}</option>
          {/each}
          {#if optionPlusieurs(e)}<option value={PLUSIEURS} selected={surPlusieursComptes(e.placement)}>{optionPlusieurs(e)}</option>{/if}
        </select>
      </div>
    </div>
  {/each}
{/if}
{/snippet}

{#snippet ceQueLaValidationVaChanger(libelle: string)}
<h3>Ce que la validation va changer</h3>
{#if aValider.vide}
  <p class="muted small">Aucun changement : votre budget est déjà celui que l’assistant montre.</p>
{:else}
  <div class="card difference">
    {#each aValider.parties as partie (partie.nom)}
      <h4>{partie.nom}</h4>
      <ul>
        {#each partie.ajouts as l, i (i)}<li><span class="pill">Ajouté</span> {l.texte}</li>{/each}
        {#each partie.modifications as l, i (i)}<li><span class="pill">Modifié</span> {l.texte}{#if l.detail}<span class="muted small"> — {l.detail}</span>{/if}</li>{/each}
        {#each partie.retraits as l, i (i)}<li><span class="pill neg">Retiré</span> {l.texte}{#if l.detail}<span class="muted small"> — {l.detail}</span>{/if}</li>{/each}
        <!-- Une ligne qui entre déjà retirée, telle que le fichier la dit : ce n'est pas un ajout (#409, point 5). -->
        {#each partie.entreesRetirees as l, i (i)}<li class="entree-retiree"><span class="pill">Ajouté, déjà retiré</span> {l.texte}{#if l.detail}<span class="muted small"> — {l.detail}</span>{/if}</li>{/each}
      </ul>
    {/each}
    {#if aValider.ordres.length}
      <!-- Ce que les retraits font aux ordres enregistrés : ils restent tels quels (#407, point 7). -->
      <h4>Virements permanents enregistrés</h4>
      <ul class="ordres-touches">
        {#each aValider.ordres as l, i (i)}<li><span class="pill">Inchangé</span> {l.texte}</li>{/each}
      </ul>
    {/if}
    {#if aValider.reglages.length}
      <h4>Réglages</h4>
      <ul>
        {#each aValider.reglages as l (l.texte)}<li><span class="pill">Modifié</span> {l.texte}<span class="muted small"> — {l.detail}</span></li>{/each}
      </ul>
    {/if}
  </div>
{/if}
{#if aValider.operations.length}
  <!-- L'aperçu des automatismes changés (#761, D23, I10) : replié, pour que le parcours simple reste court (I4). -->
  <details class="card reclassees" bind:open={apercuOuvert}>
    <summary style="cursor:pointer;padding:10px 0;min-height:44px;box-sizing:border-box">{aValider.operations.length === 1 ? '1 opération changera de classement' : `${aValider.operations.length} opérations changeront de classement`}</summary>
    {#if apercuOuvert}
      <p class="muted small">Les automatismes se rejouent à la validation. Une opération verrouillée ne change jamais.</p>
      <OperationsReclassees operations={aValider.operations} ledger={app.assistantLedger} />
    {/if}
  </details>
{/if}
{#if aValider.conflits.length}
  <div class="card warn" role="status">
    <p style="margin:0 0 6px"><strong>Changé aussi ailleurs.</strong> Ces lignes ont été modifiées hors de l’assistant depuis son ouverture : la version de l’assistant sera retenue.</p>
    <ul style="margin:0">
      {#each aValider.conflits as l, i (i)}<li>{l.texte}<span class="muted small"> — {l.detail}</span></li>{/each}
    </ul>
  </div>
{/if}
{#if erreurValidation}<div class="err">{erreurValidation}</div>{/if}
<div class="actions">
  <button class="btn" onclick={prev}>‹ Précédent</button>
  <button class="btn primary" onclick={valider}>{libelle}</button>
</div>
{/snippet}
