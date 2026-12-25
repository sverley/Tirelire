/**
 * Les écarts voulus : une règle de calcul changée depuis qu'un format a été publié fait rendre autre chose de sa référence
 * (#821). Les chiffres d'alors ne se réécrivent pas ; l'écart s'inscrit ici, tel que le test le nomme, avec l'issue qui l'a
 * voulu. Un écart inscrit qui ne se constate plus se retire.
 */
export interface Ecart {
  /** La référence, par son dossier. */
  reference: string;
  lecture: string;
  ou: string;
  avant: unknown;
  apres: unknown;
  /** L'issue qui l'a voulu, `#n`. */
  issue: string;
}

export const ECARTS: readonly Ecart[] = [];
