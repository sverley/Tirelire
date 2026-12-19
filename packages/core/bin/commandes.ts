/**
 * La ligne de commande du cœur (#464) : ses commandes, rangées dans une seule table, `COMMANDES`.
 * L'aide en est produite (`aide`) : aucun autre fichier du dépôt ne donne la liste des commandes ni
 * leur usage (D78). Chaque commande nomme les fonctions exportées du cœur qu'elle fait (`fait`), par la
 * fonction elle-même : un test lit, de chaque fonction exportée, si une commande la fait.
 *
 * Les lectures ouvrent un fichier comme l'application l'ouvre (D58), ou l'exemple de l'application en
 * mémoire (D89), et rendent en JSON ce que le cœur calcule, à une date de lecture (D52) : la commande ne
 * calcule rien elle-même. Le fichier est lu sur la machine ; rien n'y est écrit, et rien ne sort de la
 * machine (I7).
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import {
  ALERT_CODES,
  LedgerStore,
  PROCESS_ALERT_CODES,
  accountBalance,
  alive,
  budgetPeriodContaining,
  computePlan,
  decrireProbleme,
  estDate,
  exampleLedger,
  gapsBetweenOtherAccounts,
  indexLedger,
  operationsToProcess,
  periodReadingDate,
  principalNetOut,
  readAlerts,
  readPeriods,
  remainingToTransfer,
  settlementBalance,
  tirelireBalance,
  tirelireRealPosition,
  todayISO,
  unallocated,
  verifierFichier,
  type AlertCode,
  type ISODate,
  type Ledger,
} from '../src/index.js';

/** Où la commande écrit, et d'où elle lit les chemins relatifs. */
export interface Io {
  /** Le dossier d'où la commande est appelée. */
  cwd: string;
  /** La sortie standard : le résultat. */
  sortie(texte: string): void;
  /** La sortie d'erreur : ce qui empêche le résultat, en français, au vouvoiement (D85). */
  erreur(texte: string): void;
}

/** Un argument d'une commande, tel que l'aide le montre. */
export interface Argument {
  /** Sa forme sur la ligne de commande. */
  forme: string;
  /** Ce qu'il dit. */
  dit: string;
}

/** Une commande de la table. */
export interface Commande {
  nom: string;
  /** Ce qu'elle rend. */
  rend: string;
  arguments: readonly Argument[];
  /** Ses codes de sortie, et ce que chacun dit. */
  sorties: Readonly<Record<number, string>>;
  /** Les fonctions exportées du cœur (`@tirelire/core`) qu'elle fait, par la fonction elle-même. */
  fait: readonly Function[];
  lancer(args: readonly string[], io: Io): Promise<number>;
}

/** Comment s'appelle la ligne de commande, depuis la racine d'un clone du dépôt. */
export const APPEL = 'pnpm --silent --dir packages/core run tirelire';

// ── Les arguments ─────────────────────────────────────────────────────────────────────────────

/** Une erreur d'appel : la commande sort avec le code 2, en la disant. */
class MalAppelee extends Error {}

const SOURCE: readonly Argument[] = [
  { forme: '<fichier.sqlite>', dit: 'le fichier que l’application exporte (Réglages, « Exporter le fichier SQLite ») ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' },
  { forme: '--exemple', dit: 'au lieu d’un fichier : l’exemple de l’application, inventé, lu en mémoire' },
];
const DATE: Argument = { forme: '--date AAAA-MM-JJ', dit: 'la date de lecture ; sans elle, le jour de la machine' };

/** Les options qu'une commande accepte : celles qui prennent une valeur, et `--exemple`. */
interface Lu {
  fichier?: string;
  exemple: boolean;
  options: Map<string, string>;
}

function lireArguments(args: readonly string[], avecValeur: readonly string[], sansFichier = false): Lu {
  const lu: Lu = { exemple: false, options: new Map() };
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--exemple' && !sansFichier) lu.exemple = true;
    else if (avecValeur.includes(a)) {
      const v = args[++i];
      if (v === undefined) throw new MalAppelee(`L’option ${a} attend une valeur.`);
      if (lu.options.has(a)) throw new MalAppelee(`L’option ${a} est donnée deux fois.`);
      lu.options.set(a, v);
    } else if (a.startsWith('--')) throw new MalAppelee(`Option inconnue : ${a}.`);
    else if (lu.fichier === undefined) lu.fichier = a;
    else throw new MalAppelee(`Un seul fichier se lit à la fois : ${a} est de trop.`);
  }
  if (sansFichier) {
    if (lu.fichier === undefined) throw new MalAppelee('Donnez le chemin du fichier à vérifier.');
  } else if (lu.exemple === (lu.fichier !== undefined)) {
    throw new MalAppelee('Donnez soit le chemin d’un fichier, soit --exemple.');
  }
  return lu;
}

function lireDate(lu: Lu, option: string, defaut: ISODate): ISODate {
  const v = lu.options.get(option);
  if (v === undefined) return defaut;
  if (!estDate(v)) throw new MalAppelee(`${option} attend une date AAAA-MM-JJ qui existe au calendrier : « ${v} » n’en est pas une.`);
  return v;
}

// ── Les données ───────────────────────────────────────────────────────────────────────────────

let sqlJs: Promise<SqlJsStatic> | undefined;
const SQL = () => (sqlJs ??= initSqlJs());

/** Les octets d'un fichier, ou `undefined` s'il ne se lit pas sur le disque (code 2, dit). */
async function lireOctets(chemin: string, io: Io): Promise<Uint8Array | undefined> {
  try {
    return new Uint8Array(await readFile(resolve(io.cwd, chemin)));
  } catch (err) {
    io.erreur(`Lecture impossible de ${chemin} : ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

/** Le verdict de `verifier-fichier` : ce qu'elle écrit, et son code de sortie. */
async function verdictDe(chemin: string, octets: Uint8Array): Promise<{ lignes: string[]; code: 0 | 1 }> {
  const verdict = await verifierFichier(octets, { sqlJs: await SQL() });
  if (verdict.ouvre) {
    const c = verdict.completion;
    const complete = [
      ...c.tables.map((t) => `table ${t} absente : ouverte vide`),
      ...c.colonnes.map((col) => `colonne ${col} absente : vide`),
      ...(c.horloges.length ? [`${c.horloges.length} ligne(s) sans horloge : datée(s) par l’instance qui ouvre`] : []),
      ...(c.comptePrincipal ? ['compte principal absent : il naît à son défaut'] : []),
    ];
    return { code: 0, lignes: [`${chemin} : s’ouvre.${complete.length ? ' Complété à l’ouverture :' : ' Rien à compléter.'}`, ...complete.map((l) => `  - ${l}`)] };
  }
  return {
    code: 1,
    lignes: [`${chemin} : refusé. ${verdict.problemes.length ? `${verdict.problemes.length} problème(s) :` : verdict.message}`, ...verdict.problemes.map((p) => `  - ${decrireProbleme(p)}`)],
  };
}

/** Ce qu'une lecture lit : le grand livre, et d'où il vient. */
type Source = { ledger: Ledger; source: { file: string } | { example: true } };

/**
 * Le grand livre d'un fichier, ouvert comme l'application l'ouvre (D58) — ce que l'ouverture complète
 * se complète en mémoire —, ou celui de l'exemple. Un fichier refusé : son verdict, code 1 ; illisible :
 * code 2.
 */
async function ouvrir(lu: Lu, io: Io): Promise<Source | number> {
  if (lu.exemple) return { ledger: exampleLedger(), source: { example: true } };
  const chemin = lu.fichier!;
  const octets = await lireOctets(chemin, io);
  if (!octets) return 2;
  const verdict = await verdictDe(chemin, octets);
  if (verdict.code !== 0) {
    for (const l of verdict.lignes) io.erreur(l);
    return verdict.code;
  }
  const store = await LedgerStore.create({ sqlJs: await SQL(), bytes: octets, verifier: true });
  try {
    return { ledger: store.load(), source: { file: chemin } };
  } finally {
    store.close();
  }
}

// ── Les noms ──────────────────────────────────────────────────────────────────────────────────

/**
 * Pose, à côté de chaque identifiant que rend une lecture, le nom que l'application lui montre, quand
 * il n'y est pas déjà : `accountId` → `accountName`, `fromAccountId` → `fromAccountName`, et de même
 * pour les tirelires, les besoins, les catégories et les flux ; pour une opération, son libellé
 * (`operationId` → `operationLabel`, `debitId` → `debitLabel`). Une liste d'identifiants porte, à côté,
 * la liste de leurs noms, de même longueur et dans le même ordre (`flowIds` → `flowNames`,
 * `operationIds` → `operationLabels`). Aucun calcul : une recherche par
 * identifiant, dans tout le grand livre, retirés compris.
 */
function nommer(valeur: unknown, ledger: Ledger): unknown {
  const noms = (rows: ReadonlyArray<{ id: string; name: string }>) => new Map(rows.map((r) => [r.id, r.name]));
  const tables: Array<{ motif: RegExp; noms: Map<string, string>; nom: string }> = [
    { motif: /^(.*)(accountId|AccountId)$/, noms: noms(ledger.accounts), nom: 'Name' },
    { motif: /^(.*)(tirelireId|TirelireId)$/, noms: noms(ledger.tirelires), nom: 'Name' },
    { motif: /^(.*)(needId|NeedId)$/, noms: new Map(ledger.needs.map((n) => [n.id, n.name ?? ledger.tirelires.find((t) => t.id === n.tirelireId)?.name ?? ''])), nom: 'Name' },
    { motif: /^(.*)(categoryId|CategoryId)$/, noms: noms(ledger.categories), nom: 'Name' },
    { motif: /^(.*)(flowId|FlowId)$/, noms: noms(ledger.plannedFlows), nom: 'Name' },
    { motif: /^(.*)(operationId|OperationId|debitId|creditId)$/, noms: new Map(ledger.operations.map((o) => [o.id, o.label])), nom: 'Label' },
  ];
  const parcourir = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(parcourir);
    if (typeof v !== 'object' || v === null) return v;
    const out: Record<string, unknown> = {};
    const o = v as Record<string, unknown>;
    for (const [k, x] of Object.entries(o)) {
      out[k] = parcourir(x);
      if (typeof x === 'string') {
        for (const t of tables) {
          const m = t.motif.exec(k);
          if (!m) continue;
          const cle = m[1]! + m[2]!.slice(0, -2) + t.nom;
          if (!(cle in o) && t.noms.has(x)) out[cle] = t.noms.get(x);
        }
      } else if (Array.isArray(x) && k.endsWith('Ids') && x.every((i) => typeof i === 'string')) {
        for (const t of tables) {
          const m = t.motif.exec(k.slice(0, -1));
          if (!m) continue;
          const cle = m[1]! + m[2]!.slice(0, -2) + t.nom + 's';
          if (!(cle in o) && x.some((i) => t.noms.has(i))) out[cle] = x.map((i) => t.noms.get(i) ?? null);
        }
      }
    }
    return out;
  };
  return parcourir(valeur);
}

// ── Les commandes ─────────────────────────────────────────────────────────────────────────────

const SORTIES_LECTURE = {
  0: 'le document JSON est rendu',
  1: 'le fichier est refusé : le verdict de verifier-fichier, sur la sortie d’erreur, et rien d’autre',
  2: 'la commande est mal appelée (une date mal formée comprise), ou le fichier ne se lit pas sur le disque',
} as const;

/** Les fonctions du cœur que fait toute lecture : ouvrir le fichier ou l'exemple, à une date de lecture. */
const OUVERTURE = [verifierFichier, decrireProbleme, LedgerStore, exampleLedger, estDate, todayISO] as const;

/** Une lecture : lit ses arguments, ouvre la source, et écrit le document JSON que `lire` compose. */
function lecture(options: readonly string[], lire: (source: Source, lu: Lu, today: ISODate) => Record<string, unknown>) {
  return async (args: readonly string[], io: Io): Promise<number> => {
    const lu = lireArguments(args, ['--date', ...options]);
    const today = lireDate(lu, '--date', todayISO());
    const source = await ouvrir(lu, io);
    if (typeof source === 'number') return source;
    const document = { readingDate: today, source: source.source, ...lire(source, lu, today) };
    io.sortie(JSON.stringify(nommer(document, source.ledger), null, 2));
    return 0;
  };
}

export const COMMANDES: readonly Commande[] = [
  {
    nom: 'verifier-fichier',
    rend:
      'en texte le verdict que l’application rendrait à l’ouverture du fichier (D58) : s’il s’ouvre, ce que l’ouverture complète, un complément par ligne ; s’il est refusé, chaque problème, nommé par sa table, sa ligne et sa colonne.',
    arguments: [{ forme: '<fichier.sqlite>', dit: 'le fichier à vérifier ; un chemin relatif se lit depuis le dossier d’où la commande est appelée' }],
    sorties: { 0: 'le fichier s’ouvre', 1: 'il est refusé', 2: 'la commande est mal appelée, ou le fichier ne se lit pas sur le disque' },
    fait: [verifierFichier, decrireProbleme],
    async lancer(args, io) {
      const lu = lireArguments(args, [], true);
      const octets = await lireOctets(lu.fichier!, io);
      if (!octets) return 2;
      const verdict = await verdictDe(lu.fichier!, octets);
      for (const l of verdict.lignes) io.sortie(l);
      return verdict.code;
    },
  },
  {
    nom: 'soldes',
    rend:
      'les soldes à la date de lecture, comme les écrans Comptes et Tirelires les montrent. « accounts » : chaque compte vivant ; pour un compte tiers (« third » vrai), « principalOwes », ce que le compte principal lui doit (négatif : ce qu’il doit au compte principal) ; pour les autres, « balance », le solde reconstruit, et « unallocated », le non affecté. « tirelires » : chaque tirelire vivante, son solde, « balance », et sa position réelle, « position », compte par compte.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, alive, indexLedger, accountBalance, unallocated, settlementBalance, tirelireBalance, tirelireRealPosition],
    lancer: lecture([], ({ ledger }, _lu, today) => {
      const idx = indexLedger(ledger);
      return {
        accounts: alive(ledger.accounts).map((a) =>
          a.tracksSettlement
            ? { accountId: a.id, accountName: a.name, kind: a.kind, third: true, principalOwes: settlementBalance(a, ledger, idx, today) }
            : { accountId: a.id, accountName: a.name, kind: a.kind, third: false, balance: accountBalance(a, ledger, today), unallocated: unallocated(a, ledger, idx, today) },
        ),
        tirelires: alive(ledger.tirelires).map((e) => ({
          tirelireId: e.id,
          tirelireName: e.name,
          balance: tirelireBalance(e, idx, today),
          position: tirelireRealPosition(e, idx, today),
        })),
      };
    }),
  },
  {
    nom: 'plan',
    rend:
      'le plan d’une période, comme l’écran Plan le lit : « period », la période qui contient la date demandée ; « planReadingDate », la date à laquelle elle est lue (la date de lecture dans la période qui la contient, son premier jour ailleurs, D52) ; « plan », le plan que le cœur calcule ; « principalNetOut », le total net à sortir du compte principal ; « remainingToTransfer », pour chaque virement et chaque tirelire qu’il dote, ce qu’il reste à virer (« amount » nul et « status » nul : rien à virer sur la période) ; « gapsBetweenOtherAccounts », les écarts entre deux comptes hors du compte principal.',
    arguments: [...SOURCE, DATE, { forme: '--periode AAAA-MM-JJ', dit: 'une date de la période à lire ; sans elle, la date de lecture' }],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, budgetPeriodContaining, periodReadingDate, computePlan, principalNetOut, remainingToTransfer, gapsBetweenOtherAccounts],
    lancer: lecture(['--periode'], ({ ledger }, lu, today) => {
      const period = budgetPeriodContaining(lireDate(lu, '--periode', today), ledger.settings.periodStartDay);
      const planReadingDate = periodReadingDate(period, today);
      const plan = computePlan(ledger, planReadingDate, today);
      return {
        period,
        planReadingDate,
        plan,
        principalNetOut: principalNetOut(plan),
        remainingToTransfer: plan.transfers.flatMap((t) =>
          t.breakdown.map((b) => {
            const reste = remainingToTransfer(t, b.tirelireId);
            return { accountId: t.accountId, accountName: t.accountName, tirelireId: b.tirelireId, tirelireName: b.tirelireName, amount: reste?.amount ?? null, status: reste?.status ?? null };
          }),
        ),
        gapsBetweenOtherAccounts: gapsBetweenOtherAccounts(ledger, plan),
      };
    }),
  },
  {
    nom: 'alertes',
    rend:
      'les alertes que le cœur rend pour une lecture (#463), chacune telle qu’il la rend — son code, ses identifiants et ses noms, ses montants, ses dates, son message —, dans « alerts » ; « periods », les périodes lues.',
    arguments: [
      ...SOURCE,
      DATE,
      { forme: '--depuis AAAA-MM-JJ', dit: 'une date de la première période lue ; sans elle, la période qui contient la date de lecture' },
      { forme: '--periodes N', dit: 'le nombre de périodes lues, consécutives ; 1 par défaut' },
      { forme: '--genres code,code', dit: `seulement ces genres d’alerte, parmi : ${ALERT_CODES.join(', ')} ; sans elle, tous` },
    ],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readPeriods, readAlerts],
    lancer: lecture(['--depuis', '--periodes', '--genres'], ({ ledger }, lu, today) => {
      const brut = lu.options.get('--periodes');
      if (brut !== undefined && !/^[1-9]\d*$/.test(brut)) throw new MalAppelee(`--periodes attend un nombre entier de périodes, au moins 1 : « ${brut} » n’en est pas un.`);
      const genres = lu.options.get('--genres')?.split(',').map((g) => g.trim());
      const inconnus = (genres ?? []).filter((g) => !(ALERT_CODES as readonly string[]).includes(g));
      if (inconnus.length) throw new MalAppelee(`Genre d’alerte inconnu : ${inconnus.join(', ')}. Les genres sont : ${ALERT_CODES.join(', ')}.`);
      const reading = { today, from: lireDate(lu, '--depuis', today), ...(brut ? { count: Number(brut) } : {}) };
      return { periods: readPeriods(ledger, reading), alerts: readAlerts(ledger, reading, genres as AlertCode[] | undefined) };
    }),
  },
  {
    nom: 'operations',
    rend:
      'la liste que l’écran Opérations montre sous son filtre par défaut, « Non traitées », sans recherche ni période, dans son ordre, dans « operations » : pour chacune, sa date, son libellé, son compte, son montant et son état, et ce qui la met dans la liste — « untreated », non traitée ; « matchProposals », les reprises proposées (le flux et l’occurrence) ; « transferPairs », les paires de virement interne dont elle est un côté ; « transferToOrder », l’ordre permanent qu’elle peut devenir.',
    arguments: [...SOURCE, DATE],
    sorties: SORTIES_LECTURE,
    fait: [...OUVERTURE, readAlerts, operationsToProcess],
    lancer: lecture([], ({ ledger }, _lu, today) => ({
      operations: operationsToProcess(ledger, readAlerts(ledger, { today }, PROCESS_ALERT_CODES)).map(({ operation: o, ...pourquoi }) => ({
        operationId: o.id,
        date: o.date,
        label: o.label,
        accountId: o.accountId,
        amount: o.amount,
        state: o.state,
        ...pourquoi,
      })),
    })),
  },
];

// ── L'aide, et le lancement ───────────────────────────────────────────────────────────────────

/** La ligne d'appel d'une commande : le fichier ou l'exemple, l'un ou l'autre ; les options entre crochets. */
function synopsis(args: readonly Argument[]): string {
  const formes = args.map((a) => a.forme);
  const source = formes.includes('<fichier.sqlite>') && formes.includes('--exemple');
  return formes
    .filter((f) => !(source && f === '--exemple'))
    .map((f) => (source && f === '<fichier.sqlite>' ? '(<fichier.sqlite> | --exemple)' : f.startsWith('--') ? `[${f}]` : f))
    .join(' ');
}

/** L'aide, produite de la table : chaque commande, ce qu'elle rend, ses arguments et ses codes de sortie. */
export function aide(commandes: readonly Commande[] = COMMANDES): string {
  const lignes = [
    'La ligne de commande de Tirelire lit un fichier sur la machine, ou l’exemple de l’application, et rend ce que le cœur calcule. Elle n’écrit rien dans le fichier, et rien ne sort de la machine.',
    '',
    `Appel, depuis la racine d’un clone du dépôt : ${APPEL} <commande> [arguments]`,
    `Cette aide : ${APPEL} aide`,
    '',
    'Les lectures rendent un document JSON sur la sortie standard : les montants en centimes entiers signés, les dates en AAAA-MM-JJ ; chaque compte, tirelire, besoin, catégorie, flux et opération porte son identifiant et, à côté, le nom que l’application lui montre (pour une opération, son libellé). « readingDate » : la date de lecture. Les erreurs vont sur la sortie d’erreur.',
    '',
    'Les commandes :',
  ];
  for (const c of commandes) {
    lignes.push('', `${c.nom} ${synopsis(c.arguments)}`.trimEnd(), `  Rend ${c.rend}`);
    if (c.arguments.length) lignes.push('  Arguments :', ...c.arguments.map((a) => `    ${a.forme} : ${a.dit}`));
    lignes.push('  Codes de sortie :', ...Object.entries(c.sorties).map(([code, dit]) => `    ${code} : ${dit}`));
  }
  return lignes.join('\n');
}

/**
 * Lance la commande que nomment les arguments, et rend son code de sortie. Sans commande, ou pour
 * l'aide (`aide`, `--help`, `-h`) : l'aide, code 0 ; une commande inconnue : l'aide, code 2.
 */
export async function executer(args: readonly string[], io: Io, commandes: readonly Commande[] = COMMANDES): Promise<number> {
  const [nom, ...reste] = args;
  if (nom === undefined || nom === 'aide' || nom === '--help' || nom === '-h') {
    io.sortie(aide(commandes));
    return 0;
  }
  const commande = commandes.find((c) => c.nom === nom);
  if (!commande) {
    io.erreur(`Commande inconnue : ${nom}.\n`);
    io.erreur(aide(commandes));
    return 2;
  }
  try {
    return await commande.lancer(reste, io);
  } catch (err) {
    if (!(err instanceof MalAppelee)) throw err;
    io.erreur(`${err.message} L’aide : ${APPEL} aide`);
    return 2;
  }
}
