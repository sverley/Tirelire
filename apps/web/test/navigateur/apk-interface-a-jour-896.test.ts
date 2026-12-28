/**
 * Harnais d'audit de #896, composé parmi les tests du codeur : l'APK mis à jour montre son interface dès le
 * premier lancement. Hors registre : l'issue n'y demande aucune ligne ; chaque suite marque son niveau (D83).
 *
 * Ici, les points 1 à 5 du « Fait quand », qui n'existent que dans un navigateur. Le point 7 est à
 * `../apk-contenu-896-harnais.test.ts`, le point 6 à `version-affichee.test.ts`.
 *
 * Niveau 0 : ce qui était enregistré, ou saisi juste avant le remplacement, ne se perd pas (C4, C5).
 * Niveau 1 : mettre à jour ne demande aucun geste (C1), et l'application reste utilisable ensuite.
 *
 * Les contenus : celui de l'APK est construit avec l'environnement que le job `android` de `ci.yml` donne à
 * `pnpm build` ; celui d'avant, sans rien, comme les APK déjà publiés : son service worker est celui du site,
 * qui installe une nouvelle version et la fait attendre. Une mise à jour : le navigateur se ferme, le
 * contenu servi à la même adresse change, et le navigateur se rouvre sur le même profil.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
// @ts-ignore — module JavaScript sans déclaration de types
import { interpoler, jobs, étapes } from '../../../../packages/gardes/workflow-a-blanc.mjs';
import { allerÀ, cliquer, codeDe, navigateur, ouvrirParLeCode, RACINE, retenirLeCode } from '../harnais.js';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const NUMERO = 'main .principal input[placeholder^="FR76"]';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** L'environnement que le job `android` donne à `pnpm build`, pour une version forcée de ce nom. */
function environnementDeLApk(version: string): Record<string, string> {
  const yaml = readFileSync(join(RACINE, '../../.github/workflows/ci.yml'), 'utf8');
  const construire = (étapes(jobs(yaml).get('android').lignes) as { lignes: string[] }[]).filter((é) => /run: pnpm build\s*$/.test(é.lignes[0]!));
  expect(construire).toHaveLength(1);
  const env: Record<string, string> = {};
  for (const l of construire[0]!.lignes) {
    const m = l.match(/^ {10}([A-Z_]+): (.*)$/);
    if (m) env[m[1]!] = interpoler(m[2]!, { needs: { prealables: { outputs: { version_forcee: version } } } });
  }
  return env;
}

let essai: string;
let chrome: Browser | undefined;
let serveur: Server;
let url: string;
/** Le contenu installé : le dossier que l'adresse sert. */
let installé: string;
/** Tant qu'elle tient, `sw.js` n'est pas rendu : l'ancienne interface reste le temps d'une saisie. */
let retenue: Promise<void> | undefined;

async function construire(nom: string, env: Record<string, string>): Promise<string> {
  const sortie = join(essai, nom);
  const { TIRELIRE_APK: _a, TIRELIRE_BASE: _b, TIRELIRE_VERSION: _v, NODE_ENV: _n, VITEST: _t, ...poste } = process.env;
  await promisify(execFile)('pnpm', ['exec', 'vite', 'build', '--outDir', sortie], { cwd: RACINE, env: { ...poste, ...env } });
  return sortie;
}

const AVANT = 'v1.0';
const AVANT_SUIVANTE = 'v1.1';
const APK1 = 'v2.0-aaaaaaa';
const APK2 = 'v3.0-bbbbbbb';
const contenus: Record<string, string> = {};

/** Une ouverture de l'application, et tout ce que la page a chargé et montré depuis. */
interface Ouverture {
  page: Page;
  chargements: number;
  dialogues: string[];
  /** Les phrases qui n'ont pas à paraître dans l'interface d'un APK, vues à n'importe quel moment. */
  vues: () => Promise<string[]>;
}
/** Le code de secours de l'appareil, d'un lancement à l'autre. */
let code: string | undefined;
async function lancer(version: string): Promise<Ouverture> {
  await chrome?.close();
  installé = contenus[version]!;
  chrome = ouvrirParLeCode(await puppeteer.launch({ executablePath: navigateur!, headless: true, userDataDir: join(essai, 'profil'), args: ['--no-sandbox', '--disable-dev-shm-usage'] }));
  const page = await chrome.newPage();
  await page.setViewport({ width: 375, height: 812 });
  const o: Ouverture = { page, chargements: 0, dialogues: [], vues: () => page.evaluate(() => (window as unknown as { vues: string[] }).vues) };
  page.on('load', () => o.chargements++);
  page.on('dialog', (d) => {
    o.dialogues.push(d.message());
    void d.accept();
  });
  await page.evaluateOnNewDocument(() => {
    const vues: string[] = [];
    (window as unknown as { vues: string[] }).vues = vues;
    new MutationObserver(() => {
      const t = document.body?.textContent ?? '';
      for (const p of ['nouvelle version', 'mise à jour', 'déjà ouvert ailleurs']) if (t.includes(p) && !vues.includes(p)) vues.push(p);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  if (code) retenirLeCode(page, url, code);
  await page.goto(url, { waitUntil: 'load' });
  code = codeDe(page);
  return o;
}
const prête = (p: Page) => p.waitForFunction(() => !!document.querySelector('.tabbar button') && !document.body.textContent?.includes('Ouverture de la base'), { timeout: 10_000 });
/** La version que l'application dit dans Plus. */
async function versionDite(p: Page): Promise<string> {
  await prête(p);
  await allerÀ(p, 'Plus');
  return p.evaluate(() => [...document.querySelectorAll('main p')].map((x) => x.textContent ?? '').find((t) => /^Tirelire v/.test(t)) ?? '');
}
/** Les scripts de la page viennent-ils du contenu installé ? */
const exécute = (p: Page, version: string) =>
  p.evaluate(() => [...document.scripts].map((s) => new URL(s.src).pathname)).then((s) => s.length > 0 && s.every((x) => readFileSync(join(contenus[version]!, 'index.html'), 'utf8').includes(x))).catch(() => false);
/** Attend, sans aucun geste, que la page exécute cette version ; au plus 10 s après l'ouverture. */
async function devient(p: Page, version: string): Promise<void> {
  const fin = Date.now() + 10_000;
  while (!(await exécute(p, version))) {
    if (Date.now() > fin) throw new Error(`10 s après l'ouverture, la page n'exécute pas ${version}`);
    await pause(50);
  }
  await prête(p);
}
const restes = (p: Page) => p.evaluate(async () => ({ serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length, contrôlée: !!navigator.serviceWorker.controller, caches: await caches.keys() }));
const RIEN = { serviceWorkers: 0, contrôlée: false, caches: [] };

/** Tout ce que l'appareil garde à cette adresse : le stockage synchrone et chaque base, octet par octet. */
const données = (p: Page) =>
  p.evaluate(async () => {
    const attendre = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => ko(r.error))));
    const texte = (v: unknown): unknown => {
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (v instanceof Uint8Array) return `${v.length} octets : ${v.reduce((h, x) => (Math.imul(h, 31) + x) | 0, 7)}`;
      if (Array.isArray(v)) return v.map(texte);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, texte(x)]));
      return v;
    };
    const tout: Record<string, unknown> = { local: { ...localStorage } };
    for (const { name } of await indexedDB.databases()) {
      const db = await attendre(indexedDB.open(name!));
      for (const s of db.objectStoreNames) {
        const magasin = db.transaction(s).objectStore(s);
        const [clés, valeurs] = await Promise.all([attendre(magasin.getAllKeys()), attendre(magasin.getAll())]);
        clés.forEach((c, i) => (tout[`${name}/${s}/${String(c)}`] = texte(valeurs[i])));
      }
      db.close();
    }
    return tout;
  });

async function remplir(p: Page, début: string, valeur: string): Promise<void> {
  await p.evaluate(
    (d: string, v: string) => {
      const i = [...document.querySelectorAll('label')].find((l) => l.textContent?.trim().startsWith(d))!.querySelector('input')!;
      i.value = v;
      i.dispatchEvent(new Event('input', { bubbles: true }));
    },
    début,
    valeur,
  );
}
async function auxComptes(p: Page): Promise<void> {
  await prête(p);
  await allerÀ(p, 'Plus');
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Comptes'))!.click());
  await p.waitForSelector(NUMERO);
}
const nomDuJeu = (p: Page) => p.evaluate(() => document.querySelector('.topbar .jeu')?.textContent ?? '');

/** La version d'avant, en service : l'exemple dans un jeu, un second jeu ouvert, le service worker aux commandes. */
async function enServiceAvant(): Promise<Record<string, unknown>> {
  const { page: p } = await lancer(AVANT);
  await prête(p);
  await cliquer(p, "Charger l'exemple");
  await p.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'));
  await allerÀ(p, 'Plus');
  await cliquer(p, 'Jeux de données');
  await cliquer(p, 'Créer un jeu de données');
  await remplir(p, 'Nom du jeu ouvert', 'Foyer');
  await remplir(p, 'Nom du nouveau jeu', 'Vacances');
  await cliquer(p, 'Créer un jeu vide');
  await p.waitForFunction(() => document.querySelector('.topbar .jeu')?.textContent === 'Vacances');
  await p.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
  await p.reload({ waitUntil: 'load' });
  await prête(p);
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  await pause(1500); // ce qui s'enregistre de soi-même l'est
  return données(p);
}

describe.skipIf(!navigateur)('#896 · l’APK mis à jour montre son interface', () => {
  beforeAll(async () => {
    essai = mkdtempSync(join(tmpdir(), 'tirelire-896-'));
    contenus[AVANT] = await construire('avant', { TIRELIRE_VERSION: AVANT });
    contenus[AVANT_SUIVANTE] = await construire('avant-suivante', { TIRELIRE_VERSION: AVANT_SUIVANTE });
    for (const v of [APK1, APK2]) contenus[v] = await construire(v, environnementDeLApk(v));
    serveur = createServer(async (q, r) => {
      const chemin = new URL(q.url!, 'http://x').pathname;
      const fichier = join(installé, chemin === '/' ? 'index.html' : chemin);
      if (chemin === '/sw.js') await retenue;
      if (!existsSync(fichier)) return void r.writeHead(404).end();
      r.writeHead(200, { 'content-type': TYPES[extname(fichier)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(readFileSync(fichier));
    });
    await new Promise<void>((fin) => serveur.listen(0, '127.0.0.1', fin));
    url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/`;
  }, 300_000);
  afterAll(() => {
    serveur?.close();
    rmSync(essai, { recursive: true, force: true, maxRetries: 5 });
  });
  beforeEach(() => rmSync(join(essai, 'profil'), { recursive: true, force: true, maxRetries: 5 }));
  afterEach(async () => {
    await chrome?.close();
    chrome = undefined;
    retenue = undefined;
  });

  describe('[niveau 1] C1 · la mise à jour se montre sans geste, une fois', () => {
    it('témoin · un contenu construit comme avant laisse l’ancienne interface au premier lancement', async () => {
      await enServiceAvant();
      const o = await lancer(AVANT_SUIVANTE);
      await expect(devient(o.page, AVANT_SUIVANTE)).rejects.toThrow("n'exécute pas");
      expect(await versionDite(o.page)).toBe(`Tirelire ${AVANT}`);
    });

    it('1, 2 et 4 · venant d’une version d’avant : la nouvelle interface, seule, une fois ; puis d’emblée', async () => {
      await enServiceAvant();
      const o = await lancer(APK1);
      expect(await exécute(o.page, AVANT), 'l’ancien service worker sert d’abord l’ancienne interface').toBe(true);
      await devient(o.page, APK1);
      await pause(5000);
      expect(o.chargements, 'l’ancienne interface, puis la nouvelle, une fois').toBe(2);
      expect(await o.vues()).toEqual([]);
      expect(o.dialogues).toEqual([]);
      expect(await restes(o.page)).toEqual(RIEN);
      expect(await versionDite(o.page)).toBe(`Tirelire ${APK1} (version forcée)`);
      expect(await nomDuJeu(o.page)).toBe('Vacances');

      const suivante = await lancer(APK2);
      expect(await exécute(suivante.page, APK2), 'l’interface d’avant paraît encore').toBe(true);
      expect(await versionDite(suivante.page)).toBe(`Tirelire ${APK2} (version forcée)`);
      await pause(3000);
      expect(suivante.chargements).toBe(1);
      expect(await suivante.vues()).toEqual([]);
      expect(await restes(suivante.page)).toEqual(RIEN);
    });

    it('5 · installation neuve : elle s’ouvre et fonctionne, sans service worker ni annonce', async () => {
      const o = await lancer(APK1);
      await prête(o.page);
      await cliquer(o.page, "Charger l'exemple");
      await o.page.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'));
      await pause(3000);
      expect(await restes(o.page)).toEqual(RIEN);
      expect(o.chargements).toBe(1);
      expect(await o.vues()).toEqual([]);
      // Revenir dans l'application, une version plus récente installée entre-temps : rien ne s'annonce.
      installé = contenus[APK2]!;
      await o.page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await pause(2000);
      expect(await o.vues()).toEqual([]);
      expect(await restes(o.page)).toEqual(RIEN);
    });
  });

  describe('[niveau 0] 3 · les données restent (C4, C5)', () => {
    it('tout ce que la version d’avant avait enregistré est là, à l’octet près, après une mise à jour, puis une autre', async () => {
      const gardées = await enServiceAvant();
      expect(Object.keys(gardées).length).toBeGreaterThan(3);
      const o = await lancer(APK1);
      expect(await exécute(o.page, AVANT), 'l’ancien service worker sert d’abord l’ancienne interface').toBe(true);
      await devient(o.page, APK1);
      expect(await données(o.page)).toEqual(gardées);
      const suivante = await lancer(APK2);
      await prête(suivante.page);
      expect(await données(suivante.page)).toEqual(gardées);
    });

    it.each([true, false])('une saisie faite dans l’ancienne interface juste avant son remplacement se retrouve, champ quitté : %s', async (quitté) => {
      await enServiceAvant();
      let rendre!: () => void;
      retenue = new Promise((fin) => (rendre = fin));
      const o = await lancer(APK1);
      await auxComptes(o.page);
      await o.page.click(NUMERO, { count: 3 });
      await pause(4000); // le remplacement n'attend plus que `sw.js`
      await o.page.keyboard.type('FR76 0896');
      if (quitté) await o.page.keyboard.press('Tab');
      expect(await exécute(o.page, AVANT), 'la saisie s’est faite après le remplacement').toBe(true);
      rendre();
      await devient(o.page, APK1);
      await auxComptes(o.page);
      expect(await o.page.$eval(NUMERO, (i) => (i as HTMLInputElement).value)).toBe('FR76 0896');
      expect(o.dialogues).toEqual([]);
    });
  });
});
