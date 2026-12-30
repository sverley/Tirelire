/**
 * Ce que les écrans de l'échange par fichier et la ligne de commande calculent de la même façon
 * (#526, principe 13, D89) : le nom du fichier d'un paquet (Réglages), le nom d'une ligne et ce qui
 * distingue les deux versions d'un conflit (l'affichage des conflits). Le nom sous lequel la ligne de
 * commande échange y est aussi ; l'application garde le sien avec les préférences de l'appareil. Les écrans y posent leurs libellés et leurs formats ; la ligne de
 * commande rend les valeurs telles quelles.
 */
import type { Conflict, LedgerStore, RowState, SqlValue } from './store.js';

/** Le nom du fichier d'un paquet que fait une instance : `tirelire-paquet-<identité>-<AAAA-MM-JJ>.json`. */
export function bundleFileName(siteId: string, at: Date = new Date()): string {
  return `tirelire-paquet-${siteId}-${at.toISOString().slice(0, 10)}.json`;
}

/** Le nom d'une ligne : le sien ; d'une opération, son libellé montré (`shownLabel`, #1026). */
const named = (r: RowState): SqlValue | undefined => r.v['name'] ?? r.v['user_label'] ?? r.v['label'];

/** Le nom que l'application montre d'une ligne telle qu'elle voyage : son nom, son libellé, ou à défaut son identifiant. */
export function rowName(row: RowState): string {
  const n = named(row);
  return typeof n === 'string' && n ? n : row.id;
}

/** Le nom d'une ligne en conflit : celui de la version retenue, sinon celui de l'écartée, sinon son identifiant. */
export function conflictName(c: Conflict): string {
  const n = named(c.kept) ?? named(c.discarded);
  return typeof n === 'string' && n ? n : c.rowId;
}

/** Ce qui distingue la version retenue d'un conflit de l'écartée. */
export interface ConflictDifferences {
  /** La ligne supprimée d'un côté et pas de l'autre : de quel côté elle l'est. */
  deleted?: { kept: boolean; discarded: boolean };
  /** Chaque colonne qui diffère, hors de la suppression, avec sa valeur retenue et sa valeur écartée. */
  columns: Array<{ column: string; kept: SqlValue; discarded: SqlValue }>;
}

export function conflictDifferences(c: Conflict): ConflictDifferences {
  const del = (r: RowState) => !!r.v['deleted_at'];
  const out: ConflictDifferences = { columns: [] };
  if (del(c.kept) !== del(c.discarded)) out.deleted = { kept: del(c.kept), discarded: del(c.discarded) };
  for (const column of new Set([...Object.keys(c.kept.v), ...Object.keys(c.discarded.v)])) {
    if (column === 'deleted_at') continue;
    const kept = c.kept.v[column] ?? null;
    const discarded = c.discarded.v[column] ?? null;
    if (kept !== discarded) out.columns.push({ column, kept, discarded });
  }
  return out;
}

/** Clé, dans l'état de l'instance, du nom de son appareil. */
const CLE_NOM = 'nom_appareil';

/** Le nom de l'appareil que tient l'instance à côté du fichier (D58) ; rien : elle n'en a pas. */
export function deviceName(store: LedgerStore): string | undefined {
  return store.getLocal(CLE_NOM);
}

/** Nomme l'appareil de l'instance, à côté du fichier, jamais dedans ; vide, elle n'a plus de nom. */
export function setDeviceName(store: LedgerStore, name: string): void {
  store.setLocal(CLE_NOM, name.trim() || undefined);
}
