// @vitest-environment jsdom
/** Tests du codeur de #604, à l'écran et par le relais : le signal d'un appareil dont l'heure est en avance. */
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { exportBundle, LedgerStore } from '@tirelire/core';
import { app, ouvrirLApplication, rendu, t } from './ecran';
import { relaySync } from '../src/lib/relay';

const JOUR = 86_400_000;
/** L'horloge simulée avance un peu pendant l'import : une marge, pour rester au même nombre de jours. */
const HEURE = 3_600_000;
const A = 'aaaaaaaaaaaa';
const texte = (nom: string, jours: string) =>
  `L'heure de « ${nom} » a ${jours} d'avance sur celle de cet appareil. Vérifiez la date et l'heure des deux appareils : une heure fausse peut faire retenir la mauvaise version d'une ligne modifiée des deux côtés.`;
const page = () => t(document.body);
const autre = async (avance: { ms: number }, siteId = A) => LedgerStore.create({ sqlJs: await initSqlJs(), siteId, now: () => Date.now() + avance.ms });
const bouton = (libelle: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === libelle);

/** « Importer un paquet… », dans Réglages. */
async function importer(store: LedgerStore, nom?: string) {
  app.go('settings');
  await rendu();
  const champ = document.querySelector<HTMLInputElement>('input[type=file][accept^=".json"]')!;
  const contenu = JSON.stringify(exportBundle(store, undefined, nom));
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ text: async () => contenu }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await vi.waitFor(() => expect(page()).toContain('lignes mises à jour'));
  await rendu();
}

describe('[niveau 4] #604 · 6. le signal à l’écran', () => {
  it('un paquet importé dans Réglages le montre au bandeau, qui mène à Synchronisation ; « J’ai vu » le retire, un échange suivant le remontre, l’heure corrigée le retire', async () => {
    await ouvrirLApplication();
    const avance = { ms: 365 * JOUR + HEURE };
    const a = await autre(avance);
    await importer(a, 'Téléphone');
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
    expect(page()).toContain(texte('Téléphone', '1 jour'));
    await importer(await autre({ ms: 2 * JOUR + HEURE }, 'cccccccccccc'));
    expect(page()).toContain(texte('cccccccccccc', '2 jours'));
    expect(JSON.stringify(app.store.instanceState())).not.toContain('clockAhead');

    avance.ms = 0;
    await importer(a);
    expect(app.clocksAhead.map((s) => s.site)).toEqual(['cccccccccccc']);
  });

  it('par le relais : chaque instance entendue, dans l’ordre des dépôts ; le dernier décide', async () => {
    const depots: Array<{ id: number; site: string }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
      const q = new URL(url).searchParams;
      return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== q.get('site') && d.id > Number(q.get('after'))) }));
    });
    try {
      const cfg = { url: 'https://relais.exemple.invalid', room: 'salon', passphrase: 'phrase inventée' };
      const avance = { ms: 10 * JOUR };
      const a = await autre(avance);
      const b = await autre({ ms: 0 }, 'bbbbbbbbbbbb');
      a.setSetting('periodStartDay', 5);
      await relaySync(a, cfg, 'Téléphone');
      expect((await relaySync(b, cfg)).heard).toEqual([{ site: A, clockAhead: { site: A, name: 'Téléphone', days: 10 } }]);
      a.setSetting('periodStartDay', 6);
      await relaySync(a, cfg, 'Téléphone');
      avance.ms = 0;
      a.setSetting('periodStartDay', 7);
      await relaySync(a, cfg, 'Téléphone');
      expect((await relaySync(b, cfg)).heard.map((h) => h.clockAhead?.days)).toEqual([10, undefined]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
