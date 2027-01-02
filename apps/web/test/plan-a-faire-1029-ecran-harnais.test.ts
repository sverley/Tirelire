// @vitest-environment jsdom
/**
 * Harnais d'audit de #1029 (2/2), hors registre : la ligne d'un compte en place, les replis, et le chiffre d'abord.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { computePlan, exampleLedger, periodsAround, readReport, type Ledger } from '@tirelire/core';
import { enPlace, livrets } from './plan-a-faire-1029-donnees';
import { LECTURE_844, ranges } from './ordres-844-donnees';
import { allerA, app, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

fixerLeJour(LECTURE_844);

const carte = (id: string) => document.querySelector<HTMLElement>(`[data-compte-plan="${id}"]`)!;
const ligne = (id: string) => carte(id).querySelector<HTMLButtonElement>(':scope > .ligne-compte')!;
const bouton = (id: string, texte: string) => tous<HTMLButtonElement>('button', carte(id)).find((b) => t(b) === texte);
const ouverts = () => tous<HTMLDetailsElement>('main details[open]').map((d) => t(d.querySelector(':scope > summary')));
const repliDesComptes = () => tous<HTMLDetailsElement>('main details[data-repli]').find((d) => t(d.querySelector(':scope > summary')).includes('en place'));
const sous = (titre: string) => tous('main h2').find((h) => t(h) === titre)!.nextElementSibling!;

async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
async function periode(l: Ledger, rang: number) {
  expect(await cliquerExactement(periodsAround(l, LECTURE_844, 0, 3)[rang]!.label)).toBe(true);
}
async function toutDeplier() {
  for (const d of tous<HTMLDetailsElement>('main details:not([open])')) await presser(d.querySelector<HTMLElement>(':scope > summary')!);
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #1029 · à faire, en place', () => {
  it('point 2 — rien ne précède la phrase du bloc « Virements permanents » du rapport, avec ses nombres', async () => {
    const l = exampleLedger();
    await poser(l);
    const bloc = readReport(l, { id: 'x', name: 'x', description: 'x', blocks: [{ block: 'standingTransfers' }] }, LECTURE_844).blocks[0] as unknown as { values: { counts: { toUpdate: number; inPlace: number; kept: number } } };
    const n = bloc.values.counts;
    const phrase = t(sous('Virements permanents depuis le compte principal'));
    expect(computePlan(l, LECTURE_844, LECTURE_844).transfers.length).toBeGreaterThan(0);
    expect(phrase.startsWith(n.toUpdate ? `${n.toUpdate} à mettre à jour, ` : 'Aucun à mettre à jour, ')).toBe(true);
    expect(phrase).toContain(`${n.inPlace} en place`);
  });

  it('points 3 et 4 — les cartes à faire d’abord ; la ligne dit le compte, son genre, la demande, l’état et le montant', async () => {
    await poser(livrets([...enPlace(2), { id: 'n1', demande: 30000 }]));
    expect(tous('main [data-compte-plan]').map((e) => e.dataset['comptePlan'])).toEqual(['n1', 'p1', 'p2']);
    const dit = t(ligne('p1'));
    for (const x of ['Livret p1', 'Épargne', 'le budget demande 100,00 € par période', 'au montant du budget']) expect(dit).toContain(x);
    expect(t(ligne('p1').querySelector('.num'))).toBe('100,00 €');
  });

  it('point 4 — gardé tel quel, et des ordres lus un par un', async () => {
    await poser(ranges([{ id: 'a', nom: 'A', demande: 20000, vire: 10000, garde: true }]));
    expect(t(ligne('livret'))).toContain('gardé tel quel, à surveiller');
    await poser(ranges([{ id: 'a', nom: 'A', demande: 10000, vire: 10000 }, { id: 'b', nom: 'B', demande: 20000, vire: 10000, garde: true }]));
    expect(t(ligne('livret'))).toContain('1 ordre en place, 1 ordre gardé tel quel');
    expect(ligne('livret').querySelector('.num')).toBeNull();
  });

  it('points 1 et 3 — une tirelire dans aucun ordre tient sa carte entière', async () => {
    await poser(ranges([{ id: 'a', nom: 'A', demande: 10000, vire: 10000 }, { id: 'b', nom: 'B', demande: 20000, vire: 20000 }, { id: 'c', nom: 'C', demande: 5000 }]));
    expect(carte('livret').querySelector('.ligne-compte')).toBeNull();
    expect(t(carte('livret'))).toContain('aucun ordre');
  });

  it('point 5 — la ligne déplie la carte entière, avec ses gestes, et la replie', async () => {
    await poser(livrets(enPlace(1)));
    await presser(ligne('p1'));
    for (const geste of ['Corriger mon ordre', 'Détail']) expect(bouton('p1', geste), geste).toBeTruthy();
    await presser(ligne('p1'));
    expect(bouton('p1', 'Corriger mon ordre')).toBeUndefined();
  });

  it('point 6 — cinq comptes en place se montrent ; six se replient sous une poignée qui les nomme', async () => {
    await poser(livrets(enPlace(5)));
    expect(repliDesComptes()).toBeUndefined();
    await poser(livrets(enPlace(6)));
    expect(t(repliDesComptes()!.querySelector('summary'))).toBe('Voir les 6 comptes en place');
    expect(repliDesComptes()!.open).toBe(false);
    expect(tous('[data-compte-plan]', repliDesComptes()!)).toHaveLength(6);
  });

  it('point 7 — tout repli est fermé à chaque affichage de l’écran', async () => {
    await poser(livrets([...enPlace(6), { id: 'n1', demande: 30000 }]));
    await toutDeplier();
    await presser(ligne('p1'));
    await allerA('Bilan');
    await allerA('Plan');
    expect(ouverts()).toEqual([]);
    expect(ligne('p1').getAttribute('aria-expanded')).toBe('false');
  });

  it('point 7 — tout repli est fermé à chaque changement de période, ceux d’une carte à faire compris', async () => {
    const l = livrets([...enPlace(6), { id: 'n1', demande: 30000 }]);
    await poser(l);
    await toutDeplier();
    await presser(ligne('p1'));
    await periode(l, 1);
    expect(ouverts()).toEqual([]);
    expect(ligne('p1').getAttribute('aria-expanded')).toBe('false');
  });

  it('point 7 — la carte que nomme « Voir au Plan » arrive dépliée, sa liste aussi', async () => {
    await poser(livrets(enPlace(6)));
    await allerA('Bilan');
    app.compteAuPlan = 'p4';
    await allerA('Plan');
    expect(repliDesComptes()!.open).toBe(true);
    expect(ligne('p4').getAttribute('aria-expanded')).toBe('true');
    expect(ligne('p3').getAttribute('aria-expanded')).toBe('false');
    expect(bouton('p4', 'Corriger mon ordre')).toBeTruthy();
  });

  it('point 8 — confirmer, garder ou rendre à la proposition : la carte reste entière, à sa place, et le chiffre suit', async () => {
    await poser(livrets([{ id: 'a', demande: 20000, vire: 10000 }, { id: 'b', demande: 20000, vire: 10000 }, { id: 'g', demande: 20000, vire: 10000, garde: true }, ...enPlace(1)]));
    const ordre = () => tous('main [data-compte-plan]').map((e) => e.dataset['comptePlan']);
    const phrase = () => t(document.querySelector('[data-virements]'));
    const entiere = (id: string) => expect(carte(id).querySelector('.ligne-compte'), id).toBeNull();
    const avant = ordre();
    await presser(bouton('a', 'Confirmer mon nouvel ordre')!);
    entiere('a');
    expect(bouton('a', 'Corriger mon ordre')).toBeTruthy();
    expect(phrase()).toBe('1 à mettre à jour, 2 en place, 1 gardé tel quel.');
    await presser(bouton('b', 'Garder mon ordre tel quel')!);
    entiere('b');
    expect(bouton('b', 'Revenir à la proposition')).toBeTruthy();
    expect(phrase()).toBe('Aucun à mettre à jour, 2 en place, 2 gardés tels quels.');
    // Une carte en place, dépliée, qu'on rend à sa proposition : à faire désormais, elle ne monte pas.
    await presser(ligne('g'));
    await presser(bouton('g', 'Revenir à la proposition')!);
    entiere('g');
    expect(bouton('g', 'Confirmer mon nouvel ordre')).toBeTruthy();
    expect(phrase()).toBe('1 à mettre à jour, 2 en place, 1 gardé tel quel.');
    expect(ordre()).toEqual(avant);
  });
});

describe('[niveau 3] #1029 · au doigt, au clavier et au lecteur d’écran', () => {
  it('point 9 — la ligne est un bouton qui dit son état ; les poignées sont des `summary`', async () => {
    await poser(livrets(enPlace(6)));
    expect(ligne('p1').tagName).toBe('BUTTON');
    expect(ligne('p1').getAttribute('aria-expanded')).toBe('false');
    await presser(ligne('p1'));
    expect(ligne('p1').getAttribute('aria-expanded')).toBe('true');
    for (const d of tous('main details[data-repli]')) expect(d.firstElementChild!.tagName).toBe('SUMMARY');
  });
});

describe('[niveau 2] #1029 · le chiffre d’abord', () => {
  it('point 10 — les cinq valeurs, leur barre, puis la phrase de la période', async () => {
    await poser(exampleLedger());
    const stats = document.querySelector('main .stats')!;
    const phrase = tous('main p').find((p) => t(p).startsWith('Période du'))!;
    expect(stats.compareDocumentPosition(phrase) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(phrase.previousElementSibling).not.toBeNull();
    expect(phrase.closest('details')).toBeNull();
  });

  it('points 11 et 12 — le chiffre et le total avant la liste, sans le répéter ; la liste longue se replie', async () => {
    await poser(livrets([...enPlace(6)]));
    expect(t(sous('Tirelires'))).toBe('6 objectifs · couvert par les revenus 600,00 €');
    const repli = sous('Tirelires').nextElementSibling!;
    expect(t(repli.querySelector('summary'))).toBe('Voir les 6 objectifs');
    expect((repli as HTMLDetailsElement).open).toBe(false);
    expect(tous('.row', repli)).toHaveLength(6);
    expect(tous('.row.total', repli)).toHaveLength(0);
    // Une seule ligne : pas de chiffre à part ; aucune : la phrase d'aujourd'hui.
    expect(sous('Revenus').hasAttribute('data-chiffre')).toBe(false);
    expect(t(sous('Revenus'))).toContain('Paie');
    expect(t(sous('Charges fixes de la période'))).toBe('Aucune charge fixe.');
  });

  it('point 14 — le chiffre de « Le budget, période par période » ; au-delà de cinq périodes, repliées', async () => {
    await poser(livrets(enPlace(1)));
    expect(t(sous('Le budget, période par période'))).toBe('6 périodes');
    const cartes = () => tous('[data-periode]');
    expect(t(cartes()[0]!.closest('details')!.querySelector(':scope > summary'))).toBe('Voir les 6 périodes');
    expect(await cliquerExactement('3 périodes')).toBe(true);
    expect(cartes()).toHaveLength(3);
    expect(cartes()[0]!.closest('details')).toBeNull();
  });

  it('point 15 — les deux explications sont sous leur chiffre, dans un repli fermé « Comment lire ce chiffre »', async () => {
    await poser(livrets([{ id: 'n1', demande: 30000 }]));
    const replis = tous<HTMLDetailsElement>('main details[data-explication]');
    expect(replis.map((d) => t(d.querySelector('summary')))).toEqual(['Comment lire ce chiffre', 'Comment lire ce chiffre']);
    expect(replis.every((d) => !d.open)).toBe(true);
    expect(t(replis[0])).toContain('somme des montants par période');
    expect(t(replis[1])).toContain('La période en cours et les suivantes');
  });
});
