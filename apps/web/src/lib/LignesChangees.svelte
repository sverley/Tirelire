<script lang="ts">
  /**
   * Des lignes changées, dans les mots de l'application : ce qu'elles sont, leur nom, et chaque valeur avant et après (#926). Une longue liste
   * donne d'abord ses nombres, par nature, et se déplie : rien n'en est tu.
   */
  import type { ChangedLine, ChangeKind, LineValue } from '@tirelire/core';
  import { shortDate } from './format';
  import { direLeChangement, NOMS_DES_TABLES, type ColonneDite, type Nommer } from './enMots';

  /** Une ligne, et ses deux versions ; `avant` absent : elle n'est plus gardée. `jour` : quand elle a changé ; `raison` : pourquoi un retour la laisse. */
  export interface Ligne extends ChangedLine {
    avant?: LineValue | undefined;
    apres: LineValue;
    jour?: string;
    raison?: string;
  }
  /** `mots` : ce que l'on dit des deux versions ; `seulement` : le nom et la raison suffisent. */
  let { lignes, nommer, mots = ['avant', 'maintenant'], seulement = false }: { lignes: readonly Ligne[]; nommer: Nommer; mots?: readonly [string, string]; seulement?: boolean } = $props();

  /** Au-delà, la liste se replie. */
  const COURTE = 8;
  const SORTS: Record<ChangeKind, string> = { added: 'ajoutée', modified: 'modifiée', deleted: 'supprimée', restored: 'rétablie', unchanged: 'inchangée' };
  const natureDe = (l: Ligne) => (l.table === 'sub_operations' ? 'Ventilation' : (NOMS_DES_TABLES[l.table] ?? l.table));
  const groupes = $derived.by(() => {
    const out = new Map<string, Ligne[]>();
    for (const l of lignes) {
      const n = natureDe(l);
      const g = out.get(n);
      if (g) g.push(l);
      else out.set(n, [l]);
    }
    return [...out];
  });
  /** Les groupes ouverts : ce qui est replié ne se calcule pas. */
  let ouverts = $state<Record<string, boolean>>({});
  const cle = (l: Ligne) => `${l.table}/${l.id}/${l.level ?? ''}`;
</script>

{#snippet colonnes(cols: ColonneDite[], sort: ChangeKind)}
  {#if cols.length}
    <ul class="valeurs">
      {#each cols as c, i (i)}
        <li>
          {c.nom} :
          {#if sort === 'added' || sort === 'restored' || sort === 'unchanged' || c.avant === undefined}{c.apres}{:else if sort === 'deleted'}{c.avant}{:else}<span class="muted">{mots[0]}</span> {c.avant}, <span class="muted">{mots[1]}</span> <strong>{c.apres}</strong>{/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}
{#snippet une(l: Ligne)}
  {@const d = direLeChangement(l, l.avant, l.apres, nommer)}
  <li class="changee">
    <div><strong>{d.quoi} « {d.nom} »</strong>{#if !seulement}{' '}{SORTS[d.sort]}{/if}{#if l.jour}<span class="muted">, le {shortDate(l.jour)}</span>{/if}</div>
    {#if l.raison}<div class="small">{l.raison}</div>{/if}
    {#if !seulement}
      {#if d.perdue}<div class="small">Sa version d’avant n’est plus gardée ici : voici ce qu’elle vaut.</div>{/if}
      {@render colonnes(d.colonnes, d.sort)}
      {#each d.parts ?? [] as p (p.id)}
        <div class="part small">Part « {p.nom} » {SORTS[p.sort]}{@render colonnes(p.colonnes, p.sort)}</div>
      {/each}
    {/if}
  </li>
{/snippet}

{#if lignes.length <= COURTE}
  <ul class="lignes">{#each lignes as l (cle(l))}{@render une(l)}{/each}</ul>
{:else}
  {#each groupes as [nature, siennes] (nature)}
    <details bind:open={ouverts[nature]}>
      <summary class="small">{nature} : {siennes.length} ligne{siennes.length > 1 ? 's' : ''}</summary>
      {#if ouverts[nature]}<ul class="lignes">{#each siennes as l (cle(l))}{@render une(l)}{/each}</ul>{/if}
    </details>
  {/each}
{/if}

<style>
  .lignes { list-style: none; margin: 0; padding: 0; }
  .changee { padding: 8px 0; border-top: 1px solid var(--line, #ddd); overflow-wrap: anywhere; }
  .lignes > .changee:first-child { border-top: 0; }
  .valeurs { margin: 4px 0 0; padding-left: 18px; font-size: 14px; }
  .part { margin: 4px 0 0 12px; }
  summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
  summary::before { content: '▸'; margin-right: 8px; }
  details[open] > summary::before { content: '▾'; }
</style>
