/** #741, point 19 : ce qui attend au relais ne s'oublie pas, et s'éteint quand il arrive ou que la demande a sa réponse. */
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
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    salon.perdreLeDernier();
    await echange(voie, b, c);
    expect(awaitingRest(b)).toBe(true);
    ecrire(a, 'encore');
    for (const s of [a, b, a, b]) salon.synchroniser(s);
    expect(lignes(b)).toEqual(lignes(a));
    expect(awaitingRest(b)).toBe(false);
    for (const s of [a, b]) expect(salon.synchroniser(s).deposes).toEqual([]);
  });

  it.each([false, true])('celle qui l’apporte l’éteint (demande déjà déposée : %s)', async (deposee) => {
    const { salon, a, b } = await unTrou();
    if (deposee) salon.synchroniser(b);
    else salon.lire(b);
    await echange(voie, b, a);
    expect(lignes(b)).toEqual(lignes(a));
    expect(awaitingRest(b)).toBe(false);
    expect(types(salon.synchroniser(b).deposes)).not.toContain('demande');
  });

  it('un paquet lu ensuite, qui suppose connu plus que la demande, l’éteint s’il apporte ce qui attendait', async () => {
    const { salon, a, b } = await unTrou();
    salon.synchroniser(b);
    const avant = b.getKnowledge();
    ecrire(b, 'de-b');
    importBundle(b, voyage(exportBundle(a, { ...avant, b: b.getKnowledge().b! })));
    expect(awaitingRest(b)).toBe(false);
  });

  it('ce que plus personne n’a ne se redemande pas sans fin : la réponse au relais éteint le besoin', async () => {
    const { salon, a, b } = await unTrou();
    const c = await invite(a, 'c');
    salon.synchroniser(c);
    salon.lire(b);
    await echange(voie, b, c); // A n'est plus jamais ouverte
    expect(types(salon.synchroniser(b).deposes)).toContain('demande');
    for (const s of [c, b, c, b]) salon.synchroniser(s);
    expect(awaitingRest(b)).toBe(false);
    for (const s of [c, b]) expect(salon.synchroniser(s).deposes).toEqual([]);
    expect(lignes(b)).toEqual(lignes(c));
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
