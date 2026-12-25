/**
 * Rejeu des commandes de la ligne de commande dans un seul processus, toute connexion hors de la machine
 * refusée (#727, point 13 de #526 ; #267) : les tests « rien ne sort » le préchargent (`--import`) dans le
 * point d'entrée, qu'ils lancent comme l'utilisateur (`sans-sortie-cli.ts`). Quand la commande du point
 * d'entrée n'a plus rien en attente, il en joue d'autres à la suite, au lieu d'un programme par commande.
 *
 * Reçoit sur l'entrée standard la liste `[{ nom, args, cwd, valide, vers }]`, jouée dans l'ordre : de
 * chacune la commande, puis, si `valide`, la même avec la proposition qu'elle a rendue ; `vers` : le
 * fichier du dossier où écrire ce qu'elle rend. Rend à la fin, sur la dernière ligne de la sortie standard,
 * `{ manques, etapes }` :
 * - `manques` : ce qui manque, chaque ligne commençant par le nom de la commande, ou par « point
 *   d'entrée », chargement compris. Une connexion tentée se lit dans ce que `sans-sortie.mjs` a retenu, que
 *   la commande ait laissé passer l'erreur ou l'ait interceptée ; elle se met au compte de la commande qui
 *   l'a lancée, même partie après son retour (complété par l'auditeur) ;
 * - `etapes` : pour chaque appel, son code, ses deux sorties, et le dossier tel qu'il l'a laissé, chaque
 *   fichier avec l'empreinte de son contenu, et les connexions vers la machine même (#562) ; la première, `point d'entrée`, dit son code et le dossier,
 *   ses sorties étant celles du processus, jusqu'à la ligne `FIN_DU_POINT_D_ENTREE`.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { cibleDe, designer, tentatives } from '../../gardes/sans-sortie.mjs';

/** La commande en cours, suivie jusque dans ce qu'elle diffère ; `auteurs[i]` a lancé la tentative `i`. */
const enCours = new AsyncLocalStorage();
const auteurs = [];
/** Les connexions vers la machine même, de l'étape en cours : `sans-sortie.mjs` les laisse passer (#562). */
let versLaMachine = [];
const refus = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  const avant = tentatives().length;
  const r = refus.apply(this, args);
  if (tentatives().length === avant) versLaMachine.push(designer(cibleDe(args)));
  while (auteurs.length < tentatives().length) auteurs.push(enCours.getStore());
  return r;
};

const FIN_DU_POINT_D_ENTREE = '--- fin du point d\'entrée ---';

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
const TEMOINS = [
  temoin('temoin-echec', connecter),
  temoin('temoin-avale', () => connecter().catch(() => {})),
  temoin('temoin-differe', async () => void setTimeout(() => connecter().catch(() => {}), 50)),
];

const manques = [];
const etapes = [];
const empreinte = (f) => createHash('sha1').update(readFileSync(f)).digest('hex');
const etatDuDossier = (cwd) => Object.fromEntries(readdirSync(cwd).sort().map((f) => [f, empreinte(join(cwd, f))]));

async function rejouer() {
  const code = process.exitCode ?? 0;
  etapes.push({ nom: "point d'entrée", etape: 'commande', code, sortie: '', erreur: '', dossier: etatDuDossier(process.env.INIT_CWD), versLaMachine });
  if (code !== 0) manques.push(`point d'entrée : code ${code}`);
  console.log(FIN_DU_POINT_D_ENTREE);
  console.error(FIN_DU_POINT_D_ENTREE);
  // Celles que le point d'entrée a chargées : le même module.
  const { COMMANDES, executer } = await import('../bin/commandes.ts');
  const table = [...COMMANDES, ...TEMOINS];
  let entree = '';
  for await (const t of process.stdin.setEncoding('utf8')) entree += t;
  for (const { nom, args, cwd, valide, vers } of JSON.parse(entree)) {
    /** Joue une étape ; rend ce que la commande a rendu, ou `null` si elle a échoué. */
    const jouer = async (etape, a) => {
      let sortie = '';
      let erreur = '';
      versLaMachine = [];
      const io = { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') };
      const code = await enCours.run(nom, () => executer([nom, ...a], io, table));
      etapes.push({ nom, etape, code, sortie, erreur, dossier: etatDuDossier(cwd), versLaMachine });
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
    const connexions = tentatives().map((t, i) => `${auteurs[i] ?? "point d'entrée"} : connexion hors de la machine tentée vers ${designer(t)}`);
    console.log(JSON.stringify({ manques: [...manques, ...new Set(connexions)], etapes }));
  });
}
process.once('beforeExit', () => void rejouer());
