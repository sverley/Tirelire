// @vitest-environment jsdom
/** Harnais d'audit de #987 : l'accueil, sur l'application montée sans navigateur — ce qu'il montre, où il mène, et
 * que chaque valeur est celle de l'écran d'où il la reprend. La place et le doigt (points 9 et 10) : `navigateur/`. */
import { describe, expect, it, vi } from 'vitest';
import { ecrireLeProjet, JOUR_DE_L_EXEMPLE, type Ledger } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, ouvrirLaListeDesBilans, presser, rendu, rouvrirLApplication, t, tous } from './ecran';
import { bouton, presser as presserNomme, retenu } from './jeuxDEssai';
import { fichierInvente } from '../../../packages/core/test/accueil-987-donnees';

const AUTRE_JOUR = '2026-10-20';
const SIGNAL = 'Le navigateur peut effacer vos données';

const accueil = () => document.querySelector<HTMLElement>('main .accueil');
const entree = () => document.querySelector<HTMLButtonElement>('.topbar .accueil-entree');
const titres = () => tous('main .accueil h2').map((e) => t(e).split(' ·')[0]);
const ligneAFaire = (nom: string) => tous<HTMLButtonElement>('[data-accueil="a-faire"] button').find((b) => t(b).startsWith(nom));
const nombreAFaire = (nom: string) => Number(t(ligneAFaire(nom)?.querySelector('.num')) || 0);
const versAccueil = () => presser(entree()!);

async function ouvrirSur(ledger: Ledger) {
  await ouvrirLApplication();
  ecrireLeProjet(app.store, ledger);
  await app.ecrireMaintenant();
  await rouvrirLApplication();
  await attendre(() => !!accueil(), 'l’accueil');
  app.asOf = JOUR_DE_L_EXEMPLE;
  await rendu();
}

async function ouvrirSurLExemple() {
  await ouvrirLApplication();
  await cliquer('Charger l\'exemple');
  await attendre(() => !!entree(), 'l’entrée Accueil');
  await versAccueil();
}

/** Ce que l'accueil dit : ses lignes de tirelires et de comptes, par leur nom. */
const ditLAccueil = (selecteur: string) =>
  tous(`main .accueil ${selecteur}`).map((l) => ({
    nom: t(l.querySelector('.nom')),
    solde: t(l.querySelector('.nom + span')),
    manque: [...l.querySelectorAll('.sub')].map((s) => t(s)).find((s) => s.startsWith('Manque')),
    releve: [...l.querySelectorAll('.sub')].map((s) => t(s)).find((s) => s.includes('relevé')),
  }));

/** Ce que « Où j'en suis » dit, sous le titre « Comptes » ou « Tirelires » : ses lignes au solde connu. */
function ditOuJEnSuis(titre: 'Comptes' | 'Tirelires') {
  // Une liste longue se replie sous son chiffre (#1030) : ses lignes sont alors sous le repli.
  const suite = tous('main h3').find((h) => t(h) === titre)?.nextElementSibling;
  const carte = suite?.querySelector(':scope > details[data-repli]') ?? suite;
  return tous(':scope > .row', carte ?? document.createElement('div')).flatMap((r) => {
    const label = r.querySelector('.label')!;
    const subs = tous(':scope > .sub', label).map((s) => t(s));
    const au = subs.find((s) => s.startsWith('au '));
    if (!au) return [];
    return [{
      nom: t({ textContent: label.childNodes[0]!.textContent } as Element),
      solde: au.replace(/^au [^:]+: /, '').split(' · ')[0]!,
      manque: subs.find((s) => s.startsWith('Manque')),
      releve: subs.find((s) => s.startsWith('relevé importé')),
    }];
  });
}

const centimes = (s: string) => Math.round(Number(s.replace('−', '-').replace(/[^\d,-]/g, '').replace(',', '.')) * 100);

describe('[niveau 1] #987 · 7 — rien ne se calcule une seconde fois (principe 13, D101, D89)', () => {
  for (const [nom, ouvrir] of [['l’exemple', ouvrirSurLExemple], ['le fichier inventé', () => ouvrirSur(fichierInvente())]] as const) {
    for (const jour of [JOUR_DE_L_EXEMPLE, AUTRE_JOUR]) {
      it(`${nom} au ${jour} : chaque solde, manque, date et nombre est celui de l’écran d’où il vient`, async () => {
        await ouvrir();
        app.asOf = jour;
        await rendu();
        const tirelires = ditLAccueil('[data-tirelire]');
        const comptes = ditLAccueil('[data-compte]');
        const total = t(document.querySelector('[data-accueil="tirelires"] h2 .num'));
        const operations = nombreAFaire('Opérations non traitées');
        const virements = nombreAFaire('Virements à confirmer');
        const points = nombreAFaire('Points à ajuster');
        const inconnus = t(tous('[data-accueil="comptes"] button')[0]);

        app.switchTab('review', { lecture: 'situation' });
        await rendu();
        const ouTirelires = ditOuJEnSuis('Tirelires');
        const ouComptes = ditOuJEnSuis('Comptes');
        expect(tirelires.length).toBe(ouTirelires.length);
        for (const l of tirelires) {
          const s = ouTirelires.find((x) => x.nom === l.nom)!;
          expect([l.nom, l.solde, l.manque]).toEqual([s.nom, s.solde, s.manque]);
        }
        expect(centimes(total)).toBe(ouTirelires.reduce((s, x) => s + centimes(x.solde), 0));
        expect(comptes.length).toBe(ouComptes.length);
        for (const l of comptes) {
          const s = ouComptes.find((x) => x.nom === l.nom)!;
          expect([l.nom, l.solde, l.manque, l.releve]).toEqual([s.nom, s.solde, s.manque, s.releve ?? 'aucun relevé importé']);
        }
        const nInconnus = tous('main .label .sub').filter((s) => t(s).startsWith('Solde inconnu')).length;
        expect(inconnus.startsWith(nInconnus === 0 ? '' : nInconnus === 1 ? 'Un compte au solde inconnu' : `${nInconnus} comptes au solde inconnu`)).toBe(true);
        expect(inconnus === '').toBe(nInconnus === 0);

        app.switchTab('operations');
        await rendu();
        // Les semblables y sont réunies (#990) : une ligne de groupe compte pour ses opérations.
        const groupees = tous('main .ligne-groupe .sub').reduce((s, x) => s + Number(/(\d+) opérations semblables/.exec(t(x))![1]), 0);
        expect(tous('main [data-operation]').length + groupees).toBe(operations);

        app.switchTab('review', { patron: 'general' });
        await attendre(() => !!document.querySelector('main [data-bloc]'), 'le Rapport général');
        const bouton = tous('main .points button').find((b) => t(b).startsWith('Virements entre comptes à confirmer'));
        expect(Number(t(bouton?.querySelector('.num')) || 0)).toBe(virements);

        await ouvrirLaListeDesBilans();
        const aAjuster = tous('button').map((b) => t(b)).find((s) => s.startsWith('À ajuster'))!;
        expect(Number(aAjuster.match(/\d+/)?.[0] ?? 0)).toBe(points);

        if (nom === 'le fichier inventé') {
          // Le fichier porte tout ce que le point 7 nomme : la comparaison ne porte pas sur du vide.
          expect(tirelires.some((l) => l.manque)).toBe(true);
          expect(comptes.some((l) => l.manque)).toBe(true);
          expect(nInconnus).toBe(2);
          for (const n of [operations, virements, points]) expect(n).toBeGreaterThan(0);
        }
      });
    }
  }
});

describe('[niveau 1] #987 · 3 — l’accueil n’écrit rien (I10)', () => {
  it('l’ouvrir et faire chacun de ses gestes ne change rien au fichier', async () => {
    await ouvrirSur(fichierInvente());
    const avant = JSON.stringify(app.store.load());
    const gestes = tous('main .accueil button').length;
    expect(gestes).toBeGreaterThanOrEqual(5);
    for (let i = 0; i < gestes; i++) {
      await presser(tous<HTMLButtonElement>('main .accueil button')[i]!);
      await versAccueil();
    }
    await app.ecrireMaintenant();
    expect(JSON.stringify(app.store.load())).toBe(avant);
  });
});

describe('[niveau 2] #987 · 1 — l’ouverture', () => {
  it('sans donnée, le Plan et sa bienvenue ; l’accueil n’est ni affiché ni proposé', async () => {
    await ouvrirLApplication();
    expect(app.view).toBe('plan');
    expect(t(document.querySelector('main'))).toContain('Bienvenue dans Tirelire');
    expect(entree()).toBeNull();
  });

  it('« Charger l’exemple » et l’onglet Plan restent sur le Plan ; au lancement suivant, l’accueil', async () => {
    await ouvrirLApplication();
    await cliquer('Charger l\'exemple');
    await attendre(() => !!entree(), 'l’entrée Accueil');
    expect(app.view).toBe('plan');
    await versAccueil();
    await allerA('Plan');
    expect(accueil()).toBeNull();
    await rouvrirLApplication();
    await attendre(() => !!accueil(), 'l’accueil');
  });

  it('un jeu de données qui s’ouvre : l’accueil s’il porte des données, le Plan sinon', async () => {
    await ouvrirSur(fichierInvente());
    await retenu();
    app.switchTab('more');
    app.go('jeux');
    await rendu();
    await presserNomme('Créer un jeu de données');
    await presserNomme('Créer un jeu vide');
    await attendre(() => app.jeu !== 'premier', 'le second jeu');
    await retenu();
    expect(app.view).toBe('plan');
    app.switchTab('more');
    app.go('jeux');
    await rendu();
    const ouvrir = () => tous<HTMLButtonElement>('button').find((b) => (b.getAttribute('aria-label') ?? '').startsWith('Ouvrir « '));
    await attendre(() => !!ouvrir() && !ouvrir()!.disabled, '« Ouvrir »');
    expect(bouton(ouvrir()!.getAttribute('aria-label')!)).toBeTruthy();
    await presser(ouvrir()!);
    await attendre(() => app.jeu === 'premier' && app.ready, 'le premier jeu');
    await attendre(() => !!accueil(), 'l’accueil');
  });
});

describe('[niveau 2] #987 · 2 — y revenir', () => {
  const ONGLETS = ['Plan', 'Opérations', 'Import', 'Bilan', 'Plus'];

  it('« Accueil » est sur tous les écrans et y mène en un geste ; la barre d’onglets ne change pas', async () => {
    await ouvrirSur(fichierInvente());
    expect(tous('.tabbar button').map((b) => t(b).replace(/^[^\p{L}]+/u, ''))).toEqual(ONGLETS);
    const vues = ['plan', 'operations', 'import', 'review', 'report', 'more', 'accounts', 'tirelires', 'categories', 'flows', 'entries', 'automations', 'settings', 'sync', 'jeux', 'wizard', 'importBudget', 'copilot', 'conversation'] as const;
    for (const v of vues) {
      app.switchTab(v);
      await rendu();
      expect(t(entree()), v).toBe('Accueil');
      await versAccueil();
      expect(app.view, v).toBe('accueil');
      expect(accueil(), v).not.toBeNull();
    }
  });

  it('à la racine d’un onglet, le retour mène à l’accueil, puis quitte', async () => {
    await ouvrirSur(fichierInvente());
    expect(app.profondeur).toBe(0);
    for (const onglet of ONGLETS) {
      await allerA(onglet);
      expect(app.profondeur, onglet).toBe(1);
      expect(app.retourner(), onglet).toBe(true);
      await rendu();
      expect(app.view, onglet).toBe('accueil');
      expect(app.retourner(), onglet).toBe(false);
    }
  });

  it('les données retirées, le retour ne ramène pas à un accueil vide que rien ne propose', async () => {
    const l = fichierInvente();
    await ouvrirSur({ ...l, accounts: l.accounts.filter((a) => a.id === 'acc-principal' || a.id === 'c4'), tirelires: [], operations: [], subOperations: [] });
    await presser(tous<HTMLButtonElement>('[data-accueil="comptes"] button')[0]!);
    app.remove('accounts', 'c4');
    await rendu();
    expect(entree()).toBeNull();
    app.back();
    await rendu();
    expect(app.view).toBe('plan');
  });
});

describe('[niveau 2] #987 · 3 à 6 — ce que l’accueil montre et où il mène', () => {
  it('trois blocs dans l’ordre ; les manques en tête, la date la plus proche d’abord ; les soldes inconnus en une ligne', async () => {
    await ouvrirSur(fichierInvente());
    expect(titres()).toEqual(['À faire', 'Tirelires', 'Comptes']);
    // La voiture est déjà sous zéro, les impôts le seront le 20 septembre ; les vacances n'ont pas de manque.
    expect(tous('[data-tirelire]').map((e) => e.dataset.tirelire)).toEqual(['t3', 't2', 't1']);
    expect(t(document.querySelector('[data-tirelire="t3"]'))).toContain('Manque : −123,45 €');
    expect(t(document.querySelector('[data-tirelire="t1"]'))).toBe('Vacances1 200,00 €');
    expect(tous('[data-compte]').map((e) => e.dataset.compte)).toEqual(['c3', 'acc-principal', 'c2']);
    expect(t(document.querySelector('[data-compte="c3"]'))).toContain('Manque : ');
    expect(t(document.querySelector('[data-compte="c3"]'))).toContain('aucun relevé importé');
    expect(t(document.querySelector('[data-compte="acc-principal"]'))).toContain('relevé importé jusqu\'au');
    expect(t(accueil())).toContain('2 comptes au solde inconnu');
    expect(t(accueil())).not.toContain('Compte sans solde');
    await presser(tous<HTMLButtonElement>('[data-accueil="comptes"] button')[0]!);
    expect(app.view).toBe('accounts');
  });

  it('un bloc qui n’a rien à dire ne paraît pas, ni une ligne à zéro ; un seul compte inconnu se dit au singulier', async () => {
    const l = fichierInvente();
    await ouvrirSur({ ...l, accounts: l.accounts.filter((a) => a.id !== 'c5' && a.id !== 'c3'), tirelires: [], operations: [], subOperations: [] });
    expect(titres()).toEqual(['Comptes']);
    expect(t(accueil())).toContain('Un compte au solde inconnu');
    expect(t(accueil())).not.toContain('Opérations non traitées');
  });

  it('« Opérations non traitées » mène à la liste « Non traitées »', async () => {
    await ouvrirSur(fichierInvente());
    const n = nombreAFaire('Opérations non traitées');
    expect(n).toBeGreaterThan(0);
    await presser(ligneAFaire('Opérations non traitées')!);
    expect(app.view).toBe('operations');
    expect(tous('main [data-operation]')).toHaveLength(n);
  });

  it('« Virements à confirmer » mène au Rapport général, au bloc, et vaut son choix sur l’appareil', async () => {
    await ouvrirSur(fichierInvente());
    await allerA('Bilan');
    app.lecture = 'depense';
    app.view = 'review';
    await versAccueil();
    await presser(ligneAFaire('Virements à confirmer')!);
    expect(app.view).toBe('report');
    expect(app.rapport.patron).toBe('general');
    await attendre(() => document.activeElement?.getAttribute('data-bloc') === 'transfersToConfirm', 'le bloc à l’écran');
    await allerA('Plan');
    await allerA('Bilan');
    expect([app.view, app.rapport.patron]).toEqual(['report', 'general']);
  });

  it('« Points à ajuster » mène à « À ajuster » et vaut son choix ; le geste des tirelires mène à « Où j’en suis »', async () => {
    await ouvrirSur(fichierInvente());
    await presser(ligneAFaire('Points à ajuster')!);
    expect([app.view, app.lecture]).toEqual(['review', 'ajuster']);
    await allerA('Plan');
    await allerA('Bilan');
    expect([app.view, app.lecture]).toEqual(['review', 'ajuster']);
    await versAccueil();
    await presser(tous<HTMLButtonElement>('[data-accueil="tirelires"] button')[0]!);
    expect([app.view, app.lecture]).toEqual(['review', 'situation']);
  });
});

describe('[niveau 3] #987 · 8 — le réel d’abord', () => {
  it('à l’ouverture, des titres, des lignes et leurs gestes : aucun paragraphe, rien de déplié', async () => {
    await ouvrirSur(fichierInvente());
    expect(tous('.accueil p, .accueil details[open], .accueil [aria-expanded="true"]')).toHaveLength(0);
  });
});

describe('[niveau 1] #987 · 11 — la sûreté des données et l’installation suivent l’écran d’ouverture (C4, C5)', () => {
  it('avec des données : à l’accueil, et plus sur le Plan', async () => {
    await ouvrirSur(fichierInvente());
    app.persistance = 'refusee';
    const { installation } = await import('../src/lib/installation.svelte');
    installation.possible = true;
    await rendu();
    expect(t(document.querySelector('main'))).toContain(SIGNAL);
    expect(t(document.querySelector('main'))).toContain('Installer Tirelire sur cet appareil');
    await allerA('Plan');
    expect(t(document.querySelector('main'))).not.toContain(SIGNAL);
    expect(t(document.querySelector('main'))).not.toContain('Installer Tirelire sur cet appareil');
  });

  it('sans donnée : sur le Plan, comme avant', async () => {
    await ouvrirLApplication();
    app.persistance = 'refusee';
    const { installation } = await import('../src/lib/installation.svelte');
    installation.possible = true;
    await rendu();
    expect(app.view).toBe('plan');
    expect(t(document.querySelector('main'))).toContain(SIGNAL);
    expect(t(document.querySelector('main'))).toContain('Installer Tirelire sur cet appareil');
  });
});

// En dernier : l'application se monte ici comme dans le paquet Android, où le retour est un évènement de Capacitor.
describe('[niveau 2] #987 · 2 — le retour d’Android', () => {
  it('avec des données, à la racine d’un onglet : l’accueil, puis quitter ; sans donnée : quitter, comme avant', async () => {
    let retour: (() => void) | undefined;
    const quitter = vi.fn();
    vi.doMock('@capacitor/core', async (vrai) => {
      const m = await vrai<typeof import('@capacitor/core')>();
      return { ...m, Capacitor: { ...m.Capacitor, isNativePlatform: () => true, getPlatform: () => 'android' } };
    });
    vi.doMock('@capacitor/app', () => ({ App: { addListener: async (nom: string, f: () => void) => { if (nom === 'backButton') retour = f; return { remove() {} }; }, exitApp: quitter, minimizeApp: vi.fn() } }));
    try {
      await ouvrirLApplication();
      await attendre(() => !!retour, 'l’écoute du retour');
      await allerA('Plus');
      retour!();
      await rendu();
      expect(quitter, 'sans donnée, le retour quitte depuis la racine d’un onglet').toHaveBeenCalledTimes(1);

      quitter.mockClear();
      ecrireLeProjet(app.store, fichierInvente());
      await app.ecrireMaintenant();
      retour = undefined;
      await rouvrirLApplication();
      await attendre(() => !!retour && !!accueil(), 'l’accueil');
      await allerA('Plus');
      retour!();
      await rendu();
      expect([app.view, quitter.mock.calls.length]).toEqual(['accueil', 0]);
      retour!();
      expect(quitter).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock('@capacitor/core');
      vi.doUnmock('@capacitor/app');
    }
  });
});
