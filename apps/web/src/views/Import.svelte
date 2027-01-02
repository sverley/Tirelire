<script lang="ts">
  import { untrack } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { money, shortDate } from '../lib/format';
  import { isNative } from '../lib/platform';
  import CeQueLaBanqueADonne from '../lib/CeQueLaBanqueADonne.svelte';
  import Aide from '../lib/Aide.svelte';
  import LireLaBanque from '../lib/LireLaBanque.svelte';
  import type { LectureDeLaBanque } from '../lib/banque.svelte';
  import {
    ambiguiteDesDates,
    apercuImport,
    BANK_CARD_WARNING,
    bankFileAccounts,
    bankNothingToImportText,
    accountColumnRead,
    canCreateAccount,
    CREATE_ACCOUNT,
    createdAccountLabel,
    essentialsRead,
    fileAccountLabel,
    hasOpeningBalance,
    importHasEffect,
    numberToRemember,
    ofxFileAccounts,
    rememberByDefault,
    statementAccounts,
    unreadColumns,
    chooseColumn,
    choisirMemeOperation,
    comptesOfx,
    ecrireImport,
    ecritureImport,
    enTetes,
    fichierClasse,
    lignesDOperations,
    lireReleve,
    messageEchecImport,
    numeroAMemoriser,
    preparerReleve,
    profilDuReleve,
    profilsEnregistres,
    relireReleve,
    sourceCategoryText,
    alive,
    type Category,
    type FileAccount,
    type ImportProfile,
    type ImportPreparation,
    type OfxLecture,
    type ParseResult,
    type BilanImport,
    type Desaccord,
    type ValeursClasseur,
    shownLabel,
  } from '@tirelire/core';

  type Step = 'file' | 'profile' | 'preview' | 'done';
  let step = $state<Step>('file');
  let fileName = $state('');
  let rows = $state<string[][]>([]);
  // Ce qu'un classeur sait de ses cellules au-delà de leur texte (#598) ; absent pour un texte délimité.
  let valeurs = $state.raw<ValeursClasseur | undefined>(undefined);
  let lignes: number[] = [];
  let profile = $state<ImportProfile | undefined>(undefined);
  // Un fichier OFX : lu tel quel, sans profil (rien du fichier ne se décrit) ; ses comptes se rattachent par leur numéro.
  let ofx = $state<OfxLecture | undefined>(undefined);
  let ofxComptes = $state<Record<string, string>>({}); // numéro de compte du fichier → compte de l'application ('' = ignorer)
  // Une lecture de la banque (#1004) : prise comme un OFX, ses comptes déjà rattachés ; elle n'est qu'ici, et s'en va avec l'aperçu.
  let banque = $state.raw<LectureDeLaBanque | undefined>(undefined);
  let isNewProfile = $state(false);
  let parsed = $state<ParseResult | undefined>(undefined);
  let prep = $state<ImportPreparation | undefined>(undefined);
  let decisions = $state<Record<number, boolean>>({}); // ligne → même opération que celle à laquelle elle ressemble (#577)
  let rememberNumber = $state<Record<string, boolean>>({}); // valeur de la colonne compte → mémoriser sur le compte choisi
  let principal = $state<string | undefined>(undefined); // la valeur du fichier qui est le compte principal, '' pour aucune (#1096)
  let decrire = $state(false); // ce qui décrit le fichier est déplié : ouvert quand il y manque quelque chose, jamais replié de soi-même
  let classer = $state(false); // « Classer d'après le fichier » (#487) : décochée à chaque fichier, mémorisée nulle part
  let creer = $state<boolean | undefined>(undefined); // « Créer les catégories du fichier » (#1097) : ce que l'utilisateur en a dit, à défaut le choix d'office
  let detailRapproches = $state(false);
  let report = $state<BilanImport | undefined>(undefined);
  let error = $state('');
  let busy = $state(false);

  const accounts = $derived(alive(app.ledger.accounts));
  const soldesASaisir = $derived([...(report?.mainAccount ? [report.mainAccount] : []), ...(report?.createdAccounts ?? [])].filter((a) => !hasOpeningBalance(a)));
  const avecFlux = $derived(alive(app.ledger.plannedFlows).length > 0);
  const profiles = $derived(profilsEnregistres(app.ledger));
  const headers = $derived(profile ? enTetes(rows, profile) : []);
  const lues = $derived(profile ? lignesDOperations(rows, profile) : 0);
  const relu = $derived(ofx ? { ofx, comptes: ofxComptes, main: principal } : parsed && profile ? { parsed, profile, main: principal } : undefined);
  const parCompte = $derived(!!ofx || !!(parsed && profile && accountColumnRead(parsed, profile)));
  const comptes = $derived(relu ? statementAccounts(app.ledger, relu) : undefined);
  const nonLues = $derived(profile && !ofx ? unreadColumns(rows, profile) : []);
  const apercu = $derived(prep ? apercuImport(prep, decisions) : undefined);
  const aEcrire = $derived(!!prep && importHasEffect(prep, apercu?.operations ?? []));
  // Dit d'un relevé ambigu tant que son profil est nouveau : un profil enregistré a déjà été validé (#598).
  const ambigu = $derived(profile && isNewProfile && !ofx ? ambiguiteDesDates(rows, profile, valeurs) : undefined);
  const enLettres = (iso: string) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

  // La lecture, le profil, les comptes proposés, les doublons et l'enchaînement de l'import sont au cœur (#528, D89) :
  // l'écran les affiche et en saisit les choix.
  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    error = '';
    classer = false;
    creer = undefined;
    principal = undefined;
    decrire = false;
    busy = true;
    try {
      fileName = file.name;
      const releve = await lireReleve(new Uint8Array(await file.arrayBuffer()), file.name);
      if (releve.format === 'ofx') {
        ofx = releve.lecture;
        profile = undefined;
        isNewProfile = false;
        parsed = releve.parsed;
        const c = comptesOfx(app.ledger, releve.lecture);
        ofxComptes = c.comptes;
        rememberNumber = c.remember;
        step = 'profile';
        return;
      }
      ofx = undefined;
      rows = releve.rows;
      valeurs = releve.valeurs;
      lignes = releve.lignes;
      const pris = profilDuReleve(app.ledger, rows, file.name, app.newId(), valeurs);
      profile = pris.profile;
      isNewProfile = pris.isNew;
      reparse();
      step = 'profile';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
      input.value = '';
    }
  }

  function reparse() {
    if (!profile) return;
    const r = relireReleve(app.ledger, rows, $state.snapshot(profile), $state.snapshot(rememberNumber), valeurs, lignes);
    parsed = r.parsed;
    profile = r.profile;
    rememberNumber = r.remember;
    if (!essentialsRead(rows, r.profile) || (isNewProfile && ambiguiteDesDates(rows, r.profile, valeurs))) decrire = true;
  }

  /** Le compte choisi pour cette valeur n'a pas encore ce numéro mémorisé exactement. */
  function needsRemember(accountId: string, f: FileAccount): boolean {
    return accountId !== CREATE_ACCOUNT && numeroAMemoriser(app.ledger, accountId, numberToRemember(f));
  }
  const choixDe = (f: FileAccount): string => (ofx ? ofxComptes : profile!.accountMap)[f.value] ?? '';
  function choisir(f: FileAccount, choix: string) {
    if (ofx) ofxComptes[f.value] = choix;
    else {
      profile!.accountMap[f.value] = choix;
      rememberNumber[f.value] = rememberByDefault(app.ledger, choix, f);
    }
  }
  const enNombre = (n: number, nom: string) => `${n} ${nom}${n > 1 ? 's' : ''}`;
  const categoriesEtSous = (total: number, sous: number) =>
    [...(total > sous ? [enNombre(total - sous, 'catégorie')] : []), ...(sous ? [enNombre(sous, 'sous-catégorie')] : [])].join(' et ');
  /** Une catégorie à créer : sous laquelle elle se range, et sa nature. */
  function detailCategorie(c: Category): string {
    const mere = c.parentId && nomDe([...app.ledger.categories, ...(prep?.categories?.created ?? [])], c.parentId);
    return [mere ? `Sous « ${mere} »` : '', c.nature === 'income' ? 'revenu' : 'dépense'].filter(Boolean).join(' · ');
  }
  /** Un compte de Tirelire, avec sa banque quand un autre porte le même nom. */
  const nomEtBanque = (a: { name: string; bank?: string }) => (accounts.filter((x) => x.name === a.name).length > 1 ? createdAccountLabel(a) : a.name);

  /** Ce que fera le bouton : sans opération nouvelle, il nomme le compte qu'il écrit encore (#1096). */
  function libelleImporter(): string {
    const n = apercu?.operations.length ?? 0;
    if (n || !aEcrire) return `Importer ${n} opérations`;
    const crees = prep?.accounts?.created.length ?? 0;
    if (crees) return `Créer ${enNombre(crees, 'compte')}`;
    return prep?.accounts?.main ? 'Renseigner le compte principal' : 'Renseigner la banque';
  }

  function toPreview() {
    if (!parsed) return;
    error = '';
    const r = ofx
      ? preparerReleve(app.ledger, { ofx, comptes: $state.snapshot(ofxComptes), main: principal })
      : profile
        ? preparerReleve(app.ledger, { parsed: $state.snapshot(parsed), profile: $state.snapshot(profile), main: principal })
        : undefined;
    if (!r) return;
    if (!r.ok) return void (error = r.message);
    prep = r.prep;
    decisions = r.decisions;
    step = 'preview';
  }

  $effect(() => {
    const lue = app.banque.aImporter;
    if (!lue) return;
    untrack(() => {
      app.banque.aImporter = undefined;
      reset();
      const { lecture, accounts: lus } = lue.statement;
      ofxComptes = bankFileAccounts(app.store, app.ledger, lus);
      const r = preparerReleve(app.ledger, { ofx: lecture, comptes: $state.snapshot(ofxComptes) });
      if (!r.ok) return void (error = r.message);
      ofx = lecture;
      banque = lue;
      prep = r.prep;
      decisions = r.decisions;
      step = 'preview';
      // Rien de nouveau : cette lecture est finie, et ses comptes peuvent se lire à l'ouverture (#1011).
      if (!apercuImport(r.prep, r.decisions).operations.length) void app.banque.retenirLImport(lue, []);
    });
  });
  // Rien ne s'importe de soi-même derrière un aperçu (#1011).
  $effect(() => {
    app.banque.suivreLApercu(step === 'profile' || step === 'preview');
    return () => app.banque.suivreLApercu(false);
  });

  function memeOperation(line: number, same: boolean) {
    if (prep) decisions = choisirMemeOperation($state.snapshot(prep) as ImportPreparation, $state.snapshot(decisions), line, same);
  }

  function doImport() {
    if (!prep || !(profile || ofx)) return;
    error = '';
    busy = true;
    const avant = app.ledger;
    try {
      // Le profil d'un CSV (avec la correspondance des comptes), les numéros à mémoriser, les opérations,
      // puis la chaîne automatique ; un OFX n'a pas de profil.
      const e = ecritureImport(app.ledger, {
        prep: $state.snapshot(prep) as ImportPreparation,
        decisions: $state.snapshot(decisions),
        ...(ofx ? {} : { profile: $state.snapshot(profile!) }),
        comptes: $state.snapshot(ofx ? ofxComptes : profile!.accountMap),
        remember: $state.snapshot(rememberNumber),
        classer,
        ...(creer === undefined ? {} : { createCategories: creer }),
      });
      const r = ecrireImport(app.store, e, { relire: () => (app.reload(), app.ledger), appliquer: (p) => app.applyPatchQuiet(p) });
      detailRapproches = false;
      report = r;
      step = 'done';
      if (banque) void app.banque.retenirLImport(banque, e.operations);
    } catch (err) {
      // L'import s'est défait en entier (#599) : les écrans montrent de nouveau les données d'avant.
      app.ledger = avant;
      error = messageEchecImport(err);
    } finally {
      busy = false;
    }
  }

  /** L'aperçu se ferme ; la section « Lire la banque » reparaît, la date à choisir dépliée. Rien ne se lit de soi-même. */
  function remonter() {
    app.banque.aDeplier = 'date';
    reset();
  }

  function reset() {
    step = 'file';
    rows = [];
    valeurs = undefined;
    profile = undefined;
    ofx = undefined;
    banque = undefined;
    ofxComptes = {};
    parsed = undefined;
    prep = undefined;
    report = undefined;
    classer = false;
    creer = undefined;
    detailRapproches = false;
    error = '';
    rememberNumber = {};
    principal = undefined;
  }

  const columnFields: Array<[keyof ImportProfile['columns'], string]> = [
    ['date', 'Date'],
    ['valueDate', 'Date de valeur (facultatif)'],
    ['label', 'Libellé'],
    ['fullLabel', 'Libellé complet (facultatif)'],
    ['amount', 'Montant signé'],
    ['debit', 'Débit (si séparé)'],
    ['credit', 'Crédit (si séparé)'],
    ['account', 'Compte (fichier multi-comptes)'],
    ['category', 'Catégorie (suggestion)'],
    ['subCategory', 'Sous-catégorie (suggestion)'],
    ['tirelire', 'Tirelire (facultatif)'],
    ['transferAccount', 'Compte de contrepartie (facultatif)'],
    ['accountBank', 'Banque du compte (facultatif)'],
    ['tags', 'Étiquettes (facultatif)'],
    ['checkNumber', 'Numéro de chèque (facultatif)'],
  ];

  const nomDe = (table: Array<{ id: string; name: string }>, id: string | undefined) => table.find((x) => x.id === id)?.name;
  const nomCompte = (id: string | undefined) => `« ${nomDe(app.ledger.accounts, id) ?? '?'} »`;
  const classe = (p: { categoryId?: string; tirelireId?: string }) =>
    [nomDe(app.ledger.categories, p.categoryId) ?? 'sans catégorie', nomDe(app.ledger.tirelires, p.tirelireId) ?? 'sans tirelire'].join(' / ');
  const GENRES = { category: 'Catégorie', tirelire: 'Tirelire', account: 'Compte de contrepartie' } as const;

  /** Ce que dit le fichier, et ce qu'a fait la chaîne (#487, point 9). */
  function desaccord(d: Desaccord): { fichier: string; chaine: string } {
    if (d.subject === 'transfer')
      return { fichier: d.file.accountId ? `virement interne avec ${nomCompte(d.file.accountId)}` : 'pas de virement', chaine: `virement interne avec ${nomCompte(d.chain.accountId)}` };
    const parts = d.chain.parts.map((p) => (d.chain.parts.length > 1 ? `${classe(p)} (${money(p.amount)})` : classe(p))).join(' + ');
    return { fichier: classe(d.file), chaine: `${parts || 'sans ventilation'}${d.chain.locked ? ', verrouillée' : ''}` };
  }
</script>

{#snippet aCreer(categories: Category[])}
  {#each categories as c (c.id)}<div class="row" data-categorie-a-creer><div class="label">{c.name}<span class="sub">{detailCategorie(c)}</span></div></div>{/each}
{/snippet}

<h1>Import d'un relevé</h1>

{#if step === 'file'}
  <!-- Ce que l'import apporte, avant comment il se fait (#321) : un enrichissement, jamais un
       préalable du budget (D57, I3) ; pour qui ne veut que classer ses dépenses, l'usage même (U5). -->
  <div data-apport-import>
    <p>Importer un relevé de votre banque vous permet :</p>
    <ul>
      <li>de comparer vos opérations réelles à un budget déjà construit ;</li>
      <li>de reconstruire un budget à partir de votre historique ;</li>
      <li>ou, sans budget ni tirelire, de classer et d'analyser vos dépenses par catégorie.</li>
    </ul>
    <p>Votre budget, lui, n'en a pas besoin : il se construit et se lit sans aucun import.</p>
  </div>
  <p class="muted small">CSV, Excel ou OFX exporté de la banque ou de Linxo : le relevé du compte principal, celui par lequel tout transite. Le fichier est lu sur cet appareil et n'est envoyé nulle part. Un fichier OFX se lit tel quel, sans rien décrire ; pour un CSV ou un Excel, un profil (colonnes, formats, correspondance des comptes) est mémorisé par type de fichier.</p>
  <label class="btn primary">Choisir un fichier… <input type="file" accept=".csv,.txt,.tsv,.xlsx,.xls,.ofx,.qfx,text/csv" onchange={onFile} hidden /></label>
  {#if busy}<p class="muted">Lecture…</p>{/if}
  {#if error}<div class="err">{error}</div>{/if}
  <h2>Lire la banque</h2>
  {#if !isNative}
    <p class="muted small">L’application Android sait lire la banque. Ce qu’elle lit arrive ici par la synchronisation, une fois comptabilisé par la banque.</p>
  {:else}
    {#if app.banque.reglage?.accepted && app.banque.reglage.banks.length}
      <LireLaBanque />
      <div class="actions"><button class="btn" onclick={() => app.go('bank')}>Banques et accords</button></div>
    {:else}
      <p class="muted small">Tirelire peut demander vos nouvelles opérations à votre banque, au lieu de lire un fichier. C’est une voie avancée et facultative : elle demande un compte chez un service, Enable Banking.</p>
      <div class="actions"><button class="btn" onclick={() => app.go('bank')}>{app.banque.reglage ? 'Reprendre la mise en place' : 'Mettre en place'}</button></div>
    {/if}
  {/if}
  {#if profiles.length}
    <h2>Profils enregistrés</h2>
    <div class="card">
      {#each profiles as { profile: p, mappedAccounts } (p.id)}
        <div class="row">
          <div class="label">{p.name}<span class="sub">{p.source} · {mappedAccounts} compte(s) mappé(s)</span></div>
          <button class="btn small danger" onclick={() => { if (confirm(`Supprimer le profil « ${p.name} » ?`)) app.remove('importProfiles', p.id); }}>×</button>
        </div>
      {/each}
    </div>
  {/if}
{/if}

{#if step === 'profile' && parsed && (profile || ofx)}
  <p class="muted small">{fileName} · {ofx ? `fichier OFX · ${enNombre(ofx.comptes.length, 'compte')}` : `${lues} ${lues > 1 ? 'lignes lues' : 'ligne lue'} · profil ${isNewProfile ? 'nouveau (détecté)' : 'existant'}`}.</p>
  <form class="edit" onsubmit={(e) => { e.preventDefault(); toPreview(); }}>
    {#if profile && !ofx}
      <details data-decrire bind:open={decrire}>
        <summary>Description du fichier</summary>
        <div class="grid">
          <label class="f">Nom du profil <input bind:value={profile.name} /></label>
          <label class="f">Source
            <select bind:value={profile.source}>
              <option value="bank">Banque</option>
              <option value="linxo">Linxo</option>
              <option value="other">Autre</option>
            </select>
          </label>
          <label class="f">Ligne d'en-tête (0 = première) <input type="number" min="0" bind:value={profile.headerRow} onchange={reparse} /></label>
          <label class="f">Format de date
            <select bind:value={profile.dateFormat} onchange={reparse}>
              <option value="DMY">JJ/MM/AAAA</option>
              <option value="MDY">MM/JJ/AAAA</option>
              <option value="YMD">AAAA-MM-JJ</option>
            </select>
          </label>
        </div>
        <h3>Colonnes</h3>
        <div class="grid">
          {#each columnFields as [key, label] (key)}
            <label class="f">{label}
              <select value={profile.columns[key] ?? ''} onchange={(e) => { profile!.columns = chooseColumn($state.snapshot(profile!.columns), key, (e.target as HTMLSelectElement).value); reparse(); }}>
                <option value="">—</option>
                {#each headers as h}<option value={h}>{h}</option>{/each}
              </select>
            </label>
          {/each}
          {#if profile.columns.debit || profile.columns.credit}
            <label class="f check"><input type="checkbox" bind:checked={profile.debitPositive} onchange={reparse} /> Le débit est écrit en positif</label>
          {/if}
        </div>
      </details>
    {/if}
    {#if nonLues.length}<p class="small" data-colonnes-non-lues>Colonnes non importées : {nonLues.join(', ')}</p>{/if}
    <h3>Comptes <Aide titre="Les comptes du fichier">
      <p>Les opérations de chaque compte du fichier vont au compte choisi en face. « Créer ce compte » l’ajoute à Tirelire avec le nom, le numéro et la banque que donne le fichier, au moment d’importer et pas avant. « — ignorer » laisse ses opérations de côté.</p>
      <p>Le compte principal est celui par lequel tout passe : votre budget se lit sur lui.</p>
    </Aide></h3>
    {#if parCompte}
      <div class="grid" data-comptes-du-fichier>
        {#each comptes?.files ?? [] as f (f.value)}
          {@const choix = choixDe(f)}
          <div>
            <label class="f">{fileAccountLabel(f)} · {enNombre(f.operations, 'opération')}
              <select value={choix} onchange={(e) => choisir(f, (e.target as HTMLSelectElement).value)}>
                <option value="">— ignorer</option>
                {#if canCreateAccount(app.ledger, f)}<option value={CREATE_ACCOUNT}>Créer ce compte</option>{/if}
                {#each accounts as a (a.id)}<option value={a.id}>{nomEtBanque(a)}</option>{/each}
              </select>
            </label>
            {#if f.card}<p class="small" style="margin:4px 0 0" data-carte>{BANK_CARD_WARNING}</p>{/if}
          </div>
          {#if choix && needsRemember(choix, f)}
            <label class="f check" style="align-self:end">
              <input type="checkbox" bind:checked={rememberNumber[f.value]} />
              Mémoriser « {numberToRemember(f)} » comme numéro de {accounts.find((a) => a.id === choix)?.name}
            </label>
          {/if}
        {/each}
        {#each ofx?.comptes.filter((c) => !c.euro) ?? [] as c (c.numero)}
          <div class="f">{c.numero || '(sans numéro)'} · {enNombre(c.operations, 'opération')}
            <span class="small muted" data-autre-devise>En {c.devise} : ce compte n'est pas importé, seuls les relevés en euros le sont.</span>
          </div>
        {/each}
      </div>
      {#if comptes?.question}
        <fieldset data-question-principal style="border:0;margin:0;padding:0">
          <legend>{comptes.question.text}</legend>
          {#each comptes.question.candidates as c (c.value)}
            <label class="f check"><input type="radio" name="compte-principal" checked={comptes.question.answer === c.value} onchange={() => { principal = c.value; error = ''; }} /> {c.label}</label>
          {/each}
          <label class="f check"><input type="radio" name="compte-principal" checked={comptes.question.answer === ''} onchange={() => { principal = ''; error = ''; }} /> Aucun</label>
        </fieldset>
      {/if}
    {:else if profile}
      <label class="f">Compte cible
        <select bind:value={profile.accountId}>
          <option value={undefined}>—</option>
          {#each accounts as a (a.id)}<option value={a.id}>{nomEtBanque(a)}</option>{/each}
        </select>
      </label>
    {/if}
    <h3>Aperçu ({parsed.rows.length} opérations lisibles{parsed.errors.length ? `, ${parsed.errors.length} ${ofx ? 'opération' : 'ligne'}${parsed.errors.length > 1 ? 's' : ''} illisible${parsed.errors.length > 1 ? 's' : ''}` : ''})</h3>
    {#if parsed.errors.length}
      <div class="warnings">{#each parsed.errors.slice(0, 5) as e}<div>{ofx ? 'Opération n°' : 'Ligne'} {e.line} : {e.message}</div>{/each}</div>
    {/if}
    {#if ambigu}
      <div class="warnings" data-dates-ambigues>Rien dans le fichier ne permet de choisir entre jour/mois et mois/jour : « {ambigu.texte} » est lu {enLettres(ambigu.lu)}, et non {enLettres(ambigu.autre)}. Vérifiez le champ « Format de date ».</div>
    {/if}
    <div class="card">
      {#each parsed.rows.slice(0, 8) as r (r.line)}
        <div class="row"><div class="label">{r.label}<span class="sub">{shortDate(r.date)}{r.accountKey ? ` · ${r.accountKey}` : ''}{sourceCategoryText(r) ? ` · ${sourceCategoryText(r)}` : ''}</span></div><div class="num">{money(r.amount)}</div></div>
      {/each}
    </div>
    {#if error}<div class="err">{error}</div>{/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit" disabled={parsed.rows.length === 0}>Vérifier les doublons</button>
      <button class="btn" type="button" onclick={reset}>Annuler</button>
    </div>
  </form>
{/if}

{#if step === 'preview' && prep}
  {#if banque}
    <h2>Ce que la banque a donné</h2>
    <CeQueLaBanqueADonne lecture={banque} {remonter} />
    {#if !apercu?.operations.length}<p data-rien-de-nouveau>{bankNothingToImportText(banque.statement)}</p>{/if}
  {/if}
  <div class="stats">
    <div class="stat"><div class="v">{prep.counts.new}</div><div class="k">Nouvelles</div></div>
    <div class="stat"><div class="v">{prep.counts.exact}</div><div class="k">Déjà connues</div></div>
    <div class="stat"><div class="v">{prep.counts.probable}</div><div class="k">Doublons probables</div></div>
    <div class="stat" data-memes-operations><div class="v">{apercu?.resumed ?? 0}</div><div class="k">Même opération</div></div>
    <div class="stat"><div class="v">{prep.counts.unmapped}</div><div class="k">Opérations ignorées</div></div>
    {#if banque}<div class="stat" data-en-attente-en-tout><div class="v">{banque.statement.pending.length}</div><div class="k">En attente</div></div>{/if}
  </div>
  {#if prep.accounts?.created.length || prep.accounts?.main || prep.accounts?.banked}
    <div class="card" data-comptes-a-creer>
      {#if prep.accounts.main}<div class="row"><div class="label">Compte principal</div><div>{createdAccountLabel(prep.accounts.main)}</div></div>{/if}
      {#each prep.accounts.created as a (a.id)}<div class="row"><div class="label">Compte à créer</div><div>{createdAccountLabel(a)}</div></div>{/each}
      {#each prep.accounts.banked ?? [] as a (a.id)}<div class="row" data-banque-a-renseigner><div class="label">Banque de {a.name}, à renseigner</div><div>{a.bank}</div></div>{/each}
    </div>
  {/if}
  {#if prep.unmappedAccounts.length}
    <p class="small muted">Ignoré : {prep.unmappedAccounts.join(', ')}</p>
  {/if}
  {#if prep.counts.probable}
    <h2>Doublons probables</h2>
    <p class="small muted">Même compte, même montant, à trois jours près, libellé proche : rien, dans les relevés, ne permet de savoir s’il s’agit du même paiement ou d’un autre. Toutes ces lignes s’importent. Cochée, une ligne est la même opération que celle qui est déjà là : elle la rapproche, en garde le classement, et le paiement ne compte qu’une fois. Décochée, elle s’importe à part, comme un autre paiement.</p>
    <div class="card">
      {#each apercu?.probables ?? [] as { candidate: c, resembles, similarityPct, same } (c.row.line)}
        <div class="row">
          <label class="label" style="display:flex;gap:8px;align-items:flex-start">
            <input type="checkbox" checked={same} onchange={(e) => memeOperation(c.row.line, (e.target as HTMLInputElement).checked)} />
            <span>{c.row.label}<span class="sub">{shortDate(c.row.date)} · ressemble à « {shownLabel(resembles)} » du {shortDate(resembles.date)} ({similarityPct} %)</span><span class="sub">Même opération</span></span>
          </label>
          <div class="num">{money(c.row.amount)}</div>
        </div>
      {/each}
    </div>
  {/if}
  {#if prep.categories}
    {@const c = prep.categories}
    <form class="edit" data-creer-categories onsubmit={(e) => e.preventDefault()}>
      <label class="f check"><input type="checkbox" checked={creer ?? c.byDefault} onchange={(e) => (creer = (e.target as HTMLInputElement).checked)} /> Créer les catégories du fichier</label>
      {#if c.long}
        <details><summary class="small">{categoriesEtSous(c.created.length, c.subcategories)}</summary>{@render aCreer(c.created)}</details>
      {:else}
        <p class="small" style="margin:0">{categoriesEtSous(c.created.length, c.subcategories)}</p>
        {@render aCreer(c.created)}
      {/if}
      <p class="small muted" style="margin:0">Créer les catégories ne valide aucune opération ; classer d’après le fichier les valide.</p>
    </form>
  {/if}
  {#if !ofx && fichierClasse(profile)}
    <form class="edit" data-classer-fichier onsubmit={(e) => e.preventDefault()}>
      <label class="f check"><input type="checkbox" bind:checked={classer} /> Classer d’après le fichier</label>
      <p class="small muted" style="margin:0">Les catégories, tirelires et virements du fichier classent les opérations que les flux et les automatismes n’ont pas classées, et ces opérations sont verrouillées.</p>
    </form>
  {/if}
  {#if error}<div class="err">{error}</div>{/if}
  <div class="actions">
    {#if !banque || apercu?.operations.length}<button class="btn primary" onclick={doImport} disabled={busy || !aEcrire}>{libelleImporter()}</button>{/if}
    <button class="btn" onclick={() => { if (banque) return reset(); error = ''; step = 'profile'; }}>Retour</button>
  </div>
{/if}

{#if step === 'done' && report}
  <div class="card accent">
    <h2 style="margin-top:0">Import terminé</h2>
    {#if report.mainAccount}<div class="row"><div class="label">Compte principal</div><div>{createdAccountLabel(report.mainAccount)}</div></div>{/if}
    {#each report.createdAccounts ?? [] as a (a.id)}<div class="row" data-compte-cree><div class="label">Compte créé</div><div>{createdAccountLabel(a)}</div></div>{/each}
    {#if soldesASaisir.length}<div class="row" data-soldes-a-saisir><div class="label">Solde initial à saisir : {soldesASaisir.map(createdAccountLabel).join(', ')}</div><button class="btn small" onclick={() => app.go('accounts')}>Ouvrir les comptes</button></div>{/if}
    {#if report.createdCategories}
      {@const sous = report.createdCategories.filter((c) => c.parentId).length}
      <div class="row"><div class="label">Catégories créées</div><div class="num">{report.createdCategories.length - sous}</div></div>
      <div class="row"><div class="label">Sous-catégories créées</div><div class="num">{sous}</div></div>
    {/if}
    <div class="row"><div class="label">Opérations importées</div><div class="num">{report.inserted}</div></div>
    <div class="row" data-rapprochees><div class="label">Dont rapprochées d’une opération déjà là</div><div class="num">{report.resumed}</div></div>
    <div class="row"><div class="label">Virements internes appariés</div><div class="num">{report.transfersPaired}</div></div>
    <div class="row"><div class="label">Virements internes à confirmer</div><div class="num">{report.transferProposals}</div></div>
    <div class="row"><div class="label">Virements avec un compte du foyer à confirmer</div><div class="num">{report.transferAccountProposals}</div></div>
    <!-- Ce qui parle d'une tirelire ou d'un flux prévu ne se dit que s'il y en a, ou si le nombre n'est pas nul (#39). -->
    {#if alive(app.ledger.tirelires).length || report.tirelireTransfers}<div class="row"><div class="label">Virements vers des tirelires reconnus</div><div class="num">{report.tirelireTransfers}</div></div>{/if}
    {#if avecFlux || report.autoMatched}<div class="row"><div class="label">Flux prévus rapprochés automatiquement</div><div class="num">{report.autoMatched}</div>{#if report.autoMatched > 0}<button class="btn small" data-detail-rapproches aria-expanded={detailRapproches} onclick={() => (detailRapproches = !detailRapproches)}>Détails</button>{/if}</div>{/if}
    {#if detailRapproches}
      <ul class="liste-rapproches" data-liste-rapproches>
        {#each report.autoMatchedList as m (m.operationId)}
          <li class="row"><div class="label">{m.label}<span class="sub">{shortDate(m.date)} · rapprochée de « {m.flowName} » prévu le {shortDate(m.expectedDate)}</span></div><div class="num">{money(m.amount)}</div></li>
        {/each}
      </ul>
    {/if}
    {#if avecFlux || report.proposals.length}<div class="row"><div class="label">Rapprochements de flux à confirmer</div><div class="num">{report.proposals.length}</div></div>{/if}
    <div class="row"><div class="label">Classées par un automatisme</div><div class="num">{report.ruled}</div></div>
    {#if report.toValidate !== undefined}<div class="row" data-a-valider><div class="label">Opérations dont la catégorie reste à valider</div><div class="num">{report.toValidate}</div></div>{/if}
    {#if report.classement}
      {@const c = report.classement}
      <div class="row"><div class="label">Classées d’après le fichier</div><div class="num">{c.classified}</div></div>
      <div class="row"><div class="label">Déjà classées comme le fichier</div><div class="num">{c.alreadyClassified}</div></div>
      <div class="row"><div class="label">Virements désignés</div><div class="num">{c.transfersDesignated}</div></div>
      <div class="row"><div class="label">Paires formées</div><div class="num">{c.pairsFormed}</div></div>
    {/if}
  </div>
  {#if report.classement?.unknownNames.length}
    <h2>Noms inconnus</h2>
    <p class="small muted">Le fichier les nomme, l’application ne les a pas, ou plusieurs éléments portent ce nom : rien n’a été classé d’après eux, sauf dans la catégorie du fichier quand seule la sous-catégorie est inconnue.</p>
    <div class="card" data-noms-inconnus>
      {#each report.classement.unknownNames as n (n.kind + n.name)}
        <div class="row"><div class="label">{n.name}<span class="sub">{GENRES[n.kind]}</span></div><div class="num">{n.operations} opération{n.operations > 1 ? 's' : ''}</div></div>
      {/each}
    </div>
  {/if}
  {#if report.classement?.disagreements.length}
    <h2>Désaccords</h2>
    <p class="small muted">Le fichier dit autre chose que ce qu’ont posé les étapes automatiques de l’import, qui l’emportent : ce qu’elles ont posé n’a pas changé, à vous de trancher.</p>
    <div class="card" data-desaccords>
      {#each report.classement.disagreements as d (d.operationId + d.subject)}
        {@const dit = desaccord(d)}
        <div class="row"><div class="label">{d.label}<span class="sub">{shortDate(d.date)} · {d.subject === 'transfer' ? 'virement' : 'ventilation'}</span><span class="sub">Le fichier : {dit.fichier}</span><span class="sub">L’import : {dit.chaine}</span></div><div class="num">{money(d.amount)}</div></div>
      {/each}
    </div>
  {/if}
  <div class="actions">
    <button class="btn primary" onclick={() => app.switchTab('operations')}>Trier les opérations</button>
    <button class="btn" onclick={reset}>Importer un autre fichier</button>
  </div>
{/if}
