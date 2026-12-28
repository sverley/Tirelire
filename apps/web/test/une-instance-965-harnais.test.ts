// @vitest-environment jsdom
/**
 * Harnais d'audit de #965, premier fichier de l'interface : I8, niveau 1, cité en entier par le registre — composé des tests du codeur, complétés.
 * Points 1 à 3, par l'écran, sans navigateur : quitter un jeu qui attend d'entrer dans des données, puis rejoindre de nouveau, n'en laisse qu'une instance,
 * sans rien perdre. L'autre appareil tient l'exemple. Les niveaux 2 et 3 sont dans `une-instance-965-ecran-harnais.test.ts`. Données de l'exemple, et inventées (D84).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { approveEntry, currentEntryRequest, currentInvitation, ecrireLeProjet, entryReplyText, exampleLedger, inviteThroughRelay, inviteToGroup, memberList, memoryTransportPair, readEntryRequest, welcomeDirect, type LedgerStore, type Transport } from '@tirelire/core';
import { app, attendre, rendu } from './ecran';
import { champ, nombre, ouvrir, page, presser, remplir, valeur, vienne } from './groupeDEssai';
import { retenu } from './jeuxDEssai';
import { approuverQuandIlVient, commencer, copie, ecrire, lignes, neuf, relais, RELAIS } from './salonDEssai';

vi.setConfig({ testTimeout: 60_000 });
vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));

/** La connexion directe : l'autre bout de `fil`, une fois `relie`. */
let fil: Transport | undefined;
let relier: () => void;
let relie: Promise<void>;
vi.doMock('../src/lib/webrtc', () => ({
  WebRtcPeer: class {
    connected = relie;
    createOffer = async () => ({ code: 'offre' });
    acceptOffer = async () => ({ code: 'reponse' });
    transport = () => fil!;
    close() {}
  },
}));
afterEach(async () => {
  fil = undefined;
  await retenu();
  await app.ecrireMaintenant();
  vi.restoreAllMocks();
});

const parRelais = { kind: 'appareil', name: 'Ordinateur' } as const;
const inviter = (a: LedgerStore) => inviteThroughRelay(a, RELAIS.url, parRelais);
const ids = (s: LedgerStore) => s.load().categories.map((c) => c.id);
/** Combien de jeux du profil tiennent ces données. */
const tenues = (a: LedgerStore) => app.jeux.map((j) => (j.id === app.jeu ? app.store.datasetId : j.dataset)).filter((d) => d === a.datasetId).length;
async function coller(texte: string) {
  app.invitationRecue = texte;
  await rendu();
}
async function rejoindre(texte: string) {
  await coller(texte);
  await presser('Rejoindre');
  await attendre(() => !!nombre(), 'le nombre');
  await retenu();
}
async function aller(jeu: string) {
  await app.ouvrirJeu(jeu);
  app.go('sync');
  await rendu();
  await retenu();
}
/** Un autre appareil tient l'exemple. Ici, avec ses données ou vierge, on demande à y entrer. Rend l'hôte, le jeu d'avant et celui qui attend. */
async function quiAttend(avecDonnees = true) {
  const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
  ecrireLeProjet(a, exampleLedger());
  ecrire(a, 'chez-a');
  await ouvrir(avecDonnees);
  const premier = app.jeu;
  await rejoindre(await inviter(a));
  return { a, premier, attend: app.jeu };
}

/** Quitter, puis rejoindre par une nouvelle invitation. `casse` : une application qui ne voit pas qu'un jeu attend. */
async function quitterPuisRejoindre(casse = false) {
  const { a, premier, attend } = await quiAttend();
  expect(attend).not.toBe(premier);
  const nom = app.nomDuJeu;
  if (casse) vi.spyOn(app, 'jeuQuiAttend').mockReturnValue(undefined);
  await aller(premier);
  const ici = lignes(app.store);
  const texte = await inviter(a);
  await coller(texte);
  expect(page()).toContain(`« ${nom} » attend déjà`);
  expect(champ('Nom du nouveau jeu')).toBeUndefined();
  await rejoindre(texte);
  const n = nombre();
  expect([app.jeu, app.jeux.length]).toEqual([attend, 2]);
  await aller(premier);
  await rejoindre(texte);
  expect([app.jeu, app.jeux.length, nombre()]).toEqual([attend, 2, n]);
  await approuverQuandIlVient(a);
  await vienne('Relié avec Ordinateur');
  await attendre(() => ids(app.store).includes('chez-a'), 'les données');
  expect([app.jeu, app.jeux.length, tenues(a)]).toEqual([attend, 2, 1]);
  expect(lignes(app.store)).toEqual(lignes(a));
  await aller(premier);
  expect(lignes(app.store)).toEqual(ici);
}

/** L'approbation est lue par cette voie, dans le jeu qui attendait. */
const approuvee: Record<string, (a: LedgerStore, attend: string) => Promise<unknown>> = {
  'par le relais': async (a, attend) => {
    await aller(attend);
    await approuverQuandIlVient(a);
  },
  'par texte': async (a, attend) => {
    await aller(attend);
    await presser('Copier ma demande');
    await attendre(() => !!valeur('Votre demande (texte)'), 'la demande');
    await readEntryRequest(a, valeur('Votre demande (texte)')!);
    approveEntry(a, currentInvitation(a)!.asking!);
    await remplir('Réponse de l’appareil qui invite', (await entryReplyText(a))!.text);
    await presser('Lire la réponse');
  },
};

describe('[niveau 1] #965 · I8 · un profil ne tient de chaque jeu qu’une instance', () => {
  it('1 · quitter le jeu qui attend, puis rejoindre par une nouvelle invitation, y revient ; la même garde son nombre ; approuvé, les données y arrivent', () => quitterPuisRejoindre());
  it.fails('témoin rouge · un jeu qui attend, et qu’une nouvelle invitation ne voit pas', () => quitterPuisRejoindre(true));

  it('1 · passé les dix minutes, depuis un jeu ouvert vierge, et sans relais, par texte', async () => {
    const { a, premier, attend } = await quiAttend();
    await aller(premier);
    await app.creerJeu({ nom: 'Vide' });
    app.go('sync');
    await rendu();
    await retenu();
    expect([app.store.isBlank(), app.jeux.length]).toEqual([true, 3]);
    vi.setSystemTime(Date.now() + 11 * 60_000);
    await rejoindre(inviteToGroup(a, { ...parRelais, withoutRelay: true }));
    expect([app.jeu, app.jeux.length]).toEqual([attend, 3]);
    await approuvee['par texte']!(a, attend);
    await attendre(() => !!memberList(app.store), 'l’entrée');
    expect([app.jeu, app.store.datasetId, app.jeux.length]).toEqual([attend, a.datasetId, 3]);
  });

  it('1, 3 · en direct : la demande se fait dans le jeu qui attendait ; si un autre tient ces données depuis, l’approbation n’y fait pas entrer', async () => {
    const [la, ici] = memoryTransportPair();
    fil = ici;
    relie = new Promise((r) => (relier = r));
    const { a, premier, attend } = await quiAttend();
    await aller(premier);
    await coller(inviteToGroup(a, { ...parRelais, withoutRelay: true, offer: 'offre' }));
    await presser('Rejoindre');
    await attendre(() => app.jeu === attend && page().includes('Montrez d’abord cette réponse'), 'la réponse');
    expect(app.jeux.length).toBe(2);
    // Une autre page y ouvre un fichier de ces données, pendant que celle-ci attend.
    const [{ creerLeJeu }, { preparerUnJeu }] = [await import('../src/lib/jeux'), await import('../src/lib/db')];
    const tient = await creerLeJeu({ nom: 'Du fichier', ...(await preparerUnJeu(a.export())), ouvert: app.jeu });
    const fin = new AbortController();
    const hote = welcomeDirect(a, la, { signal: fin.signal, decide: async () => approveEntry(a, currentInvitation(a)!.asking!) }).catch((e: unknown) => e);
    relier();
    await vienne('ces données sont déjà sur cet appareil : c’est votre jeu « Du fichier »');
    await attendre(() => app.jeu === tient && app.ready && app.jeux.length === 2, 'l’autre jeu');
    fin.abort();
    await hote;
    expect(tenues(a)).toBe(1);
  });

  it('2 · on a écrit dans celui qui attendait : rien n’y change, et un jeu s’ouvre à côté', async () => {
    const { a, premier, attend } = await quiAttend();
    app.upsert('categories', { id: 'écrit', name: 'écrit', nature: 'expense' });
    const demande = app.store.getLocal('entry_request');
    await aller(premier);
    await coller(await inviter(a));
    expect(page()).toContain('il s’ouvrira à côté');
    expect(champ('Nom du nouveau jeu')).toBeDefined();
    await rejoindre(app.invitationRecue);
    expect(app.jeux.length).toBe(3);
    await aller(attend);
    expect([ids(app.store), app.store.getLocal('entry_request')]).toEqual([['écrit'], demande]);
  });

  for (const [voie, lue] of Object.entries(approuvee))
    for (const ajoute of [true, false])
      it(`2, 3 · un autre jeu tient ces données depuis : c’est lui qu’une invitation ouvre ; approuvée ${voie}, le jeu ${ajoute ? 'ajouté s’en va' : 'vierge qui était là reste'}, et l’écran mène à l’autre, qui ne change pas`, async () => {
        const { a, attend, premier } = await quiAttend(ajoute);
        expect(attend === premier).toBe(!ajoute);
        await app.creerJeu(ajoute ? { nom: 'Du fichier' } : { nom: 'Du fichier', nomDuSeul: 'Vierge' }, a.export());
        const tient = app.jeu;
        const avant = [lignes(app.store), app.store.getLocal('dataset_key'), memberList(app.store)];
        await retenu();
        if (ajoute) {
          await aller(premier);
          await coller(inviteToGroup(await copie(a), { ...parRelais, withoutRelay: true }));
          expect(page()).toContain('cet appareil le tient déjà : « Du fichier »');
          await coller('');
        }
        await aller(attend);
        const nb = app.jeux.length;
        await lue(a, attend);
        await vienne('ces données sont déjà sur cet appareil : c’est votre jeu « Du fichier »');
        if (ajoute) await attendre(() => app.jeux.length === nb - 1, 'le départ du jeu ajouté');
        else {
          expect([app.jeu, app.jeux.length, app.store.isBlank(), currentEntryRequest(app.store), memberList(app.store)]).toEqual([attend, 2, true, undefined, undefined]);
          await presser('Ouvrir « Du fichier »');
          await attendre(() => app.jeu === tient && app.ready, 'l’autre jeu');
        }
        expect([app.jeu, tenues(a)]).toEqual([tient, 1]);
        expect([lignes(app.store), app.store.getLocal('dataset_key'), memberList(app.store)]).toEqual(avant);
      });
});
