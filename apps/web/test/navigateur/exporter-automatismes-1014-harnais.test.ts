/**
 * Harnais d'audit de #1014, point 6 (C9, D54, D55) : l'écran Automatismes avec le bouton, le lien, l'avertissement ouvert, puis le message
 * d'un export. Test du codeur, repris par l'auditeur.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allerÀ, cliquer, navigateur, ouvrirLeSite, ouvrirLExemple, type Site } from '../harnais.js';
import { mesurer } from './mesures.js';

describe.skipIf(!navigateur)('[niveau 1] C9 · #1014 · exporter les automatismes', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()));
  afterAll(async () => site?.fermer());

  it.each([320, 375, 1280])('à %i px, rien ne défile en largeur, et les cibles font 44 px', async (largeur) => {
    const page = await ouvrirLExemple(site, largeur);
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Automatismes')).toBe(true);
    const verifier = async (cibles: string[]) => {
      await new Promise((r) => setTimeout(r, 300));
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth).toBeLessThanOrEqual(largeur);
      expect(m.chevauchements).toEqual([]);
      const tailles = await page.$$eval('main .fichier .btn', (l) => l.map((e) => [e.textContent!.trim(), e.getBoundingClientRect().width, e.getBoundingClientRect().height] as const));
      expect(tailles.map((x) => x[0])).toEqual(cibles);
      if (largeur < 1280) for (const [nom, l, h] of tailles) expect(Math.min(l, h), nom).toBeGreaterThanOrEqual(44);
      if (process.env['CLICHES']) await page.screenshot({ path: `${process.env['CLICHES']}/${largeur}-${cibles.length}.png` });
    };
    const deux = ['Exporter les automatismes', 'Importer des automatismes'];
    await verifier(deux);
    await cliquer(page, deux[0]!);
    await verifier([...deux, 'Enregistrer en clair', 'Annuler']);
    await cliquer(page, 'Enregistrer en clair');
    await page.waitForFunction(() => document.querySelector('main .fichier')!.textContent!.includes('Automatismes enregistrés'));
    await verifier(deux);
    await page.close();
  });
});
