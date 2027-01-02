// @vitest-environment jsdom
/**
 * Harnais d'audit de #615, points 8, 10 et 12 : dans l'application montée, le copilote lit et propose
 * sur les données de la page, et le geste de l'utilisateur écrit ce qui a été proposé, ou rien.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { consigneAvecLesMots } from '../../../packages/core/mots-de-l-ecran';
import { ouvrirLApplication, rouvrirLApplication } from './ecran';

const texte = (chemin: string) => readFileSync(resolve(process.cwd(), '../..', chemin), 'utf8');

describe('[niveau 2] #615 · le copilote sur les données de la page', () => {
  it('[niveau 0] 8, 10 · proposer ne change rien à l’écran ; valider écrit, se voit, s’enregistre ; une seconde fois, rien', async () => {
    await ouvrirLApplication();
    const { app } = await import('../src/lib/state.svelte');
    const copilote = await import('../src/lib/copilote');
    const sortants: unknown[] = [];
    globalThis.fetch = ((...a: unknown[]) => (sortants.push(a), Promise.reject(new Error('interdit')))) as typeof fetch;
    const avant = JSON.stringify([app.ledger, app.store.instanceState()]);
    const p = await copilote.appeler({ commande: 'ajouter-compte', arguments: ['--nom', 'Livret essai'] });
    if (!p.ok) throw new Error(p.message);
    expect(JSON.stringify([app.store.load(), app.store.instanceState()])).toBe(avant);
    app.asOf = '2025-01-01'; // la date de l'écran ne change pas ce qui s'écrit
    expect(copilote.valider(p.proposition!)).toEqual({ ok: true });
    expect(app.ledger.accounts.map((a) => a.name)).toContain('Livret essai');
    expect(copilote.valider(p.proposition!).ok).toBe(false);
    expect(sortants).toEqual([]);
    await rouvrirLApplication();
    const { app: apres } = await import('../src/lib/state.svelte');
    expect(apres.ledger.accounts.map((a) => a.name)).toContain('Livret essai');
  });

  it('12 · la consigne offerte est celle du dépôt, suivie de ce qui ne vaut que pour le copilote', async () => {
    const { CONSIGNE, CONSIGNE_COMMUNE, CONSIGNE_DU_COPILOTE } = await import('../src/lib/copilote');
    const commune = texte('packages/core/consigne-llm.txt');
    // #1077 : celle du dépôt, le tableau du glossaire à sa place.
    const offerte = consigneAvecLesMots(commune, texte('docs/glossaire.md'));
    expect(CONSIGNE_COMMUNE).toBe(offerte);
    expect(CONSIGNE.startsWith(offerte)).toBe(true);
    expect(CONSIGNE_DU_COPILOTE).toMatch(/français/);
    expect(commune).not.toMatch(/clone|pnpm|--\w|ligne de commande|paquet|\bsession\b|sauvegard|docs\//i);
    const skill = texte('.claude/skills/lire-ecrire-fichier/SKILL.md');
    expect(skill).toContain('packages/core/consigne-llm.txt');
    // Aucune phrase de la consigne commune n'est recopiée dans la skill.
    const lignes = commune.split('\n').filter((l) => l.length > 60);
    expect(lignes.filter((l) => skill.includes(l))).toEqual([]);
  });
});
