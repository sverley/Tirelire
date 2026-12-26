<!--
  L'onglet Bilan (#895, D101) : un bilan à la fois, choisi par le seul bouton d'en-tête — un rapport selon un patron,
  ou l'une des trois lectures « En détail ». Choisir n'ajoute pas d'étape au retour et n'écrit rien au fichier (I10).
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../lib/state.svelte';
  import RetourConfiguration from '../lib/RetourConfiguration.svelte';
  import ChoixDuBilan from '../lib/rapport/ChoixDuBilan.svelte';
  import { repereDeLecture, titreDeLecture, type Lecture } from '../lib/rapport/bilans';
  import { noterLePatron, patrons } from '../lib/rapport/patrons.svelte';
  import Review from './Review.svelte';
  import Rapport from './Rapport.svelte';

  let rapport = $state<ReturnType<typeof Rapport>>();
  let annonce = $state('');

  const tous = $derived([...patrons.miens, ...patrons.livres]);
  const patron = $derived(tous.find((p) => p.id === app.rapport.patron) ?? tous.find((p) => p.id === 'general') ?? tous[0]!);
  const lecture = $derived(app.view === 'review' ? app.lecture : undefined);

  function choisirLecture(l: Lecture) {
    noterLePatron(repereDeLecture(l));
    app.bilanAuRetour = app.groupeDuBilan = undefined;
    app.lecture = l;
    // D'une lecture à l'autre, l'écran reste : la durée lue et les lignes dépliées ne se perdent pas.
    app.view = 'review';
    window.scrollTo(0, 0);
    annonce = `Bilan affiché : ${titreDeLecture(l)}.`;
  }

  /** Ce que la liste demande à un rapport pas encore à l'écran : un patron, ou `null` pour en partir de rien. */
  let demande = $state.raw<string | null | undefined>(undefined);
  async function auRapport(id: string | null) {
    annonce = '';
    window.scrollTo(0, 0);
    if (app.view === 'report') {
      if (id === null) rapport!.partirDeRien();
      else rapport!.toucher(id);
      return;
    }
    demande = id;
    app.rapport = { depuis: app.lecture };
    app.view = 'report';
    await tick();
    demande = undefined;
  }
</script>

{#if app.ouvertDuPlan}<RetourConfiguration />{/if}
<ChoixDuBilan {patron} {lecture} onpatron={auRapport} onlecture={choisirLecture} onvide={() => auRapport(null)} />
{#key `${app.view} ${app.history.length} ${app.bilanOuvert}`}
  {#if app.view === 'report'}
    <Rapport bind:this={rapport} {demande} />
  {:else}
    <Review />
  {/if}
{/key}
<p class="annonce" role="status">{annonce}</p>

<style>
  .annonce { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
