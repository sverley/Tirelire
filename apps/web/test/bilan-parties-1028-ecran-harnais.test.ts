// @vitest-environment jsdom
/**
 * Harnais d'audit de #1028 (2/2) — hors registre : les trois parties du catalogue, les modèles fournis, l'en-tête, le corps, la
 * carte d'un modèle lié et le panneau de composition. Le reste : `bilan-parties-1028-harnais.test.ts`. Composé des tests du
 * codeur, retenus et complétés.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { composableBlocks, emptyLedger, exampleLedger, JOUR_DE_L_EXEMPLE, REPORT_BLOCKS, REPORT_PARTS, REPORT_PATTERNS, readReport, reportCatalogue, type ReportPattern } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { poserUnRepere } from './garde';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const h1 = () => t(document.querySelector('main h1'));
const listes = () => tous('main [data-points]').map((ul) => [ul.dataset['points'], t(document.getElementById(ul.getAttribute('aria-labelledby')!)), tous('button', ul).length]);

async function ouvrir(blocks: ReportPattern['blocks']) {
  await app.replaceWith(exampleLedger());
  app.asOf = JOUR_DE_L_EXEMPLE;
  await rendu();
  const { patrons } = await import('../src/lib/rapport/patrons.svelte');
  patrons.miens = [{ id: 'a', name: 'Essai', description: 'Essai.', blocks }];
  patrons.livres = REPORT_PATTERNS.slice(0, 1);
  await allerA('Bilan');
  await presser(tous('[data-bilan-affiche]')[0]!);
  await presser(tous('[data-patron="a"]')[0]!);
  return readReport(app.ledger, patrons.miens[0]!, JOUR_DE_L_EXEMPLE).headline;
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

const AJUSTER = { block: 'adjustments' };
const FAIRE = { block: 'standingTransfers' };

describe('[niveau 2] #1028 · l’en-tête et le corps (points 4 à 6)', () => {
  it('les deux : le titre les sépare, « À faire » avant « À ajuster » (points 4 et 5)', async () => {
    const e = await ouvrir([AJUSTER, FAIRE]);
    expect(h1()).toBe(`${e.toDo} points à faire, ${e.toAdjust} à ajuster`);
    expect(listes()).toEqual([['toDo', 'À faire', 1], ['toAdjust', 'À ajuster', 1]]);
    expect(tous('main h2').map(t)).toEqual(['À ajuster', 'À faire']);
  });
  it('des points à ajuster seulement : une seule liste, nommée', async () => {
    const e = await ouvrir([AJUSTER]);
    expect(h1()).toBe(`${e.toAdjust} points à ajuster`);
    expect(listes()).toEqual([['toAdjust', 'À ajuster', 1]]);
  });
  it('des points à faire seulement : le titre d’avant', async () => {
    const e = await ouvrir([FAIRE]);
    expect(h1()).toBe(`${e.toDo} point${e.toDo > 1 ? 's' : ''} à faire`);
    expect(listes()).toEqual([['toDo', 'À faire', 1]]);
  });
});

const ORDRE = ['observed', 'toDo', 'toAdjust'];
const PARTIES = {
  observed: ['incomeSplit', 'upcomingDueDates', 'goalProgress', 'durationTotals', 'tirelireTransfers', 'regularTransfers', 'categorySpending', 'budgetComparison'],
  toDo: ['standingTransfers', 'oneOffTransfers', 'transfersToConfirm', 'missingFlows'],
  toAdjust: ['adjustments'],
};
const partieDe = (bloc: string) => REPORT_BLOCKS.find((d) => d.id === bloc)!.part;

describe('[niveau 2] #1028 · le catalogue (points 1, 7, 8, 11 et 12)', () => {
  it('trois parties, dans l’ordre, chaque bloc dans une seule, et les deux anciens identifiants ne se rendent plus', () => {
    const c = reportCatalogue();
    expect(c.parts).toEqual({ observed: 'Ce qui se constate', toDo: 'À faire', toAdjust: 'À ajuster' });
    expect(Object.keys(REPORT_PARTS)).toEqual(ORDRE);
    expect(Object.fromEntries(composableBlocks().map((g) => [g.part, g.blocks.map((b) => b.id)]))).toEqual(PARTIES);
    expect(c.blocks.map((b) => b.id)).toEqual(ORDRE.flatMap((p) => PARTIES[p as keyof typeof PARTIES]));
    expect(JSON.stringify(c)).not.toMatch(/"(bank|accounts)"\s*:\s*"|"part":"(bank|accounts)"|À la banque|Ce que disent les comptes/);
  });
  it('les modèles fournis rangent leurs blocs partie par partie, et le général les porte tous', () => {
    for (const p of REPORT_PATTERNS) {
      const rangs = p.blocks.map((b) => ORDRE.indexOf(partieDe(b.block)));
      expect(rangs, p.id).toEqual([...rangs].sort((a, b) => a - b));
    }
    expect(REPORT_PATTERNS[0]!.blocks.map((b) => b.block)).toEqual(REPORT_BLOCKS.map((d) => d.id));
    expect(REPORT_PATTERNS[0]!.description).toBe('Où en sont le budget et les comptes, ce qui est à faire à la banque ou dans l’application, et ce qu’il y aurait à ajuster.');
  });
  it('sur l’exemple, chaque bloc garde son nombre de points', () => {
    const r = readReport(exampleLedger(), REPORT_PATTERNS[0]!, JOUR_DE_L_EXEMPLE);
    expect(r.headline.blocks.map((b) => [b.block, b.actions])).toEqual([['standingTransfers', 2], ['oneOffTransfers', 2], ['adjustments', 4]]);
    expect([r.headline.toDo, r.headline.toAdjust, r.actions]).toEqual([4, 4, 8]);
  });
});

describe('[niveau 2] #1028 · à l’écran (points 3, 6, 9 et 10)', () => {
  it('une base vide : ni titre de partie, ni liste de boutons', async () => {
    await app.replaceWith(emptyLedger());
    await allerA('Bilan');
    expect(tous('main h2').map(t).filter((x) => Object.values<string>(REPORT_PARTS).includes(x))).toEqual([]);
    expect(listes()).toEqual([]);
  });
  it('un modèle lié montre ses blocs déplacés, une fois', async () => {
    const l = exampleLedger();
    l.reportTemplates = [{ id: 'x', name: 'Le mien', follows: 'rental' , scope: { accounts: ['acc-principal'] } }];
    await app.replaceWith(l);
    app.asOf = JOUR_DE_L_EXEMPLE;
    await allerA('Bilan');
    // La composition vue sur `main` : « Attendu, pas reconnu » juste après « Entré, dépensé, mis de côté ».
    const blocs = REPORT_PATTERNS.find((p) => p.id === 'rental')!.blocks.filter((b) => b.block !== 'missingFlows');
    blocs.splice(1, 0, { block: 'missingFlows', options: { periods: 12 } });
    poserUnRepere('blocsVus.x', JSON.stringify(blocs));
    await presser(tous('[data-bilan-affiche]')[0]!);
    await presser(tous('[data-patron="x"]')[0]!);
    const carte = t(tous('[data-mise-a-jour]')[0]);
    expect(carte).toContain('Blocs déplacés');
    expect(carte).not.toMatch(/Blocs ajoutés|Blocs retirés/);
  });
  it('le panneau de composition : les groupes et la partie de chaque ligne sont ceux du catalogue', async () => {
    await app.replaceWith(exampleLedger());
    await allerA('Bilan');
    await presser(tous<HTMLButtonElement>('main button').find((b) => t(b).includes('Modifier ce modèle'))!);
    const groupes = tous('form.panneau optgroup');
    expect(groupes.map((g) => [g.getAttribute('label'), tous<HTMLOptionElement>('option', g).map((o) => o.value)])).toEqual(composableBlocks().map((g) => [g.partName, g.blocks.map((b) => b.id)]));
    for (const ligne of tous('[data-bloc-compose]')) expect(t(ligne), ligne.dataset['blocCompose']).toContain(REPORT_PARTS[partieDe(ligne.dataset['blocCompose']!)]);
  });
});
