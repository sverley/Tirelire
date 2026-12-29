/**
 * Harnais d'audit de #992, composé parmi les tests du codeur : la catégorie proposée pour une opération et
 * pour un groupe, sur l'exemple de l'application (D108) et sur des cas limites inventés (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive,
  automationProposals,
  emptyLedger,
  exampleLedger,
  JOUR_DE_L_EXEMPLE,
  LEDGER_KEYS,
  LedgerStore,
  normalizeLabel,
  readProposedCategory,
  readSimilarGroups,
  sourceCategoryProposal,
  sourceCategoryText,
  type Ledger,
  type Operation,
  type SimilarGroup,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const groupe = (l: Ledger) => readSimilarGroups(l).find((e): e is { kind: 'group' } & SimilarGroup => e.kind === 'group')!;
const nonTraitee = (l: Ledger, label: string) => alive(l.operations).find((o) => o.label === label && o.state === 'untreated')!;

function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-01-01' }, { id: 'aut', name: 'Autre', kind: 'courant', openingBalance: 0, openingDate: '2025-01-01' });
  l.categories.push(
    { id: 'courses', name: 'Courses', nature: 'expense', tirelireId: 'env' },
    { id: 'marche', name: 'Marché', nature: 'expense', parentId: 'courses' },
    { id: 'sorties', name: 'Sorties', nature: 'expense' },
    { id: 'morte', name: 'Ancienne', nature: 'expense', deletedAt: '2026-01-01T00:00:00Z' },
  );
  return l;
}
let n = 0;
function ajouter(l: Ledger, plus: Partial<Operation> = {}, ...categories: string[]): Operation {
  const label = 'CARTE EPICERIE INVENTEE';
  const o: Operation = { id: `op-${String(n++).padStart(3, '0')}`, accountId: 'cc', origin: 'imported', date: '2026-03-03', label, normalizedLabel: normalizeLabel(label), amount: -2000, state: categories.length ? 'locked' : 'untreated', ...plus };
  l.operations.push(o);
  categories.forEach((categoryId, i) => l.subOperations.push({ id: `${o.id}-${i}`, operationId: o.id, categoryId, share: i ? { kind: 'fixed', amount: -500 } : { kind: 'variable' } }));
  return o;
}
const COURSES = { categoryId: 'courses', name: 'Courses', tirelireId: 'env' };

describe('#992 · la catégorie proposée, sur l’exemple', () => {
  it('[niveau 2] d’après les classements, à défaut la banque, sinon rien ; ce qui porte une ventilation n’en a pas', () => {
    const l = exampleLedger();
    expect(groupe(l).proposedCategory).toEqual({ categoryId: 'cat-sante', name: 'Santé', tirelireId: 'env-sante', from: 'classified', count: 1 });
    expect(readProposedCategory(l, nonTraitee(l, 'CARTE PHARMACIE').id)).toEqual(groupe(l).proposedCategory);
    expect(readProposedCategory(l, nonTraitee(l, 'CARTE RESTAURANT EN FAMILLE').id)).toMatchObject({ name: 'Sorties', from: 'classified', count: 4 });
    expect(readProposedCategory(l, nonTraitee(l, 'CARTE EPICERIE DU QUARTIER').id)).toMatchObject({ name: 'Courses', from: 'bank' });
    expect(readProposedCategory(l, nonTraitee(l, 'VIR LOYER DU LOCATAIRE').id)).toBeNull();
    expect(readProposedCategory(l, alive(l.operations).find((o) => o.label === 'CARTE RESTAURANT EN FAMILLE' && o.state === 'locked')!.id)).toBeNull();
    expect(readProposedCategory(l, 'inconnue')).toBeNull();
  });

  it('[niveau 1] la ligne de commande rend la même (I12), sans rien écrire (I10) ; « sourceCategory » ne change pas', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    const e = exampleLedger();
    for (const key of LEDGER_KEYS) for (const row of e[key]) s.upsert(key, row as never);
    for (const [key, v] of Object.entries(e.settings)) if (key !== 'siteId') s.setSetting(key as never, v as never);
    const l = s.load();
    const cwd = mkdtempSync(join(tmpdir(), 'cat-992-'));
    const octets = s.export();
    writeFileSync(join(cwd, 'b.sqlite'), octets);
    const jouer = async (...[nom, ...args]: [string, ...string[]]) => {
      let sortie = '';
      const code = await executer([nom, 'b.sqlite', '--date', JOUR_DE_L_EXEMPLE, ...args], { cwd, sortie: (t) => (sortie += t), erreur: () => undefined });
      expect(code).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    const lu = (await jouer('operations-semblables'))['entries'].find((x: { kind: string }) => x.kind === 'group');
    expect(lu.proposedCategory).toMatchObject(groupe(l).proposedCategory!);
    for (const label of ['CARTE RESTAURANT EN FAMILLE', 'CARTE EPICERIE DU QUARTIER', 'VIR LOYER DU LOCATAIRE']) {
      const { id } = nonTraitee(l, label);
      const r = await jouer('operation', '--operation', id);
      const attendue = readProposedCategory(l, id);
      if (attendue) expect(r['proposedCategory']).toMatchObject(attendue);
      else expect(r['proposedCategory']).toBeNull();
      const op = l.operations.find((o) => o.id === id)!;
      expect(r['sourceCategory'].text).toBe(sourceCategoryText(op));
      expect(r['sourceCategory'].proposal?.categoryId).toBe(sourceCategoryProposal(l, op)?.categoryId);
    }
    expect(new Uint8Array(readFileSync(join(cwd, 'b.sqlite')))).toEqual(octets);
  });
});

describe('#992 · la catégorie proposée, cas limites', () => {
  const lue = (l: Ledger) => groupe(l).proposedCategory;
  const deux = (l: Ledger, ...banques: Array<string | undefined>) => banques.map((b) => ajouter(l, b ? { suggestedCategory: b } : {}));

  it('[niveau 2] la plus portée l’emporte ; une sous-catégorie et sa parente sont deux catégories ; à égalité, la banque', () => {
    const l = projet();
    const [o] = deux(l, 'Sorties', 'Sorties');
    ajouter(l, {}, 'courses');
    expect(lue(l)).toEqual({ ...COURSES, from: 'classified', count: 1 });
    ajouter(l, {}, 'marche');
    expect(lue(l)).toEqual({ categoryId: 'sorties', name: 'Sorties', from: 'bank' });
    expect(readProposedCategory(l, o!.id)).toMatchObject({ categoryId: 'sorties', from: 'bank' });
    ajouter(l, {}, 'courses');
    expect(lue(l)).toEqual({ ...COURSES, from: 'classified', count: 2 });
    expect(automationProposals(l)).toEqual([]);
  });

  it('[niveau 2] ne comptent ni plusieurs lignes, ni une catégorie supprimée, ni un classement malléable, ni un virement interne, ni une opération qui en rapproche une', () => {
    const l = projet();
    deux(l, undefined, undefined);
    ajouter(l, {}, 'courses', 'sorties');
    ajouter(l, {}, 'morte');
    ajouter(l, { state: 'reconciled' }, 'courses');
    ajouter(l, { transferAccountId: 'aut' }, 'courses');
    ajouter(l, { resumedOperationId: 'saisie' }, 'courses');
    expect(lue(l)).toBeNull();
  });

  it('[niveau 2] la banque d’un groupe : la même pour toutes celles qui en portent une, quelle que soit la forme du nom', () => {
    const cas: Array<[Array<string | undefined>, string | undefined]> = [
      [['Courses', ' courses ', undefined], 'courses'],
      [['Courses', 'Sorties'], undefined],
      [['Courses', 'Inconnue'], undefined],
      [['Inconnue', 'Courses'], undefined],
      [['Inconnue', 'Inconnue'], undefined],
      [[undefined, undefined], undefined],
    ];
    for (const [banques, attendue] of cas) {
      const l = projet();
      deux(l, ...banques);
      expect(lue(l)?.categoryId, JSON.stringify(banques)).toBe(attendue);
      if (attendue) expect(lue(l)).toEqual({ ...COURSES, from: 'bank' });
    }
  });

  it('[niveau 2] une opération d’aucun groupe propose sa banque', () => {
    const l = projet();
    const o = ajouter(l, { amount: 0, suggestedCategory: 'Loisirs', suggestedSubcategory: 'Sorties' });
    expect(readProposedCategory(l, o.id)).toMatchObject({ categoryId: 'sorties', from: 'bank' });
  });

  it('[niveau 2] celle qui n’en rapproche qu’une importée d’une autre source compte (#577)', () => {
    const l = projet();
    deux(l, undefined, undefined);
    const copie = ajouter(l, { source: 'autre' } as Partial<Operation>);
    ajouter(l, { resumedOperationId: copie.id }, 'courses');
    expect(lue(l)).toEqual({ ...COURSES, from: 'classified', count: 1 });
  });
});
