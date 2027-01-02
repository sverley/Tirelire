// @vitest-environment jsdom
/**
 * Harnais d'audit de #1030 (2/2), à l'écran et sans navigateur : le chiffre d'abord, le repli d'une liste longue,
 * l'explication repliée, rien de retiré. Composé des tests du codeur, déplacés ici et complétés. Sur l'exemple
 * embarqué (D108), puis sur un foyer inventé qui a une liste dans chaque section (D84). La parité avec la ligne de
 * commande : `ou-j-en-suis-1030-harnais.test.ts`. Le solde à la date de lecture et le manque, les mêmes qu'à
 * l'accueil (point 1) : `accueil-987-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, exampleLedger, bilanPeriods, formatCents, type Ledger, type PlannedFlow } from '@tirelire/core';
import { allerA, allerAuBilan, app, cliquerExactement, fixerLeJour, ouvrirLApplication, pause, presser, rendu, t, tous } from './ecran';
import { fourni, LE_20 } from './ou-j-en-suis-1030-donnees';

fixerLeJour('2026-12-28');

async function ouvrir(l: Ledger, jour?: string) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  if (jour) app.asOf = jour;
  await rendu();
  await allerAuBilan('Où j’en suis');
}
const titre = (nom: string) => tous('main h2, main h3').find((h) => t(h).startsWith(nom))!;
/** Ce qui suit un titre de la lecture : sa carte, ou le chiffre des ordres permanents. */
const section = (nom: string) => titre(nom).nextElementSibling as HTMLElement;
const chiffre = (s: HTMLElement) => t(s.querySelector('[data-chiffre]'));
const repli = (s: HTMLElement) => s.querySelector<HTMLDetailsElement>('details[data-repli]');
/** Le repli des ordres permanents suit leur chiffre, sans carte autour. */
const repliDesOrdres = () => document.querySelector<HTMLDetailsElement>('[data-ordres-compte]')!.closest<HTMLDetailsElement>('details[data-repli]');
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();
const euro = (c: number) => net(formatCents(c));
const centimes = (texte: string) => {
  const m = /([−-]?)([\d ]+),(\d\d) €/.exec(net(texte));
  return m ? (m[1] ? -1 : 1) * (Number(m[2]!.replace(/ /g, '')) * 100 + Number(m[3])) : 0;
};
/** La somme des soldes prévus que les lignes d'une liste montrent, à droite de chacune, avec leur signe. */
const sommeDesLignes = (s: HTMLElement) => tous(':scope > details[data-repli] > .row', s).reduce((n, r) => n + centimes(t(r.querySelector(':scope > .num') ?? r.lastElementChild)), 0);

const TITRES = ['Comptes', 'Tirelires', 'Objectifs d’épargne', 'Matelas', 'Revenus saisonniers', 'Attendus, non reçus', 'Attendus, arrivés hors de la fenêtre', 'Attendus, à confirmer'];
/** Les replis de liste de la lecture, par leur poignée. */
const replis = () => tous<HTMLDetailsElement>('main details[data-repli]');
const poignees = () => replis().map((d) => t(d.querySelector(':scope > summary')));
async function toutDeplier() {
  for (const d of replis()) d.querySelector<HTMLElement>(':scope > summary')!.click();
  // L'évènement « toggle », qui dit à l'écran que le repli s'est ouvert, suit le geste.
  await pause();
}

describe('[niveau 2] #1030 · sur l’exemple', () => {
  it('[niveau 2] points 2, 3, 6 et 9 — les comptes se montrent, les tirelires se replient, l’explication est repliée', async () => {
    await ouvrir(exampleLedger());
    const comptes = section('Comptes');
    expect(comptes.firstElementChild!.matches('[data-chiffre]')).toBe(true);
    expect(chiffre(comptes)).toMatch(/^4 comptes · .* € · 1 en manque$/);
    expect(repli(comptes)).toBeNull();
    expect(t(comptes.querySelector('[data-explication] summary'))).toBe('Comment lire ce chiffre');
    expect(comptes.querySelector<HTMLDetailsElement>('[data-explication]')!.open).toBe(false);
    const tirelires = section('Tirelires');
    expect(t(repli(tirelires)!.querySelector('summary'))).toBe('Voir les 9 tirelires');
    expect(repli(tirelires)!.open).toBe(false);
  });

  it('[niveau 2] points 3 et 9 — une liste d’une ligne n’a pas de chiffre : la ligne, puis la phrase, puis l’explication', async () => {
    await ouvrir(exampleLedger());
    const matelas = section('Matelas');
    expect(matelas.querySelector('[data-chiffre]')).toBeNull();
    expect(matelas.firstElementChild!.matches('[data-matelas-de]')).toBe(true);
    expect(t(matelas.querySelector('[data-explication]'))).toContain('Ce que chaque matelas retient');
    const objectifs = section('Objectifs d’épargne');
    expect(objectifs.firstElementChild!.matches('[data-objectif]')).toBe(true);
    expect(t(objectifs)).toContain('quelle que soit la période choisie.');
  });
});

describe('[niveau 2] #1030 · le chiffre d’abord, et rien de retiré', () => {
  it('[niveau 2] points 1, 2, 3 et 4 — chaque liste s’ouvre sur son chiffre, des soldes additionnés avec leur signe', async () => {
    await ouvrir(fourni(), LE_20);
    expect(t(document.querySelector('main h2'))).toMatch(/^Soldes prévus au /);
    expect(tous('main h2').map(t).slice(1)).toEqual(['Objectifs d’épargne', 'Matelas', 'Revenus saisonniers', 'Attendus, non reçus', 'Attendus, arrivés hors de la fenêtre', 'Attendus, à confirmer', 'Ordres permanents']);
    for (const nom of TITRES) expect(section(nom).firstElementChild!.matches('[data-chiffre]'), nom).toBe(true);
    expect(section('Ordres permanents').matches('[data-chiffre]')).toBe(true);
    // Un compte sans solde, un compte et trois tirelires en manque : un seul total, avec les signes.
    for (const nom of ['Comptes', 'Tirelires']) {
      const s = section(nom);
      expect(chiffre(s), nom).toContain(` · ${euro(sommeDesLignes(s))}`);
    }
    expect(chiffre(section('Comptes'))).toMatch(/^7 comptes · [^·]* €, dont 1 sans montant · 1 en manque$/);
    expect(chiffre(section('Tirelires'))).toBe(`8 tirelires · ${euro(254000)} · 3 en manque`);
    expect(chiffre(section('Objectifs d’épargne'))).toBe(`6 objectifs d’épargne · ${euro(2100000)}`);
    expect(chiffre(section('Matelas'))).toBe(`6 matelas · ${euro(225000)}`);
    expect(document.querySelector('[data-tous-les-matelas]')).toBeNull();
    expect(chiffre(section('Revenus saisonniers'))).toBe(`2 revenus saisonniers · ${euro(33000)} reçus`);
    expect(chiffre(section('Attendus, non reçus'))).toBe(`8 attendus non reçus · entrées ${euro(4500)} · sorties ${euro(23500)}`);
    expect(chiffre(section('Attendus, arrivés hors de la fenêtre'))).toBe('3 attendus hors de la fenêtre');
    // Deux attendus, deux opérations proposées chacun : comptés une fois.
    expect(chiffre(section('Attendus, à confirmer'))).toBe(`2 attendus à confirmer · sorties ${euro(30000)}`);
    expect(t(section('Ordres permanents'))).toBe('7 occurrences · 2 rapprochées, 2 attendues, 1 à confirmer, 1 arrivée hors de la fenêtre, 1 non reçue');
  });

  it('[niveau 2] points 6 et 10 — au-delà de 5 la liste se replie, jusqu’à 5 elle se montre ; dépliée ou non, chaque ligne y est', async () => {
    await ouvrir(fourni(), LE_20);
    expect(poignees()).toEqual(['Voir les 7 comptes', 'Voir les 8 tirelires', 'Voir les 6 objectifs d’épargne', 'Voir les 6 matelas', 'Voir les 8 attendus', 'Voir les 7 occurrences']);
    expect(replis().every((d) => !d.open)).toBe(true);
    for (const nom of ['Revenus saisonniers', 'Attendus, arrivés hors de la fenêtre', 'Attendus, à confirmer']) expect(repli(section(nom)), nom).toBeNull();
    const lignes: [string, string, number][] = [
      ['Comptes', ':scope > details > .row', 7],
      ['Tirelires', ':scope > details > .row', 8],
      ['Objectifs d’épargne', '[data-objectif]', 6],
      ['Matelas', '[data-matelas-de]', 6],
      ['Revenus saisonniers', '[data-saison]', 2],
      ['Attendus, non reçus', '[data-attendu]', 8],
      ['Attendus, arrivés hors de la fenêtre', '[data-hors-fenetre]', 3],
      ['Attendus, à confirmer', '[data-a-confirmer]', 2],
    ];
    for (const [nom, selecteur, combien] of lignes) expect(tous(selecteur, section(nom)), nom).toHaveLength(combien);
    // Une ligne par occurrence, sous l'en-tête de son compte ; l'occurrence à confirmer n'a qu'une opération proposée.
    expect(tous('[data-ordres-compte] > .row', repliDesOrdres()!).length - tous('[data-ordres-compte]').length).toBe(7);
    // Ce que les lignes montraient et offraient : leurs détails et leurs gestes.
    expect(tous('button', section('Comptes')).filter((b) => /^Détail · /.test(t(b))).length).toBeGreaterThan(0);
    for (const [nom, geste] of [['Attendus, non reçus', 'N’aura pas lieu'], ['Attendus, à confirmer', 'Confirmer']] as const) expect(tous('button', section(nom)).map(t), nom).toContain(geste);
    expect(tous('button', repliDesOrdres()!).map(t)).toContain('Confirmer');
    expect(t(document.querySelector('main'))).toContain('Hors tirelires sur le compte principal au');
  });

  it('[niveau 2] point 9 — ce qui explique un chiffre se replie sous lui ; la date et ce que « Confirmer » écrit restent visibles', async () => {
    await ouvrir(fourni(), LE_20);
    const explications = tous<HTMLDetailsElement>('main details[data-explication]');
    expect(explications.map((d) => t(d.querySelector('p')).slice(0, 20))).toEqual(['Le solde au 20 oct. ', expect.stringMatching(/./), 'Ce que chaque matela', 'Chaque occurrence de']);
    for (const d of explications) {
      expect(t(d.querySelector('summary'))).toBe('Comment lire ce chiffre');
      expect(d.open).toBe(false);
      // Sous le chiffre, avant les lignes.
      expect(d.previousElementSibling!.closest('[data-chiffre]') ?? d.parentElement!.querySelector(':scope > [data-chiffre]') ?? titre('Ordres permanents').nextElementSibling).not.toBeNull();
      expect(d.compareDocumentPosition(d.parentElement!.querySelector(':scope > details[data-repli]') ?? d) & Node.DOCUMENT_POSITION_PRECEDING).toBe(0);
    }
    const visibles = tous('main p').filter((p) => !p.closest('details')).map(t);
    expect(visibles.filter((x) => x.startsWith('Au ') && x.endsWith('quelle que soit la période choisie.'))).toHaveLength(1);
    expect(visibles.filter((x) => x.startsWith('Confirmer rapproche l’opération proposée'))).toHaveLength(2);
    expect(visibles.filter((x) => /Le solde au|Ce que chaque matelas|Chaque occurrence des ordres/.test(x))).toEqual([]);
  });
});

describe('[niveau 2] #1030 · le repli', () => {
  it('[niveau 2] point 7 — ouverts, ils le restent d’une période et d’un geste à l’autre ; fermés à chaque arrivée', async () => {
    await ouvrir(fourni(), LE_20);
    await toutDeplier();
    expect(replis().map((d) => d.open)).toEqual(Array(6).fill(true));
    const periodes = bilanPeriods(app.ledger, app.asOf);
    expect(await cliquerExactement(periodes[1]!.label)).toBe(true);
    expect(await cliquerExactement(`${periodes[0]!.label} · en cours`)).toBe(true);
    expect(replis().every((d) => d.open)).toBe(true);
    // Un geste sur une ligne dépliée : confirmer l'occurrence d'un ordre.
    await presser(tous<HTMLButtonElement>('button', repliDesOrdres()!).find((b) => t(b) === 'Confirmer')!);
    expect(t(section('Ordres permanents'))).toContain('3 rapprochées');
    expect(replis().every((d) => d.open)).toBe(true);
    await allerA('Plan');
    await allerAuBilan('Où j’en suis');
    expect(replis().length).toBeGreaterThan(0);
    expect(replis().some((d) => d.open)).toBe(false);
    // De même par « Détail » de l'accueil.
    await toutDeplier();
    await presser(document.querySelector<HTMLButtonElement>('.topbar .accueil-entree')!);
    await presser(tous<HTMLButtonElement>('button[aria-label^="Détail des tirelires"]')[0]!);
    expect(replis().length).toBeGreaterThan(0);
    expect(replis().some((d) => d.open)).toBe(false);
  });

  it('[niveau 2] points 3, 6 et 7 — un attendu répondu reste à sa place sans compter, et le repli ouvert le reste', async () => {
    await ouvrir(sixAttendus());
    const bloc = () => section('Attendus, non reçus');
    expect(chiffre(bloc())).toBe(`6 attendus non reçus · sorties ${euro(21000)}`);
    expect(repli(bloc())!.open).toBe(false);
    await toutDeplier();
    // Répondre : il en reste cinq, la liste n'est plus longue, ses six lignes restent ; revenir : elle le redevient, ouverte.
    await presser(tous<HTMLButtonElement>('button', bloc()).find((b) => t(b) === 'N’aura pas lieu')!);
    expect(chiffre(bloc())).toContain('5 attendus non reçus');
    expect(repli(bloc())).toBeNull();
    expect(tous('[data-attendu]', bloc())).toHaveLength(6);
    await presser(tous<HTMLButtonElement>('button', bloc()).find((b) => t(b) === 'Rétablir l’opération prévue')!);
    expect(repli(bloc())!.open).toBe(true);
  });
});

/** Six charges mensuelles attendues le 15 et jamais payées, sur un compte dont le relevé va au 28. */
function sixAttendus(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-10-31' });
  for (let i = 1; i <= 6; i++) {
    const f: PlannedFlow = { id: `f${i}`, name: `Charge ${i}`, kind: 'fixedCharge', amount: -euros(10 * i), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-15' }, dateWindowDays: 2, activeFrom: '2026-12-01' };
    l.plannedFlows.push(f);
  }
  l.operations.push({ id: 'courses', accountId: 'acc-principal', origin: 'imported', date: '2026-12-28', label: 'COURSES', normalizedLabel: 'COURSES', amount: -euros(1), state: 'untreated' });
  return l;
}
