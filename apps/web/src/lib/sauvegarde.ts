/**
 * Ce que l'accueil et Réglages montrent des dates de la dernière sauvegarde et de la dernière
 * synchronisation (C5, #41). Le cœur les lit et les note (#561).
 */
import type { DerniereSauvegarde, DerniereSynchronisation, Moyen } from '@tirelire/core';
import { shortDate } from './format';

const PAR: Record<Moyen, string> = { direct: 'en direct', relais: 'par le relais', paquet: 'par paquet' };

/** « 20 sept. 2026 », ou « jamais ». */
export function texteSauvegarde(s: DerniereSauvegarde | undefined): string {
  return s ? shortDate(s.date) : 'jamais';
}

/** « 20 sept. 2026, par le relais », ou « jamais ». */
export function texteSynchronisation(s: DerniereSynchronisation | undefined): string {
  return s ? `${shortDate(s.date)}, ${PAR[s.moyen]}` : 'jamais';
}
