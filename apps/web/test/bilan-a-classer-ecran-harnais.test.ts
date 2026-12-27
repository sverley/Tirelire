// @vitest-environment jsdom
// Harnais d'audit de #534 — l'écran Bilan, niveau 2.
// Elle ne rend pas au registre : un harnais de niveau 2, joué au seuil 2.
/**
 * #534 — l'écran Bilan, sans navigateur : des achats restent à classer ; la phrase dit leur nombre et
 * leur somme, aucune ligne ne dit « sous le budget », aucune cible n'est suggérée ; classés, la phrase
 * disparaît et l'écart revient. Décor : « Courses », 600 € par période, lu le 2 juin 2026.
 */
import { describe, expect, it } from 'vitest';
import { euros, exampleLedger, formatCents, type Ledger, type Operation } from '@tirelire/core';
import { allerA, allerAuBilan, app, attendre, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

const fmt = (c: number) => formatCents(c).replace(/[\s  ]+/g, ' ');

function courses(): Ledger {
  const l = exampleLedger();
  l.operations = [];
  l.subOperations = [];
  l.shortfallAnswers = [];
  l.settings.periodStartDay = 1;
  l.needs = l.needs.filter((n) => n.id !== 'need-alim-apres');
  const need = l.needs.find((n) => n.id === 'need-alim')!;
  need.amount = euros(600);
  delete need.activeTo;
  need.periodicity = { interval: 1, unit: 'month', anchorDate: '2025-09-01' };
  const add = (id: string, date: string, montant: number, classe: boolean) => {
    const op: Operation = { id, accountId: 'acc-principal', origin: 'imported', date, label: 'ACHAT', normalizedLabel: 'ACHAT', amount: euros(-montant), state: 'reconciled' };
    l.operations.push(op);
    if (classe) l.subOperations.push({ id: `al-${id}`, operationId: id, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } });
  };
  for (const [i, d] of ['2026-02-20', '2026-03-20', '2026-04-20', '2026-05-20'].entries()) add(`c${i}`, d, 300, true);
  add('x0', '2026-03-03', 100, false);
  add('x1', '2026-04-03', 50, false);
  return l;
}

const ligne = () => t(tous('main .card > div').find((d) => t(d).startsWith('Budget « ') && t(d).includes('par période'))!);
/** Depuis #563 (point 7), le nombre et la somme s'écrivent dans la ligne « non classé » des sorties de la synthèse, et là seulement. */
const phrase = () => t(tous('main [data-a-classer]')[0]);

describe('[niveau 2] #534 · le Bilan et ce qui reste à classer', () => {
  it('[niveau 2] la phrase, sans « sous le budget » ni cible suggérée ; puis, classés, l’écart revient', async () => {
    fixerLeJour('2026-06-02');
    await ouvrirLApplication();
    await app.replaceWith(courses());
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    await attendre(() => ligne() !== '', 'la ligne « Budget »');
    expect(phrase()).toContain('2 opérations');
    expect(phrase()).toContain(fmt(euros(150)));
    expect(phrase()).toContain('La comparaison au budget attend leur classement.');
    expect(ligne()).not.toContain('sous le budget');
    expect(t(document.body)).not.toContain('Montant par période suggéré');

    const classee = courses();
    for (const id of ['x0', 'x1']) {
      const op = classee.operations.find((o) => o.id === id)!;
      classee.subOperations.push({ id: `al-${id}`, operationId: id, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } });
    }
    await app.replaceWith(classee);
    await rendu();
    await attendre(() => phrase() === '', 'la phrase disparue');
    expect(ligne()).toContain('sous le budget');
  });
});
