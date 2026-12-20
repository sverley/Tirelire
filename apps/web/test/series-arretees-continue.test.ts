// @vitest-environment jsdom
/**
 * #532, tests du codeur (second tour) : le panneau qui garde une série arrêtée dit sa fin comme la
 * période de validité d'un flux, et offre de la refuser, « La série continue » (« Fait quand », point 3,
 * porteur 20/12 : « Cette modification doit être approuvée »). L'application est montée sous jsdom
 * (`ecran.ts`), sur un projet sans budget ni tirelire.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const CC = 'acc-principal';
const SPORT = 'PRLV SEPA SALLE DE SPORT';
const LOYER = 'PRLV SEPA LOYER IMMO';
let n = 0;
function op(date: string, label: string, amount: number): Operation {
  return { id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}
const pad = (x: number) => String(x).padStart(2, '0');

/** La salle de sport du constat, de janvier 2021 à juin 2022 ; un loyer jusqu'en novembre 2026 fixe L. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  for (let t = 2021 * 12; t <= 2026 * 12 + 10; t++) {
    const d = `${Math.floor(t / 12)}-${pad((t % 12) + 1)}-05`;
    l.operations.push(op(d, LOYER, -euros(700)));
    if (t <= 2022 * 12 + 5) l.operations.push(op(d, SPORT, -euros(29)));
  }
  return l;
}

const bloc = () => document.querySelector<HTMLElement>('.series-reperees')!;
const panneau = () => document.querySelector<HTMLElement>('.panneau-flux')!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte));
const sport = () => tous<HTMLElement>('.series-reperees .liste-series-arretees .serie').find((s) => t(s).includes('SALLE DE SPORT'))!;
const primaire = () => panneau().querySelector<HTMLButtonElement>('button.primary[type="submit"]')!;

async function panneauSport(geste: 'Garder' | 'Modifier'): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(historique());
  await rendu();
  await allerA('Bilan');
  await presser(bouton(bloc(), 'Voir les séries arrêtées')!);
  await presser(bouton(sport(), geste)!);
}

describe('#532 · 3 — la fin présumée s’approuve ou se refuse', () => {
  it('[niveau 4] la fin s’écrit comme la période de validité d’un flux : « jusqu’au 5 juin 2022 »', async () => {
    await panneauSport('Garder');
    expect(t(panneau())).toContain('jusqu’au 5 juin 2022');
    expect(t(panneau())).not.toContain('05/06/2022');
  });

  for (const geste of ['Garder', 'Modifier'] as const) {
    it(`[niveau 4] I10 · ${geste} : « La série continue » retire la fin, sans rien écrire ; on revient à F ; enregistré, le flux n’a pas de date de fin`, async () => {
      await panneauSport(geste);
      const avant = JSON.stringify(projet());
      await presser(bouton(panneau(), 'La série continue')!);
      expect(t(panneau())).not.toContain('jusqu’au');
      expect(bouton(panneau(), 'La série continue')).toBeUndefined();
      expect(JSON.stringify(projet())).toBe(avant);
      await presser(bouton(panneau(), 'Revenir à la fin du 5 juin 2022')!);
      expect(t(panneau())).toContain('jusqu’au 5 juin 2022');
      expect(JSON.stringify(projet())).toBe(avant);
      await presser(bouton(panneau(), 'La série continue')!);
      await presser(primaire());
      expect(t(bloc())).toContain('il reprend 18 opérations');
      const flux = projet().plannedFlows;
      expect(flux).toHaveLength(1);
      expect(flux[0]!.activeTo).toBeUndefined();
    });
  }

  it('[niveau 4] sans le geste, le flux enregistré porte F', async () => {
    await panneauSport('Garder');
    await presser(primaire());
    expect(projet().plannedFlows[0]!.activeTo).toBe('2022-06-05');
  });
});
