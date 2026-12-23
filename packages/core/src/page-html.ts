/**
 * Le tableau d'une page HTML qu'une banque nomme `.xls` (#686) : le texte de chaque cellule, tel que la
 * page l'affiche, sans qu'aucune valeur en soit interprétée. Le tableau lu est le premier de la page.
 */
import type { LignesLues } from './csv.js';

/** Les noms d'entités des caractères U+00A0 à U+00FF, dans l'ordre. */
const LATIN1 = (
  'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot ' +
  'cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml ' +
  'Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig ' +
  'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ' +
  'ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'
).split(' ');

/** Les autres entités qu'un relevé peut porter. */
const ENTITES = new Map<string, string>([
  ...LATIN1.map((nom, i): [string, string] => [nom, String.fromCharCode(0xa0 + i)]),
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"],
  ['euro', '€'], ['OElig', 'Œ'], ['oelig', 'œ'], ['Scaron', 'Š'], ['scaron', 'š'], ['Yuml', 'Ÿ'],
  ['ndash', '–'], ['mdash', '—'], ['minus', '−'], ['hellip', '…'], ['bull', '•'], ['trade', '™'],
  ['lsquo', '‘'], ['rsquo', '’'], ['sbquo', '‚'], ['ldquo', '“'], ['rdquo', '”'], ['bdquo', '„'],
  ['ensp', '\u2002'], ['emsp', '\u2003'], ['thinsp', '\u2009'],
]);

function decoderEntites(texte: string): string {
  return texte.replace(/&(#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (entiere, nom: string) => {
    if (nom[0] !== '#') return ENTITES.get(nom) ?? entiere;
    const code = /^#[xX]/.test(nom) ? parseInt(nom.slice(2), 16) : Number(nom.slice(1));
    // Comme un navigateur, un numéro de 128 à 159 désigne le caractère de Windows-1252.
    if (code >= 0x80 && code <= 0x9f) return new TextDecoder('windows-1252').decode(Uint8Array.of(code));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entiere;
  });
}

/** Une balise, dont une valeur entre guillemets peut contenir « > ». */
const BALISE = /<(\/?)([a-zA-Z][\w:-]*)((?:=\s*"[^"]*"|=\s*'[^']*'|=(?!\s*["'])|[^>=])*)>/g;

/** Les balises qui, à l'écran, séparent ce qu'elles entourent. */
const SEPARE = /^(br|p|div|li|ul|ol|h[1-6])$/;

/** Ce que les cellules portent : le texte de la page, espaces rassemblés, entités décodées. */
function texteAffiche(brut: string): string {
  return decoderEntites(brut.replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, ''));
}

/** Une étendue (`colspan`, `rowspan`), bornée. */
function etendue(attributs: string, nom: string): number {
  const n = Number(new RegExp(`(?:^|\\s)${nom}\\s*=\\s*["']?(\\d+)`, 'i').exec(attributs)?.[1] ?? 1);
  return Math.min(Math.max(n, 1), 1000);
}

/**
 * Les lignes du premier tableau de la page, cellules placées selon leurs étendues ; les lignes vides
 * sont ignorées, comme dans un texte délimité. Le numéro d'une ligne est son rang dans le tableau, la
 * rangée qu'un tableur lui donne : les rangées vides comptent (#664).
 */
export function lignesDePage(page: string): LignesLues {
  const nette = page.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<![\s\S]*?>|<\?[\s\S]*?>/gi, '');
  const debut = nette.search(/<table\b/i);
  if (debut < 0) return { rows: [], lignes: [] };
  const fin = nette.slice(debut).search(/<\/table\b/i);
  const tableau = fin < 0 ? nette.slice(debut) : nette.slice(debut, debut + fin);

  const grille: string[][] = [];
  // Par colonne, la dernière ligne qu'une cellule des lignes précédentes occupe (`rowspan`).
  const occupees = new Map<number, number>();
  let ligne = -1;
  let colonne = 0;
  let cellule: { texte: string; ligne: number; colonne: number } | undefined;
  let lu = 0;
  const fermer = () => {
    if (cellule) grille[cellule.ligne]![cellule.colonne] = texteAffiche(cellule.texte);
    cellule = undefined;
  };
  const nouvelleLigne = () => {
    ligne++;
    colonne = 0;
    grille[ligne] ??= [];
  };
  for (const balise of tableau.matchAll(BALISE)) {
    const [entiere, ferme, nomEcrit = '', attributs = ''] = balise;
    const nom = nomEcrit.toLowerCase();
    if (cellule) cellule.texte += tableau.slice(lu, balise.index);
    lu = balise.index + entiere.length;
    if (nom === 'tr') {
      fermer();
      if (!ferme) nouvelleLigne();
    } else if (nom === 'td' || nom === 'th') {
      fermer();
      if (ferme) continue;
      if (ligne < 0) nouvelleLigne();
      while ((occupees.get(colonne) ?? -1) >= ligne) colonne++;
      cellule = { texte: '', ligne, colonne };
      const largeur = etendue(attributs, 'colspan');
      const hauteur = etendue(attributs, 'rowspan');
      if (hauteur > 1)
        for (let c = colonne; c < colonne + largeur; c++) occupees.set(c, Math.max(occupees.get(c) ?? -1, ligne + hauteur - 1));
      colonne += largeur;
    } else if (cellule && SEPARE.test(nom)) cellule.texte += ' ';
  }
  if (cellule) cellule.texte += tableau.slice(lu);
  fermer();
  const toutes = grille.map((l, i) => ({ numero: i + 1, cellules: Array.from(l, (c) => c ?? '') }));
  const pleines = toutes.filter((l) => l.cellules.some((c) => c.trim() !== ''));
  return { rows: pleines.map((l) => l.cellules), lignes: pleines.map((l) => l.numero) };
}
