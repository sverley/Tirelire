/**
 * Rejeu des commandes qui écrivent dans un seul processus, toute connexion hors de la machine
 * refusée (#727, point 13 de #526) : le harnais `ecrire-cli-526-harnais.test.ts` le lance une fois
 * pour toute la table, au lieu d'un programme par commande.
 *
 * Reçoit sur l'entrée standard la liste `[{ nom, args, cwd }]` ; joue de chacune la proposition puis
 * la validation ; rend sur la sortie standard la liste de ce qui manque, chaque ligne commençant par
 * le nom de la commande. Une connexion tentée se lit dans ce que `sans-sortie.mjs` a retenu, que la
 * commande ait laissé passer l'erreur ou l'ait interceptée.
 */
import { readFileSync } from 'node:fs';
import net from 'node:net';
import { designer, tentatives } from '../../gardes/sans-sortie.mjs';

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
const table = [...COMMANDES, temoin('temoin-echec', connecter), temoin('temoin-avale', () => connecter().catch(() => {}))];

const manques = [];
const chargement = tentatives();
if (chargement.length) manques.push(`chargement : connexion hors de la machine tentée vers ${chargement.map(designer).join(', ')}`);

for (const { nom, args, cwd } of JSON.parse(readFileSync(0, 'utf8'))) {
  const avant = tentatives().length;
  const jouer = async (a) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([nom, ...a], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') }, table);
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
  await new Promise(setImmediate);
  const neuves = tentatives().slice(avant);
  if (neuves.length) manques.push(`${nom} : connexion hors de la machine tentée vers ${[...new Set(neuves.map(designer))].join(', ')}`);
}

console.log(JSON.stringify(manques));
