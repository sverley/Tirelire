/**
 * Lire, dans le libellé d'une opération, ce qui ne change pas d'une occurrence à l'autre : sa
 * contrepartie et son motif de paiement (#511, point 1 ; D95). Le repérage des séries s'en sert pour
 * grouper les opérations (`detectSeries`), et le flux d'une série pour son motif de libellé : ce qui
 * est commun à toutes ses opérations (`commonLabelPattern`, point 5).
 *
 * Rien ne se devine (principe 1.3) : la lecture ne garde que des mots que la banque écrit, et n'en
 * retire que ce qui varie — les montants, les dates, les noms de mois, les références. Elle se calcule
 * à chaque lecture et ne se stocke pas (D89).
 */
import type { Operation } from './model.js';
import { BANK_WORDS } from './automations.js';

/** Ce que la lecture d'un libellé rend : sa contrepartie et son motif de paiement, chacun absent s'il ne se lit pas. */
export interface CounterpartReading {
  counterpart?: string;
  payment?: string;
}

/**
 * Le vocabulaire bancaire retiré de la lecture : celui que le motif proposé retire déjà (`BANK_WORDS`),
 * et les abréviations de même rôle (« CB », « PRLV », « VT ») et les mots-clés des champs.
 */
const NOISE: ReadonlySet<string> = new Set([...BANK_WORDS, 'CB', 'PRLV', 'VT', 'POUR', 'VERS', 'REF', 'MOTIF']);

/** Les noms de mois, en entier ou abrégés, sans accents : ils changent d'une occurrence à l'autre. */
const MONTHS: ReadonlySet<string> = new Set([
  'JANVIER', 'JANV', 'JAN', 'FEVRIER', 'FEVR', 'FEV', 'MARS', 'MAR', 'AVRIL', 'AVR', 'MAI', 'JUIN',
  'JUILLET', 'JUIL', 'AOUT', 'SEPTEMBRE', 'SEPT', 'SEP', 'OCTOBRE', 'OCT', 'NOVEMBRE', 'NOV', 'DECEMBRE', 'DEC',
]);

/** Le texte en capitales, sans accents. */
function upper(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

/** Les mots d'un texte en capitales : la ponctuation et les blancs les séparent (« 401,19 » en donne deux). */
function words(s: string): string[] {
  return s.split(/[^A-Z0-9]+/).filter(Boolean);
}

/** Le mot `ws[i]` est-il le numéro d'un prêt : il porte un chiffre et suit « PRET », « PRET N » ou « PRET NO » ? */
function isLoanNumber(ws: string[], i: number): boolean {
  if (!/\d/.test(ws[i]!)) return false;
  if (ws[i - 1] === 'PRET') return true;
  return (ws[i - 1] === 'N' || ws[i - 1] === 'NO') && ws[i - 2] === 'PRET';
}

/**
 * Le mot `ws[i]` varie-t-il d'une occurrence à l'autre : un nom de mois, ou une référence — un nombre
 * ou un mot qui porte un chiffre, ce qui comprend les montants et les dates —, le numéro d'un prêt
 * excepté ?
 */
function isVariable(ws: string[], i: number): boolean {
  const w = ws[i]!;
  if (MONTHS.has(w)) return true;
  return /\d/.test(w) && !isLoanNumber(ws, i);
}

/** Le mot `ws[i]` ne distingue-t-il rien seul : un mot du vocabulaire bancaire, ou une lettre seule ? */
function isWeak(ws: string[], i: number): boolean {
  return NOISE.has(ws[i]!) || (ws[i]!.length === 1 && !isLoanNumber(ws, i));
}

/**
 * Les mots qui restent d'un texte, sans ce qui varie, sans le vocabulaire bancaire ni les lettres
 * seules ; `undefined` s'il n'en reste aucun. Avec `refs`, les mots qui mêlent lettres et chiffres
 * (« ABONNEMENT2 ») restent.
 */
function significant(text: string, refs = false): string | undefined {
  const ws = words(text);
  const garde = (w: string, i: number) => !isVariable(ws, i) || (refs && /[A-Z]/.test(w) && !MONTHS.has(w));
  const kept = ws.filter((w, i) => garde(w, i) && !NOISE.has(w) && (w.length > 1 || isLoanNumber(ws, i)));
  return kept.length ? kept.join(' ') : undefined;
}

/** Un mot-clé de champ, deux-points collés ou non : « DE: », « POUR : », « MOTIF: », « REF: »… */
const KEYWORD = /(?<![A-Z0-9])([A-Z]+)\s*:/g;

/** La suite des mots d'un champ, par les positions dans `words(upper(texte))` : de `from` compris à `to` exclu. */
interface Span {
  from: number;
  to: number;
}

/** Ce qu'un texte porte : le champ de sa contrepartie s'il a un marqueur, son motif de paiement, son prêt, et ses mots hors du motif. */
interface TextReading {
  marked: boolean;
  counterpart?: string;
  payment?: string;
  loan?: string;
  words?: string;
  /** Un texte qui répète `MOTIF:` sans donner de contrepartie : celle que porte son premier motif, et le motif de paiement (#850, point 2). */
  repeated?: { counterpart: string; payment: string };
  /** Le champ de la contrepartie marquée, et son mot-clé ; les deux champs d'un motif répété ; le champ du motif de paiement. */
  markedSpan?: Span & { key: string };
  motifSpans: Span[];
  paymentSpan?: Span;
}

/**
 * #850, point 2 : un texte qui répète `MOTIF:` (`MOTIF: PROVISIONS M. DUPONT REF: 900 MOTIF: PROVISIONS`).
 * Le dernier donne le motif de paiement, et les mots que le premier porte en plus, la contrepartie.
 * `undefined` si le premier ne reprend pas tous les mots du dernier — ce n'est pas le même motif —, ou
 * n'en porte aucun de plus.
 */
function readRepeated(motifs: string[]): { counterpart: string; payment: string } | undefined {
  if (motifs.length < 2) return undefined;
  const payment = significant(motifs[motifs.length - 1]!);
  const enPlus = significant(motifs[0]!)?.split(' ');
  if (!payment || !enPlus) return undefined;
  for (const w of payment.split(' ')) {
    const i = enPlus.indexOf(w);
    if (i < 0) return undefined;
    enPlus.splice(i, 1);
  }
  return enPlus.length ? { counterpart: enPlus.join(' '), payment } : undefined;
}

function readText(raw: string): TextReading {
  const text = upper(raw);
  const keys = [...text.matchAll(KEYWORD)].map((m) => ({ key: m[1]!, start: m.index!, end: m.index! + m[0].length }));
  // Chaque champ va de son mot-clé au mot-clé suivant.
  const field = (k: (typeof keys)[number], i: number) => text.slice(k.end, keys[i + 1]?.start ?? text.length);
  const out: TextReading = { marked: false, motifSpans: [] };
  const span = (k: (typeof keys)[number], i: number): Span => ({ from: words(text.slice(0, k.end)).length, to: words(text.slice(0, keys[i + 1]?.start ?? text.length)).length });
  let sansMotif = text;
  const motifs: string[] = [];
  let horsMotifs = text.slice(0, keys[0]?.start ?? text.length);
  keys.forEach((k, i) => {
    if (!out.marked && (k.key === 'DE' || k.key === 'POUR' || k.key === 'VERS')) {
      out.marked = true;
      out.markedSpan = { ...span(k, i), key: k.key };
      const c = significant(field(k, i));
      if (c) out.counterpart = c;
    }
    if (k.key === 'MOTIF') {
      motifs.push(field(k, i));
      out.motifSpans.push(span(k, i));
    }
    else horsMotifs += ' ' + text.slice(k.start, keys[i + 1]?.start ?? text.length);
    if (k.key === 'MOTIF' && out.payment === undefined) {
      const p = significant(field(k, i));
      if (p) {
        out.payment = p;
        out.paymentSpan = span(k, i);
      }
      sansMotif = text.slice(0, k.start) + ' ' + text.slice(keys[i + 1]?.start ?? text.length);
    }
  });
  const ws = words(text);
  const at = ws.findIndex((_, i) => isLoanNumber(ws, i));
  if (at >= 0) out.loan = `PRET ${ws[at]}`;
  // Un libellé dont il ne resterait rien garde les mots qui mêlent lettres et chiffres (#511, hypothèse du codeur).
  const w = significant(sansMotif) ?? significant(sansMotif, true);
  if (w) out.words = w;
  const donnee = out.marked ? out.counterpart : (out.loan ?? significant(horsMotifs, true));
  const repeated = donnee ? undefined : readRepeated(motifs);
  if (repeated) out.repeated = repeated;
  return out;
}

/**
 * Point 1 : la contrepartie et le motif de paiement d'une opération, lus sur son libellé, puis sur son
 * libellé complet quand le libellé ne les porte pas.
 *
 * - La contrepartie : ce qui suit `DE:`, `POUR:` ou `VERS:`, jusqu'au mot-clé suivant ; sans ces
 *   marqueurs, pour une échéance de prêt, le prêt et son numéro (« PRET 123 ») ; sinon les mots du
 *   libellé, hors de son motif de paiement — pour un prélèvement, le nom de son créancier ; s'il n'en
 *   resterait rien, ses mots qui mêlent lettres et chiffres restent (« PRLV ABONNEMENT2 »). Un champ
 *   marqué dont il ne reste rien (`VT VERS : 1 VIR PERM 1`) ne donne aucune contrepartie.
 * - Le motif de paiement : ce qui suit `MOTIF:`. Quand le texte le répète et ne donne pas de contrepartie,
 *   le dernier le donne, et les mots que le premier porte en plus donnent la contrepartie (#850,
 *   `readRepeated`) — sauf pour une opération par carte.
 * - Retirés des deux : le vocabulaire bancaire, les montants, les dates, les noms de mois et les
 *   références — les nombres et les mots qui portent des chiffres —, le numéro d'un prêt excepté.
 */
export function readCounterpart(op: Operation): CounterpartReading {
  const vu = lectures.get(op);
  if (vu && vu.label === op.label && vu.details === op.details) return vu.lue;
  const lue = lireContrepartie(op);
  lectures.set(op, { label: op.label, details: op.details, lue });
  return lue;
}

/** Les contreparties déjà lues, tant que les libellés de l'opération sont les mêmes (#823, point 15). */
const lectures = new WeakMap<Operation, { label: string; details: string | undefined; lue: CounterpartReading }>();

function lireContrepartie(op: Operation): CounterpartReading {
  const l = readText(op.label);
  const d = op.details ? readText(op.details) : undefined;
  const repeated = (!l.marked && d?.marked ? d : l).repeated;
  if (repeated && !isCardOperation(op)) return { ...repeated };
  let counterpart: string | undefined;
  if (l.marked) counterpart = l.counterpart;
  else if (d?.marked) counterpart = d.counterpart;
  else counterpart = l.loan ?? l.words;
  const payment = l.payment ?? d?.payment;
  return { ...(counterpart ? { counterpart } : {}), ...(payment ? { payment } : {}) };
}

/** Un mot tel que la banque l'écrit : son texte, son rang, et s'il donne plusieurs mots de `words` (« SŒUR »). */
interface Written {
  text: string;
  token: number;
  split: boolean;
}

/**
 * Les mots d'un texte tels que la banque les écrit, un par mot de `words(upper(texte))` : la casse et les
 * accents restent. Une lettre que `words` ne lit pas (« Œ ») ne coupe pas le mot écrit.
 */
function rawWords(raw: string): Written[] {
  return (raw.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).flatMap((text, token) => {
    const ws = words(upper(text));
    return ws.map(() => ({ text, token, split: ws.length > 1 }));
  });
}

/**
 * Les mots gardés d'un champ (#873, point 1), réunis comme un motif : sans ce qui varie ; un mot du
 * vocabulaire bancaire ou une lettre seule se garde entre deux mots gardés ou au bout du champ, et se
 * retire quand il touche un mot retiré. Les mots qui se suivent se joignent par une espace, les autres
 * par « .* ». `excluded` : des mots du champ qui n'en font pas partie, et comptent comme retirés.
 * `undefined` s'il ne reste aucun mot qui distingue.
 */
function fieldPattern(raw: string, span: Span, excluded: ReadonlySet<number> = new Set()): { pattern: string; from: number } | undefined {
  const ws = words(upper(raw));
  const written = rawWords(raw);
  const at: number[] = [];
  for (let i = span.from; i < span.to; i++) at.push(i);
  // Les morceaux d'un mot coupé ne sont ni faibles ni variables à eux seuls.
  const variable = (i: number) => (written[i]!.split ? /\d/.test(written[i]!.text) : isVariable(ws, i));
  const removed = new Set(at.filter((i) => excluded.has(i) || variable(i)));
  const weak = (i: number) => !written[i]!.split && isWeak(ws, i);
  // Un mot faible retiré fait retirer à son tour celui qui le touche.
  for (let changed = true; changed; ) {
    changed = false;
    for (const i of at) {
      if (removed.has(i) || !weak(i) || !(removed.has(i - 1) || removed.has(i + 1))) continue;
      removed.add(i);
      changed = true;
    }
  }
  const kept = at.filter((i) => !removed.has(i));
  if (!kept.some((i) => !weak(i))) return undefined;
  const pattern = kept.map((i, k) => {
    if (k === 0) return written[i]!.text;
    if (written[i]!.token === written[kept[k - 1]!]!.token) return '';
    return (i === kept[k - 1]! + 1 ? ' ' : '.*') + written[i]!.text;
  });
  return { pattern: pattern.join(''), from: kept[0]! };
}

/** Les motifs tirés des champs d'un libellé (#873), chacun avec le texte d'où il vient et la position de son premier mot. */
export interface FieldPatterns {
  payment?: { pattern: string; from: number; text: string };
  counterpart?: { pattern: string; from: number; text: string };
  /** La contrepartie vient d'un champ `POUR:` ou `VERS:`. */
  addressee?: boolean;
}

/**
 * Le motif de paiement et la contrepartie d'une opération, lus comme `readCounterpart` (D95), mais avec
 * les mots tels que la banque les écrit et dans leur ordre (#873, points 1 à 3).
 */
export function readFieldPatterns(op: Operation): FieldPatterns {
  const texts = [op.label, ...(op.details ? [op.details] : [])].map((raw) => ({ raw, read: readText(raw) }));
  const [l, d] = texts;
  const lue = readCounterpart(op);
  const out: FieldPatterns = {};
  const set = (key: 'payment' | 'counterpart', text: string, f: ReturnType<typeof fieldPattern>) => {
    if (f) out[key] = { ...f, text };
  };
  const repeating = !l!.read.marked && d?.read.marked ? d : l!;
  if (repeating.read.repeated && !isCardOperation(op)) {
    // Le dernier motif donne le motif de paiement, les mots que le premier porte en plus la contrepartie.
    const spans = repeating.read.motifSpans;
    const first = spans[0]!;
    const last = spans[spans.length - 1]!;
    const ws = words(upper(repeating.raw));
    const excluded = new Set<number>();
    for (const w of repeating.read.repeated.payment.split(' ')) {
      for (let i = first.from; i < first.to; i++) {
        if (ws[i] !== w || excluded.has(i)) continue;
        excluded.add(i);
        break;
      }
    }
    set('payment', repeating.raw, fieldPattern(repeating.raw, last));
    set('counterpart', repeating.raw, fieldPattern(repeating.raw, first, excluded));
    return out;
  }
  const paying = l!.read.payment ? l! : d;
  if (paying?.read.paymentSpan) set('payment', paying.raw, fieldPattern(paying.raw, paying.read.paymentSpan));
  if (!lue.counterpart) return out;
  const marked = texts.find((t) => t.read.marked);
  if (marked) {
    const span = marked.read.markedSpan!;
    set('counterpart', marked.raw, fieldPattern(marked.raw, span));
    if (out.counterpart && (span.key === 'POUR' || span.key === 'VERS')) out.addressee = true;
    return out;
  }
  // Sans marqueur : le prêt, ou les mots du libellé hors de son motif de paiement.
  const ws = words(upper(l!.raw));
  const loan = ws.findIndex((_, i) => isLoanNumber(ws, i));
  if (l!.read.loan && loan >= 0) set('counterpart', l!.raw, fieldPattern(l!.raw, { from: loan - (ws[loan - 1] === 'PRET' ? 1 : 2), to: loan + 1 }));
  else {
    // Sans champ, la contrepartie est celle de D95 : sans le vocabulaire bancaire ni les lettres seules.
    const written = rawWords(l!.raw);
    const excluded = new Set(ws.flatMap((_, i) => (!written[i]!.split && isWeak(ws, i) ? [i] : [])));
    const s = l!.read.paymentSpan;
    if (s) for (let i = s.from - 1; i < s.to; i++) excluded.add(i);
    set('counterpart', l!.raw, fieldPattern(l!.raw, { from: 0, to: ws.length }, excluded));
  }
  return out;
}

/** « CARTE » ou « CB » en tête, précédé ou non de « PAIEMENT », « ACHAT » ou « FACTURE », avec ou sans « PAR » ; ni « CARTEL », ni « PRLV COTISATION CARTE ». */
const CARTE_EN_TETE = /^\s*(?:(?:PAIEMENT|ACHAT|FACTURE)\s+(?:PAR\s+)?)?(?:CARTE|CB)(?![A-Z])/;

/**
 * Une opération par carte (#953, point 7) : son libellé, ou son libellé complet, commence comme la banque l'écrit d'un
 * paiement par carte — un relevé peut donner un libellé court, et celui de la banque à part. Elle ne tient lieu
 * d'aucune occurrence, et ne fait une série hebdomadaire qu'à neuf. La règle du même montant lit `isCardLabel`.
 */
export function isCardOperation(op: Operation): boolean {
  return CARTE_EN_TETE.test(upper(op.label)) || (!!op.details && CARTE_EN_TETE.test(upper(op.details)));
}

/** Une opération que son seul libellé dit par carte, commençant par « CARTE » ou « CB » : elle ne fonde une série qu'avec celles du même montant (#511, D95). */
export function isCardLabel(op: Operation): boolean {
  return /^\s*(?:CARTE|CB)(?![A-Z])/.test(upper(op.label));
}

/** Les mots d'un libellé, ce qui varie remplacé par un trou (`null`), qui sépare les parties du motif. */
function labelTokens(op: Operation): (string | null)[] {
  const ws = words(upper(op.label));
  return ws.map((w, i) => (isVariable(ws, i) ? null : w));
}

/** La plus longue suite de mots commune à `a` et `b`, dans l'ordre. */
function commonSubsequence(a: string[], b: string[]): string[] {
  const n = a.length;
  const m = b.length;
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push(a[i]!);
      i++;
      j++;
    } else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/** Les positions, dans `tokens`, de la suite `seq` prise au plus tôt. */
function positionsOf(seq: string[], tokens: (string | null)[]): number[] {
  const out: number[] = [];
  let j = 0;
  for (const w of seq) {
    while (j < tokens.length && tokens[j] !== w) j++;
    out.push(j++);
  }
  return out;
}

/**
 * Point 5 : le motif de libellé de ce qui est commun à toutes les opérations `ops` — les mots que leurs
 * libellés portent tous, dans l'ordre, sans ce qui varie (`readCounterpart`). Les mots qui se suivent
 * dans chaque libellé font une partie ; les parties se joignent par « .* », comme un motif proposé
 * (D24) : « VIR PERM.*MOTIF PROVISIONS ». `undefined` quand il n'en reste rien qui distingue — rien
 * d'autre que du vocabulaire bancaire ou des lettres seules.
 */
export function commonLabelPattern(ops: Operation[]): string | undefined {
  if (!ops.length) return undefined;
  const tokens = ops.map(labelTokens);
  let common = tokens[0]!.filter((w): w is string => w !== null);
  for (const t of tokens.slice(1)) common = commonSubsequence(common, t.filter((w): w is string => w !== null));
  if (!common.some((w) => !NOISE.has(w) && (w.length > 1 || /\d/.test(w)))) return undefined;
  const positions = tokens.map((t) => positionsOf(common, t));
  const parts: string[][] = [];
  common.forEach((w, k) => {
    const suit = k > 0 && positions.every((p) => p[k] === p[k - 1]! + 1);
    if (suit) parts[parts.length - 1]!.push(w);
    else parts.push([w]);
  });
  return parts.map((p) => p.join(' ')).join('.*');
}

/** Les mots par lesquels la banque écrit un paiement par carte ou un virement instantané, et qui ne distinguent rien non plus (#1073, D26). */
const PAYMENT_WORDS: ReadonlySet<string> = new Set(['PAIEMENT', 'ACHAT', 'FACTURE', 'PAR', 'DU', 'INSTANTANE', 'INSTANTANEE']);

/**
 * Le motif d'un automatisme proposé porte-t-il un mot hors du vocabulaire bancaire (#1073, D26) ? Une lettre seule n'en est
 * pas un, comme pour le motif d'une série (`commonLabelPattern`), que cette lecture ne change pas (D95).
 */
export function patternDistinguishes(pattern: string): boolean {
  return words(upper(pattern)).some((w) => !NOISE.has(w) && !PAYMENT_WORDS.has(w) && (w.length > 1 || /\d/.test(w)));
}

/**
 * Point 5 : le nom du flux d'une série, fait des mots de son motif, sans le vocabulaire bancaire, les
 * mots-clés des champs ni les lettres seules ; les mots du motif s'il n'en reste aucun.
 */
export function nameFromCommonPattern(pattern: string): string {
  const ws = pattern.split('.*').join(' ').split(' ').filter(Boolean);
  const kept = ws.filter((w, i) => !NOISE.has(w) && (w.length > 1 || isLoanNumber(ws, i)));
  return (kept.length ? kept : ws).join(' ');
}
