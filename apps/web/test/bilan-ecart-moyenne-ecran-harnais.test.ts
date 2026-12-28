// @vitest-environment jsdom
/**
 * Harnais d'audit de #497 — point 4 du « Fait quand », niveau 2 (D83) : l'écart au budget du Bilan se calcule sur la moyenne affichée à côté de lui, à 3, 6 et 12
 * périodes. Décor : « Courses », besoin récurrent de 600 € par période, lu le 2 juin 2026.
 */
import { describe, expect, it } from 'vitest';
import { euros, exampleLedger, formatCents, type Ledger, type Operation } from '@tirelire/core';
import { allerA, allerAuBilan, app, attendre, cliquerExactement, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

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
  const depenses: [string, number][] = [
    ['2025-09-20', 300], ['2025-10-20', 300], ['2025-11-20', 300], ['2025-12-20', 300], ['2026-01-20', 300],
    ['2026-02-20', 400], ['2026-03-20', 500], ['2026-04-20', 650], ['2026-05-20', 650], ['2026-06-01', 10],
  ];
  depenses.forEach(([date, montant], i) => {
    const op: Operation = { id: `op-c-${i}`, accountId: 'acc-principal', origin: 'imported', date, label: 'COURSES', normalizedLabel: 'COURSES', amount: euros(-montant), state: 'reconciled' };
    l.operations.push(op);
    l.subOperations.push({ id: `al-c-${i}`, operationId: op.id, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } });
  });
  return l;
}

/** Le texte de la ligne « Budget « … » » du Bilan. */
const ligneCourses = () => t(tous('main .card > div').find((d) => t(d).startsWith('Budget « ') && t(d).includes('par période'))!);

describe('#497 — l’écart au budget suit la moyenne affichée', () => {
  it('[niveau 2] point 4 : à 3, 6 et 12 périodes, l’écart se calcule sur avg3, avg6, avg12', async () => {
    fixerLeJour('2026-06-02');
    await ouvrirLApplication();
    await app.replaceWith(courses());
    await rendu();
    await allerAuBilan('Ce qui a été dépensé');
    const attendu: [number, number][] = [[3, euros(650)], [6, euros(500)], [12, euros(425)]];
    for (const [n, moyenne] of attendu) {
      expect(await cliquerExactement(`${n} périodes`)).toBe(true);
      await attendre(() => ligneCourses().includes(`moy. ${fmt(moyenne)}`), `la moyenne à ${n} périodes`);
      const ecart = moyenne - euros(600);
      const texte = ecart > 0 ? `en moyenne ${fmt(ecart)} au-dessus du budget` : `en moyenne ${fmt(-ecart)} sous le budget`;
      expect(ligneCourses(), `l’écart à ${n} périodes`).toContain(texte);
    }
  });
});
