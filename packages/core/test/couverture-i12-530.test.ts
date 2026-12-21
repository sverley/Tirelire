/**
 * Tests du codeur de #530, points 7 et 8 : chaque fonction que le cœur exporte est faite par une commande
 * de la table, ou déclarée interne avec sa raison, à un seul endroit (`INTERNES`) ; une fonction qu'un
 * fichier de l'interface appelle n'est déclarée interne que pour afficher ou saisir, ou pour la dette
 * d'I12 (#555). Chaque règle a son témoin, qui la fait rougir.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import { COMMANDES, INTERNES, type Commande, type Interne } from '../bin/commandes.js';

const RACINE = resolve(import.meta.dirname, '../../..');
const RAISONS_DE_L_INTERFACE = new Set(['afficher', 'saisir', 'dette']);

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

/** Ce qui manque à la couverture : chaque fonction exportée, faite ou déclarée, jamais les deux ; l'interface. */
function manques(exportees: Record<string, unknown>, table: readonly Commande[], internes: readonly Interne[], interface_: Map<string, string[]>): string[] {
  const fonctions = new Map(Object.entries(exportees).filter(([, v]) => typeof v === 'function') as Array<[string, unknown]>);
  const nomDe = new Map([...fonctions].map(([n, v]) => [v, n]));
  const faites = new Set<unknown>(table.flatMap((c) => c.fait));
  const declarees = new Map<unknown, Interne[]>();
  const out: string[] = [];
  for (const d of internes) {
    if (!d.dit.trim()) out.push(`une déclaration « ${d.raison} » sans raison dite`);
    if (!['afficher', 'saisir', 'dette', 'autre'].includes(d.raison)) out.push(`raison inconnue : ${d.raison}`);
    for (const f of d.fonctions) {
      declarees.set(f, [...(declarees.get(f) ?? []), d]);
      if (!nomDe.has(f)) out.push(`${(f as { name?: string }).name} : déclarée sans que le cœur l’exporte`);
    }
  }
  for (const [n, f] of fonctions) {
    const d = declarees.get(f) ?? [];
    if (!faites.has(f) && d.length === 0) out.push(`${n} : ni faite par une commande, ni déclarée interne`);
    if (faites.has(f) && d.length) out.push(`${n} : faite par une commande et déclarée interne`);
    if (d.length > 1) out.push(`${n} : déclarée plusieurs fois`);
  }
  for (const [n, fichiers] of interface_) {
    const f = fonctions.get(n);
    if (f === undefined || faites.has(f)) continue;
    const d = declarees.get(f) ?? [];
    if (d.some((x) => !RAISONS_DE_L_INTERFACE.has(x.raison))) out.push(`${n} : appelée par ${fichiers.join(', ')}, déclarée interne pour une raison autre qu’afficher, saisir ou la dette d’I12`);
  }
  return out;
}

describe('[niveau 4] #530 · 7 et 8. Chaque fonction du cœur, faite par une commande ou déclarée interne', () => {
  const interface_ = appeleesParLInterface();

  it('le cœur, la table et l’interface tels qu’ils sont : rien ne manque', () => {
    expect(interface_.size).toBeGreaterThan(50);
    expect(manques(coeur, COMMANDES, INTERNES, interface_)).toEqual([]);
  });

  it('8. témoin : une fonction exportée sans décision rougit', () => {
    const temoin = { ...coeur, fonctionTemoin: () => 0 };
    expect(manques(temoin, COMMANDES, INTERNES, interface_)).toEqual(['fonctionTemoin : ni faite par une commande, ni déclarée interne']);
  });

  it('8. témoin : une fonction à la fois faite et déclarée, ou déclarée sans être exportée, ou déclarée sans raison dite, rougit', () => {
    expect(manques(coeur, COMMANDES, [...INTERNES, { raison: 'autre', dit: 'témoin', fonctions: [coeur.readAlerts] }], interface_)).toEqual(['readAlerts : faite par une commande et déclarée interne']);
    function horsDuCoeur() {}
    expect(manques(coeur, COMMANDES, [...INTERNES, { raison: 'autre', dit: 'témoin', fonctions: [horsDuCoeur] }], interface_)).toEqual(['horsDuCoeur : déclarée sans que le cœur l’exporte']);
    expect(manques(coeur, COMMANDES, [...INTERNES.slice(0, -1), { ...INTERNES.at(-1)!, dit: ' ' }], interface_)).toEqual(['une déclaration « autre » sans raison dite']);
  });

  it('7. témoin : une fonction que l’interface appelle, déclarée pour une autre raison qu’afficher, saisir ou la dette, rougit ; une commande qui ne la fait plus aussi', () => {
    const interne = INTERNES.map((d) => (d.fonctions.includes(coeur.runSync) ? { ...d, fonctions: d.fonctions.filter((f) => f !== coeur.runSync) } : d));
    expect(manques(coeur, COMMANDES, [...interne, { raison: 'autre', dit: 'témoin', fonctions: [coeur.runSync] }], interface_)).toEqual([
      'runSync : appelée par apps/web/src/views/Sync.svelte, déclarée interne pour une raison autre qu’afficher, saisir ou la dette d’I12',
    ]);
    const sansBilan = COMMANDES.filter((c) => c.nom !== 'adopter-suggestion');
    expect(manques(coeur, sansBilan, INTERNES, interface_)).toEqual(['adoptSuggestion : ni faite par une commande, ni déclarée interne']);
  });

  it('les fonctions de l’écran Bilan sont faites par une commande ; ce que l’interface appelle sans commande est déclaré pour afficher, saisir ou la dette', () => {
    const faites = new Set<unknown>(COMMANDES.flatMap((c) => c.fait));
    for (const n of ['lastPeriods', 'reviewCategories', 'reviewProvisionsAt', 'reviewReplenishments', 'automationsByRank', 'automationLabel', 'readBudgetAhead', 'readReviewAlerts', 'reviewAverage', 'reviewGap', 'reviewRowShown', 'adoptSuggestion', 'readDetectedSeries', 'seriesKey', 'reviseNeed'])
      expect(faites.has((coeur as Record<string, unknown>)[n]), n).toBe(true);
    const raisons = Object.fromEntries(
      [...interface_.keys()]
        .filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function' && !faites.has((coeur as Record<string, unknown>)[n]))
        .map((n) => [n, INTERNES.find((d) => d.fonctions.includes((coeur as Record<string, unknown>)[n] as never))?.raison]),
    );
    expect(Object.values(raisons).every((r) => r !== undefined && RAISONS_DE_L_INTERFACE.has(r))).toBe(true);
  });
});
