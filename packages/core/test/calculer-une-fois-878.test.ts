/**
 * Ne calculer qu'une fois la même chose (#878). Que rien n'y rende un état précédent se vérifie dans
 * `calculer-une-fois-878-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  addDays,
  computePlan,
  euros,
  exampleLedger,
  readBudgetAhead,
  readToAdjust,
  type ISODate,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { enLecture, gardeParEtat, gardePendantLaLecture } from '../src/lecture-gardee.js';

const JOUR: ISODate = '2026-10-20';
const neuf = (l: Ledger): Ledger => structuredClone(l);

/** L'exemple, avec ce que des relevés y apportent : un ordre exécuté, un retour qui se propose, une copie d'une autre source. */
function decor(): Ledger {
  const l = neuf(exampleLedger());
  const importee = (id: string, date: ISODate, amount: number, label: string, plus: Partial<Operation> = {}): Operation => ({ id, date, amount, label, normalizedLabel: label.toLowerCase(), accountId: 'acc-principal', origin: 'imported', state: 'untreated', ...plus });
  l.accounts.find((a) => a.id === 'acc-livret')!.accountNumber = '00012345678';
  l.operations.push(
    importee('imp-1', '2026-09-30', euros(-43), 'CARTE EPICERIE DU LAC'),
    importee('imp-2', '2026-10-02', euros(-61), 'CARTE EPICERIE DU LAC'),
    importee('imp-3', '2026-10-05', euros(150), 'VIR DE 00012345678'),
    importee('imp-4', '2026-10-06', euros(-61), 'PAIEMENT EPICERIE', { resumedOperationId: 'imp-2' }),
  );
  return l;
}

describe('ce qui se garde (#878)', () => {
  it('le même plan, demandé deux fois, ne se calcule qu’une fois [niveau 4]', () => {
    const l = decor();
    const plan = computePlan(l, JOUR);
    readToAdjust(l, JOUR);
    readBudgetAhead(l, JOUR, 6);
    expect(computePlan(l, JOUR, JOUR)).toBe(plan);
    // Un autre objet, aux mêmes tableaux, est le même grand livre.
    expect(computePlan({ ...l }, JOUR)).toBe(plan);
    expect(computePlan(l, addDays(JOUR, 1))).not.toBe(plan);
  });

  it('pendant une lecture, un calcul ne se fait qu’une fois ; hors d’elle, il se refait [niveau 4]', () => {
    const l = decor();
    let n = 0;
    const garde = gardePendantLaLecture((x: Ledger, jour: ISODate) => [++n, jour, x.needs.length]);
    enLecture(l, () => {
      expect(garde(l, JOUR)).toBe(garde({ ...l }, JOUR));
      garde(l, addDays(JOUR, 1));
      garde({ ...l, needs: [] }, JOUR);
    });
    expect(n).toBe(3);
    garde(l, JOUR);
    garde(l, JOUR);
    expect(n).toBe(5);
  });

  it('à la fin d’une lecture, un index ou un grand livre prévu est oublié, et d’un plan ne restent que les derniers vus [niveau 4]', () => {
    const l = decor();
    const calculs: string[] = [];
    const index = gardePendantLaLecture((_: Ledger, jour: ISODate) => calculs.push(`index ${jour}`));
    const plan = gardeParEtat((x: Ledger, jour: ISODate) => [index(x, jour), calculs.push(`plan ${jour}`)]);
    const jours = Array.from({ length: 60 }, (_, i) => addDays(JOUR, 30 * i));
    const refaits = (f: () => void): string[] => {
      calculs.length = 0;
      f();
      return [...calculs];
    };
    const parcourir = () => jours.forEach((j) => plan(l, j));
    const deux = (j: ISODate) => [`index ${j}`, `plan ${j}`];
    // Pendant une même lecture, rien ne s'oublie : 60 périodes vues deux fois se calculent une fois.
    expect(refaits(() => enLecture(l, () => (parcourir(), parcourir())))).toEqual(jours.flatMap(deux));
    // Les 12 dernières restent, dans l'ordre où elles ont été vues ; les autres se refont.
    expect(refaits(() => jours.slice(-12).forEach((j) => plan(l, j)))).toEqual([]);
    expect(refaits(() => plan(l, jours[0]!))).toEqual(deux(jours[0]!));
    expect(refaits(() => plan(l, jours.at(-12)!))).toEqual(deux(jours.at(-12)!));
    expect(refaits(() => plan(l, jours.at(-1)!))).toEqual([]);
    // D'une lecture à l'autre, l'index se refait toujours.
    expect(refaits(() => [1, 2].forEach(() => enLecture(l, () => index(l, JOUR))))).toEqual([`index ${JOUR}`, `index ${JOUR}`]);
  });

  it('une lecture qui échoue ne garde rien et ne laisse pas de lecture commencée [niveau 4]', () => {
    const l = decor();
    let echoue = true;
    const garde = gardeParEtat((x: Ledger) => {
      if (echoue) throw new Error('échec');
      return x.needs.length;
    });
    expect(() => garde(l)).toThrow('échec');
    echoue = false;
    expect(garde(l)).toBe(l.needs.length);
    l.needs.pop();
    expect(garde(l)).toBe(l.needs.length);
  });
});
