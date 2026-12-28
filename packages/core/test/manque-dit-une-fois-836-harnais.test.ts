/**
 * Harnais d'audit de #836 : un manque se dit une fois, et une proposition non acceptée ne le cache pas.
 * Les tests du codeur, repris et complétés par l'auditeur. Données inventées (D84). Le point 10 (375 px) est
 * dans `apps/web/test/navigateur/manque-dit-une-fois-836-harnais.test.ts`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, REPORT_OFFER, acceptAdjustment, accountBalance, answerAdjustment, applyMatch, applyPatchToLedger,
  budgetPeriodContaining, emptyLedger, euros, flowOccurrences, missingFlowAlerts, occurrenceAnswer, patternRequiresScope, readAlerts,
  readReport, readSituation, undoResumption,
  type Ledger, type MatchProposalAlert, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LU = '2026-01-31';
type Ligne = [date: string, montant: number, libellé: string];
type Flux = Partial<Ledger['plannedFlows'][number]>;

function base(flux: Flux, ops: Ligne[]): Ledger {
  const l = emptyLedger();
  l.settings.periodStartDay = 1;
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal' } as never);
  l.plannedFlows.push({ id: 'f', name: 'Cantine', kind: 'fixedCharge', accountId: 'acc-principal', amount: -euros(60), amountTolerance: { pct: 10 }, dateWindowDays: 5, labelPattern: 'CANTINE', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, ...flux } as never);
  ops.forEach(([date, amount, label], i) => l.operations.push({ id: `o${i}`, accountId: 'acc-principal', date, amount: euros(amount), label, normalizedLabel: label, origin: 'imported', state: 'untreated' } as Operation));
  return l;
}
const cantine = () => base({}, [['2026-01-15', -60, 'PRLV CANTINE JANVIER']]);
const GARAGE: Flux = { name: 'Location du garage', kind: 'income', amount: euros(700), labelPattern: '', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-10' } };
const VIREMENT: Ligne = ['2026-01-11', 720, 'VIREMENT AMIE PARTAGE DE FRAIS'];
const garage = () => base(GARAGE, [VIREMENT, ['2026-01-31', -1, 'ACHAT']]);

/** Les messages qui portent sur une occurrence : son genre et sa date. */
const dits = (l: Ledger, today = LU) =>
  (readAlerts(l, { today }, ['missingFlow', 'outsideWindow', 'flowAdjustment', 'matchProposal']) as any[]).map((a) => `${a.code} ${a.occurrenceDate ?? a.expectedDate}`).sort();
const situation = (l: Ledger, today = LU) => readSituation(l, budgetPeriodContaining(today, 1), today);
const soldes = (l: Ledger, today = LU) => accountBalance(l.accounts[0]!, l, today);
const proposition = (l: Ledger, today = LU) => readAlerts(l, { today }, ['matchProposal']) as MatchProposalAlert[];
const statut = (l: Ledger, today = LU) => flowOccurrences(l, l.plannedFlows[0]!, '2026-01-01', today, today)[0]!.status;
const uneFois = (l: Ledger) => {
  const w = answerAdjustment(l, LU, 'flowAdjustment:f', 'once').write as { operations: Operation[]; flows: unknown[]; needs?: unknown[] };
  return { w, apres: { ...l, operations: l.operations.map((o) => w.operations.find((x) => x.id === o.id) ?? o) } };
};
/** Le bloc « Attendu, pas reconnu » du rapport : les lignes qui nomment une date attendue. */
const rapport = (l: Ledger, today = LU) =>
  JSON.stringify(REPORT_OFFER.patterns.filter((p) => !patternRequiresScope(p)).flatMap((p) => readReport(l, p, today).blocks).filter((b) => JSON.stringify(b).includes('"expectedDate"')));

describe('[niveau 2] #836 · A, le paiement en retard', () => {
  it('1, 2. un seul message, avec deux réponses ; « non reçu » se tait aussi au Bilan, et le rapport le lit toujours', () => {
    const l = cantine();
    const avant = structuredClone(l);
    expect(dits(l)).toEqual(['flowAdjustment 2026-01-05']);
    const [a] = readAlerts(l, { today: LU }, ['flowAdjustment']) as any[];
    expect(a.message).toMatch(/a été constaté à 60,00\s€ le 15 janv\. 2026/);
    expect(a.message).toContain('rapprochez cette opération cette fois seulement');
    expect(a.options.map((o: any) => o.gesture)).toEqual(['accept', 'once']);
    expect(a.options[1].label).toBe('Rapprocher cette fois seulement');
    expect(situation(l).missing).toEqual([]);
    expect(statut(l)).toBe('nonRecue');
    expect(rapport(l)).toContain('"expectedDate":"2026-01-05"');
    expect(missingFlowAlerts(l, LU, '2026-01-01').map((m) => m.expectedDate)).toEqual(['2026-01-05']);
    expect(l).toEqual(avant);
  });

  it('2, 7. « cette fois seulement » : rapprochée, « ponctuelle », le flux et les soldes intacts, plus aucun message ; défaite, le manque revient', () => {
    const l = cantine();
    const { w, apres } = uneFois(l);
    expect([w.flows, w.needs ?? []]).toEqual([[], []]);
    expect(w.operations).toMatchObject([{ id: 'o0', plannedFlowId: 'f', plannedDate: '2026-01-05', oneOff: true, amount: -euros(60), date: '2026-01-15' }]);
    expect(soldes(apres)).toEqual(soldes(l));
    expect([dits(apres), situation(apres).missing, situation(apres).toConfirm]).toEqual([[], [], []]);
    expect(occurrenceAnswer(apres, 'f', '2026-01-05')).toMatchObject({ gesture: 'resumed' });
    const defaite = applyPatchToLedger(apres, undoResumption(apres, 'o0'));
    expect(dits(defaite)).toContain('missingFlow 2026-01-05');
    expect(situation(defaite).missing.map((m) => m.expectedDate)).toEqual(['2026-01-05']);
  });

  it('2. après la correction de la date, plus aucun message', () => {
    const l = cantine();
    const w = acceptAdjustment(l, LU, { kind: 'flowAdjustment', flowId: 'f' }) as { operations: Operation[]; flows: Ledger['plannedFlows'] };
    const flows = [...l.plannedFlows.map((f) => w.flows.find((x) => x.id === f.id) ?? f), ...w.flows.filter((x) => !l.plannedFlows.some((f) => f.id === x.id))];
    const apres = { ...l, operations: w.operations, plannedFlows: flows };
    expect([dits(apres), situation(apres).missing]).toEqual([[], []]);
  });

  it.each([
    ['une opération déjà « ponctuelle »', () => { const l = cantine(); l.operations[0]!.oneOff = true; return l; }],
    ['un flux à arrêter, où rien n’est arrivé', () => base({}, [['2026-01-20', -12, 'ACHAT']])],
  ])('3. %s : « non reçu » se dit comme avant, et une seule fois', (_, faire) => {
    const l = faire();
    expect(dits(l).filter((x) => x.startsWith('missingFlow'))).toEqual(['missingFlow 2026-01-05']);
    expect(situation(l).missing.map((m) => m.expectedDate)).toEqual(['2026-01-05']);
  });

  it.each([
    ['deux opérations possibles', () => base({}, [['2026-01-15', -60, 'PRLV CANTINE'], ['2026-01-20', -60, 'PRLV CANTINE BIS']])],
    ['un autre montant', () => base({}, [['2026-01-15', -90, 'PRLV CANTINE']])],
  ])('3, amendé par #951. %s : l’opération arrivée hors de la fenêtre se dit, à la place de « non reçu »', (_, faire) => {
    const l = faire();
    expect(dits(l)).toEqual(['outsideWindow 2026-01-05']);
    expect(situation(l).missing).toEqual([]);
  });

  it('3, amendé par #951. deux retards sur deux mois de suite : chacun se dit payé hors de la fenêtre', () => {
    const l = base({}, [['2026-01-15', -60, 'PRLV CANTINE'], ['2026-02-15', -60, 'PRLV CANTINE']]);
    expect(dits(l, '2026-02-28')).toEqual(['outsideWindow 2026-01-05', 'outsideWindow 2026-02-05']);
  });

  it('3, amendé par #951. opération d’avant la fenêtre et manque plus ancien : elle paie l’ancien, et le dernier se dit « non reçu », sans « cette fois seulement »', () => {
    const l = base({}, [['2026-01-15', -60, 'PRLV CANTINE'], ['2026-02-27', -1, 'ACHAT']]);
    expect(dits(l, '2026-02-28')).toEqual(['flowAdjustment 2026-02-05', 'missingFlow 2026-02-05', 'outsideWindow 2026-01-05']);
    const ajustements = readAlerts(l, { today: '2026-02-28' }, ['flowAdjustment']) as any[];
    expect(ajustements.map((a) => a.options.map((o: any) => o.gesture))).toEqual([['accept']]);
  });

  it('3. une occurrence qui n’est pas la dernière se dit « non reçue »', () => {
    const l = base({}, [['2026-02-15', -60, 'PRLV CANTINE'], ['2026-02-27', -1, 'ACHAT']]);
    expect(dits(l, '2026-02-28')).toEqual(['flowAdjustment 2026-02-05', 'missingFlow 2026-01-05']);
  });
});

describe('[niveau 2] #836 · B, la proposition non acceptée', () => {
  it('4, 5, 7. la proposition dit le manque ; le Bilan la montre « à confirmer » ; l’état, les soldes et le rapport ne changent pas', () => {
    const l = garage();
    const avant = structuredClone(l);
    const [p, ...reste] = proposition(l);
    expect(reste).toEqual([]);
    expect(p!.windowEnd).toBe('2026-01-15');
    expect(p!.message).toContain('Si cette opération n’est pas la bonne, « Location du garage » du 10 janv. 2026 n’est pas reçu : sa fenêtre s’est close le 15 janv. 2026.');
    const s = situation(l);
    expect(s.missing).toEqual([]);
    expect(s.toConfirm).toMatchObject([{ flowId: 'f', expectedDate: '2026-01-10', amount: euros(700), windowEnd: '2026-01-15', proposals: [{ operationId: 'o0', operationDate: '2026-01-11', operationAmount: euros(720), operationLabel: 'VIREMENT AMIE PARTAGE DE FRAIS' }] }]);
    expect(statut(l)).toBe('aConfirmer');
    expect(rapport(l)).not.toContain('"expectedDate":"2026-01-10"');
    expect(l).toEqual(avant);
  });

  it('4. fenêtre encore ouverte, ou compte non connu au-delà : la proposition ne dit pas de manque', () => {
    const l = base(GARAGE, [VIREMENT]);
    expect(proposition(l)[0]!.message).not.toContain('n’est pas reçu');
    expect(situation(l).toConfirm).toEqual([]);
  });

  it('6. confirmée, elle ne se signale plus ; classée ailleurs, l’occurrence se dit « non reçue »', () => {
    const l = garage();
    const confirme = applyPatchToLedger(l, applyMatch(l, situation(l).toConfirm[0]!.proposals[0]!));
    expect([dits(confirme), situation(confirme).toConfirm, situation(confirme).missing]).toEqual([[], [], []]);
    l.categories.push({ id: 'c', name: 'Remboursements', nature: 'income' } as never);
    l.subOperations.push({ id: 's', operationId: 'o0', categoryId: 'c', share: { kind: 'variable' } } as never);
    l.operations[0]!.state = 'locked';
    l.operations[0]!.oneOff = true;
    expect([proposition(l), situation(l).toConfirm]).toEqual([[], []]);
    expect(situation(l).missing.map((m) => m.expectedDate)).toEqual(['2026-01-10']);
  });

  it('5. ce qu’une correction du flux nomme déjà n’est pas répété au Bilan', () => {
    const l = base({}, [['2026-01-06', -80, 'PRLV CANTINE'], ['2026-01-31', -1, 'ACHAT']]);
    expect(dits(l)).toEqual(['flowAdjustment 2026-01-05', 'matchProposal 2026-01-05']);
    expect([situation(l).toConfirm, situation(l).missing]).toEqual([[], []]);
  });

  it('8. rien avant l’ouverture du compte', () => {
    const l = garage();
    l.accounts[0]!.openingDate = '2026-01-11';
    expect(situation(l).toConfirm).toEqual([]);
    expect(situation(l).missing).toEqual([]);
    expect(proposition(l)[0]!.message).not.toContain('n’est pas reçu');
  });
});

async function fichier(l: Ledger) {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-836' });
  for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
  const cwd = mkdtempSync(join(tmpdir(), 'tirelire-836-'));
  writeFileSync(join(cwd, 'b.sqlite'), store.export());
  const relu = store.load();
  store.close();
  return { cwd, relu };
}
async function jouer(cwd: string, ...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer([...args, '--date', LU], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  expect(code, erreur).toBe(0);
  return JSON.parse(sortie) as Record<string, any>;
}

describe('[niveau 2] #836 · 9, I12, la ligne de commande', () => {
  it('les mêmes messages qu’à l’écran, pour le paiement en retard et pour la proposition', async () => {
    for (const l of [cantine(), garage()]) {
      const { cwd, relu } = await fichier(l);
      const genres = ['missingFlow', 'flowAdjustment', 'matchProposal'] as const;
      const a = await jouer(cwd, 'alertes', 'b.sqlite', '--genres', genres.join(','));
      expect(a.alerts.map((x: any) => x.message)).toEqual(readAlerts(relu, { today: LU }, [...genres]).map((x) => x.message));
      const s = await jouer(cwd, 'situation', 'b.sqlite');
      expect([s.missing, s.toConfirm]).toMatchObject(JSON.parse(JSON.stringify([situation(relu).missing, situation(relu).toConfirm])));
      expect([s.missing.length, s.toConfirm.length]).toEqual([situation(relu).missing.length, situation(relu).toConfirm.length]);
    }
  });

  it('« une-fois » se propose puis s’écrit ; et les gestes sur l’occurrence non reçue marchent encore avant', async () => {
    const { cwd } = await fichier(cantine());
    const g = await jouer(cwd, 'attendu-non-recu', 'b.sqlite', '--flux', 'f', '--occurrence', '2026-01-05');
    expect(g.missing).toMatchObject({ flowId: 'f', expectedDate: '2026-01-05' });
    expect(g.offered).toHaveLength(1);
    const args = ['repondre-proposition', 'b.sqlite', '--proposition', 'flowAdjustment:f', '--reponse', 'une-fois'];
    const p = await jouer(cwd, ...args);
    expect((await jouer(cwd, 'alertes', 'b.sqlite', '--genres', 'flowAdjustment')).alerts).toHaveLength(1);
    await jouer(cwd, ...args, '--valider', p.proposal);
    expect((await jouer(cwd, 'alertes', 'b.sqlite', '--genres', 'flowAdjustment,missingFlow')).alerts).toEqual([]);
  });
});
