/**
 * #532, tests du codeur (second tour) : le seuil d'une série arrêtée, une seule occurrence manquée une
 * fois sa tolérance passée (« Fait quand », point 1, porteur 20/12). `stoppedSeriesEnd` lu à
 * L = 30/11/2026, chaque opération tombant à sa date du rythme.
 */
import { describe, expect, it } from 'vitest';
import { normalizeLabel, stoppedSeriesEnd, type Operation } from '../src';

const L = '2026-11-30';
const pad = (x: number) => String(x).padStart(2, '0');

function ops(dates: string[]): Operation[] {
  return dates.map((date, i) => ({ id: `o${i}`, accountId: 'cc', origin: 'imported', date, label: 'PRLV X', normalizedLabel: normalizeLabel('PRLV X'), amount: -1000, state: 'untreated' }));
}
/** Des dates mensuelles, de `n` mois, finissant au mois `fin` (AAAA-MM), au jour `jour`. */
function mensuelles(fin: string, jour: number, n: number, pas = 1): string[] {
  const [y, m] = fin.split('-').map(Number) as [number, number];
  const out: string[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const t = y * 12 + (m - 1) - k * pas;
    out.push(`${Math.floor(t / 12)}-${pad((t % 12) + 1)}-${pad(jour)}`);
  }
  return out;
}
function hebdo(fin: string, n: number): string[] {
  const out: string[] = [];
  const f = new Date(`${fin}T00:00:00Z`).getTime();
  for (let k = n - 1; k >= 0; k--) out.push(new Date(f - k * 7 * 86400000).toISOString().slice(0, 10));
  return out;
}
const MOIS = { interval: 1, unit: 'month' } as const;
const arretee = (dates: string[], gap: { interval: number; unit: 'week' | 'month' | 'year' }) => stoppedSeriesEnd({ operations: ops(dates), gap }, L);

describe('#532 · 1 — une seule occurrence manquée, une fois sa tolérance passée', () => {
  it('[niveau 4] mensuelle ancrée le 05 : dernière le 05/10 arrêtée, F = 05/10 ; dernière le 05/11 en cours', () => {
    expect(arretee(mensuelles('2026-10', 5, 6), MOIS)).toBe('2026-10-05');
    expect(arretee(mensuelles('2026-11', 5, 6), MOIS)).toBeUndefined();
  });
  it('[niveau 4] mensuelle ancrée le 25 : dernière le 25/10, en cours (25/11 + 5 = 30/11, pas avant L)', () => {
    expect(arretee(mensuelles('2026-10', 25, 6), MOIS)).toBeUndefined();
  });
  it('[niveau 4] hebdomadaire : dernière le 21/11 arrêtée ; dernière le 22/11 en cours', () => {
    expect(arretee(hebdo('2026-11-21', 8), { interval: 1, unit: 'week' })).toBe('2026-11-21');
    expect(arretee(hebdo('2026-11-22', 8), { interval: 1, unit: 'week' })).toBeUndefined();
  });
  it('[niveau 4] trimestrielle ancrée le 01 : dernière le 01/08 arrêtée ; dernière le 01/09 en cours', () => {
    const tri = { interval: 3, unit: 'month' } as const;
    expect(arretee(mensuelles('2026-08', 1, 4, 3), tri)).toBe('2026-08-01');
    expect(arretee(mensuelles('2026-09', 1, 4, 3), tri)).toBeUndefined();
  });
  it('[niveau 4] annuelle : dernière le 10/11/2025 arrêtée ; dernière le 10/12/2025 en cours', () => {
    const an = { interval: 1, unit: 'year' } as const;
    expect(arretee(['2022-11-10', '2023-11-10', '2024-11-10', '2025-11-10'], an)).toBe('2025-11-10');
    expect(arretee(['2022-12-10', '2023-12-10', '2024-12-10', '2025-12-10'], an)).toBeUndefined();
  });
  it('[niveau 4] la salle de sport du constat (mensuelle, dernière le 05/06/2022) : arrêtée, F = 05/06/2022', () => {
    expect(arretee(mensuelles('2022-06', 5, 18), MOIS)).toBe('2022-06-05');
  });
});
