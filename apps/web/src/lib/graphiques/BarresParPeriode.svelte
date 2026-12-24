<!--
  Des barres par période (#629, point 14 ; #475), d'une ou de plusieurs séries. Une série se distingue par son motif —
  plein, hachuré, creux —, pas par la seule teinte ; un montant sous zéro descend sous la ligne. Aucun chiffre ne
  se lit au seul survol : l'appelant les donne en texte. À plusieurs séries,
  ou quand chaque période se nomme (`chaque`), un long historique défile dans son cadre.
-->
<script lang="ts">
  import { money } from '../format';

  let { nom, series, groupes, chaque = false }: {
    nom: string;
    series: Array<{ nom: string; motif: 'plein' | 'hachure' | 'creux' }>;
    groupes: Array<{ cle: string; label: string; montants: number[] }>;
    /** Chaque période est nommée sous sa barre, même à une seule série. */
    chaque?: boolean;
  } = $props();

  const montants = $derived(groupes.flatMap((g) => g.montants));
  const haut = $derived(Math.max(0, ...montants));
  const bas = $derived(Math.min(0, ...montants));
  const pct = (c: number) => (c / (haut - bas || 1)) * 100;
  const zero = $derived(pct(-bas));
  const large = $derived(chaque || series.length > 1);
  const premier = $derived(groupes[0]?.label ?? '');
  const dernier = $derived(groupes.at(-1)?.label ?? '');

  /** « septembre 2026 » : le mois abrégé, et l'année au premier groupe et en janvier. */
  const ABREGES: Record<string, string> = { janvier: 'janv.', février: 'févr.', avril: 'avr.', juillet: 'juil.', septembre: 'sept.', octobre: 'oct.', novembre: 'nov.', décembre: 'déc.' };
  const mois = (label: string) => ABREGES[label.split(' ')[0]!] ?? label.split(' ')[0]!;
  const annee = (label: string, i: number) => (i === 0 || label.startsWith('janvier') ? label.split(' ')[1] : '');
</script>

{#if series.length > 1}
  <p class="small legende">{#each series as s (s.nom)}<span><span class="trace repere-legende {s.motif}" aria-hidden="true"></span>{s.nom}</span>{/each}</p>
{/if}
<p class="small muted echelle">Échelle : de {money(bas)} à {money(haut)}</p>
<div class="cadre" class:large>
  <div role="img" aria-label="{nom}, de {premier} à {dernier}, {money(bas)} à {money(haut)}" data-graphique>
    <div class="aire" style={large ? `min-width:${groupes.length * 44}px` : ''}>
      <div class="zero trait" style="bottom:{zero}%"></div>
      {#each groupes as g (g.cle)}
        <div class="groupe">
          {#each g.montants as m, i (i)}
            <div class="colonne">
              {#if m !== 0}<div class="trace barre {series[i]!.motif}" style="bottom:{m > 0 ? zero : zero + pct(m)}%;height:{pct(Math.abs(m))}%" title="{g.label} · {series[i]!.nom} : {money(m)}"></div>{/if}
            </div>
          {/each}
        </div>
      {/each}
    </div>
    {#if large}
      <div class="axe small" style="min-width:{groupes.length * 44}px">{#each groupes as g, i (g.cle)}<span>{mois(g.label)}<br />{annee(g.label, i)}</span>{/each}</div>
    {:else}
      <div class="bouts small"><span>{premier}</span>{#if groupes.length > 1}<span>{dernier}</span>{/if}</div>
    {/if}
  </div>
</div>

<style>
  .legende { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 6px 0; }
  .echelle { margin: 4px 0; }
  .cadre { overflow-x: auto; margin-bottom: 8px; }
  .aire { position: relative; display: flex; height: 120px; }
  .cadre:not(.large) .aire { height: 64px; }
  .zero { position: absolute; left: 0; right: 0; }
  .groupe { flex: 1 1 0; min-width: 0; display: flex; justify-content: center; gap: 2px; padding: 0 3px; }
  .cadre:not(.large) .groupe { padding: 0 0.5px; }
  .colonne { position: relative; flex: 1 1 0; min-width: 0; max-width: 24px; }
  .barre { position: absolute; left: 0; right: 0; min-height: 1px; }
  .axe { display: flex; }
  .axe span { flex: 1 1 0; min-width: 0; text-align: center; }
  .bouts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; }
  .axe, .bouts { color: var(--muted); }
</style>
