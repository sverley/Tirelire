// @vitest-environment jsdom
/**
 * #675 · fermer ne perd aucune saisie, sans navigateur : la page disparaît sans que ses écritures en cours
 * aboutissent (`mourir`), et l'application se rouvre sur ce que le stockage garde. Ce qu'un vrai navigateur
 * interrompt est dans `navigateur/fermer-sans-perdre-675.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { allerA, app, cliquer, ecran, ouvrirLApplication, pause, projet, rendu, rouvrirLApplication, t, tous } from './ecran';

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
/** Ce que le stockage garde, lu à côté de l'application. */
async function enregistre(): Promise<Record<string, unknown>> {
  const base = await new Promise<Base>((fin) => {
    const r = idb.open('tirelire');
    r.onsuccess = () => fin(r.result!);
  });
  const lire = (cle: string) => new Promise<unknown>((fin) => {
    const r = base.transaction('files').objectStore('files').get(cle) as { result: unknown; onsuccess: () => void };
    r.onsuccess = () => fin(r.result);
  });
  return { fichier: await lire('ledger.sqlite'), instance: await lire('instance.json'), marque: await lire('marque') };
}
/** Le navigateur emporte la page : ses écritures en cours n'aboutissent pas. */
async function mourirPuisRouvrir(): Promise<void> {
  muet = true;
  window.dispatchEvent(new Event('beforeunload'));
  await pause();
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

describe('[niveau 4] #675 · 1, 8 · fermer aussitôt après une saisie', () => {
  it('l’écriture interrompue : la saisie revient, avec l’état de l’instance, puis s’enregistre', async () => {
    app.setSetting('periodStartDay', 8);
    const instance = app.store.instanceState();
    await mourirPuisRouvrir();
    expect(jour()).toBe(8);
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
    const base = await new Promise<Base>((fin) => { const r = idb.open('tirelire'); r.onsuccess = () => fin(r.result!); });
    base.transaction('files', 'readwrite').objectStore('files').delete('marque');
    await pause();
    await rouvrirLApplication();
    expect(jour()).toBe(8);
    app.setSetting('orderRounding', 777);
    await mourirPuisRouvrir();
    expect(projet().settings).toMatchObject({ periodStartDay: 8, orderRounding: 777 });
  });

  it('sans rien à enregistrer, ou enregistré, fermer ne laisse rien dans le navigateur et ne demande rien', async () => {
    expect(fermer()).toBe(true);
    app.setSetting('periodStartDay', 8);
    expect(fermer()).toBe(true);
    expect(abris()).toHaveLength(1);
    await pause(600);
    expect(abris()).toEqual([]);
  });
});

describe('[niveau 4] #675 · 2, 3 · le champ qu’on n’a pas quitté', () => {
  /** Chaque champ de ces écrans, tapé et non quitté, écrit ce qu'il aurait écrit en le quittant. */
  it.each(['Comptes', 'Tirelires', 'Flux prévus', 'Catégories'])('%s : fermer écrit comme quitter, champ par champ', async (nom) => {
    const contenu = () => {
      const { settings, ...tables } = projet();
      return JSON.stringify([settings, tables]);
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
        await rendu();
        if (contenu() !== avant) changes++;
        resultats[geste].push(contenu());
      }
    }
    expect(resultats.fermer).toEqual(resultats.quitter);
    expect(changes).toBeGreaterThan(3);
  });

  it('le numéro d’un compte tapé, la page fermée par un simple `pagehide` : il est là à la réouverture', async () => {
    await ecran('Comptes');
    taper(document.querySelector<HTMLInputElement>('main .principal input[placeholder^="FR76"]')!, 'FR76 0001');
    fermer('pagehide');
    await mourirPuisRouvrir();
    expect(projet().accounts.map((a) => a.accountNumber)).toContain('FR76 0001');
  });

  it('un formulaire qui attend « Enregistrer » n’est pas enregistré, ni une valeur refusée', async () => {
    await ecran('Réglages');
    const champ = tous<HTMLInputElement>('main input[type=number]')[0]!;
    taper(champ, '12');
    const avant = jour();
    expect(fermer()).toBe(true);
    expect(jour()).toBe(avant);
    await ecran('Comptes');
    const nomDuCompte = document.querySelector<HTMLInputElement>('main .principal input')!;
    const nomAvant = projet().accounts.map((a) => a.name);
    taper(nomDuCompte, ' ');
    fermer();
    expect(projet().accounts.map((a) => a.name)).toEqual(nomAvant);
  });

  it('un champ de l’assistant va dans son brouillon, pas dans le projet', async () => {
    await allerA('Plan');
    await cliquer('Construire mon budget');
    await cliquer('Commencer');
    const avant = JSON.stringify(projet());
    const champ = tous<HTMLInputElement>('main input').find((i) => i.placeholder.startsWith('Banque'))!;
    taper(champ, 'Banque Brouillon');
    fermer();
    expect(JSON.stringify(projet())).toBe(avant);
    expect(JSON.stringify(app.assistantLedger.accounts)).toContain('Banque Brouillon');
    expect(abris()).toEqual([]);
  });
});

describe('[niveau 4] #675 · 4 · la page cachée', () => {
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

describe('[niveau 4] #675 · 5 · ce qui ne tient pas à l’abri', () => {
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

  it('un gros import : la confirmation, puis plus rien une fois enregistré', async () => {
    const modele = exampleLedger().operations[0]!;
    app.applyPatch({ operations: Array.from({ length: 40_000 }, (_, i) => ({ ...modele, id: `op-${i}`, label: `Achat inventé ${i}` })), subOperations: [] });
    expect(fermer()).toBe(false);
    await app.ecrireMaintenant();
    expect(fermer()).toBe(true);
    app.setSetting('periodStartDay', 8);
    expect(fermer(), 'une saisie ordinaire, même dans ce gros fichier').toBe(true);
    await rouvrirLApplication();
    expect(projet().operations).toHaveLength(40_000);
  });
});

describe('[niveau 4] #675 · 6 · rien d’ancien ne revient', () => {
  const gestes = {
    'tout effacer': () => app.eraseAll(),
    'charger l’exemple': () => app.loadExample(),
    'ouvrir un fichier': async () => app.importFile(await app.exportBytes()),
  };
  it.each(Object.entries(gestes))('%s : ce qui était à l’abri s’efface, et un abri resté là ne s’applique plus', async (_nom, geste) => {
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
    await app.ecrireMaintenant();
    const fait = app.eraseAll();
    for (let i = 0; i < 40; i++) {
      fermer();
      await pause(1);
    }
    await fait;
    expect(abris()).toEqual([]);
    await rouvrirLApplication();
    expect(projet().settings.orderRounding).not.toBe(777);
  });

  it('une page qui a perdu la main n’écrit rien en se fermant', async () => {
    app.setSetting('periodStartDay', 8);
    await (app as unknown as { perdreLaMain(): Promise<void> }).perdreLaMain();
    const avant = await enregistre();
    fermer();
    fermer('pagehide');
    await pause(50);
    expect(abris()).toEqual([]);
    expect(await enregistre()).toEqual(avant);
  });
});

describe('[niveau 4] #675 · 9 · la taille de l’abri', () => {
  it('une saisie dans un gros fichier tient en peu de place, et vite', async () => {
    const l = exampleLedger();
    const modele = l.operations[0]!;
    l.operations = Array.from({ length: 12_000 }, (_, i) => ({ ...modele, id: `op-${i}`, label: `Achat inventé ${i}` }));
    l.subOperations = [];
    await app.replaceWith(l);
    app.setSetting('periodStartDay', 8);
    const debut = performance.now();
    expect(fermer()).toBe(true);
    const duree = performance.now() - debut;
    const [cle] = abris();
    const taille = localStorage.getItem(cle!)!.length;
    console.info(`fichier ${app.store.export().length} octets, abri ${taille} caractères, ${Math.round(duree)} ms`);
    expect(taille).toBeLessThan(300_000);
    expect(duree).toBeLessThan(2000);
    expect(t(document.querySelector('.refus-enregistrement'))).toBe('');
  });
});
