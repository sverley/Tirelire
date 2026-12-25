<script lang="ts">
  /**
   * Les lignes modifiées des deux côtés depuis la dernière synchronisation (D58, I10) : pour
   * chacune, ce qu'elle est, la version retenue — la même sur toutes les instances — et celle qui
   * a été écartée, telles que la synchronisation qui les a détectées les a rendues. Rien n'est
   * écarté en silence ; le conflit n'est gardé nulle part (D58), la liste ne vit que la session.
   */
  import { conflictDifferences, conflictName, type Conflict } from '@tirelire/core';
  import { app } from './state.svelte';
  import { nomDeLaColonne, NOMS_DES_TABLES, nomsDuProjet, valeurEnMots } from './enMots';

  const nommer = $derived(nomsDuProjet(app.ledger));
  /** Le nom de la ligne ; une opération, ou une ligne sans nom, un besoin par exemple, se nomme comme les écrans la montrent. */
  const nomDe = (c: Conflict) => (c.table === 'operations' || conflictName(c) === c.rowId ? (nommer(c.table, c.rowId) ?? conflictName(c)) : conflictName(c));

  interface Ecart {
    label: string;
    kept: string;
    discarded: string;
  }

  function ecarts(c: Conflict): Ecart[] {
    const d = conflictDifferences(c);
    return [
      ...(d.deleted ? [{ label: 'La ligne', kept: d.deleted.kept ? 'supprimée' : 'gardée', discarded: d.deleted.discarded ? 'supprimée' : 'gardée' }] : []),
      ...d.columns.map((e) => {
        const [kept, discarded] = [e.kept, e.discarded].map((v) => valeurEnMots(c.table, e.column, v, nommer, c.rowId)) as [string, string];
        const label = nomDeLaColonne(c.table, e.column);
        // Elles ne diffèrent que par ce que cette version ne comprend pas (D100) : telles quelles, on les distingue.
        return kept === discarded ? { label, kept: String(e.kept ?? ''), discarded: String(e.discarded ?? '') } : { label, kept, discarded };
      }),
    ];
  }
</script>

{#if app.conflicts.length}
  <h2>Modifiées des deux côtés</h2>
  <div class="card warn">
    <p class="small">Ces lignes ont été modifiées sur deux appareils entre deux synchronisations. Tous les appareils retiennent la même version, la plus récente ; l'autre est écartée. Si l'écartée était la bonne, reprenez-la à la main : cette liste n'est pas gardée, elle disparaît à la fermeture de l'application.</p>
    {#each app.conflicts as c (c.id)}
      <div class="conflit">
        <strong>{NOMS_DES_TABLES[c.table] ?? c.table} « {nomDe(c)} »</strong>
        {#each ecarts(c) as e (e.label)}
          <div class="row">
            <div class="label">{e.label}<span class="sub">retenu : <strong>{e.kept}</strong></span><span class="sub">écarté : <span class="ecarte">{e.discarded}</span></span></div>
          </div>
        {/each}
        <div class="actions" style="margin:6px 0 0"><button class="btn small" onclick={() => app.dismissConflict(c.id)}>J’ai vu</button></div>
      </div>
    {/each}
  </div>
{/if}

<style>
  .conflit {
    padding: 8px 0;
    border-top: 1px solid var(--line, #ddd);
  }
  .ecarte {
    text-decoration: line-through;
  }
  .conflit:first-of-type {
    border-top: none;
  }
</style>
