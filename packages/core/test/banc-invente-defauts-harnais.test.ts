/**
 * Harnais d'audit de #515 — ce que l'application fait du banc. Niveau 2 (D83, point 14) : les buts 1
 * et 2, les préalables et les tests de défaut ; niveau 4 : la part reconnue (point 11), sans seuil.
 *
 * #515 — Les buts 1 et 2 sur le banc inventé (point 10), la part reconnue (point 11), et un test par
 * défaut constaté le 19/12, attendu en échec (tableau C, points 12 à 15) ; T11, qui se décide à
 * l'écran, est dans `apps/web/test/banc-invente-bilan-ecran-harnais.test.ts`.
 *
 * Un test de défaut tourne à chaque lancement de son niveau (`it.fails`) : tant que le défaut est là,
 * son échec est le résultat attendu ; le jour où son ticket le corrige, il passe et le lancement
 * rougit, jusqu'à ce que la PR du ticket retire la marque. Ses données se vérifient par les tests
 * ordinaires de `banc-invente-harnais.test.ts` (point 8) ; ce que l'application en fait avant l'affirmation —
 * une proposition, un virement du plan — par les préalables ordinaires ci-dessous (point 13) : dans
 * le test de défaut, seule l'affirmation de la troisième colonne du tableau peut échouer.
 */
import { describe, expect, it } from 'vitest';
import {
  addMonths,
  alive,
  computePlan,
  decodeBytes,
  defaultMainAccount,
  detectSeries,
  ecrireBudgetJson,
  missingFlows,
  emptyLedger,
  newProfileFromRows,
  parseCsv,
  parseDate,
  parseRows,
  readAlerts,
  readDetectedSeries,
  type Id,
  type ISODate,
  type Ledger,
} from '../src/index.js';
import { bancInvente, DEBUT, DEBUT_SUIVI, FIN, GRAINE, MOIS_AGREGATEUR, type Attendu } from './banc-invente.js';
import { faireLesComptes, importer, moisDuSuivi, partsReconnues, projetDuBudget } from './banc-invente-comptes.js';

const banc = bancInvente(GRAINE);
const comptes = await faireLesComptes(banc);
const final = comptes.ledger;
const suivi = moisDuSuivi(comptes);

/** L'identifiant de l'opération importée pour chaque attendu, et l'inverse. */
const opDe = new Map<Attendu, Id>();
for (const [id, a] of comptes.attenduDe) if (!opDe.has(a)) opDe.set(a, id);
const opsFinales = new Map(alive(final.operations).map((o) => [o.id, o]));
const proposeesPour = new Map<Id, Set<Id>>();
for (const m of comptes.mois) for (const p of m.propositions) proposeesPour.set(p.operationId, new Set([...(proposeesPour.get(p.operationId) ?? []), p.flowId]));

const occ = (flowId: Id, date: ISODate) => `${flowId}|${date}`;
/** Les occurrences dites « attendues, non reçues » juste après la chaîne automatique, sur les mois du suivi. */
const ditesNonRecues = new Set(suivi.flatMap((m) => m.manques.filter((x) => x.expectedDate >= DEBUT_SUIVI).map((x) => occ(x.flowId, x.expectedDate))));
const estSalaire = (id: Id) => id === 'flow-salaire' || id === 'flow-salaire-apres';
const moisDeLOccurrence = (d: ISODate) => parseDate(d).m;

/** Les cas du tableau C que le but 2 ne tient pas aujourd'hui : T4 (l'ordre du « Livret A »), T6 (« Allocations », les primes), T8 (la cantine en juillet et en août). */
function casDuTableauC(flowId: Id, date: ISODate): boolean {
  if (flowId === 'flow-vir-livret' || flowId === 'flow-caf') return true;
  if (estSalaire(flowId) && [6, 12].includes(moisDeLOccurrence(date))) return true;
  if (flowId === 'flow-cantine' && [7, 8].includes(moisDeLOccurrence(date))) return true;
  return false;
}

/** L'historique entier, importé sans budget (U4) : le compte principal par défaut, et les opérations. */
function sansBudget(): { ledger: Ledger; derniere: ISODate } {
  let ledger: Ledger = { ...emptyLedger(), accounts: [defaultMainAccount()] };
  for (const f of banc.fichiers) ledger = importer(ledger, f.csv).ledger;
  const derniere = alive(ledger.operations).reduce((m, o) => (o.date > m ? o.date : m), DEBUT);
  return { ledger, derniere };
}

describe('[niveau 2] #515 · point 10. les buts 1 et 2 sur le banc', () => {
  it('[niveau 2] but 1 : le budget JSON, en comptes réels, s’applique à un projet vierge et s’y relit tel quel', async () => {
    const projet = await projetDuBudget(banc.budget);
    expect(ecrireBudgetJson(projet)).toEqual(banc.budget);
    expect(() => computePlan(projet, FIN)).not.toThrow();
  });

  it('[niveau 2] but 1 : le même, en tirelires d’un seul compte, s’applique à un projet vierge et s’y relit tel quel', async () => {
    const projet = await projetDuBudget(banc.budgetTirelires, 'banc-tirelires');
    expect(ecrireBudgetJson(projet)).toEqual(banc.budgetTirelires);
    expect(projet.tirelires.every((t) => t.placement.every((p) => p.accountId !== 'acc-livret'))).toBe(true);
    expect(() => computePlan(projet, FIN)).not.toThrow();
  });

  it('[niveau 2] but 2 : importées mois après mois, les opérations prévues au plan sont rapprochées de leur flux, d’office ou sur confirmation (hors cas du tableau C)', () => {
    const ecarts: string[] = [];
    for (const [a, id] of opDe) {
      const op = opsFinales.get(id)!;
      if (a.fluxAttendu && op.plannedFlowId !== a.fluxAttendu && !casDuTableauC(a.fluxAttendu, op.plannedDate ?? a.date))
        if (!(estSalaire(a.fluxAttendu) && a.cas?.includes('prime'))) ecarts.push(`${a.date} ${a.label} → ${op.plannedFlowId ?? 'rien'}`);
      if (!a.fluxAttendu && op.plannedFlowId) ecarts.push(`${a.date} ${a.label} : repris à tort par ${op.plannedFlowId}`);
    }
    expect(ecarts).toEqual([]);
  });

  it('[niveau 2] but 2 : les propositions confirmées, aucun manque n’est signalé à tort (hors cas du tableau C)', () => {
    const dits = missingFlows(final, DEBUT, FIN)
      .filter((x) => !casDuTableauC(x.flowId, x.expectedDate))
      .map((x) => `${x.flowId} ${x.expectedDate}`);
    expect(dits).toEqual([]);
  });
});

describe('[niveau 4] #515 · point 11. la part des entrées et des sorties que les flux et les ordres reconnaissent', () => {
  it('[niveau 4] le banc la rend, pour le suivi, en sommes, sans seuil', () => {
    const p = partsReconnues(final);
    for (const v of [p.entrees, p.sorties]) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('[niveau 2] #515 · point 13. les préalables des tests de défaut, verts', () => {
  it('[niveau 2] T5 : chaque mois du suivi, le prélèvement de « Assurance habitation » se propose pour son occurrence', () => {
    const ops = [...opDe].filter(([a]) => a.fluxAttendu === 'flow-assur-hab' && a.periode === 'suivi');
    expect(ops).toHaveLength(13);
    for (const [a, id] of ops) expect(proposeesPour.get(id)?.has('flow-assur-hab'), a.date).toBe(true);
  });

  it('[niveau 2] T7 : à la fin du suivi, le plan a un virement vers le « Livret A »', () => {
    expect(computePlan(final, FIN).transfers.some((t) => t.accountId === 'acc-livret')).toBe(true);
  });

  it('[niveau 2] T3, T9 : sans budget, l’historique se lit, et le repérage rend des séries', () => {
    const { ledger, derniere } = sansBudget();
    expect(alive(ledger.operations)).toHaveLength(banc.attendus.length);
    expect(derniere).toBe(banc.attendus[banc.attendus.length - 1]!.date);
    expect(detectSeries(ledger, derniere).length).toBeGreaterThan(0);
  });
});

describe('[niveau 2] #515 · C. un test par défaut constaté, attendu en échec', () => {
  it.fails('[niveau 2] T1 · attendu en échec · #531 — lu depuis ses octets, sans encodage choisi, l’export de l’agrégateur rend les mêmes opérations que le fichier du même mois', () => {
    const rows = parseCsv(decodeBytes(banc.agregateur.octets));
    const lu = parseRows(rows, { ...newProfileFromRows('agregateur', 'Agrégateur', rows), accountId: 'acc-principal' });
    const banque = banc.attendus.filter((o) => o.date.startsWith(MOIS_AGREGATEUR)).map((o) => [o.date, o.amount]);
    expect(lu.rows.map((r) => [r.date, r.amount])).toEqual(banque);
  });

  it.fails('[niveau 2] T2 · attendu en échec · #531 — les colonnes devinées de l’export de l’agrégateur proposent « Notes » en libellé complet', () => {
    const rows = parseCsv(new TextDecoder('utf-16le').decode(banc.agregateur.octets));
    expect(newProfileFromRows('agregateur', 'Agrégateur', rows).columns.fullLabel).toBe('Notes');
  });

  it.fails('[niveau 2] T3 · attendu en échec · #532 — sans budget, aucune série dont la dernière opération a plus d’un an ne se propose avec une date prochaine', () => {
    const { ledger, derniere } = sansBudget();
    const ilYAUnAn = addMonths(derniere, -12);
    const enCours = readDetectedSeries(ledger, derniere)
      .series.filter((s) => s.operations[s.operations.length - 1]!.date < ilYAUnAn)
      .filter((s) => !s.flow.activeTo || s.flow.activeTo > derniere)
      .map((s) => `${s.flow.name} : dernière le ${s.operations[s.operations.length - 1]!.date}`);
    expect(enCours).toEqual([]);
  });

  it.fails('[niveau 2] T4 · attendu en échec · #512 (cas 2 et 6) — chaque mois du suivi, l’exécution de l’ordre vers le « Livret A » est rapprochée de l’ordre ou proposée pour lui, et l’ordre n’est pas dit « attendu, non reçu »', () => {
    const ecarts: string[] = [];
    for (const [a, id] of opDe) {
      if (a.fluxAttendu !== 'flow-vir-livret' || a.periode !== 'suivi') continue;
      if (opsFinales.get(id)!.plannedFlowId !== 'flow-vir-livret' && !proposeesPour.get(id)?.has('flow-vir-livret')) ecarts.push(`${a.date} ni rapprochée ni proposée`);
    }
    for (const k of ditesNonRecues) if (k.startsWith('flow-vir-livret|')) ecarts.push(`${k} dite non reçue`);
    expect(ecarts).toEqual([]);
  });

  it.fails('[niveau 2] T5 · attendu en échec · #512 (cas 5) — tant qu’une opération se propose pour une occurrence de « Assurance habitation », cette occurrence n’est pas dite « attendue, non reçue »', () => {
    const dites: string[] = [];
    for (const m of suivi) {
      const proposees = new Set(m.propositions.filter((p) => p.flowId === 'flow-assur-hab').map((p) => p.expectedDate));
      for (const x of m.manques) if (x.flowId === 'flow-assur-hab' && x.expectedDate >= DEBUT_SUIVI && proposees.has(x.expectedDate)) dites.push(`${x.expectedDate} (mois ${m.mois})`);
    }
    expect(dites).toEqual([]);
  });

  it.fails('[niveau 2] T6 · attendu en échec · #512 (cas 1, 3, 4) — les recettes que leur flux reconnaît hors tolérance (le salaire et sa prime, « Allocations ») sont proposées pour leur flux, et l’occurrence n’est pas dite non reçue', () => {
    const ecarts: string[] = [];
    for (const [a, id] of opDe) {
      if (a.periode !== 'suivi' || !a.cas?.includes('T6')) continue;
      if (opsFinales.get(id)!.plannedFlowId !== a.fluxAttendu && !proposeesPour.get(id)?.has(a.fluxAttendu!)) ecarts.push(`${a.date} ${a.label} ni rapprochée ni proposée`);
    }
    for (const k of ditesNonRecues) {
      const [flowId, date] = k.split('|') as [Id, ISODate];
      if (flowId === 'flow-caf' || (estSalaire(flowId) && [6, 12].includes(moisDeLOccurrence(date)))) ecarts.push(`${k} dite non reçue`);
    }
    expect(ecarts).toEqual([]);
  });

  it.fails('[niveau 2] T7 · attendu en échec · #535 — à la fin du suivi, le plan ne demande aucun complément exceptionnel vers le « Livret A », dont le solde n’est pas connu, et n’en dit aucune tirelire non couverte par le solde', () => {
    const t = computePlan(final, FIN).transfers.find((x) => x.accountId === 'acc-livret');
    expect({ complementExceptionnel: t?.exceptional, nonCouvertParLeSolde: Math.max(0, -(t?.surplus ?? 0)) }).toEqual({ complementExceptionnel: 0, nonCouvertParLeSolde: 0 });
  });

  it.fails('[niveau 2] T8 · attendu en échec · #513 — la cantine, prélevée de septembre à juin, n’est dite « attendue, non reçue » ni en juillet ni en août', () => {
    expect([...ditesNonRecues].filter((k) => k.startsWith('flow-cantine|'))).toEqual([]);
  });

  it.fails('[niveau 2] T9 · attendu en échec · #511 (PR #525) — sans budget, chaque flux du plan fondé par six opérations au moins a une série qui couvre 80 % de ses opérations, et aucune série ne porte sur une dépense par carte de montant variable', () => {
    const { ledger, derniere } = sansBudget();
    const series = detectSeries(ledger, derniere);
    const attenduDe = new Map<Id, Attendu>();
    const parCle = new Map(banc.attendus.map((a) => [`${a.date}|${a.amount}|${a.label}`, a]));
    for (const o of alive(ledger.operations)) attenduDe.set(o.id, parCle.get(`${o.date}|${o.amount}|${o.label}`)!);
    const parFlux = new Map<Id, Id[]>();
    for (const [id, a] of attenduDe) if (a.fluxAttendu) parFlux.set(a.fluxAttendu, [...(parFlux.get(a.fluxAttendu) ?? []), id]);
    const ecarts: string[] = [];
    for (const [flowId, ids] of parFlux) {
      // La cantine saute juillet et août : son rythme est celui de #513 (T8), non de #511.
      if (ids.length < 6 || flowId === 'flow-cantine') continue;
      const meilleure = Math.max(0, ...series.map((s) => s.operations.filter((o) => ids.includes(o.id)).length));
      if (meilleure < 0.8 * ids.length) ecarts.push(`${flowId} : ${meilleure} opérations sur ${ids.length} dans une même série`);
    }
    for (const s of series) {
      const carte = s.operations.every((o) => /^(CB|PAIEMENT CB) /.test(o.label) && !attenduDe.get(o.id)!.fluxAttendu);
      if (carte && new Set(s.operations.map((o) => o.amount)).size > 1) ecarts.push(`série sur une dépense par carte : ${s.operations[0]!.label}`);
    }
    expect(ecarts).toEqual([]);
  });

  it.fails('[niveau 2] T10 · attendu en échec · #533 — chaque retour du « Livret A » vers le compte principal est proposé comme virement interne depuis le « Livret A », sans rien écrire d’office', () => {
    const alertes = readAlerts(final, { today: FIN }).map((x) => JSON.stringify(x));
    const ecarts: string[] = [];
    for (const [a, id] of opDe) {
      if (!a.cas?.includes('T10')) continue;
      const op = opsFinales.get(id)!;
      if (op.transferAccountId || op.plannedFlowId) ecarts.push(`${a.date} ${a.label} : écrit d’office`);
      if (!alertes.some((x) => x.includes(id) && x.includes('"acc-livret"'))) ecarts.push(`${a.date} ${a.label} : non proposé`);
    }
    expect(ecarts).toEqual([]);
  });
});
