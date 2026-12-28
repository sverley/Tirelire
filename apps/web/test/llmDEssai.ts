/** Ce que partagent les deux harnais de l'écran d'#926 : autoriser un LLM par l'écran, et lire ce qu'il montre. Données inventées (D84). */
import { expect } from 'vitest';
import { pursueEntryThroughRelay, type LedgerStore } from '@tirelire/core';
import { app, attendre, t } from './ecran';
import { approuverIci, bouton, montree, page, presser, remplir, vienne } from './groupeDEssai';
import { demander, neuf, RELAIS, sync } from './salonDEssai';

export const nomIci = (id: string) => {
  const c = app.ledger.categories.find((x) => x.id === id);
  return c?.deletedAt ? 'supprimée' : c?.name;
};
export const carte = (nom: string) => document.querySelector<HTMLElement>(`[aria-label="${nom}"]`);

/** « Autoriser un LLM », par le relais saisi ; rend l'invitation. */
export async function autoriser(): Promise<string> {
  await presser('Autoriser un LLM');
  await presser('Continuer');
  if (!montree()) {
    await attendre(() => !!montree() || !!bouton('Utiliser une autre adresse'), 'la suite');
    if (bouton('Utiliser une autre adresse')) {
      await presser('Utiliser une autre adresse');
      await remplir('Adresse du relais', RELAIS.url);
      await presser('Utiliser ce relais');
    }
  }
  await attendre(() => !!montree(), 'l’invitation');
  return montree()!;
}
/** Un LLM entré par le relais, qui a reçu ces données. */
export async function llmEntre(site: string, nom?: string): Promise<LedgerStore> {
  const texte = await autoriser();
  const n = await neuf(site);
  await demander(n, texte, nom);
  await approuverIci();
  await vienne('est approuvé');
  await attendre(() => !app.groupe.replies.length, 'la réponse partie');
  await pursueEntryThroughRelay(n);
  await sync(n);
  expect(page()).toContain(`${nom ?? 'un LLM sans nom'} · un LLM`);
  return n;
}
export const synchroniser = async () => {
  await presser('Synchroniser maintenant');
  await attendre(() => !!bouton('Synchroniser maintenant') && !bouton('Synchroniser maintenant')!.disabled, 'la fin de l’échange');
};
/** Le retour montré, une fois calculé. */
export const planMontre = async () => {
  await attendre(() => /Confirmer|Rien n’est à défaire/.test(page()) && !page().includes('Calcul du retour'), 'le retour');
  return t(document.querySelector('[aria-label^="Revenir en arrière sur"].card'));
};
