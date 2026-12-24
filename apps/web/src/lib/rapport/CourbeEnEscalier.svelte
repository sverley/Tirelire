<!--
  Le cumul d'une tirelire en escalier (#629, points 5 et 14), à sa propre échelle : le zéro tracé et nommé, qui
  est le niveau de la date de départ, puis la date de lecture. Ses chiffres sont dans le détail, que l'appelant donne.
-->
<script lang="ts">
  import { money, shortDate } from '../format';

  let { nom, from, to, points }: { nom: string; from: string; to: string; points: Array<{ date: string; cumulative: number }> } = $props();

  const jour = (d: string) => Date.parse(d) / 86_400_000;
  const haut = $derived(Math.max(0, ...points.map((p) => p.cumulative)));
  const bas = $derived(Math.min(0, ...points.map((p) => p.cumulative)));
  const x = (d: string) => ((jour(d) - jour(from)) / (jour(to) - jour(from) || 1)) * 1000;
  const y = (c: number) => 4 + ((haut - c) / (haut - bas || 1)) * 92;
  const trace = $derived(`M0 ${y(0)}${points.map((p) => `H${x(p.date)}V${y(p.cumulative)}`).join('')}H1000`);
</script>

<p class="small muted echelle">Échelle : de {money(bas)} à {money(haut, true)}</p>
<div role="img" aria-label="Évolution de « {nom} » du {shortDate(from)} au {shortDate(to)} : le cumul va de {money(bas)} à {money(haut, true)}" data-graphique>
  <div class="courbe">
    <span class="small muted zero-nom" style="top:{y(0)}%">0 €</span>
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      <line class="ligne-zero" x1="0" x2="1000" y1={y(0)} y2={y(0)} vector-effect="non-scaling-stroke" />
      <path class="ligne-cumul" d={trace} vector-effect="non-scaling-stroke" />
    </svg>
  </div>
  <div class="bouts small"><span>{shortDate(from)}</span><span>{shortDate(to)}</span></div>
</div>

<style>
  .echelle { margin: 4px 0; }
  .courbe { position: relative; height: 96px; padding-left: 34px; }
  .zero-nom { position: absolute; left: 0; transform: translateY(-50%); }
  svg { display: block; width: 100%; height: 100%; }
  .ligne-zero { stroke: var(--trait); stroke-width: 1; stroke-dasharray: 4 3; }
  .ligne-cumul { stroke: var(--accent); stroke-width: 2; fill: none; }
  .bouts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; padding-left: 34px; color: var(--muted); }
</style>
