/**
 * #578 · points 3 et 7 · ce que l'import ou l'utilisateur a dit distinct ne se propose plus, quels que soient les
 * gestes ensuite (retour 5 de l'audit). Toutes les suites de trois gestes au plus — supprimer, défaire, repartir de
 * zéro, accepter, refuser, trancher — sur des bases fabriquées par l'import. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LedgerStore,
  acceptSamePair,
  alive,
  applyPatchToLedger,
  countedOperations,
  distinctOperationsOf,
  doublesRapprochements,
  ecrireImport,
  ecritureImport,
  exportBundleFor,
  importBundle,
  lectureDesCalculs,
  lireReleve,
  preparerReleve,
  profilDuReleve,
  refuseSamePair,
  relireReleve,
  removeOperations,
  resetOperation,
  sameOperationPairs,
  trancherDoubleRapprochement,
  undoResumption,
  withdrawDistinctPair,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { copiesByOperation } from '../src/copies.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const LIBELLES: Record<string, string> = { A: 'Boulangerie Exemple', B: 'CB BOULANGERIE EXEMPLE', C: 'BOULANGERIE EXEMPLE PARIS' };
const nom = (o: Operation) => `${Object.keys(LIBELLES).find((k) => LIBELLES[k] === o.label)}${Number(o.date.slice(8))}`;

/** Les couples de lignes dits distincts, par leurs identifiants. */
type Faits = Set<string>;
const dire = (f: Faits, a: string, b: string) => void (a !== b && f.add(a < b ? `${a} ${b}` : `${b} ${a}`));
const croiser = (f: Faits, as: string[], bs: string[]) => as.forEach((a) => bs.forEach((b) => dire(f, a, b)));

/** Les lignes de chaque mouvement, celle qui compte d'abord. */
const mouvements = (l: Ledger): string[][] => {
  const copies = copiesByOperation(l);
  const dessous = new Set([...copies.values()].flat().map((o) => o.id));
  return alive(l.operations).filter((o) => !dessous.has(o.id)).map((o) => [o.id, ...(copies.get(o.id) ?? []).map((c) => c.id)]);
};
const duMouvement = (l: Ledger, id: string) => [...new Set(mouvements(l).filter((m) => m.includes(id)).flat())];

/** Un relevé d'une source : « B6 B8 » ; `coches`, les lignes validées « même opération ». */
async function importer(s: LedgerStore, faits: Faits, lignes: string, coches = '') {
  const ls = lignes.split(' ').map((x) => ({ x, date: `${x.slice(1).padStart(2, '0')}/10/2026`, label: LIBELLES[x[0]!]! }));
  const texte = ['Date;Libellé;Montant', ...ls.map((l) => `${l.date};${l.label};-12,00`)].join('\n') + '\n';
  const releve = await lireReleve(new TextEncoder().encode(texte), 'r.csv');
  if (releve.format === 'ofx') throw new Error('OFX');
  const ledger = s.load();
  const r = relireReleve(ledger, releve.rows, profilDuReleve(ledger, releve.rows, 'r.csv', 'profil').profile);
  const profile = { ...r.profile, accountId: P };
  const p = preparerReleve(ledger, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  const decisions: Record<number, boolean> = {};
  for (const c of p.prep.candidates) {
    if (!c.probable) continue;
    const oui = coches.split(' ').includes(nom(c.operation));
    decisions[c.row.line] = oui;
    if (!oui) croiser(faits, [c.operation.id], duMouvement(ledger, c.probable.id));
  }
  const ids = p.prep.candidates.map((c) => c.operation.id);
  croiser(faits, ids, ids);
  const bilan = ecrireImport(s, ecritureImport(ledger, { prep: p.prep, decisions, profile, comptes: profile.accountMap, remember: r.remember }));
  if (bilan.resumed !== (coches ? coches.split(' ').length : 0)) throw new Error(`${lignes} : ${bilan.resumed} rapprochées`);
}

const base = (siteId: string) => LedgerStore.create({ sqlJs: SQL, siteId });

/** Chaque base : les relevés importés l'un après l'autre par une instance, puis par une autre, réunies. */
const BASES: Array<[string, Array<[string, string?]>, Array<[string, string?]>?]> = [
  ['deux lignes du même relevé, dont une copie', [['A8'], ['B6 B8', 'B8']]],
  ['une ligne décochée devant une copie', [['A8'], ['B8', 'B8'], ['B9']]],
  ['trois sources', [['A8'], ['B8', 'B8'], ['C8 C9', 'C8']]],
  ['deux copies sur deux lignes voisines', [['A7 A8'], ['B7 B8', 'B7 B8']]],
  ['deux identiques, que leur rang distingue', [['A8 A8'], ['B8', 'B8']]],
  ['deux instances', [['A8'], ['B7 B8', 'B8']], [['C8 C9']]],
  ['deux lignes d’un relevé à quatre jours, une entre elles', [['A5 A9']], [['C8']]],
  ['deux lignes d’un relevé à quatre jours, de l’autre instance', [['A9']], [['B7 C11']]],
  ['deux instances, chacune sa copie', [['A8'], ['B8', 'B8']], [['A8'], ['C8 C9', 'C8']]],
];

async function preparer(ici: Array<[string, string?]>, la: Array<[string, string?]> = []): Promise<[Ledger, Faits]> {
  const faits: Faits = new Set();
  const [a, b] = [await base('aaaa'), await base('bbbb')];
  for (const [x, coches] of ici) await importer(a, faits, x, coches);
  for (const [x, coches] of la) await importer(b, faits, x, coches);
  if (la.length) importBundle(a, JSON.parse(JSON.stringify(exportBundleFor(b, undefined, 'X'))));
  return [a.load(), faits];
}

const jumelles = (l: Ledger, id: string) => {
  const o = l.operations.find((x) => x.id === id)!;
  return alive(l.operations).filter((x) => x.id !== id && x.label === o.label && x.date === o.date).map((x) => x.id);
};

/** Un geste : le grand livre et les faits d'après. */
interface Geste {
  dit: string;
  faire: () => [Ledger, Faits];
}
function gestes(l: Ledger, faits: Faits): Geste[] {
  const out: Geste[] = [];
  const ajouter = (dit: string, suite: () => Ledger, dits: (f: Faits) => void) => out.push({ dit, faire: () => { const f = new Set(faits); dits(f); return [suite(), f]; } });
  for (const o of alive(l.operations)) {
    ajouter(`supprimer ${nom(o)}`, () => {
      const e = removeOperations(l, [o.id], true).ecriture!;
      const lu = applyPatchToLedger(l, e);
      return { ...lu, operations: lu.operations.filter((x) => !e.removedOperations!.includes(x.id)) };
    }, (f) => {
      const restent = duMouvement(l, o.id).filter((x) => x !== o.id);
      for (const autre of alive(l.operations).map((x) => x.id)) if (!restent.includes(autre) && (jumelles(l, o.id).includes(autre) || f.has(autre < o.id ? `${autre} ${o.id}` : `${o.id} ${autre}`))) croiser(f, restent, [autre]);
    });
    if (!o.resumedOperationId) continue;
    // Ce que l'opération rapproche, et ce qui la rapproche, sont deux mouvements.
    const separer = (f: Faits) => {
      const [m] = mouvements(l).filter((x) => x.includes(o.id));
      const i = m!.indexOf(o.id);
      croiser(f, m!.slice(0, i + 1), m!.slice(i + 1));
    };
    ajouter(`défaire ${nom(o)}`, () => applyPatchToLedger(l, undoResumption(l, o.id)), separer);
    ajouter(`repartir de zéro ${nom(o)}`, () => applyPatchToLedger(l, resetOperation(l, o.id)), separer);
  }
  for (const p of sameOperationPairs(l)) {
    const [a, b] = [p.firstId, p.secondId];
    ajouter('accepter', () => {
      const r = acceptSamePair(l, a, b);
      if (!r.ok) throw new Error(r.message);
      return applyPatchToLedger(l, r.patch);
    }, () => {});
    ajouter('refuser', () => applyPatchToLedger(l, refuseSamePair(l, a, b)), (f) => croiser(f, duMouvement(l, a), duMouvement(l, b)));
  }
  for (const d of doublesRapprochements(l)) for (const o of d.operations) ajouter(`garder ${nom(o)}`, () => applyPatchToLedger(l, trancherDoubleRapprochement(l, o.id)), () => {});
  return out;
}

describe('[niveau 4] #578 · retour 5 : ce qui est dit distinct le reste', () => {
  for (const [cas, ici, la] of BASES)
    it(cas, async () => {
      const [depart, faits] = await preparer(ici, la);
      const fautes: string[] = [];
      let n = 0;
      const lire = (l: Ledger, f: Faits, suite: string[]) => {
        n++;
        for (const p of sameOperationPairs(l))
          if (duMouvement(l, p.firstId).some((x) => duMouvement(l, p.secondId).some((y) => f.has(x < y ? `${x} ${y}` : `${y} ${x}`)))) fautes.push(`${suite.join(', ')} → ${[p.firstId, p.secondId].map((id) => nom(l.operations.find((o) => o.id === id)!)).join(' ')}`);
        if (suite.length < 3) for (const g of gestes(l, f)) lire(...g.faire(), [...suite, g.dit]);
      };
      lire(depart, faits, []);
      expect(n).toBeGreaterThan(20);
      expect(fautes).toEqual([]);
    });

  const comptent = (l: Ledger) => countedOperations(lectureDesCalculs(l).operations).length;
  it('les quatre cas de l’audit : tous les achats comptent', async () => {
    const id = (l: Ledger, x: string) => l.operations.find((o) => nom(o) === x)!.id;
    for (const [releves, supprimee] of [[[['A8'], ['B6 B8', 'B8']], 'A8'], [[['A8'], ['B8', 'B8'], ['B9']], 'B8']] as Array<[Array<[string, string?]>, string]>) {
      const [l] = await preparer(releves);
      expect(comptent(l)).toBe(2);
      const e = removeOperations(l, [id(l, supprimee)], true).ecriture!;
      const lu = applyPatchToLedger(l, e);
      expect(comptent({ ...lu, operations: lu.operations.filter((o) => !e.removedOperations!.includes(o.id)) })).toBe(2);
      expect(comptent(applyPatchToLedger(l, undoResumption(l, id(l, 'B8'))))).toBe(3);
    }
  });

  it('deux lignes d’un relevé à quatre jours : accepter l’une avec la ligne d’une autre source laisse deux achats', async () => {
    for (const [ici, la, x, y] of [['A5 A9', 'C8', 'A9', 'C8'], ['A9', 'B7 C11', 'A9', 'C11']] as const) {
      const [l] = await preparer([[ici]], [[la]]);
      const id = (n: string) => l.operations.find((o) => nom(o) === n)!.id;
      const r = acceptSamePair(l, id(x), id(y));
      if (!r.ok) throw new Error(r.message);
      const apres = applyPatchToLedger(l, r.patch);
      expect(sameOperationPairs(apres)).toEqual([]);
      expect(comptent(apres)).toBe(2);
    }
  });

  it('dite différente d’un mouvement à deux lignes, elle se lit une fois et se retire d’un geste', async () => {
    const [l] = await preparer([['A8'], ['B8', 'B8'], ['B9']]);
    const id = (x: string) => l.operations.find((o) => nom(o) === x)!.id;
    expect(distinctOperationsOf(l, id('B9')).map((d) => nom(d.operation))).toEqual(['B8']);
    const apres = applyPatchToLedger(l, withdrawDistinctPair(l, id('B9'), id('B8')));
    expect(distinctOperationsOf(apres, id('B9'))).toEqual([]);
    expect(sameOperationPairs(apres)).toHaveLength(1);
  });

  it('un achat par jour, deux sources : les paires gardées restent celles qui se ressemblent', async () => {
    const jours = Array.from({ length: 20 }, (_, i) => i + 1);
    const [l] = await preparer([[jours.map((j) => `A${j}`).join(' ')], [jours.map((j) => `B${j}`).join(' '), jours.map((j) => `B${j}`).join(' ')]]);
    expect(sameOperationPairs(l)).toEqual([]);
    // Au plus six jours après dans chaque relevé, et trois de l'un à l'autre.
    expect(alive(l.distinctPairs).length).toBeLessThanOrEqual((2 * 6 + 2 * 3) * 20);
  });
});
