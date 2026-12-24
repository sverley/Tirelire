import type { Id, ScopeKind } from '@tirelire/core';

/** Ce que le panneau d'un patron compose (#631), sans rien écrire : un patron neuf, lié à un patron fourni, ou un des vôtres à modifier. */
export interface BrouillonDePatron {
  /** Le titre du panneau, qui ne suit pas la frappe (D59). */
  titre: string;
  /** Modifier : le patron du fichier. */
  id?: Id;
  /** Créer : le patron fourni que le neuf suivra. */
  fourni?: string;
  nom: string;
  scope: Record<ScopeKind, Id[]>;
  /** Le périmètre a changé depuis l'ouverture : sinon, celui du fichier reste tel quel. */
  touche: boolean;
}
