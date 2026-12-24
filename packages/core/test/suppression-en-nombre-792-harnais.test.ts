/**
 * Harnais d'audit de #792, composé des tests du codeur : supprimer d'un geste beaucoup d'opérations rapprochées
 * rend ce que rend la suppression de chaque groupe d'opérations liées à part, et sans attente. Fichiers inventés (D84).
 * Le résultat au niveau 0 — une ligne qui reste, mal réécrite, est perdue pour l'utilisateur —, comme les suppressions
 * groupées de #578 ; la durée au niveau 3. Ce que rend chaque groupe seul est gardé par les harnais de #577 et #578.
 */
import { describe, expect, it } from 'vitest';
import { applyPatchToLedger, exampleLedger, removeOperations, type Ledger, type Operation } from '../src/index.js';
import { resumeCopy } from '../src/copies.js';

const P = 'acc-principal';
const N = 600;

const vide = (): Ledger => {
  const l = exampleLedger();
  return { ...l, operations: [], subOperations: [] };
};
const jour = (i: number) => new Date(Date.UTC(2025, 0, 1 + (i % 600))).toISOString().slice(0, 10);
const op = (id: string, i: number, x: Partial<Operation> = {}): Operation => {
  const label = `CARTE MAGASIN${i % 90} VILLE${i}`;
  return { id, accountId: P, origin: 'imported', date: jour(i), label, normalizedLabel: label, amount: -(1000 + i), state: 'untreated', ...x };
};

/** `n` groupes d'opérations liées, chacun construit à part : ce qu'un groupe porte ne dépend pas des autres. */
type Groupe = (l: Ledger, i: number) => void;
const ajouter = (l: Ledger, ...ops: Operation[]) => void l.operations.push(...ops);
const poser = (l: Ledger, p: ReturnType<typeof resumeCopy>) => {
  const q = applyPatchToLedger(l, p);
  l.operations = q.operations;
  l.subOperations = q.subOperations;
};
/** Une opération classée — une sur trois verrouillée —, et ses copies de `sources` sources, chacune la suivante. */
const sources = (combien: number): Groupe => (l, i) => {
  const s1 = op(`s1-${i}`, i, { state: i % 3 ? 'reconciled' : 'locked' });
  ajouter(l, s1);
  l.subOperations.push({ id: `${s1.id}-p`, operationId: s1.id, categoryId: i % 2 ? 'cat-enfants' : 'cat-alim', share: { kind: 'variable' } });
  for (let s = 2; s <= combien; s++) {
    const o = op(`s${s}-${i}`, i, { label: `ACHAT ${i}`, normalizedLabel: `ACHAT ${i}` });
    ajouter(l, o);
    poser(l, resumeCopy(l, o, l.operations.find((x) => x.id === `s${s - 1}-${i}`)!));
  }
};
const saisies: Groupe = (l, i) => {
  ajouter(l, op(`saisie-${i}`, i, { origin: 'manual', state: 'locked' }), op(`s1-${i}`, i, { resumedOperationId: `saisie-${i}`, state: 'reconciled' }));
  l.subOperations.push({ id: `p-${i}`, operationId: `s1-${i}`, categoryId: 'cat-enfants', share: { kind: 'variable' } });
};
const virements: Groupe = (l, i) => {
  const vers = 'acc-livret';
  ajouter(l, op(`s1-${i}`, i, { state: 'reconciled', transferAccountId: vers, transferOperationId: `autre-${i}` }), op(`autre-${i}`, i, { accountId: vers, amount: 1000 + i, state: 'reconciled', transferAccountId: P, transferOperationId: `s1-${i}` }), op(`s2-${i}`, i));
  poser(l, resumeCopy(l, l.operations.find((x) => x.id === `s2-${i}`)!, l.operations.find((x) => x.id === `s1-${i}`)!));
};

const fichier = (groupe: Groupe, autres = 0): Ledger => {
  const l = vide();
  for (let i = 0; i < N; i++) {
    const seul = vide();
    groupe(seul, i);
    l.operations.push(...seul.operations);
    l.subOperations.push(...seul.subOperations);
  }
  for (let i = 0; i < autres; i++) ajouter(l, op(`x-${i}`, i));
  return l;
};
const nommees = (...prefixes: string[]) => (i: number) => prefixes.map((p) => `${p}-${i}`);

const CAS: Array<[nom: string, groupe: Groupe, ids: (i: number) => string[], autres?: number]> = [
  ['sans copie', sources(1), nommees('s1')],
  ['deux sources, la dernière venue', sources(2), nommees('s2')],
  ['deux sources, celle qui était là', sources(2), nommees('s1')],
  ['deux sources, toutes', sources(2), nommees('s1', 's2')],
  ['trois sources, la première', sources(3), nommees('s1')],
  ['trois sources, celle du milieu', sources(3), nommees('s2')],
  ['trois sources, la dernière venue', sources(3), nommees('s3')],
  ['trois sources, toutes', sources(3), nommees('s1', 's2', 's3')],
  ['les saisies rapprochées', saisies, nommees('saisie')],
  ['l’autre côté des virements', virements, nommees('autre')],
  ['6 000 autres opérations, la dernière venue', sources(2), nommees('s2'), 6000],
  ['6 000 autres opérations, sans copie', sources(1), nommees('s1'), 6000],
];
const toutes = (ids: (i: number) => string[]) => Array.from({ length: N }, (_, i) => i).flatMap(ids);

describe.each(CAS)('#792 · %s', (_nom, groupe, ids, autres = 0) => {
  it(`[niveau 3] 2 et 3. ${N} d’un geste se calculent en moins ${autres ? 'de deux secondes' : 'd’une seconde'}`, { timeout: 60_000 }, () => {
    const l = fichier(groupe, autres);
    let ms = Infinity;
    // La meilleure de deux : ce qu'une machine occupée ajoute n'est pas du calcul.
    for (let k = 0; k < 2 && ms >= (autres ? 2000 : 1000); k++) {
      const t = performance.now();
      const r = removeOperations(l, toutes(ids), true);
      ms = performance.now() - t;
      expect(r.ecriture!.removedOperations).toHaveLength(toutes(ids).length);
    }
    expect(ms, `${Math.round(ms)} ms`).toBeLessThan(autres ? 2000 : 1000);
  });

  // Le résultat des deux derniers cas est celui des premiers : les autres opérations n'y changent que la durée.
  if (autres) return;
  it('[niveau 0] 1. le geste rend ce que rend chaque groupe supprimé à part, et sans accord nomme les mêmes qui retiennent', { timeout: 60_000 }, () => {
    const l = fichier(groupe);
    const parId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : 1));
    const seuls = Array.from({ length: N }, (_, i) => {
      const seul = vide();
      groupe(seul, i);
      return { sans: removeOperations(seul, ids(i), false), avec: removeOperations(seul, ids(i), true) };
    });
    const avec = removeOperations(l, toutes(ids), true);
    expect(parId(avec.ecriture!.operations)).toEqual(parId(seuls.flatMap((s) => s.avec.ecriture!.operations)));
    expect(parId(avec.ecriture!.subOperations)).toEqual(parId(seuls.flatMap((s) => s.avec.ecriture!.subOperations)));
    expect([...avec.ecriture!.removedSubOperations!].sort()).toEqual(seuls.flatMap((s) => s.avec.ecriture!.removedSubOperations!).sort());
    expect([...avec.ecriture!.removedOperations!].sort()).toEqual(toutes(ids).sort());
    const sans = removeOperations(l, toutes(ids), false);
    expect(parId(sans.blockers)).toEqual(parId(seuls.flatMap((s) => s.sans.blockers)));
    expect(!!sans.ecriture).toBe(seuls.every((s) => !!s.sans.ecriture));
  });
});
