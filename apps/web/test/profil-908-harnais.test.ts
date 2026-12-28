// @vitest-environment jsdom
/**
 * Harnais d'audit de #908, premier fichier : C4 et C8, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Garder chiffré, par profil, ce que le navigateur garde. Sans navigateur, sur le stockage de `baseEnMemoire.ts` ;
 * chaque titre dit le point du « Fait quand » qu'il tranche. Une « page » de plus est un autre exemplaire des modules : sa
 * mémoire est à elle, le stockage est commun. Ce qui demande de vraies pages est dans `navigateur/profil-908-harnais.test.ts`. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { closeProfileKey, inviteToGroup, newProfileKey, newRescueCode, openProfileKey, saveCopilot, type LedgerStore } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication } from './ecran';
import { contenu, fermerLesConnexions, pannes, toutOublier, versionDe } from './baseEnMemoire';
import { abrisGardes, jeuGarde, listeGardee, poserLaListe, poserLeJeu, poserUnAbri, poserUnRepere, repere, suivreLeProfil, toutGarde } from './garde';
import { aLaCategorie, categorie, deuxJeux, ouvrir, page, retenu } from './jeuxDEssai';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';

const CODE = newRescueCode();
const AUTRE = newRescueCode();
const secret = { code: CODE };

/** Une autre page du même navigateur. */
async function autrePage() {
  vi.resetModules();
  const modules = { ...(await import('../src/lib/db')), ...(await import('../src/lib/jeux')), ...(await import('../src/lib/profil')), ...(await import('../src/lib/protection')) };
  return modules;
}
/** Protège par l'application, puis lit sous ce profil. */
async function proteger(): Promise<void> {
  await app.proteger(secret);
  await suivreLeProfil(secret);
  await rendu();
}
const instantane = () => ({ base: new Map([...contenu()].map(([c, v]) => [c, v instanceof Uint8Array ? Buffer.from(v).toString('base64') : JSON.stringify(v)])), local: { ...localStorage } });
const duProfil = (id: string) => {
  const { base, local } = instantane();
  const de = (o: Array<[unknown, unknown]>) => Object.fromEntries(o.filter(([c]) => String(c).includes(`profil/${id}/`)));
  return { base: de([...base]), local: de(Object.entries(local)) };
};
/** « Tout comme avant » (point 12) : ni un octet, ni une entrée de plus ou de moins. Partagée avec le témoin rouge. */
function verifierQueRienNaChange(avant: ReturnType<typeof instantane>): void {
  expect(instantane(), 'ce qui était gardé a changé').toEqual(avant);
}
/** Le navigateur emporte la page sans qu'elle ait enregistré : ni sa minuterie ni ses connexions ne lui survivent. */
function emporterLaPage(): void {
  const page = app as unknown as { page: string; opened: { store: LedgerStore } | undefined };
  page.page = 'attente';
  page.opened?.store.close();
  page.opened = undefined;
  fermerLesConnexions();
  pannes.ecriture = undefined;
}
const jour = () => projet().settings.periodStartDay;
const fermer = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
/** Ferme la page alors que l'enregistrement en cours n'aboutit pas. */
async function mourirPuisRouvrir(): Promise<void> {
  pannes.ecriture = () => true;
  fermer();
  await pause(60);
  (app as unknown as { page: string }).page = 'attente';
  const suite = rouvrirLApplication('/', 'sansEcrans');
  await pause(35);
  pannes.ecriture = undefined;
  await suite;
}
async function deverrouiller(s = secret): Promise<void> {
  await app.ouvrirProfil(s);
  await rendu();
}

/** Fait échouer l'abri écrit dans `localStorage`, faute de place. */
const sansPlaceLocale = () =>
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((cle: string) => {
    if (cle.includes('abri/')) throw new DOMException('plein', 'QuotaExceededError');
  });
/** Joue `geste` quand la base s'ouvre sous ce numéro : la page qui protège, ou qui change de profil, ne s'enregistre déjà plus. */
function aLOuverture(numero: number | undefined, geste: () => void): void {
  const open = indexedDB.open;
  indexedDB.open = ((nom: string, version?: number) => {
    if (version === numero) {
      indexedDB.open = open;
      geste();
    }
    return open.call(indexedDB, nom, version);
  }) as typeof open;
}

/** Ce qui ne doit paraître sous aucune forme dans ce que le navigateur garde. */
function verifierRienEnClair(aiguilles: Array<string | Uint8Array>): void {
  const tas: Buffer[] = [];
  const verser = (v: unknown): void => {
    if (v instanceof Uint8Array) tas.push(Buffer.from(v));
    else if (Array.isArray(v)) v.forEach(verser);
    else tas.push(Buffer.from(typeof v === 'string' ? v : (JSON.stringify(v) ?? '')));
  };
  for (const [c, v] of contenu()) verser([c, v]);
  for (const s of [localStorage, sessionStorage]) verser(Object.entries({ ...s }));
  const tout = Buffer.concat(tas);
  for (const a of aiguilles) {
    const o = Buffer.from(a as string);
    // Le base 64 d'une suite prise au milieu d'une autre dépend de sa place : ses trois décalages se cherchent.
    const base64 = [0, 1, 2].flatMap((d) => {
      const s = Buffer.concat([Buffer.alloc(d), o]).toString('base64').slice(d ? 4 : 0, -4);
      return s.length >= 8 ? [s, s.replace(/\+/g, '-').replace(/\//g, '_')] : [];
    });
    for (const forme of [o, ...base64, o.toString('hex')]) expect(tout.includes(forme), `en clair : ${String(a).slice(0, 40)}`).toBe(false);
  }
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

describe('[niveau 1] C8 · #908 · sans profil', () => {
  it('1 · la base garde son numéro, ses entrées et leur forme', async () => {
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    expect(versionDe()).toBe(1);
    expect([...contenu().keys()].sort()).toEqual(['instance.json', 'ledger.sqlite', 'marque']);
    expect(contenu().get('ledger.sqlite')).toEqual(app.store.export());
    expect(contenu().get('instance.json')).toBe(JSON.stringify(app.store.instanceState()));
    app.setSetting('periodStartDay', 9);
    fermer();
    expect(JSON.parse(Object.entries({ ...localStorage }).find(([c]) => c.startsWith('tirelire/abri/'))![1])).toMatchObject({ forme: 1, contenu: expect.stringMatching(/^[A-Za-z0-9+/=]+$/) });
  });
});

describe('[niveau 0] C4 · #908 · protéger', () => {
  it('9, 10 · deux jeux, un abri, des repères : tout y est, à l’octet près ; la copie d’avant ne change rien', async () => {
    const second = await deuxJeux();
    categorie('vacances');
    poserUnRepere('dernierPatron', 'general');
    poserUnRepere('blocsVus.x', '[1]', second);
    await app.ecrireMaintenant();
    await retenu();
    const avant = toutGarde();
    app.setSetting('periodStartDay', 17);
    fermer();
    pannes.ecriture = () => true;
    await pause(500);
    const saisi = app.store.export();
    const { lireLesCopies } = await autrePage();
    const garde = instantane();
    const copies = await lireLesCopies();
    expect(copies.map((c) => [c.id, c.nom])).toEqual([['premier', 'Jeu 1'], [second, 'Jeu 2']]);
    expect(copies[1]!.octets).toEqual(saisi);
    expect(Buffer.from(copies[0]!.octets).toString('base64')).toBe(avant['ledger.sqlite']);
    expect(instantane()).toEqual(garde);

    // La page meurt sans avoir enregistré : l'abri reste, et une autre protège.
    emporterLaPage();
    const p = await autrePage();
    await p.proteger(secret);
    await suivreLeProfil(secret);
    expect(toutGarde()).toEqual(avant);
    expect(listeGardee()).toBe(avant['jeux.json']);
    expect([repere('dernierPatron'), repere('blocsVus.x', second)]).toEqual(['general', '[1]']);
    expect(Object.keys(localStorage).filter((c) => c.startsWith('tirelire.') || /^tirelire\/(jeu|abri)/.test(c))).toEqual([]);
    expect(versionDe()).toBe(2);
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect([app.jeu, app.jeux.map((j) => j.nom), jour(), aLaCategorie('vacances')]).toEqual([second, ['Jeu 1', 'Jeu 2'], 17, true]);
  });

  it('10 · un jeu seul et sans nom le reste ; la page continue sous le profil', async () => {
    app.setSetting('periodStartDay', 8);
    await proteger();
    expect([app.page, app.ready, jour(), app.jeux.length, app.jeux[0]!.nom, listeGardee()]).toEqual(['active', true, 8, 1, '', undefined]);
    app.setSetting('periodStartDay', 9);
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'sansEcrans');
    expect(app.error).toMatch(/sont protégées/);
    await deverrouiller();
    expect([jour(), app.error]).toEqual([9, undefined]);
  });

  it('10 · le format 11 demande ensuite sa reprise ; un fichier et un état illisibles restent tels quels', async () => {
    const v04 = fichierV04();
    await app.ecrireMaintenant();
    poserLeJeu({ fichier: v04 });
    await rouvrirLApplication('/', 'sansEcrans');
    expect(app.aReprendre).toBeDefined();
    await proteger();
    expect(jeuGarde().fichier).toEqual(v04);
    expect(app.aReprendre).toEqual(v04);
    await app.ouvrirMesDonnees();
    expect(projet().operations.length).toBeGreaterThan(20);

    await ouvrirLApplication('/', 'sansEcrans');
    await suivreLeProfil();
    await app.ecrireMaintenant();
    poserLeJeu({ fichier: new Uint8Array(200).fill(7), instance: '{abîmé \ufeff' });
    await rouvrirLApplication('/', 'sansEcrans');
    await proteger();
    expect(jeuGarde()).toMatchObject({ fichier: new Uint8Array(200).fill(7), instance: '{abîmé \ufeff' });
    expect(app.refused).toBeDefined();
  });

  it('11 · une liste illisible : chaque jeu qui a un fichier est protégé, et se liste', async () => {
    const second = await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    poserLaListe('{"jeux":');
    await (await autrePage()).proteger(secret).catch(() => undefined); // la page ouverte rend la main
    await suivreLeProfil(secret);
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect(app.jeux.map((j) => [j.id, j.nom])).toEqual([['premier', 'Jeu 1'], [second, 'Jeu 2']]);
    await ouvrir(second);
    expect(aLaCategorie('vacances')).toBe(true);
  });

  it('12 · refusée à n’importe quelle écriture, elle laisse tout comme avant, et se recommence', async () => {
    await deuxJeux();
    await app.ecrireMaintenant();
    await retenu();
    let essais = 0;
    for (let n = 1; ; n++) {
      const avant = instantane();
      let i = 0;
      pannes.ecriture = () => ++i === n;
      const refus = await app.proteger(secret).then(
        () => undefined,
        (err: Error) => err,
      );
      pannes.ecriture = undefined;
      if (!refus) break;
      essais++;
      expect(refus.message).toMatch(/refuse d’enregistrer : vos données ne sont pas protégées.*rien n’a été effacé.*recommencez/);
      verifierQueRienNaChange(avant);
      expect([versionDe(), app.page, app.ready]).toEqual([1, 'active', true]);
    }
    expect(essais).toBeGreaterThan(8);
    expect([versionDe(), app.ready, app.jeux.length]).toEqual([2, true, 2]);
  });

  it.fails('témoin rouge · une protection en deux temps, interrompue entre les deux, qui mélange le clair et le chiffré', async () => {
    await app.ecrireMaintenant();
    const avant = instantane();
    // Ce que ferait une protection jeu par jeu, ou entrée par entrée, hors d'une seule transaction.
    contenu().set('profil/x/premier/ledger.sqlite', new Uint8Array([1, 2, 3]));
    contenu().delete('ledger.sqlite');
    verifierQueRienNaChange(avant);
  });

  it('12 · interrompue une fois tout chiffré : l’abri resté en clair ne survit pas à l’ouverture, sa saisie revient', async () => {
    await app.ecrireMaintenant();
    app.setSetting('periodStartDay', 17);
    fermer();
    const [abri] = abrisGardes();
    pannes.ecriture = () => true;
    await pause(500);
    emporterLaPage();
    localStorage.clear();
    localStorage.setItem(abri!.cle, abri!.brut);
    const oter = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('interrompu');
    });
    await (await autrePage()).proteger(secret);
    oter.mockRestore();
    expect(localStorage.getItem(abri!.cle)).toBe(abri!.brut);
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect(localStorage.getItem(abri!.cle)).toBeNull();
    expect(jour()).toBe(17);
  });

  it('13, 14 · sans verrous : la page qui s’en sert enregistre, rend la main et le dit ; une connexion qui reste fait refuser, une fois puis deux ; une modification faite entre-temps se dit, se met à l’abri, et s’enregistre quand elle se ferme ; la page tuée avant, elle revient', async () => {
    app.setSetting('periodStartDay', 17);
    const p = await autrePage();
    await p.proteger(secret);
    await suivreLeProfil(secret);
    expect(app.page).toBe('attente');
    expect(app.saisiesNonEnregistrees).toBe(false);
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect(jour()).toBe(17);

    await suivreLeProfil();
    await ouvrirLApplication('/', 'sansEcrans');
    await app.ecrireMaintenant();
    const figee = await new Promise<IDBDatabase>((fin) => {
      const r = indexedDB.open('tirelire');
      r.onsuccess = () => fin(r.result);
    });
    const avant = instantane();
    const essayer = async () => {
      const debut = performance.now();
      await expect(app.proteger(secret)).rejects.toThrow(/Fermez ses autres pages.*rien n’a été effacé/);
      expect(performance.now() - debut).toBeLessThan(10_000);
    };
    await essayer();
    expect([versionDe(), instantane(), app.ready]).toEqual([1, avant, true]);
    app.setSetting('periodStartDay', 18);
    await essayer();
    await vi.waitFor(() => expect(app.enregistrementRefuse).toBe(true), { timeout: 8000 });
    const [abri, ...reste] = abrisGardes();
    expect(reste).toEqual([]);
    const garde = new Map(contenu());
    figee.close();
    await attendre(() => !app.enregistrementRefuse, 'l’enregistrement');
    await pause(100);
    expect([versionDe(), [...contenu().keys()].sort(), abrisGardes()]).toEqual([1, ['instance.json', 'ledger.sqlite', 'marque'], []]);
    expect(contenu().get('ledger.sqlite')).toEqual(app.store.export());
    // La page tuée avant que l'autre se ferme : l'abri seul reste, et la modification revient.
    emporterLaPage();
    for (const [c, v] of garde) contenu().set(c, v);
    localStorage.setItem(abri!.cle, abri!.brut);
    await rouvrirLApplication('/', 'sansEcrans');
    expect(jour()).toBe(18);
    await proteger();
    expect([app.ready, jour()]).toEqual([true, 18]);
  }, 40_000);

  it('3, 10 · une saisie faite pendant la protection s’enregistre dans le profil, champ non quitté compris, que l’abri tienne ou non', async () => {
    for (const plein of [false, true]) {
      await suivreLeProfil();
      sessionStorage.clear();
      await ouvrirLApplication('/', 'sansEcrans');
      await app.ecrireMaintenant();
      const panne = plein ? sansPlaceLocale() : undefined;
      const champ = document.body.appendChild(document.createElement('input'));
      champ.addEventListener('change', () => app.setSetting('periodStartDay', Number(champ.value)));
      aLOuverture(2, () => {
        champ.value = '17';
        champ.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await app.proteger(secret);
      champ.remove();
      expect(jour()).toBe(17);
      expect(app.enregistrementRefuse).toBe(false);
      await app.ecrireMaintenant();
      panne?.mockRestore();
      await rouvrirLApplication('/', 'sansEcrans');
      await deverrouiller();
      expect(jour()).toBe(17);
    }
  });

  it('3, 10 · ni l’abri ni la base ne la prennent : elle reste à l’écran, se dit, et se rattrape', async () => {
    await app.ecrireMaintenant();
    const panne = sansPlaceLocale();
    aLOuverture(2, () => app.setSetting('periodStartDay', 17));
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
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect(jour()).toBe(17);
  });

  it('3, 10 · le jeu ne se rouvre pas : la page le dit et propose une copie de ce qui y était saisi', async () => {
    await app.ecrireMaintenant();
    const panne = sansPlaceLocale();
    let saisi: Uint8Array | undefined;
    aLOuverture(2, () => {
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

  it('3 · une saisie faite pendant qu’un autre profil s’ouvre, ou se refuse, reste dans celui de la page', async () => {
    await app.ecrireMaintenant();
    await proteger();
    await (await autrePage()).proteger({ code: AUTRE });
    for (const [s, attendu] of [[{ code: newRescueCode() }, 16], [{ code: AUTRE }, 17]] as const) {
      await app.ecrireMaintenant();
      aLOuverture(undefined, () => app.setSetting('periodStartDay', attendu));
      const refus = await app.ouvrirProfil(s).catch((err: Error) => err);
      expect(!!refus).toBe(attendu === 16);
      expect(jour()).toBe(attendu === 16 ? 16 : 1);
    }
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect(jour()).toBe(17);
  });

  it('13 · avec des verrous : la page qui s’en sert, prévenue, enregistre et rend la main', async () => {
    const tenus = new Map<string, Promise<unknown>>();
    const request = async (nom: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) => {
      if (tenus.has(nom) && o.ifAvailable) return tenir(null);
      while (tenus.has(nom)) await Promise.race([tenus.get(nom), new Promise((_r, non) => o.signal?.addEventListener('abort', () => non(new DOMException('délai', 'AbortError'))))]);
      const tenue = Promise.resolve(tenir({}));
      tenus.set(nom, tenue);
      return tenue.finally(() => tenus.delete(nom));
    };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    await rouvrirLApplication('/', 'sansEcrans');
    expect(tenus.size).toBe(1);
    app.setSetting('periodStartDay', 17);
    const p = await autrePage();
    await p.proteger(secret);
    expect(app.page).toBe('attente');
    expect((await p.openStore()).store.load().settings.periodStartDay).toBe(17);
  });

  it('14 · avec des verrous : une page qui garde la main fait refuser', async () => {
    await app.ecrireMaintenant();
    const request = (_n: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) =>
      o.ifAvailable ? Promise.resolve(tenir(null)) : new Promise((_r, non) => o.signal?.addEventListener('abort', () => non(new DOMException('délai', 'AbortError'))));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    const p = await autrePage();
    const avant = instantane();
    await expect(p.proteger(secret)).rejects.toBeInstanceOf(p.AutresPagesOuvertes);
    expect(versionDe()).toBe(1);
    verifierQueRienNaChange(avant);
  });

  it('15 · sans donnée en clair, un profil vide naît à côté des autres', async () => {
    app.setSetting('periodStartDay', 8);
    await proteger();
    await app.ecrireMaintenant();
    const [un] = await (await autrePage()).lireLesProfils();
    const avant = duProfil(un!.profile);
    const p = await autrePage();
    await p.proteger({ code: AUTRE });
    expect(await p.lireLesJeux()).toEqual({ jeux: [{ id: 'premier', nom: '' }], dernier: undefined });
    expect(await p.lireLesProfils()).toHaveLength(2);
    expect(duProfil(un!.profile)).toEqual(avant);
    expect(app.page).toBe('active');
    app.setSetting('periodStartDay', 9);
    expect(await app.ecrireMaintenant()).toBe(true);
  });
});

describe('[niveau 0] C4 · #908 · sous un profil', () => {
  beforeEach(async () => {
    await app.ecrireMaintenant();
    await proteger();
  });

  it('2, 7 · tout ce que l’application fait d’un jeu, sans rien en clair', async () => {
    const second = await deuxJeux();
    saveCopilot(app.store, { address: 'https://llm.exemple.invalid/v1', key: 'cle-inventee-du-copilote' });
    await app.garderLeCopilote();
    const invitation = inviteToGroup(app.store, { kind: 'appareil' });
    await app.ecrireMaintenant();
    categorie('vacances');
    await app.renommerJeu(second, 'Coloc de Bordeaux');
    await expect(app.renommerJeu(second, 'Jeu 1')).rejects.toThrow(/s’appelle déjà/);
    app.setSetting('periodStartDay', 8);
    fermer();
    const { instance } = jeuGarde(second);
    const aiguilles = ['Coloc de Bordeaux', 'cle-inventee-du-copilote', 'llm.exemple.invalid', app.store.datasetId, app.store.siteId, 'Catégorie vacances', 'SQLite format 3', CODE, CODE.replaceAll('-', ''), app.store.export().slice(4096, 4196)];
    verifierRienEnClair(aiguilles);
    expect(typeof invitation).toBe('string');
    expect(instance).toContain('dataset_key');
    verifierRienEnClair([JSON.parse(instance!).local.dataset_key as string]);
    await app.ecrireMaintenant();
    const fichier = await app.exportBytes();
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect([app.jeu, app.nomDuJeu, jour(), aLaCategorie('vacances')]).toEqual([second, 'Coloc de Bordeaux', 8, true]);
    await app.loadExample();
    expect(await app.importFile(fichier)).toBe(true);
    expect(aLaCategorie('vacances')).toBe(true);
    await app.eraseAll();
    expect(aLaCategorie('vacances')).toBe(false);
    await expect(app.creerJeu({ nom: 'Copie' }, fichier)).resolves.toBe(true);
    await expect(app.creerJeu({ nom: 'Encore' }, fichier)).rejects.toThrow(/déjà/);
    await ouvrir('premier');
    await app.retirerJeu(second);
    expect(app.jeux).toHaveLength(2);
    expect(toutGarde()[`jeu/${second}/ledger.sqlite`]).toBeUndefined();
    verifierRienEnClair(aiguilles.slice(0, -1));
    expect([...contenu().keys()].filter((c) => !String(c).startsWith('profil/'))).toEqual([]);
  });

  it('3, 4 · la fermeture : l’abri est écrit avant de rendre la main, pas plus long qu’en clair, et la saisie revient', async () => {
    app.setSetting('periodStartDay', 17);
    fermer();
    const [a] = abrisGardes();
    expect(a!.brut).not.toMatch(/instance|forme/);
    const enClair = JSON.stringify({ ...a!.abri, contenu: Buffer.from(a!.abri!.contenu).toString('base64') });
    expect(a!.brut.length + a!.cle.length).toBeLessThan(enClair.length + 200);
    const instance = app.store.instanceState();
    await mourirPuisRouvrir();
    await deverrouiller();
    expect(jour()).toBe(17);
    expect(app.store.instanceState()).toEqual(instance);
    expect(abrisGardes()).toEqual([]);
  });

  it('3 · un enregistrement refusé se dit, laisse intact, et se rattrape ; une page dépassée se refuse', async () => {
    await app.ecrireMaintenant();
    const avant = toutGarde();
    pannes.ecriture = () => true;
    app.setSetting('periodStartDay', 8);
    await attendre(() => app.enregistrementRefuse, 'le refus');
    expect(toutGarde()).toEqual(avant);
    pannes.ecriture = undefined;
    app.setSetting('orderRounding', 777);
    await attendre(() => !app.enregistrementRefuse, 'le rattrapage');
    const p = await autrePage();
    await p.ouvrirLeProfil(secret);
    await p.scellerLEtat();
    app.setSetting('periodStartDay', 9);
    await expect(app.ecrireMaintenant()).rejects.toThrow(/a servi ailleurs/);
    expect(app.page).toBe('attente');
  });

  it('3 · un jeu retiré depuis une autre page ne se récrit pas', async () => {
    const second = await deuxJeux();
    const p = await autrePage();
    await p.ouvrirLeProfil(secret);
    await p.retirerLeJeu(second);
    app.setSetting('periodStartDay', 9);
    await expect(app.ecrireMaintenant()).rejects.toThrow(/retiré de cet appareil/);
    expect(Object.keys(toutGarde()).some((c) => c.includes(second))).toBe(false);
  });

  it('5 · le navigateur efface tout : ce qui se remet est chiffré, et s’ouvre par le même secret', async () => {
    categorie('vacances');
    toutOublier();
    localStorage.clear();
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    expect([versionDe(), [...contenu().keys()].every((c) => String(c).startsWith('profil/'))]).toEqual([2, true]);
    verifierRienEnClair(['Catégorie vacances', 'SQLite format 3']);
    await rouvrirLApplication('/', 'sansEcrans');
    await deverrouiller();
    expect([jour(), aLaCategorie('vacances')]).toEqual([8, true]);
  });

  it('6, 8 · sans profil ouvert, tout se refuse et rien ne s’écrit ; les clés fermées se rendent, abîmées ou inconnues comprises', async () => {
    contenu().set('profil/abime/cle', { format: 'n’importe quoi' });
    contenu().set('profil/futur/coffre', new Uint8Array([1, 2]));
    const p = await autrePage();
    expect(p.profilOuvert()).toBeUndefined();
    const avant = instantane();
    const { octets, instance } = await p.preparerUnJeu();
    for (const geste of [
      () => p.lireLesJeux(),
      () => p.openStore(),
      () => p.openStore(() => undefined),
      () => p.eraseStore(),
      () => p.scellerLEtat(),
      () => p.creerLeJeu({ nom: 'X', octets, instance }),
      () => p.renommerLeJeu('premier', 'X'),
      () => p.retirerLeJeu('premier'),
      () => p.lireLesCopies(),
    ])
      await expect(geste()).rejects.toThrow(/sont protégées.*Rien n’a été effacé/);
    expect(instantane()).toEqual(avant);
    const profils = await p.lireLesProfils();
    expect(profils.map((x) => x.profile).sort()).toEqual([expect.stringMatching(/^0/), 'abime', 'futur']);
    expect((await openProfileKey(profils, secret)).key).toHaveLength(32);
  });

  it('8 · une page en clair que rien n’a prévenue ne naît pas à côté : elle se refuse et le dit', async () => {
    await ouvrirLApplication('/', 'sansEcrans');
    await suivreLeProfil();
    await app.ecrireMaintenant();
    const cle = newProfileKey();
    // Protégé sans que la page ait pu l'apprendre.
    contenu().set('profil/x/cle', await closeProfileKey(cle, secret));
    await pause(50);
    fermerLesConnexions({ prevenir: true });
    await new Promise<void>((fin) => {
      const r = indexedDB.open('tirelire', 2);
      r.onsuccess = () => (r.result.close(), fin());
    });
    const avant = instantane();
    app.setSetting('periodStartDay', 9);
    await expect(app.ecrireMaintenant()).rejects.toThrow();
    expect(app.page).toBe('attente');
    expect(instantane().base).toEqual(avant.base);
  });
});

describe('[niveau 0] C4 · #908 · plusieurs profils', () => {
  it('18, 19 · chaque geste de l’un laisse l’autre et l’inconnu à l’octet près, dans les deux sens', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    const fichier = app.store.export();
    await proteger();
    const autre = await autrePage();
    const b = await autre.proteger({ code: AUTRE });
    const a = (await autre.lireLesProfils()).find((x) => x.profile !== b.id)!.profile;
    contenu().set('profil/futur/cle', { v: 99 });
    contenu().set('profil/futur/premier/marque', 'm');
    contenu().set('profil/futur/bizarre', new Uint8Array([1]));
    localStorage.setItem('tirelire/profil/futur/premier/abri/x', 'inconnu');
    const futur = duProfil('futur');
    const tourner = async (s: { code: string }, id: string, intact: string) => {
      // L'autre a, sous le même nom de jeu, une saisie à l'abri et un repère.
      await suivreLeProfil(s.code === CODE ? { code: AUTRE } : secret);
      poserUnAbri('voisin', { forme: 1, le: 1, marques: ['m'], taille: 1, somme: 1, blocs: [], contenu: new Uint8Array(), instance: '{}' });
      poserUnRepere('dernierPatron', 'du-voisin');
      const avant = duProfil(intact);
      expect(Object.keys(avant.local).filter((c) => /abri\/voisin$|dernierPatron$/.test(c))).toHaveLength(2);
      await rouvrirLApplication('/', 'sansEcrans');
      await suivreLeProfil(s);
      await deverrouiller(s);
      expect(app.jeux.length).toBe(1);
      const second = await deuxJeux();
      expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1', 'Jeu 2']);
      if (id === b.id) expect(await app.importFile(fichier)).toBe(true); // le même jeu, dans les deux profils
      poserUnRepere('dernierPatron', id);
      poserUnRepere('dernierPatron', id, second);
      await app.renommerJeu(second, 'Autre nom');
      app.setSetting('periodStartDay', 5);
      await mourirPuisRouvrir();
      await deverrouiller(s);
      expect(jour()).toBe(5);
      await app.loadExample();
      await app.eraseAll();
      await ouvrir('premier');
      await app.retirerJeu(second);
      await app.ecrireMaintenant();
      expect(duProfil(intact)).toEqual(avant);
      expect(duProfil('futur')).toEqual(futur);
    };
    await tourner({ code: AUTRE }, b.id, a);
    await tourner(secret, a, b.id);
    const { lieuDans } = await import('../src/lib/jeux');
    expect(lieuDans({ ...b }, 'premier').verrou).not.toBe(lieuDans({ ...b, id: a }, 'premier').verrou);
  });

  it('20 · effacer un profil sans l’ouvrir, sa clé abîmée ; la page qui le tenait ne le récrit pas ; le dernier effacé, l’application repart à neuf', async () => {
    app.setSetting('periodStartDay', 8);
    poserUnRepere('dernierPatron', 'general');
    await proteger();
    const p = await autrePage();
    const b = await p.proteger({ code: AUTRE });
    const a = (await p.lireLesProfils()).find((x) => x.profile !== b.id)!.profile;
    contenu().set(`profil/${a}/cle`, 'abîmée');
    const intact = duProfil(b.id);
    await p.effacerLeProfil(a);
    expect(duProfil(a)).toEqual({ base: {}, local: {} });
    expect(duProfil(b.id)).toEqual(intact);
    app.setSetting('periodStartDay', 9);
    fermer();
    expect(duProfil(a)).toEqual({ base: {}, local: {} });
    await expect(app.ecrireMaintenant()).rejects.toThrow(/ont été effacées de cet appareil/);
    expect(app.page).toBe('attente');
    expect(duProfil(a)).toEqual({ base: {}, local: {} });
    await p.effacerLeProfil(b.id);
    await suivreLeProfil();
    await rouvrirLApplication('/', 'sansEcrans');
    expect([app.ready, app.error, app.jeux.length, app.store.isBlank()]).toEqual([true, undefined, 1, true]);
    app.setSetting('periodStartDay', 4);
    await proteger();
    expect(jour()).toBe(4);
    expect(versionDe()).toBe(3);
  });
});

describe('[niveau 0] C4 · #908 · des données abîmées', () => {
  const abimer = (cle: string) => {
    const v = (contenu().get(cle) as Uint8Array).slice();
    v[v.length - 1]! ^= 1;
    contenu().set(cle, v);
  };
  const recent = (cle: string) => {
    const v = (contenu().get(cle) as Uint8Array).slice();
    v[4] = 2;
    contenu().set(cle, v);
  };
  it.each([
    ['ledger.sqlite', abimer, /abîmées/],
    ['instance.json', abimer, /abîmées/],
    ['ledger.sqlite', recent, /plus récente/],
    ['instance.json', recent, /plus récente/],
  ])('21, 22 · %s : se dit, rien ne s’écrit ; les autres s’ouvrent ; repartir à neuf reste possible', async (quoi, faire, message) => {
    const second = await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    await proteger();
    await ouvrir('premier');
    await retenu();
    const { lieuDe } = await import('../src/lib/jeux');
    const prefixe = lieuDe(second).fichier.replace('ledger.sqlite', '');
    faire(prefixe + quoi);
    const avant = [contenu().get(prefixe + 'ledger.sqlite'), contenu().get(prefixe + 'instance.json')];
    await expect(app.ouvrirJeu(second)).rejects.toThrow(message);
    await app.relireLesJeux();
    expect(app.jeux.map((j) => !!j.abime)).toEqual([false, true]);
    app.setSetting('periodStartDay', 8);
    expect(await app.ecrireMaintenant()).toBe(true);
    expect([contenu().get(prefixe + 'ledger.sqlite'), contenu().get(prefixe + 'instance.json')]).toEqual(avant);
    const p = await autrePage();
    await p.ouvrirLeProfil(secret);
    await expect(p.openStore(undefined, undefined, undefined, undefined, p.lieuDe(second))).rejects.toThrow(message);
    const neuf = await p.openStore(() => undefined, undefined, undefined, undefined, p.lieuDe(second));
    expect((neuf.store as LedgerStore).isBlank()).toBe(true);
    neuf.fermer();
    faire(prefixe + quoi);
    await app.retirerJeu(second);
    expect(app.jeux).toHaveLength(1);
  });

  it('21 · une liste abîmée se refuse, et ne se récrit pas', async () => {
    await deuxJeux();
    await proteger();
    const { listeDe } = await import('../src/lib/jeux');
    const { profilOuvert } = await import('../src/lib/profil');
    const cle = listeDe(profilOuvert());
    abimer(cle);
    const avant = contenu().get(cle);
    const p = await autrePage();
    await p.ouvrirLeProfil(secret);
    await expect(p.lireLesJeux()).rejects.toThrow(/abîmées/);
    await expect(p.renommerLeJeu('premier', 'X')).rejects.toThrow(/abîmées/);
    app.setSetting('periodStartDay', 8);
    expect(await app.ecrireMaintenant()).toBe(false);
    expect(contenu().get(cle)).toBe(avant);
  });

  it.each([true, false])('21 · une liste abîmée, dans l’application : le message du cœur, et aucun jeu à la place (le premier jeu est là : %s)', async (premierLa) => {
    await deuxJeux();
    if (!premierLa) await app.retirerJeu('premier');
    await app.ecrireMaintenant();
    await proteger();
    const { listeDe } = await import('../src/lib/jeux');
    const { profilOuvert } = await import('../src/lib/profil');
    await app.ecrireMaintenant();
    abimer(String(listeDe(profilOuvert())));
    const avant = new Map(contenu());
    // Dans la page restée ouverte, puis rouverte avec et sans le souvenir de son jeu.
    for (const oublier of [false, true]) {
      if (oublier) sessionStorage.clear();
      await rouvrirLApplication('/', 'sansEcrans');
      await deverrouiller();
      expect(app.ready).toBe(false);
      expect(app.jeux).toEqual([]);
      expect(app.error).toMatch(/abîmées/);
      expect(page()).toContain(`Impossible d'ouvrir la base : ${app.error}`);
      expect(page()).not.toContain('Bienvenue');
      await expect((await import('../src/lib/jeux')).lireLesJeux()).rejects.toThrow(app.error);
      await expect(app.creerJeu({ nom: 'Neuf' })).rejects.toThrow(app.error);
    }
    await pause(600);
    expect(contenu()).toEqual(avant);
  });

  it('23 · un abri abîmé : le jeu s’ouvre sur le dernier état enregistré, l’ouverture le dit, l’abri reste jusqu’au prochain enregistrement', async () => {
    await proteger();
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    app.setSetting('periodStartDay', 17);
    fermer();
    const [abri] = abrisGardes();
    await mourirPuisRouvrir();
    localStorage.setItem(abri!.cle, abri!.brut.slice(0, -3) + '㐀㐁㐂');
    const p = await autrePage();
    await p.ouvrirLeProfil(secret);
    const ouvert = await p.openStore();
    expect([ouvert.abriIllisible, ouvert.store.load().settings.periodStartDay]).toEqual([true, 8]);
    expect(localStorage.getItem(abri!.cle)).not.toBeNull();
    ouvert.store.setSetting('periodStartDay', 9);
    await ouvert.vider();
    expect(localStorage.getItem(abri!.cle)).toBeNull();
    ouvert.fermer();
  });
});
