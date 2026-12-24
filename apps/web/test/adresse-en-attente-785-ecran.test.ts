// @vitest-environment jsdom
// #785, sans navigateur : l'adresse donnée devant des données qui ne s'ouvrent pas reste, puis se lit après « Repartir… ».
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app, attendre, ouvrirLApplication, pause, rendu, rouvrirLApplication } from './ecran';
import { magasin, page, presser } from './jeuxDEssai';

const ADRESSE = '#budget=' + encodeURIComponent('pas un budget');
const REFUS = "Le budget de l'adresse n'a pas été importé";

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
  await app.ecrireMaintenant();
  (await magasin('readwrite')).put(new Uint8Array(200), 'ledger.sqlite');
  await pause();
});

describe('[niveau 4] #785 · des données refusées', () => {
  for (const bouton of ["Repartir d'un fichier neuf", "Repartir de l'exemple"]) {
    for (const quand of ['à l’ouverture', 'devant le refus']) {
      it(`3 · adresse déjà là ${quand} : elle reste, puis se lit après « ${bouton} »`, async () => {
        await rouvrirLApplication(quand === 'à l’ouverture' ? '/' + ADRESSE : '/');
        if (quand === 'devant le refus') {
          window.location.hash = ADRESSE;
          await pause();
          await rendu();
        }
        expect(page()).toContain("Ces données ne s'ouvrent pas ici");
        expect(window.location.hash).toBe(ADRESSE);
        expect(page()).not.toContain(REFUS);
        await presser(bouton);
        await attendre(() => page().includes(REFUS), 'la lecture');
        expect(window.location.hash).toBe('');
      });
    }
  }
});
