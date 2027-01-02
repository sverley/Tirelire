// @vitest-environment jsdom
// Harnais d'audit de #994, premier fichier (sans navigateur), hors registre : il reprend et amende celui de #279
// (points 1, 4 et 5). Le second, la place et les seuils, est navigateur/signaux-279-harnais.test.ts.
/**
 * #279 — chaque signal tient sur une ligne fermée, le détail au toucher. #994 — à plusieurs, une seule ligne dit leur
 * nombre et ouvre un panneau qui les montre ainsi. Les tests « #994 » de la fin portent le numéro du point de son
 * « Fait quand » ; ceux du codeur y sont repris et complétés.
 */
import { describe, expect, it } from 'vitest';
import { alive, readAlerts, shortDate, TEXTE_DU_RAPPEL } from '@tirelire/core';
import { allerA, app, attendre, cliquer, fixerLeJour, ouvrirLApplication, ouvrirLePanneau, presser, rendu, rouvrirLApplication, t, tous } from './ecran';
import { apresLaV04, demanderLOuverture } from './reprise-818-scene';

fixerLeJour('2026-10-20');

const ligne = () => document.querySelector<HTMLButtonElement>('main .signaux-ligne');
const panneau = () => document.querySelector<HTMLDialogElement>('main dialog');
const texteDeLaLigne = () => t(ligne()).replace(/ ?›$/, '');
/** Les signaux montrés : ceux du panneau quand il est ouvert, celui de l'écran sinon (la ligne de leur nombre n'en est pas un). */
const signaux = () => tous(panneau() ? 'main dialog .signal' : 'main .signal:not(.signaux-ligne)');
/** Au-dessus de l'écran, à plusieurs : la ligne des signaux, seule, et aucun signal (#994, point 3). */
function seuleLaLigne(dit: string): void {
  expect(texteDeLaLigne()).toBe(dit);
  expect(tous('main .signal')).toHaveLength(1);
  expect(panneau()).toBeNull();
}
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
    seuleLaLigne('6 signaux, dont « Le navigateur peut effacer vos données »');
    await ouvrirLePanneau();
    expect(titres()).toEqual([
      `Dernière opération le ${shortDate(derniere())}`,
      'Le navigateur peut effacer vos données',
      '2 lignes modifiées des deux côtés',
      `« ${NOM} » : 3 jours d'avance`,
      "« bbbbbbbbbbbb » : 1 jour d'avance",
      'Situation au 25 oct. 2026',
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
    seuleLaLigne('3 signaux, dont « Sauvegarde à faire »');
    await ouvrirLePanneau();
    const lecture = 'Situation au 6 sept. 2026';
    expect(titres()).toEqual(['Sauvegarde à faire', 'Une ligne modifiée des deux côtés', lecture]);
    expect(gestes(signaux()[0]!)).toEqual(['Enregistrer une copie']);
    await presser(titre(signaux()[0]!));
    const detail = t(signaux()[0]!.querySelector('.signal-detail'));
    for (const m of [TEXTE_DU_RAPPEL.jamais, 'Elles ne vivent que sur vos appareils', 'Dernière sauvegarde : ', 'Dernière synchronisation : ', 'Version bêta'])
      expect(detail).toContain(m);
    expect(await cliquer('Masquer')).toBe(true);
    expect(titres()).toEqual(['Une ligne modifiée des deux côtés', lecture]);
    expect(texteDeLaLigne()).toBe('2 signaux');
  });

  it('[niveau 2] points 1 et 4 : le titre ouvre et ferme, plusieurs restent ouverts, le détail dit ce que le tableau demande', async () => {
    await tousLesSignaux();
    await ouvrirLePanneau();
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
    await ouvrirLePanneau();
    // « Lecture au … » ouvert le reste quand un autre geste, qui laisse sur place, est pressé ; aucun ne s'ouvre.
    await presser(titre(signaux().at(-1)!));
    expect(await cliquer('Enregistrer une copie')).toBe(true);
    await attendre(() => app.sauvegarde !== undefined, 'la copie');
    await rendu();
    expect(etats().at(-1)).toBe('true');
    expect(etats().slice(0, -1)).not.toContain('true');
    // « Voir » mène à son écran sans rien ouvrir : de retour, tout est fermé.
    await presser(tous<HTMLButtonElement>('.signal-gestes button', signaux()[2]!)[0]!);
    expect(app.view).toBe('sync');
    expect(tous('main .signal-detail')).toHaveLength(0);
    await allerA('Plan');
    await ouvrirLePanneau();
    expect(etats()).not.toContain('true');
    await presser(tous<HTMLButtonElement>('.signal-gestes button', signaux().at(-1)!)[0]!);
    expect(app.readingToday).toBe(true);
    expect(tous('main .signal-detail')).toHaveLength(0);
    app.asOf = '2026-10-25';
    await rendu();
    const lecture = () => signaux().find((s) => t(s).includes('Situation au'))!;
    expect(titre(lecture()).getAttribute('aria-expanded')).toBe('false');
    await presser(titre(signaux()[0]!));
    app.asOf = '2026-10-26';
    await rendu();
    expect(titre(signaux()[0]!).getAttribute('aria-expanded')).toBe('true');
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    app.persistance = 'refusee';
    app.asOf = '2026-10-25';
    await rendu();
    expect(panneau()).toBeNull();
    await ouvrirLePanneau();
    expect(signaux().length).toBeGreaterThan(0);
    expect(etats()).not.toContain('true');
  });

  it('[niveau 3] point 4 : le titre est un bouton, que le clavier atteint et actionne, et dont le nom est le titre et l’état', async () => {
    await tousLesSignaux();
    await ouvrirLePanneau();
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

const fermer = async (comment: 'commande' | 'echap' | 'dehors') => {
  if (comment === 'commande') await presser(tous<HTMLButtonElement>('.signaux-tete button', panneau()!)[0]!);
  else if (comment === 'dehors') await presser(panneau()!);
  else {
    panneau()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await rendu();
  }
};

describe('#994 — à plusieurs signaux', () => {
  it('[niveau 1] point 7 (I10) : le nombre de la ligne est exact et le panneau montre chacun des signaux comptés ; la sûreté des données laisse la place à un enregistrement refusé', async () => {
    await tousLesSignaux();
    app.llmRecu = { receipts: [], setAside: 1 } as never;
    await rendu();
    seuleLaLigne('7 signaux, dont « Le navigateur peut effacer vos données »');
    await ouvrirLePanneau();
    expect(signaux()).toHaveLength(7);
    expect(titres()).toContain('Des lignes d’un LLM sont écartées');
    expect(new Set(titres()).size).toBe(7);
    await fermer('commande');
    app.enregistrementRefuse = true;
    await rendu();
    seuleLaLigne('6 signaux');
    await ouvrirLePanneau();
    expect(signaux()).toHaveLength(6);
    expect(titres()).not.toContain('Le navigateur peut effacer vos données');
  });

  it('[niveau 1] point 8 (C4, C5) : le titre sur la sûreté des données se lit sans geste, et « Enregistrer une copie » est à un geste seul, à deux réuni à d’autres', async () => {
    await chargerLExemple();
    // Sans aucun geste : la ligne nomme la sauvegarde.
    seuleLaLigne('2 signaux, dont « Sauvegarde à faire »');
    expect(app.sauvegarde).toBeUndefined();
    await presser(ligne()!);
    expect(await cliquer('Enregistrer une copie')).toBe(true);
    await attendre(() => app.sauvegarde !== undefined, 'la copie, en deux gestes');

    await ouvrirLApplication();
    app.persistance = 'refusee';
    await rendu();
    expect(ligne()).toBeNull();
    expect(titres()).toEqual(['Le navigateur peut effacer vos données']);
    expect(app.sauvegarde).toBeUndefined();
    expect(await cliquer('Enregistrer une copie')).toBe(true);
    await attendre(() => app.sauvegarde !== undefined, 'la copie, en un geste');
  });

  it('[niveau 2] point 1 (#818) : la reprise est un signal, en tête, avec « J’ai vu » sur sa ligne et ses phrases dans son détail', async () => {
    await apresLaV04();
    await demanderLOuverture();
    app.asOf = '2028-01-15';
    await rendu();
    await ouvrirLePanneau();
    expect(titres()[0]).toBe('Vos données sont reprises');
    expect(signaux().length).toBeGreaterThan(1);
    const reprise = signaux()[0]!;
    expect(gestes(reprise)).toEqual(['J’ai vu']);
    expect(reprise.classList.contains('warn')).toBe(false);
    expect(t(reprise)).not.toContain('paires d’opérations');
    await presser(titre(reprise));
    expect(t(reprise.querySelector('.signal-detail'))).toContain('paires d’opérations');
    expect(await cliquer('J’ai vu')).toBe(true);
    expect(titres()).not.toContain('Vos données sont reprises');
    expect(app.reprise).toBeFalsy();
  });

  it('[niveau 2] points 2 et 3 : sans signal rien, un seul sur sa ligne, à plusieurs la ligne seule, qui suit l’écran et n’avertit que si un signal compté avertit', async () => {
    await ouvrirLApplication();
    expect(tous('main .signal')).toHaveLength(0);
    app.asOf = '2028-01-15';
    await rendu();
    expect(ligne()).toBeNull();
    expect(titres()).toEqual(['Situation au 15 janv. 2028']);
    app.clocksAhead = [{ site: 'aaaaaaaaaaaa', days: 2 }];
    await rendu();
    seuleLaLigne('2 signaux');
    expect(ligne()!.classList.contains('warn')).toBe(true);
    expect([ligne()!.tagName, ligne()!.type, ligne()!.disabled]).toEqual(['BUTTON', 'button', false]);
    expect(ligne()!.querySelector('[aria-hidden="true"]')!.textContent).toBe('›');
    // Sur l'écran Synchronisation, l'appareil en avance ne paraît pas : la date de lecture revient sur sa ligne.
    app.go('sync');
    await rendu();
    expect(ligne()).toBeNull();
    expect(titres()).toEqual(['Situation au 15 janv. 2028']);
    // La reprise et la date de lecture n'avertissent ni l'une ni l'autre.
    await apresLaV04();
    await demanderLOuverture();
    app.signalDonneesMasque = true;
    app.asOf = app.ledger.operations.map((o) => o.date).sort().at(-1)!;
    await rendu();
    seuleLaLigne('2 signaux');
    expect(ligne()!.classList.contains('warn')).toBe(false);
  });

  it('[niveau 2] points 4 et 5 : le panneau « Signaux » ; « Fermer », Échap et un toucher hors de lui le ferment, un geste sur place le laisse ouvert', async () => {
    await tousLesSignaux();
    for (const comment of ['commande', 'echap', 'dehors'] as const) {
      await presser(ligne()!);
      expect(t(panneau()!.querySelector('h2'))).toBe('Signaux');
      expect(signaux()).toHaveLength(6);
      await fermer(comment);
      await attendre(() => !panneau() && document.activeElement === ligne(), `la fermeture par ${comment}`);
    }
    await presser(ligne()!);
    // Un toucher dans le panneau ne le ferme pas.
    await presser(panneau()!.querySelector<HTMLElement>('.signaux-corps')!);
    expect(panneau()).not.toBeNull();
    for (const s of signaux()) await presser(titre(s));
    for (const geste of ['Enregistrer une copie', 'Lire au', 'Masquer', 'Revenir à aujourd']) {
      expect(await cliquer(geste), geste).toBe(true);
      await rendu();
      expect(panneau(), geste).not.toBeNull();
    }
    expect(app.readingToday).toBe(true);
  });

  it('[niveau 2] points 5 et 6 : un geste qui mène ailleurs le ferme ; sous deux signaux le dernier paraît sur sa ligne ; rien ne s’ouvre seul', async () => {
    await chargerLExemple();
    app.asOf = '2028-01-15';
    await rendu();
    await presser(ligne()!);
    expect(await cliquer('Saisie manuelle')).toBe(true);
    expect(app.view).toBe('entries');
    expect(panneau()).toBeNull();
    await allerA('Plan');
    expect(panneau()).toBeNull();
    // Sur l'accueil : la sûreté des données et la date de lecture.
    await presser(tous<HTMLButtonElement>('.topbar .accueil-entree')[0]!);
    await presser(ligne()!);
    expect(await cliquer('Revenir à aujourd')).toBe(true);
    expect(ligne()).toBeNull();
    expect(panneau()).toBeNull();
    expect(signaux()).toHaveLength(1);
    app.asOf = '2028-01-15';
    await rendu();
    expect(ligne()).not.toBeNull();
    expect(panneau()).toBeNull();
    await presser(ligne()!);
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    expect(panneau()).toBeNull();
  });

  it('[niveau 3] point 11 : le panneau est une boîte de dialogue nommée « Signaux », qui reçoit le clavier et le garde', async () => {
    await tousLesSignaux();
    expect(ligne()!.getAttribute('aria-haspopup')).toBe('dialog');
    await presser(ligne()!);
    const boite = panneau()!;
    expect(boite.tagName).toBe('DIALOG');
    expect(t(document.getElementById(boite.getAttribute('aria-labelledby')!))).toBe('Signaux');
    const cibles = tous<HTMLButtonElement>('button', boite);
    expect(t(cibles[0])).toBe('Fermer');
    expect(document.activeElement).toBe(cibles[0]);
    const tab = (shiftKey: boolean) => boite.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
    tab(true);
    expect(document.activeElement).toBe(cibles.at(-1));
    tab(false);
    expect(document.activeElement).toBe(cibles[0]);
  });
});
