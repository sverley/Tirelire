// Tests du codeur de #965, points 5 à 9 : un jeu d'avant dont la clé a été remplacée ailleurs commence son groupe quand l'utilisateur dit l'autre
// appareil perdu. L'état est celui qu'écrit la v0.5 (`version-precedente/groupe-v0.5.json`). Données et clés inventées (D84).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginGroup, DEVICE_LOST_USELESS_TEXT, DEVICE_LOST_WARNINGS, groupStanding, inviteThroughRelay, inviteToGroup, LedgerStore, memberList, needsNewInvitation, pendingKeyNotices, relayAddress, removeMembers, setRelayAddress, type InstanceState,
} from '../src/index.js';
import { calmer, ecrire, instance, parRelais, parTexte, paquets, vierge } from './entree-933-essai.js';
import { Poste } from './groupe-941-essai.js';
import { lignes, noms, SQL, tout } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

type Etat = { octets: string; instance: InstanceState };
const { a: A, b: B } = (JSON.parse(readFileSync(join(import.meta.dirname, 'version-precedente/groupe-v0.5.json'), 'utf8')) as Record<'remplacee', { a: Etat; b: Etat }>).remplacee;
const RELAIS = 'https://relais.exemple.invalid';
let relais: RelaisDEssai;
let muet = false;
beforeEach(async () => {
  muet = false;
  relais = await new RelaisDEssai().demarrer();
  const vrai = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (muet ? Promise.reject(new TypeError('muet')) : vrai(url.replace(RELAIS, relais.adresse), init)));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await relais.arreter();
});
const ouvrir = ({ octets, instance: i }: Etat) => LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(inflateRawSync(Buffer.from(octets, 'base64'))), instance: structuredClone(i), verifier: true });
const auCalme = (...s: LedgerStore[]) => calmer({ adresse: RELAIS } as RelaisDEssai, ...s);
const perdu = { kind: 'appareil', deviceLost: true } as const;
const entrer = async (h: LedgerStore, n: LedgerStore, options: object = { kind: 'appareil' }) => parRelais(h, n, await inviteThroughRelay(h, RELAIS, options as typeof perdu));

describe('[niveau 4] #965 · commencer sans l’appareil perdu, au cœur', () => {
  it('6, 7 · par le relais : l’ancien salon n’est ni lu ni prévenu, toutes les données y sont, un invité a tout, et se radie', async () => {
    const b = await ouvrir(B);
    const avant = noms(b);
    const n = await vierge('nnnnnnnnnnnn');
    expect(await entrer(b, n, perdu)).toMatchObject({ accepted: true, effect: 'join' });
    await auCalme(b, n);
    expect([noms(b), noms(n), needsNewInvitation(b), pendingKeyNotices(b), relayAddress(b)]).toEqual([avant, avant, false, [], RELAIS]);
    removeMembers(b, [memberList(b)!.members.find((m) => m.id !== memberList(b)!.members[0]!.id)!.id]);
    ecrire(b, 'après');
    await auCalme(b, n);
    expect([noms(n), groupStanding(n)?.status]).toEqual([avant, 'removed']);
  });

  for (const groupe of [false, true])
    it(`8 · l’appareil retrouvé, ${groupe ? 'son propre groupe commencé' : 'sa clé seulement changée'}, garde ce qu’il avait écrit, et tout converge`, async () => {
      const [a, b] = [await ouvrir(A), await ouvrir(B)];
      const n = await vierge('nnnnnnnnnnnn');
      await entrer(b, n, perdu);
      ecrire(b, 'écrit chez b');
      ecrire(a, 'écrit chez a');
      let tiers: LedgerStore | undefined;
      if (groupe) {
        tiers = await vierge('tttttttttttt');
        await parTexte(a, tiers, {}, 'Tablette');
        await paquets(a, tiers);
        ecrire(tiers, 'écrit chez le tiers');
      }
      expect(await entrer(b, a)).toMatchObject({ accepted: true, effect: 'key', toApproveAgain: groupe ? ['Tablette'] : [] });
      if (tiers) expect(await entrer(b, tiers)).toMatchObject({ accepted: true, effect: 'key' });
      const tous = [b, n, a, ...(tiers ? [tiers] : [])];
      await auCalme(...tous);
      expect(noms(b)).toEqual(expect.arrayContaining(['a gardé', 'b gardé', 'commune', 'écrit chez a', 'écrit chez b', ...(tiers ? ['écrit chez le tiers'] : [])]));
      for (const s of tous) expect(lignes(s)).toEqual(lignes(b));
    });

  it('6 · le relais muet : rien ne commence, et l’on peut réessayer, ou s’en passer', async () => {
    const b = await ouvrir(B);
    const avant = tout(b);
    muet = true;
    await expect(inviteThroughRelay(b, RELAIS, perdu)).rejects.toThrow();
    expect(tout(b)).toBe(avant);
    const n = await vierge('nnnnnnnnnnnn');
    expect(await parTexte(b, n, perdu)).toMatchObject({ accepted: true });
    await paquets(b, n);
    expect([lignes(n), relais.requetes]).toEqual([lignes(b), []]);
  });

  it('9 · sans ce geste, inviter refuse, sans rien écrire ni envoyer ; et le geste se refuse sur tout autre jeu', async () => {
    const b = await ouvrir(B);
    let avant = tout(b);
    expect(() => inviteToGroup(b, { kind: 'appareil', withoutRelay: true })).toThrow(expect.objectContaining({ reason: 'cle-remplacee' }));
    await expect(inviteThroughRelay(b, RELAIS, { kind: 'appareil' })).rejects.toMatchObject({ reason: 'cle-remplacee' });
    expect([tout(b), relais.requetes]).toEqual([avant, []]);
    const [neuf, davant, groupe] = [await vierge('vvvvvvvvvvvv'), await ouvrir(A), await instance('g')];
    beginGroup(groupe);
    for (const s of [neuf, davant, groupe]) {
      avant = tout(s);
      expect(() => inviteToGroup(s, perdu)).toThrow(DEVICE_LOST_USELESS_TEXT);
      await expect(inviteThroughRelay(s, RELAIS, perdu)).rejects.toThrow(DEVICE_LOST_USELESS_TEXT);
      expect(tout(s)).toBe(avant);
    }
    expect(relais.requetes).toEqual([]);
  });
});

describe('[niveau 4] #965 · 9 · la ligne de commande', () => {
  const poste = async (e: Etat, adresse?: string) => {
    const p = new Poste('Session');
    const s = await ouvrir(e);
    if (adresse) setRelayAddress(s, adresse);
    p.poser(s);
    return p;
  };
  it('le refus nomme l’option ; elle montre d’abord ce qu’elle fait, puis commence le groupe', async () => {
    const p = await poste(B, relais.adresse);
    const avant = p.contenu();
    const r = await p.jouer('inviter');
    expect([r.code, p.contenu()]).toEqual([1, avant]);
    expect(r.erreur).toMatch(/faites-vous inviter par lui.*--appareil-perdu/s);
    const propose = await p.bien('inviter', '--appareil-perdu');
    expect(propose).toMatchObject({ written: false, deviceLost: DEVICE_LOST_WARNINGS, relay: relais.adresse });
    expect([propose['firstInvitation'], (propose['toSend'] as unknown[]).length, p.contenu(), relais.requetes]).toEqual([undefined, 1, avant, []]);
    expect(await p.fait('inviter', '--appareil-perdu')).toMatchObject({ groupStarted: true, relay: relais.adresse });
    expect(p.membres()).toHaveLength(1);
    const encore = await p.jouer('inviter', '--appareil-perdu');
    expect([encore.code, encore.erreur]).toEqual([1, expect.stringContaining(DEVICE_LOST_USELESS_TEXT)]);
  });
  it('le relais muet : rien n’est écrit, et la même commande reste possible sans relais', async () => {
    const p = await poste(B, 'http://127.0.0.1:9');
    const avant = p.contenu();
    const r = await p.valider('inviter', '--appareil-perdu');
    expect([r.code, r.erreur, p.contenu()]).toEqual([1, expect.stringContaining('Rien n’a été écrit'), avant]);
    const propose = await p.bien('inviter', '--appareil-perdu', '--sans-relais');
    expect(propose['text']).toContain('rien ne part');
    expect(propose['text']).not.toContain('prochaine synchronisation');
    expect(await p.fait('inviter', '--appareil-perdu', '--sans-relais')).toMatchObject({ groupStarted: true });
  });
});
