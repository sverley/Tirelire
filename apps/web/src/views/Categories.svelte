<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { revealed } from '../lib/actions';
  import { alive, categoryLinkQuestionText, categoryRows, possibleParents, touchedFlowsText, type Category, type CategoryLinkQuestion, type CategoryNature, type PastAnswer } from '@tirelire/core';
  import { aideCategorieDeNature } from '../lib/aides';
  import SectionCategories from '../lib/SectionCategories.svelte';
  import FormulaireCategorie from '../lib/FormulaireCategorie.svelte';
  import OptionsCategories from '../lib/OptionsCategories.svelte';
  import QuestionPasse from '../lib/QuestionPasse.svelte';
  import { reponsesDeLien } from '../lib/reponsesPasse';
  import { NATURES_DE_CATEGORIE, SectionCategories as SectionDesCategories } from '../lib/sectionCategories.svelte';

  /**
   * Les lignes des catégories, la correction de leur nom sur place, ce qu'elles disent, leur retrait,
   * les raccourcis de l'exemple, le formulaire d'ajout et l'explication sont la section Catégories
   * (#365), la même que celle de l'assistant : elle écrit ici dans le projet. L'écran garde ce qui lui
   * est propre (D94) — le rangement par nature puis par ordre alphabétique, chaque sous-catégorie en
   * retrait sous sa parente ; le panneau des champs avancés (D59) ; la confirmation avant de supprimer ;
   * les deux boutons qui ouvrent, sous eux, le formulaire d'ajout de la nature choisie.
   */
  const section = new SectionDesCategories(
    {
      get ledger() {
        return app.ledger;
      },
      upsert: (key, row) => app.upsert(key, row),
      remove: (key, id) => app.remove(key, id),
      newId: () => app.newId(),
      get asOf() {
        return app.asOf;
      },
    },
    // Hors de l'assistant, l'aide du nom est une catégorie de l'exemple de la nature choisie (D43).
    (restantes, toutes, nature) => aideCategorieDeNature(restantes, toutes, nature ?? 'expense'),
  );

  const categories = $derived(alive(app.ledger.categories));
  const tirelires = $derived(alive(app.ledger.tirelires));

  /** Le panneau des champs avancés (D59), ouvert par « Modifier » sur une catégorie. */
  let editing = $state<Category | undefined>(undefined);
  /** Ce qu'annonce le panneau : figé à l'ouverture, pour ne pas suivre la saisie en cours. */
  let titre = $state('');
  let form = $state({ nature: 'expense' as CategoryNature, parentId: '', tirelireId: '' });
  let error = $state('');
  /** La question que « Enregistrer » a posée (#684) : toute autre saisie la retire. */
  let question = $state<CategoryLinkQuestion | undefined>(undefined);
  /** Les flux prévus que cette saisie ferait payer ailleurs, dits avant de valider. */
  const touches = $derived(editing ? touchedFlowsText(section.fluxDuPanneau(categories.find((c) => c.id === editing!.id) ?? editing, form)) : '');

  /** Le formulaire d'ajout de la section, ouvert sous le bouton de sa nature (D59) ; ses champs avancés. */
  let ajout = $state(false);
  let avances = $state({ parentId: '', tirelireId: '' });
  const titreAjout = (nature: CategoryNature) => `Ajouter une catégorie de ${nature === 'expense' ? 'dépense' : 'revenu'}`;

  /** Les parentes possibles : de même nature, ni elle-même ni l'une de ses descendantes (le cœur les lit, #544). */
  const parentsPossibles = (nature: CategoryNature, sauf?: string) => possibleParents(app.ledger, nature, sauf);

  /** Le rangement de l'écran : par ordre alphabétique, chaque sous-catégorie sous sa parente, un cran plus à droite (le cœur le calcule, #565). */
  const ranger = (nature: CategoryNature) => categoryRows(app.ledger, nature);

  function ouvrirAjout(nature: CategoryNature) {
    editing = undefined;
    section.vider(nature);
    avances = { parentId: '', tirelireId: '' };
    ajout = true;
  }
  /** Le parent et la tirelire par défaut dépendent de la nature : ils se vident si le choix ne tient plus. */
  function natureAjout(nature: CategoryNature) {
    if (!parentsPossibles(nature).some(({ c }) => c.id === avances.parentId)) avances.parentId = '';
    if (nature !== 'expense') avances.tirelireId = '';
  }

  function startEdit(c: Category) {
    ajout = false;
    editing = c;
    form = { nature: c.nature, parentId: c.parentId ?? '', tirelireId: c.tirelireId ?? '' };
    titre = `Modifier la catégorie — ${c.name}`;
    error = '';
    question = undefined;
    section.retrait = undefined;
  }
  function onNatureChange() {
    if (!parentsPossibles(form.nature, editing?.id).some(({ c }) => c.id === form.parentId)) form.parentId = '';
    if (form.nature !== 'expense') form.tirelireId = '';
  }
  function save(e?: Event, reponse?: PastAnswer) {
    e?.preventDefault();
    if (!editing) return;
    section.retrait = undefined;
    const actuelle = categories.find((c) => c.id === editing!.id) ?? editing;
    const r = section.enregistrerPanneau(actuelle, form, reponse);
    question = r.ok ? undefined : r.question;
    error = r.ok || r.question ? '' : r.message;
    if (r.ok) editing = undefined;
  }

  /** Supprimer retire la catégorie des flux qui la portent, comme dans l'assistant ; les opérations gardent leur ventilation. */
  function remove(c: Category) {
    question = undefined;
    section.retirer(c, () =>
      confirm(`Supprimer la catégorie « ${c.name} » ?\nElle est retirée des flux prévus qui la portent. Les opérations déjà classées avec elle gardent leur ventilation.`),
    );
    if (editing?.id === c.id && !categories.some((x) => x.id === c.id)) editing = undefined;
  }
</script>

<p class="small"><a href="#top" onclick={(e) => { e.preventDefault(); app.back() || app.switchTab('more'); }}>‹ Configuration</a></p>
<h1>Catégories</h1>
<!-- L'assistant, ouvert sur la seule section de cet écran (D94, #363, #365) : toujours offert, base vide comprise. -->
<p class="actions"><a class="btn" href="#top" onclick={(e) => { e.preventDefault(); app.demanderAssistant('categories'); }}>Compléter avec l’assistant</a></p>

{#snippet editeur()}
  <form class="edit attached" use:revealed onsubmit={save} oninput={() => (question = undefined)} onchange={() => (question = undefined)}>
    <p class="titre-panneau">{titre}</p>
    <div class="grid">
      <label class="f">Nature
        <select bind:value={form.nature} onchange={onNatureChange}>
          {#each NATURES_DE_CATEGORIE as g}<option value={g.nature}>{g.libelle}</option>{/each}
        </select>
      </label>
      {@render champsAvances(form, form.nature, editing?.id)}
    </div>
    {#if touches}<p class="small" style="margin:0" data-flux-touches>{touches}</p>{/if}
    {#if error}<div class="err">{error}</div>{/if}
    {#if question}
      <QuestionPasse texte={categoryLinkQuestionText(question)} reponses={reponsesDeLien(question, (r) => save(undefined, r))} annuler={() => (question = undefined)} />
    {/if}
    <div class="actions" style="margin:0">
      <button class="btn primary" type="submit">Enregistrer</button>
      <button class="btn" type="button" onclick={() => (editing = undefined)}>Annuler</button>
    </div>
  </form>
{/snippet}

<!-- Les champs avancés (D59) : la catégorie parente, et la tirelire par défaut d'une catégorie de dépense (D32), s'il y a une tirelire (#39). -->
{#snippet champsAvances(v: { parentId: string; tirelireId: string }, nature: CategoryNature, sauf: string | undefined)}
  <label class="f">Catégorie parente (facultatif)
    <select bind:value={v.parentId}>
      <option value="">— (catégorie principale)</option>
      <OptionsCategories lignes={parentsPossibles(nature, sauf)} />
    </select>
  </label>
  {#if nature === 'expense' && tirelires.length}
    <label class="f">Tirelire par défaut (facultatif)
      <select bind:value={v.tirelireId}>
        <option value="">— (aucune)</option>
        {#each tirelires as t}<option value={t.id}>{t.name}</option>{/each}
      </select>
    </label>
  {/if}
{/snippet}

{#snippet avancesAjout()}
  {@render champsAvances(avances, section.natureSaisie, undefined)}
{/snippet}

{#snippet avantNature(nature: CategoryNature)}
  {@const g = NATURES_DE_CATEGORIE.find((x) => x.nature === nature)!}
  <div class="actions">
    <button class="btn small" onclick={() => ouvrirAjout(nature)}>Ajouter une catégorie de {g.titre.toLowerCase()}</button>
  </div>
  <!-- Le formulaire d'ajout de la section suit le bouton de sa nature, intitulé et avec les champs avancés (D59). -->
  {#if ajout && section.natureSaisie === nature}
    <div use:revealed>
      <FormulaireCategorie
        s={section}
        titre={titreAjout(nature)}
        champsAvances={() => avances}
        onnature={natureAjout}
        onajoute={() => (ajout = false)}
        onannule={() => (ajout = false)}
        avances={avancesAjout}
      />
    </div>
  {/if}
{/snippet}

{#snippet actions(c: Category)}
  <div class="actions" style="margin:0 0 0 auto">
    <button class="btn small" onclick={() => startEdit(c)}>Modifier</button>
    <button class="btn small danger" onclick={() => remove(c)}>Supprimer</button>
  </div>
{/snippet}

{#snippet apresLigne(c: Category)}
  {#if editing?.id === c.id}
    {@render editeur()}
  {/if}
{/snippet}

<SectionCategories s={section} explicationRepliee titreNature="h2" formulaire={false} enEdition={editing?.id} {ranger} {avantNature} {actions} {apresLigne} apresRetrait={(c) => { if (editing?.id === c.id) editing = undefined; }} />
