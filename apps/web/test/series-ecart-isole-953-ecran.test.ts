// @vitest-environment jsdom
/**
 * #953, points 8 et 9 — un écart isolé se dit sur la ligne de sa série, au Bilan, et garder la série le
 * rapproche de l'occurrence qu'il tient. Tests du codeur ; données inventées (D17).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, shortDate, type Operation } from '@tirelire/core';
import { allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const CC = 'acc-principal';
let n = 0;
const op = (date: string, label: string, amount: number): Operation => ({ id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(amount), state: 'untreated' });
/** Treize mois de mars 2025 à mars 2026, le `jour`, sauf l'opération de rang `rang`. */
const treize = (label: string, jour: string, amount: number, rang = -1, date = '', autre = amount) =>
  Array.from({ length: 13 }, (_, i) => op(i === rang ? date : `${2025 + Math.floor((i + 2) / 12)}-${String(((i + 2) % 12) + 1).padStart(2, '0')}-${jour}`, label, i === rang ? autre : amount));

const bloc = () => document.querySelector<HTMLElement>('.series-reperees')!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte))!;
const ecarts = () => tous<HTMLElement>('.series-reperees .serie').map((s) => tous<HTMLElement>('.ecart', s).map(t));
const net = (s: string) => s.replace(/\s/g, ' ');

async function bilanSur(operations: Operation[]) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(...operations);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('À ajuster');
}

describe('[niveau 4] #953 · 8 et 9. l’écart à l’écran', () => {
  it('la ligne dit la date attendue, le montant habituel, ou les deux ; rien sans écart ; garder rapproche tout', async () => {
    await bilanSur([
      ...treize('VIR RECU DE: EMPLOYEUR MOTIF: PAIE', '25', 2000, 9, '2025-12-19'),
      ...treize('PRLV ASSURANCE PRET', '05', -40, 4, '2025-07-12', -46.5),
      ...treize('PRLV SALLE DE SPORT', '05', -30, 4, '2025-07-05', -33),
      ...treize('PRLV TELEPHONE', '05', -10),
    ]);
    await presser(bouton(bloc(), 'Voir les séries ('));
    expect(ecarts().map((l) => l.map(net))).toEqual([
      [`Écart : le ${shortDate('2025-12-19')}, au lieu du ${shortDate('2025-12-25')}`],
      [`Écart : 46,50 € le ${shortDate('2025-07-12')}, au lieu de 40,00 € le ${shortDate('2025-07-05')}`],
      [`Écart : 33,00 € le ${shortDate('2025-07-05')}, au lieu de 30,00 €`],
      [],
    ]);
    const paie = tous<HTMLElement>('.series-reperees .serie')[0]!;
    await presser(bouton(paie, 'Garder'));
    expect(projet().plannedFlows).toHaveLength(0);
    await presser(document.querySelector<HTMLElement>('.panneau-flux .btn.primary')!);
    const reprises = projet().operations.filter((o) => o.plannedFlowId);
    expect(reprises).toHaveLength(13);
    expect(reprises.find((o) => o.date === '2025-12-19')!.plannedDate).toBe('2025-12-25');
    expect(ecarts()).toHaveLength(3);
  });

  it('une série arrêtée dit aussi ses écarts', async () => {
    await bilanSur([...treize('PRLV SALLE DE SPORT', '05', -30, 4, '2025-07-12'), op('2026-06-30', 'PRLV DIVERS', -4)]);
    await presser(bouton(bloc(), 'Voir les séries arrêtées'));
    expect(ecarts()).toEqual([[`Écart : le ${shortDate('2025-07-12')}, au lieu du ${shortDate('2025-07-05')}`]]);
  });
});
