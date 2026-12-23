// @vitest-environment jsdom
// Harnais d'audit de #658 — le retour du téléphone ou du navigateur, sans navigateur.
// Niveau 2 (D83) : le retour mène au mauvais écran, l'usage restant possible ; rien ne s'écrit par ce geste.
// L'historique est celui de jsdom ; sortir de la page, la recharger et les retours rapprochés se vérifient au
// navigateur (`navigateur/retour-telephone-658-harnais.test.ts`).
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { exampleLedger } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, attendre, cliquer, cliquerExactement, ecran, ouvrirLApplication, pause, presser, projet, rendu, rouvrirLApplication, tous, t } from './ecran';

const rang = () => (window.history.state as { tirelire?: number } | null)?.tirelire ?? 0;
/** L'historique est à jour : son rang est le nombre de retours qui restent. */
const suivi = () => attendre(() => rang() === app.profondeur, 'l’historique à jour');
async function retour(): Promise<void> {
  await suivi();
  const avant = rang();
  window.history.back();
  await attendre(() => rang() < avant, 'le retour');
  await suivi();
}
async function suivante(): Promise<void> {
  const avant = rang();
  const arrivee = new Promise((f) => window.addEventListener('popstate', f, { once: true }));
  window.history.forward();
  await arrivee;
  await pause(60);
  await rendu();
  expect(rang()).toBe(avant);
}
const DOC = readFileSync(resolve(process.cwd(), '../../docs/format-budget-json.md'), 'utf8');
const BUDGET = [...DOC.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]!).find((b) => b.includes('"planned_flows"'))!;
const ARRIVEE = `#budget=${encodeURIComponent(BUDGET)}`;
const chevron = () => tous<HTMLButtonElement>('button.back')[0];
const lien = (texte: string) => tous<HTMLAnchorElement>('main a').find((a) => t(a) === texte)!;

describe('[niveau 2] #658 · le retour du navigateur', () => {
  beforeEach(async () => {
    await ouvrirLApplication();
  });

  it('1, 4 · quand « ‹ » est affiché, un retour par écran, comme lui', async () => {
    await ecran('Comptes');
    expect([app.view, app.profondeur]).toEqual(['accounts', 2]);
    await retour();
    expect(app.view).toBe('more');
    await retour();
    expect(app.view).toBe('plan');
    expect(chevron()).toBeUndefined();
    expect(rang()).toBe(0);
  });

  it('1 · l’assistant se quitte d’un retour quelle que soit l’étape, et garde ce qu’il prépare', async () => {
    await allerA('Plus');
    await cliquer('Lancer');
    await cliquer('Suivant');
    const brouillon = app.assistant;
    await retour();
    expect(app.view).toBe('more');
    expect(app.assistant).toBe(brouillon);
  });

  it('1 · le Bilan reprend sa durée après la ligne « non classé », et les Opérations ne sont plus restreintes', async () => {
    const l = exampleLedger();
    l.operations.push({ id: 'sans-classe', accountId: 'acc-principal', origin: 'imported', date: JOUR, label: 'INCONNU', normalizedLabel: 'INCONNU', amount: -1234, state: 'untreated' });
    await app.replaceWith(l);
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    await cliquerExactement('Tout l’historique');
    const avant = JSON.stringify(projet());
    await presser(document.querySelector<HTMLElement>('[data-synthese] button[data-ligne="non-classe-sorties"]')!);
    expect(document.querySelector('[data-restriction]')).not.toBeNull();
    await retour();
    expect(app.view).toBe('review');
    expect(tous('button').find((b) => t(b) === 'Tout l’historique')!.getAttribute('aria-pressed')).toBe('true');
    expect(JSON.stringify(projet()), 'le retour a enregistré quelque chose').toBe(avant);
    await allerA('Opérations');
    expect(document.querySelector('[data-restriction]')).toBeNull();
  });

  it('2 · à la racine d’un autre onglet, le retour ramène au Plan', async () => {
    await allerA('Opérations');
    await allerA('Import');
    await retour();
    expect(app.view).toBe('plan');
    expect(rang()).toBe(0);
  });

  it('4 · un retour fait dans l’application reprend son entrée', async () => {
    await ecran('Comptes');
    await suivi();
    await presser(chevron()!);
    await suivi();
    expect([app.view, rang()]).toEqual(['more', 1]);
    await ecran('Comptes');
    await allerA('Plan');
    await suivi();
    expect([app.view, rang()]).toEqual(['plan', 0]);
  });

  it('4 · « Revenir aux comptes » et « ‹ Opérations » reprennent aussi leur entrée', async () => {
    await ecran('Comptes');
    await presser(lien('Compléter avec l’assistant'));
    await suivi();
    expect([app.view, rang()]).toEqual(['wizard', 3]);
    const revenir = () => tous('main button').find((b) => t(b) === 'Revenir aux comptes');
    for (let i = 0; i < 4 && !revenir(); i++) if (!(await cliquer('Valider'))) await cliquer('Suivant');
    await presser(revenir()!);
    await suivi();
    expect([app.view, rang()]).toEqual(['accounts', 2]);
    await allerA('Plan');
    await suivi();
    await ecran('Automatismes');
    await suivi();
    expect(rang()).toBe(2);
    await presser(lien('‹ Opérations'));
    await suivi();
    expect([app.view, rang()]).toEqual(['operations', 1]);
  });

  it('5 · « ‹ Configuration » de Synchronisation revient comme celui des autres écrans', async () => {
    await ecran('Synchronisation');
    expect(app.view).toBe('sync');
    await presser(lien('‹ Configuration'));
    await suivi();
    expect([app.view, app.history, rang()]).toEqual(['more', [], 1]);
    expect(chevron()).toBeUndefined();
  });

  it('7 · « page suivante » ne change pas l’écran, et le retour d’après suit', async () => {
    await ecran('Comptes');
    await retour();
    await suivante();
    expect(app.view).toBe('more');
    await retour();
    expect(app.view).toBe('plan');
  });

  it('9 · l’adresse ne change pas', async () => {
    const adresse = window.location.href;
    await ecran('Comptes');
    await suivi();
    expect(window.location.href).toBe(adresse);
  });

  it('8 · un budget arrivé par l’adresse ne s’importe qu’une fois, et son assistant se quitte d’un retour', async () => {
    await ouvrirLApplication(`/${ARRIVEE}`);
    await suivi();
    expect([app.view, rang()]).toEqual(['wizard', 2]);
    const [brouillon, version] = [app.assistant, app.versionAssistant];
    expect(brouillon).toBeDefined();
    await retour();
    await suivante();
    expect([app.view, app.versionAssistant, window.location.hash]).toEqual(['more', version, '']);
    expect(app.assistant).toBe(brouillon);
    await rouvrirLApplication(window.location.pathname + window.location.hash);
    await suivi();
    expect([app.view, rang(), app.assistant]).toEqual(['plan', 0, undefined]);
  });

  it('8 · arrivé dans l’application ouverte : l’entrée que le navigateur ajoute ne fait perdre aucun retour', async () => {
    await ecran('Comptes');
    await suivi();
    window.location.hash = '#budget=%7B';
    await attendre(() => !!app.refusAdresse, 'le refus');
    await pause(60);
    await suivi();
    expect([app.view, rang(), window.location.hash]).toEqual(['accounts', 2, '']);
    await retour();
    expect(app.view).toBe('more');
    await retour();
    expect([app.view, rang()]).toEqual(['plan', 0]);
  });

  it('10 · sans écran affiché, aucun retour à faire', async () => {
    await ecran('Comptes');
    await suivi();
    app.page = 'attente';
    await rendu();
    await suivi();
    expect([app.profondeur, rang()]).toEqual([0, 0]);
  });
});
