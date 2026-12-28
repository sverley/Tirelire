/**
 * Le stockage d'une vraie page, pour les tests navigateur (#908) : lu et écrit par l'entrée commune (`../garde.ts`), qui le
 * rend de la même façon sans protection et sous un profil. La page ne déchiffre rien : elle rend ses entrées telles quelles.
 */
import type { Page } from 'puppeteer-core';
import type { ProfileSecret } from '@tirelire/core';
import { secretDe } from '../harnais';
import { aEcrire, profilDuBrut, regarder, type Brut } from '../garde';

/** Des octets, en ce que `evaluate` sait passer. */
type Passe = { octets: string } | { liste: Passe[] } | { valeur: unknown };
const depuis = (p: Passe): unknown => ('octets' in p ? new Uint8Array(Buffer.from(p.octets, 'base64')) : 'liste' in p ? p.liste.map(depuis) : p.valeur);
const vers = (v: unknown): Passe => (v instanceof Uint8Array ? { octets: Buffer.from(v).toString('base64') } : { valeur: v });

/** Toutes les entrées de la base et de `localStorage`, telles quelles, avec le numéro de la base. */
export async function stockageBrut(page: Page): Promise<Brut & { version: number }> {
  const { version, base, local } = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((oui, non) => {
      const r = indexedDB.open('tirelire');
      r.onsuccess = () => oui(r.result);
      r.onerror = () => non(r.error);
    });
    const passer = (v: unknown): unknown => {
      if (v instanceof Uint8Array) {
        let s = '';
        for (let i = 0; i < v.length; i += 0x8000) s += String.fromCharCode(...v.subarray(i, i + 0x8000));
        return { octets: btoa(s) };
      }
      return Array.isArray(v) ? { liste: v.map(passer) } : { valeur: v };
    };
    try {
      if (!db.objectStoreNames.contains('files')) return { version: db.version, base: [], local: { ...localStorage } };
      const magasin = db.transaction('files').objectStore('files');
      const [cles, valeurs] = [magasin.getAllKeys(), magasin.getAll()];
      await new Promise((fin) => (valeurs.onsuccess = fin));
      return { version: db.version, base: cles.result.map((c, i) => [c, passer(valeurs.result[i])]), local: { ...localStorage } };
    } finally {
      db.close();
    }
  });
  return { version, base: new Map((base as Array<[string, Passe]>).map(([c, v]) => [c, depuis(v)])), local: local as Record<string, string> };
}

/** Ce que cette page garde ; `secret`, celui de son profil si l'appareil est protégé : le code par lequel la page est passée, sinon à donner. */
export async function gardeDe(page: Page, secret = secretDe(page)) {
  const brut = await stockageBrut(page);
  return regarder(brut, secret && (await profilDuBrut(brut, secret)));
}

/** Écrit ces entrées telles quelles dans la base de la page ; `null` ôte. */
export async function ecrireBrut(page: Page, entrees: Array<[string, unknown]>): Promise<void> {
  await page.evaluate(
    async (donnees) => {
      const db = await new Promise<IDBDatabase>((oui, non) => {
        const r = indexedDB.open('tirelire');
        r.onupgradeneeded = () => r.result.createObjectStore('files');
        r.onsuccess = () => oui(r.result);
        r.onerror = () => non(r.error);
      });
      const tx = db.transaction('files', 'readwrite');
      const magasin = tx.objectStore('files');
      for (const [cle, p] of donnees as Array<[string, { octets?: string; valeur?: unknown }]>) {
        const v = p.octets === undefined ? p.valeur : Uint8Array.from(atob(p.octets), (c) => c.charCodeAt(0));
        if (v === null) magasin.delete(cle);
        else magasin.put(v, cle);
      }
      await new Promise<void>((oui, non) => {
        tx.oncomplete = () => oui();
        tx.onabort = () => non(tx.error);
      });
      db.close();
    },
    entrees.map(([c, v]) => [c, vers(v)]) as never,
  );
}

/** Change ce que cette page garde d'un jeu, comme une autre page l'aurait fait. */
export async function poserDansLaPage(page: Page, donne: Parameters<typeof aEcrire>[2], id = 'premier', secret: ProfileSecret | undefined = secretDe(page)): Promise<void> {
  const profil = secret && (await profilDuBrut(await stockageBrut(page), secret));
  await ecrireBrut(page, aEcrire(profil, id, donne));
}
