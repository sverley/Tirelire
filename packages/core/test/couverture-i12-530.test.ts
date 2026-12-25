/**
 * Test du codeur de #530, points 7 et 8, que l'auditeur n'a pas retenu : les fonctions de l'écran Bilan
 * faites par une commande ; et de #564, point 3 : l'exception d'I12, portée par ses quatre fonctions seules. La couverture elle-même, ses règles et leurs témoins sont au harnais du
 * registre d'I12, `couverture-i12-harnais.test.ts`.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import { COMMANDES, INTERNES } from '../bin/commandes.js';

const RACINE = resolve(import.meta.dirname, '../../..');
const RAISONS_DE_L_INTERFACE = new Set(['afficher', 'saisir', 'dette', 'exception']);

/** Les noms que les fichiers de l'interface importent ou réexportent de `@tirelire/core`, types exclus. */
function appeleesParLInterface(): Map<string, string[]> {
  const fichiers = spawnSync('git', ['ls-files', 'apps/web/src'], { cwd: RACINE, encoding: 'utf8' })
    .stdout.split('\n')
    .filter((f) => /\.(ts|svelte)$/.test(f));
  const appelees = new Map<string, string[]>();
  for (const f of fichiers) {
    const texte = readFileSync(join(RACINE, f), 'utf8');
    for (const m of texte.matchAll(/(?:import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*'@tirelire\/core'/g)) {
      if (m[1]) continue;
      for (const n of m[2]!.split(',')) {
        const nom = n.trim().replace(/\s+as\s+\w+$/, '');
        if (nom && !nom.startsWith('type ')) appelees.set(nom, [...(appelees.get(nom) ?? []), f]);
      }
    }
  }
  return appelees;
}

describe('[niveau 4] #530 · 7 et 8. Chaque fonction du cœur, faite par une commande ou déclarée interne', () => {
  const interface_ = appeleesParLInterface();

  it('les fonctions de l’écran Bilan sont faites par une commande ; ce que l’interface appelle sans commande est déclaré pour afficher, saisir, la dette ou l’exception', () => {
    const faites = new Set<unknown>(COMMANDES.flatMap((c) => c.fait));
    for (const n of ['lastPeriods', 'readBudgetComparison', 'reviewCategories', 'reviewProvisionsAt', 'reviewReplenishments', 'automationsByRank', 'automationLabel', 'readBudgetAhead', 'readReviewAlerts', 'reviewAverage', 'reviewGap', 'reviewRowShown', 'adoptSuggestion', 'readDetectedSeries', 'seriesKey', 'reviseNeed'])
      expect(faites.has((coeur as Record<string, unknown>)[n]), n).toBe(true);
    const raisons = Object.fromEntries(
      [...interface_.keys()]
        .filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function' && !faites.has((coeur as Record<string, unknown>)[n]))
        .map((n) => [n, INTERNES.find((d) => d.fonctions.includes((coeur as Record<string, unknown>)[n] as never))?.raison]),
    );
    expect(Object.values(raisons).every((r) => r !== undefined && RAISONS_DE_L_INTERFACE.has(r))).toBe(true);
  });

  it('#564 · 3. seules les quatre fonctions de la synchronisation directe portent « exception », et rien d’elles ne reste en dette', () => {
    const exceptions = INTERNES.filter((d) => d.raison === 'exception');
    expect(new Set(exceptions.flatMap((d) => d.fonctions))).toEqual(
      new Set([coeur.runSync, coeur.memoryTransportPair, coeur.createAnswer, coeur.readAnswer]),
    );
    for (const d of exceptions) expect(d.dit).toMatch(/synchronisation directe.*I12/);
    const dette = INTERNES.filter((d) => d.raison === 'dette').flatMap((d) => d.fonctions);
    expect(exceptions.flatMap((d) => d.fonctions).filter((f) => dette.includes(f))).toEqual([]);
  });
});
