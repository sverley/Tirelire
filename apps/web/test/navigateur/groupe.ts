/**
 * Entrer dans un groupe par l'écran Synchronisation d'une vraie page (#925), pour les tests navigateur : l'un invite, l'autre demande,
 * on compare le nombre, et l'on approuve en confirmant par le code du profil de la page.
 */
import type { Page } from 'puppeteer-core';
import { expect } from 'vitest';
import { approveEntry, currentInvitation, entryReplyText, inviteToGroup, readEntryRequest, serveEntryThroughRelay, type LedgerStore } from '@tirelire/core';
import { codeDe } from '../harnais';

/** Presse le bouton qui porte exactement ce texte, dès qu'il se peut. */
export async function presser(page: Page, nom: string, delai = 20_000): Promise<void> {
  const trouver = (t: string) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === t && !x.disabled && x.checkVisibility());
    b?.click();
    return !!b;
  };
  await page.waitForFunction(trouver, { timeout: delai, polling: 50 }, nom).catch(async (err: unknown) => {
    throw new Error(`« ${nom} » : ${err instanceof Error ? err.message : String(err)} : ${await page.evaluate(() => document.querySelector('main')?.innerText.slice(0, 900) ?? '')}`);
  });
}
export const attendre = (page: Page, texte: string, delai = 30_000) =>
  page.waitForFunction((t: string) => document.body.innerText.includes(t), { timeout: delai }, texte).catch(async () => {
    throw new Error(`« ${texte} » n’est pas venu : ${await page.evaluate(() => document.body.innerText.slice(0, 1500))}`);
  });
/** Ce que porte le champ de ce libellé, dès qu'il en porte. */
export async function lire(page: Page, libelle: string): Promise<string> {
  const valeur = await page.waitForFunction((l: string) => [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))?.querySelector('textarea')?.value, { timeout: 20_000 }, libelle);
  return (await valeur.jsonValue()) as string;
}
export async function remplir(page: Page, libelle: string, texte: string): Promise<void> {
  await page.waitForFunction((l: string) => [...document.querySelectorAll('label')].some((x) => x.textContent?.includes(l)), { timeout: 20_000 }, libelle);
  await page.evaluate(
    (l: string, v: string) => {
      const c = [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))!.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input')!;
      c.value = v;
      c.dispatchEvent(new Event('input', { bubbles: true }));
    },
    libelle,
    texte,
  );
}
/** Le nombre à comparer, tel que la page le montre : deux groupes de quatre chiffres. */
export async function nombre(page: Page): Promise<string> {
  const vu = await page.waitForFunction(() => document.querySelector<HTMLElement>('.nombre')?.innerText.trim(), { timeout: 30_000 });
  return ((await vu.jsonValue()) as string).replace(/\s+/g, ' ');
}
/** Confirme par le code de cette page. */
export async function confirmer(page: Page, code = codeDe(page)): Promise<void> {
  await page.waitForSelector('[aria-label="Confirmer"] input[autocomplete="current-password"]');
  await page.evaluate((c: string) => {
    const champ = document.querySelector<HTMLInputElement>('[aria-label="Confirmer"] input[autocomplete="current-password"]')!;
    champ.value = c;
    champ.dispatchEvent(new Event('input', { bubbles: true }));
  }, code);
  await presser(page, 'Confirmer avec le code');
}
/** `hote` voit la demande de `nouveau`, au même nombre, et l'approuve. */
export async function approuver(hote: Page, nouveau: Page): Promise<void> {
  await attendre(hote, 'demande à entrer');
  const vu = await nombre(hote);
  expect(vu).toMatch(/^\d{4} \d{4}$/);
  expect(await nombre(nouveau)).toBe(vu);
  await presser(hote, 'Approuver');
  await confirmer(hote);
}
/** Le même, l'hôte étant une instance hors de la page, par le relais. */
export async function approuverPourLaPage(hote: LedgerStore, nouveau: Page): Promise<void> {
  const vu = (await nombre(nouveau)).replace(/\D/g, '');
  for (let n = 0; ; n++) {
    await serveEntryThroughRelay(hote);
    const asking = currentInvitation(hote)?.asking;
    if (asking) {
      expect(asking.number).toBe(vu);
      approveEntry(hote, asking);
      await serveEntryThroughRelay(hote);
      return;
    }
    if (n > 200) throw new Error('la page n’a rien demandé');
    await new Promise((f) => setTimeout(f, 50));
  }
}
/** La page, sur l'écran Synchronisation, entre dans le groupe de `hote` par des textes copiés. */
export async function entrerParTexte(page: Page, hote: LedgerStore): Promise<void> {
  await remplir(page, 'Invitation reçue', inviteToGroup(hote, { kind: 'appareil' }));
  await presser(page, 'Rejoindre');
  await presser(page, 'Copier ma demande');
  approveEntry(hote, (await readEntryRequest(hote, await lire(page, 'Votre demande (texte)'))).asking!);
  await remplir(page, 'Réponse de l’appareil qui invite', (await entryReplyText(hote))!.text);
  await presser(page, 'Lire la réponse');
  await attendre(page, 'Relié avec');
}
