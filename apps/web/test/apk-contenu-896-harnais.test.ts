/**
 * Harnais d'audit de #896, point 7 du « Fait quand », sans navigateur : `ci.yml` met dans l'APK un contenu
 * sans le service worker du site, et le site garde le sien. Hors registre ; niveaux marqués (D83).
 *
 * Ce qui se vérifie est ce que Vite produit avec l'environnement que chaque job lui donne, au tag poussé
 * comme à la version forcée. Les tests navigateur ne se rejouent pas quand `ci.yml` seul change ; celui-ci,
 * si. Ce que le contenu fait ensuite, dans le navigateur, est à `navigateur/apk-interface-a-jour-896.test.ts`.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
// @ts-ignore — module JavaScript sans déclaration de types
import { interpoler, jobs, étapes } from '../../../packages/gardes/workflow-a-blanc.mjs';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CI = readFileSync(path.join(WEB, '../../.github/workflows/ci.yml'), 'utf8');

/** Les variables d'un bloc `env:` dont la clé est à cette indentation. */
function env(lignes: string[], indentation: number, ctx: unknown): Record<string, string> {
  const lues: Record<string, string> = {};
  const début = lignes.findIndex((l) => l.trimEnd() === `${' '.repeat(indentation)}env:`);
  if (début < 0) return lues;
  for (const l of lignes.slice(début + 1)) {
    if (l.trim() && l.search(/\S/) <= indentation) break;
    const m = l.match(/^\s+([A-Z_]+): (.*)$/);
    if (m) lues[m[1]!] = interpoler(m[2]!, ctx);
  }
  return lues;
}

/** L'environnement que reçoit, dans chaque job qui la joue, l'étape qui lance cette commande. */
function environnements(commande: RegExp, ctx: unknown): Map<string, Record<string, string>> {
  const trouvés = new Map<string, Record<string, string>>();
  for (const [nom, job] of jobs(CI) as Map<string, { lignes: string[] }>) {
    for (const é of étapes(job.lignes) as { lignes: string[] }[]) {
      if (!é.lignes.some((l) => !/^\s*#/.test(l) && commande.test(l))) continue;
      trouvés.set(nom, { ...env(CI.split('\n'), 0, ctx), ...env(job.lignes, 4, ctx), ...env(é.lignes, 8, ctx) });
    }
  }
  return trouvés;
}

interface Contenu {
  sw: string;
  /** Un script de la page inscrit un service worker. */
  inscrit: boolean;
}
/** Une construction par réglage : le nom de la version et le sous-dossier n'y changent rien de ce qui se lit ici. */
const produits = new Map<string, Promise<Contenu>>();
function produire(donné: Record<string, string>): Promise<Contenu> {
  const clé = JSON.stringify(Object.entries(donné).filter(([k]) => k !== 'TIRELIRE_VERSION' && k !== 'TIRELIRE_BASE').sort());
  if (!produits.has(clé)) produits.set(clé, construire(donné));
  return produits.get(clé)!;
}

/** Ce que Vite produit avec cet environnement, et lui seul. */
async function construire(donné: Record<string, string>): Promise<Contenu> {
  const sortie = mkdtempSync(path.join(tmpdir(), 'tirelire-896-contenu-'));
  try {
    const { TIRELIRE_APK: _a, TIRELIRE_BASE: _b, TIRELIRE_VERSION: _v, NODE_ENV: _n, VITEST: _t, ...poste } = process.env;
    await promisify(execFile)('pnpm', ['exec', 'vite', 'build', '--outDir', sortie], { cwd: WEB, env: { ...poste, ...donné } });
    const sw = path.join(sortie, 'sw.js');
    const scripts = readdirSync(path.join(sortie, 'assets')).filter((f) => f.endsWith('.js'));
    return {
      sw: existsSync(sw) ? readFileSync(sw, 'utf8') : '',
      inscrit: scripts.some((f) => /serviceWorker\.register\(/.test(readFileSync(path.join(sortie, 'assets', f), 'utf8'))),
    };
  } finally {
    rmSync(sortie, { recursive: true, force: true });
  }
}

const événement = (ref: string, forcée: string, pr?: number) => ({
  github: { ref, sha: 'a'.repeat(40), event_name: pr ? 'pull_request' : 'push', event: { pull_request: { number: pr ?? '' } } },
  inputs: { version_forcee: !!forcée },
  needs: { prealables: { outputs: { version_forcee: forcée } } },
  vars: {},
  secrets: {},
  env: {},
});
const TAG = événement('refs/tags/v9.9.9', '');
const FORCÉE = événement('refs/heads/main', 'v9.9-abcdef0');

describe('#896 · 7. ce que la CI construit', () => {
  it.each([['au tag poussé', TAG], ['à la version forcée', FORCÉE]])('[niveau 1] C1 · %s, l’APK n’inscrit aucun service worker, et son sw.js retire celui d’avant', async (_quand, ctx) => {
    const { android } = Object.fromEntries(environnements(/run: pnpm build\s*$/, ctx));
    expect(android, 'le job android ne lance plus `pnpm build`').toBeDefined();
    const { sw, inscrit } = await produire(android!);
    expect(inscrit).toBe(false);
    expect(sw).toContain('registration.unregister()');
    expect(sw, 'le service worker de l’APK répond aux requêtes').not.toMatch(/precache|addEventListener\(\s*['"]fetch/i);
  }, 120_000);

  it('[niveau 1] C3 · le site de la recette, de la production et des aperçus garde son service worker', async () => {
    const sites = [
      ...environnements(/hebergement assembler/, TAG),
      ...environnements(/hebergement assembler/, FORCÉE),
      ...environnements(/hebergement assembler/, événement('refs/heads/main', '')),
      ...environnements(/hebergement assembler/, événement('refs/pull/12/merge', '', 12)),
    ];
    expect(new Set(sites.map(([job]) => job)).size, 'un job assemble le site, un autre les aperçus').toBeGreaterThanOrEqual(2);
    for (const [, e] of sites) {
      const { sw, inscrit } = await produire(e);
      expect(inscrit).toBe(true);
      expect(sw).toMatch(/NavigationRoute\(/);
      expect(sw).not.toContain('registration.unregister()');
    }
  }, 120_000);
});
