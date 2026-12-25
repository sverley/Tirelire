/**
 * #43, retour 3 de l'audit : un geste que le dépôt refuse, la ventilation venant d'une version plus récente, n'annonce
 * rien. Le parcours est dans `versions-differentes-43-ecran-harnais.test.ts` ; ici, les sources de tous les écrans.
 */
import { describe, expect, it } from 'vitest';
// Les sources telles quelles : ce que chaque message suit se lit là, pour les gestes que rien ne fait refuser aujourd'hui.
const sources = import.meta.glob(['../src/**/*.svelte', '../src/**/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('[niveau 4] #43 — rien ne s’annonce après un refus', () => {
  it('aucun écran n’affiche un message après une écriture dont il ignore le refus', () => {
    const fautes: string[] = [];
    for (const [nom, texte] of Object.entries(sources)) {
      const lignes = texte.split('\n');
      lignes.forEach((l, i) => {
        if (!/^\s*app\.apply(Ecriture|Patch|PatchQuiet)\(/.test(l)) return;
        const suite = lignes.slice(i + 1, i + 12);
        const fin = suite.findIndex((x) => /^ {2}\}/.test(x));
        if (suite.slice(0, fin < 0 ? undefined : fin).some((x) => /\b(saved|message\w*|enregistrees|repondus)\s*=|onfermer\(/.test(x))) fautes.push(`${nom}:${i + 1}`);
      });
    }
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    expect(fautes).toEqual([]);
  });
});
