/**
 * #593 — ce qui se vérifie sans navigateur : une seule page tient la main, et aucune n'écrase un état
 * plus récent que celui qu'elle a lu. Verrous, canal et stockage sont en mémoire, partagés par plusieurs
 * pages : chaque page est une copie neuve des modules (`vi.resetModules`), comme un onglet.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_ACCOUNT_ID } from '@tirelire/core';
import { UneSeulePage, type Canal, type Navigateur, type Verrous } from '../src/lib/uneSeulePage';
import { relaySync } from '@tirelire/core';
import { relier } from './jeuDEssai';

vi.mock('sql.js/dist/sql-wasm.wasm?url', async () => {
  const { createRequire } = await import('node:module');
  return { default: createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm') };
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Un navigateur en mémoire : un verrou par nom, sa file d'attente, son retrait ; un canal entre pages. */
function navigateurNeuf(): () => Navigateur {
  let tenu: { fin: () => void; perdre: () => void } | undefined;
  const file: Array<() => void> = [];
  const pages = new Set<Canal>();
  const suivant = () => file.shift()?.();
  const verrous: Verrous = {
    request: (_nom, o, tenir) =>
      new Promise((resolve, reject) => {
        const prendre = () => {
          const moi = { fin: () => tenu === moi && ((tenu = undefined), suivant()), perdre: () => reject(new DOMException('retiré', 'AbortError')) };
          tenu = moi;
          void Promise.resolve(tenir({})).then(() => (moi.fin(), resolve(undefined)));
        };
        if (o.steal) {
          tenu?.perdre();
          return prendre();
        }
        if (!tenu) return prendre();
        if (o.ifAvailable) return void Promise.resolve(tenir(null)).then(resolve);
        file.push(prendre);
        o.signal?.addEventListener('abort', () => {
          const i = file.indexOf(prendre);
          if (i >= 0) (file.splice(i, 1), reject(new DOMException('délai', 'AbortError')));
        });
      }),
  };
  return () => ({
    verrous,
    canal: () => {
      const c: Canal = {
        onmessage: null,
        postMessage: (data) => pages.forEach((p) => p !== c && setTimeout(() => p.onmessage?.({ data } as MessageEvent), 0)),
      };
      pages.add(c);
      return c;
    },
  });
}

const PATIENCE = { ouverture: 60, cession: 120, rappel: 20 };

describe('[niveau 4] #593 · la main', () => {
  it('une seule page l’obtient ; l’autre ne la prend pas d’elle-même quand la première part', async () => {
    const nav = navigateurNeuf();
    const [a, b] = [new UneSeulePage('x', nav(), PATIENCE), new UneSeulePage('x', nav(), PATIENCE)];
    expect(await a.ouvrir()).toBe(true);
    expect(await b.ouvrir()).toBe(false);
    a.lacher();
    await pause(100);
    expect(await new UneSeulePage('x', nav(), PATIENCE).ouvrir()).toBe(true);
  });

  it('à l’ouverture, une page qui finit de partir est attendue ; une page active répond sans attendre le délai', async () => {
    const nav = navigateurNeuf();
    const a = new UneSeulePage('x', nav(), PATIENCE);
    await a.ouvrir();
    const lente = { ...PATIENCE, ouverture: 5000 };
    const debut = Date.now();
    expect(await new UneSeulePage('x', nav(), lente).ouvrir()).toBe(false);
    expect(Date.now() - debut).toBeLessThan(1000);
    // Muette, puis partie : son verrou se rend avant le délai.
    const muet = navigateurNeuf();
    const partante = new UneSeulePage('x', { ...muet(), canal: undefined }, PATIENCE);
    await partante.ouvrir();
    setTimeout(() => partante.lacher(), 20);
    expect(await new UneSeulePage('x', muet(), lente).ouvrir()).toBe(true);
  });

  it('au geste, la page active finit d’enregistrer avant de rendre la main', async () => {
    const nav = navigateurNeuf();
    const [a, b] = [new UneSeulePage('x', nav(), PATIENCE), new UneSeulePage('x', nav(), PATIENCE)];
    await a.ouvrir();
    let enregistre = false;
    a.surPerte = async () => {
      await pause(40);
      enregistre = true;
    };
    await b.ouvrir();
    expect(await b.prendre()).toBe(false);
    expect(enregistre).toBe(true);
  });

  it('une page qui ne répond pas perd la main au délai, et l’apprend', async () => {
    const nav = navigateurNeuf();
    const [a, b] = [new UneSeulePage('x', { ...nav(), canal: undefined }, PATIENCE), new UneSeulePage('x', nav(), PATIENCE)];
    await a.ouvrir();
    let perdue = false;
    a.surPerte = async () => void (perdue = true);
    expect(await b.ouvrir()).toBe(false);
    expect(await b.prendre()).toBe(true);
    await pause(0);
    expect(perdue).toBe(true);
  });

  it('figée, la page active n’entreprend rien : la main lui est retirée au délai, et elle l’apprend au réveil', async () => {
    const nav = navigateurNeuf();
    const page = new EventTarget();
    const [a, b] = [new UneSeulePage('x', { ...nav(), page }, PATIENCE), new UneSeulePage('x', nav(), PATIENCE)];
    await a.ouvrir();
    let appels = 0;
    a.surPerte = async () => void appels++;
    page.dispatchEvent(new Event('freeze'));
    expect(await b.prendre()).toBe(true);
    await pause(10);
    expect(appels).toBe(0);
    page.dispatchEvent(new Event('resume'));
    expect(appels).toBe(1);
  });

  it('sans la capacité, ou refusée par le navigateur, la page s’ouvre', async () => {
    expect(await new UneSeulePage('x', {}).ouvrir()).toBe(true);
    expect(await new UneSeulePage('x', {}).prendre()).toBe(false);
    const refus: Verrous = { request: () => Promise.reject(new DOMException('non', 'SecurityError')) };
    expect(await new UneSeulePage('x', { verrous: refus }).ouvrir()).toBe(true);
  });
});

/** Le stockage que les pages partagent : une transaction d'écriture à la fois, abandonnée sans rien laisser. */
let magasin: Map<string, unknown>;
function stockageNeuf(): void {
  magasin = new Map();
  let tour = Promise.resolve();
  const transaction = () => {
    const actions: Array<() => void> = [];
    const essai = new Map<string, unknown>();
    let abandonnee = false;
    const tx = {
      oncomplete: undefined as undefined | (() => void),
      onabort: undefined as undefined | (() => void),
      error: null,
      abort: () => void ((abandonnee = true), tx.onabort?.()),
      objectStore: () => ({
        get: (k: string) => demander(() => (essai.has(k) ? essai.get(k) : magasin.get(k))),
        put: (v: unknown, k: string) => demander(() => void essai.set(k, v)),
        delete: (k: string) => demander(() => void essai.set(k, undefined)),
      }),
    };
    const demander = (f: () => unknown) => {
      const r: { result?: unknown; onsuccess?: () => void } = {};
      actions.push(() => ((r.result = f()), r.onsuccess?.()));
      return r;
    };
    tour = tour.then(async () => {
      while (actions.length && !abandonnee) (await pause(0), actions.shift()!());
      if (abandonnee) return;
      for (const [k, v] of essai) v === undefined ? magasin.delete(k) : magasin.set(k, v);
      tx.oncomplete?.();
    });
    return tx;
  };
  const base = { createObjectStore: () => undefined, transaction, close: () => undefined };
  Object.assign(globalThis, {
    indexedDB: { open: () => { const r: { result: unknown; onsuccess?: () => void } = { result: base }; setTimeout(() => r.onsuccess?.(), 0); return r; } },
    window: { addEventListener: () => undefined, removeEventListener: () => undefined },
  });
}

async function page() {
  vi.resetModules();
  return import('../src/lib/db');
}
const op = (id: string) => ({ id, accountId: MAIN_ACCOUNT_ID, origin: 'manual', date: '2026-09-01', label: id, normalizedLabel: id, amount: -100, state: 'untreated' }) as never;
const ids = (s: { load(): { operations: Array<{ id: string }> } }) => s.load().operations.map((o) => o.id).sort();

describe('[niveau 4] #593 · aucune page n’écrase un état plus récent que celui qu’elle a lu', () => {
  beforeEach(stockageNeuf);

  it('saisie, import d’un fichier, effacement : la page dépassée est refusée, l’autre garde tout', async () => {
    const [pa, pb] = [await page(), await page()];
    let prevenue = false;
    const a = await pa.openStore(undefined, () => (prevenue = true));
    const b = await pb.openStore();
    b.store.upsert('operations', op('de-b'));
    await b.flush();
    const copie = a.store.export();

    a.store.upsert('operations', op('de-a'));
    await pause(700); // l'enregistrement de lui-même, après un changement
    expect(prevenue).toBe(true);
    await expect(a.flush()).rejects.toBeInstanceOf(pa.EtatPlusRecent);
    await expect(a.vider()).rejects.toBeInstanceOf(pa.EtatPlusRecent);
    await expect(pa.openStore(copie)).rejects.toBeInstanceOf(pa.EtatPlusRecent);
    await expect(pa.eraseStore()).rejects.toBeInstanceOf(pa.EtatPlusRecent);

    expect(ids((await (await page()).openStore()).store)).toEqual(['de-b']);
  });

  it('scellé, un état refuse la page à qui la main a été retirée, même si rien n’a été écrit depuis', async () => {
    const [pa, pb] = [await page(), await page()];
    const a = await pa.openStore();
    a.store.upsert('operations', op('avant'));
    await a.flush();
    await pb.scellerLEtat();
    const b = await pb.openStore();
    expect(ids(b.store)).toEqual(['avant']);
    a.store.upsert('operations', op('au-reveil'));
    await expect(a.flush()).rejects.toBeInstanceOf(pa.EtatPlusRecent);
    b.store.upsert('operations', op('de-b'));
    await b.flush();
    expect(ids((await (await page()).openStore()).store)).toEqual(['avant', 'de-b']);
  });

  it('les données enregistrées sans marque, par une version d’avant, s’ouvrent et s’enregistrent ; des données effacées par le navigateur aussi', async () => {
    const a = await (await page()).openStore();
    a.store.upsert('operations', op('ancienne'));
    await a.flush();
    magasin.delete('marque');
    const b = await (await page()).openStore();
    expect(ids(b.store)).toEqual(['ancienne']);
    b.store.upsert('operations', op('neuve'));
    await b.flush();
    magasin.clear();
    b.store.upsert('operations', op('apres'));
    await b.flush();
    expect(ids((await (await page()).openStore()).store)).toEqual(['ancienne', 'apres', 'neuve']);
  });

  it('deux premières ouvertures ensemble : aucune n’échoue, et rien ne s’écrase', async () => {
    const [pa, pb] = [await page(), await page()];
    const [a, b] = await Promise.all([pa.openStore(), pb.openStore()]);
    a.store.upsert('operations', op('de-a'));
    b.store.upsert('operations', op('de-b'));
    const r = await Promise.allSettled([a.flush(), b.flush()]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  });

  it('fermée, une base n’écrit plus rien', async () => {
    const a = await (await page()).openStore();
    a.store.upsert('operations', op('x'));
    a.fermer();
    await pause(500);
    expect(ids((await (await page()).openStore()).store)).toEqual([]);
  });
});

describe('[niveau 4] #593 · une synchronisation par le relais s’arrête quand la page perd la main', () => {
  beforeEach(stockageNeuf);

  it('rien ne se reçoit ni ne se dépose après l’arrêt', async () => {
    const a = await (await page()).openStore();
    relier(a.store);
    a.store.upsert('operations', op('x'));
    const arret = new AbortController();
    const methodes: string[] = [];
    vi.stubGlobal('fetch', async (_u: string, o?: RequestInit) => {
      methodes.push(o?.method ?? 'GET');
      arret.abort(); // la main se perd pendant l'échange
      return new Response(JSON.stringify({ latest: 0, records: [] }));
    });
    try {
      await expect(relaySync(a.store, { url: 'https://relais.invalid' }, undefined, arret.signal)).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(methodes).toEqual(['GET']);
  });
});
