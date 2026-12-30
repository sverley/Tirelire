<!--
  L'accueil (#987) : l'état au jour de lecture, en peu de place. Ce que la banque a donné ou demande (#1011), ce qui attend, puis les tirelires, puis les
  comptes ; un bloc qui n'a rien à dire ne paraît pas (D101). Tout se lit au cœur (`readHome`, D89) ; rien ne
  s'écrit dans le fichier (I10).
-->
<script lang="ts">
  import { readHome } from '@tirelire/core';
  import { app } from '../lib/state.svelte';
  import { money, moneyClass, shortDate } from '../lib/format';
  import { pointsAAjuster, repereDeLecture } from '../lib/rapport/bilans';
  import BarreVersMontant from '../lib/graphiques/BarreVersMontant.svelte';
  import { reuniEnMots } from '../lib/graphiques/manque';
  import { noterLePatron } from '../lib/rapport/patrons.svelte';

  const accueil = $derived(readHome(app.ledger, app.asOf));
  const banque = $derived(app.banque.vue);
  const aAjuster = $derived(pointsAAjuster(app.ledger, app.asOf).nombre);

  function ouvrirBilan(bilan: Parameters<typeof app.switchTab>[1]) {
    window.scrollTo(0, 0);
    app.switchTab('review', bilan);
  }

  const aFaire = $derived(
    [
      {
        nom: 'Opérations non traitées',
        nombre: accueil.untreated,
        geste: () => {
          window.scrollTo(0, 0);
          app.switchTab('operations');
        },
      },
      {
        // Arriver au Bilan par une de ces lignes vaut le choix du même bilan par son bouton (point 4).
        nom: 'Virements à confirmer',
        nombre: accueil.transfersToConfirm,
        geste: () => {
          noterLePatron('general');
          ouvrirBilan({ patron: 'general', bloc: 'transfersToConfirm-1' });
        },
      },
      {
        nom: 'Points à ajuster',
        nombre: aAjuster,
        geste: () => {
          noterLePatron(repereDeLecture('ajuster'));
          ouvrirBilan({ lecture: 'ajuster' });
        },
      },
    ].filter((l) => l.nombre > 0),
  );
</script>

<div class="accueil">
  {#if banque?.arrived}
    <!-- Ce que la lecture à l'ouverture a importé (#1011) : dit jusqu'à ce que l'utilisateur le ferme. -->
    <div class="card accent" role="status" data-accueil="banque-arrivee">
      <p><strong>{banque.arrived.title}</strong></p>
      {#each banque.arrived.lines as ligne (ligne)}<p class="small">{ligne}</p>{/each}
      <div class="actions">
        <button class="btn small primary" onclick={() => { window.scrollTo(0, 0); app.switchTab('operations'); }}>Voir les opérations</button>
        <button class="btn small" onclick={() => void app.banque.fermerLArrivee()}>Fermer</button>
      </div>
    </div>
  {/if}
  {#if banque?.attention.length}
    <div class="card warn" role="status" data-accueil="banque-attend">
      {#each banque.attention as a (a.text)}<p>{a.text}</p>{/each}
      <div class="actions"><button class="btn small primary" onclick={() => { window.scrollTo(0, 0); app.go('bank'); }}>Ouvrir « Lire la banque »</button></div>
    </div>
  {/if}
  {#if aFaire.length}
    <section data-accueil="a-faire">
      <h2>À faire</h2>
      <ul>
        {#each aFaire as l (l.nom)}
          <li>
            <button type="button" class="ligne geste" onclick={l.geste}>
              <span class="nom">{l.nom}</span><span class="num">{l.nombre}</span>
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if accueil.tirelires.length}
    <section data-accueil="tirelires">
      <div class="titre">
        <h2>Tirelires · <span class="num">{money(accueil.tirelireTotal)}</span></h2>
        <button type="button" class="btn small" aria-label="Détail des tirelires, dans « Où j’en suis »" onclick={() => ouvrirBilan({ lecture: 'situation' })}>Détail</button>
      </div>
      <ul>
        {#each accueil.tirelires as t (t.id)}
          <li class="ligne" data-tirelire={t.id}>
            <span class="nom">{t.name}</span><span class={moneyClass(t.balance)}>{money(t.balance)}</span>
            {#if t.shortfall}<span class="sub neg">Manque : <span class="num">{money(t.shortfall.amount)}</span> le {shortDate(t.shortfall.date)}</span>{/if}
            {#if t.gauge}
              {@const g = t.gauge}
              <div class="reuni" data-reuni={g.needId}>
                <BarreVersMontant nom={reuniEnMots(g.name, g.held, g.amount, g.dueDate, g.shortfall)} montant={g.held} sur={g.amount} manque={g.shortfall} />
                <p>{#if g.name !== t.name}<span class="besoin" title={g.name}>{g.name}</span>{' : '}{/if}{money(g.held)} sur {money(g.amount)}{g.dueDate ? ` · ${shortDate(g.dueDate)}` : ''}{#if g.shortfall > 0 && !g.alreadySaid}{' · '}<span class="neg">il manquera {money(g.shortfall)}</span>{/if}{g.others ? ` · et ${g.others} autre${g.others > 1 ? 's' : ''}` : ''}</p>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if accueil.accounts.length || accueil.unknownAccounts}
    <section data-accueil="comptes">
      <h2>Comptes</h2>
      <ul>
        {#each accueil.accounts as a (a.id)}
          <li class="ligne compte" data-compte={a.id}>
            <span class="nom" title={a.name}>{a.name}</span><span class={moneyClass(a.balance)}>{money(a.balance)}</span>
            <span class="sub">{a.knownUntil ? `relevé importé jusqu'au ${shortDate(a.knownUntil)}` : 'aucun relevé importé'}</span>
            {#if a.shortfall}<span class="sub neg">Manque : <span class="num">{money(a.shortfall.amount)}</span> le {shortDate(a.shortfall.date)}</span>{/if}
          </li>
        {/each}
        {#if accueil.unknownAccounts}
          <li>
            <button type="button" class="ligne geste" onclick={() => app.go('accounts')}>
              <span class="nom">{accueil.unknownAccounts === 1 ? 'Un compte au solde inconnu' : `${accueil.unknownAccounts} comptes au solde inconnu`}</span><span aria-hidden="true">›</span>
            </button>
          </li>
        {/if}
      </ul>
    </section>
  {/if}
</div>

<style>
  .accueil { display: grid; gap: 10px; margin-bottom: 12px; }
  h2 { margin: 0 0 4px; font-size: 16px; }
  .card { margin: 0; overflow-wrap: anywhere; }
  .card p { margin: 0 0 6px; }
  .card .actions { margin: 0; }
  .titre { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
  .titre h2 { margin: 0; min-width: 0; }
  ul { list-style: none; margin: 0; padding: 0 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
  li + li { border-top: 1px dashed var(--line); }
  .ligne { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; align-content: center; column-gap: 8px; min-height: 44px; padding: 3px 0; line-height: 1.3; }
  .geste { width: 100%; border: 0; background: none; text-align: left; cursor: pointer; }
  .nom { overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; }
  .compte .nom { display: block; white-space: nowrap; text-overflow: ellipsis; }
  .sub { grid-column: 1 / -1; font-size: 13px; line-height: 1.3; }
  .sub:not(.neg) { color: var(--muted); }
  /* Dans l’écart des rangées, pour que la barre et son texte tiennent dans 32 px (#1043, point 11). */
  .reuni { grid-column: 1 / -1; min-width: 0; margin-top: -4px; }
  .reuni p { margin: 1px 0 0; font-size: 12px; line-height: 16px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .besoin { display: inline-block; max-width: 33%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: bottom; }
</style>
