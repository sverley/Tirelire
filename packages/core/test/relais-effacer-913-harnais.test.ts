// Harnais d'audit de #913 : niveau 1, hors registre — le côté ligne de commande (I12, points 4, 5 et 8). Tests du codeur retenus.
/** #913 · 4, 5 et 8 — la ligne de commande : arrêter le relais en l'effaçant, changer la clé, un relais plein. Données inventées (D84). */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { groupStanding, RELAY_ERASE_OFFER, RELAY_FULL_TEXT, relayRoom, relayStoppedText } from '../src/index.js';
import { roomOfKey } from '../src/enveloppe.js';
import { contenu, ecrire, lignes, memes, paire, relais, relais2, relaisNeufs, sync, terminal } from './synchroniser-562-essai.js';

relaisNeufs();
const gestes = (r = relais) => r.requetes.map((q) => [q.methode, Boolean(q.corps)]);
const gardes = () => [...relais.salons.values()].map((s) => s.depots.length);

describe('[niveau 1] #913 · arreter-relais --effacer', () => {
  it('propose sans requête ni écriture ; validé, efface puis arrête, sans toucher au fichier ; l’autre appareil s’en remet', async () => {
    const { app, t } = await paire();
    const avant = contenu(t.cwd);
    const octets = readFileSync(t.fichier);
    const p = await t.jouer('arreter-relais', 'budget.sqlite', '--effacer');
    expect(p.json()).toMatchObject({ written: false, text: RELAY_ERASE_OFFER, relay: relais.adresse });
    expect([contenu(t.cwd), relais.requetes]).toEqual([avant, []]);
    const r = await t.jouer('arreter-relais', 'budget.sqlite', '--effacer', '--valider', p.json()['proposal']);
    expect(r).toMatchObject({ code: 0 });
    expect(r.json()).toMatchObject({ erased: true, text: relayStoppedText(true), relay: relais.adresse });
    expect(relais.requetes.map((q) => q.methode)).toEqual(['DELETE']);
    expect([gardes(), t.instance().local['relay_address'], t.instance().local['relay_declined'], readFileSync(t.fichier).equals(octets)]).toEqual([[0], undefined, 'oui', true]);
    // La proposition ne sert qu'une fois.
    expect((await t.jouer('arreter-relais', 'budget.sqlite', '--effacer', '--valider', p.json()['proposal'])).code).toBe(1);
    ecrire(app, 'deux');
    await sync(app);
    expect((await t.valider('synchroniser', 'budget.sqlite', '--relais', relais.adresse)).code).toBe(0);
    await sync(app);
    await memes(t, app);
  });

  it.each([['405', () => ({ code: 405 })], ['une panne', () => ({ code: 500 })], ['une redirection, qui ne se suit pas', () => ({ code: 307, entetes: { location: 'https://ailleurs.exemple.invalid/' } })]])('le relais répond par %s : arrêté quand même, et le texte dit les 90 jours', async (_, reponse) => {
    const { t } = await paire();
    const avant = gardes();
    relais.avant = reponse;
    const r = await t.valider('arreter-relais', 'budget.sqlite', '--effacer');
    expect(r.json()).toMatchObject({ erased: false, text: relayStoppedText(false) });
    expect([r.code, t.instance().local['relay_declined'], gardes()]).toEqual([0, 'oui', avant]);
  });

  it('refuse sans requête : --valider seul, aucun relais retenu ; ce qui a changé pendant l’effacement n’est pas écrasé', async () => {
    const { t } = await paire();
    expect((await t.jouer('arreter-relais', 'budget.sqlite', '--valider', 'x')).code).toBe(2);
    relais.avant = () => writeFileSync(cheminInstance(t.fichier), `${readFileSync(cheminInstance(t.fichier), 'utf8')}\n`);
    expect(await t.valider('arreter-relais', 'budget.sqlite', '--effacer')).toMatchObject({ code: 3, erreur: expect.stringMatching(/ce que le relais gardait est effacé, et il n’est pas arrêté/) });
    delete relais.avant;
    expect(t.instance().local['relay_address']).toBe(relais.adresse);
    await t.jouer('arreter-relais', 'budget.sqlite');
    relais.requetes = [];
    expect(await t.jouer('arreter-relais', 'budget.sqlite', '--effacer')).toMatchObject({ code: 1, erreur: expect.stringMatching(/Aucun relais n’est retenu/) });
    expect((await terminal().jouer('arreter-relais', 'absent.sqlite', '--effacer')).code).toBe(2);
    expect(relais.requetes).toEqual([]);
  });
});

describe('[niveau 1] #913 · arreter-relais --effacer, une annonce restant à faire', () => {
  it('la proposition dit que l’annonce chiffrée part, et où ; validée, l’ancien salon se ferme et le nouveau s’efface', async () => {
    const { app, t } = await paire();
    const ancien = `/r/${relayRoom(app)}`;
    await t.valider('changer-cle', 'budget.sqlite');
    const p = await t.jouer('arreter-relais', 'budget.sqlite', '--effacer');
    const { text, cuts } = p.json();
    expect(cuts).toMatchObject([{ relay: relais.adresse }]);
    expect(text.startsWith(RELAY_ERASE_OFFER)).toBe(true);
    expect(text).toContain(`l’annonce de la nouvelle clé partent, chiffrées, au relais, et l’ancien salon, à ${relais.adresse}, s’efface et se ferme`);
    expect(relais.requetes).toEqual([]);
    expect((await t.jouer('arreter-relais', 'budget.sqlite', '--effacer', '--valider', p.json()['proposal'])).json()).toMatchObject({ written: true, erased: true });
    // Les données d'abord au nouveau salon, puis l'annonce, qui ferme l'ancien ; et le nouveau s'efface.
    expect(gestes()).toEqual([['GET', false], ['GET', false], ['POST', true], ['DELETE', true], ['DELETE', false]]);
    expect(relais.salons.get(ancien)).toMatchObject({ ferme: true, depots: [expect.anything()] });
    await sync(app); // elle suit l’annonce, sans invitation
    expect(relayRoom(app)).toBe(roomOfKey(t.instance().local['dataset_key']!));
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
    expect([p['relay'], p['cuts'].map((c: { relay: string }) => c.relay)]).toEqual([relais2.adresse, [relais.adresse]]);
    expect(p['text']).toContain(`l’ancien salon, à ${relais.adresse}, s’efface`);
    await t.jouer('arreter-relais', 'budget.sqlite', '--effacer', '--valider', p['proposal']);
    expect([gestes(), gestes(relais2)]).toEqual([[['GET', false], ['DELETE', true]], [['GET', false], ['DELETE', false]]]);
  });
});

describe('[niveau 1] #913 · synchroniser', () => {
  it('synchroniser ferme l’ancien salon d’un seul geste, après l’avoir dit', async () => {
    const { app, t } = await paire();
    const ancien = `/r/${relayRoom(app)}`;
    await t.valider('changer-cle', 'budget.sqlite');
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()['toDeposit'].text).toMatch(/L’annonce, chiffrée, de la nouvelle clé : l’ancien salon est lu une dernière fois, s’efface et se ferme avec elle/);
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, cuts: [] });
    expect(gestes()).toEqual([['GET', false], ['GET', false], ['POST', true], ['DELETE', true]]);
    expect(relais.salons.get(ancien)).toMatchObject({ ferme: true, depots: [expect.anything()] });
    await sync(app); // elle suit l’annonce, sans invitation
    expect(relayRoom(app)).toBe(roomOfKey(t.instance().local['dataset_key']!));
  });

  it.each([['a expiré', []], ['est illisible', [{ id: 99, site: 'z', envelope: { v: 1 } }]]])('un salon fermé dont l’annonce %s : le dit, sans proposer de relancer, et rien ne se perd', async (_, depots) => {
    const { app, t } = await paire();
    Object.assign(relais.salons.get(`/r/${relayRoom(app)}`)!, { ferme: true, latest: 99, depots });
    await t.regler(500);
    const s = await t.ouvrir();
    const avant = lignes(s);
    s.close();
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r.erreur).toContain('Le salon de ces données au relais est fermé, et rien n’y dit la nouvelle clé. Demandez une invitation à un autre appareil, ou invitez-le depuis celui-ci.');
    expect(r.erreur).not.toMatch(/Relancez/);
    expect(r.code).toBe(3); // rien n'est parti, et l'instance retient que son salon est fermé
    const apres = await t.ouvrir();
    expect(lignes(apres)).toEqual(avant);
    apres.close();
    // L'application le dit de même.
    ecrire(app, 'deux');
    await sync(app);
    expect(groupStanding(app)).toMatchObject({ status: 'closed', text: expect.stringContaining('rien n’y dit la nouvelle clé') });
  });

  it('un relais plein : le dit, ce qui est reçu s’écrit, et ce qui restait part ensuite', async () => {
    const { app, t } = await paire();
    ecrire(app, 'deux');
    await sync(app);
    await t.regler(500);
    relais.avant = (r) => (r.corps ? { code: 507 } : undefined);
    const r = await t.valider('synchroniser', 'budget.sqlite');
    expect(r).toMatchObject({ code: 3, erreur: expect.stringContaining(RELAY_FULL_TEXT) });
    expect(r.json()).toMatchObject({ applied: 1, pushed: 0, problem: expect.stringContaining('Ce qui restait à déposer partira à la prochaine synchronisation') });
    delete relais.avant;
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true });
    await sync(app);
    await memes(t, app);
  });
});
