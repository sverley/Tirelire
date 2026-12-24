/**
 * Ce que l'écran montre d'une composition de patron (#733) : le catalogue où l'on prend un bloc, un bloc dit en
 * mots, et ce qui a changé d'une composition à une autre. Rien ne s'écrit ici.
 */
import type { ReportTemplate } from './model.js';
import { optionsRead, REPORT_OFFER, REPORT_PARTS, type ReportBlockOptions, type ReportOffer } from './rapport.js';

type Blocks = NonNullable<ReportTemplate['blocks']>;

/** Les blocs que l'on peut ajouter, par partie, dans l'ordre du catalogue. */
export function composableBlocks(offer: ReportOffer = REPORT_OFFER) {
  return Object.entries(REPORT_PARTS).map(([part, partName]) => ({ part, partName, blocks: offer.blocks.filter((b) => b.part === part).map((b) => ({ id: b.id, name: b.name })) }));
}

/** Le nom d'un bloc ; son identifiant si cette version ne le connaît pas. */
export const blockName = (id: string, offer: ReportOffer = REPORT_OFFER): string => offer.blocks.find((b) => b.id === id)?.name ?? id;

/** La durée qu'un bloc lit, en mots. */
export const periodsInWords = (periods: unknown): string =>
  periods === undefined ? 'la période en cours' : periods === 'all' ? 'tout l’historique' : periods === 1 ? 'la période en cours' : `${String(periods)} périodes`;

/** Les options d'un bloc, en mots ; vide quand il n'en a pas. */
export function optionsInWords(blockId: string, options: Readonly<Record<string, unknown>> = {}, offer: ReportOffer = REPORT_OFFER): string[] {
  const d = offer.blocks.find((b) => b.id === blockId);
  const known = (d?.options ?? {}) as ReportBlockOptions;
  return [
    ...('periods' in known ? [periodsInWords(options['periods'])] : []),
    ...('countSpent' in known ? [options['countSpent'] ? 'ce qui est dépensé compte' : 'ce qui est dépensé ne compte pas'] : []),
  ];
}

/** Un bloc en une ligne : son nom, puis ses options. */
export function blockInWords(block: Blocks[number], offer: ReportOffer = REPORT_OFFER): string {
  const words = optionsInWords(block.block, block.options, offer);
  return `${blockName(block.block, offer)}${words.length ? ` (${words.join(', ')})` : ''}`;
}

export interface CompositionDifferences {
  added: string[];
  removed: string[];
  moved: string[];
  /** Un bloc resté, dont les options ont changé : avant et après, en mots. */
  options: Array<{ name: string; before: string; after: string }>;
}

/** Les rangs d'une plus longue suite croissante : les blocs qui n'ont pas bougé les uns par rapport aux autres. */
function inOrder(ranks: number[]): Set<number> {
  const chains = ranks.map((r) => [r]);
  for (let i = 0; i < ranks.length; i++)
    for (let j = 0; j < i; j++) if (ranks[j]! < ranks[i]! && chains[j]!.length + 1 > chains[i]!.length) chains[i] = [...chains[j]!, ranks[i]!];
  return new Set(chains.reduce<number[]>((best, c) => (c.length > best.length ? c : best), []));
}

/**
 * Ce qui a changé des blocs `before` aux blocs `after`, ou rien. Un bloc porté plusieurs fois s'apparie dans
 * l'ordre où il paraît.
 */
export function compositionDifferences(before: Blocks, after: Blocks, offer: ReportOffer = REPORT_OFFER): CompositionDifferences | undefined {
  const free = before.map((b, i) => ({ b, i, taken: false }));
  const pairs: Array<{ was: number; b: Blocks[number]; a: Blocks[number] }> = [];
  const out: CompositionDifferences = { added: [], removed: [], moved: [], options: [] };
  for (const a of after) {
    const match = free.find((x) => !x.taken && x.b.block === a.block);
    if (!match) out.added.push(blockName(a.block, offer));
    else {
      match.taken = true;
      pairs.push({ was: match.i, b: match.b, a });
    }
  }
  out.removed = free.filter((x) => !x.taken).map((x) => blockName(x.b.block, offer));
  const kept = inOrder(pairs.map((p) => p.was));
  for (const p of pairs) {
    if (!kept.has(p.was)) out.moved.push(blockName(p.a.block, offer));
    const [b, a] = [optionsInWords(p.b.block, p.b.options, offer).join(', '), optionsInWords(p.a.block, p.a.options, offer).join(', ')];
    if (b !== a) out.options.push({ name: blockName(p.a.block, offer), before: b, after: a });
  }
  return out.added.length || out.removed.length || out.moved.length || out.options.length ? out : undefined;
}

/** Un bloc tel qu'il s'ajoute à une composition : ses options à leur valeur par défaut. */
export function newBlock(id: string, offer: ReportOffer = REPORT_OFFER): Blocks[number] {
  const d = offer.blocks.find((b) => b.id === id);
  const options = d ? optionsRead(d, undefined, false) : {};
  return Object.keys(options).length ? { block: id, options: { ...options } } : { block: id };
}
