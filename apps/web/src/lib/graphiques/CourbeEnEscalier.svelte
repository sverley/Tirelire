<!--
  Une valeur en escalier de `from` à `to`, à sa propre échelle (#629, points 5 et 14 ; #475, point 3) : le cumul d'une
  tirelire, qui part de zéro et dont le zéro est toujours tracé ; ou, avec `bas`, le solde prévu d'un compte, qui part de
  son premier point, marque son point le plus bas et ne trace le zéro que s'il est dans l'échelle. Ses chiffres sont en
  texte à côté, que l'appelant donne.
-->
<script lang="ts">
  import { money, shortDate } from '../format';

  type Point = { date: string; montant: number };
  let { nom, from, to, points, bas }: { nom: string; from: string; to: string; points: Point[]; bas?: Point } = $props();

  const jour = (d: string) => Date.parse(d) / 86_400_000;
  const montants = $derived([...(bas ? [] : [0]), ...points.map((p) => p.montant)]);
  const max = $derived(Math.max(...montants));
  const min = $derived(Math.min(...montants));
  const x = (d: string) => ((jour(d) - jour(from)) / (jour(to) - jour(from) || 1)) * 1000;
  /** Un solde qui ne varie pas se trace à mi-hauteur. */
  const y = (c: number) => (bas && max === min ? 50 : 4 + ((max - c) / (max - min || 1)) * 92);
  const trace = $derived(`M0 ${y(bas ? points[0]!.montant : 0)}${points.map((p) => `H${x(p.date)}V${y(p.montant)}`).join('')}H1000`);
  const zero = $derived(min <= 0 && max >= 0);
  const titre = $derived(
    bas
      ? `Solde prévu de « ${nom} » du ${shortDate(from)} au ${shortDate(to)} : de ${money(points[0]!.montant)} à ${money(points.at(-1)!.montant)}, au plus bas ${money(bas.montant)} le ${shortDate(bas.date)}`
      : `Évolution de « ${nom} » du ${shortDate(from)} au ${shortDate(to)} : le cumul va de ${money(min)} à ${money(max, true)}`,
  );
</script>

<p class="small muted echelle">Échelle : de {money(min)} à {money(max, !bas)}</p>
<div role="img" aria-label={titre} data-graphique>
  <div class="courbe" class:zero>
    {#if zero}<span class="small muted zero-nom" style="top:{y(0)}%">0 €</span>{/if}
    <svg class:entiere={!!bas} viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      {#if zero}<line class="ligne-zero" x1="0" x2="1000" y1={y(0)} y2={y(0)} vector-effect="non-scaling-stroke" />{/if}
      <path class="ligne-cumul" d={trace} vector-effect="non-scaling-stroke" />
    </svg>
    {#if bas}<div class="cadre-bas"><span class="trace plein bas" style="left:{x(bas.date) / 10}%;top:{y(bas.montant)}%"></span></div>{/if}
  </div>
  <div class="bouts small" class:zero><span>{shortDate(from)}</span><span>{shortDate(to)}</span></div>
</div>

<style>
  .echelle { margin: 4px 0; }
  .courbe { position: relative; height: 96px; }
  .zero { padding-left: 34px; }
  .zero-nom { position: absolute; left: 0; transform: translateY(-50%); }
  svg { display: block; width: 100%; height: 100%; }
  .entiere { overflow: visible; }
  .ligne-zero { stroke: var(--trait); stroke-width: 1; stroke-dasharray: 4 3; }
  .ligne-cumul { stroke: var(--accent); stroke-width: 2; fill: none; }
  .cadre-bas { position: absolute; inset: 0 0 0 0; }
  .zero > .cadre-bas { left: 34px; }
  .bas { position: absolute; width: 10px; height: 10px; border-radius: 50%; transform: translate(-50%, -50%); }
  .bouts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; color: var(--muted); }
</style>
