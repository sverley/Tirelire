/*
 * Harnais d'audit de #1013 : le geste qui modifie un automatisme, ceux qui classent une opération, et leurs commandes
 * (points 1, 4, 6 et 7). Sur l'exemple (D108), sauf ce que le point 10 fait inventer (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  alive, applyAutomations, automationsByRank, automationsClassifying, editAutomation, emptyLedger, exampleLedger, JOUR_DE_L_EXEMPLE, LEDGER_KEYS, LedgerStore, liveSubOperations, normalizeLabel, readAutomations, resumeEntry, applyPatchToLedger, shownLabel, validateAutomationEdit,
  type Automation, type AutomationEdit, type AutomationEditRequest, type Id, type Ledger, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const op = (id: string, label: string, plus: Partial<Operation> = {}): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-03-02', label, normalizedLabel: normalizeLabel(label), amount: -1000, state: 'untreated', ...plus });
const auto = (id: string, rank: string, motif: string, action: Automation['action'], plus: Partial<Automation> = {}): Automation => ({ id, rank, selection: { labelPattern: motif }, action, ...plus });

function fabrique(automations: Automation[], operations: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte inventé', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  l.tirelires.push({ id: 't', name: 'Vie courante', placement: [], openingBalances: [], openingDate: '2026-01-01' } as never);
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense', tirelireId: 't' }, { id: 'loisirs', name: 'Loisirs', nature: 'expense' });
  l.operations.push(...operations);
  l.automations.push(...automations);
  return applyPatchToLedger(l, applyAutomations(l));
}
async function depot(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL });
  for (const k of LEDGER_KEYS) for (const row of l[k]) s.upsert(k, row as never);
  return s;
}
const de = (a: Automation, plus: Partial<AutomationEditRequest> = {}): AutomationEditRequest => {
  const { allocation: _p, userLabel: _l, ...action } = a.action;
  return { automationId: a.id, selection: a.selection, action, name: a.name ?? '', ...plus };
};
function bon(r: ReturnType<typeof editAutomation>): AutomationEdit {
  if (!r.ok) throw new Error(r.message);
  return r;
}
const classement = (l: Ledger) =>
  alive(l.operations).map((o) => [o.id, o.state, !!o.oneOff, shownLabel(o), liveSubOperations(l.subOperations).filter((s) => s.operationId === o.id).map((s) => [s.categoryId ?? null, s.tirelireId ?? null, s.share])]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
/** Aucun passage ne change plus rien (I10). */
const stable = (l: Ledger) => expect(applyAutomations(l)).toMatchObject({ operations: [], subOperations: [] });

describe('[niveau 1] #1013 · 1. I10, le geste du cœur', () => {
  it('[niveau 0] sur l’exemple, pour chaque automatisme : aucune opération ne change sans être dans l’aperçu, et le passage ne change plus rien', () => {
    const l = exampleLedger();
    let montrees = 0;
    for (const { automation: a } of readAutomations(l)) {
      for (const plus of [{ selection: { labelPattern: 'ZZZ' } }, { selection: { labelPattern: 'CARTE' } }, { action: { categoryId: 'cat-abos', state: 'lock' as const } }, { action: { oneOff: true } }]) {
        const r = bon(editAutomation(l, de(a, plus)));
        const apres = { ...applyPatchToLedger(l, r.ecriture), automations: l.automations.map((x) => (x.id === a.id ? r.automation : x)) };
        const avant = new Map(classement(l).map((c) => [c[0], JSON.stringify(c)]));
        const changees = classement(apres).filter((c) => avant.get(c[0]) !== JSON.stringify(c)).map((c) => c[0]);
        expect(r.changes.map((c) => c.operationId).sort()).toEqual(changees);
        // Et chacune devient ce que l'aperçu en a dit.
        const apresDe = new Map(classement(apres).map((c) => [c[0], c]));
        for (const c of r.changes) expect([c.after.state, c.after.oneOff, c.after.parts.map((p) => [p.categoryId ?? null, p.tirelireId ?? null, p.share])]).toEqual([1, 2, 4].map((i) => apresDe.get(c.operationId)![i]));
        stable(apres);
        montrees += changees.length;
      }
    }
    expect(montrees).toBeGreaterThan(0);
  });

  it('[niveau 0] sur l’exemple : l’aperçu dit ce qui change, puis exactement cela s’écrit ; identifiant et rang restent, et le résultat est celui d’un automatisme créé ainsi', async () => {
    const s = await depot(exampleLedger());
    const avant = s.load();
    const lu = readAutomations(avant).find((r) => r.classified.length > 2 && r.automation.action.categoryId !== 'cat-abos')!;
    const demande = de(lu.automation, { action: { ...lu.automation.action, categoryId: 'cat-abos' }, name: '  Renommé ' });
    const vu = bon(editAutomation(avant, demande));
    expect(vu.changes.map((c) => c.operationId).sort()).toEqual(lu.classified.map((o) => o.operationId).sort());
    expect(vu.changes.every((c) => c.before.parts[0]!.categoryId === lu.automation.action.categoryId && c.after.parts[0]!.categoryId === 'cat-abos')).toBe(true);
    expect(s.load()).toEqual(avant);
    expect(validateAutomationEdit(s, demande, vu).ok).toBe(true);
    const apres = s.load();
    const ecrit = apres.automations.find((a) => a.id === lu.automation.id)!;
    expect(ecrit).toEqual({ ...lu.automation, name: 'Renommé', action: { ...lu.automation.action, categoryId: 'cat-abos' } });
    stable(apres);
    const change = new Map(vu.changes.map((c) => [c.operationId, c]));
    for (const [i, o] of avant.operations.entries()) if (!change.has(o.id)) expect(apres.operations[i]).toEqual(o);
    expect(readAutomations(apres).map((r) => r.automation.id)).toEqual(readAutomations(avant).map((r) => r.automation.id));
    // Un nom vide le laisse sans nom.
    expect(bon(editAutomation(apres, de(ecrit, { name: ' ' }))).automation).not.toHaveProperty('name');
  });

  it('[niveau 0] D22, D33 · une opération qu’il ne retient plus : à l’automatisme suivant, à sa source, ou à rien ; une verrouillée ne change pas', () => {
    const base = fabrique([], [op('saisie', 'ABC saisie', { origin: 'manual', amount: -1000 }), op('rapprochee', 'ABC a'), op('seule', 'ABC b'), op('deux', 'ABC DEF'), op('fermee', 'ABC c', { state: 'locked' })]);
    const reprise = applyPatchToLedger(base, resumeEntry(base, 'rapprochee', 'saisie'));
    const libre = { ...reprise, operations: reprise.operations.map((o) => (o.id === 'saisie' ? { ...o, state: 'locked' as const } : o.id === 'rapprochee' ? { ...o, state: 'reconciled' as const } : o)), subOperations: [{ id: 'part', operationId: 'saisie', share: { kind: 'variable' as const }, categoryId: 'courses' }] };
    const regles = [auto('haut', 'm', 'ABC', { categoryId: 'loisirs', state: 'reconcile' }), auto('bas', 'h', 'DEF', { categoryId: 'courses', state: 'reconcile' })];
    const l = applyPatchToLedger({ ...libre, automations: regles }, applyAutomations({ ...libre, automations: regles }));
    const r = bon(editAutomation(l, de(regles[0]!, { selection: { labelPattern: 'ZZZ' } })));
    const apres = { ...applyPatchToLedger(l, r.ecriture), automations: l.automations.map((a) => (a.id === 'haut' ? r.automation : a)) };
    expect(r.changes.map((c) => c.operationId).sort()).toEqual(['deux', 'rapprochee', 'seule']);
    const categorie = (id: Id) => liveSubOperations(apres.subOperations).filter((s) => s.operationId === id).map((s) => s.categoryId);
    expect([categorie('deux'), categorie('rapprochee'), categorie('seule')]).toEqual([['courses'], ['courses'], []]);
    expect(apres.operations.find((o) => o.id === 'seule')!.state).toBe('untreated');
    expect(apres.operations.find((o) => o.id === 'fermee')).toEqual(l.operations.find((o) => o.id === 'fermee'));
    stable(apres);
  });

  it('[niveau 0] ce que le geste garde : parts, dates de validité, libellé ; une catégorie à côté des parts est refusée', () => {
    const parts = [{ categoryId: 'courses', share: { kind: 'percent' as const, pct: 40 } }, { categoryId: 'loisirs', share: { kind: 'variable' as const } }];
    const a = auto('a', 'm', 'ABC', { allocation: parts, state: 'reconcile', userLabel: 'Nommée' }, { validFrom: '2026-01-01', validTo: '2026-12-31' });
    const l = fabrique([a], [op('1', 'ABC un'), op('2', 'XYZ deux')]);
    const r = bon(editAutomation(l, de(a, { selection: { labelPattern: 'XYZ' }, action: { state: 'lock', oneOff: true } })));
    expect(r.automation).toEqual({ ...a, selection: { labelPattern: 'XYZ' }, action: { allocation: parts, state: 'lock', oneOff: true, userLabel: 'Nommée' } });
    expect(r.changes.find((c) => c.operationId === '1')!.relabel).toEqual({ bankLabel: 'ABC un', before: 'Nommée', after: 'ABC un' });
    for (const action of [{ categoryId: 'courses' }, { tirelireId: 't' }]) expect(editAutomation(l, de(a, { action }))).toMatchObject({ ok: false, message: expect.stringContaining('ventilation en parts') });
  });

  it('[niveau 0] un libellé donné : les opérations qui portent l’ancien le prennent, celle que l’utilisateur a nommée garde le sien (#1052)', () => {
    const a = auto('a', 'm', 'ABC', { categoryId: 'courses', userLabel: 'Ancien' });
    const l = fabrique([a], [op('1', 'ABC un'), op('2', 'ABC deux', { userLabel: 'À la main' })]);
    const r = bon(editAutomation(l, de(a, { action: { categoryId: 'courses', userLabel: 'Nouveau' } })));
    expect(r.changes.map((c) => [c.operationId, c.relabel])).toEqual([['1', { bankLabel: 'ABC un', before: 'Ancien', after: 'Nouveau' }]]);
    expect(editAutomation(l, de(a, { action: { userLabel: ' ' } }))).toMatchObject({ ok: false, message: 'Le libellé est vide.' });
  });

  it('[niveau 2] refus, aperçu vide, et rien qui diffère', async () => {
    const a = auto('a', 'm', 'ABC', { categoryId: 'courses' });
    const l = fabrique([a, auto('mort', 'z', 'ABC', {}, { deletedAt: 'x' })], [op('1', 'ABC un')]);
    for (const id of ['inconnu', 'mort']) expect(editAutomation(l, { ...de(a), automationId: id }).ok).toBe(false);
    expect(editAutomation(l, de(a, { selection: {} }))).toEqual({ ok: false, message: 'Renseignez au moins un critère de recherche avant d’enregistrer.' });
    // L'état absent se lit « Ne rien faire » : le formulaire, qui le dit, ne change rien.
    const rien = bon(editAutomation(l, de(a, { action: { categoryId: 'courses', state: 'none' } })));
    expect([rien.message, rien.changes, rien.ecriture.automations]).toEqual(['Rien ne diffère de l’automatisme enregistré.', [], undefined]);
    const nomme = bon(editAutomation(l, de(a, { name: 'Un nom' })));
    expect([nomme.message, nomme.changes, nomme.ecriture.automations!.length]).toEqual([undefined, [], 1]);
  });

  it('[niveau 0] les données ont changé entre l’aperçu et le bouton : rien n’est écrit', async () => {
    const a = auto('a', 'm', 'ABC', { categoryId: 'courses' });
    const s = await depot(fabrique([a], [op('1', 'ABC un')]));
    const demande = de(a, { action: { categoryId: 'loisirs' } });
    const vu = bon(editAutomation(s.load(), demande));
    s.upsert('operations', op('2', 'ABC deux'));
    const avant = s.load();
    expect(validateAutomationEdit(s, demande, vu)).toMatchObject({ ok: false, message: expect.stringContaining('ont changé') });
    expect(s.load()).toEqual(avant);
  });
});

it('[niveau 2] #1013 · 4. « Un automatisme y est si et seulement si l’opération est dans la liste des opérations qu’il classe »', () => {
  const inventee = fabrique(
    [auto('haut', 'm', 'ABC', { categoryId: 'loisirs' }), auto('etat', 'h', 'ABC', { state: 'reconcile', userLabel: 'Nom' }, { name: 'État' }), auto('bas', 'd', 'ABC', { categoryId: 'courses' })],
    [op('1', 'ABC un'), op('2', 'ABC deux', { state: 'locked' }), op('3', 'ZZZ')],
  );
  expect(automationsClassifying(inventee, '1')).toEqual([{ automationId: 'haut', rank: 1, title: 'Le libellé contient exactement « ABC »' }, { automationId: 'etat', rank: 2, title: 'État' }]);
  for (const l of [inventee, exampleLedger()]) {
    const lus = readAutomations(l);
    for (const o of alive(l.operations)) expect(automationsClassifying(l, o.id).map((a) => a.automationId)).toEqual(lus.filter((r) => r.classified.some((c) => c.operationId === o.id)).map((r) => r.automation.id));
  }
});

it('[niveau 1] I12 · #1013 · 7. la commande : ce qu’elle donne remplace, le reste demeure ; l’aperçu sans écrire, puis le fichier du geste', async () => {
  const s = await depot(exampleLedger());
  const chemin = join(mkdtempSync(join(tmpdir(), 't1013-')), 'b.sqlite');
  const octets = s.export();
  writeFileSync(chemin, octets);
  const jouer = async (args: string[], attendu = 0) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([...args, '--date', JOUR_DE_L_EXEMPLE], { cwd: tmpdir(), sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
    expect(code, erreur).toBe(attendu);
    return attendu ? erreur : JSON.parse(sortie);
  };
  const { automation, classified } = readAutomations(s.load()).find((r) => r.classified.length > 2 && r.automation.action.categoryId !== 'cat-abos')!;
  const base = ['modifier-automatisme', chemin, '--automatisme', automation.id];
  const args = [...base, '--categorie', 'cat-abos', '--montant-max', ''];
  const { amountMax: _ote, ...selection } = automation.selection;
  const demande = de(automation, { selection, action: { ...automation.action, categoryId: 'cat-abos' } });
  const vu = bon(editAutomation(s.load(), demande));
  const p = await jouer(args);
  expect(p.count).toBe(vu.changes.length);
  expect(p.preview).toMatchObject(JSON.parse(JSON.stringify(vu.changes)));
  expect(Buffer.compare(readFileSync(chemin), Buffer.from(octets))).toBe(0);
  await jouer([...args, '--valider', p.proposal]);
  validateAutomationEdit(s, demande, vu);
  const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
  expect(classement(ecrit.load())).toEqual(classement(s.load()));
  expect(automationsByRank(ecrit.load())).toEqual(automationsByRank(s.load()));
  expect((await jouer(args)).message).toBe('Rien ne diffère de l’automatisme enregistré.');
  expect(await jouer([...base, '--libelle', '', '--compte', ''], 1)).toContain('Renseignez au moins un critère');
  await jouer(['modifier-automatisme', chemin, '--automatisme', 'inconnu', '--nom', 'X'], 1);
  await jouer([...base, '--regex'], 2);
  const lue = await jouer(['operation', chemin, '--operation', classified[0]!.operationId]);
  expect(lue.classifiedBy).toMatchObject(automationsClassifying(ecrit.load(), classified[0]!.operationId));
  expect(lue.classifiedBy.length).toBeGreaterThan(0);
});
