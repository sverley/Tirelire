import { automationProposals, type AutomationProposal, type Ledger } from '@tirelire/core';
import { app } from './state.svelte';

/**
 * Les automatismes proposés écartés (#537, point 9) : un geste de la session, que rien n'enregistre, comme
 * une série écartée (`seriesEcartees`). Ils reviennent à l'ouverture suivante.
 */
export const automatismesEcartes = $state<{ cles: string[] }>({ cles: [] });

/** Les automatismes que le cœur propose, sans ceux que l'utilisateur a écartés. Lus sur une copie simple : l'écran n'attend pas. */
export function automatismesProposes(): AutomationProposal[] {
  return automationProposals($state.snapshot(app.ledger) as Ledger).filter((p) => !automatismesEcartes.cles.includes(p.key));
}
