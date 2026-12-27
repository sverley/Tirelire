/**
 * Tests du codeur de #925, points 2 à 4 et 26 : la ligne de commande devant un jeu d'avant le groupe et devant une invitation d'avant, et la ligne
 * de commande et l'application qui se font entrer l'une l'autre par le relais. Par fichier, dans les deux sens : `cle-invitation-enveloppe-740-coeur-harnais.test.ts`.
 * Données inventées (D84).
 */
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  approveEntry, createInvitation, currentEntryRequest, currentInvitation, FIRST_INVITATION_WARNING, inviteThroughRelay, LedgerStore, makeBundleFile, readEntryInvitation, relayRoom, relaySync, requestEntry, setDeviceName,
  setRelayAddress, syncGroup,
} from '../src/index.js';
import { hote, nommer, Poste } from './groupe-941-essai.js';
import { ecrire, SQL } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

let relais: RelaisDEssai;
beforeEach(async () => void (relais = await new RelaisDEssai().demarrer()));
afterEach(() => relais.arreter());

/** Un jeu d'avant : une clé, un relais où il a déposé, et pas de liste. */
async function jeuDAvant(): Promise<{ p: Poste; autre: LedgerStore; paquet: string }> {
  const p = new Poste('Session');
  const autre = await LedgerStore.create({ sqlJs: SQL, siteId: 'aaaaaaaaaaaa' });
  ecrire(autre, 'saisi avant');
  createInvitation(autre);
  setRelayAddress(autre, relais.adresse);
  await p.parLeCoeur((s) => {
    s.joinDataset(autre.datasetId, autre.getLocal('dataset_key')!);
    ecrire(s, 'saisi ici');
    setRelayAddress(s, relais.adresse);
  });
  await relaySync(autre, { url: relais.adresse });
  relais.requetes = [];
  return { p, autre, paquet: (await makeBundleFile(autre)).text };
}
const APPROUVER = /ne s’échangent plus tant que vos appareils ne sont pas approuvés.*Commencez sur un seul.*Rien n’est perdu.*Rien n’a été écrit ni envoyé/s;

describe('[niveau 4] #925 · 2 à 4 et 26. un jeu d’avant, par la ligne de commande', () => {
  it('synchroniser, les paquets et changer-cle disent le même remède, sans rien écrire ni envoyer', async () => {
    const { p, paquet } = await jeuDAvant();
    writeFileSync(p.chemin('p.json'), paquet);
    const avant = p.contenu();
    for (const args of [['synchroniser'], ['faire-paquet'], ['recevoir-paquet', '--paquet', 'p.json'], ['changer-cle']]) {
      const r = await p.jouer(...args);
      expect([r.code, r.erreur], args[0]).toEqual([1, expect.stringMatching(APPROUVER)]);
    }
    expect([p.contenu(), relais.requetes]).toEqual([avant, []]);
  });

  it('un jeu qui n’a jamais été relié ne voit rien de cela', async () => {
    const p = await nommer('Neuf');
    for (const args of [['synchroniser', '--relais', relais.adresse], ['faire-paquet'], ['changer-cle']]) {
      const r = await p.jouer(...args);
      expect(r.code).toBe(1);
      expect(r.erreur, args[0]).not.toMatch(APPROUVER);
    }
  });

  it('la première invitation avertit d’abord ; validée, elle lit ce qui attendait au relais, prévient l’ancien salon et commence le groupe', async () => {
    const { p, autre } = await jeuDAvant();
    const avant = p.contenu();
    const propose = await p.bien('inviter');
    expect(JSON.stringify(propose)).toContain(FIRST_INVITATION_WARNING);
    expect([p.contenu(), relais.requetes]).toEqual([avant, []]);
    // Le relais ne répond pas : rien ne commence.
    relais.avant = () => ({ code: 503 });
    expect((await p.valider('inviter')).code).not.toBe(0);
    expect(p.instance().local).not.toHaveProperty('members');
    delete relais.avant;
    await p.fait('inviter');
    expect(p.membres()).toHaveLength(1);
    expect(await p.lignes()).toEqual(['saisi avant', 'saisi ici']);
    writeFileSync(p.chemin('avant.txt'), createInvitation(autre));
    // L'autre, à la version d'avant, l'apprend de l'ancien salon.
    expect((await relaySync(autre, { url: relais.adresse })).keyReplaced).toBe(true);
    // Son invitation se refuse, sans rien changer.
    const garde = p.contenu();
    expect(await p.jouer('rejoindre', '--invitation', 'avant.txt')).toMatchObject({ code: 1, erreur: expect.stringMatching(/mettez à jour Tirelire sur l’appareil qui invite/) });
    expect(p.contenu()).toEqual(garde);
  });

  it('sans relais, elle commence sans rien envoyer', async () => {
    const { p } = await jeuDAvant();
    await p.fait('inviter', '--sans-relais');
    expect(p.membres()).toHaveLength(1);
    expect(relais.requetes).toEqual([]);
  });
});

describe('[niveau 4] #925 · 26. l’application et la ligne de commande se font entrer l’une l’autre, par le relais', () => {
  const synchro = async (app: LedgerStore) => {
    const r = await syncGroup(app, currentEntryRequest(app)?.relay ?? relais.adresse, { name: 'Téléphone' });
    if (r.failure) throw r.failure.err;
    return r;
  };
  const application = async () => {
    const app = await LedgerStore.create({ sqlJs: SQL, siteId: 'aaaaaaaaaaaa' });
    setDeviceName(app, 'Téléphone');
    return app;
  };
  const convergent = async (p: Poste, app: LedgerStore) => {
    ecrire(app, 'de l’application');
    await synchro(app);
    await p.synchro();
    await p.ecrire('de la session');
    await p.synchro();
    await synchro(app);
    const s = await p.ouvrir();
    expect([relayRoom(app), app.load().categories.map((c) => c.id).sort()]).toEqual([relayRoom(s), await p.lignes()]);
    expect(await p.lignes()).toEqual(expect.arrayContaining(['de l’application', 'de la session']));
    s.close();
  };

  it('la ligne de commande invite', async () => {
    const p = await hote('Session', relais.adresse);
    const { invitation } = await p.fait('inviter');
    const app = await application();
    requestEntry(app, readEntryInvitation(p.lire((invitation as string).split('/').at(-1)!)), { relay: true });
    const { number } = (await synchro(app)).entry!.request!;
    expect((await p.synchro())['askingToEnter']).toMatchObject([{ name: 'Téléphone', number }]);
    await p.fait('approuver');
    await p.synchro();
    expect((await synchro(app)).entry).toMatchObject({ reply: { accepted: true } });
    await convergent(p, app);
  });

  it('l’application invite', async () => {
    const app = await application();
    ecrire(app, 'un');
    const p = await nommer('Session');
    writeFileSync(p.chemin('i.txt'), await inviteThroughRelay(app, relais.adresse, { kind: 'appareil', name: 'Téléphone' }));
    const { number } = await p.fait('rejoindre', '--invitation', 'i.txt');
    await p.synchro();
    await synchro(app);
    const { asking } = currentInvitation(app)!;
    expect(asking).toMatchObject({ name: 'Session', number });
    approveEntry(app, asking!);
    await synchro(app);
    expect((await p.synchro())['entry']).toMatchObject({ status: 'approved', host: 'Téléphone' });
    await convergent(p, app);
  });
});
