// @vitest-environment jsdom
// Harnais d'audit de #604, second fichier : niveau 2, hors registre. Le premier est
// packages/core/test/horloge-en-avance-604-harnais.test.ts.
/** Le signal d'un appareil dont l'heure est en avance, à l'écran et par le relais (points 4 à 6), sans navigateur. */
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { LedgerStore, makeBundleFile, memoryTransportPair, runSync, setRelayAddress, type Transport } from '@tirelire/core';
import { app, ouvrirLApplication, ouvrirLesSignaux, rendu, t } from './ecran';
import { relaySync } from '../src/lib/relay';
import { relie, relier } from './jeuDEssai';

const JOUR = 86_400_000;
/** L'horloge simulée avance un peu pendant l'import : une marge, pour rester au même nombre de jours. */
const HEURE = 3_600_000;
const A = 'aaaaaaaaaaaa';
const texte = (nom: string, jours: string) =>
  `L'heure de « ${nom} » a ${jours} d'avance sur celle de cet appareil. Vérifiez la date et l'heure des deux appareils : une heure fausse peut faire retenir la mauvaise version d'une ligne modifiée des deux côtés.`;
const page = () => t(document.body);
const autre = async (avance: { ms: number }, siteId = A) => relie({ sqlJs: await initSqlJs(), siteId, now: () => Date.now() + avance.ms });
const bouton = (libelle: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === libelle);

/** Le direct sans navigateur : la connexion est faite, le transport est en mémoire ; l'écran et l'échange sont les vrais. */
let transportDIci: Transport;
vi.doMock('../src/lib/webrtc', () => ({
  WebRtcPeer: class {
    connected = Promise.resolve();
    acceptOffer = async () => ({ code: 'réponse inventée' });
    transport = () => transportDIci;
    close() {}
  },
}));
const RELAIS = { url: 'https://relais.exemple.invalid' };
/** Un relais en mémoire, à la place du réseau. */
function relaisEnMemoire(): void {
  const depots: Array<{ id: number; site: string }> = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
    const q = new URL(url).searchParams;
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== q.get('site') && d.id > Number(q.get('after'))) }));
  });
}

/** L'application entre dans le jeu d'essai, comme après « Rejoindre ». */
function relierLApplication(): void {
  relier(app.store);
  app.reload();
}

/** « Importer un paquet… », dans Réglages. */
async function importer(store: LedgerStore, nom?: string) {
  app.switchTab('plan'); // quitter Réglages efface ce que dit l'import d'avant
  await rendu();
  app.go('settings');
  await rendu();
  const champ = document.querySelector<HTMLInputElement>('input[type=file][accept^=".json"]')!;
  const contenu = (await makeBundleFile(store, undefined, nom)).text;
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ text: async () => contenu }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(() => expect(page()).toContain('lignes mises à jour'));
  await rendu();
}

describe('[niveau 2] #604 · 6. le signal à l’écran', () => {
  it('un paquet importé dans Réglages le montre au bandeau, qui mène à Synchronisation ; « J’ai vu » le retire, un échange suivant le remontre, l’heure corrigée le retire', async () => {
    await ouvrirLApplication();
    relierLApplication();
    const avance = { ms: 365 * JOUR + HEURE };
    const a = await autre(avance);
    await importer(a, 'Téléphone');
    await ouvrirLesSignaux();
    expect(page()).toContain(texte('Téléphone', '365 jours'));
    bouton('Voir')[0]!.click();
    await rendu();
    expect(app.view).toBe('sync');
    expect(page().split("L'heure de").length).toBe(2);
    bouton('J’ai vu')[0]!.click();
    await rendu();
    expect(page()).not.toContain("d'avance");

    avance.ms = JOUR + HEURE;
    await importer(a);
    await importer(a);
    expect(app.clocksAhead).toEqual([{ site: A, name: 'Téléphone', days: 1 }]);
    await ouvrirLesSignaux();
    expect(page()).toContain(texte('Téléphone', '1 jour'));
    await importer(await autre({ ms: 2 * JOUR + HEURE }, 'cccccccccccc'));
    await ouvrirLesSignaux();
    expect(page()).toContain(texte('cccccccccccc', '2 jours'));
    expect(JSON.stringify(app.store.instanceState())).not.toContain('clockAhead');

    avance.ms = 0;
    await importer(a);
    expect(app.clocksAhead.map((s) => s.site)).toEqual(['cccccccccccc']);
  });

  it('par le relais : chaque instance entendue, dans l’ordre des dépôts ; le dernier décide', async () => {
    relaisEnMemoire();
    try {
      const avance = { ms: 10 * JOUR };
      const a = await autre(avance);
      const b = await autre({ ms: 0 }, 'bbbbbbbbbbbb');
      a.setSetting('periodStartDay', 5);
      await relaySync(a, RELAIS, 'Téléphone');
      // Ses lignes, puis la demande qu'elle dépose en rejoignant le jeu (#741).
      const entendue = { site: A, clockAhead: { site: A, name: 'Téléphone', days: 10 } };
      expect((await relaySync(b, RELAIS)).heard).toEqual([entendue, entendue]);
      a.setSetting('periodStartDay', 6);
      await relaySync(a, RELAIS, 'Téléphone');
      avance.ms = 0;
      a.setSetting('periodStartDay', 7);
      await relaySync(a, RELAIS, 'Téléphone');
      expect((await relaySync(b, RELAIS)).heard.map((h) => h.clockAhead?.days)).toEqual([10, undefined]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('à l’écran Synchronisation : l’échange en direct signale l’appareil en avance, le relais aussi, et l’heure corrigée ne se signale plus', async () => {
    relaisEnMemoire();
    try {
      await ouvrirLApplication();
      relierLApplication();
      setRelayAddress(app.store, RELAIS.url);
      app.go('sync');
      await rendu();
      const avance = { ms: 365 * JOUR + HEURE };
      const a = await autre(avance);
      const [ici, la] = memoryTransportPair();
      transportDIci = ici;
      bouton('Répondre à un code')[0]!.click();
      await rendu();
      const code = [...document.querySelectorAll('textarea')].at(-1)!;
      code.value = 'offre inventée';
      code.dispatchEvent(new Event('input', { bubbles: true }));
      await rendu();
      const pair = runSync(a, la, { name: 'Téléphone' });
      bouton('Répondre')[0]!.click();
      expect(await pair).not.toHaveProperty('clockAhead');
      await vi.waitFor(() => expect(page()).toContain('Synchronisé avec Téléphone'));
      expect(page()).toContain(texte('Téléphone', '365 jours'));

      const parLeRelais = async (jours: number, reglage: number) => {
        avance.ms = jours * JOUR + (jours ? HEURE : 0);
        a.setSetting('periodStartDay', reglage);
        await relaySync(a, RELAIS, 'Téléphone');
        bouton('Synchroniser maintenant')[0]!.click();
        await rendu();
        await vi.waitFor(() => expect(bouton('Synchroniser maintenant').length).toBe(1), { timeout: 10_000 });
        await rendu();
        expect(page()).toMatch(/Relais : \d+ lignes déposées, 1 paquets reçus/);
      };
      await parLeRelais(10, 5);
      expect(page()).toContain(texte('Téléphone', '10 jours'));
      await parLeRelais(0, 6);
      expect(page()).not.toContain("d'avance");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
