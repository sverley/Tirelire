/**
 * Harnais d'audit de #748 — refuser ce que le réel contredit durablement, et revenir sur ce refus (D96, D12, D58) : le cœur et la ligne de commande.
 *
 * Les cas du codeur, dont le titre porte le point du « Fait quand » qu'ils tranchent, complétés par l'auditeur.
 * Niveaux (D83) : 1 pour ce qui tient un énoncé tel qu'il est écrit — I10 (refuser n'écrit que la réponse), I8 (deux instances
 * écrivent la même ligne), I12 (la ligne de commande fait ce que fait l'écran) ; 2 pour les règles de D96. Foyers inventés (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, acceptAdjustment, answerAdjustment, computePlan, emptyLedger, euros, exportBundle, importBundle, proposalKey, readAdjustmentChoices, readAdoption, readBudgetComparison, lastPeriods,
  readRealProposals, readToAdjust, writeAdjustmentReply, type AdjustmentAnswer, type Ledger, type Need, type Operation, type RealProposal, type Tirelire,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const JOUR = '2026-07-10';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

let n = 0;
function op(l: Ledger, date: string, amount: number, extra: Partial<Operation> = {}, vers: { tirelireId?: string; categoryId?: string } = {}): void {
  const id = `op-${++n}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: 'Achat', normalizedLabel: 'ACHAT', amount: euros(amount), state: 'locked', ...extra });
  if (vers.tirelireId || vers.categoryId) l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, ...vers });
}
function base(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-01-01' });
  for (const [id, name] of [['l', 'Livret'], ['m', 'Second livret']] as const) l.accounts.push({ id, name, kind: 'epargne', openingBalance: euros(5000), openingDate: '2025-01-01' });
  l.categories.push({ id: 'salaire', name: 'Salaire', nature: 'income' });
  return l;
}
/** Le relevé du compte principal atteint ce jour, jamais le premier d'une période. */
const releve = (l: Ledger, date: string) => op(l, date, 10, {}, { categoryId: 'salaire' });
const depense = (l: Ledger, mois: string, montant: number) => op(l, `${mois}-12`, -montant, {}, { categoryId: 'cat', tirelireId: 'Courses' });

function courses(dotation: number, depenses: number): Ledger {
  const l = base();
  l.categories.push({ id: 'cat', name: 'Alimentation', nature: 'expense', tirelireId: 'Courses' });
  l.tirelires.push({ id: 'Courses', name: 'Courses', placement: [], openingBalances: [], openingDate: '2025-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'Courses', kind: 'recurring', amount: euros(dotation), priority: 20 });
  op(l, '2026-01-01', 10, {}, { categoryId: 'salaire' });
  for (const m of ['01', '02', '03', '04', '05', '06']) if (depenses) depense(l, `2026-${m}`, depenses);
  releve(l, '2026-07-08');
  return l;
}
/** Une échéance mensuelle de 100 €, le 15, payée 130 € le 15 juin. */
function abonnement(paye: number): Ledger {
  const l = base();
  l.tirelires.push({ id: 'Abo', name: 'Abo', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(500) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'Abo', kind: 'dueDate', amount: euros(100), periodicity: mensuel('2026-01-15'), priority: 10 });
  l.plannedFlows.push({ id: 'f', name: 'Abo', kind: 'dueDate', amount: euros(-100), accountId: 'acc-principal', periodicity: mensuel('2026-01-15'), dateWindowDays: 5, action: { tirelireId: 'Abo' } });
  payer(l, '2026-06', paye);
  releve(l, '2026-07-08');
  return l;
}
const payer = (l: Ledger, mois: string, montant: number, extra: Partial<Operation> = {}) => op(l, `${mois}-15`, -montant, { plannedFlowId: 'f', plannedDate: `${mois}-15`, ...extra }, { tirelireId: 'Abo' });
/** Voulue sur le livret, 700 € dorment sur le compte principal. */
function reserve(t: Partial<Tirelire> = {}): Ledger {
  const l = base();
  l.tirelires.push({ id: 'Vac', name: 'Vac', placement: [{ accountId: 'l', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-principal', amount: euros(700) }, { accountId: 'l', amount: euros(500) }], openingDate: '2026-01-01', ...t });
  l.needs.push({ id: 'n', tirelireId: 'Vac', kind: 'goal', monthlyAmount: 0, priority: 20 } as Need);
  releve(l, '2026-07-08');
  return l;
}
const virer = (l: Ledger, date: string, montant: number, vers = 'l') => op(l, date, -montant, { transferAccountId: vers }, { tirelireId: 'Vac' });

const GENRES = ['recurringAdjustment', 'dueDateAdjustment', 'placementAdjustment'] as const;
const lire = (l: Ledger, today = JOUR): RealProposal | undefined => readRealProposals(l, today, GENRES)[0];
const noms = (l: Ledger, today = JOUR) => lire(l, today)?.options.map((o) => o.label);
/** Refuse la proposition par son geste, sans dépôt. */
function refuser(l: Ledger, today = JOUR): AdjustmentAnswer {
  const r = answerAdjustment(l, today, proposalKey(lire(l, today)!.subject), 'refuse').write!;
  if (!('answer' in r)) throw new Error('un refus enregistre une réponse');
  l.adjustmentAnswers.push(r.answer);
  return r.answer;
}
/** Une base neuve : chaque dépôt en part, et tient ainsi le même jeu de données (D100). */
const NEUVE = (await LedgerStore.create({ sqlJs: SQL })).export();
async function depot(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: NEUVE });
  for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
  for (const k of LEDGER_KEYS) for (const row of l[k] as Array<{ id: string }>) s.upsert(k, row as never);
  return s;
}
const CAS: Array<[string, () => Ledger, number, string]> = [
  ['un besoin récurrent', () => courses(400, 500), 130, 'Adopter ce montant'],
  ['une dotation à arrêter', () => courses(60, 0), -60, 'Adopter ce montant'],
  ['une échéance', () => abonnement(130), 30, 'Adopter le montant payé'],
  ['une échéance payée moins', () => abonnement(70), -30, 'Adopter le montant payé'],
  ['un placement', () => reserve(), 700, 'Corriger le placement'],
];

describe('[niveau 2] #748 · points 1, 2, 5 et 6. les gestes', () => {
  it.each(CAS)('%s : refuser, puis revenir sur le refus et lui seul ; l’ampleur gardée ; le compte', (_, faire, ampleur, accepter) => {
    const l = faire();
    const compte = readToAdjust(l, JOUR).count;
    expect(noms(l)).toEqual([accepter, 'Refuser']);
    const cle = proposalKey(lire(l)!.subject);
    expect(refuser(l)).toMatchObject({ id: `ajustement:${cle}`, response: 'refused', magnitude: euros(ampleur), date: JOUR });
    const p = lire(l)!;
    expect(p.options.map((o) => o.label)).toEqual(['Revenir sur le refus']);
    expect(p.message).toMatch(/Vous avez refusé cette proposition le 10 juil\. 2026\.$/);
    expect(readAdjustmentChoices(l, JOUR).find((c) => c.key === cle)!.option).toBeUndefined();
    expect(readToAdjust(l, JOUR).count).toBe(compte - 1);
    expect(() => acceptAdjustment(l, JOUR, p.subject)).toThrow(/déjà une réponse/);
    expect(() => answerAdjustment(l, JOUR, cle, 'accept')).toThrow(/déjà une réponse/);
    expect(answerAdjustment(l, JOUR, cle, 'withdraw').withdrawn).toEqual({ answerId: `ajustement:${cle}`, subOperationIds: [] });
  });

  it.each(CAS)('%s : une réponse « accepted » ne vaut pas, et l’accepter la retire sans rien enregistrer', async (_, faire, __, accepter) => {
    const l = faire();
    refuser(l).response = 'accepted';
    expect(noms(l)).toEqual([accepter, 'Refuser']);
    const s = await depot(l);
    writeAdjustmentReply(s, answerAdjustment(l, JOUR, proposalKey(lire(l)!.subject), 'accept'));
    expect(s.load().adjustmentAnswers.filter((a) => !a.deletedAt)).toEqual([]);
    expect(lire({ ...s.load(), settings: l.settings })).toBeUndefined();
  });

  it('5. « Adopter » mène à la proposition de recalibrage, même refusée', () => {
    const l = courses(400, 500);
    refuser(l);
    const ligne = readBudgetComparison(l, lastPeriods(l, JOUR, 6), 6, JOUR).lines.find((x) => x.review.tirelireId === 'Courses')!;
    expect(readAdoption(l, ligne, readRealProposals(l, JOUR), JOUR)).toMatchObject({ kind: 'proposal' });
  });
});

describe('[niveau 2] #748 · point 4. refusée, elle l’est encore quand le réel continue, et ne pas savoir n’est pas cesser', () => {
  const refusee = (l: Ledger, today: string) => expect(lire(l, today)?.answer?.response, today).toBe('refused');
  it('au milieu des deux périodes suivantes, le relevé sans opération au premier du mois', () => {
    const c = courses(400, 500), a = abonnement(130), r = reserve();
    for (const l of [c, a, r]) refuser(l);
    for (const m of ['2026-07', '2026-08']) {
      const suivant = m === '2026-07' ? '2026-08' : '2026-09';
      depense(c, m, 500);
      payer(a, m, 130);
      for (const l of [c, a, r]) {
        releve(l, `${suivant}-14`);
        refusee(l, `${suivant}-14`);
      }
    }
  });
  it('récurrent : l’import en retard, puis une période à classer ou à rattacher qui serait sous la dotation', () => {
    const l = courses(400, 500);
    refuser(l);
    refusee(l, '2026-08-14');
    for (const vers of [{}, { categoryId: 'cat' }]) {
      const doute = structuredClone(l);
      depense(doute, '2026-07', 300);
      op(doute, '2026-07-20', -200, {}, vers);
      for (const m of ['2026-08', '2026-09']) depense(doute, m, 500);
      releve(doute, '2026-10-14');
      expect(lire(doute, '2026-10-14')).toBeUndefined();
      // Une fois hors des six périodes lues, la proposition revient ; le doute n'a rien prouvé.
      for (const m of ['2026-10', '2026-11', '2026-12']) depense(doute, m, 500);
      depense(doute, '2027-01', 500);
      releve(doute, '2027-02-14');
      refusee(doute, '2027-02-14');
    }
  });
  it('échéance : une fenêtre encore ouverte et une opération ponctuelle au montant déclaré ne prouvent rien', () => {
    const l = abonnement(70);
    refuser(l);
    payer(l, '2026-07', 100, { oneOff: true });
    payer(l, '2026-08', 70);
    releve(l, '2026-08-28');
    refusee(l, '2026-08-28');
  });
});

describe('[niveau 2] #748 · point 3. elle attend de nouveau une réponse', () => {
  const attend = (l: Ledger, today: string) => {
    expect(lire(l, today), today).toBeDefined();
    expect(lire(l, today)!.answer, today).toBeUndefined();
  };
  it('au-delà du pas d’arrondi, pas à lui ; ni dans l’autre sens', () => {
    for (const [, faire] of CAS) {
      const l = faire();
      const a = refuser(l);
      const m = a.magnitude;
      const pas = Math.sign(m) * euros(10);
      const garde = (x: number) => ((a.magnitude = x), lire(l)!.answer !== undefined);
      expect([garde(m - pas), garde(m - pas - Math.sign(m)), garde(-m), garde(m * 3)]).toEqual([true, false, false, true]);
    }
  });
  it('récurrent : une période complète revenue dans la dotation, puis deux au-dessus', () => {
    const l = courses(400, 500);
    refuser(l);
    depense(l, '2026-07', 390);
    for (const m of ['2026-08', '2026-09']) depense(l, m, 520);
    releve(l, '2026-10-14');
    attend(l, '2026-10-14');
  });
  it('échéance : payée au montant déclaré, puis de nouveau à l’autre ; même importée après le geste', () => {
    const l = abonnement(130);
    refuser(l);
    payer(l, '2026-07', 100);
    payer(l, '2026-08', 130);
    releve(l, '2026-08-28');
    attend(l, '2026-08-28');
    const tard = abonnement(130);
    refuser(tard, '2026-07-25'); // le paiement du 15 juillet n'est pas encore importé
    payer(tard, '2026-07', 100);
    payer(tard, '2026-08', 130);
    releve(tard, '2026-08-28');
    attend(tard, '2026-08-28');
  });
  it.each([[130, 160], [150, 180]])('échéance : corrigée à la main à %d €, puis payée %d €', (corrige, paye) => {
    const l = abonnement(130);
    refuser(l);
    l.needs[0]!.amount = euros(corrige);
    l.plannedFlows[0]!.amount = euros(-corrige);
    payer(l, '2026-07', paye);
    releve(l, '2026-07-28');
    attend(l, '2026-07-28');
  });
  it('échéance : le paiement refusé marqué ponctuel ne prouve rien, ni celui d’avant, au montant déclaré', () => {
    const l = abonnement(130);
    payer(l, '2026-05', 100);
    refuser(l);
    l.operations.find((o) => o.plannedDate === '2026-06-15')!.oneOff = true;
    payer(l, '2026-07', 130);
    releve(l, '2026-07-28');
    expect(lire(l, '2026-07-28')!.answer?.response).toBe('refused');
  });
  it('échéance : un nouveau besoin n’a pas la réponse de l’ancien', () => {
    const l = abonnement(130);
    refuser(l);
    const ancien = structuredClone(l.needs[0]!);
    l.needs[0]!.activeTo = '2026-07-31';
    expect(lire(l)).toBeUndefined();
    l.needs.push({ ...ancien, id: 'n2', activeFrom: '2026-08-01' });
    payer(l, '2026-08', 130);
    releve(l, '2026-08-28');
    expect(lire(l, '2026-08-28')!.subject).toEqual({ kind: 'dueDateAdjustment', needId: 'n2' });
    attend(l, '2026-08-28');
  });
  it('placement : comblé par un virement, puis le même écart ; un virement partiel ne le comble pas', () => {
    for (const [montant, tient] of [[700, false], [100, true]] as const) {
      const l = reserve();
      refuser(l);
      virer(l, '2026-07-20', montant);
      // L'argent revient aussitôt : aucun début de période ne voit l'écart comblé.
      op(l, '2026-07-25', -montant, { accountId: 'l', transferAccountId: 'acc-principal' }, { tirelireId: 'Vac' });
      releve(l, '2026-09-14');
      expect(lire(l, '2026-09-14')!.answer !== undefined, String(montant)).toBe(tient);
    }
  });
  it('placement : un écart vers un autre compte, ou dans l’autre sens', () => {
    // Refusé : du compte principal vers le livret. Puis l'argent va sur le second livret.
    const l = reserve();
    refuser(l);
    virer(l, '2026-07-20', 700, 'm');
    op(l, '2026-09-14', 5, { accountId: 'm' }, { categoryId: 'salaire' });
    expect(lire(l, '2026-09-14')).toMatchObject({ fromAccountId: 'm', toAccountId: 'l' });
    attend(l, '2026-09-14');
  });
  it('placement : changer le placement retire le refus, par tout geste qui l’écrit ; changer le reste, non', async () => {
    const l = reserve();
    refuser(l);
    const s = await depot(l);
    const t = s.load().tirelires.find((x) => x.id === 'Vac')!;
    s.upsert('tirelires', { ...t, name: 'Vacances' });
    expect(s.load().adjustmentAnswers.filter((a) => !a.deletedAt)).toHaveLength(1);
    s.upsert('tirelires', { ...t, placement: [{ accountId: 'm', share: { kind: 'variable' } }] });
    expect(s.load().adjustmentAnswers.filter((a) => !a.deletedAt)).toEqual([]);
  });
});

describe('[niveau 1] #748 · points 1 et 7. le format, deux instances, la ligne de commande', () => {
  it.each(CAS)('%s : écrite, relue, refusée sous un autre identifiant ; la même ligne sur deux instances', async (_, faire) => {
    const l = faire();
    const a = refuser(l);
    const [s, autre] = [await depot(l), await depot(faire())];
    expect(s.load().adjustmentAnswers).toEqual([a]);
    expect((await LedgerStore.create({ sqlJs: SQL, bytes: s.export() })).load().adjustmentAnswers).toEqual([a]);
    expect(() => s.upsert('adjustmentAnswers', { ...a, id: 'ajustement:autre' })).toThrow(/adjustment_answers\.id/);
    expect(() => s.upsert('adjustmentAnswers', { ...a, tirelireId: undefined, needId: undefined } as never)).toThrow(/adjustment_answers\.id/);
    importBundle(autre, exportBundle(s));
    expect(autre.load().adjustmentAnswers).toEqual([a]);
  });

  it.each(CAS)('9. %s : lire n’écrit rien ; refuser puis revenir n’écrivent que la réponse, au dépôt comme au plan (I10)', async (_, faire) => {
    const s = await depot(faire());
    const lignes = () => ({ ...s.load(), adjustmentAnswers: [] });
    const [avant, plan] = [lignes(), computePlan(s.load(), JOUR, JOUR)];
    const cle = proposalKey(lire(s.load())!.subject);
    expect(lignes()).toEqual(avant);
    for (const geste of ['refuse', 'withdraw'] as const) {
      writeAdjustmentReply(s, answerAdjustment(s.load(), JOUR, cle, geste));
      expect(lignes()).toEqual(avant);
      expect(computePlan(s.load(), JOUR, JOUR)).toEqual(plan);
      expect(s.load().adjustmentAnswers.filter((a) => !a.deletedAt)).toHaveLength(geste === 'refuse' ? 1 : 0);
    }
  });

  it.each(CAS)('%s : repondre-proposition refuse et revient, comme le geste de l’écran ; a-ajuster les rend (I12)', async (_, faire) => {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-748-'));
    const fichier = join(dossier, 'budget.sqlite');
    writeFileSync(fichier, (await depot(faire())).export());
    const attendue = refuser(faire());
    const cle = attendue.id.replace('ajustement:', '');
    const lancer = async (...args: string[]) => {
      let sortie = '', erreur = '';
      expect(await executer(args, { cwd: dossier, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) }), erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    const proposition = async () => (await lancer('a-ajuster', fichier, '--date', JOUR)).proposals.find((p: { key: string }) => p.key === cle);
    for (const [reponse, attendus] of [['refuser', ['withdraw']], ['revenir', ['accept', 'refuse']]] as const) {
      const args = ['repondre-proposition', fichier, '--date', JOUR, '--proposition', cle, '--reponse', reponse];
      const essai = await lancer(...args);
      await lancer(...args, '--valider', essai.proposal);
      const ecrites = (await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(fichier) })).load().adjustmentAnswers;
      expect(ecrites.filter((a) => !a.deletedAt)).toEqual(reponse === 'refuser' ? [attendue] : []);
      expect((await proposition()).options.map((o: { gesture: string }) => o.gesture)).toEqual(attendus);
    }
  });
});
