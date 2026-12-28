/**
 * Harnais d'audit de #925, troisième fichier : C8 par la ligne de commande, niveaux 0 et 1, au registre — composé des tests du codeur. Un jeu d'avant le
 * groupe, points 2 à 4 et 26 : il n'échange plus, sa première invitation le reprend, une invitation d'avant se refuse. La ligne de commande avec
 * l'application est jouée par l'écran, dans `apps/web/test/groupe-925-harnais.test.ts`. Données inventées (D84).
 */
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FIRST_INVITATION_WARNING, LedgerStore, setRelayAddress } from '../src/index.js';
import { nommer, Poste } from './groupe-941-essai.js';
import { apprendre, deposerDAvant, depotDAvant, invitationDAvant } from './entree-933-essai.js';
import { donnerLaCle } from './jeu-d-essai.js';
import { ecrire, SQL } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => void (relais = await new RelaisDEssai().demarrer()));
afterEach(() => relais.arreter());

/** Un jeu d'avant : une clé, un relais où il a déposé, et pas de liste. */
async function jeuDAvant(): Promise<{ p: Poste; autre: LedgerStore; paquet: string }> {
  const p = new Poste('Session');
  const autre = await LedgerStore.create({ sqlJs: SQL, siteId: 'aaaaaaaaaaaa' });
  ecrire(autre, 'saisi avant');
  donnerLaCle(autre);
  setRelayAddress(autre, relais.adresse);
  await p.parLeCoeur((s) => {
    s.joinDataset(autre.datasetId, autre.getLocal('dataset_key')!);
    ecrire(s, 'saisi ici');
    setRelayAddress(s, relais.adresse);
  });
  await deposerDAvant(relais, autre);
  relais.requetes = [];
  return { p, autre, paquet: JSON.stringify(await depotDAvant(autre)) };
}
const APPROUVER = /ne s’échangent plus tant que vos appareils ne sont pas approuvés.*Commencez sur un seul.*Rien n’est perdu.*Rien n’a été écrit ni envoyé/s;

describe('[niveau 1] C8 · #925 · 2 à 4 et 26. un jeu d’avant, par la ligne de commande', () => {
  /** `aussi` : une commande qu'une version cassée laisserait passer. */
  const seRefuse = async (...aussi: string[][]) => {
    const { p, paquet } = await jeuDAvant();
    writeFileSync(p.chemin('p.json'), paquet);
    const avant = p.contenu();
    for (const args of [['synchroniser'], ['faire-paquet'], ['recevoir-paquet', '--paquet', 'p.json'], ['changer-cle'], ...aussi] as [string, ...string[]][]) {
      const r = await p.jouer(...args);
      expect([r.code, r.erreur], args[0]).toEqual([1, expect.stringMatching(APPROUVER)]);
    }
    expect([p.contenu(), relais.requetes]).toEqual([avant, []]);
  };
  it('2 · synchroniser, les paquets et changer-cle disent le même remède, sans rien écrire ni envoyer', () => seRefuse());
  it.fails('témoin rouge · une commande qui sert encore sur un jeu d’avant', () => seRefuse(['groupe']));

  it('2 · un jeu qui n’a jamais été relié ne voit rien de cela', async () => {
    const p = await nommer('Neuf');
    for (const args of [['synchroniser', '--relais', relais.adresse], ['faire-paquet'], ['changer-cle']]) {
      const r = await p.jouer(...args);
      expect(r.code).toBe(1);
      expect(r.erreur, args[0]).not.toMatch(APPROUVER);
    }
  });

  it('[niveau 0] 3, 4 · la première invitation avertit d’abord ; validée, elle lit ce qui attendait au relais, prévient l’ancien salon et commence le groupe', async () => {
    const { p, autre } = await jeuDAvant();
    const avant = p.contenu();
    const propose = await p.bien('inviter');
    expect(JSON.stringify(propose)).toContain(FIRST_INVITATION_WARNING);
    expect([p.contenu(), relais.requetes]).toEqual([avant, []]);
    // Le relais ne répond pas : rien ne commence.
    relais.avant = () => ({ code: 503 });
    expect((await p.valider('inviter')).code).not.toBe(0);
    expect(p.instance().local).not.toHaveProperty('members');
    delete relais.avant;
    await p.fait('inviter');
    expect(p.membres()).toHaveLength(1);
    expect(await p.lignes()).toEqual(['saisi avant', 'saisi ici']);
    writeFileSync(p.chemin('avant.txt'), invitationDAvant(autre));
    // L'autre l'apprend de l'ancien salon.
    await apprendre(autre);
    // Son invitation se refuse, sans rien changer.
    const garde = p.contenu();
    expect(await p.jouer('rejoindre', '--invitation', 'avant.txt')).toMatchObject({ code: 1, erreur: expect.stringMatching(/mettez à jour Tirelire sur l’appareil qui invite/) });
    expect(p.contenu()).toEqual(garde);
  });

  it('3 · sans relais, elle commence sans rien envoyer', async () => {
    const { p } = await jeuDAvant();
    await p.fait('inviter', '--sans-relais');
    expect(p.membres()).toHaveLength(1);
    expect(relais.requetes).toEqual([]);
  });
});
