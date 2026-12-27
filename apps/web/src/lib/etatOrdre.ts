/**
 * L'état d'un ordre permanent, en mots (D60, #205, #844) : ce que la carte du Plan et le résumé de l'assistant
 * en disent. L'état se lit au cœur (`bankOrderStatus`). Un ordre qui n'est pas mensuel se dit au montant de son
 * occurrence, « par virement », avec l'équivalent par mois.
 */
import type { BankOrder, BankOrderStatus, Cents } from '@tirelire/core';
import { money } from './format';

/** Ce que le budget demande à un ordre : par virement et par mois quand il n'est pas mensuel (#844). */
export const demandeEnMots = (demande: Cents, occurrence?: BankOrder['occurrence']): string =>
  occurrence ? `${money(occurrence.requested)} par virement, soit ${money(demande)} par période` : money(demande);

export function etatEnMots(etat: BankOrderStatus | undefined, demande: Cents, occurrence?: BankOrder['occurrence']): string {
  switch (etat?.kind) {
    case 'kept':
      return etat.notRequested ? 'gardé tel quel, à surveiller : le budget ne le demande plus' : `gardé tel quel, à surveiller : le budget demande ${demandeEnMots(demande, occurrence)}`;
    case 'notRequested':
      return 'plus demandé par le budget : à supprimer chez la banque, puis ici';
    case 'atBudget':
      return 'au montant du budget';
    case 'withinRounding':
      return 'dans le pas d’arrondi du budget : rien à changer';
    case 'toChange':
      return `à passer à ${money(etat.amount)}${occurrence ? ' par virement' : ''} chez la banque, puis à confirmer ici`;
    default:
      return '';
  }
}
