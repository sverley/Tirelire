/**
 * Harnais d'audit de #925, dans le navigateur (la ligne « Navigateur » de l'issue), niveau 0, au registre — composé des tests du codeur : la mise en
 * page à 375 px et sur ordinateur des points 5, 6, 11, 17 et 20 ; la passkey du point 7, avec l'authentificateur simulé de Chromium ; la connexion directe
 * jusqu'à l'approbation, point 14 ; les requêtes et les secrets, point 28. Le relais est celui de Node, sur la machine. Données inventées (D84).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore — module JavaScript sans déclaration de types
import { demarrerServeurNode } from '../../../../packages/gardes/serveur-d-essai.mjs';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, ouvrirLExemple, RACINE, type Site } from '../harnais.js';
import { attendre, confirmer, lire, nombre, presser, remplir } from './groupe.js';
import { gardeDe } from './garde.js';
import { mesurer, mesurerLesCibles, mesurerLeTexte } from './mesures.js';

const CLICHES = process.env['CLICHES_925'];
const pause = (ms: number) => new Promise((f) => setTimeout(f, ms));

async function synchronisation(page: Page): Promise<void> {
  await allerÀ(page, 'Plus');
  // La barre du bas paraît pendant « Ouverture de la base… » : l'écran Plus peut tarder à montrer le bouton (#1035).
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent?.includes('Synchronisation') && b.checkVisibility()), { timeout: 15_000, polling: 50 });
  expect(await cliquer(page, 'Synchronisation')).toBe(true);
}
async function nommer(page: Page, nom: string): Promise<void> {
  await remplir(page, "Nom de l'appareil", nom);
  await presser(page, 'Enregistrer');
}
async function inviterPar(page: Page, relais: string): Promise<string> {
  await presser(page, 'Inviter un autre appareil');
  await presser(page, 'Utiliser une autre adresse');
  await remplir(page, 'Adresse du relais', relais);
  await presser(page, 'Utiliser ce relais');
  return lire(page, 'Invitation (texte)');
}
/** Ce qui part de la page, hors du site lui-même. */
function ecouter(page: Page, site: Site): string[] {
  const parties: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(site.url) && !/^(data|blob):/.test(r.url())) parties.push(`${r.method()} ${r.url()}`);
  });
  return parties;
}

describe.skipIf(!navigateur)('[niveau 0] #925 · entrer et radier, dans le navigateur', () => {
  let site: Site;
  let relais: { port: number; arreter(): Promise<void> };
  let essai: string;
  let url: string;
  beforeAll(async () => {
    essai = mkdtempSync(join(tmpdir(), 'tirelire-925-'));
    site = await ouvrirLeSite();
    relais = await demarrerServeurNode(resolve(RACINE, '../relay/server.mjs'), { env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: essai } });
    url = `http://127.0.0.1:${relais.port}`;
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
    await relais?.arreter();
    rmSync(essai, { recursive: true, force: true, maxRetries: 5 });
  });

  /** Rien ne déborde ni ne se chevauche, tout se presse au pouce et se lit (C9). */
  async function tientDansLaPage(page: Page, quoi: string, largeur: number): Promise<void> {
    await page.evaluate(() => (document.querySelector('.confirmer, .nombre, main')?.scrollIntoView({ block: 'center' }), undefined));
    if (CLICHES) await page.screenshot({ path: `${CLICHES}/${quoi}-${largeur}.png`, fullPage: true });
    const m = await page.evaluate(mesurer);
    expect([m.scrollWidth, m.chevauchements, m.ongletsHorsÉcran], `${quoi} à ${largeur} px`).toEqual([m.clientWidth, [], []]);
    if (largeur === 375) expect((await page.evaluate(mesurerLesCibles, 44, 8)).tropPetites, quoi).toEqual([]);
    expect(await page.evaluate(mesurerLeTexte, 12, 4.5), quoi).toEqual({ tropPetits: [], tropPâles: [] });
  }

  it.each([[375, 812], [1280, 900]])('5, 6, 11, 17, 20 et 28 · à %i px : inviter, comparer, la liste, radier ; rien ne part avant le relais choisi, avant « Rejoindre », ni en confirmant', async (largeur, hauteur) => {
    const [a, b] = [await ouvrirLExemple(site, largeur, hauteur), await nouvellePage(site, largeur, hauteur)];
    const [deA, deB] = [ecouter(a, site), ecouter(b, site)];
    await b.goto(site.url, { waitUntil: 'networkidle0' });
    for (const p of [a, b]) await synchronisation(p);
    await nommer(a, 'Téléphone de la salle à manger');
    await nommer(b, 'Ordinateur du bureau, à l’étage');

    // 28 · aucune requête avant d'avoir choisi le relais.
    await presser(a, 'Inviter un autre appareil');
    await tientDansLaPage(a, 'le-choix', largeur);
    await presser(a, 'Utiliser une autre adresse');
    await remplir(a, 'Adresse du relais', url);
    await pause(300);
    expect(deA).toEqual([]);
    await presser(a, 'Utiliser ce relais');
    // 5 · l'invitation, en QR code et en texte.
    const invitation = await lire(a, 'Invitation (texte)');
    await a.waitForSelector('img[alt^="QR code"]');
    await tientDansLaPage(a, 'l-invitation', largeur);
    expect(deA.length).toBeGreaterThan(0);
    expect(deA.every((r) => r.split(' ')[1]!.startsWith(`${url}/r/`))).toBe(true);

    // 10 et 28 · ouverte par son adresse, elle en part, et rien ne s'envoie avant « Rejoindre ».
    await b.evaluate((h: string) => void (location.hash = h), new URL(invitation).hash);
    await attendre(b, 'Téléphone de la salle à manger');
    await tientDansLaPage(b, 'avant-de-rejoindre', largeur);
    expect([await b.evaluate(() => location.hash), deB]).toEqual(['', []]);
    await presser(b, 'Rejoindre');
    // 11 et 6 · le même nombre des deux côtés.
    const montre = await nombre(b);
    await attendre(a, 'demande à entrer');
    expect([montre, await nombre(a)]).toEqual([expect.stringMatching(/^\d{4} \d{4}$/), montre]);
    await tientDansLaPage(b, 'le-nombre-du-nouveau', largeur);
    await tientDansLaPage(a, 'le-nombre-de-l-hote', largeur);
    // 7 et 28 · confirmer ne fait rien partir, et un mauvais code n'approuve rien.
    await presser(a, 'Approuver');
    await a.waitForSelector('[aria-label="Confirmer"]');
    await tientDansLaPage(a, 'confirmer', largeur);
    const avant = deA.length;
    await confirmer(a, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA');
    await a.waitForSelector('[aria-label="Confirmer"] [role="alert"]');
    expect(deA.length).toBe(avant);
    await confirmer(a);
    for (const p of [a, b]) await attendre(p, 'Relié avec');

    // 17 et 20.
    await attendre(a, 'Ordinateur du bureau');
    await tientDansLaPage(a, 'la-liste', largeur);
    await a.evaluate(() => document.querySelector<HTMLButtonElement>('button[aria-label^="Radier Ordinateur"]')!.click());
    await attendre(a, 'Radier « Ordinateur du bureau, à l’étage » ?');
    await tientDansLaPage(a, 'radier', largeur);

    // 28 · ni la clé ni le secret d'une identité dans ce qui se voit, ni dans une adresse.
    for (const [p, parties] of [[a, deA], [b, deB]] as const) {
      const { local } = JSON.parse((await gardeDe(p)).jeu().instance!) as { local: Record<string, string> };
      const secrets = [local['dataset_key'], local['identity_secret']];
      expect(secrets.every(Boolean)).toBe(true);
      const vu = await p.evaluate(() => [location.href, document.body.innerText, ...[...document.querySelectorAll('textarea, input')].map((c) => (c as HTMLInputElement).value), JSON.stringify(history.state)].join('\n'));
      for (const s of secrets) expect([vu, invitation, ...parties].some((t) => t.includes(s!))).toBe(false);
    }
    await a.close();
    await b.close();
  }, 180_000);

  it('14 · en direct : reliés, rien ne part avant l’approbation ; refusé, les deux le disent', async () => {
    const [a, b] = [await ouvrirLExemple(site), await nouvellePage(site)];
    await b.goto(site.url, { waitUntil: 'networkidle0' });
    for (const p of [a, b]) await synchronisation(p);
    const donnees = async (p: Page) => (await p.evaluate(() => document.querySelector('main')!.innerText)).includes('Relié avec');
    const jusquAuNombre = async (premiere: boolean) => {
      await presser(a, 'Inviter un autre appareil');
      if (premiere) await presser(a, 'Relier sans relais');
      await remplir(b, 'Invitation reçue', await lire(a, 'Invitation (texte)'));
      await presser(b, 'Rejoindre');
      await remplir(a, "Réponse de l'autre appareil", await lire(b, 'Réponse (texte)'));
      await presser(a, 'Relier');
      await attendre(a, 'demande à entrer');
      expect(await nombre(a)).toBe(await nombre(b));
    };
    await jusquAuNombre(true);
    await pause(2_000);
    expect([await donnees(a), await donnees(b)]).toEqual([false, false]);
    await presser(a, 'Refuser');
    await attendre(b, 'refusé');
    await jusquAuNombre(false);
    await presser(a, 'Approuver');
    await confirmer(a);
    for (const p of [a, b]) await attendre(p, 'Relié avec');
    await a.close();
    await b.close();
  }, 180_000);

  describe('7 · la passkey', () => {
    let chrome: Browser;
    beforeAll(async () => void (chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })));
    afterAll(async () => chrome?.close());

    /** Une page neuve, protégée par une passkey neuve. */
    async function protegee(): Promise<{ page: Page }> {
      const page = await (await chrome.createBrowserContext()).newPage();
      await page.setViewport({ width: 375, height: 812 });
      const cdp = await page.createCDPSession();
      await cdp.send('WebAuthn.enable');
      await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
      });
      await page.goto(site.url, { waitUntil: 'load' });
      await presser(page, 'Créer ma passkey');
      await presser(page, 'J’ai gardé ce code');
      await page.waitForFunction(() => !!document.querySelector<HTMLElement>('.tabbar button')?.offsetParent, { timeout: 15_000 });
      await synchronisation(page);
      return { page };
    }

    it('la fenêtre annulée n’approuve rien et le dit ; on recommence aussitôt, et elle approuve ; radier de même', async () => {
      const [a, b] = [await protegee(), await protegee()];
      const parties = ecouter(a.page, site);
      const invitation = await inviterPar(a.page, url);
      await remplir(b.page, 'Invitation reçue', invitation);
      await presser(b.page, 'Rejoindre');
      await attendre(a.page, 'demande à entrer');
      expect(await nombre(a.page)).toBe(await nombre(b.page));

      await a.page.bringToFront(); // une page derrière une autre n'ouvre pas de fenêtre
      // La fenêtre annulée, une fois : l'authentificateur simulé, qu'un refus de l'empreinte bloque pour de bon, ne sait pas le jouer.
      await a.page.evaluate(() => {
        const vraie = navigator.credentials.get.bind(navigator.credentials);
        navigator.credentials.get = () => {
          navigator.credentials.get = vraie;
          return Promise.reject(new DOMException('annulée', 'NotAllowedError'));
        };
      });
      const avant = parties.length;
      await presser(a.page, 'Approuver');
      await attendre(a.page, 'Rien n’est confirmé, et rien n’est fait');
      expect(await b.page.evaluate(() => document.body.innerText.includes('Relié avec'))).toBe(false);
      expect(parties.length).toBe(avant);
      await presser(a.page, 'Confirmer avec la passkey');
      await attendre(a.page, 'est approuvé');
      await b.page.bringToFront(); // cachée, elle n'attend plus (C6)
      await attendre(b.page, 'Relié avec');
      await a.page.bringToFront();
      await attendre(a.page, 'Relié avec');

      // La passkey de cet appareil est du groupe (#927) : on vise l'appareil, et l'on dit s'il peut la donner.
      await a.page.evaluate(() => [...document.querySelectorAll('.liste li')].find((l) => l.textContent!.includes('Approuvé par'))!.querySelector('button')!.click());
      await a.page.waitForSelector('input[name="porte"][value="non"]').then((c) => c!.click());
      await presser(a.page, 'Radier cet appareil');
      // La fenêtre s'ouvre avec la confirmation, et l'authentificateur la donne aussitôt.
      await attendre(a.page, 'La coupure est finie');
      await b.page.bringToFront();
      await presser(b.page, 'Synchroniser maintenant');
      await attendre(b.page, 'a été radié du groupe');
    }, 180_000);
  });
});
