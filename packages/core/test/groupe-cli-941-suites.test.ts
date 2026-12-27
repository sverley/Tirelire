/**
 * Tests du codeur de #941 : deux radiations faites chacune de son côté, et arrêter le relais quand une coupure reste à faire.
 * Données et clés inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entrerParRelais, hote, nommer, type Poste } from './groupe-941-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
});
afterEach(() => relais.arreter());

async function groupe(...autres: string[]): Promise<Poste[]> {
  const h = await hote('Salon', relais.adresse);
  const tous = [h];
  for (const nom of autres) {
    const p = await nommer(nom);
    await entrerParRelais(h, p);
    tous.push(p);
  }
  for (let i = 0; i < 2; i++) for (const p of tous) await p.synchro();
  return tous;
}

describe('[niveau 4] #941 · ce qui suit une radiation', () => {
  it('10, 13. deux appareils radient chacun un autre, sans se le dire : ils s’accordent sans geste, et aucune ligne ne manque', async () => {
    const [h, b, c, d] = (await groupe('Bureau', 'Cuisine', 'Grenier')) as [Poste, Poste, Poste, Poste];
    for (const [p, id] of [[h, 'un'], [b, 'deux'], [c, 'trois'], [d, 'quatre']] as const) await p.ecrire(id);
    for (const p of [c, d]) await p.synchro();
    await h.fait('radier', '--membres', h.id('Cuisine'));
    await b.fait('radier', '--membres', b.id('Grenier'));
    for (let i = 0; i < 3; i++) for (const p of [h, b]) await p.valider('synchroniser');
    for (const p of [h, b]) {
      expect(await p.lignes(), p.nom).toEqual(['de Salon', 'deux', 'quatre', 'trois', 'un']);
      expect(p.membres().map((m) => m.name).sort(), p.nom).toEqual(['Bureau', 'Salon']);
      expect((await p.bien('groupe'))['cuts']).toEqual([]);
    }
    expect(b.cle()).toBe(h.cle());
    for (const p of [c, d]) expect((await p.valider('synchroniser')).json['standing']).toMatchObject({ status: 'removed' });
  }, 60_000);

  it('14. arreter-relais --effacer dit la coupure qui reste et la finit d’abord : le radié n’y lit plus rien', async () => {
    const [h, c] = (await groupe('Cuisine')) as [Poste, Poste];
    await h.fait('radier', '--membres', h.id('Cuisine'));
    const avant = relais.requetes.length;
    const p = await h.bien('arreter-relais', '--effacer');
    expect(p['cuts']).toMatchObject([{ relay: relais.adresse, removed: ['Cuisine'] }]);
    expect(relais.requetes).toHaveLength(avant);
    const f = await h.fait('arreter-relais', '--effacer');
    expect(f).toMatchObject({ erased: true });
    expect((await h.bien('groupe'))['cuts']).toEqual([]);
    expect((await c.valider('synchroniser')).json).toMatchObject({ standing: { status: 'removed' } });
  }, 60_000);
});
