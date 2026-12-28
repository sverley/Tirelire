/**
 * Ce que l'application et la ligne de commande disent d'un LLM (#926), un membre de nature `assistant` : avant de l'autoriser, de lui répondre et de le
 * radier, de ce qu'il a changé, et d'un retour en arrière. Les règles sont dans `assistants.ts`, `copie.ts` et `retour.ts` ; rien ne s'en décide ici.
 */
import type { WaitingAssistant } from './assistants.js';
import { isLiving, KEPT_DAYS, type AssistantReceipt, type LineValue } from './copie.js';
import { SETTINGS_TABLE } from './lignes.js';
import { KIND_ASSISTANT, memberName } from './membres.js';
import type { AssistantChanges, RollbackPlan } from './retour.js';
import type { SqlValue } from './store.js';

// ── Autoriser ─────────────────────────────────────────────────────────────────────────────────

/** Où se trouve l'archive de la ligne de commande (D105). */
export const COMMAND_LINE_ADDRESS = 'https://github.com/sverley/Tirelire/releases/latest';

/** Ce qui se dit avant qu'une invitation de LLM n'existe : une phrase par ligne. */
export const LLM_WARNINGS: readonly string[] = [
  'Il lira toutes les données de ce jeu, et de lui seul. Ce qu’il lit, son fournisseur le reçoit, et peut le garder.',
  'Il pourra modifier ces données, sans accord sur un appareil. Il ne fait entrer ni ne radie personne.',
  `Pendant ${KEPT_DAYS} jours, vous pourrez revenir en arrière sur ce qu’il a changé. Vous pourrez le radier à tout moment.`,
  'Il travaille sur une copie de ces données, en clair, sur la machine où il tourne.',
  'Il lui faut la ligne de commande de Tirelire, jointe à chaque version publiée.',
];

/** Ce que vaut l'invitation d'un LLM, à dire avec elle. */
export const LLM_INVITATION_TEXT = 'Ce texte n’ouvre rien sans votre approbation : collez-le dans la conversation avec le LLM. Ne donnez jamais à un LLM votre code, votre passkey ni une clé : il n’en a pas besoin.';

/** Ce qu'approuver un LLM entraîne. */
export const LLM_ASKING_TEXT = 'Il lira toutes ces données, son fournisseur les recevra, et il pourra les modifier.';

/** À dire devant une demande faite sur l'invitation d'un appareil. */
export const LLM_AS_DEVICE_WARNING = 'Si c’est un LLM, refusez, et passez par « Autoriser un LLM » : approuvé comme appareil, ce qu’il change ne se défait pas.';

/** Ce que radier ces LLM ne reprend pas, et ce qui peut se défaire ; `names` : leurs noms, tels qu'ils se citent. */
export function llmRemovalText(names: readonly string[]): string {
  const s = names.length > 1;
  return `Ce que ${names.join(', ')}, ${s ? 'leurs fournisseurs' : 'son fournisseur'} et la conversation ont gardé ne se reprend pas. Ce ${s ? 'qu’ils ont' : 'qu’il a'} écrit reste dans vos données : « Revenir en arrière » peut le défaire, avant de ${s ? 'les' : 'le'} radier comme après.`;
}

// ── Dire ce qu'il a changé ────────────────────────────────────────────────────────────────────

const nomme = ({ name }: { name: string }) => `« ${memberName(name, KIND_ASSISTANT)} »`;
const lignes = (n: number, dit: string) => (n ? [`${n} ligne${n > 1 ? 's' : ''} ${dit}${n > 1 ? 's' : ''}`] : []);

/** Ce qu'une réception a apporté d'un LLM. */
export function llmReceiptText(r: AssistantReceipt): string {
  return `Le LLM ${nomme(r)} a changé vos données : ${[...lignes(r.added, 'ajoutée'), ...lignes(r.modified, 'modifiée'), ...lignes(r.deleted, 'supprimée')].join(', ')}.`;
}

/** Ce qu'un LLM a écrit et qui attend. `here` : ce LLM est cette instance, dont les écritures attendent chez l'autre. */
export const llmWaitingText = (w: WaitingAssistant, here = false): string =>
  here
    ? 'Ce que ce LLM a écrit attend sur l’autre appareil, à qui il manque des données : synchronisez-le d’abord avec les autres appareils.'
    : `Ce que le LLM ${nomme(w)} a écrit attend : il l’a fait d’après des données que cet appareil n’a pas. Synchronisez l’appareil qui les a, puis celui-ci, ou demandez-lui un paquet.`;

/** Des lignes qu'un LLM donnait au nom d'un autre, et qui ne sont pas écrites. */
export const llmSetAsideText = (n: number): string =>
  `${n} ligne${n > 1 ? 's' : ''} qu’un LLM donnait au nom d’un autre membre ${n > 1 ? 'ont été écartées' : 'a été écartée'} : rien n’en est écrit. Si elle${n > 1 ? 's sont' : ' est'} d’un de vos appareils, synchronisez-le : il l${n > 1 ? 'es' : 'a'} donnera lui-même. Si cela se répète, radiez ce LLM.`;

/** Combien de lignes un LLM a changées que l'on n'a pas récrites depuis, et le jour de la dernière. */
export function llmChangeSummary({ lines }: Pick<AssistantChanges, 'lines'>): { lines: number; lastDay?: string } {
  const lastDay = lines.reduce((d, l) => (l.day > d ? l.day : d), '');
  return { lines: lines.length, ...(lastDay ? { lastDay } : {}) };
}

/** Une colonne d'une ligne changée ; `before` absent : la version d'avant n'est plus là. */
export interface ChangedColumn {
  column: string;
  before?: SqlValue;
  after: SqlValue;
}
/** Ce qui est arrivé à une ligne, ou à une part. `restored` : elle était supprimée, et revient. */
export type ChangeKind = 'added' | 'modified' | 'deleted' | 'restored' | 'unchanged';
export interface ChangeReading {
  change: ChangeKind;
  columns: ChangedColumn[];
  /** D'une ventilation : chacune de ses parts, d'avant comme d'après. */
  parts?: Array<{ id: string; change: ChangeKind; columns: ChangedColumn[] }>;
}

type Cols = Record<string, SqlValue>;
const vivante = (v: Cols | null | undefined): v is Cols => !!v && isLiving(v);

/** Deux versions d'une même ligne ou d'une même part, colonne par colonne. La suppression se dit par `change`, jamais parmi les colonnes. */
function comparer(before: Cols | null | undefined, after: Cols | null): Omit<ChangeReading, 'parts'> {
  const [etait, est] = [vivante(before), vivante(after)];
  const change: ChangeKind = before === undefined ? (est ? 'modified' : 'deleted') : est ? (etait ? 'modified' : before ? 'restored' : 'added') : 'deleted';
  const noms = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].filter((c) => c !== 'deleted_at');
  // Supprimée, une ligne garde ses colonnes dans le fichier : ce qu'elle valait se lit d'avant, et rien ne la suit.
  const columns = noms.map((column): ChangedColumn => {
    const apres = est ? (after![column] ?? null) : null;
    if (before === undefined) return { column, after: est ? apres : (after?.[column] ?? null) };
    return { column, before: before?.[column] ?? null, after: apres };
  });
  // D'une ligne ajoutée, supprimée ou rétablie, tout se dit ; d'une modifiée, ce qui diffère.
  const dites = columns.filter((c) => (change === 'modified' && 'before' in c ? c.before !== c.after : c.before != null || c.after !== null));
  return { change: change === 'modified' && before !== undefined && !dites.length ? 'unchanged' : change, columns: dites };
}

/** Ce qui distingue deux versions d'une ligne, telles que `assistantChanges` et `planRollback` les rendent. `before` absent : elle n'est plus gardée, ou n'est jamais arrivée. */
export function readChange(table: string, before: LineValue | undefined, after: LineValue): ChangeReading {
  if (Array.isArray(before) || Array.isArray(after)) {
    const [avant, apres] = [before, after].map((v) => (Array.isArray(v) ? v : []));
    const parts = [...new Set([...avant!, ...apres!].map((p) => p.id))].map((id) => {
      const [a, b] = [avant!, apres!].map((l) => l.find((p) => p.id === id)?.v ?? null);
      return { id, ...comparer(before === undefined ? undefined : a, b!) };
    });
    const change = before === undefined ? (apres!.length ? 'modified' : 'deleted') : !avant!.length ? 'added' : !apres!.length ? 'deleted' : 'modified';
    return { change, columns: [], parts };
  }
  // Un réglage que personne n'avait écrit valait son défaut : il a changé, il n'est pas né.
  if (table === SETTINGS_TABLE && before === null) return comparer({}, after);
  return comparer(before, after);
}

// ── Revenir en arrière ────────────────────────────────────────────────────────────────────────

/** Ce que le retour ne défait pas (#921) : une phrase par ligne. */
export const ROLLBACK_LIMITS: readonly string[] = [
  'une ligne que vous avez modifiée après lui : elle reste entière, avec ce qu’il y avait mis et que vous n’avez pas corrigé ;',
  `ce qui date de plus de ${KEPT_DAYS} jours ;`,
  'ce que vous avez fait hors de l’application en vous fiant à lui, un virement à la banque par exemple ;',
  'ce que le LLM, son fournisseur ou la conversation ont lu ;',
  'les fichiers enregistrés entre-temps, qui gardent ses modifications ;',
  'le retour lui-même : il ne s’annule pas.',
];

/** À dire avant un retour. */
export const ROLLBACK_SYNC_FIRST = 'Si vos autres appareils ont pu modifier ces données entre-temps, synchronisez d’abord. Vous pouvez aussi continuer sans.';
/** Le LLM est encore du groupe. */
export const ROLLBACK_STILL_THERE = 'Ce LLM est encore autorisé : il peut encore écrire. Le radier d’abord l’arrête.';
/** Ce qui se fait après un retour. */
export const ROLLBACK_NEXT = 'Vos autres appareils l’auront à leur prochaine synchronisation, ou par un paquet.';
/** Un retour sur ce LLM ne changerait aucune ligne. */
export const rollbackEmptyText = ({ name, since }: Pick<RollbackPlan, 'name' | 'since'>): string => `Rien n’est à défaire de ce que le LLM ${nomme({ name })} a changé${since ? ' depuis ce jour' : ''}.`;
export const rollbackIsEmpty = (p: Pick<RollbackPlan, 'restored' | 'removed'>): boolean => !p.restored.length && !p.removed.length;
