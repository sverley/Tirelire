/** #913, point 4 — la ligne de commande et un salon fermé, et l'annonce que porte `arreter-relais --effacer`. Données inventées (D84). */
import { beforeEach, describe, expect, it } from 'vitest';
import { RELAY_ERASE_OFFER, relayRoom, RelayRoomClosed } from '../src/index.js';
import { ecrire, lignes, paire, relais, relais2, relaisNeufs, sync } from './synchroniser-562-essai.js';

relaisNeufs();
beforeEach(() => void (relais.sachantFermer = relais2.sachantFermer = true));
const gestes = (r = relais) => r.requetes.map((q) => [q.methode, Boolean(q.corps)]);

describe('[niveau 4] #913 · 4. la clé changée', () => {
  it('synchroniser ferme l’ancien salon d’un seul geste, après l’avoir dit', async () => {
    const { app, t } = await paire();
    await t.valider('changer-cle', 'budget.sqlite');
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()['toDeposit'].text).toMatch(/l’annonce que la clé a été remplacée y part, chiffrée, à .* ce salon est alors fermé/);
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, keyNoticesLeft: [] });
    expect(gestes()).toEqual([['DELETE', true], ['GET', false], ['POST', true]]);
    expect(relais.salons.get(`/r/${relayRoom(app)}`)).toMatchObject({ ferme: true, depots: [expect.anything()] });
    expect((await sync(app)).keyReplaced).toBe(true);
  });

  it('un salon fermé dont l’annonce a expiré : le dit, sans proposer de relancer, et rien ne se perd', async () => {
    const { app, t } = await paire();
    Object.assign(relais.salons.get(`/r/${relayRoom(app)}`)!, { ferme: true, depots: [] });
    await t.regler(500);
    const s = await t.ouvrir();
    const avant = lignes(s);
    s.close();
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.erreur).toContain(new RelayRoomClosed().message);
    expect(r.erreur).not.toMatch(/Relancez/);
    expect(r.code).not.toBe(0);
    const apres = await t.ouvrir();
    expect(lignes(apres)).toEqual(avant);
    apres.close();
    // L'application le dit de même.
    ecrire(app, 'deux');
    await expect(sync(app)).rejects.toThrow(RelayRoomClosed);
  });
});

describe('[niveau 4] #913 · 5. arreter-relais --effacer, une annonce restant à faire', () => {
  it('la proposition dit que l’annonce chiffrée part, et où ; validée, l’ancien salon se ferme et le nouveau s’efface', async () => {
    const { app, t } = await paire();
    await t.valider('changer-cle', 'budget.sqlite');
    const p = await t.jouer('arreter-relais', 'budget.sqlite', '--effacer');
    const { text, keyNotices } = p.json();
    expect(keyNotices).toEqual([relais.adresse]);
    expect(text.startsWith(RELAY_ERASE_OFFER)).toBe(true);
    expect(text).toContain(`l’annonce que la clé a été remplacée y part, chiffrée, à ${relais.adresse}`);
    expect(relais.requetes).toEqual([]);
    expect((await t.jouer('arreter-relais', 'budget.sqlite', '--effacer', '--valider', p.json()['proposal'])).json()).toMatchObject({ written: true, erased: true });
    expect(gestes()).toEqual([['DELETE', true], ['DELETE', false]]);
    expect(relais.salons.get(`/r/${relayRoom(app)}`)).toMatchObject({ ferme: true, depots: [expect.anything()] });
    expect((await sync(app)).keyReplaced).toBe(true);
  });

  it('l’annonce part au relais où est l’ancien salon, qui peut en être un autre, et la proposition le nomme', async () => {
    const { t } = await paire();
    await t.valider('changer-cle', 'budget.sqlite');
    await t.jouer('arreter-relais', 'budget.sqlite');
    relais.avant = () => ({ code: 500 });
    await t.valider('synchroniser', 'budget.sqlite', '--relais', relais2.adresse);
    delete relais.avant;
    relais.requetes = [];
    relais2.requetes = [];
    const p = (await t.jouer('arreter-relais', 'budget.sqlite', '--effacer')).json();
    expect([p['relay'], p['keyNotices']]).toEqual([relais2.adresse, [relais.adresse]]);
    expect(p['text']).toContain(`chiffrée, à ${relais.adresse}`);
    await t.jouer('arreter-relais', 'budget.sqlite', '--effacer', '--valider', p['proposal']);
    expect([gestes(), gestes(relais2)]).toEqual([[['DELETE', true]], [['DELETE', false]]]);
  });
});
