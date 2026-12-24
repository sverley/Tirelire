// @vitest-environment jsdom
/** #548 : au retour d'un autre écran, le Bilan ouvert par un avertissement ne reprend pas le focus sur « À ajuster ». */
import { beforeEach, describe, expect, it } from 'vitest';
import { smoothingAnswer, writeSmoothingAnswer } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { LECTURE, quiNeTientPas } from './avertissements-548-donnees';

fixerLeJour(LECTURE);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const actif = () => document.activeElement as HTMLElement;

beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 4] #548 · 1 — « À ajuster » ouvert par un avertissement', () => {
  it('[niveau 4] le focus va au groupe à l’ouverture, pas au retour du rapport', async () => {
    await app.replaceWith(quiNeTientPas());
    await rendu();
    await allerA('Plan');
    writeSmoothingAnswer(app.store, smoothingAnswer(app.ledger, 'need-tf', '2026-10-15', [{ date: '2026-08-28', amount: 90000 }]));
    app.remove('needs', 'need-tf');
    await rendu();
    await presser(tous('main .avertissement button').find((b) => t(b) === 'Voir dans « À ajuster »')!);
    expect(actif().dataset['groupe']).toBe('ajuster');
    await presser(tous('main [data-entree-rapport] button')[0]!);
    expect(app.view).toBe('report');
    app.retourner();
    await rendu();
    expect(app.view).toBe('review');
    expect(actif().dataset['groupe']).toBeUndefined();
  });
});
