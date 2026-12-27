/**
 * Le fichier que l'on enregistre, chiffré (D107, #902, #940) : un jeu de données ou un budget JSON dans l'enveloppe
 * `.tirelire`. Le cœur reçoit et rend des octets et du texte ; il ne range rien.
 *
 * C'est un texte JSON, `{ format, v, serrures, iv, blob }`. `blob` est le contenu, tel quel, compressé (deflate-raw) puis
 * chiffré en AES-256-GCM avec la clé du fichier, 32 octets tirés au sort à chaque fois. Cette clé ne s'écrit que fermée,
 * une fois par serrure, `{ par, iv, cle }` : par ce qu'un code de secours ou une passkey donne (`fileKeyFromSecret`), ou par
 * la clé d'un jeu, dont la serrure porte aussi l'empreinte, `kid`. L'écriture exacte est dans
 * `docs/format-fichier-chiffre.md`.
 *
 * Ce qu'une version publiée a enregistré se relira toujours (D30) : toute autre écriture prend un `v` plus grand. Un champ
 * ou une sorte de serrure de plus ne le change pas : ils s'ignorent.
 */
import { LIEU } from '#lieu';
import { BUDGET_JSON_FORMAT } from './budget-json.js';
import { auHasard, chiffrer, compresser, dechiffrer, decompresser, deriver, enc, fromBase64Url, TAILLE_CLE, TAILLE_IV, toBase64Url, type Chiffre } from './chiffrement.js';
import { datasetKey, isDatasetKey, keyFingerprint } from './enveloppe.js';
import { datasetKeys } from './radier.js';
import type { LedgerStore } from './store.js';

/** Marqueur du fichier chiffré. */
export const SEALED_FILE_FORMAT = 'tirelire-fichier';
/** Sa version : la sienne, ni celle du fichier SQLite, ni celle du budget JSON. */
export const SEALED_FILE_VERSION = 1;

/** Ce que l'étiquette tire de la clé d'un jeu ; celles du code et de la passkey sont dans `cle-profil.ts`. */
const ETIQUETTE_DU_JEU = 'tirelire/fichier/jeu/v1';
/** La marque d'authenticité d'AES-GCM, à la fin de chaque chiffré. */
const TAILLE_MARQUE = 16;
const TAILLE_KID = 16;

/** Par quoi un fichier chiffré s'ouvre, dans ses mots. */
export type FileOpener = 'code' | 'passkey' | 'jeu';
/** Une clé qui ferme ou ouvre un fichier : ce que `fileKeyFromSecret` tire d'un code ou d'une passkey, ou la clé d'un jeu. */
export type FileKey = { code: Uint8Array } | { passkey: Uint8Array } | { jeu: string };

/** Ce qu'est un contenu, sans rien ouvrir : `sealed`, un fichier chiffré ; `dataset`, un fichier SQLite ; `budget`, un budget JSON. */
export type FileKind =
  | {
      kind: 'sealed';
      /** Par quoi il s'ouvre ; vide s'il est refusé. */
      openers: FileOpener[];
      /** Il ne s'ouvrira avec aucune clé : abîmé, ou d'une version plus récente. */
      refused?: 'abime' | 'recent';
    }
  | { kind: 'dataset' | 'budget' | 'other' };

export type SealedFileRefusal = 'sans-cle' | 'cle-impropre' | 'aucune-cle' | 'mauvais-secret' | 'abime' | 'recent' | 'etranger';

const PAR_QUOI: Record<FileOpener, string> = {
  code: 'avec le code de secours de l’appareil qui l’a enregistré',
  passkey: 'avec sa passkey',
  jeu: 'sans rien demander sur un appareil relié au même jeu de données',
};

const MESSAGES = {
  'sans-cle': 'Ce fichier ne s’enregistre pas : rien ici ne permettrait de le rouvrir. Rien n’a été enregistré.',
  'cle-impropre': 'Ce fichier ne s’enregistre pas : ce qui devait le rouvrir n’est pas une clé. Rien n’a été enregistré.',
  abime: 'Ce fichier chiffré est abîmé : il n’est plus tel que Tirelire l’a enregistré. Prenez-en une autre copie, ou enregistrez-le de nouveau. Rien n’a changé.',
  recent: `Ce fichier chiffré vient d’une version plus récente de Tirelire. Pour l’ouvrir, ${LIEU.mettezAJour}. Rien n’a changé.`,
  etranger: 'Ce n’est pas un fichier chiffré de Tirelire, ou il n’en reste pas assez pour le reconnaître. Rien n’a changé.',
};
const SI_ABIME = 'Si c’est bien le cas, le fichier est peut-être abîmé : essayez une autre façon de l’ouvrir, ou une autre copie. Rien n’a changé.';
const MAUVAIS = {
  code: `Ce code n’ouvre pas ce fichier. Vérifiez que vous l’avez recopié en entier, et que c’est celui de l’appareil qui a enregistré le fichier. ${SI_ABIME}`,
  passkey: `Cette passkey n’ouvre pas ce fichier. Vérifiez que c’est celle de l’appareil qui a enregistré le fichier. ${SI_ABIME}`,
  deux: `Ni ce code, ni cette passkey n’ouvrent ce fichier. Vérifiez que ce sont ceux de l’appareil qui a enregistré le fichier. ${SI_ABIME}`,
};

/** Rien ne s'est ouvert, ou rien n'a été fermé : `reason` dit pourquoi, le message le dit à l'utilisateur, sans rien de ce que le fichier porte. */
export class SealedFileRefused extends Error {
  constructor(
    readonly reason: SealedFileRefusal,
    message: string,
  ) {
    super(message);
    this.name = 'SealedFileRefused';
  }
}
const refus = (r: keyof typeof MESSAGES) => new SealedFileRefused(r, MESSAGES[r]);

// ── Les serrures ──────────────────────────────────────────────────────────────────────────────

/** De quoi fermer ou ouvrir une serrure : sa sorte, la clé qui la chiffre et, pour un jeu, son empreinte. */
interface Clef {
  par: FileOpener;
  cle: Uint8Array;
  kid?: string;
}

const estUneCle = (b: unknown): b is Uint8Array => ArrayBuffer.isView(b) && b.byteLength === TAILLE_CLE;

/** La clef que donne cette clé, ou `undefined` si ce n'en est pas une. */
function clefDe(k: FileKey): Clef | undefined {
  if ('jeu' in k) return isDatasetKey(k.jeu) ? { par: 'jeu', cle: deriver(fromBase64Url(k.jeu)!, ETIQUETTE_DU_JEU, TAILLE_CLE), kid: keyFingerprint(k.jeu) } : undefined;
  const [par, cle] = 'code' in k ? (['code', k.code] as const) : (['passkey', k.passkey] as const);
  return estUneCle(cle) ? { par, cle } : undefined;
}

/** Ce que le contenu authentifie : `format` et `v`, un par ligne. */
const DU_CONTENU = enc.encode(`${SEALED_FILE_FORMAT}\n${SEALED_FILE_VERSION}`);
/** Ce qu'une serrure authentifie : la même chose, sa sorte et, pour un jeu, son `kid`. */
const deLaSerrure = ({ par, kid }: Pick<Clef, 'par' | 'kid'>) => enc.encode([SEALED_FILE_FORMAT, SEALED_FILE_VERSION, par, ...(kid === undefined ? [] : [kid])].join('\n'));

/** Ferme un contenu — un fichier SQLite ou un budget JSON, tel quel — : chacune des clés données l'ouvrira seule. Refuse (`SealedFileRefused`) sans clé. */
export async function sealFile(contenu: Uint8Array, cles: readonly FileKey[]): Promise<string> {
  if (!cles.length) throw refus('sans-cle');
  const clefs = cles.map((k) => {
    const clef = clefDe(k);
    if (!clef) throw refus('cle-impropre');
    return clef;
  });
  const cleDuFichier = auHasard(TAILLE_CLE);
  const serrures = [];
  for (const clef of clefs) {
    const { iv, blob } = await chiffrer(clef.cle, deLaSerrure(clef), cleDuFichier);
    serrures.push({ par: clef.par, ...(clef.kid === undefined ? {} : { kid: clef.kid }), iv: toBase64Url(iv), cle: toBase64Url(blob) });
  }
  const { iv, blob } = await chiffrer(cleDuFichier, DU_CONTENU, await compresser(contenu));
  return JSON.stringify({ format: SEALED_FILE_FORMAT, v: SEALED_FILE_VERSION, serrures, iv: toBase64Url(iv), blob: toBase64Url(blob) });
}

// ── Reconnaître ───────────────────────────────────────────────────────────────────────────────

interface Serrure extends Chiffre {
  par: FileOpener;
  kid?: string;
}
/** Un fichier chiffré, lu sans l'ouvrir : ses serrures connues et lisibles, et s'il en a d'illisibles. */
type Lu = { refused: 'abime' | 'recent' } | { refused?: undefined; serrures: Serrure[]; illisible: boolean; contenu: Chiffre };

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Un `iv` et un chiffré d'au moins `octets`, ou `undefined`. */
function lireChiffre(iv: unknown, blob: unknown, octets: number, exact = false): Chiffre | undefined {
  const [i, b] = [fromBase64Url(iv), fromBase64Url(blob)];
  return i?.length === TAILLE_IV && b && (exact ? b.length === octets : b.length >= octets) ? { iv: i, blob: b } : undefined;
}

function lireLesSerrures(v: unknown): { serrures: Serrure[]; illisible: boolean } {
  const serrures: Serrure[] = [];
  if (!Array.isArray(v) || !v.length) return { serrures, illisible: true };
  let illisible = false;
  for (const s of v as unknown[]) {
    const par = estObjet(s) ? s['par'] : undefined;
    if (par !== 'code' && par !== 'passkey' && par !== 'jeu') {
      // Une sorte que cette version ne connaît pas s'ignore ; ce qui n'en dit aucune est abîmé.
      if (typeof par !== 'string') illisible = true;
      continue;
    }
    const { iv, cle, kid } = s as Record<string, unknown>;
    const chiffre = lireChiffre(iv, cle, TAILLE_CLE + TAILLE_MARQUE, true);
    if (!chiffre || (par === 'jeu' && fromBase64Url(kid)?.length !== TAILLE_KID)) illisible = true;
    else serrures.push({ par, ...chiffre, ...(par === 'jeu' ? { kid: kid as string } : {}) });
  }
  return { serrures, illisible };
}

/** Ce que porte un texte JSON, s'il se lit. */
function lireJson(texte: string): unknown {
  try {
    return JSON.parse(texte) as unknown;
  } catch {
    return undefined;
  }
}

/** Le début d'un fichier chiffré, tel qu'il s'écrit : ce qui le fait reconnaître quand il est tronqué. */
const DEBUT = /^\s*\{\s*"format"\s*:\s*"tirelire-f/;

/** Ce contenu, lu comme un fichier chiffré ; `undefined` si ce n'en est pas un. */
function lireScelle(texte: string, json: unknown): Lu | undefined {
  if (!estObjet(json)) return DEBUT.test(texte) ? { refused: 'abime' } : undefined;
  const { format, v } = json;
  // Un marqueur changé ne le fait pas passer pour autre chose : `serrures` et `blob` ensemble ne sont qu'à lui.
  if (format !== SEALED_FILE_FORMAT) return 'serrures' in json && 'blob' in json ? { refused: 'abime' } : undefined;
  if (Number.isInteger(v) && (v as number) > SEALED_FILE_VERSION) return { refused: 'recent' };
  const contenu = lireChiffre(json['iv'], json['blob'], TAILLE_MARQUE);
  const { serrures, illisible } = lireLesSerrures(json['serrures']);
  if (v !== SEALED_FILE_VERSION || !contenu || (illisible && !serrures.length)) return { refused: 'abime' };
  return { serrures, illisible, contenu };
}

const SQLITE = enc.encode('SQLite format 3\0');
const estSqlite = (o: Uint8Array) => SQLITE.every((b, i) => o[i] === b);
const enTexte = (contenu: Uint8Array | string) => (typeof contenu === 'string' ? contenu : new TextDecoder().decode(contenu));

/** Dit d'un contenu ce qu'il est, sans rien ouvrir, et d'un fichier chiffré par quoi il s'ouvre. */
export function readFileKind(contenu: Uint8Array | string): FileKind {
  if (typeof contenu !== 'string' && estSqlite(contenu)) return { kind: 'dataset' };
  const texte = enTexte(contenu);
  const json = lireJson(texte);
  const lu = lireScelle(texte, json);
  if (lu) return lu.refused ? { kind: 'sealed', openers: [], refused: lu.refused } : { kind: 'sealed', openers: [...new Set(lu.serrures.map((s) => s.par))] };
  return { kind: estObjet(json) && json['format'] === BUDGET_JSON_FORMAT ? 'budget' : 'other' };
}

// ── Ouvrir ────────────────────────────────────────────────────────────────────────────────────

/** Ce qui ferme un fichier de ce jeu : sa clé d'aujourd'hui, et elle seule, car un appareil radié tient celles d'avant ; rien si l'instance n'est pas reliée. */
export function datasetFileKeys(store: Pick<LedgerStore, 'getLocal'>): FileKey[] {
  const cle = datasetKey(store);
  return cle === undefined ? [] : [{ jeu: cle }];
}

/** Ce qui ouvre un fichier de ce jeu : sa clé d'aujourd'hui, puis celles d'avant, qui ont pu le fermer (#923). */
export function datasetOpeningKeys(store: Pick<LedgerStore, 'getLocal'>): FileKey[] {
  return datasetKeys(store).map(({ key }) => ({ jeu: key }));
}

/** Ce que porte un fichier chiffré : ses octets, tels qu'ils ont été fermés, et ce qu'ils sont. */
export interface OpenedFile {
  kind: FileKind['kind'];
  bytes: Uint8Array;
}

function sansClef(serrures: readonly Serrure[]): SealedFileRefused {
  const par = [...new Set(serrures.map((s) => PAR_QUOI[s.par]))];
  const suite = par.length ? `Il s’ouvre ${par.length > 1 ? `${par.slice(0, -1).join(', ')}, ou ${par.at(-1)!}` : par[0]!}.` : `Il s’ouvre d’une façon que cette version ne connaît pas : ${LIEU.mettezAJour}.`;
  return new SealedFileRefused('aucune-cle', `Ce fichier est chiffré, et rien de ce que Tirelire a ici ne l’ouvre. ${suite} Rien n’a changé.`);
}

/**
 * Ouvre un fichier chiffré avec l'une des clés données, de plusieurs profils ou de plusieurs jeux : celle qui l'ouvre se
 * trouve. Rien ne s'ouvre à demi : refuse (`SealedFileRefused`), en disant pourquoi et quoi faire.
 *
 * Une serrure abîmée échoue comme un mauvais code ou une mauvaise passkey, et le refus le laisse entendre. Celle d'un jeu
 * porte l'empreinte de sa clé : si elle ne s'ouvre pas avec cette clé, c'est qu'elle est abîmée.
 */
export async function openSealedFile(contenu: Uint8Array | string, cles: readonly FileKey[]): Promise<OpenedFile> {
  const texte = enTexte(contenu);
  const lu = lireScelle(texte, lireJson(texte));
  if (!lu) throw refus('etranger');
  if (lu.refused) throw refus(lu.refused);
  const mauvais = new Set<'code' | 'passkey'>();
  let abime = false;
  for (const k of cles) {
    const clef = clefDe(k);
    if (!clef) continue;
    for (const s of lu.serrures) {
      if (s.par !== clef.par || s.kid !== clef.kid) continue;
      const cleDuFichier = await dechiffrer(clef.cle, deLaSerrure(clef), s);
      if (!cleDuFichier) {
        if (clef.par === 'jeu') abime = true;
        else mauvais.add(clef.par);
        continue;
      }
      const bytes = await lireContenu(cleDuFichier, lu.contenu);
      if (bytes) return { kind: readFileKind(bytes).kind, bytes };
      abime = true;
    }
  }
  if (abime) throw refus('abime');
  if (mauvais.size) throw new SealedFileRefused('mauvais-secret', MAUVAIS[mauvais.size > 1 ? 'deux' : [...mauvais][0]!]);
  throw lu.illisible ? refus('abime') : sansClef(lu.serrures);
}

async function lireContenu(cle: Uint8Array, chiffre: Chiffre): Promise<Uint8Array | undefined> {
  const clair = await dechiffrer(cle, DU_CONTENU, chiffre);
  return clair && (await decompresser(clair).catch(() => undefined));
}
