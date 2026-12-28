// Harnais d'audit de #965, second fichier au cœur, hors registre : niveau 2, tests du codeur retenus et complétés par l'auditeur.
// Point 9 : sans dire l'autre appareil perdu, inviter refuse, au cœur comme par la ligne de commande, où `--appareil-perdu` fait ce geste ; point 6 : le
// relais muet, ou coupé en route. L'état est celui qu'a laissé la v0.5 (`version-precedente/groupe-v0.5.json`). Données et clés inventées (D84).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  beginGroup, DEVICE_LOST_USELESS_TEXT, DEVICE_LOST_WARNINGS, inviteThroughRelay, inviteToGroup, LedgerStore, replacedElsewhere, setRelayAddress, type InstanceState,
} from '../src/index.js';
import { calmer, instance, parRelais, parTexte, paquets, vierge } from './entree-933-essai.js';
import { Poste } from './groupe-941-essai.js';
import { lignes, SQL, tout } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

type Etat = { octets: string; instance: InstanceState };
const { a: A, b: B } = (JSON.parse(readFileSync(join(import.meta.dirname, 'version-precedente/groupe-v0.5.json'), 'utf8')) as Record<'remplacee', { a: Etat; b: Etat }>).remplacee;
const RELAIS = 'https://relais.exemple.invalid';
vi.setConfig({ testTimeout: 60_000 });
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
const perdu = { kind: 'appareil', deviceLost: true } as const;

describe('[niveau 2] #965 · commencer sans l’appareil perdu, au cœur', () => {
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

  it('6 · le relais coupé à n’importe quelle requête : on recommence, et un invité a tout', async () => {
    for (let rang = 1, coupee = true; coupee; rang++) {
      relais.salons.clear();
      const b = await ouvrir(B);
      let k = 0;
      coupee = false;
      relais.avant = () => (++k === rang ? ((coupee = true), { code: 503 }) : undefined);
      const texte = await inviteThroughRelay(b, RELAIS, perdu).catch(() => undefined);
      expect(texte === undefined).toBe(coupee);
      delete relais.avant;
      const n = await vierge('nnnnnnnnnnnn');
      expect(await parRelais(b, n, texte ?? (await inviteThroughRelay(b, RELAIS, { kind: 'appareil', deviceLost: replacedElsewhere(b) })))).toMatchObject({ accepted: true });
      await calmer({ adresse: RELAIS }, b, n);
      expect(lignes(n)).toEqual(lignes(b));
    }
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

describe('[niveau 2] #965 · 9 · la ligne de commande', () => {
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
