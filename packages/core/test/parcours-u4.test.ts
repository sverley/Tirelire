/**
 * Harnais d'audit de #461 : le parcours de bout en bout de **U4 · budget reconstruit depuis
 * l'historique** (#16), au registre (I3), avec son témoin rouge.
 *
 * L'usage : sans budget, l'utilisateur importe un historique de son compte principal. Il garde des séries
 * que le Bilan repère, comme flux prévus, avec les occurrences passées qu'il coche ; il classe ses dépenses ;
 * il lit les tirelires que ces dépenses demanderaient et ce que ses revenus en permettent, tranche, puis
 * les garde. Le Plan dit alors ce que l'arbitrage annonçait, et l'import suivant reprend seul l'échéance.
 *
 * Le parcours part d'une base vide et écrit tout par les fonctions du cœur que les écrans appellent (D89) :
 * l'écran Import (`lireReleve`, `ecrireImport`), le panneau d'une série (`readFlowPanel`,
 * `recordFlowPanel`), l'écran Opérations (`saveDivision`), le bloc « Tirelires proposées »
 * (`keepTirelireProposal`). Il relit la base après chaque redémarrage.
 *
 * L'historique est inventé (D84). Chaque montant attendu est calculé à la main, à côté des données.
 *
 * Ce qu'il ne garde pas : ce que montrent les écrans — cela reste à `VM-I3-u4-reconstruction` et aux
 * harnais d'interface de #457, #458, #459, #460 et #532.
 */
import { describe, expect, it } from 'vitest';
import {
  CategorySection,
  accountBalance,
  aideCategorieDeNature,
  alive,
  budgetPeriodContaining,
  componentsOnAccount,
  computePlan,
  ecrireImport,
  ecritureImport,
  euros,
  flowPanelDefaults,
  flowPanelOccurrences,
  hasBudget,
  indexLedger,
  keepTirelireProposal,
  lireReleve,
  numeroAMemoriser,
  preparerReleve,
  profilDuReleve,
  readArbitration,
  readDetectedSeries,
  readFlowPanel,
  readTirelireProposals,
  recordFlowPanel,
  relireReleve,
  saveDivision,
  unallocated,
  uuidv7,
  writeEcriture,
  type BilanImport,
  type DetectedSeries,
  type Ecriture,
  type ISODate,
  type KeptProposal,
  type Ledger,
  type LedgerStore,
  type Operation,
  type PlannedFlow,
  type ProposalChoice,
  type ProposedFlow,
} from '../src/index.js';
import { AS_OF, DEBUT, PAIE, PRINCIPAL, baseVide, relire } from './parcours.js';

// ─── L'historique inventé ──────────────────────────────────────────────────────────────────────

const NUMÉRO = '00012345678';
const SALAIRE = 'VIR RECU DE EMPLOYEUR SA PAIE';
const LOYER = 'PRELEVEMENT DE AGENCE LOGEMENT LOYER';
const ASSURANCE = 'PRELEVEMENT DE ASSURANCE DU FOYER';
const SALLE = 'PRELEVEMENT DE SALLE DE SPORT';
const BROCANTE = 'CARTE X1234 BROCANTE DES HALLES';
/** L'occurrence du loyer que l'utilisateur décoche : ni la première, ni la dernière. */
const LOYER_DÉCOCHÉ = '2026-06-05';

type Ligne = { date: ISODate; libellé: string; montant: number };

/**
 * Les dépenses par carte de chaque période terminée, du 28 décembre au 27 août : quatre par période, à des
 * marchands tous différents. Les six dernières périodes font 1 150, 1 250, 1 200, 1 180, 1 220 et 1 200 € :
 * 7 200 € sur six périodes, 1 200 € en moyenne, 1 260 € avec les 5 % de la cible du Bilan.
 */
const CARTES: Ligne[] = (
  [
    ['2026-01-03', 'EPICERIE ALBA', 210], ['2026-01-09', 'BOULANGERIE BRISE', 190], ['2026-01-17', 'MARCHE COLOMBE', 340], ['2026-01-25', 'PRIMEUR DAUPHIN', 260],
    ['2026-01-30', 'FROMAGERIE ERABLE', 280], ['2026-02-08', 'DROGUERIE FALAISE', 310], ['2026-02-19', 'LIBRAIRIE GALET', 175], ['2026-02-24', 'JARDINERIE HETRE', 335],
    ['2026-03-01', 'POISSONNERIE ILOT', 300], ['2026-03-11', 'MERCERIE JONQUILLE', 250], ['2026-03-16', 'QUINCAILLERIE KIOSQUE', 420], ['2026-03-26', 'PAPETERIE LAVANDE', 180],
    ['2026-03-29', 'BOUCHERIE MISTRAL', 330], ['2026-04-06', 'CREMERIE NACRE', 290], ['2026-04-20', 'EPICIER OLIVIER', 400], ['2026-04-23', 'FLEURISTE PINEDE', 230],
    ['2026-05-02', 'HALLE QUARTZ', 260], ['2026-05-07', 'TRAITEUR ROMARIN', 380], ['2026-05-18', 'CAVISTE SAFRAN', 205], ['2026-05-27', 'PATISSERIE TILLEUL', 355],
    ['2026-06-01', 'DROGUISTE URBAIN', 295], ['2026-06-12', 'COOPERATIVE VERGER', 410], ['2026-06-16', 'MAREYEUR WHARF', 185], ['2026-06-24', 'GLACIER XENON', 290],
    ['2026-06-30', 'TORREFACTEUR YUCCA', 320], ['2026-07-10', 'BRASSERIE ZEPHYR', 270], ['2026-07-14', 'CONFISERIE AMANDE', 390], ['2026-07-22', 'PRESSING BASALTE', 240],
    ['2026-08-02', 'SUPERETTE CORAIL', 315], ['2026-08-11', 'RESTAURANT DELTA', 265], ['2026-08-15', 'CORDONNERIE ECUME', 225], ['2026-08-26', 'MAROQUINERIE FANAL', 395],
  ] as const
).map(([date, marchand, montant]) => ({ date, libellé: `CARTE X1234 ${marchand}`, montant: -montant }));

const mois = (premier: number, dernier: number, j: string, libellé: string, montant: number, pas = 1): Ligne[] => {
  const lignes: Ligne[] = [];
  for (let m = premier; m <= dernier; m += pas) lignes.push({ date: `2026-${String(m).padStart(2, '0')}-${j}`, libellé, montant });
  return lignes;
};

/** Du 28 décembre au 15 septembre : huit périodes terminées (D02), et la période en cours. */
const HISTORIQUE: Ligne[] = [
  { date: '2025-12-28', libellé: SALAIRE, montant: 2000 },
  ...mois(1, 8, '28', SALAIRE, 2000),
  ...mois(1, 9, '05', LOYER, -750),
  ...mois(1, 7, '15', ASSURANCE, -180, 3),
  ...mois(1, 3, '12', SALLE, -30),
  ...CARTES,
  { date: '2026-06-13', libellé: BROCANTE, montant: -47.3 },
  { date: '2026-09-15', libellé: 'CARTE X1234 BOUTIQUE GRANIT', montant: -120 },
];
const SUIVANT: Ligne[] = [
  { date: '2026-09-28', libellé: SALAIRE, montant: 2000 },
  { date: '2026-10-05', libellé: LOYER, montant: -750 },
  { date: '2026-10-15', libellé: ASSURANCE, montant: -180 },
  { date: '2026-10-16', libellé: 'CARTE X1234 TISSERIE HAVRE', montant: -60 },
];

/** Le budget que la carte demande (1 200 € + 5 %, à la dizaine), et celui que l'utilisateur garde. */
const BUDGET_PROPOSÉ = euros(1260);
const BUDGET_GARDÉ = euros(1150);
const ÉCHÉANCE = euros(180);
/** 180 € tous les trois mois : 60 € par période. */
const CROISIÈRE = euros(60);

const ENTÊTE = 'Date transaction;Date comptabilisation;Num Compte;Libellé Compte;Libellé opération;Libellé complet;Catégorie;Sous-Catégorie;Montant;Pointée;';
/** Un relevé dans la forme des exports bancaires français. */
function relevé(lignes: Ligne[]): Uint8Array {
  const texte = [...lignes]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(({ date, libellé, montant }) => {
      const d = date.split('-').reverse().join('/');
      return `${d};${d};${NUMÉRO};Compte Courant;${libellé};${libellé};;;${montant.toFixed(2).replace('.', ',')};Non;`;
    });
  return new TextEncoder().encode([ENTÊTE, ...texte].join('\r\n'));
}

// ─── Les gestes ────────────────────────────────────────────────────────────────────────────────

/** Importe un relevé comme l'écran Import : lecture, préparation, écriture, puis la chaîne automatique (D12). */
async function importer(store: LedgerStore, lignes: Ligne[]): Promise<BilanImport> {
  const ledger = store.load();
  const r = await lireReleve(relevé(lignes), 'releve.csv');
  if (r.format === 'ofx') throw new Error('le relevé se lit comme un OFX');
  const lu = relireReleve(ledger, r.rows, profilDuReleve(ledger, r.rows, 'releve.csv', uuidv7()).profile, {}, r.valeurs, r.lignes);
  expect(lu.parsed.errors).toEqual([]);
  if (numeroAMemoriser(ledger, PRINCIPAL, NUMÉRO)) lu.profile.accountMap[NUMÉRO] = PRINCIPAL;
  const p = preparerReleve(ledger, { parsed: lu.parsed, profile: lu.profile });
  if (!p.ok) throw new Error(p.message);
  const bilan = ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: lu.remember }));
  expect(bilan.inserted).toBe(lignes.length);
  return bilan;
}

/** Une lecture, dont la base ressort identique, à l'octet, comme après un redémarrage (I10). */
async function lireSansÉcrire<T>(store: LedgerStore, site: string, lire: (ledger: Ledger) => T): Promise<T> {
  const octets = store.export();
  const avant = await relire(store, site);
  const lu = lire(store.load());
  expect(store.export(), 'la lecture a écrit dans la base').toEqual(octets);
  expect(await relire(store, site)).toEqual(avant);
  return lu;
}

/** Ce que le bouton primaire du panneau d'une série enregistre : le flux, et les reprises des occurrences cochées. */
type GarderLaSérie = (ledger: Ledger, flow: ProposedFlow, cochées: string[], occurrences: string[]) => ReturnType<typeof recordFlowPanel>;
const garderCommeLÉcran: GarderLaSérie = (ledger, flow, cochées) => recordFlowPanel(ledger, flow, cochées);

/** Garde une série comme son panneau, ouvert sur toutes ses opérations : elles y sont toutes cochées, sauf celles que l'utilisateur décoche. */
function garderLaSérie(store: LedgerStore, garder: GarderLaSérie, libellé: string, décochée?: ISODate): void {
  const ledger = store.load();
  const série = sérieDe(readDetectedSeries(ledger, AS_OF).series, libellé);
  const ids = série.operations.map((o) => o.id);
  const lu = readFlowPanel(ledger, ids, AS_OF, { tirelires: alive(ledger.tirelires), categories: alive(ledger.categories) }, { fields: flowPanelDefaults(série.flow) });
  if (!lu.ok) throw new Error(lu.message);
  expect(lu.flow.action?.allocation ?? [], 'le panneau suppose une ventilation').toEqual([]);
  const cochées = opérations(ledger, libellé).filter((o) => o.date !== décochée).map((o) => o.id);
  const passées = flowPanelOccurrences(ledger, lu.flow, ids, cochées);
  expect(passées.occurrences.map((o) => o.operation.id).sort()).toEqual([...ids].sort());
  expect(passées.refusal).toBe('');
  const r = garder(ledger, lu.flow, cochées, ids);
  if (!r.ok) throw new Error(r.message);
  écrire(store, r.ecriture);
}

/** Garde une proposition du bloc « Tirelires proposées », telle qu'elle se lit ou avec le choix de « Modifier ». */
function garderLaTirelire(store: LedgerStore, key: string, choix: ProposalChoice = {}): KeptProposal {
  const r = keepTirelireProposal(store.load(), AS_OF, key, choix, () => uuidv7());
  if (!r.ok) throw new Error(r.message);
  écrire(store, r.ecriture);
  return r;
}

function écrire(store: LedgerStore, e: Ecriture): void {
  expect(writeEcriture(store, e), 'le geste n’écrit rien').toBe(true);
}

// ─── Les lectures ──────────────────────────────────────────────────────────────────────────────

const opérations = (l: Ledger, libellé: string): Operation[] =>
  alive(l.operations)
    .filter((o) => o.label.includes(libellé))
    .sort((a, b) => a.date.localeCompare(b.date));
const sérieDe = (séries: DetectedSeries[], libellé: string): DetectedSeries => {
  const s = séries.filter((x) => x.operations.every((o) => o.label === libellé));
  expect(s, `« ${libellé} » ne se propose pas, une seule fois`).toHaveLength(1);
  return s[0]!;
};
const fluxDe = (l: Ledger, id: string | undefined): PlannedFlow | undefined => alive(l.plannedFlows).find((f) => f.id === id);
const partsDe = (l: Ledger, opId: string) => alive(l.subOperations).filter((s) => s.operationId === opId);
const mensuel = { interval: 1, unit: 'month' };

/** Ce que l'arbitrage et le Plan doivent dire de même d'une période. */
const chiffres = (t: { incomes: number; fixedCharges: number; requested: number; funded: number; margin: number }) => ({
  incomes: t.incomes, fixedCharges: t.fixedCharges + 0, requested: t.requested, funded: t.funded, margin: t.margin,
});

/** Les propositions, et ce que les revenus en permettent, lues ensemble comme le bloc les lit. */
function lireLeBloc(ledger: Ledger) {
  const séries = readDetectedSeries(ledger, AS_OF);
  const tirelires = readTirelireProposals(ledger, AS_OF, séries);
  return { tirelires, arbitrage: readArbitration(ledger, AS_OF, tirelires.proposals, undefined, séries) };
}

/** Le loyer décoché ne porte ni reprise ni ventilation, et chaque autre opération gardée reprend son occurrence. */
function vérifierLesReprises(l: Ledger): void {
  for (const libellé of [SALAIRE, LOYER, ASSURANCE])
    for (const o of opérations(l, libellé).filter((x) => x.date <= AS_OF)) {
      const décochée = libellé === LOYER && o.date === LOYER_DÉCOCHÉ;
      expect([o.date, o.plannedDate, !!fluxDe(l, o.plannedFlowId), partsDe(l, o.id)], libellé).toEqual([o.date, décochée ? undefined : o.date, !décochée, []]);
    }
}

// ─── Le parcours ───────────────────────────────────────────────────────────────────────────────

async function parcoursU4(site: string, garder: GarderLaSérie): Promise<void> {
  // ─── 1. L'import, sans budget ────────────────────────────────────────────────────────────────
  const store = await baseVide(site);
  store.setSetting('periodStartDay', PAIE);
  store.upsert('accounts', { id: PRINCIPAL, name: 'Compte principal', kind: 'principal', openingBalance: euros(1500), openingDate: '2025-12-28' });
  await importer(store, HISTORIQUE);
  let l = await relire(store, site);
  expect(hasBudget(l)).toBe(false);
  expect([l.tirelires, l.needs, l.plannedFlows, l.automations, l.subOperations].map((t) => alive<{ deletedAt?: string }>(t))).toEqual([[], [], [], [], []]);
  expect(alive(l.operations).filter((o) => o.transferAccountId || o.plannedFlowId)).toEqual([]);
  {
    const plan = computePlan(l, AS_OF);
    // Le Plan ne demande rien : ni besoin, ni virement ; il dit seulement qu'aucun revenu n'est prévu.
    expect([plan.lines, plan.transfers, plan.warnings.map((w) => w.code)]).toEqual([[], [], ['noIncome']]);
    expect(chiffres(plan.totals)).toEqual({ incomes: 0, fixedCharges: 0, requested: 0, funded: 0, margin: 0 });
  }

  // ─── 2. Les séries repérées ──────────────────────────────────────────────────────────────────
  const séries = await lireSansÉcrire(store, site, (x) => readDetectedSeries(x, AS_OF));
  expect(séries.series.map((s) => [s.operations[0]!.label, s.flow.kind, s.flow.amount, s.operations.length])).toEqual([
    [SALAIRE, 'income', euros(2000), 9],
    [LOYER, 'fixedCharge', -euros(750), 9],
    [ASSURANCE, 'fixedCharge', -ÉCHÉANCE, 3],
  ]);
  // Arrêtée : son flux finit à sa dernière occurrence, sans prochaine (#532).
  expect(séries.stopped.map((s) => [s.operations[0]!.label, s.flow.activeTo])).toEqual([[SALLE, '2026-03-12']]);

  // ─── 3. Les flux gardés ──────────────────────────────────────────────────────────────────────
  garderLaSérie(store, garder, SALAIRE);
  garderLaSérie(store, garder, LOYER, LOYER_DÉCOCHÉ);
  garderLaSérie(store, garder, ASSURANCE);
  l = await relire(store, site);
  expect(alive(l.plannedFlows).map((f) => [f.kind, f.amount, f.periodicity]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
    ['fixedCharge', -euros(750), { ...mensuel, anchorDate: '2026-01-05' }],
    ['fixedCharge', -ÉCHÉANCE, { interval: 3, unit: 'month', anchorDate: '2026-01-15' }],
    ['income', euros(2000), { ...mensuel, anchorDate: '2025-12-28' }],
  ]);
  expect(alive(l.plannedFlows).filter((f) => f.action?.allocation?.length || f.action?.tirelireId)).toEqual([]);
  vérifierLesReprises(l);
  expect(alive(l.subOperations)).toEqual([]);
  expect(alive(l.automations)).toEqual([]);
  // La série arrêtée n'est pas gardée ; rien d'autre ne se propose plus.
  const restantes = readDetectedSeries(l, AS_OF);
  expect([restantes.series.length, restantes.stopped.length]).toEqual([0, 1]);
  const flux = alive(l.plannedFlows).find((f) => f.amount === -ÉCHÉANCE)!;

  // ─── 4. Le classement ────────────────────────────────────────────────────────────────────────
  const catégories = new CategorySection({
    get ledger() {
      return store.load();
    },
    asOf: AS_OF,
    upsert: (table, ligne) => store.upsert(table, ligne),
    remove: (table, id) => store.remove(table, id),
    newId: () => uuidv7(),
    mainAccountId: () => PRINCIPAL,
    periodStart: () => budgetPeriodContaining(AS_OF, PAIE).start,
  } as ConstructorParameters<typeof CategorySection>[0], (restantes, toutes, nature) => aideCategorieDeNature(restantes, toutes, nature ?? 'expense'));
  expect(catégories.ajouter({ name: 'Vie courante', nature: 'expense' }).ok).toBe(true);
  const catégorie = alive(store.load().categories).find((c) => c.name === 'Vie courante')!.id;
  for (const o of opérations(store.load(), 'CARTE').filter((x) => x.label !== BROCANTE)) {
    const r = saveDivision(store.load(), o.id, [{ categoryId: catégorie, share: { kind: 'variable' } }], { oneOff: false });
    if (!r.ok) throw new Error(r.message);
    écrire(store, r.ecriture);
  }
  l = await relire(store, site);
  expect(alive(l.subOperations).map((s) => [s.categoryId, s.tirelireId])).toEqual(Array.from({ length: CARTES.length + 1 }, () => [catégorie, undefined]));

  // ─── 5. Les tirelires proposées ──────────────────────────────────────────────────────────────
  const clé = { budget: `budget:categorie:${catégorie}`, échéance: `echeance:${flux.id}` };
  const avant = await lireSansÉcrire(store, site, lireLeBloc);
  expect(avant.tirelires.proposals).toHaveLength(2);
  const [budget, échéance] = avant.tirelires.proposals;
  expect(budget).toMatchObject({ key: clé.budget, kind: 'recurring', tirelire: { name: 'Vie courante' }, amount: BUDGET_PROPOSÉ, average: euros(1200), periodsRead: 6 });
  expect(budget!.tirelire.existingId).toBeUndefined();
  // Les vingt-quatre dépenses par carte des six périodes, et elles seules : ni le loyer, ni l'assurance.
  expect(budget!.operations.map((o) => o.label).sort()).toEqual(CARTES.slice(8).map((c) => c.libellé).sort());
  expect(échéance).toMatchObject({ key: clé.échéance, kind: 'dueDate', tirelire: { name: flux.name }, amount: ÉCHÉANCE, cruise: CROISIÈRE, periodicity: flux.periodicity, nextDueDate: '2026-10-15' });
  expect(échéance!.tirelire.existingId).toBeUndefined();
  // À classer, sur les six périodes : la brocante, et la dernière salle de sport de la série arrêtée.
  expect(avant.tirelires.toClassify.operations.map((o) => [o.label, o.amount])).toEqual([[BROCANTE, -4730], [SALLE, -3000]]);
  expect(partsDe(l, opérations(l, BROCANTE)[0]!.id)).toEqual([]);

  // ─── 6. L'arbitrage ──────────────────────────────────────────────────────────────────────────
  // 2 000 € − 750 € de loyer − 60 € pour l'échéance, servie d'abord : il reste 1 190 € des 1 260 € demandés.
  const manque = euros(70);
  expect(avant.arbitrage!.periods).toHaveLength(4);
  expect(avant.arbitrage!.verdict).toEqual({ kind: 'short', shortPeriods: 4, worst: manque });
  expect(avant.arbitrage!.proposals).toEqual([{ key: clé.budget, periods: 4, worst: manque }]);
  // Dans chaque période, seul le budget manque : l'échéance est couverte (D06).
  expect(avant.arbitrage!.periods.map((p) => p.uncovered.map((n) => n.proposalKey))).toEqual(Array.from({ length: 4 }, () => [clé.budget]));

  // ─── 7. Trancher, puis garder le budget ──────────────────────────────────────────────────────
  const avantBudget = store.load();
  const gardé = garderLaTirelire(store, clé.budget, { amount: BUDGET_GARDÉ });
  l = store.load();
  const viecourante = alive(l.tirelires)[0]!;
  expect(alive(l.tirelires)).toHaveLength(1);
  expect(viecourante).toMatchObject({ id: gardé.tirelire.id, name: 'Vie courante', openingDate: DEBUT, openingBalances: [], placement: [] });
  expect(alive(l.needs)).toHaveLength(1);
  expect(alive(l.needs)[0]).toMatchObject({ tirelireId: viecourante.id, kind: 'recurring', amount: BUDGET_GARDÉ, priority: 20, activeFrom: DEBUT });
  // La tirelire par défaut de la catégorie (D32), et rien d'autre.
  expect(l).toEqual({ ...avantBudget, tirelires: l.tirelires, needs: l.needs, categories: avantBudget.categories.map((c) => (c.id === catégorie ? { ...c, tirelireId: viecourante.id } : c)) });

  // ─── 8. L'arbitrage relu ─────────────────────────────────────────────────────────────────────
  // Sans recharger : la même base, relue aussitôt.
  const après = lireLeBloc(l);
  expect(après.tirelires.proposals.map((p) => p.key)).toEqual([clé.échéance]);
  const annoncé = après.arbitrage!;
  expect(annoncé.verdict).toEqual({ kind: 'holds', shortPeriods: 0, worst: 0 });
  expect(annoncé.proposals).toEqual([]);

  // ─── 9. Garder l'échéance ────────────────────────────────────────────────────────────────────
  const avantÉchéance = store.load();
  const provision = garderLaTirelire(store, clé.échéance);
  l = store.load();
  const tirelire = provision.tirelire;
  expect(alive(l.tirelires).map((t) => t.id).sort()).toEqual([viecourante.id, tirelire.id].sort());
  expect(tirelire).toMatchObject({ name: flux.name, openingDate: DEBUT, openingBalances: [], placement: [] });
  const besoin = alive(l.needs).find((b) => b.tirelireId === tirelire.id);
  expect(besoin).toMatchObject({ kind: 'dueDate', amount: ÉCHÉANCE, periodicity: flux.periodicity, priority: 10, activeFrom: DEBUT });
  // Le flux devient l'échéance à partir de la période en cours ; avant, il reste la charge fixe qu'il était (#682).
  const enVigueur = alive(l.plannedFlows).filter((f) => f.amount === -ÉCHÉANCE && (!f.activeTo || f.activeTo >= AS_OF));
  expect(enVigueur).toHaveLength(1);
  const { id: _id, kind, action, activeFrom, ...reste } = enVigueur[0]!;
  const { id: _avant, kind: _charge, action: actionAvant, ...inchangé } = flux;
  expect([kind, action, activeFrom]).toEqual(['dueDate', { ...actionAvant, tirelireId: tirelire.id }, DEBUT]);
  expect(reste).toEqual(inchangé);
  expect(fluxDe(l, flux.id)).toEqual({ ...flux, activeTo: '2026-08-27' });
  expect([l.operations, l.subOperations, l.categories, l.automations]).toEqual([avantÉchéance.operations, avantÉchéance.subOperations, avantÉchéance.categories, avantÉchéance.automations]);
  vérifierLesReprises(l);
  const vide = lireLeBloc(l);
  expect(vide.tirelires.proposals).toEqual([]);
  expect(vide.arbitrage).toBeUndefined();

  // ─── 10. Le Plan ─────────────────────────────────────────────────────────────────────────────
  l = await relire(store, site);
  expect(annoncé.periods.map((p) => p.period.start)).toEqual([DEBUT, '2026-09-28', '2026-10-28', '2026-11-28']);
  for (const p of annoncé.periods) {
    const plan = computePlan(l, p.asOf, AS_OF);
    expect(plan.period).toEqual(p.period);
    // Au centime, ce que l'arbitrage annonçait (principe 13) : 2 000 − 750 − 1 150 − 60 = 40 € de marge.
    expect(chiffres(plan.totals)).toEqual(chiffres(p.totals));
    expect(chiffres(plan.totals)).toEqual({ incomes: euros(2000), fixedCharges: euros(750), requested: BUDGET_GARDÉ + CROISIÈRE, funded: BUDGET_GARDÉ + CROISIÈRE, margin: euros(40) });
    expect([p.uncovered, plan.lines.filter((x) => x.funded < x.requested)]).toEqual([[], []]);
    expect(plan.lines.map((x) => [x.tirelireId, x.kind, x.requested]).sort()).toEqual([[viecourante.id, 'recurring', BUDGET_GARDÉ], [tirelire.id, 'dueDate', CROISIÈRE]].sort());
  }

  // ─── 11. L'import suivant ────────────────────────────────────────────────────────────────────
  const bilan = await importer(store, SUIVANT);
  l = await relire(store, site);
  const [prélevée] = opérations(l, ASSURANCE).filter((o) => o.date === '2026-10-15');
  expect(bilan.proposals.filter((p) => p.operationId === prélevée!.id), 'la reprise demande une confirmation').toEqual([]);
  expect([prélevée!.plannedFlowId, prélevée!.plannedDate]).toEqual([enVigueur[0]!.id, '2026-10-15']);
  {
    const parts = partsDe(l, prélevée!.id);
    expect(parts.map((s) => [s.tirelireId, s.share.kind])).toEqual([[tirelire.id, 'variable']]);
    // Aucune autre opération importée ne prend de ventilation : l'utilisateur n'en a validé aucune autre.
    const nouvelles = new Set(alive(l.operations).filter((o) => o.date > AS_OF).map((o) => o.id));
    expect(nouvelles.size).toBe(SUIVANT.length);
    expect(alive(l.subOperations).filter((s) => nouvelles.has(s.operationId))).toEqual(parts);
  }
  expect(alive(l.automations)).toEqual([]);
  vérifierLesReprises(l);
  // I2 : le solde du compte est la somme de ses composantes et du non affecté, au centime.
  for (const date of [AS_OF, '2026-10-20']) {
    const idx = indexLedger(l);
    const compte = idx.accountsById.get(PRINCIPAL)!;
    expect(componentsOnAccount(compte, idx, date) + unallocated(compte, l, idx, date)).toBe(accountBalance(compte, l, date));
  }
  store.close();
}

describe('[niveau 1] harnais du registre · I3 (U4)', () => {
  describe('U4 · budget reconstruit depuis l’historique, de bout en bout (#16, #461)', () => {
    it('parcours U4 · des opérations importées au budget reconstruit', async () => {
      await parcoursU4('parcours-u4', garderCommeLÉcran);
    });

    it.fails('témoin rouge · un flux gardé qui reprend aussi l’occurrence passée que l’utilisateur n’a pas cochée', async () => {
      // Version volontairement cassée : le geste ignore les cases, et reprend toutes les occurrences montrées.
      await parcoursU4('parcours-u4-témoin', (ledger, flow, _cochées, occurrences) => recordFlowPanel(ledger, flow, occurrences));
    });
  });
});
