/**
 * Ce que l'application offre au copilote (D103, #615) : la consigne de travail, la liste des commandes de sa
 * portée, l'aide de chacune et les appels, sur les données que la page tient, à la date de lecture de l'écran.
 * Aucun écran ne s'en sert encore, et rien ici ne parle à un LLM (#616).
 *
 * Ce module charge toute la table des commandes : il se charge à la demande, avec un copilote renseigné.
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { appeler as appelerLaCommande, type Appel, type Proposition, type Reponse } from '@tirelire/core/copilote';
import consigneCommune from '../../../../packages/core/consigne-llm.txt?raw';
import { app } from './state.svelte';

export { aideDeLaCommande, listeDesCommandes, type Appel, type CommandeOfferte, type Proposition, type Reponse } from '@tirelire/core/copilote';

/** Ce qui vaut pour tout LLM, tel que le dépôt le porte : une seule source (D78, D103). */
export const CONSIGNE_COMMUNE: string = consigneCommune;

/** Ce qui ne vaut que pour le copilote, à la suite de la consigne commune. */
export const CONSIGNE_DU_COPILOTE = `## Dans l'application

- Réponds en français, et vouvoie l'utilisateur (D85).
- Lis d'abord la liste des commandes, puis l'aide de celle dont tu as besoin, avant de l'appeler.
- Une commande lit les données que l'utilisateur a à l'écran, à la date de lecture de l'écran.
- Tu proposes ; l'utilisateur valide ou refuse chaque proposition dans l'application. Tu ne peux pas valider.
- Importer un relevé, sauvegarder, remplacer les données et synchroniser se font aux écrans de
  l'application : dis à l'utilisateur où, si l'un de ces gestes est utile.
`;

/** La consigne de travail entière du copilote. */
export const CONSIGNE = `${CONSIGNE_COMMUNE}\n${CONSIGNE_DU_COPILOTE}`;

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
 */
export function valider(proposition: Proposition): ReturnType<Proposition['valider']> {
  const r = proposition.valider(app.store);
  if (r.ok) app.reload();
  return r;
}
