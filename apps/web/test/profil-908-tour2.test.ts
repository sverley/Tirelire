// @vitest-environment jsdom
/**
 * #908, second tour : ce qui suit un refus de protéger, et ce que l'application dit. Sans navigateur, sur le stockage de
 * `baseEnMemoire.ts` ; chaque titre dit le point du « Fait quand » qu'il vérifie. Ce qui garde une saisie ou une liste
 * abîmée est dans le harnais, `profil-908-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication } from './ecran';
import { contenu, fermerLesConnexions, pannes } from './baseEnMemoire';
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

beforeEach(async () => {
  pannes.ecriture = undefined;
  localStorage.clear();
  sessionStorage.clear();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await suivreLeProfil();
  await ouvrirLApplication('/', 'sansEcrans');
});

describe('[niveau 4] #908 · après un refus', () => {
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

describe('[niveau 4] #908 · une autre page a protégé, ou effacé', () => {
  it('8, 20 · renommer et retirer disent ce qui s’est passé, et la page s’arrête', async () => {
    for (const geste of ['renommerJeu', 'retirerJeu'] as const) {
      await suivreLeProfil();
      sessionStorage.clear();
      await ouvrirLApplication('/', 'sansEcrans');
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

      await rouvrirLApplication('/', 'sansEcrans');
      await deverrouiller();
      const { profile } = (await p.lireLesProfils())[0]!;
      await p.effacerLeProfil(profile);
      await expect(agir()).rejects.toThrow(/ont été effacées de cet appareil depuis une autre page/);
      await attendre(() => app.page === 'attente', 'l’arrêt');
    }
  });
});

describe('[niveau 4] #908 · la page garde son jeu', () => {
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
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect(app.jeu).toBe('premier');
  });
});
