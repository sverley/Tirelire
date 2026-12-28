/** Un jeu d'avant le groupe (#942), pour l'interface : ce que ses appareils déposaient, invitaient et répondaient, au relais en mémoire. Données inventées (D84). */
import * as avant from '../../../packages/core/test/entree-933-essai';
import type { LedgerStore } from '@tirelire/core';
import { RELAIS } from './salonDEssai';

export { apprendre, depotDAvant, invitationDAvant, lireCode, reponseDAvant } from '../../../packages/core/test/entree-933-essai';
export { donnerLaCle } from './jeuDEssai';
const ici = { adresse: RELAIS.url };
export const deposerDAvant = (...tous: LedgerStore[]) => avant.deposerDAvant(ici, ...tous);
export const lireDAvant = (...tous: LedgerStore[]) => avant.lireDAvant(ici, ...tous);
