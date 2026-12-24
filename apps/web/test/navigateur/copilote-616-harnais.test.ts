/**
 * Harnais d'audit de #616, dans le navigateur (tests du codeur), pour ce que lui seul montre : le bouton qui ne prend la place de
 * rien (point 1), une proposition de plusieurs lignes lisible à 375 px (points 14 et 15), et un aller complet face
 * à un service d'essai local, d'une autre origine — message, lecture, proposition, validation.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, ouvrirLeSite, ouvrirLExemple, type Site } from '../harnais.js';

let site: Site;
let service: Server;
let base: string;
let reponses: Array<{ content?: string; appels?: Array<[string, unknown]> }> = [];
const recus: Array<{ messages: Array<{ role: string; content: string }> }> = [];

beforeAll(async () => {
  if (!navigateur) return;
  site = await ouvrirLeSite();
  service = createServer((req, res) => {
    let corps = '';
    req.on('data', (d) => (corps += d));
    req.on('end', () => {
      res.setHeader('access-control-allow-origin', '*');
      res.setHeader('access-control-allow-headers', 'content-type, authorization');
      if (req.method === 'OPTIONS') return void res.writeHead(204).end();
      recus.push(JSON.parse(corps) as (typeof recus)[number]);
      const r = reponses.shift() ?? { content: 'Bien.' };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: r.content ?? null, ...(r.appels ? { tool_calls: r.appels.map(([name, args], i) => ({ id: `a${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } : {}) } }] }));
    });
  });
  await new Promise<void>((f) => service.listen(0, '127.0.0.1', f));
  base = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
  service?.closeAllConnections();
  service?.close();
  await site?.fermer();
});

const attendre = (page: Page, texte: string) => page.waitForFunction((x) => document.querySelector('main')!.textContent!.includes(x), { timeout: 20_000 }, texte).catch(async () => {
  throw new Error(`« ${texte} » n’est pas venu : ${await page.evaluate(() => document.querySelector('main')!.textContent!.slice(-1500))}`);
});

async function avecUnCopilote(): Promise<Page> {
  const page = await ouvrirLExemple(site);
  await allerÀ(page, 'Plus');
  await cliquer(page, 'Copilote');
  await page.type('main input', `${base}/v1`);
  await cliquer(page, 'Enregistrer');
  await attendre(page, 'Réglage enregistré.');
  await cliquer(page, 'Accepter d');
  await attendre(page, 'Votre accord est enregistré.');
  return page;
}

/** Où est chaque élément de l'en-tête et de la barre du bas, et ce qui se trouve en son centre. */
const barres = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.topbar .back, .topbar .brand, .topbar label, .topbar input, .tabbar button')].map((e) => {
      const r = e.getBoundingClientRect();
      const dessus = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { r: [r.left, r.top, r.width, r.height].map(Math.round), libre: !!dessus && (e.contains(dessus) || dessus.contains(e)) };
    }),
  );
const deborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

describe.skipIf(!navigateur)('[niveau 2] #616 · dans le navigateur', () => {
  it('[niveau 3] 1. à 375 px et à l’ordinateur, le bouton ne cache ni ne repousse rien des deux barres, et rien ne finit dessous', async () => {
    const page = await avecUnCopilote();
    for (const vue of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
      await page.setViewport(vue);
      // Quitter le mode mobile recharge la page : un toucher fait avant que l'application soit ouverte se perd.
      await page.waitForSelector('.ouvrir-copilote, main textarea');
      await allerÀ(page, 'Plus');
      await cliquer(page, 'Réglages');
      const avec = await barres(page);
      expect(avec.length).toBe(9);
      expect(avec.filter((x) => !x.libre)).toEqual([]);
      const dessous = await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const b = document.querySelector('.ouvrir-copilote')!.getBoundingClientRect();
        const m = [...document.querySelectorAll('main .btn')].at(-1)!.getBoundingClientRect();
        return { bouton: b.top, dernier: m.bottom, hauteur: b.height };
      });
      expect(dessous.dernier).toBeLessThanOrEqual(dessous.bouton);
      expect(dessous.hauteur).toBeGreaterThanOrEqual(44);
      await page.addStyleTag({ content: '.ouvrir-copilote { display: none !important; }' });
      expect(await barres(page)).toEqual(avec);
      await page.evaluate(() => [...document.querySelectorAll('style')].at(-1)!.remove());
      await page.click('.ouvrir-copilote');
      await attendre(page, 'Demandez-lui, par exemple');
      expect(await deborde(page)).toBeLessThanOrEqual(0);
    }
    await page.close();
  }, 90_000);

  it('14, 15. un aller complet à 375 px : message, lecture, proposition de plusieurs lignes, validation, et l’écran la montre', async () => {
    const page = await avecUnCopilote();
    await page.setViewport({ width: 375, height: 667, isMobile: true, hasTouch: true });
    await page.click('.ouvrir-copilote');
    await attendre(page, 'Demandez-lui, par exemple');
    recus.length = 0;
    reponses = [
      { appels: [['commande', { commande: 'comptes' }]] },
      { appels: [['commande', { commande: 'ajouter-tirelire', arguments: ['--nom', 'Vacances à la montagne en hiver', '--genre', 'budget', '--montant', '12000'] }]] },
      { content: 'Je vous propose cette tirelire.' },
    ];
    await page.type('main textarea', 'Ajoute une tirelire');
    await cliquer(page, 'Envoyer');
    await attendre(page, 'Je vous propose cette tirelire.');
    const p = await page.evaluate(() => {
      const carte = document.querySelector('[data-proposition]')!;
      const boutons = [...carte.querySelectorAll('.actions button')] as HTMLElement[];
      boutons[0]!.scrollIntoView({ block: 'center' });
      return {
        texte: carte.textContent!,
        lignes: carte.querySelectorAll('li').length,
        atteints: boutons.map((b) => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && r.height >= 44; }),
      };
    });
    expect(p.lignes, p.texte).toBeGreaterThan(1);
    expect(p.atteints).toEqual([true, true]);
    expect(await deborde(page)).toBeLessThanOrEqual(0);
    expect(recus).toHaveLength(3);
    expect(recus[1]!.messages.at(-1)!.role).toBe('tool');
    await cliquer(page, 'Valider');
    await attendre(page, 'Proposition écrite');
    expect(recus).toHaveLength(3);
    await allerÀ(page, 'Plus');
    await cliquer(page, 'Tirelires');
    // L'écran Tirelires montre chaque nom dans son champ.
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLInputElement>('main input.nom')].some((i) => i.value === 'Vacances à la montagne en hiver'), { timeout: 20_000 });
    await page.close();
  }, 90_000);
});
