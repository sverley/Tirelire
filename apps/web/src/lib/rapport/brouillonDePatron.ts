import type { Id, ReportTemplate, ScopeKind } from '@tirelire/core';

export type BlocsDePatron = NonNullable<ReportTemplate['blocks']>;

/**
 * Ce que le panneau d'un patron compose (#631, #733), sans rien écrire : un patron neuf, lié à un patron fourni
 * ou vide, ou un des vôtres à modifier.
 */
export interface BrouillonDePatron {
  /** Le titre du panneau, qui ne suit pas la frappe (D59). */
  titre: string;
  /** Modifier : le patron du fichier. */
  id?: Id;
  /** Créer d'après un patron fourni. Sans `id` ni `fourni`, le patron part vide. */
  fourni?: string;
  nom: string;
  scope: Record<ScopeKind, Id[]>;
  /** Le périmètre a changé depuis l'ouverture : sinon, celui du fichier reste tel quel. */
  touche: boolean;
  /** La phrase et les blocs ; absente d'un patron lié dont le patron fourni manque. */
  composition?: { description: string; blocks: BlocsDePatron };
  /** Une clé par bloc, dans l'ordre : un bloc garde la sienne en changeant de place. */
  cles: number[];
  /** Les blocs s'ouvrent repliés (patron dédié choisi dans la liste). */
  replie?: boolean;
  /** Le geste à part : rendre personnel un patron lié sans rien changer. */
  delier?: boolean;
}
