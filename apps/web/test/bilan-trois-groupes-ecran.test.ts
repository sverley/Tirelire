// @vitest-environment jsdom
/**
 * Tests du codeur de #473, côté écran, sans navigateur : le Bilan en trois groupes (point 1), l'ordre et le vide de
 * « À ajuster » (point 3), ce qui sort du Bilan (point 5) et ce qui quitte le Plan (point 6). Décors : l'exemple
 * chargé par « Charger l'exemple », lu au 6 septembre 2026 ; un budget sans opération, posé comme l'application pose
 * l'exemple (`replaceWith`) ; une base vide. Les nombres attendus sont relus dans le cœur (`readToAdjust`).
 */
import { describe, expect, it } from 'vitest';
import { alive, computePlan, emptyLedger, euros, readToAdjust, type Ledger } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, attendre, cliquer, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const LECTURE_EXEMPLE = '2026-09-06';

async function ouvrirLExemple(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.accounts).some((a) => a.name === 'Livret A') && app.asOf === LECTURE_EXEMPLE, 'l’exemple');
  await rendu();
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  expect(app.asOf).toBe(JOUR);
}

const groupes = () => tous<HTMLButtonElement>('main [data-groupes] button');
const choisi = () => groupes().find((b) => b.getAttribute('aria-pressed') === 'true');
const titres = () => tous('main h2').map(t);
const texte = () => t(document.querySelector('main'));

describe('[niveau 4] #473 · point 1 — trois groupes', () => {
  it('trois boutons ; « Où j’en suis » à l’ouverture ; le nombre de points sur « À ajuster » ; le choix ne change pas la date de lecture et ne se garde pas', async () => {
    await ouvrirLExemple();
    await allerA('Bilan');
    const n = readToAdjust(app.ledger, app.asOf).count;
    expect(n, 'l’exemple n’a rien à ajuster : ce test ne vérifie pas le nombre').toBeGreaterThan(0);
    expect(groupes().map(t)).toEqual(['Où j’en suis', `À ajuster · ${n}`, 'Ce qui a été dépensé']);
    expect(t(choisi())).toBe('Où j’en suis');
    expect(titres().some((x) => x.startsWith('Soldes prévus au'))).toBe(true);
    await presser(groupes()[2]!);
    expect(t(choisi())).toBe('Ce qui a été dépensé');
    expect(titres().some((x) => x.startsWith('Soldes prévus au'))).toBe(false);
    expect(app.asOf).toBe(LECTURE_EXEMPLE);
    // Quitter le Bilan et y revenir : « Où j’en suis » de nouveau.
    await allerA('Plan');
    await allerA('Bilan');
    expect(t(choisi())).toBe('Où j’en suis');
  });

  it('sur une base sans besoin ni opération : le texte d’aujourd’hui et « Construire mon budget », sans les groupes', async () => {
    await ouvrirLApplication();
    await allerA('Bilan');
    expect(groupes()).toEqual([]);
    expect(texte()).toContain('Le Bilan lira votre budget');
    expect(tous('main button').map(t)).toContain('Construire mon budget');
  });
});

describe('[niveau 4] #473 · point 2 — Où j’en suis', () => {
  it('quatre périodes à choisir ; chaque compte et chaque tirelire avec son solde prévu ; le non affecté du compte principal à la date de lecture', async () => {
    await ouvrirLExemple();
    await allerAuBilan('Où j’en suis');
    const periodes = tous<HTMLButtonElement>('main .actions button').filter((b) => /^\S+ \d{4}/.test(t(b)));
    expect(periodes).toHaveLength(4);
    expect(t(periodes[0])).toMatch(/en cours$/);
    expect(texte()).toMatch(/Non affecté sur le compte principal au 6 sept\S* 2026/);
    const lignes = tous('main h3').map(t);
    expect(lignes).toEqual(['Comptes', 'Tirelires']);
  });
});

describe('[niveau 4] #473 · point 3 — À ajuster', () => {
  it('dans l’ordre : échéances, soldes prévus en manque, propositions, virements du mois, avertissements', async () => {
    await ouvrirLExemple();
    await allerAuBilan('À ajuster');
    const ordre = ['Échéances en manque', 'Soldes prévus en manque', 'Propositions sur le budget', 'Virements à faire ce mois-ci'];
    const vus = titres().filter((x) => ordre.includes(x));
    expect(vus.length).toBeGreaterThan(0);
    expect(vus).toEqual(ordre.filter((x) => vus.includes(x)));
    expect(tous('main button').map(t)).not.toContain('Répondre dans le Plan');
  });

  it('sans aucun point, le groupe le dit, et dit ce qui le remplirait, sans inviter à importer (I3, I5)', async () => {
    // Un budget tranquille : un salaire, une tirelire sur le compte principal, un besoin récurrent qu'il couvre.
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2026-01-01' });
    l.tirelires.push({ id: 'courses', name: 'Courses', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: 'n-courses', tirelireId: 'courses', kind: 'recurring', amount: euros(300), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(2000), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3, amountTolerance: { pct: 0 } });
    await ouvrirSur(l);
    expect(readToAdjust(app.ledger, app.asOf).count, 'le décor a des points : le vide ne se vérifie pas ici').toBe(0);
    await allerAuBilan('À ajuster');
    const vide = document.querySelector('main [data-rien-a-ajuster]');
    expect(t(vide)).toMatch(/^Rien à ajuster pour l’instant\. Ce groupe se remplit quand/);
    expect(t(vide)).not.toMatch(/import/i);
  });
});

describe('[niveau 4] #473 · points 5 et 6 — ce qui sort du Bilan, ce qui quitte le Plan', () => {
  it('« Automatismes » reste sous les groupes, quel que soit le groupe affiché, tant que #472 n’est pas fusionnée', async () => {
    await ouvrirLExemple();
    for (const g of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      await allerAuBilan(g);
      expect(titres(), g).toContain('Automatismes');
      expect(titres(), g).not.toContain('Le budget, période par période');
    }
  });

  it('le Plan ne montre plus aucun solde, quelle que soit la période regardée ; il garde ses ordres et porte le budget période par période au bas', async () => {
    await ouvrirLExemple();
    await allerA('Plan');
    const boutons = () => tous<HTMLButtonElement>('main .actions button').filter((b) => /^\S+ \d{4}$/.test(t(b)));
    const n = boutons().length;
    expect(n).toBeGreaterThan(1);
    for (let i = 0; i < n; i++) {
      await presser(boutons()[i]!);
      const x = texte();
      for (const motif of [/Soldes prévus/, /Attendus, non reçus/, /Échéances en manque/, /à virer/, /rien à virer ce mois-ci/, /Complément exceptionnel/, /Règlement :/, /à rapatrier/, /non couvertes par le solde/, /Total net à sortir/, /Écarts entre deux comptes/, /retenu /, /Non affecté sur le compte principal au/, /pointé sur le relevé/, /attendu, non reçu/])
        expect(x, `${t(boutons()[i])} : ${motif}`).not.toMatch(motif);
      expect(titres().at(-1)).toBe('Le budget, période par période');
    }
    // La carte du Livret A garde son virement permanent et son ordre.
    const plan = computePlan(app.ledger, app.asOf);
    expect(plan.transfers.some((tr) => tr.accountName === 'Livret A')).toBe(true);
    expect(texte()).toContain('Virement permanent');
  });
});
