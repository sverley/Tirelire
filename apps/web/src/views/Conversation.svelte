<script lang="ts">
  /**
   * La conversation avec le copilote (D103, #616) : écrire, voir ce qu'il lit et répond, répondre à ce qu'il
   * propose. Tout ce qui vient de lui s'affiche comme du texte : rien n'en est interprété, ni chargé (I7).
   */
  import { tick } from 'svelte';
  import { copilotExchangeText, copilotService } from '@tirelire/core';
  import { app } from '../lib/state.svelte';
  import { shortDate } from '../lib/format';
  import { ECHANGES_MAX, type Echec, type Lecture, type Tour } from '../lib/conversation.svelte';
  import PropositionDuCopilote from '../lib/PropositionDuCopilote.svelte';
  import RenduTelQuel from '../lib/RenduTelQuel.svelte';

  const c = app.conversation;
  const service = $derived(app.copilote ? copilotService(app.copilote) : '');

  const EXEMPLES = [
    'Examinez mes comptes : qu’est-ce qui mérite mon attention en ce moment ?',
    'Aidez-moi à classer les opérations qui ne le sont pas encore.',
    'Je voudrais changer mon budget : montrez-moi mes objectifs, puis proposez ce que je demande.',
    'Résumez ce que le Plan me demande de virer, et pourquoi.',
  ];

  let champ = $state<HTMLTextAreaElement>();
  let fin = $state<HTMLElement>();
  const enBas = () => fin?.scrollIntoView({ block: 'end' });

  // En y revenant, la conversation se reprend là où elle en est.
  $effect(() => {
    if (c.tours.length) enBas();
  });

  async function essayer(exemple: string) {
    c.saisie = exemple;
    await tick();
    champ?.focus();
  }
  function touche(e: KeyboardEvent) {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
    e.preventDefault();
    void c.envoyer();
  }
  function nouvelle() {
    c.effacer();
    champ?.focus();
  }

  const direLEchec = (e: Echec): { title: string; todo: string } =>
    e.quoi === 'service'
      ? copilotExchangeText(e.failure)
      : e.quoi === 'vide'
        ? { title: 'Le copilote n’a rien répondu.', todo: 'Renvoyez votre message, ou écrivez-le autrement.' }
        : { title: 'L’application n’a pas pu poursuivre l’échange.', todo: `Renvoyez votre message. Détail : ${e.message}` };

  /** Les arguments d'un appel, sur la ligne ; un document entier se lit en l'ouvrant. */
  const long = (l: Lecture) => l.arguments.length > 160;
  const court = (l: Lecture) => (long(l) ? `${l.arguments.slice(0, 160)}…` : l.arguments);
  const dernier = $derived(c.tours.at(-1));
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('plan'); }}>‹ Retour</a></p>
<h1>Copilote</h1>
<div class="actions">
  {#if c.tours.length}<button class="btn small" onclick={nouvelle}>Nouvelle conversation</button>{/if}
  <button class="btn small" onclick={() => app.rejoindreEcran('copilot')}>Réglage du copilote</button>
</div>

{#if !c.tours.length}
  <div class="card">
    <p style="margin-top:0">Demandez-lui, par exemple :</p>
    <div class="exemples">
      {#each EXEMPLES as exemple (exemple)}<button class="btn" onclick={() => essayer(exemple)}>{exemple}</button>{/each}
    </div>
    <ul class="small">
      <li>Vos messages, et ce que le copilote lit de vos comptes pour y répondre, partent à {service}.</li>
      <li>Rien ne s'écrit dans vos données sans que vous l'ayez validé.</li>
      <li>La conversation ne se garde pas : elle disparaît quand vous fermez ou rechargez Tirelire.</li>
    </ul>
  </div>
{/if}

{#snippet lecture(l: Lecture)}
  {#if l.refus}
    <div class="lecture small">
      {l.dit ?? l.commande} <span class="muted">— appel refusé, au {shortDate(l.date)}{#if l.arguments}, avec <span class="arguments">{court(l)}</span>{/if}</span>
      <div>{l.refus}</div>
      {#if long(l)}<details><summary>Ce que le copilote lui a donné</summary><div>{l.arguments}</div></details>{/if}
    </div>
  {:else}
    <RenduTelQuel titre={l.dit ?? l.commande} rendu={l.rendu} donnes={long(l) ? l.arguments : undefined}>
      {#snippet detail()}
        <span class="muted">— {l.propose ? 'proposition, ' : ''}au {shortDate(l.date)}{#if l.arguments}, avec <span class="arguments">{court(l)}</span>{/if}</span>
      {/snippet}
    </RenduTelQuel>
  {/if}
{/snippet}

{#snippet tour(t: Tour)}
  <section class="tour" data-tour={t.etat}>
    <div class="message">
      <h2>Vous</h2>
      <p class="texte">{t.message}</p>
      {#if t.notes.length}
        <details class="small muted"><summary>Ce que l'application y joint</summary><ul>{#each t.notes as note, i (i)}<li>{note}</li>{/each}</ul></details>
      {/if}
    </div>
    <div class="reponse">
      <h2>Copilote</h2>
      {#each t.textes as texte, i (i)}<p class="texte">{texte}</p>{/each}
      {#if t.coupee && t.etat !== 'enCours'}<p class="small">Le service a coupé cette réponse avant la fin : elle est incomplète.</p>{/if}
      {#if t.lectures.length}
        <div class="lectures">
          <h3>Ce que le copilote a lu, et qui est parti à {service}</h3>
          {#each t.lectures as l, i (i)}{@render lecture(l)}{/each}
        </div>
      {/if}
      {#if t.aides.length}<p class="small muted">Il a aussi lu l'aide de : {t.aides.join(', ')}.</p>{/if}
      {#if t.etat === 'fini' && !t.lu}
        <p class="small">
          Aucune lecture : {t.propositions.length ? 'hors de sa proposition, ' : ''}cette réponse ne repose sur rien que le moteur ait rendu pour ce message.
        </p>
      {/if}
      {#each t.propositions as p (p)}<PropositionDuCopilote proposition={p} />{/each}
      {#if t.etat === 'enCours'}
        <div role="status">
          <p>Le copilote répond… Vous pouvez changer d'écran : sa réponse vous attendra ici.</p>
          <button class="btn" onclick={() => c.interrompre()}>Arrêter la réponse</button>
        </div>
      {:else if t.etat === 'arrete'}
        <p class="small" role="status">Vous avez arrêté cette réponse. Ce qui a été lu reste ci-dessus.</p>
      {:else if t.etat === 'limite'}
        <p role="status">Le copilote a fait {ECHANGES_MAX} échanges sans finir sa réponse : l'application s'est arrêtée là. Écrivez-lui la suite, ou demandez-lui moins à la fois.</p>
      {:else if t.echec}
        {@const dit = direLEchec(t.echec)}
        {@const service = t.echec.quoi === 'service' ? t.echec.failure : undefined}
        <div class="card warn" role="alert" data-echec={service?.outcome ?? t.echec.quoi}>
          <p style="margin-top:0"><strong>{dit.title}</strong> {dit.todo}</p>
          {#if service?.message}<p class="small du-service">Le service dit : « {service.message} »</p>{/if}
          {#if t === dernier}
            <div class="actions" style="margin-bottom:0">
              <button class="btn primary" onclick={() => c.renvoyer()}>Renvoyer le message</button>
              {#if service?.outcome === 'refused'}<button class="btn" onclick={nouvelle}>Commencer une nouvelle conversation</button>{/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </section>
{/snippet}

{#each c.tours as t (t)}{@render tour(t)}{/each}

{#if c.aContinuer}
  <div class="actions"><button class="btn primary" onclick={() => c.continuer()}>Continuer</button></div>
{/if}

<form class="card ecrire" onsubmit={(e) => { e.preventDefault(); void c.envoyer(); }}>
  <label class="f">Votre message
    <textarea bind:this={champ} bind:value={c.saisie} rows="3" onkeydown={touche}></textarea>
  </label>
  <div class="actions" style="margin-bottom:0">
    <button type="submit" class="btn" class:primary={!c.aContinuer} disabled={!c.saisie.trim() || !!c.enCours}>Envoyer</button>
  </div>
</form>
<div bind:this={fin}></div>

<style>
  .exemples { display: grid; gap: 8px; }
  .exemples .btn { justify-content: flex-start; text-align: left; }
  ul { margin: 12px 0 0; padding-left: 20px; display: grid; gap: 4px; }
  h2 { font-size: 13px; margin: 0 0 2px; color: var(--muted); }
  h3 { font-size: 13px; margin: 8px 0 0; font-weight: 600; }
  .tour { margin-bottom: 16px; }
  .message { border-left: 3px solid var(--line-strong); padding-left: 10px; margin-bottom: 12px; }
  .texte { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 8px; }
  .lectures { border-top: 1px dashed var(--line); }
  .lecture { padding: 8px 0; overflow-wrap: anywhere; }
  .arguments, .du-service { overflow-wrap: anywhere; }
  summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; }
  textarea { width: 100%; padding: 8px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--surface); color: var(--ink); resize: vertical; font-size: 16px; }
</style>
