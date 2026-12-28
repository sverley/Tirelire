/**
 * Harnais d'audit de #549 — un attendu non reçu se résout d'un geste, au cœur et par la ligne de
 * commande (points 3, 5, 8, 10, 11, 13 et 15) ; à l'écran : `apps/web/test/attendus-gestes-549-ecran-harnais.test.ts`.
 * Tests du codeur, retenus et complétés. Point 8 au niveau 0 (un montant orphelin resterait sur l'autre
 * compte), points 10 et 11 au niveau 1 (I11, I12), les autres au niveau 2. Données inventées (D84, D89).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  accountBalance,
  addDays,
  alive,
  applyMatch,
  applyPatchToLedger,
  correctPlannedOperation,
  emptyLedger,
  euros,
  exampleLedger,
  hidePlannedOperation,
  normalizeLabel,
  proposeMatches,
  occurrenceAnswer,
  offeredFlows,
  offeredOperations,
  readAlerts,
  removeOperations,
  resumeOccurrence,
  withIdSource,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const CC = 'acc-principal';
const LIVRET = 'acc-livret';
const LECTURE = '2026-12-28';
const NOEL = '2026-12-25';

const op = (id: string, date: string, amount: number, plus: Partial<Operation> = {}): Operation => ({
  id, accountId: CC, origin: 'imported', date, label: id.toUpperCase(), normalizedLabel: normalizeLabel(id), amount, state: 'untreated', ...plus,
});
const salaire = (plus: Partial<PlannedFlow> = {}): PlannedFlow => ({
  id: 'f-salaire', name: 'Salaire', kind: 'income', amount: euros(2500), accountId: CC, labelPattern: 'PAIE', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-11-25' }, dateWindowDays: 2, ...plus,
});

function base(flows: PlannedFlow[], operations: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-10-31' });
  l.accounts.push({ id: LIVRET, name: 'Livret', kind: 'epargne', openingBalance: euros(500), openingDate: '2026-10-31' });
  l.plannedFlows.push(...flows);
  l.operations.push(...operations);
  return l;
}
/** L'exemple du point 3, sous un libellé que le motif du flux ne reconnaît pas (sinon, elle répondrait hors de la fenêtre, #951) : une paie du 19/12, un flux du 25, une dépense du 28 par laquelle le relevé dépasse la fenêtre. */
const paie = (plus: Operation[] = []) =>
  base([salaire({ labelPattern: 'SALAIRE' })], [op('paie-nov', '2026-11-25', euros(2500), { state: 'reconciled', plannedFlowId: 'f-salaire', plannedDate: '2026-11-25' }), op('paie', '2026-12-19', euros(2480)), op('courses', LECTURE, -euros(30)), ...plus]);

/** L'exemple de #539, point 5, ramené au 15/12 : −140,00 se propose pour deux flux, un seul la retient. */
function doute(): Ledger {
  const { action: _action, ...sansAction } = exampleLedger().plannedFlows.find((f) => f.id === 'flow-electricite')!;
  const second: PlannedFlow = { id: 'flux-135', name: 'Second', kind: 'fixedCharge', amount: -euros(135), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-15' }, dateWindowDays: 4, amountTolerance: { pct: 30 }, variable: true };
  return base(
    [{ ...sansAction, accountId: CC, activeFrom: '2026-12-01' }, second],
    [op('o140', '2026-12-15', -euros(140)), op('loin', '2026-12-22', -euros(151)), op('courses', LECTURE, -euros(30))],
  );
}
const virement = (): PlannedFlow => ({ id: 'f-vir', name: 'Virement Livret', kind: 'transfer', amount: -euros(100), accountId: CC, counterpartAccountId: LIVRET, periodicity: { interval: 1, unit: 'month', anchorDate: NOEL }, dateWindowDays: 2 });

const manquants = (l: Ledger) => readAlerts(l, { today: LECTURE }, ['missingFlow']);
const cles = (l: Ledger) => manquants(l).map((m) => [m.flowId, m.expectedDate]);
const offertes = (l: Ledger, f = 'f-salaire', d = NOEL) => offeredOperations(l, f, d).map((o) => o.operation.id);
const soldes = (l: Ledger) => [CC, LIVRET].map((id) => accountBalance(l.accounts.find((a) => a.id === id)!, l, LECTURE));

describe('[niveau 2] #549 · point 3 — les opérations offertes à un attendu non reçu', () => {
  it('la paie du 19/12 est offerte à l’occurrence du 25/12, non reçue au 28/12', () => {
    const l = paie();
    expect(cles(l)).toEqual([['f-salaire', NOEL]]);
    expect(offeredOperations(l, 'f-salaire', NOEL)).toEqual([{ operation: l.operations.find((o) => o.id === 'paie'), gap: -euros(20), days: 6 }]);
  });

  it('une opération qui se propose d’abord, puis les autres par écart de montant, puis de jours, puis par date', () => {
    const l = doute();
    // « loin » est plus près du montant (1,00) que l'opération proposée (10,00) : celle-ci vient d'abord quand même.
    expect(offertes(l, 'flow-electricite', '2026-12-15')).toEqual(['o140', 'loin', 'courses']);
    const o = offeredOperations(l, 'flow-electricite', '2026-12-15');
    expect(o.map((x) => !!x.proposal)).toEqual([true, false, false]);
    expect(o[0]!.proposal!.score).toBeGreaterThan(0);

    // Écarts de 20,00 de part et d'autre du montant : à égalité, les jours ; puis la plus ancienne.
    const t = paie([op('b-apres', '2026-12-28', euros(2520)), op('a-avant', '2026-12-22', euros(2480)), op('c-loin', '2026-12-01', euros(2500)), op('d-19', '2026-12-31', euros(2520))]);
    expect(offertes(t)).toEqual(['c-loin', 'a-avant', 'b-apres', 'paie', 'd-19']);
  });

  it('ni une opération qui reprend, ni une saisie, ni un autre compte, ni l’autre sens', () => {
    const l = paie([
      op('saisie', '2026-12-20', euros(2500), { origin: 'manual', state: 'locked' }),
      op('ailleurs', '2026-12-20', euros(2500), { accountId: LIVRET }),
      op('sens', '2026-12-20', -euros(2500)),
      op('reprend', '2026-12-20', euros(2500), { state: 'locked', resumedOperationId: 'saisie' }),
    ]);
    expect(offertes(l)).toEqual(['paie']);
  });

  it('le même choix que « Reprendre une occurrence », lu dans l’autre sens, autour d’occurrences libres et reprises', () => {
    const jours = Array.from({ length: 24 }, (_, i) => op(`j-${String(i).padStart(2, '0')}`, addDays('2026-09-01', i * 7), euros(2000 + i)));
    const l = base([salaire({ periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-25' }, activeTo: '2027-01-31' })], [
      ...jours, op('oct', '2026-10-25', euros(2500), { state: 'locked', plannedFlowId: 'f-salaire', plannedDate: '2026-10-25' }),
    ]);
    for (const d of ['2026-09-25', '2026-11-25', NOEL, '2027-01-25']) {
      const inverse = l.operations.filter((o) => offeredFlows(l, o.id).some((f) => f.occurrences.some((x) => x.date === d))).map((o) => o.id);
      expect(inverse.length).toBeGreaterThan(0);
      expect([...offertes(l, 'f-salaire', d)].sort(), d).toEqual(inverse.sort());
    }
    // Reprise, ou qui n'en est pas une : rien ne s'offre.
    expect(offertes(l, 'f-salaire', '2026-10-25')).toEqual([]);
    expect(offertes(l, 'f-salaire', '2026-12-24')).toEqual([]);
  });
});

describe('[niveau 2] #549 · point 5 — la saisie d’un attendu, reprise ensuite par le relevé', () => {
  it('une opération importée après la saisie se propose pour la reprendre, comme aujourd’hui', () => {
    const l = base([salaire({ periodicity: { interval: 1, unit: 'month', anchorDate: NOEL } })], [op('courses', LECTURE, -euros(30))]);
    const patch = correctPlannedOperation(l, 'f-salaire', NOEL, euros(2400), '2026-12-26');
    const saisi = applyPatchToLedger(l, patch);
    const apres = { ...saisi, operations: [...saisi.operations, op('paie', '2026-12-26', euros(2400))] };
    expect(proposeMatches(apres, '2026-12-01', '2026-12-31').map((m) => [m.operationId, m.flowId, m.resumedOperationId])).toEqual([['paie', 'f-salaire', patch.operations[0]!.id]]);
    expect(cles(apres)).toEqual([]);
  });
});

describe('[niveau 1] #549 · point 10 — l’alerte rend les options d’un attendu', () => {
  it('l’occurrence non retenue rend l’opération de −140,00 avec sa note ; sans proposition, rien de plus', () => {
    const [m, ...reste] = manquants(doute());
    expect(reste).toEqual([]);
    expect(m!.flowId).toBe('flow-electricite');
    expect(m!.proposals!.map((p) => [p.operationId, p.operationAmount, p.operationLabel, p.score > 0])).toEqual([['o140', -euros(140), 'O140', true]]);
    expect(m!.message).toContain('1 opération se propose encore pour lui.');
    const sans = manquants(paie())[0]!;
    expect('proposals' in sans).toBe(false);
    expect(sans.message).toMatch(/s’est close le [^.]*\.? ?2026\.$/);
  });
});

describe('[niveau 0] #549 · point 8 — « Supprimer » un virement saisi qui corrige une opération prévue', () => {
  const depart = () => base([virement()], [op('courses', LECTURE, -euros(30))]);

  it.each([0, 1])('par son côté %i : les deux sont retirés, l’occurrence redevient non reçue, les soldes sont ceux d’avant', (cote) => {
    const l = depart();
    expect(cles(l)).toEqual([['f-vir', NOEL]]);
    const patch = correctPlannedOperation(l, 'f-vir', NOEL, -euros(90), NOEL);
    const saisi = applyPatchToLedger(l, patch);
    expect(cles(saisi)).toEqual([]);
    expect(soldes(saisi)).not.toEqual(soldes(l));
    const { ecriture } = removeOperations(saisi, [patch.operations[cote]!.id], false);
    const partis = new Set(ecriture!.removedOperations);
    expect(partis.size).toBe(2);
    const apres = { ...applyPatchToLedger(saisi, ecriture!), operations: saisi.operations.filter((o) => !partis.has(o.id)) };
    expect(cles(apres)).toEqual([['f-vir', NOEL]]);
    expect(soldes(apres)).toEqual(soldes(l));
  });

  it('une paire de deux opérations importées : l’autre côté est libéré, comme aujourd’hui', () => {
    const l = base([], [
      op('debit', '2026-12-10', -euros(50), { state: 'locked', transferAccountId: LIVRET, transferOperationId: 'credit' }),
      op('credit', '2026-12-10', euros(50), { state: 'locked', accountId: LIVRET, transferAccountId: CC, transferOperationId: 'debit' }),
    ]);
    const { ecriture } = removeOperations(l, ['debit'], false);
    expect(ecriture!.removedOperations).toEqual(['debit']);
    expect(ecriture!.operations.map((o) => [o.id, o.transferOperationId, o.transferAccountId])).toEqual([['credit', undefined, undefined]]);
  });
});

// ── La ligne de commande ──────────────────────────────────────────────────────────────────────

const SQL = await initSqlJs();
async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function fichier(l: Ledger) {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const [k, v] of Object.entries(l.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
  const d = mkdtempSync(join(tmpdir(), 'attendus-549-'));
  writeFileSync(join(d, 'b.sqlite'), store.export());
  store.close();
  const lancer = (nom: string, ...args: string[]) => jouer([nom, 'b.sqlite', '--date', LECTURE, ...args], d);
  return {
    lire: async (nom: string, ...args: string[]) => {
      const r = await lancer(nom, ...args);
      expect(r.code, r.erreur).toBe(0);
      return r.json();
    },
    refuse: async (nom: string, ...args: string[]) => {
      const avant = readFileSync(join(d, 'b.sqlite'));
      const r = await lancer(nom, ...args);
      expect(r.code).toBe(1);
      expect(readFileSync(join(d, 'b.sqlite')).equals(avant)).toBe(true);
      return r.erreur;
    },
    ecrire: async (nom: string, ...args: string[]) => {
      const p = await lancer(nom, ...args);
      expect(p.code, p.erreur).toBe(0);
      const r = await lancer(nom, ...args, '--valider', p.json()['proposal']);
      expect(r.code, r.erreur).toBe(0);
      return r.json();
    },
    grandLivre: async () => {
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(d, 'b.sqlite'))) });
      const l = s.load();
      s.close();
      return l;
    },
  };
}
type F = Awaited<ReturnType<typeof fichier>>;
const attendus = async (f: F) => (await f.lire('alertes', '--genres', 'missingFlow'))['alerts'].map((m: any) => [m.flowId, m.expectedDate]);
const vivantes = (l: Ledger) => alive(l.operations).map(({ id, transferOperationId, ...o }) => ({ ...o, apparie: !!transferOperationId })).sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
/** Ce que l'écran écrit, joué au cœur sur le même grand livre. */
const attendu = (l: Ledger, patch: (l: Ledger) => Parameters<typeof applyPatchToLedger>[1]) => vivantes(applyPatchToLedger(l, withIdSource(() => Math.random().toString(36), () => patch(l))));

describe('[niveau 1] #549 · points 11 et 15 — par la ligne de commande', () => {
  const NOMME = ['--flux', 'f-salaire', '--occurrence', NOEL];

  it('la lecture rend les opérations offertes, dans leur ordre, avec l’écart et si elles se proposent', async () => {
    const f = await fichier(paie());
    const d = await f.lire('attendu-non-recu', ...NOMME);
    expect(d['missing'].expectedDate).toBe(NOEL);
    expect(d['offered'].map((o: any) => [o.operationId, o.date, o.label, o.amount, o.gap, o.proposed, o.command])).toEqual([['paie', '2026-12-19', 'PAIE', euros(2480), -euros(20), false, 'reprendre-occurrence']]);
    const g = await fichier(doute());
    const e = await g.lire('attendu-non-recu', '--flux', 'flow-electricite', '--occurrence', '2026-12-15');
    expect(e['offered'].map((o: any) => [o.operationId, o.proposed, o.command])).toEqual([['o140', true, 'accepter-reprise'], ['loin', false, 'reprendre-occurrence'], ['courses', false, 'reprendre-occurrence']]);
    expect((await g.lire('situation'))['missing'][0].proposals.map((p: any) => p.operationId)).toEqual(['o140']);
    expect(await f.refuse('attendu-non-recu', '--flux', 'f-salaire', '--occurrence', '2027-01-25')).toContain('n’est pas un attendu non reçu');
  });

  it('reprendre une opération offerte, puis défaire la reprise', async () => {
    const f = await fichier(paie());
    const l = await f.grandLivre();
    await f.ecrire('reprendre-occurrence', '--operation', 'paie', ...NOMME);
    expect(vivantes(await f.grandLivre())).toEqual(attendu(l, (x) => resumeOccurrence(x, 'paie', 'f-salaire', NOEL)));
    expect(await attendus(f)).toEqual([]);
    expect((await f.lire('attendu-non-recu', ...NOMME))['answer']).toMatchObject({ gesture: 'resumed', operation: { operationId: 'paie' }, undo: 'defaire-reprise' });
    await f.ecrire('defaire-reprise', '--operation', 'paie');
    expect(await attendus(f)).toEqual([['f-salaire', NOEL]]);
    expect((await f.grandLivre()).operations.find((o) => o.id === 'paie')!.state).toBe('locked');
  });

  it('reprendre une opération qui se propose, puis défaire la reprise', async () => {
    const f = await fichier(doute());
    const l = await f.grandLivre();
    await f.ecrire('accepter-reprise', '--operation', 'o140', '--flux', 'flow-electricite', '--occurrence', '2026-12-15');
    expect(vivantes(await f.grandLivre())).toEqual(attendu(l, (x) => applyMatch(x, offeredOperations(x, 'flow-electricite', '2026-12-15')[0]!.proposal!)));
    expect(await attendus(f)).toEqual([['flux-135', '2026-12-15']]);
    await f.ecrire('defaire-reprise', '--operation', 'o140');
    expect(await attendus(f)).toEqual([['flow-electricite', '2026-12-15']]);
  });

  it('saisir, avec les refus du panneau, puis retirer la saisie datée au plus tard de la date de lecture', async () => {
    const f = await fichier(paie());
    const l = await f.grandLivre();
    expect(await f.refuse('corriger-prevue', ...NOMME, '--montant', '-5')).toContain('Montant invalide');
    expect(await f.refuse('corriger-prevue', ...NOMME, '--montant', '5', '--jour', 'aucune')).toContain('La date est obligatoire');
    await f.ecrire('corriger-prevue', ...NOMME, '--montant', '240000', '--jour', '2026-12-26');
    const fait = await f.grandLivre();
    expect(vivantes(fait)).toEqual(attendu(l, (x) => correctPlannedOperation(x, 'f-salaire', NOEL, 240000, '2026-12-26')));
    expect(await attendus(f)).toEqual([]);
    expect(await f.refuse('corriger-prevue', ...NOMME, '--montant', '1')).toContain('Rien n’a été écrit');
    await f.ecrire('retirer-correction', '--operation', occurrenceAnswer(fait, 'f-salaire', NOEL)!.operation.id);
    expect(await attendus(f)).toEqual([['f-salaire', NOEL]]);
    expect(await f.refuse('retirer-correction', '--operation', 'paie')).toContain('Rien n’a été écrit');
  });

  it('dire qu’il n’aura pas lieu, puis rétablir', async () => {
    const f = await fichier(paie());
    const l = await f.grandLivre();
    await f.ecrire('corriger-prevue', ...NOMME, '--masquer');
    expect(vivantes(await f.grandLivre())).toEqual(attendu(l, (x) => hidePlannedOperation(x, 'f-salaire', NOEL).patch));
    expect(await attendus(f)).toEqual([]);
    const lu = (await f.lire('attendu-non-recu', ...NOMME))['answer'];
    expect(lu).toMatchObject({ gesture: 'hidden', undo: 'retirer-correction' });
    await f.ecrire('retirer-correction', '--operation', lu.operation.operationId);
    expect(await attendus(f)).toEqual([['f-salaire', NOEL]]);
  });

  it.each(['retirer-correction', 'supprimer'])('[niveau 0] point 8 — %s : un virement saisi se retire de ses deux côtés, par l’un ou l’autre', async (nom) => {
    for (const cote of [0, 1]) {
      const f = await fichier(base([virement()], [op('courses', LECTURE, -euros(30))]));
      const avant = soldes(await f.grandLivre());
      const { operations } = await f.ecrire('corriger-prevue', '--flux', 'f-vir', '--occurrence', NOEL, '--montant', '9000');
      expect(operations).toHaveLength(2);
      const r = await f.ecrire(nom, nom === 'supprimer' ? '--operations' : '--operation', operations[cote].operationId);
      expect([...r['operationIds']].sort()).toEqual(operations.map((o: any) => o.operationId).sort());
      expect(await attendus(f)).toEqual([['f-vir', NOEL]]);
      expect(soldes(await f.grandLivre())).toEqual(avant);
    }
  });

  it('une occurrence ni au solde prévu ni non reçue ne se corrige pas', async () => {
    const f = await fichier(paie());
    expect(await f.refuse('corriger-prevue', '--flux', 'f-salaire', '--occurrence', '2026-12-24', '--montant', '1')).toContain('Rien n’a été écrit');
  });
});

