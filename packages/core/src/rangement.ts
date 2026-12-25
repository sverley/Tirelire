/**
 * Garder ce que cette version ne comprend pas (D100, C8, #43).
 *
 * Une ligne voyage **à plat** : sa table d'origine et toutes ses colonnes, connues ou non. Dans le fichier, elle est
 * **rangée** : ses colonnes portent ce que cette version comprend, et `extra` le reste — une colonne inconnue ; une
 * colonne JSON connue qui porte un champ inconnu, entière et telle que reçue ; une valeur gardée dont le nom est
 * devenu connu, mais qui ne passe pas la vérification. À plat, `extra` l'emporte donc sur la colonne. Rien ici ne
 * nomme une table ni une colonne : une version qui en ajoute n'a rien à y changer.
 */
import { estObjet, problemeDeForme, referencesDe, type Description } from './formes.js';
import { EXTRA_COLUMN, HLC_COLUMN, rowProblem, valueProblem, type ColumnDef, type TableDef } from './schema.js';

type Valeur = string | number | null;
type Valeurs = Record<string, Valeur>;

/** Une ligne rangée : ce que cette version comprend, et ce qu'elle garde. */
export interface Rangee {
  cols: Valeurs;
  extra: Valeurs;
}

/** Une valeur gardée dont le nom est connu et qui ne passe pas la vérification. */
export interface Gardee {
  colonne: string;
  message: string;
}

/** Deux valeurs JSON disent-elles la même chose, ordre des champs mis à part ? */
export function memeJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => memeJson(x, b[i]));
  if (!estObjet(a) || !estObjet(b)) return false;
  const cles = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined);
  const ka = cles(a);
  return ka.length === cles(b).length && ka.every((k) => Object.hasOwn(b, k) && memeJson(a[k], b[k]));
}

/** Les champs qu'une forme connaît dans cet objet ; `undefined` si elle les admet tous, ou ne le reconnaît pas. */
function champsConnus(v: Record<string, unknown>, d: Description) {
  if (d.genre === 'objet') return d.ouvert ? undefined : d.champs;
  if (d.genre !== 'choix') return undefined;
  const cas = v[d.cle];
  return typeof cas === 'string' && Object.hasOwn(d.cas, cas) ? { ...d.cas[cas]!, [d.cle]: undefined } : undefined;
}

const champsDe = (v: Record<string, unknown>, d: Description) => (d.genre === 'objet' ? d.champs : (champsConnus(v, d) ?? {}));

/** Une valeur JSON sans les champs que cette version ne connaît pas ; la même, si elle les connaît tous. */
export function elaguer(v: unknown, d: Description): unknown {
  if (d.genre === 'liste') {
    if (!Array.isArray(v)) return v;
    const out = v.map((x) => elaguer(x, d.de));
    return out.some((x, i) => x !== v[i]) ? out : v;
  }
  if (!estObjet(v) || d.genre === 'valeur') return v;
  if (d.genre === 'table') {
    const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, elaguer(x, d.de)]));
    return Object.keys(v).some((k) => out[k] !== v[k]) ? out : v;
  }
  const connus = champsConnus(v, d);
  const champs = champsDe(v, d);
  let change = false;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (connus && !Object.hasOwn(connus, k)) {
      change = true;
      continue;
    }
    const desc = Object.hasOwn(champs, k) ? champs[k]?.desc : undefined;
    out[k] = desc ? elaguer(x, desc) : x;
    if (out[k] !== x) change = true;
  }
  return change ? out : v;
}

/** Les champs inconnus d'un objet que le geste retire, s'ils peuvent rester seuls ; rien sinon : l'objet entier s'en va. */
function resteInconnu(ancien: unknown, d: Description): Record<string, unknown> | undefined {
  if (d.genre !== 'objet' || d.ouvert || !estObjet(ancien) || problemeDeForme('', {}, d)) return undefined;
  const inconnus = Object.entries(ancien).filter(([k]) => !Object.hasOwn(d.champs, k));
  return inconnus.length ? Object.fromEntries(inconnus) : undefined;
}

/**
 * `nouveau`, écrit par cette version, avec les champs inconnus que portait `ancien`. Un élément de liste est conservé
 * quand il désigne les mêmes lignes : parmi plusieurs qui désignent les mêmes, un élément inchangé se retrouve d'abord
 * lui-même, et les autres se suivent dans l'ordre. Un élément qui n'en désigne aucune l'est s'il est inchangé.
 */
export function fusionner(ancien: unknown, nouveau: unknown, d: Description): unknown {
  if (d.genre === 'liste') {
    if (!Array.isArray(ancien) || !Array.isArray(nouveau)) return nouveau;
    const designe = (e: unknown) => {
      const refs = referencesDe('', e, d.de).map((r) => [r.chemin, r.table, r.id].join('\u0000'));
      return refs.length ? refs.sort().join('\u0001') : undefined;
    };
    const libres: Array<{ e: unknown; cle: string | undefined }> = ancien.map((e: unknown) => ({ e, cle: designe(e) }));
    const cles = nouveau.map(designe);
    const prendre = (trouve: (x: { e: unknown; cle: string | undefined }) => boolean) => {
      const i = libres.findIndex(trouve);
      return i < 0 ? undefined : libres.splice(i, 1)[0];
    };
    const inchanges = nouveau.map((n, k) => prendre((x) => x.cle === cles[k] && memeJson(elaguer(x.e, d.de), n)));
    return nouveau.map((n, k) => {
      const garde = inchanges[k] ?? (cles[k] === undefined ? undefined : prendre((x) => x.cle === cles[k]));
      return garde ? fusionner(garde.e, n, d.de) : n;
    });
  }
  if (d.genre === 'valeur' || !estObjet(ancien) || !estObjet(nouveau)) return nouveau;
  const out: Record<string, unknown> = {};
  if (d.genre === 'table') {
    for (const [k, x] of Object.entries(nouveau)) out[k] = Object.hasOwn(ancien, k) ? fusionner(ancien[k], x, d.de) : x;
    return out;
  }
  const connus = champsConnus(ancien, d);
  const champs = champsDe(ancien, d);
  for (const [k, x] of Object.entries(nouveau)) {
    const desc = Object.hasOwn(champs, k) ? champs[k]?.desc : undefined;
    out[k] = desc && ancien[k] !== undefined ? fusionner(ancien[k], x, desc) : x;
  }
  for (const [k, x] of Object.entries(ancien)) {
    if (nouveau[k] !== undefined) continue;
    if (connus && !Object.hasOwn(connus, k)) out[k] = x;
    else if (Object.hasOwn(champs, k) && champs[k]) {
      const reste = resteInconnu(x, champs[k]!.desc);
      if (reste) out[k] = reste;
    }
  }
  return out;
}

const lireJson = (v: Valeur | undefined): unknown => {
  if (typeof v !== 'string') return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return undefined;
  }
};

/** Ce que cette version comprend d'une valeur, et si elle en laisse quelque chose. */
function comprise(col: ColumnDef, v: Valeur): { val: Valeur; reste: boolean } {
  const lue = col.shape ? lireJson(v) : undefined;
  if (lue === undefined) return { val: v, reste: false };
  const connue = elaguer(lue, col.shape!);
  if (connue === lue) return { val: v, reste: false };
  // Un objet facultatif dont rien n'est compris vaut vide.
  const rien = !col.required && estObjet(connue) && !Object.keys(connue).length;
  return { val: rien ? null : JSON.stringify(connue), reste: true };
}

/** Range une ligne à plat, sans rien vérifier : `rowProblem` juge ensuite ses colonnes. */
export function ranger(t: TableDef | undefined, plat: Valeurs): Rangee {
  const connues = new Map((t?.columns ?? [{ prop: 'value', col: 'value', type: 'text' } as ColumnDef]).map((c) => [c.col, c]));
  const out: Rangee = { cols: {}, extra: {} };
  for (const [k, v] of Object.entries(plat)) {
    const col = connues.get(k);
    if (!col) {
      if (v !== null) out.extra[k] = v;
      continue;
    }
    const { val, reste } = comprise(col, v);
    out.cols[k] = val;
    if (reste) out.extra[k] = v;
  }
  return out;
}

/** La ligne garde-t-elle, sous un nom connu, autre chose que ce que sa colonne en dit ? */
export function aRelire(t: TableDef, { cols, extra }: Rangee): boolean {
  return t.columns.some((c) => extra[c.col] !== undefined && comprise(c, extra[c.col]!).val !== (cols[c.col] ?? null));
}

/** La ligne telle qu'elle voyage : ses colonnes, et ce qu'elle garde. */
export function aPlat({ cols, extra }: Rangee): Valeurs {
  return { ...cols, ...extra };
}

/** L'`extra` d'une ligne, tel que le fichier le garde : vide quand il n'y a rien à garder. */
export function ecrireExtra(extra: Valeurs): string | null {
  return Object.keys(extra).length ? JSON.stringify(extra) : null;
}

/** L'`extra` ou les `data` d'une ligne du fichier, ou ce qui ne va pas dans ce que le fichier porte. */
export function lireExtra(brut: unknown): { valeurs: Valeurs; probleme?: undefined } | { valeurs?: undefined; probleme: string } {
  if (brut === null || brut === undefined || brut === '') return { valeurs: {} };
  const v = typeof brut === 'string' ? lireJson(brut) : undefined;
  if (!estObjet(v)) return { probleme: 'n’est pas un objet JSON.' };
  for (const [k, x] of Object.entries(v)) {
    if (k === 'id' || k === HLC_COLUMN || k === EXTRA_COLUMN) return { probleme: `porte « ${k} », qui a sa propre colonne.` };
    if (x !== null && typeof x !== 'string' && typeof x !== 'number') return { probleme: `porte « ${k} », dont la valeur n’est ni un texte, ni un nombre.` };
  }
  return { valeurs: v as Valeurs };
}

/**
 * Remet à leur place les valeurs gardées dont cette version connaît le nom (D100). Celle qui ne passe pas la
 * vérification — sa valeur, une ligne qu'elle désigne et qui manque (`absente`), une règle de la ligne — reste où
 * elle est, et la ligne garde ce que sa colonne portait. Ni l'horloge ni la valeur à plat de la ligne ne changent.
 */
export function relire(t: TableDef, id: string, { cols, extra }: Rangee, absente: (table: string, id: string) => boolean): Rangee & { gardees: Gardee[] } {
  const connues = t.columns.filter((c) => c.col !== 'id' && Object.hasOwn(extra, c.col));
  const gardees: Gardee[] = [];
  const garder = (c: ColumnDef, message: string) => void gardees.push({ colonne: c.col, message });
  const placees = new Map<ColumnDef, { val: Valeur; reste: boolean }>();
  for (const c of connues) {
    const lue = comprise(c, extra[c.col]!);
    const refs = c.ref && lue.val !== null ? [{ chemin: `${t.name}.${c.col}`, table: c.ref, id: String(lue.val) }] : c.shape ? referencesDe(`${t.name}.${c.col}`, lireJson(lue.val), c.shape) : [];
    const perdue = refs.find((r) => absente(r.table, r.id));
    const pb = valueProblem(t, c, lue.val) ?? (perdue && `${perdue.chemin} désigne « ${perdue.id} », absent de la table ${perdue.table}.`);
    if (pb) garder(c, pb);
    else placees.set(c, lue);
  }
  const avec = (choisies: Iterable<ColumnDef>): Valeurs => ({ ...cols, ...Object.fromEntries([...choisies].map((c) => [c.col, placees.get(c)!.val])) });
  if (rowProblem(t, id, avec(placees.keys())) && !rowProblem(t, id, cols)) {
    // Une règle lie plusieurs colonnes : chacune reprend sa place si la ligne tient avec elle.
    const tenues: ColumnDef[] = [];
    for (const c of [...placees.keys()]) {
      const pb = rowProblem(t, id, avec([...tenues, c]));
      if (!pb) tenues.push(c);
      else {
        garder(c, pb);
        placees.delete(c);
      }
    }
  }
  const reste: Valeurs = { ...extra };
  for (const [c, { reste: garde }] of placees) if (!garde) delete reste[c.col];
  return { cols: avec(placees.keys()), extra: reste, gardees };
}

/**
 * La ligne à plat qu'écrit cette version, à partir de celle que le fichier tient : ce qui n'est pas changé reste tel
 * quel, une valeur gardée comprise ; une colonne JSON changée garde ses champs inconnus (`fusionner`) ; une colonne
 * inconnue se garde.
 */
export function reecrire(t: TableDef, avant: Rangee, nouvelles: Valeurs): Valeurs {
  const out: Valeurs = { ...avant.extra };
  for (const c of t.columns) {
    if (c.col === 'id') continue;
    const [ancienne, nouvelle] = [avant.cols[c.col] ?? null, nouvelles[c.col] ?? null];
    const gardee = avant.extra[c.col];
    if (ancienne === nouvelle || (c.type === 'json' && ancienne !== null && nouvelle !== null && memeJson(lireJson(ancienne), lireJson(nouvelle)))) {
      out[c.col] = gardee ?? ancienne;
      continue;
    }
    out[c.col] = nouvelle;
    if (gardee === undefined || !c.shape) continue;
    const entiere = nouvelle === null ? resteInconnu(lireJson(gardee), c.shape) : fusionner(lireJson(gardee), lireJson(nouvelle), c.shape);
    out[c.col] = entiere === undefined ? null : JSON.stringify(entiere);
  }
  return out;
}
