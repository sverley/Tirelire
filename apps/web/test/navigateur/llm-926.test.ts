/**
 * Autoriser un LLM et revenir sur ce qu'il a changé, dans un vrai navigateur (#926, la ligne « Navigateur » de l'issue) : la mise en page à 375 px et sur
 * ordinateur des points 2, 5, 9 et 11, longue liste comprise. Le LLM est une instance de Node ; le relais, celui de Node, sur la machine. Données inventées (D84).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { currentEntryRequest, LedgerStore, pursueEntryThroughRelay, readEntryInvitation, relaySync, requestEntry } from '@tirelire/core';
// @ts-ignore — module JavaScript sans déclaration de types
import { demarrerServeurNode } from '../../../../packages/gardes/serveur-d-essai.mjs';
import { allerÀ, cliquer, navigateur, ouvrirLeSite, ouvrirLExemple, RACINE, type Site } from '../harnais.js';
import { attendre, confirmer, lire, nombre, presser, remplir } from './groupe.js';
import { mesurer, mesurerLesCibles, mesurerLeTexte } from './mesures.js';

const CLICHES = process.env['CLICHES_926'];

describe.skipIf(!navigateur)('[niveau 4] #926 · autoriser un LLM et revenir en arrière, dans le navigateur', () => {
  let site: Site;
  let relais: { port: number; arreter(): Promise<void> };
  let essai: string;
  let url: string;
  beforeAll(async () => {
    essai = mkdtempSync(join(tmpdir(), 'tirelire-926-'));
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
  async function tient(p: Page, quoi: string, largeur: number, montrer = 'main'): Promise<void> {
    await p.evaluate((s: string) => document.querySelector(s)?.scrollIntoView({ block: 'center' }), montrer);
    if (CLICHES) await p.screenshot({ path: `${CLICHES}/${quoi}-${largeur}.png`, fullPage: quoi !== 'changements-deplies' });
    const m = await p.evaluate(mesurer);
    expect([m.scrollWidth, m.chevauchements, m.ongletsHorsÉcran], `${quoi} à ${largeur} px`).toEqual([m.clientWidth, [], []]);
    if (largeur === 375) expect((await p.evaluate(mesurerLesCibles, 44, 8)).tropPetites, quoi).toEqual([]);
    expect(await p.evaluate(mesurerLeTexte, 12, 4.5), quoi).toEqual({ tropPetits: [], tropPâles: [] });
  }
  const parNom = async (p: Page, nom: string) => {
    await p.waitForSelector(`button[aria-label="${nom}"]:not([disabled])`, { timeout: 20_000 });
    await p.$eval(`button[aria-label="${nom}"]`, (b) => (b as HTMLButtonElement).click());
  };

  it.each([[375, 812], [1280, 900]])('2, 5, 9, 11 · à %i px : les avertissements, la demande, la liste, ce qu’il a changé et le retour, de plusieurs centaines de lignes, tiennent dans la page', async (largeur, hauteur) => {
    const p = await ouvrirLExemple(site, largeur, hauteur);
    const parties: string[] = [];
    p.on('request', (r) => void (!r.url().startsWith(site.url) && !/^(data|blob):/.test(r.url()) && parties.push(r.url())));
    await allerÀ(p, 'Plus');
    expect(await cliquer(p, 'Synchronisation')).toBe(true);
    // 2 · les avertissements, avant toute invitation.
    await presser(p, 'Autoriser un LLM');
    await tient(p, 'avertissements', largeur, '[aria-label="Autoriser un LLM"]');
    await presser(p, 'Continuer');
    await presser(p, 'Utiliser une autre adresse');
    await remplir(p, 'Adresse du relais', url);
    expect(parties).toEqual([]);
    await presser(p, 'Utiliser ce relais');
    const texte = await lire(p, 'Invitation (texte)');
    await tient(p, 'invitation', largeur, 'textarea');

    const decalage = (await p.evaluate(() => Date.now())) - Date.now();
    const n = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: largeur === 375 ? 'llm000000375' : 'llm000001280', now: () => Date.now() + decalage });
    requestEntry(n, readEntryInvitation(texte), { name: 'Assistant comptable de la conversation du samedi matin', relay: true });
    await pursueEntryThroughRelay(n);
    await attendre(p, 'comme LLM');
    expect((await nombre(p)).replace(/\D/g, '')).toBe(currentEntryRequest(n)!.number);
    await tient(p, 'demande', largeur, '.nombre');
    await presser(p, 'Approuver');
    await confirmer(p);
    for (let i = 0; i < 200 && currentEntryRequest(n); i++) {
      await pursueEntryThroughRelay(n);
      await new Promise((f) => setTimeout(f, 50));
    }
    await relaySync(n, { url });
    // Un relevé de plusieurs centaines de lignes, une ligne modifiée, une ventilation.
    const l = n.load();
    const [compte, categorie] = [l.accounts[0]!, l.categories.find((c) => !c.deletedAt)!];
    for (let i = 0; i < 350; i++)
      n.upsert('operations', { id: `op_926_${i}`, accountId: compte.id, origin: 'imported', date: '2026-01-05', label: `CARTE COMMERCE INVENTE DE LA RUE ${i}`, normalizedLabel: `CARTE COMMERCE INVENTE DE LA RUE ${i}`, amount: -1000 - i, state: 'untreated' });
    n.upsert('subOperations', { id: 'part_926', operationId: 'op_926_0', categoryId: categorie.id, share: { kind: 'variable' } });
    n.upsert('categories', { ...categorie, name: 'Un nom de catégorie bien plus long que celui d’avant' });
    await relaySync(n, { url });
    await presser(p, 'Synchroniser maintenant');
    await attendre(p, '351 lignes ajoutées, 1 ligne modifiée', 60_000);
    await tient(p, 'recu', largeur, '[aria-label="Changé par un LLM"]');
    // 5 · la liste.
    await tient(p, 'liste', largeur, '.liste');

    // 9 · ce qu'il a changé : les nombres d'abord, puis tout.
    await parNom(p, 'Ce que Assistant comptable de la conversation du samedi matin a changé');
    await attendre(p, 'Opération : 350 lignes');
    await tient(p, 'changements-replies', largeur, '.qui details');
    await p.$$eval('.qui details > summary', (s) => s.forEach((x) => (x as HTMLElement).click()));
    await attendre(p, 'Un nom de catégorie bien plus long');
    await p.waitForFunction(() => document.querySelectorAll('.qui details .changee').length === 352, { timeout: 20_000 });
    await tient(p, 'changements-deplies', largeur, '.qui details');

    // 11 · le retour montré, sans qu'aucune requête parte.
    parties.length = 0;
    await parNom(p, 'Revenir en arrière sur Assistant comptable de la conversation du samedi matin');
    await attendre(p, '351 lignes seront retirées', 60_000);
    await attendre(p, '1 ligne sera remise');
    await tient(p, 'retour', largeur, '[aria-label^="Revenir en arrière sur"].card');
    await p.$$eval('input[name="portee"]', (r) => (r[1] as HTMLInputElement).click());
    await attendre(p, 'Depuis le');
    await attendre(p, '351 lignes seront retirées', 60_000);
    await tient(p, 'retour-depuis', largeur, 'section.card input[type="date"]');
    await presser(p, 'Confirmer');
    await attendre(p, 'C’est fait', 60_000);
    expect(parties.filter((r) => !r.startsWith(`${url}/r/`))).toEqual([]);
    await tient(p, 'fait', largeur, '[aria-label^="Revenir en arrière sur"].card');
    n.close();
    await p.close();
  }, 240_000);
});
