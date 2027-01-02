/**
 * Le report d'une tirelire (D05, D29, #680) : ce que devient, en fin de période, ce qu'elle n'a pas dépensé.
 * Une liste dont le premier vaut depuis l'ouverture, et chacun des suivants à partir de sa date. Celui d'une
 * période est le dernier dont la date est au plus tard son premier jour, comme un besoin (D50) : tout ce qui
 * se lit du report se lit par ce fichier.
 */
import { addDays, longDate } from './dates.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';
import type { DatedRollover, ISODate, Rollover, Tirelire } from './model.js';

/** Ce dont le report se lit : une tirelire, ou celle que l'exemple propose. */
type AvecReport = Pick<Tirelire, 'rollover'>;

const sansDate = (r: DatedRollover): Rollover => (r.mode === 'capped' ? { mode: 'capped', months: r.months } : { mode: r.mode });

/** Les reports déclarés, dans l'ordre ; sans rien de déclaré, illimité depuis l'ouverture. */
export const rolloversOf = (t: AvecReport): DatedRollover[] => (t.rollover?.length ? t.rollover : [{ mode: 'unlimited' }]);

/** Le report de la période qui commence ce jour-là. */
export function rolloverOn(t: AvecReport, periodStart: ISODate): Rollover {
  const reports = rolloversOf(t);
  return sansDate(reports.filter((r) => !r.from || r.from <= periodStart).at(-1) ?? reports[0]!);
}

/** Le dernier report déclaré, commencé ou non : ce que montrent la case « garder » et le panneau (#680, point 9). */
export const declaredRollover = (t: AvecReport): Rollover => sansDate(rolloversOf(t).at(-1)!);

/** Le dernier report déclaré garde-t-il ce qui n'est pas dépensé, plafonné ou non ? */
export const keepsRest = (t: AvecReport): boolean => declaredRollover(t).mode !== 'none';

export const sameRollover = (a: Rollover, b: Rollover): boolean => a.mode === b.mode && (a.mode !== 'capped' || b.mode !== 'capped' || a.months === b.months);

/** Les deux déclarent-elles les mêmes reports, aux mêmes dates ? */
export function sameRollovers(a: AvecReport, b: AvecReport): boolean {
  const [x, y] = [rolloversOf(a), rolloversOf(b)];
  return x.length === y.length && x.every((r, i) => r.from === y[i]!.from && sameRollover(r, y[i]!));
}

/** Les reports de la tirelire quand celui-ci vaut à partir de `from` : ceux d'avant restent, ceux de ce jour ou d'après partent (#680, point 6). */
export function rolloversWith(t: AvecReport, r: Rollover, from: ISODate): DatedRollover[] {
  const gardes = rolloversOf(t).filter((x, i) => i === 0 || x.from! < from);
  return sameRollover(gardes.at(-1)!, r) ? gardes : [...gardes, { ...sansDate(r), from }];
}

/**
 * Le report que demande la case « garder », ou rien si c'est le dernier déclaré. Revenir sur un report qui n'a
 * pas commencé redemande celui de la période en cours, son plafond compris (#680, point 7).
 */
export function askedRollover(t: AvecReport, keep: boolean, periodStart: ISODate): Rollover | undefined {
  if (keep === keepsRest(t)) return undefined;
  const enCours = rolloverOn(t, periodStart);
  return keep ? (enCours.mode === 'none' ? { mode: 'unlimited' } : enCours) : { mode: 'none' };
}

/** Un report, en quelques mots. */
export function rolloverText(r: Rollover): string {
  if (r.mode === 'none') return 'libéré en fin de période';
  return r.mode === 'unlimited' ? 'gardé' : `gardé jusqu’à un plafond de ${r.months} période${r.months > 1 ? 's' : ''} de mise de côté`;
}

/** Ce que dit la carte tant que le dernier report déclaré n'a pas commencé : ce qui vaut d'ici là, puis à partir de quand (#680, point 9) ; sinon rien. */
export function pendingRolloverText(t: AvecReport, asOf: ISODate, startDay: number): string {
  const enCours = budgetPeriodContaining(asOf, startDay).start;
  // Une date en milieu de période ne commence qu'à la suivante ; de deux dates de la même période, la dernière vaut.
  const aVenir = new Map<ISODate, Rollover>();
  for (const r of rolloversOf(t)) {
    if (!r.from || r.from <= enCours) continue;
    const p = budgetPeriodContaining(r.from, startDay);
    aVenir.set(p.start < r.from ? nextPeriod(p, startDay).start : p.start, r);
  }
  const suites = [...aVenir];
  if (!suites.length) return '';
  return `Jusqu’au ${longDate(addDays(suites[0]![0], -1))}, ce qui n’a pas été dépensé est ${rolloverText(rolloverOn(t, enCours))} ; ${suites.map(([d, r]) => `à partir du ${longDate(d)}, ${rolloverText(r)}`).join(' ; ')}.`;
}
