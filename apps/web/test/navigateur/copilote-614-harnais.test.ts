/**
 * Harnais d'audit de #614, dans le navigateur (points 8 et 10), composé des tests du codeur ; la première
 * suite est au registre (I7). Face à un service d'essai local, d'une autre origine que
 * l'application, ce que seul un navigateur fait — la redirection non suivie, le refus par les règles
 * d'origine, les en-têtes qui partent vraiment.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, ouvrirLeSite, ouvrirLExemple, type Site } from '../harnais.js';

const CLE = 'cle-inventee-614';

interface Recu { methode: string; chemin: string; entetes: IncomingHttpHeaders; corps: string }

function verifierRienAilleurs(partis: string[]): void {
  expect(partis, 'l’essai a suivi la redirection').toEqual([]);
}

let site: Site;
let service: Server;
let base: string;
const recus: Recu[] = [];

beforeAll(async () => {
  if (!navigateur) return;
  site = await ouvrirLeSite();
  service = createServer((req, res) => {
    let corps = '';
    req.on('data', (d) => (corps += d));
    req.on('end', () => {
      const chemin = req.url!;
      recus.push({ methode: req.method!, chemin, entetes: req.headers, corps });
      if (!chemin.startsWith('/ferme')) {
        res.setHeader('access-control-allow-origin', '*');
        res.setHeader('access-control-allow-headers', 'content-type, authorization');
      }
      if (req.method === 'OPTIONS') return void res.writeHead(204).end();
      if (chemin.startsWith('/renvoi')) return void res.writeHead(307, { location: `${base}/ailleurs` }).end();
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { tool_calls: [{ function: { name: 'essai_du_copilote' } }] } }] }));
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

const attendre = (page: Page, texte: string) => page.waitForFunction((x) => document.querySelector('main')!.textContent!.includes(x), { timeout: 10_000 }, texte);

/** Renseigne, accepte et essaie ; rend ce que le service a reçu. */
async function essayer(chemin: string, attendu: string): Promise<{ page: Page; recus: Recu[] }> {
  const page = await ouvrirLExemple(site);
  await page.setCookie({ name: 'temoin', value: '1', url: base });
  await allerÀ(page, 'Plus');
  await cliquer(page, 'Copilote');
  recus.length = 0;
  await page.type('main input', `${base}${chemin}`);
  await page.type('main input[type=password]', CLE);
  await cliquer(page, 'Enregistrer');
  await attendre(page, 'Réglage enregistré.');
  await cliquer(page, 'Accepter d');
  await attendre(page, 'Votre accord est enregistré.');
  expect(recus, 'rien ne part avant l’essai').toEqual([]);
  await cliquer(page, 'Essayer le copilote');
  await attendre(page, attendu);
  return { page, recus: [...recus] };
}

describe.skipIf(!navigateur)('[niveau 0] I7 · l’essai ne va qu’à l’adresse acceptée', () => {
  it.fails('témoin rouge · un essai qui suit une redirection', () => verifierRienAilleurs(['POST /ailleurs']));

  it('8. une seule requête, avec la clé, sans cookie ni données', async () => {
    const { page, recus } = await essayer('/v1', 'Le copilote est prêt.');
    await page.close();
    const envois = recus.filter((r) => r.methode !== 'OPTIONS');
    expect(envois.map((r) => `${r.methode} ${r.chemin}`)).toEqual(['POST /v1/chat/completions']);
    expect(envois[0]!.entetes.authorization).toBe(`Bearer ${CLE}`);
    expect(envois[0]!.entetes.cookie).toBeUndefined();
    expect(envois[0]!.entetes.referer).toBeUndefined();
    expect(Object.keys(JSON.parse(envois[0]!.corps) as object).sort()).toEqual(['messages', 'tools']);
  }, 60_000);

  it('10. une redirection n’est pas suivie', async () => {
    const { page, recus } = await essayer('/renvoi', 'La redirection n’a pas été suivie');
    await page.close();
    expect(recus.some((r) => r.methode === 'POST' && r.chemin.startsWith('/renvoi')), 'l’essai est parti').toBe(true);
    verifierRienAilleurs(recus.filter((r) => r.chemin.startsWith('/ailleurs')).map((r) => `${r.methode} ${r.chemin}`));
  }, 60_000);
});

describe.skipIf(!navigateur)('[niveau 2] #614 · les règles d’origine', () => {
  it('10. un service qui n’accepte pas l’application : aucune réponse lisible, et l’adresse à autoriser', async () => {
    const { page, recus } = await essayer('/ferme', 'Aucune réponse lisible.');
    const texte = await page.evaluate(() => document.querySelector('main')!.textContent!);
    await page.close();
    expect(texte).toContain(new URL(site.url).origin);
    expect(recus.filter((r) => r.methode === 'POST')).toEqual([]);
  }, 60_000);
});
