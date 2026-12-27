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

/** L'écart inscrit qui est celui-ci, à cet endroit et de cette valeur à cette autre. */
export const inscrit = (ecarts: readonly Ecart[], reference: string, lecture: string, d: { ou: string; avant: unknown; apres: unknown }): Ecart | undefined =>
  ecarts.find((e) => e.reference === reference && e.lecture === lecture && e.ou === d.ou && JSON.stringify([e.avant, e.apres]) === JSON.stringify([d.avant, d.apres]));
