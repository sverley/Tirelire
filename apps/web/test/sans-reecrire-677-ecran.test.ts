// @vitest-environment jsdom
/** Tests du codeur de #677, tour 2, à l'écran, sans navigateur. Données inventées (D84). */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, projet, rendu, t } from './ecran';

const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
const garder = () => carte().querySelector<HTMLInputElement>('.garde input')!;

describe('[niveau 4] #677 — recocher « garder »', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    app.upsert('tirelires', { id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: { mode: 'capped', months: 12 } });
    app.upsert('needs', { id: 'n', tirelireId: 't', kind: 'recurring', amount: 10000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    await ecran('Tirelires');
  });

  it('point 10 : décocher puis recocher sans répondre abandonne la question, et garde le plafond', async () => {
    garder().click();
    await rendu();
    expect(t(carte())).toContain('toutes les périodes depuis l’ouverture');
    garder().click();
    await rendu();
    expect(t(carte())).not.toContain('toutes les périodes depuis l’ouverture');
    expect(garder().checked).toBe(true);
    expect(projet().tirelires[0]!.rollover).toEqual({ mode: 'capped', months: 12 });
  });
});
