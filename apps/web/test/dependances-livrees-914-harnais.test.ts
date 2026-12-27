/**
 * Harnais d'audit de #914, point 6 : test du codeur, retenu au niveau 2 comme le reste du point
 * (`packages/gardes/publication-sure-914-harnais.test.mjs`). Ce que la construction met dans le site est confronté aux avis publics : chaque paquet
 * qui s'y trouve est une dépendance de production, ou l'un de ceux que `avis.mjs` nomme (`CONSTRUITES`).
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
// @ts-expect-error : module sans types
import { CONSTRUITES } from '../../../packages/gardes/avis.mjs';

const WEB = path.resolve(import.meta.dirname, '..');
const lancer = promisify(execFile);

interface Arbre {
  dependencies?: Record<string, Arbre>;
}
const noms = (a: Arbre, vus = new Set<string>()): Set<string> => {
  for (const [nom, d] of Object.entries(a.dependencies ?? {})) noms(d, vus.add(nom));
  return vus;
};

it('[niveau 2] chaque paquet du site construit est confronté aux avis publics', async () => {
  const sortie = mkdtempSync(path.join(tmpdir(), 'tirelire-914-site-'));
  try {
    const { NODE_ENV: _n, VITEST: _v, ...env } = process.env;
    await lancer('pnpm', ['exec', 'vite', 'build', '--sourcemap', '--outDir', sortie], { cwd: WEB, env });
    const cartes = readdirSync(sortie, { recursive: true }).map(String).filter((f) => f.endsWith('.map'));
    const livres = new Set<string>();
    for (const f of cartes) {
      for (const s of JSON.parse(readFileSync(path.join(sortie, f), 'utf8')).sources as string[]) {
        const nom = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(s)?.[1];
        if (nom) livres.add(nom);
      }
    }
    expect(livres).toContain('svelte');
    expect(livres).toContain('workbox-core');
    const { stdout } = await lancer('pnpm', ['list', '-r', '--prod', '--depth', 'Infinity', '--json'], { cwd: WEB, env, maxBuffer: 2 ** 28 });
    const production = noms({ dependencies: Object.fromEntries((JSON.parse(stdout) as Arbre[]).map((a, i) => [String(i), a])) });
    expect([...livres].filter((n) => !production.has(n) && !CONSTRUITES.test(n))).toEqual([]);
  } finally {
    rmSync(sortie, { recursive: true, force: true });
  }
}, 180_000);
