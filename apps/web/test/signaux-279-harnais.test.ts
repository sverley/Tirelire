// @vitest-environment jsdom
// Harnais d'audit de #279, premier fichier (sans navigateur) : points 1, 4 et 5, hors registre. Le second,
// la place et les seuils (points 2 et 3), est navigateur/signaux-279-harnais.test.ts.
/** #279 — les signaux du haut de l'écran : une ligne fermée, le détail au toucher. */
import { describe, expect, it } from 'vitest';
import { alive, readAlerts, shortDate, TEXTE_DU_RAPPEL } from '@tirelire/core';
import { allerA, app, attendre, cliquer, fixerLeJour, ouvrirLApplication, presser, rendu, rouvrirLApplication, t, tous } from './ecran';

fixerLeJour('2026-10-20');

const signaux = () => tous('main .signal');
const titres = () => signaux().map((s) => t(s.querySelector('.signal-titre strong')));
const titre = (s: Element) => s.querySelector<HTMLButtonElement>('.signal-titre')!;
const gestes = (s: Element) => tous<HTMLButtonElement>('.signal-gestes button', s).map((b) => b.getAttribute('aria-label') ?? t(b));
const etats = () => signaux().map((s) => titre(s).getAttribute('aria-expanded'));
const NOM = 'Téléphone de la salle à manger, celui des courses';

async function chargerLExemple(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer("Charger l'exemple")).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A') && app.asOf === '2026-09-06', 'l’exemple');
  // Le signal sur la sûreté des données est à l’écran où l’application s’ouvre, l’accueil (#987, point 11).
  await presser(tous<HTMLButtonElement>('.topbar .accueil-entree')[0]!);
}

/** Tous les signaux à la fois, sur l'exemple : historique ancien, effacement, conflits, deux horloges, lecture à une autre date. */
async function tousLesSignaux(): Promise<void> {
  await chargerLExemple();
  app.asOf = '2026-10-25';
  app.persistance = 'refusee';
  app.conflicts = [{} as never, {} as never];
  app.clocksAhead = [
    { site: 'aaaaaaaaaaaa', name: NOM, days: 3 },
    { site: 'bbbbbbbbbbbb', days: 1 },
  ];
  await rendu();
}

const derniere = () => readAlerts(app.ledger, { today: app.asOf }, ['staleHistory'])[0]!.lastOperationDate;

describe('#279 — les signaux', () => {
  it('[niveau 1] points 1 et 5 (I10, C5) : tous paraissent ensemble, chacun sur sa ligne, fermé, avec son titre et son geste, dans l’ordre', async () => {
    await tousLesSignaux();
    expect(titres()).toEqual([
      `Dernière opération le ${shortDate(derniere())}`,
      'Le navigateur peut effacer vos données',
      '2 lignes modifiées des deux côtés',
      `« ${NOM} » : 3 jours d'avance`,
      "« bbbbbbbbbbbb » : 1 jour d'avance",
      'Lecture au 25 oct. 2026',
    ]);
    expect(signaux().map(gestes)).toEqual([
      ['Importer un relevé', 'Saisie manuelle'],
      ['Enregistrer une copie'],
      ['Voir'],
      ['Voir'],
      ['Voir'],
      ['Revenir à aujourd\'hui'],
    ]);
    expect(tous('.signal-gestes button', signaux()[0]!).map(t)).toEqual(['Importer', 'Saisie manuelle']);
    expect(etats()).toEqual(Array(6).fill('false'));
    expect(tous('main .signal-detail')).toHaveLength(0);
  });

  it('[niveau 1] point 5 (C5, I10) : sans risque d’effacement, la sauvegarde à faire garde son geste sur la ligne ; « Masquer » ne masque que ce signal', async () => {
    await chargerLExemple();
    app.conflicts = [{} as never];
    await rendu();
    const lecture = 'Lecture au 6 sept. 2026';
    expect(titres()).toEqual(['Sauvegarde à faire', 'Une ligne modifiée des deux côtés', lecture]);
    expect(gestes(signaux()[0]!)).toEqual(['Enregistrer une copie']);
    await presser(titre(signaux()[0]!));
    const detail = t(signaux()[0]!.querySelector('.signal-detail'));
    for (const m of [TEXTE_DU_RAPPEL.jamais, 'Elles ne vivent que sur vos appareils', 'Dernière sauvegarde : ', 'Dernière synchronisation : ', 'Version bêta'])
      expect(detail).toContain(m);
    expect(await cliquer('Masquer')).toBe(true);
    expect(titres()).toEqual(['Une ligne modifiée des deux côtés', lecture]);
  });

  it('[niveau 2] points 1 et 4 : le titre ouvre et ferme, plusieurs restent ouverts, le détail dit ce que le tableau demande', async () => {
    await tousLesSignaux();
    for (const s of signaux()) await presser(titre(s));
    expect(etats()).toEqual(Array(6).fill('true'));
    const details = signaux().map((s) => t(s.querySelector('.signal-detail')));
    expect(details[0]).toMatch(/Il y a \d+ jours\..*prévues depuis restent attendues/);
    expect(details[0]).toContain(`Lire au ${shortDate(derniere())}`);
    for (const m of [/n’a pas accepté/, /Dernière sauvegarde : /, /Dernière synchronisation : /, /Version bêta/, /Masquer/]) expect(details[1]).toMatch(m);
    expect(details[2]).toMatch(/synchronisation.*retenue.*écartée/);
    expect(details[3]).toContain(`L'heure de « ${NOM} » a 3 jours d'avance sur celle de cet appareil.`);
    expect(details[5]).toContain('Tous les écrans suivent cette date');
    await presser(titre(signaux()[0]!));
    expect(titre(signaux()[0]!).getAttribute('aria-expanded')).toBe('false');
    expect(tous('main .signal-detail')).toHaveLength(5);
    app.persistance = 'impossible';
    await rendu();
    // Le même signal reste affiché : il garde son état.
    expect(titre(signaux()[1]!).getAttribute('aria-expanded')).toBe('true');
    expect(t(signaux()[1]!.querySelector('.signal-detail'))).toContain('ne permet pas de les mettre à l’abri');
  });

  it('[niveau 2] point 4 : le geste n’ouvre ni ne ferme ; un signal qui paraît est fermé, et rien de son état ne s’enregistre', async () => {
    await tousLesSignaux();
    // L'écran Synchronisation détaille les conflits : des lignes inventées ne s'y rendent pas.
    app.conflicts = [];
    await rendu();
    // « Lecture au … » ouvert le reste quand un autre geste est pressé ; « Voir » mène à son écran sans rien ouvrir.
    await presser(titre(signaux().at(-1)!));
    await presser(tous<HTMLButtonElement>('.signal-gestes button', signaux()[2]!)[0]!);
    expect(app.view).toBe('sync');
    expect(etats().at(-1)).toBe('true');
    expect(etats().slice(0, -1)).not.toContain('true');
    await presser(tous<HTMLButtonElement>('.signal-gestes button', signaux().at(-1)!)[0]!);
    expect(app.readingToday).toBe(true);
    expect(tous('main .signal-detail')).toHaveLength(0);
    await allerA('Plan');
    app.asOf = '2026-10-25';
    await rendu();
    const lecture = () => signaux().find((s) => t(s).includes('Lecture au'))!;
    expect(titre(lecture()).getAttribute('aria-expanded')).toBe('false');
    await presser(titre(signaux()[0]!));
    app.asOf = '2026-10-26';
    await rendu();
    expect(titre(signaux()[0]!).getAttribute('aria-expanded')).toBe('true');
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    expect(signaux().length).toBeGreaterThan(0);
    expect(etats()).not.toContain('true');
  });

  it('[niveau 3] point 4 : le titre est un bouton, que le clavier atteint et actionne, et dont le nom est le titre et l’état', async () => {
    await tousLesSignaux();
    for (const s of signaux()) {
      const b = titre(s);
      // Un bouton natif : Entrée et Espace l'actionnent sans code.
      expect([b.tagName, b.type, b.disabled, b.tabIndex]).toEqual(['BUTTON', 'button', false, 0]);
      expect(b.getAttribute('aria-label')).toBeNull();
      expect(b.querySelector('[aria-hidden="true"]')!.textContent).toBe('▸');
      expect(b.querySelector('button')).toBeNull();
    }
    await presser(titre(signaux()[0]!));
    expect(titre(signaux()[0]!).querySelector('[aria-hidden="true"]')!.textContent).toBe('▾');
  });
});
