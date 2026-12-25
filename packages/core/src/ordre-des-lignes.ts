/**
 * L'ordre où se lisent les lignes du fichier (#879) : il se déduit de ce qu'elles portent, jamais de l'ordre où elles
 * y sont arrivées, pour que deux instances au même état montrent les mêmes listes (I8). D'abord l'instant de création
 * que porte leur identifiant (UUID v7, D09), celles qui n'en portent pas avant les autres ; puis leur nom, dans l'ordre
 * alphabétique français ; puis, pour un flux ou un besoin, sa date d'ouverture, sans date d'abord ; puis leur identifiant. Un tri propre à une liste — la date, la priorité — passe avant : les
 * tris sont stables, et celui-ci départage ce qu'ils laissent à égalité. La version qui remplace un flux ou un besoin
 * (D24, D50, D51) garde sa place : elle se range par la première ligne de la suite, puis après elle, par ouverture.
 */
import { addDays } from './dates.js';
import { flowVersionKey, needVersionKey } from './ids.js';
import type { Id, ISODate, Ledger } from './model.js';
import { LEDGER_KEYS, type LedgerKey } from './schema.js';

/** Ce que l'ordre lit d'une ligne, quelle que soit sa table. */
interface Line {
  id: Id;
  name?: string;
  label?: string;
  kind?: string;
  activeFrom?: ISODate;
  activeTo?: ISODate;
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

/** Une date que le calcul sait lire : lire un fichier ne refuse rien ici. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Pour chaque table à versions, le début de leurs identifiants et leur calcul. */
const VERSIONS: Partial<Record<LedgerKey, { prefix: string; key: (id: Id, from: ISODate, rank: number) => Id }>> = {
  plannedFlows: { prefix: 'flow_', key: flowVersionKey },
  needs: { prefix: 'need_', key: needVersionKey },
};

/**
 * La première ligne dont chaque version prend la suite, de proche en proche, lignes supprimées comprises. Le lien se
 * recalcule : l'identifiant d'une version se déduit de la ligne remplacée, du jour où elle s'est ouverte et d'un rang,
 * le premier libre (`newFlowVersionId`, `newNeedVersionId`). Ce jour est d'ordinaire le lendemain de la clôture, et se
 * lit là d'abord : clore à son tour une version qui n'a plus qu'une occurrence déplace son ouverture (`closeFlow`).
 * Les seules versions restées sans ligne remplacée se cherchent ensuite à leur propre ouverture.
 */
function firstLines(rows: Line[], { prefix, key }: NonNullable<(typeof VERSIONS)[LedgerKey]>): Map<Id, Line> {
  const orphans = new Map(rows.flatMap((x) => (x.id.startsWith(prefix) ? [[x.id, x]] : [])));
  if (!orphans.size) return new Map();
  const ids = new Set(rows.map((x) => x.id));
  const replaced = new Map<Id, Line>();
  const link = (x: Line, from: ISODate) => {
    for (let rank = 0, id = key(x.id, from, rank); ids.has(id); id = key(x.id, from, ++rank)) {
      replaced.set(id, x);
      orphans.delete(id);
    }
  };
  for (const x of rows) if (x.activeTo && DATE.test(x.activeTo)) link(x, addDays(x.activeTo, 1));
  for (const from of new Set([...orphans.values()].flatMap((x) => x.activeFrom ?? []))) for (const x of rows) link(x, from);
  return new Map(
    [...replaced].map(([id, before]) => {
      let first = before;
      for (let x: Line | undefined = before; x; x = replaced.get(x.id)) first = x;
      return [id, first];
    }),
  );
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Les lignes d'une table dans leur ordre de lecture. */
function inReadingOrder(key: LedgerKey, rows: Line[]): Line[] {
  const name = (x: Line) => (key === 'operations' ? x.label : x.name) ?? '';
  const places = placesOf(rows.map(name));
  const versions = VERSIONS[key];
  const firsts = versions && firstLines(rows, versions);
  return rows
    .map((row) => {
      const first = firsts?.get(row.id);
      const line = first ?? row;
      return { row, principal: key === 'accounts' && row.kind === 'principal' ? 0 : 1, instant: instantOf(line.id), place: places.get(name(line))!, opening: versions ? (line.activeFrom ?? '') : '', line: line.id, version: first ? 1 : 0, from: first ? (row.activeFrom ?? '') : '' };
    })
    .sort((a, b) => a.principal - b.principal || compare(a.instant, b.instant) || a.place - b.place || compare(a.opening, b.opening) || compare(a.line, b.line) || a.version - b.version || compare(a.from, b.from) || compare(a.row.id, b.row.id))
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
    (out[key] as Line[]) = inReadingOrder(key, ledger[key] as Line[]);
  }
  return out;
}
