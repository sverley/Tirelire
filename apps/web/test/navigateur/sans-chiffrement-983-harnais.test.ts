/**
 * Harnais d'audit de #983, dans le navigateur, hors registre. Se servir de Tirelire sans chiffrement, dans un vrai navigateur, de bout en bout, sur les données de l'exemple (D108) : sans chiffrement,
 * recharger, protéger depuis Réglages, retirer, recharger. Le stockage est en clair, chiffré, puis en clair, et les soldes ne bougent
 * pas. Le reste est dans `../sans-chiffrement-983*harnais.test.ts`, sans navigateur. Données inventées (D84).
 */
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { navigateur, ouvrirLeSite, type Site } from '../harnais';
import { stockageBrut } from './garde';

describe.skipIf(!navigateur)('[niveau 2] #983 · sans chiffrement, dans le navigateur', () => {
  let site: Site;
  let chrome: Browser;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await site?.fermer();
  });

  const vienne = (p: Page, dit: string) => p.waitForFunction((d) => document.body.innerText.replace(/\s+/g, ' ').includes(d), { timeout: 15_000 }, dit);
  /** Presse le bouton dont une ligne se lit ainsi : un onglet a son icône, une ligne du menu sa description. */
  const presser = (p: Page, libelle: string) =>
    p.waitForFunction(
      (l) => {
        const b = [...document.querySelectorAll<HTMLButtonElement>('button')].find((x) => !x.disabled && x.innerText.split('\n').some((ligne) => ligne.trim() === l));
        b?.click();
        return !!b;
      },
      { timeout: 15_000 },
      libelle,
    );
  async function soldes(p: Page): Promise<string> {
    await presser(p, 'Plus');
    await presser(p, 'Comptes');
    await p.waitForFunction(() => document.querySelector('main h1')?.textContent === 'Comptes', { timeout: 15_000 });
    return p.$eval('main', (e) => (e as HTMLElement).innerText);
  }
  async function reglages(p: Page): Promise<void> {
    await presser(p, 'Plus');
    await presser(p, 'Réglages');
    await p.waitForSelector('[data-reglage="protection"]');
  }
  /** Ce qui se lit du stockage : les noms de ses entrées, et si la base du jeu s'y lit telle quelle. */
  async function stockage(p: Page): Promise<{ profils: number; hors: string[]; lisibles: number }> {
    const { base, local } = await stockageBrut(p);
    const cles = [...base.keys(), ...Object.keys(local)].map(String);
    return {
      profils: cles.filter((c) => c.includes('profil/')).length,
      hors: [...base.keys()].map(String).filter((c) => !/^(profil|efface)\//.test(c)),
      lisibles: [...base.values()].filter((v) => v instanceof Uint8Array && Buffer.from(v.subarray(0, 15)).toString() === 'SQLite format 3').length,
    };
  }

  it('2, 9, 10 · sans chiffrement, l’exemple, recharger, protéger, retirer, recharger : en clair, chiffré, en clair, et les mêmes soldes', async () => {
    const p = await chrome.newPage();
    await p.setViewport({ width: 375, height: 812 });
    // L'appareil qui garde les passkeys : il se laisse déverrouiller, et rend le secret.
    const cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
    });
    await p.goto(site.url, { waitUntil: 'load' });
    await presser(p, 'Continuer sans chiffrement…');
    await presser(p, 'Ouvrir sans chiffrement');
    await presser(p, "Charger l'exemple");
    // L'exemple se lit d'abord à sa date ; rechargée, l'application lit à celle du jour.
    await p.waitForFunction(() => {
      const b = [...document.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.innerText.startsWith('Revenir à'));
      b?.click();
      return !!b;
    });
    const avant = await soldes(p);
    expect(avant).toMatch(/\d,\d\d\s€/);
    const enClair = { profils: 0, hors: expect.arrayContaining(['ledger.sqlite', 'sans-chiffrement']) as unknown as string[], lisibles: 1 };
    await p.waitForFunction(() => !document.body.innerText.includes('Enregistrement…'));
    await p.reload({ waitUntil: 'load' });
    expect(await soldes(p)).toBe(avant);
    expect(await stockage(p)).toEqual(enClair);

    await reglages(p);
    await presser(p, 'Chiffrer mes données…');
    await vienne(p, 'Protégez Tirelire sur cet appareil');
    await presser(p, 'Créer ma passkey');
    await p.waitForSelector('main .code');
    await presser(p, 'J’ai gardé ce code');
    await presser(p, 'Protéger mes données');
    await vienne(p, 'Cet appareil est protégé.');
    expect(await soldes(p)).toBe(avant);
    expect(await stockage(p)).toEqual({ profils: expect.any(Number) as unknown as number, hors: [], lisibles: 0 });

    await reglages(p);
    await presser(p, 'Retirer le chiffrement…');
    await presser(p, 'Continuer');
    await vienne(p, 'Le chiffrement est retiré de cet appareil.');
    expect(await soldes(p)).toBe(avant);
    await p.reload({ waitUntil: 'load' });
    expect(await soldes(p)).toBe(avant);
    expect(await stockage(p)).toEqual(enClair);
  }, 120_000);
});
