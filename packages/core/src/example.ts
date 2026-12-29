/**
 * Jeu de données d'exemple : celui de l'analyse (§2 et §4), daté du 6 septembre 2026.
 * Sert aux tests, au bouton « charger l'exemple » de l'interface, et aux propositions de
 * l'assistant, qui n'ont pas d'autre source (D43).
 *
 * Il a un **passé** (#898) : les comptes s'ouvrent au 27 janvier 2026, et le compte principal porte
 * les opérations importées de sept périodes closes, classées et rapprochées du budget, puis celles du
 * mois en cours, dont quelques-unes restent à traiter ; le livret porte les siennes, l'autre côté de
 * chaque virement. Ce passé mène aux soldes de l'analyse, à ceci près que 500 € de l'épargne de
 * précaution dorment sur le compte principal (#899) : 2 840 € sur ce compte et 4 315 € sur le livret au
 * 27 août. Les opérations s'ajoutent librement : un test désigne celle qu'il lit par ce qu'elle est,
 * jamais par son rang ni par leur nombre (D108).
 *
 * Il montre les **capacités** courantes de l'application (#899) : automatismes, sous-catégories, dépense
 * ventilée, catégorie donnée par la banque, tirelire sur deux comptes, virement à deux lignes, loyer à
 * confirmer, série que le budget ne connaît pas. `test/exemple-complet.test.ts` en garde la liste (D53) :
 * une capacité retirée d'ici y fait rougir le test qui la nomme.
 *
 * Il porte aussi des **changements datés** (D51) : une révision déjà appliquée, deux à venir, un
 * besoin qui apparaît et une charge qui s'arrête. Tous sont placés hors de la période en cours,
 * si bien que le plan du 6 septembre est celui de l'analyse, au matelas près (D98 : 5 € de plus par
 * période) ; c'est en avançant de période en période qu'on les voit prendre effet.
 */
import type { Cents, Id, ISODate, Ledger, Operation } from './model.js';
import { emptyLedger, shortfallAnswerId } from './model.js';
import { euros } from './money.js';
import { normalizeLabel, partKey } from './ids.js';
import { automationApplies, automationsByRank, outcomeFor } from './automations.js';
import { flowVentilation } from './matching.js';
import { copiedVentilation } from './copies.js';

/** La date de lecture à laquelle l'exemple se montre : celle que l'application prend après l'avoir chargé. */
export const JOUR_DE_L_EXEMPLE: ISODate = '2026-09-06';

/** La veille du passé : les comptes y portent leur solde de départ. */
const OUVERTURE: ISODate = '2026-01-27';
/** Le premier jour de la première période du passé : les tirelires y sont dotées pour la première fois. */
const DEBUT_DU_PASSE: ISODate = '2026-01-28';

type Occurrence = [date: ISODate, prevue: ISODate, montant?: number];
type Depense = [date: ISODate, libelle: string, montant: number];

/** Le 28 de chaque mois, de janvier à août, avec le nom du mois : la paie et l'ordre permanent. */
const FINS_DE_MOIS: Array<[date: ISODate, mois: string]> = [
  ['2026-01-28', 'JANVIER'],
  ['2026-02-28', 'FEVRIER'],
  ['2026-03-28', 'MARS'],
  ['2026-04-28', 'AVRIL'],
  ['2026-05-28', 'MAI'],
  ['2026-06-28', 'JUIN'],
  ['2026-07-28', 'JUILLET'],
  ['2026-08-28', 'AOUT'],
];

/**
 * Les revenus et les charges fixes du relevé, flux par flux : la date de l'opération, celle de
 * l'occurrence qu'elle rapproche, et son montant quand il diffère de celui du flux.
 */
const FLUX_DU_RELEVE: Array<{ flux: Id; cle: string; libelle: string; occurrences: Occurrence[] }> = [
  {
    flux: 'flow-loyer',
    cle: 'loyer',
    libelle: 'VIR LOYER DU LOCATAIRE',
    occurrences: [
      ['2026-02-05', '2026-02-05'],
      ['2026-03-06', '2026-03-05'],
      ['2026-04-05', '2026-04-05'],
      ['2026-05-07', '2026-05-05'],
      ['2026-06-05', '2026-06-05'],
      ['2026-07-04', '2026-07-05'],
      // Celui de septembre, un peu plus haut, reste à confirmer (`A_TRAITER`).
      ['2026-08-05', '2026-08-05'],
    ],
  },
  {
    // Celles de septembre sont arrivées sur le compte de Marie : le relevé s'arrête en août.
    flux: 'flow-caf',
    cle: 'allocations',
    libelle: 'VIR CAF ALLOCATIONS FAMILIALES',
    occurrences: [
      ['2026-02-05', '2026-02-05'],
      ['2026-03-05', '2026-03-05'],
      ['2026-04-07', '2026-04-05'],
      ['2026-05-05', '2026-05-05'],
      ['2026-06-05', '2026-06-05'],
      ['2026-07-06', '2026-07-05'],
      ['2026-08-05', '2026-08-05'],
    ],
  },
  {
    flux: 'flow-credit',
    cle: 'credit',
    libelle: 'ECHEANCE PRET IMMOBILIER',
    occurrences: [
      ['2026-02-05', '2026-02-05'],
      ['2026-03-05', '2026-03-05'],
      ['2026-04-05', '2026-04-05'],
      ['2026-05-05', '2026-05-05'],
      ['2026-06-05', '2026-06-05'],
      ['2026-07-05', '2026-07-05'],
      ['2026-08-05', '2026-08-05'],
      ['2026-09-05', '2026-09-05'],
    ],
  },
  {
    flux: 'flow-assur-hab',
    cle: 'assurance-habitation',
    libelle: 'PRELEVEMENT ASSURANCE HABITATION',
    occurrences: [
      ['2026-02-10', '2026-02-10'],
      ['2026-03-10', '2026-03-10'],
      ['2026-04-10', '2026-04-10'],
      ['2026-05-11', '2026-05-10'],
      ['2026-06-10', '2026-06-10'],
      ['2026-07-10', '2026-07-10'],
      ['2026-08-10', '2026-08-10'],
    ],
  },
  {
    flux: 'flow-internet',
    cle: 'internet',
    libelle: 'PRELEVEMENT INTERNET ET MOBILES',
    occurrences: [
      ['2026-02-12', '2026-02-12'],
      ['2026-03-12', '2026-03-12'],
      ['2026-04-13', '2026-04-12'],
      ['2026-05-12', '2026-05-12'],
      ['2026-06-12', '2026-06-12'],
      ['2026-07-13', '2026-07-12'],
      ['2026-08-12', '2026-08-12'],
    ],
  },
  {
    // La facture suit la saison ; le budget en porte la moyenne.
    flux: 'flow-electricite',
    cle: 'electricite',
    libelle: 'PRELEVEMENT ELECTRICITE',
    occurrences: [
      ['2026-02-16', '2026-02-15', -187.4],
      ['2026-03-16', '2026-03-15', -176.25],
      ['2026-04-15', '2026-04-15', -158.9],
      ['2026-05-15', '2026-05-15', -141.6],
      ['2026-06-15', '2026-06-15', -128.35],
      ['2026-07-15', '2026-07-15', -124.7],
      ['2026-08-17', '2026-08-15', -131.8],
    ],
  },
];

/**
 * Les dépenses du relevé, par catégorie ; la tirelire est celle de la catégorie (D32). Celles qu'un
 * automatisme de l'exemple retient sont classées par lui, donc rejouables ; les autres, à la main.
 */
const DEPENSES_DU_RELEVE: Array<{ categorie: Id; tirelire?: Id; cle: string; ponctuelles?: true; depenses: Depense[] }> = [
  {
    categorie: 'cat-courses',
    tirelire: 'env-alim',
    cle: 'courses',
    depenses: [
      ['2026-01-31', 'CARTE SUPERMARCHE COURSES', 262.18],
      ['2026-02-14', 'CARTE DRIVE COURSES', 254.36],
      ['2026-02-21', 'CARTE SUPERMARCHE COURSES', 247.92],
      ['2026-03-02', 'CARTE SUPERMARCHE COURSES', 271.05],
      ['2026-03-16', 'CARTE DRIVE COURSES', 249.73],
      ['2026-03-23', 'CARTE SUPERMARCHE COURSES', 258.41],
      ['2026-03-31', 'CARTE SUPERMARCHE COURSES', 256.8],
      ['2026-04-14', 'CARTE DRIVE COURSES', 243.17],
      ['2026-04-22', 'CARTE SUPERMARCHE COURSES', 252.64],
      ['2026-05-02', 'CARTE SUPERMARCHE COURSES', 268.32],
      ['2026-05-16', 'CARTE DRIVE COURSES', 251.44],
      ['2026-05-23', 'CARTE SUPERMARCHE COURSES', 245.19],
      ['2026-05-30', 'CARTE SUPERMARCHE COURSES', 259.76],
      ['2026-06-13', 'CARTE DRIVE COURSES', 248.08],
      ['2026-06-29', 'CARTE SUPERMARCHE COURSES', 264.91],
      ['2026-07-06', 'CARTE SUPERETTE DU LIEU DE VACANCES', 139.85],
      ['2026-07-18', 'CARTE DRIVE COURSES', 253.6],
      ['2026-07-25', 'CARTE SUPERMARCHE COURSES', 250.33],
      ['2026-08-01', 'CARTE SUPERMARCHE COURSES', 257.42],
      ['2026-08-14', 'CARTE DRIVE COURSES', 246.95],
      ['2026-08-22', 'CARTE SUPERMARCHE COURSES', 251.88],
      ['2026-08-31', 'CARTE SUPERMARCHE COURSES', 243.6],
    ],
  },
  {
    categorie: 'cat-marche',
    tirelire: 'env-alim',
    cle: 'marche',
    depenses: [
      ['2026-02-07', 'CARTE MARCHE FRUITS ET LEGUMES', 118.4],
      ['2026-03-09', 'CARTE MARCHE FRUITS ET LEGUMES', 124.6],
      ['2026-04-04', 'CARTE BOUCHERIE REPAS DE PAQUES', 131.25],
      ['2026-05-09', 'CARTE MARCHE FRUITS ET LEGUMES', 127.9],
      ['2026-06-06', 'CARTE MARCHE FRUITS ET LEGUMES', 133.5],
      ['2026-08-08', 'CARTE MARCHE FRUITS ET LEGUMES', 122.7],
    ],
  },
  {
    categorie: 'cat-carburant',
    tirelire: 'env-essence',
    cle: 'carburant',
    depenses: [
      ['2026-02-03', 'CARTE STATION SERVICE CARBURANT', 98.2],
      ['2026-02-18', 'CARTE STATION SERVICE CARBURANT', 101.35],
      ['2026-03-04', 'CARTE STATION SERVICE CARBURANT', 96.7],
      ['2026-03-19', 'CARTE STATION SERVICE CARBURANT', 99.85],
      ['2026-04-02', 'CARTE STATION SERVICE CARBURANT', 102.4],
      ['2026-04-20', 'CARTE STATION SERVICE CARBURANT', 100.15],
      ['2026-05-04', 'CARTE STATION SERVICE CARBURANT', 97.6],
      ['2026-05-20', 'CARTE STATION SERVICE CARBURANT', 95.45],
      ['2026-06-03', 'CARTE STATION SERVICE CARBURANT', 99.3],
      ['2026-06-18', 'CARTE STATION SERVICE CARBURANT', 103.1],
      ['2026-07-03', 'CARTE STATION SERVICE CARBURANT', 104.25],
      ['2026-07-21', 'CARTE STATION SERVICE CARBURANT', 98.65],
      ['2026-08-04', 'CARTE STATION SERVICE CARBURANT', 94.8],
      ['2026-08-20', 'CARTE STATION SERVICE CARBURANT', 97.9],
      ['2026-09-02', 'CARTE STATION SERVICE CARBURANT', 96.35],
    ],
  },
  {
    // Près de 300 € par période, ce que le budget y mettait : à 250 €, il faut lever le pied (« Train de vie à tenir »).
    categorie: 'cat-sorties',
    tirelire: 'env-divers',
    cle: 'sorties',
    depenses: [
      ['2026-02-08', 'CARTE RESTAURANT EN FAMILLE', 146.5],
      ['2026-02-20', 'CARTE THEATRE PLACES POUR QUATRE', 152],
      ['2026-03-13', 'CARTE RESTAURANT ENTRE AMIS', 138.4],
      ['2026-03-22', 'CARTE CADEAU ANNIVERSAIRE', 154.9],
      ['2026-04-11', 'CARTE PARC D ATTRACTIONS', 168],
      ['2026-04-25', 'CARTE RESTAURANT EN FAMILLE', 129.7],
      ['2026-05-10', 'CARTE CONCERT PLACES POUR DEUX', 136],
      ['2026-05-24', 'CARTE RESTAURANT ENTRE AMIS', 157.2],
      ['2026-06-07', 'CARTE ZOO ENTREES EN FAMILLE', 124],
      ['2026-06-21', 'CARTE CADEAU ANNIVERSAIRE', 169.9],
      ['2026-07-14', 'CARTE RESTAURANT EN FAMILLE', 151.8],
      ['2026-07-24', 'CARTE SPORTS NAUTIQUES LOCATION', 145],
      ['2026-08-09', 'CARTE AQUARIUM ENTREES EN FAMILLE', 132],
      ['2026-08-23', 'CARTE RESTAURANT EN FAMILLE', 163.6],
    ],
  },
  {
    categorie: 'cat-sante',
    tirelire: 'env-sante',
    cle: 'sante',
    depenses: [
      ['2026-02-11', 'CARTE DENTISTE CONTROLE ANNUEL', 92],
      ['2026-03-20', 'CARTE PHARMACIE', 104.3],
      ['2026-04-16', 'CARTE OPTICIEN LENTILLES', 108],
      ['2026-05-18', 'CARTE DERMATOLOGUE CONSULTATION', 95],
      ['2026-06-24', 'CARTE PHARMACIE TROUSSE DE VACANCES', 103.75],
      ['2026-07-22', 'CARTE KINESITHERAPEUTE', 96],
      ['2026-08-19', 'CARTE PEDIATRE VISITE DE RENTREE', 101],
    ],
  },
  {
    // La provision des vacances paie celles de l'été ; le retour du livret couvre ce qu'il en portait. Une
    // dépense de l'année, ponctuelle comme l'assurance de mars : hors des moyennes, le Bilan ne la prend
    // pas pour une dépense de chaque période (`readTirelireProposals`).
    ponctuelles: true,
    categorie: 'cat-vacances',
    tirelire: 'env-vac',
    cle: 'vacances',
    depenses: [
      ['2026-07-01', 'CARTE LOCATION MAISON DE VACANCES', 1650],
      ['2026-07-02', 'CARTE BILLETS DE TRAIN VACANCES', 550],
    ],
  },
  {
    // L'échéance de mars, que sa tirelire a payée : la prochaine est en mars 2027.
    categorie: 'cat-assurance',
    tirelire: 'env-auto',
    cle: 'assurance-auto',
    ponctuelles: true,
    depenses: [['2026-03-05', 'PRELEVEMENT ASSURANCE AUTO ANNUELLE', 600]],
  },
  {
    // La série que le budget ne connaît pas : aucun flux ne la porte, et le Bilan la propose (D95).
    categorie: 'cat-abos',
    cle: 'salle-de-sport',
    depenses: [
      ['2026-02-09', 'PRELEVEMENT SALLE DE SPORT', 29],
      ['2026-03-09', 'PRELEVEMENT SALLE DE SPORT', 29],
      ['2026-04-09', 'PRELEVEMENT SALLE DE SPORT', 29],
      ['2026-05-09', 'PRELEVEMENT SALLE DE SPORT', 29],
      ['2026-06-09', 'PRELEVEMENT SALLE DE SPORT', 29],
      ['2026-07-09', 'PRELEVEMENT SALLE DE SPORT', 29],
      ['2026-08-09', 'PRELEVEMENT SALLE DE SPORT', 29],
    ],
  },
];

/**
 * Ce que personne n'a encore traité : des dépenses que leur libellé permet de classer, avec la catégorie
 * que la banque leur donne (#487), et le loyer du mois, arrivé un peu plus haut que son flux : il est à
 * confirmer, et le flux garde son montant tant qu'on ne le corrige pas (D96).
 */
const A_TRAITER: Array<[date: ISODate, libelle: string, montant: number, banque?: Pick<Operation, 'suggestedCategory' | 'suggestedSubcategory'>]> = [
  // Avec celle du 5, deux achats à la même pharmacie, des opérations semblables, qui se classent d'un geste (#989).
  ['2026-09-02', 'CARTE PHARMACIE', -12.4, { suggestedCategory: 'Santé' }],
  ['2026-09-03', 'CARTE EPICERIE DU QUARTIER', -187.35, { suggestedCategory: 'Alimentation', suggestedSubcategory: 'Courses' }],
  ['2026-09-04', 'CARTE RESTAURANT EN FAMILLE', -84.5, { suggestedCategory: 'Loisirs', suggestedSubcategory: 'Sorties' }],
  ['2026-09-04', 'VIR LOYER DU LOCATAIRE', 712],
  ['2026-09-05', 'CARTE PHARMACIE', -23.8, { suggestedCategory: 'Santé' }],
];

/** Les virements du livret et vers lui que l'ordre permanent ne fait pas, chacun ventilé sur ses tirelires. */
const VIREMENTS_DU_LIVRET: Array<{ date: ISODate; libelle: string; auLivret: string; cle: string; parts: Array<[tirelire: Id, montant: number]> }> = [
  { date: '2026-03-04', libelle: 'VIR DU LIVRET A POUR ASSURANCE AUTO', auLivret: 'VIR VERS COMPTE COURANT POUR ASSURANCE AUTO', cle: 'retour-assurance-auto', parts: [['env-auto', 600]] },
  { date: '2026-06-30', libelle: 'VIR DU LIVRET A POUR VACANCES', auLivret: 'VIR VERS COMPTE COURANT POUR VACANCES', cle: 'retour-vacances', parts: [['env-vac', 1900]] },
  // L'ordre vire 55 € de moins que ce que le budget demande au livret : ce complément rattrape l'écart.
  { date: '2026-08-25', libelle: 'VIR VERS LIVRET A COMPLEMENT', auLivret: 'VIR DU COMPTE COURANT COMPLEMENT', cle: 'complement-livret', parts: [['env-vac', -50], ['env-auto', -35]] },
];

/** Les relevés du compte principal et du livret, du 28 janvier au 5 septembre 2026. Tout y est inventé (D84, D89). */
function importerLesReleves(l: Ledger): void {
  const importee = (id: Id, date: ISODate, label: string, amount: Cents, reste: Partial<Operation>): Operation => {
    const o: Operation = { id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'locked', ...reste };
    l.operations.push(o);
    return o;
  };
  /** L'opération rapproche l'occurrence, et prend la ventilation du flux, comme à l'import (D12, D24). */
  const rapprochee = (fluxId: Id, id: Id, date: ISODate, prevue: ISODate, label: string, amount?: Cents): void => {
    const f = l.plannedFlows.find((x) => x.id === fluxId)!;
    const o = importee(id, date, label, amount ?? f.amount, {
      state: 'reconciled',
      plannedFlowId: f.id,
      plannedDate: prevue,
      ...(f.kind === 'transfer' ? { transferAccountId: f.counterpartAccountId! } : {}),
    });
    l.subOperations.push(...flowVentilation(l, f, id, { amount: o.amount, date, occurrence: prevue }));
  };
  /** L'opération est classée à la main, donc verrouillée (D22). */
  const classee = (id: Id, date: ISODate, label: string, amount: Cents, parts: Array<{ categoryId?: Id; tirelireId?: Id; amount: Cents }>, reste: Partial<Operation> = {}): void => {
    importee(id, date, label, amount, reste);
    parts.forEach(({ amount: part, ...cible }, i) => l.subOperations.push({ id: partKey(id, i), operationId: id, ...cible, share: { kind: 'fixed', amount: part } }));
  };

  const automatismes = automationsByRank(l);
  const categories = new Map(l.categories.map((c) => [c.id, c]));
  /** Une dépense qu'un automatisme retient porte ce qu'il lui donne, sans être verrouillée (D23) ; toute autre est classée à la main. */
  const depense = (id: Id, date: ISODate, label: string, amount: Cents, cible: { categoryId: Id; tirelireId?: Id }, ponctuelle?: true): void => {
    classee(id, date, label, amount, [{ ...cible, amount }], ponctuelle ? { oneOff: true } : {});
    const o = l.operations.at(-1)!;
    if (!automatismes.some((a) => automationApplies(a, o))) return;
    const { state, allocation } = outcomeFor(o, automatismes, categories);
    o.state = state;
    l.subOperations.splice(-1, 1, ...allocation.map((part, i) => ({ id: partKey(id, i), operationId: id, ...part })));
  };
  /**
   * L'autre côté d'un virement, sur le relevé du livret : les deux lignes sont appariées, et celle du
   * compte principal porte seule la répartition entre les tirelires (D19).
   */
  const auLivret = (id: Id, label: string): void => {
    const o = l.operations.find((x) => x.id === id)!;
    const autre = `${id}-livret`;
    o.transferOperationId = autre;
    importee(autre, o.date, label, -o.amount, { accountId: 'acc-livret', state: 'reconciled', transferAccountId: 'acc-principal', transferOperationId: id });
  };

  for (const [date, mois] of FINS_DE_MOIS) {
    rapprochee('flow-salaire', `op-salaire-${date.slice(5, 7)}`, date, date, `VIR SALAIRE ${mois}`);
    rapprochee('flow-vir-livret', `op-ordre-livret-${date.slice(5, 7)}`, date, date, 'VIR PERM TIRELIRE LIVRET A');
    auLivret(`op-ordre-livret-${date.slice(5, 7)}`, 'VIR PERM DU COMPTE COURANT');
  }
  for (const { flux, cle, libelle, occurrences } of FLUX_DU_RELEVE)
    for (const [date, prevue, montant] of occurrences) rapprochee(flux, `op-${cle}-${prevue.slice(5, 7)}`, date, prevue, libelle, montant === undefined ? undefined : euros(montant));
  for (const { categorie, tirelire, cle, ponctuelles, depenses } of DEPENSES_DU_RELEVE)
    for (const [date, libelle, montant] of depenses)
      depense(`op-${cle}-${date.slice(5)}`, date, libelle, euros(-montant), { categoryId: categorie, ...(tirelire ? { tirelireId: tirelire } : {}) }, ponctuelles);
  // La dépense ventilée : un même passage en caisse, réparti entre deux catégories et leurs deux tirelires (D27).
  classee('op-courses-et-cadeau', '2026-06-20', 'CARTE HYPERMARCHE COURSES ET CADEAU', euros(-254.27), [
    { categoryId: 'cat-courses', tirelireId: 'env-alim', amount: euros(-214.27) },
    { categoryId: 'cat-sorties', tirelireId: 'env-divers', amount: euros(-40) },
  ]);
  for (const { date, libelle, auLivret: libelleAuLivret, cle, parts } of VIREMENTS_DU_LIVRET) {
    classee(
      `op-${cle}`,
      date,
      libelle,
      parts.reduce((s, [, montant]) => s + euros(montant), 0),
      parts.map(([tirelireId, montant]) => ({ categoryId: 'cat-transfert', tirelireId, amount: euros(montant) })),
      { transferAccountId: 'acc-livret' },
    );
    auLivret(`op-${cle}`, libelleAuLivret);
  }
  // La dépense exceptionnelle du passé : ce que le budget laissait de marge l'a payée. Ponctuelle, elle n'entre dans aucune moyenne (D22).
  classee('op-chaudiere', '2026-06-12', 'VIR CHAUFFAGISTE REMPLACEMENT CHAUDIERE', euros(-5400), [{ categoryId: 'cat-logement', amount: euros(-5400) }], { oneOff: true });

  // Le virement vers la carte des enfants : la saisie l'annonçait (`op-vir-enfants`), le relevé la rapproche, et en prend la ventilation une fois la saisie posée (D88).
  classee('op-vir-enfants-releve', '2026-08-28', 'VIR PERM TIRELIRE CARTE ENFANTS', euros(-200), [], {
    state: 'reconciled',
    transferAccountId: 'acc-enfants',
    resumedOperationId: 'op-vir-enfants',
  });

  for (const [date, libelle, montant, banque] of A_TRAITER) importee(`op-a-traiter-${montant > 0 ? 'loyer-' : ''}${date.slice(5)}`, date, libelle, euros(montant), { state: 'untreated', ...banque });
}

export function exampleLedger(): Ledger {
  const l = emptyLedger({ principalCushion: euros(600), periodStartDay: 28 });

  // Les comptes et les tirelires s'ouvrent au début du passé ; la carte des enfants, sa tirelire et le
  // compte de Marie, à la rentrée. Les soldes de l'analyse sont ceux du 27 août, au bout de ce passé.
  l.accounts.push(
    { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(2572.36), openingDate: OUVERTURE },
    { id: 'acc-livret', name: 'Livret A', kind: 'epargne', openingBalance: euros(2530), openingDate: OUVERTURE },
    {
      id: 'acc-enfants',
      name: 'Carte enfants',
      kind: 'courant',
      tracksSettlement: true,
      openingBalance: 0,
      openingDate: '2026-08-27',
      settlementThreshold: euros(10),
      settlementDirection: 'both',
    },
    {
      id: 'acc-marie',
      name: 'Compte de Marie',
      kind: 'courant',
      tracksSettlement: true,
      openingBalance: 0,
      openingDate: '2026-08-27',
      settlementThreshold: euros(10),
      settlementDirection: 'both',
    },
    // Un compte clos (D56) : vidé et fermé avant la période en cours, il ne pèse donc rien sur le
    // plan, mais il donne à l'écran Comptes le cas que le filtre d'état sert à ranger.
    {
      id: 'acc-livret-jeune',
      name: 'Livret jeune',
      kind: 'epargne',
      openingBalance: 0,
      openingDate: OUVERTURE,
      activeTo: '2026-06-30',
    },
  );

  l.tirelires.push(
    { id: 'env-tf', name: 'Taxe foncière', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-livret', amount: euros(200) }], openingDate: DEBUT_DU_PASSE },
    { id: 'env-auto', name: 'Assurance auto', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-livret', amount: euros(515) }], openingDate: DEBUT_DU_PASSE },
    { id: 'env-vac', name: 'Vacances', placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-livret', amount: euros(1200) }], openingDate: DEBUT_DU_PASSE },
    // Placée sur deux comptes (D38) : 500 € restent sous la main, le reste dort au livret. Ils y sont depuis l'ouverture, si bien
    // que toute la dotation va au livret, et que l'ordre demandé est celui de l'analyse. Le livret vient en premier : c'est là
    // que l'application la range.
    {
      id: 'env-precaution',
      name: 'Épargne de précaution',
      placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }, { accountId: 'acc-principal', share: { kind: 'fixed', amount: euros(500) } }],
      openingBalances: [{ accountId: 'acc-livret', amount: euros(600) }, { accountId: 'acc-principal', amount: euros(500) }],
      openingDate: DEBUT_DU_PASSE,
    },
    { id: 'env-alim', name: 'Alimentation', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: DEBUT_DU_PASSE, rollover: [{ mode: 'none' }] },
    { id: 'env-essence', name: 'Essence', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: DEBUT_DU_PASSE, rollover: [{ mode: 'none' }] },
    { id: 'env-divers', name: 'Divers et sorties', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: DEBUT_DU_PASSE, rollover: [{ mode: 'none' }] },
    { id: 'env-enfants', name: 'Enfants et loisirs', placement: [{ accountId: 'acc-enfants', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-08-28', rollover: [{ mode: 'unlimited' }] },
    { id: 'env-sante', name: 'Santé', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: DEBUT_DU_PASSE, rollover: [{ mode: 'none' }] },
  );

  const monthlyNeed = (anchor: string) => ({ interval: 1, unit: 'month' as const, anchorDate: anchor });
  l.needs.push(
    { id: 'need-tf', tirelireId: 'env-tf', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month' as const, anchorDate: '2026-10-15' }, priority: 10 },
    { id: 'need-auto', tirelireId: 'env-auto', kind: 'dueDate', amount: euros(600), periodicity: { interval: 12, unit: 'month' as const, anchorDate: '2027-03-05' }, priority: 10 },
    // Le matelas (D98) : 60 € pour l'année, 5 € par période, pour les aléas de deux assurances — l'échéance de cette
    // tirelire, et l'assurance habitation, charge fixe mensuelle qu'on lui rattache (`flow-assur-hab`).
    { id: 'need-matelas', tirelireId: 'env-auto', kind: 'buffer', amount: euros(60), periodicity: { interval: 12, unit: 'month' as const, anchorDate: '2026-08-28' }, priority: 15 },
    { id: 'need-vac', tirelireId: 'env-vac', kind: 'dueDate', amount: euros(2400), periodicity: { interval: 12, unit: 'month' as const, anchorDate: '2027-07-01' }, priority: 10 },
    { id: 'need-essence', tirelireId: 'env-essence', kind: 'recurring', amount: euros(200), periodicity: monthlyNeed('2026-08-28'), priority: 20 },
    { id: 'need-enfants', tirelireId: 'env-enfants', kind: 'recurring', amount: euros(200), periodicity: monthlyNeed('2026-08-28'), priority: 20 },
    { id: 'need-sante', tirelireId: 'env-sante', kind: 'recurring', amount: euros(100), periodicity: monthlyNeed('2026-08-28'), priority: 20 },
  );

  // ------------------------------------------------------------------------
  // Budgets datés (D50, D51) : trois révisions et une apparition, placées de part et d'autre de la
  // période en cours pour qu'on puisse les regarder venir depuis le plan. Les périodes commencent
  // le 28 : septembre = 28/08 → 27/09, octobre = 28/09 → 27/10, novembre = 28/10 → 27/11,
  // décembre = 28/11 → 27/12, janvier = 28/12 → 27/01. Rien de tout cela ne touche la période en
  // cours : à la date de l'exemple, une seule version de chaque budget est en vigueur.
  // ------------------------------------------------------------------------

  // Révision déjà faite : « Divers et sorties » était à 300 € et a été ramené à 250 € au 28 août.
  // La version close reste lisible dans l'écran Tirelires : elle a doté les sept périodes d'avant.
  l.needs.push(
    { id: 'need-divers-avant', tirelireId: 'env-divers', kind: 'recurring', amount: euros(300), periodicity: monthlyNeed('2026-01-28'), priority: 40, activeTo: '2026-08-27' },
    { id: 'need-divers', tirelireId: 'env-divers', kind: 'recurring', amount: euros(250), periodicity: monthlyNeed('2026-08-28'), priority: 40, activeFrom: '2026-08-28' },
  );

  // Révision à venir : l'alimentation passe de 900 à 950 € à partir de la période de novembre.
  // Septembre et octobre restent dotés à 900 — c'est tout l'objet de D50.
  l.needs.push(
    { id: 'need-alim', tirelireId: 'env-alim', kind: 'recurring', amount: euros(900), periodicity: monthlyNeed('2026-08-28'), priority: 20, activeTo: '2026-10-27' },
    { id: 'need-alim-apres', tirelireId: 'env-alim', kind: 'recurring', amount: euros(950), periodicity: monthlyNeed('2026-10-28'), priority: 20, activeFrom: '2026-10-28' },
  );

  // Besoin qui apparaît en cours d'année : un enfant commence le piano en novembre. Deuxième besoin
  // sur une tirelire qui en portait un seul (D28), et ligne de plan qui n'existe pas avant.
  l.needs.push({
    id: 'need-piano',
    tirelireId: 'env-enfants',
    kind: 'recurring',
    name: 'Cours de piano',
    amount: euros(45),
    periodicity: monthlyNeed('2026-10-28'),
    priority: 20,
    activeFrom: '2026-10-28',
  });

  // Le crédit immobilier se termine le 5 décembre (voir `flow-credit`) : l'épargne de précaution
  // reprend la mensualité libérée à partir de janvier, avec une cible relevée.
  l.needs.push(
    { id: 'need-precaution', tirelireId: 'env-precaution', kind: 'goal', amount: euros(6000), monthlyAmount: euros(300), priority: 30, activeTo: '2026-12-27' },
    { id: 'need-precaution-apres', tirelireId: 'env-precaution', kind: 'goal', amount: euros(12000), monthlyAmount: euros(800), priority: 30, activeFrom: '2026-12-28' },
  );

  l.categories.push(
    { id: 'cat-salaire', name: 'Salaire', nature: 'income' },
    { id: 'cat-loyer', name: 'Loyer perçu', nature: 'income' },
    { id: 'cat-alloc', name: 'Allocations', nature: 'income' },
    { id: 'cat-alim', name: 'Alimentation', nature: 'expense', tirelireId: 'env-alim' },
    // Deux sous-catégories (#899) : elles payent dans la tirelire de leur parente, et le Bilan les distingue.
    { id: 'cat-courses', name: 'Courses', nature: 'expense', parentId: 'cat-alim', tirelireId: 'env-alim' },
    { id: 'cat-marche', name: 'Marché', nature: 'expense', parentId: 'cat-alim', tirelireId: 'env-alim' },
    { id: 'cat-sante', name: 'Santé', nature: 'expense', tirelireId: 'env-sante' },
    { id: 'cat-enfants', name: 'Enfants', nature: 'expense', tirelireId: 'env-enfants' },
    // Celles que demande le classement du passé (#898), chacune liée à sa tirelire.
    { id: 'cat-carburant', name: 'Carburant', nature: 'expense', tirelireId: 'env-essence' },
    { id: 'cat-sorties', name: 'Sorties', nature: 'expense', tirelireId: 'env-divers' },
    { id: 'cat-vacances', name: 'Vacances', nature: 'expense', tirelireId: 'env-vac' },
    { id: 'cat-logement', name: 'Logement', nature: 'expense' },
    { id: 'cat-assurance', name: 'Assurances', nature: 'expense' },
    { id: 'cat-abos', name: 'Abonnements', nature: 'expense' },
    { id: 'cat-transfert', name: 'Virement interne', nature: 'expense' },
  );

  const monthly = (anchor: string) => ({ interval: 1, unit: 'month' as const, anchorDate: anchor });
  l.plannedFlows.push(
    {
      id: 'flow-salaire',
      name: 'Salaire',
      kind: 'income',
      amount: euros(3400),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-salaire' },
      periodicity: monthly('2026-01-28'),
      dateWindowDays: 3,
      amountTolerance: { pct: 10 },
      labelPattern: 'VIR(EMENT)? .*SALAIRE',
      variable: true,
      // Augmentation à la paie de novembre : le flux est clos et `flow-salaire-apres` prend la
      // suite (D23). Les revenus de septembre et d'octobre gardent le montant qui était le leur.
      activeTo: '2026-10-27',
    },
    {
      id: 'flow-salaire-apres',
      name: 'Salaire',
      kind: 'income',
      amount: euros(3550),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-salaire' },
      periodicity: monthly('2026-10-28'),
      dateWindowDays: 3,
      amountTolerance: { pct: 10 },
      labelPattern: 'VIR(EMENT)? .*SALAIRE',
      variable: true,
      activeFrom: '2026-10-28',
    },
    {
      id: 'flow-loyer',
      name: 'Loyer locatif',
      kind: 'income',
      amount: euros(700),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-loyer' },
      periodicity: monthly('2026-02-05'),
      dateWindowDays: 5,
      labelPattern: 'LOYER',
    },
    {
      id: 'flow-caf',
      name: 'Allocations',
      kind: 'income',
      amount: euros(100),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-alloc' },
      periodicity: monthly('2026-02-05'),
      dateWindowDays: 5,
      labelPattern: 'CAF',
    },
    {
      id: 'flow-credit',
      name: 'Crédit immobilier',
      kind: 'fixedCharge',
      amount: euros(-950),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-logement' },
      periodicity: monthly('2026-02-05'),
      dateWindowDays: 3,
      labelPattern: 'ECHEANCE PRET',
      // Dernière échéance le 5 décembre : à partir de janvier, 950 € cessent de partir. C'est le
      // changement le plus spectaculaire du jeu d'exemple, et il ne demande qu'une date.
      activeTo: '2026-12-05',
    },
    {
      id: 'flow-assur-hab',
      name: 'Assurance habitation',
      kind: 'fixedCharge',
      amount: euros(-45),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-assurance' },
      periodicity: monthly('2026-02-10'),
      dateWindowDays: 3,
      bufferTirelireId: 'env-auto',
    },
    {
      id: 'flow-internet',
      name: 'Internet et mobiles',
      kind: 'fixedCharge',
      amount: euros(-75),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-abos' },
      periodicity: monthly('2026-02-12'),
      dateWindowDays: 3,
    },
    {
      id: 'flow-electricite',
      name: 'Électricité',
      kind: 'fixedCharge',
      amount: euros(-150),
      accountId: 'acc-principal',
      action: { categoryId: 'cat-logement' },
      periodicity: monthly('2026-02-15'),
      dateWindowDays: 4,
      amountTolerance: { pct: 30 },
      variable: true,
    },
    {
      /*
       * L'ordre permanent vers le Livret A (D57, D60) : le seul flux dont le montant écrit n'est pas
       * une décision mais un constat — ce que la banque exécute. Il porte sa ventilation sur les
       * tirelires du livret (D24, D27, #395) : trois parts fixes et l'épargne de précaution, part
       * variable, qui prend le reste (300 € sur 600 €). La part de Vacances est enregistrée à 150 €
       * quand le budget lui en demande 200 : le plan signale aussi cet écart, au-delà du pas
       * d'arrondi ; la part variable, flottante, ne se compare pas (D60).
       * Il est volontairement **décalé** : la banque vire 600 €, le budget en demande 655 (les
       * dotations des quatre tirelires du livret : 100 + 50 + 5 de matelas + 200 + 300). Le plan affiche donc les
       * deux montants côte à côte et dit d'aller modifier l'ordre — c'est ce qu'on vient voir, et
       * cela ne se verrait pas sur un ordre déjà juste. L'écart grandit encore en janvier, quand
       * l'épargne de précaution reprend la mensualité du crédit (D51).
       *
       * La banque l'exécute chaque mois depuis janvier, le 28 août compris : ses opérations le
       * rapprochent. Ce que le budget demande n'en dépend pas (D96) ; seul ce qui reste à virer baisse,
       * à 90 € en septembre, le lissage de la taxe foncière compris.
       */
      id: 'flow-vir-livret',
      name: 'Virement Livret A',
      kind: 'transfer',
      amount: euros(-600),
      accountId: 'acc-principal',
      counterpartAccountId: 'acc-livret',
      periodicity: monthly('2026-01-28'),
      dateWindowDays: 5,
      labelPattern: 'TIRELIRE LIVRET A',
      amountTolerance: { pct: 20 },
      action: {
        allocation: [
          { tirelireId: 'env-tf', share: { kind: 'fixed', amount: euros(-100) } },
          { tirelireId: 'env-auto', share: { kind: 'fixed', amount: euros(-50) } },
          { tirelireId: 'env-vac', share: { kind: 'fixed', amount: euros(-150) } },
          { tirelireId: 'env-precaution', share: { kind: 'variable' } },
        ],
      },
    },
    {
      id: 'flow-tf',
      name: 'Taxe foncière (prélèvement)',
      kind: 'dueDate',
      amount: euros(-1200),
      accountId: 'acc-principal',
      action: { tirelireId: 'env-tf' },
      periodicity: { interval: 12, unit: 'month' as const, anchorDate: '2026-10-15' },
      dateWindowDays: 5,
      labelPattern: 'DGFIP|TAXE FONC',
    },
  );

  // Les automatismes (D23, #899) : ils classent les dépenses qui reviennent. Le rang est une clé triable (D31) ; aucun
  // ne retient l'opération d'un autre. L'assistant ne les propose pas : ils ne sont pas du budget (D93).
  const automatisme = (id: Id, rank: string, name: string, labelPattern: string, categoryId: Id) =>
    l.automations.push({ id, name, rank, selection: { labelPattern, accountId: 'acc-principal', amountMax: -1 }, action: { categoryId, state: 'reconcile' } });
  automatisme('auto-courses', '4', 'Courses', 'SUPERMARCHE|DRIVE COURSES', 'cat-courses');
  automatisme('auto-marche', '8', 'Marché', 'MARCHE FRUITS ET LEGUMES', 'cat-marche');
  automatisme('auto-carburant', 'g', 'Carburant', 'STATION SERVICE', 'cat-carburant');
  automatisme('auto-salle-de-sport', 'm', 'Salle de sport', 'SALLE DE SPORT', 'cat-abos');

  importerLesReleves(l);

  // Les opérations saisies : celles des comptes tiers (§10), et le virement vers la carte des enfants,
  // saisi avant que le relevé l'apporte (`op-vir-enfants-releve` le rapproche).
  l.operations.push(
    {
      id: 'op-dentiste',
      accountId: 'acc-marie',
      origin: 'manual',
      date: '2026-09-02',
      label: 'Dentiste (payé par Marie)',
      normalizedLabel: 'DENTISTE PAYE PAR MARIE',
      amount: euros(-80),
      state: 'locked',
    },
    {
      id: 'op-caf-marie',
      accountId: 'acc-marie',
      origin: 'manual',
      date: '2026-09-05',
      label: 'Allocations reçues sur le compte de Marie',
      normalizedLabel: 'ALLOCATIONS RECUES SUR LE COMPTE DE MARIE',
      amount: euros(100),
      state: 'locked',
    },
    {
      id: 'op-vir-enfants',
      accountId: 'acc-principal',
      origin: 'manual',
      date: '2026-08-28',
      label: 'VIR PERM TIRELIRE CARTE ENFANTS',
      normalizedLabel: 'VIR PERM TIRELIRE CARTE ENFANTS',
      amount: euros(-200),
      state: 'reconciled',
      transferAccountId: 'acc-enfants',
    },
    {
      id: 'op-enfants-1',
      accountId: 'acc-enfants',
      origin: 'manual',
      date: '2026-09-01',
      label: 'Fournitures scolaires',
      normalizedLabel: 'FOURNITURES SCOLAIRES',
      amount: euros(-146),
      state: 'locked',
    },
    {
      id: 'op-enfants-2',
      accountId: 'acc-enfants',
      origin: 'manual',
      date: '2026-09-04',
      label: 'Inscription judo',
      normalizedLabel: 'INSCRIPTION JUDO',
      amount: euros(-90),
      state: 'locked',
    },
  );
  l.subOperations.push(
    { id: 'al-dentiste', operationId: 'op-dentiste', categoryId: 'cat-sante', tirelireId: 'env-sante', share: { kind: 'fixed', amount: euros(-80) } },
    { id: 'al-caf-marie', operationId: 'op-caf-marie', categoryId: 'cat-alloc', share: { kind: 'fixed', amount: euros(100) } },
    { id: 'al-vir-enfants', operationId: 'op-vir-enfants', categoryId: 'cat-transfert', tirelireId: 'env-enfants', share: { kind: 'fixed', amount: euros(-200) } },
    { id: 'al-enfants-1', operationId: 'op-enfants-1', categoryId: 'cat-enfants', tirelireId: 'env-enfants', share: { kind: 'fixed', amount: euros(-146) } },
    { id: 'al-enfants-2', operationId: 'op-enfants-2', categoryId: 'cat-enfants', tirelireId: 'env-enfants', share: { kind: 'fixed', amount: euros(-90) } },
  );
  l.subOperations.push(...copiedVentilation(l.subOperations, 'op-vir-enfants', 'op-vir-enfants-releve'));

  /*
   * Le lissage décidé de la taxe foncière (principe 1.4, D88, #184). 900 € sont retenus pour 1 200 €
   * au 15 octobre, et la croisière de 100 € n'en réunit que 200 sur les deux périodes restantes : il
   * manquerait 100 €. Rien ne se lisse d'office ; l'exemple porte donc la réponse de l'utilisateur,
   * le lissage proposé et accepté tel quel — 50 € au 28 août, 50 € au 28 septembre —, qui donne ce
   * que donnait le rattrapage d'avant : 150 € demandés dans chacune des deux périodes, comme dans
   * l'analyse. La saisie ne change pas le compte : elle fait passer
   * chaque part du non affecté à la tirelire, à sa date (I2).
   */
  const lissage = 'Lissage — Taxe foncière';
  l.operations.push({
    id: 'op-lissage-tf',
    accountId: 'acc-principal',
    origin: 'manual',
    date: '2026-08-28',
    label: lissage,
    normalizedLabel: normalizeLabel(lissage),
    amount: 0,
    state: 'locked',
  });
  l.subOperations.push(
    { id: 'al-lissage-tf-1', operationId: 'op-lissage-tf', tirelireId: 'env-tf', share: { kind: 'fixed', amount: euros(50) }, date: '2026-08-28' },
    { id: 'al-lissage-tf-2', operationId: 'op-lissage-tf', tirelireId: 'env-tf', share: { kind: 'fixed', amount: euros(50) }, date: '2026-09-28' },
  );
  l.shortfallAnswers.push({ id: shortfallAnswerId('need-tf', '2026-10-15'), needId: 'need-tf', dueDate: '2026-10-15', operationId: 'op-lissage-tf' });

  return l;
}
