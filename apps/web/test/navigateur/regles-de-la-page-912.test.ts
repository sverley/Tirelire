/**
 * #912, points 1, 2, 4, 5 et 6 dans le navigateur : les règles de la page (`index.html`) et les en-têtes du serveur, lus de
 * `apps/hebergement/serveur/.htaccess`, refusent ce qui n'est pas l'application, et ne lui refusent rien.
 * Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { build } from 'vite';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
// @ts-ignore — module JavaScript sans déclaration de types
import { demarrerServeurNode } from '../../../../packages/gardes/serveur-d-essai.mjs';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLExemple, RACINE, siteDuLancement, type Site } from '../harnais.js';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const ENTETES = Object.fromEntries([...readFileSync(resolve(RACINE, '../hebergement/serveur/.htaccess'), 'utf8').matchAll(/^\s*Header always set (\S+) "(.*)"$/gm)].map((m) => [m[1]!, m[2]!]));
const pause = (ms: number) => new Promise((f) => setTimeout(f, ms));

let essai: string;
let chrome: Browser;
const serveurs: Server[] = [];
/** Le dossier que sert chaque site, et s'il dit les en-têtes : l'un et l'autre changent quand le site se met à jour. */
interface Servi { url: string; dossier: string; entetes: boolean; recus: string[] }

async function servir(dossier: string, entetes: boolean): Promise<Servi> {
  const servi: Servi = { url: '', dossier, entetes, recus: [] };
  const s = createServer((q, r) => {
    const chemin = new URL(q.url!, 'http://x').pathname;
    servi.recus.push(chemin);
    const nom = chemin === '/' ? 'index.html' : chemin.slice(1);
    let corps: Buffer;
    try {
      corps = readFileSync(join(servi.dossier, nom));
    } catch {
      return void r.writeHead(404).end();
    }
    r.writeHead(200, { ...(servi.entetes ? ENTETES : {}), 'content-type': TYPES[extname(nom)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'access-control-allow-origin': '*' }).end(corps);
  });
  await new Promise<void>((f) => s.listen(0, '127.0.0.1', f));
  serveurs.push(s);
  servi.url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
  return servi;
}
const site = (s: Servi): Site => ({ url: s.url, chrome, fermer: async () => undefined });

/** Ce que la page dit dans sa console, erreurs et avertissements : tout refus d'une règle s'y écrit. */
function ecouter(page: Page): string[] {
  const dits: string[] = [];
  page.on('console', (m) => { if (/^(error|warn)/.test(m.type())) dits.push(m.text()); });
  page.on('pageerror', (e) => dits.push(String(e)));
  return dits;
}
async function presser(page: Page, texte: string) {
  await page.waitForFunction((t: string) => [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === t && !b.disabled), { timeout: 15_000 }, texte);
  await page.evaluate((t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t)!.click(), texte);
}
const lire = async (page: Page, libelle: string) => {
  await page.waitForFunction((l: string) => [...document.querySelectorAll('label')].some((x) => x.textContent?.includes(l)), { timeout: 15_000 }, libelle);
  return page.evaluate((l: string) => [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))!.querySelector('textarea')!.value, libelle);
};
const remplir = (page: Page, libelle: string, texte: string) =>
  page.evaluate((l: string, v: string) => {
    const c = [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))!.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input')!;
    c.value = v;
    c.dispatchEvent(new Event('input', { bubbles: true }));
  }, libelle, texte);
const montre = (page: Page, texte: string) => page.waitForFunction((t: string) => document.body.innerText.includes(t), { timeout: 30_000 }, texte);
async function synchronisation(page: Page) {
  await allerÀ(page, 'Plus');
  await cliquer(page, 'Synchronisation');
}
async function deposer(page: Page, accepte: string, chemin: string) {
  const champ = (await page.waitForSelector(`main input[type="file"][accept*="${accepte}"]`))!;
  await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
}

describe.skipIf(!navigateur)('[niveau 4] #912 · les règles de la page', () => {
  let nu: Servi;
  let complet: Servi;
  let ailleurs: Servi;
  let relais: { port: number; arreter(): Promise<void> };
  beforeAll(async () => {
    essai = mkdtempSync(join(tmpdir(), 'tirelire-912-'));
    let sortie = (await siteDuLancement())?.sortie;
    if (!sortie) await build({ root: RACINE, logLevel: 'error', build: { outDir: (sortie = join(essai, 'site')), emptyOutDir: true } });
    nu = await servir(sortie, false);
    complet = await servir(sortie, true);
    const autre = join(essai, 'ailleurs');
    cpSync(sortie, autre, { recursive: true });
    writeFileSync(join(autre, 'intrus.js'), 'window.intrus = "ailleurs";');
    ailleurs = await servir(autre, false);
    relais = await demarrerServeurNode(resolve(RACINE, '../relay/server.mjs'), { env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: join(essai, 'relais') } });
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 300_000);
  afterAll(async () => {
    await chrome?.close();
    for (const s of serveurs) { s.closeAllConnections(); s.close(); }
    await relais?.arreter();
    rmSync(essai, { recursive: true, force: true, maxRetries: 5 });
  });

  it.each([['sans aucun en-tête', () => nu], ['avec ceux du site', () => complet]] as const)('1 et 2 · %s : aucun code ni contenu d’ailleurs, aucune adresse en http:// hors de la machine', async (_, ou) => {
    const page = await nouvellePage(site(ou()));
    await page.goto(ou().url, { waitUntil: 'networkidle0' });
    ailleurs.recus.length = 0;
    const vu = await page.evaluate(async (autre: string) => {
      const w = window as unknown as Record<string, unknown>;
      const refus: string[] = [];
      document.addEventListener('securitypolicyviolation', (e) => refus.push(`${e.effectiveDirective} ${e.blockedURI}`));
      const poser = (balise: string, attributs: Record<string, string>, texte = '') => {
        const e = document.createElement(balise);
        for (const [n, v] of Object.entries(attributs)) e.setAttribute(n, v);
        e.textContent = texte;
        document.body.append(e);
        return e;
      };
      poser('script', {}, 'window.intrus = "écrit dans la page"');
      const d = document.createElement('div');
      d.innerHTML = '<button onclick="window.intrus = \'attribut\'">x</button><img src="/rien" onerror="window.intrus = \'onerror\'">';
      document.body.append(d);
      d.querySelector('button')!.click();
      poser('script', { src: `${autre}intrus.js` });
      poser('img', { src: `${autre}icon.svg` });
      poser('iframe', { src: autre });
      poser('object', { data: `${autre}icon.svg` });
      poser('link', { rel: 'stylesheet', href: `${autre}x.css` });
      new FontFace('intruse', `url(${autre}x.woff2)`).load().catch(() => undefined);
      poser('form', { action: `${autre}formulaire`, method: 'post', target: '_blank' });
      document.querySelector<HTMLFormElement>('form[action]')!.submit();
      // Hors de l'évaluation du pilote, qui lève sinon la règle.
      const evalue = await new Promise((f) => setTimeout(() => { try { f((0, eval)('1 + 1')); } catch { f('refusé'); } }));
      const joindre = (u: string) => fetch(u).then(() => 'joint', () => 'non');
      const http = await joindre('http://192.0.2.1/');
      const machine = [await joindre(autre), await joindre(autre.replace('127.0.0.1', 'localhost'))];
      await new Promise((f) => setTimeout(f, 500));
      return { intrus: w.intrus, evalue, http, machine, refus };
    }, ailleurs.url);
    expect(vu).toMatchObject({ evalue: 'refusé', http: 'non', machine: ['joint', 'joint'] });
    expect(vu.intrus).toBeUndefined();
    expect(ailleurs.recus, 'seuls les deux appels permis sont partis').toEqual(['/', '/']);
    for (const r of ['script-src-elem inline', 'script-src-attr inline', `script-src-elem ${ailleurs.url}intrus.js`, 'img-src', 'frame-src', 'object-src', 'style-src-elem', 'font-src', 'form-action', 'script-src eval', 'connect-src http://192.0.2.1'])
      expect(vu.refus.some((x) => x.startsWith(r)), `${r} dans ${vu.refus.join(' | ')}`).toBe(true);
    await page.close();
  });

  it('3 · aucune autre page n’affiche le site dans la sienne', async () => {
    const page = await (await chrome.createBrowserContext()).newPage();
    await page.goto(`${ailleurs.url}icon.svg`);
    const cadre = async (u: string) => {
      const p = await (await chrome.createBrowserContext()).newPage();
      const s = createServer((_, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<iframe src="${u}"></iframe>`));
      await new Promise<void>((f) => s.listen(0, '127.0.0.1', f));
      serveurs.push(s);
      await p.goto(`http://localhost:${(s.address() as AddressInfo).port}/`, { waitUntil: 'load' });
      await pause(500);
      const montré = await p.frames()[1]!.evaluate(() => !!document.querySelector('#app')).catch(() => false);
      await p.close();
      return montré;
    };
    expect([await cadre(nu.url), await cadre(complet.url)]).toEqual([true, false]);
    await page.close();
  });

  it('4 · l’exemple, un relevé en texte et un Excel, un fichier enregistré puis rouvert, un copilote d’une autre adresse : aucun refus', async () => {
    const page = await ouvrirLExemple(site(complet));
    const dits = ecouter(page);
    await page.reload({ waitUntil: 'networkidle0' }); // tout ce que l'ouverture dit, l'écoute posée
    const XLSX = createRequire(resolve(RACINE, '../../packages/core/package.json'))('xlsx');
    const lignes = [['Date', 'Libellé', 'Montant'], ['03/03/2026', 'BOULANGERIE INVENTEE', '-12,00'], ['04/03/2026', 'LIBRAIRIE INVENTEE', '-20,00']];
    const csv = join(essai, 'releve.csv');
    writeFileSync(csv, lignes.map((l) => l.join(';')).join('\n'));
    const classeur = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(classeur, XLSX.utils.aoa_to_sheet(lignes), 'R');
    const xlsx = join(essai, 'releve.xlsx');
    writeFileSync(xlsx, XLSX.write(classeur, { type: 'buffer', bookType: 'xlsx' }));
    for (const f of [csv, xlsx]) {
      await allerÀ(page, 'Import');
      await deposer(page, '.xlsx', f);
      await montre(page, 'BOULANGERIE INVENTEE');
      await allerÀ(page, 'Bilan');
    }

    const telechargements = mkdtempSync(join(essai, 'tel-'));
    const cdp = await page.createCDPSession();
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', browserContextId: page.browserContext().id!, downloadPath: telechargements, eventsEnabled: true });
    const fini = new Promise<string>((f) => {
      cdp.on('Browser.downloadProgress', (e) => { if (e.state === 'completed') f(join(telechargements, e.guid)); });
    });
    await allerÀ(page, 'Plus');
    await cliquer(page, 'Réglages');
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Exporter le fichier SQLite')!.click());
    const copie = join(essai, 'copie.sqlite');
    cpSync(await fini, copie);
    page.on('dialog', (d) => void d.accept());
    await deposer(page, '.sqlite', copie);
    await pause(1500);
    await allerÀ(page, 'Bilan');
    await montre(page, 'Tirelires');

    await allerÀ(page, 'Plus');
    await cliquer(page, 'Copilote');
    await page.type('main input', `${ailleurs.url}v1`);
    await page.type('main input[type=password]', 'cle-inventee');
    await cliquer(page, 'Enregistrer');
    await montre(page, 'Réglage enregistré.');
    await cliquer(page, 'Accepter d');
    await montre(page, 'Votre accord est enregistré.');
    ailleurs.recus.length = 0;
    await cliquer(page, 'Essayer le copilote');
    await pause(1500);
    expect(ailleurs.recus.length, 'le service est joint').toBeGreaterThan(0);
    // Le service d'essai ne sait pas répondre : seul ce que diraient les règles compte.
    expect(dits.filter((d) => /polic|refus|violat|blocked by|unrecognized/i.test(d) && !/CORS policy/.test(d))).toEqual([]);
    await page.close();
  });

  it('4 · un QR code, puis deux appareils par un relais d’une autre adresse : aucun refus', async () => {
    const [a, b] = [await ouvrirLExemple(site(complet)), await nouvellePage(site(complet))];
    const dits = [ecouter(a), ecouter(b)];
    await b.goto(complet.url, { waitUntil: 'networkidle0' });
    for (const p of [a, b]) await synchronisation(p);
    await presser(a, 'Inviter un autre appareil');
    await presser(a, 'Utiliser une autre adresse');
    await remplir(a, 'Adresse du relais', `http://127.0.0.1:${relais.port}`);
    await presser(a, 'Utiliser ce relais');
    await remplir(b, 'Invitation reçue', await lire(a, 'Invitation (texte)'));
    expect(await a.$eval('img[alt^="QR code"]', (i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(50);
    await presser(b, 'Rejoindre');
    for (const p of [a, b]) await montre(p, 'Relié avec');
    expect(dits).toEqual([[], []]);
    await a.close();
    await b.close();
  });

  it('4, 5 et 6 · en direct : sans rien cocher, aucun serveur n’est demandé et les deux se relient ; coché, sur le seul appareil où il l’est', async () => {
    const [a, b] = [await nouvellePage(site(complet)), await nouvellePage(site(complet))];
    const dits = [ecouter(a), ecouter(b)];
    for (const p of [a, b]) {
      await p.evaluateOnNewDocument(() => {
        const Vraie = window.RTCPeerConnection;
        const w = window as unknown as { serveurs: unknown[]; RTCPeerConnection: unknown };
        w.serveurs = [];
        // Ce qui serait demandé se note, et rien ne sort de la machine.
        w.RTCPeerConnection = class extends Vraie {
          constructor(c: RTCConfiguration) {
            w.serveurs.push(c.iceServers);
            super({ iceServers: [] });
          }
        };
      });
      await p.goto(complet.url, { waitUntil: 'networkidle0' });
      await synchronisation(p);
    }
    const serveurs = (p: Page) => p.evaluate(() => (window as unknown as { serveurs: unknown[] }).serveurs);
    const cocher = (p: Page) => p.evaluate(() => {
      const c = [...document.querySelectorAll('label')].filter((l) => l.textContent?.includes('Passer par Internet')).map((l) => l.querySelector('input')!);
      if (c.length !== 1 || c[0]!.checked) throw new Error('un choix, décoché');
      c[0]!.click();
    });
    for (const premiere of [true, false]) {
      if (!premiere) await cocher(a);
      await presser(a, 'Inviter un autre appareil');
      if (premiere) await presser(a, 'Relier sans relais');
      await remplir(b, 'Invitation reçue', await lire(a, 'Invitation (texte)'));
      await presser(b, premiere ? 'Rejoindre' : 'Accepter la synchronisation');
      await remplir(a, 'Réponse de l', await lire(b, 'Réponse (texte)'));
      await presser(a, 'Relier');
      for (const p of [a, b]) await montre(p, 'Relié avec');
    }
    expect([await serveurs(a), await serveurs(b)]).toEqual([[[], [{ urls: 'stun:stun.l.google.com:19302' }]], [[], []]]);
    expect(dits).toEqual([[], []]);
    await a.close();
    await b.close();
  });

  it('4 · un site d’avant, qui passe à cette version, puis s’ouvre hors ligne : aucun refus', async () => {
    const avant = join(essai, 'avant');
    cpSync(complet.dossier, avant, { recursive: true });
    const index = readFileSync(join(avant, 'index.html'), 'utf8').replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
    expect(index).not.toContain('Content-Security-Policy');
    writeFileSync(join(avant, 'index.html'), index);
    const sw = readFileSync(join(avant, 'sw.js'), 'utf8');
    const swAvant = sw.replace(/(url"?:\s*"index\.html",\s*"?revision"?:\s*")[0-9a-f]+(")/, `$1${'0'.repeat(32)}$2`);
    expect(swAvant).not.toBe(sw);
    writeFileSync(join(avant, 'sw.js'), swAvant);
    const servi = await servir(avant, false);

    const page = await ouvrirLExemple(site(servi));
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
    await page.reload({ waitUntil: 'networkidle0' });
    expect(await page.$('meta[http-equiv]')).toBeNull();
    const dits = ecouter(page);
    [servi.dossier, servi.entetes] = [complet.dossier, true];
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await presser(page, 'Recharger');
    await page.waitForFunction(() => !!document.querySelector('meta[http-equiv="Content-Security-Policy"]') && !!document.querySelector('.tabbar button'), { timeout: 20_000 });
    await montre(page, 'Tirelires');
    await page.setOfflineMode(true);
    await page.reload({ waitUntil: 'load' });
    await montre(page, 'Tirelires');
    expect(await page.$('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull();
    expect(dits.filter((d) => !/ERR_INTERNET_DISCONNECTED/.test(d))).toEqual([]);
    const cdp = await page.createCDPSession();
    await page.setOfflineMode(false);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito'), 'installable').toEqual([]);
    await page.close();
  });
});
