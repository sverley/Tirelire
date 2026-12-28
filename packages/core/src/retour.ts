/**
 * Revenir en arrière sur ce qu'un assistant a changé (#924, `docs/synchronisation.md`) : dire ce qui l'est encore, montrer ce qu'un retour
 * remettrait, retirerait et laisserait, puis l'écrire exactement. La copie d'avant est dans `copie.ts`.
 *
 * Un retour est une écriture de cet appareil, qui voyage comme toute autre. La copie retient ce qu'il a défait, pour que revenir sur un
 * autre assistant, ou plus loin, ne le ramène pas.
 */
import { assistantOf, currentVersion, isLiving, keepCopy, keyOf, lineAt, readCopy, sameValue, worth, type AssistantOf, type Copy, type LineValue, type PartValue } from './copie.js';
import { todayISO } from './dates.js';
import { estUnReglage, referencesDe } from './formes.js';
import { parseTimestamp } from './hlc.js';
import { isDeleted, lineOf, PARTS_TABLE, SETTINGS_TABLE } from './lignes.js';
import { holdsMemberList, isTrustedDevice, KIND_ASSISTANT, memberList, memberName } from './membres.js';
import { DEFAULT_SETTINGS, type ISODate, type Settings } from './model.js';
import { refuseRemoved } from './radier.js';
import { ranger } from './rangement.js';
import { tableByName } from './schema.js';
import { FormatRefused, type LedgerStore, type RowState, type SqlValue } from './store.js';
import type { Probleme } from './verification.js';

/** Une ligne du fichier, un réglage, ou une ventilation, qui est une seule ligne : `id` est alors celui de l'opération, et `level` la part qui la contient, ou `null`. */
export interface ChangedLine {
  table: string;
  id: string;
  level?: string | null;
}

/** Une ligne qu'un assistant a changée et que l'on n'a pas récrite depuis. */
export interface AssistantChange extends ChangedLine {
  /** La version d'avant ; `null`, la ligne n'existait pas ; absente, elle n'est plus gardée ou n'est jamais arrivée. */
  before?: LineValue;
  now: LineValue;
  /** Le jour de son dernier changement, à l'heure de cet appareil. */
  day: ISODate;
}

export interface AssistantChanges {
  id: string;
  name: string;
  /** Il n'est plus du groupe. */
  gone?: true;
  lines: AssistantChange[];
  /** Le jour le plus ancien jusqu'où l'on peut revenir ; absent quand rien ne se défait. */
  oldest?: ISODate;
}

export interface RollbackChoice {
  /** L'`id` de l'assistant. */
  assistant: string;
  /** Depuis ce jour, compris ; sans lui, sur tout. */
  since?: ISODate;
}

/**
 * Pourquoi une ligne reste : récrite depuis (`rewritten`) ; encore employée (`used`) ; elle désignerait une ligne supprimée depuis (`gone`) ;
 * sa version d'avant n'est pas là (`lost`) ; le fichier ne passerait plus sa vérification (`check`) ; elle est d'une version plus récente (`newer`).
 */
export type KeptReason = 'rewritten' | 'used' | 'gone' | 'lost' | 'check' | 'newer';

export interface RollbackPlan extends RollbackChoice {
  name: string;
  restored: Array<ChangedLine & { now: LineValue; back: LineValue }>;
  removed: Array<ChangedLine & { now: LineValue }>;
  kept: Array<ChangedLine & { now: LineValue; reason: KeptReason; text: string }>;
}

const wall = (hlc: string) => parseTimestamp(hlc).wall;
const dayOf = (hlc: string): ISODate => (hlc ? todayISO(new Date(wall(hlc))) : '0000-01-01');
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Une version d'une ligne, et de qui elle est. */
interface Dated {
  hlc: string;
  /** L'horloge qu'elle vaut. */
  worth: string;
  v?: LineValue;
  /** L'assistant dont elle est ; absent, elle est de confiance. */
  who?: { id: string; name: string } | undefined;
  undone: boolean;
}

/** Les versions d'une ligne, de la plus ancienne à celle du fichier, la dernière. Une version d'assistant qui n'a rien changé est de l'auteur de la précédente. */
function history(copy: Copy, key: string, current: { hlc: string; v: LineValue }, assistant: AssistantOf): Dated[] {
  const versions = copy.get(key);
  const out: Dated[] = [];
  const hlcs = [...(versions?.keys() ?? [])].filter((h) => h < current.hlc).sort(compare);
  for (const hlc of [...hlcs, current.hlc]) {
    const kept = versions?.get(hlc);
    const v = hlc === current.hlc ? current.v : kept?.v;
    const as = worth(versions, hlc);
    const d: Dated = { hlc, worth: as, ...(v !== undefined ? { v } : {}), who: assistant(as), undone: kept?.undone === true };
    const before = out.at(-1);
    if (d.who && before?.v !== undefined && v !== undefined && sameValue(before.v, v)) Object.assign(d, { who: before.who, worth: before.worth });
    out.push(d);
  }
  return out;
}

/** La version que remet un retour : la plus récente qui ne soit pas de cet assistant, ou qui date d'avant ce jour, et qu'aucun retour n'a défaite. Rien si elle n'est pas là. */
function versionBefore(versions: Dated[], assistant: string, since?: ISODate): Dated | undefined {
  const d = versions.slice(0, -1).reverse().find((x) => !x.undone && !(x.who?.id === assistant && inScope(x, since)));
  return d?.v === undefined ? undefined : d;
}

const inScope = (d: Dated, since: ISODate | undefined) => since === undefined || dayOf(d.worth) >= since;

const changedLine = (key: string): ChangedLine => {
  const { t, id, level } = lineAt(key);
  return { table: t, id, ...(t === PARTS_TABLE ? { level } : {}) };
};

/** Chaque ligne où un assistant est passé : celles de la copie, et celles que le fichier tient à son horloge. */
function touchedLines(store: LedgerStore, copy: Copy, assistant: AssistantOf): Array<{ key: string; versions: Dated[]; now: LineValue }> {
  const keys = new Set(copy.keys());
  for (const row of store.allRows()) if (assistant(row.hlc)) keys.add(keyOf(lineOf(row)));
  return [...keys].sort(compare).flatMap((key) => {
    const current = currentVersion(store, lineAt(key));
    return current ? [{ key, versions: history(copy, key, current, assistant), now: current.v }] : [];
  });
}

/** La même ligne, ou aucune des deux n'est vivante. */
const nothingToDo = (a: LineValue, b: LineValue) => (!isLiving(a) && !isLiving(b)) || sameValue(a, b);

/** Refuse à qui n'est pas un appareil du groupe : un LLM, un radié, une instance sans groupe. Rien ne change. */
export function refuseRollback(store: LedgerStore): void {
  refuseRemoved(store);
  if (!holdsMemberList(store)) throw new FormatRefused('inconnu', 'Ces données n’ont pas de groupe : aucun LLM n’y est entré, et il n’y a rien sur quoi revenir. Rien n’a changé.');
  if (!isTrustedDevice(store)) throw new FormatRefused('inconnu', 'Seul un appareil de confiance du groupe dit ce qu’un LLM a changé, et peut y revenir ; un LLM ne le peut pas. Rien n’a changé.');
}

/** Les assistants du groupe, encore là ou non. */
function assistants(store: LedgerStore): Array<{ id: string; name: string; gone?: true }> {
  const list = memberList(store);
  if (!list) return [];
  return [
    ...list.members.filter((m) => m.kind === KIND_ASSISTANT).map(({ id, name }) => ({ id, name })),
    ...list.removed.filter((r) => r.was?.kind === KIND_ASSISTANT).map((r) => ({ id: r.id, name: r.was!.name ?? '', gone: true as const })),
    ...(list.former ?? []).map(({ id, name }) => ({ id, name, gone: true as const })),
  ].sort((a, b) => compare(a.id, b.id));
}

/** Pour chaque assistant, encore là ou radié, ce qu'il a changé et que l'on n'a pas récrit depuis. Vide hors d'un groupe, et pour un assistant. */
export function assistantChanges(store: LedgerStore): AssistantChanges[] {
  if (!isTrustedDevice(store)) return [];
  const tous = assistants(store);
  if (!tous.length) return [];
  const lines = touchedLines(store, readCopy(store), assistantOf(store));
  return tous.map((a) => {
    let oldest: ISODate | undefined;
    const siennes = lines.flatMap(({ key, versions, now }): AssistantChange[] => {
      const last = versions.at(-1)!;
      if (last.who?.id !== a.id) return [];
      const before = versionBefore(versions, a.id);
      if (before && nothingToDo(before.v!, now)) return [];
      if (before) for (const d of versions) if (d.who?.id === a.id && (d === last || !d.undone) && (oldest === undefined || dayOf(d.worth) < oldest)) oldest = dayOf(d.worth);
      return [{ ...changedLine(key), ...(before ? { before: before.v! } : {}), now, day: dayOf(last.worth) }];
    });
    return { ...a, lines: siennes, ...(oldest !== undefined ? { oldest } : {}) };
  });
}

// ── Préparer ──────────────────────────────────────────────────────────────────────────────────

/** Une ligne à remettre ou à retirer : ce qu'elle vaudra, et la version dont cela vient. */
interface Undoing {
  now: LineValue;
  last: Dated;
  back: LineValue;
  from: Dated;
}

interface Prepared {
  plan: RollbackPlan;
  undoing: Map<string, Undoing>;
  /** Les versions de l'assistant que ce retour défait, par ligne. */
  undone: Map<string, string[]>;
}

/** Ce que désignent des colonnes : la table et l'identifiant de chaque ligne. */
function referencesIn(t: string, v: Record<string, SqlValue>): string[] {
  const def = tableByName(t);
  if (!def) return [];
  const { cols } = ranger(def, v);
  return def.columns.flatMap((c) => {
    const x = cols[c.col] ?? null;
    if (x === null) return [];
    if (c.ref) return [refKey(c.ref, String(x))];
    return c.shape && typeof x === 'string' ? referencesDe(c.col, JSON.parse(x), c.shape).map((r) => refKey(r.table, r.id)) : [];
  });
}
const refKey = (t: string, id: string) => JSON.stringify([t, id]);

/** Les lignes du fichier, avec et sans le retour : qui vit, et qui désigne qui. */
class Lines {
  private readonly now = new Map<string, LineValue>();
  /** La ventilation de chaque part, et l'horloge de chaque ligne supprimée. */
  private readonly homes = new Map<string, string>();
  readonly deletedAt = new Map<string, string>();

  constructor(store: LedgerStore, private readonly undoing: Map<string, Undoing>) {
    for (const row of store.allRows()) {
      const key = keyOf(lineOf(row));
      if (row.t === PARTS_TABLE) {
        this.homes.set(row.id, key);
        if (!this.now.has(key)) this.now.set(key, []);
        if (!isDeleted(row)) (this.now.get(key) as PartValue[]).push({ id: row.id, v: row.v });
      } else this.now.set(key, row.v);
      if (isDeleted(row)) this.deletedAt.set(refKey(row.t, row.id), row.hlc);
    }
    for (const [key, { back }] of undoing) if (Array.isArray(back)) for (const p of back) this.homes.set(p.id, key);
  }

  private value(key: string, after: boolean): LineValue {
    return (after ? this.undoing.get(key)?.back : undefined) ?? this.now.get(key) ?? null;
  }

  lives(ref: string, after: boolean): boolean {
    const [t, id] = JSON.parse(ref) as [string, string];
    if (t !== PARTS_TABLE) return isLiving(this.value(keyOf({ t, id, level: null }), after));
    const home = this.homes.get(id);
    const parts = home === undefined ? null : this.value(home, after);
    return Array.isArray(parts) && parts.some((p) => p.id === id);
  }

  /** Une ventilation ne compte que sous une opération et un niveau qui vivent ; celui que ce retour retirerait compte encore. */
  private counts(key: string): boolean {
    const { t, id, level } = lineAt(key);
    if (t !== PARTS_TABLE) return true;
    const vit = (ref: string) => this.lives(ref, false) || this.lives(ref, true);
    if (!vit(refKey('operations', id))) return false;
    return level === null || (vit(refKey(t, level)) && this.homes.has(level) && this.counts(this.homes.get(level)!));
  }

  /** Après le retour, qui désigne chaque ligne. */
  used(): Map<string, string> {
    const out = new Map<string, string>();
    for (const key of new Set([...this.now.keys(), ...this.undoing.keys()])) {
      const v = this.value(key, true);
      if (!isLiving(v) || !this.counts(key)) continue;
      for (const ref of referencesOf(key, v)) if (!out.has(ref)) out.set(ref, key);
    }
    return out;
  }
}

/** Ce que désigne une ligne, ou chaque part d'une ventilation. */
function referencesOf(key: string, v: LineValue): string[] {
  if (v === null) return [];
  return Array.isArray(v) ? v.flatMap((p) => referencesIn(PARTS_TABLE, p.v)) : referencesIn(lineAt(key).t, v);
}

/** Ce que ce retour fait cesser de vivre dans une ligne. */
function endedBy(key: string, { now, back }: Undoing): string[] {
  if (Array.isArray(now)) return now.filter((p) => !Array.isArray(back) || !back.some((x) => x.id === p.id)).map((p) => refKey(PARTS_TABLE, p.id));
  return isLiving(now) && !isLiving(back) ? [refKey(lineAt(key).t, lineAt(key).id)] : [];
}

/** Ce que vaudra une ligne qui n'existait pas ; rien si cette version ne sait pas la retirer. */
function withoutLine(key: string, now: LineValue, last: Dated): LineValue | undefined {
  const { t, id } = lineAt(key);
  if (Array.isArray(now)) return [];
  if (t === SETTINGS_TABLE) return estUnReglage(id) ? { ...now, value: JSON.stringify(DEFAULT_SETTINGS[id as keyof Settings]) ?? null } : undefined;
  return tableByName(t) ? { ...now, deleted_at: retiredAt(last) } : undefined;
}

/** La même date sur tout appareil qui fait ce retour : celle de ce qu'il défait. */
const retiredAt = (last: Dated) => new Date(wall(last.worth)).toISOString();

function write(store: LedgerStore, undoing: Iterable<[string, Undoing]>): void {
  const rows: Array<Omit<RowState, 'hlc'>> = [];
  for (const [key, { back, last }] of undoing) {
    const { t, id, level } = lineAt(key);
    if (!Array.isArray(back)) {
      rows.push({ t, id, v: back! });
      continue;
    }
    const ici = new Map(store.division(id, level).map((row) => [row.id, row]));
    for (const p of back) {
      const row = ici.get(p.id);
      if (!row || !sameValue(row.v, p.v)) rows.push({ t, id: p.id, v: p.v });
    }
    for (const row of ici.values()) if (!isDeleted(row) && !back.some((p) => p.id === row.id)) rows.push({ t, id: row.id, v: { ...row.v, deleted_at: retiredAt(last) } });
  }
  store.writeExactly(rows);
}

/** Ce que la vérification entière dirait de plus une fois ces lignes écrites ; `known` : ce qu'elle dit déjà. */
function newProblems(store: LedgerStore, undoing: Iterable<[string, Undoing]>, known: ReadonlySet<string>): Probleme[] {
  try {
    return store.tryOut(() => {
      write(store, undoing);
      return store.problems().filter((p) => !known.has(JSON.stringify(p)));
    });
  } catch (err) {
    return [{ table: '', message: err instanceof Error ? err.message : String(err) }];
  }
}

function prepare(store: LedgerStore, { assistant, since }: RollbackChoice): Prepared {
  refuseRollback(store);
  const a = assistants(store).find((x) => x.id === assistant);
  if (!a) throw new Error('Ce LLM n’est pas connu de cet appareil. Rien n’a changé.');
  if (since !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error('Le jour depuis lequel revenir s’écrit AAAA-MM-JJ. Rien n’a changé.');
  const undoing = new Map<string, Undoing>();
  const undone = new Map<string, string[]>();
  const kept: RollbackPlan['kept'] = [];
  const keep = (key: string, now: LineValue, reason: KeptReason, text: string) => {
    undoing.delete(key);
    undone.delete(key);
    kept.push({ ...changedLine(key), now, reason, text });
  };

  for (const { key, versions, now } of touchedLines(store, readCopy(store), assistantOf(store))) {
    const last = versions.at(-1)!;
    const siennes = versions.filter((d) => d.who?.id === a.id && inScope(d, since) && (d === last || !d.undone));
    if (!siennes.length) continue;
    if (last.who?.id !== a.id) {
      keep(key, now, 'rewritten', last.who ? `Le LLM « ${memberName(last.who.name, KIND_ASSISTANT)} » l’a changée depuis.` : 'Elle a été changée depuis sur un appareil.');
      // Revenir ensuite sur l'autre assistant ne ramènera pas ce qui est défait ici.
      if (last.who) undone.set(key, siennes.map((d) => d.hlc));
      continue;
    }
    if (!siennes.includes(last)) continue;
    const from = versionBefore(versions, a.id, since);
    if (!from) {
      keep(key, now, 'lost', 'Sa version d’avant n’est plus gardée, ou n’est jamais arrivée sur cet appareil.');
      continue;
    }
    const back = from.v === null ? withoutLine(key, now, last) : from.v!;
    if (back === undefined) keep(key, now, 'newer', 'Elle vient d’une version plus récente de Tirelire : mettez à jour cet appareil pour la retirer.');
    else if (!nothingToDo(back, now)) {
      undoing.set(key, { now, last, back, from });
      undone.set(key, siennes.map((d) => d.hlc));
    }
  }

  const known = new Set(undoing.size ? store.problems().map((p) => JSON.stringify(p)) : []);
  while (undoing.size) {
    const lines = new Lines(store, undoing);
    // Ce qui, remis, désignerait une ligne supprimée depuis ; une ligne laissée peut en priver une autre.
    for (let n = -1; undoing.size !== n; ) {
      n = undoing.size;
      for (const [key, u] of undoing) {
        if (!isLiving(u.back)) continue;
        const gone = referencesOf(key, u.back).find((ref) => !lines.lives(ref, false) && !lines.lives(ref, true) && (lines.deletedAt.get(ref) ?? '') > u.from.worth);
        if (gone) keep(key, u.now, 'gone', 'Telle qu’elle était, elle emploierait une ligne supprimée depuis.');
      }
    }
    const used = lines.used();
    const employees = [...undoing].filter(([key, u]) => endedBy(key, u).some((ref) => used.has(ref) && used.get(ref) !== key));
    for (const [key, u] of employees) keep(key, u.now, 'used', 'Une ligne qui reste l’emploie encore.');
    if (employees.length) continue;
    const problems = newProblems(store, undoing, known);
    if (!problems.length) break;
    const [culprit, why] = culpritOf(store, undoing, known, problems);
    keep(culprit, undoing.get(culprit)!.now, 'check', `Le fichier ne serait plus juste : ${why}`);
  }

  const plan: RollbackPlan = { assistant: a.id, name: a.name, ...(since !== undefined ? { since } : {}), restored: [], removed: [], kept: kept.sort((x, y) => compare(JSON.stringify([x.table, x.id, x.level]), JSON.stringify([y.table, y.id, y.level]))) };
  for (const [key, { now, back }] of undoing) {
    if (isLiving(back)) plan.restored.push({ ...changedLine(key), now, back });
    else plan.removed.push({ ...changedLine(key), now });
  }
  return { plan, undoing, undone };
}

/** Des lignes dont le retour rendrait le fichier faux, une qui en est la cause, et ce que dit la vérification. */
function culpritOf(store: LedgerStore, undoing: Map<string, Undoing>, known: ReadonlySet<string>, problems: Probleme[]): [string, string] {
  for (const p of problems) {
    const row = p.id === undefined ? undefined : (store.rowState(p.table, p.id) ?? [...undoing].flatMap(([key, { back }]) => (Array.isArray(back) && back.some((x) => x.id === p.id) ? [{ ...lineAt(key), key }] : []))[0]);
    const key = row && ('key' in row ? (row.key as string) : keyOf(lineOf(row)));
    if (key !== undefined && undoing.has(key) && newProblems(store, [...undoing].filter(([k]) => k !== key), known).length < problems.length) return [key, p.message];
  }
  const all = [...undoing];
  let [good, bad] = [0, all.length];
  while (bad - good > 1) {
    const middle = (good + bad) >> 1;
    if (newProblems(store, all.slice(0, middle), known).length) bad = middle;
    else good = middle;
  }
  return [all[bad - 1]![0], newProblems(store, all.slice(0, bad), known)[0]?.message ?? problems[0]!.message];
}

/** Ce qu'un retour remettrait, retirerait et laisserait, sans rien écrire. */
export function planRollback(store: LedgerStore, choice: RollbackChoice): RollbackPlan {
  return prepare(store, choice).plan;
}

/**
 * Écrit le retour montré, d'un trait ou pas du tout. Si les données ou la copie ont changé au point d'en donner un autre, rien ne
 * s'écrit : `plan` est le nouveau, à montrer. Un retour ne s'annule pas.
 */
export function rollBack(store: LedgerStore, shown: RollbackPlan): { done: boolean; plan: RollbackPlan } {
  const { plan, undoing, undone } = prepare(store, shown);
  if (JSON.stringify(plan) !== JSON.stringify(ordered(shown))) return { done: false, plan };
  if (undone.size)
    store.toutOuRien(() => {
      const copy = readCopy(store);
      write(store, undoing);
      for (const [key, { from }] of undoing) {
        if (!from.who) continue;
        const hlc = currentVersion(store, lineAt(key))!.hlc;
        copy.set(key, new Map(copy.get(key)).set(hlc, { as: from.worth }));
      }
      for (const [key, hlcs] of undone) {
        const versions = new Map(copy.get(key));
        for (const h of hlcs) versions.set(h, { ...versions.get(h), undone: true });
        copy.set(key, versions);
      }
      keepCopy(store, copy);
    });
  return { done: true, plan };
}

/** Un plan reçu d'ailleurs, ses champs dans l'ordre où cette version les écrit. */
function ordered({ assistant, name, since, restored, removed, kept }: RollbackPlan): RollbackPlan {
  return { assistant, name, ...(since !== undefined ? { since } : {}), restored, removed, kept };
}
