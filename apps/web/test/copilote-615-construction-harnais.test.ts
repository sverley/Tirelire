/**
 * Harnais d'audit de #615, points 10 et 12, dans ce paquet parce que l'application s'y construit : ce qu'elle
 * offre au copilote se construit pour la page sans module de Node, et la consigne qu'elle embarque est celle du dépôt.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build, type Rollup } from 'vite';
import { describe, expect, it } from 'vitest';

const WEB = resolve(import.meta.dirname, '..');
const CONSIGNE = resolve(WEB, '../../packages/core/consigne-llm.txt');

describe('[niveau 2] #615 · le copilote dans la construction de l’application', () => {
  it('10 · tout se construit pour la page sans module de Node, hors ce que sql.js et xlsx écartent eux-mêmes', async () => {
    const importeurs: string[] = [];
    const sortie = (await build({
      root: WEB,
      configFile: false,
      logLevel: 'silent',
      build: { target: 'es2022', write: false, minify: false, lib: { entry: resolve(WEB, 'src/lib/copilote.ts'), formats: ['es'], fileName: 'copilote' } },
      define: { __TIRELIRE_VERSION__: '""' },
      plugins: [
        svelte(),
        {
          name: 'modules-de-node',
          generateBundle() {
            for (const id of this.getModuleIds())
              if (/__vite-browser-external|^node:/.test(id)) importeurs.push(...this.getModuleInfo(id)!.importers, ...this.getModuleInfo(id)!.dynamicImporters);
          },
        },
      ],
    })) as Rollup.RollupOutput[];
    const code = [sortie].flat(2).flatMap((s) => s.output).map((o) => (o.type === 'chunk' ? o.code : '')).join('\n');
    expect(importeurs.filter((i) => !/node_modules\/(sql\.js|xlsx)\//.test(i))).toEqual([]);
    expect(code).not.toMatch(/from ["']node:|import\(["']node:/);
    expect(code).toContain('Une page n’a pas de disque');
    // 12 · la consigne embarquée, telle quelle.
    expect(code).toContain(JSON.stringify(readFileSync(CONSIGNE, 'utf8')).slice(1, 200));
  });
});
