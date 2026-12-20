/**
 * Ce que les écrans de l'échange par fichier et la ligne de commande calculent de la même façon
 * (#526, principe 13, D89) : le nom du fichier d'un paquet (Réglages), le nom d'une ligne et ce qui
 * distingue les deux versions d'un conflit (l'affichage des conflits), la ligne d'un appareil
 * (Synchronisation, « Enregistrer »). Les écrans y posent leurs libellés et leurs formats ; la ligne de
 * commande rend les valeurs telles quelles.
 */
import type { Device } from './model.js';
import type { Conflict, RowState, SqlValue } from './store.js';

/** Le nom du fichier d'un paquet que fait une instance : `tirelire-paquet-<identité>-<AAAA-MM-JJ>.json`. */
export function bundleFileName(siteId: string, at: Date = new Date()): string {
  return `tirelire-paquet-${siteId}-${at.toISOString().slice(0, 10)}.json`;
}

/** Le nom que l'application montre d'une ligne telle qu'elle voyage : son nom, son libellé, ou à défaut son identifiant. */
export function rowName(row: RowState): string {
  const n = row.v['name'] ?? row.v['label'];
  return typeof n === 'string' && n ? n : row.id;
}

/** Le nom d'une ligne en conflit : celui de la version retenue, sinon celui de l'écartée, sinon son identifiant. */
export function conflictName(c: Conflict): string {
  const pick = (r: RowState) => r.v['name'] ?? r.v['label'];
  const n = pick(c.kept) ?? pick(c.discarded);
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

/**
 * La ligne qu'écrit « Enregistrer » pour une instance (Synchronisation) : son identité, son nom
 * (« Appareil » s'il est vide), la personne si elle est donnée, la date de la visite.
 */
export function deviceRow(siteId: string, name: string, user: string | undefined, at: Date = new Date()): Device {
  return { id: siteId, name: name.trim() || 'Appareil', ...(user?.trim() ? { user: user.trim() } : {}), lastSeen: at.toISOString() };
}
