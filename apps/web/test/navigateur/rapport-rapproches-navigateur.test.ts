/**
 * Test de #510, point 6 — le rapport d'import, liste « Détails » ouverte, à 320 et 375 px : le document ne
 * défile pas en largeur et aucun libellé ne recouvre son montant. Le projet (un compte qui porte son numéro,
 * deux flux à motif de libellé) est importé par « Importer un fichier… » de Réglages, puis un relevé OFX inventé
 * est importé sur l'écran Import. Le reste du besoin se vérifie sans navigateur.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, emptyLedger, euros, type Ledger, type PlannedFlow } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const NUMERO = '00011111111';
const LONG = 'PRLV SEPA ABONNEMENT TELEPHONIE MOBILE ET INTERNET RESIDENCE DES TILLEULS';

function flux(id: string, name: string, montant: number, ancre: string, motif: string): PlannedFlow {
  return { id, name, kind: 'fixedCharge', accountId: 'acc-principal', amount: -euros(montant), dateWindowDays: 5, periodicity: { interval: 1, unit: 'month', anchorDate: ancre }, labelPattern: motif };
}

function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', accountNumber: NUMERO, openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.plannedFlows.push(flux('f1', 'Abonnement téléphonie mobile et internet de la résidence', 1234.56, '2026-10-05', 'ABONNEMENT TELEPHONIE'), flux('f2', 'Assurance', 45, '2026-10-10', 'ASSURANCE'));
  return l;
}

function ofx(): string {
  const ops: string[][] = [['20261006000000', '-1234.56', LONG], ['20261011000000', '-45.00', 'PRLV ASSURANCE HABITATION']];
  const lignes = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', 'SECURITY:NONE', 'ENCODING:USASCII', 'CHARSET:1252', 'COMPRESSION:NONE', 'OLDFILEUID:NONE', 'NEWFILEUID:NONE', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', `<ACCTID>${NUMERO}`, '</BANKACCTFROM>', '<BANKTRANLIST>'];
  for (const [date, montant, nom] of ops) lignes.push('<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${date}`, `<TRNAMT>${montant}`, `<FITID>F${date}`, `<NAME>${nom}`, '</STMTTRN>');
  lignes.push('</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>');
  return lignes.join('\r\n');
}

async function televerser(page: Page, chemin: string, accept: RegExp) {
  const champ = (await page.evaluateHandle((src: string) => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => new RegExp(src, 'i').test(c.accept)) ?? null, accept.source)).asElement();
  await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
}

async function rapportOuvert(site: Site, largeur: number): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-510' });
  const l = projet();
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-510-'));
  const base = join(dossier, 'grand-livre.sqlite');
  const releve = join(dossier, 'releve.ofx');
  writeFileSync(base, octets);
  writeFileSync(releve, ofx());
  try {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause(300);
    await televerser(page, base, /sqlite/);
    await pause(1_500);
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Importer un relevé')).toBe(true);
    await pause(300);
    await televerser(page, releve, /ofx/);
    await page.waitForFunction(() => [...document.querySelectorAll('main button')].some((b) => /Vérifier les doublons/.test(b.textContent ?? '')), { timeout: 10_000 });
    expect(await cliquer(page, 'Vérifier les doublons')).toBe(true);
    expect(await cliquer(page, 'Importer 2 opérations')).toBe(true);
    await page.waitForFunction(() => document.querySelector('main')?.textContent?.includes('Import terminé'), { timeout: 10_000 });
    expect(await cliquer(page, 'Détails')).toBe(true);
    await pause(300);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('#510 · le rapport d’import, « Détails » ouvert', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
  });

  for (const largeur of [320, 375]) {
    it(`[niveau 4] point 6 — à ${largeur} px, le document ne défile pas en largeur et aucun libellé ne recouvre son montant`, async () => {
      const page = await rapportOuvert(site, largeur);
      try {
        const m = await page.evaluate(() => {
          const entrees = [...document.querySelectorAll('[data-liste-rapproches] li')];
          const recouvre = entrees.filter((li) => {
            const a = li.querySelector('.label')!.getBoundingClientRect();
            const b = li.querySelector('.num')!.getBoundingClientRect();
            return a.right > b.left + 0.5 && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
          }).length;
          return { entrees: entrees.length, recouvre, defile: document.documentElement.scrollWidth - window.innerWidth };
        });
        expect(m.entrees).toBe(2);
        expect(m.recouvre, 'un libellé recouvre son montant').toBe(0);
        expect(m.defile, 'le document défile en largeur').toBeLessThanOrEqual(0);
      } finally {
        await page.close();
      }
    });
  }
});
