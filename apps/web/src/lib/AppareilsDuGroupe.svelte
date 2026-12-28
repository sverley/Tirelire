<script lang="ts">
  /**
   * Les appareils du groupe (#925), ses passkeys (#927) et ses LLM (#926) : la liste, ce que la passkey d'ici y fait, ce qu'un LLM a changé et comment y
   * revenir, radier l'un d'eux, et ce qui reste à couper ou à annoncer.
   */
  import { tick, untrack } from 'svelte';
  import { assistantChanges, enteredThroughMembers, FormatRefused, llmChangeSummary, keyAnnouncementText, memberList, memberName, removalTexts, removeMembers, type AssistantChanges, type MemberView } from '@tirelire/core';
  import { demanderLaPasskey } from './passkey';
  import { app } from './state.svelte';
  import Confirmer from './Confirmer.svelte';
  import LignesChangees from './LignesChangees.svelte';
  import RetourEnArriere from './RetourEnArriere.svelte';
  import { nomsDuProjet } from './enMots';
  import { shortDate } from './format';

  /** `couper` fait partir ce qui attend au relais ; `copier` met un texte dans le presse-papiers et le dit ; `synchroniser` : par le relais, s'il y en a un. */
  let { couper, copier, synchroniser }: { couper: () => Promise<void>; copier: (texte: string, fait: string) => Promise<void>; synchroniser?: (() => Promise<void>) | undefined } = $props();

  const jour = (d: number | Date) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const heure = (ms: number) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const guillemets = (l: readonly { name: string }[]) => l.map((m) => `« ${m.name} »`).join(', ');

  /** Celui que l'on va radier, ceux que l'on radie avec lui, et si l'on en est à confirmer. */
  let cible = $state<string | undefined>(undefined);
  let avecLui = $state<string[]>([]);
  /** Peut-il encore donner l'une des passkeys du groupe (#927) ? Rien n'est répondu d'avance. */
  let porte = $state<'' | 'oui' | 'non'>('');
  let passkeysCochees = $state<string[]>([]);
  let aConfirmer = $state(false);
  let dit = $state('');
  let annonce = $state('');
  /** Les autres jeux où une passkey qui vient d'être radiée fait encore entrer. */
  let ailleurs = $state.raw<Awaited<ReturnType<typeof app.jeuxOuElleEntre>>>([]);
  const membres = $derived(app.groupe.members ?? []);
  const ici = $derived(membres.find((m) => m.here)?.id);
  const estPasskey = (m: { kind: string }) => m.kind === 'passkey';
  const passkeys = $derived(membres.filter(estPasskey));
  const estLlm = (m: { kind: string }) => m.kind === 'assistant';
  /** Un LLM ne radie personne et ne revient sur rien : si cet appareil en est un, la liste ne fait que se lire. */
  const jeSuisUnLlm = $derived(membres.some((m) => m.here && estLlm(m)));
  const peutRadier = $derived(!jeSuisUnLlm && (!app.groupe.standing || app.groupe.standing.status === 'closed'));
  const visee = $derived(membres.find((m) => m.id === cible));
  /** Ceux qu'ont fait entrer celui que l'on radie et les passkeys cochées. D'un appareil, les passkeys se demandent à part. */
  const venusParLui = $derived.by(() => {
    if (!visee) return [];
    const ids = new Set(enteredThroughMembers(app.store, [visee.id, ...retenues]).map((m) => m.id));
    return membres.filter((m) => ids.has(m.id) && !m.here && !estPasskey(m));
  });
  const retenues = $derived(porte === 'oui' ? passkeysCochees : []);
  const avec = $derived(venusParLui.filter((m) => avecLui.includes(m.id)));
  /** Un appareil radié rentrerait sans approbation par une passkey qui reste : celles qu'il a fait entrer se montrent d'abord. */
  const aDemander = $derived.by(() => {
    if (!visee || ((estPasskey(visee) || estLlm(visee)) && !avec.length)) return [];
    const parEux = new Set([visee.id, ...avec.map((m) => m.id)]);
    const reste = passkeys.filter((p) => p.id !== visee.id);
    const siennes = (p: MemberView) => !!p.enteredBy && parEux.has(p.enteredBy.id);
    return [...reste.filter(siennes), ...reste.filter((p) => !siennes(p))];
  });
  const repondu = $derived(!aDemander.length || porte === 'non' || (porte === 'oui' && aDemander.some((p) => passkeysCochees.includes(p.id))));
  const passkeysRadiees = $derived(visee ? [...(estPasskey(visee) ? [visee] : []), ...aDemander.filter((p) => retenues.includes(p.id))] : []);
  const combien = $derived(avec.length + passkeysRadiees.filter((p) => p.id !== cible).length);

  // Demandé depuis un autre écran : radier l'ancienne passkey, une fois la protection refaite.
  $effect(() => {
    const m = app.aRadier === undefined ? undefined : membres.find((x) => x.id === app.aRadier);
    if (m) untrack(() => ((app.aRadier = undefined), viser(m)));
  });

  /** D'où vient ce membre, en mots : qui l'a approuvé, ou la passkey par laquelle il est entré. */
  function origine(m: MemberView): string {
    if (m.started) return 'A commencé le groupe';
    const { id, name } = m.enteredBy ?? { id: '', name: undefined };
    const qui = id === ici ? 'cet appareil' : name ? `« ${name} »` : 'un appareil sans nom';
    if (estPasskey(m)) return m.enteredBy ? `Ajoutée par ${qui}` : 'Ajoutée par un appareil qui n’est plus là';
    const list = memberList(app.store);
    const nature = list?.members.find((x) => x.id === id)?.kind ?? list?.removed.find((x) => x.id === id)?.was?.kind;
    if (nature === 'passkey') return `Entré par la passkey ${name ? `« ${name} »` : 'd’un de vos appareils'}, sans approbation`;
    return m.enteredBy ? `Approuvé par ${qui}` : 'Approuvé par un appareil qui n’est plus là';
  }

  // --- Ce que les LLM ont changé (#926) ---------------------------------------------------------
  const ids = $derived(membres.map((m) => m.id).join());
  /** Ce qui n'a pas été récrit depuis, de chaque LLM encore là ou non : relu quand les données ou le groupe changent. */
  const changements = $derived.by(() => {
    void app.ledger;
    void ids;
    return new Map(assistantChanges(app.store).map((c) => [c.id, c]));
  });
  /** Ceux qui ne sont plus du groupe, et sur qui il reste de quoi revenir. */
  const partis = $derived([...changements.values()].filter((c) => c.gone && c.oldest !== undefined));
  const nommer = $derived(nomsDuProjet(app.ledger));
  /** Le LLM dont le détail est ouvert, et celui sur qui l'on revient. */
  let detail = $state<string | undefined>(undefined);
  let retour = $state.raw<AssistantChanges | undefined>(undefined);
  /** Demandé d'un signal : son détail s'ouvre, et se montre. */
  $effect(() => {
    const id = app.llmAMontrer;
    if (id === undefined) return;
    untrack(() => {
      app.llmAMontrer = undefined;
      detail = id;
      void tick().then(() => document.getElementById(`change-${id}`)?.scrollIntoView({ block: 'start' }));
    });
  });
  const combienDit = (c: AssistantChanges) => {
    const { lines, lastDay } = llmChangeSummary(c);
    return lines ? `${lines} ligne${lines > 1 ? 's' : ''} changée${lines > 1 ? 's' : ''} par lui et pas récrite${lines > 1 ? 's' : ''} depuis, la dernière le ${shortDate(lastDay!)}.` : 'Aucune ligne changée par lui qui n’ait été récrite depuis.';
  };
  function revenir(c: AssistantChanges) {
    renoncer();
    detail = undefined;
    retour = c;
  }
  function radierLeLlm(id: string) {
    const m = membres.find((x) => x.id === id);
    if (m) viser(m);
  }

  function viser(m: MemberView) {
    retour = undefined;
    [cible, avecLui, passkeysCochees, porte, aConfirmer, dit, ailleurs] = [m.id, [], [], '', false, '', []];
  }
  function renoncer() {
    [cible, avecLui, passkeysCochees, porte, aConfirmer] = [undefined, [], [], '', false];
  }
  async function radier() {
    const elles = passkeysRadiees.map(({ id, name }) => ({ id, name }));
    const ids = [...new Set([cible!, ...avec.map((m) => m.id), ...elles.map((p) => p.id)])];
    const natures = new Map(membres.map((m) => [m.id, m.kind]));
    const { removed } = removeMembers(app.store, ids);
    app.lireDates();
    const feminin = elles.length === ids.length;
    const noms = removed.map((m) => `« ${memberName(m.name, natures.get(m.id))} »`).join(', ');
    renoncer();
    dit = `${noms} : radié${feminin ? 'e' : ''}${removed.length > 1 ? 's' : ''}. Vos autres appareils n’ont rien à refaire.`;
    if (elles.length) ailleurs = await app.jeuxOuElleEntre(elles).catch(() => []);
    if (!app.relais) return;
    await couper();
    if (!app.groupe.cuts.length && !feminin) dit += ` La coupure est finie : plus rien de ces données ne ${removed.length > 1 ? 'leur' : 'lui'} est accessible au relais.`;
    // La passkey en mémoire met aussitôt le trousseau hors de portée ; ouvert par le code, cela attend qu'elle soit donnée.
    await app.suivreLaPasskey();
    if (app.passkeys.statut?.waiting.length) dit += ' Ce que le relais garde pour votre passkey changera quand vous la donnerez : voyez ce qui en est dit plus haut.';
  }

  let demandee = $state(false);
  let refus = $state('');
  /** Donner la passkey d'ici, sans verrouiller : ce qui l'attendait se fait. */
  async function donnerLaPasskey() {
    [demandee, refus] = [true, ''];
    try {
      const r = await demanderLaPasskey();
      if ('secret' in r) await app.confirmer({ passkey: r.secret });
      else refus = r.refus === 'sans-secret' ? 'Cette passkey ne donne rien à Tirelire. Essayez-en une autre.' : 'Aucune passkey n’a été donnée : la fenêtre s’est fermée, ou n’a pas abouti.';
    } catch (err) {
      refus = err instanceof Error ? err.message : String(err);
    } finally {
      demandee = false;
    }
  }
  /** Mène aux appareils d'un autre jeu, pour y radier la passkey aussi. */
  async function voirLesAppareils(id: string) {
    if (!(await app.ouvrirJeu(id).catch((err: unknown) => void (dit = String(err instanceof Error ? err.message : err))))) return;
    app.switchTab('more');
    app.go('sync');
  }
  function versLaProtection() {
    app.corriger('settings', undefined, { quoi: 'protection' });
  }
  async function montrerLAnnonce() {
    try {
      annonce = await keyAnnouncementText(app.store);
      await copier(annonce, 'Annonce copiée.');
    } catch (err) {
      dit = err instanceof FormatRefused ? err.message : String(err);
    }
  }
</script>

{#snippet ceQuIlAChange(c: AssistantChanges)}
  {@const nom = memberName(c.name, 'assistant')}
  <div class="actions gestes" id={`change-${c.id}`}>
    {#if c.lines.length}<button class="btn small" aria-expanded={detail === c.id} aria-label={`Ce que ${nom} a changé`} onclick={() => (detail = detail === c.id ? undefined : c.id)}>Ce qu’il a changé</button>{/if}
    {#if peutRadier || c.gone}<button class="btn small" aria-label={`Revenir en arrière sur ${nom}`} onclick={() => revenir(c)}>Revenir en arrière</button>{/if}
    {#if !c.gone && peutRadier}<button class="btn small" aria-label={`Radier ${nom}`} onclick={() => radierLeLlm(c.id)}>Radier</button>{/if}
  </div>
  {#if detail === c.id}
    {#if c.lines.length}
      <LignesChangees lignes={c.lines.map(({ before, now, day, ...l }) => ({ ...l, avant: before, apres: now, jour: day }))} {nommer} />
    {:else}<p class="small" role="status">Rien de ce qu’il a changé n’est resté tel quel : tout a été récrit depuis, ou défait.</p>{/if}
  {/if}
{/snippet}

<div class="card">
  {#if jeSuisUnLlm}<p class="small" style="margin-top:0" role="status"><strong>Cet appareil est entré ici comme un LLM</strong> : il lit et modifie ces données, mais n’invite ni ne radie personne. S’il est à vous, radiez-le depuis un autre appareil, puis invitez-le par « Inviter un autre appareil ».</p>{/if}
  <ul class="liste">
    {#each app.groupe.members ?? [] as m (m.id)}
      <li>
        <div class="qui">
          <strong>{m.name}</strong>{m.here ? ' · cet appareil' : ''}{estPasskey(m) ? ' · une passkey' : estLlm(m) ? ' · un LLM' : m.kind === 'appareil' ? '' : ' · autre chose qu’un appareil'}{m.id === app.passkeys.ici ? ' · celle de cet appareil' : app.passkeys.anciennes.includes(m.id) ? ' · d’une protection d’avant de cet appareil' : ''}
          <div class="small muted">
            {origine(m)}, le {jour(new Date(`${m.enteredOn}T12:00:00`))}.
            {#if !m.here && !estPasskey(m)}{m.lastSeen === undefined ? 'Pas encore vu d’ici.' : `Vu d’ici le ${jour(m.lastSeen)} à ${heure(m.lastSeen)}.`}{/if}
            {#if changements.has(m.id)}<div>{combienDit(changements.get(m.id)!)}</div>{/if}
          </div>
          {#if changements.has(m.id)}{@render ceQuIlAChange(changements.get(m.id)!)}{/if}
        </div>
        {#if !m.here && peutRadier && !estLlm(m)}<button class="btn small" aria-label={`Radier ${m.name}`} onclick={() => viser(m)}>Radier</button>{/if}
      </li>
    {/each}
  </ul>
  <p class="small muted" style="margin-bottom:0">« Vu d’ici » ne dit que ce que cet appareil a vu : un autre peut s’être synchronisé sans lui. Un appareil{membres.some(estLlm) ? ' ou un LLM' : ''} qui ne sert plus reste dans la liste jusqu’à ce que vous le radiiez.</p>
</div>

{#if partis.length}
  <section class="card" aria-label="LLM qui ne sont plus du groupe">
    <p class="small" style="margin-top:0"><strong>Ils ne sont plus du groupe, et l’on peut encore revenir sur ce qu’ils ont changé.</strong></p>
    <ul class="liste">
      {#each partis as c (c.id)}
        <li>
          <div class="qui">
            <strong>{memberName(c.name, 'assistant')}</strong> · un LLM, plus dans le groupe
            <div class="small muted">{combienDit(c)}</div>
            {@render ceQuIlAChange(c)}
          </div>
        </li>
      {/each}
    </ul>
  </section>
{/if}
{#if retour}
  {@const r = retour}
  {#key r.id}<RetourEnArriere de={r} radier={peutRadier && membres.some((m) => m.id === r.id) ? () => radierLeLlm(r.id) : undefined} {synchroniser} fermer={() => (retour = undefined)} />{/key}
{/if}

{#if !app.groupe.standing && app.parPasskey}
  {@const p = app.passkeys}
  {#if p.radiee}
    <div class="card" data-passkey="radiee">
      <p class="small" style="margin-top:0"><strong>La passkey de cet appareil a été radiée de ces données.</strong> Elle ouvre toujours cet appareil et ses fichiers, mais ne fait plus entrer d’appareil neuf. Pour en avoir une neuve, refaites la protection de cet appareil.</p>
      <div class="actions" style="margin-bottom:0"><button class="btn small" onclick={versLaProtection}>Voir la protection</button></div>
    </div>
  {:else if !app.relais}
    {#if app.sansRelais && p.statut?.member}
      <div class="card" data-passkey="arretee"><p class="small" style="margin:0">Ces données ne passent plus par un relais : votre passkey n’y fera plus entrer d’appareil neuf. Ce que le relais garde encore s’efface en 90 jours au plus.</p></div>
    {/if}
  {:else if p.statut?.upToDate}
    <div class="card" data-passkey="prete">
      <p class="small" style="margin:0"><strong>Avec votre passkey, un appareil neuf retrouve ces données</strong> par le relais, sans approbation. Qui a cette passkey le peut aussi. Ce n’est pas une sauvegarde : le relais ne garde rien plus de 90 jours.</p>
    </div>
  {:else}
    <div class="card" data-passkey="attend">
      {#if app.passkeyTenue && !p.statut?.waiting.includes('sync')}
        <p class="small" style="margin:0" role="status">Le relais n’a pas encore de quoi faire retrouver ces données par votre passkey : cela se fait dès qu’il répond, à la prochaine synchronisation.</p>
      {:else}
        <p class="small" style="margin-top:0">{p.statut?.member ? p.statut.text : 'Votre passkey ne fait pas encore entrer d’appareil neuf dans ces données : elle n’a pas été donnée ici depuis qu’elles passent par un relais.'} Pour cela, ouvrez Tirelire une fois avec elle, ou donnez-la maintenant.</p>
        {#if refus}<p class="err" role="alert">{refus}</p>{/if}
        <div class="actions" style="margin-bottom:0"><button class="btn small" onclick={donnerLaPasskey} disabled={demandee}>Donner ma passkey</button></div>
      {/if}
    </div>
  {/if}
{/if}

{#if visee}
  <section class="card warn" aria-label={`Radier ${visee.name}`}>
    <p style="margin-top:0"><strong>Radier « {visee.name} » ?</strong>{app.nomDuJeu ? ` Cela ne vaut que pour le jeu de données « ${app.nomDuJeu} ».` : ''}</p>
    <ul class="small">{#each removalTexts(visee) as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
    {#if passkeysRadiees.some((p) => p.id === app.passkeys.ici)}
      <p class="small"><strong>{estPasskey(visee) ? 'C’est' : 'Vous radiez aussi'} la passkey de cet appareil.</strong> Elle l’ouvrira toujours, mais n’y fera plus entrer d’appareil neuf. Refaire la protection, dans Réglages, en donne une neuve.</p>
    {/if}
    {#if aDemander.length}
      <fieldset disabled={aConfirmer}>
        <legend class="small"><strong>{estPasskey(visee) || avec.length ? 'L’un de ces appareils' : 'Cet appareil'} peut-il encore donner {aDemander.length > 1 ? 'l’une de ces passkeys' : 'cette passkey'} ?</strong> Par lui-même, ou par le gestionnaire de mots de passe où il est connecté. Avec elle, il rentrerait sans que personne l’approuve.</legend>
        {#if porte !== 'oui'}<p class="small" style="overflow-wrap:anywhere">{guillemets(aDemander)}</p>{/if}
        <label class="case"><input type="radio" name="porte" value="oui" bind:group={porte} /> Oui, ou je ne sais pas</label>
        {#if porte === 'oui'}
          <p class="small">Cochez celles à radier du même geste :</p>
          {#each aDemander as p (p.id)}
            <label class="case"><input type="checkbox" value={p.id} bind:group={passkeysCochees} /> <span>{p.name}{p.id === app.passkeys.ici ? ' · celle de cet appareil' : ''}{p.enteredBy?.id === visee.id ? ' · ajoutée par lui' : ''}</span></label>
          {/each}
        {/if}
        <label class="case"><input type="radio" name="porte" value="non" bind:group={porte} /> Non</label>
      </fieldset>
    {/if}
    {#if venusParLui.length}
      <fieldset disabled={aConfirmer}>
        <legend class="small">{estPasskey(visee) ? 'Elle a fait entrer des appareils, qui restent. Cochez ceux qui sont à radier avec elle :' : 'Il a fait entrer d’autres appareils, qui restent. Cochez ceux qui sont à radier avec lui :'}</legend>
        {#each venusParLui as m (m.id)}
          <label class="case"><input type="checkbox" value={m.id} bind:group={avecLui} /> <span>{m.name}</span></label>
        {/each}
      </fieldset>
    {/if}
    {#if aConfirmer}
      <Confirmer quoi={`Radier « ${visee.name} »${combien ? ` et ${combien} autre${combien > 1 ? 's' : ''}` : ''}.`} faire={radier} {renoncer} />
    {:else}
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={() => (aConfirmer = true)} disabled={!repondu}>{estPasskey(visee) && !combien ? 'Radier cette passkey' : estLlm(visee) && !combien ? 'Radier ce LLM' : combien ? (avec.length && !passkeysRadiees.length ? 'Radier ces appareils' : 'Tout radier') : 'Radier cet appareil'}</button>
        <button class="btn" onclick={renoncer}>Renoncer</button>
      </div>
      {#if !repondu}<p class="small muted" style="margin-bottom:0">{porte === 'oui' ? 'Cochez au moins une passkey, ou répondez « Non ».' : 'Répondez d’abord à la question.'}</p>{/if}
    {/if}
  </section>
{/if}
{#if dit}<p class="small" role="status" style="overflow-wrap:anywhere">{dit}</p>{/if}
{#if ailleurs.length}
  <section class="card warn" aria-label="Vos autres jeux de données">
    <p class="small" style="margin-top:0"><strong>Cela ne vaut que pour ce jeu de données.</strong> La passkey radiée fait encore entrer dans {ailleurs.length > 1 ? 'd’autres' : 'un autre'} : radiez-la là aussi.</p>
    <div class="actions" style="margin-bottom:0">{#each ailleurs as { jeu } (jeu.id)}<button class="btn small" onclick={() => voirLesAppareils(jeu.id)}>Ouvrir « {jeu.nom} »</button>{/each}</div>
  </section>
{/if}
{#each new Set(app.groupe.cuts.map((c) => c.text)) as dit}<div class="card warn" role="status"><p class="small" style="margin:0;overflow-wrap:anywhere">{dit}</p></div>{/each}
{#if app.groupe.cuts.length && !app.relais}<p class="small">Aucun relais n’est en service : elle attend que vous en activiez un, dans « Relais », ci-dessous.</p>{/if}
{#snippet lAnnonce()}
    <p class="small" style="margin-top:0">{app.relais ? 'Un appareil qui ne passe pas par le relais' : 'Chacun de vos appareils'} apprendra la radiation à son prochain échange avec un appareil qui la sait. Pour ne pas l’attendre, copiez cette annonce et collez-la dans son écran Synchronisation. Seuls les appareils du groupe peuvent la lire.</p>
    {#if annonce}<label class="f">Annonce (texte) <textarea readonly rows="3" style="width:100%" value={annonce} onfocus={(e) => e.currentTarget.select()}></textarea></label>{/if}
    <div class="actions" style="margin-bottom:0"><button class="btn" onclick={montrerLAnnonce}>Copier l’annonce</button></div>
{/snippet}
{#if app.groupe.announceable}
  <div class="card">
    {#if app.relais}<details><summary class="small">Prévenir un appareil qui ne passe pas par le relais</summary>{@render lAnnonce()}</details>{:else}{@render lAnnonce()}{/if}
  </div>
{/if}

<style>
  .liste { list-style: none; margin: 0; padding: 0; }
  .liste li { display: flex; gap: 10px; align-items: flex-start; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--line, #ddd); }
  .qui { min-width: 0; flex: 1 1 auto; overflow-wrap: anywhere; }
  .liste li > .btn { flex: none; }
  .gestes { margin: 8px 0 0; scroll-margin-top: 80px; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  summary::before { content: '▸'; margin-right: 8px; }
  details[open] > summary::before { content: '▾'; }
  fieldset { border: 0; margin: 0 0 12px; padding: 0; min-width: 0; }
  .case { display: flex; align-items: center; gap: 8px; min-height: 44px; overflow-wrap: anywhere; }
</style>
