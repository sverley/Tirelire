/**
 * Les écarts voulus : une règle de calcul changée depuis qu'un format a été publié fait rendre autre chose de sa référence
 * (#821). Les chiffres d'alors ne se réécrivent pas ; l'écart s'inscrit ici, tel que le test le nomme, avec l'issue qui l'a
 * voulu. Un écart inscrit qui ne se constate plus se retire.
 */
import reference from './fichier-17/lectures.json' with { type: 'json' };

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

// #930 : le refus de placement gardé par la référence (« Voyage ») se lit comme « je vais les virer » : sa proposition ne
// se lit plus à la date de lecture, et les nombres qui en dépendent baissent d’un ; « Énergie » prend sa place, avec les
// trois gestes à la place de « Corriger le placement » et « Refuser ».
const rendu = (lecture: string): unknown => (reference.lectures as unknown as Record<string, { rendu: unknown }>)[lecture]!.rendu;
/** Ce que la référence rendait à cet endroit. */
const alors = (lecture: string, ...chemin: Array<string | number>): unknown => chemin.reduce((x, k) => (x as Record<string | number, unknown>)[k], rendu(lecture));
const de930 = (lecture: string, ou: string, avant: unknown, apres: unknown): Ecart => ({ reference: 'fichier-17', lecture, ou, avant, apres, issue: '#930' });

/** « Énergie » à la place de « Voyage » : la même chose dans les alertes et dans le rapport général. */
const ENERGIE: Array<[string, unknown, unknown]> = [
  ['tirelireId', "voyage", "energie"],
  ['tirelireName', "Voyage", "Énergie"],
  ['placement (nombre)', 3, 1],
  ['placement[0].accountId', "reserve", "livret"],
  ['placement[0].accountName', "Réserve", "Livret"],
  ['placement[0].share.kind', "percent", "variable"],
  ['placement[0].share.pct', 40, undefined],
  ['placement[1]', {"accountId":"livret","accountName":"Livret","share":{"kind":"fixed","amount":5000}}, undefined],
  ['placement[2]', {"accountId":"acc-principal","accountName":"Courant","share":{"kind":"variable"}}, undefined],
  ['proposedPlacement[1].share.amount', 23500, 5000],
  ['fromAccountId', "livret", "acc-principal"],
  ['fromAccountName', "Livret", "Courant"],
  ['toAccountId', "acc-principal", "livret"],
  ['toAccountName', "Courant", "Livret"],
  ['amount', 30000, 5000],
  ['subject.tirelireId', "voyage", "energie"],
  ['subject.tirelireName', "Voyage", "Énergie"],
  ['magnitude', 30000, 5000],
  ['options (nombre)', 2, 3],
  ['options[0].label', "Corriger le placement", "À Énergie, ils restent sur Courant"],
  ['options[1].gesture', "refuse", "transfer"],
  ['options[1].label', "Refuser", "À Énergie, je vais les virer"],
];

export const ECARTS: readonly Ecart[] = [
  ...ENERGIE.flatMap(([ou, avant, apres]) => [de930('alertes', `alerts[5].${ou}`, avant, apres), de930('rapport general', `blocks[11].values.proposals[0].${ou}`, avant, apres)]),
  de930('alertes', 'alerts (nombre)', 30, 29),
  de930('alertes', 'alerts[6]', alors('alertes', 'alerts', 6), undefined),
  de930('rapport general', 'headline.blocks[3].actions', 9, 8),
  de930('rapport general', 'blocks[11].values.proposals (nombre)', 6, 5),
  de930('rapport general', 'blocks[11].values.proposals[1]', alors('rapport general', 'blocks', 11, 'values', 'proposals', 1), undefined),
  de930('rapport general', 'blocks[11].actions', 9, 8),
  de930('rapport general', 'actions', 35, 34),
  de930('rapport works', 'headline.blocks[1].actions', 2, 1),
  de930('rapport works', 'blocks[5].values.proposals (nombre)', 2, 1),
  de930('rapport works', 'blocks[5].values.proposals[0]', alors('rapport works', 'blocks', 5, 'values', 'proposals', 0), undefined),
  de930('rapport works', 'blocks[5].actions', 2, 1),
  de930('rapport works', 'actions', 4, 3),
];

/** L'écart inscrit qui est celui-ci, à cet endroit et de cette valeur à cette autre. */
export const inscrit = (ecarts: readonly Ecart[], reference: string, lecture: string, d: { ou: string; avant: unknown; apres: unknown }): Ecart | undefined =>
  ecarts.find((e) => e.reference === reference && e.lecture === lecture && e.ou === d.ou && JSON.stringify([e.avant, e.apres]) === JSON.stringify([d.avant, d.apres]));
