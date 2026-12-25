/**
 * Harnais d'audit de #575 — un flux gardé que sa dernière occurrence contredit se propose à corriger ou à arrêter (D96, D12, D51, D60).
 *
 * Composé après le codage (auditeur.md, étape 2) : les cas du codeur, chacun tranchant une phrase du « Fait quand », dont le
 * titre porte le numéro ; ajoutés par l'auditeur, les cas qui le disent.
 *
 * Niveaux (D83) : 1 pour ce qui tient un énoncé tel qu'il est écrit — I10 (rien ne s'écrit sans le geste), I2 (aucun solde ne
 * change), le budget des périodes passées et en cours, U1, U2 et U5 (sans opération ou sans flux, rien) ; 2 pour les règles de D96.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  IncomeChargesSection, LEDGER_KEYS, LedgerStore, TirelireSection, acceptAdjustment, accountBalance, addDays, alive, applyMatch, applyPatchToLedger, computePlan, correctPlannedOperation, emptyLedger, euros,
  missingFlows, occurrencesBetween, indexLedger, tirelireBalance, readAlerts, readToAdjust, resumeOccurrence, runPipeline, writeAdjustment,
  type FlowAdjustmentAlert, type Ledger, type Need, type Operation, type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { GRAINE, bancInvente, finDuMois, moisDe } from './banc-invente.js';
import { importer, projetDuBudget } from './banc-invente-comptes.js';

const SQL = await initSqlJs();
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
let n = 0;

function op(l: Ledger, date: string, amount: number, label: string, extra: Partial<Operation> = {}): Operation {
  const o: Operation = { id: `op-${++n}`, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label, amount: euros(amount), state: 'untreated', ...extra };
  l.operations.push(o);
  return o;
}
/** Un compte courant suivi, un livret, et un flux « Loyer » de 800 € le 5, fenêtre de 3 jours, sans tolérance. */
function foyer(f: Partial<PlannedFlow> = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2026-01-01' });
  l.accounts.push({ id: 'l', name: 'Livret', kind: 'epargne', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'f', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: 'acc-principal', periodicity: mensuel('2026-01-05'), dateWindowDays: 3, labelPattern: 'LOYER', ...f });
  return l;
}
const lire = (l: Ledger, today: string): FlowAdjustmentAlert[] => readAlerts(l, { today }, ['flowAdjustment']);
const dit = (a: { message: string } | undefined) => a!.message.replace(/[\u00a0\u202f]/g, ' ');

async function depot(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL });
  for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
  for (const k of LEDGER_KEYS) for (const row of l[k] as Array<{ id: string }>) s.upsert(k, row as never);
  return s;
}
/** Accepte la seule proposition lue, par le dépôt, et vérifie qu'elle ne se lit plus et qu'aucun solde n'a bougé (I2). */
async function accepter(l: Ledger, today: string): Promise<Ledger> {
  const [a] = lire(l, today);
  const avant = structuredClone(l);
  const w = acceptAdjustment(l, today, a!.subject);
  expect(l).toEqual(avant);
  const s = await depot(l);
  writeAdjustment(s, w);
  const apres = { ...s.load(), settings: l.settings };
  expect(lire(apres, today)).toEqual([]);
  for (const id of ['acc-principal', 'l']) expect(accountBalance(apres.accounts.find((x) => x.id === id)!, apres, today)).toBe(accountBalance(l.accounts.find((x) => x.id === id)!, l, today));
  expect(() => acceptAdjustment(apres, today, a!.subject)).toThrow(/ne se lit pas/);
  return apres;
}
/** Les occurrences de toutes les versions de « f », dans leur validité. */
const occurrences = (l: Ledger, from: string, to: string) =>
  alive(l.plannedFlows).filter((f) => f.id.startsWith('f')).flatMap((f) => occurrencesBetween(f.periodicity, from, to).filter((d) => (!f.activeFrom || d >= f.activeFrom) && (!f.activeTo || d <= f.activeTo))).sort();
const sansId = (l: Ledger) => alive(l.plannedFlows).map((f) => ({ ...f, id: '' })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

const AOUT_NOV = ['02', '03', '04', '05', '06', '07', '08', '09', '10'];
/** Le loyer payé et rapproché chaque mois de janvier à octobre. */
function paye(l: Ledger, montant = -800, jour = '05'): Ledger {
  for (const m of ['01', ...AOUT_NOV]) op(l, `2026-${m}-${jour}`, montant, 'PRLV LOYER', { state: 'reconciled', plannedFlowId: 'f', plannedDate: `2026-${m}-${jour}` });
  return l;
}

describe('[niveau 2] #575 · le montant', () => {
  it('2, 6, 7, 11, 13. loyer de 800 € prélevé 830 € : porter à 830 € au 1er décembre, dès la première fois', async () => {
    const l = paye(foyer());
    const o = op(l, '2026-11-05', -830, 'PRLV LOYER');
    const [a, ...reste] = lire(l, '2026-11-06');
    expect(reste).toEqual([]);
    expect(a).toMatchObject({ flowId: 'f', occurrenceDate: '2026-11-05', declaredAmount: euros(-800), observedAmount: euros(-830), observedDate: '2026-11-05', operationId: o.id, proposedAmount: euros(-830), from: '2026-12-01', matchesOperation: true });
    expect(a!.options).toHaveLength(1);
    expect(dit(a)).toBe('« Loyer », déclaré à 800,00 € pour le 5 nov. 2026, a été constaté à 830,00 € le 5 nov. 2026 (« PRLV LOYER »). Il vous est proposé de porter son montant à 830,00 € à partir du 1 déc. 2026 ; cette opération sera rapprochée de cette occurrence. Si ce n’est que cette fois, marquez cette opération « ponctuelle ».');
    const apres = await accepter(l, '2026-11-06');
    expect(apres.operations.find((x) => x.id === o.id)).toMatchObject({ plannedFlowId: 'f', plannedDate: '2026-11-05' });
    // Ce qu'écrit l'écran Flux « à partir de la période suivante ».
    const ecran = await depot(l);
    const d = { get ledger() { return { ...ecran.load(), settings: l.settings }; }, asOf: '2026-11-06', upsert: ecran.upsert.bind(ecran), remove: ecran.remove.bind(ecran), newId: () => 'x', mainAccountId: () => 'acc-principal' };
    expect(new IncomeChargesSection(d as never).corriger(l.plannedFlows[0]!, { amount: euros(830) }, 'suivante')).toMatchObject({ ok: true });
    expect(sansId(apres)).toEqual(sansId(d.ledger));
    // Le mois suivant, au montant corrigé : rien.
    op(apres, '2026-12-05', -830, 'PRLV LOYER');
    expect(lire(apres, '2026-12-06')).toEqual([]);
  });

  it('2. salaire : dans la tolérance, rien ; une prime se propose, puis se tait à la paie suivante, ou par « ponctuelle »', () => {
    const salaire = { name: 'Salaire', kind: 'income' as const, amount: euros(3000), amountTolerance: { pct: 5 }, labelPattern: 'SALAIRE', periodicity: mensuel('2026-01-28') };
    const l = foyer(salaire);
    op(l, '2026-11-28', 3100, 'VIR SALAIRE');
    expect(lire(l, '2026-11-29')).toEqual([]);
    const prime = op(l, '2026-12-28', 4500, 'VIR SALAIRE');
    expect(lire(l, '2026-12-29')).toHaveLength(1);
    prime.oneOff = true;
    expect(lire(l, '2026-12-29')).toEqual([]);
    delete prime.oneOff;
    op(l, '2027-01-28', 3000, 'VIR SALAIRE');
    expect(lire(l, '2027-01-29')).toEqual([]);
  });

  it('2. trois montants différents de suite, aucun ; deux qui se ressemblent, si ; un flux variable, jamais', () => {
    const l = foyer();
    op(l, '2026-09-05', -810, 'PRLV LOYER');
    op(l, '2026-10-05', -850, 'PRLV LOYER');
    const o = op(l, '2026-11-05', -830, 'PRLV LOYER');
    expect(lire(l, '2026-11-06')).toEqual([]);
    o.amount = euros(-850);
    expect(lire(l, '2026-11-06')).toHaveLength(1);
    l.plannedFlows[0]!.variable = true;
    expect(lire(l, '2026-11-06')).toEqual([]);
  });

  it('5. deux opérations pour l’occurrence, une opération pour deux flux, une saisie, un double rapprochement : rien', () => {
    const base = () => {
      const l = foyer();
      op(l, '2026-11-05', -830, 'PRLV LOYER');
      return l;
    };
    expect(lire(base(), '2026-11-06')).toHaveLength(1);
    const deux = base();
    op(deux, '2026-11-05', -835, 'PRLV LOYER');
    expect(lire(deux, '2026-11-06')).toEqual([]);
    const autre = base();
    autre.plannedFlows.push({ ...autre.plannedFlows[0]!, id: 'g', name: 'Garage' });
    expect(lire(autre, '2026-11-06')).toEqual([]);
    const saisie = base();
    saisie.operations.push(...correctPlannedOperation(saisie, 'f', '2026-11-05', 0, '2026-11-05').operations);
    expect(lire(saisie, '2026-11-06')).toEqual([]);
    const double = foyer();
    for (const x of [-830, -831]) op(double, '2026-11-05', x, 'PRLV LOYER', { plannedFlowId: 'f', plannedDate: '2026-11-05', state: 'reconciled' });
    expect(lire(double, '2026-11-06')).toEqual([]);
  });

  it('1. un flux qui finit avant from, une seule fois, déjà coupé, ou sur un compte sans import : rien', () => {
    for (const x of [{ activeTo: '2026-11-30' }, { activeTo: '2026-12-03' }, { periodicity: mensuel('2026-11-05'), activeTo: '2026-11-05' }]) {
      const l = foyer(x);
      op(l, '2026-11-05', -830, 'PRLV LOYER');
      expect(lire(l, '2026-11-06')).toEqual([]);
    }
    const l = foyer({ accountId: 'l' });
    op(l, '2026-11-05', -830, 'PRLV LOYER');
    expect(lire(l, '2026-11-06')).toEqual([]);
    expect(lire(foyer(), '2026-11-20')).toEqual([]);
  });

  it('1. ajouté par l’auditeur : une occurrence de plus de 24 mois ne propose plus rien', () => {
    for (const [an, attendues] of [['2024', 0], ['2025', 1]] as const) {
      const l = foyer({ periodicity: { interval: 3, unit: 'year', anchorDate: `${an}-06-05` } });
      op(l, `${an}-06-05`, -830, 'PRLV LOYER', { state: 'locked', plannedFlowId: 'f', plannedDate: `${an}-06-05` });
      op(l, '2026-11-05', -12, 'ACHAT');
      expect(lire(l, '2026-11-06'), an).toHaveLength(attendues);
    }
  });

  it('2, 7. payé d’avance dans la période en cours : la nouvelle version emporte son occurrence', async () => {
    const l = foyer({ periodicity: mensuel('2026-01-02') });
    const o = op(l, '2026-11-30', -830, 'PRLV LOYER');
    const apres = await accepter(l, '2026-11-30');
    const suite = apres.plannedFlows.find((f) => f.activeFrom === '2026-12-01')!;
    expect(apres.operations.find((x) => x.id === o.id)).toMatchObject({ plannedFlowId: suite.id, plannedDate: '2026-12-02' });
  });
});

describe('[niveau 2] #575 · un ordre permanent', () => {
  it('8. l’ordre enregistré passe au montant exécuté, aussitôt ; ancrage, libellé et parts restent, « gardé » prend fin', async () => {
    const ordre = { name: 'Livret', kind: 'transfer' as const, amount: euros(-400), counterpartAccountId: 'l', labelPattern: 'VIR LIVRET', action: { allocation: [{ share: { kind: 'variable' as const }, tirelireId: 't' }] } };
    const l = foyer({ ...ordre, kept: { amount: euros(300) } });
    l.tirelires.push({ id: 't', name: 'T', placement: [{ accountId: 'l', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    op(l, '2026-11-05', -450, 'VIR LIVRET', { transferAccountId: 'l' });
    const [a] = lire(l, '2026-11-06');
    expect(a).toMatchObject({ standingOrder: true, proposedAmount: euros(-450) });
    expect(dit(a)).toMatch(/d’enregistrer cet ordre à 450,00 € dès maintenant.*Votre banque l’exécute à ce montant : le changer à la banque reste possible\./);
    const { kept: _k, ...attendu } = { ...l.plannedFlows[0]!, amount: euros(-450) };
    const apres = await accepter(l, '2026-11-06');
    expect(apres.plannedFlows).toEqual([attendu]);
    // Ajouté par l'auditeur : l'écart avec ce que le budget demande se propose toujours, sur le nouveau montant (I10).
    expect(readAlerts(apres, { today: '2026-11-06' }, ['bankOrderDrift'])).toMatchObject([{ recorded: euros(450) }]);
  });
});

describe('[niveau 2] #575 · la date', () => {
  it('3, 7. salaire du 25 payé le 19 : la date au 19, la première fois le 19 janvier', async () => {
    const l = foyer({ name: 'Salaire', kind: 'income', amount: euros(3000), labelPattern: 'SALAIRE', periodicity: mensuel('2026-01-25'), dateWindowDays: 2 });
    const o = op(l, '2026-12-19', 3000, 'VIR SALAIRE');
    op(l, '2026-12-28', -12, 'ACHAT');
    const [a] = lire(l, '2026-12-28');
    expect(a).toMatchObject({ occurrenceDate: '2026-12-25', operationId: o.id, observedDate: '2026-12-19', proposedDate: '2027-01-19', from: '2027-01-01' });
    expect(a!.proposedAmount).toBeUndefined();
    expect(dit(a)).toContain('de changer sa date, la première fois le 19 janv. 2027, à partir du 1 janv. 2027');
    const apres = await accepter(l, '2026-12-28');
    expect(occurrences(apres, '2026-11-01', '2027-03-31')).toEqual(['2026-11-25', '2026-12-25', '2027-01-19', '2027-02-19', '2027-03-19']);
    expect(apres.operations.find((x) => x.id === o.id)).toMatchObject({ plannedFlowId: 'f', plannedDate: '2026-12-25', state: 'locked' });
    op(apres, '2027-01-19', 3000, 'VIR SALAIRE');
    expect(lire(apres, '2027-01-20')).toEqual([]);
  });

  it('3. rapprochée hors tolérance et hors fenêtre : une proposition, qui corrige les deux', async () => {
    const l = foyer();
    op(l, '2026-11-15', -830, 'PRLV LOYER', { state: 'locked', plannedFlowId: 'f', plannedDate: '2026-11-05' });
    const lues = lire(l, '2026-11-16');
    expect(lues).toHaveLength(1);
    expect(lues[0]).toMatchObject({ proposedAmount: euros(-830), proposedDate: '2026-12-15' });
    const apres = await accepter(l, '2026-11-16');
    // Le montant qui ne se propose pas laisse la date seule (ajouté par l'auditeur).
    l.plannedFlows[0]!.variable = true;
    expect(lire(l, '2026-11-16')).toMatchObject([{ proposedDate: '2026-12-15' }]);
    expect(lire(l, '2026-11-16')[0]!.proposedAmount).toBeUndefined();
    expect(alive(apres.plannedFlows).find((f) => f.activeFrom)).toMatchObject({ amount: euros(-830), activeFrom: '2026-12-01', periodicity: { anchorDate: '2026-12-15' } });
  });

  it('12. du 30 au 3 du mois suivant : le cycle du 30 décembre reste à l’ancien flux', async () => {
    const l = foyer({ periodicity: mensuel('2026-01-30'), dateWindowDays: 2 });
    op(l, '2026-12-03', -800, 'PRLV LOYER');
    op(l, '2026-12-10', -12, 'ACHAT');
    const apres = await accepter(l, '2026-12-10');
    expect(occurrences(apres, '2026-11-01', '2027-03-31')).toEqual(['2026-11-30', '2026-12-30', '2027-02-03', '2027-03-03']);
  });

  it('12. du 2 au 29 du mois précédent : le cycle du 2 janvier reste à l’ancien flux, la suite reprend le 29', async () => {
    const l = foyer({ periodicity: mensuel('2026-01-02'), dateWindowDays: 2 });
    op(l, '2026-11-29', -830, 'PRLV LOYER', { state: 'locked', plannedFlowId: 'f', plannedDate: '2026-12-02' });
    op(l, '2026-12-10', -12, 'ACHAT');
    const apres = await accepter(l, '2026-12-10');
    expect(occurrences(apres, '2026-12-01', '2027-04-30')).toEqual(['2026-12-02', '2027-01-02', '2027-01-29', '2027-02-28', '2027-03-29', '2027-04-29']);
    // Lue avant même la date attendue.
    const tot = foyer({ periodicity: mensuel('2026-01-02'), dateWindowDays: 2 });
    op(tot, '2026-11-29', -800, 'PRLV LOYER', { state: 'locked', plannedFlowId: 'f', plannedDate: '2026-12-02' });
    expect(occurrences(await accepter(tot, '2026-11-30'), '2026-11-01', '2027-02-28')).toEqual(['2026-11-02', '2026-12-02', '2026-12-29', '2027-01-29', '2027-02-28']);
  });

  it.each([1, 25])('12. ajouté par l’auditeur, période ouverte le %i : quel que soit le jour, une occurrence par cycle, l’ancienne date avant la coupure, la nouvelle après', (periodStartDay) => {
    for (const jour of ['01', '05', '15', '25', '31'])
      for (const ecart of [-20, -9, -4, 4, 9, 20]) {
        const prevue = `2026-03-${jour}`;
        const payee = addDays(prevue, ecart);
        const l = foyer({ periodicity: mensuel(prevue) });
        l.settings.periodStartDay = periodStartDay;
        op(l, payee, -800, 'PRLV LOYER', { state: 'locked', plannedFlowId: 'f', plannedDate: prevue });
        const today = ecart > 0 ? payee : prevue;
        const [a] = lire(l, today);
        const w = acceptAdjustment(l, today, a!.subject);
        const lues = occurrences({ ...l, plannedFlows: w.flows }, prevue, '2027-12-31');
        const anciennes = occurrencesBetween(mensuel(prevue), prevue, '2027-12-31');
        const suite = w.flows.find((f) => f.id !== 'f')!;
        const cas = `${prevue} payée le ${payee}`;
        expect(suite.activeFrom! >= a!.from, cas).toBe(true);
        for (const [i, d] of anciennes.slice(0, 20).entries()) {
          const decalage = (Date.parse(lues[i]!) - Date.parse(d)) / 86_400_000;
          if (lues[i]! < suite.activeFrom!) expect(decalage, cas).toBe(0);
          else expect(Math.abs(decalage - ecart), cas).toBeLessThanOrEqual(3);
        }
      }
  });

  it('12. les mois cochés suivent le changement de mois', async () => {
    const l = foyer({ periodicity: { ...mensuel('2026-01-30'), months: [1, 4, 7, 10] }, dateWindowDays: 2 });
    op(l, '2026-11-03', -800, 'PRLV LOYER');
    op(l, '2026-11-10', -12, 'ACHAT');
    expect(occurrences(await accepter(l, '2026-11-10'), '2026-10-01', '2027-08-31')).toEqual(['2026-10-30', '2027-02-03', '2027-05-03', '2027-08-03']);
  });

  it('3, 5. libellé non reconnu, deux reconnues, montant hors tolérance, ponctuelle : aucune date ne se propose', () => {
    const cas = (...ops: Array<[string, number, string, Partial<Operation>?]>) => {
      const l = foyer();
      for (const [d, m, lib, x] of ops) op(l, d, m, lib, x);
      op(l, '2026-11-25', -12, 'ACHAT');
      return lire(l, '2026-11-25');
    };
    expect(cas(['2026-11-15', -800, 'PRLV LOYER'])).toHaveLength(1);
    expect(cas(['2026-11-15', -800, 'VIR DUPONT'])).toEqual([]);
    expect(cas(['2026-11-15', -800, 'PRLV LOYER'], ['2026-11-18', -800, 'PRLV LOYER'])).toEqual([]);
    expect(cas(['2026-11-15', -830, 'PRLV LOYER'])).toEqual([]);
    expect(cas(['2026-11-15', -800, 'PRLV LOYER', { oneOff: true }])).toEqual([]);
  });
});

describe('[niveau 2] #575 · la fin', () => {
  const credit = { name: 'Crédit', amount: euros(-400), labelPattern: 'CREDIT', periodicity: mensuel('2026-01-05') };
  const nonRecu = () => {
    const l = foyer(credit);
    op(l, '2026-11-05', -400, 'ECH CREDIT', { state: 'reconciled', plannedFlowId: 'f', plannedDate: '2026-11-05' });
    return l;
  };

  it('4, 9. rien le 5 décembre : rien le 8, arrêter à la fin de décembre le 9 ; l’occurrence n’aura pas lieu', async () => {
    const l = nonRecu();
    op(l, '2026-12-08', -12, 'ACHAT');
    expect(lire(l, '2026-12-08')).toEqual([]);
    op(l, '2026-12-09', -12, 'ACHAT');
    const [a] = lire(l, '2026-12-09');
    expect(a).toMatchObject({ stopsOn: '2026-12-31', occurrenceDate: '2026-12-05' });
    expect(a!.options).toEqual([{ gesture: 'accept', label: 'Arrêter le flux' }]);
    expect(dit(a)).toBe('« Crédit », déclaré à 400,00 € pour le 5 déc. 2026, n’est pas arrivé. Il vous est proposé de l’arrêter le 31 déc. 2026, et de dire que cette occurrence n’aura pas lieu. Si ce n’est que cette fois, dites seulement « N’aura pas lieu ».');
    const apres = await accepter(l, '2026-12-09');
    expect(apres.plannedFlows).toEqual([{ ...l.plannedFlows[0]!, activeTo: '2026-12-31' }]);
    expect(missingFlows(apres, '2026-11-01', '2026-12-09')).toEqual([]);
    // « N'aura pas lieu », seul, la fait taire.
    l.operations.push(...correctPlannedOperation(l, 'f', '2026-12-05', 0, '2026-12-05').operations);
    expect(lire(l, '2026-12-09')).toEqual([]);
  });

  it('3. le même, prélevé le 12 : la date remplace la fin', () => {
    const l = nonRecu();
    op(l, '2026-12-12', -400, 'ECH CREDIT');
    const [a] = lire(l, '2026-12-13');
    expect(a).toMatchObject({ proposedDate: '2027-01-12' });
    expect(a!.stopsOn).toBeUndefined();
  });
});

describe('[niveau 2] #575 · un revenu réparti sur l’année', () => {
  it.each(['2026-11-15', '2025-11-15'])('9. sa prime du 15 novembre, attendue depuis le %s, n’arrive pas : ce qu’écrit « Arrêter » à l’écran Flux, sa réserve comprise', async (ancre) => {
    const l = foyer({ name: 'Prime', kind: 'income', amount: euros(1200), labelPattern: 'PRIME', periodicity: { interval: 1, unit: 'year', anchorDate: ancre } });
    op(l, '2026-11-20', -12, 'ACHAT');
    const s = await depot(l);
    const d = { get ledger() { return { ...s.load(), settings: l.settings }; }, asOf: '2026-11-20', upsert: s.upsert.bind(s), remove: s.remove.bind(s), newId: () => `x-${++n}`, mainAccountId: () => 'acc-principal' };
    const ecran = new IncomeChargesSection(d as never);
    // La seconde prime a un passé : la question posée se répond « aussi le passé » ; sans question, la réponse ne gêne pas.
    ecran.repartir(d.ledger.plannedFlows[0]!, true, 'aussi-le-passe');
    ecran.repartir(d.ledger.plannedFlows[0]!, true);
    const reparti = d.ledger;
    expect(reparti.tirelires).toHaveLength(1);
    const apres = await accepter(reparti, '2026-11-20');
    if (!ecran.retirer(d.ledger.plannedFlows[0]!, 'arreter').ok) return void expect(apres.plannedFlows[0]!.activeTo).toBe('2026-11-30');
    const lignes = (x: Ledger) => [x.plannedFlows, x.needs, x.tirelires].map((t) => t.map((r) => ({ ...r, deletedAt: !!r.deletedAt })));
    expect(lignes(apres)).toEqual(lignes(d.ledger));
  });
});

describe('[niveau 2] #575 · une échéance qu’un besoin provisionne', () => {
  function assurance(jour = '2026-11-10'): Ledger {
    const p = { interval: 1, unit: 'year' as const, anchorDate: jour };
    const l = foyer({ name: 'Assurance', kind: 'dueDate', amount: euros(-600), labelPattern: 'ASSUR', periodicity: p, action: { tirelireId: 't' } });
    l.tirelires.push({ id: 't', name: 'Assurance', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(600) }], openingDate: '2026-01-01' });
    l.needs.push({ id: 'b', tirelireId: 't', kind: 'dueDate', priority: 10, amount: euros(600), periodicity: { ...p } } as Need);
    return l;
  }

  it('2. son montant est à #574', () => {
    const l = assurance();
    op(l, '2026-11-10', -700, 'ASSUR');
    expect(lire(l, '2026-11-20')).toEqual([]);
  });

  it('10. la date change le besoin et le prélèvement ensemble', async () => {
    const l = assurance();
    op(l, '2026-11-24', -600, 'ASSUR');
    const [a] = lire(l, '2026-11-25');
    expect(a).toMatchObject({ needId: 'b', proposedDate: '2027-11-24' });
    const apres = await accepter(l, '2026-11-25');
    for (const lignes of [apres.needs, apres.plannedFlows]) {
      expect(lignes).toHaveLength(2);
      expect(lignes.find((x) => x.id === 'b' || x.id === 'f')!.activeTo).toBe('2026-11-30');
      expect(lignes.find((x) => x.activeFrom === '2026-12-01')!.periodicity!.anchorDate).toBe('2027-11-24');
    }
  });

  it('12. la coupure au premier jour d’une période ne le permet pas : rien', () => {
    const l = assurance('2026-12-02');
    op(l, '2026-11-24', -600, 'ASSUR', { state: 'locked', plannedFlowId: 'f', plannedDate: '2026-12-02' });
    expect(lire(l, '2026-11-25')).toEqual([]);
  });

  it('10. la fin écrit ce qu’écrit l’arrêt du besoin, et l’occurrence n’aura pas lieu', async () => {
    const l = assurance();
    op(l, '2026-11-20', -12, 'ACHAT');
    const apres = await accepter(l, '2026-11-20');
    const s = await depot(l);
    const d = { get ledger() { return { ...s.load(), settings: l.settings }; }, asOf: '2026-11-20', upsert: s.upsert.bind(s), remove: s.remove.bind(s), newId: () => 'x', mainAccountId: () => 'acc-principal' };
    expect(new TirelireSection(d as never).removeNeed(l.needs[0]!, 'arreter')).toMatchObject({ ok: true });
    expect({ needs: apres.needs, flows: apres.plannedFlows, tirelires: apres.tirelires }).toEqual({ needs: d.ledger.needs, flows: d.ledger.plannedFlows, tirelires: d.ledger.tirelires });
    expect(missingFlows(apres, '2026-11-01', '2026-11-20')).toEqual([]);
  });
});

describe('[niveau 1] #575 · rien sans le geste, et rien du passé', () => {
  const loyer = (...ops: Array<[string, number, string]>) => () => {
    const l = paye(foyer());
    for (const [d, m, lib] of ops) op(l, d, m, lib);
    return l;
  };
  const provisionnee = (...ops: Array<[string, number, string]>) => () => {
    const l = foyer({ name: 'Assurance', kind: 'dueDate', amount: euros(-600), labelPattern: 'ASSUR', periodicity: { interval: 1, unit: 'year', anchorDate: '2026-11-10' }, action: { tirelireId: 't' } });
    l.tirelires.push({ id: 't', name: 'Assurance', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(600) }], openingDate: '2026-01-01' });
    l.needs.push({ id: 'b', tirelireId: 't', kind: 'dueDate', priority: 10, amount: euros(600), periodicity: { interval: 1, unit: 'year', anchorDate: '2026-11-10' } } as Need);
    for (const [d, m, lib] of ops) op(l, d, m, lib);
    return l;
  };
  it.each([
    ['le montant', loyer(['2026-11-05', -830, 'PRLV LOYER']), '2026-11-06'],
    ['la date', loyer(['2026-11-15', -800, 'PRLV LOYER']), '2026-11-16'],
    ['la fin', loyer(['2026-11-20', -12, 'ACHAT']), '2026-11-20'],
    ['la date d’une échéance provisionnée', provisionnee(['2026-11-24', -600, 'ASSUR']), '2026-11-25'],
    ['la fin d’une échéance provisionnée', provisionnee(['2026-11-20', -12, 'ACHAT']), '2026-11-20'],
  ] as Array<[string, () => Ledger, string]>)('13, 15, I2, I10. %s : lire n’écrit rien ; l’accepter ne change ni un solde, ni le budget passé ou en cours ; aucun autre geste', async (cas, faire, today) => {
    const l = faire();
    const avant = structuredClone(l);
    const [a, ...reste] = lire(l, today);
    expect([l, reste]).toEqual([avant, []]);
    // Une date constatée sur la seule opération reconnue offre aussi de la reprendre cette fois seulement (#836).
    expect(a!.options.map((o) => o.gesture)).toEqual(cas.startsWith('la date') ? ['accept', 'once'] : ['accept']);
    expect(() => acceptAdjustment(l, today, a!.subject, { gesture: 'stop' })).toThrow();
    const apres = await accepter(l, today);
    // Une tirelire et le non affecté ne bougent que du paiement rapproché, comme par « Reprendre une opération » (point 11).
    const reprise = a!.matchesOperation ? applyPatchToLedger(l, resumeOccurrence(l, a!.operationId!, 'f', a!.occurrenceDate)) : l;
    for (const t of l.tirelires) expect(tirelireBalance(apres.tirelires.find((x) => x.id === t.id)!, indexLedger(apres), today)).toBe(tirelireBalance(t, indexLedger(reprise), today));
    for (const jour of ['2026-09-10', '2026-10-10', today]) expect(computePlan(apres, jour, today).totals).toEqual(computePlan(reprise, jour, today).totals);
  });

  it('17. sans opération importée (U1, U2) ou sans flux (U5), aucune', () => {
    const l = loyer(['2026-11-05', -830, 'PRLV LOYER'])();
    expect(lire(l, '2026-11-06')).toHaveLength(1);
    expect(lire({ ...l, operations: [] }, '2026-11-06')).toEqual([]);
    expect(lire({ ...l, operations: l.operations.map((o) => ({ ...o, origin: 'manual' as const })) }, '2026-11-06')).toEqual([]);
    expect(lire({ ...l, plannedFlows: [] }, '2026-11-06')).toEqual([]);
  });
});

describe('[niveau 2] #575 · comme les autres', () => {
  it('14. « À ajuster » la montre et la compte, par a-ajuster aussi, dont l’aide la nomme', async () => {
    const l = foyer();
    expect(readToAdjust(l, '2026-11-06').proposals).toEqual([]);
    const avant = readToAdjust(l, '2026-11-06').count;
    op(l, '2026-11-05', -830, 'PRLV LOYER');
    const lu = readToAdjust(l, '2026-11-06');
    expect(lu.proposals.map((p) => p.code)).toEqual(['flowAdjustment']);
    expect(lu.count).toBe(avant + 1);
    const chemin = join(mkdtempSync(join(tmpdir(), 'flux-575-')), 'projet.sqlite');
    writeFileSync(chemin, (await depot(l)).export());
    let sortie = '';
    expect(await executer(['a-ajuster', chemin, '--date', '2026-11-06'], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: () => {} })).toBe(0);
    expect(JSON.parse(sortie).proposals).toMatchObject([{ code: 'flowAdjustment', proposedAmount: euros(-830), from: '2026-12-01' }]);
    sortie = '';
    await executer(['aide', 'tout'], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: () => {} });
    expect(sortie).toContain('flowAdjustment');
  });
});

describe('[niveau 2] #575 · le banc de #515', async () => {
  const banc = bancInvente(GRAINE);
  let l = await projetDuBudget(banc.budget);
  // Le salaire du banc est marqué « montant variable », dont rien ne naît (point 2) : sans cette marque, sa seule tolérance le dit.
  const salaires = l.plannedFlows.filter((f) => f.id.startsWith('flow-salaire'));
  const marques = salaires.map((f) => f.variable);
  l = { ...l, plannedFlows: l.plannedFlows.map(({ variable, ...f }) => (f.id.startsWith('flow-salaire') || !variable ? f : { ...f, variable })) };
  const parCle = new Map(banc.attendus.map((o) => [`${o.date}|${o.amount}|${o.label}`, o]));
  const importe = (avant: Ledger, csv: string) => {
    const lu = importer(avant, csv);
    let apres = lu.ledger;
    const dates = lu.nouvelles.map((o) => o.date).sort();
    const { proposals } = runPipeline(apres, dates[0]!, addDays(dates.at(-1)!, 1), (p) => (apres = applyPatchToLedger(apres, p)));
    return { apres, proposals };
  };
  /** Par mois : ce qui se propose après l'import, et ce qui s'y lit encore au mois suivant une fois accepté. */
  const mois = new Map<string, { lues: FlowAdjustmentAlert[]; ensuite: Map<string, FlowAdjustmentAlert[]> }>();
  for (const [i, f] of banc.fichiers.entries()) {
    const { apres, proposals } = importe(l, f.csv);
    const lues = lire(apres, finDuMois(f.mois));
    const ensuite = new Map<string, FlowAdjustmentAlert[]>();
    const suivant = banc.fichiers[i + 1];
    for (const a of suivant ? lues : []) {
      const w = acceptAdjustment(apres, finDuMois(f.mois), a.subject);
      const mettre = <T extends { id: string }>(rows: T[], neuves: T[] = []) => [...rows.filter((r) => !neuves.some((x) => x.id === r.id)), ...neuves];
      const accepte: Ledger = { ...apres, needs: mettre(apres.needs, w.needs), plannedFlows: mettre(apres.plannedFlows, w.flows), operations: mettre(apres.operations, w.operations), subOperations: mettre(apres.subOperations, w.subOperations) };
      ensuite.set(a.flowId, lire(importe(accepte, suivant!.csv).apres, finDuMois(suivant!.mois)).filter((x) => x.flowId.startsWith(a.flowId)));
    }
    mois.set(f.mois, { lues, ensuite });
    l = apres;
    for (const p of proposals) {
      const o = l.operations.find((x) => x.id === p.operationId)!;
      if (o.plannedFlowId || parCle.get(`${o.date}|${o.amount}|${o.label}`)?.fluxAttendu !== p.flowId || l.operations.some((x) => x.plannedFlowId === p.flowId && x.plannedDate === p.expectedDate)) continue;
      l = applyPatchToLedger(l, applyMatch(l, p));
    }
  }
  const de = (m: string, flowId: string) => mois.get(m)!.lues.filter((a) => a.flowId === flowId);

  it.each(banc.evolutions)('18. $flowId depuis le $since : $observedAmount, puis plus rien', ({ flowId, since, observedAmount }) => {
    const m = moisDe(since);
    expect(de(m, flowId)).toMatchObject([{ observedAmount, proposedAmount: observedAmount }]);
    expect(mois.get(m)!.ensuite.get(flowId)).toEqual([]);
  });

  it('18. une prime du salaire la fait naître, plus rien après la paie suivante ; jamais l’électricité de janvier', () => {
    const primes = banc.attendus.filter((o) => o.cas?.includes('prime'));
    expect(marques).toEqual([true, true]);
    expect(primes.length).toBeGreaterThan(0);
    for (const p of primes) {
      expect(de(moisDe(p.date), p.fluxAttendu!), p.date).toHaveLength(1);
      const suivant = banc.fichiers[banc.fichiers.findIndex((f) => f.mois === moisDe(p.date)) + 1];
      if (suivant) expect(de(suivant.mois, p.fluxAttendu!), suivant.mois).toEqual([]);
    }
    for (const [m, x] of mois) if (m.endsWith('-01')) expect(x.lues.filter((a) => a.flowId.includes('electricite'))).toEqual([]);
  });
});
