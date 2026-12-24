/**
 * Ce que l'application offre au copilote (D103, #615, #616) : la consigne de travail, la liste des commandes de
 * sa portée, l'aide de chacune et les appels, sur les données que la page tient, à la date de lecture de l'écran.
 * Rien ici ne parle à un LLM : c'est la conversation (`conversation.svelte.ts`).
 *
 * Ce module charge toute la table des commandes et la consigne : il ne se charge qu'à la demande, au premier
 * message à un copilote prêt.
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { lapsedKeptOrders } from '@tirelire/core';
import { AIDE_DU_FORMAT, aideDeLaCommande, appeler as appelerLaCommande, listeDesCommandes, type Appel, type Proposition, type Reponse } from '@tirelire/core/copilote';
import consigneCommune from '../../../../packages/core/consigne-llm.txt?raw';
import consigneDuCopilote from './consigne-copilote.txt?raw';
import formatDuBudget from '../../../../docs/format-budget-json.md?raw';
import { app } from './state.svelte';

export { aideDeLaCommande, listeDesCommandes, type Appel, type CommandeOfferte, type Proposition, type Reponse } from '@tirelire/core/copilote';

/** Ce qui vaut pour tout LLM, tel que le dépôt le porte : une seule source (D78, D103). */
export const CONSIGNE_COMMUNE: string = consigneCommune;

/** Le format du budget JSON, tel que le dépôt le porte à la construction (#616). */
export const FORMAT_DU_BUDGET: string = formatDuBudget;

/** Ce qui ne vaut que pour le copilote, à la suite de la consigne commune : écrit pour le LLM, jamais montré à l'utilisateur. */
export const CONSIGNE_DU_COPILOTE: string = consigneDuCopilote;

/** La consigne de travail entière du copilote. */
export const CONSIGNE = `${CONSIGNE_COMMUNE}\n${CONSIGNE_DU_COPILOTE}`;

/** Le premier message de tout échange : la consigne, et la liste des commandes. */
export function consigneEtListe(): string {
  const liste = listeDesCommandes().map((c) => `- ${c.commande}${c.propose ? ' (propose une écriture)' : ''} : ${c.dit}`);
  return `${CONSIGNE}\n## La liste des commandes\n\n${liste.join('\n')}\n`;
}

/** Ce que le copilote peut demander, et rien d'autre : l'aide d'une commande, et une commande. */
export const OUTILS = [
  {
    type: 'function',
    function: {
      name: 'aide',
      description: `L'aide d'une commande de la liste : ce qu'elle rend et ses arguments. À lire avant de l'appeler. Le sujet « ${AIDE_DU_FORMAT} » rend le format du budget JSON.`,
      parameters: { type: 'object', properties: { sujet: { type: 'string', description: `Le nom d'une commande de la liste, ou « ${AIDE_DU_FORMAT} ».` } }, required: ['sujet'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'commande',
      description: 'Appelle une commande de la liste : elle lit, ou propose une écriture que l’utilisateur validera ou non.',
      parameters: {
        type: 'object',
        properties: {
          commande: { type: 'string', description: 'Son nom, tel que la liste le donne.' },
          arguments: { type: 'array', items: { type: 'string' }, description: 'Ses arguments, dans l’ordre : chaque option, puis sa valeur, chacune en texte. Exemple : ["--periode", "2026-10"]. Un document JSON se donne en texte.' },
        },
        required: ['commande'],
      },
    },
  },
] as const;

/** L'aide d'un sujet : une commande de la portée, ou le format du budget JSON. */
export function aide(sujet: string): ReturnType<typeof aideDeLaCommande> {
  if (sujet !== AIDE_DU_FORMAT) return aideDeLaCommande(sujet);
  return { ok: true, aide: `Le format du budget JSON. Les autres documents que ce texte nomme ne se lisent pas ici : il suffit à lire et à composer un budget.\n\n${FORMAT_DU_BUDGET}` };
}

/** Joue une commande que le copilote demande : elle lit ou propose, et n'écrit jamais dans les données (I10). */
export function appeler(appel: Appel): Promise<Reponse> {
  return appelerLaCommande(appel, async () => {
    const sqlJs = await initSqlJs({ locateFile: () => wasmUrl });
    return { store: app.store, asOf: app.asOf, sqlJs };
  });
}

/**
 * Le geste de l'utilisateur, jamais une demande du copilote : écrit la proposition montrée, et elle seule, ou rien
 * si les données ont changé depuis. Les écrans relisent alors le projet, et l'écriture s'enregistre comme une autre.
 * `ordres` : les ordres permanents dont cette écriture fait cesser le choix de les garder tels quels (#205), que la
 * relecture enregistre ; absent s'il n'y en a pas.
 */
export function valider(proposition: Proposition): { ok: true; ordres?: string[] } | { ok: false; message: string } {
  const r = proposition.valider(app.store);
  if (!r.ok) return r;
  const ordres = lapsedKeptOrders(app.store.load(), app.asOf).map((f) => f.name);
  app.reload();
  return ordres.length ? { ok: true, ordres } : { ok: true };
}
