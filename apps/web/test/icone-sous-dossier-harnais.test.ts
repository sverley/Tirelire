/**
 * Harnais d'audit de #178, composé parmi les tests du codeur (D83), au niveau 3 : sans lui, l'icône
 * manquerait à l'en-tête, rien d'autre ne serait faux.
 *
 * « Fait quand » 1 : l'application, construite pour une base comme par l'assembleur (`TIRELIRE_BASE`)
 * dans un dossier temporaire, demande l'icône sous cette base, et le site construit la porte.
 * « Fait quand » 2 et 3 : les sources de l'interface sont relues, et le relevé est éprouvé sur des
 * exemples.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { build, type Rollup } from 'vite';
import { describe, expect, test } from 'vitest';

/** Les adresses de `icon.svg` écrites dans l'application construite pour cette base, et si le site la porte. */
async function construire(base: string): Promise<{ adresses: string[]; porte: boolean }> {
  const sortie = mkdtempSync(resolve(tmpdir(), 'tirelire-icone-'));
  const avant = process.env.TIRELIRE_BASE;
  try {
    process.env.TIRELIRE_BASE = base;
    const produit = await build({ root: process.cwd(), logLevel: 'silent', build: { outDir: sortie } });
    const code = [produit as Rollup.RollupOutput | Rollup.RollupOutput[]]
      .flat()
      .flatMap((r) => r.output)
      .map((o) => (o.type === 'chunk' ? o.code : ''))
      .join('\n');
    const adresses = [...code.matchAll(/["'`]([^"'`\s]*icon\.svg)["'`]/g)].map((m) => m[1]!);
    return { adresses, porte: existsSync(resolve(sortie, 'icon.svg')) };
  } finally {
    if (avant === undefined) delete process.env.TIRELIRE_BASE;
    else process.env.TIRELIRE_BASE = avant;
    rmSync(sortie, { recursive: true, force: true });
  }
}

/**
 * Les chemins absolus vers un fichier (`/nom.ext`) qu'une source de l'interface charge : entre
 * guillemets (attribut, chaîne, `@import`), derrière `url(`, ou en attribut sans guillemets. `//…`
 * est une adresse d'un autre hôte, et les commentaires ne chargent rien.
 */
function cheminsAbsolus(source: string): string[] {
  const code = source.replace(/<!--[\s\S]*?-->|(?<![^\s{};(),=>])\/\*[\s\S]*?\*\/|(?<![:"'`(=\\/])\/\/.*$/gm, ' ');
  const motif = /(?:["'`]|url\(\s*|\b(?:src|href|poster|data)=)(\/(?![/*])[^\s"'`()<>]*\.[A-Za-z0-9]{2,11}(?:[?#][^\s"'`()<>]*)?)(?=["'`)\s>]|$)/gm;
  return [...code.matchAll(motif)].map((m) => m[1]!);
}

describe("[niveau 3] #178 · l'interface charge ses fichiers sous la base du site", () => {
  test.each(['/', '/pr-12/', '/tirelire/'])("[niveau 3] base %s : l'application construite y demande l'icône de l'en-tête", async (base) => {
    expect(await construire(base)).toEqual({ adresses: [`${base}icon.svg`], porte: true });
  });

  test("[niveau 3] aucune source de l'interface ne charge un fichier par un chemin qui ignore la base", () => {
    const src = resolve(process.cwd(), 'src');
    const fautifs = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.(svelte|ts|js|css|html)$/.test(f))
      .flatMap((f) => cheminsAbsolus(readFileSync(resolve(src, f), 'utf8')).map((c) => `src/${f} : ${c}`));
    expect(fautifs).toEqual([]);
  });

  test('[niveau 3] le relevé voit un tel chemin dans un composant comme dans une feuille de style', () => {
    for (const s of [
      '<img src="/icon.svg" alt="" />',
      '<img src=/icon.svg>',
      "const u = '/a/b.png';",
      'fetch(`/sync.php?x=1`)',
      '.a { background: url(/fond.png); }',
      '.a { background: url("/fond.png"); }',
      "@import '/theme.css';",
      '<input accept="image/*" /><img src="/icon.svg" /><style>/* cadre */</style>',
    ])
      expect(cheminsAbsolus(s), s).toHaveLength(1);
    for (const s of [
      '<img src="{import.meta.env.BASE_URL}icon.svg" />',
      '<a href="https://exemple.fr/a.png">',
      "const u = '//exemple.fr/a.png';",
      "// servi à '/icon.svg'",
      '<!-- "/icon.svg" -->',
      "const r = '/';",
    ])
      expect(cheminsAbsolus(s), s).toEqual([]);
  });
});
