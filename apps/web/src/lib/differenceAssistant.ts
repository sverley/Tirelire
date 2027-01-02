/**
 * Ce que la validation de l'assistant va changer, dans les mots de l'utilisateur (#379, point 3) :
 * partie par partie, les ajouts, modifications et retraits de la différence que prépare le cœur
 * (#378), et les lignes que le projet a changées ailleurs pendant que l'assistant les changeait aussi.
 *
 * Ce qu'elle porte — chaque ligne, ses colonnes avant et après, les ordres touchés, les conflits et ce
 * qui en distingue les deux versions — vient du cœur (`differenceDeLAssistant`, #546) ; seules les
 * phrases sont ici. Sans Svelte ni navigateur : le résumé de l'assistant l'affiche.
 */
import {
  TABLES,
  automationLabel,
  labelInWords,
  differenceDeLAssistant,
  ordresTouches,
  type Automation,
  type AutomationAction,
  type AutomationSelection,
  type ClassementDOperation,
  type CleTableBudget,
  type ConflitBudget,
  type DatedRollover,
  type Designation,
  type DifferenceBudget,
  type Ledger,
  type LigneModele,
  type OperationReclassee,
  type OrdreTouche,
  type PartDeClassement,
  type PlaceRelative,
  type PlannedFlow,
} from '@tirelire/core';
import { NOMS_DES_REGLAGES, reportLisible } from './enMots';
import { money, shortDate } from './format';
import { commeSoldeInitial, soldeInitialLisible } from './soldeInitial';

/** Le nom de chaque partie, tel que l'assistant l'emploie. */
export const NOMS_DES_PARTIES: Record<CleTableBudget, string> = {
  accounts: 'Comptes',
  tirelires: 'Tirelires',
  needs: 'Besoins',
  categories: 'Catégories',
  plannedFlows: 'Flux prévus',
  automations: 'Automatismes',
};

/** Ce que dit chaque colonne, par propriété du modèle. */
const CHAMPS: Record<string, string> = {
  name: 'nom',
  kind: 'genre',
  bank: 'banque',
  accountNumber: 'numéro de compte',
  openingBalance: 'solde initial',
  openingBalances: 'déjà de côté',
  openingDate: 'date du solde initial',
  tracksSettlement: 'suivi du solde',
  settlementThreshold: 'seuil du solde',
  settlementDirection: 'sens du solde',
  activeFrom: 'début',
  activeTo: 'fin',
  placement: 'placement',
  rollover: 'report',
  tirelireId: 'tirelire',
  amount: 'montant',
  periodicity: 'rythme',
  monthlyAmount: 'montant par période',
  priority: 'priorité',
  parentId: 'catégorie parente',
  nature: 'nature',
  accountId: 'compte',
  counterpartAccountId: 'compte de destination',
  categoryId: 'catégorie',
  dateWindowDays: 'fenêtre de dates (± jours)',
  amountTolerance: 'tolérance de montant',
  labelPattern: 'motif de libellé',
  variable: 'montant variable',
  action: 'action',
  place: 'place',
  selection: 'opérations retenues',
  validFrom: 'début',
  validTo: 'fin',
  bufferTirelireId: 'matelas',
};

const MONTANTS = new Set(['amount', 'openingBalance', 'monthlyAmount', 'settlementThreshold', 'principalCushion', 'transferThreshold', 'orderRounding']);

/** Une valeur, lisible : un montant en euros, une date, un nom ; une valeur composée se dit « réglée ». */
function valeurLisible(prop: string, v: unknown, nommer: (prop: string, id: string) => string | undefined): string {
  // Le solde initial d'un compte peut ne pas être saisi (#535) : il se dit tel.
  if ((v === undefined || v === null) && (prop === 'openingBalance' || prop === 'openingDate')) return 'non saisi';
  // Le report, chacun avec sa date (#680, point 10) ; non déclaré, il est illimité.
  if (prop === 'rollover') return reportLisible(v as DatedRollover[] | null | undefined);
  if (v === undefined || v === null || v === '') return 'vide';
  if (MONTANTS.has(prop) && typeof v === 'number') return money(v);
  // Le solde initial d'une tirelire, par compte (#483, point 7) : chaque montant avec le nom de son compte.
  if (prop === 'openingBalances' && Array.isArray(v)) return soldeInitialLisible(commeSoldeInitial(v) ?? [], (id) => nommer('accountId', id));
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  // Une charge fixe et la tirelire dont le matelas la couvre (D98).
  if (prop === 'bufferTirelireId' && typeof v === 'string') return nommer('tirelireId', v) ?? v;
  if (typeof v === 'string' && prop.endsWith('Id')) return nommer(prop, v) ?? v;
  if (typeof v === 'object') return 'réglé';
  return String(v);
}

type Nommer = (prop: string, id: string) => string | undefined;

/** Rend le nom d'une ligne désignée — une tirelire, une catégorie, un compte —, même retirée, dans ce grand livre. */
export const nommerDans =
  (l: Ledger): Nommer =>
  (prop, id) =>
    (prop === 'tirelireId' ? l.tirelires : prop === 'categoryId' || prop === 'parentId' ? l.categories : l.accounts).find((x) => x.id === id)?.name;

/** Ce qu'un automatisme retient, en clair (#761). */
function selectionLisible(s: AutomationSelection, nommer: Nommer): string {
  const bornes = (min: string | undefined, max: string | undefined, de: string, a: string): string[] => (min || max ? [[min ? `${de} ${min}` : '', max ? `${a} ${max}` : ''].filter(Boolean).join(' ')] : []);
  const montant = (c: number | undefined) => (c === undefined ? undefined : money(c));
  const date = (d: string | undefined) => (d ? shortDate(d) : undefined);
  const libelle = labelInWords(s.labelPattern);
  const parts = [
    ...(libelle ? [libelle.text[0]!.toLowerCase() + libelle.text.slice(1)] : []),
    ...(s.accountId ? [`compte « ${nommer('accountId', s.accountId) ?? s.accountId} »`] : []),
    ...bornes(montant(s.amountMin), montant(s.amountMax), 'montant à partir de', s.amountMin === undefined ? 'montant jusqu’à' : 'jusqu’à'),
    ...bornes(date(s.dateFrom), date(s.dateTo), 'à partir du', 'jusqu’au'),
  ];
  return parts.join(', ') || 'toutes';
}

/** Les parts d'un classement, en clair : seule, une part ne dit pas ce qu'elle prend. */
function partsLisibles(parts: PartDeClassement[], nommer: Nommer): string {
  const dire = (p: PartDeClassement): string => {
    const quoi = [
      ...(p.categoryId ? [nommer('categoryId', p.categoryId) ?? p.categoryId] : []),
      ...(p.tirelireId ? [`tirelire ${nommer('tirelireId', p.tirelireId) ?? p.tirelireId}`] : []),
    ].join(' · ');
    const prise = p.share.kind === 'fixed' ? money(p.share.amount) : p.share.kind === 'percent' ? `${String(p.share.pct).replace('.', ',')} %` : parts.length > 1 ? 'le reste' : '';
    const dedans = p.parts?.length ? ` (${partsLisibles(p.parts, nommer)})` : '';
    return `${quoi || 'sans catégorie ni tirelire'}${prise ? ` : ${prise}` : ''}${dedans}`;
  };
  return parts.map(dire).join(' ; ');
}

/** Ce que pose un automatisme, en clair (#761). */
function actionLisible(a: AutomationAction, nommer: Nommer): string {
  const parts = a.allocation ?? (a.categoryId || a.tirelireId ? [{ ...(a.categoryId ? { categoryId: a.categoryId } : {}), ...(a.tirelireId ? { tirelireId: a.tirelireId } : {}), share: { kind: 'variable' as const } }] : []);
  const etat = { lock: 'verrouille', reconcile: 'classe automatiquement', none: 'ne change pas l’état', unlock: 'déverrouille' }[a.state ?? 'none'];
  return [parts.length ? partsLisibles(parts, nommer) : undefined, a.oneOff === undefined ? undefined : a.oneOff ? 'dépense exceptionnelle' : 'dépense ordinaire', a.userLabel === undefined ? undefined : `libellé « ${a.userLabel} »`, etat].filter(Boolean).join(', ');
}

/** La place d'un automatisme (#761) : son numéro, ou sa place par rapport à un autre quand le numéro ne change pas. */
const placeLisible = (p: number | PlaceRelative): string => (typeof p === 'number' ? String(p) : `${p.position === 'before' ? 'avant' : 'après'} « ${p.label} »`);

/** Une opération qu'un geste reclasse (#761, #802), à afficher : son classement avant et après, en clair. */
export interface OperationDite {
  id: string;
  date: string;
  libelle: string;
  montant: number;
  avant: string;
  apres: string;
}

const ETATS: Record<ClassementDOperation['state'], string> = { untreated: 'non traitée', reconciled: 'classée automatiquement', locked: 'verrouillée' };

/** Les opérations qu'un geste reclasse (`apercuDesOperations`, `removeAutomation`), dites. La marque se dit du mot de l'écran Opérations ; le libellé, s'il change (#1052). */
export function direReclassees(operations: OperationReclassee[], nommer: Nommer): OperationDite[] {
  const dire = (c: ClassementDOperation, libelle?: string) => [...(libelle === undefined ? [] : [`libellé « ${libelle} »`]), c.parts.length ? partsLisibles(c.parts, nommer) : 'sans catégorie ni tirelire', ...(c.oneOff ? ['dépense ponctuelle'] : []), ETATS[c.state]].join(', ');
  return operations.map((o) => ({ id: o.operationId, date: o.date, libelle: o.label, montant: o.amount, avant: dire(o.before, o.relabel?.before), apres: dire(o.after, o.relabel?.after) }));
}

/** Une ligne de la différence, à afficher. */
export interface LigneDite {
  texte: string;
  detail?: string;
}

export interface PartieDite {
  nom: string;
  ajouts: LigneDite[];
  modifications: LigneDite[];
  retraits: LigneDite[];
  /** Les lignes qui entrent retirées, telles que le fichier les dit (#409, point 5) : pas des ajouts. */
  entreesRetirees: LigneDite[];
}

export interface DifferenceDite {
  parties: PartieDite[];
  /**
   * Ce que les retraits font aux ordres enregistrés (#407, point 7) : une ligne par tirelire ou compte
   * retiré qu'un ordre enregistré désigne, qui nomme l'ordre et dit qu'il reste enregistré tel quel.
   */
  ordres: LigneDite[];
  reglages: LigneDite[];
  conflits: LigneDite[];
  vide: boolean;
}

/** Les phrases des ordres touchés (#407, point 7) : chacun reste enregistré tel quel. */
function direTouches(touches: OrdreTouche[], nommer: (prop: string, id: string) => string | undefined): LigneDite[] {
  const nom = (prop: string, id: string) => nommer(prop, id) ?? id;
  return touches.map(({ ordre: f, retrait, compte }) =>
    retrait.table === 'tirelires'
      ? {
          texte: `L’ordre permanent « ${f.name} » reste enregistré tel quel : la part de « ${nom('tirelireId', retrait.id)} » reste dans l’ordre, ce qu’elle vire restera sans tirelire sur « ${compte ? nom('accountId', compte) : ''} », et le Plan la signalera.`,
        }
      : {
          texte: `L’ordre permanent « ${f.name} » vers « ${nom('accountId', retrait.id)} » reste enregistré tel quel : il continue de virer chez votre banque tant que vous ne l’y supprimez pas, et le Plan le signalera comme plus demandé.`,
        },
  );
}

/**
 * Ce que la validation fait aux ordres enregistrés qu'elle laisse en place (#407, point 7) : pour
 * chaque tirelire ou compte que la différence retire et qu'un de ces ordres désigne, une ligne qui
 * nomme l'ordre et dit qu'il reste enregistré tel quel, et ce qui en découle (D21, D60, I10).
 * `ordres` : les ordres enregistrés — ceux que le projet porte — tels que l'assistant les montre, sans
 * ceux qu'il retire.
 */
export function direOrdresTouches(difference: DifferenceBudget, ordres: PlannedFlow[], nommer: (prop: string, id: string) => string | undefined): LigneDite[] {
  return direTouches(ordresTouches(difference, ordres), nommer);
}

/**
 * La différence et les conflits, dits. `nommer` rend le nom d'une ligne désignée (un compte, une
 * tirelire, une catégorie), pour qu'un lien se lise par son nom. `ordres` : les ordres enregistrés
 * que la validation laisse en place (`direOrdresTouches`). `designations` : ce qui désigne encore les
 * lignes retirées (`designationsDesRetraits`).
 */
export function direDifference(
  difference: DifferenceBudget,
  conflits: ConflitBudget[],
  nommer: (prop: string, id: string) => string | undefined,
  ordres: PlannedFlow[] = [],
  designations: Designation[] = [],
): DifferenceDite {
  const v = differenceDeLAssistant(difference, conflits, ordres, designations);
  /** Une valeur d'une ligne ; celles d'un automatisme se disent en clair (#761). */
  const valeur = (cle: CleTableBudget, prop: string, x: unknown): string =>
    cle === 'automations' && prop === 'selection' && x
      ? selectionLisible(x as AutomationSelection, nommer)
      : cle === 'automations' && prop === 'action' && x
        ? actionLisible(x as AutomationAction, nommer)
        : cle === 'automations' && prop === 'place' && x
          ? placeLisible(x as number | PlaceRelative)
          : valeurLisible(prop, x, nommer);
  const nomDe = (cle: CleTableBudget, l: LigneModele): string => {
    if (cle === 'automations') return `« ${automationLabel(l as unknown as Automation)} »`;
    const nom = typeof l['name'] === 'string' && l['name'] ? (l['name'] as string) : undefined;
    if (nom) return `« ${nom} »`;
    if (cle === 'needs' && typeof l['tirelireId'] === 'string') {
      const t = nommer('tirelireId', l['tirelireId'] as string);
      if (l['kind'] === 'buffer') return t ? `le matelas de « ${t} »` : 'un matelas';
      return t ? `le besoin de « ${t} »` : 'un besoin';
    }
    return `« ${l.id} »`;
  };

  // Ce qui désigne encore une ligne retirée, et que cela ne change pas (#718, point 6).
  const direDesignation = (d: Designation | undefined): { detail?: string } => {
    if (!d) return {};
    const compte = (n: number, mot: string) => (n ? [`${n} ${mot}${n > 1 ? 's' : ''}`] : []);
    const quoi = [...compte(d.operations, 'opération'), ...compte(d.automatismes, 'automatisme'), ...d.lignes.map((l) => nomDe(l.cle, l.ligne))];
    const pluriel = d.operations + d.automatismes + d.lignes.length > 1;
    const liste = quoi.length > 1 ? `${quoi.slice(0, -1).join(', ')} et ${quoi[quoi.length - 1]}` : quoi[0]!;
    return { detail: `${liste} s’y ${pluriel ? 'rapportent' : 'rapporte'} encore : cela ne change pas` };
  };

  const parties: PartieDite[] = v.parties.map(({ cle, ajouts, modifications, retraits, entreesRetirees, encoreDesignees }) => ({
    nom: NOMS_DES_PARTIES[cle],
    ajouts: ajouts.map((l) => ({ texte: nomDe(cle, l) })),
    modifications: modifications.map((m) => ({
      texte: nomDe(cle, m.avant['name'] !== m.apres['name'] ? m.apres : m.avant),
      detail: m.colonnes.map((c) => `${CHAMPS[c.prop] ?? c.prop} : ${valeur(cle, c.prop, c.avant)} → ${valeur(cle, c.prop, c.apres)}`).join(' ; '),
    })),
    retraits: retraits.map((l) => ({ texte: nomDe(cle, l), ...direDesignation(encoreDesignees.find((d) => d.id === l.id)) })),
    entreesRetirees: entreesRetirees.map((l) => ({
      texte: nomDe(cle, l),
      detail: 'tel que le fichier le dit, sans apparaître nulle part comme actif',
    })),
  }));
  const reglages = v.reglages.map((r) => ({
    texte: NOMS_DES_REGLAGES[r.cle] ?? r.cle,
    detail: `${valeurLisible(r.cle, r.avant, nommer)} → ${valeurLisible(r.cle, r.apres, nommer)}`,
  }));

  const dits = v.conflits.map((c) => {
    if (!c.cle) {
      const val = (l: LigneModele | null) => valeurLisible(c.id, l?.['value'], nommer);
      return {
        texte: NOMS_DES_REGLAGES[c.id] ?? c.id,
        detail: `retenu : ${val(c.retenue)} ; écarté : ${val(c.ecartee)}`,
      };
    }
    const cle = c.cle;
    const prop = (col: string) => TABLES[cle]!.columns.find((x) => x.col === col)?.prop ?? col;
    const ligne = (c.retenue ?? c.ecartee)!;
    // Ce qui distingue les deux versions vient du cœur ; chaque version se dit par ses valeurs, là où elle en a une.
    const decrire = (l: LigneModele | null, cote: 'kept' | 'discarded'): string => {
      if (!l) return 'retirée';
      const props = c.differences.columns.filter((x) => x[cote] !== null).map((x) => prop(x.column));
      return props.map((p) => `${CHAMPS[p] ?? p} ${valeur(cle, p, l[p])}`).join(', ') || 'identique';
    };
    return {
      texte: `${NOMS_DES_PARTIES[cle]} : ${nomDe(cle, ligne)}`,
      detail: `version de l’assistant retenue (${decrire(c.retenue, 'kept')}) ; version écartée (${decrire(c.ecartee, 'discarded')})`,
    };
  });
  return {
    parties,
    ordres: direTouches(v.ordres, nommer),
    reglages,
    conflits: dits,
    vide: v.vide,
  };
}
