/**
 * Harnais d'audit de #802 : retirer un automatisme rend l'opération à sa source — sa copie, le flux ou la saisie
 * qu'elle rapproche, ou rien. Chaque titre dit le point du « Fait quand ». Relevés inventés (D84). L'écran est dans
 * `apps/web/test/retour-a-la-source-802-ecran-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_FORMAT,
  BUDGET_JSON_VERSION,
  LEDGER_KEYS,
  LedgerStore,
  alive,
  applyAutomations,
  applyMatch,
  applyPatchToLedger,
  brouillonDUnBudget,
  correctPlannedOperation,
  ecrireBudgetJson,
  exampleLedger,
  exportBundle,
  importBundle,
  liveSubOperations,
  removeAutomation,
  resumeDeLAssistant,
  resumeEntry,
  subOperationAmount,
  undoOccurrence,
  validerLeBrouillon,
  writeEcriture,
  type Automation,
  type Id,
  type Ledger,
  type Operation,
  type SubOperation,
} from '../src/index.js';
import { resumeCopy } from '../src/copies.js';
import { executer } from '../bin/commandes.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const JOUR = '2026-10-12';

const ligne = (id: Id, plus: Partial<Operation> = {}): Operation => ({
  id, accountId: P, origin: 'imported', date: JOUR, label: 'BOX FICTIVE', normalizedLabel: 'BOX FICTIVE', amount: -7500, state: 'untreated', ...plus,
});
const regle = (id: Id, rank: string, action: Automation['action'] = { categoryId: 'cat-enfants' }, plus: Partial<Automation> = {}): Automation => ({
  id, rank, name: `Règle ${id}`, selection: { labelPattern: 'FICTIVE' }, action, ...plus,
});
const R = regle('r', 'm');
const depart = (ops: Operation[], subs: SubOperation[] = []): Ledger => {
  const ex = exampleLedger();
  return { ...ex, operations: [...ex.operations, ...ops], subOperations: [...ex.subOperations, ...subs] };
};
const passer = (l: Ledger) => applyPatchToLedger(l, applyAutomations(l));
const avec = (l: Ledger, ...rules: Automation[]) => passer({ ...l, automations: rules });
/** Le geste, en mémoire. */
function retirer(l: Ledger, id: Id = 'r') {
  const r = removeAutomation(l, id);
  if (!r.ok) throw new Error(r.message);
  return { ...r, apres: { ...applyPatchToLedger(l, r.ecriture), automations: l.automations.filter((a) => a.id !== id) } };
}
const parts = (l: Ledger, id: Id) => liveSubOperations(l.subOperations).filter((s) => s.operationId === id);
/** La ventilation d'une opération, à tous ses niveaux, sans identifiants. */
function ventilation(l: Ledger, id: Id) {
  const niveau = (parent?: Id): unknown[] => parts(l, id).filter((s) => s.parentId === parent).map((s) => [s.categoryId, s.tirelireId, s.share, niveau(s.id)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return niveau();
}
const etat = (l: Ledger, id: Id) => l.operations.find((o) => o.id === id)!.state;
const cats = (l: Ledger, id: Id) => parts(l, id).map((s) => s.categoryId);
const calme = (l: Ledger) => {
  const p = applyAutomations(l);
  expect([p.operations, p.subOperations, p.removedSubOperations]).toEqual([[], [], []]);
};
const rapproche = (l: Ledger, id: Id = 'x', flowId = 'flow-internet') => applyPatchToLedger(l, applyMatch(l, { operationId: id, flowId, expectedDate: JOUR, expectedAmount: -7500, score: 1, auto: false, reasons: [] }));

/** Un matelas, auquel l'internet est rattaché : 90 € payés pour 75 € prévus prennent 15 € dans la tirelire (D98). */
function avecMatelas(l: Ledger): Ledger {
  const e = alive(l.tirelires)[0]!;
  return {
    ...l,
    needs: [...l.needs, { id: 'matelas', tirelireId: e.id, name: 'Matelas', kind: 'buffer', amount: 12000, periodicity: { unit: 'month', interval: 12, anchorDate: '2026-01-01' }, priority: 9 } as never],
    plannedFlows: l.plannedFlows.map((f) => (f.id === 'flow-internet' ? { ...f, bufferTirelireId: e.id } : f)),
  };
}

const sources: [string, () => Ledger][] = [
  ['rapproche un flux', () => rapproche(depart([ligne('x')]))],
  ['rapproche un flux divisé en parts', () => rapproche({ ...depart([ligne('x')]), plannedFlows: exampleLedger().plannedFlows.map((f) => (f.id === 'flow-internet' ? { ...f, action: { allocation: [{ categoryId: 'cat-abos', share: { kind: 'fixed', amount: -5000 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }] } } : f)) })],
  ['rapproche un flux dont le dépassement se prend sur un matelas', () => rapproche(avecMatelas(depart([ligne('x', { amount: -9000 })])))],
  ['rapproche une saisie à deux niveaux', () => {
    const l = depart([ligne('saisie', { origin: 'manual', state: 'locked' }), ligne('x')], [
      { id: 's1', operationId: 'saisie', share: { kind: 'variable' }, categoryId: 'cat-abos' },
      { id: 's2', operationId: 'saisie', parentId: 's1', share: { kind: 'fixed', amount: -1000 }, categoryId: 'cat-alim' },
      { id: 's3', operationId: 'saisie', parentId: 's1', share: { kind: 'variable' }, categoryId: 'cat-abos' },
    ]);
    return applyPatchToLedger(l, resumeEntry(l, 'x', 'saisie'));
  }],
  ['rapproche la saisie qui corrige une occurrence, dépassement compris', () => {
    const l = avecMatelas(depart([ligne('x', { amount: -9500 })]));
    const corrige = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-internet', JOUR, -9000, JOUR));
    return applyPatchToLedger(corrige, resumeEntry(corrige, 'x', corrige.operations.at(-1)!.id));
  }],
  ['garde le classement pris de sa copie', () => {
    const l = depart([ligne('une', { state: 'reconciled' }), ligne('x')], [
      { id: 'c1', operationId: 'une', share: { kind: 'fixed', amount: -2500 }, categoryId: 'cat-abos' },
      { id: 'c2', operationId: 'une', share: { kind: 'variable' }, categoryId: 'cat-alim' },
    ]);
    return applyPatchToLedger(l, resumeCopy(l, l.operations.find((o) => o.id === 'x')!, l.operations.find((o) => o.id === 'une')!));
  }],
  ['est un virement interne non apparié', () => depart([ligne('x', { transferAccountId: 'acc-livret', state: 'reconciled' })])],
  ['est un virement interne apparié', () => depart([
    ligne('x', { transferAccountId: 'acc-livret', transferOperationId: 'y', state: 'reconciled' }),
    ligne('y', { label: 'AUTRE COTE', normalizedLabel: 'AUTRE COTE', accountId: 'acc-livret', amount: 7500, transferAccountId: P, transferOperationId: 'x', state: 'reconciled' }),
  ])],
];

describe.each(sources)('[niveau 2] #802 · points 1, 2 et 5 — une opération qui %s', (_nom, construire) => {
  const origine = construire();
  const classee = avec(origine, R);

  it('la dernière règle retirée : la ventilation de sa source, à tous ses niveaux ; l’aperçu est ce qui s’écrit ; un passage n’écrit rien', () => {
    expect(cats(classee, 'x')).toEqual(['cat-enfants']);
    const { apres, changes } = retirer(classee);
    expect(ventilation(apres, 'x')).toEqual(ventilation(origine, 'x'));
    expect(etat(apres, 'x')).toBe('reconciled');
    expect(changes.map((c) => c.operationId)).toEqual(['x']);
    const montre = (ps: typeof changes[0]['after']['parts']): number => ps.reduce((n, p) => n + 1 + montre(p.parts ?? []), 0);
    expect(montre(changes[0]!.after.parts)).toBe(parts(apres, 'x').length);
    calme(apres);
  });

  it('une autre règle prend la suite, une règle sans classement ne compte pas ; la dernière retirée, la source revient', () => {
    const deux = avec(origine, R, regle('basse', 'c', { categoryId: 'cat-alim' }), regle('etat', 'b', { state: 'reconcile' }));
    const { apres } = retirer(deux);
    expect(cats(apres, 'x')).toEqual(['cat-alim']);
    calme(apres);
    const fin = retirer(apres, 'basse').apres;
    expect(ventilation(fin, 'x')).toEqual(ventilation(origine, 'x'));
    calme(fin);
  });

  it('[niveau 0] point 4 — verrouillée, rien ne change', () => {
    const v = { ...classee, operations: classee.operations.map((o) => (o.id === 'x' ? { ...o, state: 'locked' as const } : o)) };
    expect(retirer(v).changes).toEqual([]);
  });

  it('[niveau 1] point 9 — deux instances retirent la même règle, puis échangent : le même état, aucune part en double', async () => {
    // La règle classe par le magasin : les parts qu'elle retire y restent, effacées, et la source les reprend.
    const s = await magasin(origine);
    s.upsert('automations', R);
    writeEcriture(s, applyAutomations(s.load()));
    expect(cats(s.load(), 'x')).toEqual(['cat-enfants']);
    const octets = s.export();
    const [a, b] = await Promise.all(['a', 'b'].map((siteId) => relie({ sqlJs: SQL, bytes: octets, instance: { siteId } })));
    for (const i of [a!, b!]) ecrire(i, 'r');
    const deA = exportBundle(a!);
    const deB = exportBundle(b!);
    importBundle(a!, deB);
    importBundle(b!, deA);
    const trie = (l: Ledger) => parts(l, 'x').sort((p, q) => p.id.localeCompare(q.id));
    const [la, lb] = [a!.load(), b!.load()];
    expect(trie(la)).toEqual(trie(lb));
    expect(la.operations.find((o) => o.id === 'x')).toEqual(lb.operations.find((o) => o.id === 'x'));
    expect([alive(la.automations), alive(lb.automations)].map((l) => l.some((r) => r.id === 'r'))).toEqual([false, false]);
    const x = la.operations.find((o) => o.id === 'x')!;
    expect(parts(la, 'x').filter((p) => !p.parentId).reduce((n, p) => n + subOperationAmount(x, la.subOperations, p.id)!, 0)).toBe(parts(la, 'x').length ? x.amount : 0);
    expect(ventilation(a!.load(), 'x')).toEqual(ventilation(origine, 'x'));
    calme(a!.load());
  });
});

async function magasin(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'depart' });
  for (const k of LEDGER_KEYS) for (const r of l[k]) s.upsert(k, r as never);
  return s;
}
function ecrire(s: LedgerStore, id: Id) {
  const r = removeAutomation(s.load(), id);
  if (!r.ok) throw new Error(r.message);
  writeEcriture(s, r.ecriture);
  return r;
}
const corrigeLeFlux = (l: Ledger, categoryId: Id): Ledger => ({ ...l, plannedFlows: l.plannedFlows.map((f) => (f.id === 'flow-internet' ? { ...f, action: { categoryId } } : f)) });

describe('[niveau 2] #802 · points 1, 3 et 4 — la source au jour du geste, et rien d’autre', () => {
  it('le flux corrigé depuis donne sa ventilation corrigée ; supprimé, aucune, et l’opération reste classée', () => {
    const l = avec(rapproche(depart([ligne('x')])), R);
    expect(cats(retirer(corrigeLeFlux(l, 'cat-alim')).apres, 'x')).toEqual(['cat-alim']);
    const { apres, changes } = retirer({ ...l, plannedFlows: l.plannedFlows.map((f) => (f.id === 'flow-internet' ? { ...f, deletedAt: '2026-10-20T00:00:00.000Z' } : f)) });
    expect([cats(apres, 'x'), etat(apres, 'x')]).toEqual([[], 'reconciled']);
    expect(changes[0]!.after.parts).toEqual([]);
    calme(apres);
  });

  // Déverrouillée, une saisie passe elle aussi par les automatismes : la règle l'a classée comme l'opération qui la rapproche.
  it.each(['simple', 'qui corrige une occurrence'])('point 1 — la saisie rapprochée, %s, est déverrouillée et la règle la classait aussi : rien de la règle ne reste', (sorte) => {
    const corrige = sorte !== 'simple';
    const l = depart(
      [ligne('x'), ligne('saisie', { origin: 'manual', state: 'reconciled', ...(corrige ? { plannedFlowId: 'flow-internet', plannedDate: JOUR } : {}) })],
      [{ id: 's1', operationId: 'saisie', share: { kind: 'variable' }, categoryId: 'cat-abos' }],
    );
    const classee = avec(applyPatchToLedger(l, resumeEntry(l, 'x', 'saisie')), R);
    expect([cats(classee, 'saisie'), cats(classee, 'x')]).toEqual([['cat-enfants'], ['cat-enfants']]);
    const { apres, changes, ecriture } = retirer(classee);
    const attendu = corrige ? ['cat-abos'] : [];
    expect([cats(apres, 'saisie'), cats(apres, 'x')]).toEqual([attendu, attendu]);
    expect(changes.map((c) => c.operationId).sort()).toEqual(['saisie', 'x']);
    // Deux instances écrivent les mêmes parts, quel que soit l'ordre de leurs lignes (point 9).
    const autre = retirer({ ...classee, operations: [...classee.operations].reverse() }).ecriture;
    const ids = (e: typeof ecriture) => JSON.stringify([(e.subOperations ?? []).map((s) => s.id).sort(), [...(e.removedSubOperations ?? [])].sort()]);
    expect(ids(autre)).toBe(ids(ecriture));
    calme(apres);
  });

  it('sans source ni virement : non traitée, sans ventilation', () => {
    const { apres } = retirer(avec(depart([ligne('x')]), R));
    expect([etat(apres, 'x'), cats(apres, 'x')]).toEqual(['untreated', []]);
  });

  it('une opération que la règle ne classait pas garde sa ventilation, le flux corrigé ; un import ne revient pas à la source', () => {
    for (const autre of [regle('r', 'm', { categoryId: 'cat-enfants' }, { selection: { labelPattern: 'AILLEURS' } }), regle('r', 'm', { oneOff: true })]) {
      const l = avec(corrigeLeFlux(rapproche(depart([ligne('x')])), 'cat-alim'), autre);
      expect(cats(retirer(l).apres, 'x')).toEqual(['cat-abos']);
    }
    const reste = passer({ ...avec(rapproche(depart([ligne('x')])), R), automations: [] });
    expect(cats(reste, 'x')).toEqual(['cat-enfants']);
  });

  it('une règle qui avait classé la copie : l’opération garde sa catégorie', () => {
    const l = avec(depart([ligne('une'), ligne('x', { label: 'AUTRE LIBELLE', normalizedLabel: 'AUTRE LIBELLE' })]), R);
    const uni = passer(applyPatchToLedger(l, resumeCopy(l, l.operations.find((o) => o.id === 'x')!, l.operations.find((o) => o.id === 'une')!)));
    expect(retirer(uni).changes).toEqual([]);
  });

  it('la marque d’une règle part avec elle', () => {
    const { changes } = retirer(avec(rapproche(depart([ligne('x')])), regle('r', 'm', { categoryId: 'cat-enfants', oneOff: true })));
    expect([changes[0]!.before.oneOff, changes[0]!.after.oneOff]).toEqual([true, false]);
  });

  it('un rapprochement défait après le retrait donne ce qu’il donnait', () => {
    const { apres } = retirer(avec(rapproche(depart([ligne('x')])), R));
    const defait = applyPatchToLedger(apres, undoOccurrence(apres, 'x'));
    expect([etat(defait, 'x'), cats(defait, 'x')]).toEqual(['untreated', []]);
  });
});

describe('[niveau 2] #802 · points 5, 7 et 8 — l’écriture, la commande, le budget JSON', () => {
  it('[niveau 0] point 5 — une écriture refusée n’écrit rien, ni la règle ni les opérations', async () => {
    const s = await magasin(avec(rapproche(depart([ligne('x')])), R));
    const avant = s.load();
    const r = removeAutomation(avant, 'r');
    if (!r.ok) throw new Error();
    const cassee = { ...r.ecriture, subOperations: [...r.ecriture.subOperations, { id: 'bad', operationId: 'x', share: { kind: 'fixed', amount: 1.5 } } as SubOperation] };
    expect(() => writeEcriture(s, cassee)).toThrow();
    expect(s.load()).toEqual(avant);
    writeEcriture(s, r.ecriture);
    expect(alive(s.load().automations)).toEqual([]);
    expect(cats(s.load(), 'x')).toEqual(['cat-abos']);
  });

  it('[niveau 1] point 7 — la commande montre le même aperçu que le cœur donne à l’écran, n’écrit rien sans --valider, puis écrit les mêmes lignes', async () => {
    const s = await magasin(avec(rapproche(depart([ligne('x')])), R));
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-802-'));
    const chemin = join(dossier, 'budget.sqlite');
    const octets = s.export();
    writeFileSync(chemin, octets);
    const jouer = async (args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { sortie: (t: string) => void (sortie += t), erreur: (t: string) => void (erreur += t) } as never);
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie);
    };
    const args = ['supprimer-automatisme', chemin, '--automatisme', 'r'];
    const p = await jouer(args);
    const r = removeAutomation(s.load(), 'r');
    if (!r.ok) throw new Error();
    expect(p.count).toBe(1);
    expect(p.automation.label).toBe('Règle r');
    expect(p.preview).toMatchObject(JSON.parse(JSON.stringify(r.changes)));
    expect(p.preview[0]).toMatchObject({ date: JOUR, label: 'BOX FICTIVE', amount: -7500, after: { parts: [{ categoryId: 'cat-abos', categoryName: expect.any(String) }] } });
    expect(Buffer.compare(readFileSync(chemin), Buffer.from(octets))).toBe(0);
    await jouer([...args, '--valider', p.proposal]);
    writeEcriture(s, r.ecriture);
    const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
    const lire = (l: Ledger) => [l.operations, l.subOperations.map(({ deletedAt, ...x }) => ({ ...x, retiree: !!deletedAt })), l.automations.map((a) => [a.id, !!a.deletedAt])];
    expect(lire(ecrit.load())).toEqual(lire(s.load()));
  });

  const json = (l: Ledger, changer: (j: Record<string, any>) => void) => {
    const j = JSON.parse(JSON.stringify(ecrireBudgetJson(l))) as Record<string, any>;
    changer(j);
    return { ...j, format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION };
  };
  const valider = async (l: Ledger, j: unknown) => {
    const s = await magasin(l);
    const projet = s.load();
    const b = brouillonDUnBudget(projet, j);
    if (!b.ok) throw new Error(b.message);
    const { operations } = resumeDeLAssistant(projet, b.brouillon, JOUR);
    validerLeBrouillon(s, projet, b.brouillon);
    return { operations, apres: s.load() };
  };

  it.each<[string, (j: Record<string, any>) => void]>([
    ['retire la règle', (j) => (j['automations'] = [])],
    ['la modifie pour qu’elle ne pose plus de classement', (j) => (j['automations'][0].action = { state: 'reconcile' })],
    ['la modifie pour qu’elle ne retienne plus l’opération', (j) => (j['automations'][0].selection = { labelPattern: 'AILLEURS' })],
  ])('point 8 — un budget JSON qui %s, et corrige le flux : la source telle que la validation la laisse, montrée puis écrite', async (_cas, changer) => {
    const l = avec(rapproche(depart([ligne('x')])), R);
    const { operations, apres } = await valider(l, json(l, (j) => {
      changer(j);
      j['planned_flows'].find((f: any) => f.id === 'flow-internet').action = { categoryId: 'cat-alim' };
    }));
    expect(operations.map((o) => [o.operationId, o.after.parts.map((p) => p.categoryId)])).toEqual([['x', ['cat-alim']]]);
    expect(cats(apres, 'x')).toEqual(['cat-alim']);
    calme(apres);
  });

  it('point 8 — une règle seulement ajoutée : aucune opération ne revient à sa source', async () => {
    const l = { ...avec(rapproche(depart([ligne('x')])), R), automations: [] };
    const { operations, apres } = await valider(l, json(l, (j) => (j['automations'] = [{ id: 'n', name: 'Neuve', selection: { labelPattern: 'AILLEURS' }, action: { categoryId: 'cat-alim' } }])));
    expect(operations).toEqual([]);
    expect(cats(apres, 'x')).toEqual(['cat-enfants']);
  });
});
