/**
 * Harnais d'audit de #299, dans le navigateur, sur le site construit : deux pages se servent en même temps de deux jeux de données
 * (point 10) ; le nouvel écran et le nom affiché tiennent à 320 et 375 px (C9). Le reste est sans navigateur :
 * `../plusieurs-jeux-299-harnais.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

let site: Site;
const texte = (p: Page) => p.evaluate(() => (document.body.textContent ?? '').replace(/\s+/g, ' '));
async function jusqua(p: Page, quoi: string, condition: (t: string) => boolean): Promise<void> {
  let vu = '';
  for (let i = 0; i < 200; i++) {
    vu = await texte(p).catch(() => '');
    if (condition(vu)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`${quoi} n’est pas venu : « ${vu.slice(0, 500)} »`);
}
const prete = (p: Page) => jusqua(p, 'l’application', (t) => t.includes('Bilan') && !t.includes('Ouverture de la base'));
const nom = (p: Page) => p.evaluate(() => document.querySelector('.topbar .jeu')?.textContent ?? '');
async function remplir(p: Page, debut: string, valeur: string): Promise<void> {
  await p.evaluate(
    (d: string, v: string) => {
      const i = [...document.querySelectorAll('label')].find((l) => l.textContent?.trim().startsWith(d))!.querySelector('input')!;
      i.value = v;
      i.dispatchEvent(new Event('input', { bubbles: true }));
    },
    debut,
    valeur,
  );
}
async function jeux(p: Page): Promise<void> {
  await allerÀ(p, 'Plus');
  await cliquer(p, 'Jeux de données');
}
/** L'exemple, puis un second jeu, vide, ouvert. */
async function deuxJeux(largeur = 375, second = 'Vacances'): Promise<Page> {
  const p = await nouvellePage(site, largeur);
  await p.goto(site.url, { waitUntil: 'load' });
  await prete(p);
  await jeux(p);
  await cliquer(p, 'Créer un jeu de données');
  await remplir(p, 'Nom du jeu ouvert', 'Foyer');
  await remplir(p, 'Nom du nouveau jeu', second);
  await cliquer(p, 'Créer un jeu vide');
  await jusqua(p, 'le second jeu', () => true);
  for (let i = 0; i < 100 && (await nom(p)) !== second; i++) await new Promise((r) => setTimeout(r, 50));
  expect(await nom(p)).toBe(second);
  return p;
}
/** Règle le jour de début de période, dans Réglages. */
async function regler(p: Page, jour: string): Promise<void> {
  await allerÀ(p, 'Plus');
  await cliquer(p, 'Réglages');
  await remplir(p, 'Jour', jour);
  await cliquer(p, 'Enregistrer');
}
async function jour(p: Page): Promise<string> {
  await allerÀ(p, 'Plus');
  await cliquer(p, 'Réglages');
  return p.evaluate(() => document.querySelector<HTMLInputElement>('main input[type=number]')!.value);
}

describe.skipIf(!navigateur)('#299 · plusieurs jeux, dans le navigateur', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  it('[niveau 0] 10, 9 · deux pages, deux jeux : aucune ne coupe l’autre, et ce que chacune enregistre se retrouve', async () => {
    const a = await deuxJeux();
    const b = await a.browserContext().newPage();
    await b.goto(site.url, { waitUntil: 'load' });
    await jusqua(b, 'le message', (t) => t.includes('déjà ouvert ailleurs') && t.includes('Ouvrir « Foyer »'));
    await cliquer(b, 'Ouvrir « Foyer »');
    await prete(b);
    await Promise.all([regler(a, '11'), regler(b, '22')]);
    expect([await nom(a), await nom(b)]).toEqual(['Vacances', 'Foyer']);
    expect((await texte(a)).includes('déjà ouvert ailleurs')).toBe(false);
    // Un jeu ouvert dans l'autre page ne se retire pas.
    await jeux(a);
    a.on('dialog', (d) => void d.accept());
    await cliquer(a, 'Retirer de cet appareil');
    await jusqua(a, 'le refus', (t) => t.includes('ouvert dans une autre page'));
    // Fermées aussitôt après une saisie, puis rechargées : chacune garde son jeu.
    await regler(a, '12');
    await a.reload({ waitUntil: 'load' });
    await b.reload({ waitUntil: 'load' });
    await Promise.all([prete(a), prete(b)]);
    expect([await nom(a), await jour(a), await nom(b), await jour(b)]).toEqual(['Vacances', '12', 'Foyer', '22']);
    await b.close();
    await a.close();
  }, 60_000);

  for (const largeur of [320, 375])
    it(`[niveau 1] C9 · l’écran et un nom long tiennent à ${largeur} px, avec des cibles et un texte lisibles`, async () => {
      const p = await deuxJeux(largeur, 'Colocation de la rue des Peupliers, 2026');
      for (const aller of [() => allerÀ(p, 'Plan'), () => jeux(p), async () => void (await cliquer(p, 'Créer un jeu de données'))]) {
        await aller();
        const r = await p.evaluate(mesurer);
        expect(await p.evaluate(() => document.querySelector('.topbar .jeu')!.getBoundingClientRect().width)).toBeGreaterThan(200);
        expect([r.scrollWidth <= r.clientWidth, r.chevauchements, r.ongletsHorsÉcran]).toEqual([true, [], []]);
      }
      const cibles = await p.evaluate(mesurerLesCibles, 44, 12);
      const lisible = await p.evaluate(mesurerLeTexte, 12, 4.5);
      expect([cibles.tropPetites, cibles.collés, lisible.tropPetits, lisible.tropPâles]).toEqual([[], [], [], []]);
      await p.close();
    }, 60_000);
});
