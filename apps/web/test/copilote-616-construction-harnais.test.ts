/** Harnais d'audit de #616, hors registre, point 2 (test du codeur ; un fichier à part : la construction ne se joue pas sous jsdom) : dans la construction, l'application ne charge la table des commandes et la consigne qu'à la demande. */
import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build, type Rollup } from 'vite';
import { describe, expect, it } from 'vitest';

const WEB = resolve(import.meta.dirname, '..');

describe('[niveau 3] #616 · 2. ce que l’application charge', () => {
  it('ni la table, ni la consigne, ni le format du budget JSON ne sont dans ce que la page charge à l’ouverture', async () => {
    const sortie = (await build({
      root: WEB,
      configFile: false,
      logLevel: 'silent',
      build: { target: 'es2022', write: false, minify: false },
      define: { __TIRELIRE_VERSION__: '""' },
      plugins: [svelte(), { name: 'sans-service-worker', resolveId: (id) => (id === 'virtual:pwa-register' ? '\0pwa' : null), load: (id) => (id === '\0pwa' ? 'export const registerSW = () => async () => {};' : null) }],
    })) as Rollup.RollupOutput;
    const morceaux = new Map(sortie.output.filter((o) => o.type === 'chunk').map((o) => [o.fileName, o]));
    const ouverts = new Set<string>();
    const suivre = (nom: string) => {
      if (ouverts.has(nom)) return;
      ouverts.add(nom);
      morceaux.get(nom)?.imports.forEach(suivre);
    };
    for (const m of morceaux.values()) if (m.isEntry) suivre(m.fileName);
    const temoins = ['Le moteur calcule, tu cites', 'La ligne de commande de Tirelire lit un fichier', 'tirelire-budget` |'];
    const code = (noms: Iterable<string>) => [...noms].map((n) => morceaux.get(n)?.code ?? '').join('\n');
    expect(temoins.filter((x) => code(ouverts).includes(x))).toEqual([]);
    expect(code(morceaux.keys())).toContain(temoins[0]);
  }, 120_000);
});
