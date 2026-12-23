/**
 * Rejeu des commandes qui écrivent dans un seul processus, toute connexion hors de la machine
 * refusée (#727, point 13 de #526) : le harnais `ecrire-cli-526-harnais.test.ts` le lance une fois
 * pour toute la table, au lieu d'un programme par commande.
 *
 * Reçoit sur l'entrée standard la liste `[{ nom, args, cwd }]` ; joue de chacune la proposition puis
 * la validation ; rend sur la sortie standard la liste de ce qui manque, chaque ligne commençant par
 * le nom de la commande. Une connexion tentée se lit dans ce que `sans-sortie.mjs` a retenu, que la
 * commande ait laissé passer l'erreur ou l'ait interceptée ; elle se met au compte de la commande qui
 * l'a lancée, même partie après son retour (complété par l'auditeur).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import net from 'node:net';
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

/** Les témoins rouges, joués seulement s'ils sont demandés. */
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
for (const { nom, args, cwd } of JSON.parse(readFileSync(0, 'utf8'))) {
  const jouer = async (a) => {
    let sortie = '';
    let erreur = '';
    const io = { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') };
    const code = await enCours.run(nom, () => executer([nom, ...a], io, table));
    return { code, sortie, erreur };
  };
  let etape = 'proposition';
  try {
    const p = await jouer(args);
    if (p.code !== 0) manques.push(`${nom} : ${etape}, code ${p.code} : ${p.erreur}`);
    else {
      etape = 'validation';
      const e = await jouer([...args, '--valider', JSON.parse(p.sortie).proposal]);
      if (e.code !== 0) manques.push(`${nom} : ${etape}, code ${e.code} : ${e.erreur}`);
    }
  } catch (err) {
    manques.push(`${nom} : ${etape}, ${err.message}`);
  }
}

// Une fois plus rien en attente : ce qu'une commande a différé est parti.
process.once('beforeExit', () => {
  const connexions = tentatives().map((t, i) => `${auteurs[i] ?? 'chargement'} : connexion hors de la machine tentée vers ${designer(t)}`);
  console.log(JSON.stringify([...manques, ...new Set(connexions)]));
});
