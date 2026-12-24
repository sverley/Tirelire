// @vitest-environment jsdom
/**
 * Plusieurs jeux de données dans un même navigateur (#299), à l'écran, sans navigateur : tenir, ouvrir, créer,
 * retirer, importer, rejoindre à côté. Deux pages en même temps : `navigateur/plusieurs-jeux-299.test.ts`.
 * Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInvitation, readInvitation, relayRoom, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, cliquerExactement, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { ecrire, neuf, relais, RELAIS, sync } from './salonDEssai';

const page = () => t(document.body);
const datasetKeyDe = (s: LedgerStore) => readInvitation(createInvitation(s)).key;
const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom || b.getAttribute('aria-label') === nom);
const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector<HTMLInputElement>('input, textarea');
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
async function donner(libelle: string, octets: Uint8Array) {
  const i = champ(libelle)!;
  Object.defineProperty(i, 'files', { configurable: true, value: [{ arrayBuffer: async () => octets.slice().buffer }] });
  i.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
/** Tout ce que le navigateur garde, entrée par entrée. */
async function garde(): Promise<Record<string, unknown>> {
  const { lieuDe } = await import('../src/lib/jeux');
  const db = await new Promise<IDBDatabase>((fin) => {
    const r = indexedDB.open('tirelire', 1);
    r.onsuccess = () => fin(r.result);
  });
  const magasin = db.transaction('files', 'readonly').objectStore('files');
  const cles = ['jeux.json', ...['premier', ...app.jeux.map((j) => j.id)].flatMap((id) => [lieuDe(id).fichier, lieuDe(id).instance, lieuDe(id).marque])];
  const lu: Record<string, unknown> = {};
  await Promise.all(
    [...new Set(cles)].map(
      (c) =>
        new Promise<void>((fin) => {
          const r = magasin.get(c);
          r.onsuccess = () => {
            if (r.result !== undefined) lu[c] = r.result instanceof Uint8Array ? Buffer.from(r.result).toString('base64') : r.result;
            fin();
          };
        }),
    ),
  );
  return lu;
}
const duPremier = async () => Object.fromEntries(Object.entries(await garde()).filter(([c]) => !c.startsWith('jeu')));
const categorie = (id: string) => app.upsert('categories', { id, name: `Catégorie ${id}`, nature: 'expense' });
const aLaCategorie = (id: string) => app.ledger.categories.some((c) => c.id === id);

/** Un second jeu, vide, par l'écran. Le premier porte la catégorie « foyer ». */
async function deuxJeux() {
  categorie('foyer');
  await ecran('Jeux de données');
  await presser('Créer un jeu de données');
  await presser('Créer un jeu vide');
  await attendre(() => app.jeu !== 'premier', 'le second jeu');
}
async function ouvrir(id: string) {
  expect(await app.ouvrirJeu(id)).toBe(true);
  await rendu();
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
  window.confirm = () => true;
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
});

describe('[niveau 4] #299 · un seul jeu', () => {
  it('1, 2 · rien de plus : ni nom, ni choix, ni entrée ajoutée ; l’écran le liste sans nom', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    expect(Object.keys(await garde()).sort()).toEqual(['instance.json', 'ledger.sqlite', 'marque']);
    expect(document.querySelector('.topbar .jeu')).toBeNull();
    await ecran('Jeux de données');
    expect(page()).toContain('Vos données Ouvert ici');
    expect([!!bouton('Renommer'), page().includes('Retirer')]).toEqual([false, false]);
    await rouvrirLApplication();
    expect([app.jeu, aLaCategorie('foyer')]).toEqual(['premier', true]);
  });
});

describe('[niveau 4] #299 · tenir plusieurs jeux', () => {
  it('3, 4, 5, 7 · créer : le premier est intact, « Jeu 1 » et « Jeu 2 », le nom se voit, deux instances ; renommer refuse le vide et le doublon', async () => {
    categorie('foyer');
    app.setSetting('periodStartDay', 9);
    await app.ecrireMaintenant();
    const avant = await duPremier();
    const site = app.store.siteId;
    await deuxJeuxSansSaisie();
    expect(await duPremier()).toEqual(avant);
    expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1', 'Jeu 2']);
    expect(t(document.querySelector('.topbar .jeu'))).toBe('Jeu 2');
    expect([app.store.isBlank(), app.view, app.history, app.store.siteId === site]).toEqual([true, 'plan', [], false]);
    // Le nouveau vit sans toucher au premier.
    categorie('vacances');
    await app.saveBackup();
    await app.loadExample();
    await app.eraseAll();
    expect(await duPremier()).toEqual(avant);
    await ecran('Jeux de données');
    for (const [nom, dit] of [[' ', 'Donnez un nom'], ['jeu 1', 's’appelle déjà']] as const) {
      await presser('Renommer « Jeu 2 »');
      await saisir(champ('Nouveau nom')!, nom);
      await presser('Enregistrer');
      await attendre(() => page().includes(dit), dit);
      await presser('Renommer « Jeu 2 »');
    }
    await presser('Renommer « Jeu 2 »');
    await saisir(champ('Nouveau nom')!, 'Vacances : été/hiver');
    await presser('Enregistrer');
    await attendre(() => app.nomDuJeu === 'Vacances : été/hiver', 'le nom');
    expect(Buffer.from(app.store.export()).includes('Vacances')).toBe(false);
  });
  async function deuxJeuxSansSaisie() {
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await presser('Créer un jeu vide');
    await attendre(() => app.jeu !== 'premier', 'le second jeu');
  }

  it('6, 9 · ouvrir : rien du jeu quitté, la saisie enregistrée ; rechargée, la page garde le sien, une neuve ouvre le dernier', async () => {
    await deuxJeux();
    categorie('vacances');
    app.asOf = '2026-01-01';
    app.conflicts = [{ id: 'x' } as never];
    app.go('operations');
    const second = app.jeu;
    await ouvrir('premier');
    expect([aLaCategorie('foyer'), aLaCategorie('vacances'), app.view, app.history, app.conflicts, app.readingToday]).toEqual([true, false, 'plan', [], [], true]);
    await pause();
    await ouvrir(second);
    expect(aLaCategorie('vacances')).toBe(true);
    await pause();
    // Une autre page a ouvert le premier depuis : celle-ci, rechargée, garde le sien.
    sessionStorage.setItem('tirelire.jeu', 'premier');
    await rouvrirLApplication();
    expect(app.jeu).toBe('premier');
    await pause();
    await ouvrir(second);
    await pause();
    sessionStorage.clear();
    await rouvrirLApplication();
    expect(app.jeu).toBe(second);
  });

  it('6 · l’assistant non validé : renoncer ne change rien ; un enregistrement refusé : l’application le dit et reste', async () => {
    await deuxJeux();
    const { jeu } = app;
    app.demanderAssistant();
    app.ouvrirAssistant();
    app.assistantUpsert('categories', { id: 'brouillon', name: 'Brouillon', nature: 'expense' });
    window.confirm = () => false;
    expect(await app.ouvrirJeu('premier')).toBe(false);
    expect([app.jeu, app.assistantPrepare]).toEqual([jeu, true]);
    window.confirm = () => true;
    categorie('vacances');
    const vrai = JSON.stringify;
    const refus = vi.spyOn(JSON, 'stringify').mockImplementation((...a) => {
      if ((a[0] as { siteId?: string })?.siteId) throw new Error('plus de place');
      return vrai(...(a as Parameters<typeof vrai>));
    });
    await expect(app.ouvrirJeu('premier')).rejects.toThrow(/refuse d’enregistrer.*reste ouvert/);
    refus.mockRestore();
    expect([app.jeu, aLaCategorie('vacances'), app.assistantPrepare]).toEqual([jeu, true, true]);
    await ouvrir('premier');
    expect(app.assistant).toBeUndefined();
  });

  it('8 · une saisie, la page fermée aussitôt, puis l’autre jeu modifié et fermé : la première est là', async () => {
    await deuxJeux();
    const second = app.jeu;
    await ouvrir('premier');
    await pause();
    app.setSetting('periodStartDay', 17);
    window.dispatchEvent(new Event('pagehide'));
    const cle = Object.keys(localStorage).find((c) => c.startsWith('tirelire/abri/'))!;
    const abri = localStorage.getItem(cle)!;
    await pause(100);
    // Le navigateur a interrompu l'enregistrement : il ne reste que l'abri, sur l'état d'avant.
    const { lieuDe } = await import('../src/lib/jeux');
    const db = await new Promise<IDBDatabase>((fin) => { const r = indexedDB.open('tirelire', 1); r.onsuccess = () => fin(r.result); });
    const marque = (JSON.parse(abri) as { marques: string[] }).marques[0]!;
    db.transaction('files', 'readwrite').objectStore('files').put(marque, lieuDe('premier').marque);
    localStorage.setItem(cle, abri);
    sessionStorage.setItem('tirelire.jeu', second);
    await rouvrirLApplication();
    expect(app.jeu).toBe(second);
    app.setSetting('periodStartDay', 3);
    await app.ecrireMaintenant();
    expect(localStorage.getItem(cle)).toBe(abri);
    sessionStorage.setItem('tirelire.jeu', 'premier');
    await rouvrirLApplication();
    expect(app.store.load().settings.periodStartDay).toBe(17);
  });

  it('10, 16 · un jeu ouvert dans une autre page : « déjà ouvert ailleurs », qui propose l’autre jeu', async () => {
    await deuxJeux();
    const request = (nom: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) =>
      nom !== 'tirelire/ledger.sqlite'
        ? Promise.resolve(tenir({}))
        : new Promise((_r, non) => (o.ifAvailable ? tenir(null) : o.signal?.addEventListener('abort', () => non(new DOMException('délai', 'AbortError')))));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    const second = app.jeu;
    await ouvrir('premier');
    expect(page()).toContain('Une autre page se sert de votre jeu de données « Jeu 1 »');
    await presser('Ouvrir « Jeu 2 »');
    await attendre(() => app.jeu === second && app.ready, 'le second');
    await expect(app.retirerJeu('premier')).rejects.toThrow(/ouvert dans une autre page/);
    expect(app.jeux).toHaveLength(2);
  });

  it('11 · un jeu d’un autre format n’empêche pas d’ouvrir les autres, et repartir à neuf ne remplace que lui', async () => {
    await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    const second = app.jeu;
    const db = await new Promise<IDBDatabase>((fin) => { const r = indexedDB.open('tirelire', 1); r.onsuccess = () => fin(r.result); });
    db.transaction('files', 'readwrite').objectStore('files').put(new Uint8Array(200), 'ledger.sqlite');
    await pause();
    await ouvrir('premier');
    expect(page()).toContain("Ces données ne s'ouvrent pas ici");
    await presser('Jeux de données');
    await presser('Ouvrir « Jeu 2 »');
    await attendre(() => app.ready, 'le second');
    expect(aLaCategorie('vacances')).toBe(true);
    await ouvrir('premier');
    await presser("Repartir d'un fichier neuf");
    await attendre(() => app.ready, 'le premier, neuf');
    await ouvrir(second);
    expect(aLaCategorie('vacances')).toBe(true);
  });

  it('12 · retirer : dit ce qui se perd, efface tout du jeu et rien des autres ; seul, plus de nom', async () => {
    await deuxJeux();
    categorie('vacances');
    const second = app.jeu;
    await ouvrir('premier');
    localStorage.setItem(`tirelire/jeu/${second}/abri/x`, '{}');
    localStorage.setItem('tirelire/abri/y', '{}');
    await ecran('Jeux de données');
    let demande = '';
    window.confirm = (m) => ((demande = m!), false);
    const avant = await garde();
    await presser('Retirer « Jeu 2 » de cet appareil');
    await rendu();
    expect(demande).toMatch(/« Jeu 2 »[\s\S]*Dernière sauvegarde : jamais[\s\S]*gardent leur copie[\s\S]*tout sera perdu/);
    expect(await garde()).toEqual(avant);
    window.confirm = () => true;
    await presser('Retirer « Jeu 2 » de cet appareil');
    await attendre(() => app.jeux.length === 1, 'le retrait');
    expect([app.nomDuJeu, aLaCategorie('foyer'), Object.keys(await garde()).length]).toEqual(['', true, 4]);
    expect([localStorage.getItem(`tirelire/jeu/${second}/abri/x`), localStorage.getItem('tirelire/abri/y')]).toEqual([null, '{}']);
    await expect(app.retirerJeu('premier')).rejects.toThrow(/est ouvert/);
  });

  it('12 · le premier jeu retiré, l’autre s’ouvre seul, et le retrouve au lancement', async () => {
    await deuxJeux();
    categorie('vacances');
    await app.retirerJeu('premier');
    await rouvrirLApplication();
    expect([app.jeux.length, aLaCategorie('vacances'), (await garde())['ledger.sqlite']]).toEqual([1, true, undefined]);
  });
});

describe('[niveau 4] #299 · un jeu, une seule instance ; importer ; les copies', () => {
  it('13, 14 · le fichier d’un jeu tenu est refusé, dans la liste et dans Réglages, et propose de l’ouvrir', async () => {
    categorie('foyer');
    const foyer = app.store.export();
    await deuxJeux();
    await app.ecrireMaintenant();
    const avant = await garde();
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', foyer);
    await attendre(() => page().includes('c’est votre jeu « Jeu 1 »'), 'le refus');
    await ecran('Réglages');
    await donner('Importer un fichier', foyer);
    await attendre(() => page().includes('c’est votre jeu « Jeu 1 »'), 'le refus dans Réglages');
    await expect(app.importFile(foyer)).rejects.toThrow('Jeu 1');
    expect(await garde()).toEqual(avant);
    await presser('Ouvrir « Jeu 1 »');
    await attendre(() => app.jeu === 'premier', 'le premier');
  });

  it('4 · un fichier illisible : rien n’est créé', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    const avant = await garde();
    await expect(app.creerJeu({ nom: 'B', nomDuSeul: 'A' }, new Uint8Array(100))).rejects.toThrow('n’est pas une base de données');
    expect([await garde(), app.jeu, app.jeux.length]).toEqual([avant, 'premier', 1]);
  });

  it('14 · Réglages, le fichier d’un autre jeu : renoncer, ouvrir à côté, ou remplacer', async () => {
    const autre = await neuf('autre');
    ecrire(autre, 'ailleurs');
    categorie('foyer');
    await app.ecrireMaintenant();
    const avant = await duPremier();
    await ecran('Réglages');
    await donner('Importer un fichier', autre.export());
    await attendre(() => page().includes("Ce fichier porte d'autres données"), 'le choix');
    await presser('Annuler');
    expect(await duPremier()).toEqual(avant);
    await donner('Importer un fichier', autre.export());
    await presser('Ouvrir à côté');
    await attendre(() => app.jeu !== 'premier', 'le jeu à côté');
    expect([app.store.datasetId, aLaCategorie('foyer')]).toEqual([autre.datasetId, false]);
    expect(await duPremier()).toEqual(avant);
    const { nomDeLaCopie } = await import('@tirelire/core');
    expect([nomDeLaCopie('2026-01-02'), nomDeLaCopie('2026-01-02', 'Été : a/b?'), nomDeLaCopie('2026-01-02', '///')]).toEqual(['tirelire-2026-01-02.sqlite', 'tirelire-Été a b-2026-01-02.sqlite', 'tirelire-2026-01-02.sqlite']);
  });

  it('14 · « Remplacer » : le jeu ouvert prend les données du fichier, comme avant', async () => {
    const autre = await neuf('autre');
    ecrire(autre, 'ailleurs');
    categorie('foyer');
    await ecran('Réglages');
    await donner('Importer un fichier', autre.export());
    await presser('Remplacer les données ouvertes');
    await attendre(() => app.store.datasetId === autre.datasetId, 'le remplacement');
    expect([app.jeux.length, aLaCategorie('foyer')]).toEqual([1, false]);
  });
});

describe('[niveau 4] #299 · rejoindre à côté', () => {
  async function invite(nom: string): Promise<{ a: LedgerStore; texte: string }> {
    const a = await neuf(nom);
    ecrire(a, `chez-${nom}`);
    createInvitation(a);
    setRelayAddress(a, RELAIS.url);
    await sync(a);
    return { a, texte: createInvitation(a, { name: 'Ordinateur' }) };
  }

  it('16, 18 · un jeu que l’on n’a pas : il s’ouvre à côté et reçoit ses données ; le premier est intact, et rien n’en est parti', async () => {
    categorie('foyer');
    app.inviter();
    await app.ecrireMaintenant();
    const avant = await duPremier();
    const salon = relayRoom(app.store);
    const { a, texte } = await invite('a');
    await ecran('Synchronisation');
    await saisir(champ('Invitation reçue')!, texte);
    expect(page()).toMatch(/de « Ordinateur » : il s’ouvrira à côté de celui-ci, qui ne change pas/);
    expect([champ('Nom du jeu ouvert')!.value, champ('Nom du nouveau jeu')!.value]).toEqual(['Jeu 1', 'Jeu 2']);
    expect(await duPremier()).toEqual(avant);
    await saisir(champ('Nom du nouveau jeu')!, 'Vacances');
    relais.requetes.length = 0;
    await presser('Rejoindre');
    await attendre(() => page().includes('Relié avec Ordinateur'), 'l’échange');
    expect([app.nomDuJeu, app.view, app.history, app.relais, aLaCategorie('chez-a'), aLaCategorie('foyer')]).toEqual(['Vacances', 'sync', ['more'], RELAIS.url, true, false]);
    expect([app.store.datasetId, datasetKeyDe(app.store)]).toEqual([a.datasetId, datasetKeyDe(a)]);
    expect(relais.requetes.length).toBeGreaterThan(0);
    expect(relais.requetes.some((r) => r.url.href.includes(salon))).toBe(false);
    expect(await duPremier()).toEqual(avant);
    // Rouvrir le premier ne fait rien partir.
    relais.requetes.length = 0;
    await ouvrir('premier');
    await pause(100);
    expect([relais.requetes, app.relais]).toEqual([[], undefined]);
  });

  it('16 · un autre jeu déjà tenu : il s’ouvre et prend la clé, sans qu’une donnée change, même si le jeu ouvert est vierge', async () => {
    const { a, texte } = await invite('b');
    categorie('foyer');
    await app.creerJeu({ nom: 'Vacances', nomDuSeul: 'Foyer' }, a.export());
    const vacances = app.jeu;
    await app.creerJeu({ nom: 'Vierge' });
    const lignes = a.rowsNewerThan({}).length;
    app.invitationRecue = texte;
    app.go('sync');
    await rendu();
    expect(page()).toContain('que cet appareil tient déjà : « Vacances »');
    await presser('Rejoindre sans relais');
    await attendre(() => app.jeu === vacances, 'le jeu tenu');
    await rendu();
    expect([app.aLaCle, app.relais, app.store.rowsNewerThan({}).length, app.jeux.length]).toEqual([true, undefined, lignes, 3]);
  });

  it('16 · vierge et inconnu : comme avant, aucun jeu ne s’ajoute', async () => {
    const { a, texte } = await invite('c');
    app.invitationRecue = texte;
    app.go('sync');
    await rendu();
    await cliquerExactement('Rejoindre');
    await attendre(() => app.store.datasetId === a.datasetId, 'le jeu');
    await attendre(() => page().includes('Relié avec Ordinateur'), 'l’échange');
    expect([app.jeux.length, app.nomDuJeu]).toEqual([1, '']);
  });
});
