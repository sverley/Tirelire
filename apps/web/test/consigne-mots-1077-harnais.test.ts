/**
 * Harnais d'audit de #1077 (3/3), hors registre : point 6, la consigne que reçoit le copilote porte le tableau du
 * glossaire, terme et mot de l'écran, tiré à la construction. À part de (2/3), parce que Vite ne se charge pas sous jsdom.
 * L'archive de la ligne de commande : `apps/hebergement/ligne-de-commande-612-textes-harnais.test.mjs`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadConfigFromFile, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import { consigneAvecLesMots, motsDeLEcran } from '../../../packages/core/mots-de-l-ecran';

const RACINE = resolve(import.meta.dirname, '../../..');
const GLOSSAIRE = readFileSync(resolve(RACINE, 'docs/glossaire.md'), 'utf8');
const CONSIGNE_DU_DEPOT = readFileSync(resolve(RACINE, 'packages/core/consigne-llm.txt'), 'utf8');

describe('#1077 · 6 · un LLM a la correspondance', () => {
  it('[niveau 2] le copilote reçoit chaque ligne du tableau, et la règle', async () => {
    const { CONSIGNE } = await import('../src/lib/copilote');
    const mots = motsDeLEcran(GLOSSAIRE);
    expect(mots.length).toBeGreaterThan(20);
    for (const { terme, mot } of mots) expect(CONSIGNE).toContain(`| ${terme} | ${mot} |`);
    expect(CONSIGNE).not.toMatch(/\{\{|Ce que l'écran ne dit plus/);
    expect(CONSIGNE).toContain("À l'utilisateur, parle avec les mots de l'écran, et cite les phrases rendues telles quelles.");
  });

  it('[niveau 2] changer une ligne du glossaire change la consigne ; sans tableau, ou sans sa place, la construction échoue', () => {
    const change = GLOSSAIRE.replace('| Objectif (besoin sans date) | objectif d\'épargne |', '| Objectif (besoin sans date) | autre mot |');
    expect(consigneAvecLesMots(CONSIGNE_DU_DEPOT, change)).toContain('| Objectif (besoin sans date) | autre mot |');
    expect(() => consigneAvecLesMots(CONSIGNE_DU_DEPOT, '# Glossaire')).toThrow(/Les mots de l'écran/);
    expect(() => consigneAvecLesMots('Rien.', GLOSSAIRE)).toThrow(/consigne-llm/);
  });

  it('[niveau 2] la construction de l’application pose le même tableau', async () => {
    const { config } = (await loadConfigFromFile({ command: 'build', mode: 'production' }, resolve(RACINE, 'apps/web/vite.config.ts'), undefined, 'silent'))!;
    const greffon = (config.plugins as Plugin[]).flat().find((p) => p?.name === 'tirelire-mots-de-l-ecran')!;
    const suivis: string[] = [];
    const rendu = (greffon.load as unknown as (this: unknown, id: string) => string).call({ addWatchFile: (f: string) => suivis.push(f) }, resolve(RACINE, 'packages/core/consigne-llm.txt?raw'));
    expect(JSON.parse(rendu.replace(/^export default /, '').replace(/;$/, ''))).toBe(consigneAvecLesMots(CONSIGNE_DU_DEPOT, GLOSSAIRE));
    expect(suivis).toEqual([resolve(RACINE, 'packages/core/consigne-llm.txt'), resolve(RACINE, 'docs/glossaire.md')]);
  });
});
