// @vitest-environment jsdom
// Tests du codeur de #563, niveau 4 : la synthèse du Bilan, sa durée et la ligne « non classé », sans navigateur.
import { describe, expect, it } from 'vitest';
import { durationPeriods, emptyLedger, exampleLedger, formatCents, readDurationTotals, shortDate, type Duration, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, attendre, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';

const AU = '2026-06-15';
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
const lu = (d: Duration) => readDurationTotals(app.ledger, durationPeriods(app.ledger, AU, d), AU);
function comparer(d: Duration) {
  const { periods, total } = lu(d);
  expect(t(document.querySelector('[data-duree]'))).toContain(`${periods.length} période`);
  expect(ligne('entrees')).toContain(fmt(total.income));
  expect(ligne('sorties')).toContain(fmt(total.expense));
  expect(ligne('solde')).toContain(fmt(total.balance));
  expect(ligne('mis-de-cote')).toContain(fmt(total.setAside));
  expect(ligne('revenu')).toContain(fmt(total.takenBack));
  expect(ligne('non-classe-entrees')).toContain(`${total.unclassifiedIncome.count} opération`);
  expect(ligne('non-classe-entrees')).toContain(fmt(total.unclassifiedIncome.total));
  expect(ligne('non-classe-sorties')).toContain(`${total.unclassifiedExpense.count} opération`);
  expect(ligne('non-classe-sorties')).toContain(fmt(total.unclassifiedExpense.total));
}
const dates = (i: number) => tous<HTMLInputElement>('[data-dates] input')[i]!;
const compteur = () => t(document.body).match(/(\d+) opération\(s\) sur \d+ connues/)?.[1];
const bouton = (texte: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === texte);

describe('[niveau 4] #563 · la synthèse du Bilan', () => {
  it('[niveau 4] sans budget ni catégorie : les nombres du cœur pour 6 périodes, tout l’historique et des dates ; le détail se déplie', async () => {
    await ouvrir();
    comparer({ periods: 6 });
    expect(document.querySelector('[data-detail]')).toBeNull();
    await cliquerExactement('Détail par période');
    const periodes = tous('[data-detail] [data-periode]');
    expect(periodes.map((p) => p.getAttribute('data-periode'))).toEqual(lu({ periods: 6 }).periods.map((p) => p.key).reverse());
    expect(t(periodes[0])).toContain(fmt(lu({ periods: 6 }).periods.at(-1)!.expense));
    await cliquerExactement('Masquer le détail par période');
    expect(document.querySelector('[data-detail]')).toBeNull();

    await cliquerExactement('Tout l’historique');
    comparer({ all: true });
    expect(lu({ all: true }).periods.length).toBeGreaterThan(12);

    await cliquerExactement('Dates…');
    await saisir(dates(0), '2025-06-01');
    await saisir(dates(1), '2025-09-30');
    comparer({ from: '2025-06-01', to: '2025-09-30' });

    await saisir(dates(0), '2026-01-01');
    expect(t(document.querySelector('[role="alert"]'))).toContain('mauvais ordre');
    comparer({ from: '2025-06-01', to: '2025-09-30' });
  });

  it('[niveau 4] la ligne « non classé » mène à ce qu’elle compte ; la restriction s’ôte ; le retour garde la durée', async () => {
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

  it('[niveau 4] une ligne à 0 reste écrite et n’offre pas le geste', async () => {
    const l = releve();
    l.operations = l.operations.filter((o) => o.amount < 0);
    await ouvrir(l);
    expect(ligne('non-classe-entrees')).toContain('0 opération');
    expect(ligne('entrees')).toContain(fmt(0));
    expect(document.querySelector('button[data-ligne="non-classe-entrees"]')).toBeNull();
  });

  it('[niveau 4] classée, l’opération ne compte plus au retour ; un automatisme créé depuis la recherche ne porte pas la restriction', async () => {
    await ouvrir();
    const n = lu({ periods: 6 }).total.unclassifiedExpense.count;
    await presser(document.querySelector<HTMLElement>('[data-synthese] button[data-ligne="non-classe-sorties"]')!);
    await saisir(document.querySelector<HTMLInputElement>('input[placeholder="SUPERMARCHE"]')!, 'COURSES');
    expect(compteur()).toBe(String(n));
    await presser(tous<HTMLButtonElement>('button.primary').find((b) => !!b.closest('main .actions') && !b.closest('form'))!);
    await cliquerExactement('Enregistrer l’automatisme');
    const [a] = app.ledger.automations;
    expect(a?.selection).toEqual({ labelPattern: 'COURSES' });

    const op = app.ledger.operations.find((o) => o.id === 'courses13')!;
    app.upsert('categories', { id: 'cat', name: 'Divers', nature: 'expense' });
    app.upsert('subOperations', { id: 'part', operationId: op.id, categoryId: 'cat', share: { kind: 'fixed', amount: op.amount } });
    app.back();
    await rendu();
    expect(ligne('non-classe-sorties')).toContain(`${lu({ periods: 6 }).total.unclassifiedExpense.count} opération`);
  });

  it('[niveau 4] avec une cible, la ligne des sorties dit seule que la comparaison attend ; sans cible, elle ne le dit pas ; les catégories suivent la durée', async () => {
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
    await presser(tous<HTMLButtonElement>('button.row').find((b) => t(b).includes('cible'))!);
    expect(tous('main tbody tr')).toHaveLength(lu({ all: true }).periods.length);
  });
});
