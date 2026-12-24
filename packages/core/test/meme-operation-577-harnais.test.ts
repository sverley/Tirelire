/**
 * Harnais d'audit de #577 (avec `meme-operation-577-cli-harnais.test.ts` et
 * `apps/web/test/meme-operation-577-ecran-harnais.test.ts`), composé des tests du codeur et complété : la
 * même opération importée d'une autre source. Relevés inventés (D84).
 *
 * Niveaux (D83) : 0, ce que l'utilisateur a décidé sur le mouvement n'est ni perdu ni réécrit, à l'import comme
 * défait ; 1, le mouvement compte une fois (I2), deux instances convergent (I8) ; 2, ce qui se reconnaît, et
 * ce que l'application lit et fait ensuite.
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  accountBalance,
  addDays,
  applyAutomations,
  alive,
  apercuImport,
  applyPatchToLedger,
  automationProposals,
  budgetPeriodContaining,
  choisirMemeOperation,
  computePlan,
  countedOperations,
  ecrireImport,
  ecritureImport,
  entryCandidates,
  exampleLedger,
  exportBundleFor,
  flowOccurrences,
  importBundle,
  indexLedger,
  labelsRecognized,
  listedOperations,
  lireReleve,
  missingFlows,
  normalizeLabel,
  occurrenceProposals,
  offeredFlows,
  operationsOfferedAFlow,
  preparerReleve,
  prepareImport,
  profilDuReleve,
  proposeInternalTransfers,
  proposeMatches,
  readAlerts,
  readDetectedSeries,
  realizedOccurrence,
  relireReleve,
  removeOperations,
  resetOperation,
  resumeEntry,
  resumeOccurrence,
  resumptionOf,
  reviewCategories,
  runPipeline,
  tirelireBalance,
  undoOccurrence,
  undoResumption,
  verifierFichier,
  writeEcriture,
  type Ledger,
  type Operation,
  type Patch,
  type SubOperation,
} from '../src/index.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const LIVRET = 'acc-livret';
const JOUR = '2026-10-10';
type L = { date: string; label: string; montant: string; valeur?: string };

const jma = (d: string) => d.split('-').reverse().join('/');
const csv = (ls: L[]) => ['Date;Libellé;Montant;Date valeur', ...ls.map((l) => [jma(l.date), l.label, l.montant.replace('.', ','), jma(l.valeur ?? l.date)].join(';'))].join('\n') + '\n';
const ofx = (ls: L[]) =>
  ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', '<ACCTID>0001', '</BANKACCTFROM>', '<BANKTRANLIST>',
    ...ls.flatMap((l) => ['<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${(l.valeur ?? l.date).replaceAll('-', '')}`, `<DTUSER>${l.date.replaceAll('-', '')}`, `<TRNAMT>${l.montant}`, `<NAME>${l.label}`, '</STMTTRN>']),
    '</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>'].join('\r\n');

/** L'étape des doublons, comme à l'écran. */
async function preparer(store: LedgerStore, format: 'csv' | 'ofx', ls: L[], compte = P) {
  const releve = await lireReleve(new TextEncoder().encode(format === 'csv' ? csv(ls) : ofx(ls)), `r.${format}`);
  const ledger = store.load();
  if (releve.format === 'ofx') {
    const comptes = { '0001': compte };
    const p = preparerReleve(ledger, { ofx: releve.lecture, comptes });
    if (!p.ok) throw new Error(p.message);
    return { ...p, ecrire: (d: Record<number, boolean>) => ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions: d, comptes, remember: {} })) };
  }
  const r = relireReleve(ledger, releve.rows, profilDuReleve(ledger, releve.rows, 'r.csv', 'profil').profile);
  const profile = { ...r.profile, accountId: compte };
  const p = preparerReleve(ledger, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  return { ...p, ecrire: (d: Record<number, boolean>) => ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions: d, profile, comptes: profile.accountMap, remember: r.remember })) };
}
async function importer(store: LedgerStore, format: 'csv' | 'ofx', ls: L[], compte = P) {
  const p = await preparer(store, format, ls, compte);
  return { ...p, bilan: p.ecrire(p.decisions) };
}

function ecrire(store: LedgerStore, p: Patch): void {
  for (const o of p.operations) store.upsert('operations', o);
  for (const s of p.subOperations) store.upsert('subOperations', s);
  for (const id of p.removedSubOperations ?? []) store.remove('subOperations', id);
  for (const d of p.distinctPairs ?? []) store.upsert('distinctPairs', d);
}
const op = (l: Ledger, label: string): Operation => {
  const o = alive(l.operations).filter((x) => x.label === label);
  if (o.length !== 1) throw new Error(`${label} : ${o.length}`);
  return o[0]!;
};
const parts = (l: Ledger, id: string) => alive(l.subOperations).filter((s) => s.operationId === id);
/** La ventilation, sans les identifiants. */
const ventilation = (l: Ledger, id: string) => {
  const ps = parts(l, id);
  const nom = (s: SubOperation | undefined): unknown => s && [s.categoryId, s.tirelireId, s.share, nom(ps.find((x) => x.id === s.parentId))];
  return ps.map((s) => JSON.stringify(nom(s))).sort();
};

/** L'exemple, avec une charge et une saisie à rapprocher. */
async function exemple(siteId = 'fabrique'): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  const charge = ex.plannedFlows.find((f) => f.id === 'flow-internet')!;
  store.upsert('plannedFlows', { ...charge, id: 'flow-eau', name: 'Eau', amount: -4500, periodicity: { ...charge.periodicity, anchorDate: '2026-10-05' } as never, labelPattern: 'EAU EXEMPLE' });
  store.upsert('operations', { id: 'saisie-cadeau', accountId: P, origin: 'manual', date: '2026-10-06', label: 'Cadeau', normalizedLabel: 'CADEAU', amount: -3000, state: 'locked' });
  store.upsert('subOperations', { id: 'saisie-cadeau-1', operationId: 'saisie-cadeau', categoryId: 'cat-enfants', share: { kind: 'variable' } as never });
  return store;
}

const A: L[] = [
  { date: '2026-10-02', label: 'Epicerie Exemple', montant: '-54.20' },
  { date: '2026-10-05', label: 'EAU EXEMPLE', montant: '-45.00' },
  { date: '2026-10-06', label: 'Cadeau Exemple', montant: '-32.00' },
  { date: '2026-10-07', label: 'Vers livret exemple', montant: '-100.00' },
  { date: '2026-10-08', label: 'Boulangerie Exemple', montant: '-3.10' },
];
const B: L[] = [
  { date: '2026-10-03', label: 'CB EPICERIE EXEMPLE 0210', montant: '-54.20', valeur: '2026-10-05' },
  { date: '2026-10-06', label: 'PRLV EAU EXEMPLE SA', montant: '-45.00', valeur: '2026-10-07' },
  { date: '2026-10-06', label: 'CB CADEAU EXEMPLE', montant: '-32.00', valeur: '2026-10-08' },
  { date: '2026-10-07', label: 'VIR VERS LIVRET EXEMPLE', montant: '-100.00' },
  { date: '2026-10-08', label: 'CB BOULANGERIE EXEMPLE', montant: '-3.10', valeur: '2026-10-09' },
];

/** La première source importée, puis tout ce que l'utilisateur y a décidé. */
async function decor(siteId?: string): Promise<LedgerStore> {
  const store = await exemple(siteId);
  await importer(store, 'csv', [{ date: '2026-10-07', label: 'Recu du principal', montant: '100.00' }], LIVRET);
  // Le relevé va plus loin que la fenêtre de la charge : « attendue, non reçue » se dirait.
  await importer(store, 'csv', [...A, { date: '2026-10-10', label: 'Divers', montant: '-1.00' }]);
  let l = store.load();
  const epicerie = op(l, 'Epicerie Exemple');
  store.upsert('operations', { ...epicerie, state: 'locked', oneOff: true });
  store.upsert('subOperations', { id: 'ep-1', operationId: epicerie.id, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: -4000 } as never });
  store.upsert('subOperations', { id: 'ep-2', operationId: epicerie.id, share: { kind: 'variable' } as never });
  store.upsert('subOperations', { id: 'ep-3', operationId: epicerie.id, parentId: 'ep-2', categoryId: 'cat-sante', tirelireId: 'env-sante', share: { kind: 'variable' } as never });
  ecrire(store, resumeEntry(store.load(), op(l, 'Cadeau Exemple').id, 'saisie-cadeau'));
  l = store.load();
  const debit = op(l, 'Vers livret exemple');
  const credit = op(l, 'Recu du principal');
  store.upsert('operations', { ...debit, state: 'reconciled', transferAccountId: LIVRET, transferOperationId: credit.id });
  store.upsert('operations', { ...credit, state: 'reconciled', transferAccountId: P, transferOperationId: debit.id });
  return store;
}

const brut = (o: unknown) =>
  JSON.stringify(o, (k, v: unknown) => (k === 'takenOver' ? undefined : v instanceof Map ? [...v] : v instanceof Set ? [...v] : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v), 1);

/** Tout ce que l'application lit d'un grand livre, à `JOUR` et au mois suivant. */
function lectures(l: Ledger, ids: string[]): Record<string, string> {
  const periode = budgetPeriodContaining(JOUR, l.settings.periodStartDay);
  const idx = indexLedger(l);
  const deux = '2026-12-31';
  return Object.fromEntries(
    Object.entries({
      comptes: l.accounts.map((a) => accountBalance(a, l, JOUR)),
      tirelires: l.tirelires.map((e) => tirelireBalance(e, idx, JOUR)),
      plan: computePlan(l, JOUR),
      planSuivant: computePlan(l, '2026-11-02', JOUR),
      bilan: reviewCategories(l, [periode], JOUR),
      alertes: readAlerts(l, { today: JOUR, count: 2 }),
      nonRecues: missingFlows(l, '2026-09-28', JOUR),
      rapprochements: proposeMatches(l, '2026-09-28', deux),
      occurrences: occurrenceProposals(l),
      virements: proposeInternalTransfers(l),
      series: readDetectedSeries(l, '2027-02-10'),
      automatismes: automationProposals(l),
      offertes: operationsOfferedAFlow(l),
      flux: ids.map((id) => offeredFlows(l, id)),
      saisies: ids.map((id) => entryCandidates(l, id)),
      recherche: listedOperations(l, { filter: 'all', selection: { labelPattern: 'EXEMPLE' }, today: JOUR }),
      nonTraitees: listedOperations(l, { filter: 'untreated', today: JOUR }),
      reprises: ids.map((id) => realizedOccurrence(l.operations.find((o) => o.id === id)!, new Map(l.operations.map((o) => [o.id, o])))),
    }).map(([k, v]) => [k, brut(v)]),
  );
}

/**
 * La base de comparaison, écrite à la main : chaque opération déjà là y porte l'identité, la date et le
 * libellé de la ligne qui la rapproche, garde le reste, et il n'y a pas de copie.
 */
function sansCopie(l: Ledger): Ledger {
  const paires = alive(l.operations).filter((n) => n.origin === 'imported' && l.operations.some((o) => o.id === n.resumedOperationId && o.origin === 'imported'));
  const par = new Map(paires.map((n) => [n.resumedOperationId!, n.id]));
  const seule = new Map(
    paires.map((n) => {
      const o = l.operations.find((x) => x.id === n.resumedOperationId)!;
      const { postingDate: _p, details: _d, ...reste } = o;
      return [n.id, { ...reste, id: n.id, date: n.date, label: n.label, normalizedLabel: n.normalizedLabel, ...(n.details ? { details: n.details } : {}), ...(n.postingDate ? { postingDate: n.postingDate } : {}), ...(n.transferOperationId ? { transferOperationId: n.transferOperationId } : {}) } as Operation];
    }),
  );
  return { ...l, operations: l.operations.filter((o) => !par.has(o.id)).map((o) => seule.get(o.id) ?? o), subOperations: l.subOperations.filter((s) => !par.has(s.operationId)) };
}

describe('[niveau 2] #577 · 1. la date de comptabilisation', () => {
  it.each(['csv', 'ofx'] as const)('%s : gardée quand elle diffère, relue du fichier, hors de l’identité', async (format) => {
    const store = await exemple();
    await importer(store, format, [{ date: '2026-10-02', label: 'UN', montant: '-1.00', valeur: '2026-10-06' }, { date: '2026-10-02', label: 'DEUX', montant: '-2.00' }]);
    const relu = await LedgerStore.create({ sqlJs: SQL, bytes: store.export(), verifier: true });
    expect([op(relu.load(), 'UN').postingDate, op(relu.load(), 'DEUX').postingDate]).toEqual(['2026-10-06', undefined]);
    const autre = await exemple();
    await importer(autre, format, [{ date: '2026-10-02', label: 'UN', montant: '-1.00' }]);
    expect(op(autre.load(), 'UN').id).toBe(op(store.load(), 'UN').id);
  });
});

describe('[niveau 2] #577 · 2 à 4. ce qui se reconnaît, et la case', () => {
  const voir = async (la: L[], ligne: L[]) => {
    const store = await exemple();
    await importer(store, 'csv', la);
    return preparer(store, 'ofx', ligne);
  };
  it('la date la plus proche, comptabilisation comprise : du 2 au 6, une opération du 8 est à trois jours', async () => {
    const la = [{ date: '2026-10-08', label: 'Epicerie Exemple', montant: '-9.00' }];
    expect((await voir(la, [{ date: '2026-10-02', label: 'EPICERIE EXEMPLE', montant: '-9.00', valeur: '2026-10-06' }])).prep.counts.probable).toBe(1);
    expect((await voir(la, [{ date: '2026-10-02', label: 'EPICERIE EXEMPLE', montant: '-9.00' }])).prep.counts.probable).toBe(0);
  });

  it('le libellé se reconnaît dans les deux sens, sur le libellé complet aussi ; deux enseignes, non', () => {
    const o = (label: string, details?: string) => ({ label, ...(details ? { details } : {}) });
    expect(labelsRecognized(o('CB CARREFOUR MARKET 0412'), o('Carrefour Market'))).toBe(true);
    expect(labelsRecognized(o('Carrefour Market'), o('CB CARREFOUR MARKET 0412'))).toBe(true);
    expect(labelsRecognized(o('ACHAT', 'CB CARREFOUR MARKET 0412'), o('Carrefour Market'))).toBe(true);
    expect(labelsRecognized(o('CARREFOUR'), o('LECLERC'))).toBe(false);
  });

  it('cochée d’avance pour un seul candidat, dans les deux sens ; cocher une ligne décoche l’autre', async () => {
    const la = [{ date: '2026-10-08', label: 'Epicerie Exemple', montant: '-9.00' }];
    expect((await voir(la, [{ date: '2026-10-08', label: 'CB EPICERIE EXEMPLE', montant: '-9.00' }])).decisions).toEqual({ 1: true });
    const p = await voir(la, [{ date: '2026-10-08', label: 'CB EPICERIE EXEMPLE', montant: '-9.00' }, { date: '2026-10-09', label: 'PAIEMENT EPICERIE EXEMPLE', montant: '-9.00' }]);
    expect(Object.values(p.decisions)).toEqual([false, false]);
    const [a, b] = p.prep.candidates.map((c) => c.row.line);
    const un = choisirMemeOperation(p.prep, p.decisions, a!, true);
    expect(choisirMemeOperation(p.prep, un, b!, true)).toEqual({ [a!]: false, [b!]: true });
    expect(apercuImport(p.prep, un)).toMatchObject({ resumed: 1, operations: [{}, {}] });
    // Deux opérations déjà là également reconnues : rien d'office.
    const deux = await voir([...la, { date: '2026-10-09', label: 'Epicerie Exemple', montant: '-9.00' }], [{ date: '2026-10-10', label: 'CB EPICERIE EXEMPLE', montant: '-9.00' }]);
    expect(Object.values(deux.decisions)).toEqual([false]);
  });

  it('décochée, la ligne s’importe à part : les deux comptent', async () => {
    const store = await exemple();
    await importer(store, 'csv', [A[0]!]);
    const p = await preparer(store, 'ofx', [B[0]!]);
    const line = p.prep.candidates[0]!.row.line;
    expect(p.ecrire(choisirMemeOperation(p.prep, p.decisions, line, false))).toMatchObject({ inserted: 1, resumed: 0 });
    expect(countedOperations(alive(store.load().operations)).filter((o) => o.amount === -5420)).toHaveLength(2);
  });
});

describe('[niveau 2] #577 · 5. ce que fait le rapprochement', () => {
  it.each(['csv', 'ofx'] as const)('[niveau 0] %s : la ligne prend ventilation, état, virement apparié et ce que l’autre rapprochait', async (format) => {
    const store = await decor();
    const avant = store.load();
    const soldes = avant.accounts.map((a) => accountBalance(a, avant, JOUR));
    const tirelires = avant.tirelires.map((e) => tirelireBalance(e, indexLedger(avant), JOUR));
    const { bilan } = await importer(store, format, B);
    expect(bilan).toMatchObject({ inserted: 5, resumed: 5 });
    const l = store.load();
    for (const [i, b] of B.entries()) {
      const n = op(l, b.label);
      const o = op(l, A[i]!.label);
      expect(n.resumedOperationId, b.label).toBe(o.id);
      expect(n.state, b.label).toBe(op(avant, A[i]!.label).state);
      expect(ventilation(l, n.id), b.label).toEqual(ventilation(avant, o.id));
      expect(ventilation(l, o.id), b.label).toEqual(ventilation(avant, o.id));
    }
    expect(ventilation(l, op(l, B[0]!.label).id)).toHaveLength(3);
    expect(op(l, B[0]!.label)).toMatchObject({ state: 'locked', oneOff: true });
    const credit = op(l, 'Recu du principal');
    expect([op(l, B[3]!.label).transferOperationId, op(l, B[3]!.label).transferAccountId, credit.transferOperationId]).toEqual([credit.id, LIVRET, op(l, B[3]!.label).id]);
    expect(op(l, 'EAU EXEMPLE').plannedFlowId, 'le décor : l’import a rapproché le flux').toBe('flow-eau');
    const statut = (x: Ledger) => flowOccurrences(x, x.plannedFlows.find((f) => f.id === 'flow-eau')!, '2026-10-01', '2026-10-31', JOUR).map((o) => o.status);
    expect([statut(l), statut(applyPatchToLedger(l, undoOccurrence(l, op(l, B[1]!.label).id)))]).toEqual([['pointee'], ['aConfirmer']]);
    expect(l.accounts.map((a) => accountBalance(a, l, JOUR))).toEqual(soldes);
    expect(l.tirelires.map((e) => tirelireBalance(e, indexLedger(l), JOUR))).toEqual(tirelires);
    expect((await verifierFichier(store.export(), { sqlJs: SQL }))).toEqual(await verifierFichier((await decor()).export(), { sqlJs: SQL }));
  });

  it('e. les deux bases : tout se lit comme si l’opération déjà là portait la date et le libellé de la ligne', async () => {
    const store = await decor();
    // De quoi faire parler les automatismes proposés et les séries : une dépense classée à la main, chaque mois.
    const mois = ['2026-06', '2026-07', '2026-08', '2026-09'];
    await importer(store, 'csv', mois.map((m) => ({ date: `${m}-15`, label: 'Salle Sport Exemple', montant: '-20.00' })));
    for (const o of alive(store.load().operations).filter((x) => x.label === 'Salle Sport Exemple' && x.date < '2026-09')) {
      store.upsert('operations', { ...o, state: 'locked' });
      store.upsert('subOperations', { id: `sport-${o.date}`, operationId: o.id, categoryId: 'cat-sante', share: { kind: 'variable' } as never });
    }
    const p = await importer(store, 'ofx', [...B, ...mois.map((m) => ({ date: `${m}-16`, label: 'CB SALLE SPORT EXEMPLE', montant: '-20.00' }))]);
    expect(p.bilan).toMatchObject({ inserted: 9, resumed: 9 });
    const l = store.load();
    const temoin = sansCopie(l);
    expect(temoin.operations).toHaveLength(l.operations.length - 9);
    const ids = alive(l.operations).filter((o) => o.resumedOperationId && o.origin === 'imported' && temoin.operations.some((x) => x.id === o.id)).map((o) => o.id);
    const lu = lectures(l, ids);
    expect(automationProposals(l).length).toBeGreaterThan(0);
    const vu = lectures(temoin, ids);
    for (const k of Object.keys(vu)) {
      // Une opération rapprochée se liste avec le lien vers sa copie : la recherche compare ce qu'elle trouve.
      const sansLien = (s: string) => s.replace(/^\s*"(resumedOperationId|plannedFlowId|plannedDate)": .*\n/gm, '').replace(/,\n(\s*[}\]])/g, '\n$1');
      expect(sansLien(lu[k]!), k).toBe(sansLien(vu[k]!));
    }
  });

  it('e. un geste sur la ligne — une occurrence, une saisie — rend ce qu’il rendrait sans copie, sans défaire la copie', async () => {
    const depart = async () => {
      const store = await exemple();
      const flux = store.load().plannedFlows.find((f) => f.id === 'flow-eau')!;
      const { labelPattern: _l, ...muet } = flux;
      store.upsert('plannedFlows', { ...muet, amount: -4600 });
      await importer(store, 'csv', [A[1]!, A[2]!, { date: '2026-10-10', label: 'Divers', montant: '-1.00' }]);
      await importer(store, 'ofx', [B[1]!, B[2]!]);
      return store.load();
    };
    const l = await depart();
    const temoin = sansCopie(l);
    const eau = op(l, B[1]!.label);
    const cadeau = op(l, B[2]!.label);
    expect([eau.state, parts(l, eau.id).length]).toEqual(['untreated', 0]);
    const gestes: Array<(x: Ledger) => Patch> = [(x) => resumeOccurrence(x, eau.id, 'flow-eau', '2026-10-05'), (x) => resumeEntry(x, cadeau.id, 'saisie-cadeau')];
    let [a, b] = [l, temoin];
    for (const g of gestes) [a, b] = [applyPatchToLedger(a, g(a)), applyPatchToLedger(b, g(b))];
    expect(a.operations.find((o) => o.id === eau.id)!.resumedOperationId).toBe(op(l, A[1]!.label).id);
    expect(resumptionOf(b, b.operations.find((o) => o.id === eau.id)!)?.flow?.id).toBe('flow-eau');
    const [la, lb] = [lectures(a, []), lectures(b, [])];
    for (const k of ['comptes', 'tirelires', 'plan', 'planSuivant', 'bilan', 'nonRecues', 'offertes']) expect(la[k], k).toBe(lb[k]);
    // L'occurrence se défait seule ; la copie reste rapprochée.
    const sans = applyPatchToLedger(a, undoOccurrence(a, eau.id));
    expect(sans.operations.find((o) => o.id === eau.id)!.resumedOperationId).toBe(op(l, A[1]!.label).id);
    expect(missingFlows(sans, '2026-09-28', JOUR).some((m) => m.flowId === 'flow-eau')).toBe(true);
  });

  it('[niveau 0] a. un automatisme ne réécrit pas ce qui est verrouillé ; sinon, le classement pris reste tant qu’aucun ne reconnaît la ligne', async () => {
    const store = await exemple();
    const automatisme = (id: string, labelPattern: string, categoryId: string) => store.upsert('automations', { id, name: id, rank: `z${id}`, selection: { labelPattern }, action: { categoryId, state: 'reconcile' } } as never);
    const categorie = (l: Ledger, label: string) => [op(l, label).state, ...parts(l, op(l, label).id).map((s) => s.categoryId)];
    automatisme('un', 'Marche Exemple', 'cat-alim');
    await importer(store, 'csv', [{ date: '2026-10-02', label: 'Marche Exemple', montant: '-20.00' }, A[0]!]);
    store.upsert('operations', { ...op(store.load(), 'Epicerie Exemple'), state: 'locked' });
    store.upsert('subOperations', { id: 'ep-1', operationId: op(store.load(), 'Epicerie Exemple').id, categoryId: 'cat-alim', share: { kind: 'variable' } as never });
    expect(categorie(store.load(), 'Marche Exemple')).toEqual(['reconciled', 'cat-alim']);
    // Borné à la date de la première source, il ne reconnaît plus la ligne.
    const un = store.load().automations.find((a) => a.id === 'un')!;
    store.upsert('automations', { ...un, selection: { ...un.selection, dateTo: '2026-10-02' } } as never);
    expect((await importer(store, 'ofx', [{ date: '2026-10-03', label: 'CB MARCHE EXEMPLE', montant: '-20.00' }, B[0]!])).bilan.resumed).toBe(2);
    ecrire(store, applyAutomations(store.load()));
    expect(categorie(store.load(), 'CB MARCHE EXEMPLE')).toEqual(['reconciled', 'cat-alim']);
    automatisme('deux', 'EXEMPLE', 'cat-sante');
    ecrire(store, applyAutomations(store.load()));
    expect(categorie(store.load(), 'CB MARCHE EXEMPLE')).toEqual(['reconciled', 'cat-sante']);
    expect(categorie(store.load(), B[0]!.label)).toEqual(['locked', 'cat-alim']);
  });

  it('d. rien à prendre : non traitée, sans ventilation, et la chaîne rejouée ne l’attache à aucun flux', async () => {
    const store = await exemple();
    await importer(store, 'csv', [A[4]!]);
    await importer(store, 'ofx', [B[4]!]);
    let l = store.load();
    runPipeline(l, '2026-10-01', '2026-11-01', (p) => (l = applyPatchToLedger(l, p)));
    const n = op(l, B[4]!.label);
    expect([n.state, parts(l, n.id)]).toEqual(['untreated', []]);
  });
});

describe('[niveau 0] #577 · 6 et 8. une troisième source, et défaire', () => {
  it('[niveau 1] la troisième rapproche celle qui compte ; le mouvement compte une fois', async () => {
    const store = await decor();
    await importer(store, 'ofx', B);
    const C = B.map((b) => ({ date: b.date, label: `${b.label} X`, montant: b.montant }));
    const p = await importer(store, 'csv', C);
    expect(p.bilan).toMatchObject({ inserted: 5, resumed: 5 });
    const l = store.load();
    for (const [i, c] of C.entries()) {
      expect(op(l, c.label).resumedOperationId).toBe(op(l, B[i]!.label).id);
      expect(countedOperations(alive(l.operations)).filter((o) => o.id === op(l, c.label).id || o.id === op(l, B[i]!.label).id || o.id === op(l, A[i]!.label).id)).toHaveLength(1);
    }
    expect(missingFlows(l, '2026-09-28', JOUR).some((m) => m.flowId === 'flow-eau')).toBe(false);
    expect(op(l, 'Recu du principal').transferOperationId).toBe(op(l, C[3]!.label).id);
    const [lu, vu] = [lectures(l, []), lectures(sansCopies(l), [])];
    for (const k of ['comptes', 'tirelires', 'plan', 'bilan', 'nonRecues']) expect(lu[k], k).toBe(vu[k]);
  });
  /** Deux étages : les copies retirées l'une après l'autre, de la plus ancienne. */
  function sansCopies(l: Ledger): Ledger {
    const premiers = { ...l, operations: l.operations.filter((o) => !A.some((a) => a.label === o.label)).map((o) => { const c = l.operations.find((x) => x.id === o.resumedOperationId && A.some((a) => a.label === x.label)); return c ? ({ ...c, id: o.id, date: o.date, label: o.label, normalizedLabel: o.normalizedLabel }) : o; }) };
    return sansCopie({ ...premiers, subOperations: l.subOperations.filter((s) => premiers.operations.some((o) => o.id === s.operationId)) });
  }

  it('défait : les deux comptent, l’opération déjà là garde tout et la contrepartie la désigne de nouveau', async () => {
    const store = await decor();
    const avant = store.load();
    await importer(store, 'ofx', B);
    for (const b of B) ecrire(store, undoResumption(store.load(), op(store.load(), b.label).id));
    const l = store.load();
    for (const [i, b] of B.entries()) {
      const { id } = op(l, A[i]!.label);
      expect(brut(op(l, A[i]!.label)), A[i]!.label).toBe(brut(op(avant, A[i]!.label)));
      expect(ventilation(l, id)).toEqual(ventilation(avant, id));
      expect(op(l, b.label).resumedOperationId).toBeUndefined();
    }
    expect(op(l, 'Recu du principal').transferOperationId).toBe(op(l, A[3]!.label).id);
    expect(op(l, B[3]!.label).transferOperationId).toBeUndefined();
    // Verrouillée, elle garde ce qui a été décidé ; sinon elle repart de ce que l'import établit (D33).
    expect([op(l, B[0]!.label).state, ventilation(l, op(l, B[0]!.label).id).length]).toEqual(['locked', 3]);
    expect([op(l, B[1]!.label).state, ventilation(l, op(l, B[1]!.label).id)]).toEqual(['untreated', []]);
    const solde = (x: Ledger) => accountBalance(x.accounts.find((a) => a.id === P)!, x, JOUR);
    expect(solde(l)).toBe(solde(avant) - 5420 - 4500 - 3200 - 10000 - 310);
  });

  it('les deux côtés d’un virement venus d’une autre source : défaits ou supprimés, dans un ordre ou l’autre, l’ancienne paire revient entière', async () => {
    const store = await decor();
    const avant = store.load();
    await importer(store, 'ofx', B);
    await importer(store, 'ofx', [{ date: '2026-10-08', label: 'VIR RECU DU PRINCIPAL', montant: '100.00' }], LIVRET);
    const l = store.load();
    const [d, c] = [op(l, B[3]!.label), op(l, 'VIR RECU DU PRINCIPAL')];
    expect([d.transferOperationId, c.transferOperationId, c.resumedOperationId]).toEqual([c.id, d.id, op(l, 'Recu du principal').id]);
    const supprimer = (x: Ledger, id: string): Ledger => {
      const e = removeOperations(x, [id], true).ecriture!;
      const y = applyPatchToLedger(x, e);
      return { ...y, operations: y.operations.filter((o) => !e.removedOperations?.includes(o.id)) };
    };
    for (const geste of [(x: Ledger, id: string) => applyPatchToLedger(x, undoResumption(x, id)), supprimer])
      for (const ordre of [[d.id, c.id], [c.id, d.id]]) {
        const fin = ordre.reduce(geste, l);
        for (const label of [A[3]!.label, 'Recu du principal']) expect(brut(op(fin, label)), label).toBe(brut(op(avant, label)));
      }
  });

  /** Trois sources : pour l'eau (une occurrence) et le cadeau (une saisie), la première, celle du milieu, celle qui compte. */
  async function troisSources() {
    const store = await decor();
    await importer(store, 'ofx', B);
    await importer(store, 'csv', B.map((b) => ({ date: b.date, label: `${b.label} X`, montant: b.montant })));
    const l = store.load();
    const chaine = (i: number) => [A[i]!.label, B[i]!.label, `${B[i]!.label} X`].map((x) => op(l, x).id);
    return { store, l, chaines: [1, 2].map(chaine), toutes: A.map((_, i) => chaine(i)) };
  }
  const apres = (l: Ledger, p: Patch) => applyPatchToLedger(l, p);
  const verrouiller = (l: Ledger, id: string): Ledger => ({ ...l, operations: l.operations.map((o) => (o.id === id ? { ...o, state: 'locked' as const } : o)) });
  const comptent = (l: Ledger, ids: string[]) => ids.filter((id) => countedOperations(alive(l.operations)).some((o) => o.id === id));
  const lire = (l: Ledger, id: string) => l.operations.find((o) => o.id === id)!;

  it('[niveau 1] défaire l’occurrence ou la saisie depuis une copie, celle du milieu comprise : le mouvement compte une fois', async () => {
    const { l, chaines } = await troisSources();
    for (const ids of chaines) for (const id of ids) expect(comptent(apres(l, undoOccurrence(l, id)), ids)).toEqual([ids[2]]);
    for (const ids of chaines)
      for (const id of ids) {
        const fin = apres(l, undoOccurrence(l, id));
        // [niveau 2] Point 5 e : comme demandé sur la ligne qui compte ; aucune ne garde le classement de ce qui est défait.
        expect(brut(fin)).toBe(brut(apres(l, undoOccurrence(l, ids[2]!))));
        for (const x of ids) expect([lire(fin, x).state, parts(fin, x)]).toEqual(['untreated', []]);
      }
  });

  it('défaire depuis une copie laisse à chaque ligne verrouillée ce qui a été décidé sur elle', async () => {
    const { l, chaines } = await troisSources();
    for (const ids of chaines)
      for (const verrou of ids) {
        const v = verrouiller(l, verrou);
        const garde = ventilation(l, verrou);
        expect(garde).toHaveLength(1);
        for (const geste of [undoOccurrence(v, ids[0]!), undoOccurrence(v, ids[1]!), undoResumption(v, ids[1]!)])
          expect([lire(apres(v, geste), verrou).state, ventilation(apres(v, geste), verrou)]).toEqual(['locked', garde]);
      }
  });

  it('[niveau 2] « même opération » défait depuis celle du milieu : la première garde tout, les deux autres restent la même', async () => {
    const { l, chaines } = await troisSources();
    for (const ids of chaines) {
      const fin = apres(l, undoResumption(l, ids[1]!));
      expect(comptent(fin, ids)).toEqual([ids[0], ids[2]]);
      expect([brut(lire(fin, ids[0]!)), ventilation(fin, ids[0]!)]).toEqual([brut(lire(l, ids[0]!)), ventilation(l, ids[0]!)]);
      expect([lire(fin, ids[2]!).resumedOperationId, lire(fin, ids[2]!).state, parts(fin, ids[2]!)]).toEqual([ids[1], 'untreated', []]);
    }
  });

  it('[niveau 2] la saisie supprimée : aucune des trois ne garde son classement', async () => {
    const { l, chaines } = await troisSources();
    const fin = apres(l, removeOperations(l, ['saisie-cadeau'], true).ecriture!);
    expect(comptent(fin, chaines[1]!)).toEqual([chaines[1]![2]]);
    for (const x of chaines[1]!) expect([lire(fin, x).state, parts(fin, x)]).toEqual(['untreated', []]);
  });

  /** La copie du milieu de chaque mouvement supprimée, dans le fichier. */
  const milieuSupprime = async () =>
    Promise.all([...A.keys()].map(async (i) => {
      const { store, l, toutes } = await troisSources();
      const ids = toutes[i]!;
      const { blockers, ecriture } = removeOperations(l, [ids[1]!], true);
      writeEcriture(store, ecriture!);
      return { l, ids, blockers, fin: store.load() };
    }));

  it('[niveau 1] la copie du milieu supprimée : le mouvement compte une fois, aux mêmes soldes', async () => {
    for (const { l, ids, blockers, fin } of await milieuSupprime()) {
      expect([blockers, comptent(fin, ids)]).toEqual([[], [ids[2]]]);
      for (const c of l.accounts) expect(accountBalance(c, fin, '2026-10-31')).toBe(accountBalance(c, l, '2026-10-31'));
    }
  });

  it('la copie du milieu supprimée : rien de ce qui est décidé sur les autres ne change, l’appariement compris', async () => {
    for (const { l, ids: [un, deux, trois], fin } of await milieuSupprime()) {
      const attendues = alive(l.operations).filter((o) => o.id !== deux).map((o) => (o.id === trois ? { ...o, resumedOperationId: un } : o));
      expect(brut(alive(fin.operations))).toBe(brut(attendues));
      expect(brut(alive(fin.subOperations))).toBe(brut(alive(l.subOperations).filter((s) => s.operationId !== deux)));
    }
  });

  it('« Tout remettre à zéro » sur la ligne laisse l’opération déjà là intacte', async () => {
    const store = await decor();
    await importer(store, 'ofx', [B[0]!]);
    const l = store.load();
    const e = resetOperation(l, op(l, B[0]!.label).id);
    expect(e).toBeDefined();
    expect(ventilation(l, op(l, A[0]!.label).id)).toHaveLength(3);
    // Un virement remis à zéro rend son autre côté à l'opération déjà là.
    await importer(store, 'ofx', [B[3]!]);
    const v = store.load();
    const fin = applyPatchToLedger(v, resetOperation(v, op(v, B[3]!.label).id));
    expect([op(fin, 'Recu du principal').transferOperationId, op(fin, A[3]!.label).transferOperationId]).toEqual([op(v, A[3]!.label).id, op(v, 'Recu du principal').id]);
  });
});

describe('[niveau 1] #577 · 10. deux instances importent le même relevé', () => {
  it('mêmes lignes, aucun conflit, fichiers acceptés', async () => {
    const origine = await decor('un');
    const octets = origine.export();
    const [un, deux] = [await LedgerStore.create({ sqlJs: SQL, bytes: octets, instance: { siteId: 'aaaa' } }), await LedgerStore.create({ sqlJs: SQL, bytes: octets, instance: { siteId: 'bbbb' } })];
    for (const s of [un, deux]) expect((await importer(s, 'ofx', B)).bilan.resumed).toBe(5);
    const vers = (de: LedgerStore, a: LedgerStore) => importBundle(a, JSON.parse(JSON.stringify(exportBundleFor(de, undefined, 'X'))));
    expect([vers(un, deux).conflicts, vers(deux, un).conflicts]).toEqual([[], []]);
    const contenu = (s: LedgerStore) => { const l = s.load(); const tri = (x: Array<{ id: string }>) => x.map((v) => brut(v)).sort(); return [tri(l.operations), tri(l.subOperations)]; };
    expect(contenu(un)).toEqual(contenu(deux));
    for (const s of [un, deux]) (await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true })).close();
  });
});

describe('[niveau 2] #577 · les candidates, par le cœur', () => {
  it('une opération déjà rapprochée n’est jamais candidate ; une ligne déjà connue reste ignorée', async () => {
    const store = await decor();
    await importer(store, 'ofx', B);
    const encore = await preparer(store, 'ofx', B);
    expect(encore.prep.counts).toMatchObject({ exact: 5, new: 0, probable: 0 });
    const l = store.load();
    const [c] = prepareImport(l, [{ line: 1, date: addDays(B[0]!.date, 1), label: 'EPICERIE EXEMPLE', amount: -5420, raw: {} } as never], { id: 'p', accountId: P, columns: {} } as never).candidates;
    expect(c!.probable?.id).toBe(op(l, B[0]!.label).id);
    expect(normalizeLabel(c!.probable!.label)).toBe(op(l, B[0]!.label).normalizedLabel);
  });
});
