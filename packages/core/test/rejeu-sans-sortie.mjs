/**
 * Rejeu des commandes qui écrivent dans un seul processus, toute connexion hors de la machine
 * refusée (#727, point 13 de #526 ; #267) : les tests « rien ne sort » de la ligne de commande le
 * lancent une fois par fichier (`sans-sortie-cli.ts`), au lieu d'un programme par commande.
 *
 * Reçoit sur l'entrée standard la liste `[{ nom, args, cwd, valide, vers }]`, jouée dans l'ordre : de
 * chacune la commande, puis, si `valide`, la même avec la proposition qu'elle a rendue ; `vers` : le
 * fichier du dossier où écrire ce qu'elle rend. Rend sur la sortie standard `{ manques, etapes }` :
 * - `manques` : ce qui manque, chaque ligne commençant par le nom de la commande. Une connexion tentée se
 *   lit dans ce que `sans-sortie.mjs` a retenu, que la commande ait laissé passer l'erreur ou l'ait
 *   interceptée ; elle se met au compte de la commande qui l'a lancée, même partie après son retour
 *   (complété par l'auditeur) ;
 * - `etapes` : pour chaque appel, son code, ses deux sorties, et le dossier tel qu'il l'a laissé, chaque
 *   fichier avec l'empreinte de son contenu.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { designer, tentatives } from '../../gardes/sans-sortie.mjs';

/** La commande en cours, suivie jusque dans ce qu'elle diffère ; `auteurs[i]` a lancé la tentative `i`. */
const enCours = new AsyncLocalStorage();
const auteurs = [];
const refus = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  const r = refus.apply(this, args);
  while (auteurs.length < tentatives().length) auteurs.push(enCours.getStore());
  return r;
};

// Importée après le refus : une connexion tentée au chargement est retenue aussi.
const { COMMANDES, executer } = await import('../bin/commandes.ts');

/** Tente une connexion hors de la machine ; `.invalid` ne désigne aucune machine. */
const connecter = () =>
  new Promise((ok, ko) => net.connect(443, 'temoin.invalid').on('connect', ok).on('error', ko));

/** Les témoins rouges, joués seulement s'ils sont demandés (`TEMOINS`, dans `sans-sortie-cli.ts`). */
const temoin = (nom, tenter) => ({
  nom,
  async lancer(_args, io) {
    await tenter();
    io.sortie(JSON.stringify({ proposal: 'temoin' }));
    return 0;
  },
});
const table = [
  ...COMMANDES,
  temoin('temoin-echec', connecter),
  temoin('temoin-avale', () => connecter().catch(() => {})),
  temoin('temoin-differe', async () => void setTimeout(() => connecter().catch(() => {}), 50)),
];

const manques = [];
const etapes = [];
const empreinte = (f) => createHash('sha1').update(readFileSync(f)).digest('hex');
for (const { nom, args, cwd, valide, vers } of JSON.parse(readFileSync(0, 'utf8'))) {
  /** Joue une étape ; rend ce que la commande a rendu, ou `null` si elle a échoué. */
  const jouer = async (etape, a) => {
    let sortie = '';
    let erreur = '';
    const io = { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') };
    const code = await enCours.run(nom, () => executer([nom, ...a], io, table));
    etapes.push({ nom, etape, code, sortie, erreur, dossier: Object.fromEntries(readdirSync(cwd).sort().map((f) => [f, empreinte(join(cwd, f))])) });
    if (code !== 0) manques.push(`${nom} : ${etape}, code ${code} : ${erreur}`);
    return code === 0 ? sortie : null;
  };
  let etape = valide ? 'proposition' : 'commande';
  try {
    const rendu = await jouer(etape, args);
    if (rendu === null) continue;
    if (vers) writeFileSync(join(cwd, vers), rendu);
    if (!valide) continue;
    const { proposal } = JSON.parse(rendu);
    etape = 'validation';
    await jouer(etape, [...args, '--valider', proposal]);
  } catch (err) {
    manques.push(`${nom} : ${etape}, ${err.message}`);
  }
}

// Une fois plus rien en attente : ce qu'une commande a différé est parti.
process.once('beforeExit', () => {
  const connexions = tentatives().map((t, i) => `${auteurs[i] ?? 'chargement'} : connexion hors de la machine tentée vers ${designer(t)}`);
  console.log(JSON.stringify({ manques: [...manques, ...new Set(connexions)], etapes }));
});
