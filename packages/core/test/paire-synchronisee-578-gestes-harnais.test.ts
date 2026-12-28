/**
 * Harnais d'audit de #578, composé des tests du codeur · points 1, 3 et 7 · tous les achats comptent jusqu'à un geste, et ce que l'import ou l'utilisateur a dit distinct ne
 * se propose plus. Toutes les suites de trois gestes au plus — supprimer, défaire, repartir de zéro, accepter, refuser,
 * trancher, puis importer et synchroniser — sur des bases fabriquées par l'import. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LedgerStore,
  acceptSamePair,
  accountBalance,
  alive,
  applyPatchToLedger,
  countedOperations,
  distinctOperationsOf,
  distinctPair,
  doublesRapprochements,
  ecrireImport,
  ecritureImport,
  exportBundleFor,
  importBundle,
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
  writeEcriture,
  type Account,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { copiesByOperation } from '../src/copies.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const LIBELLES: Record<string, string> = { A: 'Boulangerie Exemple', B: 'CB BOULANGERIE EXEMPLE', C: 'BOULANGERIE EXEMPLE PARIS', D: 'DUPONT GARAGE', M: 'MARTIN LYON', G: 'DUPONT GARAGE MARTIN LYON' };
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

/** Une base neuve : les instances en partent, et tiennent ainsi le même jeu de données (D100). */
const NEUVE = (await LedgerStore.create({ sqlJs: SQL })).export();
const base = (siteId: string) => relie({ sqlJs: SQL, bytes: NEUVE, instance: { siteId } });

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
  ['deux libellés sans rapport, un troisième qui les réunit', [['D5 M9']], [['G8']]],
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

/** Point 1 : les lignes vivantes, moins celles qu'un rapprochement écrit fait rapprocher. */
const attendues = (l: Ledger) => {
  const vivantes = alive(l.operations);
  const rapprochees = new Set(vivantes.map((o) => o.resumedOperationId));
  return vivantes.filter((o) => !rapprochees.has(o.id)).length;
};
const compte = { id: P, name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' } as Account;
const comptent = (l: Ledger) => accountBalance(compte, { ...l, accounts: [compte] }, '2026-10-31') / -1200;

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
    }, () => {});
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

describe('[niveau 1] #578 · 1, 3 et 7. les suites de gestes', () => {
  for (const [cas, ici, la] of BASES)
    it(cas, async () => {
      const [depart, faits] = await preparer(ici, la);
      const fautes: string[] = [];
      let n = 0;
      const lire = (l: Ledger, f: Faits, suite: string[]) => {
        n++;
        const dit = suite.join(', ');
        if (comptent(l) !== attendues(l) || countedOperations(l.operations).length !== attendues(l)) fautes.push(`${dit} : ${comptent(l)} comptent, ${attendues(l)} attendues`);
        const dites = new Set(alive(l.distinctPairs).map((p) => p.id));
        for (const p of sameOperationPairs(l)) {
          const [as, bs] = [duMouvement(l, p.firstId), duMouvement(l, p.secondId)];
          const separees = as.some((x) => bs.some((y) => dites.has(distinctPair(x, y).id)));
          // Une instance seule, sans suppression : rien de ce que l'import ou un geste a dit distinct ne revient.
          const revient = !la && !dit.includes('supprimer') && as.some((x) => bs.some((y) => f.has(x < y ? `${x} ${y}` : `${y} ${x}`)));
          if (separees || revient) fautes.push(`${dit} → ${[p.firstId, p.secondId].map((id) => nom(l.operations.find((o) => o.id === id)!)).join(' ')}`);
        }
        if (suite.length < 3) for (const g of gestes(l, f)) lire(...g.faire(), [...suite, g.dit]);
      };
      lire(depart, faits, []);
      expect(n).toBeGreaterThan(20);
      expect(fautes).toEqual([]);
    });

  it('importer, synchroniser, accepter, défaire et supprimer, sur deux instances', { timeout: 60_000 }, async () => {
    const fautes: string[] = [];
    const ouvrir = (bytes: Uint8Array, siteId: string) => relie({ sqlJs: SQL, bytes, instance: { siteId } });
    const vers = (de: LedgerStore, a: LedgerStore) => void importBundle(a, JSON.parse(JSON.stringify(exportBundleFor(de, undefined, 'X'))));
    const GESTES: Array<[string, (a: LedgerStore, b: LedgerStore) => unknown]> = [
      ['importer ici', (a) => importer(a, new Set(), 'A8 A12')],
      ['importer là', (_a, b) => importer(b, new Set(), 'C10')],
      ['synchroniser', (a, b) => (vers(a, b), vers(b, a), vers(a, b))],
      ...(['ici', 'là'] as const).flatMap((ou, i): Array<[string, (a: LedgerStore, b: LedgerStore) => unknown]> => [
        [`accepter ${ou}`, (...s) => {
          const l = s[i]!.load();
          const p = sameOperationPairs(l)[0];
          const r = p && acceptSamePair(l, p.firstId, p.secondId);
          if (r?.ok) writeEcriture(s[i]!, r.patch);
        }],
        [`défaire ${ou}`, (...s) => {
          const l = s[i]!.load();
          const o = alive(l.operations).find((x) => x.resumedOperationId);
          if (o) writeEcriture(s[i]!, undoResumption(l, o.id));
        }],
      ]),
      ['supprimer ici', (a) => {
        const l = a.load();
        const o = alive(l.operations).sort((x, y) => (x.id < y.id ? -1 : 1))[0];
        if (o) writeEcriture(a, removeOperations(l, [o.id], true).ecriture!);
      }],
    ];
    const [a0, b0] = [await base('aaaa'), await base('bbbb')];
    await importer(a0, new Set(), 'A5 A9');
    await importer(b0, new Set(), 'B7 B11');
    GESTES[2]![1](a0, b0);
    const lire = async (octets: [Uint8Array, Uint8Array], suite: string[]) => {
      if (suite.length === 3) return;
      for (const [dit, faire] of GESTES) {
        const [a, b] = [await ouvrir(octets[0], 'aaaa'), await ouvrir(octets[1], 'bbbb')];
        await faire(a, b);
        const ici = [...suite, dit];
        for (const s of [a, b]) if (comptent(s.load()) !== attendues(s.load())) fautes.push(`${ici.join(', ')} : ${comptent(s.load())} comptent, ${attendues(s.load())} attendues`);
        await lire([a.export(), b.export()], ici);
        a.close();
        b.close();
      }
    };
    await lire([a0.export(), b0.export()], []);
    expect(fautes).toEqual([]);
  });

  it('un accord laisse compter chaque autre achat : retours 5 et 6, libellés réunis par un troisième', async () => {
    for (const [ici, la, x, y] of [['A5 A9', 'C8', 'A9', 'C8'], ['A9', 'B7 C11', 'A9', 'C11'], ['D5 M9', 'G8', 'M9', 'G8'], ['D10 M9', 'G8', 'M9', 'G8']] as const) {
      const [l] = await preparer([[ici]], [[la]]);
      expect(comptent(l)).toBe(3);
      const id = (n: string) => l.operations.find((o) => nom(o) === n)!.id;
      const p = sameOperationPairs({ ...l, operations: l.operations.filter((o) => [x, y].includes(nom(o) as never)) })[0]!;
      expect([p.firstId, p.secondId].sort()).toEqual([id(x), id(y)].sort());
      // L'accord, que la paire soit celle qui se propose d'abord ou non.
      const r = acceptSamePair({ ...l, operations: l.operations.filter((o) => [x, y].includes(nom(o) as never)) }, id(x), id(y));
      if (!r.ok) throw new Error(r.message);
      expect(comptent(applyPatchToLedger(l, r.patch)), `${ici} / ${la}`).toBe(2);
    }
  });

  it('une ligne à deux dates : deux achats comptent après l’accord', async () => {
    const [lu] = await preparer([['A8']], [['B5 A12']]);
    const id = (l: Ledger, n: string) => l.operations.find((o) => nom(o) === n)!.id;
    const l: Ledger = { ...lu, operations: lu.operations.map((o) => (nom(o) === 'A8' ? { ...o, postingDate: '2026-10-11' } : o)) };
    expect(comptent(l)).toBe(3);
    const p = sameOperationPairs(l)[0]!;
    expect([p.firstId, p.secondId]).toContain(id(l, 'A8'));
    const r = acceptSamePair(l, p.firstId, p.secondId);
    if (!r.ok) throw new Error(r.message);
    expect(comptent(applyPatchToLedger(l, r.patch))).toBe(2);
  });

  it('[niveau 2] dite différente d’un mouvement à deux lignes, elle se lit une fois et se retire d’un geste', async () => {
    const [l] = await preparer([['A8'], ['B8', 'B8'], ['B9']]);
    const id = (x: string) => l.operations.find((o) => nom(o) === x)!.id;
    expect(distinctOperationsOf(l, id('B9')).map((d) => nom(d.operation))).toEqual(['B8']);
    const apres = applyPatchToLedger(l, withdrawDistinctPair(l, id('B9'), id('B8')));
    expect(distinctOperationsOf(apres, id('B9'))).toEqual([]);
    expect(sameOperationPairs(apres)).toHaveLength(1);
  });

  it('[niveau 2] un achat par jour, deux sources : les paires gardées restent celles qui se ressemblent', async () => {
    const jours = Array.from({ length: 20 }, (_, i) => i + 1);
    const [l] = await preparer([[jours.map((j) => `A${j}`).join(' ')], [jours.map((j) => `B${j}`).join(' '), jours.map((j) => `B${j}`).join(' ')]]);
    expect(sameOperationPairs(l)).toEqual([]);
    // Au plus trois jours après dans chaque relevé, et trois de l'un à l'autre.
    expect(alive(l.distinctPairs).length).toBeLessThanOrEqual((2 * 3 + 2 * 3) * 20);
  });
});
