/**
 * Harnais d'audit de #537, point 10, composé parmi les tests du codeur : la mesure des automatismes proposés sur le banc inventé (#515, but 3). Apprendre sur
 * les dix premières périodes de l'apprentissage, classées à la main d'après le banc ; garder à la fin de la
 * dixième toutes les propositions sans contradiction ; mesurer sur les trois suivantes.
 */
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  alive,
  applyBulkAction,
  applyPatchToLedger,
  automationApplies,
  automationProposals,
  counterpartGroups,
  emptyLedger,
  keepAutomationProposal,
  runPipeline,
  selects,
  type Id,
  type Ledger,
} from '../src/index.js';
import { bancInvente, DEBUT, FIN_APPRENTISSAGE, GRAINE, type Attendu } from './banc-invente.js';
import { importer, projetDuBudget } from './banc-invente-comptes.js';

const banc = bancInvente(GRAINE);
const PERIODES = Array.from({ length: 13 }, (_, i) => ({ debut: addMonths(DEBUT, i), fin: addDays(addMonths(DEBUT, i + 1), -1) }));

/** Le relevé d'une période : les lignes des exports du banc datées de la période. */
function releve(p: { debut: string; fin: string }): string {
  const [entete] = banc.fichiers[0]!.csv.split(/\r?\n/);
  const lignes = banc.fichiers
    .flatMap((f) => f.csv.split(/\r?\n/).slice(1))
    .filter((l) => {
      const d = /^(\d\d)\/(\d\d)\/(\d{4});/.exec(l);
      const iso = d && `${d[3]}-${d[2]}-${d[1]}`;
      return iso && iso >= p.debut && iso <= p.fin;
    });
  return [entete, ...lignes].join('\n') + '\n';
}

function sansBudget(): Ledger {
  const l = emptyLedger({ periodStartDay: 28 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: DEBUT });
  return l;
}

function mesurer(depart: Ledger) {
  let ledger = depart;
  const parCle = new Map(banc.attendus.map((o) => [`${o.date}|${o.amount}|${o.label}`, o]));
  const attenduDe = new Map<Id, Attendu>();
  const importerPeriode = (p: (typeof PERIODES)[number]) => {
    const lu = importer(ledger, releve(p));
    ledger = lu.ledger;
    for (const o of lu.nouvelles) attenduDe.set(o.id, parCle.get(`${o.date}|${o.amount}|${o.label}`)!);
    const dates = lu.nouvelles.map((o) => o.date).sort();
    runPipeline(ledger, dates[0]!, addDays(dates[dates.length - 1]!, 1), (x) => (ledger = applyPatchToLedger(ledger, x)));
    return lu.nouvelles.map((o) => o.id);
  };
  const idDe = (nom: string) => alive(ledger.categories).find((c) => c.name === nom)?.id;

  for (const p of PERIODES.slice(0, 10)) {
    for (const id of importerPeriode(p)) {
      const { categorie, amount } = attenduDe.get(id)!;
      if (!categorie) continue;
      if (!idDe(categorie)) ledger = { ...ledger, categories: [...ledger.categories, { id: `cat-${categorie}`, name: categorie, nature: amount < 0 ? 'expense' : 'income' }] };
      ledger = applyPatchToLedger(ledger, applyBulkAction(ledger, [id], { categoryId: idDe(categorie)!, state: 'lock' }));
    }
  }

  // Les groupes qui comptent trois opérations au moins d'une même catégorie, sans contradiction.
  const clesDe = (l: Ledger) => new Map(counterpartGroups(l).flatMap((g) => g.operations.map((o) => [o.id, `${o.accountId}|${Math.sign(o.amount)}|${g.counterpart ?? ''}|${g.payment ?? ''}`] as const)));
  const categoriesDe = new Map<string, string[]>();
  const cles = clesDe(ledger);
  for (const o of alive(ledger.operations)) {
    const c = attenduDe.get(o.id)?.categorie;
    const k = cles.get(o.id);
    if (o.state === 'locked' && !o.plannedFlowId && !o.transferAccountId && c && k) categoriesDe.set(k, [...(categoriesDe.get(k) ?? []), c]);
  }
  const vus = new Set([...categoriesDe].filter(([, cs]) => cs.length >= 3 && new Set(cs).size === 1).map(([k]) => k));

  const proposes = automationProposals(ledger);
  // Points 3, 4 et 7, sur chaque proposition : sa sélection reconnaît celles qui la fondent et aucune d'un flux ou
  // d'un virement interne ; gardée seule, elle change exactement les opérations qu'elle annonce.
  for (const p of proposes) {
    const retenues = alive(ledger.operations).filter((o) => selects(p.selection, o));
    expect(p.founders.filter((f) => !retenues.some((o) => o.id === f.operationId)), p.key).toEqual([]);
    expect(retenues.filter((o) => o.plannedFlowId || o.resumedOperationId || o.transferAccountId), p.key).toEqual([]);
    const r = keepAutomationProposal(ledger, p.key);
    expect(r.ok, p.key).toBe(!p.contradictions.length);
    if (r.ok) expect(r.ecriture.operations.map((o) => o.id).sort(), p.key).toEqual(p.wouldClassify.map((o) => o.operationId).sort());
  }
  const gardes = new Set<Id>();
  for (const p of proposes.filter((x) => !x.contradictions.length)) {
    const r = keepAutomationProposal(ledger, p.key);
    if (!r.ok) continue;
    gardes.add(r.automation.id);
    ledger = applyPatchToLedger({ ...ledger, automations: [...ledger.automations, r.automation] }, r.ecriture);
  }

  const suivies = new Set(PERIODES.slice(10).flatMap(importerPeriode));
  const automatismes = ledger.automations.filter((a) => gardes.has(a.id));
  const apres = clesDe(ledger);
  let classees = 0;
  let justes = 0;
  let attendues = 0;
  let couvertes = 0;
  const reclassees: string[] = [];
  const manquees: string[] = [];
  for (const o of alive(ledger.operations)) {
    if (!suivies.has(o.id)) continue;
    const parUnGarde = automatismes.some((a) => automationApplies(a, o));
    if (o.plannedFlowId && parUnGarde) reclassees.push(o.label);
    const categorie = attenduDe.get(o.id)!.categorie;
    const porte = ledger.subOperations.find((s) => s.operationId === o.id && !s.deletedAt)?.categoryId;
    if (parUnGarde && categorie) {
      classees++;
      if (porte === idDe(categorie)) justes++;
    }
    if (!o.plannedFlowId && !o.transferAccountId && vus.has(apres.get(o.id) ?? '')) {
      attendues++;
      if (parUnGarde && porte) couvertes++;
      else manquees.push(o.label);
    }
  }
  return { proposes: proposes.length, gardes: gardes.size, classees, justes, attendues, couvertes, reclassees, manquees };
}

describe('[niveau 2] #537 · point 10 : la mesure sur le banc inventé', () => {
  it.each([
    ['budget appliqué, comptes réels', () => projetDuBudget(banc.budget)],
    ['sans budget (U5)', async () => sansBudget()],
  ] as const)('[niveau 2] %s : 95 % au moins de justes, 80 %% au moins de classées, aucune opération d’un flux reclassée', async (_nom, depart) => {
    expect(PERIODES[12]!.fin).toBe(FIN_APPRENTISSAGE);
    const m = mesurer(await depart());
    if (process.env.MESURE) console.log(JSON.stringify(m, null, 1));
    expect(m.gardes).toBeGreaterThan(0);
    expect(m.classees).toBeGreaterThan(20);
    expect(m.justes / m.classees).toBeGreaterThanOrEqual(0.95);
    expect(m.attendues).toBeGreaterThan(20);
    expect(m.couvertes / m.attendues, `manquées : ${m.manquees.join(' ; ')}`).toBeGreaterThanOrEqual(0.8);
    expect(m.reclassees).toEqual([]);
  });
});
