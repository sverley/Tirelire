/**
 * Lecture de fichiers CSV bancaires : décodage (UTF-8 ou Windows-1252),
 * détection du séparateur, découpage en lignes et cellules (guillemets gérés).
 */

export type Delimiter = ';' | ',' | '\t' | '|';

/**
 * L'encodage d'un texte UTF-16 : par sa marque d'ordre d'octets, sinon par la place des octets nuls,
 * qui, dans un texte surtout latin, occupent presque tous les rangs impairs (petit-boutiste) ou pairs
 * (gros-boutiste). Un texte UTF-32 ou binaire n'est pas reconnu ici.
 */
function utf16De(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const paires = bytes.length >> 1;
  if (paires < 2) return null;
  let pairs = 0;
  let impairs = 0;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    if (bytes[i] === 0) pairs++;
    if (bytes[i + 1] === 0) impairs++;
  }
  if (impairs > paires * 0.3 && pairs < impairs / 4) return 'utf-16le';
  if (pairs > paires * 0.3 && impairs < pairs / 4) return 'utf-16be';
  return null;
}

export function decodeBytes(bytes: Uint8Array, encoding: 'auto' | 'utf-8' | 'windows-1252' = 'auto'): string {
  if (encoding === 'utf-8') return new TextDecoder('utf-8').decode(bytes);
  if (encoding === 'windows-1252') return new TextDecoder('windows-1252').decode(bytes);
  const u16 = utf16De(bytes);
  if (u16) return new TextDecoder(u16).decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function detectDelimiter(text: string): Delimiter {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
  const counts: Array<[Delimiter, number]> = ([';', ',', '\t', '|'] as Delimiter[]).map((d) => [
    d,
    (sample.match(new RegExp(d === '|' ? '\\|' : d === '\t' ? '\\t' : d, 'g')) ?? []).length,
  ]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![1] > 0 ? counts[0]![0] : ';';
}

/** Les lignes lues d'un relevé, et, pour chacune, son numéro dans le fichier, la première valant 1. */
export interface LignesLues {
  rows: string[][];
  lignes: number[];
}

/** Découpe un texte CSV en lignes de cellules. Les lignes vides sont ignorées. */
export function parseCsv(text: string, delimiter?: Delimiter): string[][] {
  return lireCsv(text, delimiter).rows;
}

/**
 * Comme `parseCsv`, avec le numéro de la ligne du fichier où commence chaque ligne lue, comptée comme un
 * éditeur de texte : les lignes vides et les retours à la ligne d'une cellule entre guillemets comptent,
 * CRLF, LF et CR valant chacun une fin de ligne (#664).
 */
export function lireCsv(text: string, delimiter?: Delimiter): LignesLues {
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  const lignes: number[] = [];
  /** La ligne du fichier qu'on lit, et celle où a commencé la ligne de cellules en cours. */
  let ligne = 1;
  let debut = 1;
  const garder = () => {
    if (!row.some((x) => x.trim() !== '')) return;
    rows.push(row);
    lignes.push(debut);
  };
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.startsWith('﻿') ? text.slice(1) : text;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    // Le « \r » d'un CRLF ne compte pas : son « \n » le fait.
    if (c === '\n' || (c === '\r' && src[i + 1] !== '\n')) ligne++;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += c;
      continue;
    }
    if (c === '"') inQuotes = true;
    else if (c === d) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') {
        i++;
        ligne++;
      }
      row.push(cell);
      cell = '';
      garder();
      row = [];
      debut = ligne;
    } else cell += c;
  }
  row.push(cell);
  garder();
  return { rows, lignes };
}
