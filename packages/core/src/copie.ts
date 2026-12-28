/**
 * La copie d'avant (#924, `docs/synchronisation.md`) : ce que chaque appareil d'un groupe garde, à côté du fichier, des lignes qu'un
 * assistant a changées, pour pouvoir y revenir (`retour.ts`), et ce qu'une réception dit de ce qu'un assistant a changé.
 *
 * Une ligne est une ligne du fichier, un réglage, ou une ventilation entière (`LineKey`). La copie en garde des versions, chacune à
 * l'horloge qui la date. Deux copies se fondent en réunissant leurs versions, puis se rangent d'après la ligne du fichier : deux
 * appareils qui ont échangé gardent la même, dans n'importe quel ordre.
 *
 * - Une version est d'un assistant si l'horloge qui la date, ou celle qu'elle vaut (`as`), est à lui ; toute autre est de confiance.
 * - Quand la version du fichier est d'un assistant, la copie garde la plus récente version de confiance d'avant, et toutes celles
 *   d'assistants qui l'ont suivie. L'horloge vide est celle d'une ligne que personne n'avait écrite.
 * - D'une version d'assistant qu'un appareil a récrite, il ne reste que l'horloge.
 * - Une version s'oublie 90 jours après celle qui l'a remplacée.
 */
import { sha256 } from '@noble/hashes/sha2';
import { enc, toBase64Url } from './chiffrement.js';
import { parseTimestamp } from './hlc.js';
import { checkRow, isDeleted, lastHlcOf, lineOf, PARTS_TABLE, sameValues } from './lignes.js';
import { clockOwners, isTrustedDevice, KIND_ASSISTANT, KIND_DEVICE, memberList, type ClockOwner } from './membres.js';
import { MAIN_ACCOUNT_ID } from './model.js';
import { CLE_COPIE, CLE_RELAIS_COPIES } from './sauvegarde.js';
import { EXTRA_ROWS_TABLE } from './schema.js';
import { siteOf, type LedgerStore, type LineKey, type ReceiveWitness, type RowState, type SqlValue } from './store.js';

/** Une part d'une ventilation, dans une version de celle-ci. */
export interface PartValue {
  id: string;
  v: Record<string, SqlValue>;
}

/** Ce que vaut une ligne : ses colonnes à plat ; une ventilation, ses parts vivantes ; `null`, une ligne qui n'existait pas. */
export type LineValue = Record<string, SqlValue> | PartValue[] | null;

/** Une version gardée, telle qu'elle voyage dans `avant`. */
export interface KeptVersion {
  t: string;
  id: string;
  /** D'une ventilation, son niveau : la part qui la contient, ou `null`. */
  level?: string | null;
  /** L'horloge qui date cette version ; vide, celle d'avant toute écriture. */
  hlc: string;
  /** Absent : la version du fichier, ou une version dont il ne reste que l'horloge. */
  v?: LineValue;
  /** L'horloge qu'elle vaut, d'une écriture qu'un appareil a faite à la suite d'un assistant : la fusion, ou un retour à la version de celui-ci. */
  as?: string;
  /** Un retour l'a défaite. */
  undone?: true;
}

export type Version = Pick<KeptVersion, 'v' | 'as' | 'undone'>;
type Versions = Map<string, Version>;
/** Par `keyOf`, les versions gardées d'une ligne, par horloge. */
export type Copy = Map<string, Versions>;

/** Combien de jours une version remplacée se garde. */
export const KEPT_DAYS = 90;
const KEPT_MS = KEPT_DAYS * 24 * 60 * 60 * 1000;

export const keyOf = ({ t, id, level }: LineKey): string => JSON.stringify([t, id, level]);
export const lineAt = (key: string): LineKey => {
  const [t, id, level] = JSON.parse(key) as [string, string, string | null];
  return { t, id, level };
};

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Des colonnes à plat, dans un ordre fixe et sans les vides : la même ligne s'écrit partout de même. */
const columns = (v: Record<string, SqlValue>): Record<string, SqlValue> => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).sort(([a], [b]) => compare(a, b)));
const partsValue = (parts: readonly Pick<RowState, 'id' | 'v'>[]): PartValue[] => parts.map(({ id, v }) => ({ id, v: columns(v) })).sort((a, b) => compare(a.id, b.id));

export function sameValue(a: LineValue, b: LineValue): boolean {
  if (a === null || b === null) return a === b;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x.id === b[i]!.id && sameValues(x.v, b[i]!.v));
  return sameValues(a, b);
}

/** Cette valeur est-elle celle d'une ligne vivante ? */
export const isLiving = (v: LineValue): boolean => (Array.isArray(v) ? v.length > 0 : v !== null && !isDeleted({ v }));

/** La version que tient le fichier ; rien si la ligne n'y est pas. */
export function currentVersion(store: LedgerStore, { t, id, level }: LineKey): { hlc: string; v: LineValue } | undefined {
  if (t === PARTS_TABLE) {
    const parts = store.division(id, level);
    return parts.length ? { hlc: lastHlcOf(parts), v: partsValue(parts.filter((row) => !isDeleted(row))) } : undefined;
  }
  const row = store.rowState(t, id);
  return row && { hlc: row.hlc, v: columns(row.v) };
}

// ── Fondre et ranger ──────────────────────────────────────────────────────────────────────────

/** Ajoute une version : ce que les deux savent, et, si elles se contredisent, un choix fixe. */
function add(versions: Versions, hlc: string, x: Version): void {
  const y = versions.get(hlc);
  if (!y) return void versions.set(hlc, x);
  const choose = <T>(a: T | undefined, b: T | undefined) => (a === undefined ? b : b === undefined ? a : compare(JSON.stringify(a), JSON.stringify(b)) >= 0 ? a : b);
  const [v, as] = [choose(x.v, y.v), choose(x.as, y.as)];
  versions.set(hlc, { ...(v !== undefined ? { v } : {}), ...(as !== undefined ? { as } : {}), ...(x.undone || y.undone ? { undone: true } : {}) });
}

function versionsOf(copy: Copy, key: string): Versions {
  let versions = copy.get(key);
  if (!versions) copy.set(key, (versions = new Map()));
  return versions;
}

/** L'horloge que vaut une version : la sienne, ou celle qu'elle remplace (`as`). */
export function worth(versions: Versions | undefined, hlc: string): string {
  let h = hlc;
  for (let n = 0; n < 100; n++) {
    const as = versions?.get(h)?.as;
    if (as === undefined) break;
    h = as;
  }
  return h;
}

/** À quel assistant est une horloge ; rien si elle est de confiance. */
export type AssistantOf = (hlc: string) => ClockOwner | undefined;
export function assistantOf(store: LedgerStore): AssistantOf {
  const owner = clockOwners(memberList(store));
  return (hlc) => {
    const a = hlc ? owner(siteOf(hlc)) : undefined;
    return a?.kind === KIND_ASSISTANT ? a : undefined;
  };
}

const wall = (hlc: string) => (hlc ? parseTimestamp(hlc).wall : 0);

/** Range les versions d'une ligne d'après celle que tient le fichier : ce qui ne sert plus s'oublie. */
function tidy(versions: Versions, current: string | undefined, assistant: AssistantOf, now: number): Versions {
  const out: Versions = new Map();
  // Un fichier restauré peut tenir une version plus ancienne que la copie : elle attend que la ligne revienne.
  const ahead = [...versions.keys()].filter((h) => current === undefined || h > current).sort(compare);
  ahead.forEach((h, i) => {
    if (ahead[i + 1] === undefined || now - wall(ahead[i + 1]!) <= KEPT_MS) out.set(h, versions.get(h)!);
  });
  if (current === undefined) return out;
  const past = [...versions.keys()].filter((h) => h < current).sort(compare);
  const all = [...past, current];
  const by = (h: string) => assistant(worth(versions, h));
  let floor = all.length - 1;
  while (floor >= 0 && by(all[floor]!)) floor--;
  past.forEach((h, i) => {
    const { v, as, undone } = versions.get(h)!;
    const flag = undone ? { undone } : {};
    if (i < floor) {
      if (assistant(h) && now - wall(h) <= KEPT_MS) out.set(h, flag);
    } else if (now - wall(all[i + 1]!) <= KEPT_MS) out.set(h, { ...(v !== undefined && !undone ? { v } : {}), ...(as !== undefined ? { as } : {}), ...flag });
  });
  if (floor < all.length - 1) {
    const { as, undone } = versions.get(current) ?? {};
    out.set(current, { ...(as !== undefined ? { as } : {}), ...(undone ? { undone } : {}) });
  }
  return out;
}

function tidyCopy(store: LedgerStore, copy: Copy): Copy {
  const assistant = assistantOf(store);
  const now = store.now();
  const out: Copy = new Map();
  for (const key of [...copy.keys()].sort(compare)) {
    const versions = tidy(copy.get(key)!, currentVersion(store, lineAt(key))?.hlc, assistant, now);
    if (versions.size) out.set(key, new Map([...versions].sort(([a], [b]) => compare(a, b))));
  }
  return out;
}

// ── Ce qu'une copie écrit et ce qui s'en lit ──────────────────────────────────────────────────

function entries(copy: Copy): KeptVersion[] {
  return [...copy].flatMap(([key, versions]) => {
    const { t, id, level } = lineAt(key);
    return [...versions].map(([hlc, { v, as, undone }]) => ({ t, id, ...(t === PARTS_TABLE ? { level } : {}), hlc, ...(v !== undefined ? { v } : {}), ...(as !== undefined ? { as } : {}), ...(undone ? { undone } : {}) }));
  });
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Une version reçue, vérifiée comme le serait une ligne ; rien si elle ne se lit pas. */
function readEntry(e: unknown): { line: LineKey; hlc: string; version: Version } | undefined {
  if (!isObject(e)) return undefined;
  const { t, id, level, hlc, v, as, undone } = e;
  if (typeof t !== 'string' || !t || typeof id !== 'string' || !id || typeof hlc !== 'string' || (as !== undefined && typeof as !== 'string')) return undefined;
  if ((undone !== undefined && undone !== true) || t === 'meta' || t === EXTRA_ROWS_TABLE) return undefined;
  const parts = t === PARTS_TABLE;
  if (parts ? level !== null && (typeof level !== 'string' || !level) : level !== undefined) return undefined;
  try {
    for (const h of [hlc, as]) if (h) parseTimestamp(h as string);
    // Une horloge lisible, pour vérifier les valeurs d'une version qui n'en a pas.
    const date = hlc || '0000000000000:0000:x';
    let value: LineValue | undefined;
    if (Array.isArray(v)) {
      if (!parts) return undefined;
      for (const p of v as unknown[]) {
        if (!isObject(p)) return undefined;
        checkRow({ t, id: p['id'] as string, hlc: date, v: p['v'] as Record<string, SqlValue> });
        const part = p as unknown as PartValue;
        if (part.v['operation_id'] !== id || (part.v['parent_id'] ?? null) !== level || isDeleted(part)) return undefined;
      }
      value = partsValue(v as PartValue[]);
      if (new Set(value.map((p) => p.id)).size !== value.length) return undefined;
    } else if (v === null) value = null;
    else if (v !== undefined) {
      if (parts) return undefined;
      checkRow({ t, id, hlc: date, v: v as Record<string, SqlValue> });
      value = columns(v as Record<string, SqlValue>);
    }
    if (hlc === '' && value === undefined) return undefined;
    return { line: { t, id, level: parts ? (level as string | null) : null }, hlc, version: { ...(value !== undefined ? { v: value } : {}), ...(as !== undefined ? { as: as as string } : {}), ...(undone ? { undone: true } : {}) } };
  } catch {
    return undefined;
  }
}

function readEntries(list: unknown): Array<NonNullable<ReturnType<typeof readEntry>>> {
  return Array.isArray(list) ? list.flatMap((e) => readEntry(e) ?? []) : [];
}

/** La copie que garde l'instance, rangée d'après le fichier et l'heure ; vide pour qui n'est pas un appareil du groupe. */
export function readCopy(store: LedgerStore): Copy {
  return isTrustedDevice(store) ? tidyCopy(store, keptCopy(store)) : new Map();
}

/** La copie telle que l'instance l'a gardée. */
function keptCopy(store: LedgerStore): Copy {
  const copy: Copy = new Map();
  try {
    for (const { t, id, level, hlc, ...x } of JSON.parse(store.getLocal(CLE_COPIE) ?? '[]') as KeptVersion[]) versionsOf(copy, keyOf({ t, id, level: level ?? null })).set(hlc, x);
  } catch {
    // Illisible, elle est vide.
  }
  return copy;
}

/** Garde cette copie, rangée. À appeler dans `toutOuRien`, avec ce qu'elle accompagne. */
export function keepCopy(store: LedgerStore, copy: Copy): void {
  const list = entries(tidyCopy(store, copy));
  store.setLocal(CLE_COPIE, list.length ? JSON.stringify(list) : undefined);
}

// ── Dans les messages ─────────────────────────────────────────────────────────────────────────

/** Ce qui reconnaît une version que porte un salon. */
const digest = (e: KeptVersion) => toBase64Url(sha256(enc.encode(JSON.stringify(e))).subarray(0, 12));

const digests = (json: string | undefined): Set<string> => {
  try {
    return new Set(JSON.parse(json ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

/** Toute la copie, à joindre à un `lignes`. */
export function copyToSend(store: LedgerStore): KeptVersion[] {
  return entries(readCopy(store));
}

/** Ce qu'un salon ne porte pas encore de la copie ; `known` : ce que l'instance en a retenu (`CLE_RELAIS_COPIES`). */
export function copyDue(store: LedgerStore, known: string | undefined): KeptVersion[] {
  const list = copyToSend(store);
  if (!list.length) return list;
  const there = digests(known);
  return list.filter((e) => !there.has(digest(e)));
}

/** Ces versions porte-t-elles toute la copie d'ici ? */
export function bearsCopy(store: LedgerStore, avant: unknown): boolean {
  const list = copyToSend(store);
  if (!list.length) return true;
  const lues = new Set(digestsOf(avant));
  return list.every((e) => lues.has(digest(e)));
}

/** Ce qui reconnaît des versions reçues ou déposées, telles que cette instance les enverrait ; celle qui ne se lit pas compte telle quelle. */
function digestsOf(avant: unknown): string[] {
  return (Array.isArray(avant) ? (avant as KeptVersion[]) : []).map((e) => {
    const lue = readEntry(e);
    return digest(lue ? entries(new Map([[keyOf(lue.line), new Map([[lue.hlc, lue.version]])]]))[0]! : e);
  });
}

/** Le salon courant porte ces versions, lues ou déposées. Ce qui n'est plus de la copie n'a plus à y être. */
export function noteRoomCopy(store: LedgerStore, avant: unknown): void {
  const nouvelles = digestsOf(avant);
  if (!nouvelles.length) return;
  const there = digests(store.getLocal(CLE_RELAIS_COPIES));
  for (const d of nouvelles) there.add(d);
  const utiles = new Set(copyToSend(store).map(digest));
  const gardees = [...there].filter((d) => utiles.has(d)).sort();
  store.setLocal(CLE_RELAIS_COPIES, gardees.length ? JSON.stringify(gardees) : undefined);
}

// ── Pendant une réception ─────────────────────────────────────────────────────────────────────

/** Ce qu'un assistant a changé ici, en nombre de lignes. */
export interface AssistantReceipt {
  id: string;
  name: string;
  added: number;
  modified: number;
  deleted: number;
}

/** Réunit ce que plusieurs réceptions ont dit d'assistants : un seul compte pour chacun. */
export function addReceipts(total: readonly AssistantReceipt[], more: readonly AssistantReceipt[]): AssistantReceipt[] {
  const out = new Map(total.map((a) => [a.id, { ...a }]));
  for (const a of more) {
    const x = out.get(a.id);
    out.set(a.id, x ? { ...a, added: x.added + a.added, modified: x.modified + a.modified, deleted: x.deleted + a.deleted } : { ...a });
  }
  return [...out.values()];
}

/**
 * Suit une réception, d'un message ou de plusieurs : ce qui remplit la copie, et ce qu'un assistant a changé, d'après chaque ligne
 * avant et après. Hors d'un groupe, il ne retient rien.
 */
export class Reception implements ReceiveWitness {
  /** Chaque ligne, avant toute la réception. */
  private readonly before = new Map<string, { hlc: string; v: LineValue } | undefined>();
  /** Du message en cours : chaque ligne telle qu'il l'a trouvée, les versions qu'il porte, et ce que la fusion a écrit. */
  private found = new Map<string, { hlc: string; v: LineValue } | undefined>();
  private versions: Array<{ key: string; hlc: string; v: LineValue }> = [];
  private causes = new Map<string, { hlc: string; line: LineKey }>();
  private readonly on: boolean;

  constructor(private readonly store: LedgerStore) {
    this.on = memberList(store) !== undefined;
  }

  /** Un message commence ; rien d'un précédent, refusé, ne compte. */
  begin(): void {
    this.found = new Map();
    this.versions = [];
    this.causes = new Map();
  }

  touch(line: LineKey): void {
    const key = this.on ? keyOf(line) : '';
    if (!key || this.found.has(key)) return;
    const now = currentVersion(this.store, line);
    this.found.set(key, now);
    if (!this.before.has(key)) this.before.set(key, now);
  }

  received(line: LineKey, hlc: string, value: Record<string, SqlValue> | RowState[]): void {
    if (this.on) this.versions.push({ key: keyOf(line), hlc, v: Array.isArray(value) ? partsValue(value) : columns(value) });
  }

  followed(line: LineKey, cause: { hlc: string; line: LineKey }): void {
    if (this.on) this.causes.set(keyOf(line), cause);
  }

  /**
   * Le message en cours est écrit : la copie en garde ce qu'il a remplacé, du même trait. `site` : l'instance qui l'a fait ; `avant` : la
   * copie qu'il porte, qui ne se lit que d'un appareil encore du groupe.
   */
  written(site: string, avant?: unknown): void {
    const { found, versions, causes, store } = this;
    this.begin();
    if (!this.on || !isTrustedDevice(store)) return;
    const author = clockOwners(memberList(store))(site);
    const read = author?.kind === KIND_DEVICE && author.status === 'entered' ? readEntries(avant) : [];
    const assistant = assistantOf(store);
    const kept = keptCopy(store);
    // Une ligne où aucun assistant n'est jamais passé n'a rien à garder.
    const concerned = new Set([...versions.filter((x) => assistant(x.hlc)).map((x) => x.key), ...[...causes].map(([key]) => key), ...[...found].filter(([key, x]) => kept.has(key) || (x && assistant(x.hlc))).map(([key]) => key), ...read.map((e) => keyOf(e.line))]);
    if (!concerned.size) return;
    for (const { line, hlc, version } of read) add(versionsOf(kept, keyOf(line)), hlc, version);
    for (const { key, hlc, v } of versions) if (concerned.has(key)) add(versionsOf(kept, key), hlc, { v });
    for (const [key, x] of found) {
      if (!concerned.has(key)) continue;
      const line = lineAt(key);
      if (x) add(versionsOf(kept, key), x.hlc, { v: x.v });
      // Un assistant dit tout ce qu'il savait : la ligne qu'il est le premier à porter, et qui n'est pas ici, n'existait pas.
      else if (author?.kind === KIND_ASSISTANT && line.id !== MAIN_ACCOUNT_ID) add(versionsOf(kept, key), '', { v: null });
      const cause = causes.get(key);
      const now = currentVersion(store, line)!;
      if (!cause) continue;
      const as = worth(kept.get(keyOf(cause.line)), cause.hlc);
      if (assistant(as)) add(versionsOf(kept, key), now.hlc, { as });
    }
    keepCopy(store, kept);
  }

  /** Ce que toute la réception a changé ici de la main d'assistants, à joindre à un résultat ; rien s'il n'y en a pas. */
  assistants(): { assistants?: AssistantReceipt[] } {
    if (!this.on) return {};
    const copy = readCopy(this.store);
    const assistant = assistantOf(this.store);
    const out = new Map<string, AssistantReceipt>();
    for (const [key, before] of this.before) {
      const now = currentVersion(this.store, lineAt(key));
      if (!now) continue;
      const versions = copy.get(key);
      const as = worth(versions, now.hlc);
      // Une version d'assistant qu'un retour a remise n'est pas un changement de sa part.
      const a = as !== now.hlc && versions?.has(as) ? undefined : assistant(as);
      if (!a) continue;
      const [was, is] = [before ? before.v : null, now.v];
      if (isLiving(was) ? sameValue(was, is) : !isLiving(is)) continue;
      const r = out.get(a.id) ?? { id: a.id, name: a.name, added: 0, modified: 0, deleted: 0 };
      r[!isLiving(was) ? 'added' : isLiving(is) ? 'modified' : 'deleted']++;
      out.set(a.id, r);
    }
    return out.size ? { assistants: [...out.values()].sort((x, y) => compare(x.id, y.id)) } : {};
  }
}
