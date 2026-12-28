/**
 * #942, points 1 et 2 — un jeu d'avant le groupe : le cœur n'y échange plus rien, et la mise à jour le reprend, depuis des états écrits par le code de la `v0.5`
 * (`version-precedente/ecrire-v0.5.mjs`). Tests du codeur. Données et clés inventées (D84).
 */
import { createDecipheriv, hkdfSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as coeur from '../src/index.js';
import {
  datasetFileKeys, datasetOpeningKeys, exportBundle, groupNeededText, importBundle, inviteThroughRelay, inviteToGroup, keyAnnouncementText, LedgerStore, makeBundleFile, memberList, memoryTransportPair, needsNewInvitation, nextDeposit, openDeposits,
  openMessage, openSealedFile, pendingKeyNotices, readEntryAnswer, readEntryInvitation, receiveBundleFile, receiveDeposits, relaySync, removeMembers, runSync, sealFile, sealMessage, startGroup, type Envelope, type InstanceState,
} from '../src/index.js';
import { exportRequest } from '../src/sync.js';
import { roomOfKey } from '../src/enveloppe.js';
import { apprendre, calmer, depotDAvant, invitationDAvant, parRelais, parTexte, paquets, reponseDAvant } from './entree-933-essai.js';
import { groupe, lignes, noms, SQL, tout } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

const RELAIS = 'https://relais.exemple.invalid';
type Etat = { octets: string; instance: InstanceState };
type Scene = { a: Etat; b: Etat; salons: Record<string, { generation: string; latest: number; depots: Array<{ id: number; site: string; envelope: Envelope }> }> };
const SCENES = JSON.parse(readFileSync(join(import.meta.dirname, 'version-precedente/groupe-v0.5.json'), 'utf8')) as Record<'relais' | 'sansRelais' | 'aPrevenir' | 'remplacee', Scene>;

let relais: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
  const vrai = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => vrai(url.replace(RELAIS, relais.adresse), init));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await relais.arreter();
});

const ouvrir = ({ octets, instance }: Etat) => LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(inflateRawSync(Buffer.from(octets, 'base64'))), instance: structuredClone(instance), verifier: true });
/** Les deux appareils de cette scène, ouverts par l'application d'aujourd'hui, et le relais tel que la `v0.5` l'a laissé. */
async function reprendre(nom: keyof typeof SCENES): Promise<[LedgerStore, LedgerStore]> {
  const { a, b, salons } = SCENES[nom];
  relais.salons = new Map(Object.entries(structuredClone(salons)));
  return [await ouvrir(a), await ouvrir(b)];
}
const cle = (s: LedgerStore) => s.getLocal('dataset_key')!;
const salon = (k: string) => relais.salons.get(`/r/${roomOfKey(k)}`);
const entrerParRelais = async (h: LedgerStore, n: LedgerStore) => expect(await parRelais(h, n, await inviteThroughRelay(h, RELAIS, { kind: 'appareil', name: 'Téléphone' }))).toMatchObject({ accepted: true, effect: 'key' });

/** Ouvre une enveloppe `v: 1` comme le ferait une application d'avant, avec le seul chiffrement de Node et ce que dit `docs/synchronisation.md`. */
function lireCommeAvant(k: string, e: Envelope): Record<string, unknown> {
  const derive = (etiquette: string, n: number) => Buffer.from(hkdfSync('sha256', Buffer.from(k, 'base64url'), '', etiquette, n));
  expect([e.format, e.v, e.kid]).toEqual(['tirelire-enveloppe', 1, derive('tirelire/empreinte/v1', 16).toString('base64url')]);
  const blob = Buffer.from(e.blob, 'base64url');
  const d = createDecipheriv('aes-256-gcm', derive('tirelire/chiffrement/v1', 32), Buffer.from(e.iv, 'base64url'));
  d.setAAD(Buffer.from(`${e.format}\n${e.v}\n${e.kid}`));
  d.setAuthTag(blob.subarray(-16));
  return JSON.parse(inflateRawSync(Buffer.concat([d.update(blob.subarray(0, -16)), d.final()])).toString()) as Record<string, unknown>;
}
/** L'ancien salon n'a plus que l'annonce, de la forme qu'écrivait la `v0.5`. */
function fermeCommeAvant(k: string) {
  const s = salon(k)!;
  expect([s.ferme, s.depots.length]).toEqual([true, 1]);
  const annonce = lireCommeAvant(k, s.depots[0]!.envelope as Envelope);
  // Celle que la `v0.5` avait déposée elle-même.
  const { b, salons } = SCENES.remplacee;
  const vieille = b.instance.local!['dataset_key']!;
  const modele = lireCommeAvant(vieille, salons[`/r/${roomOfKey(vieille)}`]!.depots.at(-1)!.envelope);
  expect(modele['type']).toBe('cle_remplacee');
  const sansNom = ({ name: _, ...m }: Record<string, unknown>) => Object.keys(m).sort();
  expect(sansNom(annonce)).toEqual(sansNom(modele));
  for (const champ of ['format', 'type', 'min', 'version']) expect(annonce[champ], champ).toEqual(modele[champ]);
}

// ── 1. Sans liste, le cœur n'échange rien ─────────────────────────────────────────────────────

/** Chaque entrée du cœur par laquelle un jeu échangerait. `autre` : un membre d'un groupe, dont viennent les messages reçus. */
const ENTREES: Record<string, (s: LedgerStore, m: { v1: Envelope; v2: Envelope; paquet: unknown }) => unknown> = {
  'synchroniser par le relais': (s) => relaySync(s, { url: RELAIS }),
  'faire un paquet': (s) => makeBundleFile(s),
  'recevoir un paquet d’avant': (s, { v1 }) => receiveBundleFile(s, JSON.stringify(v1)),
  'recevoir un paquet d’un groupe': (s, { v2 }) => receiveBundleFile(s, JSON.stringify(v2)),
  'exporter ses lignes': (s) => exportBundle(s),
  'demander les lignes': (s) => exportRequest(s),
  'importer des lignes': (s, { paquet }) => importBundle(s, paquet as never),
  'ouvrir des dépôts': (s, { v1 }) => openDeposits(s, [{ id: 1, envelope: v1 }]),
  'recevoir des dépôts': (s) => receiveDeposits(s, []),
  'préparer un dépôt': (s) => nextDeposit(s),
  'fermer un message': (s) => sealMessage(s, { type: 'x' }),
  'ouvrir un message': (s, { v1 }) => openMessage(s, v1),
  'changer la clé': (s) => coeur.changeDatasetKey(s),
  'radier': (s) => removeMembers(s, ['x']),
  'annoncer la clé': (s) => keyAnnouncementText(s),
};
const issue = async (f: () => unknown): Promise<{ reason?: string; message: string }> => {
  try {
    await f();
  } catch (e) {
    return e as Error;
  }
  return { message: 'accepté' };
};

describe('[niveau 4] #942 · 1. sans liste, le cœur n’échange rien', () => {
  for (const scene of ['relais', 'sansRelais', 'aPrevenir', 'remplacee'] as const)
    it(`un jeu d’avant (${scene}) : chaque entrée refuse avec le même texte, sans rien écrire ni envoyer`, async () => {
      const [a, b] = await reprendre(scene);
      const [membre] = (await groupe('z')) as [LedgerStore];
      const autres = { v1: await depotDAvant(a), v2: await sealMessage(membre, exportBundle(membre)), paquet: exportBundle(membre) };
      for (const s of [a, b]) {
        const avant = tout(s);
        const dit = { reason: 'ancien', message: `Ces données ne s’échangent plus tant que vos appareils ne sont pas approuvés. ${groupNeededText(s)} Rien n’a été écrit ni envoyé.` };
        for (const [nom, f] of Object.entries(ENTREES)) expect(await issue(() => f(s, autres)), nom).toMatchObject(dit);
        const partis: unknown[] = [];
        const [x] = memoryTransportPair();
        expect(await issue(() => runSync(s, { ...x, send: (m) => void partis.push(m) }))).toMatchObject(dit);
        expect([partis, relais.requetes, tout(s)]).toEqual([[], [], avant]);
      }
      expect(groupNeededText(b)).toMatch(scene === 'remplacee' ? /^Un autre de vos appareils a déjà commencé/ : /Commencez sur un seul/);
    });

  it('un jeu sans clé, jamais relié, refuse aussi, et se dit autrement', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'n' });
    const [membre] = (await groupe('z')) as [LedgerStore];
    const v2 = await sealMessage(membre, exportBundle(membre));
    const avant = tout(s);
    for (const [nom, f] of Object.entries(ENTREES)) expect(await issue(() => f(s, { v1: v2, v2, paquet: exportBundle(membre) })), nom).toMatchObject({ reason: 'sans-cle' });
    expect([relais.requetes, tout(s)]).toEqual([[], avant]);
  });

  it('dans un groupe, l’invitation, la réponse, le paquet et le message d’une application d’avant se reconnaissent : l’autre appareil est à mettre à jour', async () => {
    const [vieux] = await reprendre('relais');
    const h = await ouvrir(SCENES.relais.b);
    h.setLocal('relay_address', undefined);
    startGroup(h);
    h.setLocal('dataset_key', cle(vieux)); // un membre qui a gardé la clé : le message s'ouvre, et se refuse pour ce qu'il est
    const avant = tout(h);
    const depot = await depotDAvant(vieux);
    const aJour = /mett(ez|re) à jour/i;
    expect(await issue(() => readEntryInvitation(invitationDAvant(vieux)))).toMatchObject({ reason: 'ancien', message: expect.stringMatching(aJour) });
    expect(await issue(() => receiveBundleFile(h, JSON.stringify(depot)))).toMatchObject({ reason: 'ancien', message: expect.stringMatching(aJour) });
    const [ici, la] = memoryTransportPair();
    const lue = issue(() => runSync(h, ici));
    la.send(depot);
    expect(await lue).toMatchObject({ reason: 'ancien', message: expect.stringMatching(aJour) });
    expect(tout(h)).toBe(avant);
    inviteToGroup(h, { kind: 'appareil', offer: 'offre' });
    const reponse = await reponseDAvant(vieux);
    expect(await issue(() => readEntryAnswer(h, reponse))).toMatchObject({ message: expect.stringMatching(aJour) });
  });

  it.fails('témoin · une instance qui a une liste, prise pour un jeu d’avant', async () => {
    const [membre] = (await groupe('z')) as [LedgerStore];
    expect((await issue(() => makeBundleFile(membre))).message).toMatch(/ne s’échangent plus/);
  });
});

// ── 2. La mise à jour, depuis les états de la v0.5 ────────────────────────────────────────────

/** A, mise à jour, commence le groupe et fait entrer B. `perdre` : une version cassée, qui n'aurait pas lu ce qui attendait dans l'ancien salon, et B l'a perdu. */
async function relieeParUnRelais(perdre = false) {
  const [a, b] = await reprendre('relais');
  const ancien = cle(a);
  if (perdre) salon(ancien)!.depots = [];
  await inviteThroughRelay(a, RELAIS, { kind: 'appareil', name: 'Téléphone' });
  expect(noms(a)).toEqual(['a gardé', 'b déposé', 'commune']); // lu avant de commencer
  expect([memberList(a)!.members.length, cle(a) === ancien]).toEqual([1, false]);
  fermeCommeAvant(ancien);
  await apprendre(b);
  await entrerParRelais(a, b);
  await calmer({ adresse: RELAIS } as RelaisDEssai, a, b);
  expect(noms(b)).toEqual(['a gardé', 'b déposé', 'b gardé', 'commune']);
  expect(lignes(a)).toEqual(lignes(b));
}
/** L'ancien salon n'a pas su que la clé avait été remplacée. `oublier` : une version cassée, qui ne le préviendrait plus. */
async function ancienSalonAPrevenir(oublier = false) {
  const [a, b] = await reprendre('aPrevenir');
  const [premier, second] = [cle(b), cle(a)];
  expect([premier === second, pendingKeyNotices(a).length]).toEqual([false, 1]);
  if (oublier) a.setLocal('rooms_to_notify', undefined);
  await inviteThroughRelay(a, RELAIS, { kind: 'appareil', name: 'Téléphone' });
  fermeCommeAvant(premier);
  fermeCommeAvant(second);
  expect(pendingKeyNotices(a)).toEqual([]);
  await apprendre(b);
  await entrerParRelais(a, b);
  await calmer({ adresse: RELAIS } as RelaisDEssai, a, b);
  expect(noms(a)).toEqual(['a gardé', 'b déposé', 'b gardé', 'commune']);
  expect(lignes(b)).toEqual(lignes(a));
}

describe('[niveau 4] #942 · 2. la mise à jour, depuis les états que la v0.5 laisse', () => {
  it('reliée par un relais : elle lit ce qui attend, ferme l’ancien salon par l’annonce d’avant, et les données des deux côtés se retrouvent toutes', () => relieeParUnRelais());
  it.fails('témoin · ce qui attendait dans l’ancien salon n’est pas lu', () => relieeParUnRelais(true));

  it('sans relais : rien ne part, et les données des deux côtés se retrouvent par fichier', async () => {
    const [a, b] = await reprendre('sansRelais');
    expect(await parTexte(a, b)).toMatchObject({ accepted: true, effect: 'key' });
    await paquets(a, b);
    expect([noms(a), relais.requetes]).toEqual([['a gardé', 'b gardé', 'commune'], []]);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('avec un ancien salon encore à prévenir : il l’est, avec celui que le groupe quitte, et rien ne se perd', () => ancienSalonAPrevenir());
  it.fails('témoin · un ancien salon oublié', () => ancienSalonAPrevenir(true));

  it('dont la clé a été remplacée ailleurs : elle ne commence rien, se fait inviter, et rapporte ce qu’elle avait gardé', async () => {
    const [a, b] = await reprendre('remplacee');
    expect(needsNewInvitation(b)).toBe(true);
    const avant = tout(b);
    await expect(inviteThroughRelay(b, RELAIS, { kind: 'appareil' })).rejects.toMatchObject({ reason: 'cle-remplacee' });
    expect([tout(b), relais.requetes]).toEqual([avant, []]);
    const ancien = cle(a);
    await entrerParRelais(a, b);
    fermeCommeAvant(ancien);
    await calmer({ adresse: RELAIS } as RelaisDEssai, a, b);
    expect(noms(a)).toEqual(['a gardé', 'b gardé', 'commune']);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('un fichier .tirelire fermé avec la clé d’avant s’ouvre encore, une fois le groupe commencé, chez celui qui l’a fait et chez celui qui y est entré', async () => {
    const [a, b] = await reprendre('sansRelais');
    const ancien = cle(a);
    const octets = a.export();
    const ferme = await sealFile(octets, datasetFileKeys(a));
    await parTexte(a, b);
    for (const s of [a, b]) {
      expect(cle(s)).not.toBe(ancien);
      const { bytes } = await openSealedFile(ferme, datasetOpeningKeys(s));
      expect(Buffer.from(bytes).equals(Buffer.from(octets))).toBe(true);
    }
  });
});

it('[niveau 4] #942 · 3. le cœur n’offre plus rien de l’ancien échange', () => {
  for (const nom of ['createInvitation', 'readInvitation', 'invitationEffect', 'invitationEffectText', 'holdsInvitation', 'replacesKey', 'joinWithInvitation', 'joinThroughRelay', 'joinWithoutRelay', 'createAnswer', 'readAnswer', 'KEY_CHANGE_WARNING', 'KEY_REPLACEMENT_WARNING', 'KEY_REPLACED_NOTICE', 'ENVELOPE_VERSION', 'openFormerDeposits', 'sealFormer', 'openFormer'])
    expect(coeur).not.toHaveProperty(nom);
});
