/**
 * Une ventilation dont une part, à un niveau ou un autre, porte ce que cette version ne comprend pas (`fromNewer`)
 * ne se remplace, ne se redécoupe ni ne se retire ici (D100, #43) : ses parts ne valent qu'ensemble, et l'inconnu se
 * perdrait avec elles. Corriger la catégorie, la tirelire ou la date d'une part reste possible, et supprimer
 * l'opération entière aussi. Le dépôt refuse ce qui y contreviendrait (`VentilationProtegee`).
 */
import { LIEU } from '#lieu';
import type { Id, SubOperation } from './model.js';
import { memeJson } from './rangement.js';

export const MESSAGE_PROTEGEE = `Cette ventilation vient d’une version plus récente de Tirelire : ${LIEU.mettezAJour} pour la modifier.`;

/** Les opérations dont la ventilation est protégée. */
export function ventilationsProtegees(subs: readonly SubOperation[]): Set<Id> {
  return new Set(subs.filter((s) => s.fromNewer && !s.deletedAt).map((s) => s.operationId));
}

/** Deux parts gardent-elles la même chose d'une version plus récente ? */
export function memeInconnu(a: SubOperation | undefined, b: SubOperation | undefined): boolean {
  return memeJson(a?.fromNewer ?? {}, b?.fromNewer ?? {});
}

/** Cette part, réécrite à la place d'`avant` : si elle n'en dit rien, elle garde ce qu'`avant` porte d'une version plus récente. */
export function gardeInconnu(avant: SubOperation | undefined, s: SubOperation): SubOperation {
  return avant?.fromNewer && !s.fromNewer ? { ...s, fromNewer: avant.fromNewer } : s;
}

/**
 * Une ventilation passe-t-elle de `avant` à `apres` sans que changent ses parts, leur mode de répartition ni leur niveau ?
 * `rendue` : `apres` vient d'une autre opération, et ses parts ne portent d'inconnu que le leur ; il doit alors être celui
 * des parts dont elles prennent la place. Sinon, une part réécrite garde le sien.
 */
export function memeStructure(avant: readonly SubOperation[], apres: readonly SubOperation[], rendue = false): boolean {
  if (rendue) {
    const parId = new Map(avant.map((s) => [s.id, s]));
    if (apres.some((s) => !memeInconnu(parId.get(s.id), s))) return false;
  }
  const structure = (subs: readonly SubOperation[]) =>
    subs
      .filter((s) => !s.deletedAt)
      .map((s) => JSON.stringify([s.id, s.parentId ?? null, Object.entries(s.share).sort(([a], [b]) => (a < b ? -1 : 1))]))
      .sort();
  const [a, b] = [structure(avant), structure(apres)];
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Ce que dit un geste qui a laissé des opérations telles quelles ; vide s'il n'en a laissé aucune. */
export function direLaissees(n: number): string {
  if (!n) return '';
  const mettezAJour = LIEU.mettezAJour[0]!.toUpperCase() + LIEU.mettezAJour.slice(1);
  return n === 1
    ? `1 opération laissée telle quelle : sa ventilation vient d’une version plus récente de Tirelire. ${mettezAJour} pour la modifier.`
    : `${n} opérations laissées telles quelles : leur ventilation vient d’une version plus récente de Tirelire. ${mettezAJour} pour les modifier.`;
}
