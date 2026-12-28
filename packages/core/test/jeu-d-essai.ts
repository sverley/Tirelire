/**
 * Des instances reliées, pour les tests de la synchronisation (#740) : celles de `groupe-d-essai.ts`, et le fichier que tient la ligne de commande,
 * mis dans un groupe avec elles.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cheminInstance } from '../bin/commandes.js';
import { enterGroup, FORMAT_VERSION, LedgerStore, memberList, openMessage, sha256Hex, startGroup, type InstanceState, type StateBundle } from '../src/index.js';
import { donnerLaCle, JEU, membre, relie } from './groupe-d-essai.js';

export { aCote, CLE, dansSonJeu, donnerLaCle, JEU, membre, rejoint, relie, relier } from './groupe-d-essai.js';

/** Un membre de chaque groupe d'un fichier d'essai, qui en ouvre les paquets. */
let lecteur: LedgerStore | undefined;

/**
 * Met l'instance de la ligne de commande qui tient ce fichier, ou chacune de celles qui tiennent ces fichiers, dans un groupe, sous la clé d'essai, avec
 * `pairs`, reliées au même jeu ; vierge, elle entre dans `jeu`. Elle garde ce qu'elle savait. Comme si chacune avait été approuvée : `groupe-941-essai.ts` joue les commandes qui y mènent.
 */
export async function relierLeFichier(fichiers: string | readonly string[], pairs: readonly LedgerStore[] = [], jeu = JEU): Promise<void> {
  const chemins = typeof fichiers === 'string' ? [fichiers] : fichiers;
  const tenus: LedgerStore[] = [];
  for (const f of chemins) {
    const instance = existsSync(cheminInstance(f)) ? (JSON.parse(readFileSync(cheminInstance(f), 'utf8')) as { instance: InstanceState }).instance : undefined;
    const store = await LedgerStore.create({ bytes: new Uint8Array(readFileSync(f)), verifier: true, ...(instance ? { instance } : {}) });
    // Une instance qui est déjà dans un groupe y reste : elle y fait entrer les autres.
    if (!memberList(store)) donnerLaCle(store, store.isBlank() ? jeu : store.datasetId);
    tenus.push(store);
  }
  const [premier] = tenus as [LedgerStore];
  if (!memberList(premier)) startGroup(premier, 'La ligne de commande');
  lecteur = await LedgerStore.create({ siteId: 'eeeeeeeeeeee' });
  donnerLaCle(lecteur, premier.datasetId);
  const autres = [lecteur, ...pairs, ...tenus.slice(1)];
  for (const p of autres) membre(premier, p);
  for (const p of autres) enterGroup(p, memberList(premier)!);
  for (const [n, store] of tenus.entries()) {
    const apres = store.export();
    writeFileSync(chemins[n]!, apres);
    writeFileSync(cheminInstance(chemins[n]!), JSON.stringify({ format: 'tirelire-instance', version: FORMAT_VERSION, fichier: sha256Hex(apres), instance: store.instanceState() }, null, 2));
    store.close();
  }
}

/** Ce que porte un fichier de paquet du dernier fichier relié ; sans lui, du jeu d'essai. */
export async function contenuDuPaquet(texte: string): Promise<StateBundle> {
  return (await openMessage(lecteur ?? (await relie()), JSON.parse(texte))) as StateBundle;
}
