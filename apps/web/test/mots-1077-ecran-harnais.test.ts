// @vitest-environment jsdom
/**
 * Harnais d'audit de #1077 (2/3), hors registre : point 2, sur l'exemple, les écrans portent les mots du tableau ;
 * qu'ils ne portent plus les anciens est à (1/3), `packages/gardes/mots-ecartes.test.mjs`.
 */
import { describe, expect, it } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { NEED_KINDS, NEED_KINDS_SHORT } from '../src/lib/format';
import { allerA, app, ecran, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

describe('#1077 · 2 · les écrans portent les mots du tableau', () => {
  it('[niveau 2] Plan, Comptes, Réglages, menu « Plus » et genres, sur l’exemple', async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    await app.replaceWith(exampleLedger());
    await rendu();
    await allerA('Plan');
    expect(tous('main .stats .stat .k').map((x) => t(x).replace(/ \(minimum .*\)$/, ''))).toEqual(expect.arrayContaining(['Revenus prévus', 'Charges fixes', 'À mettre de côté', 'Couvert par les revenus', 'Reste disponible']));
    await allerA('Plus');
    expect(t(document.querySelector('main'))).toContain('minimum à garder');
    await ecran('Comptes');
    const lignes = tous('main .row > .label:first-child').map(t);
    expect(lignes.some((x) => /^Solde au \d/.test(x))).toBe(true);
    expect(lignes).toContain('Hors tirelires');
    expect(t(document.querySelector('main'))).not.toContain('solde −');
    expect(document.querySelector('main input[aria-label="Minimum à garder"]')).toBeTruthy();
    expect(Object.values(NEED_KINDS).map((x) => x.replace(/ \(.*/, ''))).toEqual(['Dépense à échéance', 'Budget par période', "Objectif d'épargne", 'Versement', 'Matelas']);
    expect(NEED_KINDS_SHORT).toEqual({ dueDate: 'échéance', recurring: 'budget', goal: 'épargne', payout: 'versement', buffer: 'matelas' });
  });
});
