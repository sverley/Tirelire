<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { money, shortDate } from '../lib/format';
  import {
    alive,
    decodeBytes,
    lireOctetsOfx,
    matchAccountByNumber,
    newProfileFromRows,
    normalizeAccountNumber,
    parseCsv,
    parseRows,
    prepareImport,
    prepareOfxImport,
    runPipeline,
    todayISO,
    addDays,
    type ImportCandidate,
    type ImportProfile,
    type ImportPreparation,
    type OfxLecture,
    type ParseResult,
    type PipelineReport,
  } from '@tirelire/core';

  type Step = 'file' | 'profile' | 'preview' | 'done';
  let step = $state<Step>('file');
  let fileName = $state('');
  let rows = $state<string[][]>([]);
  let profile = $state<ImportProfile | undefined>(undefined);
  // Un fichier OFX : lu tel quel, sans profil (rien du fichier ne se décrit) ; ses comptes se rattachent par leur numéro.
  let ofx = $state<OfxLecture | undefined>(undefined);
  let ofxComptes = $state<Record<string, string>>({}); // numéro de compte du fichier → compte de l'application ('' = ignorer)
  let isNewProfile = $state(false);
  let parsed = $state<ParseResult | undefined>(undefined);
  let prep = $state<ImportPreparation | undefined>(undefined);
  let decisions = $state<Record<number, boolean>>({}); // ligne → importer malgré doublon probable
  let rememberNumber = $state<Record<string, boolean>>({}); // valeur de la colonne compte → mémoriser sur le compte choisi
  let detailRapproches = $state(false);
  let report = $state<(PipelineReport & { inserted: number }) | undefined>(undefined);
  let error = $state('');
  let busy = $state(false);

  const accounts = $derived(alive(app.ledger.accounts));
  const profiles = $derived(alive(app.ledger.importProfiles));
  const headers = $derived(profile ? (rows[profile.headerRow] ?? []).map((h) => h.trim()) : []);
  const accountKeys = $derived(parsed ? [...new Set(parsed.rows.map((r) => r.accountKey).filter((k): k is string => k !== undefined))] : []);

  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    error = '';
    busy = true;
    try {
      fileName = file.name;
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Le contenu décide, pas l'extension : un OFX se lit directement, sans rien décrire.
      const lecture = lireOctetsOfx(bytes);
      if (lecture) {
        if (lecture.comptes.length === 0) throw new Error('Ce fichier est un OFX sans relevé de compte lisible : aucune opération n’est importée.');
        ofx = lecture;
        profile = undefined;
        isNewProfile = false;
        parsed = { rows: lecture.rows, errors: lecture.errors, headers: [] };
        ofxComptes = {};
        rememberNumber = {};
        rattacherLesComptes();
        step = 'profile';
        return;
      }
      ofx = undefined;
      if (/\.xlsx?$/i.test(file.name)) {
        const XLSX = await import('xlsx');
        const wb = XLSX.read(bytes, { type: 'array', cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]!]!;
        rows = (XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }) as unknown[][]).map((r) => r.map((c) => String(c ?? '')));
      } else {
        rows = parseCsv(decodeBytes(bytes));
      }
      if (rows.length < 2) throw new Error('Fichier vide ou illisible.');
      // Profil : celui dont les colonnes existent dans ce fichier, sinon un nouveau.
      const hdrGuess = newProfileFromRows(app.newId(), file.name.replace(/\.[^.]+$/, ''), rows);
      const hdrs = (rows[hdrGuess.headerRow] ?? []).map((h) => h.trim());
      const known = profiles.find((p) => [p.columns.date, p.columns.label].every((c) => hdrs.includes(c)));
      if (known) {
        profile = structuredClone($state.snapshot(known));
        isNewProfile = false;
      } else {
        profile = hdrGuess;
        isNewProfile = true;
      }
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
    parsed = parseRows(rows, profile);
    for (const k of accountKeys) {
      if (k in profile.accountMap) continue;
      // Numéro de compte déjà mémorisé sur un compte : proposer la correspondance tout de suite,
      // y compris avec un profil qu'on découvre (nouveau fichier, nouvelle source).
      const match = matchAccountByNumber(accounts, k);
      profile.accountMap[k] = match?.id ?? '';
      rememberNumber[k] = true;
    }
  }

  /** Les comptes du fichier OFX : celui qui porte déjà ce numéro est proposé tout de suite, les autres sont ignorés jusqu'au choix. */
  function rattacherLesComptes() {
    if (!ofx) return;
    for (const c of ofx.comptes) {
      if (!c.euro) continue; // une autre devise ne se rattache à aucun compte
      ofxComptes[c.numero] = matchAccountByNumber(accounts, c.numero)?.id ?? '';
      rememberNumber[c.numero] = true;
    }
  }

  /** Le compte choisi pour cette valeur n'a pas encore ce numéro mémorisé exactement. */
  function needsRemember(accountId: string, key: string): boolean {
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc || !key.trim()) return false;
    if (!acc.accountNumber) return true;
    return normalizeAccountNumber(acc.accountNumber) !== normalizeAccountNumber(key);
  }

  function toPreview() {
    if (!parsed) return;
    error = '';
    if (ofx) {
      prep = prepareOfxImport(app.ledger, ofx, $state.snapshot(ofxComptes));
      decisions = {};
      for (const c of prep.candidates) if (c.probable) decisions[c.row.line] = (c.similarity ?? 0) < 0.5;
      step = 'preview';
      return;
    }
    if (!profile) return;
    // Retirer les comptes « ignorés » (valeur vide) : on les laisse non mappés, l'import les saute.
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(profile.accountMap)) if (v) cleaned[k] = v;
    const p = { ...profile, accountMap: cleaned };
    if (!p.columns.account && !p.accountId) return void (error = 'Choisissez le compte cible.');
    prep = prepareImport(app.ledger, parsed.rows, p);
    decisions = {};
    for (const c of prep.candidates) if (c.probable) decisions[c.row.line] = (c.similarity ?? 0) < 0.5;
    step = 'preview';
  }

  function toImport(c: ImportCandidate): boolean {
    if (c.exact) return false;
    if (c.probable) return decisions[c.row.line] === true;
    return true;
  }

  function doImport() {
    if (!prep || !(profile || ofx)) return;
    busy = true;
    try {
      const ops = prep.candidates.filter(toImport).map((c) => c.operation);
      // Enregistrer le profil d'un CSV (avec la correspondance des comptes), les numéros à mémoriser,
      // puis les opérations, puis la chaîne automatique. Un OFX n'a pas de profil.
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(ofx ? ofxComptes : profile!.accountMap)) if (v) cleaned[k] = v;
      if (!ofx) app.store.upsert('importProfiles', { ...$state.snapshot(profile!), accountMap: cleaned });
      for (const [k, accId] of Object.entries(cleaned)) {
        if (!rememberNumber[k] || !needsRemember(accId, k)) continue;
        const acc = accounts.find((a) => a.id === accId);
        if (acc) app.store.upsert('accounts', { ...acc, accountNumber: k.trim() });
      }
      for (const o of ops) app.store.upsert('operations', o);
      app.reload();
      const dates = ops.map((o) => o.date).sort();
      const from = dates[0] ?? todayISO();
      const to = addDays(dates[dates.length - 1] ?? todayISO(), 1);
      const r = runPipeline(app.ledger, from, to, (p) => app.applyPatchQuiet(p));
      detailRapproches = false;
      report = { ...r, inserted: ops.length };
      step = 'done';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  function reset() {
    step = 'file';
    rows = [];
    profile = undefined;
    ofx = undefined;
    ofxComptes = {};
    parsed = undefined;
    prep = undefined;
    report = undefined;
    detailRapproches = false;
    error = '';
    rememberNumber = {};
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
  ];
</script>

<h1>Import d'un relevé</h1>

{#if step === 'file'}
  <!-- Ce que l'import apporte, avant comment il se fait (#321) : un enrichissement, jamais un
       préalable du budget (D57, I3) ; pour qui ne veut que classer ses dépenses, l'usage même (U5). -->
  <div data-apport-import>
    <p>Importer un relevé de votre banque vous permet :</p>
    <ul>
      <li>de rapprocher vos opérations réelles d'un budget déjà construit ;</li>
      <li>de reconstruire un budget à partir de votre historique ;</li>
      <li>ou, sans budget ni tirelire, de classer et d'analyser vos dépenses par catégorie.</li>
    </ul>
    <p>Votre budget, lui, n'en a pas besoin : il se construit et se lit sans aucun import.</p>
  </div>
  <p class="muted small">CSV, Excel ou OFX exporté de la banque ou de Linxo : le relevé du compte principal, celui par lequel tout transite. Le fichier est lu sur cet appareil et n'est envoyé nulle part. Un fichier OFX se lit tel quel, sans rien décrire ; pour un CSV ou un Excel, un profil (colonnes, formats, correspondance des comptes) est mémorisé par type de fichier.</p>
  <label class="btn primary">Choisir un fichier… <input type="file" accept=".csv,.txt,.tsv,.xlsx,.xls,.ofx,.qfx,text/csv" onchange={onFile} hidden /></label>
  {#if busy}<p class="muted">Lecture…</p>{/if}
  {#if error}<div class="err">{error}</div>{/if}
  {#if profiles.length}
    <h2>Profils enregistrés</h2>
    <div class="card">
      {#each profiles as p (p.id)}
        <div class="row">
          <div class="label">{p.name}<span class="sub">{p.source} · {Object.keys(p.accountMap).length} compte(s) mappé(s)</span></div>
          <button class="btn small danger" onclick={() => { if (confirm(`Supprimer le profil « ${p.name} » ?`)) app.remove('importProfiles', p.id); }}>×</button>
        </div>
      {/each}
    </div>
  {/if}
{/if}

{#if step === 'profile' && parsed && (profile || ofx)}
  <p class="muted small">{fileName} · {ofx ? `fichier OFX · ${ofx.comptes.length} compte(s)` : `${rows.length} lignes lues · profil ${isNewProfile ? 'nouveau (détecté)' : 'existant'}`}.</p>
  <form class="edit" onsubmit={(e) => { e.preventDefault(); toPreview(); }}>
    {#if ofx}
      <h3>Comptes</h3>
      <p class="small muted">Les comptes du fichier : choisissez où ranger les opérations de chacun, ou laissez « — ignorer » pour ne pas les importer.</p>
      <div class="grid">
        {#each ofx.comptes as c (c.numero)}
          {#if c.euro}
            <label class="f">{c.numero || '(sans numéro)'} · {c.operations} opération(s)
              <select bind:value={ofxComptes[c.numero]}>
                <option value="">— ignorer</option>
                {#each accounts as a}<option value={a.id}>{a.name}</option>{/each}
              </select>
            </label>
            {#if ofxComptes[c.numero] && needsRemember(ofxComptes[c.numero]!, c.numero)}
              <label class="f check" style="align-self:end">
                <input type="checkbox" bind:checked={rememberNumber[c.numero]} />
                Mémoriser « {c.numero} » comme numéro de {accounts.find((a) => a.id === ofxComptes[c.numero])?.name}
              </label>
            {/if}
          {:else}
            <div class="f">{c.numero || '(sans numéro)'} · {c.operations} opération(s)
              <span class="small muted" data-autre-devise>En {c.devise} : ce compte n'est pas importé, seuls les relevés en euros le sont.</span>
            </div>
          {/if}
        {/each}
      </div>
    {:else if profile}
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
            <select value={profile.columns[key] ?? ''} onchange={(e) => { const v = (e.target as HTMLSelectElement).value; if (v) profile!.columns[key] = v; else delete profile!.columns[key]; reparse(); }}>
              <option value="">—</option>
              {#each headers as h}<option value={h}>{h}</option>{/each}
            </select>
          </label>
        {/each}
        {#if profile.columns.debit || profile.columns.credit}
          <label class="f check"><input type="checkbox" bind:checked={profile.debitPositive} onchange={reparse} /> Le débit est écrit en positif</label>
        {/if}
      </div>
      <h3>Comptes</h3>
      {#if profile.columns.account}
        <p class="small muted">Valeurs trouvées dans la colonne compte ; laissez vide pour ignorer un compte.</p>
        <div class="grid">
          {#each accountKeys as k (k)}
            <label class="f">{k}
              <select bind:value={profile.accountMap[k]}>
                <option value="">— ignorer</option>
                {#each accounts as a}<option value={a.id}>{a.name}</option>{/each}
              </select>
            </label>
            {#if profile.accountMap[k] && needsRemember(profile.accountMap[k], k)}
              <label class="f check" style="align-self:end">
                <input type="checkbox" bind:checked={rememberNumber[k]} />
                Mémoriser « {k} » comme numéro de {accounts.find((a) => a.id === profile!.accountMap[k])?.name}
              </label>
            {/if}
          {/each}
        </div>
      {:else}
        <label class="f">Compte cible
          <select bind:value={profile.accountId}>
            <option value={undefined}>—</option>
            {#each accounts as a}<option value={a.id}>{a.name}</option>{/each}
          </select>
        </label>
      {/if}
    {/if}
    <h3>Aperçu ({parsed.rows.length} opérations lisibles{parsed.errors.length ? `, ${parsed.errors.length} ${ofx ? 'opérations' : 'lignes'} illisibles` : ''})</h3>
    {#if parsed.errors.length}
      <div class="warnings">{#each parsed.errors.slice(0, 5) as e}<div>{ofx ? 'Opération n°' : 'Ligne'} {e.line} : {e.message}</div>{/each}</div>
    {/if}
    <div class="card">
      {#each parsed.rows.slice(0, 8) as r (r.line)}
        <div class="row"><div class="label">{r.label}<span class="sub">{shortDate(r.date)}{r.accountKey ? ` · ${r.accountKey}` : ''}{r.suggestedCategory ? ` · ${r.suggestedCategory}` : ''}</span></div><div class="num">{money(r.amount)}</div></div>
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
  <div class="stats">
    <div class="stat"><div class="v">{prep.counts.new}</div><div class="k">Nouvelles</div></div>
    <div class="stat"><div class="v">{prep.counts.exact}</div><div class="k">Déjà connues</div></div>
    <div class="stat"><div class="v">{prep.counts.probable}</div><div class="k">Doublons probables</div></div>
    <div class="stat"><div class="v">{prep.counts.unmapped}</div><div class="k">Comptes ignorés</div></div>
  </div>
  {#if prep.unmappedAccounts.length}
    <p class="small muted">Ignoré : {prep.unmappedAccounts.join(', ')}</p>
  {/if}
  {#if prep.counts.probable}
    <h2>Doublons probables</h2>
    <p class="small muted">Même compte, même montant, à trois jours près, libellé proche. Cochez celles qui sont bien de nouvelles opérations.</p>
    <div class="card">
      {#each prep.candidates.filter((c) => c.probable) as c (c.row.line)}
        <div class="row">
          <label class="label" style="display:flex;gap:8px;align-items:flex-start">
            <input type="checkbox" bind:checked={decisions[c.row.line]} />
            <span>{c.row.label}<span class="sub">{shortDate(c.row.date)} · ressemble à « {c.probable!.label} » du {shortDate(c.probable!.date)} ({Math.round((c.similarity ?? 0) * 100)} %)</span></span>
          </label>
          <div class="num">{money(c.row.amount)}</div>
        </div>
      {/each}
    </div>
  {/if}
  {#if error}<div class="err">{error}</div>{/if}
  <div class="actions">
    <button class="btn primary" onclick={doImport} disabled={busy || prep.candidates.filter(toImport).length === 0}>Importer {prep.candidates.filter(toImport).length} opérations</button>
    <button class="btn" onclick={() => (step = 'profile')}>Retour</button>
  </div>
{/if}

{#if step === 'done' && report}
  <div class="card accent">
    <h2 style="margin-top:0">Import terminé</h2>
    <div class="row"><div class="label">Opérations importées</div><div class="num">{report.inserted}</div></div>
    <div class="row"><div class="label">Virements internes appariés</div><div class="num">{report.transfersPaired}</div></div>
    <div class="row"><div class="label">Virements internes à confirmer</div><div class="num">{report.transferProposals}</div></div>
    <div class="row"><div class="label">Virements avec un compte du foyer à confirmer</div><div class="num">{report.transferAccountProposals}</div></div>
    <div class="row"><div class="label">Virements vers des tirelires reconnus</div><div class="num">{report.tirelireTransfers}</div></div>
    <div class="row"><div class="label">Flux prévus rapprochés automatiquement</div><div class="num">{report.autoMatched}</div>{#if report.autoMatched > 0}<button class="btn small" data-detail-rapproches aria-expanded={detailRapproches} onclick={() => (detailRapproches = !detailRapproches)}>Détails</button>{/if}</div>
    {#if detailRapproches}
      <ul class="liste-rapproches" data-liste-rapproches>
        {#each report.autoMatchedList as m (m.operationId)}
          <li class="row"><div class="label">{m.label}<span class="sub">{shortDate(m.date)} · rapprochée de « {m.flowName} » prévu le {shortDate(m.expectedDate)}</span></div><div class="num">{money(m.amount)}</div></li>
        {/each}
      </ul>
    {/if}
    <div class="row"><div class="label">Rapprochements de flux à confirmer</div><div class="num">{report.proposals.length}</div></div>
    <div class="row"><div class="label">Classées par un automatisme</div><div class="num">{report.ruled}</div></div>
  </div>
  <div class="actions">
    <button class="btn primary" onclick={() => app.switchTab('operations')}>Trier les opérations</button>
    <button class="btn" onclick={reset}>Importer un autre fichier</button>
  </div>
{/if}
