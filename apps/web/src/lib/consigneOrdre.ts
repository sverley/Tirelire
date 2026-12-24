/**
 * Ce qu'il faut pour poser un ordre permanent chez la banque (#13) : son libellé, tel qu'il sera
 * réellement, à recopier d'un geste ; le jour où la banque doit virer, et l'écart de jours que la
 * reconnaissance admet autour (D11, D12) ; ce qui se passera ensuite (D21, D60, I10). Écrit une
 * fois, ici et dans `ConsigneOrdre.svelte` et `ExplicationSuite.svelte`, pour le résumé de
 * l'assistant et la carte d'un compte de l'écran Plan (principe 13).
 *
 * Tout se lit sur l'ordre — l'ordre enregistré, ou celui que le plan enregistrera
 * (`ordreAPoser`) — : le jour dit est celui qui s'enregistre avec lui.
 */
import { exceptMonths, isPlainLabel, orderInstruction, orderToPlace, type OrderInstruction, type PlannedFlow } from '@tirelire/core';
import { periodicityLabel } from './format';

/**
 * Ce qui suit la mise en place d'un ordre : affiché dans l'assistant, replié sur l'écran Plan (D94).
 * Sans import, l'ordre n'est pas « tenu pour exécuté » : il compte à sa date parce qu'il est
 * enregistré, et rien ne le dit manquant (D52 ; #13, point 7).
 */
export const EXPLICATION_SUITE =
  'Importer vos relevés n’est pas nécessaire : sans import, le plan compte l’ordre à sa date, parce qu’il est enregistré, et ne le dit jamais manquant. Si vous importez un relevé, la ligne du virement y est reconnue par son libellé et son montant, dans la tolérance de l’ordre ; l’opération prend les parts de la ventilation de l’ordre, et ce que les parts n’absorbent pas reste sans tirelire sur le compte qui reçoit le virement. Si votre budget change, le Plan vous dit quand modifier l’ordre chez votre banque ; il ne réécrit jamais l’ordre enregistré.';

/** L'ordre que le plan propose vers un compte, tel que l'écran Plan l'enregistrera : au cœur (`orderToPlace`, #545). */
export const ordreAPoser = orderToPlace;

/** Un motif se lit-il comme un libellé à recopier ? Au cœur (`isPlainLabel`, #545). */
export const estUnLibelle = isPlainLabel;

export interface Consigne {
  /** Le libellé à recopier chez la banque, caractère pour caractère ; absent si l'ordre n'en a pas, ou si son motif n'est pas un simple texte. */
  libelle?: string;
  /** Le motif que l'import reconnaît, quand il n'est pas un simple texte (`estUnLibelle`) : il ne se recopie pas. */
  motif?: string;
  /** Le jour du mois de l'ancrage de l'ordre. */
  jour: number;
  /** Quand la banque doit virer, en mots : « le 28 de chaque mois ». */
  quand: string;
  /** L'écart de jours admis autour de ce jour, lu sur l'ordre (D12). */
  fenetre: number;
  /** Ce que la reconnaissance admet, en mots. */
  reconnaissance: string;
}

/**
 * La consigne d'un ordre : ses valeurs lues au cœur (`orderInstruction`, #545) — son libellé, tel que
 * sa sélection le lit (#26), son jour, sa périodicité et sa fenêtre —, et les phrases qui les disent.
 */
export const consigneDe = (f: PlannedFlow): Consigne => consigneEnMots(orderInstruction(f));

/** La même, d'une consigne que le cœur a déjà lue : celle que porte le rapport (#629). */
export function consigneEnMots(c: OrderInstruction): Consigne {
  const d = c.day;
  const mensuel = c.periodicity.unit === 'month' && c.periodicity.interval === 1;
  const quand = mensuel
    ? `le ${d === 1 ? '1er' : d} de chaque mois${exceptMonths(c.periodicity)}${d > 28 ? ', ou le dernier jour du mois quand il est plus court' : ''}`
    : periodicityLabel(c.periodicity);
  const fenetre = c.windowDays;
  const reconnaissance =
    fenetre === 0
      ? 'un virement passé un autre jour n’est pas reconnu à l’import'
      : `un virement passé jusqu’à ${fenetre} jour${fenetre > 1 ? 's' : ''} avant ou après est reconnu à l’import ; au-delà, il ne l’est pas`;
  const motif = c.label !== undefined ? { libelle: c.label } : c.pattern !== undefined ? { motif: c.pattern } : {};
  return { ...motif, jour: d, quand, fenetre, reconnaissance };
}

/**
 * Met `texte` dans le presse-papiers, exactement (C2) : vrai s'il y est, faux si la copie directe
 * est impossible — pas de presse-papiers, ou refusé —, et rien n'est alors copié.
 */
export async function copierTexte(texte: string): Promise<boolean> {
  const presse = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (!presse?.writeText) return false;
  try {
    await presse.writeText(texte);
    return true;
  } catch {
    return false;
  }
}
