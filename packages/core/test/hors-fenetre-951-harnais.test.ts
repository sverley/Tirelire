/**
 * Harnais d'audit de #951 : une opération arrivée hors de la fenêtre ne se redit pas « non reçue » (A) ; l'opération d'un
 * autre flux ne passe pas devant (B, #952). Les tests du codeur, repris et complétés par l'auditeur. Des cas fautifs et
 * limites, sur des données inventées (D84, D108). L'écran : `apps/web/test/hors-fenetre-951-ecran-harnais.test.ts`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, REPORT_OFFER, accountBalance, answerAdjustment, applyMatch, applyPatchToLedger, budgetPeriodContaining, emptyLedger, euros,
  flowOccurrences, missingFlowAlerts, missingFlows, notReceivedFlows, occurrenceProposals, offeredOperations, patternRequiresScope, proposeMatches,
  readAlerts, readReport, readSituation, recentOrderOccurrences, resumeOccurrence, resumeOccurrenceOnce,
  type Ledger, type Operation, type OutsideWindowAlert, type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
type Ligne = [date: string, montant: number, libellé: string, plus?: Partial<Operation> | undefined];

const flux = (f: Partial<PlannedFlow>): PlannedFlow =>
  ({ id: 'f', name: 'Cantine', kind: 'fixedCharge', accountId: 'acc-principal', amount: -euros(60), amountTolerance: { pct: 30 }, dateWindowDays: 5, labelPattern: 'CANTINE', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' }, ...f }) as PlannedFlow;
function base(flows: PlannedFlow[], ops: Ligne[]): Ledger {
  const l = emptyLedger();
  l.settings.periodStartDay = 1;
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal' } as never);
  l.plannedFlows.push(...flows);
  ops.forEach(([date, amount, label, plus], i) => l.operations.push({ id: `o${i}`, accountId: 'acc-principal', date, amount: euros(amount), label, normalizedLabel: label, origin: 'imported', state: 'untreated', ...plus } as Operation));
  return l;
}
const GENRES = ['missingFlow', 'outsideWindow', 'flowAdjustment', 'matchProposal'] as const;
const dits = (l: Ledger, today: string) => (readAlerts(l, { today }, [...GENRES]) as any[]).map((a) => `${a.code} ${a.occurrenceDate ?? a.expectedDate}`).sort();
const horsFenetre = (l: Ledger, today: string) => readAlerts(l, { today }, ['outsideWindow']) as OutsideWindowAlert[];
const situation = (l: Ledger, today: string) => readSituation(l, budgetPeriodContaining(today, 1), today);
const FIN_OCT = '2026-10-31';
const FIN_NOV = '2026-11-30';
/** « Cantine » d'octobre payée le 15, novembre payé le 5 et rapproché, un relevé qui va jusqu'à la fin de chaque mois. */
function cantine(montant = -60, avecNovembre = true, plus?: Partial<Operation>): Ledger {
  const l = base([flux({})], [['2026-10-15', montant, 'PRLV CANTINE', plus], [FIN_OCT, -1, 'ACHAT'], ...(avecNovembre ? [['2026-11-05', -60, 'PRLV CANTINE'] as Ligne, [FIN_NOV, -1, 'ACHAT'] as Ligne] : [])]);
  return avecNovembre ? applyPatchToLedger(l, resumeOccurrence(l, 'o2', 'f', '2026-11-05')) : l;
}
const net = (s: string) => s.replace(/\s/g, ' ');

describe('[niveau 2] #951 · A, une opération arrivée hors de la fenêtre', () => {
  it('3. au 31 octobre, la proposition de #836 parle seule', () => {
    const l = cantine(-60, false);
    expect(dits(l, FIN_OCT)).toEqual(['flowAdjustment 2026-10-05']);
    expect((readAlerts(l, { today: FIN_OCT }, ['flowAdjustment']) as any[])[0].options.map((o: any) => o.gesture)).toEqual(['accept', 'once']);
    expect(missingFlows(l, '2026-10-01', FIN_OCT)).toEqual([]);
  });

  it('1, 3. au 30 novembre, octobre porte un seul message, qui nomme l’opération', () => {
    const l = cantine();
    expect(dits(l, FIN_NOV)).toEqual(['outsideWindow 2026-10-05']);
    const [a] = horsFenetre(l, FIN_NOV);
    expect(net(a!.message)).toBe('« Cantine », attendu le 5 oct. 2026 pour −60,00 € : une opération est arrivée hors de la fenêtre, « PRLV CANTINE » le 15 oct. 2026, de −60,00 €. Si c’est elle, rapprochez-la cette fois seulement : le flux ne change pas.');
    expect(a!.options).toEqual([{ gesture: 'once', operationId: 'o0', label: 'Rapprocher cette fois seulement' }]);
    expect(situation(l, FIN_NOV).missing).toEqual([]);
    expect(situation(l, FIN_NOV).outsideWindow).toEqual([a]);
  });

  it('1, 3. hors de la tolérance : même message aux deux dates, avec l’écart', () => {
    for (const [l, le] of [[cantine(-40.8, false), FIN_OCT], [cantine(-40.8), FIN_NOV]] as const) {
      expect(dits(l, le)).toEqual(['outsideWindow 2026-10-05']);
      expect(net(horsFenetre(l, le)[0]!.message)).toContain('de −40,80 € (19,20 € de moins que prévu)');
      expect(horsFenetre(l, le)[0]!.operations[0]!.gap).toBe(euros(19.2));
    }
  });

  it('2. le geste rapproche, marque « ponctuelle », laisse le flux, et plus rien ne se dit', () => {
    for (const montant of [-60, -40.8]) {
      const l = cantine(montant);
      const p = resumeOccurrenceOnce(l, 'o0', 'f', '2026-10-05');
      expect(p.operations).toMatchObject([{ id: 'o0', plannedFlowId: 'f', plannedDate: '2026-10-05', oneOff: true, state: 'locked', amount: euros(montant) }]);
      const apres = applyPatchToLedger(l, p);
      expect(apres.plannedFlows).toEqual(l.plannedFlows);
      expect(dits(apres, FIN_NOV)).toEqual([]);
      expect(accountBalance(apres.accounts[0]!, apres, FIN_NOV)).toEqual(accountBalance(l.accounts[0]!, l, FIN_NOV));
    }
  });

  it('1, 2. plusieurs opérations répondent : toutes nommées, la plus proche d’abord, et chaque geste dit laquelle', () => {
    const l = base([flux({})], [['2026-10-18', -60, 'CANTINE B'], ['2026-10-12', -60, 'CANTINE A'], [FIN_OCT, -1, 'ACHAT']]);
    const [a, ...reste] = horsFenetre(l, FIN_OCT);
    expect(reste).toEqual([]);
    expect(dits(l, FIN_OCT)).toEqual(['outsideWindow 2026-10-05']);
    expect(a!.operations.map((o) => [o.operationId, o.days])).toEqual([['o1', 7], ['o0', 13]]);
    expect(a!.options.map((o) => o.label)).toEqual(['Rapprocher « CANTINE A » du 12 oct. 2026 cette fois seulement', 'Rapprocher « CANTINE B » du 18 oct. 2026 cette fois seulement']);
  });

  it('4. le 5 janvier payé le 15, rien en février : février « non reçu », janvier hors de la fenêtre', () => {
    const l = base([flux({ periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' } })], [['2026-01-15', -60, 'PRLV CANTINE'], ['2026-02-28', -1, 'ACHAT']]);
    expect(dits(l, '2026-02-28').filter((x) => !x.startsWith('flowAdj'))).toEqual(['missingFlow 2026-02-05', 'outsideWindow 2026-01-05']);
    expect(missingFlows(l, '2026-01-01', '2026-02-28').map((m) => m.expectedDate)).toEqual(['2026-02-05']);
  });

  it('1. plus proche de la dernière occurrence, avec un manque plus ancien : la proposition parle seule, avec ses deux réponses', () => {
    const l = base([flux({})], [['2026-10-25', -60, 'PRLV CANTINE'], [FIN_NOV, -1, 'ACHAT']]);
    expect(dits(l, FIN_NOV)).toEqual(['flowAdjustment 2026-11-05', 'missingFlow 2026-10-05']);
    expect((readAlerts(l, { today: FIN_NOV }, ['flowAdjustment']) as any[])[0].options.map((o: any) => o.gesture)).toEqual(['accept', 'once']);
    const w = answerAdjustment(l, FIN_NOV, 'flowAdjustment:f', 'once').write as { operations: Operation[] };
    expect(w.operations).toMatchObject([{ id: 'o0', plannedDate: '2026-11-05', oneOff: true }]);
  });

  it.each<[string, () => Ledger]>([
    ['un libellé que le motif ne reconnaît pas', () => { const l = cantine(); l.operations[0]!.label = l.operations[0]!.normalizedLabel = 'PRLV PISCINE'; return l; }],
    ['une opération « ponctuelle »', () => cantine(-60, true, { oneOff: true })],
    ['une opération verrouillée', () => cantine(-60, true, { state: 'locked' })],
    ['une saisie', () => cantine(-60, true, { origin: 'manual' })],
    ['un crédit', () => cantine(60)],
    ['à seize jours', () => cantine(-60, true, { date: '2026-10-21' })],
    ['un flux sans motif', () => { const l = cantine(); l.plannedFlows[0]!.labelPattern = ''; return l; }],
    ['sur un autre compte', () => { const l = cantine(); l.accounts.push({ id: 'b', name: 'B', kind: 'courant' } as never); l.operations[0]!.accountId = 'b'; return l; }],
    ['une opération qui se propose à un autre flux', () => { const l = cantine(); l.plannedFlows.push(flux({ id: 'g', name: 'Goûter', labelPattern: '', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-15' }, activeTo: '2026-10-20' })); return l; }],
    ['une opération d’un autre flux, qui se propose à la saisie qui le corrige', () => { const l = cantine(); l.plannedFlows.push(flux({ id: 'g', name: 'Goûter', labelPattern: '', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-15' }, activeTo: '2026-10-20' })); l.operations.push({ ...l.operations[0]!, id: 's', origin: 'manual', state: 'locked', label: 'Saisie', plannedFlowId: 'g', plannedDate: '2026-10-15' }); return l; }],
  ])('5. %s ne répond pas : octobre se dit « non reçu »', (_, faire) => {
    const l = faire();
    expect(horsFenetre(l, FIN_NOV)).toEqual([]);
    expect(dits(l, FIN_NOV)).toContain('missingFlow 2026-10-05');
  });

  it('5. une opération d’après la date de lecture ne répond pas encore ; à quinze jours, elle répond', () => {
    const l = cantine(-40.8, true, { date: '2026-10-20' });
    expect(dits(l, '2026-10-19')).not.toContain('outsideWindow 2026-10-05');
    expect(dits(l, '2026-10-20')).toEqual(['outsideWindow 2026-10-05']);
  });

  it('1. quelle que soit la date de lecture ensuite, un revenu comme une charge : jamais « non reçu »', () => {
    const l = cantine();
    for (const [i, mois] of (['2026-12', '2027-01'] as const).entries()) {
      l.operations.push({ ...l.operations[2]!, id: `p${i}`, date: `${mois}-05`, plannedDate: `${mois}-05` }, { ...l.operations[1]!, id: `a${i}`, date: `${mois}-28` });
      const lus = horsFenetre(l, `${mois}-28`).map((a) => a.expectedDate);
      expect(dits(l, `${mois}-28`).filter((x) => x.startsWith('missingFlow'))).toEqual([]);
      // Tant que les alertes remontent jusqu'à octobre, il porte son message.
      if (mois === '2026-12') expect(lus).toEqual(['2026-10-05']);
    }
    const loyer = base([flux({ name: 'Loyer', kind: 'income', amount: euros(500), labelPattern: 'LOYER' })], [['2026-10-15', 500, 'VIR LOYER'], [FIN_OCT, -1, 'ACHAT'], ['2026-11-05', 500, 'VIR LOYER', { plannedFlowId: 'f', plannedDate: '2026-11-05', state: 'reconciled' }], [FIN_NOV, -1, 'ACHAT']]);
    expect(dits(loyer, FIN_NOV)).toEqual(['outsideWindow 2026-10-05']);
  });

  it('5. une seule opération pour deux manques : une fois reprise, l’autre se dit « non reçue »', () => {
    // À égale distance (quinze jours) du 1er septembre et du 1er octobre : elle répond aux deux, mais n'en paie qu'un.
    const l = base([flux({ periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' } })], [['2026-09-16', -60, 'PRLV CANTINE'], ['2026-10-20', -1, 'ACHAT']]);
    expect(missingFlows(l, '2026-09-01', '2026-10-20')).toEqual([]);
    const apres = applyPatchToLedger(l, resumeOccurrenceOnce(l, 'o0', 'f', '2026-09-01'));
    expect(missingFlows(apres, '2026-09-01', '2026-10-20').map((m) => m.expectedDate)).toEqual(['2026-10-01']);
    expect(horsFenetre(apres, '2026-10-20')).toEqual([]);
  });

  it('6. rien ne se propose, aucun état, solde ni bloc du rapport ne change ; lire n’écrit rien', () => {
    const l = cantine();
    const avant = structuredClone(l);
    const temoin = cantine(-60, true, { oneOff: true });
    const rapport = (x: Ledger) => JSON.stringify(REPORT_OFFER.patterns.filter((p) => !patternRequiresScope(p)).flatMap((p) => readReport(x, p, FIN_NOV).blocks).filter((b) => b.block === 'missingFlows'));
    expect(flowOccurrences(l, l.plannedFlows[0]!, '2026-10-01', FIN_NOV, FIN_NOV).map((o) => o.status)).toEqual(['nonRecue', 'pointee']);
    expect(situation(l, FIN_NOV).toConfirm).toEqual([]);
    expect(situation(l, FIN_NOV).forecast).toEqual(situation(temoin, FIN_NOV).forecast);
    expect(rapport(l)).toContain('"expectedDate":"2026-10-05"');
    expect(rapport(l)).toBe(rapport(temoin));
    expect(missingFlowAlerts(l, FIN_NOV, '2026-11-01').map((m) => m.expectedDate)).toEqual(['2026-10-05']);
    expect(notReceivedFlows(l, '2026-10-01', FIN_NOV)).toHaveLength(1);
    expect(l).toEqual(avant);
  });

  it('1. un ordre permanent : la ligne de ses occurrences le dit aussi, son état inchangé', () => {
    const l = base([flux({ kind: 'transfer', name: 'Vers livret', counterpartAccountId: 'liv', labelPattern: 'VIR LIVRET' })], [['2026-10-15', -60, 'VIR LIVRET'], [FIN_OCT, -1, 'ACHAT']]);
    l.accounts.push({ id: 'liv', name: 'Livret', kind: 'epargne' } as never);
    l.tirelires.push({ id: 't', name: 'Projet', openingDate: '2026-10-01', openingBalances: [], placement: [{ accountId: 'liv', kind: 'remainder' }] } as never);
    const [o] = situation(l, FIN_OCT).plan.transfers.flatMap((t) => t.occurrences ?? []);
    expect(o).toMatchObject({ status: 'nonRecue', outsideWindow: [{ operationId: 'o0', days: 10 }] });
    expect(recentOrderOccurrences(l, l.plannedFlows[0]!, 'acc-principal', FIN_OCT)[0]).toMatchObject({ status: 'nonRecue', outsideWindow: [{ operationId: 'o0' }] });
  });
});

const GARAGE = flux({ id: 'garage', name: 'Garage', kind: 'income', amount: euros(700), amountTolerance: { pct: 10 }, labelPattern: '', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-07-05' } });
const PLATEFORME = flux({ id: 'plateforme', name: 'Plateforme', kind: 'income', amount: euros(500), amountTolerance: { pct: 10 }, labelPattern: 'PLATEFORME LOCATION', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-07-20' } });
const DURAND: Ligne = ['2026-07-01', 700, 'VIR DE M DURAND'];
const LOCATION: Ligne = ['2026-07-04', 680, 'VIR PLATEFORME LOCATION'];

describe('[niveau 2] #951 · B, l’opération d’un autre flux ne passe pas devant', () => {
  const options = (l: Ledger) => (occurrenceProposals(l).get('garage|2026-07-05') ?? []).map((p) => [p.operationId, p.retained, p.auto]);

  it('8, 9. le virement de 700 € est retenu et vient d’abord ; celui de la plateforme reste proposé, second', () => {
    const l = base([GARAGE, PLATEFORME], [DURAND, LOCATION]);
    expect(options(base([GARAGE], [DURAND, LOCATION]))).toEqual([['o1', true, false], ['o0', false, false]]);
    expect(options(l)).toEqual([['o0', true, false], ['o1', false, false]]);
    expect(proposeMatches(l, '2026-07-01', '2026-07-31').map((p) => p.operationId)).toEqual(['o0', 'o1']);
    expect(offeredOperations(l, 'garage', '2026-07-05').map((o) => o.operation.id)).toEqual(['o0', 'o1']);
    expect(readAlerts(l, { today: '2026-07-31' }, ['matchProposal'])).toHaveLength(2);
    const p = occurrenceProposals(l).get('garage|2026-07-05')![1]!;
    expect(applyPatchToLedger(l, applyMatch(l, p)).operations.find((o) => o.id === 'o1')).toMatchObject({ plannedFlowId: 'garage' });
  });

  it('9. seul, il se propose comme aujourd’hui ; tous reconnus ailleurs, la note décide', () => {
    expect(options(base([GARAGE, PLATEFORME], [LOCATION]))).toEqual([['o0', true, false]]);
    expect(options(base([GARAGE, PLATEFORME], [['2026-07-01', 700, 'VIR PLATEFORME LOCATION'], LOCATION]))).toEqual([['o1', true, false], ['o0', false, false]]);
  });

  it.each<[string, Partial<PlannedFlow>]>([
    ['supprimé', { deletedAt: '2026-07-01T00:00:00.000Z' }],
    ['d’un autre compte', { accountId: 'autre' }],
    ['de l’autre sens', { amount: -euros(500) }],
  ])('8. un autre flux %s ne change rien', (_, plus) => {
    expect(options(base([GARAGE, { ...PLATEFORME, ...plus }], [DURAND, LOCATION]))[0]![0]).toBe('o1');
  });
});

describe('[niveau 2] #951 · 7, la ligne de commande', () => {
  it('rend les mêmes messages, et reprend l’opération cette fois seulement', async () => {
    const l = cantine(-40.8);
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-951' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-951-'));
    writeFileSync(join(cwd, 'b.sqlite'), store.export());
    store.close();
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    const lire = () => jouer('alertes', 'b.sqlite', '--genres', GENRES.join(','), '--date', FIN_NOV);
    expect((await lire()).alerts.map((a: any) => a.message)).toEqual(readAlerts(l, { today: FIN_NOV }, [...GENRES]).map((a) => a.message));
    const s = await jouer('situation', 'b.sqlite', '--date', FIN_NOV);
    expect([s.missing, s.outsideWindow.map((m: any) => m.expectedDate)]).toEqual([[], ['2026-10-05']]);
    const args = ['reprendre-occurrence', 'b.sqlite', '--operation', 'o0', '--flux', 'f', '--occurrence', '2026-10-05', '--une-fois'];
    const p = await jouer(...args);
    expect((await lire()).alerts).toHaveLength(1);
    await jouer(...args, '--valider', p.proposal);
    expect((await lire()).alerts).toEqual([]);
    expect((await jouer('operation', 'b.sqlite', '--operation', 'o0')).operation).toMatchObject({ oneOff: true });
  });
});
