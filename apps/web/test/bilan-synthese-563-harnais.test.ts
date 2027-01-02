// @vitest-environment jsdom
// Harnais d'audit de #563 — la synthèse du Bilan, sa durée et la ligne « non classé », sans navigateur.
// Tests du codeur, retenus et complétés : point 2 au niveau 1 (U5, I3), les autres au niveau 2.
import { describe, expect, it } from 'vitest';
import { alive, durationPeriods, emptyLedger, exampleLedger, formatCents, fuzzyPattern, readBudgetComparison, readDurationTotals, reviewReplenishments, reviewRowShown, shortDate, type Duration, type Ledger, type Totals } from '@tirelire/core';
import { bancInvente, FIN, GRAINE } from '../../../packages/core/test/banc-invente';
import { faireLesComptes } from '../../../packages/core/test/banc-invente-comptes';
import { allerAuBilan, app, attendre, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';

const AU = '2026-06-15';
const comptes = await faireLesComptes(bancInvente(GRAINE));
const fmt = (c: number) => formatCents(c).replace(/[\s  ]+/g, ' ');

/** Quatorze mois d'opérations inventées, sans budget, tirelire ni catégorie ; un virement vers un livret. */
function releve(): Ledger {
  const l = emptyLedger();
  l.accounts = [
    { id: 'acc-principal', name: 'Courant', kind: 'principal' },
    { id: 'liv', name: 'Livret', kind: 'epargne' },
  ] as Ledger['accounts'];
  const add = (id: string, date: string, amount: number, plus: object = {}) =>
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id.toUpperCase(), normalizedLabel: id.toUpperCase(), amount, state: 'untreated', ...plus });
  for (let i = 0; i < 14; i++) {
    const d = new Date(Date.UTC(2025, 4 + i, 3)).toISOString().slice(0, 10);
    add(`paie${i}`, d, 200000);
    add(`courses${i}`, d, -30000 - i * 100);
  }
  add('virement-livret', '2026-05-10', -5000, { transferAccountId: 'liv' });
  add('retour-livret', '2026-05-20', 1200, { transferAccountId: 'liv' });
  return l;
}

async function ouvrir(l: Ledger = releve()) {
  fixerLeJour(AU);
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('Ce qui a été dépensé');
  await attendre(() => !!document.querySelector('[data-synthese]'), 'la synthèse');
}

const ligne = (cle: string) => t(document.querySelector(`[data-synthese] > [data-ligne="${cle}"]`));
const lu = (d: Duration, au = AU) => readDurationTotals(app.ledger, durationPeriods(app.ledger, au, d), au);
const operations = (n: number) => `${n} opération${n > 1 ? 's' : ''}`;
/** Ce que chaque ligne doit écrire, exactement, pour ces totaux : libellé, nombre et somme. */
const attendues = (x: Totals): Array<[string, string]> => [
  ['entrees', `Entrées ${fmt(x.income)}`],
  ['sorties', `Sorties ${fmt(x.expense)}`],
  ['solde', `Solde ${fmt(x.balance)}`],
  ['mis-de-cote', `Mis de côté ${fmt(x.setAside)}`],
  ['revenu', `Repris sur ce qui a été mis de côté ${fmt(x.takenBack)}`],
  ['non-classe-entrees', `Non classé en entrées ${operations(x.unclassifiedIncome.count)} ${fmt(x.unclassifiedIncome.total)}`],
  ['non-classe-sorties', `Non classé en sorties ${operations(x.unclassifiedExpense.count)} ${fmt(x.unclassifiedExpense.total)}`],
];
/** Le texte d'une ligne, sans les blancs de mise en page ni le chevron. */
const texte = (e: Element | null | undefined) => t(e).replace('La comparaison au budget attend leur classement.', '').replace(/ ?›/g, '').replace(/\s/g, '');
function comparerLignes(dans: string, x: Totals) {
  for (const [cle, attendu] of attendues(x)) expect(texte(document.querySelector(`${dans} > [data-ligne="${cle}"]`)), cle).toBe(attendu.replace(/\s/g, ''));
}
function comparer(d: Duration, au = AU) {
  const { periods, total } = lu(d, au);
  const bornes = durationPeriods(app.ledger, au, d);
  expect(t(document.querySelector('[data-duree]'))).toBe(`Du ${shortDate(bornes[0]!.start)} au ${shortDate(bornes.at(-1)!.end)} · ${periods.length} période${periods.length > 1 ? 's' : ''}`);
  comparerLignes('[data-synthese]', total);
}
/** Le détail déplié : chaque période de la durée, de la plus récente à la plus ancienne, au centime près. */
function comparerDetail(d: Duration) {
  const periods = [...lu(d).periods].reverse();
  const blocs = tous('[data-detail] [data-periode]');
  expect(blocs.map((p) => p.getAttribute('data-periode'))).toEqual(periods.map((p) => p.key));
  periods.forEach((p, i) => {
    comparerLignes(`[data-periode="${p.key}"]`, p);
    expect(t(blocs[i]!.querySelector('strong')!.parentElement).includes('partiel'), p.key).toBe(p.partial);
  });
}
const dates = (i: number) => tous<HTMLInputElement>('[data-dates] input')[i]!;
const compteur = () => t(document.body).match(/(\d+) opération\(s\) sur \d+ connues/)?.[1];
const bouton = (texte: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === texte);

describe('#563 · la synthèse du Bilan', () => {
  it('[niveau 1] point 2 — après un import sur une base sans budget ni catégorie, la synthèse se lit et compte tout ce qui reste à classer', async () => {
    await ouvrir();
    const periodes = durationPeriods(app.ledger, AU, { periods: 6 });
    const duree = app.ledger.operations.filter((o) => !o.transferAccountId && o.date >= periodes[0]!.start && o.date <= AU);
    const sorties = duree.filter((o) => o.amount < 0);
    expect(sorties.length).toBeGreaterThan(0);
    expect(ligne('non-classe-sorties')).toContain(operations(sorties.length));
    expect(ligne('non-classe-sorties')).toContain(fmt(-sorties.reduce((s, o) => s + o.amount, 0)));
    expect(ligne('non-classe-entrees')).toContain(operations(duree.length - sorties.length));
  });

  it('[niveau 2] points 1, 3, 4 — les nombres du cœur pour 6 périodes, tout l’historique et des dates ; le détail de chaque période se déplie et se replie', async () => {
    await ouvrir();
    comparer({ periods: 6 });
    expect(lu({ periods: 6 }).total.setAside).toBeGreaterThan(0);
    expect(lu({ periods: 6 }).total.takenBack).toBeGreaterThan(0);
    expect(document.querySelector('[data-detail]')).toBeNull();
    await cliquerExactement('Détail par période');
    comparerDetail({ periods: 6 });
    await cliquerExactement('Masquer le détail par période');
    expect(document.querySelector('[data-detail]')).toBeNull();

    for (const n of [3, 12]) {
      await cliquerExactement(`${n} périodes`);
      comparer({ periods: n });
    }
    await cliquerExactement('Tout l’historique');
    comparer({ all: true });
    expect(lu({ all: true }).periods.length).toBeGreaterThan(12);
    await cliquerExactement('Détail par période');
    comparerDetail({ all: true });
    expect(lu({ all: true }).periods.some((p) => p.partial)).toBe(true);

    await cliquerExactement('Dates…');
    const tout = durationPeriods(app.ledger, AU, { all: true });
    expect([dates(0).value, dates(1).value]).toEqual([tout[0]!.start, tout.at(-1)!.end]);
    expect(lu({ from: dates(0).value, to: dates(1).value }).periods.length).toBeGreaterThan(12);
    await saisir(dates(0), '2025-06-01');
    await saisir(dates(1), '2025-09-30');
    comparer({ from: '2025-06-01', to: '2025-09-30' });
    comparerDetail({ from: '2025-06-01', to: '2025-09-30' });

    await saisir(dates(0), '2026-01-01');
    expect(t(document.querySelector('[data-dates] + [role="alert"]'))).toContain('mauvais ordre');
    comparer({ from: '2025-06-01', to: '2025-09-30' });
  });

  it('[niveau 2] point 11 — sur le banc inventé de #515 : les nombres du cœur pour 6 périodes, tout l’historique et des dates', async () => {
    fixerLeJour(FIN);
    await ouvrirLApplication();
    await app.replaceWith(structuredClone(comptes.ledger) as Ledger);
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    await attendre(() => !!document.querySelector('[data-synthese]'), 'la synthèse');
    comparer({ periods: 6 }, FIN);
    await cliquerExactement('Tout l’historique');
    comparer({ all: true }, FIN);
    await cliquerExactement('Dates…');
    await saisir(dates(0), `${Number(FIN.slice(0, 4)) - 1}-01-01`);
    await saisir(dates(1), `${Number(FIN.slice(0, 4)) - 1}-12-31`);
    comparer({ from: `${Number(FIN.slice(0, 4)) - 1}-01-01`, to: `${Number(FIN.slice(0, 4)) - 1}-12-31` }, FIN);
  });

  it('[niveau 2] point 1 — une seule opération saisie, sans import : la synthèse se lit', async () => {
    const l = releve();
    l.operations = [{ ...l.operations[1]!, origin: 'manual', date: AU }];
    await ouvrir(l);
    comparer({ periods: 6 });
    expect(ligne('non-classe-sorties')).toContain('1 opération ');
  });

  it('[niveau 2] point 5 — les lignes de catégorie, revenus compris, et les renflouements lisent la durée choisie', async () => {
    fixerLeJour(AU);
    await ouvrirLApplication();
    // Deux renflouements : un récent, un de septembre 2025, que seules les durées longues lisent.
    const avecRenflouements = exampleLedger();
    for (const [id, date] of [['renf-recent', '2026-06-02'], ['renf-ancien', '2025-09-02']] as const) {
      avecRenflouements.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id, normalizedLabel: id, amount: 5000, state: 'locked' });
      avecRenflouements.subOperations.push({ id: `part-${id}`, operationId: id, tirelireId: 'env-alim', replenishment: 'external', share: { kind: 'fixed', amount: 5000 } });
    }
    await app.replaceWith(avecRenflouements);
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    await presser(document.querySelector<HTMLInputElement>('main input[type="checkbox"]')!);
    const renflouements: number[] = [];
    for (const [nom, d] of [['3 périodes', { periods: 3 }], ['12 périodes', { periods: 12 }], ['Tout l’historique', { all: true }]] as const) {
      await cliquerExactement(nom);
      comparer(d);
      const periods = durationPeriods(app.ledger, AU, d);
      const lignes = readBudgetComparison(app.ledger, periods, periods.length, AU).lines.filter((l) => reviewRowShown(l.review, true));
      expect(lignes.length).toBeGreaterThan(0);
      const lues = tous('main button.row').filter((b) => !!b.querySelector('strong'));
      expect(lues.map((b) => t(b.querySelector('strong')))).toEqual(lignes.map((l) => l.review.name));
      lignes.forEach((l, i) => {
        if (l.verdict !== 'none-classified') expect(t(lues[i])).toContain(`moy. ${fmt(l.average)} · de ${fmt(l.review.min)} à ${fmt(l.review.max)}`);
      });
      for (const r of reviewReplenishments(app.ledger, periods)) {
        renflouements.push(r.count);
        expect(t(document.body)).toContain(`${r.count} fois sur ${periods.length} périodes`);
      }
    }
    // Les renflouements changent avec la durée.
    expect(new Set(renflouements).size).toBeGreaterThan(1);
  });

  it('[niveau 2] points 8, 9 — la ligne « non classé » mène à ce qu’elle compte ; la restriction s’ôte ; le retour garde la durée', async () => {
    await ouvrir();
    await cliquerExactement('Tout l’historique');
    const n = lu({ all: true }).total.unclassifiedExpense.count;
    await presser(document.querySelector<HTMLElement>('[data-synthese] button[data-ligne="non-classe-sorties"]')!);
    expect(app.view).toBe('operations');
    expect(compteur()).toBe(String(n));
    expect(t(document.querySelector('[data-restriction]'))).toContain(`non classées en sorties, du ${shortDate('2025-05-01')}`);

    app.back();
    await rendu();
    expect(ligne('non-classe-sorties')).toContain(`${n} opération`);
    expect(bouton('Tout l’historique')!.getAttribute('aria-pressed')).toBe('true');

    await presser(document.querySelector<HTMLElement>('[data-synthese] button[data-ligne="non-classe-sorties"]')!);
    await presser(bouton('Ôter cette restriction')!);
    expect(document.querySelector('[data-restriction]')).toBeNull();
    expect((document.querySelector('select.btn') as HTMLSelectElement).value).toBe('untreated');
  });

  it('[niveau 2] point 8 — exactement les opérations comptées, de chaque sens, verrouillées ou classées en partie comprises ; aucun champ de la recherche rempli', async () => {
    const l = releve();
    // Verrouillée à la main sans catégorie ; classée pour une part seulement ; classée en entier.
    l.operations.find((o) => o.id === 'courses11')!.state = 'locked';
    l.categories = [{ id: 'cat', name: 'Divers', nature: 'expense' }] as Ledger['categories'];
    l.subOperations = [
      { id: 'p1', operationId: 'courses12', categoryId: 'cat', share: { kind: 'fixed', amount: -1000 } },
      { id: 'p2', operationId: 'courses10', categoryId: 'cat', share: { kind: 'fixed', amount: -31000 } },
    ] as Ledger['subOperations'];
    await ouvrir(l);
    await cliquerExactement('Dates…');
    await saisir(dates(0), '2026-02-01');
    await saisir(dates(1), '2026-05-31');
    const d = { from: '2026-02-01', to: '2026-05-31' };
    const periods = durationPeriods(app.ledger, AU, d);
    for (const [cle, sens, nom] of [['non-classe-sorties', -1, 'sorties'], ['non-classe-entrees', 1, 'entrées']] as const) {
      const attendues = alive(app.ledger.operations).filter(
        (o) => !o.transferAccountId && o.amount * sens > 0 && o.id !== 'courses10' && o.date >= periods[0]!.start && o.date <= periods.at(-1)!.end,
      );
      await presser(document.querySelector<HTMLElement>(`[data-synthese] button[data-ligne="${cle}"]`)!);
      expect(compteur()).toBe(String(attendues.length));
      for (const o of alive(app.ledger.operations)) expect(new RegExp(`\\b${o.label}\\b`).test(t(document.querySelector('main'))), o.id).toBe(attendues.includes(o));
      expect(t(document.querySelector('[data-restriction]'))).toContain(`non classées en ${nom}, du ${shortDate(periods[0]!.start)} au ${shortDate(periods.at(-1)!.end)}`);
      expect(document.querySelector<HTMLInputElement>('input[placeholder="SUPERMARCHE"]')?.value ?? '').toBe('');
      expect(tous<HTMLInputElement>('main input[type="date"]').map((i) => i.value).join('')).toBe('');
      // Le bouton retour de l'application ramène au Bilan sur la même durée.
      await presser(document.querySelector<HTMLElement>('button[aria-label="Retour"]')!);
      comparer(d);
    }
  });

  it('[niveau 2] points 1, 8 — une ligne à 0 reste écrite et n’offre pas le geste', async () => {
    const l = releve();
    l.operations = l.operations.filter((o) => o.amount < 0);
    await ouvrir(l);
    expect(ligne('non-classe-entrees')).toContain('0 opération');
    expect(ligne('entrees')).toContain(fmt(0));
    expect(document.querySelector('button[data-ligne="non-classe-entrees"]')).toBeNull();
  });

  it('[niveau 2] points 8, 9 — classée, l’opération ne compte plus au retour ; un automatisme créé depuis la recherche ne porte pas la restriction', async () => {
    await ouvrir();
    const n = lu({ periods: 6 }).total.unclassifiedExpense.count;
    await presser(document.querySelector<HTMLElement>('[data-synthese] button[data-ligne="non-classe-sorties"]')!);
    await saisir(document.querySelector<HTMLInputElement>('input[placeholder="SUPERMARCHE"]')!, 'COURSES');
    expect(compteur()).toBe(String(n));
    await presser(tous<HTMLButtonElement>('button.primary').find((b) => !!b.closest('main .actions') && !b.closest('form'))!);
    await cliquerExactement('Enregistrer l’automatisme');
    const [a] = app.ledger.automations;
    expect(a?.selection).toEqual({ labelPattern: fuzzyPattern(['COURSES']) });

    const op = app.ledger.operations.find((o) => o.id === 'courses13')!;
    app.upsert('categories', { id: 'cat', name: 'Divers', nature: 'expense' });
    app.upsert('subOperations', { id: 'part', operationId: op.id, categoryId: 'cat', share: { kind: 'fixed', amount: op.amount } });
    app.back();
    await rendu();
    expect(ligne('non-classe-sorties')).toContain(`${lu({ periods: 6 }).total.unclassifiedExpense.count} opération`);
  });

  it('[niveau 2] points 5, 7 — avec une cible, la ligne des sorties dit seule que la comparaison attend ; sans cible, elle ne le dit pas ; les catégories suivent la durée', async () => {
    await ouvrir();
    expect(t(document.body)).not.toContain('attend leur classement');
    // L'exemple, qui porte des cibles, avec les seules opérations du relevé.
    const l = exampleLedger();
    l.operations = releve().operations.filter((o) => !o.transferAccountId);
    l.subOperations = [];
    l.shortfallAnswers = [];
    await app.replaceWith(l);
    await rendu();
    await cliquerExactement('Tout l’historique');
    expect(t(document.body).match(/attend leur classement/g)).toHaveLength(1);
    expect(t(document.querySelector('[data-a-classer]'))).toContain('Non classé en sorties');
    const reste = lu({ all: true }).total.unclassifiedExpense;
    const groupe = t(document.querySelector('main'));
    // La somme à classer ne s'écrit que dans la ligne « non classé » ; le total des sorties, qui peut l'égaler, est ôté du compte.
    const hors = document.querySelector('main')!.cloneNode(true) as HTMLElement;
    for (const cle of ['sorties', 'non-classe-entrees']) hors.querySelector(`[data-synthese] > [data-ligne="${cle}"]`)!.remove();
    expect(t(hors).split(fmt(reste.total))).toHaveLength(2);
    expect(t(hors).split(operations(reste.count))).toHaveLength(2);
    expect(groupe).not.toContain('à classer sur ces périodes');
    expect(groupe).not.toContain('sous le budget');
    expect(groupe).not.toContain('Montant par période suggéré');
    await presser(tous<HTMLButtonElement>('button.row').find((b) => t(b).includes('par période'))!);
    expect(tous('main tbody tr')).toHaveLength(lu({ all: true }).periods.length);
  });
});
