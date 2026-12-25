/**
 * L'ordre où se lisent les lignes du fichier (#879) : il se déduit de ce qu'elles portent, jamais de l'ordre où elles
 * y sont arrivées, pour que deux instances au même état montrent les mêmes listes (I8). D'abord l'instant de création
 * que porte leur identifiant (UUID v7, D09), celles qui n'en portent pas avant les autres ; puis leur nom, dans l'ordre
 * alphabétique français ; puis leur identifiant. Un tri propre à une liste — la date, la priorité — passe avant : les
 * tris sont stables, et celui-ci départage ce qu'ils laissent à égalité.
 */
import type { Id, Ledger } from './model.js';
import { LEDGER_KEYS } from './schema.js';

/** Ce que l'ordre lit d'une ligne, quelle que soit sa table. */
interface Line {
  id: Id;
  name?: string;
  label?: string;
  kind?: string;
}

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const francais = new Intl.Collator('fr');

/** L'instant de création que porte l'identifiant, en texte qui se compare ; vide, avant tous les autres, s'il n'en porte pas. */
const instantOf = (id: Id): string => (UUID_V7.test(id) ? (id.slice(0, 8) + id.slice(9, 13)).toLowerCase() : '');

/** La place de chaque nom dans l'ordre alphabétique : un libellé que mille opérations partagent ne s'y compare qu'une fois. */
function placesOf(names: Iterable<string>): Map<string, number> {
  const places = new Map<string, number>();
  let before: string | undefined;
  let place = 0;
  for (const name of [...new Set(names)].sort(francais.compare)) {
    if (before !== undefined && francais.compare(before, name) !== 0) place++;
    places.set(name, place);
    before = name;
  }
  return places;
}

/** Les lignes dans leur ordre de lecture. `name` : le nom d'une ligne, ou le libellé d'une opération ; `first` : celles qui passent avant tout. */
function inReadingOrder<T extends { id: Id }>(rows: T[], name: (row: T) => string | undefined, first: (row: T) => boolean): T[] {
  const places = placesOf(rows.map((row) => name(row) ?? ''));
  return rows
    .map((row) => ({ row, first: first(row) ? 0 : 1, instant: instantOf(row.id), place: places.get(name(row) ?? '')! }))
    .sort((a, b) => a.first - b.first || (a.instant < b.instant ? -1 : a.instant > b.instant ? 1 : 0) || a.place - b.place || (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0))
    .map((x) => x.row);
}

/**
 * Le grand livre dont chaque table est dans cet ordre, le compte principal d'abord. Les parts d'une ventilation gardent
 * celui du fichier : elles voyagent et se fusionnent ensemble (#568), et rien de ce qu'elles portent ne dit leur ordre
 * de saisie. Les réponses et les paires distinctes, qui n'ont pas de nom, suivent leur instant et leur identifiant.
 */
export function ledgerInReadingOrder(ledger: Ledger): Ledger {
  const out = { ...ledger };
  for (const key of LEDGER_KEYS) {
    if (key === 'subOperations') continue;
    const rows = ledger[key] as Line[];
    (out[key] as Line[]) = inReadingOrder(rows, (x) => (key === 'operations' ? x.label : x.name), (x) => key === 'accounts' && x.kind === 'principal');
  }
  return out;
}
