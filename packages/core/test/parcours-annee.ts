/**
 * L'année inventée (D84) que tiennent les parcours de la v0.5 (#819) et de la v0.6 (#820) : son plan, ses relevés,
 * les gestes de l'utilisateur, et ce qui s'y lit. Tout s'écrit par les fonctions du cœur que les écrans appellent
 * (D89) ; les montants attendus viennent de #819, calculés à la main.
 */
import initSqlJs from 'sql.js';
import { expect } from 'vitest';
import {
  AccountsSection,
  CategorySection,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  REPORT_PATTERNS,
  TirelireSection,
  acceptTransferSplit,
  accountBalance,
  aideCategorieDeNature,
  alive,
  answerAdjustment,
  applyMatch,
  budgetPeriodContaining,
  categoryTirelire,
  computePlan,
  dueDateFlowsOf,
  durationPeriods,
  ecrireImport,
  ecritureImport,
  euros,
  flowPanelFields,
  indexLedger,
  isTirelireLine,
  lireReleve,
  numeroAMemoriser,
  orderInstruction,
  periodReadingDate,
  planCardGestures,
  preparerReleve,
  profilDuReleve,
  proposalKey,
  readAlerts,
  readBuffers,
  readDurationTotals,
  readRealProposals,
  readReport,
  readTirelireYears,
  recordProposedOrder,
  relireReleve,
  reviewCategories,
  saveDivision,
  saveFlowPanel,
  saveTirelirePanel,
  tirelireBalance,
  tirelirePanelFields,
  transferSplits,
  unallocated,
  uuidv7,
  writeAdjustmentReply,
  writeEcriture,
  type DurationTotals,
  type Ecriture,
  type FlowAdvancedEntry,
  type ISODate,
  type InstanceState,
  type IncomeChargeEntry,
  type IncomeChargeKind,
  type Ledger,
  type Operation,
  type Patch,
  type ReportPattern,
} from '../src/index.js';
import { baseVide } from './parcours.js';

const SQL = await initSqlJs();

const PRINCIPAL = MAIN_ACCOUNT_ID;
const DÉBUT = '2026-01-01';
export const FIN = '2026-12-31';
export const jour = (mois: number, j: number): ISODate => `2026-${String(mois).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
/** La date de lecture d'un relevé : le dernier jour de son mois. */
export const finDuMois = (mois: number): ISODate => new Date(Date.UTC(2026, mois, 0)).toISOString().slice(0, 10);
export const MOIS = Array.from({ length: 12 }, (_, i) => i + 1);
/** Une valeur par mois. */
export const parMois = <T>(de: (mois: number) => T): T[] => MOIS.map(de);

// ─── Les relevés ───────────────────────────────────────────────────────────────────────────────

const NUMÉRO = '00012345678';
const SUPERMARCHÉ = 'SUPERMARCHE DU PARC';
const ÉLECTRICITÉ = 'PRELEVEMENT DE ENERGIE VERTE';
const INTERNET = 'PRELEVEMENT DE FIBRE DU LAC';

type Ligne = [date: ISODate, libellé: string, montant: number];

/** Le relevé d'un mois : son virement porte le libellé que l'application a dit de recopier. */
export function opérationsDuMois(m: number, virement: string): Ligne[] {
  const [a, b] = m === 1 ? [180, 200] : m === 2 ? [220, 200] : [200, 200];
  return [
    [jour(m, 2), 'VIR RECU DE EMPLOYEUR SA PAIE', 2500],
    ...(m === 9 ? [] : [[jour(m, 3), `VIR SEPA EMIS ${virement}`, m === 10 ? -500 : -250] as Ligne]),
    [jour(m, 5), 'PRELEVEMENT DE AGENCE DU PORT LOYER', -900],
    [jour(m, 8), ÉLECTRICITÉ, m === 7 ? -135 : -100],
    ...(m === 12 ? [[jour(m, 10), 'PRELEVEMENT DE ASSURANCE DU FOYER', -240] as Ligne] : []),
    [jour(m, 12), INTERNET, m <= 2 ? -30 : -35],
    [jour(m, 14), `CARTE X1234 13/${String(m).padStart(2, '0')} ${SUPERMARCHÉ}`, -a!],
    [jour(m, 24), `CARTE X1234 23/${String(m).padStart(2, '0')} ${SUPERMARCHÉ}`, -b!],
  ];
}

const ENTÊTE = 'Date transaction;Date comptabilisation;Num Compte;Libellé Compte;Libellé opération;Libellé complet;Catégorie;Sous-Catégorie;Montant;Pointée;';
/** Un relevé, dans la forme des exports bancaires français. */
export const relevé = (lignes: Ligne[]): Uint8Array =>
  new TextEncoder().encode(
    [ENTÊTE, ...lignes.map(([date, libellé, montant]) => {
      const d = date.split('-').reverse().join('/');
      return `${d};${d};${NUMÉRO};Compte Courant;${libellé};${libellé};;;${montant.toFixed(2).replace('.', ',')};Non;`;
    })].join('\r\n'),
  );

// ─── La base, et les gestes ────────────────────────────────────────────────────────────────────

export type Figée = { bytes: Uint8Array; instance: InstanceState };
/** La base ouverte, que chaque relevé ferme et rouvre depuis ses octets, comme au redémarrage de l'application. */
export class Base {
  private constructor(
    public store: LedgerStore,
    /** L'heure de l'appareil, en millisecondes ; sans elle, celle de la machine. */
    private readonly now?: () => number,
  ) {}
  static async vide(site: string, now?: () => number): Promise<Base> {
    return new Base(now ? await LedgerStore.create({ sqlJs: SQL, siteId: site, now }) : await baseVide(site), now);
  }
  /** Le fichier, et ce que l'appareil garde à côté (D58) : de quoi rouvrir la même instance. */
  figer(): Figée {
    return { bytes: this.store.export(), instance: this.store.instanceState() };
  }
  static async reprendre(figée: Figée, now?: () => number): Promise<Base> {
    return new Base(await LedgerStore.create({ sqlJs: SQL, ...figée, ...(now ? { now } : {}) }), now);
  }
  lire(): Ledger {
    return this.store.load();
  }
  async rouvrir(): Promise<Ledger> {
    const figée = this.figer();
    this.store.close();
    this.store = (await Base.reprendre(figée, this.now)).store;
    return this.lire();
  }
  /** Écrit un geste comme l'écran : un refus arrête le parcours. */
  écrire(e: Patch | Ecriture): void {
    expect(e.refus ?? []).toEqual([]);
    expect(writeEcriture(this.store, e), 'le geste n’écrit rien').toBe(true);
  }
  /** Où les sections des comptes, des tirelires, des catégories et des flux lisent et écrivent (`SectionTarget`). */
  destination(asOf: ISODate) {
    const { store } = this;
    return {
      get ledger() {
        return store.load();
      },
      asOf,
      upsert: <K extends (typeof LEDGER_KEYS)[number]>(key: K, row: Ledger[K][number]) => store.upsert(key, row),
      remove: (key: (typeof LEDGER_KEYS)[number], id: string) => store.remove(key, id),
      newId: () => uuidv7(),
      mainAccountId: () => PRINCIPAL,
      periodStart: () => budgetPeriodContaining(asOf, store.load().settings.periodStartDay).start,
      get coussin() {
        return store.load().settings.principalCushion;
      },
      setCoussin: (c: number) => store.setSetting('principalCushion', c),
    };
  }
}

/** La ligne vivante de ce nom ; d'un flux corrigé, sa dernière version. */
export const nommé = <T extends { name: string; deletedAt?: string; activeTo?: string }>(rows: T[], nom: string): T => {
  const r = alive(rows).filter((x) => x.name === nom && !x.activeTo);
  expect(r, `« ${nom} » n’est pas dans la base, une seule fois`).toHaveLength(1);
  return r[0]!;
};
const NEUF = { ok: true, shortcut: false };

/** Le plan de l'exemple, déclaré le 1er janvier par les sections de l'application. */
function déclarerLePlan(base: Base): void {
  base.store.setSetting('periodStartDay', 1);
  const d = base.destination(DÉBUT);

  const comptes = new AccountsSection(d);
  comptes.editAccount(comptes.principal!, 'name', 'Compte courant');
  comptes.editAccountBalance(comptes.principal!, euros(3000));
  expect(comptes.ajouter({ name: 'Livret', kind: 'epargne', balance: 0 })).toEqual(NEUF);

  const tirelires = new TirelireSection(d);
  const tirelire = (nom: string) => nommé(tirelires.tirelires, nom);
  expect(tirelires.addPeriodic({ name: 'Charges', amount: euros(240), months: 12, dueDate: '2026-12-10', withFlow: true, accountId: PRINCIPAL })).toEqual(NEUF);
  const assurance = () => tirelires.needs.find((n) => n.tirelireId === tirelire('Charges').id && n.kind === 'dueDate')!;
  tirelires.editNeedOwnName(assurance(), 'Assurance');
  expect(tirelires.addEveryday({ name: 'Courses', amount: euros(400), keep: true })).toEqual(NEUF);
  expect(tirelires.addSavings({ name: 'Épargne', monthly: euros(200), target: euros(10000) })).toEqual(NEUF);
  expect(tirelires.addEveryday({ name: 'Vacances', amount: euros(50), keep: true })).toEqual(NEUF);
  const livret = nommé(d.ledger.accounts, 'Livret').id;
  for (const [nom, accountId] of [['Charges', PRINCIPAL], ['Courses', PRINCIPAL], ['Épargne', livret], ['Vacances', livret]] as const) {
    const t = tirelire(nom);
    const placée = saveTirelirePanel(d.ledger, DÉBUT, t, { ...tirelirePanelFields(t, PRINCIPAL), placement: [{ accountId, share: { kind: 'variable' } }], openingBalances: [] });
    if (!placée.ok) throw new Error(placée.message);
    expect(tirelires.saveTirelireRow(t, placée.row)).toEqual({ ok: true });
  }
  const catégories = new CategorySection(d, (restantes, toutes, nature) => aideCategorieDeNature(restantes, toutes, nature ?? 'expense'));
  expect(catégories.ajouter({ name: 'Paie', nature: 'income' })).toEqual(NEUF);
  for (const name of ['Logement', 'Énergie', 'Abonnements', 'Assurances']) expect(catégories.ajouter({ name, nature: 'expense' })).toEqual(NEUF);
  expect(catégories.ajouter({ name: 'Alimentation', nature: 'expense' }, { tirelireId: tirelire('Courses').id })).toEqual(NEUF);

  // Le panneau du prélèvement attendu : sa catégorie et son motif de libellé.
  const [prélèvement] = dueDateFlowsOf(d.ledger, assurance());
  const r = saveFlowPanel(d.ledger, DÉBUT, prélèvement!, { ...flowPanelFields(prélèvement!), categoryId: nommé(d.ledger.categories, 'Assurances').id, labelPattern: 'assurance du foyer' });
  if (!r.ok) throw new Error(r.message);
  d.upsert('plannedFlows', r.row);

  const flux = new IncomeChargesSection(d);
  const déclarer = (genre: IncomeChargeKind, s: IncomeChargeEntry, catégorie: string, avancés: FlowAdvancedEntry) =>
    expect(
      flux.ajouter(genre, { accountId: PRINCIPAL, interval: 1, unit: 'month', ...s }, flux.valeursAvancees(genre, { dateWindowDays: 5, tolerancePct: undefined, variable: false, categoryId: nommé(d.ledger.categories, catégorie).id, ...avancés })),
    ).toEqual(NEUF);
  déclarer('income', { name: 'Salaire', amount: euros(2500), day: 2 }, 'Paie', { labelPattern: 'employeur sa paie' });
  déclarer('fixedCharge', { name: 'Loyer', amount: euros(900), day: 5 }, 'Logement', { labelPattern: 'agence du port loyer' });
  déclarer('fixedCharge', { name: 'Électricité', amount: euros(100), day: 8 }, 'Énergie', { labelPattern: 'energie verte', tolerancePct: 10 });
  déclarer('fixedCharge', { name: 'Internet', amount: euros(30), day: 12 }, 'Abonnements', { labelPattern: 'fibre du lac', tolerancePct: 10 });
  // « Prévoir un matelas » : dans « Charges », qui couvre l'échéance et la charge fixe rattachée.
  expect(tirelires.prevoirMatelas({ amount: euros(120), tirelireId: tirelire('Charges').id, flowIds: [nommé(d.ledger.plannedFlows, 'Électricité').id] })).toMatchObject({ ok: true, detached: [] });
}

type EcritureImport = ReturnType<typeof ecritureImport>;
/** Importe un relevé comme l'écran Import : lecture, profil, comptes, doublons, écriture, enchaînement (D12). Un témoin rouge y casse ce qui s'écrit. */
export async function importer(base: Base, octets: Uint8Array, àÉcrire: (e: EcritureImport) => EcritureImport = (e) => e): Promise<number> {
  const ledger = base.lire();
  const r = await lireReleve(octets, 'releve.csv');
  if (r.format === 'ofx') throw new Error('le relevé se lit comme un OFX');
  const lu = relireReleve(ledger, r.rows, profilDuReleve(ledger, r.rows, 'releve.csv', uuidv7()).profile, {}, r.valeurs, r.lignes);
  expect(lu.parsed.errors).toEqual([]);
  // Le compte se choisit une fois ; son numéro mémorisé, le relevé suivant le reconnaît (D18).
  if (numeroAMemoriser(ledger, PRINCIPAL, NUMÉRO)) lu.profile.accountMap[NUMÉRO] = PRINCIPAL;
  expect(lu.profile.accountMap).toEqual({ [NUMÉRO]: PRINCIPAL });
  const p = preparerReleve(ledger, { parsed: lu.parsed, profile: lu.profile });
  if (!p.ok) throw new Error(p.message);
  return ecrireImport(base.store, àÉcrire(ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: lu.remember }))).inserted;
}

export const opérations = (l: Ledger, libellé: string): Operation[] =>
  alive(l.operations)
    .filter((o) => o.label.includes(libellé))
    .sort((a, b) => a.date.localeCompare(b.date));

/** Le panneau d'une opération, enregistré : ses parts, la case « ponctuelle », et l'automatisme à garder. */
function enregistrerLePanneau(base: Base, o: Operation, parts: Parameters<typeof saveDivision>[2], choix: Parameters<typeof saveDivision>[3]): void {
  const r = saveDivision(base.lire(), o.id, parts, choix);
  if (!r.ok) throw new Error(r.message);
  base.écrire(r.ecriture);
}

// ─── Les lectures ──────────────────────────────────────────────────────────────────────────────

/** Le plan de chaque mois de 2026, lu à `today` : une ligne par mois, en euros. */
export const lePlan = (l: Ledger, today: ISODate) =>
  parMois((m) => {
    const plan = computePlan(l, periodReadingDate(budgetPeriodContaining(jour(m, 1), l.settings.periodStartDay), today), today);
    const dotations: Record<string, number> = {};
    for (const x of plan.lines) dotations[x.name === x.tirelireName ? x.name : `${x.tirelireName}, ${x.name}`] = x.requested / 100;
    return { revenus: plan.totals.incomes / 100, charges: plan.totals.fixedCharges / 100, dotations, marge: plan.totals.margin / 100 };
  });
/** Le point 1, puis le point 4 : « Internet » à 30 €, ou à 35 € à partir du mois `àPartirDe`. */
export const plan = (àPartirDe = 13) =>
  parMois((m) => ({
    revenus: 2500,
    charges: m < àPartirDe ? 1030 : 1035,
    dotations: { 'Charges, Assurance': 20, 'Charges, Matelas': 10, Courses: 400, Épargne: 200, Vacances: 50 },
    marge: m < àPartirDe ? 790 : 785,
  }));

/** Ce que le réel propose de corriger, tous genres compris : le flux, le montant proposé, et à partir de quand. */
export const lesPropositions = (l: Ledger, today: ISODate) => readRealProposals(l, today).map((p) => (p.code === 'flowAdjustment' ? [p.flowName, (p.proposedAmount ?? 0) / 100, p.from] : [p.code]));
const lesManques = (l: Ledger, today: ISODate) => readAlerts(l, { today, count: 4 }, ['dueDateShortfall', 'forecastShortfall', 'principalOverdrawn']).map((a) => a.message);
const retenu = (l: Ledger, today: ISODate) => readBuffers(l, today).buffers.map((b) => [b.tirelireName, b.held / 100]);
/** Ce qu'une opération verse à chaque tirelire, ou y prend. */
export const lesParts = (l: Ledger, o: Operation) =>
  Object.fromEntries((indexLedger(l).linesByOperation.get(o.id) ?? []).filter((x) => x.tirelireId).map((x) => [l.tirelires.find((t) => t.id === x.tirelireId)!.name, Math.abs(x.amount) / 100]));

/** Le solde de chaque tirelire à la fin de chaque mois, lu à `today`. Le témoin rouge y substitue une version cassée. */
export type LireLAnnée = (l: Ledger, today: ISODate) => Record<string, number[]>;
export const lireLAnnée: LireLAnnée = (l, today) => Object.fromEntries(readTirelireYears(l, durationPeriods(l, today, { from: DÉBUT, to: today }), today).map((t) => [t.name, t.periods.map((p) => p.after / 100)]));
/** Le tableau du point 7. */
const TIRELIRES: Record<string, number[]> = {
  Charges: [30, 60, 90, 120, 150, 180, 175, 205, 235, 265, 295, 85],
  Courses: [20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Épargne: parMois((m) => 200 * m),
  Vacances: parMois((m) => 50 * m),
};

/** Le Bilan de l'année : les totaux, puis les dépenses par catégorie. */
export function leBilan(l: Ledger, today: ISODate) {
  const année = durationPeriods(l, today, { from: DÉBUT, to: today });
  const { total } = readDurationTotals(l, année, today);
  return {
    ...totaux(total),
    dépenses: Object.fromEntries(reviewCategories(l, année, today).filter((r) => r.nature === 'expense' && !isTirelireLine(r) && r.totalSpent).map((r) => [r.name, r.totalSpent / 100])),
  };
}
const totaux = (t: Pick<DurationTotals['total'], 'income' | 'expense' | 'setAside' | 'takenBack' | 'unclassifiedIncome' | 'unclassifiedExpense'>) => ({
  entrés: t.income / 100,
  sortis: t.expense / 100,
  deCôté: t.setAside / 100,
  repris: t.takenBack / 100,
  àClasser: t.unclassifiedIncome.count + t.unclassifiedExpense.count,
});
/** Le patron de l'utilisateur : le rapport général, dont les blocs qui lisent une durée lisent l'année. */
export const PATRON: ReportPattern = {
  id: 'mon-annee',
  name: 'Mon année',
  description: 'Le rapport général, sur douze mois.',
  blocks: REPORT_PATTERNS[0]!.blocks.map((b) => (b.block === 'durationTotals' ? { ...b, options: { periods: 12 } } : b)),
};
export function lesTotauxDuRapport(l: Ledger, today: ISODate) {
  const bloc = readReport(l, PATRON, today).blocks.find((b) => b.block === 'durationTotals');
  if (bloc?.status !== 'read') throw new Error('le rapport ne lit pas les totaux de l’année');
  return totaux(bloc.values.total);
}

export const lesSoldes = (l: Ledger, today: ISODate) => {
  const idx = indexLedger(l);
  return {
    comptes: Object.fromEntries(alive(l.accounts).map((a) => [a.name, accountBalance(a, l, today) / 100])),
    tirelires: Object.fromEntries(alive(l.tirelires).map((t) => [t.name, tirelireBalance(t, idx, today) / 100])),
  };
};


// ─── L'année, mois après mois ──────────────────────────────────────────────────────────────────

/** Le plan déclaré, puis l'ordre que le Plan propose, enregistré. Rend le libellé de virement à recopier à la banque. */
export async function commencerLAnnée(base: Base): Promise<string> {
  // ─── 1. Le plan ──────────────────────────────────────────────────────────────────────────────
  déclarerLePlan(base);
  let l = await base.rouvrir();
  expect(lePlan(l, DÉBUT)).toEqual(plan());

  // ─── 2. Quoi virer : l'ordre que le Plan propose, enregistré, puis posé à la banque ──────────
  const leSien = computePlan(l, DÉBUT, DÉBUT);
  expect(leSien.transfers.map((t) => [t.accountName, t.permanent / 100, planCardGestures(l, t)])).toEqual([['Livret', 250, ['record', 'modifyBeforeRecord']]]);
  const ordre = recordProposedOrder(l, leSien, leSien.transfers[0]!, uuidv7())!;
  base.store.upsert('plannedFlows', ordre);
  l = await base.rouvrir();
  expect(alive(l.plannedFlows).filter((f) => f.kind === 'transfer').map((f) => f.amount / 100)).toEqual([-250]);
  expect(computePlan(l, DÉBUT, DÉBUT).transfers.flatMap((t) => planCardGestures(l, t))).not.toContain('record');
  const { label } = orderInstruction(ordre);
  return label!;
}

/**
 * Un mois tenu, et tout ce qui s'y vérifie : son relevé importé, puis les gestes de l'utilisateur, relus sur la base
 * rouverte. `label` : le libellé de virement que `commencerLAnnée` a rendu.
 */
export async function tenirLeMois(base: Base, m: number, label: string, lireLesTirelires: LireLAnnée = lireLAnnée): Promise<void> {
  const today = finDuMois(m);
  const lignes = opérationsDuMois(m, label);
  expect(lesManques(base.lire(), today), `les manques annoncés avant le relevé du mois ${m}`).toEqual([]);
  if (m === 7) expect(retenu(base.lire(), today)).toEqual([['Charges', 70]]);
  expect(await importer(base, relevé(lignes))).toBe(lignes.length);
  let l = await base.rouvrir();

  // ─── 3. Classer : janvier à la main, et l'automatisme gardé au second achat ────────────────
  const achats = opérations(l, SUPERMARCHÉ).filter((o) => o.date >= jour(m, 1));
  expect(achats).toHaveLength(2);
  if (m === 1) {
    expect(achats.map((o) => o.state)).toEqual(['untreated', 'untreated']);
    const categoryId = nommé(l.categories, 'Alimentation').id;
    // La catégorie choisie amène sa tirelire par défaut (D32).
    const part = [{ categoryId, tirelireId: categoryTirelire(l, categoryId)!, share: { kind: 'variable' as const } }];
    enregistrerLePanneau(base, achats[0]!, part, { oneOff: false });
    enregistrerLePanneau(base, achats[1]!, part, { oneOff: false, automationPattern: SUPERMARCHÉ });
  } else expect(achats.map((o) => [o.state, lesParts(l, o)])).toEqual(achats.map((o) => ['reconciled', { Courses: -o.amount / 100 }]));

  // ─── Ce que le réel propose : en mars, en juillet, et l'ordre que le virement cumulé contredit ──
  const proposées = { 3: [['Internet', -35, jour(4, 1)]], 7: [['Électricité', -135, jour(8, 1)]], 10: [['Virement Livret', -500, jour(11, 1)]] }[m] ?? [];
  expect(lesPropositions(base.lire(), today), `les propositions du mois ${m}`).toEqual(proposées);
  const répartitions = transferSplits(base.lire(), today);
  expect(répartitions.map((r) => r.amount / 100), `les virements à répartir du mois ${m}`).toEqual(m === 10 ? [500] : []);

  // ─── 4. Corriger son plan : « Internet » à 35 € à partir d'avril ───────────────────────────
  if (m === 3) {
    l = base.lire();
    writeAdjustmentReply(base.store, answerAdjustment(l, today, proposalKey(readRealProposals(l, today)[0]!.subject), 'accept'));
    expect(lePlan(await base.rouvrir(), today)).toEqual(plan(4));
  }

  // ─── 5 et 6. L'électricité confirmée, son dépassement pris au matelas ; puis la correction refusée ──
  if (m === 7) {
    const [àConfirmer, ...autres] = readAlerts(l, { today }, ['matchProposal']);
    expect([àConfirmer!.flowName, autres]).toEqual(['Électricité', []]);
    base.écrire(applyMatch(l, àConfirmer!));
    l = base.lire();
    const facture = opérations(l, ÉLECTRICITÉ).at(-1)!;
    expect(lesParts(l, facture)).toEqual({ Charges: 35 });
    expect(retenu(l, today)).toEqual([['Charges', 35]]);
    // Refuser une correction de flux, c'est marquer l'opération « ponctuelle » (D96, #575) : ses parts restent.
    expect(lesPropositions(l, today)).toEqual(proposées);
    const parts = alive(l.subOperations).filter((s) => s.operationId === facture.id);
    enregistrerLePanneau(base, facture, parts.map(({ id, share, categoryId, tirelireId }) => ({ id, share, ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}) })), { oneOff: true });
    l = await base.rouvrir();
    expect([lesParts(l, opérations(l, ÉLECTRICITÉ).at(-1)!), retenu(l, today)]).toEqual([{ Charges: 35 }, [['Charges', 35]]]);
    expect(lePlan(l, today)).toEqual(plan(4));
  }

  // ─── 2. Le virement d'octobre, pour deux mois ──────────────────────────────────────────────
  if (m === 10) {
    l = base.lire();
    const [r] = répartitions;
    expect([Object.fromEntries(r!.parts.map((p) => [p.tirelireName, p.amount / 100])), r!.unallocated]).toEqual([{ Épargne: 400, Vacances: 100 }, 0]);
    const validée = acceptTransferSplit(l, r!.operationId, today);
    if (!validée.ok) throw new Error(validée.message);
    base.écrire(validée.patch);
  }

  // ─── Le mois fait, relu sur la base rouverte ───────────────────────────────────────────────
  l = await base.rouvrir();
  expect(lesPropositions(l, today), `les propositions qui restent du mois ${m}`).toEqual([]);
  expect(lesManques(l, today), `les manques annoncés au mois ${m}`).toEqual([]);
  const virement = opérations(l, label).filter((o) => o.date >= jour(m, 1));
  expect(virement.map((o) => lesParts(l, o))).toEqual(m === 9 ? [] : [m === 10 ? { Épargne: 400, Vacances: 100 } : { Épargne: 200, Vacances: 50 }]);
  expect(unallocated(nommé(l.accounts, 'Livret'), l, indexLedger(l), today)).toBe(0);
  // ─── 7. Suivre ses tirelires, à la fin de chaque mois
  const jusquIci = Object.fromEntries(Object.entries(TIRELIRES).map(([nom, soldes]) => [nom, soldes.slice(0, m)]));
  const lus = lireLesTirelires(l, today);
  expect(lus, `« Épargne » à la fin du mois ${m} : ${lus['Épargne']?.at(-1)}`).toEqual(jusquIci);
}
