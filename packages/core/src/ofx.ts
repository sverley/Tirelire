/**
 * Lecture d'un fichier OFX (ou QFX) : les relevés de comptes bancaires (`STMTRS`) et de cartes
 * (`CCSTMTRS`) qu'il porte, et leurs opérations (`STMTTRN`).
 *
 * Deux formes se lisent de la même façon : la version 1 (en-tête `OFXHEADER:100`, balises
 * de valeur sans fermeture) et la version 2 (XML, toutes les balises fermées). L'opération lue
 * est une ligne de relevé comme celle d'un CSV (`ParsedRow`) : sa clé est celle de D09, calculée
 * par `prepareImport` sur ses date, montant, libellé et compte. L'identifiant de transaction de
 * la banque (`FITID`), le type, les soldes et les autres dates ne se lisent pas.
 */
import type { Cents, ISODate, Ledger } from './model.js';
import { jourExistant } from './dates.js';
import { decodeBytes } from './csv.js';
import { prepareImport, type ImportPreparation, type ParsedRow } from './importer.js';

/** Un compte ou une carte du fichier, tel que l'écran de l'import le montre. */
export interface OfxCompte {
  /** `ACCTID` ; vide quand le relevé n'en porte pas. Sert de clé de compte aux opérations lues. */
  numero: string;
  /** `CURDEF` en majuscules ; « EUR » quand le relevé n'en déclare pas. */
  devise: string;
  /** Le relevé est en euros : seul un compte en euros s'importe. */
  euro: boolean;
  /** Le relevé est celui d'une carte (`CCSTMTRS`) plutôt que d'un compte bancaire (`STMTRS`). */
  carte: boolean;
  /** Nombre de ses opérations lisibles. */
  operations: number;
}

export interface OfxLecture {
  /** Chaque compte du fichier, une fois, dans l'ordre où le fichier les donne. */
  comptes: OfxCompte[];
  /** Les opérations lisibles ; `line` est leur rang dans le fichier, à partir de 1. */
  rows: ParsedRow[];
  /** Les opérations dont la date ou le montant ne se lit pas ; `line` est leur rang dans le fichier. */
  errors: Array<{ line: number; message: string }>;
}

// ---------------------------------------------------------------------------
// Reconnaissance
// ---------------------------------------------------------------------------

/**
 * Le contenu est-il un OFX ? Version 1 : il s'ouvre sur l'en-tête `OFXHEADER:`. Version 2 : il
 * s'ouvre (après la déclaration XML et l'instruction `<?OFX …?>`) sur l'élément `<OFX>`.
 * Ne dépend pas de l'extension du fichier.
 */
export function estOfx(texte: string): boolean {
  const t = texte.replace(/^﻿/, '');
  if (/^\s*OFXHEADER\s*:/i.test(t)) return true;
  return /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<\?OFX[^>]*\?>\s*)?<OFX[\s>]/i.test(t);
}

/** Reconnaît un OFX dans les premiers octets d'un fichier, sans décoder le fichier entier. */
export function octetsOfx(octets: Uint8Array): boolean {
  return estOfx(decodeBytes(octets.subarray(0, 4096)));
}

/**
 * Lit un fichier OFX donné en octets (UTF-8 ou Windows-1252 / ISO-8859-1). `undefined` quand le
 * contenu n'est pas un OFX : l'appelant suit alors le chemin du CSV ou de l'Excel.
 */
export function lireOctetsOfx(octets: Uint8Array): OfxLecture | undefined {
  if (!octetsOfx(octets)) return undefined;
  return lireOfx(decodeBytes(octets));
}

// ---------------------------------------------------------------------------
// Découpage en éléments
// ---------------------------------------------------------------------------

interface Noeud {
  nom: string;
  /** Valeur d'un élément feuille ; `undefined` pour un élément qui en contient d'autres. */
  valeur?: string;
  enfants: Noeud[];
}

/** Les éléments des relevés qui en contiennent d'autres : un fichier tronqué ne les ferme pas toujours. */
const AGREGATS = new Set(['OFX', 'SIGNONMSGSRSV1', 'SONRS', 'STATUS', 'BANKMSGSRSV1', 'CREDITCARDMSGSRSV1', 'STMTTRNRS', 'CCSTMTTRNRS', 'STMTRS', 'CCSTMTRS', 'BANKACCTFROM', 'CCACCTFROM', 'BANKTRANLIST', 'STMTTRN', 'PAYEE', 'LEDGERBAL', 'AVAILBAL']);

const ENTITES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Décode les entités (`&amp;`, `&lt;`, `&#233;`…) d'un coup ; une entité inconnue reste telle quelle. */
export function decoderEntites(s: string): string {
  return s.replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z]+));/g, (tout, dec?: string, hex?: string, nom?: string) => {
    if (nom !== undefined) {
      const cle = nom.toLowerCase();
      // Une clé propre à la table : `&constructor;` n'est pas une entité.
      return Object.prototype.hasOwnProperty.call(ENTITES, cle) ? ENTITES[cle]! : tout;
    }
    const code = dec !== undefined ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : tout;
  });
}

type Jeton = { t: 'debut' | 'fin'; nom: string; auto?: boolean } | { t: 'texte'; texte: string };

/**
 * La première occurrence de `motif` à partir d'une position, -1 s'il n'y en a plus. Les positions
 * demandées ne reculent jamais : le texte n'est parcouru qu'une fois par motif, même quand
 * beaucoup de `<` attendent une fermeture qui ne vient pas.
 */
function chercheur(texte: string, motif: string): (depuis: number) => number {
  let trouve: number | undefined;
  return (depuis) => {
    if (trouve === undefined || (trouve >= 0 && trouve < depuis)) trouve = texte.indexOf(motif, depuis);
    return trouve;
  };
}

/** Le `<`, l'éventuel `/` et le nom d'une balise, à une position donnée. */
const DEBUT_BALISE = /<(\/?)([A-Za-z][\w.:-]*)/y;

/**
 * Découpe le texte en balises et en morceaux de texte, en un temps proportionnel à sa taille. Les
 * instructions `<?…?>`, les commentaires et les déclarations `<!…>` s'ignorent ; un `<` qui n'ouvre
 * rien de fermé reste du texte.
 */
function jetons(texte: string): Jeton[] {
  const out: Jeton[] = [];
  const finInstruction = chercheur(texte, '?>');
  const finCommentaire = chercheur(texte, '-->');
  const finCdata = chercheur(texte, ']]>');
  const chevron = chercheur(texte, '>');
  let dernier = 0;
  const pousseTexte = (s: string) => {
    if (s) out.push({ t: 'texte', texte: s });
  };
  /** Ce qui est fermé à partir du `<` en `i` : sa position de fin, et son jeton s'il en donne un. */
  const lis = (i: number): { fin: number; jeton?: Jeton } | undefined => {
    if (texte.startsWith('<?', i)) {
      const f = finInstruction(i + 2);
      return f < 0 ? undefined : { fin: f + 2 };
    }
    if (texte.startsWith('<!', i)) {
      if (texte.startsWith('<!--', i)) {
        const f = finCommentaire(i + 4);
        if (f >= 0) return { fin: f + 3 };
      } else if (texte.startsWith('<![CDATA[', i)) {
        const f = finCdata(i + 9);
        // CDATA : littéral.
        if (f >= 0) return { fin: f + 3, jeton: { t: 'texte', texte: texte.slice(i + 9, f).replace(/&/g, '&amp;') } };
      }
      const f = chevron(i + 2);
      return f < 0 ? undefined : { fin: f + 1 };
    }
    DEBUT_BALISE.lastIndex = i;
    const m = DEBUT_BALISE.exec(texte);
    if (!m) return undefined;
    const f = chevron(DEBUT_BALISE.lastIndex);
    if (f < 0) return undefined;
    const nom = m[2]!.toUpperCase();
    if (m[1]) return { fin: f + 1, jeton: { t: 'fin', nom } };
    return { fin: f + 1, jeton: texte[f - 1] === '/' ? { t: 'debut', nom, auto: true } : { t: 'debut', nom } };
  };
  for (let i = texte.indexOf('<'); i >= 0; ) {
    const lu = lis(i);
    if (!lu) {
      i = texte.indexOf('<', i + 1);
      continue;
    }
    pousseTexte(texte.slice(dernier, i));
    if (lu.jeton) out.push(lu.jeton);
    dernier = lu.fin;
    i = texte.indexOf('<', dernier);
  }
  pousseTexte(texte.slice(dernier));
  return out;
}

/**
 * Construit l'arbre des éléments. Un élément qui porte une valeur est une feuille, fermée ou non ;
 * un élément sans valeur qui contient d'autres éléments est fermé par sa balise. Un fichier
 * tronqué se lit jusqu'où il va.
 */
function arbre(texte: string): Noeud {
  const js = jetons(texte);
  const racine: Noeud = { nom: '', enfants: [] };
  const pile: Noeud[] = [racine];
  // Les rangs dans la pile des éléments ouverts de chaque nom : une balise fermante trouve le sien sans la parcourir.
  const ouverts = new Map<string, number[]>();
  // Position de la dernière balise fermante de chaque nom, pour reconnaître un élément sans valeur qui contient d'autres éléments.
  const derniereFermeture = new Map<string, number>();
  js.forEach((j, i) => {
    if (j.t === 'fin') derniereFermeture.set(j.nom, i);
  });
  for (let i = 0; i < js.length; i++) {
    const j = js[i]!;
    const courant = pile[pile.length - 1]!;
    if (j.t === 'fin') {
      const rang = ouverts.get(j.nom)?.at(-1);
      if (rang !== undefined) while (pile.length > rang) ouverts.get(pile.pop()!.nom)!.pop();
      continue;
    }
    if (j.t === 'texte') continue; // texte hors d'une feuille : ignoré
    const noeud: Noeud = { nom: j.nom, enfants: [] };
    courant.enfants.push(noeud);
    if (j.auto) {
      noeud.valeur = '';
      continue;
    }
    // Le texte qui suit : plusieurs morceaux se suivent quand un CDATA coupe une valeur.
    let k = i + 1;
    let valeur = '';
    while (js[k]?.t === 'texte') valeur += (js[k] as { texte: string }).texte, k++;
    const f = js[k];
    const fermeSoi = f?.t === 'fin' && f.nom === j.nom;
    if (valeur.trim() !== '') {
      noeud.valeur = decoderEntites(valeur).trim();
      i = fermeSoi ? k : k - 1;
    } else if (fermeSoi) {
      noeud.valeur = '';
      i = k;
    } else if (AGREGATS.has(j.nom) || (derniereFermeture.get(j.nom) ?? -1) > i) {
      // un élément qui en contient d'autres
      const rangs = ouverts.get(j.nom);
      if (rangs) rangs.push(pile.length);
      else ouverts.set(j.nom, [pile.length]);
      pile.push(noeud);
    } else {
      noeud.valeur = '';
    }
  }
  return racine;
}

/**
 * Les éléments les plus proches de `n` qui portent l'un de ces noms, dans l'ordre du fichier, sans
 * descendre dedans. Sans récursion : des milliers d'éléments jamais fermés s'imbriquent.
 */
function descendants(n: Noeud, ...noms: string[]): Noeud[] {
  const out: Noeud[] = [];
  const reste: Noeud[] = [];
  const empile = (x: Noeud) => {
    for (let i = x.enfants.length - 1; i >= 0; i--) reste.push(x.enfants[i]!);
  };
  empile(n);
  for (let e = reste.pop(); e; e = reste.pop()) {
    if (noms.includes(e.nom)) out.push(e);
    else empile(e);
  }
  return out;
}

/** La valeur de l'enfant direct de ce nom, `undefined` s'il manque ou est vide. */
function valeurDe(n: Noeud | undefined, nom: string): string | undefined {
  const e = n?.enfants.find((x) => x.nom === nom && x.valeur !== undefined);
  return e && e.valeur !== '' ? e.valeur : undefined;
}

// ---------------------------------------------------------------------------
// Valeurs : dates et montants
// ---------------------------------------------------------------------------

/** Le jour écrit dans une date OFX : ses huit premiers chiffres, sans décalage d'heure ni de fuseau. */
export function dateOfx(s: string): ISODate | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(s.trim());
  if (!m) return undefined;
  return jourExistant({ y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) });
}

/** Un montant OFX, signé, au centime exact : `-76.00` et `-76,00` valent −7600, `+1250.5` vaut 125050. */
export function montantOfx(s: string): Cents | undefined {
  const t = s.trim();
  const m = /^([+-]?)(\d[\d.,]*)$/.exec(t);
  if (!m) return undefined;
  const corps = m[2]!;
  const dernier = Math.max(corps.lastIndexOf('.'), corps.lastIndexOf(','));
  let entier: string;
  let frac: string;
  if (dernier < 0) {
    entier = corps;
    frac = '';
  } else {
    entier = corps.slice(0, dernier);
    frac = corps.slice(dernier + 1);
    // L'autre séparateur, s'il y en a un, sépare les milliers ; deux fois le même n'est pas un montant.
    if (/[.,]/.test(frac)) return undefined;
    const autre = corps[dernier] === '.' ? ',' : '.';
    const sep = entier.replace(new RegExp(`\\${autre}`, 'g'), '');
    if (/[.,]/.test(sep)) return undefined;
    entier = sep;
  }
  if (!/^\d+$/.test(entier) || (frac !== '' && !/^\d+$/.test(frac))) return undefined;
  if (frac.length > 2 && !/^0+$/.test(frac.slice(2))) return undefined; // moins d'un centime
  if (entier.length > 13) return undefined;
  const cents = Number(entier) * 100 + Number(frac.slice(0, 2).padEnd(2, '0'));
  return m[1] === '-' ? -cents : cents;
}

// ---------------------------------------------------------------------------
// Lecture des relevés
// ---------------------------------------------------------------------------

export function lireOfx(texte: string): OfxLecture {
  const racine = arbre(texte);
  const comptes: OfxCompte[] = [];
  const parNumero = new Map<string, OfxCompte>();
  const rows: ParsedRow[] = [];
  const errors: OfxLecture['errors'] = [];
  let rang = 0;

  // Les relevés, dans l'ordre du fichier.
  for (const releve of descendants(racine, 'STMTRS', 'CCSTMTRS')) {
    const carte = releve.nom === 'CCSTMTRS';
    const de = releve.enfants.find((e) => e.nom === (carte ? 'CCACCTFROM' : 'BANKACCTFROM'));
    const numero = valeurDe(de, 'ACCTID') ?? '';
    const devise = (valeurDe(releve, 'CURDEF') ?? 'EUR').toUpperCase();
    let compte = parNumero.get(numero);
    if (!compte) {
      compte = { numero, devise, euro: devise === 'EUR', carte, operations: 0 };
      parNumero.set(numero, compte);
      comptes.push(compte);
    } else if (devise !== 'EUR') {
      // Un même numéro déclaré dans une autre devise : rien ne s'importe en euros sans le dire.
      compte.devise = devise;
      compte.euro = false;
    }
    for (const op of descendants(releve, 'STMTTRN')) {
      rang++;
      const dateBrute = valeurDe(op, 'DTUSER') ?? valeurDe(op, 'DTPOSTED');
      const date = dateBrute === undefined ? undefined : dateOfx(dateBrute);
      if (!date) {
        errors.push({ line: rang, message: dateBrute === undefined ? 'Date absente.' : `Date illisible : « ${dateBrute} »` });
        continue;
      }
      const comptabilisee = dateOfx(valeurDe(op, 'DTPOSTED') ?? '');
      const montantBrut = valeurDe(op, 'TRNAMT');
      const amount = montantBrut === undefined ? undefined : montantOfx(montantBrut);
      if (amount === undefined) {
        errors.push({ line: rang, message: montantBrut === undefined ? 'Montant absent.' : `Montant illisible : « ${montantBrut} »` });
        continue;
      }
      const memo = valeurDe(op, 'MEMO');
      const label = valeurDe(op, 'NAME') ?? valeurDe(op.enfants.find((e) => e.nom === 'PAYEE'), 'NAME') ?? memo ?? '';
      compte.operations++;
      rows.push({
        line: rang,
        date,
        ...(comptabilisee && comptabilisee !== date ? { valueDate: comptabilisee } : {}),
        label,
        ...(memo && memo !== label ? { fullLabel: memo } : {}),
        amount,
        accountKey: numero,
      });
    }
  }
  return { comptes, rows, errors };
}

// ---------------------------------------------------------------------------
// Préparation de l'import
// ---------------------------------------------------------------------------

/**
 * Prépare l'import des opérations lues : clés de D09, doublons exacts et probables, comme pour un
 * CSV. `accountMap` associe un numéro de compte du fichier à un compte de l'application ; un compte
 * absent de la table, ou d'une autre devise que l'euro, est ignoré.
 */
export function prepareOfxImport(ledger: Ledger, lecture: OfxLecture, accountMap: Record<string, string>): ImportPreparation {
  const retenue: Record<string, string> = {};
  for (const c of lecture.comptes) {
    const id = accountMap[c.numero];
    if (c.euro && id) retenue[c.numero] = id;
  }
  return prepareImport(ledger, lecture.rows, { columns: { account: 'ACCTID' }, accountMap: retenue });
}
