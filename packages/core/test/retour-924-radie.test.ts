/** Un assistant radié, au relais : sa copie change de salon, et l'on revient encore sur lui (#924, points 12, 15 et 27). Données inventées (D84). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assistantChanges, planRollback, setRelayAddress, type LedgerStore } from '../src/index.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { accordes, Cercle, ecrire, entrer, id, instance, radier } from './radier-923-essai.js';
import { bref, copie, nomDe, revenir } from './retour-924-essai.js';

let relais: RelaisDEssai;
beforeAll(async () => void (relais = await new RelaisDEssai().demarrer()));
afterAll(() => relais.arreter());

describe('[niveau 4] #924 · un assistant radié', () => {
  it('12, 15, 27. ce qu’il avait déposé sans que personne l’ait lu entre avec sa copie ; un appareil entré après la reçoit, et revient en arrière pour tous', async () => {
    const cercle = new Cercle(relais);
    const [a, b, x] = (await cercle.groupe('a', 'b', 'x*')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(x, 'de a', 'changé');
    await cercle.sync(x);
    const r = await cercle.sync(b);
    expect(r.assistants).toEqual([{ id: id(x), name: 'x', added: 0, modified: 1, deleted: 0 }]);
    ecrire(x, 'neuf');
    await cercle.sync(x); // `a` n'a encore rien lu de tout cela
    radier(a, x);
    await cercle.calmer(a, b);
    await cercle.sync(x).catch(() => {});
    accordes(a, b);
    expect(copie(a).length).toBeGreaterThan(0);
    expect(copie(b)).toEqual(copie(a));
    const c = await instance('c');
    c.joinDataset(a.datasetId, a.getLocal('dataset_key')!);
    entrer(a, c);
    setRelayAddress(c, relais.adresse);
    await cercle.calmer(a, c, b);
    accordes(a, b, c);
    expect(copie(c)).toEqual(copie(a));
    expect(assistantChanges(c)).toMatchObject([{ id: id(x), name: 'x', gone: true }]);
    expect(bref(planRollback(c, { assistant: id(x) }))).toEqual({ remis: ['de a'], retires: ['de x', 'neuf'], restent: [] });
    revenir(c, x);
    await cercle.calmer(c, a, b);
    accordes(a, b, c);
    for (const s of [a, b, c]) expect([nomDe(s, 'de a'), nomDe(s, 'neuf')]).toEqual(['de a', 'supprimée']);
    const n = relais.requetes.filter((q) => q.methode === 'POST').length;
    await cercle.calmer(a, b, c);
    expect(relais.requetes.filter((q) => q.methode === 'POST')).toHaveLength(n);
  }, 30_000);
});
