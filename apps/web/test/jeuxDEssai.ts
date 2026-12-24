/** Plusieurs jeux de données dans l'application montée sans navigateur (#299) : ses gestes, et ce que le navigateur garde de chacun. Données inventées (D84). */
import { expect } from 'vitest';
import { createInvitation, readInvitation, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, ecran, pause, rendu, t, tous } from './ecran';
import { ecrire, neuf, RELAIS, sync } from './salonDEssai';

export const page = () => t(document.body);
export const cleDe = (s: LedgerStore) => readInvitation(createInvitation(s)).key;
export const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom || b.getAttribute('aria-label') === nom);
export const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector<HTMLInputElement>('input, textarea');
export async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
export async function donner(libelle: string, octets: Uint8Array) {
  const i = champ(libelle)!;
  Object.defineProperty(i, 'files', { configurable: true, value: [{ arrayBuffer: async () => octets.slice().buffer }] });
  i.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
/** Le magasin où l'application garde ses données. */
export async function magasin(mode: IDBTransactionMode = 'readonly'): Promise<IDBObjectStore> {
  const db = await new Promise<IDBDatabase>((fin) => {
    const r = indexedDB.open('tirelire', 1);
    r.onsuccess = () => fin(r.result);
  });
  return db.transaction('files', mode).objectStore('files');
}
/** Tout ce que le navigateur garde, entrée par entrée. */
export async function garde(): Promise<Record<string, unknown>> {
  const { lieuDe } = await import('../src/lib/jeux');
  const m = await magasin();
  const cles = ['jeux.json', ...['premier', ...app.jeux.map((j) => j.id)].flatMap((id) => [lieuDe(id).fichier, lieuDe(id).instance, lieuDe(id).marque])];
  const lu: Record<string, unknown> = {};
  await Promise.all(
    [...new Set(cles)].map(
      (c) =>
        new Promise<void>((fin) => {
          const r = m.get(c);
          r.onsuccess = () => {
            if (r.result !== undefined) lu[c] = r.result instanceof Uint8Array ? Buffer.from(r.result).toString('base64') : r.result;
            fin();
          };
        }),
    ),
  );
  return lu;
}
/** Ce que le navigateur garde du premier jeu : le même fichier, le même état à côté. */
export const duPremier = async () => Object.fromEntries(Object.entries(await garde()).filter(([c]) => !c.startsWith('jeu')));
export const categorie = (id: string) => app.upsert('categories', { id, name: `Catégorie ${id}`, nature: 'expense' });
export const aLaCategorie = (id: string) => app.ledger.categories.some((c) => c.id === id);

/**
 * Attend que l'application ait retenu le jeu ouvert, ce qu'elle fait après l'avoir montré : pour la page, et, s'il y en a
 * plusieurs, pour le prochain lancement (`dernier`, dans `jeux.json`). À attendre à chaque jeu ouvert : ce qui reste à
 * retenir d'un jeu d'avant ferait passer `dernier` par lui.
 */
export async function retenu(): Promise<void> {
  const { lireLesJeux } = await import('../src/lib/jeux');
  for (let i = 0; i < 200; i++) {
    const { jeux, dernier } = await lireLesJeux();
    if (sessionStorage.getItem('tirelire.jeu') === app.jeu && (jeux.length < 2 || dernier === app.jeu)) return;
    await pause(10);
  }
  throw new Error('le jeu ouvert n’a pas été retenu');
}

/** Un second jeu, vide, par l'écran. Le premier porte la catégorie « foyer ». Rend le second. */
export async function deuxJeux(): Promise<string> {
  categorie('foyer');
  await retenu();
  await ecran('Jeux de données');
  await presser('Créer un jeu de données');
  await presser('Créer un jeu vide');
  await attendre(() => app.jeu !== 'premier', 'le second jeu');
  await retenu();
  return app.jeu;
}
export async function ouvrir(id: string) {
  expect(await app.ouvrirJeu(id)).toBe(true);
  await rendu();
}
/** Un autre appareil, son jeu déposé au relais, et son invitation. */
export async function invite(nom: string): Promise<{ a: LedgerStore; texte: string }> {
  const a = await neuf(nom);
  ecrire(a, `chez-${nom}`);
  createInvitation(a);
  setRelayAddress(a, RELAIS.url);
  await sync(a);
  return { a, texte: createInvitation(a, { name: 'Ordinateur' }) };
}
/** Le navigateur n'accepte plus rien, le temps d'un geste. */
export async function sansStockage(geste: () => Promise<unknown>): Promise<void> {
  const vrai = indexedDB.open;
  indexedDB.open = (() => {
    const r = { error: new Error('plus de place') } as unknown as { onerror?: () => void };
    setTimeout(() => r.onerror?.(), 0);
    return r;
  }) as unknown as typeof indexedDB.open;
  try {
    await geste();
  } finally {
    indexedDB.open = vrai;
  }
}
