// @vitest-environment jsdom
/**
 * Harnais d'audit de #816 à l'écran, sans navigateur, sur des données inventées (D84) : la partie « Vos
 * tirelires, période par période » montre les chiffres du cœur (`readTirelireYears`), se déplie, suit la
 * durée choisie, et ne paraît pas sans tirelire (points 6, 9 et 10). Repris du codeur et complété.
 */
import { describe, expect, it } from 'vitest';
import { durationPeriods, exampleLedger, formatCents, readTirelireYears, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, cliquerExactement, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const fmt = (c: number) => formatCents(c).replace(/[\s  ]+/g, ' ');
const partie = () => document.querySelector<HTMLElement>('main [data-tirelires-periodes]');

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await allerAuBilan('Ce qui a été dépensé');
  await rendu();
}

describe('[niveau 2] #816 · la partie du Bilan', () => {
  it('chaque tirelire en une ligne, ses périodes à la demande, puis leur détail, aux chiffres du cœur', async () => {
    await ouvrirSur(exampleLedger());
    expect(await cliquerExactement('12 périodes')).toBe(true);
    const attendues = readTirelireYears(app.ledger, durationPeriods(app.ledger, app.asOf, { periods: 12 }), app.asOf);
    const blocs = tous('[data-tirelire]', partie()!);
    expect(blocs.map((b) => t(b.querySelector('.nom')))).toEqual(attendues.map((x) => x.name));
    const x = attendues[0]!;
    expect(t(blocs[0]!.querySelector('button'))).toContain(`reçu ${fmt(x.received)}`);
    expect(t(blocs[0]!.querySelector('button'))).toContain(`à la fin ${fmt(x.balance)}`);
    expect(blocs[0]!.querySelector('[data-periode]')).toBeNull();
    await presser(blocs[0]!.querySelector('button')!);
    const periodes = tous('[data-periode]', blocs[0]!);
    expect(periodes.map((p) => p.dataset.periode)).toEqual([...x.periods].reverse().map((p) => p.key));
    expect(!!blocs[0]!.querySelector('[data-graphique]')).toBe(x.periods.length > 1);
    await presser(periodes[0]!.querySelector('button')!);
    const dernier = x.periods.at(-1)!;
    expect(tous('li', periodes[0]!)).toHaveLength(dernier.details.length);
    const ligne = t(periodes[0]!.querySelector('button'));
    for (const attendu of [`au début ${fmt(dernier.before)}`, `reçu ${fmt(dernier.received)}`, `payé ${fmt(dernier.paid)}`, `à la fin ${fmt(dernier.after)}`]) expect(ligne).toContain(attendu);
    expect(t(blocs[0]!.querySelector('button'))).toContain(`payé ${fmt(x.paid)}`);
    expect(tous('li .montant', periodes[0]!).map(t)).toEqual(dernier.details.map((d) => fmt(d.amount)));
    expect(!!periodes[0]!.querySelector('[data-rendu]')).toBe(dernier.returned !== 0);
  });

  it('changer la durée change la partie', async () => {
    await ouvrirSur(exampleLedger());
    for (const n of [12, 3]) {
      expect(await cliquerExactement(`${n} périodes`)).toBe(true);
      const attendues = readTirelireYears(app.ledger, durationPeriods(app.ledger, app.asOf, { periods: n }), app.asOf);
      const lignes = tous('[data-tirelire] > button', partie()!).map(t);
      expect(lignes).toHaveLength(attendues.length);
      for (const [i, x] of attendues.entries()) for (const attendu of [`reçu ${fmt(x.received)}`, `payé ${fmt(x.paid)}`, `à la fin ${fmt(x.balance)}`]) expect(lignes[i]).toContain(attendu);
    }
  });

  it('sans tirelire, ni la partie ni son titre', async () => {
    const l = exampleLedger();
    l.tirelires = [];
    l.needs = [];
    await ouvrirSur(l);
    expect(partie()).toBeNull();
    expect(tous('main h2').map(t)).not.toContain('Vos tirelires, période par période');
  });
});
