/** Les réponses qu'offre chaque question sur le passé (#591, #677, #682, #684, #721) : ce qu'elle permet est au cœur. */
import { longDate, type ISODate, type NeedQuestion, type PastAnswer, type RemovalAnswer, type TirelireQuestion } from '@tirelire/core';

export const reponsesDeCorrection = (q: NeedQuestion, repondre: (r: PastAnswer) => void) => [
  ...(q.from ? [{ libelle: `À partir du ${longDate(q.from)}`, principale: true, choisir: () => repondre('suivante') }] : []),
  { libelle: 'Corriger aussi le passé', choisir: () => repondre('aussi-le-passe') },
];

export const reponsesDeRetrait = (q: { end?: ISODate }, repondre: (r: RemovalAnswer) => void) => [
  ...(q.end ? [{ libelle: `Arrêter au ${longDate(q.end)}`, principale: true, choisir: () => repondre('arreter') }] : []),
  { libelle: 'Supprimer, passé compris', choisir: () => repondre('supprimer') },
];

/** Relier, délier une catégorie, ou la supprimer (#684). */
export const reponsesDeLien = (q: { from: ISODate }, repondre: (r: PastAnswer) => void) => [
  { libelle: `À partir du ${longDate(q.from)}`, principale: true, choisir: () => repondre('suivante') },
  { libelle: 'Changer aussi le passé', choisir: () => repondre('aussi-le-passe') },
];

/** Changer le report d'une tirelire, ou la date de son solde initial, qui n'offre pas de date (#677, #680, #721). */
export const reponsesDeReport = (q: TirelireQuestion, repondre: (r: PastAnswer) => void) => [
  ...(q.from ? [{ libelle: `À partir du ${longDate(q.from)}`, principale: true, choisir: () => repondre('suivante') }] : []),
  { libelle: 'Changer aussi le passé', choisir: () => repondre('aussi-le-passe') },
];
