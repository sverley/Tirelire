/**
 * Harnais d'audit de #644 : le parcours de bout en bout de la v0.4, au registre (I3, U3), avec son
 * témoin rouge. D'une base vide, une année de comptes sur un plan qui porte des dépenses et des revenus
 * irréguliers.
 *
 * L'usage est U3 — le budget d'abord, l'import ensuite —, que la v0.4 prolonge : le plan se déclare le
 * 5 janvier 2026 ; un premier relevé, lu le 11 juillet, un second, qui le recouvre, lu le 31 décembre.
 * Entre les deux, tous les gestes de l'utilisateur : confirmer, reprendre, désigner, classer, garder un
 * automatisme, relier une tirelire.
 *
 * Tout s'écrit par les fonctions du cœur que les écrans appellent (D89) : les sections de « Plus » et de
 * l'assistant pour le plan, la chaîne de l'écran Import, les gestes des écrans Opérations et Bilan. La
 * base se ferme et se rouvre après chaque étape : ce qui se vérifie se lit sur la base rouverte.
 *
 * L'exemple est inventé (D84). Chaque montant attendu vient de l'issue, jamais du calcul.
 *
 * Ce qu'il ne garde pas : ce que montrent les écrans (`VM-I3-u3-rapprochement`), ni la correction du
 * budget en cours d'année, ni les relevés abîmés, qui ont leurs harnais.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  AccountsSection,
  CategorySection,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  TirelireSection,
  accountBalance,
  aideCategorieDeNature,
  alive,
  apercuImport,
  applyBulkOccurrence,
  applyMatch,
  automationProposals,
  budgetPeriodContaining,
  bulkOccurrencePlan,
  bulkOfferedFlows,
  bulkTransferAccounts,
  bulkTransferPlan,
  categoriesToLink,
  categoryTirelire,
  completePeriods,
  computePlan,
  designateTransfer,
  dueDateFlowsOf,
  durationPeriods,
  ecrireImport,
  ecritureImport,
  euros,
  flowPanelFields,
  indexLedger,
  isTirelireLine,
  keepAutomationProposal,
  linkCategories,
  lireReleve,
  missingFlows,
  numeroAMemoriser,
  offeredOperations,
  periodReadingDate,
  preparerReleve,
  profilDuReleve,
  readAlerts,
  readBudgetComparison,
  readDurationTotals,
  readSituation,
  readToAdjust,
  recordOrderFromTransfer,
  relireReleve,
  resumeOccurrence,
  reviewSeasons,
  reviewVariableCharges,
  saveDivision,
  saveFlowPanel,
  saveTirelirePanel,
  tirelireBalance,
  tirelireComponents,
  tirelirePanelFields,
  unallocated,
  unclassifiedOperations,
  uuidv7,
  writeEcriture,
  type BilanImport,
  type Ecriture,
  type FlowAdvancedEntry,
  type ISODate,
  type IncomeChargeEntry,
  type IncomeChargeKind,
  type Ledger,
  type Operation,
  type Patch,
} from '../src/index.js';
import { baseVide } from './parcours.js';

const SQL = await initSqlJs();

const DECLARE = '2026-01-05';
const LU_EN_JUILLET = '2026-07-11';
const LU_EN_DECEMBRE = '2026-12-31';
const PRINCIPAL = MAIN_ACCOUNT_ID;

// ─── Les relevés ───────────────────────────────────────────────────────────────────────────────

const NUMÉRO = '00098765432';
const CHÈQUE = 'CHEQUE EMIS 7000123';
const VIREMENT = 'VIR SEPA EMIS VERS M DUPONT MOTIF EPARGNE MENSUELLE';
const SUPERMARCHÉ = 'SUPERMARCHE DU PARC';
const STATION = 'STATION SERVICE NORD';
const CINÉMA = 'CINEMA LE REX';
const RETRAIT = 'RETRAIT DAB 25/06 AGENCE CENTRE';

type Ligne = { date: ISODate; libellé: string; montant: number };
const deux = (n: number) => String(n).padStart(2, '0');
const jour = (mois: number, j: number): ISODate => `2026-${deux(mois)}-${deux(j)}`;
/** Un paiement par carte, débité le lendemain de l'achat : la date de l'achat est dans le libellé. */
const carte = (date: ISODate, marchand: string, montant: number): Ligne => {
  const achat = new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString();
  return { date, libellé: `CARTE X2009 ${achat.slice(8, 10)}/${achat.slice(5, 7)} ${marchand}`, montant: -montant };
};

/** Les 145 opérations de l'année, dans l'ordre des dates. */
function opérationsDeLAnnée(): Ligne[] {
  const lignes: Ligne[] = [];
  const op = (date: ISODate, libellé: string, montant: number) => lignes.push({ date, libellé, montant });
  const cinéma = [100, 90, 95, 85, 110, 60, 95, 120, 85, 90, 90, 60];
  for (let m = 1; m <= 12; m++) {
    op(jour(m, 2), 'VIR RECU DE EMPLOYEUR SA PAIE', 2600);
    op(jour(m, 3), VIREMENT, -200);
    op(jour(m, 5), 'PRELEVEMENT DE AGENCE DU PORT LOYER', -800);
    op(jour(m, 8), 'PRELEVEMENT DE CREDIT AUTO PLUS', -150);
    if (m === 5) op(jour(5, 22), CHÈQUE, -100);
    else if (m !== 8 && m !== 9) op(jour(m, 10), 'PRELEVEMENT DE ECOLE DES TILLEULS', -100);
    for (const [j, montant] of [[7, 120], [14, 130], [21, 115], [m === 6 ? 30 : 27, 105]] as const) lignes.push(carte(jour(m, j), SUPERMARCHÉ, montant));
    lignes.push(carte(jour(m, 16), STATION, [100, 110, 90][(m - 1) % 3]!));
    lignes.push(carte(jour(m, 23), CINÉMA, cinéma[m - 1]!));
  }
  lignes.push(carte(jour(7, 2), SUPERMARCHÉ, 105));
  op(jour(6, 15), 'VIR RECU DE EMPLOYEUR SA PRIME ANNUELLE', 1200);
  op(jour(12, 15), 'PRELEVEMENT DE ASSURANCE DU FOYER', -360);
  op(jour(8, 24), 'FACTURE ARTISAN TRAVAUX CUISINE', -1600);
  for (const [m, montant] of [[2, 280], [4, 310], [6, 190], [8, 160], [10, 200], [12, 300]] as const) op(jour(m, 20), 'PRELEVEMENT DE ENERGIE VERTE', -montant);
  for (const [d, montant] of [[jour(6, 12), 750], [jour(6, 28), 1300], [jour(7, 20), 1550], [jour(8, 14), 1200]] as const) op(d, 'VIR RECU DE AGENCE LOCATION GITE', montant);
  op(jour(6, 25), RETRAIT, -60);
  return lignes.sort((a, b) => a.date.localeCompare(b.date));
}

const ENTÊTE = 'Date transaction;Date comptabilisation;Num Compte;Libellé Compte;Libellé opération;Libellé complet;Catégorie;Sous-Catégorie;Montant;Pointée;';
/** Un relevé, dans la forme des exports bancaires français. */
function relevé(du: ISODate, au: ISODate): Uint8Array {
  const lignes = opérationsDeLAnnée().filter((l) => l.date >= du && l.date <= au);
  const texte = lignes.map(({ date, libellé, montant }) => {
    const d = date.split('-').reverse().join('/');
    return `${d};${d};${NUMÉRO};Compte Courant;${libellé};${libellé};;;${montant.toFixed(2).replace('.', ',')};Non;`;
  });
  return new TextEncoder().encode([ENTÊTE, ...texte].join('\r\n'));
}

// ─── La base, et les gestes ────────────────────────────────────────────────────────────────────

/** La base ouverte, que chaque étape ferme et rouvre depuis ses octets, comme au redémarrage de l'application. */
class Base {
  #store: LedgerStore;
  readonly #site: string;
  private constructor(store: LedgerStore, site: string) {
    this.#store = store;
    this.#site = site;
  }
  static async vide(site: string): Promise<Base> {
    return new Base(await baseVide(site), site);
  }
  get store(): LedgerStore {
    return this.#store;
  }
  lire(): Ledger {
    return this.#store.load();
  }
  async rouvrir(): Promise<Ledger> {
    const bytes = this.#store.export();
    this.#store.close();
    this.#store = await LedgerStore.create({ sqlJs: SQL, siteId: this.#site, bytes });
    return this.lire();
  }
  fermer(): void {
    this.#store.close();
  }
  /** Écrit un geste comme l'écran : un refus arrête le parcours. */
  écrire(e: Patch | Ecriture): void {
    expect(e.refus ?? []).toEqual([]);
    expect(writeEcriture(this.#store, e), 'le geste n’écrit rien').toBe(true);
  }
  /** Où les sections des comptes, des tirelires, des catégories et des flux lisent et écrivent (`SectionTarget`). */
  destination(asOf: ISODate) {
    const store = this.#store;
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

const nommé = <T extends { name: string; deletedAt?: string }>(rows: T[], nom: string): T => {
  const r = alive(rows).filter((x) => x.name === nom);
  expect(r, `« ${nom} » n’est pas dans la base, une seule fois`).toHaveLength(1);
  return r[0]!;
};
const NEUF = { ok: true, shortcut: false };

/** Le plan de l'exemple, déclaré le 5 janvier par les sections de l'application. */
function déclarerLePlan(base: Base): void {
  base.store.setSetting('periodStartDay', 1);
  const d = base.destination(DECLARE);

  const comptes = new AccountsSection(d);
  comptes.editAccount(comptes.principal!, 'name', 'Compte courant');
  comptes.editAccountBalance(comptes.principal!, euros(5000));
  expect(comptes.ajouter({ name: 'Livret', kind: 'epargne', balance: 0 })).toEqual(NEUF);

  const tirelires = new TirelireSection(d);
  for (const [name, montant] of [['Courses', 500], ['Voiture', 250], ['Loisirs', 80]] as const) expect(tirelires.addEveryday({ name, amount: euros(montant), keep: false })).toEqual(NEUF);
  expect(tirelires.addPeriodic({ name: 'Électricité', amount: undefined, amountBy: 'year', annualTotal: euros(1440), months: 2, dueDate: '2026-02-20', withFlow: true, accountId: PRINCIPAL })).toEqual(NEUF);
  expect(tirelires.editOpeningBalance(nommé(tirelires.tirelires, 'Électricité'), euros(150))).toBe('');
  expect(tirelires.addPeriodic({ name: 'Assurance habitation', amount: euros(360), months: 12, dueDate: '2026-12-15', withFlow: true, accountId: PRINCIPAL })).toEqual(NEUF);
  expect(tirelires.addPeriodic({ name: 'Travaux', amount: euros(1600), once: true, dueDate: '2026-08-20', withFlow: true, accountId: PRINCIPAL })).toEqual(NEUF);
  expect(tirelires.addSavings({ name: 'Épargne', monthly: euros(200), target: euros(10000) })).toEqual(NEUF);
  // Le panneau de la tirelire : « Épargne » est placée sur « Livret ».
  const épargne = nommé(tirelires.tirelires, 'Épargne');
  const livret = nommé(d.ledger.accounts, 'Livret');
  const placée = saveTirelirePanel(d.ledger, DECLARE, épargne, { ...tirelirePanelFields(épargne, PRINCIPAL), placement: [{ accountId: livret.id, share: { kind: 'variable' } }], openingBalances: [] });
  if (!placée.ok) throw new Error(placée.message);
  expect(tirelires.saveTirelireRow(épargne, placée.row)).toEqual({ ok: true });
  // Le panneau de chaque prélèvement attendu : son motif de libellé.
  for (const [nom, motif] of [['Électricité', 'energie verte'], ['Assurance habitation', 'assurance du foyer'], ['Travaux', 'artisan travaux']] as const) {
    const t = nommé(tirelires.tirelires, nom);
    const [flux, ...autres] = dueDateFlowsOf(d.ledger, tirelires.needs.find((n) => n.tirelireId === t.id)!);
    expect(autres).toEqual([]);
    const r = saveFlowPanel(d.ledger, DECLARE, flux!, { ...flowPanelFields(flux!), labelPattern: motif });
    if (!r.ok) throw new Error(r.message);
    d.upsert('plannedFlows', r.row);
  }

  const catégories = new CategorySection(d, (restantes, toutes, nature) => aideCategorieDeNature(restantes, toutes, nature ?? 'expense'));
  const idDe = (nom: string) => nommé(tirelires.tirelires, nom).id;
  expect(catégories.ajouter({ name: 'Revenus', nature: 'income' })).toEqual(NEUF);
  for (const name of ['Logement', 'École', 'Sorties']) expect(catégories.ajouter({ name, nature: 'expense' })).toEqual(NEUF);
  expect(catégories.ajouter({ name: 'Automobile', nature: 'expense' }, { tirelireId: idDe('Voiture') })).toEqual(NEUF);
  expect(catégories.ajouter({ name: 'Alimentation', nature: 'expense' }, { tirelireId: idDe('Courses') })).toEqual(NEUF);

  const flux = new IncomeChargesSection(d);
  const catégorie = (nom: string) => nommé(d.ledger.categories, nom).id;
  const déclarer = (genre: IncomeChargeKind, s: IncomeChargeEntry, avancés: FlowAdvancedEntry) =>
    expect(flux.ajouter(genre, { accountId: PRINCIPAL, ...s }, flux.valeursAvancees(genre, { dateWindowDays: 5, tolerancePct: undefined, variable: false, ...avancés }))).toEqual(NEUF);
  const mensuel = { interval: 1, unit: 'month' as const };
  déclarer('income', { name: 'Salaire', amount: euros(2600), ...mensuel, day: 2 }, { categoryId: catégorie('Revenus'), labelPattern: 'employeur sa paie' });
  déclarer('income', { name: 'Prime', amount: euros(1200), interval: 1, unit: 'year', date: '2026-06-15', spread: true }, { labelPattern: 'prime annuelle' });
  déclarer('income', { name: 'Location d’été', amount: undefined, seasonal: true, annualTotal: euros(4800), months: [5, 6, 7, 8] }, { labelPattern: 'location gite' });
  déclarer('fixedCharge', { name: 'Loyer', amount: euros(800), ...mensuel, day: 5 }, { categoryId: catégorie('Logement'), labelPattern: 'agence du port loyer' });
  déclarer('fixedCharge', { name: 'Scolarité', amount: euros(100), ...mensuel, day: 10 }, { categoryId: catégorie('École'), labelPattern: 'ecole des tilleuls', months: [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] });
  déclarer('fixedCharge', { name: 'Crédit auto', amount: euros(150), ...mensuel, day: 8 }, { categoryId: catégorie('Automobile'), labelPattern: 'credit auto plus' });
}

/** Importe un relevé comme l'écran Import : lecture, profil, comptes, doublons, écriture, enchaînement (D12). */
async function importer(base: Base, octets: Uint8Array): Promise<{ bilan: BilanImport; lues: number; connues: number; probables: number }> {
  const ledger = base.lire();
  const nom = 'releve.csv';
  const r = await lireReleve(octets, nom);
  if (r.format === 'ofx') throw new Error('le relevé se lit comme un OFX');
  const lu = relireReleve(ledger, r.rows, profilDuReleve(ledger, r.rows, nom, uuidv7()).profile, {}, r.valeurs, r.lignes);
  expect(lu.parsed.errors).toEqual([]);
  // Le compte se choisit une fois ; son numéro mémorisé, le relevé suivant le reconnaît (D18).
  if (numeroAMemoriser(ledger, PRINCIPAL, NUMÉRO)) lu.profile.accountMap[NUMÉRO] = PRINCIPAL;
  expect(lu.profile.accountMap).toEqual({ [NUMÉRO]: PRINCIPAL });
  const p = preparerReleve(ledger, { parsed: lu.parsed, profile: lu.profile });
  if (!p.ok) throw new Error(p.message);
  const bilan = ecrireImport(base.store, ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: lu.remember }));
  return { bilan, lues: lu.parsed.rows.length, connues: p.prep.candidates.filter((c) => c.exact).length, probables: apercuImport(p.prep, p.decisions).probables.length };
}

const parFlux = (bilan: BilanImport) => {
  const n: Record<string, number> = {};
  for (const m of bilan.autoMatchedList) n[m.flowName] = (n[m.flowName] ?? 0) + 1;
  return n;
};
const opérations = (l: Ledger, libellé: string): Operation[] =>
  alive(l.operations)
    .filter((o) => o.label.includes(libellé))
    .sort((a, b) => a.date.localeCompare(b.date));

/** Confirme ce que l'écran Opérations propose de rapprocher, une proposition après l'autre ; rend ce qui l'a été. */
function confirmerLesPropositions(base: Base, today: ISODate): Array<[string, ISODate, number]> {
  const confirmées: Array<[string, ISODate, number]> = [];
  for (;;) {
    const [p] = readAlerts(base.lire(), { today }, ['matchProposal']);
    if (!p) return confirmées.sort((a, b) => a[1].localeCompare(b[1]));
    base.écrire(applyMatch(base.lire(), p));
    confirmées.push([p.flowName, p.operationDate, p.operationAmount / 100]);
    expect(confirmées.length, 'une proposition confirmée se propose encore').toBeLessThan(20);
  }
}

// ─── Les lectures ──────────────────────────────────────────────────────────────────────────────

/** Les périodes de `du` à `au`, comme le Bilan sur une durée de date à date. */
const périodes = (l: Ledger, today: ISODate, du: ISODate, au: ISODate) => durationPeriods(l, today, { from: du, to: au });

/** Le plan de chaque période de 2026, lu à `today` : une ligne par période, en euros, et le total des marges. */
function lePlan(l: Ledger, today: ISODate) {
  const lignes = Array.from({ length: 12 }, (_, i) => {
    const période = budgetPeriodContaining(jour(i + 1, 1), l.settings.periodStartDay);
    const plan = computePlan(l, periodReadingDate(période, today), today);
    const de = (versement: boolean) => plan.lines.filter((x) => (x.kind === 'payout') === versement).reduce((s, x) => s + x.requested, 0) / 100;
    return { revenus: plan.totals.incomes / 100, versements: -de(true), charges: plan.totals.fixedCharges / 100, dotations: de(false), marge: plan.totals.margin / 100 };
  });
  return { lignes, marges: lignes.reduce((s, x) => s + x.marge, 0) };
}
/** Le tableau du point 1 : chaque montant une fois. */
const PLAN = {
  lignes: Array.from({ length: 12 }, (_, i) => {
    const m = i + 1;
    const [charges, dotations, marge] = m <= 7 ? [900, 1380, 820] : m === 8 ? [800, 1380, 920] : m === 9 ? [800, 1180, 1120] : [900, 1180, 1020];
    return { revenus: 2600, versements: 500, charges, dotations, marge };
  }),
  marges: 10840,
};

/** Tout ce que porte « À ajuster », nommé, et son compte de points. */
function àAjuster(l: Ledger, today: ISODate) {
  const a = readToAdjust(l, today);
  return {
    points: a.count,
    réserves: Object.fromEntries(a.awaitingReserves.map((r) => [r.tirelireName, r.advance / 100])),
    àVirer: Object.fromEntries(a.transfers.accounts.map((t) => [t.accountName, t.net / 100])),
    autres: [...a.dueDates, ...a.shortfalls, ...a.proposals, ...a.transfers.otherGaps, ...a.warnings],
  };
}

/** Les alertes du fichier, hors les réserves en attente que « À ajuster » porte déjà. */
const alertes = (l: Ledger, today: ISODate) => readAlerts(l, { today }).filter((a) => a.code !== 'awaitingReserve');

/** Le total de l'année d'un revenu saisonnier : sa part d'un mois, sur ses mois (#626). */
const totalDeLAnnée = (l: Ledger, id: string) => {
  const f = l.plannedFlows.find((x) => x.id === id)!;
  return f.amount * f.periodicity.months!.length;
};

/** Le Bilan de `du` à `au` : la synthèse, et ce que chaque budget par période dit de sa moyenne. */
function leBilan(l: Ledger, today: ISODate, du: ISODate, au: ISODate) {
  const pp = périodes(l, today, du, au);
  const { total } = readDurationTotals(l, pp, today);
  const comparées = readBudgetComparison(l, pp, pp.length, today).lines.filter((x) => isTirelireLine(x.review));
  return {
    périodes: pp.length,
    entrés: total.income / 100,
    sortis: total.expense / 100,
    deCôté: total.setAside / 100,
    repris: total.takenBack / 100,
    dépensesNonClassées: [total.unclassifiedExpense.count, total.unclassifiedExpense.total / 100],
    revenusNonClassés: total.unclassifiedIncome.count,
    moyennes: Object.fromEntries(
      ['Courses', 'Voiture', 'Loisirs'].map((nom) => {
        const x = comparées.find((y) => y.review.tirelireId === nommé(l.tirelires, nom).id);
        return [nom, [x!.average / 100, x!.review.target! / 100, x!.verdict === 'over' ? 'au-dessus' : '']];
      }),
    ),
    complètes: completePeriods(l, pp, today).map((i) => pp[i]!.key),
    électricité: reviewVariableCharges(l, today).map((x) => [x.name, x.bills, x.paid / 100, x.planned / 100]),
    location: reviewSeasons(l, today).map((x) => [x.name, x.payments, x.toConfirm, x.received / 100, totalDeLAnnée(l, x.flowId) / 100, x.expected / 100]),
  };
}

/** Les soldes des comptes, leur non affecté et le solde de chaque tirelire, en euros. */
function lesSoldes(l: Ledger, today: ISODate) {
  const idx = indexLedger(l);
  const comptes = alive(l.accounts).map((a) => [a.name, { solde: accountBalance(a, l, today) / 100, nonAffecté: unallocated(a, l, idx, today) / 100 }]);
  return { comptes: Object.fromEntries(comptes), tirelires: Object.fromEntries(alive(l.tirelires).map((t) => [t.name, tirelireBalance(t, idx, today) / 100])) };
}

/** I2 : le solde de chaque compte — son solde initial et ses mouvements — est la somme de ses composantes et du non affecté. */
function vérifierLesComposantes(l: Ledger, today: ISODate, nonAffecté: Record<string, number>): void {
  const idx = indexLedger(l);
  for (const a of alive(l.accounts)) {
    const mouvements = alive(l.operations).reduce((s, o) => (o.date > today ? s : o.accountId === a.id ? s + o.amount : o.transferAccountId === a.id ? s - o.amount : s), 0);
    const composantes = alive(l.tirelires).reduce((s, t) => s + (tirelireComponents(t, idx, today).get(a.id) ?? 0), 0);
    expect(composantes + euros(nonAffecté[a.name]!), `« ${a.name} » au ${today} : composantes et non affecté`).toBe((a.openingBalance ?? 0) + mouvements);
  }
}

/** I10 : lire le plan, le Bilan et les alertes laisse la base identique, à l'octet. */
function lireSansÉcrire(base: Base, today: ISODate): void {
  const avant = base.store.export();
  const l = base.lire();
  lePlan(l, today);
  leBilan(l, today, jour(1, 1), today);
  readSituation(l, budgetPeriodContaining(today, l.settings.periodStartDay), today);
  readToAdjust(l, today);
  alertes(l, today);
  expect(base.store.export()).toEqual(avant);
}

/** Lit les attendus non reçus dans le bloc du Bilan et dans les alertes. Le témoin rouge y substitue une version cassée. */
type LireLesAttendus = (ledger: Ledger, today: ISODate) => { bilan: string[]; alertes: string[] };
const lireLesAttendus: LireLesAttendus = (ledger, today) => {
  const dire = (m: { name: string; expectedDate: ISODate }) => `${m.name} du ${m.expectedDate}`;
  return {
    bilan: readSituation(ledger, budgetPeriodContaining(today, ledger.settings.periodStartDay), today).missing.map(dire),
    alertes: readAlerts(ledger, { today }, ['missingFlow']).map(dire),
  };
};
function vérifierLesAttendus(lire: LireLesAttendus, l: Ledger, today: ISODate, voulus: string[]): void {
  const lus = lire(l, today);
  expect(lus, `attendus non reçus au ${today} : ${[...new Set([...lus.bilan, ...lus.alertes])].join(', ') || 'aucun'}`).toEqual({ bilan: voulus, alertes: voulus });
}

// ─── Le parcours ───────────────────────────────────────────────────────────────────────────────

async function parcoursV04(site: string, attendus: LireLesAttendus): Promise<void> {
  const base = await Base.vide(site);

  // ─── 1. Le plan ──────────────────────────────────────────────────────────────────────────────
  déclarerLePlan(base);
  let l = await base.rouvrir();
  expect(alive(l.operations)).toEqual([]);
  expect(lePlan(l, DECLARE)).toEqual(PLAN);
  expect(àAjuster(l, DECLARE)).toEqual({ points: 3, réserves: { Prime: 600, 'Location d’été': 2000 }, àVirer: { Livret: 200 }, autres: [] });

  // ─── 2. Le premier relevé ────────────────────────────────────────────────────────────────────
  const premier = await importer(base, relevé(jour(1, 2), jour(6, 30)));
  l = await base.rouvrir();
  expect([premier.lues, premier.connues, premier.probables, premier.bilan.inserted]).toEqual([73, 0, 0, 73]);
  expect(alive(l.operations)).toHaveLength(73);
  expect(premier.bilan.autoMatched).toBe(24);
  expect(parFlux(premier.bilan)).toEqual({ Salaire: 6, Loyer: 6, 'Crédit auto': 6, Scolarité: 5, Prime: 1 });
  expect(confirmerLesPropositions(base, LU_EN_JUILLET)).toEqual([
    ['Électricité', jour(2, 20), -280],
    ['Électricité', jour(4, 20), -310],
    ['Location d’été', jour(6, 12), 750],
    ['Électricité', jour(6, 20), -190],
    ['Location d’été', jour(6, 28), 1300],
  ]);

  // ─── 3. L'attendu absent ─────────────────────────────────────────────────────────────────────
  l = await base.rouvrir();
  vérifierLesAttendus(attendus, l, LU_EN_JUILLET, [`Scolarité du ${jour(5, 10)}`]);
  {
    const scolarité = nommé(l.plannedFlows, 'Scolarité').id;
    const [offerte] = offeredOperations(l, scolarité, jour(5, 10));
    expect([offerte?.operation.label, offerte?.operation.date]).toEqual([CHÈQUE, jour(5, 22)]);
    // Le geste du bloc « Attendus, non reçus » : une proposition se confirme, une autre opération reprend l'occurrence.
    base.écrire(offerte!.proposal ? applyMatch(l, offerte!.proposal) : resumeOccurrence(l, offerte!.operation.id, scolarité, jour(5, 10)));
  }
  l = await base.rouvrir();
  vérifierLesAttendus(attendus, l, LU_EN_JUILLET, []);

  // ─── 4. Les virements ────────────────────────────────────────────────────────────────────────
  const livret = nommé(l.accounts, 'Livret').id;
  const épargne = nommé(l.tirelires, 'Épargne').id;
  const [janvier, ...suivants] = opérations(l, VIREMENT).map((o) => o.id);
  expect(suivants).toHaveLength(5);
  const proposésVersLivret = () => readAlerts(base.lire(), { today: LU_EN_JUILLET }, ['transferAccountProposal']).map((a) => a.operationId).sort();
  expect(proposésVersLivret()).toEqual([]);
  base.écrire(designateTransfer(l, janvier!, livret));
  expect(proposésVersLivret()).toEqual([...suivants].sort());
  l = base.lire();
  expect(bulkTransferAccounts(l, suivants)).toEqual([{ accountId: livret, accountName: 'Livret', count: 5 }]);
  const groupe = bulkTransferPlan(l, suivants, livret);
  expect([groupe.lines.length, groupe.notConcerned]).toEqual([5, []]);
  base.écrire(groupe.patch);
  l = base.lire();
  expect(readAlerts(l, { today: LU_EN_JUILLET }, ['transferToOrder']).map((a) => a.operationId)).toContain(janvier);
  const ordre = recordOrderFromTransfer(l, janvier!, LU_EN_JUILLET, uuidv7())!;
  expect([ordre.flow.amount, ordre.flow.counterpartAccountId, ordre.flow.periodicity.anchorDate]).toEqual([-euros(200), livret, jour(1, 3)]);
  expect(ordre.flow.action?.allocation).toEqual([{ tirelireId: épargne, share: { kind: 'fixed', amount: -euros(200) } }]);
  base.écrire({ ...ordre.patch, plannedFlows: [ordre.flow] });
  l = base.lire();
  expect(bulkOfferedFlows(l, suivants).flows.map((f) => f.id)).toContain(ordre.flow.id);
  const reprises = bulkOccurrencePlan(l, suivants, ordre.flow.id);
  expect(reprises.map((r) => r.occurrence?.date)).toEqual([2, 3, 4, 5, 6].map((m) => jour(m, 3)));
  base.écrire(applyBulkOccurrence(l, suivants, ordre.flow.id, reprises));
  l = await base.rouvrir();
  expect(opérations(l, VIREMENT).map((o) => [o.transferAccountId, o.plannedFlowId, o.plannedDate])).toEqual([1, 2, 3, 4, 5, 6].map((m) => [livret, ordre.flow.id, jour(m, 3)]));

  // ─── 5. Le classement ────────────────────────────────────────────────────────────────────────
  expect(automationProposals(l)).toEqual([]);
  const catégories = { [SUPERMARCHÉ]: 'Alimentation', [STATION]: 'Automobile', [CINÉMA]: 'Sorties' };
  for (const [marchand, catégorie] of Object.entries(catégories)) {
    for (const o of opérations(l, marchand).slice(0, 3)) {
      const ledger = base.lire();
      const categoryId = nommé(ledger.categories, catégorie).id;
      // Le panneau de l'opération : la catégorie choisie amène sa tirelire par défaut (D32).
      const tirelireId = categoryTirelire(ledger, categoryId);
      const r = saveDivision(ledger, o.id, [{ categoryId, ...(tirelireId ? { tirelireId } : {}), share: { kind: 'variable' } }], { oneOff: false });
      if (!r.ok) throw new Error(r.message);
      base.écrire(r.ecriture);
    }
  }
  l = await base.rouvrir();
  const proposés = automationProposals(l);
  expect(proposés.map((p) => [l.categories.find((c) => c.id === p.action.categoryId)!.name, p.founders.length, p.contradictions.length]).sort()).toEqual([['Alimentation', 3, 0], ['Automobile', 3, 0], ['Sorties', 3, 0]]);
  const classées: Record<string, number> = {};
  for (const { key, action } of proposés) {
    const ledger = base.lire();
    const gardé = keepAutomationProposal(ledger, key);
    if (!gardé.ok) throw new Error(gardé.message);
    classées[ledger.categories.find((c) => c.id === action.categoryId)!.name] = gardé.touched;
    base.écrire(gardé.ecriture);
  }
  l = await base.rouvrir();
  expect(classées).toEqual({ Alimentation: 21, Automobile: 3, Sorties: 3 });
  expect(automationProposals(l)).toEqual([]);
  const àClasser = (sens: 1 | -1) => unclassifiedOperations(indexLedger(l), périodes(l, LU_EN_JUILLET, jour(1, 1), LU_EN_JUILLET), sens, LU_EN_JUILLET).map((x) => x.op.label);
  expect([àClasser(-1), àClasser(1)]).toEqual([[RETRAIT], []]);

  // ─── 6. La tirelire sans dépense ─────────────────────────────────────────────────────────────
  const loisirs = nommé(l.tirelires, 'Loisirs').id;
  const duBilan = () => {
    const pp = périodes(l, LU_EN_JUILLET, jour(1, 1), jour(6, 30));
    return readBudgetComparison(l, pp, pp.length, LU_EN_JUILLET).lines.find((x) => isTirelireLine(x.review) && x.review.tirelireId === loisirs)!.attachment;
  };
  expect(duBilan()).toEqual({ reason: 'no-category' });
  const sorties = categoriesToLink(l).find((c) => c.name === 'Sorties');
  expect(sorties, '« Sorties » ne s’offre pas à « Loisirs »').toBeDefined();
  const lien = linkCategories(l, LU_EN_JUILLET, { tirelireId: loisirs, categoryIds: [nommé(l.categories, 'Sorties').id], past: true }, uuidv7);
  if (!lien.ok) throw new Error(lien.message);
  expect([lien.count, lien.total, lien.left]).toEqual([6, euros(540), 0]);
  base.écrire(lien.ecriture);

  // ─── 7. Lu le 11 juillet, tout est juste ─────────────────────────────────────────────────────
  l = await base.rouvrir();
  expect(duBilan()).toBeUndefined();
  expect(leBilan(l, LU_EN_JUILLET, jour(1, 1), jour(6, 30))).toEqual({
    périodes: 6,
    entrés: 18850,
    sortis: 11100,
    deCôté: 1200,
    repris: 0,
    dépensesNonClassées: [1, 60],
    revenusNonClassés: 0,
    moyennes: { Courses: [470, 500, ''], Voiture: [250, 250, ''], Loisirs: [88, 80, ''] },
    complètes: ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06'],
    électricité: [['Électricité', 3, 780, 720]],
    location: [['Location d’été', 2, 0, 2050, 4800, 2750]],
  });
  expect(lesSoldes(l, LU_EN_JUILLET)).toEqual({
    comptes: { 'Compte courant': { solde: 11550, nonAffecté: 8950 }, Livret: { solde: 1200, nonAffecté: 0 } },
    tirelires: { Courses: 500, Voiture: 250, Loisirs: 80, Électricité: 210, 'Assurance habitation': 210, Travaux: 1400, Épargne: 1400, Prime: 500, 'Location d’été': -750 },
  });
  vérifierLesComposantes(l, LU_EN_JUILLET, { 'Compte courant': 8950, Livret: 0 });
  expect(àAjuster(l, LU_EN_JUILLET)).toMatchObject({ points: 2, réserves: { 'Location d’été': expect.any(Number) }, àVirer: { Livret: 200 }, autres: [] });
  expect(Object.keys(àAjuster(l, LU_EN_JUILLET).réserves)).toEqual(['Location d’été']);
  expect(alertes(l, LU_EN_JUILLET).map((a) => [a.code, a.code === 'untreatedOperations' ? a.operations.map((o) => o.label) : a.message])).toEqual([['untreatedOperations', [RETRAIT]]]);
  vérifierLesAttendus(attendus, l, LU_EN_JUILLET, []);
  // ─── 10. Lire n'écrit rien (I10)
  lireSansÉcrire(base, LU_EN_JUILLET);

  // ─── 8. Le second relevé ─────────────────────────────────────────────────────────────────────
  const second = await importer(base, relevé(jour(6, 15), jour(12, 31)));
  l = await base.rouvrir();
  expect([second.lues, second.connues, second.probables, second.bilan.inserted]).toEqual([80, 8, 0, 72]);
  expect(opérations(l, SUPERMARCHÉ).filter((o) => o.date === jour(6, 30) || o.date === jour(7, 2)).map((o) => o.amount)).toEqual([-euros(105), -euros(105)]);
  expect(second.bilan.autoMatched).toBe(30);
  expect(parFlux(second.bilan)).toEqual({ Salaire: 6, Loyer: 6, 'Crédit auto': 6, Scolarité: 4, 'Assurance habitation': 1, Travaux: 1, [ordre.flow.name]: 6 });
  expect(second.bilan.ruled).toBe(37);
  const nouveaux = opérations(l, CINÉMA).filter((o) => o.date > jour(6, 30)).map((o) => o.id);
  expect(nouveaux).toHaveLength(6);
  expect(new Set(alive(l.subOperations).filter((s) => nouveaux.includes(s.operationId)).map((s) => s.tirelireId))).toEqual(new Set([loisirs]));
  expect(confirmerLesPropositions(base, LU_EN_DECEMBRE)).toEqual([
    ['Location d’été', jour(7, 20), 1550],
    ['Location d’été', jour(8, 14), 1200],
    ['Électricité', jour(8, 20), -160],
    ['Électricité', jour(10, 20), -200],
    ['Électricité', jour(12, 20), -300],
  ]);

  // ─── 9. Lu le 31 décembre, l'année est juste ─────────────────────────────────────────────────
  l = await base.rouvrir();
  expect(alive(l.operations)).toHaveLength(145);
  expect(leBilan(l, LU_EN_DECEMBRE, jour(1, 1), jour(12, 31))).toEqual({
    périodes: 12,
    entrés: 37200,
    sortis: 23885,
    deCôté: 2400,
    repris: 0,
    dépensesNonClassées: [1, 60],
    revenusNonClassés: 0,
    moyennes: { Courses: [480.5, 500, ''], Voiture: [251, 250, ''], Loisirs: [92, 80, 'au-dessus'] },
    complètes: ['2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    électricité: [['Électricité', 6, 1440, 1440]],
    location: [['Location d’été', 4, 0, 4800, 4800, 0]],
  });
  expect(lesSoldes(l, LU_EN_DECEMBRE)).toEqual({
    comptes: { 'Compte courant': { solde: 15915, nonAffecté: 15705 }, Livret: { solde: 2400, nonAffecté: 0 } },
    tirelires: { Courses: 30, Voiture: 10, Loisirs: 20, Électricité: 150, 'Assurance habitation': 0, Travaux: 0, Épargne: 2400, Prime: 0, 'Location d’été': 0 },
  });
  vérifierLesComposantes(l, LU_EN_DECEMBRE, { 'Compte courant': 15705, Livret: 0 });
  vérifierLesAttendus(attendus, l, LU_EN_DECEMBRE, []);
  // Les blocs ne remontent que de quelques semaines : toute l'année, août et septembre compris.
  expect(missingFlows(l, jour(1, 1), LU_EN_DECEMBRE)).toEqual([]);
  expect(àAjuster(l, LU_EN_DECEMBRE)).toEqual({ points: 2, réserves: { Prime: 600, 'Location d’été': 2000 }, àVirer: {}, autres: [] });
  expect(alertes(l, LU_EN_DECEMBRE).map((a) => [a.code, a.code === 'untreatedOperations' ? a.operations.map((o) => o.label) : a.message])).toEqual([['untreatedOperations', [RETRAIT]]]);
  expect(lePlan(l, LU_EN_DECEMBRE)).toEqual(PLAN);
  // ─── 10. Lire n'écrit rien (I10)
  lireSansÉcrire(base, LU_EN_DECEMBRE);
  base.fermer();
}

describe('[niveau 1] harnais du registre · I3 (U3), la v0.4', () => {
  it('parcours v0.4 · d’une base vide à une année de comptes, sur un plan qui porte des dépenses et des revenus irréguliers', async () => {
    await parcoursV04('parcours-v04', lireLesAttendus);
  }, 60_000);

  it.fails('témoin rouge · des attendus lus sans regarder jusqu’où va le relevé disent non reçu le loyer du 5 juillet', async () => {
    // Version volontairement cassée : le compte est réputé connu jusqu'à la date de lecture, alors que
    // le relevé s'arrête au 30 juin (#600).
    const sansRegarder: LireLesAttendus = (ledger, today) => {
      const vue: Operation = { id: 'relevé-réputé-complet', accountId: PRINCIPAL, origin: 'imported', date: today, label: '', normalizedLabel: '', amount: 0, state: 'locked' };
      return lireLesAttendus({ ...ledger, operations: [...ledger.operations, vue] }, today);
    };
    try {
      await parcoursV04('parcours-v04-témoin', sansRegarder);
    } catch (e) {
      // Un échec pour une autre raison ne prouverait rien : le témoin n'échoue alors pas, et rougit.
      if (e instanceof Error && e.message.includes(`Loyer du ${jour(7, 5)}`)) throw e;
    }
  }, 60_000);
});
