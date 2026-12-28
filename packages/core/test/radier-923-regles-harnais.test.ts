// Harnais d'audit de #923, hors registre, au niveau 2 : les règles du geste, et ce qui ne change pas. Le reste est dans `radier-923-harnais.test.ts`.
// Tests du codeur retenus par l'auditeur. Données et clés inventées (D84).
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeDatasetKey, datasetKeys, enteredThroughMembers, eraseRelayDeposits, groupStanding, keyAnnouncementText, removeMembers, type LedgerStore } from '../src/index.js';
import { Cercle, cle, ecrire, entrer, gardees, id, instance, lignes, radier } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
let c: Cercle;
beforeEach(async () => (c = new Cercle((relais = await new RelaisDEssai().demarrer()))));
afterEach(() => relais.arreter());

describe('[niveau 2] #923 · les règles du geste', () => {
  it('2, 3, 5. qui radie, qui se radie, et ceux qu’il avait fait entrer', async () => {
    const [a, b, x, z] = (await c.groupe('a', 'b', 'x', 'z*')) as [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
    const y = await instance('y');
    entrer(x, y);
    const w = await instance('w');
    entrer(y, w, 'assistant');
    ecrire(y, 'de y');
    await c.calmer(y, x, a);
    expect(enteredThroughMembers(a, [id(x)]).map((m) => m.name).sort()).toEqual(['w', 'y']);
    const avant = JSON.stringify(a.instanceState());
    for (const mauvais of [[id(a)], [id(await instance('q'))], [id(x), 'rien']]) expect(() => removeMembers(a, mauvais)).toThrow(/Rien n’a changé/);
    expect(JSON.stringify(a.instanceState())).toBe(avant);
    expect(() => removeMembers(z, [id(b)])).toThrow(/appareil de confiance/);
    expect(() => changeDatasetKey(z)).toThrow(/appareil de confiance/);
    const donnees = [a.datasetId, id(a), a.siteId, JSON.stringify(lignes(a))];
    const k = cle(a);
    const r = removeMembers(a, [id(x), id(y), id(x)]);
    expect(r.removed.map((m) => m.name)).toEqual(['x', 'y']);
    expect([a.datasetId, id(a), a.siteId, JSON.stringify(lignes(a))]).toEqual(donnees);
    expect(gardees(a)).toEqual([k]);
    // De proche en proche, à travers un radié ; et radier un radié est sans effet.
    expect(enteredThroughMembers(a, [id(x)]).map((m) => m.name)).toEqual(['w']);
    const neuve = cle(a);
    expect(removeMembers(a, [id(x)]).removed).toEqual([]);
    expect(cle(a)).toBe(neuve);
    expect(changeDatasetKey(a)!.removed).toEqual([]);
    expect(gardees(a)).toEqual([k, neuve]);
  });

  it('1. sans liste, changer la clé reste ce qu’il était : rien n’est rendu, et l’annonce est en v 1', async () => {
    const a = await instance('a');
    a.setLocal('relay_address', 'https://relais.exemple');
    expect(changeDatasetKey(a)).toBeUndefined();
    const [reste] = JSON.parse(a.getLocal('rooms_to_notify')!) as Array<Record<string, unknown>>;
    expect(reste).not.toHaveProperty('signed');
    expect([a.getLocal('former_keys'), datasetKeys(a).length, groupStanding(a), enteredThroughMembers(a, ['x'])]).toEqual([undefined, 1, undefined, []]);
    expect(() => removeMembers(a, ['x'])).toThrow(/Rien n’a changé/);
    await expect(keyAnnouncementText(a)).rejects.toThrow(/Rien n’a changé/);
  });

  it('6. cesser de se servir du relais coupe d’abord', async () => {
    const [a, x] = (await c.groupe('a', 'x')) as [LedgerStore, LedgerStore];
    const k = cle(a);
    radier(a, x);
    expect(await eraseRelayDeposits(a, { url: relais.adresse })).toBe(true);
    expect([c.salon(k)!.ferme, c.salon(cle(a))!.depots]).toEqual([true, []]);
  });
});
