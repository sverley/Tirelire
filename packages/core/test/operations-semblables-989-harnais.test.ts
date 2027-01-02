/**
 * Harnais d'audit de #989, composé parmi les tests du codeur : les opérations semblables, sur l'exemple de
 * l'application (D108) et sur des cas limites inventés (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive,
  applyAutomations,
  applyPatchToLedger,
  counterpartGroups,
  operationsToProcess,
  readAlerts,
  selects,
  classifySimilarGroup,
  emptyLedger,
  exampleLedger,
  LEDGER_KEYS,
  LedgerStore,
  normalizeLabel,
  readSimilarGroups,
  readSimilarTo,
  fuzzyPattern,
  selectionEnClair,
  validateGroupClassification,
  writeEcriture,
  JOUR_DE_L_EXEMPLE,
  type Ledger,
  type Operation,
  type SimilarGroup,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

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
const groupe = (l: Ledger, label = PHARMACIE) => readSimilarGroups(l).find((e): e is { kind: 'group' } & SimilarGroup => e.kind === 'group' && e.operations[0]!.label === label)!;
const uneNonTraitee = (l: Ledger, label: string) => alive(l.operations).find((o) => o.label === label && o.state === 'untreated')!;

let n = 0;
function ajouter(l: Ledger, label: string, plus: Partial<Operation> = {}): Operation {
  const i = n++;
  const o: Operation = { id: `op-${String(i).padStart(4, '0')}`, accountId: 'cc', origin: 'imported', date: `2026-0${(i % 9) + 1}-03`, label, normalizedLabel: normalizeLabel(label), amount: -2000, state: 'untreated', ...plus };
  l.operations.push(o);
  return o;
}
function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' }, { id: 'aut', name: 'Autre', kind: 'courant', openingBalance: 0, openingDate: '2025-01-01' });
  l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense' });
  return l;
}

/** Une copie de l'exemple dans un fichier, et la ligne de commande à la date de l'exemple. */
async function ligneDeCommande() {
  const dossier = mkdtempSync(join(tmpdir(), 'sem-'));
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
  return { s, octets, chemin, jouer };
}

describe('#989 · lectures', () => {
  it('[niveau 2] les non traitées, chacune une fois, les semblables réunies avec leur total', async () => {
    const l = await exemple();
    const entries = readSimilarGroups(l);
    const lues = entries.flatMap((e) => (e.kind === 'group' ? e.operations : [e.operation])).map((o) => o.operationId);
    expect(lues.sort()).toEqual(alive(l.operations).filter((o) => o.state === 'untreated').map((o) => o.id).sort());
    const pharmacie = alive(l.operations).filter((o) => o.label === PHARMACIE && o.state === 'untreated');
    expect(pharmacie.length).toBeGreaterThan(1);
    expect(groupe(l)).toMatchObject({ count: pharmacie.length, total: pharmacie.reduce((t, o) => t + o.amount, 0), sense: 'expense', counterpart: expect.stringContaining('PHARMACIE') });
    expect(groupe(l).automation).toEqual({ selection: { labelPattern: fuzzyPattern([PHARMACIE]), accountId: 'acc-principal', amountMax: -1 }, says: `Le libellé contient « ${PHARMACIE} » · compte « Compte courant » · dépense` });
    expect(entries.find((e) => e.kind === 'single' && e.operation.label === RESTAURANT)).toBeTruthy();
    // L'ordre de la liste « Non traitées » de l'écran : chaque entrée à la place de sa première opération.
    const liste = operationsToProcess(l, readAlerts(l, { today: JOUR_DE_L_EXEMPLE })).filter((x) => x.untreated).map((x) => x.operation.id);
    const tetes = entries.map((e) => (e.kind === 'group' ? e.operations[0]! : e.operation).operationId);
    expect(tetes).toEqual(liste.filter((id) => tetes.includes(id)));
    for (const e of entries) if (e.kind === 'group') expect(e.operations.map((o) => o.operationId)).toEqual(liste.filter((id) => e.operations.some((o) => o.operationId === id)));
  });

  it('[niveau 2] la sélection proposée reconnaît chaque opération du groupe, quel que soit son état, et se dit sans expression régulière', async () => {
    const l = await exemple();
    const lue = readSimilarTo(l, uneNonTraitee(l, RESTAURANT).id);
    if (!lue.ok) throw new Error(lue.message);
    for (const g of [groupe(l), lue.group!]) {
      const membres = counterpartGroups(l).find((c) => c.operations.some((o) => g.automation!.says.includes(o.label)))!.operations;
      expect(membres.every((o) => selects(g.automation!.selection, o))).toBe(true);
      expect(g.automation!.says).not.toMatch(/\.\*|\\/);
    }
  });

  it('[niveau 2] les semblables d’une opération, quel que soit son état ; aucune pour une seule ; inconnue refusée', async () => {
    const l = await exemple();
    const a = uneNonTraitee(l, PHARMACIE);
    expect(readSimilarTo(l, a.id)).toMatchObject({ ok: true, count: 1, group: { key: groupe(l).key } });
    const verrouillee = alive(l.operations).find((o) => o.label === RESTAURANT && o.state === 'locked')!;
    expect(readSimilarTo(l, verrouillee.id)).toMatchObject({ ok: true, count: 1, operations: [{ operationId: uneNonTraitee(l, RESTAURANT).id }] });
    expect(readSimilarTo(l, uneNonTraitee(l, RESTAURANT).id)).toMatchObject({ ok: true, count: 0, operations: [], total: 0 });
    expect(readSimilarTo(l, 'rien')).toMatchObject({ ok: false });
    const supprimee = uneNonTraitee(l, PHARMACIE);
    supprimee.deletedAt = '2026-09-10T00:00:00Z';
    expect(readSimilarTo(l, supprimee.id)).toMatchObject({ ok: false });
  });

  it('[niveau 2] pas d’automatisme sans motif commun, ni s’il retient un virement interne ou une opération rapprochée', () => {
    const sans = projet();
    // Même contrepartie, lue au marqueur, et aucun mot commun qui distingue.
    ajouter(sans, 'ACHAT ALPHA', { details: 'DE: DUPONT' });
    ajouter(sans, 'REGLEMENT OMEGA', { details: 'DE: DUPONT' });
    expect(readSimilarGroups(sans)).toMatchObject([{ kind: 'group', automation: null }]);
    for (const plus of [{ transferAccountId: 'aut', state: 'reconciled' as const }, { resumedOperationId: 'saisie', state: 'reconciled' as const }]) {
      const l = projet();
      ajouter(l, 'CARTE MARCHE');
      ajouter(l, 'CARTE MARCHE');
      ajouter(l, 'CARTE MARCHE', plus);
      const [g] = readSimilarGroups(l);
      expect(g).toMatchObject({ kind: 'group', count: 2, automation: null });
      expect(classifySimilarGroup(l, { key: (g as SimilarGroup).key, categoryId: 'courses', withAutomation: true })).toMatchObject({ ok: false });
    }
  });

  it('[niveau 2] toute sélection se dit en clair, chaque critère et aucun absent', () => {
    const comptes = projet().accounts;
    expect(selectionEnClair({}, comptes)).toEqual({ text: 'toutes les opérations', regex: false });
    expect(selectionEnClair({ labelPattern: 'VIR PERM.*MOTIF', accountId: 'cc', amountMin: 1 }, comptes).text).toBe('Le libellé contient exactement « VIR PERM » puis « MOTIF » · compte « Compte principal » · revenu');
    expect(selectionEnClair({ labelPattern: 'CAF(E|É)' }, comptes)).toEqual({ text: 'Le libellé répond à l’expression régulière « CAF(E|É) »', regex: true });
    expect(selectionEnClair({ labelPattern: 'CAFE \\(2\\)' }, comptes).text).toBe('Le libellé contient exactement « CAFE (2) »');
    expect(selectionEnClair({ amountMin: -5000, amountMax: -1000, dateFrom: '2026-01-02', dateTo: '2026-02-03' }, comptes).text).toMatch(/^montant d’au moins −50,00.*montant d’au plus −10,00.*à partir du 02\/01\/2026 · jusqu’au 03\/02\/2026$/);
  });
});

describe('#989 · le geste', () => {
  it('[niveau 2] avec l’automatisme : classe, verrouille, garde au dernier rang, et le rejeu ne change plus rien ; les lectures et la proposition n’écrivent rien', async () => {
    const s = await base(exampleLedger());
    const avant = s.export();
    const l = s.load();
    const request = { key: groupe(l).key, categoryId: 'cat-sante', withAutomation: true };
    const r = classifySimilarGroup(l, request);
    if (!r.ok) throw new Error(r.message);
    readSimilarTo(l, uneNonTraitee(l, PHARMACIE).id);
    expect(s.export()).toEqual(avant);
    expect(r.classified.map((c) => [c.before.state, c.after.state, c.after.parts[0]?.categoryId])).toEqual([['untreated', 'locked', 'cat-sante'], ['untreated', 'locked', 'cat-sante']]);
    expect(r.classified[0]!.after.parts[0]!.tirelireId).toBe('env-sante');
    expect(r.automation!.rule.action).toEqual({ categoryId: 'cat-sante', state: 'reconcile' });
    expect(l.automations.every((a) => r.automation!.rule.rank < a.rank)).toBe(true);
    expect(writeEcriture(s, r.ecriture)).toBe(true);
    expect(applyAutomations(s.load()).operations).toEqual([]);
  });

  it('[niveau 0] le geste n’écrit que ce qu’il classe : ni les opérations verrouillées du groupe, ni la retirée', async () => {
    const l = await exemple();
    const restaurant = readSimilarTo(l, uneNonTraitee(l, RESTAURANT).id);
    if (!restaurant.ok) throw new Error(restaurant.message);
    const g = groupe(l);
    for (const demande of [
      { key: restaurant.group!.key, categoryId: 'cat-sante', withAutomation: false },
      { key: g.key, categoryId: 'cat-sante', excluded: [g.operations[0]!.operationId], withAutomation: false },
    ]) {
      const r = classifySimilarGroup(l, demande);
      if (!r.ok) throw new Error(r.message);
      const attendues = alive(l.operations).filter((o) => o.state === 'untreated' && o.label === (demande.key === g.key ? PHARMACIE : RESTAURANT) && !demande.excluded?.includes(o.id)).map((o) => o.id).sort();
      expect(r.ecriture.operations.map((o) => o.id).sort()).toEqual(attendues);
      expect(r.ecriture.subOperations.every((x) => attendues.includes(x.operationId))).toBe(true);
    }
  });

  it('[niveau 2] l’automatisme gardé va au dernier rang : un automatisme existant l’emporte sur lui', async () => {
    const l = await exemple();
    const g = groupe(l);
    const [retiree] = g.operations;
    l.automations.push({ id: 'deja-la', selection: g.automation!.selection, action: { categoryId: 'cat-sorties', state: 'reconcile' }, rank: 'm' });
    const r = classifySimilarGroup(l, { key: g.key, categoryId: 'cat-sante', excluded: [retiree!.operationId], withAutomation: true });
    if (!r.ok) throw new Error(r.message);
    expect(r.others.find((c) => c.operationId === retiree!.operationId)!.after.parts[0]!.categoryId).toBe('cat-sorties');
  });

  it('[niveau 1] une retirée que la sélection retient est classée par l’automatisme, sans être verrouillée ; la proposition la montre', async () => {
    const l = await exemple();
    const g = groupe(l);
    const [retiree] = g.operations;
    const r = classifySimilarGroup(l, { key: g.key, categoryId: 'cat-sante', excluded: [retiree!.operationId], withAutomation: true });
    if (!r.ok) throw new Error(r.message);
    expect(r.classified).toHaveLength(g.count - 1);
    expect(r.others).toMatchObject([{ operationId: retiree!.operationId, after: { state: 'reconciled' } }]);
    const sans = classifySimilarGroup(l, { key: g.key, categoryId: 'cat-sante', excluded: [retiree!.operationId], withAutomation: false });
    expect(sans).toMatchObject({ ok: true, automation: null, others: [] });
    const toutes = classifySimilarGroup(l, { key: g.key, categoryId: 'cat-sante', excluded: g.operations.map((o) => o.operationId), withAutomation: true });
    expect(toutes).toMatchObject({ ok: true, classified: [] });
    expect(toutes.ok && toutes.others).toHaveLength(g.count);
  });

  it('[niveau 2] refus, sans rien écrire', async () => {
    const l = await exemple();
    const g = groupe(l);
    const base = { key: g.key, categoryId: 'cat-sante', withAutomation: false };
    l.categories.push({ id: 'cat-retiree', name: 'Retirée', nature: 'expense', deletedAt: '2026-09-01T00:00:00Z' });
    for (const demande of [{ ...base, categoryId: 'cat-retiree' }, { ...base, key: 'x' }, { ...base, categoryId: 'x' }, { ...base, excluded: [uneNonTraitee(l, RESTAURANT).id] }, { ...base, excluded: g.operations.map((o) => o.operationId) }])
      expect(classifySimilarGroup(l, demande)).toMatchObject({ ok: false, message: expect.any(String) });
  });

  it('[niveau 2] le geste vaut pour une seule non traitée d’un groupe d’opérations verrouillées', async () => {
    const l = await exemple();
    const lue = readSimilarTo(l, uneNonTraitee(l, RESTAURANT).id);
    if (!lue.ok) throw new Error(lue.message);
    const r = classifySimilarGroup(l, { key: lue.group!.key, categoryId: 'cat-sorties', withAutomation: false });
    expect(r.ok && r.classified.map((c) => c.label)).toEqual([RESTAURANT]);
  });

  it('[niveau 0] valider écrit ce qui a été montré, ou rien si les données ont changé', async () => {
    const s = await base(exampleLedger());
    const request = { key: groupe(s.load()).key, categoryId: 'cat-sante', withAutomation: true };
    const vu = classifySimilarGroup(s.load(), request);
    if (!vu.ok) throw new Error(vu.message);
    const o = uneNonTraitee(s.load(), PHARMACIE);
    s.upsert('operations', { ...o, id: 'op-nouvelle' });
    const avant = s.export();
    expect(validateGroupClassification(s, request, vu)).toMatchObject({ ok: false });
    expect(s.export()).toEqual(avant);
    s.remove('operations', 'op-nouvelle');
    expect(validateGroupClassification(s, request, vu)).toMatchObject({ ok: true });
    expect(alive(s.load().operations).find((x) => x.id === o.id)!.state).toBe('locked');
    expect(alive(s.load().automations).map((a) => a.selection)).toContainEqual(vu.automation!.selection);
  });

  it('[niveau 0] la ligne de commande propose sans rien écrire, puis écrit une fois validée', async () => {
    const { s, octets, chemin, jouer } = await ligneDeCommande();
    const l = s.load();
    const args = ['--groupe', groupe(l).key, '--categorie', 'cat-sante', '--automatisme', 'avec'];
    await jouer('operations-semblables');
    await jouer('semblables', '--operation', uneNonTraitee(l, PHARMACIE).id);
    const p = await jouer('classer-semblables', ...args);
    expect(p.code, p.erreur).toBe(0);
    expect(new Uint8Array(readFileSync(chemin))).toEqual(octets);
    const e = await jouer('classer-semblables', ...args, '--valider', p.json()['proposal']);
    expect(e.code, e.erreur).toBe(0);
    const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
    expect(readSimilarGroups(ecrit.load()).some((x) => x.kind === 'group')).toBe(false);
    expect(applyPatchToLedger(ecrit.load(), applyAutomations(ecrit.load())).operations).toEqual(ecrit.load().operations);
  });

  it('[niveau 1] la ligne de commande rend ce que le cœur rend (I12)', async () => {
    const { s, jouer } = await ligneDeCommande();
    const l = s.load();
    const lus = await jouer('operations-semblables');
    expect(lus.code, lus.erreur).toBe(0);
    expect(lus.json()['entries']).toMatchObject(readSimilarGroups(l));
    const a = uneNonTraitee(l, PHARMACIE);
    const { ok: _ok, ...semblables } = readSimilarTo(l, a.id) as any;
    expect((await jouer('semblables', '--operation', a.id)).json()).toMatchObject(semblables);
    expect((await jouer('semblables', '--operation', 'rien')).code).toBe(1);
    const g = groupe(l);
    const retiree = g.operations[0]!.operationId;
    const args = ['--groupe', g.key, '--categorie', 'cat-sante', '--retirer', retiree, '--automatisme', 'avec'];
    expect((await jouer('classer-semblables', ...args.slice(0, 4))).code).toBe(2);
    const p = await jouer('classer-semblables', ...args);
    expect(p.code, p.erreur).toBe(0);
    const r = classifySimilarGroup(l, { key: g.key, categoryId: 'cat-sante', excluded: [retiree], withAutomation: true });
    if (!r.ok) throw new Error(r.message);
    expect(p.json()).toMatchObject({ classified: r.classified, others: r.others, automation: { says: r.automation!.says, selection: r.automation!.selection } });
  });
});
