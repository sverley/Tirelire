/**
 * Harnais d'audit de #593, premier fichier : C4, niveaux 0 et 1, au registre. Plusieurs pages du même
 * navigateur, sur le site construit : points 1 à 6, et du point 8 les données déjà enregistrées.
 * Les pages d'un test partagent un contexte, donc leur stockage ; celles de deux tests, non.
 *
 * Trois fichiers, parce que chacun a son environnement ou son niveau : celui-ci, dans le navigateur ;
 * `../une-seule-page-593-harnais.test.ts`, sans navigateur, au registre aussi ; et
 * `../une-seule-page-593-ecran-harnais.test.ts`, de niveau 2, hors registre.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const MESSAGE = 'Tirelire est déjà ouvert ailleurs dans ce navigateur';
const NON_ENREGISTREES = "Vos dernières saisies ici n'ont pas été enregistrées";

let site: Site;
let contexte: BrowserContext;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const texte = (p: Page) => p.evaluate(() => (document.body.textContent ?? '').replace(/\s+/g, ' '));
async function jusqua(p: Page, quoi: string, condition: (t: string) => boolean, delai = 10_000): Promise<void> {
  const fin = Date.now() + delai;
  let vu = '';
  while (Date.now() < fin) {
    vu = await texte(p).catch(() => '');
    if (condition(vu)) return;
    await pause(30);
  }
  throw new Error(`${quoi} n’est pas venu : « ${vu.slice(0, 400)} »`);
}
const ouverte = (p: Page) => jusqua(p, 'l’application', (t) => t.includes('Opérations') && t.includes('Bilan') && !t.includes('Ouverture de la base') && !t.includes(MESSAGE));
const enAttente = (p: Page) => jusqua(p, 'le message', (t) => t.includes(MESSAGE));

async function aller(p: Page, adresse = ''): Promise<Page> {
  await p.goto(site.url + adresse, { waitUntil: 'load' });
  return p;
}
const nouvelle = async (adresse = '') => aller(await contexte.newPage(), adresse);

async function cliquer(p: Page, libelle: string): Promise<void> {
  await p.evaluate((l: string) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(l));
    if (!b) throw new Error(`pas de bouton « ${l} »`);
    b.click();
  }, libelle);
}
const utiliserIci = (p: Page) => cliquer(p, 'Utiliser Tirelire ici');

/** L'écran Comptes : la banque et le numéro du compte principal s'y corrigent sur la ligne, et s'enregistrent aussitôt. */
async function comptes(p: Page): Promise<void> {
  await cliquer(p, 'Plus');
  await jusqua(p, 'Configuration', (t) => t.includes('Comptes'));
  await p.evaluate(() => {
    const b = [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Comptes'));
    if (!b) throw new Error('pas d’entrée Comptes');
    b.click();
  });
  await p.waitForSelector('input[placeholder="Banque"]');
}
type Champ = 'Banque' | 'Numéro';
const selecteur = (c: Champ) => `main .principal input[placeholder^="${c === 'Banque' ? 'Banque' : 'FR76'}"]`;
async function saisir(p: Page, champ: Champ, valeur: string): Promise<void> {
  await p.evaluate(
    (s: string, v: string) => {
      const i = document.querySelector<HTMLInputElement>(s)!;
      i.value = v;
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new Event('change', { bubbles: true }));
    },
    selecteur(champ),
    valeur,
  );
}
/** Ce que l'écran Comptes montre de la banque et du numéro. */
async function lus(p: Page): Promise<[string, string]> {
  await comptes(p);
  return p.evaluate((b: string, n: string) => [document.querySelector<HTMLInputElement>(b)!.value, document.querySelector<HTMLInputElement>(n)!.value], selecteur('Banque'), selecteur('Numéro')) as Promise<[string, string]>;
}
/** Tout ce que le stockage de l'application garde : le fichier, l'instance, la marque. */
const stockage = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<string>((fin) => {
        const o = indexedDB.open('tirelire', 1);
        o.onsuccess = () => {
          const r = o.result.transaction('files').objectStore('files').getAll();
          r.onsuccess = () => fin(r.result.map((v: unknown) => (v instanceof Uint8Array ? v.join() : String(v))).join('|') + JSON.stringify({ ...localStorage }));
        };
      }),
  );
const figer = async (p: Page, etat: 'frozen' | 'active') => {
  const cdp = await p.createCDPSession();
  await cdp.send('Page.setWebLifecycleState', { state: etat });
  await cdp.detach();
};

/** Ce que l'application rouverte montre : tout ce que chaque page avait enregistré. Partagée avec le témoin rouge. */
function verifierRienDePerdu(montre: [string, string], attendu: [string, string]): void {
  expect(montre, 'une saisie enregistrée a disparu quand la main est passée d’une page à l’autre').toEqual(attendu);
}

describe('[niveau 0] C4 · #593 · deux pages du même navigateur ne s’écrasent pas', () => {
  it.fails('témoin rouge · la seconde page qui enregistre efface la saisie de la première', () => {
    // Le constat de l'issue : chaque page réécrit le fichier entier, sans voir qu'il a changé.
    verifierRienDePerdu(['', 'FR76 0001'], ['Banque Alpha', 'FR76 0001']);
  });
});

describe.skipIf(!navigateur)('[niveau 0] C4 · #593 · une seule page à la fois se sert des données', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });
  beforeEach(async () => {
    contexte = await site.chrome.createBrowserContext();
  });
  afterEach(async () => {
    await contexte.close();
  });

  it('1, 2, 3, 6 · le constat rejoué : la seconde page attend, prend la main, montre la saisie faite juste avant ; la première le dit et s’arrête', async () => {
    const a = await nouvelle();
    await ouverte(a);
    await comptes(a);
    const b = await nouvelle();
    await enAttente(b);
    expect(await b.evaluate(() => [...document.querySelectorAll('button, a, input, select, textarea')].map((e) => e.textContent?.trim()))).toEqual(['Utiliser Tirelire ici']);
    const mesure = await b.evaluate(() => {
      const r = document.querySelector('button')!.getBoundingClientRect();
      return { h: r.height, l: r.width };
    });
    expect(Math.min(mesure.h, mesure.l)).toBeGreaterThanOrEqual(44);

    // Prise aussitôt après la saisie : l'enregistrement différé n'a pas encore eu lieu.
    await saisir(a, 'Banque', 'Banque Alpha');
    await utiliserIci(b);
    await ouverte(b);
    await enAttente(a);
    expect(await texte(a)).not.toContain(NON_ENREGISTREES);
    expect((await lus(b))[0]).toBe('Banque Alpha');
    await saisir(b, 'Numéro', 'FR76 0001');

    // Reprendre chez la première : elle relit, et ne ressort pas ce qu'elle montrait.
    await utiliserIci(a);
    await ouverte(a);
    await enAttente(b);
    verifierRienDePerdu(await lus(a), ['Banque Alpha', 'FR76 0001']);
    await a.close();
    await b.close();
    const c = await nouvelle();
    await ouverte(c);
    verifierRienDePerdu(await lus(c), ['Banque Alpha', 'FR76 0001']);
  });

  it('1 · une page en attente n’écrit rien, et ne gêne pas la page active', async () => {
    const a = await nouvelle();
    await ouverte(a);
    await pause(600);
    const avant = await stockage(a);
    const b = await nouvelle();
    await enAttente(b);
    await b.reload();
    await enAttente(b);
    await pause(600);
    expect(await stockage(a)).toBe(avant);
    await comptes(a);
    await saisir(a, 'Banque', 'Banque Alpha');
    await pause(700);
    expect(await stockage(a)).not.toBe(avant);
  });

  it('4, 5 · figée, la page active n’empêche pas la prise en 5 s ; à son réveil elle n’écrit rien, le dit, et dit ses saisies perdues', async () => {
    const a = await nouvelle();
    await ouverte(a);
    await comptes(a);
    await saisir(a, 'Numéro', 'FR76 0001');
    await pause(700);
    await saisir(a, 'Banque', 'Banque figée');
    await figer(a, 'frozen');
    const b = await nouvelle();
    await enAttente(b);
    const debut = Date.now();
    await utiliserIci(b);
    await ouverte(b);
    expect(Date.now() - debut).toBeLessThan(5000);
    expect(await lus(b)).toEqual(['', 'FR76 0001']);
    await saisir(b, 'Banque', 'Banque Alpha');
    await pause(700);
    const avant = await stockage(b);
    await figer(a, 'active');
    await jusqua(a, 'le message', (t) => t.includes(MESSAGE) && t.includes(NON_ENREGISTREES));
    await pause(700);
    expect(await stockage(b)).toBe(avant);
    await b.reload();
    await ouverte(b);
    verifierRienDePerdu(await lus(b), ['Banque Alpha', 'FR76 0001']);
  });

  it('[niveau 1] 5 · rechargée, la page active le reste quand une autre attend ; fermée ou plantée, la suivante s’ouvre sans message', async () => {
    const a = await nouvelle();
    await ouverte(a);
    const b = await nouvelle();
    await enAttente(b);
    for (let i = 0; i < 5; i++) {
      await a.reload();
      await ouverte(a);
      expect(await texte(b)).toContain(MESSAGE);
    }
    await a.close();
    await pause(300);
    expect(await texte(b)).toContain(MESSAGE); // elle ne la prend pas d'elle-même
    const c = await nouvelle();
    await ouverte(c);
    const mort = new Promise((r) => c.once('error', r));
    void c.goto('chrome://crash').catch(() => undefined);
    await mort;
    await ouverte(await nouvelle());
  });

  it('8 · des données enregistrées sans marque, comme par main, s’ouvrent telles quelles ; seule, une page ne voit aucun message', async () => {
    const a = await nouvelle();
    await ouverte(a);
    await comptes(a);
    await saisir(a, 'Banque', 'Banque Alpha');
    await pause(700);
    await a.evaluate(
      () =>
        new Promise<void>((fin) => {
          const o = indexedDB.open('tirelire', 1);
          o.onsuccess = () => {
            const tx = o.result.transaction('files', 'readwrite');
            tx.objectStore('files').delete('marque');
            tx.oncomplete = () => fin();
          };
        }),
    );
    await a.reload();
    await ouverte(a);
    expect((await lus(a))[0]).toBe('Banque Alpha');
    await saisir(a, 'Numéro', 'FR76 0001');
    await pause(700);
    await a.reload();
    await ouverte(a);
    expect(await lus(a)).toEqual(['Banque Alpha', 'FR76 0001']);
  });
});
