/**
 * Harnais d'audit de #1023, composé parmi les tests du codeur : des opérations désignées une à une, ce qui peut se faire,
 * l'automatisme qui les réunit, le geste. Sur l'exemple de l'application (D108) et sur des cas limites inventés (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  acceptSamePair, alive, applyAutomations, applyBulkAction, applyBulkOccurrence, applyPatchToLedger, applyToOperations, bulkPreview,
  classifySimilarGroup, counterpartGroups, designateTransfer, distinctPair, emptyLedger, exampleLedger, JOUR_DE_L_EXEMPLE, LEDGER_KEYS, LedgerStore, MESSAGE_PROTEGEE,
  normalizeLabel, offeredFlows, readGatheringAutomation, readOperationChoices, readSimilarGroups, readSimilarTo, refuseSamePair, removeOperations, resumeOccurrence,
  selects, validateOperationsAction, withdrawDistinctPair, writeEcriture,
  type AutomationAction, type GatheringReading, type Ledger, type Operation, type OperationChoices, type OperationsAction, type OperationsActionRequest, type SimilarGroup,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { classementsChanges } from '../src/reclassement.js';

const SQL = await initSqlJs();
const PHARMACIE = 'CARTE PHARMACIE';
const RESTAURANT = 'CARTE RESTAURANT EN FAMILLE';

async function base(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL });
  for (const key of LEDGER_KEYS) for (const row of l[key]) s.upsert(key, row as never);
  for (const [key, v] of Object.entries(l.settings)) if (key !== 'siteId') s.setSetting(key as never, v as never);
  return s;
}
const exemple = async () => (await base(exampleLedger())).load();
const nonTraitees = (l: Ledger, label: string) => alive(l.operations).filter((o) => o.label === label && o.state === 'untreated').map((o) => o.id);
const groupe = (l: Ledger) => readSimilarGroups(l).find((e): e is { kind: 'group' } & SimilarGroup => e.kind === 'group')!;

function lire(l: Ledger, ids: string[]): OperationChoices {
  const r = readOperationChoices(l, ids);
  if (!r.ok) throw new Error(r.message);
  return r;
}
function reunir(l: Ledger, ids: string[]): GatheringReading {
  const r = readGatheringAutomation(l, ids);
  if (!r.ok) throw new Error(r.message);
  return r;
}
function agir(l: Ledger, operationIds: string[], action: AutomationAction, withAutomation = false): OperationsAction {
  const r = applyToOperations(l, { operationIds, action, withAutomation });
  if (!r.ok) throw new Error(r.message);
  return r;
}

/** Tout ce que le geste montre, dans l'ordre où deux grands livres se comparent : ni plus, ni moins ne s'écrit. */
const montre = (a: OperationsAction) => [...a.classified, ...a.others].sort((x, y) => y.date.localeCompare(x.date));

let n = 0;
function ajouter(l: Ledger, label: string, plus: Partial<Operation> = {}): string {
  const i = n++;
  l.operations.push({ id: `op-${String(i).padStart(4, '0')}`, accountId: 'cc', origin: 'imported', date: `2026-0${(i % 9) + 1}-03`, label, normalizedLabel: normalizeLabel(label), amount: -2000, state: 'untreated', ...plus });
  return l.operations.at(-1)!.id;
}
function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' }, { id: 'aut', name: 'Autre', kind: 'courant', openingBalance: 0, openingDate: '2025-01-01' });
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense' }, { id: 'sorties', name: 'Sorties', nature: 'expense' });
  return l;
}
const tirelire = (l: Ledger) => l.tirelires.push({ ...exampleLedger().tirelires[0]!, id: 'tir', name: 'Tirelire', placement: [{ accountId: 'cc', share: { kind: 'variable' } }], openingBalances: [] });
const flux = (l: Ledger, id: string, amount: number, plus = {}) => l.plannedFlows.push({ id, name: id, kind: amount < 0 ? 'fixedCharge' : 'income', amount, accountId: 'cc', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 3, ...plus });
const protegee = (l: Ledger, operationId: string) => l.subOperations.push({ id: `part-${operationId}`, operationId, share: { kind: 'variable' }, fromNewer: { nouveau: 1 } });

describe('#1023 · ce qui peut se faire (point 1)', () => {
  it('[niveau 2] sur l’exemple, une seule opération ou plusieurs : les mêmes choix, et un choix n’est offert que s’il vaut pour toutes', async () => {
    const l = await exemple();
    const ids = nonTraitees(l, PHARMACIE);
    const verrouillee = alive(l.operations).find((o) => o.label === RESTAURANT && o.state === 'locked')!.id;
    for (const s of [[ids[0]!], ids, [...ids, ids[0]!]]) {
      const c = lire(l, s);
      expect(c.operationIds).toEqual([...new Set(s)]);
      expect([c.category, c.tirelire, c.allocation, c.oneOff].every((x) => x.offered && x.automatable)).toBe(true);
      expect([c.unlock, c.remove, c.transfer, c.occurrence, c.samePair].some((x) => x.automatable)).toBe(false);
      expect(c.unlock).toMatchObject({ offered: false, refusal: 'notLocked', count: c.operationIds.length });
      expect(c.remove).toMatchObject({ offered: true, resumedBy: [] });
    }
    expect(lire(l, [verrouillee]).unlock.offered).toBe(true);
    expect(lire(l, [...ids, verrouillee]).unlock).toMatchObject({ count: 2, message: expect.stringContaining('2 des 3 opérations désignées') });
  });

  it('[niveau 2] refusé : aucune opération, inconnue, supprimée', async () => {
    const l = await exemple();
    const [a] = nonTraitees(l, PHARMACIE);
    l.operations.find((o) => o.id === a)!.deletedAt = '2026-09-10T00:00:00Z';
    for (const ids of [[], ['rien'], [a!]]) for (const lecture of [readOperationChoices, readGatheringAutomation]) expect(lecture(l, ids)).toMatchObject({ ok: false, message: expect.any(String) });
  });

  it('[niveau 2] ventilation protégée, tirelire, autre compte : écartés avec leur code et leur nombre', () => {
    const l = projet();
    const [a, b, c] = [ajouter(l, 'CARTE ALPHA'), ajouter(l, 'CARTE BETA'), ajouter(l, 'CARTE GAMMA', { accountId: 'aut' })];
    expect(lire(l, [a!]).tirelire).toMatchObject({ offered: false, refusal: 'noTirelire', count: 1 });
    expect(lire(l, [a!]).transfer).toMatchObject({ offered: true, accounts: [{ accountId: 'aut', name: 'Autre' }] });
    expect(lire(l, [a!, c!]).transfer).toMatchObject({ offered: false, refusal: 'noOtherAccount' });
    tirelire(l);
    expect(lire(l, [a!]).tirelire.offered).toBe(true);
    protegee(l, b!);
    const lus = lire(l, [a!, b!]);
    for (const x of [lus.category, lus.tirelire, lus.allocation]) expect(x).toMatchObject({ offered: false, refusal: 'protected', count: 1, message: expect.stringContaining(MESSAGE_PROTEGEE) });
    expect(lus.oneOff.offered).toBe(true);
    for (const action of [{ categoryId: 'courses' }, { tirelireId: 'tir' }, { allocation: [{ categoryId: 'courses', share: { kind: 'variable' as const } }] }])
      expect(applyToOperations(l, { operationIds: [a!, b!], action, withAutomation: false })).toEqual({ ok: false, message: (lus.category as { message: string }).message });
    expect(agir(l, [a!, b!], { oneOff: true }).classified).toHaveLength(2);
  });

  it('[niveau 2] supprimer rend les rapprochements à défaire d’abord, ceux que le geste nomme', () => {
    const l = projet();
    const saisie = ajouter(l, 'SAISIE', { origin: 'manual', state: 'locked' });
    const banque = ajouter(l, 'BANQUE', { resumedOperationId: saisie, state: 'locked' });
    expect(lire(l, [saisie]).remove).toMatchObject({ offered: true, resumedBy: [{ operationId: banque }] });
    expect(removeOperations(l, [saisie], false).blockers.map((o) => o.id)).toEqual([banque]);
    expect(lire(l, [saisie, banque]).remove).toMatchObject({ resumedBy: [] });
  });

  it('[niveau 2] rapprocher d’une opération prévue : chaque raison, et les flux que le geste accepte', () => {
    const l = projet();
    const [a, b] = [ajouter(l, 'CARTE ALPHA'), ajouter(l, 'CARTE BETA')];
    const raison = (ids: string[]) => lire(l, ids).occurrence;
    expect(raison([a!])).toMatchObject({ offered: false, refusal: 'noFlow' });
    flux(l, 'revenu', 5000);
    expect(raison([a!])).toMatchObject({ refusal: 'noFree', message: expect.stringContaining('aucun flux de ce compte et de ce sens n’a d’occurrence libre.') });
    flux(l, 'loin', -9000);
    flux(l, 'proche', -2100);
    expect(raison([a!, b!])).toMatchObject({ offered: true, flows: [{ flowId: 'proche' }, { flowId: 'loin' }] });
    expect(raison([a!, ajouter(l, 'SAISIE', { origin: 'manual' })])).toMatchObject({ refusal: 'notConcerned', count: 1 });
    expect(raison([a!, ajouter(l, 'CREDIT', { amount: 100 })])).toMatchObject({ refusal: 'mixed', message: expect.stringContaining('ne partagent pas un même compte et un même sens.') });
  });

  it('[niveau 2] « même opération » : une paire proposée, une paire dite différente, trop d’opérations, aucune paire', () => {
    const l = projet();
    const [a, b, c] = [ajouter(l, 'CARTE ALPHA', { date: '2026-03-03' }), ajouter(l, 'CB ALPHA', { date: '2026-03-04' }), ajouter(l, 'CARTE OMEGA', { amount: -1 })];
    expect(lire(l, [a!]).samePair).toMatchObject({ offered: true, pairs: [{ operations: [{ operationId: a }, { operationId: b }], status: 'proposed', gestures: ['same', 'different'], keepOne: false }] });
    expect(lire(l, [b!, a!]).samePair).toMatchObject({ offered: true, pairs: [{ operations: [{ operationId: b }, { operationId: a }] }] });
    expect(lire(l, [a!, c!]).samePair).toMatchObject({ offered: false, refusal: 'noPair' });
    expect(lire(l, [c!]).samePair).toMatchObject({ offered: false, refusal: 'noPair' });
    expect(lire(l, [a!, b!, c!]).samePair).toMatchObject({ offered: false, refusal: 'tooMany', count: 3 });
    // Verrouillées et classées autrement : il faut dire laquelle garde son classement.
    const classees = applyPatchToLedger(applyPatchToLedger(l, applyBulkAction(l, [a!], { categoryId: 'courses' })), applyBulkAction(l, [b!], { categoryId: 'sorties' }));
    expect(lire(classees, [a!]).samePair).toMatchObject({ pairs: [{ keepOne: true }] });
    l.distinctPairs.push(distinctPair(a!, b!));
    for (const ids of [[a!], [a!, b!]]) expect(lire(l, ids).samePair).toMatchObject({ offered: true, pairs: [{ status: 'distinct', gestures: ['notDifferent'] }] });
  });

  it('[niveau 2] un accord qui remplacerait une ventilation protégée ne s’offre pas', () => {
    const l = projet();
    const [a, b] = [ajouter(l, 'CARTE ALPHA', { date: '2026-03-03' }), ajouter(l, 'CB ALPHA', { date: '2026-03-04', state: 'locked' })];
    l.subOperations.push({ id: 'p-b', operationId: b!, share: { kind: 'variable' }, categoryId: 'courses' });
    protegee(l, a!);
    expect(lire(l, [a!]).samePair).toMatchObject({ pairs: [{ gestures: ['different'], keepOne: false }] });
  });

  it('[niveau 2] les gestes font foi : sur l’exemple, aucun choix offert n’est refusé en bloc', async () => {
    const s = await base(exampleLedger());
    const l = s.load();
    const ops = alive(l.operations);
    const echantillon = ops.filter((_, i) => i % 11 === 0);
    const vus = new Set<string>();
    for (const [i, o] of echantillon.entries()) {
      for (const ids of [[o.id], [o.id, echantillon[(i + 1) % echantillon.length]!.id]]) {
        const c = lire(l, ids);
        const change = (p: { operations: unknown[]; refus?: unknown[] }) => p.operations.length > 0;
        if (c.transfer.offered) for (const { accountId } of c.transfer.accounts) for (const id of ids) expect(change(designateTransfer(l, id, accountId))).toBe(true);
        if (c.occurrence.offered) {
          vus.add('occurrence');
          for (const { flowId } of c.occurrence.flows) {
            if (ids.length > 1) expect(change(applyBulkOccurrence(l, ids, flowId))).toBe(true);
            else expect(change(resumeOccurrence(l, ids[0]!, flowId, offeredFlows(l, ids[0]!).find((f) => f.flow.id === flowId)!.occurrences[0]!.date))).toBe(true);
          }
        }
        if (c.samePair.offered)
          for (const { operations: [a, b], gestures, keepOne } of c.samePair.pairs) {
            if (gestures.includes('same')) expect(acceptSamePair(l, a.operationId, b.operationId, keepOne ? a.operationId : undefined).ok).toBe(true);
            if (gestures.includes('different')) expect(refuseSamePair(l, a.operationId, b.operationId).distinctPairs!.length).toBeGreaterThan(0);
            if (gestures.includes('notDifferent')) expect(withdrawDistinctPair(l, a.operationId, b.operationId).removedDistinctPairs!.length).toBeGreaterThan(0);
          }
        if (c.unlock.offered) agir(l, ids, { state: 'unlock' });
        if (c.remove.offered) expect(removeOperations(l, ids, true).ecriture!.removedOperations!.length).toBeGreaterThan(0);
        for (const [choix, action] of [[c.category, { categoryId: 'cat-sante' }], [c.tirelire, { tirelireId: 'env-sante' }], [c.allocation, { allocation: [{ share: { kind: 'percent', pct: 50 }, categoryId: 'cat-sante' }, { share: { kind: 'variable' }, categoryId: 'cat-sorties' }] }], [c.oneOff, { oneOff: true }]] as const)
          if (choix.offered) {
            const r = applyToOperations(l, { operationIds: ids, action: action as AutomationAction, withAutomation: false });
            if (!r.ok) expect(classementsChanges(l, applyPatchToLedger(l, applyBulkAction(l, ids, action as AutomationAction)))).toEqual([]);
          }
      }
    }
    expect(vus).toContain('occurrence');
  }, 60_000);
});

describe('#1023 · l’automatisme qui réunit (point 2)', () => {
  it('[niveau 2] sur l’exemple, pour des opérations d’un même groupe, celui que le groupe propose, une seule comprise', async () => {
    const l = await exemple();
    const g = groupe(l);
    const ids = g.operations.map((o) => o.operationId);
    for (const s of [ids, [...ids].reverse(), [ids[0]!]]) expect(reunir(l, s).automation).toEqual(g.automation);
    for (const label of [PHARMACIE, RESTAURANT]) {
      const [id] = nonTraitees(l, label);
      const lue = readSimilarTo(l, id!);
      expect(reunir(l, [id!]).automation).toEqual(lue.ok && lue.group!.automation);
    }
    // Ce qu'il prendrait d'autre : tout ce que sa sélection retient, moins les désignées, dans l'ordre de la liste.
    const [r] = nonTraitees(l, RESTAURANT);
    const lue = reunir(l, [r!]);
    if (!lue.automation) throw new Error();
    expect(lue.others.map((o) => o.operationId).sort()).toEqual(alive(l.operations).filter((o) => o.id !== r && selects(lue.automation.selection, o)).map((o) => o.id).sort());
    expect(lue.count).toBe(lue.others.length);
    expect(lue.others.map((o) => o.date)).toEqual(lue.others.map((o) => o.date).sort().reverse());
    expect(lue.others[0]).toMatchObject({ state: 'locked', label: RESTAURANT, amount: expect.any(Number) });
  });

  it('[niveau 2] deux groupes, deux comptes, deux sens : un critère qu’ils ne partagent pas est absent, et chaque semblable est reconnue', () => {
    const l = projet();
    const a = [ajouter(l, 'CARTE MARCHE NORD'), ajouter(l, 'CARTE MARCHE NORD', { state: 'locked' })];
    const b = [ajouter(l, 'CARTE MARCHE SUD', { accountId: 'aut' }), ajouter(l, 'CARTE MARCHE SUD', { accountId: 'aut' })];
    const c = ajouter(l, 'CARTE MARCHE EST', { amount: 900 });
    const d = ajouter(l, 'CARTE MARCHE OUEST');
    const memeCompte = reunir(l, [a[0]!, d]);
    expect(memeCompte.automation).toMatchObject({ selection: { accountId: 'cc', amountMax: -1 } });
    const comptes = reunir(l, [a[0]!, b[0]!]);
    expect(Object.keys(comptes.automation!.selection).sort()).toEqual(['amountMax', 'labelPattern']);
    const sens = reunir(l, [a[0]!, c]);
    expect(Object.keys(sens.automation!.selection).sort()).toEqual(['accountId', 'labelPattern']);
    expect(sens.automation!.says).toMatch(/^Le libellé contient « .*MARCHE.* » · compte « Compte principal »$/);
    for (const x of [a[1]!, b[1]!]) expect(selects(comptes.automation!.selection, l.operations.find((o) => o.id === x)!)).toBe(true);
    expect(counterpartGroups(l).length).toBeGreaterThan(2);
    // L'ordre des désignations ne change rien.
    expect(reunir(l, [b[0]!, a[0]!]).automation).toEqual(comptes.automation);
  });

  it('[niveau 2] aucun ne les réunit : chaque raison a son code, et rien ne se propose', () => {
    const l = projet();
    const [a, b] = [ajouter(l, 'ACHAT CB 1234'), ajouter(l, 'REGLEMENT OMEGA')];
    expect(reunir(l, [a!, b!])).toEqual({ ok: true, operationIds: [a, b], automation: null, refusal: 'noPattern', message: expect.any(String) });
    // Un libellé dont seul le texte normalisé, inventé, se reconnaît, et porte un signe d'expression régulière : ses mots se disent (#1075).
    const nonDit = ajouter(l, '*', { normalizedLabel: 'ABCD? EFGH' });
    expect(reunir(l, [nonDit])).toMatchObject({ automation: { says: expect.stringMatching(/^Le libellé contient « ABCD EFGH »/) } });
    for (const plus of [{ transferAccountId: 'aut', state: 'reconciled' as const }, { resumedOperationId: 'saisie', state: 'reconciled' as const }]) {
      const e = projet();
      const x = ajouter(e, 'CARTE MARCHE');
      const y = ajouter(e, 'CARTE MARCHE', plus);
      for (const ids of [[x], [x, y]]) expect(reunir(e, ids)).toMatchObject({ automation: null, refusal: 'established' });
    }
  });
});

describe('#1023 · le geste (point 3)', () => {
  it('[niveau 2] « sans » écrit ce que l’action groupée écrit, et rend son aperçu', async () => {
    const l = await exemple();
    const ids = [...nonTraitees(l, PHARMACIE), ...nonTraitees(l, RESTAURANT)];
    const sansIds = (x: Ledger) => classementsChanges(l, x);
    for (const action of [{ categoryId: 'cat-sante' }, { tirelireId: 'env-sante', state: 'reconcile' }, { oneOff: true, state: 'none' }, { state: 'lock' }] as AutomationAction[]) {
      const r = agir(l, ids, action);
      expect(sansIds(applyPatchToLedger(l, r.ecriture))).toEqual(sansIds(applyPatchToLedger(l, applyBulkAction(l, ids, action))));
      expect(r.preview).toEqual(bulkPreview(l, ids, action));
      expect(r).toMatchObject({ automation: null, others: [], targets: ids });
      expect(r.classified).toHaveLength(ids.length);
    }
  });

  it('[niveau 2] le geste d’un groupe en est un cas : le même que classer-semblables, avec comme sans', async () => {
    const l = await exemple();
    const g = groupe(l);
    const ids = g.operations.map((o) => o.operationId);
    for (const withAutomation of [true, false])
      for (const excluded of [[], [ids[0]!]]) {
        const attendu = classifySimilarGroup(l, { key: g.key, categoryId: 'cat-sante', excluded, withAutomation });
        const r = agir(l, ids.filter((x) => !excluded.includes(x)), { categoryId: 'cat-sante', state: 'lock' }, withAutomation);
        if (!attendu.ok) throw new Error(attendu.message);
        expect([r.classified, r.others]).toEqual([attendu.classified, attendu.others]);
        const { effect: _dit, ...pose } = r.automation ?? ({} as Partial<NonNullable<typeof r.automation>>);
        expect(r.automation && { ...pose, rule: { ...pose.rule, id: '' } }).toEqual(attendu.automation && { ...attendu.automation, rule: { ...attendu.automation.rule, id: '' } });
      }
  });

  it('[niveau 2] « avec » garde ce qui classe, au dernier rang, sans verrouiller, et le rejeu ne change plus rien', async () => {
    const ventilation = [{ categoryId: 'cat-sante', tirelireId: 'env-sante', share: { kind: 'percent' as const, pct: 40 } }, { categoryId: 'cat-sorties', share: { kind: 'variable' as const } }];
    for (const action of [{ categoryId: 'cat-sante', oneOff: false }, { allocation: ventilation, state: 'none' }, { tirelireId: 'env-sante', state: 'reconcile' }, { oneOff: true }] as AutomationAction[]) {
      const s = await base(exampleLedger());
      const l = s.load();
      const demande: OperationsActionRequest = { operationIds: [nonTraitees(l, PHARMACIE)[0]!], action, withAutomation: true };
      const vu = applyToOperations(l, demande);
      if (!vu.ok) throw new Error(vu.message);
      const { state: _state, ...classe } = action;
      expect(vu.automation!.rule).toMatchObject({ selection: vu.automation!.selection });
      expect(vu.automation!.rule.action).toEqual({ ...classe, state: 'reconcile' });
      expect(l.automations.every((a) => vu.automation!.rule.rank < a.rank)).toBe(true);
      expect(vu.others).toMatchObject([{ operationId: nonTraitees(l, PHARMACIE)[1], after: { state: 'reconciled' } }]);
      expect(vu.classified[0]!.after.state).toBe(action.state ? 'reconciled' : 'locked');
      expect(validateOperationsAction(s, demande, vu)).toMatchObject({ ok: true });
      expect(classementsChanges(l, s.load())).toEqual(montre(vu));
      expect(applyAutomations(s.load()).operations).toEqual([]);
      expect(alive(s.load().automations)).toHaveLength(l.automations.length + 1);
    }
  });

  it('[niveau 2] une opération déjà classée ainsi peut encore garder l’automatisme', async () => {
    const l = await exemple();
    const ids = nonTraitees(l, PHARMACIE);
    const classe = applyPatchToLedger(l, applyBulkAction(l, ids, { categoryId: 'cat-sante' }));
    expect(applyToOperations(classe, { operationIds: ids, action: { categoryId: 'cat-sante' }, withAutomation: false })).toMatchObject({ ok: false });
    expect(agir(classe, ids, { categoryId: 'cat-sante' }, true)).toMatchObject({ classified: [], automation: { rule: { action: { categoryId: 'cat-sante' } } } });
  });

  it('[niveau 2] refus, sans rien écrire', () => {
    const l = projet();
    tirelire(l);
    l.categories.push({ id: 'retiree', name: 'Retirée', nature: 'expense', deletedAt: '2026-09-01T00:00:00Z' });
    const [a, b] = [ajouter(l, 'ACHAT ALPHA'), ajouter(l, 'PRLV SEPA')];
    const parts = [{ categoryId: 'courses', share: { kind: 'variable' as const } }];
    const refus: Array<[string[], AutomationAction, boolean]> = [
      [[], { categoryId: 'courses' }, false],
      [['rien'], { categoryId: 'courses' }, false],
      [[a!], { categoryId: 'retiree' }, false],
      [[a!], { tirelireId: 'rien' }, false],
      [[a!], { allocation: [{ ...parts[0]!, categoryId: 'retiree' }] }, false],
      [[a!], { allocation: parts, categoryId: 'courses' }, false],
      [[a!], { allocation: parts, tirelireId: 'tir' }, false],
      [[a!], { allocation: [] }, false],
      [[a!], { allocation: [...parts, ...parts] }, false],
      [[a!], { allocation: [{ share: { kind: 'fixed', amount: -9000 } }] }, false],
      [[a!], { state: 'unlock' }, false],
      [[a!], { state: 'none' }, false],
      [[a!, b!], { categoryId: 'courses' }, true],
      [[a!], { state: 'lock' }, true],
    ];
    for (const [operationIds, action, withAutomation] of refus) expect(applyToOperations(l, { operationIds, action, withAutomation }), JSON.stringify(action)).toMatchObject({ ok: false, message: expect.any(String) });
    const verrouillee = applyPatchToLedger(l, applyBulkAction(l, [a!], { categoryId: 'courses' }));
    expect(applyToOperations(verrouillee, { operationIds: [a!], action: { categoryId: 'courses', state: 'unlock' }, withAutomation: true })).toMatchObject({ ok: false });
    expect(agir(verrouillee, [a!], { state: 'unlock' }).classified).toMatchObject([{ after: { state: 'untreated' } }]);
  });

  it('[niveau 0] les lectures et la proposition n’écrivent rien ; valider écrit ce qui a été montré, ou rien si les données ont changé', async () => {
    const s = await base(exampleLedger());
    const avant = s.export();
    const ids = nonTraitees(s.load(), PHARMACIE);
    const demande: OperationsActionRequest = { operationIds: [ids[0]!], action: { categoryId: 'cat-sante' }, withAutomation: true };
    const l = s.load();
    lire(l, ids);
    reunir(l, ids);
    const vu = applyToOperations(l, demande);
    if (!vu.ok) throw new Error(vu.message);
    expect(s.export()).toEqual(avant);
    writeEcriture(s, applyBulkAction(s.load(), [ids[1]!], { categoryId: 'cat-sorties' }));
    const change = s.export();
    expect(validateOperationsAction(s, demande, vu)).toMatchObject({ ok: false });
    expect(s.export()).toEqual(change);
    // En une écriture : si l'automatisme ne s'écrit pas, les opérations non plus.
    const revu = applyToOperations(s.load(), demande);
    if (!revu.ok) throw new Error(revu.message);
    const upsert = s.upsert.bind(s);
    s.upsert = ((table: string, ligne: never) => {
      if (table === 'automations') throw new Error('écriture interrompue');
      return upsert(table as never, ligne);
    }) as typeof s.upsert;
    expect(() => validateOperationsAction(s, demande, revu)).toThrow('écriture interrompue');
    s.upsert = upsert;
    expect(s.export()).toEqual(change);
    const avantEcriture = s.load();
    expect(validateOperationsAction(s, demande, revu)).toMatchObject({ ok: true });
    expect(classementsChanges(avantEcriture, s.load())).toEqual(montre(revu));
  });
});

describe('#1023 · la ligne de commande (point 5)', () => {
  async function ligneDeCommande() {
    const dossier = mkdtempSync(join(tmpdir(), 'des-'));
    const chemin = join(dossier, 'budget.sqlite');
    const s = await base(exampleLedger());
    const octets = s.export();
    writeFileSync(chemin, octets);
    const jouer = async (nom: string, ...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([nom, 'budget.sqlite', '--date', JOUR_DE_L_EXEMPLE, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
    };
    return { l: s.load(), octets, chemin, jouer };
  }

  it('[niveau 1] choix-operations rend ce que le cœur rend, sans rien écrire', async () => {
    const { l, octets, chemin, jouer } = await ligneDeCommande();
    const ids = [...nonTraitees(l, PHARMACIE), ...nonTraitees(l, RESTAURANT)];
    for (const s of [ids, [ids[0]!]]) {
      const r = await jouer('choix-operations', '--operations', s.join(','));
      expect(r.code, r.erreur).toBe(0);
      const { ok: _a, operationIds, ...choices } = lire(l, s);
      const { ok: _b, operationIds: _c, ...gathering } = reunir(l, s);
      expect(r.json()).toMatchObject({ operationIds, choices, gathering });
    }
    expect((await jouer('choix-operations', '--operations', 'rien')).code).toBe(1);
    expect((await jouer('choix-operations')).code).toBe(2);
    expect(new Uint8Array(readFileSync(chemin))).toEqual(octets);
  });

  it('[niveau 0] appliquer-choix propose sans écrire, comme le cœur, puis écrit une fois validée ; « sans », comme action-groupee', async () => {
    const { l, octets, chemin, jouer } = await ligneDeCommande();
    const [id] = nonTraitees(l, PHARMACIE);
    const parts = [{ kind: 'percent', pct: 40, categoryId: 'cat-sante' }, { kind: 'variable', categoryId: 'cat-sorties' }];
    const args = ['--operations', id!, '--parts', JSON.stringify(parts), '--automatisme', 'avec'];
    const p = await jouer('appliquer-choix', ...args);
    expect(p.code, p.erreur).toBe(0);
    const attendu = agir(l, [id!], { allocation: parts.map(({ categoryId, ...share }) => ({ categoryId, share: share as never })), state: 'lock' }, true);
    expect(p.json()).toMatchObject({ classified: attendu.classified, others: attendu.others, preview: attendu.preview, automation: { selection: attendu.automation!.selection, says: attendu.automation!.says } });
    expect(new Uint8Array(readFileSync(chemin))).toEqual(octets);
    const sans = await jouer('appliquer-choix', '--operations', id!, '--categorie', 'cat-sante', '--automatisme', 'sans');
    const groupee = await jouer('action-groupee', '--operations', id!, '--categorie', 'cat-sante');
    const { targets, count, action, preview } = groupee.json();
    expect(sans.json()).toMatchObject({ targets, count, action, preview });
    expect(sans.json()['changes'].map((c: any) => [c.table, c.id])).toHaveLength(groupee.json()['changes'].length);
    expect((await jouer('appliquer-choix', '--operations', id!, '--categorie', 'cat-sante')).code).toBe(2);
    expect((await jouer('appliquer-choix', '--operations', id!, '--etat', 'unlock', '--automatisme', 'sans')).code).toBe(1);
    const e = await jouer('appliquer-choix', ...args, '--valider', p.json()['proposal']);
    expect(e.code, e.erreur).toBe(0);
    const ecrit = (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) })).load();
    expect(classementsChanges(l, ecrit)).toEqual(montre(attendu));
    expect(alive(ecrit.automations).map((a) => a.selection)).toContainEqual(attendu.automation!.selection);
    expect((await jouer('appliquer-choix', ...args, '--valider', p.json()['proposal'])).code).toBe(1);
  });
});
