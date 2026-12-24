// @vitest-environment jsdom
/**
 * Harnais d'audit de #675, premier fichier : C4, niveau 0, au registre — composé des tests du codeur, complétés.
 * Sans navigateur : la page disparaît sans que ses écritures en cours aboutissent (`mourir`), et l'application se
 * rouvre sur ce que le stockage garde. Chaque suite dit les points du « Fait quand » qu'elle tranche. Ce qu'un vrai
 * navigateur interrompt est dans `navigateur/fermer-sans-perdre-675-harnais.test.ts` ; ce qui attend un geste et
 * ce qui ne change pas (points 3 et 9), hors registre, dans `fermer-sans-perdre-675-ecran-harnais.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { app, ecran, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication, tous } from './ecran';

interface Tx { oncomplete: unknown; objectStore(n: string): Record<'get' | 'put' | 'delete', (...a: unknown[]) => unknown> }
interface Base { transaction(nom: string, mode?: string): Tx }
/** Les écritures n'aboutissent plus, et ne le disent pas : la page est en train de disparaître. */
let muet = false;
/** La prochaine écriture aboutit dans le stockage, sans que la page l'apprenne. */
let inconnue = false;
const idb = (globalThis as unknown as { indexedDB: { open(n: string): { result?: Base; onsuccess?: () => void } } }).indexedDB;
const ouvrir = idb.open.bind(idb);
idb.open = (nom) => {
  const r = ouvrir(nom);
  let base: Base | undefined;
  const transaction = (b: Base) => (n: string, mode?: string): Tx => {
    const reelle = b.transaction(n, mode);
    if (mode !== 'readwrite' || (!muet && !inconnue)) return reelle;
    const ecrit = inconnue;
    inconnue = false;
    const magasin = reelle.objectStore(n);
    return { ...reelle, set oncomplete(_f: unknown) {}, objectStore: () => (ecrit ? magasin : { ...magasin, put: () => undefined, delete: () => undefined }) };
  };
  Object.defineProperty(r, 'result', { configurable: true, get: () => base, set: (b: Base) => void (base = { ...b, transaction: transaction(b) }) });
  return r;
};

const abris = () => Object.keys(localStorage).filter((c) => c.startsWith('tirelire/abri/'));
const laBase = () => new Promise<Base>((fin) => {
  const r = idb.open('tirelire');
  r.onsuccess = () => fin(r.result!);
});
/** Change la marque de l'état enregistré, comme une autre page qui l'a écrit ; sans valeur, l'ôte, comme une version d'avant #593. */
async function marquer(marque?: string): Promise<void> {
  const magasin = (await laBase()).transaction('files', 'readwrite').objectStore('files');
  if (marque) magasin.put(marque, 'marque');
  else magasin.delete('marque');
  await pause();
}
/** Ce que le stockage garde, lu à côté de l'application. */
async function enregistre(): Promise<Record<string, unknown>> {
  const base = await laBase();
  const lire = (cle: string) => new Promise<unknown>((fin) => {
    const r = base.transaction('files').objectStore('files').get(cle) as { result: unknown; onsuccess: () => void };
    r.onsuccess = () => fin(r.result);
  });
  return { fichier: await lire('ledger.sqlite'), instance: await lire('instance.json'), marque: await lire('marque') };
}
/** Le navigateur emporte la page : ses écritures en cours n'aboutissent pas. */
async function mourirPuisRouvrir({ sansAbri = false, evenement = 'beforeunload' } = {}): Promise<void> {
  muet = true;
  window.dispatchEvent(new Event(evenement));
  await pause();
  if (sansAbri) localStorage.clear();
  // Ce que la page ferait encore ensuite n'existe plus.
  (app as unknown as { page: string }).page = 'attente';
  const ouvrirLaSuite = rouvrirLApplication();
  await pause(35);
  muet = false;
  await ouvrirLaSuite;
}
const fermer = (e = 'beforeunload') => window.dispatchEvent(new Event(e, { cancelable: true }));
/** Tape dans un champ, sans le quitter. */
function taper(el: HTMLInputElement, valeur: string): void {
  el.focus();
  el.value = valeur;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const jour = () => projet().settings.periodStartDay;
const cacher = (etat: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: etat });
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(async () => {
  muet = false;
  inconnue = false;
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
});
afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  vi.restoreAllMocks();
});

/** La saisie faite avant de fermer est là à la réouverture. Partagée avec le témoin rouge. */
function verifierSaisie(attendu: number): void {
  expect(jour(), 'la saisie faite juste avant de fermer manque').toBe(attendu);
}

describe('[niveau 0] C4 · #675 · 1, 8 · fermer aussitôt après une saisie', () => {
  it.fails('témoin rouge · une saisie que rien ne met à l’abri quand la page se ferme', async () => {
    // Le constat de l'issue : l'enregistrement part à la fermeture, et le navigateur l'interrompt.
    app.setSetting('periodStartDay', 8);
    await mourirPuisRouvrir({ sansAbri: true });
    verifierSaisie(8);
  });

  it('l’écriture interrompue : la saisie revient, avec l’état de l’instance, puis s’enregistre', async () => {
    app.setSetting('periodStartDay', 8);
    const instance = app.store.instanceState();
    await mourirPuisRouvrir();
    verifierSaisie(8);
    expect(app.store.instanceState()).toEqual(instance);
    expect(abris()).toEqual([]);
    await rouvrirLApplication();
    expect(jour()).toBe(8);
  });

  it('l’écriture a abouti sans que la page l’apprenne, puis une autre saisie est faite', async () => {
    inconnue = true;
    app.setSetting('periodStartDay', 8);
    await pause(500);
    app.setSetting('orderRounding', 777);
    await mourirPuisRouvrir();
    expect(projet().settings).toMatchObject({ periodStartDay: 8, orderRounding: 777 });
  });

  it('une page fermée deux fois de suite, l’abri repris compris', async () => {
    app.setSetting('periodStartDay', 8);
    await mourirPuisRouvrir();
    app.setSetting('orderRounding', 777);
    await mourirPuisRouvrir();
    expect(projet().settings).toMatchObject({ periodStartDay: 8, orderRounding: 777 });
  });

  it('les données d’une version sans marque s’ouvrent, et une saisie s’y met à l’abri', async () => {
    app.setSetting('periodStartDay', 8);
    await app.ecrireMaintenant();
    await marquer();
    await rouvrirLApplication();
    expect(jour()).toBe(8);
    app.setSetting('orderRounding', 777);
    await mourirPuisRouvrir();
    expect(projet().settings).toMatchObject({ periodStartDay: 8, orderRounding: 777 });
  });
});

describe('[niveau 0] C4 · #675 · 2 · le champ qu’on n’a pas quitté', () => {
  /** Chaque champ de ces écrans, tapé et non quitté, écrit ce qu'il aurait écrit en le quittant. */
  it.each(['Comptes', 'Tirelires', 'Flux prévus', 'Catégories'])('%s : fermer écrit comme quitter, champ par champ', async (nom) => {
    const contenu = () => {
      const { settings, ...tables } = projet();
      // Recharger l'exemple donne une autre identité à l'instance (#741) : elle n'est pas un contenu.
      return JSON.stringify([{ ...settings, siteId: '' }, tables]);
    };
    const champs = () => tous<HTMLInputElement>('main input:not([type=checkbox]):not([type=file]):not([type=radio])');
    const saisie = (el: HTMLInputElement) => (el.type === 'date' ? '2026-10-15' : el.type === 'number' ? '3' : /numeric|decimal/.test(el.inputMode || el.getAttribute('inputmode') || '') ? '12,34' : 'Autre nom');
    const resultats: Record<'quitter' | 'fermer', string[]> = { quitter: [], fermer: [] };
    let changes = 0;
    for (const geste of ['quitter', 'fermer'] as const) {
      await app.replaceWith(exampleLedger());
      await rendu();
      await ecran(nom);
      const n = champs().length;
      for (let i = 0; i < n; i++) {
        const el = champs()[i];
        if (!el) break;
        const avant = contenu();
        taper(el, saisie(el));
        if (geste === 'quitter') el.dispatchEvent(new Event('change', { bubbles: true }));
        else fermer();
        // Lu aussitôt : ce qui s'écrirait après la fermeture serait perdu.
        const apres = contenu();
        if (apres !== avant) changes++;
        resultats[geste].push(apres);
        await rendu();
      }
    }
    expect(resultats.fermer).toEqual(resultats.quitter);
    expect(changes).toBeGreaterThan(3);
  });

  it('le numéro d’un compte tapé, la page fermée par un simple `pagehide` : il est là à la réouverture', async () => {
    await ecran('Comptes');
    taper(document.querySelector<HTMLInputElement>('main .principal input[placeholder^="FR76"]')!, 'FR76 0001');
    await mourirPuisRouvrir({ evenement: 'pagehide' });
    expect(projet().accounts.map((a) => a.accountNumber)).toContain('FR76 0001');
  });
});

describe('[niveau 0] C4 · #675 · 4 · la page cachée', () => {
  it('passer en arrière-plan enregistre sans attendre, une saisie faite cachée aussi', async () => {
    app.setSetting('periodStartDay', 8);
    const avant = (await enregistre())['marque'];
    cacher('hidden');
    expect(abris()).toHaveLength(1);
    await pause(60);
    const apres = (await enregistre())['marque'];
    expect(apres).not.toBe(avant);
    expect(abris()).toEqual([]);
    app.setSetting('periodStartDay', 9);
    await pause(60);
    expect((await enregistre())['marque']).not.toBe(apres);
  });
});

describe('[niveau 0] C4 · #675 · 5 · ce qui ne tient pas à l’abri', () => {
  it('fermer demande confirmation tant que l’enregistrement n’est pas fini, puis plus rien', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('plein', 'QuotaExceededError');
    });
    app.setSetting('periodStartDay', 8);
    expect(fermer()).toBe(false);
    await pause(100);
    expect(fermer()).toBe(true);
    await rouvrirLApplication();
    expect(jour()).toBe(8);
  });
});

describe('[niveau 0] C4 · #675 · 6 · rien d’ancien ne revient', () => {
  const gestes = {
    'une page qui a pris la suite': async () => undefined,
    'tout effacer': () => app.eraseAll(),
    'charger l’exemple': () => app.loadExample(),
    'ouvrir un fichier': async () => app.importFile(await app.exportBytes()),
  };
  it.each(Object.entries(gestes))('%s : rien de ce qui était à l’abri ne reste, et un abri resté là ne s’applique plus', async (_nom, geste) => {
    app.setSetting('orderRounding', 777);
    muet = true;
    fermer();
    const [cle] = abris();
    const reste = localStorage.getItem(cle!)!;
    muet = false;
    await rouvrirLApplication();
    app.setSetting('orderRounding', 5);
    await app.ecrireMaintenant();
    await geste();
    expect(abris()).toEqual([]);
    const attendu = JSON.stringify(projet());
    localStorage.setItem(cle!, reste);
    await rouvrirLApplication();
    expect(JSON.stringify(projet())).toBe(attendu);
    expect(abris()).toEqual([]);
  });

  it('fermer au milieu d’un effacement ne ramène pas les données effacées', async () => {
    app.setSetting('orderRounding', 777);
    // Ce que la page aurait laissé à l'abri, fermée à chacun de ces moments.
    const laisses = new Map<string, string>();
    const fait = app.eraseAll();
    for (let i = 0; i < 40; i++) {
      fermer();
      for (const c of abris()) laisses.set(localStorage.getItem(c)!, c);
      await pause(1);
    }
    await fait;
    expect(abris()).toEqual([]);
    expect(laisses.size).toBeGreaterThan(0);
    for (const [abri, cle] of laisses) {
      localStorage.setItem(cle, abri);
      await rouvrirLApplication();
      expect(projet().settings.orderRounding).not.toBe(777);
      expect(abris()).toEqual([]);
    }
  });

  it('une page qui a perdu la main, une saisie non enregistrée comprise, n’écrit rien en se fermant', async () => {
    app.setSetting('periodStartDay', 8);
    await marquer('une autre page');
    await (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain();
    const avant = await enregistre();
    fermer();
    fermer('pagehide');
    await pause(50);
    expect(abris()).toEqual([]);
    expect(await enregistre()).toEqual(avant);
  });
});
