/**
 * Ce qui se lit d'un assistant (#924, `docs/synchronisation.md`). Un assistant n'est cru que de ce qu'il a écrit lui-même : ses lignes,
 * à l'horloge de ses `site`, et ce qu'il en sait. Le `base` de ses paquets dit tout ce qu'il savait des autres : qui n'en a pas une
 * partie n'en écrit rien, et la demande.
 */
import { sameValues } from './lignes.js';
import { assistantSites, clockOwners, KIND_ASSISTANT, memberList } from './membres.js';
import { CLE_ASSISTANTS_EN_ATTENTE } from './sauvegarde.js';
import { knowledgeCovers, knowledgeUnion, siteOf, type Knowledge, type LedgerStore, type RowState } from './store.js';

/** L'assistant qui a fait un message, et ce qui est à lui. */
export interface AssistantAuthor {
  id: string;
  name: string;
  owns: (site: string) => boolean;
}

/** L'assistant dont vient un message, d'après son `site` ; rien s'il vient d'un autre membre. La lecture a déjà vérifié que ce `site` est à qui a signé. */
export function assistantAuthor(store: LedgerStore, { site }: { site: string }): AssistantAuthor | undefined {
  const owner = clockOwners(memberList(store));
  const a = owner(site);
  return a?.kind === KIND_ASSISTANT ? { id: a.id, name: a.name, owns: (s) => owner(s)?.id === a.id } : undefined;
}

/** D'un savoir, ce qui porte sur ces `site`. */
export function knowledgeOf(k: Knowledge, owns: (site: string) => boolean): Knowledge {
  return Object.fromEntries(Object.entries(k).filter(([site]) => owns(site)));
}

/** Les lignes d'un assistant qui sont à lui, et combien d'autres s'écartent : celles qui ne sont pas déjà ici, telles quelles. */
export function ownRows(store: LedgerStore, a: AssistantAuthor, rows: RowState[]): { rows: RowState[]; setAside: number } {
  let setAside = 0;
  const siennes = rows.filter((row) => {
    let site: string;
    try {
      site = siteOf(row.hlc);
    } catch {
      // Sans horloge lisible, elle fait refuser le paquet, comme celle de n'importe qui.
      return true;
    }
    if (a.owns(site)) return true;
    const ici = typeof row.t === 'string' && typeof row.id === 'string' ? store.rowState(row.t, row.id) : undefined;
    if (ici?.hlc !== row.hlc || !row.v || typeof row.v !== 'object' || !sameValues(ici.v, row.v)) setAside++;
    return false;
  });
  return { rows: siennes, setAside };
}

/**
 * Ce qu'une instance envoie à qui sait `since`. D'un assistant : ses seules écritures, et pour `base` tout ce qu'il sait des autres, qui
 * n'apprendraient rien de lui.
 */
export function rowsToSend(store: LedgerStore, since: Knowledge): { base: Knowledge; rows: RowState[] } {
  const miens = assistantSites(store);
  if (!miens) return { base: { ...since }, rows: store.rowsNewerThan(since) };
  const estMien = (site: string) => miens.has(site);
  const base = { ...knowledgeOf(store.getKnowledge(), (site) => !miens.has(site)), ...knowledgeOf(since, estMien) };
  return { base, rows: store.rowsNewerThan(base).filter((row) => estMien(siteOf(row.hlc))) };
}

/** De ce que sait l'instance, ou d'un savoir qu'elle a envoyé, ce que ses paquets apprennent à un autre : tout ; d'un assistant, ce qui est à lui. */
export function teaches(store: LedgerStore, k: Knowledge): Knowledge {
  const miens = assistantSites(store);
  return miens ? knowledgeOf(k, (site) => miens.has(site)) : k;
}

// ── Ce qu'un assistant a écrit, et qui attend ─────────────────────────────────────────────────

/** Le dernier paquet d'un assistant qui n'a pas pu s'écrire. */
interface EnAttente {
  name: string;
  /** Ce que le paquet supposait connu, et ce qu'il aurait appris. */
  base: Knowledge;
  brings: Knowledge;
  /** Ce qui manquait de `base` quand le reste a été demandé : tant que cela ne change pas, le redemander ne servirait à rien. */
  told?: string;
}

function enAttente(store: LedgerStore): Record<string, EnAttente> {
  try {
    return (JSON.parse(store.getLocal(CLE_ASSISTANTS_EN_ATTENTE) ?? '') as Record<string, EnAttente> | null) ?? {};
  } catch {
    return {};
  }
}

/** Retient qu'un paquet de cet assistant n'a pas pu s'écrire. */
export function noteWaiting(store: LedgerStore, a: AssistantAuthor, { base, knowledge }: { base: Knowledge; knowledge: Knowledge }): void {
  const tous = enAttente(store);
  const told = tous[a.id]?.told;
  store.setLocal(CLE_ASSISTANTS_EN_ATTENTE, JSON.stringify({ ...tous, [a.id]: { name: a.name, base, brings: knowledgeOf(knowledge, a.owns), ...(told !== undefined ? { told } : {}) } satisfies EnAttente }));
}

/** Oublie ce qui n'attend plus, et rend ce qu'il faut demander pour lire le reste ; rien si cela l'a déjà été sans que rien n'en vienne. */
export function askForWaiting(store: LedgerStore): Knowledge | undefined {
  const tous = enAttente(store);
  if (!Object.keys(tous).length) return undefined;
  const known = store.getKnowledge();
  let missing: Knowledge | undefined;
  const restent: Record<string, EnAttente> = {};
  for (const [id, x] of Object.entries(tous)) {
    const tout = knowledgeUnion(x.base, x.brings);
    if (knowledgeCovers(known, tout)) continue;
    const manque = JSON.stringify(Object.entries(x.base).filter(([site, h]) => (known[site] ?? '') < h).sort(([a], [b]) => (a < b ? -1 : 1)));
    if (manque !== x.told) missing = knowledgeUnion(missing ?? {}, tout);
    restent[id] = { ...x, told: manque };
  }
  store.setLocal(CLE_ASSISTANTS_EN_ATTENTE, Object.keys(restent).length ? JSON.stringify(restent) : undefined);
  return missing;
}

/** Un assistant dont des écritures attendent : elles supposent ce que cette instance n'a pas. */
export interface WaitingAssistant {
  id: string;
  name: string;
}

/** Les assistants encore du groupe dont des écritures attendent ici, à joindre à un résultat ; rien s'il n'y en a pas. */
export function waitingField(store: LedgerStore): { waiting?: WaitingAssistant[] } {
  const known = store.getKnowledge();
  const list = memberList(store);
  const waiting = Object.entries(enAttente(store)).flatMap(([id, x]) => {
    const m = list?.members.find((e) => e.id === id);
    return m && !knowledgeCovers(known, knowledgeUnion(x.base, x.brings)) ? [{ id, name: m.name }] : [];
  });
  return waiting.length ? { waiting } : {};
}

/** Un paquet à appliquer, et l'ordre où il a été déposé. */
interface APlacer {
  id: number;
  message: { site: string; base: Knowledge; knowledge: Knowledge };
}

/**
 * Parmi des paquets qu'aucun autre ne rend applicables un à un, ceux d'assistants qui le deviennent ensemble : ce que l'un suppose
 * connu d'un autre, un paquet de celui-ci l'apporte. Les paquets d'un même assistant se suivent.
 */
export function coveredTogether<T extends APlacer>(store: LedgerStore, waiting: readonly T[]): T[] {
  const known = store.getKnowledge();
  let lot = waiting
    .flatMap((d) => {
      const a = assistantAuthor(store, d.message);
      return a ? [{ d, a, brings: knowledgeOf(d.message.knowledge, a.owns) }] : [];
    })
    .sort((x, y) => x.d.id - y.d.id);
  for (let n = -1; lot.length !== n; ) {
    n = lot.length;
    lot = lot.filter(({ d, a }) => {
      const su = lot.reduce((k, x) => (x.a.id !== a.id || x.d.id < d.id ? knowledgeUnion(k, x.brings) : k), known);
      return knowledgeCovers(su, d.message.base);
    });
  }
  return lot.map(({ d }) => d);
}
