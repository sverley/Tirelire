// @vitest-environment jsdom
/** #279 — les signaux du haut de l'écran : une ligne fermée, le détail au toucher. La place : dans le navigateur. */
import { describe, expect, it } from 'vitest';
import { app, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous, cliquer, attendre } from './ecran';
import { alive } from '@tirelire/core';

fixerLeJour('2026-10-20');

const signaux = () => tous('main .signal');
const titres = () => signaux().map((s) => t(s.querySelector('.signal-titre strong')));
const titre = (s: Element) => s.querySelector<HTMLButtonElement>('.signal-titre')!;
const gestes = (s: Element) => tous<HTMLButtonElement>('.signal-gestes button', s).map((b) => b.getAttribute('aria-label') ?? t(b));

/** Les cinq signaux à la fois, sur l'exemple : historique ancien, effacement, conflit, horloge, lecture à une autre date. */
async function tousLesSignaux(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer("Charger l'exemple")).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A') && app.asOf === '2026-09-06', 'l’exemple');
  app.asOf = '2026-10-25';
  app.persistance = 'refusee';
  app.conflicts = [{} as never, {} as never];
  app.clocksAhead = [{ site: 'aaaaaaaaaaaa', name: 'Téléphone', days: 3 }];
  await rendu();
}

describe('#279 — les signaux', () => {
  it('[niveau 4] points 1 et 5 : chacun paraît fermé, avec son titre et son geste, dans l’ordre, et le détail ne s’affiche pas', async () => {
    await tousLesSignaux();
    expect(titres()).toEqual([
      expect.stringMatching(/^Dernière opération le /),
      'Le navigateur peut effacer vos données',
      '2 lignes modifiées des deux côtés',
      '« Téléphone » : 3 jours d\'avance',
      'Lecture au 25 oct. 2026',
    ]);
    expect(signaux().map(gestes)).toEqual([['Importer un relevé', 'Saisir une opération'], ['Enregistrer une copie'], ['Voir'], ['Voir'], ['Revenir à aujourd\'hui']]);
    expect(signaux().map((s) => titre(s).getAttribute('aria-expanded'))).toEqual(Array(5).fill('false'));
    expect(tous('main .signal-detail')).toHaveLength(0);
  });

  it('[niveau 4] points 1 et 4 : le titre ouvre et ferme, plusieurs restent ouverts, le détail dit ce que le tableau demande', async () => {
    await tousLesSignaux();
    for (const s of signaux()) await presser(titre(s));
    expect(signaux().map((s) => titre(s).getAttribute('aria-expanded'))).toEqual(Array(5).fill('true'));
    const details = signaux().map((s) => t(s.querySelector('.signal-detail')));
    expect(details[0]).toMatch(/Il y a \d+ jours\..*Lire au /);
    for (const m of [/n’a pas accepté/, /Dernière sauvegarde : /, /Dernière synchronisation : /, /Version bêta/, /Masquer/]) expect(details[1]).toMatch(m);
    expect(details[2]).toMatch(/synchronisation.*retenue.*écartée/);
    expect(details[3]).toContain("L'heure de « Téléphone » a 3 jours d'avance");
    expect(details[4]).toContain('Tous les écrans suivent cette date');
    await presser(titre(signaux()[0]!));
    expect(titre(signaux()[0]!).getAttribute('aria-expanded')).toBe('false');
    expect(tous('main .signal-detail')).toHaveLength(4);
  });

  it('[niveau 4] point 4 : le geste n’ouvre ni ne ferme, et un signal qui reparaît est fermé', async () => {
    await tousLesSignaux();
    await presser(tous<HTMLButtonElement>('.signal-gestes button', signaux()[4]!)[0]!);
    expect(app.readingToday).toBe(true);
    expect(tous('main .signal-detail')).toHaveLength(0);
    await presser(titre(signaux()[0]!));
    app.asOf = '2026-10-25';
    await rendu();
    expect(titre(signaux()[0]!).getAttribute('aria-expanded')).toBe('true');
    app.asOf = '2026-09-06';
    await rendu();
    app.asOf = '2026-10-25';
    await rendu();
    expect(titre(signaux()[0]!).getAttribute('aria-expanded')).toBe('false');
  });
});
