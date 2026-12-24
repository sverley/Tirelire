/**
 * L'ordre des automatismes d'un budget JSON (#761) : le fichier n'écrit pas de clé de rang, sa liste est
 * l'ordre (D23, D31). Deux calculs, sur des identifiants : lesquels une liste a déplacés par rapport à
 * une autre, et quelle clé donner à ceux qu'on place, sans réécrire les autres.
 */
import { rankBetween } from './automations.js';

/**
 * Les identifiants déplacés de `avant` à `apres`, parmi ceux que les deux listes portent : le plus petit
 * nombre d'entre eux dont le déplacement donne le nouvel ordre — les autres forment la plus longue suite
 * restée dans l'ordre. Ajouter ou retirer un identifiant n'en déplace aucun autre.
 */
export function deplaces(avant: readonly string[], apres: readonly string[]): Set<string> {
  const place = new Map(avant.map((id, i) => [id, i]));
  const communs = apres.filter((id) => place.has(id));
  // La plus longue suite croissante des places d'avant : `fins[n]`, le dernier élément de la meilleure suite de n + 1.
  const fins: number[] = [];
  const precedent: number[] = [];
  const valeur = (i: number) => place.get(communs[i]!)!;
  communs.forEach((_, i) => {
    let bas = 0;
    let haut = fins.length;
    while (bas < haut) {
      const milieu = (bas + haut) >> 1;
      if (valeur(fins[milieu]!) < valeur(i)) bas = milieu + 1;
      else haut = milieu;
    }
    precedent[i] = bas > 0 ? fins[bas - 1]! : -1;
    fins[bas] = i;
  });
  const out = new Set(communs);
  for (let i = fins.at(-1) ?? -1; i >= 0; i = precedent[i]!) out.delete(communs[i]!);
  return out;
}

/** L'ordre relatif de cet identifiant et d'un autre que les deux listes portent a-t-il changé de l'une à l'autre ? */
export function placeChangee(id: string, avant: readonly string[], apres: readonly string[]): boolean {
  const a = avant.indexOf(id);
  const b = apres.indexOf(id);
  if (a < 0 || b < 0) return false;
  const place = new Map(avant.map((x, i) => [x, i]));
  return apres.some((x, i) => x !== id && place.has(x) && place.get(x)! < a !== i < b);
}

/**
 * L'identifiant devant ou derrière lequel celui-ci est passé d'une liste à l'autre, le plus proche dans la
 * nouvelle, hors de `sauf` ; rien si son ordre par rapport aux autres n'a pas changé. Un identifiant que
 * `deplaces` retient en a toujours un parmi ceux qu'elle ne retient pas.
 */
export function passage(id: string, avant: readonly string[], apres: readonly string[], sauf: ReadonlySet<string> = new Set()): { autre: string; sens: 'before' | 'after' } | undefined {
  const a = avant.indexOf(id);
  const b = apres.indexOf(id);
  if (a < 0 || b < 0) return undefined;
  const place = new Map(avant.map((x, i) => [x, i]));
  const compte = (x: string) => place.has(x) && !sauf.has(x);
  const devant = apres.slice(b + 1).find((x) => compte(x) && place.get(x)! < a);
  if (devant !== undefined) return { autre: devant, sens: 'before' };
  const derriere = apres.slice(0, b).reverse().find((x) => compte(x) && place.get(x)! > a);
  return derriere !== undefined ? { autre: derriere, sens: 'after' } : undefined;
}

/**
 * Une clé de rang (D31) pour chaque ligne d'une liste, la première au rang 1 — la plus grande clé. Une
 * ligne qui a déjà la sienne la garde ; les autres en prennent une entre leurs voisines. Quand il n'y a
 * pas de place entre deux clés — deux lignes qui partagent la même —, une voisine en change aussi.
 * Les clés déjà là doivent être dans l'ordre de la liste, l'identifiant départageant les égales.
 */
export function clesDeRang(liste: ReadonlyArray<{ id: string; rank?: string | undefined }>): Map<string, string> {
  const gardees = liste.map((l) => l.rank);
  for (;;) {
    const cles = [...gardees];
    let sansPlace: number | undefined;
    // Les lignes de `debut` à `fin`, sans clé, prennent chacune la sienne entre `bas` et `haut` : la ligne
    // du milieu d'abord, pour que les clés restent courtes.
    const placer = (debut: number, fin: number, bas: string | undefined, haut: string | undefined): boolean => {
      if (debut > fin) return true;
      const milieu = (debut + fin) >> 1;
      const cle = rankBetween(bas, haut);
      if ((bas !== undefined && cle <= bas) || (haut !== undefined && cle >= haut)) return false;
      cles[milieu] = cle;
      return placer(debut, milieu - 1, cle, haut) && placer(milieu + 1, fin, bas, cle);
    };
    for (let i = 0; i < liste.length && sansPlace === undefined; i++) {
      if (gardees[i] !== undefined) continue;
      let fin = i;
      while (fin + 1 < liste.length && gardees[fin + 1] === undefined) fin++;
      if (!placer(i, fin, gardees[fin + 1], gardees[i - 1])) sansPlace = i > 0 ? i - 1 : fin + 1;
      i = fin;
    }
    if (sansPlace === undefined) return new Map(liste.map((l, i) => [l.id, cles[i]!]));
    gardees[sansPlace] = undefined;
  }
}
