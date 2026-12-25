// Harnais d'audit de #611 (U9) : l'aide, points 1 à 4, hors registre.
/**
 * L'aide de la ligne de commande (#611, points 1 à 4) : la liste par défaut, l'aide commande par commande, et l'aide
 * entière à la demande, toutes sorties de la table.
 */
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import { APPEL, COMMANDES, aide, executer, ligneDe, liste, type Commande } from '../bin/commandes.js';

async function jouer(...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: tmpdir(), sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, sortie, erreur };
}
/** Ce qui manque à la liste d'une table : une commande sans sa ligne, ou que la liste ne montre pas. */
const manques = (commandes: readonly Commande[]) => {
  const texte = liste(commandes);
  return commandes.filter((c) => !ligneDe(c) || ligneDe(c).length > 120 || ligneDe(c).includes('\n') || !texte.includes(`\n${c.nom}${c.ecrit || c.sort ? ' (écrit)' : ''} : ${ligneDe(c)}`)).map((c) => c.nom);
};

describe('[niveau 2] #611 · l’aide se lit commande par commande', () => {
  it('1 · `aide` seule : l’appel, les valeurs, la proposition et la validation, l’instance, l’aide d’une commande, puis chaque commande en une ligne, en 20 000 caractères au plus', async () => {
    const r = await jouer('aide');
    expect(r.code).toBe(0);
    for (const t of [`${APPEL} <commande>`, `${APPEL} aide <commande>`, 'centimes entiers', '--valider <proposition>', '.instance.json']) expect(r.sortie).toContain(t);
    expect(manques(COMMANDES)).toEqual([]);
    expect(r.sortie).not.toContain('Codes de sortie :');
    expect(r.sortie.length).toBeLessThanOrEqual(20000);
    expect((await jouer()).sortie).toBe(r.sortie);
  });

  it('2 · `aide <commande>` rend son détail et rien d’autre, mot pour mot celui de l’aide entière ; plusieurs noms, plusieurs aides', async () => {
    const entiere = (await jouer('aide', 'tout')).sortie;
    expect(entiere).toBe(aide());
    for (const c of COMMANDES) {
      const r = await jouer('aide', c.nom);
      expect(r.sortie.startsWith(`${c.nom} `) || r.sortie.startsWith(`${c.nom}\n`), c.nom).toBe(true);
      expect(entiere, c.nom).toContain(`\n\n${r.sortie}`);
      expect(r.sortie, c.nom).not.toContain('\n\n');
    }
    expect((await jouer('aide', 'soldes', 'plan')).sortie).toBe(`${(await jouer('aide', 'soldes')).sortie}\n\n${(await jouer('aide', 'plan')).sortie}`);
    const inconnue = await jouer('aide', 'soldes', 'n-existe-pas');
    expect([inconnue.code, inconnue.sortie]).toEqual([2, '']);
    expect(inconnue.erreur).toContain(`${APPEL} aide`);
  });

  it('3 · une commande mal appelée renvoie à son aide ; une commande inconnue, à la liste', async () => {
    const mal = await jouer('soldes');
    expect(mal.code).toBe(2);
    expect(mal.erreur).toContain(`L’aide : ${APPEL} aide soldes`);
    const inconnue = await jouer('n-existe-pas');
    expect(inconnue.code).toBe(2);
    expect(inconnue.erreur).toBe(`Commande inconnue : n-existe-pas. La liste des commandes : ${APPEL} aide`);
  });

  it('4 · la ligne d’une commande offerte au copilote est celle qu’il reçoit ; témoin : une commande ajoutée sans sa ligne rougit', () => {
    for (const c of COMMANDES) if (c.portee && 'dit' in c.portee) expect(ligneDe(c)).toBe(c.portee.dit);
    const ajoutee: Commande = { nom: 'temoin', portee: { hors: 'pour le test' }, rend: 'rien.', arguments: [], sorties: { 0: 'toujours' }, fait: [coeur.todayISO], lancer: async () => 0 };
    expect(manques([...COMMANDES, ajoutee])).toEqual(['temoin']);
  });
});
