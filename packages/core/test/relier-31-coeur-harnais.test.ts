// Harnais d'audit de #31 : niveau 2, hors registre. Tests du codeur retenus.
// Il est au cœur parce que la ligne de commande et le protocole y sont. Le registre cite `apps/web/test/relier-31-harnais.test.ts`
// et `apps/web/test/navigateur/relier-en-direct-31-harnais.test.ts`.
/** #31, au cœur et par la ligne de commande : le choix du relais, l'invitation avec `offer`, la réponse, l'arrivée. Données inventées (D84). */
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import {
  awaitingRest, beginGroup, changeDatasetKey, createAnswer, createInvitation, declineRelay, holdsInvitation, invitationEffect, invitationEffectText, joinThroughRelay, joinWithoutRelay,
  joinWithInvitation, readAnswer, readInvitation, relayAddress, relayAddressProblem, relayDeclined, relayWarning, setRelayAddress, type Invitation,
} from '../src/index.js';
import { nouvelleInvitation } from '../src/entree.js';
import { ecrire, hote, invite, lignes, restaurer, Salon, types } from './salon-d-essai.js';

const RELAIS = 'https://relais.exemple.invalid';
const contenu = (i: string) => JSON.parse(Buffer.from(i.split('=')[1]!, 'base64url').toString()) as Record<string, unknown>;
const invitationDe = (c: unknown) => '#rejoindre=' + Buffer.from(JSON.stringify(c)).toString('base64url');
const parRelais = (i: string) => ({ ...readInvitation(i), relay: RELAIS });

describe('[niveau 2] #31 · 5 et 14. le choix du relais et son adresse', () => {
  it('ni choisi, ni refusé, puis l’un ou l’autre ; une restauration du même jeu le garde, un autre jeu l’oublie', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const choix = (s = a) => [relayAddress(s), relayDeclined(s)];
    expect(choix()).toEqual([undefined, false]);
    declineRelay(a);
    expect(choix()).toEqual([undefined, true]);
    expect(choix(await restaurer(a, a.export()))).toEqual([undefined, true]);
    setRelayAddress(a, ` ${RELAIS} `);
    expect(choix()).toEqual([RELAIS, false]);
    declineRelay(a);
    expect(readInvitation(createInvitation(a)).relay).toBeUndefined();
    const autre = await hote('z');
    ecrire(autre, 'autre');
    expect(choix(await restaurer(a, autre.export()))).toEqual([undefined, false]);
    // Une instance vierge qui avait choisi, puis entre dans un autre jeu.
    const v = await hote('v');
    declineRelay(v);
    joinWithInvitation(v, readInvitation(createInvitation(a)));
    expect(choix(v)).toEqual([undefined, false]);
  });

  it('http:// se refuse, sauf sur cette machine ; une adresse illisible aussi ; l’avertissement dit la durée de garde', () => {
    for (const bonne of [RELAIS, ` ${RELAIS}/x/ `, 'http://localhost:8787', 'http://127.0.0.1', 'http://[::1]:8787/r']) expect(relayAddressProblem(bonne), bonne).toBeUndefined();
    const http = 'Cette adresse commence par http:// : le navigateur bloquerait l’échange. Utilisez une adresse en https://.';
    for (const m of ['http://relais.exemple.invalid', 'HTTP://192.168.1.2', 'http://localhost.exemple.invalid', 'http://[::2]']) expect(relayAddressProblem(m), m).toBe(http);
    for (const m of ['', 'relais', 'localhost:8787', 'ftp://x', 'javascript:alert(1)']) expect(relayAddressProblem(m), m).toMatch(/n’est pas celle d’un site/);
    expect(relayWarning(RELAIS).join(' ')).toMatch(/adresse https:\/\/relais\.exemple\.invalid\. .*90 jours.*Ce que le serveur voit.*jamais/);
  });
});

describe('[niveau 2] #31 · 10, 12 et 14. l’invitation et la réponse', () => {
  it('avec `offer`, l’invitation ne porte pas de relais ; une adresse en http:// s’écarte, et la clé se prend', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    setRelayAddress(a, RELAIS);
    expect(readInvitation(createInvitation(a, { offer: 'offre' }))).toEqual({ dataset: a.datasetId, key: a.getLocal('dataset_key'), offer: 'offre' });
    expect(readInvitation(createInvitation(a)).relay).toBe(RELAIS);
    for (const relay of ['http://relais.exemple.invalid', 'relais', 3, null, '']) {
      const lue = readInvitation(invitationDe({ ...contenu(createInvitation(a)), relay }));
      expect(lue).toMatchObject({ key: a.getLocal('dataset_key'), relayRefused: expect.any(String) });
      expect(lue).not.toHaveProperty('relay');
      const b = await hote('b');
      joinWithInvitation(b, lue);
      expect([b.getLocal('dataset_key'), relayAddress(b)]).toEqual([lue.key, undefined]);
      expect(invitationEffectText('join', lue)).toContain('écartée');
    }
  });

  it('la réponse se lit pour son offre seulement ; tronquée, changée, pour une autre offre ou d’une autre clé, elle se refuse', async () => {
    const a = await hote('a');
    const b = await invite(a, 'b');
    const reponse = await createAnswer(b, 'offre', 'connexion');
    expect(reponse).toMatch(/^#reponse=[\w-]+$/);
    expect(await readAnswer(a, 'offre', ` ${reponse.slice(0, 50)}\n${reponse.slice(50)} `)).toBe('connexion');
    const refus = (texte: string, offre = 'offre') => readAnswer(a, offre, texte).then(() => 'lue', (e: Error) => e.message);
    for (let n = 10; n < reponse.length; n += 7) expect(await refus(reponse.slice(0, n))).toMatch(/incomplète ou abîmée/);
    for (let n = 12; n < reponse.length; n += 11) expect(await refus(reponse.slice(0, n) + (reponse[n] === 'A' ? 'B' : 'A') + reponse.slice(n + 1)), String(n)).not.toBe('lue');
    expect(await refus(reponse, 'autre')).toMatch(/pour une autre invitation/);
    expect(await refus(createInvitation(a))).toMatch(/pas la réponse/);
    changeDatasetKey(a);
    expect(await refus(reponse)).toMatch(/pour une autre invitation/);
  });

  it('qui tient déjà ce jeu et cette clé ne voit qu’une synchronisation', async () => {
    const a = await hote('a');
    ecrire(a, 'un');
    const i = readInvitation(createInvitation(a, { offer: 'offre' }));
    const b = await invite(a, 'b');
    expect([holdsInvitation(b, i), holdsInvitation(await hote('z'), i)]).toEqual([true, false]);
    expect(invitationEffectText(invitationEffect(b, i), i, { syncs: true, held: true })).toMatch(/échangeront leurs changements\. Vos données ne sont pas remplacées/);
  });
});

describe('[niveau 2] #31 · 6 à 8. l’arrivée par le relais', () => {
  /** A a déposé son état ; B rejoint par le relais. */
  async function arriver() {
    const salon = new Salon();
    const a = await hote('a');
    ecrire(a, 'un');
    salon.synchroniser(a);
    const b = await hote('b');
    joinThroughRelay(b, parRelais(createInvitation(a)));
    return { salon, a, b };
  }
  it('qui arrive demande une fois, même sans rien à dire ; il ne lui manque rien s’il a tout lu ; puis plus rien ne se dépose', async () => {
    const { salon, a, b } = await arriver();
    // Le salon de l'essai ne dit rien de ses numéros : ils partent de 1, et rien n'est effacé.
    const lu = salon.synchroniser(b);
    expect([lu.applied > 0, types(lu.deposes).at(-1), awaitingRest(b)]).toEqual([true, 'demande', false]);
    expect(salon.synchroniser(a)).toMatchObject({ asking: [{ site: 'b' }], deposes: expect.any(Array) });
    for (const s of [b, a, b]) expect(salon.synchroniser(s).deposes).toEqual([]);
    joinThroughRelay(b, parRelais(createInvitation(a)));
    expect(types(salon.synchroniser(b).deposes)).toEqual(['demande']);
    expect(salon.synchroniser(a).asking).toHaveLength(1);
    expect(salon.synchroniser(b).deposes).toEqual([]);
    expect([lignes(b), awaitingRest(b)]).toEqual([lignes(a), false]);
  });
  it('sans l’état entier au salon, il lui manque des données jusqu’à la réponse ; sans relais, il n’en retient pas', async () => {
    const { salon, a, b } = await arriver();
    salon.depots = [];
    expect([types(salon.synchroniser(b).deposes), awaitingRest(b)]).toEqual([['demande'], true]);
    salon.synchroniser(a);
    salon.synchroniser(b);
    expect([lignes(b), awaitingRest(b)]).toEqual([lignes(a), false]);
    const c = await hote('c');
    joinWithoutRelay(c, parRelais(createInvitation(a)));
    expect([relayAddress(c), relayDeclined(c), c.datasetId]).toEqual([undefined, true, a.datasetId]);
  });
});

it('[niveau 2] #31 · 17. `rejoindre` lit une invitation qui porte `offer`, et écarte un relais en http://', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'relier-31-'));
  const a = await hote('a');
  ecrire(a, 'un');
  beginGroup(a);
  const fichier = join(cwd, 'budget.sqlite');
  writeFileSync(fichier, (await hote('b')).export());
  const jouer = async (options: { offer?: string; relay?: string }) => {
    writeFileSync(join(cwd, 'i.txt'), nouvelleInvitation(a, { kind: 'appareil', ...options }));
    let texte = '';
    const code = await executer(['rejoindre', fichier, '--invitation', join(cwd, 'i.txt')], { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
    expect(code, texte).toBe(0);
    return JSON.parse(texte) as Record<string, unknown>;
  };
  // Elle se lit comme une autre, sans s'y connecter, et se répond par fichier.
  const directe = await jouer({ offer: 'offre' });
  expect(directe).toMatchObject({ request: `${fichier}.demande.txt` });
  expect(directe).not.toHaveProperty('relay');
  const ecarte = await jouer({ relay: 'http://relais.exemple.invalid' });
  expect(ecarte).toMatchObject({ relayRefused: expect.stringMatching(/Utilisez une adresse en https/), request: `${fichier}.demande.txt` });
  expect(ecarte).not.toHaveProperty('relay');
  expect(existsSync(cheminInstance(fichier)) ? readFileSync(cheminInstance(fichier), 'utf8') : '').not.toContain('http://relais');
});
