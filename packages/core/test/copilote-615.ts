/** Ce que partagent les deux fichiers du harnais de #615 : une page d'essai, ses appels, la ligne de commande à côté. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { ecrireLeProjet, exampleLedger, JOUR_DE_L_EXEMPLE, LedgerStore, noterSauvegarde, noterSynchronisation, saveCopilot, setDeviceName, setRelayAddress, type RowState } from '../src/index.js';
import { keyId, roomOfKey } from '../src/enveloppe.js';
import { COMMANDES, executer, type Commande } from '../bin/commandes.js';
import { appeler, type Proposition, type Reponse } from '../bin/copilote.js';
import { CLE, relier } from './jeu-d-essai.js';

export const SQL = await initSqlJs();
/** Les commandes hors de portée (point 1) ; les quatre du réglage du copilote (#790), et les dix de la banque (#1000, #1086, #1092). */
export const HORS = ['verifier-fichier', 'importer', 'faire-paquet', 'recevoir-paquet', 'sauvegarder', 'remplacer-donnees', 'appareil', 'reglages', 'inviter', 'rejoindre', 'groupe', 'approuver', 'refuser', 'remettre-reponse', 'radier', 'annoncer-cle', 'suivre-cle', 'changer-cle', 'synchroniser', 'arreter-relais', 'changements-llm', 'revenir-en-arriere', 'copilote', 'renseigner-copilote', 'essayer-copilote', 'retirer-copilote', 'banque', 'journal-banque', 'renseigner-banque', 'banques', 'demander-accord', 'terminer-accord', 'rattacher-compte', 'creer-compte-banque', 'lire-banque', 'retirer-banque'];
export const PORTEE = COMMANDES.filter((c) => !HORS.includes(c.nom));
export const JOUR = JOUR_DE_L_EXEMPLE;
export const SITE = 'abcdef012345';
/** Des dates que rien d'autre ne porte : les voir rendues, c'est voir l'instance décrite. */
const SAUVEGARDE = '1999-12-30';
const SYNCHRONISATION = '1999-11-29';
const RELAIS = 'https://relais-615.exemple';
/** Le copilote renseigné sur l'instance (#614) : son adresse et sa clé la décrivent aussi. */
const COPILOTE = { address: 'https://copilote-615.exemple/v1', model: 'modele-615', key: 'cle-du-copilote-615' };

export function porteesManquantes(commandes: readonly Commande[]): string[] {
  return commandes.filter((c) => !c.portee || ('hors' in c.portee ? !c.portee.hors.trim() : !c.portee.dit.trim())).map((c) => c.nom);
}

export async function page(bytes?: Uint8Array): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, ...(bytes ? { bytes, verifier: true } : {}), siteId: SITE });
  if (!bytes) ecrireLeProjet(s, exampleLedger());
  setDeviceName(s, 'Téléphone d’essai');
  relier(s);
  setRelayAddress(s, RELAIS);
  if (!saveCopilot(s, COPILOTE).ok) throw new Error('le copilote d’essai est refusé');
  noterSauvegarde(s, { date: SAUVEGARDE, marque: 'marque-essai' });
  noterSynchronisation(s, { date: SYNCHRONISATION, moyen: 'relais' });
  return s;
}
export const jouer = (store: LedgerStore, commande: string, args: readonly unknown[] = [], asOf = JOUR): Promise<Reponse> => appeler({ commande, arguments: args }, () => ({ store, asOf, sqlJs: SQL }));
export function reussi(r: Reponse) {
  if (!r.ok) throw new Error(r.message);
  return r as { ok: true; rendu: any; proposition?: Proposition };
}
export async function cli(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
export const etat = (s: LedgerStore) => JSON.stringify([s.rowsNewerThan({}), s.instanceState()]);
export const lignes = (s: LedgerStore) => new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r]));

/** Identifiants neufs et horodatages mis à part : chacun remplacé par son rang d'apparition. */
export function normal(v: unknown, neufs: ReadonlySet<string>): string {
  const rangs = new Map<string, number>();
  return JSON.stringify(v)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|(?:part|flow)_[0-9a-f]{16}/g, (id) => (neufs.has(id) || /-7/.test(id) ? `<${rangs.get(id) ?? (rangs.set(id, rangs.size), rangs.size - 1)}>` : id))
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<instant>');
}

/** Ce qui décrit une instance, sa clé, son relais et son copilote compris, dans ce qui est rendu au copilote. */
export function instanceRendue(v: unknown, store: LedgerStore): string[] {
  const texte = JSON.stringify(v);
  return [...Object.keys(store.getKnowledge()), 'Téléphone d’essai', SAUVEGARDE, SYNCHRONISATION, 'marque-essai', CLE, keyId(store), roomOfKey(CLE), RELAIS, ...Object.values(COPILOTE), '"hlc"', '"instance"', '"siteId"', '"lastBackup"', '"lastSync"'].filter((x) => texte.includes(x)).concat(/\b\d{13}:[0-9a-f]{4}:/.test(texte) ? ['une horloge'] : [], /"proposal":"\d{13}\./.test(texte) ? ['proposal'] : []);
}

/** Les fichiers de l'essai d'une commande, donnés par leur contenu, comme le copilote les donne. */
export const parContenu = (args: readonly string[], dossier: string) => args.map((a, i) => (['--budget', '--lecture', '--composition'].includes(args[i - 1] ?? '') ? readFileSync(join(dossier, a.split('/').at(-1)!), 'utf8') : a));
