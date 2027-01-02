/**
 * La recherche sur le libellé (#1075, D36) : floue par défaut — chaque mot du texte se trouve dans le libellé de la
 * banque, dans n'importe quel ordre, sans que casse, accents, ponctuation ni blancs comptent —, exacte quand le texte est
 * une expression régulière. Les deux s'enregistrent dans `labelPattern`, que `selects` éprouve (`automations.ts`) : la
 * floue s'y écrit sous une forme que ce module seul produit, et qu'il relit comme le texte tapé.
 */

/** Ce que vaut une lettre tapée : elle-même, accentuée ou non. */
const ACCENTED = ['aàâäáãå', 'cç', 'eéèêë', 'iîïíì', 'nñ', 'oôöóòõ', 'uùûüú', 'yÿý'];

/** N'importe où dans le texte. */
const ANYWHERE = '[\\s\\S]*';
/** Au début d'un mot du texte : au début, ou après ce qui n'est ni une lettre, ni un chiffre, ni un accent. */
const WORD_START = `(?:${ANYWHERE}[^0-9a-zß-öø-ÿœ\\u0300-\\u036f])?`;
/** Un texte sans mot ne retient rien. */
const NOTHING = '(?!)';

const wordsOf = (text: string): string[] => text.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Une lettre, ou l'une de ses accentuées ; celle qui est tapée vient en tête, et se relit. */
function letter(c: string): string {
  const low = c.toLowerCase();
  const same = ACCENTED.find((letters) => letters.includes(low));
  if (same) return `[${c}${same.replace(low, '')}]`;
  // Hors de la liste, la lettre de base : celle que le libellé normalisé garde, l'accent retiré (`normalizeLabel`).
  const base = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return base !== c && [...base].length === 1 ? `[${c}${base}]` : c;
}

/** Un mot de trois caractères ou plus se trouve aussi dans un mot du libellé ; un plus court n'en reconnaît que le début. */
function word(w: string): string {
  const letters = [...w];
  return `(?=${letters.length > 2 ? ANYWHERE : WORD_START}${letters.map(letter).join('')})`;
}

/**
 * L'expression régulière d'une recherche floue : l'un ou l'autre de ces textes. Un texte vide ne compte pas ; sans texte,
 * `undefined`. Un texte sans lettre ni chiffre ne retient aucune opération (`hasWordlessText`).
 */
export function fuzzyPattern(texts: readonly string[]): string | undefined {
  const found = texts.filter((t) => t.trim()).map((t) => wordsOf(t).map(word).join('') || NOTHING);
  return found.length ? `^${found.length === 1 ? found[0] : `(?:${found.join('|')})`}` : undefined;
}

/** Les textes d'une recherche floue, relus de son expression ; `undefined` pour toute expression que `fuzzyPattern` n'a pas écrite. */
function fuzzyTexts(pattern: string): string[] | undefined {
  if (!pattern.startsWith('^(?')) return undefined;
  const body = pattern.startsWith('^(?:') ? pattern.slice(4, -1) : pattern.slice(1);
  const texts = body.split('|').map((alternative) =>
    alternative
      .split('(?=')
      .slice(1)
      .map((w) => w.replace(WORD_START, '').replace(ANYWHERE, '').replace(/\[(.)[^\]]*\]/gu, '$1').slice(0, -1))
      .join(' '),
  );
  // Une expression qui n'est pas exactement celle de ces textes est celle de l'utilisateur.
  return fuzzyPattern(texts.map((t) => t || '*')) === pattern ? texts : undefined;
}

/** Le critère de libellé d'une sélection, tel que la recherche le montre. */
export interface LabelSearch {
  /** Floue : l'un ou l'autre de ces textes, leurs mots séparés par une espace. Exacte : l'expression régulière seule. */
  texts: string[];
  /** Le texte est une expression régulière. */
  exact: boolean;
}

/** Relit un `labelPattern` : flou s'il a été écrit comme tel, sinon exact, tel quel ; sans motif, aucun texte. */
export function readLabelSearch(pattern: string | undefined): LabelSearch {
  if (!pattern?.trim()) return { texts: [], exact: false };
  const texts = fuzzyTexts(pattern.trim());
  return texts ? { texts, exact: false } : { texts: [pattern], exact: true };
}

/** Une recherche floue a-t-elle un texte sans lettre ni chiffre ? Elle ne s'enregistre pas. */
export function hasWordlessText(pattern: string | undefined): boolean {
  const { texts, exact } = readLabelSearch(pattern);
  return !exact && texts.includes('');
}

export const WORDLESS_TEXT = 'Un texte sans lettre ni chiffre ne retient aucune opération, et ne s’enregistre pas.';
