// @vitest-environment jsdom
/**
 * Harnais d'audit de #299, premier fichier : I8 et C4, niveau 0, au registre — composé des tests du codeur, complétés.
 * Sans navigateur : rien d'un jeu de données ne passe dans un autre, par aucun geste, et ce que le navigateur tenait
 * avant s'ouvre toujours. Chaque suite dit les points du « Fait quand » qu'elle tranche ; ce que l'écran montre et
 * refuse est dans `plusieurs-jeux-299-ecran-harnais.test.ts`, hors registre. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { approveEntry, changeDatasetKey, currentInvitation, entryReplyText, readEntryRequest, relayRoom, setRelayAddress } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication, saisir } from './ecran';
import { contenu } from './baseEnMemoire';
import { abrisGardes, lieuGarde, poserLeJeu, poserLeJeuDeLaPage, remettreUnAbri } from './garde';
import { vienne } from './groupeDEssai';
import { aLaCategorie, bouton, categorie, champ, cleDe, deuxJeux, duPremier, garde, invite, ouvrir, page, presser, retenu } from './jeuxDEssai';
import { approuverQuandIlVient, commencer, ecrire, neuf, relais, RELAIS, sync } from './salonDEssai';
import { deposerDAvant, donnerLaCle } from './jeuDAvant';

const jour = () => projet().settings.periodStartDay;
/** « N'a pas changé » (l'issue) : le même fichier, octet pour octet, et le même état gardé à côté. Partagée avec le témoin rouge. */
async function verifierIntact(avant: Record<string, unknown>): Promise<void> {
  expect(await garde(), 'le jeu que l’on n’a pas touché a changé').toMatchObject(avant);
}
/** Ce que le navigateur garde de ce jeu, trois entrées. */
async function dUnJeu(id: string): Promise<Record<string, unknown>> {
  const { lieuDans } = await import('../src/lib/jeux');
  const { fichier, instance, marque } = lieuDans(undefined, id); // les noms de `garde`
  const tout = await garde();
  expect([tout[fichier], tout[instance], tout[marque]]).not.toContain(undefined);
  return { [fichier]: tout[fichier], [instance]: tout[instance], [marque]: tout[marque] };
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  URL.createObjectURL = () => 'blob:essai';
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = () => undefined;
  await ouvrirLApplication();
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
});

describe('[niveau 0] I8 · #299 · 7, 12, 16, 18 · deux jeux tenus par le même navigateur ne se mélangent pas', () => {
  it.fails('témoin rouge · un autre jeu qui prend la place du premier', async () => {
    // Ce que faisait l'application avant #299 : elle n'en tenait qu'un, et en ouvrir un autre l'effaçait.
    const autre = await neuf('autre');
    ecrire(autre, 'ailleurs');
    categorie('foyer');
    await app.ecrireMaintenant();
    const avant = await duPremier();
    await app.importFile(autre.export());
    await verifierIntact(avant);
  });

  it('7, 12 · modifier, relier, synchroniser, changer la clé, sauvegarder, restaurer, exemple, effacer, retirer : l’autre jeu n’a pas changé', async () => {
    /** Tous les gestes, dans le jeu ouvert. */
    const gestes = async () => {
      categorie('vacances');
      commencer(app.store);
      setRelayAddress(app.store, RELAIS.url);
      await sync(app.store);
      changeDatasetKey(app.store);
      await sync(app.store);
      app.noteSynchronisation('relais');
      await app.saveBackup();
      expect(await app.importFile(app.store.export())).toBe(true);
      expect(aLaCategorie('vacances')).toBe(true);
      await app.loadExample();
      await app.eraseAll();
      await app.ecrireMaintenant();
    };
    commencer(app.store); // le premier a sa clé
    const second = await deuxJeux();
    const premier = await dUnJeu('premier');
    const identites = [JSON.parse(premier['instance.json'] as string).siteId, app.store.siteId];
    expect(new Set(identites).size).toBe(2);
    await gestes();
    await verifierIntact(premier);
    // Et dans l'autre sens.
    const avant = await dUnJeu(second);
    await ouvrir('premier');
    await gestes();
    await verifierIntact(avant);
    await ouvrir(second);
    const reste = await dUnJeu(second);
    await app.retirerJeu('premier');
    await verifierIntact(reste);
  });

  it('16, 18 · une invitation pour un jeu que l’on n’a pas : il s’ouvre à côté et reçoit ses données ; le premier est intact, et rien n’en est parti', async () => {
    categorie('foyer');
    commencer(app.store);
    await app.ecrireMaintenant();
    const avant = await duPremier();
    const [salon, site] = [relayRoom(app.store), app.store.siteId];
    const { a, texte } = await invite('a');
    await ecran('Synchronisation');
    await saisir(champ('Invitation reçue')!, texte);
    expect(page()).toMatch(/« Ordinateur » invite cet appareil.*il s’ouvrira à côté de celui-ci, qui ne change pas/);
    expect([champ('Nom du jeu ouvert')!.value, champ('Nom du nouveau jeu')!.value]).toEqual(['Jeu 1', 'Jeu 2']);
    expect(await duPremier()).toEqual(avant);
    await saisir(champ('Nom du nouveau jeu')!, 'Vacances');
    relais.requetes.length = 0;
    await presser('Rejoindre');
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    expect([app.nomDuJeu, app.view, app.history, app.relais, aLaCategorie('chez-a'), aLaCategorie('foyer')]).toEqual(['Vacances', 'sync', ['more'], RELAIS.url, true, false]);
    expect([app.store.datasetId, cleDe(app.store), app.store.siteId === site]).toEqual([a.datasetId, cleDe(a), false]);
    expect(relais.requetes.length).toBeGreaterThan(0);
    expect(relais.requetes.some((r) => r.url.href.includes(salon))).toBe(false);
    await verifierIntact(avant);
    // Rouvrir le premier ne fait rien partir, et il n'a pas pris le relais de l'autre.
    relais.requetes.length = 0;
    await ouvrir('premier');
    await pause(100);
    expect([relais.requetes, app.relais, aLaCategorie('foyer'), aLaCategorie('chez-a')]).toEqual([[], undefined, true, false]);
  });

  it('16 · une invitation pour un autre jeu déjà tenu : il s’ouvre et, approuvé, prend la clé, sans qu’une donnée change ; le jeu quitté, vierge, reste ce qu’il est', async () => {
    const { a, texte } = await invite('b');
    categorie('foyer');
    await app.creerJeu({ nom: 'Vacances', nomDuSeul: 'Foyer' }, a.export());
    const vacances = app.jeu;
    await app.creerJeu({ nom: 'Vierge' });
    const quitte = await dUnJeu(app.jeu);
    const lignes = a.rowsNewerThan({});
    app.invitationRecue = texte;
    app.go('sync');
    await rendu();
    expect(page()).toContain('cet appareil le tient déjà : « Vacances »');
    await presser('Rejoindre sans relais');
    await attendre(() => app.jeu === vacances, 'le jeu tenu');
    // La demande et la réponse, par des textes.
    await presser('Copier ma demande');
    await attendre(() => !!champ('Votre demande (texte)')?.value, 'la demande');
    await readEntryRequest(a, champ('Votre demande (texte)')!.value);
    approveEntry(a, currentInvitation(a)!.asking!);
    await saisir(champ('Réponse de l’appareil qui invite')!, (await entryReplyText(a))!.text);
    await presser('Lire la réponse');
    await attendre(() => app.aLaCle, 'l’accord');
    await rendu();
    expect([cleDe(app.store), app.relais, app.jeux.length]).toEqual([cleDe(a), undefined, 3]);
    expect(app.store.rowsNewerThan({})).toEqual(lignes);
    await verifierIntact(quitte);
  });
});

/** La saisie mise à l'abri dans un jeu est là quand on le rouvre. Partagée avec le témoin rouge. */
async function unAutreJeuPuisLePremier(entreTemps: () => void = () => undefined): Promise<void> {
  const second = await deuxJeux();
  await ouvrir('premier');
  await retenu();
  const avant = await duPremier();
  app.setSetting('periodStartDay', 17);
  window.dispatchEvent(new Event('pagehide'));
  const [abri] = abrisGardes();
  await pause(100);
  // Le navigateur a interrompu l'enregistrement : il ne reste que l'abri, sur l'état d'avant.
  poserLeJeu({ fichier: new Uint8Array(Buffer.from(avant['ledger.sqlite'] as string, 'base64')), instance: avant['instance.json'] as string, marque: avant['marque'] as string });
  remettreUnAbri(abri!);
  poserLeJeuDeLaPage(second);
  await rouvrirLApplication();
  expect(app.jeu).toBe(second);
  await retenu();
  // L'autre jeu, modifié, fermé aussitôt lui aussi, puis rouvert : ses abris vont et viennent.
  app.setSetting('periodStartDay', 3);
  window.dispatchEvent(new Event('pagehide'));
  await app.ecrireMaintenant();
  entreTemps();
  poserLeJeuDeLaPage('premier');
  await rouvrirLApplication();
  expect(jour(), 'la saisie mise à l’abri dans le premier jeu manque').toBe(17);
  await ouvrir(second);
  expect(jour()).toBe(3);
}

describe('[niveau 0] C4 · #299 · 2, 6, 8 · ce que le navigateur tenait s’ouvre toujours, et rien de saisi ne se perd d’un jeu à l’autre', () => {
  it.fails('témoin rouge · un jeu dont l’usage efface ce qu’un autre avait mis à l’abri', async () => {
    await unAutreJeuPuisLePremier(() => localStorage.clear());
  });

  it('2 · les données d’une version d’avant : au premier lancement, tout est là, sous le verrou d’avant ; un second jeu ne les déplace pas', async () => {
    // Avant toute protection : la version précédente n'en avait pas (D107).
    await ouvrirLApplication('/', 'auVerrou');
    // Écrites comme elles l'étaient, aux noms qu'une version précédente connaît : ils sont donc en toutes lettres.
    const s = await neuf('site-d-avant');
    ecrire(s, 'foyer');
    donnerLaCle(s, s.datasetId);
    setRelayAddress(s, RELAIS.url);
    await deposerDAvant(s);
    s.setLocal('derniere_sauvegarde', JSON.stringify({ date: '2026-01-02', marque: 'x' }));
    s.setLocal('derniere_synchronisation', JSON.stringify({ date: '2026-01-03', moyen: 'relais' }));
    const instance = s.instanceState();
    const m = contenu();
    m.set('ledger.sqlite', s.export());
    m.set('instance.json', JSON.stringify(instance));
    m.delete('marque');
    const verrous: string[] = [];
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (nom: string, _o: unknown, tenir: (v: unknown) => unknown) => (verrous.push(nom), tenir({})) } });
    sessionStorage.clear();
    await rouvrirLApplication();
    expect([app.page, app.ready, app.jeux.length, aLaCategorie('foyer')]).toEqual(['active', true, 1, true]);
    expect(app.store.instanceState()).toEqual(instance);
    expect([cleDe(app.store), app.relais, app.sauvegarde?.date, app.synchronisation?.date]).toEqual([cleDe(s), RELAIS.url, '2026-01-02', '2026-01-03']);
    expect(verrous).toEqual(['tirelire/ledger.sqlite', lieuGarde().verrou]);
    await deuxJeux();
    const { 'ledger.sqlite': fichier, 'instance.json': etat } = await garde();
    expect([Buffer.from(fichier as string, 'base64').includes('Catégorie foyer'), JSON.parse(etat as string).siteId]).toEqual([true, 'site-d-avant']);
  });

  it('8 · une saisie, la page fermée aussitôt, puis l’autre jeu modifié et fermé : la première est là', () => unAutreJeuPuisLePremier());

  it('6 · ce qui est saisi s’enregistre avant de quitter le jeu ; le navigateur le refuse : l’application le dit, et reste', async () => {
    const second = await deuxJeux();
    categorie('vacances');
    const vrai = JSON.stringify;
    const refus = vi.spyOn(JSON, 'stringify').mockImplementation((...a) => {
      if ((a[0] as { siteId?: string })?.siteId) throw new Error('plus de place');
      return vrai(...(a as Parameters<typeof vrai>));
    });
    await expect(app.ouvrirJeu('premier')).rejects.toThrow(/refuse d’enregistrer.*reste ouvert/);
    refus.mockRestore();
    expect([app.jeu, app.page, aLaCategorie('vacances')]).toEqual([second, 'active', true]);
    await ouvrir('premier');
    await ouvrir(second);
    expect(aLaCategorie('vacances')).toBe(true);
  });

  it('6, 10 · « déjà ouvert ailleurs » : un autre jeu s’ouvre pendant que « Utiliser Tirelire ici » se presse aussi ; ce qui se saisit ensuite reste', async () => {
    const second = await deuxJeux();
    // Le premier est tenu par une page figée, qui ne rend rien ; le second, par une page qui met un moment à se fermer.
    const { PATIENCE } = await import('../src/lib/uneSeulePage');
    PATIENCE.cession = 900;
    const request = (nom: string, o: { ifAvailable?: boolean; steal?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) => {
      if (o.steal) return Promise.resolve(tenir({}));
      if (o.ifAvailable) return tenir(null), new Promise(() => undefined);
      if (nom !== lieuGarde().verrou) return new Promise((r) => setTimeout(() => r(tenir({})), 300));
      return new Promise((_r, non) => o.signal?.addEventListener('abort', () => non(new DOMException('délai', 'AbortError'))));
    };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    PATIENCE.ouverture = 500;
    await ouvrir('premier');
    expect(app.page).toBe('attente');
    bouton('Ouvrir « Jeu 2 »')!.click();
    await pause();
    await rendu();
    bouton('Utiliser Tirelire ici')?.click();
    await attendre(() => app.ready, 'un jeu');
    const { jeu } = app;
    const saisies = Array.from({ length: 24 }, (_, i) => `s${i}`);
    for (const id of saisies) {
      categorie(id);
      await pause(50);
    }
    await app.ecrireMaintenant();
    expect(jeu).toBe(second);
    expect(saisies.filter((id) => !aLaCategorie(id)), 'ces saisies ont disparu, sans que rien le dise').toEqual([]);
  });
});
