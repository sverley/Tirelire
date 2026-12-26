// Harnais d'audit de #913 : niveau 1, hors registre — le côté ligne de commande (I12, points 4, 5 et 8). Tests du codeur retenus.
/** #913 · 4, 5 et 8 — la ligne de commande : arrêter le relais en l'effaçant, changer la clé, un relais plein. Données inventées (D84). */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { RELAY_ERASE_OFFER, RELAY_FULL_TEXT, relayRoom, relayStoppedText } from '../src/index.js';
import { contenu, ecrire, memes, paire, relais, relaisNeufs, sync, terminal } from './synchroniser-562-essai.js';

relaisNeufs();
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

describe('[niveau 1] #913 · synchroniser', () => {
  it('après changer-cle : l’ancien salon s’efface, et ne garde que l’annonce', async () => {
    const { app, t } = await paire();
    await t.valider('changer-cle', 'budget.sqlite');
    expect((await t.jouer('synchroniser', 'budget.sqlite')).json()['toDeposit']).toMatchObject({ text: expect.stringMatching(/ancien salon gardait s’efface/) });
    expect((await t.valider('synchroniser', 'budget.sqlite')).json()).toMatchObject({ completed: true, keyNoticesLeft: [] });
    expect(relais.requetes.map((q) => q.methode)).toEqual(['DELETE', 'POST', 'GET', 'POST']);
    expect(relais.salons.get(`/r/${relayRoom(app)}`)!.depots).toHaveLength(1);
    expect((await sync(app)).keyReplaced).toBe(true);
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
