// @vitest-environment jsdom
/**
 * #658 : dans l'application web, le retour du téléphone ou du navigateur fait ce que fait le retour de
 * l'application. L'historique est celui de jsdom ; sortir de la page et la recharger se vérifient au
 * navigateur (`navigateur/retour-telephone-658.test.ts`).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, pause, presser, rendu, tous, t } from './ecran';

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
const chevron = () => tous<HTMLButtonElement>('button.back')[0];
const lien = (texte: string) => tous<HTMLAnchorElement>('main a').find((a) => t(a) === texte)!;

describe('[niveau 4] #658 · le retour du navigateur', () => {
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

  it('10 · sans écran affiché, aucun retour à faire', async () => {
    await ecran('Comptes');
    await suivi();
    app.page = 'attente';
    await rendu();
    await suivi();
    expect([app.profondeur, rang()]).toEqual([0, 0]);
  });
});
