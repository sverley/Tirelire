// @vitest-environment jsdom
/**
 * #908, second tour : ce qui suit un refus de protéger, et ce que l'application dit. Sans navigateur, sur le stockage de
 * `baseEnMemoire.ts` ; chaque titre dit le point du « Fait quand » qu'il vérifie. La demande abandonnée d'un vrai navigateur
 * est dans `navigateur/profil-908-tour2.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication } from './ecran';
import { contenu, fermerLesConnexions, pannes, versionDe } from './baseEnMemoire';
import { abrisGardes, jeuDeLaPage, listeGardee, suivreLeProfil } from './garde';
import { deuxJeux, ouvrir, page, retenu } from './jeuxDEssai';

const secret = { code: newRescueCode() };
const AUTRES = /Fermez ses autres pages.*rien n’a été effacé/;
const jour = () => projet().settings.periodStartDay;

/** Une autre page du même navigateur : sa mémoire est à elle, le stockage est commun. */
async function autrePage() {
  vi.resetModules();
  return { ...(await import('../src/lib/jeux')), ...(await import('../src/lib/profil')), ...(await import('../src/lib/protection')) };
}
/** Une page qui tient la base et ne la ferme pas. */
const tenirLaBase = () =>
  new Promise<IDBDatabase>((fin) => {
    const r = indexedDB.open('tirelire');
    r.onsuccess = () => fin(r.result);
  });
async function deverrouiller(): Promise<void> {
  await app.ouvrirProfil(secret);
  await suivreLeProfil(secret);
  await rendu();
}
/** Fait échouer l'abri écrit dans `localStorage`, faute de place. */
const sansPlaceLocale = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((cle: string) => {
    if (cle.includes('abri/')) throw new DOMException('plein', 'QuotaExceededError');
  });
/** Joue `geste` pendant la protection, une fois que la page ne s'enregistre plus. */
function pendantLaProtection(geste: () => void): void {
  const open = indexedDB.open;
  indexedDB.open = ((nom: string, version?: number) => {
    if (version === 2) {
      indexedDB.open = open;
      geste();
    }
    return open.call(indexedDB, nom, version);
  }) as typeof open;
}

beforeEach(async () => {
  pannes.ecriture = undefined;
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await suivreLeProfil();
  await ouvrirLApplication();
});

describe('[niveau 4] #908 · après un refus', () => {
  it('12, 14 · une modification faite ensuite se dit et se met à l’abri ; chaque essai se refuse en dix secondes ; l’autre page fermée, tout s’enregistre et rien n’est protégé', async () => {
    await app.ecrireMaintenant();
    const figee = await tenirLaBase();
    const essayer = async () => {
      const debut = performance.now();
      await expect(app.proteger(secret)).rejects.toThrow(AUTRES);
      expect(performance.now() - debut).toBeLessThan(10_000);
      expect(app.ready).toBe(true);
    };
    await essayer();
    app.setSetting('periodStartDay', 17);
    await essayer(); // aussitôt : l'enregistrement n'a pas encore attendu
    await vi.waitFor(() => expect(app.enregistrementRefuse).toBe(true), { timeout: 8000 });
    await rendu();
    expect(page()).toContain('Vos dernières modifications ne sont pas enregistrées');
    expect(abrisGardes()).toHaveLength(1);
    await essayer(); // et une fois dit
    app.setSetting('periodStartDay', 18);
    figee.close();
    await attendre(() => !app.enregistrementRefuse, 'l’enregistrement');
    await app.ecrireMaintenant();
    await pause(100);
    expect(abrisGardes()).toEqual([]);
    expect(versionDe()).toBe(1);
    expect([...contenu().keys()].sort()).toEqual(['instance.json', 'ledger.sqlite', 'marque']);
    await rouvrirLApplication();
    expect(jour()).toBe(18);
    await app.proteger(secret);
    expect(jour()).toBe(18);
  }, 60_000);

  it('12 · la page tuée pendant que la base se fait attendre : la modification revient', async () => {
    await app.ecrireMaintenant();
    const figee = await tenirLaBase();
    await expect(app.proteger(secret)).rejects.toThrow(AUTRES);
    app.setSetting('periodStartDay', 17);
    await vi.waitFor(() => expect(app.enregistrementRefuse).toBe(true), { timeout: 8000 });
    const [abri] = abrisGardes();
    figee.close();
    app.setSetting('periodStartDay', 1); // ce que cette page ferait encore ne compte pas : l'abri seul est remis
    pannes.ecriture = () => true;
    const suite = rouvrirLApplication();
    await pause(35);
    pannes.ecriture = undefined;
    for (const c of Object.keys(localStorage)) if (c.startsWith('tirelire/abri/')) localStorage.removeItem(c);
    localStorage.setItem(abri!.cle, abri!.brut);
    await suite;
    expect(jour()).toBe(17);
  }, 30_000);

  it('12, 14 · créer, renommer, retirer, effacer : la base qui se fait attendre se dit, avec quoi faire', async () => {
    const second = await deuxJeux();
    await ouvrir('premier');
    await retenu();
    await app.ecrireMaintenant();
    const figee = await tenirLaBase();
    await expect(app.proteger(secret)).rejects.toThrow(AUTRES);
    await Promise.all([
      expect(app.renommerJeu(second, 'Autre')).rejects.toThrow(AUTRES),
      expect(app.retirerJeu(second)).rejects.toThrow(AUTRES),
      expect(app.creerJeu({ nom: 'Neuf' })).rejects.toThrow(AUTRES),
    ]);
    await expect(app.eraseAll()).rejects.toThrow(AUTRES);
    figee.close();
    await app.relireLesJeux();
    expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1', 'Jeu 2']);
  }, 60_000);
});

describe('[niveau 4] #908 · une liste abîmée', () => {
  it.each([true, false])('21 · le message du cœur, et aucun jeu à la place (le premier jeu est là : %s)', async (premierLa) => {
    await deuxJeux();
    if (!premierLa) await app.retirerJeu('premier');
    await app.ecrireMaintenant();
    await app.proteger(secret);
    const profil = (await suivreLeProfil(secret))!;
    await app.ecrireMaintenant();
    const liste = `profil/${profil.id}/jeux.json`;
    const abimee = (contenu().get(liste) as Uint8Array).slice();
    abimee[abimee.length - 1]! ^= 1;
    contenu().set(liste, abimee);
    const avant = new Map(contenu());
    // Dans la page restée ouverte, puis rouverte avec et sans le souvenir de son jeu.
    for (const oublier of [false, true]) {
      if (oublier) sessionStorage.clear();
      await rouvrirLApplication();
      await deverrouiller();
      expect(app.ready).toBe(false);
      expect(app.jeux).toEqual([]);
      expect(app.error).toBeTruthy();
      expect(page()).toContain(`Impossible d'ouvrir la base : ${app.error}`);
      expect(page()).not.toContain('Bienvenue');
      await expect((await import('../src/lib/jeux')).lireLesJeux()).rejects.toThrow(app.error);
      await expect(app.creerJeu({ nom: 'Neuf' })).rejects.toThrow(app.error);
    }
    await pause(600);
    expect(contenu()).toEqual(avant);
  });
});

describe('[niveau 4] #908 · une autre page a protégé, ou effacé', () => {
  it('8, 20 · renommer et retirer disent ce qui s’est passé, et la page s’arrête', async () => {
    for (const geste of ['renommerJeu', 'retirerJeu'] as const) {
      await suivreLeProfil();
      sessionStorage.clear();
      await ouvrirLApplication();
      const second = await deuxJeux();
      await ouvrir('premier');
      await retenu();
      await app.ecrireMaintenant();
      const agir = () => (geste === 'renommerJeu' ? app.renommerJeu(second, 'Autre') : app.retirerJeu(second));
      const p = await autrePage();
      fermerLesConnexions(); // rien ne prévient la page qu'on protège
      await p.proteger(secret);
      expect(app.page).toBe('active');
      await expect(agir()).rejects.toThrow(/Les données de cet appareil sont protégées/);
      await attendre(() => app.page === 'attente', 'l’arrêt');

      await rouvrirLApplication();
      await deverrouiller();
      const { profile } = (await p.lireLesProfils())[0]!;
      await p.effacerLeProfil(profile);
      await expect(agir()).rejects.toThrow(/ont été effacées de cet appareil depuis une autre page/);
      await attendre(() => app.page === 'attente', 'l’arrêt');
    }
  });
});

describe('[niveau 4] #908 · la page garde son jeu et ce qu’on y saisit', () => {
  it('2, 10 · un autre onglet a ouvert un autre jeu ensuite : protéger rouvre celui de la page, rechargée comprise ; le dernier ouvert ne change pas', async () => {
    const second = await deuxJeux();
    await ouvrir('premier');
    await retenu();
    const p = await autrePage();
    const session = { ...sessionStorage };
    await p.retenirLeJeu(second, await p.lireLesJeux());
    for (const [c, v] of Object.entries(session)) sessionStorage.setItem(c, v); // l'autre onglet a la sienne
    await app.proteger(secret);
    await suivreLeProfil(secret);
    await pause(50);
    expect(app.jeu).toBe('premier');
    expect(app.ready).toBe(true);
    expect(app.nomDuJeu).toBe('Jeu 1');
    expect(jeuDeLaPage()).toBe('premier');
    expect(JSON.parse(listeGardee()!).dernier).toBe(second);
    await rouvrirLApplication();
    await deverrouiller();
    expect(app.jeu).toBe('premier');
  });

  it('3, 10 · une saisie faite pendant la protection s’enregistre dans le profil, que l’abri tienne ou non', async () => {
    for (const plein of [false, true]) {
      await suivreLeProfil();
      sessionStorage.clear();
      await ouvrirLApplication();
      await app.ecrireMaintenant();
      const panne = plein ? sansPlaceLocale() : undefined;
      pendantLaProtection(() => app.setSetting('periodStartDay', 17));
      await app.proteger(secret);
      expect(jour()).toBe(17);
      expect(app.enregistrementRefuse).toBe(false);
      await app.ecrireMaintenant();
      panne?.mockRestore();
      await rouvrirLApplication();
      await deverrouiller();
      expect(jour()).toBe(17);
    }
  });

  it('3, 10 · ni l’abri ni la base ne la prennent : elle reste à l’écran, se dit, et se rattrape', async () => {
    await app.ecrireMaintenant();
    const panne = sansPlaceLocale();
    pendantLaProtection(() => app.setSetting('periodStartDay', 17));
    pannes.ecriture = (cle) => /^profil\/.*ledger/.test(cle) && versionDe() === 2 && ouverte;
    let ouverte = false;
    const entrer = (app as unknown as { entrer(r: unknown): Promise<void> }).entrer.bind(app);
    vi.spyOn(app as unknown as { entrer(r: unknown): Promise<void> }, 'entrer').mockImplementation((r) => ((ouverte = true), entrer(r)));
    await app.proteger(secret);
    expect(jour()).toBe(17);
    expect(app.enregistrementRefuse).toBe(true);
    pannes.ecriture = undefined;
    panne.mockRestore();
    expect(await app.ecrireMaintenant()).toBe(true);
    await rouvrirLApplication();
    await deverrouiller();
    expect(jour()).toBe(17);
  });

  it('3, 10 · le jeu ne se rouvre pas : la page le dit et propose une copie de ce qui y était saisi', async () => {
    await app.ecrireMaintenant();
    const panne = sansPlaceLocale();
    let saisi: Uint8Array | undefined;
    pendantLaProtection(() => {
      app.setSetting('periodStartDay', 17);
      saisi = app.store.export();
    });
    vi.spyOn(app as unknown as { ouvrirUnDepot(): Promise<never> }, 'ouvrirUnDepot').mockRejectedValue(new Error('illisible'));
    await app.proteger(secret);
    await rendu();
    panne.mockRestore();
    expect(app.page).toBe('attente');
    expect(app.copieGardee).toEqual(saisi);
    expect(page()).toContain('Enregistrer une copie');
  });
});
