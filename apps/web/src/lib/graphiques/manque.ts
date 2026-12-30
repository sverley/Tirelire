/** Ce que la barre d'une échéance dit d'un manque (#1043). Les montants viennent du cœur (D89). */
import { money, shortDate } from '../format';

/** La barre a de quoi marquer le manque : le plein n'en prend pas toute la longueur. */
export const manqueMarque = (retenu: number, montant: number, manque: number): boolean => manque > 0 && montant > 0 && retenu < montant;

/** Le nom de la barre pour le lecteur d'écran : le besoin, le retenu, le montant, la date d'une échéance et son manque. */
export const reuniEnMots = (nom: string, retenu: number, montant: number, date: string | undefined, manque: number): string =>
  `${nom} : ${money(retenu)} retenus sur ${money(montant)}${date ? `, le ${shortDate(date)}` : ''}${manque > 0 ? `, il manquera ${money(manque)}` : ''}`;
