<!--
  Les blocs d'un patron (#733, points 3 et 4) : le cœur dit ce que le catalogue offre, ce que dit chaque bloc et
  lequel n'a rien à montrer aujourd'hui (D89). Rien ne s'enregistre ici (D97).
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { blockName, composableBlocks, newBlock, periodsInWords, REPORT_OFFER, REPORT_PARTS } from '@tirelire/core';
  import type { BlocsDePatron } from './brouillonDePatron';

  let {
    blocs,
    cles,
    muets,
    replie,
    onchange,
  }: {
    blocs: BlocsDePatron;
    cles: number[];
    /** Par bloc : n'a-t-il rien à dire à la date de lecture ? Vide tant que rien ne se lit. */
    muets: boolean[];
    replie: boolean;
    onchange: (blocs: BlocsDePatron, cles: number[]) => void;
  } = $props();

  let annonce = $state('');
  let aAjouter = $state(composableBlocks()[0]!.blocks[0]!.id);
  let entete = $state<HTMLElement>();
  let liste = $state<HTMLElement>();

  const definition = (id: string) => REPORT_OFFER.blocks.find((d) => d.id === id);
  const DUREES = [1, 3, 6, 12, 24, 'all'] as const;
  const durees = (valeur: unknown) => (valeur === undefined || (DUREES as readonly unknown[]).includes(valeur) ? DUREES : [...DUREES, valeur as number]);
  const ecrireDuree = (v: unknown) => (v === 'all' ? 'all' : Number(v));

  function option(i: number, nom: 'periods' | 'countSpent', valeur: unknown) {
    const b = blocs[i]!;
    const options: Record<string, unknown> = { ...b.options, [nom]: valeur };
    if (valeur === undefined) delete options[nom];
    const suite = [...blocs];
    suite[i] = (Object.keys(options).length ? { block: b.block, options } : { block: b.block }) as BlocsDePatron[number];
    onchange(suite, cles);
  }

  async function deplacer(i: number, vers: number, sens: 'haut' | 'bas') {
    if (vers < 0 || vers >= blocs.length) return;
    const suite = [...blocs];
    const ordre = [...cles];
    suite.splice(vers, 0, ...suite.splice(i, 1));
    ordre.splice(vers, 0, ...ordre.splice(i, 1));
    annonce = `« ${blockName(blocs[i]!.block)} » placé en position ${vers + 1} sur ${blocs.length}.`;
    const cle = cles[i]!;
    onchange(suite, ordre);
    await tick();
    liste?.querySelector<HTMLElement>(`[data-deplacer="${sens}-${cle}"]`)?.focus();
  }

  function retirer(i: number) {
    annonce = `« ${blockName(blocs[i]!.block)} » retiré.`;
    onchange(blocs.filter((_, j) => j !== i), cles.filter((_, j) => j !== i));
    entete?.focus({ preventScroll: true });
  }

  function ajouter() {
    annonce = `« ${blockName(aAjouter)} » ajouté en position ${blocs.length + 1}.`;
    onchange([...blocs, newBlock(aAjouter)], [...cles, Math.max(-1, ...cles) + 1]);
  }
</script>

<details class="explication" data-blocs-du-patron open={!replie}>
  <summary bind:this={entete}>Blocs du rapport ({blocs.length})</summary>
  <ol class="blocs" bind:this={liste}>
    {#each blocs as b, i (cles[i])}
      {@const d = definition(b.block)}
      <li data-bloc-compose={b.block}>
        <span class="nom">{d ? d.name : b.block}</span>
        <span class="small muted">{d ? REPORT_PARTS[d.part] : 'Bloc inconnu de cette version : il se garde tel quel.'}</span>
        {#if muets[i] && d}
          <span class="small" data-muet>Ne paraît pas dans le rapport aujourd’hui. Il paraît quand : {d.shownWhen}</span>
        {/if}
        {#if d && 'periods' in d.options}
          <label class="f">Durée lue
            <select value={String(b.options?.periods ?? '')} onchange={(e) => option(i, 'periods', e.currentTarget.value ? ecrireDuree(e.currentTarget.value) : undefined)}>
              {#if d.mayStayUnset?.includes('periods')}<option value="">Sans durée : la période en cours</option>{/if}
              {#each durees(b.options?.periods) as v (v)}<option value={String(v)}>{periodsInWords(v)}</option>{/each}
            </select>
          </label>
        {/if}
        {#if d && 'countSpent' in d.options}
          <label class="coche"><input type="checkbox" checked={!!b.options?.['countSpent']} onchange={(e) => option(i, 'countSpent', e.currentTarget.checked)} /> Compter ce qui est déjà dépensé</label>
        {/if}
        <span class="boutons">
          <button class="btn small" type="button" data-deplacer="haut-{cles[i]}" aria-disabled={i === 0} aria-label="Monter « {d?.name ?? b.block} »" onclick={() => deplacer(i, i - 1, 'haut')}>↑ Monter</button>
          <button class="btn small" type="button" data-deplacer="bas-{cles[i]}" aria-disabled={i === blocs.length - 1} aria-label="Descendre « {d?.name ?? b.block} »" onclick={() => deplacer(i, i + 1, 'bas')}>↓ Descendre</button>
          <button class="btn small" type="button" aria-label="Retirer le bloc « {d?.name ?? b.block} »" onclick={() => retirer(i)}>Retirer</button>
        </span>
      </li>
    {/each}
  </ol>
  <label class="f">Ajouter un bloc
    <select bind:value={aAjouter} data-catalogue>
      {#each composableBlocks() as g (g.part)}
        <optgroup label={g.partName}>
          {#each g.blocks as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
        </optgroup>
      {/each}
    </select>
  </label>
  <button class="btn" type="button" onclick={ajouter}>Ajouter ce bloc</button>
</details>
<p class="annonce" role="status">{annonce}</p>

<style>
  .blocs { list-style: none; margin: 0 0 12px; padding: 0; }
  li { display: grid; gap: 6px; padding: 10px 0; border-bottom: 1px solid var(--line); min-width: 0; }
  .nom { font-weight: 600; overflow-wrap: anywhere; }
  .small { overflow-wrap: anywhere; }
  select { max-width: 100%; min-height: 44px; }
  .coche { display: flex; align-items: center; gap: 8px; min-height: 44px; }
  .coche input { width: 24px; height: 24px; flex: none; }
  .boutons { display: flex; flex-wrap: wrap; gap: 8px; }
  .boutons .btn { min-height: 44px; }
  .btn[aria-disabled='true'] { opacity: 0.45; cursor: default; }
  .annonce { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>
