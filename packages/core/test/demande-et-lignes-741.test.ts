/** #741, point 19 : ce qui attend au relais ne s'oublie pas, cas voisins de ceux des harnais d'audit. */
import { describe, expect, it } from 'vitest';
import { awaitingRest, exportBundle, importBundle, type LedgerStore } from '../src/index.js';
import { direct, ecrire, invite, lignes, restaurer, types, unTrou, voyage } from './salon-d-essai.js';

const echange = async (voie: string, b: LedgerStore, autre: LedgerStore) => {
  if (voie === 'direct') await direct(b, autre);
  else importBundle(b, voyage(exportBundle(autre)));
};

describe.each(['direct', 'fichier'])('[niveau 4] I8 · #741 · 19. ce qui attend ne s’oublie pas (%s)', (voie) => {
  it('la demande déposée puis perdue : le besoin reste et se dit, et se redépose dès qu’une autre a déposé', async () => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    // L'entrée de C, que B a apprise, puis sa demande.
    expect(types(salon.synchroniser(b).deposes)).toEqual(['lignes', 'demande']);
    salon.perdreLeDernier();
    await echange(voie, b, c);
    expect(awaitingRest(b)).toBe(true);
    ecrire(a, 'encore');
    for (const s of [a, b, a, b]) salon.synchroniser(s);
    expect(lignes(b)).toEqual(lignes(a));
    expect(awaitingRest(b)).toBe(false);
    for (const s of [a, b]) expect(salon.synchroniser(s).deposes).toEqual([]);
  });

  it('un paquet lu ensuite, qui suppose connu plus que la demande, l’éteint s’il apporte ce qui attendait', async () => {
    const { salon, a, b } = await unTrou();
    salon.synchroniser(b);
    const avant = b.getKnowledge();
    ecrire(b, 'de-b');
    importBundle(b, voyage(exportBundle(a, { ...avant, b: b.getKnowledge().b! })));
    expect(awaitingRest(b)).toBe(false);
  });

  it('le besoin survit à une restauration', async () => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    salon.lire(b);
    const b2 = await restaurer(b, b.export());
    await echange(voie, b2, c);
    for (const s of [b2, a, b2]) salon.synchroniser(s);
    expect(lignes(b2)).toEqual(lignes(a));
  });
});
