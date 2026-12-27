<script lang="ts">
  /** Les appareils du groupe (#925) : la liste, radier l'un d'eux, et ce qui reste à couper ou à annoncer. */
  import { enteredThroughMembers, FormatRefused, keyAnnouncementText, removalTexts, removeMembers, type MemberView } from '@tirelire/core';
  import { app } from './state.svelte';
  import Confirmer from './Confirmer.svelte';

  /** `couper` fait partir ce qui attend au relais ; `copier` met un texte dans le presse-papiers et le dit. */
  let { couper, copier }: { couper: () => Promise<void>; copier: (texte: string, fait: string) => Promise<void> } = $props();

  const jour = (d: number | Date) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const heure = (ms: number) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const NATURES: Record<string, string> = { passkey: 'une passkey' };

  /** Celui que l'on va radier, ceux qu'il a fait entrer et que l'on radie avec lui, et si l'on en est à confirmer. */
  let cible = $state<string | undefined>(undefined);
  let avecLui = $state<string[]>([]);
  let aConfirmer = $state(false);
  let dit = $state('');
  let annonce = $state('');
  const ici = $derived(app.groupe.members?.find((m) => m.here)?.id);
  const peutRadier = $derived(!app.groupe.standing || app.groupe.standing.status === 'closed');
  const visee = $derived(app.groupe.members?.find((m) => m.id === cible));
  const venusParLui = $derived.by(() => {
    if (!visee) return [];
    const ids = new Set(enteredThroughMembers(app.store, [visee.id]).map((m) => m.id));
    return (app.groupe.members ?? []).filter((m) => ids.has(m.id) && !m.here);
  });

  function viser(m: MemberView) {
    [cible, avecLui, aConfirmer, dit] = [m.id, [], false, ''];
  }
  function renoncer() {
    [cible, avecLui, aConfirmer] = [undefined, [], false];
  }
  async function radier() {
    const ids = [cible!, ...venusParLui.filter((m) => avecLui.includes(m.id)).map((m) => m.id)];
    const { removed } = removeMembers(app.store, ids);
    app.lireDates();
    const noms = removed.map((m) => `« ${m.name || 'un appareil sans nom'} »`).join(', ');
    renoncer();
    dit = `${noms} : radié${removed.length > 1 ? 's' : ''}. Vos autres appareils n’ont rien à refaire.`;
    if (!app.relais) return;
    await couper();
    if (!app.groupe.cuts.length) dit += ' La coupure est finie : plus rien de ces données ne lui est accessible au relais.';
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

<div class="card">
  <ul class="liste">
    {#each app.groupe.members ?? [] as m (m.id)}
      <li>
        <div class="qui">
          <strong>{m.name}</strong>{m.here ? ' · cet appareil' : ''}{m.kind === 'appareil' ? '' : ` · ${NATURES[m.kind] ?? 'autre chose qu’un appareil'}`}
          <div class="small muted">
            {m.started ? 'A commencé le groupe' : m.enteredBy ? `Approuvé par ${m.enteredBy.id === ici ? 'cet appareil' : m.enteredBy.name ? `« ${m.enteredBy.name} »` : 'un appareil sans nom'}` : 'Approuvé par un appareil qui n’est plus là'}, le {jour(new Date(`${m.enteredOn}T12:00:00`))}.
            {#if !m.here}{m.lastSeen === undefined ? 'Pas encore vu d’ici.' : `Vu d’ici le ${jour(m.lastSeen)} à ${heure(m.lastSeen)}.`}{/if}
          </div>
        </div>
        {#if !m.here && peutRadier}<button class="btn small" aria-label={`Radier ${m.name}`} onclick={() => viser(m)}>Radier</button>{/if}
      </li>
    {/each}
  </ul>
  <p class="small muted" style="margin-bottom:0">« Vu d’ici » ne dit que ce que cet appareil a vu : un autre peut s’être synchronisé sans lui. Un appareil qui ne sert plus reste dans la liste jusqu’à ce que vous le radiiez.</p>
</div>

{#if visee}
  <section class="card warn" aria-label={`Radier ${visee.name}`}>
    <p style="margin-top:0"><strong>Radier « {visee.name} » ?</strong>{app.nomDuJeu ? ` Cela ne vaut que pour le jeu de données « ${app.nomDuJeu} ».` : ''}</p>
    <ul class="small">{#each removalTexts(visee) as ligne (ligne)}<li>{ligne}</li>{/each}</ul>
    {#if venusParLui.length}
      <fieldset disabled={aConfirmer}>
        <legend class="small">Il a fait entrer d’autres appareils, qui restent. Cochez ceux qui sont à radier avec lui :</legend>
        {#each venusParLui as m (m.id)}
          <label class="case"><input type="checkbox" value={m.id} bind:group={avecLui} /> {m.name}</label>
        {/each}
      </fieldset>
    {/if}
    {#if aConfirmer}
      <Confirmer quoi={`Radier « ${visee.name} »${avecLui.length ? ` et ${avecLui.length} autre${avecLui.length > 1 ? 's' : ''}` : ''}.`} faire={radier} {renoncer} />
    {:else}
      <div class="actions" style="margin-bottom:0">
        <button class="btn primary" onclick={() => (aConfirmer = true)}>{avecLui.length ? 'Radier ces appareils' : 'Radier cet appareil'}</button>
        <button class="btn" onclick={renoncer}>Renoncer</button>
      </div>
    {/if}
  </section>
{/if}
{#if dit}<p class="small" role="status">{dit}</p>{/if}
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
  .qui { min-width: 0; overflow-wrap: anywhere; }
  .liste .btn { flex: none; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  fieldset { border: 0; margin: 0 0 12px; padding: 0; min-width: 0; }
  .case { display: flex; align-items: center; gap: 8px; min-height: 44px; overflow-wrap: anywhere; }
</style>
