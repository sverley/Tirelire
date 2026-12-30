<!--
  Une valeur en escalier de `from` à `to`, à sa propre échelle (#629, points 5 et 14) : le cumul d'une tirelire, qui part
  de zéro et dont le zéro est toujours tracé ; ou, avec `solde`, un solde (#475, point 3 ; #1044) : `points`, le réel
  jusqu'à la date de lecture, d'un trait plein — vide sans partie réelle —, puis `solde.prevu`, d'un trait interrompu, avec
  un repère vertical à la date de lecture, un point au plus bas, et le zéro seulement s'il est dans l'échelle. Ses
  chiffres sont en texte à côté, que l'appelant donne.
-->
<script lang="ts">
  import { money, shortDate } from '../format';

  type Point = { date: string; montant: number };
  let { nom, from, to, points, solde }: { nom: string; from: string; to: string; points: Point[]; solde?: { prevu: Point[]; lecture: string; bas: Point } } = $props();

  const jour = (d: string) => Date.parse(d) / 86_400_000;
  const montants = $derived([...(solde ? solde.prevu : [{ montant: 0 }]), ...points].map((p) => p.montant));
  const max = $derived(Math.max(...montants));
  const min = $derived(Math.min(...montants));
  const x = (d: string) => ((jour(d) - jour(from)) / (jour(to) - jour(from) || 1)) * 1000;
  /** Un solde qui ne varie pas se trace à mi-hauteur. */
  const y = (c: number) => (solde && max === min ? 50 : 4 + ((max - c) / (max - min || 1)) * 92);
  const escalier = (ps: Point[]) => ps.map((p) => `H${x(p.date)}V${y(p.montant)}`).join('');
  const trace = $derived(solde ? (points.length ? `M0 ${y(points[0]!.montant)}${escalier(points)}H${x(solde.lecture)}` : '') : `M0 ${y(0)}${escalier(points)}H1000`);
  /** Le prévu part du solde réel de la date de lecture : ce qui y est encore attendu est une marche de son trait. */
  const tracePrevu = $derived(solde ? `M${x(solde.lecture)} ${y((points.at(-1) ?? solde.prevu[0]!).montant)}${escalier(solde.prevu)}H1000` : '');
  const zero = $derived(min <= 0 && max >= 0);
  const titre = $derived(
    solde
      ? `Solde ${points.length ? 'réel puis prévu' : 'prévu'} ${nom} du ${shortDate(from)} au ${shortDate(to)} : ` +
          (points.length
            ? `réel, ${money(points[0]!.montant)} le ${shortDate(from)} et ${money(points.at(-1)!.montant)} le ${shortDate(solde.lecture)} ; prévu, `
            : `de ${money(solde.prevu[0]!.montant)} le ${shortDate(from)} à `) +
          `${money(solde.prevu.at(-1)!.montant)} le ${shortDate(to)}, au plus bas ${money(solde.bas.montant)} le ${shortDate(solde.bas.date)}`
      : `Évolution de « ${nom} » du ${shortDate(from)} au ${shortDate(to)} : le cumul va de ${money(min)} à ${money(max, true)}`,
  );
</script>

{#snippet echantillon(prevu: boolean)}
  <svg class="echantillon" viewBox="0 0 28 10" aria-hidden="true"><path class="ligne-cumul" class:prevu d="M0 5H28" /></svg>
{/snippet}

{#if solde}
  <p class="small muted legende" data-legende-solde>
    {#if points.length}
      <span>{@render echantillon(false)} réel jusqu’au {shortDate(solde.lecture)},</span> <span>{@render echantillon(true)} prévu ensuite</span>
    {:else}
      <span>{@render echantillon(true)} prévu à partir du {shortDate(solde.lecture)}</span>
    {/if}
  </p>
{/if}
<p class="small muted echelle">Échelle : de {money(min)} à {money(max, !solde)}</p>
<div role="img" aria-label={titre} data-graphique>
  <div class="courbe" class:zero>
    {#if zero}<span class="small muted zero-nom" style="top:{y(0)}%">0 €</span>{/if}
    <svg class="dessin" class:entiere={!!solde} viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      {#if zero}<line class="ligne-zero" x1="0" x2="1000" y1={y(0)} y2={y(0)} vector-effect="non-scaling-stroke" />{/if}
      {#if solde}<line class="ligne-lecture" x1={x(solde.lecture)} x2={x(solde.lecture)} y1="0" y2="100" vector-effect="non-scaling-stroke" />{/if}
      {#if trace}<path class="ligne-cumul" d={trace} vector-effect="non-scaling-stroke" />{/if}
      {#if solde}<path class="ligne-cumul prevu" d={tracePrevu} vector-effect="non-scaling-stroke" />{/if}
    </svg>
    {#if solde}<div class="cadre-bas"><span class="trace plein bas" style="left:{x(solde.bas.date) / 10}%;top:{y(solde.bas.montant)}%"></span></div>{/if}
  </div>
  <div class="bouts small" class:zero><span>{shortDate(from)}</span><span>{shortDate(to)}</span></div>
</div>

<style>
  .echelle, .legende { margin: 4px 0; }
  .legende { display: flex; flex-wrap: wrap; gap: 0 6px; }
  .echantillon { width: 28px; height: 10px; }
  .courbe { position: relative; height: 96px; }
  .zero { padding-left: 34px; }
  .zero-nom { position: absolute; left: 0; transform: translateY(-50%); }
  .dessin { display: block; width: 100%; height: 100%; }
  .entiere { overflow: visible; }
  .ligne-zero { stroke: var(--trait); stroke-width: 1; stroke-dasharray: 4 3; }
  .ligne-lecture { stroke: var(--trait); stroke-width: 1; }
  .ligne-cumul { stroke: var(--accent); stroke-width: 2; fill: none; }
  /* Plus long et plus épais que la ligne du zéro, pour ne pas s'y confondre. */
  .prevu { stroke-width: 2.5; stroke-dasharray: 8 5; }
  .cadre-bas { position: absolute; inset: 0 0 0 0; }
  .zero > .cadre-bas { left: 34px; }
  .bas { position: absolute; width: 10px; height: 10px; border-radius: 50%; transform: translate(-50%, -50%); }
  .bouts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 12px; color: var(--muted); }
</style>
