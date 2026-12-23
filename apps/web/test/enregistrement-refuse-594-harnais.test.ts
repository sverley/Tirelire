// @vitest-environment jsdom
/**
 * Harnais d'audit de #594, premier fichier : C4, niveau 0, au registre — composé des tests du codeur, complétés.
 * Sans navigateur : le stockage d'`ecran.ts` refuse ici d'écrire, sous ses formes — une erreur, un simple abandon,
 * une exception. Chaque titre dit le point du « Fait quand » qu'il tranche. Le stockage réellement plein (points 5
 * et 9) est dans `navigateur/enregistrement-refuse-594-harnais.test.ts` ; la mise en page (point 2) et le signal
 * de l'accueil (point 8), hors registre, dans les deux fichiers `enregistrement-refuse-594-ecran-harnais.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, attendre, cliquer, ecran, allerA, ouvrirLApplication, pause, rendu, rouvrirLApplication, t, tous } from './ecran';

type Refus = 'erreur' | 'abandon' | 'exception';
let refus: Refus | undefined;
/** Les écritures tentées pendant un refus. */
let essais = 0;
/** Le temps que met chaque écriture acceptée à aboutir. */
let lent = 0;
/** Les écritures commencées, stockage ralenti. */
let ralenties = 0;

interface Tx {
  error: unknown;
  oncomplete: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
  abort(): void;
  objectStore(): { get(c: string): unknown; put(): void; delete(): void };
}
interface Base {
  transaction(nom: string, mode?: string): Tx;
}
const vraie = (globalThis as unknown as { indexedDB: { open(n: string): { result?: Base; onsuccess: (() => void) | null } } }).indexedDB;
const ouvrir = vraie.open.bind(vraie);
vraie.open = (nom) => {
  const r = ouvrir(nom);
  let base: Base | undefined;
  Object.defineProperty(r, 'result', { configurable: true, get: () => base, set: (b: Base) => void (base = { ...b, transaction: (n, mode) => {
    if (mode !== 'readwrite') return lent ? lecture(() => b.transaction(n, mode)) : b.transaction(n, mode);
    if (refus) return refusee(b.transaction(n, mode), refus);
    return lent ? ralentie(() => b.transaction(n, mode)) : b.transaction(n, mode);
  } }) });
  return r;
};
/** Une lecture attend, comme dans le navigateur, l'écriture commencée avant elle. */
let ecriture = Promise.resolve();
function lecture(ouvrirReelle: () => Tx): Tx {
  const avant = ecriture;
  const get = (c: string) => {
    const r: { result?: unknown; onsuccess?: () => void } = {};
    void avant.then(() => {
      const reelle = ouvrirReelle().objectStore().get(c) as typeof r;
      reelle.onsuccess = () => ((r.result = reelle.result), r.onsuccess?.());
    });
    return r;
  };
  return { ...ouvrirReelle(), objectStore: () => ({ get, put: () => undefined, delete: () => undefined }) };
}
/** Une transaction qui n'écrit, et n'aboutit, qu'après `lent`. */
function ralentie(ouvrirReelle: () => Tx): Tx {
  ralenties++;
  const ecrits: [('put' | 'delete'), unknown[]][] = [];
  const noter = (quoi: 'put' | 'delete') => (...a: unknown[]) => void ecrits.push([quoi, a]);
  let abandon = false;
  const tx: Tx = {
    error: null,
    oncomplete: null,
    onerror: null,
    onabort: null,
    abort: () => void (abandon = true),
    objectStore: () => ({ get: (c) => ouvrirReelle().objectStore().get(c), put: noter('put'), delete: noter('delete') }),
  };
  let finie = () => undefined as void;
  ecriture = new Promise((fin) => (finie = fin));
  setTimeout(() => {
    if (abandon) return finie(), tx.onabort?.();
    const reelle = ouvrirReelle();
    const magasin = reelle.objectStore() as unknown as Record<'put' | 'delete', (...a: unknown[]) => void>;
    for (const [quoi, a] of ecrits) magasin[quoi](...a);
    reelle.oncomplete = () => (tx.oncomplete?.(), finie());
  }, lent);
  return tx;
}
/** Une transaction qui lit, mais n'aboutit pas. */
function refusee(reelle: Tx, forme: Refus): Tx {
  essais++;
  if (forme === 'exception') throw new DOMException('fermée', 'InvalidStateError');
  const tx: Tx = {
    error: null,
    oncomplete: null,
    onerror: null,
    onabort: null,
    abort: () => tx.onabort?.(),
    objectStore: () => ({ get: (c) => reelle.objectStore().get(c), put: () => undefined, delete: () => undefined }),
  };
  setTimeout(() => {
    tx.error = new DOMException('plein', 'QuotaExceededError');
    if (forme === 'erreur') tx.onerror?.();
    tx.onabort?.();
  }, 20);
  return tx;
}

const MESSAGE = 'Vos dernières modifications ne sont pas enregistrées';
const message = () => t(document.querySelector('.refus-enregistrement'));
const jour = () => app.store.load().settings.periodStartDay;
/** Une fermeture de la page demanderait-elle confirmation ? */
const confirmation = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/** Les fichiers remis à l'utilisateur. */
let remis: Blob[] = [];
async function fichierRemis(): Promise<Uint8Array> {
  const b = remis.at(-1)!;
  return new Promise((fin) => {
    const l = new FileReader();
    l.onload = () => fin(new Uint8Array(l.result as ArrayBuffer));
    l.readAsArrayBuffer(b);
  });
}

/** Une modification que le navigateur refuse : le message est là. */
async function modifierRefusee(valeur = 5, forme: Refus = 'abandon'): Promise<void> {
  refus = forme;
  app.setSetting('periodStartDay', valeur);
  await attendre(() => message().includes(MESSAGE), 'le message');
}

let retirer: (() => void) | undefined;
/** Cette page tient la main ; `retirer` la lui prend. */
function mainRetirable(): void {
  const request = (_n: string, _o: unknown, tenir: (v: unknown) => unknown) =>
    new Promise((_r, refuser) => {
      retirer = () => refuser(new DOMException('retiré', 'AbortError'));
      tenir({});
    });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
}

beforeEach(async () => {
  refus = undefined;
  essais = 0;
  lent = 0;
  ralenties = 0;
  remis = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  URL.createObjectURL = (b) => (remis.push(b as Blob), 'blob:x');
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = () => undefined;
  await ouvrirLApplication();
});
afterEach(() => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  vi.restoreAllMocks();
});

/** Ce qu'une modification refusée doit montrer. Partagée avec le témoin rouge. */
function verifierRefusDit(montre: string): void {
  expect(montre, 'le navigateur a refusé d’enregistrer, et rien ne le dit').toContain(MESSAGE);
}

describe('[niveau 0] C4 · #594 · un enregistrement refusé se dit, se copie et se rattrape', () => {
  it.fails('témoin rouge · un enregistrement refusé que rien ne dit', () => {
    // Le constat de l'issue : l'erreur n'allait qu'à la console, l'écran ne montrait rien.
    verifierRefusDit('');
  });

  it.each<Refus>(['erreur', 'abandon', 'exception'])('1, 2, 4. refusé par %s : le message vient, reste sur tous les écrans, et s’en va quand une modification s’enregistre', async (forme) => {
    expect(message()).toBe('');
    const debut = performance.now();
    await modifierRefusee(5, forme);
    expect(performance.now() - debut).toBeLessThan(2000);
    expect(message()).toContain('seront perdues si vous fermez Tirelire');
    expect(message()).toContain('Enregistrez une copie');
    expect(message()).toContain('libérez-en');
    expect(tous('.refus-enregistrement button').map(t)).toEqual(['Enregistrer une copie']);
    verifierRefusDit(message());
    for (const o of ['Plan', 'Opérations', 'Import', 'Bilan', 'Plus']) {
      await allerA(o);
      expect(message(), o).toContain(MESSAGE);
    }
    app.demanderAssistant();
    await rendu();
    expect(message(), 'assistant').toContain(MESSAGE);

    app.setSetting('orderRounding', 700);
    await pause(600);
    expect(message(), 'encore refusé').toContain(MESSAGE);
    refus = undefined;
    app.setSetting('principalCushion', 900);
    await attendre(() => message() === '', 'la fin du message');
    await rouvrirLApplication();
    expect(app.ledger.settings).toMatchObject({ periodStartDay: 5, orderRounding: 700, principalCushion: 900 });
  });

  it('1. des modifications qui se suivent sans arrêt ne repoussent pas l’enregistrement', async () => {
    refus = 'abandon';
    const debut = performance.now();
    for (let i = 0; performance.now() - debut < 1500; i++) {
      app.setSetting('orderRounding', 100 + i);
      await pause(100);
    }
    expect(message()).toContain(MESSAGE);
  });

  it('3. la copie se fait malgré le refus, contient tout, se rouvre à l’identique, et ne fait pas partir le message', async () => {
    await modifierRefusee(7);
    expect(await cliquer('Enregistrer une copie')).toBe(true);
    await pause(700);
    expect(message()).toContain(MESSAGE);
    // Sans attendre l'enregistrement d'une dernière modification, et depuis Réglages aussi.
    app.setSetting('orderRounding', 300);
    const attendu = app.store.load();
    await ecran('Réglages');
    expect(await cliquer('Exporter le fichier SQLite')).toBe(true);
    expect(remis).toHaveLength(2);
    const octets = await fichierRemis();
    await ouvrirLApplication((refus = undefined, '/'));
    expect(await app.importFile(octets)).toBe(true);
    const { settings: { siteId: _a, ...reglages }, ...reste } = app.store.load();
    const { settings: { siteId: _b, ...reglagesAttendus }, ...resteAttendu } = attendu;
    expect(reglages).toEqual(reglagesAttendus);
    expect(reste).toEqual(resteAttendu);
  });

  it('4. sans modification, elle réessaie en moins d’une minute page visible, et pas page cachée', async () => {
    const vrai = globalThis.setTimeout;
    const longs: Array<{ f: () => void; ms: number }> = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms?: number) => ((ms ?? 0) > 9000 ? (longs.push({ f, ms: ms! }), 0) : vrai(f, ms))) as typeof setTimeout);
    await modifierRefusee(9);
    expect(longs.at(-1)!.ms).toBeLessThanOrEqual(60_000);
    let visible: DocumentVisibilityState = 'hidden';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
    const avant = essais;
    longs.at(-1)!.f();
    await pause(50);
    expect(essais).toBe(avant);
    visible = 'visible';
    longs.at(-1)!.f();
    await pause(50);
    expect(essais).toBe(avant + 1);
    const dernier = longs.length;
    longs.at(-1)!.f();
    await pause(50);
    expect(longs.length, 'refusée encore, elle réessaiera encore').toBeGreaterThan(dernier);
    refus = undefined;
    document.dispatchEvent(new Event('visibilitychange'));
    await attendre(() => message() === '', 'la fin du message');
    await rouvrirLApplication();
    expect(jour()).toBe(9);
  });

  it('5. la confirmation n’est demandée que tant que le message est là', async () => {
    app.setSetting('periodStartDay', 3);
    expect(confirmation()).toBe(false);
    await modifierRefusee(4);
    expect(confirmation()).toBe(true);
    refus = undefined;
    app.setSetting('periodStartDay', 6);
    await attendre(() => message() === '', 'la fin du message');
    expect(confirmation()).toBe(false);
  });

  it('6. « Recharger » ne recharge pas, et le message dit pourquoi ; sans modification refusée, il recharge', async () => {
    const { miseAJour } = await import('../src/lib/miseAJour.svelte');
    expect(await app.ecrireMaintenant()).toBe(true);
    refus = 'abandon';
    expect(await app.ecrireMaintenant(), 'rien à enregistrer : rien à perdre').toBe(true);
    app.setSetting('periodStartDay', 5);
    miseAJour.prete = true;
    await rendu();
    expect(await cliquer('Recharger')).toBe(true);
    await attendre(() => message().includes('recharger maintenant les perdrait'), 'la raison');
    expect(miseAJour.retenue).toBe(true);
  });

  it('6. « Tout effacer » refusé : rien n’est effacé, ni à l’écran ni dans le navigateur, et rien ne dit le contraire', async () => {
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    await ecran('Réglages');
    refus = 'abandon';
    expect(await cliquer('Tout effacer')).toBe(true);
    await attendre(() => t(document.body).includes('rien n’a été effacé'), 'le refus');
    expect(t(document.body)).not.toContain('Données effacées');
    expect(message(), 'rien ne reste à enregistrer').toBe('');
    expect(jour()).toBe(8);
    refus = undefined;
    await rouvrirLApplication();
    expect(jour()).toBe(8);
    await ecran('Réglages');
    await cliquer('Tout effacer');
    await attendre(() => t(document.body).includes('Données effacées'), 'l’effacement');
    await rouvrirLApplication();
    expect(jour()).toBe(1);
  });

  it('6. l’exemple et un fichier, refusés : à l’écran avec le message, l’ancien état intact dans le navigateur, puis rattrapés', async () => {
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    const fichier = await app.exportBytes();
    refus = 'abandon';
    await app.loadExample();
    await rendu();
    expect(app.ledger.tirelires.length).toBeGreaterThan(0);
    expect(message()).toContain(MESSAGE);
    refus = undefined;
    await rouvrirLApplication();
    expect(jour(), 'l’état enregistré est intact').toBe(8);
    expect(app.ledger.tirelires).toHaveLength(0);

    await app.loadExample();
    refus = 'erreur';
    expect(await app.importFile(fichier)).toBe(false);
    await rendu();
    expect(message()).toContain(MESSAGE);
    expect(jour()).toBe(8);
    refus = undefined;
    document.dispatchEvent(new Event('visibilitychange'));
    await attendre(() => message() === '', 'la fin du message');
    await rouvrirLApplication();
    expect(app.ledger.tirelires).toHaveLength(0);
  });

  it('6. repartir à neuf, refusé : l’application s’ouvre, avec le message', async () => {
    app.refused = { message: 'autre format', bytes: new Uint8Array(1) };
    refus = 'abandon';
    await app.startOver(false);
    await rendu();
    expect(app.refused).toBeUndefined();
    expect(app.ready).toBe(true);
    expect(message()).toContain(MESSAGE);
  });

  const LENT = 700; // plus que ce qu'une modification attend avant de s'enregistrer
  const reglages = () => app.store.load().settings;
  it.each([
    ['tout effacer', () => app.eraseAll(), 1],
    ['l’exemple', () => app.loadExample(), 28],
    ['un fichier', (f: Uint8Array) => app.importFile(f), 20],
    ['repartir à neuf', () => app.startOver(false), 1],
  ] as const)('6. %s : une modification faite pendant ce temps ne le défait pas', async (_nom, faire, attendu) => {
    app.setSetting('periodStartDay', 20);
    const fichier = await app.exportBytes();
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    lent = LENT;
    const fait = faire(fichier);
    await attendre(() => ralenties === 2, 'le remplacement, après le dernier enregistrement');
    app.setSetting('orderRounding', 777);
    await fait;
    const verifier = (ou: string) => {
      expect(reglages().periodStartDay, ou).toBe(attendu);
      expect(reglages().orderRounding, ou).not.toBe(777);
    };
    verifier('à l’écran');
    await pause(600 + 2 * LENT);
    expect(message()).toBe('');
    lent = 0;
    await rouvrirLApplication();
    verifier('rouverte');
  });

  it('6. des modifications refusées avant : « Tout effacer » refusé aussi, l’ancien dépôt reprend et tout s’enregistre ; un fichier ouvert, il ne réessaie pas par-dessus', async () => {
    await modifierRefusee(8);
    const efface = app.eraseAll().catch((e: unknown) => e);
    app.setSetting('orderRounding', 777);
    expect(await efface).toBeInstanceOf(Error);
    refus = undefined;
    await attendre(() => message() === '', 'la fin du message');
    await rouvrirLApplication();
    expect(reglages()).toMatchObject({ periodStartDay: 8, orderRounding: 777 });

    app.setSetting('periodStartDay', 20);
    const fichier = await app.exportBytes();
    await modifierRefusee(9);
    lent = LENT;
    const avant = essais;
    const fait = app.importFile(fichier);
    await attendre(() => essais > avant, 'le dernier enregistrement, refusé');
    refus = undefined;
    await attendre(() => ralenties === 1, 'le remplacement');
    document.dispatchEvent(new Event('visibilitychange'));
    await fait;
    await pause(600 + LENT);
    lent = 0;
    await rouvrirLApplication();
    expect(jour()).toBe(20);
  });

  it('7. la main perdue avec des modifications refusées : elle le dit, en garde la copie et la confirmation, et n’écrit plus', async () => {
    mainRetirable();
    await ouvrirLApplication();
    await modifierRefusee(11);
    retirer!();
    await attendre(() => app.page === 'attente' && !!app.copieGardee, 'le message');
    await rendu();
    expect(t(document.body)).toContain('Vos dernières modifications ici ne sont pas enregistrées');
    expect(t(document.body)).toContain('Les modifications non enregistrées de cette page seront abandonnées aussi');
    expect(tous('button').map(t)).toEqual(['Enregistrer une copie', 'Utiliser Tirelire ici']);
    expect(message()).toBe('');
    expect(confirmation()).toBe(true);
    const avant = essais;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await cliquer('Enregistrer une copie')).toBe(true);
    await pause(600);
    expect(essais).toBe(avant);
    const octets = await fichierRemis();
    refus = undefined;
    retirer = undefined;
    await ouvrirLApplication();
    await app.importFile(octets);
    expect(jour()).toBe(11);
  });

  it('7. la main perdue sans modification refusée : le seul message de #593', async () => {
    mainRetirable();
    await ouvrirLApplication();
    app.setSetting('periodStartDay', 12);
    retirer!();
    await attendre(() => app.page === 'attente', 'le message');
    await pause(100);
    await rendu();
    expect(tous('button').map(t)).toEqual(['Utiliser Tirelire ici']);
    expect(t(document.body)).not.toContain('pas enregistrées');
    expect(confirmation()).toBe(false);
  });
});
