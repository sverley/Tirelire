/**
 * #515 — Faire les comptes sur le banc inventé (but 2) : le budget JSON appliqué à un projet vierge,
 * puis chaque export importé, mois après mois, comme l'écran Import l'importe (lecture, préparation,
 * écriture, puis la chaîne automatique, `runPipeline`). Après chaque import, l'utilisateur confirme les
 * propositions qui désignent le flux que le banc attend de l'opération, et seulement celles-là.
 *
 * Ce module n'est pas un test : les tests du banc le lisent. Il garde, mois par mois, ce que
 * l'application dit juste après la chaîne automatique, avant toute confirmation : les propositions
 * en attente et les occurrences dites « attendues, non reçues ».
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import {
  addDays,
  alive,
  appliquerBudget,
  applyMatch,
  applyPatchToLedger,
  distinctPair,
  pairsAnsweredByImport,
  importerBudgetJson,
  LedgerStore,
  missingFlows,
  newProfileFromRows,
  parseCsv,
  parseRows,
  prepareImport,
  runPipeline,
  type Id,
  type ISODate,
  type Ledger,
  type MatchProposal,
  type MissingFlow,
  type Operation,
} from '../src/index.js';
import { DEBUT, DEBUT_SUIVI, FIN, finDuMois, type Attendu, type BancInvente } from './banc-invente.js';

// Le binaire est donné à sql.js : ce module sert aussi aux tests de l'écran, sous jsdom (`ecran.ts` fait de même).
const SQL = await initSqlJs({ wasmBinary: readFileSync(createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm')) as unknown as ArrayBuffer });

/** Applique un budget JSON à un projet vierge, comme l'écran du budget JSON, et rend le projet relu (but 1). */
export async function projetDuBudget(budget: Record<string, unknown>, site = 'banc'): Promise<Ledger> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: site });
  const lu = importerBudgetJson(budget, store.load());
  if (!lu.ok) throw new Error(lu.message);
  appliquerBudget(store, lu.application);
  const repris = await LedgerStore.create({ sqlJs: SQL, siteId: site, bytes: store.export() });
  const ledger = repris.load();
  store.close();
  repris.close();
  return ledger;
}

/** Ce que l'application dit après l'import d'un mois, avant toute confirmation. */
export interface ApresImport {
  mois: string;
  fin: ISODate;
  /** Les propositions de reprise en attente (non appliquées d'office). */
  propositions: MatchProposal[];
  /** Les occurrences dites « attendues, non reçues » à la fin du mois. */
  manques: MissingFlow[];
}

export interface Comptes {
  /** Le projet à la fin de l'historique, propositions attendues confirmées. */
  ledger: Ledger;
  mois: ApresImport[];
  /** L'attendu de chaque opération importée, par son identifiant. */
  attenduDe: Map<Id, Attendu>;
}

const cle = (date: ISODate, amount: number, label: string) => `${date}|${amount}|${label}`;

/** Importe un export comme l'écran Import (`Import.svelte`) : toutes les lignes nouvelles, y compris les doublons probables, que l'utilisateur garde. */
export function importer(ledger: Ledger, csv: string): { ledger: Ledger; nouvelles: Operation[] } {
  const rows = parseCsv(csv);
  const profil = { ...newProfileFromRows('profil-banque', 'Banque', rows), accountId: 'acc-principal' };
  const lu = parseRows(rows, profil);
  if (lu.errors.length) throw new Error(`export illisible : ${lu.errors.map((e) => e.message).join(' ; ')}`);
  const prep = prepareImport(ledger, lu.rows, profil);
  const nouvelles = prep.candidates.filter((c) => !c.exact).map((c) => c.operation);
  // Les doublons probables gardés et les lignes d'un même relevé sont des opérations différentes (#578), comme l'écrit `ecrireImport`.
  const gardees = prep.candidates.flatMap((c) => (!c.exact && c.probable ? [distinctPair(c.operation.id, c.probable.id)] : []));
  const ecrit = { ...ledger, operations: [...ledger.operations, ...nouvelles], distinctPairs: [...ledger.distinctPairs, ...gardees] };
  const distinctes = pairsAnsweredByImport(ecrit, new Set(prep.candidates.map((c) => c.operation.id)), new Set(nouvelles.map((o) => o.id)));
  return { ledger: { ...ecrit, distinctPairs: [...ecrit.distinctPairs, ...distinctes] }, nouvelles };
}

/** Fait les comptes : budget appliqué, puis chaque mois importé et ses propositions attendues confirmées. */
export async function faireLesComptes(banc: BancInvente, budget: Record<string, unknown> = banc.budget): Promise<Comptes> {
  let ledger = await projetDuBudget(budget);
  const parCle = new Map<string, Attendu>();
  for (const o of banc.attendus) parCle.set(cle(o.date, o.amount, o.label), o);
  const attenduDe = new Map<Id, Attendu>();
  const mois: ApresImport[] = [];
  for (const f of banc.fichiers) {
    const lu = importer(ledger, f.csv);
    ledger = lu.ledger;
    for (const o of lu.nouvelles) attenduDe.set(o.id, parCle.get(cle(o.date, o.amount, o.label))!);
    const dates = lu.nouvelles.map((o) => o.date).sort();
    if (!dates.length) continue;
    const rapport = runPipeline(ledger, dates[0]!, addDays(dates[dates.length - 1]!, 1), (p) => (ledger = applyPatchToLedger(ledger, p)));
    const fin = finDuMois(f.mois);
    const depuis = addDays(`${f.mois}-01`, -45) < DEBUT ? DEBUT : addDays(`${f.mois}-01`, -45);
    mois.push({ mois: f.mois, fin, propositions: rapport.proposals, manques: missingFlows(ledger, depuis, fin) });
    // L'utilisateur confirme ce qui désigne le flux attendu, une occurrence et une opération une fois.
    for (const p of rapport.proposals) {
      if (attenduDe.get(p.operationId)?.fluxAttendu !== p.flowId) continue;
      const ops = alive(ledger.operations);
      const op = ops.find((o) => o.id === p.operationId);
      if (!op || op.plannedFlowId || op.resumedOperationId) continue;
      if (ops.some((o) => o.plannedFlowId === p.flowId && o.plannedDate === p.expectedDate)) continue;
      ledger = applyPatchToLedger(ledger, applyMatch(ledger, p));
    }
  }
  return { ledger, mois, attenduDe };
}

/** Les mois du suivi. */
export function moisDuSuivi(c: Comptes): ApresImport[] {
  return c.mois.filter((m) => m.fin >= DEBUT_SUIVI);
}

/**
 * La part des entrées et celle des sorties du suivi, en sommes, que les flux et les ordres reconnaissent
 * (point 11) : les opérations qu'un flux reprend, ou dont un ordre connaît la destination. Son seuil,
 * #512 l'a fixé (`banc-invente-defauts-harnais.test.ts`) ; les retours que #533 propose ne la relèvent
 * pas : rien ne s'écrit avant le geste de l'utilisateur.
 */
export function partsReconnues(ledger: Ledger, debut: ISODate = DEBUT_SUIVI, fin: ISODate = FIN): { entrees: number; sorties: number } {
  let e = 0;
  let eR = 0;
  let s = 0;
  let sR = 0;
  for (const o of alive(ledger.operations)) {
    if (o.accountId !== 'acc-principal' || o.origin !== 'imported' || o.date < debut || o.date > fin) continue;
    const reconnue = !!o.plannedFlowId || !!o.transferAccountId;
    if (o.amount > 0) {
      e += o.amount;
      if (reconnue) eR += o.amount;
    } else {
      s -= o.amount;
      if (reconnue) sR -= o.amount;
    }
  }
  return { entrees: e ? eR / e : 0, sorties: s ? sR / s : 0 };
}
