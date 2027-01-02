// @vitest-environment jsdom
// Harnais d'audit de #1099 : niveau 0, cité en entier par le registre (I7, docs/gardes.md). Ce que la banque annonce, sur un appareil
// protégé : chiffré comme son réglage, absent d'une sauvegarde, et ôté avec le lien ou les données. Les autres règles, hors registre :
// `attente-1099-regles-harnais.test.ts`. Les numéros sont ceux du « Fait quand ». Tout y est inventé (D84).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { allerA, app, codeDeSecours } from './ecran';
import { toutGarde } from './garde';
import { ouvrirAvec, parCode, texte } from './fichiersChiffresDEssai';
import { chaqueTestSurUnAppareilNeuf, instantane } from './protectionDEssai';
import { allerALaBanque, banque, geste, op, ouvrir, pret, rattacher, rouvrirLApplication } from './banque-1004';
import { JOUR } from './banque-1011-essai';

/** Ce que l'APK remet à Android pour l'enregistrer. */
const remis: Uint8Array[] = [];
vi.mock('@capacitor/filesystem', () => ({ Directory: {}, Filesystem: { writeFile: async ({ data }: { data: string }) => (remis.push(Buffer.from(data, 'base64')), { uri: 'x' }) } }));
vi.mock('@capacitor/share', () => ({ Share: { share: async () => ({}) } }));

const LIBELLE = 'ZZYX EN ATTENTE INVENTEE';
const MARQUES = [LIBELLE, 'banque-attente'];
/** Ce que le navigateur garde tel quel, chaque suite d'octets lue comme du texte. */
const telQuel = () => JSON.stringify(instantane(), (_c, v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9+/]{16,}=*$/.test(v) ? v + Buffer.from(v, 'base64').toString('latin1') : v));
const dechiffre = () => JSON.stringify([toutGarde(), { ...localStorage }]);
const portees = (contenu: string) => MARQUES.filter((m) => contenu.includes(m));
const enMemoire = () => [app.store.getLocal('banque-attente'), app.ledger.pending];

describe('[niveau 0] I7 · #1099 · ce que la banque annonce est chiffré sur l’appareil, n’est dans aucune sauvegarde, et s’en va avec le lien ou les données', () => {
  chaqueTestSurUnAppareilNeuf();
  beforeEach(async () => {
    await ouvrir();
    await pret();
    banque.comptes[0]!.operations = [op(JOUR(), '-12.34', LIBELLE, { status: 'OTHR' })];
    await allerA('Import');
    await geste('Lire la banque', 'Ce que la banque a donné');
    await app.ecrireMaintenant();
    expect(portees(dechiffre())).toEqual(MARQUES);
    await allerA('Plan'); // l'aperçu se ferme
  });

  function chiffre(enClair = '') {
    expect(portees(telQuel() + enClair)).toEqual([]);
  }
  it('3. gardée chiffrée, elle se retrouve à l’ouverture suivante', async () => {
    chiffre();
    await rouvrirLApplication();
    expect(app.ledger.pending).toMatchObject([{ accountId: 'acc-principal', operations: [{ label: LIBELLE, amount: -1_234 }] }]);
    chiffre();
  });
  it.fails('témoin rouge · la liste gardée en clair à côté', () => chiffre(app.store.getLocal('banque-attente')));

  it('3. ni la sauvegarde chiffrée, une fois ouverte, ni le fichier ne la portent', async () => {
    await app.saveBackup();
    const ferme = remis.at(-1)!;
    const clair = Buffer.from(await ouvrirAvec(ferme, parCode(codeDeSecours))).toString('latin1');
    expect(clair).toContain('SQLite format 3');
    expect(portees(clair + texte(ferme) + Buffer.from(await app.exportBytes()).toString('latin1'))).toEqual([]);
  });

  it('4. un autre jeu de données ne la voit pas ; le premier la retrouve', async () => {
    const premier = app.jeux[0]!.id;
    await app.creerJeu({ nom: 'Second', nomDuSeul: 'Premier' });
    expect(enMemoire()).toEqual([undefined, undefined]);
    await app.ouvrirJeu(premier);
    expect(app.ledger.pending).toHaveLength(1);
  });

  const gestes: Array<[string, () => Promise<unknown>]> = [
    ['l’exemple chargé à la place', () => app.loadExample()],
    ['d’autres données à la place', () => app.replaceWith(exampleLedger())],
    ['un fichier importé à la place', async () => expect(await app.importFile(await app.exportBytes())).toBe(true)],
    ['« Tout effacer »', () => app.eraseAll()],
    ['le compte rattaché à un autre', async () => (await allerALaBanque(), rattacher('acc-livret'))],
    ['« Tout retirer »', async () => (await allerALaBanque(), geste('Tout retirer', 'C’est effacé de cet appareil'))],
  ];
  for (const [quoi, faire] of gestes)
    it(`4. ${quoi} : rien n’en reste, ni à l’écran, ni sur l’appareil`, async () => {
      await faire();
      expect(enMemoire()).toEqual([undefined, undefined]);
      await app.ecrireMaintenant();
      expect(portees(dechiffre())).toEqual([]);
      await rouvrirLApplication();
      expect(enMemoire()).toEqual([undefined, undefined]);
    });
});
