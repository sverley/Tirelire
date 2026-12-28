/**
 * #515 — Le banc sur un historique inventé : le foyer du jeu d'exemple (`exampleLedger`), vingt-six
 * mois de son compte principal, et ce qui est attendu de chaque opération.
 *
 * Adossé, non étendu (point 1) : le budget est celui de l'exemple, tiré de lui et non recopié ; ses
 * dates se décalent toutes de `DECALAGE_MOIS` mois (point 2) ; ce que les difficultés demandent et que
 * l'exemple ne porte pas s'y ajoute ici, et se déclare dans `ECARTS` (point 3). Le banc prolonge
 * l'exemple sans le changer : il part de ses soldes au début de sa période en cours, sans son passé
 * importé (#898), et fabrique son propre historique.
 *
 * Déterministe : tout l'aléa vient de la graine (`bancInvente(graine)`), rien de la date du jour.
 * Aucun relevé n'est versionné (D84) : les exports se rendent en mémoire. Noms, libellés, numéros et
 * montants sont inventés (D89).
 *
 * Ce module n'est pas un test : les tests du banc le lisent (`banc-invente*.test.ts`).
 */
import {
  addDays,
  budgetPeriodContaining,
  addMonths,
  CLES_TABLES_BUDGET,
  daysInMonth,
  diffDays,
  ecrireBudgetJson,
  euros,
  exampleBalancesAtPeriodStart,
  exampleLedger,
  MONTHS_FR,
  occurrencesBetween,
  parseDate,
  type Cents,
  type CleTableBudget,
  type Id,
  type ISODate,
  type Ledger,
  type PlannedFlow,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// Le calendrier du banc
// ---------------------------------------------------------------------------

/** Le décalage, en mois entiers, de toutes les dates d'ouverture et d'ancrage de l'exemple (point 2). */
export const DECALAGE_MOIS = 12;
/** La graine des tests du banc. */
export const GRAINE = 515;
/** Premier jour de l'historique : le début de la période de paie (le 28) où l'exemple en est, au lendemain de l'ouverture des comptes du banc. */
export const DEBUT: ISODate = '2027-08-28';
/** Treize périodes d'apprentissage. */
export const FIN_APPRENTISSAGE: ISODate = '2028-09-27';
/** Puis treize périodes de suivi. */
export const DEBUT_SUIVI: ISODate = '2028-09-28';
/** Dernier jour de l'historique. */
export const FIN: ISODate = '2029-10-27';

/** Le mois où « Allocations » passe durablement à un autre montant (T6, #512 cas 3). */
export const CHANGEMENT_CAF: ISODate = '2029-01-01';
/** Le mois où la banque change la forme du libellé des virements permanents vers le « Livret A » (#511). */
export const CHANGEMENT_LIBELLE_ORDRE: ISODate = '2029-02-01';

/**
 * L'occurrence de « Électricité » que deux opérations du mois se disputent (#539, point 8) : un virement
 * à un proche, `VIR SEPA MARIE DUPONT`, −110,82 le jour même, et le prélèvement du fournisseur, −127,82 le
 * lendemain — le cas du constat de #539, sur un mois du suivi.
 */
export const OCCURRENCE_DISPUTEE: ISODate = '2029-03-15';

/** Le montant que la banque exécute pour l'ordre vers le « Livret A », hors de sa tolérance de 20 % sur 600 € (T4). */
export const ORDRE_LIVRET_EXECUTE: Cents = euros(-450);
/** « Allocations » : versée avec des centimes que le budget arrondit (100 €), puis à un autre montant (T6). */
export const CAF_CENTIMES: Cents = 10043;
export const CAF_APRES: Cents = 8762;

// ---------------------------------------------------------------------------
// La forme du banc
// ---------------------------------------------------------------------------

export type Periode = 'apprentissage' | 'suivi';

/** Une opération du compte principal et ce qui est attendu d'elle. */
export interface Attendu {
  date: ISODate;
  label: string;
  amount: Cents;
  periode: Periode;
  /** Le flux du budget dont elle est une occurrence. */
  fluxAttendu?: Id;
  /** Un virement entre deux comptes du foyer. */
  mouvementInterne: boolean;
  /** Le tiers, tel qu'un humain le nomme : le même d'une opération à l'autre, quel que soit le libellé. */
  contrepartie?: string;
  /** Le classement fait à la main, sur l'apprentissage seulement, incomplet et aux conventions changeantes. */
  categorie?: string;
  // ── Ajouts au contrat du porteur, facultatifs : les données du tableau D de #515 ──
  /** Pour un mouvement interne : le compte du foyer à l'autre bout (#514, #533, #536). */
  compte?: string;
  /** Pour un achat : la tirelire qui devrait le payer (#459). */
  tirelire?: string;
  /** Pour un retour du « Livret A » : les dépenses du compte principal qu'il rembourse (T10, #514). */
  rembourse?: Array<{ date: ISODate; label: string; amount: Cents }>;
  /** Les difficultés et les cas du tableau C que l'opération porte. */
  cas?: string[];
}

/** Un écart du budget du banc à l'exemple (point 3). */
export interface Ecart {
  id: string;
  /** La difficulté qu'il sert, dans les mots de #515. */
  difficulte: string;
  /** Les lignes du budget qu'il ajoute ou change ; aucune pour un écart qui ne touche que l'historique. */
  lignes: Array<{ table: CleTableBudget; id: Id }>;
}

/**
 * Ce qui est entré, sorti, mis de côté, repris et laissé sans classement, sur une période budgétaire ou sur
 * tout l'historique (#536, définitions de #560) : les virements internes ne sont ni des entrées ni des
 * sorties.
 */
export interface Synthese {
  entre: Cents;
  sorti: Cents;
  solde: Cents;
  /** Virements vers un compte d'accueil (le « Livret A » ; « Carte enfants » et « Compte de Marie » sont des comptes tiers), en positif. */
  misDeCote: Cents;
  /** Virements venus d'un compte d'accueil, en positif. */
  repris: Cents;
  /** Les opérations ni prévues, ni classées à la main, ni internes : leur nombre et leur somme, en positif. */
  nonClasseEntrees: { nombre: number; somme: Cents };
  nonClasseSorties: { nombre: number; somme: Cents };
}

export interface BancInvente {
  /** Budget JSON v5, comptes réels. */
  budget: Record<string, unknown>;
  /** Le même, en tirelires d'un seul compte (#514). */
  budgetTirelires: Record<string, unknown>;
  /** Un export du compte principal par mois civil, tel que la banque le donne. */
  fichiers: Array<{ mois: string; csv: string }>;
  attendus: Attendu[];
  /** Les écarts qui durent (#512). */
  evolutions: Array<{ flowId: Id; since: ISODate; observedAmount: Cents }>;
  // ── Ajouts au contrat du porteur ──
  /** Les écarts du budget à l'exemple, chacun avec la difficulté qu'il sert (point 3). */
  ecarts: Ecart[];
  /** Un mois du même compte, exporté par un agrégateur : UTF-16 avec marque d'ordre, tabulations, « Notes » (T1, T2). */
  agregateur: { mois: string; octets: Uint8Array };
  /** Les sommes de #536, par période budgétaire (du 28 au 27) et pour tout l'historique. */
  syntheses: { periodes: Array<Synthese & { periode: string }>; total: Synthese };
}

// ---------------------------------------------------------------------------
// Le budget : l'exemple décalé, puis ses écarts déclarés
// ---------------------------------------------------------------------------

const CLES_DATES = new Set(['openingDate', 'anchorDate', 'activeFrom', 'activeTo']);

function decaler<T>(v: T): T {
  if (Array.isArray(v)) return v.map(decaler) as T;
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = CLES_DATES.has(k) && typeof x === 'string' ? addMonths(x, DECALAGE_MOIS) : decaler(x);
    return out as T;
  }
  return v;
}

/**
 * Le budget de l'exemple, sans ses opérations ni les automatismes qui les classent, ses dates décalées de `DECALAGE_MOIS` mois (points 1 et 2).
 * Ses comptes et ses tirelires s'y ouvrent avec ce que l'exemple a au début de sa période en cours, avant
 * sa dotation : le passé qui y a mené (#898) reste à l'exemple.
 */
export function exempleDecale(): Ledger {
  const l = exampleLedger();
  const soldes = exampleBalancesAtPeriodStart(l);
  for (const a of l.accounts) Object.assign(a, { openingBalance: soldes.accounts.get(a.id)!, openingDate: soldes.date });
  for (const t of l.tirelires) Object.assign(t, { openingBalances: soldes.tirelires.get(t.id)!, openingDate: soldes.date });
  l.operations = [];
  l.subOperations = [];
  l.shortfallAnswers = [];
  l.automations = [];
  for (const k of CLES_TABLES_BUDGET) (l[k] as unknown[]) = decaler(l[k] as unknown[]);
  return l;
}

const mensuel = (anchorDate: ISODate) => ({ interval: 1, unit: 'month' as const, anchorDate });
const hebdo = (anchorDate: ISODate) => ({ interval: 1, unit: 'week' as const, anchorDate });

/** Les flux ajoutés pour que la part des opérations prévues au plan soit celle du réel (29 %). */
const FLUX_DE_LA_PART_PREVUE: Array<{ id: Id; name: string; jour: number; montant: number; motif: string; libelle: string; categorie?: Id; hebdo?: ISODate }> = [
  { id: 'flow-mutuelle', name: 'Mutuelle santé', jour: 3, montant: -42.1, motif: 'MUTUELLE SANTE', libelle: 'PRLV SEPA MUTUELLE SANTE PLUS ADH 444444', categorie: 'cat-assurance' },
  { id: 'flow-frais', name: 'Frais bancaires', jour: 4, montant: -2.9, motif: 'COTISATION FORMULE', libelle: 'COTISATION FORMULE ESSENTIELLE' },
  { id: 'flow-eau', name: 'Eau', jour: 7, montant: -38, motif: 'EAUX DE LA VALLEE', libelle: 'PRLV SEPA EAUX DE LA VALLEE CONTRAT 7777', categorie: 'cat-logement' },
  { id: 'flow-cineflix', name: 'Vidéo à la demande', jour: 11, montant: -13.49, motif: 'CINEFLIX', libelle: 'PRLV SEPA CINEFLIX ABONNEMENT', categorie: 'cat-abos' },
  { id: 'flow-gaz', name: 'Gaz', jour: 16, montant: -41, motif: 'GAZ NATUREL', libelle: 'PRLV SEPA GAZ NATUREL DU SUD', categorie: 'cat-logement' },
  { id: 'flow-sonora', name: 'Musique', jour: 19, montant: -10.99, motif: 'SONORA', libelle: 'PRLV SEPA SONORA MUSIQUE', categorie: 'cat-abos' },
  { id: 'flow-presse', name: 'Presse', jour: 22, montant: -9.99, motif: 'JOURNAL DU MATIN', libelle: 'PRLV SEPA JOURNAL DU MATIN NUMERIQUE', categorie: 'cat-abos' },
  { id: 'flow-don', name: 'Don', jour: 25, montant: -15, motif: 'DON ASSOCIATION', libelle: 'PRLV SEPA DON ASSOCIATION SOLIDARITE' },
  { id: 'flow-transport', name: 'Abonnement transports', jour: 2, montant: -75.2, motif: 'PASS TRANSPORT', libelle: 'PRLV SEPA RESEAU URBAIN PASS TRANSPORT' },
  { id: 'flow-amap', name: 'Panier AMAP', jour: 0, montant: -21.5, motif: 'AMAP', libelle: 'PRLV SEPA AMAP LES JARDINS', hebdo: '2027-08-28' },
  { id: 'flow-piscine', name: 'Piscine', jour: 0, montant: -12, motif: 'PISCINE MUNICIPALE', libelle: 'CB PISCINE MUNICIPALE', hebdo: '2027-09-01' },
];

/**
 * Les écarts du budget du banc à l'exemple (point 3), chacun nommé avec la difficulté qu'il sert. Le
 * premier n'est qu'un écart d'historique : la banque exécute l'ordre à un autre montant, le budget ne
 * change pas.
 */
export const ECARTS: Ecart[] = [
  {
    id: 'ordre-livret-execute-autrement',
    difficulte: 'T4 · un ordre permanent en retard sur le plan : la banque exécute l’ordre vers le « Livret A » à 450 € quand le budget en écrit 600, au-delà de sa tolérance de 20 %',
    lignes: [],
  },
  {
    id: 'livret-sans-solde',
    difficulte: 'T7 · un compte d’accueil dont le budget ne donne pas le solde : le solde d’ouverture du « Livret A » n’est pas donné',
    lignes: [{ table: 'accounts', id: 'acc-livret' }],
  },
  {
    id: 'cantine',
    difficulte: 'T8 · une charge prélevée dix mois sur douze, que le budget écrit avec ses mois (#513)',
    lignes: [{ table: 'plannedFlows', id: 'flow-cantine' }],
  },
  {
    id: 'second-pret',
    difficulte: 'T9 · deux prêts dont le libellé écrit le capital restant : un second prêt, toute la durée de l’historique',
    lignes: [{ table: 'plannedFlows', id: 'flow-pret-auto' }],
  },
  {
    id: 'second-ordre-livret',
    difficulte: 'T9 · deux ordres de même libellé le même jour : un second ordre permanent vers le « Livret A », le même jour que le premier',
    lignes: [{ table: 'plannedFlows', id: 'flow-vir-livret-2' }],
  },
  {
    id: 'charge-sans-motif-disputee',
    difficulte: 'deux opérations du mois conviennent à une charge sans motif : un virement à un proche et le prélèvement du fournisseur se disputent l’occurrence de « Électricité » (#539)',
    lignes: [],
  },
  {
    id: 'flux-de-la-part-prevue',
    difficulte: '29 % des opérations prévues au plan : des charges fixes mensuelles et hebdomadaires, reconnues par leur motif',
    lignes: FLUX_DE_LA_PART_PREVUE.map((f) => ({ table: 'plannedFlows' as const, id: f.id })),
  },
];

/** Le budget du banc, comme grand livre : l'exemple décalé, plus ses écarts (`ECARTS`). */
export function ledgerDuBanc(): Ledger {
  const l = exempleDecale();
  // T7 : le solde du « Livret A » n'est pas donné : il n'est pas saisi, ni sa date (#535).
  const livret = l.accounts.find((a) => a.id === 'acc-livret')!;
  delete livret.openingBalance;
  delete livret.openingDate;
  // T8 : la cantine, de septembre à juin, écrite avec ses mois (#513).
  l.plannedFlows.push({
    id: 'flow-cantine',
    name: 'Cantine',
    kind: 'fixedCharge',
    amount: euros(-118.4),
    accountId: 'acc-principal',
    periodicity: { ...mensuel('2027-09-08'), months: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] },
    dateWindowDays: 3,
    labelPattern: 'CANTINE',
  });
  // T9 : un second prêt, qui écrit son capital restant.
  l.plannedFlows.push({
    id: 'flow-pret-auto',
    name: 'Prêt auto',
    kind: 'fixedCharge',
    amount: euros(-164.3),
    accountId: 'acc-principal',
    periodicity: mensuel('2027-09-20'),
    dateWindowDays: 3,
    labelPattern: 'ECHEANCE PRET 0098765432',
  });
  // T9 : un second ordre vers le « Livret A », le même jour, sous le même libellé.
  l.plannedFlows.push({
    id: 'flow-vir-livret-2',
    name: 'Virement Livret A (vacances)',
    kind: 'transfer',
    amount: euros(-50),
    accountId: 'acc-principal',
    counterpartAccountId: 'acc-livret',
    periodicity: mensuel('2027-08-28'),
    dateWindowDays: 5,
    labelPattern: 'TIRELIRE LIVRET A',
    action: { allocation: [{ tirelireId: 'env-vac', share: { kind: 'fixed', amount: euros(-50) } }] },
  });
  for (const f of FLUX_DE_LA_PART_PREVUE) {
    l.plannedFlows.push({
      id: f.id,
      name: f.name,
      kind: 'fixedCharge',
      amount: euros(f.montant),
      accountId: 'acc-principal',
      periodicity: f.hebdo ? hebdo(f.hebdo) : mensuel(`2027-09-${String(f.jour).padStart(2, '0')}`),
      dateWindowDays: f.hebdo ? 2 : 3,
      labelPattern: f.motif,
      ...(f.categorie ? { action: { categoryId: f.categorie } } : {}),
    });
  }
  return l;
}

/**
 * Le même budget, en tirelires d'un seul compte (#514) : les tirelires du « Livret A » sur le compte
 * principal, leur placement comme leur solde initial, compté par compte depuis #483, sans le livret
 * ni ses ordres.
 */
export function ledgerDuBancEnTirelires(): Ledger {
  const l = ledgerDuBanc();
  for (const t of l.tirelires) {
    t.placement = t.placement.map((p) => (p.accountId === 'acc-livret' ? { ...p, accountId: 'acc-principal' } : p));
    // Le solde initial d'une tirelire est par compte (#483) : sa part sur le « Livret A » rejoint le compte principal.
    const parCompte = new Map<Id, Cents>();
    for (const o of t.openingBalances) {
      const id = o.accountId === 'acc-livret' ? 'acc-principal' : o.accountId;
      parCompte.set(id, (parCompte.get(id) ?? 0) + o.amount);
    }
    t.openingBalances = [...parCompte].filter(([, amount]) => amount !== 0).map(([accountId, amount]) => ({ accountId, amount }));
  }
  l.plannedFlows = l.plannedFlows.filter((f) => f.counterpartAccountId !== 'acc-livret');
  l.accounts = l.accounts.filter((a) => a.id !== 'acc-livret');
  return l;
}

// ---------------------------------------------------------------------------
// L'aléa semé
// ---------------------------------------------------------------------------

/** mulberry32 : un générateur pseudo-aléatoire semé, le même partout. */
function semer(graine: number): () => number {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Alea {
  r: () => number;
  entre: (min: number, max: number) => number;
  centimes: (min: number, max: number) => Cents;
  choix: <T>(xs: readonly T[]) => T;
}

/** Une référence visiblement inventée (D84) : chaque chiffre du tirage répété, donc autant de valeurs distinctes. */
const invente = (n: number) => String(n).replace(/\d/g, '$&$&$&');

function alea(graine: number): Alea {
  const r = semer(graine);
  const entre = (min: number, max: number) => min + Math.floor(r() * (max - min + 1));
  return {
    r,
    entre,
    centimes: (min, max) => Math.round((min + r() * (max - min)) * 100),
    choix: (xs) => xs[Math.floor(r() * xs.length)]!,
  };
}

// ---------------------------------------------------------------------------
// L'historique
// ---------------------------------------------------------------------------

const MOIS_MAJ = MONTHS_FR.map((m) => m.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase());

function jjmm(d: ISODate): string {
  const { m, d: j } = parseDate(d);
  return `${String(j).padStart(2, '0')}${String(m).padStart(2, '0')}`;
}

function periodeDe(d: ISODate): Periode {
  return d <= FIN_APPRENTISSAGE ? 'apprentissage' : 'suivi';
}

function capital(c: number): string {
  const [e, ce] = (c / 100).toFixed(2).split('.');
  return `${e!.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${ce}`;
}

/** Les commerçants d'un achat ponctuel : chacun ne revient presque jamais. */
const PONCTUELS_A = ['BOUTIQUE', 'ATELIER', 'MAISON', 'COMPTOIR', 'BAZAR', 'CAVE', 'GALERIE', 'EPICERIE FINE', 'FLEURISTE', 'QUINCAILLERIE', 'MERCERIE', 'TORREFACTEUR', 'CORDONNERIE', 'PAPETERIE', 'OPTIQUE', 'JARDINERIE', 'LUDOTHEQUE', 'SALON', 'PRESSING', 'GLACIER'];
const PONCTUELS_B = ['DES OLIVIERS', 'DU PORT', 'SAINT ROCH', 'DES ARENES', 'DU MOULIN', 'LES TILLEULS', 'DE LA GARE', 'DU CLOITRE', 'BELLEVUE', 'DES REMPARTS', 'DU LAVOIR', 'LA FONTAINE', 'DES CIGALES', 'DU PLATEAU', 'MONTMAJOUR', 'LES ARCADES NORD', 'DU VIEUX PONT', 'DES CARMES', 'LA TREILLE', 'DU MISTRAL'];
const VACANCES = ['HOTEL DES DUNES', 'CAMPING LES PINS', 'RESTAURANT DE LA PLAGE', 'LOCATION VELOS COTE', 'PEAGE AUTOROUTE', 'SUPERMARCHE DU LITTORAL', 'PARC AQUATIQUE'];

type Brouillon = Omit<Attendu, 'periode'> & { ordre: number };

/** L'historique du compte principal : les occurrences des flux du budget, puis le reste, mois après mois. */
function historique(budget: Ledger, a: Alea): Brouillon[] {
  const ops: Brouillon[] = [];
  let ordre = 0;
  const push = (o: Omit<Brouillon, 'ordre'>) => {
    if (o.date < DEBUT || o.date > FIN) return;
    ops.push({ ...o, ordre: ordre++ });
  };
  const flux = new Map(budget.plannedFlows.map((f) => [f.id, f]));
  const occ = (id: Id): ISODate[] => {
    const f = flux.get(id)!;
    return occurrencesBetween(f.periodicity, DEBUT, FIN).filter((d) => (!f.activeFrom || d >= f.activeFrom) && (!f.activeTo || d <= f.activeTo));
  };
  const prevu = (f: PlannedFlow, date: ISODate, label: string, amount: Cents, extra: Partial<Brouillon> = {}) =>
    push({ date: date < DEBUT ? DEBUT : date, label, amount, fluxAttendu: f.id, mouvementInterne: f.kind === 'transfer', contrepartie: f.name, ...(f.counterpartAccountId ? { compte: 'Livret A' } : {}), ...extra });

  // ── Les flux de l'exemple ──
  for (const id of ['flow-salaire', 'flow-salaire-apres']) {
    const f = flux.get(id)!;
    for (const d of occ(id)) {
      const { m, y } = parseDate(d);
      const prime = m === 6 || m === 12;
      const base = Math.round(f.amount * (1 + (a.r() - 0.5) * 0.04));
      const amount = prime ? base + a.centimes(1600, 1800) : base;
      const label = `VIR SEPA SOC HORIZON SALAIRE ${MOIS_MAJ[m - 1]} ${y}`;
      prevu(f, addDays(d, a.entre(0, 2)), label, amount, { cas: prime ? ['T6', 'prime', 'mois-du-salaire'] : ['mois-du-salaire'] });
    }
  }
  {
    const f = flux.get('flow-loyer')!;
    for (const d of occ(f.id)) prevu(f, addDays(d, a.entre(0, 3)), 'VIR M LEROY LOYER APPARTEMENT LILAS', f.amount);
  }
  {
    const f = flux.get('flow-caf')!;
    for (const d of occ(f.id)) {
      const apres = d >= CHANGEMENT_CAF;
      prevu(f, addDays(d, a.entre(0, 2)), `VIR CAF ALLOCATIONS REF ${invente(a.entre(100000, 999999))}`, apres ? CAF_APRES : CAF_CENTIMES, {
        cas: ['T6', apres ? 'changement-durable' : 'centimes', 'reference-variable'],
      });
    }
  }
  {
    const f = flux.get('flow-credit')!;
    let reste = euros(3402.18);
    for (const d of occ(f.id)) {
      prevu(f, d, `ECHEANCE PRET 0012345678 CAPITAL RESTANT ${capital(reste)}`, f.amount, { cas: ['capital-restant'] });
      reste = Math.max(0, reste - euros(938.12));
    }
  }
  {
    const f = flux.get('flow-assur-hab')!;
    for (const d of occ(f.id)) prevu(f, addDays(d, a.entre(0, 1)), 'PRLV SEPA ASSURANCES DU LITTORAL HABITATION', f.amount, { cas: ['T5'] });
  }
  {
    const f = flux.get('flow-internet')!;
    for (const d of occ(f.id)) prevu(f, addDays(d, a.entre(0, 1)), 'PRLV SEPA NUMERIX BOX ET MOBILES', f.amount);
  }
  {
    const f = flux.get('flow-electricite')!;
    for (const d of occ(f.id)) {
      const janvier = parseDate(d).m === 1;
      const facteur = janvier ? 1.22 + a.r() * 0.05 : 0.82 + a.r() * 0.3;
      const date = addDays(d, a.entre(0, 2));
      const label = `PRLV SEPA ENERGIES DU SUD ECH ${invente(a.entre(1000, 9999))}`;
      if (d === OCCURRENCE_DISPUTEE) {
        // #539, point 8 : le cas du constat, l'aléa tiré comme les autres mois pour que rien d'autre ne change.
        push({ date: d, label: 'VIR SEPA MARIE DUPONT', amount: euros(-110.82), mouvementInterne: true, compte: 'Compte de Marie', contrepartie: 'Marie Dupont', cas: ['charge-sans-motif-disputee'] });
        prevu(f, addDays(d, 1), label, euros(-127.82), { cas: ['charge-sans-motif-disputee'] });
        continue;
      }
      prevu(f, date, label, Math.round(f.amount * facteur), janvier ? { cas: ['majoration-annuelle'] } : {});
    }
  }
  {
    // T4 et #511 : les deux ordres vers le « Livret A », exécutés ensemble, du 27 au début du mois suivant.
    const f = flux.get('flow-vir-livret')!;
    const f2 = flux.get('flow-vir-livret-2')!;
    for (const d of occ(f.id)) {
      const date = addDays(d, a.entre(-1, 4));
      const label = date < CHANGEMENT_LIBELLE_ORDRE ? 'VIR PERM POUR: M. DUPONT MOTIF: TIRELIRE LIVRET A' : 'VT VERS : 1 VIR PERM 1 MOTIF: TIRELIRE LIVRET A';
      prevu(f, date, label, ORDRE_LIVRET_EXECUTE, { cas: ['T4', 'fin-de-mois', 'forme-du-libelle', 'ordres-meme-jour'] });
      prevu(f2, date, label, f2.amount, { cas: ['fin-de-mois', 'forme-du-libelle', 'ordres-meme-jour'] });
    }
  }
  {
    // La taxe foncière, provisionnée sur le « Livret A », payée du compte principal puis remboursée (T10).
    const f = flux.get('flow-tf')!;
    const motifs = ['REMB FONCIERE', 'IMPOT MAISON', 'RBT IMPOTS'];
    for (const d of occ(f.id)) {
      const date = addDays(d, a.entre(0, 2));
      const label = `PRLV SEPA DGFIP TAXE FONCIERE ${parseDate(d).y}`;
      prevu(f, date, label, f.amount, { tirelire: 'Taxe foncière', cas: ['provision'] });
      retour(addDays(date, a.entre(4, 8)), a.choix(motifs), -f.amount, [{ date, label, amount: f.amount }]);
    }
  }
  // ── Les flux des écarts ──
  {
    const f = flux.get('flow-cantine')!;
    for (const d of occ(f.id)) prevu(f, addDays(d, a.entre(0, 1)), `PRLV SEPA MAIRIE CANTINE SCOLAIRE ${invente(a.entre(1000, 9999))}`, f.amount, { cas: ['T8'] });
  }
  {
    const f = flux.get('flow-pret-auto')!;
    let reste = euros(4108.75);
    for (const d of occ(f.id)) {
      prevu(f, d, `ECHEANCE PRET 0098765432 CAPITAL RESTANT ${capital(reste)}`, f.amount, { cas: ['capital-restant'] });
      reste -= euros(151.2);
    }
  }
  for (const p of FLUX_DE_LA_PART_PREVUE) {
    const f = flux.get(p.id)!;
    for (const d of occ(f.id)) prevu(f, p.hebdo ? d : addDays(d, a.entre(0, 1)), p.libelle, f.amount);
  }

  // ── Hors plan ──
  function retour(date: ISODate, motif: string, amount: Cents, rembourse: Attendu['rembourse']) {
    push({ date, label: `VIR M OU MME DUPONT MOTIF ${motif}`, amount, mouvementInterne: true, compte: 'Livret A', contrepartie: 'M OU MME DUPONT', ...(rembourse ? { rembourse } : {}), cas: ['T10', 'provision'] });
  }
  const achat = (date: ISODate, label: string, amount: Cents, contrepartie: string, tirelire: string, cas?: string[]) =>
    push({ date, label, amount, mouvementInterne: false, contrepartie, tirelire, ...(cas ? { cas } : {}) });
  let ponctuel = 0;
  for (let k = 0; k < 26; k++) {
    const debut = addMonths(DEBUT, k);
    const fin = addDays(addMonths(DEBUT, k + 1), -1);
    const jours = diffDays(debut, fin) + 1;
    const jour = () => addDays(debut, a.entre(0, jours - 1));
    // Le virement permanent vers la carte des enfants, exécuté du 27 au 4 (fin de mois) ; aucun ordre au budget.
    push({ date: addDays(debut, a.entre(-1, 4)), label: 'VIR PERM TIRELIRE CARTE ENFANTS', amount: euros(-200), mouvementInterne: true, compte: 'Carte enfants', contrepartie: 'Carte enfants', cas: ['fin-de-mois'] });
    // T3 : la salle de sport, prélevée onze mois puis arrêtée, plus d'un an avant la fin de l'historique.
    if (k < 11) push({ date: addDays(debut, 6), label: 'PRLV SEPA SALLE DE SPORT FORMA', amount: euros(-29.9), mouvementInterne: false, contrepartie: 'Salle de sport', cas: ['T3'] });
    push({ date: addDays(debut, 5), label: 'PRLV SEPA PARKING RESIDENCE DES PINS', amount: euros(-35), mouvementInterne: false, contrepartie: 'Parking' });
    // Libellés stables, hors plan.
    for (let i = 0; i < 8; i++) achat(jour(), 'CB BOULANGERIE DU MARCHE', -a.centimes(3.2, 14.8), 'Boulangerie du marché', 'Alimentation');
    for (let i = 0; i < 3; i++) achat(jour(), 'RETRAIT DAB AGENCE CENTRE', euros(-a.choix([20, 40, 60, 80])), 'Retrait', 'Divers et sorties');
    for (let i = 0, n = a.entre(1, 2); i < n; i++) achat(jour(), 'CB PHARMACIE DES ARCADES', -a.centimes(6, 45), 'Pharmacie des Arcades', 'Santé');
    for (let i = 0; i < 3; i++) achat(jour(), 'CB STATION DU ROND POINT', -a.centimes(35, 70), 'Station du rond-point', 'Essence');
    // Contreparties récurrentes, au libellé qui change.
    const recurrent = (n: number, nom: string, min: number, max: number, tirelire: string) => {
      for (let i = 0; i < n; i++) {
        const d = jour();
        achat(d, `CB ${nom} ${jjmm(d)}`, -a.centimes(min, max), nom, tirelire);
      }
    };
    recurrent(9, 'SUPERMARCHE AZUR', 45, 100, 'Alimentation');
    recurrent(5, 'SUPERETTE PROXI', 6, 30, 'Alimentation');
    recurrent(2, 'PRIMEUR DES HALLES', 8, 25, 'Alimentation');
    recurrent(2, 'CARBURANT EXPRESS', 30, 65, 'Essence');
    recurrent(2, 'RESTAURANT LE VERGER', 25, 70, 'Divers et sorties');
    recurrent(1, 'CINEMA LE PALACE', 9, 24, 'Divers et sorties');
    recurrent(1, 'LIBRAIRIE LA PAGE', 8, 30, 'Divers et sorties');
    recurrent(1, 'BRICOLAGE DU SUD', 12, 80, 'Divers et sorties');
    for (let i = 0; i < 3; i++) achat(jour(), `CB MARKETPLACE EN LIGNE REF ${invente(a.entre(1000, 9999))}`, -a.centimes(10, 90), 'Marketplace en ligne', 'Divers et sorties');
    // Deux titres de transport le même jour, identiques, puis un troisième.
    {
      const d = jour();
      achat(d, `CB RESEAU BUS VILLE ${jjmm(d)}`, euros(-1.8), 'Réseau de bus', 'Divers et sorties', ['identiques-meme-jour']);
      achat(d, `CB RESEAU BUS VILLE ${jjmm(d)}`, euros(-1.8), 'Réseau de bus', 'Divers et sorties', ['identiques-meme-jour']);
      const d2 = jour();
      achat(d2, `CB RESEAU BUS VILLE ${jjmm(d2)}`, euros(-1.8), 'Réseau de bus', 'Divers et sorties');
    }
    // Le règlement avec le compte de Marie, dans un sens ou dans l'autre.
    {
      const d = jour();
      const sens = a.r() < 0.6 ? -1 : 1;
      push({ date: d, label: `VIR INST MME MARIE DUPONT REF ${invente(a.entre(1000, 9999))}`, amount: sens * a.centimes(20, 100), mouvementInterne: true, compte: 'Compte de Marie', contrepartie: 'Marie Dupont' });
    }
    // Sans régularité : des commerçants qui ne reviennent pas.
    for (let i = 0; i < 16; i++) {
      const nom = `${PONCTUELS_A[ponctuel % PONCTUELS_A.length]} ${PONCTUELS_B[Math.floor(ponctuel / PONCTUELS_A.length) % PONCTUELS_B.length]}`;
      ponctuel++;
      const d = jour();
      const grand = a.r() < 0.2;
      achat(d, `CB ${nom} ${jjmm(d)}`, -(grand ? a.centimes(200, 320) : a.centimes(8, 90)), nom, 'Divers et sorties');
    }
  }
  // Assurance auto (échéance de mars) et vacances (juillet) : provisionnées sur le « Livret A », payées du compte principal, remboursées (T10).
  for (const y of [2028, 2029]) {
    const date = `${y}-03-0${a.entre(5, 7)}`;
    const label = 'PRLV SEPA AUTO PROTECT ASSURANCE VEHICULE';
    push({ date, label, amount: euros(-600), mouvementInterne: false, contrepartie: 'Auto Protect', tirelire: 'Assurance auto', cas: ['provision'] });
    retour(addDays(date, a.entre(3, 6)), a.choix(['AUTO', 'ASSURANCE VOITURE', 'RBT']), euros(600), [{ date, label, amount: euros(-600) }]);
    const depenses: Array<{ date: ISODate; label: string; amount: Cents }> = [];
    let total = 0;
    VACANCES.forEach((nom, i) => {
      const d = `${y}-07-${String(10 + i * 2).padStart(2, '0')}`;
      const amount = i === VACANCES.length - 1 ? euros(-2400) - total : -a.centimes(150, 420);
      total += amount;
      const label = `CB ${nom} ${jjmm(d)}`;
      depenses.push({ date: d, label, amount });
      push({ date: d, label, amount, mouvementInterne: false, contrepartie: nom, tirelire: 'Vacances', cas: ['provision'] });
    });
    retour(`${y}-08-0${a.entre(1, 4)}`, a.choix(['VACANCES ETE', 'VACANCES']), -total, depenses);
  }
  return ops;
}

/** Le classement fait à la main sur l'apprentissage (#230, #537) : une catégorie sur trois absente, des conventions qui changent. */
function classerALaMain(o: Brouillon, budget: Ledger, a: Alea): string | undefined {
  if (periodeDe(o.date) !== 'apprentissage') return undefined;
  if (a.r() < 1 / 3) return undefined;
  const avant = o.date < '2028-03-01';
  if (o.fluxAttendu) {
    const f = budget.plannedFlows.find((x) => x.id === o.fluxAttendu)!;
    const c = f.action?.categoryId ? budget.categories.find((x) => x.id === f.action!.categoryId) : undefined;
    if (c) return c.name;
    return f.kind === 'transfer' ? 'Virement interne' : avant ? 'Charges diverses' : 'Charges fixes';
  }
  if (o.mouvementInterne) return 'Virement interne';
  switch (o.tirelire) {
    case 'Alimentation':
      return avant || !o.label.includes('BOULANGERIE') ? 'Alimentation' : 'Sorties';
    case 'Essence':
      return avant ? 'Carburant' : 'Transport';
    case 'Santé':
      return 'Santé';
    case 'Divers et sorties':
      return 'Sorties';
    default:
      return o.tirelire;
  }
}

// ---------------------------------------------------------------------------
// Les exports
// ---------------------------------------------------------------------------

function montantFr(c: Cents): string {
  const s = (Math.abs(c) / 100).toFixed(2).replace('.', ',');
  return c < 0 ? `-${s}` : s;
}

function dateFr(d: ISODate): string {
  const { y, m, d: j } = parseDate(d);
  return `${String(j).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

/** Le mois civil d'une date, « AAAA-MM ». */
export function moisDe(d: ISODate): string {
  return d.slice(0, 7);
}

/** Les mois civils de l'historique, du premier au dernier. */
export function moisDeLHistorique(): string[] {
  const out: string[] = [];
  for (let d = `${moisDe(DEBUT)}-01`; d <= FIN; d = addMonths(d, 1)) out.push(moisDe(d));
  return out;
}

/** Le dernier jour d'un mois civil, borné à la fin de l'historique. */
export function finDuMois(mois: string): ISODate {
  const [y, m] = mois.split('-').map(Number) as [number, number];
  const d = `${mois}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
  return d < FIN ? d : FIN;
}

/** L'export de la banque : « Date;Libellé;Montant », dates JJ/MM/AAAA, montants à virgule, en UTF-8. */
function exportBanque(ops: Attendu[]): string {
  return ['Date;Libellé;Montant', ...ops.map((o) => `${dateFr(o.date)};${o.label};${montantFr(o.amount)}`)].join('\r\n') + '\r\n';
}

/** Le libellé court qu'un agrégateur montre : sans préfixe bancaire, sans la partie variable. */
function libelleCourt(label: string): string {
  const s = label
    .replace(/^(PAIEMENT CB|PRLV SEPA|VIR SEPA|VIR INST|VIR PERM|VIREMENT PERMANENT|VIR|CB)\s+/, '')
    .replace(/\s+(REF\s+)?\d{4,}$/, '')
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function categorieAgregateur(o: Attendu): string {
  if (o.mouvementInterne) return 'Virements internes';
  if (o.amount > 0) return 'Revenus';
  if (o.tirelire === 'Alimentation') return 'Alimentation';
  if (o.tirelire === 'Essence') return 'Auto & Transports';
  if (o.fluxAttendu) return 'Abonnements & Factures';
  return 'Achats & Shopping';
}

/** L'export d'un agrégateur : UTF-16 petit-boutiste avec marque d'ordre, tabulations, une colonne « Notes » qui porte le libellé complet. */
function exportAgregateur(ops: Attendu[]): Uint8Array {
  const lignes = ['Date\tLibellé\tCatégorie\tMontant\tNotes', ...ops.map((o) => [dateFr(o.date), libelleCourt(o.label), categorieAgregateur(o), montantFr(o.amount), o.label].join('\t'))];
  const texte = lignes.join('\r\n') + '\r\n';
  const out = new Uint8Array(2 + texte.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    out[2 + 2 * i] = c & 0xff;
    out[3 + 2 * i] = c >> 8;
  }
  return out;
}

/** Le mois de l'export de l'agrégateur : le premier mois civil entier du suivi. */
export const MOIS_AGREGATEUR = '2028-10';

// ---------------------------------------------------------------------------
// Le banc
// ---------------------------------------------------------------------------

const COMPTES_D_ACCUEIL = new Set(['Livret A']);

function synthese(ops: Attendu[]): Synthese {
  const s: Synthese = { entre: 0, sorti: 0, solde: 0, misDeCote: 0, repris: 0, nonClasseEntrees: { nombre: 0, somme: 0 }, nonClasseSorties: { nombre: 0, somme: 0 } };
  for (const o of ops) {
    if (o.mouvementInterne) {
      if (o.compte && COMPTES_D_ACCUEIL.has(o.compte)) {
        if (o.amount < 0) s.misDeCote -= o.amount;
        else s.repris += o.amount;
      }
      continue;
    }
    if (o.amount > 0) s.entre += o.amount;
    else s.sorti -= o.amount;
    if (!o.fluxAttendu && !o.categorie) {
      const nonClasse = o.amount > 0 ? s.nonClasseEntrees : s.nonClasseSorties;
      nonClasse.nombre++;
      nonClasse.somme += Math.abs(o.amount);
    }
  }
  s.solde = s.entre - s.sorti;
  return s;
}

/** Les sommes de #536, période budgétaire par période budgétaire, et sur tout l'historique. */
function syntheses(attendus: Attendu[], jour: number): BancInvente['syntheses'] {
  const parPeriode = new Map<string, Attendu[]>();
  for (const o of attendus) {
    const { key } = budgetPeriodContaining(o.date, jour);
    parPeriode.set(key, [...(parPeriode.get(key) ?? []), o]);
  }
  return { periodes: [...parPeriode].map(([periode, ops]) => ({ periode, ...synthese(ops) })), total: synthese(attendus) };
}

/** Les évolutions qui durent (#512) : l'ordre exécuté à un autre montant (T4), « Allocations » (T6). */
function evolutions(attendus: Attendu[]): BancInvente['evolutions'] {
  const premiere = (flowId: Id, amount: Cents) => attendus.find((o) => o.fluxAttendu === flowId && o.amount === amount)!.date;
  return [
    { flowId: 'flow-vir-livret', since: premiere('flow-vir-livret', ORDRE_LIVRET_EXECUTE), observedAmount: ORDRE_LIVRET_EXECUTE },
    { flowId: 'flow-caf', since: premiere('flow-caf', CAF_CENTIMES), observedAmount: CAF_CENTIMES },
    { flowId: 'flow-caf', since: premiere('flow-caf', CAF_APRES), observedAmount: CAF_APRES },
  ];
}

export function bancInvente(graine: number): BancInvente {
  const a = alea(graine);
  const budget = ledgerDuBanc();
  const brouillons = historique(budget, a).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.ordre - y.ordre));
  const attendus: Attendu[] = brouillons.map(({ ordre: _o, ...o }) => {
    const categorie = classerALaMain({ ...o, ordre: 0 }, budget, a);
    return { ...o, periode: periodeDe(o.date), ...(categorie ? { categorie } : {}) };
  });
  const mois = moisDeLHistorique();
  const parMois = (m: string) => attendus.filter((o) => moisDe(o.date) === m);
  return {
    budget: ecrireBudgetJson(budget),
    budgetTirelires: ecrireBudgetJson(ledgerDuBancEnTirelires()),
    fichiers: mois.map((m) => ({ mois: m, csv: exportBanque(parMois(m)) })),
    attendus,
    evolutions: evolutions(attendus),
    ecarts: ECARTS,
    agregateur: { mois: MOIS_AGREGATEUR, octets: exportAgregateur(parMois(MOIS_AGREGATEUR)) },
    syntheses: syntheses(attendus, budget.settings.periodStartDay),
  };
}
