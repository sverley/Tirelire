/**
 * La vérification d'un fichier que l'utilisateur ouvre — une restauration, un fichier fabriqué hors
 * de l'application (D58, #198). Une fonction du cœur, la même à l'ouverture et dans la commande qui
 * sert qui fabrique un fichier (la commande `verifier-fichier`, `bin/commandes.ts`).
 *
 * Un fichier s'ouvre ou il est refusé : rien n'avertit seulement (principe 4, I10). Ce qui se complète
 * est ce que l'application pose d'elle-même pour ses propres lignes — une table absente vaut une table
 * vide, une colonne facultative absente vaut vide, un réglage absent prend sa valeur par défaut, le
 * compte principal absent naît (D40), une ligne sans horloge reçoit une horloge de l'instance qui
 * ouvre, un fichier sans identité de jeu en reçoit une (D100). Tout le reste refuse, en nommant la table, la ligne et la colonne.
 *
 * Ce qui se vérifie ligne par ligne est `rowProblem` et `settingProblem`, les mêmes qu'à l'écriture et
 * à la réception. Ce qui lie plusieurs lignes — un identifiant répété, une référence vers une ligne
 * absente, deux parts variables dans une même ventilation (D27), une sous-opération rangée sous une
 * autre opération que la sienne ou dans un cycle (D88), une catégorie parente d'elle-même — ne se voit
 * qu'au fichier entier, et se vérifie ici.
 */
import type { Database } from 'sql.js';
import { estUnReglage, referencesDe, settingProblem, type Description } from './formes.js';
import { parseTimestamp } from './hlc.js';
import { estIdentiteDeJeu } from './ids.js';
import { DEFAULT_MAIN_ACCOUNT, MAIN_ACCOUNT_ID } from './model.js';
import { lireExtra, ranger, relire, type Rangee } from './rangement.js';
import { DATASET_ID_KEY, EXTRA_COLUMN, EXTRA_ROWS_TABLE, FORMAT_MIN_KEY, HLC_COLUMN, META_KEYS, rowProblem, tableByName, TABLES, type TableDef } from './schema.js';

/** Un problème du fichier : la table, la ligne et la colonne quand il en a, et ce qui ne va pas. */
export interface Probleme {
  table: string;
  id?: string;
  colonne?: string;
  message: string;
}

/** Une ligne lue, telle qu'elle s'écrira dans le fichier ouvert ; `hlc` vide si elle est à dater. */
export interface LigneLue {
  id: string;
  hlc: string;
  v: Record<string, string | number | null>;
  /** Ce que cette version ne comprend pas de la ligne (`extra`, D100) ; absent, rien. */
  extra?: Record<string, string | number | null>;
}

/** Une ligne d'une table, un réglage ou une clé de `meta` que cette version ne comprend pas (`extra_rows`, D100). */
export interface LigneInconnue {
  table: string;
  id: string;
  hlc: string;
  data: Record<string, string | number | null>;
}

/** Ce que l'ouverture complète : rien pour un fichier que l'application a écrit (#198, point 7). */
export interface Completion {
  /** Tables du format absentes du fichier, ouvertes vides. */
  tables: string[];
  /** Colonnes facultatives absentes, `table.colonne`, ouvertes vides. */
  colonnes: string[];
  /** Lignes sans horloge, `table` et identifiant, datées par l'instance qui ouvre. */
  horloges: Array<{ table: string; id: string }>;
  /** Le compte principal manquait : il naît à son défaut (D40). */
  comptePrincipal: boolean;
  /** L'identité du jeu manquait : elle se tire à l'ouverture (D100). */
  identite: boolean;
}

export interface Lecture {
  problemes: Probleme[];
  /** Les mêmes, sans ceux qui lient les lignes entre elles : un échange à venir peut combler ceux-là. */
  horsLiens: Probleme[];
  /** Les lignes de chaque table du format, par nom SQL ; les réglages sous `settings`. */
  lignes: Map<string, LigneLue[]>;
  completion: Completion;
  /** L'identité du jeu que porte le fichier (D100) ; absente, l'ouverture la tire. */
  identite?: string;
  /** Les clés de `meta` que cette version connaît, hors du format, de ses versions et de l'identité. */
  meta: Map<string, string | null>;
  /** Ce qui se garde à part, sans être compris (D100, #43). */
  inconnues: LigneInconnue[];
  /** Les valeurs gardées dont cette version connaît le nom et qui ne passent pas la vérification : elles restent gardées (D100). */
  gardees: Probleme[];
}

const SETTINGS = 'settings';
const META = 'meta';

/** Un format que la vérification sait lire : celui de cette version, ou celui de la précédente (`version-precedente.ts`). */
export interface FormatLu {
  tables: readonly TableDef[];
  /** Les clés de `meta`. */
  meta: readonly string[];
  /** Garde-t-il ce qu'une version plus récente a écrit (`extra`, `extra_rows`, D100) ? */
  gardes: boolean;
}

const formatDIci = (): FormatLu => ({ tables: Object.values(TABLES), meta: META_KEYS, gardes: true });

/** Les colonnes que le format connaît pour une table, horloge comprise. */
function colonnesDuFormat(nom: string, { tables, gardes }: FormatLu): string[] {
  const fin = gardes ? [EXTRA_COLUMN, HLC_COLUMN] : [HLC_COLUMN];
  if (nom === SETTINGS) return ['key', 'value', ...fin];
  if (nom === META) return ['key', 'value'];
  if (nom === EXTRA_ROWS_TABLE) return gardes ? ['table', 'id', 'data', HLC_COLUMN] : [];
  const t = tables.find((x) => x.name === nom);
  return t ? [...t.columns.map((c) => c.col), ...fin] : [];
}

/** La valeur d'une horloge lue : vide si absente, un problème si elle ne se lit pas. */
function horloge(v: unknown): { hlc: string } | { message: string } {
  if (v === null || v === undefined || v === '') return { hlc: '' };
  if (typeof v !== 'string') return { message: `${HLC_COLUMN} vaut « ${String(v)} », qui n’est pas une horloge.` };
  try {
    parseTimestamp(v);
    return { hlc: v };
  } catch {
    return { message: `${HLC_COLUMN} vaut « ${v} », qui n’est pas une horloge (AAAAAAAAAAAAA:CCCC:appareil).` };
  }
}

/** La ligne du compte principal est-elle exactement celle qui naît avec toute base (D40) ? */
function estComptePrincipalParDefaut(v: Record<string, string | number | null>): boolean {
  const t = TABLES['accounts']!;
  const defaut = DEFAULT_MAIN_ACCOUNT as unknown as Record<string, unknown>;
  return t.columns.every((c) => c.col === 'id' || (v[c.col] ?? null) === (defaut[c.prop] ?? null));
}

type Scalaire = string | number | null;
const scalaire = (x: unknown): x is Scalaire => x === null || typeof x === 'string' || typeof x === 'number';
const guillemets = (nom: string) => `"${nom.replace(/"/g, '""')}"`;

/** Une ligne lue du fichier : chaque colonne par son nom. */
function* lignesDe(db: Database, table: string): Generator<Record<string, unknown>> {
  const stmt = db.prepare(`SELECT * FROM ${guillemets(table)}`);
  try {
    const noms = stmt.getColumnNames();
    while (stmt.step()) {
      const r = stmt.get();
      yield Object.fromEntries(noms.map((n, i) => [n, r[i]]));
    }
  } finally {
    stmt.free();
  }
}

/**
 * Lit une base déjà reconnue comme un dépôt Tirelire que cette version sait lire (marqueur et versions, D30, D100),
 * et dit tout ce qui ne va pas, dans l'ordre : les tables et les colonnes, puis chaque table du format ligne
 * par ligne, puis les réglages, puis ce qui lie les lignes entre elles. Rien n'est écrit.
 *
 * `plusRecent` : le fichier vient d'une version plus récente. Un nom inconnu — table, colonne, réglage, clé de
 * `meta`, champ JSON — s'y garde alors au lieu de le faire refuser (D58, D100). Ce que le fichier garde déjà
 * (`extra`, `extra_rows`) reprend sa place quand cette version en connaît le nom ; ce qui ne passe pas la
 * vérification reste gardé, et se dit (`gardees`).
 *
 * `format` : celui du fichier, quand ce n'est pas celui de cette version ; la lecture rend alors ses tables à lui.
 */
export function lireBase(db: Database, { plusRecent = false, format = formatDIci() }: { plusRecent?: boolean; format?: FormatLu } = {}): Lecture {
  const problemes: Probleme[] = [];
  const gardees: Probleme[] = [];
  const inconnues: LigneInconnue[] = [];
  const lignes = new Map<string, LigneLue[]>();
  const completion: Completion = { tables: [], colonnes: [], horloges: [], comptePrincipal: false, identite: false };

  // Les tables et leurs colonnes.
  const presentes = (db.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name`)[0]?.values ?? []).map(
    (r) => r[0] as string,
  );
  const colonnesPresentes = new Map<string, Set<string>>();
  for (const nom of presentes) {
    const connues = colonnesDuFormat(nom, format);
    const cols = (db.exec(`PRAGMA table_info(${guillemets(nom)})`)[0]?.values ?? []).map((r) => r[1] as string);
    if (!connues.length) {
      if (plusRecent && cols.includes('id')) lireInconnues(db, nom, inconnues, problemes, completion);
      else problemes.push({ table: nom, message: `La table « ${nom} » n’est pas du format.` });
      continue;
    }
    colonnesPresentes.set(nom, new Set(cols));
    if (plusRecent && nom !== META && nom !== EXTRA_ROWS_TABLE) continue;
    for (const col of cols) if (!connues.includes(col)) problemes.push({ table: nom, colonne: col, message: `La colonne « ${nom}.${col} » n’est pas du format.` });
  }

  const lue = colonnesPresentes.has(META) ? (db.exec(`SELECT key, value FROM ${META}`)[0]?.values ?? []) : [];
  const meta = new Map<string, string | null>();
  for (const [k, value] of lue) {
    const cle = String(k);
    if (format.meta.includes(cle)) {
      if (!['format', 'format_version', FORMAT_MIN_KEY, DATASET_ID_KEY].includes(cle)) meta.set(cle, value as string | null);
    } else if (plusRecent && scalaire(value)) inconnues.push({ table: META, id: cle, hlc: '', data: { value } });
    else problemes.push({ table: META, id: cle, message: `meta « ${cle} » n’est pas du format : meta ne porte que ${format.meta.slice(0, -1).join(', ')} et ${format.meta.at(-1)}.` });
  }

  // L'identité du jeu (D100) : absente ou vide, elle se complète ; présente, elle a sa forme.
  const identites = !format.gardes ? [] : lue.filter((r) => r[0] === DATASET_ID_KEY).map((r) => r[1]);
  const identite = identites[0] ?? '';
  if (identites.length > 1) problemes.push({ table: META, id: DATASET_ID_KEY, colonne: 'key', message: `meta « ${DATASET_ID_KEY} » se répète.` });
  else if (identite === '') completion.identite = format.gardes;
  else if (!estIdentiteDeJeu(identite))
    problemes.push({ table: META, id: DATASET_ID_KEY, colonne: 'value', message: `meta « ${DATASET_ID_KEY} » vaut « ${String(identite)} », qui n’est pas l’identité d’un jeu de données : un UUID v4 en minuscules.` });

  // Chaque table du format, ligne par ligne.
  for (const t of format.tables) {
    const presentesIci = colonnesPresentes.get(t.name);
    const lues: LigneLue[] = [];
    lignes.set(t.name, lues);
    if (!presentesIci) {
      completion.tables.push(t.name);
      continue;
    }
    for (const c of t.columns) if (!presentesIci.has(c.col) && !c.required) completion.colonnes.push(`${t.name}.${c.col}`);
    lireTable(db, t, plusRecent, lues, problemes, completion);
  }

  // Les réglages.
  const reglages: LigneLue[] = [];
  lignes.set(SETTINGS, reglages);
  if (!colonnesPresentes.has(SETTINGS)) completion.tables.push(SETTINGS);
  else {
    const vues = new Set<string>();
    for (const { key, value = null, [HLC_COLUMN]: h, [EXTRA_COLUMN]: brut, ...autres } of lignesDe(db, SETTINGS)) {
      const id = typeof key === 'string' ? key : String(key);
      const inconnu = plusRecent && typeof key === 'string' && !!key && key !== 'siteId' && !estUnReglage(key);
      const pb = inconnu ? undefined : settingProblem(key, value);
      if (pb) problemes.push({ table: SETTINGS, id, colonne: 'value', message: pb });
      if (vues.has(id)) problemes.push({ table: SETTINGS, id, colonne: 'key', message: `settings « ${id} » se répète.` });
      vues.add(id);
      const extra = extraDe(SETTINGS, id, autres, brut, problemes);
      const lu = horloge(h);
      if ('message' in lu) problemes.push({ table: SETTINGS, id, colonne: HLC_COLUMN, message: `settings « ${id} » : ${lu.message}` });
      else {
        if (!lu.hlc) completion.horloges.push({ table: SETTINGS, id });
        const v = { value: value as Scalaire };
        if (inconnu) inconnues.push({ table: SETTINGS, id, hlc: lu.hlc, data: { ...v, ...extra } });
        else reglages.push({ id, hlc: lu.hlc, v, ...(Object.keys(extra).length ? { extra } : {}) });
      }
    }
  }

  // Ce que le fichier garde déjà.
  if (colonnesPresentes.has(EXTRA_ROWS_TABLE)) {
    for (const { table, id, data, [HLC_COLUMN]: h } of lignesDe(db, EXTRA_ROWS_TABLE)) {
      const ou = { table: EXTRA_ROWS_TABLE, ...(typeof id === 'string' && id ? { id } : {}) };
      if (typeof table !== 'string' || !table || typeof id !== 'string' || !id) {
        problemes.push({ ...ou, colonne: typeof table === 'string' && table ? 'id' : 'table', message: `${EXTRA_ROWS_TABLE} : la table et l’identifiant de la ligne sont obligatoires, et ce sont des textes.` });
        continue;
      }
      const x = lireExtra(data);
      const lu = horloge(h);
      if (x.probleme !== undefined) problemes.push({ ...ou, colonne: 'data', message: `${EXTRA_ROWS_TABLE}.data ${x.probleme}` });
      else if ('message' in lu) problemes.push({ ...ou, colonne: HLC_COLUMN, message: `${EXTRA_ROWS_TABLE}.${lu.message}` });
      else if (table === EXTRA_ROWS_TABLE || (table === SETTINGS && id === 'siteId') || (table === META && ['format', 'format_version', FORMAT_MIN_KEY, DATASET_ID_KEY].includes(id)))
        problemes.push({ ...ou, colonne: 'table', message: `${EXTRA_ROWS_TABLE} porte « ${id} » de la table ${table}, qui ne s’y garde pas.` });
      else if (inconnues.some((l) => l.table === table && l.id === id) || lignes.get(table)?.some((l) => l.id === id) || (table === META && meta.has(id)))
        problemes.push({ ...ou, colonne: 'id', message: `${EXTRA_ROWS_TABLE} porte « ${id} » de la table ${table}, que le fichier porte déjà.` });
      else {
        if (!lu.hlc && table !== META) completion.horloges.push({ table, id });
        inconnues.push({ table, id, hlc: table === META ? '' : lu.hlc, data: x.valeurs });
      }
    }
  }
  if (format.gardes) replacer(lignes, meta, inconnues, gardees);

  // Le compte principal naît s'il manque (D40).
  if (!lignes.get('accounts')!.some((l) => l.id === MAIN_ACCOUNT_ID)) completion.comptePrincipal = true;

  const horsLiens = [...problemes];
  verifierLiens(lignes, problemes, format.tables);
  return { problemes, horsLiens, lignes, completion, meta, inconnues, gardees, ...(estIdentiteDeJeu(identite) ? { identite } : {}) };
}

/** Ce qu'une ligne garde : les colonnes `autres`, inconnues, et son `extra`. */
function extraDe(table: string, id: string, autres: Record<string, unknown>, brut: unknown, problemes: Probleme[]): Record<string, Scalaire> {
  const out: Record<string, Scalaire> = {};
  for (const [k, x] of Object.entries(autres)) {
    if (!scalaire(x)) problemes.push({ table, id, colonne: k, message: `${table}.${k} porte une valeur qui n’est ni un texte ni un nombre.` });
    else if (x !== null) out[k] = x;
  }
  const lu = lireExtra(brut);
  if (lu.probleme !== undefined) problemes.push({ table, id, colonne: EXTRA_COLUMN, message: `${table}.${EXTRA_COLUMN} ${lu.probleme}` });
  return { ...out, ...lu.valeurs };
}

/** Les lignes d'une table que cette version ne connaît pas : elles se gardent telles quelles. */
function lireInconnues(db: Database, table: string, inconnues: LigneInconnue[], problemes: Probleme[], completion: Completion): void {
  const vues = new Set<string>();
  for (const { id, [HLC_COLUMN]: h, [EXTRA_COLUMN]: brut, ...autres } of lignesDe(db, table)) {
    const lu = horloge(h);
    if (typeof id !== 'string' || !id) problemes.push({ table, colonne: 'id', message: `${table}.id est obligatoire, et c’est un texte.` });
    else if (vues.has(id)) problemes.push({ table, id, colonne: 'id', message: `L’identifiant « ${id} » se répète dans la table ${table}.` });
    else if ('message' in lu) problemes.push({ table, id, colonne: HLC_COLUMN, message: `${table}.${lu.message}` });
    else {
      vues.add(id);
      if (!lu.hlc) completion.horloges.push({ table, id });
      inconnues.push({ table, id, hlc: lu.hlc, data: extraDe(table, id, autres, brut, problemes) });
    }
  }
}

/**
 * Met à leur place les lignes et les valeurs gardées dont cette version connaît le nom (D100). Une ligne qui ne passe
 * pas la vérification, ou qui désigne une ligne absente, reste gardée ; une valeur, de même.
 */
function replacer(lignes: Map<string, LigneLue[]>, meta: Map<string, string | null>, inconnues: LigneInconnue[], gardees: Probleme[]): void {
  const lisibles: Array<{ l: LigneInconnue; t: TableDef; r: Rangee }> = [];
  const restent: LigneInconnue[] = [];
  const garder = (l: LigneInconnue, message: string) => {
    gardees.push({ table: l.table, id: l.id, message });
    restent.push(l);
  };
  for (const l of inconnues) {
    const t = tableByName(l.table);
    if (t) {
      const r = ranger(t, l.data);
      const pb = rowProblem(t, l.id, r.cols);
      if (pb) gardees.push({ table: l.table, id: l.id, ...colonneDe(t, pb), message: pb }), restent.push(l);
      else lisibles.push({ l, t, r });
    } else if (l.table === SETTINGS && estUnReglage(l.id)) {
      const { value = null, ...extra } = l.data;
      const pb = settingProblem(l.id, value);
      if (pb) garder(l, pb);
      else lignes.get(SETTINGS)!.push({ id: l.id, hlc: l.hlc, v: { value }, ...(Object.keys(extra).length ? { extra } : {}) });
    } else if (l.table === META && META_KEYS.includes(l.id)) meta.set(l.id, l.data['value'] === null || l.data['value'] === undefined ? null : String(l.data['value']));
    else restent.push(l);
  }
  const ids = new Map([...lignes].map(([nom, l]) => [nom, new Set(l.map((x) => x.id))]));
  ids.get('accounts')!.add(MAIN_ACCOUNT_ID); // il naît s'il manque (D40)
  for (const { l } of lisibles) ids.get(l.table)!.add(l.id);
  // Une ligne qui reste gardée peut en laisser une autre sans celle qu'elle désigne.
  for (let avant = -1; avant !== lisibles.length; ) {
    avant = lisibles.length;
    for (const x of [...lisibles]) {
      const pb = lienPerdu(x.t, x.r.cols, ids);
      if (!pb) continue;
      lisibles.splice(lisibles.indexOf(x), 1);
      ids.get(x.l.table)!.delete(x.l.id);
      gardees.push({ table: x.l.table, id: x.l.id, ...pb });
      restent.push(x.l);
    }
  }
  for (const { l, r } of lisibles) lignes.get(l.table)!.push({ id: l.id, hlc: l.hlc, v: r.cols, ...(Object.keys(r.extra).length ? { extra: r.extra } : {}) });
  inconnues.splice(0, inconnues.length, ...restent);

  for (const t of Object.values(TABLES))
    for (const l of lignes.get(t.name)!) {
      if (!l.extra || !t.columns.some((c) => Object.hasOwn(l.extra!, c.col))) continue;
      const r = relire(t, l.id, { cols: l.v, extra: l.extra }, (table, id) => !ids.get(table)?.has(id));
      l.v = r.cols;
      l.extra = r.extra;
      for (const g of r.gardees) gardees.push({ table: t.name, id: l.id, ...g });
    }
}

/** La première colonne de la ligne qui désigne une ligne absente. */
function lienPerdu(t: TableDef, v: Record<string, Scalaire>, ids: Map<string, Set<string>>): { colonne: string; message: string } | undefined {
  for (const c of t.columns) {
    const x = v[c.col] ?? null;
    if (x === null) continue;
    let refs = c.ref ? [{ chemin: `${t.name}.${c.col}`, table: c.ref, id: String(x) }] : [];
    if (c.shape && typeof x === 'string') refs = referencesDe(`${t.name}.${c.col}`, JSON.parse(x), c.shape);
    const perdue = refs.find((r) => !ids.get(r.table)?.has(r.id));
    if (perdue) return { colonne: c.col, message: `${perdue.chemin} désigne « ${perdue.id} », absent de la table ${perdue.table}.` };
  }
  return undefined;
}

function lireTable(db: Database, t: TableDef, plusRecent: boolean, lues: LigneLue[], problemes: Probleme[], completion: Completion): void {
  const connues = new Set(t.columns.map((c) => c.col));
  const ids = new Set<string>();
  for (const ligne of lignesDe(db, t.name)) {
    const { id: brut, [HLC_COLUMN]: h, [EXTRA_COLUMN]: extra, ...reste } = ligne;
    const id = typeof brut === 'string' ? brut : brut === null || brut === undefined ? '' : String(brut);
    let v: Record<string, Scalaire> = {};
    for (const c of t.columns) if (c.col !== 'id') v[c.col] = (reste[c.col] as Scalaire) ?? null;
    const nombre = problemes.length;
    if (typeof brut !== 'string' || !brut) problemes.push({ table: t.name, ...(id ? { id } : {}), colonne: 'id', message: `${t.name}.id est obligatoire, et c’est un texte.` });
    else if (ids.has(id)) problemes.push({ table: t.name, id, colonne: 'id', message: `L’identifiant « ${id} » se répète dans la table ${t.name}.` });
    ids.add(id);
    // D'une version plus récente, un champ JSON inconnu se garde ; ici, il fait refuser.
    let garde: Record<string, Scalaire> = {};
    if (plusRecent) ({ cols: v, extra: garde } = ranger(t, v));
    const pb = rowProblem(t, id || '?', v);
    if (pb) problemes.push({ table: t.name, ...(id ? { id } : {}), ...colonneDe(t, pb), message: pb });
    const inconnues = plusRecent ? Object.fromEntries(Object.entries(reste).filter(([k]) => !connues.has(k))) : {};
    garde = { ...garde, ...extraDe(t.name, id, inconnues, extra, problemes) };
    const lu = horloge(h);
    if ('message' in lu) problemes.push({ table: t.name, ...(id ? { id } : {}), colonne: HLC_COLUMN, message: `${t.name}.${lu.message}` });
    const hlc = 'hlc' in lu ? lu.hlc : '';
    const rien = !Object.keys(garde).length;
    lues.push({ id, hlc, v, ...(rien ? {} : { extra: garde }) });
    if (problemes.length > nombre) continue;
    // Le compte principal resté à son défaut garde l'horloge vide de celui qui naît avec toute
    // base : il cède devant tout compte principal renseigné (D40).
    if (!hlc && !(t.name === 'accounts' && id === MAIN_ACCOUNT_ID && rien && estComptePrincipalParDefaut(v))) completion.horloges.push({ table: t.name, id });
  }
}

/** La colonne que nomme un message de `rowProblem`, `table.colonne`. */
function colonneDe(t: TableDef, message: string): { colonne?: string } {
  const m = new RegExp(`^${t.name}\\.(\\w+)`).exec(message);
  return m ? { colonne: m[1]! } : {};
}

/** Ce qui lie les lignes entre elles : références, ventilations, niveaux (D27, D88). */
export function verifierLiens(lignes: Map<string, LigneLue[]>, problemes: Probleme[], tables: readonly TableDef[] = Object.values(TABLES)): void {
  const ids = new Map<string, Set<string>>();
  for (const [nom, l] of lignes) ids.set(nom, new Set(l.map((x) => x.id)));
  ids.get('accounts')!.add(MAIN_ACCOUNT_ID); // il naît s'il manque (D40)

  for (const t of tables) {
    for (const c of t.columns) {
      if (c.shape) referencesJson(t.name, c.col, c.shape, lignes.get(t.name)!, ids, problemes);
      if (!c.ref) continue;
      const cible = ids.get(c.ref)!;
      for (const l of lignes.get(t.name)!) {
        const x = l.v[c.col];
        if (x !== null && x !== undefined && !cible.has(String(x)))
          problemes.push({ table: t.name, id: l.id, colonne: c.col, message: `${t.name}.${c.col} désigne « ${String(x)} », absent de la table ${c.ref}.` });
      }
    }
  }

  // Une seule part variable par ventilation (D27) : parmi les sous-opérations vivantes d'un même niveau.
  const subs = lignes.get('sub_operations')!;
  const parId = new Map(subs.map((s) => [s.id, s]));
  const variables = new Map<string, number>();
  for (const s of subs) {
    if (s.v['deleted_at'] !== null) continue;
    let share: { kind?: unknown } = {};
    try {
      share = JSON.parse(String(s.v['share']));
    } catch {
      /* déjà dit ligne par ligne */
    }
    if (share.kind !== 'variable') continue;
    const niveau = `${String(s.v['operation_id'])}\u0000${String(s.v['parent_id'] ?? '')}`;
    const n = (variables.get(niveau) ?? 0) + 1;
    variables.set(niveau, n);
    if (n === 2) {
      const ou = s.v['parent_id'] ? `la sous-opération « ${String(s.v['parent_id'])} »` : `l’opération « ${String(s.v['operation_id'])} »`;
      problemes.push({ table: 'sub_operations', id: s.id, colonne: 'share', message: `sub_operations.share : une deuxième part variable dans la ventilation de ${ou} — une seule est permise (D27).` });
    }
  }

  // Une sous-opération est rangée sous un niveau de sa propre opération, sans cycle (D88).
  for (const s of subs) {
    const parent = s.v['parent_id'];
    if (parent === null) continue;
    const p = parId.get(String(parent));
    if (p && p.v['operation_id'] !== s.v['operation_id'])
      problemes.push({ table: 'sub_operations', id: s.id, colonne: 'parent_id', message: `sub_operations.parent_id désigne « ${String(parent)} », qui appartient à une autre opération.` });
  }
  cycles('sub_operations', subs, problemes);
  cycles('categories', lignes.get('categories')!, problemes);
}

/**
 * Les identifiants d'une colonne JSON (le placement d'une tirelire, la sélection et l'action d'un
 * automatisme, la table des comptes d'un profil d'import) : chacun désigne une ligne présente du
 * fichier, comme une colonne (#198, points 2 et 10).
 */
function referencesJson(table: string, col: string, shape: Description, lues: LigneLue[], ids: Map<string, Set<string>>, problemes: Probleme[]): void {
  for (const l of lues) {
    const brut = l.v[col];
    if (typeof brut !== 'string') continue;
    let valeur: unknown;
    try {
      valeur = JSON.parse(brut);
    } catch {
      continue; // déjà dit ligne par ligne
    }
    for (const r of referencesDe(`${table}.${col}`, valeur, shape))
      if (!ids.get(r.table)?.has(r.id)) problemes.push({ table, id: l.id, colonne: col, message: `${r.chemin} désigne « ${r.id} », absent de la table ${r.table}.` });
  }
}

/** Une ligne qui se contient elle-même, de parent en parent. */
function cycles(table: string, lues: LigneLue[], problemes: Probleme[]): void {
  const parent = new Map(lues.map((l) => [l.id, l.v['parent_id'] === null || l.v['parent_id'] === undefined ? undefined : String(l.v['parent_id'])]));
  for (const l of lues) {
    const vus = new Set<string>([l.id]);
    let p = parent.get(l.id);
    while (p !== undefined && parent.has(p)) {
      if (vus.has(p)) {
        if (p === l.id) problemes.push({ table, id: l.id, colonne: 'parent_id', message: `${table}.parent_id : la ligne « ${l.id} » se contient elle-même, de parent en parent.` });
        break;
      }
      vus.add(p);
      p = parent.get(p);
    }
  }
}

/** Un problème, en une phrase qui nomme la table, la ligne et la colonne. */
export function decrireProbleme(p: Probleme): string {
  const ou = [`table ${p.table}`, ...(p.id ? [`ligne « ${p.id} »`] : []), ...(p.colonne ? [`colonne ${p.colonne}`] : [])].join(', ');
  return `${ou} : ${p.message}`;
}

/** Le refus d'un fichier : le premier problème, et combien d'autres il y a (#198, point 3). */
export function messageDeRefus(problemes: Probleme[]): string {
  const autres = problemes.length - 1;
  const suite = autres === 0 ? '' : autres === 1 ? ' Il y a 1 autre problème.' : ` Il y a ${autres} autres problèmes.`;
  return `Ce fichier Tirelire ne s’ouvre pas, il ne respecte pas le format — ${decrireProbleme(problemes[0]!)}${suite}`;
}
