/**
 * Harnais de vérification de la PR #19 contre le besoin de l'issue #14 (D57).
 *
 * Il ne relit pas la solution : il rejoue les phrases de l'issue, une par une, sur le jeu d'exemple
 * (données inventées : aucune donnée réelle dans le dépôt). Aucune valeur n'est figée : ce que le budget demande est toujours relu
 * dans le plan, pour que le harnais survive aux évolutions de l'exemple.
 *
 * Le cycle mensuel complet est simulé comme dans la vraie vie : le plan propose, Simon enregistre
 * son ordre, la banque vire, l'import rapproche (`proposeMatches` → `applyMatch`), le plan est relu.
 * Une garde rouge ici veut dire qu'une exigence de l'issue n'est pas tenue, pas que le test est à
 * adapter.
 *
 * Arbitrage de Simon (10 septembre, PR #19) : ce que le budget demande comme ordre permanent vers
 * un compte est la **somme des dotations mensuelles** des tirelires placées sur ce compte, quel que
 * soit ce qui a déjà été viré dans la période. La section 7 le garde ; elle lit le montant auquel le
 * plan compare l'ordre (`bankOrder.amount + bankOrder.drift`), pas un champ particulier.
 */
import { describe, expect, it } from 'vitest';
import {
  alive,
  applyMatch,
  computePlan,
  emptyLedger,
  euros,
  exampleLedger,
  formatCents,
  indexLedger,
  matchTirelireTransfers,
  normalizeLabel,
  proposeMatches,
  proposedOrderAllocation,
  roundOrderUp,
  standingOrderFlows,
  standingTransferFlow,
  unallocatedAmount,
  type Ledger,
  type Need,
  type Operation,
  type Patch,
  type PlannedFlow,
} from '../src/index.js';
import { AS_OF, baseVide, ecrireLeBudget } from './parcours.js';

const PRINCIPAL = 'acc-principal';
const LIVRET = 'acc-livret';
/** Mi-période « septembre » (28 août → 27 septembre). */
const AVANT = '2026-09-06';
/** Jour du virement de la période suivante, et lendemain. */
const JOUR_VIREMENT = '2026-09-28';
const LENDEMAIN = '2026-09-29';

// ---------------------------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------------------------

function transfert(l: Ledger, asOf: string) {
  const plan = computePlan(l, asOf);
  return { plan, t: plan.transfers.find((x) => x.accountId === LIVRET) };
}

/**
 * Ce que le budget demande vers le Livret A à cette date, comme ordre permanent : la croisière des
 * tirelires placées là (`permanent`), et non ce qui reste à virer cette période (`standing`), qui
 * fond dès que le virement est passé.
 */
function demande(l: Ledger, asOf: string): number {
  return transfert(l, asOf).t?.permanent ?? 0;
}

/**
 * Le geste de l'écran Plan : enregistrer le montant que l'ordre exécute chez la banque, avec la
 * ventilation proposée pour ce montant ; l'ordre qui existe déjà vers ce compte est remplacé.
 */
function enregistrerOrdre(l: Ledger, montant: number, asOf = AVANT): Ledger {
  const { plan, t } = transfert(l, asOf);
  const existant = t!.bankOrder?.flowId ? l.plannedFlows.find((f) => f.id === t!.bankOrder!.flowId) : undefined;
  const flux = standingTransferFlow(plan, t!, PRINCIPAL, 'flow-ordre', montant, existant)!;
  return { ...l, plannedFlows: [...l.plannedFlows.filter((f) => f.id !== flux.id), flux] };
}

function ordre(l: Ledger): PlannedFlow {
  return standingOrderFlows(l.plannedFlows, PRINCIPAL, LIVRET, AVANT)[0]!;
}

/** Une ligne de relevé comme la banque l'écrit : « VIR PERMANENT TIRELIRE LIVRET A ». */
function ligneBancaire(l: Ledger, montant: number, date = JOUR_VIREMENT, id = 'op-virement'): Operation {
  const libellé = `VIR PERMANENT ${ordre(l)?.labelPattern ?? 'TIRELIRE LIVRET A'}`;
  return { id, accountId: PRINCIPAL, origin: 'imported', date, label: libellé, normalizedLabel: normalizeLabel(libellé), amount: -montant, state: 'untreated' };
}

function appliquer(l: Ledger, p: Patch): Ledger {
  const ops = new Map(l.operations.map((o) => [o.id, o]));
  for (const o of p.operations) ops.set(o.id, o);
  const retirées = new Set(p.removedSubOperations ?? []);
  return { ...l, operations: [...ops.values()], subOperations: [...l.subOperations.filter((a) => !retirées.has(a.id)), ...p.subOperations] };
}

/** L'import tel que l'écran Opérations le fait : proposition, puis application. */
function importer(l: Ledger, op: Operation) {
  const avec: Ledger = { ...l, operations: [...l.operations, op] };
  const proposition = proposeMatches(avec, addJours(op.date, -40), addJours(op.date, 40)).find((p) => p.operationId === op.id);
  const patch = proposition ? applyMatch(avec, proposition) : undefined;
  return { avec, proposition, patch, après: patch ? appliquer(avec, patch) : avec };
}

function addJours(d: string, n: number): string {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}

/** Ventilation d'un patch, tirelire → montant positif. */
function ventilation(p: Patch | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of p?.subOperations ?? []) if (a.tirelireId && a.share.kind === 'fixed') out[a.tirelireId] = (out[a.tirelireId] ?? 0) - a.share.amount;
  return out;
}

/** Les parts fixes de l'action d'un ordre, tirelire → montant positif : ce que l'opération qui le reprend prend (D24, D60). */
function partsDe(f: PlannedFlow): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of f.action?.allocation ?? []) if (l.tirelireId && l.share.kind === 'fixed') out[l.tirelireId] = (out[l.tirelireId] ?? 0) - l.share.amount;
  return out;
}

/** Ce qu'une opération importée laisse sans tirelire, le non affecté de son compte (D21, D29). */
function nonAffecté(l: Ledger, p: Patch | undefined, opId: string): number {
  const après = p ? appliquer(l, p) : l;
  const op = après.operations.find((o) => o.id === opId)!;
  return unallocatedAmount(op, indexLedger(après));
}

const alertes = (l: Ledger, asOf: string) => computePlan(l, asOf).warnings.filter((w) => w.code === 'bankOrderDrift');

function gelé<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) gelé(v);
  }
  return o;
}

/**
 * Budget minimal sans arriéré : un compte courant, un livret, une tirelire Vacances à 200 € par
 * période sur le livret, un ordre de 200 € enregistré, et le virement du 28 septembre importé des
 * deux côtés.
 */
function budgetMinimalAprèsVirement() {
  const l = emptyLedger({ periodStartDay: 28 });
  l.accounts.push(
    { id: 'p', name: 'Courant', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-09-27' },
    { id: 'e', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-09-27' },
  );
  l.tirelires.push({ id: 't', name: 'Vacances', placement: [{ accountId: 'e', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-09-28' });
  l.needs.push({ id: 'n', tirelireId: 't', kind: 'goal', amount: euros(5000), monthlyAmount: euros(200), priority: 30 } as Need);
  l.plannedFlows.push({ id: 's', name: 'Salaire', kind: 'income', amount: euros(2000), accountId: 'p', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-28' }, dateWindowDays: 3 });

  const plan = computePlan(l, '2026-09-28');
  const t = plan.transfers.find((x) => x.accountId === 'e')!;
  expect(t.standing).toBe(euros(200));
  const flux = standingTransferFlow(plan, t, 'p', 'o', euros(200))!;
  const avecOrdre: Ledger = { ...l, plannedFlows: [...l.plannedFlows, flux] };
  expect(computePlan(avecOrdre, '2026-09-28').warnings.filter((w) => w.code === 'bankOrderDrift')).toHaveLength(0);

  const libellé = `VIR PERMANENT ${flux.labelPattern}`;
  const sortie: Operation = { id: 'v', accountId: 'p', origin: 'imported', date: '2026-09-28', label: libellé, normalizedLabel: normalizeLabel(libellé), amount: -euros(200), state: 'untreated' };
  const entrée: Operation = { id: 'v2', accountId: 'e', origin: 'imported', date: '2026-09-28', label: libellé, normalizedLabel: normalizeLabel(libellé), amount: euros(200), state: 'reconciled', transferAccountId: 'p' };
  const { proposition, après } = importer({ ...avecOrdre, operations: [entrée] }, sortie);
  expect(proposition?.auto).toBe(true);
  return { après, compte: 'e' };
}

/** Nombre de mois couverts par une périodicité (jour et semaine ramenés au mois). */
function moisDe(p: NonNullable<Need['periodicity']>): number {
  const u = p.unit as string;
  const n = p.interval ?? 1;
  return u === 'year' ? 12 * n : u === 'month' ? n : u === 'week' ? (n * 7) / 30.4375 : n / 30.4375;
}

/**
 * La somme des dotations mensuelles des tirelires placées sur le compte, telle que l'arbitrage la
 * définit, recalculée ici depuis les besoins et non lue dans le plan. Les tirelires versantes
 * (`payout`, D48) ne demandent rien.
 */
function sommeDesDotations(l: Ledger, compte: string, asOf: string): number {
  const placées = new Set(alive(l.tirelires).filter((e) => e.placement.some((p) => p.accountId === compte)).map((e) => e.id));
  let total = 0;
  for (const n of alive(l.needs)) {
    if (!placées.has(n.tirelireId)) continue;
    if ((n.activeFrom && asOf < n.activeFrom) || (n.activeTo && asOf > n.activeTo)) continue;
    if (n.kind === 'goal') total += n.monthlyAmount ?? 0;
    else if (n.kind === 'recurring') total += Math.round((n.amount ?? 0) / (n.periodicity ? moisDe(n.periodicity) : 1));
    else if (n.kind === 'dueDate' || n.kind === 'buffer') total += Math.round((n.amount ?? 0) / (n.periodicity ? moisDe(n.periodicity) : 12));
  }
  return total;
}

/** Le montant auquel le plan compare l'ordre enregistré vers ce compte. */
function montantComparé(l: Ledger, compte: string, asOf: string): number | undefined {
  const b = computePlan(l, asOf).transfers.find((x) => x.accountId === compte)?.bankOrder;
  return b ? b.amount + b.drift : undefined;
}

// Trois façons dont le budget bouge, tirées de l'issue.
const besoinAjouté = (l: Ledger): Ledger => ({
  ...l,
  needs: [...l.needs, { id: 'need-harnais-travaux', tirelireId: 'env-vac', kind: 'goal', amount: euros(3000), monthlyAmount: euros(150), priority: 5 } as Need],
});
const prioritéModifiée = (l: Ledger): Ledger => ({
  ...l,
  needs: l.needs.map((n) => (n.tirelireId === 'env-precaution' ? { ...n, priority: 1 } : n)),
});
const dotationRevue = (l: Ledger): Ledger => ({
  ...l,
  needs: l.needs.map((n) => (n.id === 'need-tf' ? { ...n, amount: euros(2400) } : n)),
});

// ---------------------------------------------------------------------------------------------
// 1. La ventilation d'un ordre est l'action du flux (D21, D24, D60 amendées, #393) : proposée par le
//    plan pour le montant validé, enregistrée avec l'ordre, prise telle quelle à l'import.
// ---------------------------------------------------------------------------------------------

describe('[niveau 1] harnais du registre · I3 (U2), I10', () => {
  describe('#393 · la ventilation est celle de l’ordre, enregistrée avec lui', () => {
    it('le flux enregistré porte la ventilation proposée pour son montant : une part fixe par tirelire, sans catégorie', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(655));
      const f = ordre(l);
      expect(f.labelPattern).toBeTruthy();
      expect(f.amountTolerance).toBeTruthy();
      // Les échéances d'abord, par priorité puis par date ; l'objectif ensuite (D06).
      expect(f.action?.allocation).toEqual([
        { tirelireId: 'env-tf', share: { kind: 'fixed', amount: -euros(100) } },
        { tirelireId: 'env-auto', share: { kind: 'fixed', amount: -euros(55) } },
        { tirelireId: 'env-vac', share: { kind: 'fixed', amount: -euros(200) } },
        { tirelireId: 'env-precaution', share: { kind: 'fixed', amount: -euros(300) } },
      ]);
    });

    it('à l’import, l’opération prend les parts de l’ordre ; ce qu’elles n’absorbent pas reste non affecté', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(650));
      for (const montant of [euros(650), euros(600), euros(700)]) {
        const op = ligneBancaire(l, montant);
        const { avec, proposition, patch } = importer(l, op);
        expect(proposition?.flowId, `virement de ${formatCents(montant)} non reconnu`).toBe(ordre(l).id);
        expect(ventilation(patch)).toEqual(partsDe(ordre(l)));
        // En plus ou en moins, l'écart au montant des parts reste sur le compte, sans tirelire (D21, I2).
        expect(nonAffecté(avec, patch, op.id), formatCents(montant)).toBe(euros(650) - montant);
      }
    });

    it.each([
      ['un besoin ajouté', besoinAjouté],
      ['une priorité modifiée', prioritéModifiée],
      ['une dotation revue', dotationRevue],
    ])('à montant viré inchangé, %s ne change pas la ventilation : c’est l’ordre qui décide', (_, bouger) => {
      const avant = enregistrerOrdre(exampleLedger(), euros(650));
      const après = bouger(avant);
      const op = ligneBancaire(avant, euros(650));
      const vAvant = ventilation(importer(avant, op).patch);
      const vAprès = ventilation(importer(après, op).patch);
      expect(vAprès).toEqual(partsDe(ordre(après)));
      expect(vAprès).toEqual(vAvant);
    });

    it('une échéance passée entre deux virements identiques ne change pas la ventilation du second', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(650));
      // Taxe foncière due le 15 octobre : le même ordre vire le 28 septembre, puis le 28 octobre.
      const avantÉchéance = ligneBancaire(l, euros(650), '2026-09-28', 'op-avant');
      const aprèsÉchéance = ligneBancaire(l, euros(650), '2026-10-28', 'op-apres');
      const vAvant = ventilation(importer(l, avantÉchéance).patch);
      const vAprès = ventilation(importer(l, aprèsÉchéance).patch);
      expect(vAvant).toEqual(partsDe(ordre(l)));
      expect(vAprès).toEqual(vAvant);
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 2. « Quand le budget change, les flux qui en dérivent sont mis à jour tout seuls, et
  //    l'application dit ce qui a bougé. Aucun bouton à penser à appuyer. »
  // ---------------------------------------------------------------------------------------------

  describe('#14 · le budget bouge, le plan suit sans geste et le dit', () => {
    describe('[niveau 0] I10 · calculer le plan n’écrit rien', () => {
      it('ce que le budget demande se relit sans qu’aucune écriture ne soit nécessaire', () => {
        const l = gelé(enregistrerOrdre(exampleLedger(), roundOrderUp(demande(exampleLedger(), AVANT), euros(10))));
        const après = besoinAjouté(l);
        // Aucune fonction du parcours ne modifie le dépôt (un objet gelé lèverait).
        expect(() => computePlan(après, AVANT)).not.toThrow();
        expect(demande(après, AVANT)).toBeGreaterThan(demande(l, AVANT));
      });
    });

    it('un budget qui monte fait dire au plan l’ancien montant de l’ordre et le nouveau montant demandé', () => {
      const base = exampleLedger();
      const l = enregistrerOrdre(base, demande(base, AVANT));
      expect(alertes(l, AVANT)).toHaveLength(0);
      const après = besoinAjouté(l);
      const [alerte, ...autres] = alertes(après, AVANT);
      expect(autres).toHaveLength(0);
      expect(alerte?.message).toContain('Livret A');
      expect(alerte?.message).toContain(formatCents(demande(base, AVANT)));
      expect(alerte?.message).toContain(formatCents(demande(après, AVANT)));
    });

    it('un budget qui baisse au-delà du pas d’arrondi se dit aussi', () => {
      const base = besoinAjouté(exampleLedger());
      const l = enregistrerOrdre(base, demande(base, AVANT));
      const après: Ledger = { ...l, needs: l.needs.filter((n) => n.id !== 'need-harnais-travaux') };
      const alerte = alertes(après, AVANT)[0];
      expect(alerte?.message).toContain(formatCents(demande(base, AVANT)));
      expect(alerte?.message).toContain(formatCents(demande(après, AVANT)));
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 3. « Le montant permanent enregistré ne peut pas se mettre à jour tout seul chez la banque :
  //    quand il diverge, l'application signale qu'un ordre est à modifier. »
  // ---------------------------------------------------------------------------------------------

  describe('#14 · l’ordre chez la banque diverge : signalé, jamais réécrit', () => {
    describe('[niveau 0] I10 · un ordre enregistré n’est jamais réécrit', () => {
      it('le montant enregistré ne suit pas le budget', () => {
        const l = enregistrerOrdre(exampleLedger(), euros(650));
        const après = dotationRevue(besoinAjouté(l));
        const { t } = transfert(après, AVANT);
        expect(ordre(après).amount).toBe(-euros(650));
        expect(t?.bankOrder?.amount).toBe(euros(650));
      });
    });

    // #204 repris par #393 : un écart ne se signale qu'au-delà du pas d'arrondi, dans les deux sens.
    it('un écart se signale au-delà du pas, dans un sens comme dans l’autre ; égal au pas, non ; à pas nul, tout écart', () => {
      const base = exampleLedger();
      const demandé = demande(base, AVANT);
      const cas: Array<[number, number, number]> = [
        [0, -1, 1],
        [0, 1, 1],
        [euros(10), -1, 0],
        [euros(10), -euros(10), 0],
        [euros(10), euros(10), 0],
        [euros(10), -euros(10) - 1, 1],
        [euros(10), euros(10) + 1, 1],
        [euros(50), -euros(30), 0],
      ];
      for (const [pas, écart, signalés] of cas) {
        const l = enregistrerOrdre({ ...base, settings: { ...base.settings, orderRounding: pas } }, demandé + écart);
        expect(alertes(l, AVANT), `pas ${pas}, ordre à ${écart} du budget`).toHaveLength(signalés);
      }
    });

    it('un ordre que le budget ne demande plus est signalé, même s’il est petit', () => {
      // Plus aucune tirelire ne veut d'argent sur le Livret A : tout ordre vers lui est à supprimer.
      const base = exampleLedger();
      const vide: Ledger = { ...base, needs: base.needs.filter((n) => !['env-tf', 'env-auto', 'env-vac', 'env-precaution'].includes(n.tirelireId)) };
      for (const montant of [euros(300), euros(10), euros(5)]) {
        const l = enregistrerOrdre(vide, montant);
        expect(demande(l, AVANT)).toBe(0);
        expect(alertes(l, AVANT), `ordre de ${formatCents(montant)} devenu inutile, non signalé`).toHaveLength(1);
      }
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 4. Le cycle réel : l'ordre n'a pas changé, le budget non plus, la banque vire, on importe.
  //    Rien n'a divergé : le plan ne doit rien demander de modifier.
  // ---------------------------------------------------------------------------------------------

  describe('#14 · cycle mensuel sans changement : aucune fausse alerte', () => {
    it('le plan de la période est le même avant et après l’import du virement attendu', () => {
      const base = exampleLedger();
      const demandé = demande(base, LENDEMAIN);
      const l = enregistrerOrdre(base, demandé, LENDEMAIN);
      expect(alertes(l, LENDEMAIN), 'alerte avant même le virement').toHaveLength(0);

      const { proposition, après } = importer(l, ligneBancaire(l, demandé, JOUR_VIREMENT));
      expect(proposition?.auto, 'le virement au montant exact doit se pointer seul (D12)').toBe(true);

      // Ni le budget ni l'ordre n'ont bougé : ce que le budget demande comme ordre permanent reste
      // ce qu'il demandait, et aucun ordre n'est « à modifier chez la banque ».
      expect(alertes(après, LENDEMAIN).map((w) => w.message)).toEqual([]);
      expect(demande(après, LENDEMAIN)).toBe(demandé);
    });

    it('sur un budget minimal sans arriéré, l’ordre juste n’est pas déclaré « à supprimer » après son virement', () => {
      const { après } = budgetMinimalAprèsVirement();
      for (const jour of ['2026-09-29', '2026-10-15', '2026-10-27'])
        expect(computePlan(après, jour).warnings.filter((w) => w.code === 'bankOrderDrift').map((w) => `${jour} : ${w.message}`)).toEqual([]);
    });

    it('au fil de la période qui suit le virement, l’alerte ne s’allume pas', () => {
      const base = exampleLedger();
      const demandé = demande(base, LENDEMAIN);
      const posé = roundOrderUp(demande(base, LENDEMAIN), base.settings.orderRounding);
      const avecOrdre = enregistrerOrdre(base, posé, LENDEMAIN);
      const l = importer(avecOrdre, ligneBancaire(avecOrdre, posé)).après;
      for (const jour of ['2026-10-05', '2026-10-15', '2026-10-27']) expect(alertes(l, jour).map((w) => `${jour} : ${w.message}`)).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 5. Un seul genre de flux (D57 amendée, #393) : un flux n'est jamais réécrit, et tout virement du
  //    compte principal vers un compte d'accueil est un ordre permanent, quelle que soit sa source.
  // ---------------------------------------------------------------------------------------------

  describe('#393 · un seul genre de flux', () => {
    it('l’ordre enregistré depuis le Plan est le seul ordre permanent de l’exemple', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(650));
      const ordres = alive(l.accounts).flatMap((a) => standingOrderFlows(l.plannedFlows, PRINCIPAL, a.id, AVANT)).map((f) => f.id);
      expect(ordres).toEqual([ordre(l).id]);
    });

    it('un virement saisi à la main est un ordre permanent, comparé comme les autres', () => {
      // L'exemple porte son propre ordre (D60) : on le retire pour n'avoir que celui saisi.
      const base = exampleLedger();
      const l: Ledger = { ...base, plannedFlows: base.plannedFlows.filter((f) => f.id !== 'flow-vir-livret') };
      const main: PlannedFlow = {
        id: 'flow-main',
        name: 'Virement saisi',
        kind: 'transfer',
        amount: -euros(655),
        accountId: PRINCIPAL,
        counterpartAccountId: LIVRET,
        periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-28' },
        dateWindowDays: 5,
      };
      const avec: Ledger = { ...l, plannedFlows: [...l.plannedFlows, main] };
      expect(standingOrderFlows(avec.plannedFlows, PRINCIPAL, LIVRET, AVANT)).toEqual([main]);
      expect(transfert(avec, AVANT).t?.bankOrder).toMatchObject({ flowId: 'flow-main', amount: euros(655), drift: 0, signaled: false });
    });

    describe('[niveau 0] D57 · un flux n’est jamais réécrit', () => {
      it('ni le plan, ni le rapprochement, ni la reconnaissance par libellé ne réécrivent un flux', () => {
        const l = gelé(dotationRevue(enregistrerOrdre(exampleLedger(), euros(650))));
        const op = ligneBancaire(l, euros(650));
        const avec = gelé({ ...l, operations: [...l.operations, op] });
        expect(() => {
          computePlan(avec, LENDEMAIN);
          for (const p of proposeMatches(avec, AVANT, LENDEMAIN)) {
            const patch = applyMatch(avec, p);
            expect(Object.keys(patch)).not.toContain('plannedFlows');
          }
          expect(Object.keys(matchTirelireTransfers(avec))).not.toContain('plannedFlows');
        }).not.toThrow();
      });
    });

    it('réenregistrer l’ordre remplace le fait, sans créer un second flux', () => {
      const une = enregistrerOrdre(exampleLedger(), euros(650));
      const deux = enregistrerOrdre(une, euros(700));
      expect(standingOrderFlows(deux.plannedFlows, PRINCIPAL, LIVRET, AVANT)).toHaveLength(1);
      expect(transfert(deux, AVANT).t?.bankOrder?.amount).toBe(euros(700));
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 6. « Ne pas casser la reconnaissance à l'import. Un ordre que Simon n'a pas encore modifié
  //    chez sa banque doit continuer d'être reconnu. »
  // ---------------------------------------------------------------------------------------------

  describe('#14 · la reconnaissance à l’import tient quand le budget bouge', () => {
    it('le budget a monté, l’ordre bancaire non : la ligne à l’ancien montant est reconnue et pointée seule', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(650));
      const après = dotationRevue(besoinAjouté(l));
      expect(demande(après, AVANT)).not.toBe(euros(650));
      const { proposition } = importer(après, ligneBancaire(après, euros(650)));
      expect(proposition?.flowId).toBe(ordre(après).id);
      expect(proposition?.auto).toBe(true);
    });

    it('Simon a modifié son ordre chez la banque sans le confirmer : la ligne est reconnue (tolérance)', () => {
      const l = besoinAjouté(enregistrerOrdre(exampleLedger(), euros(650)));
      const nouveau = roundOrderUp(demande(l, AVANT), l.settings.orderRounding);
      const { proposition, patch } = importer(l, ligneBancaire(l, nouveau));
      if (Math.abs(nouveau - euros(650)) <= euros(650) * 0.2) expect(proposition?.flowId).toBe(ordre(l).id);
      // Au-delà de la tolérance, le libellé « TIRELIRE LIVRET A » suffit encore à reconnaître le virement (D11).
      else expect(matchTirelireTransfers({ ...l, operations: [...l.operations, ligneBancaire(l, nouveau)] }).operations.map((o) => o.transferAccountId)).toEqual([LIVRET]);
      if (patch) expect(ventilation(patch)).toEqual(partsDe(ordre(l)));
    });

    it('même hors tolérance, le libellé reconnaît le virement, sans le ventiler d’office : il se propose pour l’ordre, à confirmer (#512), et son montant reste non affecté', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(650));
      const op = ligneBancaire(l, euros(1000));
      // Hors de la tolérance de l'ordre, le motif reconnu propose, jamais d'office (D12 amendée, #512) : rien ne s'applique sans l'utilisateur (I10).
      expect(importer(l, op).proposition).toMatchObject({ flowId: ordre(l).id, auto: false });
      const avec: Ledger = { ...l, operations: [...l.operations, op] };
      const patch = matchTirelireTransfers(avec);
      expect(patch.operations.find((o) => o.id === op.id)?.transferAccountId).toBe(LIVRET);
      expect(patch.subOperations).toEqual([]);
      expect(nonAffecté(avec, patch, op.id)).toBe(-euros(1000));
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 7. Arbitrage du 10 septembre : l'ordre voulu est la somme des dotations mensuelles des tirelires
  //    placées sur le compte, quel que soit ce qui a déjà été viré dans la période.
  // ---------------------------------------------------------------------------------------------

  describe('#14 · arbitrage : l’ordre voulu est la somme des dotations mensuelles', () => {
    it('le harnais recalcule bien la somme de l’exemple (655 € vers le Livret A, 1 155 € dès la paie de décembre)', () => {
      const l = exampleLedger();
      expect(sommeDesDotations(l, LIVRET, AVANT)).toBe(euros(655));
      expect(sommeDesDotations(l, LIVRET, '2026-12-29')).toBe(euros(1155));
    });

    it('avant tout virement, le plan compare l’ordre à cette somme, période après période', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(1));
      for (const jour of [AVANT, LENDEMAIN, '2026-10-29', '2026-11-29', '2026-12-29'])
        expect(montantComparé(l, LIVRET, jour), jour).toBe(sommeDesDotations(l, LIVRET, jour));
    });

    it('après l’import du virement du mois, la somme comparée ne baisse pas', () => {
      const base = exampleLedger();
      const posé = sommeDesDotations(base, LIVRET, LENDEMAIN);
      const avecOrdre = enregistrerOrdre(base, posé, LENDEMAIN);
      const { après } = importer(avecOrdre, ligneBancaire(avecOrdre, posé));
      for (const jour of [LENDEMAIN, '2026-10-15', '2026-10-27'])
        expect(montantComparé(après, LIVRET, jour), jour).toBe(sommeDesDotations(après, LIVRET, jour));
    });

    it('sur le budget minimal, la somme comparée reste 200 € après le virement', () => {
      const { après, compte } = budgetMinimalAprèsVirement();
      for (const jour of ['2026-09-29', '2026-10-15', '2026-10-27']) expect(montantComparé(après, compte, jour), jour).toBe(euros(200));
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 8. Arbitrage du 10 septembre, suite : le « Détail » divise le virement, « simple pour le plus
  //    grand nombre, souple pour les exigeants ».
  //
  //    Sorti du périmètre de #14 le 10 septembre : la division est l'issue #25, et ces gardes en sont
  //    la vérification. À écrire dès que la forme du modèle existe : les écrire maintenant obligerait
  //    à inventer des noms que le développement choisira. Elles restent listées ici pour qu'aucune ne
  //    soit oubliée, tant que #25 est ouverte ; `vitest` les affiche comme « todo ».
  // ---------------------------------------------------------------------------------------------

  describe('#14 · arbitrage : diviser le virement, simple par défaut, souple sur demande — attend #25', () => {
    // Simple
    it.todo('sans aucun réglage, un compte a un seul ordre voulu : la somme des dotations de ses tirelires');
    it.todo('un budget qui n’a jamais été divisé se comporte exactement comme aujourd’hui (aucune migration de sens)');
    // Souple
    it.todo('les tirelires d’un compte se répartissent librement en plusieurs ordres, chacune dans un seul ordre, aucune oubliée');
    it.todo('ce que le budget demande pour chaque ordre est la somme des dotations de ses tirelires, et le total des ordres vaut la somme du compte');
    it.todo('un ordre par tirelire est un cas particulier du regroupement, pas un mode à part');
    it.todo('revenir à un seul ordre regroupe tout, sans perdre les faits bancaires enregistrés');
    // Ce que chaque ordre doit tenir, comme l'ordre unique aujourd'hui (D57)
    it.todo('chaque ordre enregistre son propre fait bancaire et se compare à sa propre demande ; l’écart d’un ordre ne masque pas celui d’un autre');
    it.todo('chaque ordre a un libellé distinct, et chaque ligne bancaire est reconnue par l’ordre qui la vire');
    it.todo('la ligne d’un ordre se ventile par l’ordre de financement parmi ses seules tirelires, recalculé au jour de l’opération');
    it.todo('le regroupement est un choix de l’utilisateur (fait déclaré) ; les montants des groupes restent des calculs jamais stockés');
    it.todo('une tirelire ajoutée sur le compte après la division est rattachée à un ordre, et le plan dit lequel est à modifier');
  });

  // ---------------------------------------------------------------------------------------------
  // 9. Audit du code (10 septembre, après « codage fini ») : cas limites de `permanent` et de
  //    l'enregistrement. Chaque garde part d'une phrase du besoin ou d'une règle déjà en vigueur ;
  //    rouge = le code de la branche ne la tient pas.
  // ---------------------------------------------------------------------------------------------

  describe('#14 · audit : ce que le budget demande ne compte que ce que le plan financera', () => {
    it('une tirelire placée sur deux livrets n’est pas comptée deux fois dans les ordres voulus', () => {
      // Épargne de précaution moitié sur le Livret A, moitié sur un second livret : sa dotation de
      // 300 € se partage entre deux ordres, elle ne se demande pas deux fois.
      const base = exampleLedger();
      const LDD = 'acc-harnais-ldd';
      const l: Ledger = {
        ...base,
        accounts: [...base.accounts, { id: LDD, name: 'LDDS', kind: 'epargne', openingBalance: euros(1600), openingDate: '2026-08-27' }],
        tirelires: base.tirelires.map((e) =>
          e.id === 'env-precaution'
            ? { ...e, placement: [{ accountId: LIVRET, share: { kind: 'percent', pct: 50 } }, { accountId: LDD, share: { kind: 'percent', pct: 50 } }] }
            : e,
        ),
      };
      const plan = computePlan(l, AVANT);
      const total = plan.transfers.filter((t) => t.accountId === LIVRET || t.accountId === LDD).reduce((s, t) => s + t.permanent, 0);
      expect(total).toBe(euros(655));
    });

    it('une tirelire versante (payout, D48) ne fait pas monter l’ordre demandé : elle verse, elle ne réclame pas', () => {
      const base = exampleLedger();
      const avant = demande(base, AVANT);
      const l: Ledger = {
        ...base,
        needs: [...base.needs, { id: 'need-harnais-versant', tirelireId: 'env-vac', kind: 'payout', amount: euros(1200), periodicity: { interval: 1, unit: 'year', anchorDate: '2026-01-01' }, priority: 50 } as Need],
      };
      expect(demande(l, AVANT)).toBeLessThanOrEqual(avant);
    });

    it('un objectif atteint reste dans la somme demandée (D60 amendé, #477) : sa dotation est déclarée', () => {
      // L'épargne de précaution vise 6 000 € ; on la dit pleine. Sa dotation est déclarée, quel que
      // soit le solde (D29) : l'ordre demandé la compte encore, et ce que le réel en dit devient une
      // proposition (D96).
      const base = exampleLedger();
      const pleine: Ledger = { ...base, tirelires: base.tirelires.map((e) => (e.id === 'env-precaution' ? { ...e, openingBalance: [{ accountId: 'acc-livret', amount: euros(6000) }] } : e)) };
      expect(demande(pleine, AVANT)).toBe(demande(base, AVANT));
    });
  });

  describe('#14 · audit : un ordre enregistré depuis n’importe quelle période reste reconnu', () => {
    it('enregistré en regardant le plan de décembre, l’ordre reconnaît quand même le virement de septembre', () => {
      // Le Plan se feuillette (periodsAround) ; le geste « Enregistrer / Corriger mon ordre » prend
      // pour ancrage le début de la période affichée. Un ordre bancaire, lui, vire déjà.
      const base = exampleLedger();
      const décembre = computePlan(base, '2026-12-06');
      const t = décembre.transfers.find((x) => x.accountId === LIVRET)!;
      const flux = standingTransferFlow(décembre, t, PRINCIPAL, 'inutile', euros(650), base.plannedFlows.find((f) => f.id === t.bankOrder!.flowId))!;
      const l: Ledger = { ...base, plannedFlows: base.plannedFlows.map((f) => (f.id === flux.id ? flux : f)) };
      const { proposition } = importer(l, ligneBancaire(l, euros(650), JOUR_VIREMENT));
      expect(proposition?.flowId, `ancrage ${flux.periodicity.anchorDate}`).toBe(flux.id);
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 10. Contre-vérification de afe97f0 (10 septembre, 21 h) : la dotation se partage désormais avec
  //     les parts du placement (`placementShares`). Une part **fixe** est un plafond de position,
  //     pas une part de flux : une fois atteinte, ce compte ne doit plus rien recevoir de la dotation.
  // ---------------------------------------------------------------------------------------------

  describe('#14 · contre-vérification : une part fixe déjà atteinte ne réclame plus de dotation', () => {
    it('précaution plafonnée à 1 000 € sur le Livret A et déjà au-delà : l’ordre vers le livret ne la compte plus', () => {
      const base = exampleLedger();
      const l: Ledger = {
        ...base,
        tirelires: base.tirelires.map((e) =>
          e.id === 'env-precaution'
            ? { ...e, placement: [{ accountId: LIVRET, share: { kind: 'fixed', amount: euros(1000) } }, { accountId: PRINCIPAL, share: { kind: 'variable' } }] }
            : e,
        ),
      };
      const plan = computePlan(l, AVANT);
      // Le plan demande de ramener l'excédent du livret vers le compte courant…
      const retour = plan.gaps.find((g) => g.tirelireId === 'env-precaution' && g.fromAccountId === LIVRET && g.toAccountId === PRINCIPAL);
      expect(retour?.amount ?? 0).toBeGreaterThan(0);
      // …il ne peut pas, dans le même temps, demander un ordre permanent qui l'y renvoie.
      const t = plan.transfers.find((x) => x.accountId === LIVRET)!;
      expect(t.breakdown.map((b) => b.tirelireId)).not.toContain('env-precaution');
      expect(t.permanent).toBe(euros(355));
    });
  });

  // ---------------------------------------------------------------------------------------------
  // 11. Audit de a059494 : deux évolutions du besoin consignées dans #14 n'avaient pas de garde.
  // ---------------------------------------------------------------------------------------------

  describe('#14 · évolutions du besoin : ce qui reste dans la somme, et l’ordre nouveau', () => {
    it('une échéance déjà provisionnée reste dans la somme : elle sera dépensée, l’épargne reprend juste après', () => {
      // La taxe foncière (1 200 € au 15 octobre) est déjà entièrement provisionnée.
      const base = exampleLedger();
      const provisionnée: Ledger = { ...base, tirelires: base.tirelires.map((e) => (e.id === 'env-tf' ? { ...e, openingBalance: [{ accountId: 'acc-livret', amount: euros(1200) }] } : e)) };
      const t = transfert(provisionnée, AVANT).t!;
      expect(t.breakdown.find((b) => b.tirelireId === 'env-tf')?.cruise).toBe(euros(100));
      expect(t.permanent).toBe(demande(base, AVANT));
    });

    it('un ordre nouveau, enregistré en regardant décembre, reconnaît le virement de septembre', () => {
      // Le Plan se feuillette : la période lue est décembre, la date du jour reste le 6 septembre.
      const base = exampleLedger();
      const sansOrdre: Ledger = { ...base, plannedFlows: base.plannedFlows.filter((f) => f.id !== 'flow-vir-livret') };
      const décembre = computePlan(sansOrdre, '2026-12-06', AVANT);
      const t = décembre.transfers.find((x) => x.accountId === LIVRET)!;
      expect(t.bankOrder).toBeUndefined();
      const flux = standingTransferFlow(décembre, t, PRINCIPAL, 'flow-ordre-neuf', euros(650))!;
      const l: Ledger = { ...sansOrdre, plannedFlows: [...sansOrdre.plannedFlows, flux] };
      const { proposition } = importer(l, ligneBancaire(l, euros(650), JOUR_VIREMENT));
      expect(proposition?.flowId, `ancrage ${flux.periodicity.anchorDate}`).toBe(flux.id);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Témoins rouges des harnais U2 et I10 (docs/gardes.md) : les assertions des sections 1, 2 et 3
  // ci-dessus, rejouées sur des versions volontairement cassées du besoin. Chacun prend le niveau de
  // ce qu'il garde : la ventilation de l'ordre (niveau 1), l'ordre enregistré jamais réécrit (niveau 0).
  // ─────────────────────────────────────────────────────────────────────────────────────────────

  it.fails('témoin rouge · une reprise ventilée par le budget du jour au lieu des parts de l’ordre', () => {
    const avant = enregistrerOrdre(exampleLedger(), euros(650));
    const après = besoinAjouté(avant);
    const op = ligneBancaire(avant, euros(650));
    const vAvant = ventilation(importer(avant, op).patch);
    // Version cassée : la ventilation se recalcule depuis le budget au jour de l'opération, comme le
    // faisait l'ordre de financement rejoué. Le budget a bougé, le virement se répartit autrement.
    const { plan, t } = transfert(après, AVANT);
    const vAprès = Object.fromEntries(proposedOrderAllocation(plan, t!, euros(650)).map((l) => [l.tirelireId!, -(l.share as { amount: number }).amount]));

    expect(vAprès).toEqual(partsDe(ordre(après)));
    expect(vAprès).toEqual(vAvant);
  });

  describe('[niveau 0] I10 · témoin de l’ordre enregistré jamais réécrit', () => {
    it.fails('témoin rouge · un plan qui réécrit l’ordre chez la banque au lieu de le signaler', () => {
      const l = enregistrerOrdre(exampleLedger(), euros(650));
      const budgetBougé = dotationRevue(besoinAjouté(l));
      // Version cassée : le montant enregistré suit le budget tout seul. Plus rien ne diverge, donc
      // plus rien n'est signalé — et l'ordre chez la banque, lui, n'a pas bougé.
      const après = enregistrerOrdre(budgetBougé, demande(budgetBougé, AVANT));

      expect(ordre(après).amount).toBe(-euros(650));
      expect(alertes(après, AVANT)).toHaveLength(1);
    });
  });

  // ─── I10 · le plan est un résultat (#162) ────────────────────────────────────────────────────────

  /**
   * La valeur d'I10 : le budget et les flux ne changent que sur une validation de l'utilisateur ; le
   * plan en est le résultat. Calculer le plan — la période en cours et les suivantes — ne touche ni
   * au registre lu, ni à la base : ce qui se relit ensuite est ce qui était écrit avant.
   */
  async function calculerNeModifieRien(calculer: (ledger: Ledger) => unknown): Promise<void> {
    const store = await baseVide('i10-plan-resultat');
    ecrireLeBudget(store);
    const lu = store.load();
    const avant = structuredClone(lu);
    const baseAvant = JSON.stringify(store.load());
    calculer(lu);
    expect(lu, 'le calcul du plan a modifié le budget ou les flux qu’il lisait').toEqual(avant);
    expect(JSON.stringify(store.load()), 'le calcul du plan a écrit dans la base').toBe(baseAvant);
    store.close();
  }

  const planSurTroisPeriodes = (ledger: Ledger) => {
    for (const jour of [AS_OF, '2026-10-20', '2026-11-20']) computePlan(ledger, jour);
  };

  describe('[niveau 0] I10 · le plan est un résultat', () => {
    it('I10 · calculer le plan ne modifie ni le budget, ni les flux, ni la base', async () => {
      await calculerNeModifieRien(planSurTroisPeriodes);
    });

    it.fails('témoin rouge · un plan qui réécrit un besoin en se calculant', async () => {
      await calculerNeModifieRien((ledger) => {
        planSurTroisPeriodes(ledger);
        const besoin = ledger.needs?.[0];
        if (besoin) besoin.amount = (besoin.amount ?? 0) + 100;
      });
    });
  });
});
