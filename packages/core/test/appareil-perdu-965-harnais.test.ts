// Harnais d'audit de #965, premier fichier, au cœur : niveau 0, cité en entier par le registre (I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur. Points 6 à 8 : un jeu d'avant le groupe, dont l'appareil qui en a changé la clé est perdu, commence
// son groupe ; un appareil y entre, et l'appareil retrouvé y revient avec ce qu'il avait écrit. Les deux appareils et le relais, dont l'ancien salon est
// fermé, sont ceux qu'a laissés la v0.5 (`version-precedente/groupe-v0.5.json`). Données et clés inventées (D84).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { groupStanding, inviteThroughRelay, LedgerStore, memberList, needsNewInvitation, pendingKeyNotices, relayAddress, removeMembers, type InstanceState } from '../src/index.js';
import { roomOfKey } from '../src/enveloppe.js';
import { calmer, ecrire, paquets, parRelais, parTexte, vierge } from './entree-933-essai.js';
import { lignes, noms, SQL } from './membres-932-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

type Etat = { octets: string; instance: InstanceState };
type Salons = Record<string, { generation: string; latest: number; depots: Array<{ id: number; site: string; envelope: unknown }>; ferme?: boolean }>;
const { a: A, b: B, salons: SALONS } = (JSON.parse(readFileSync(join(import.meta.dirname, 'version-precedente/groupe-v0.5.json'), 'utf8')) as Record<'remplacee', { a: Etat; b: Etat; salons: Salons }>).remplacee;
/** Le salon que la clé remplacée nommait : l'annonce l'a fermé. */
const ANCIEN = `/r/${roomOfKey(B.instance.local!['dataset_key']!)}`;
const RELAIS = 'https://relais.exemple.invalid';
vi.setConfig({ testTimeout: 60_000 });
let relais: RelaisDEssai;
beforeEach(async () => {
  relais = await new RelaisDEssai().demarrer();
  relais.salons = new Map(Object.entries(structuredClone(SALONS)));
  relais.salons.get(ANCIEN)!.ferme = true;
  const vrai = globalThis.fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => vrai(url.replace(RELAIS, relais.adresse), init));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await relais.arreter();
});
const ouvrir = ({ octets, instance }: Etat) => LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(inflateRawSync(Buffer.from(octets, 'base64'))), instance: structuredClone(instance), verifier: true });
const auCalme = (...s: LedgerStore[]) => calmer({ adresse: RELAIS }, ...s);
const perdu = { kind: 'appareil', deviceLost: true } as const;
const entrer = async (h: LedgerStore, n: LedgerStore, options: { kind: 'appareil'; deviceLost?: boolean } = { kind: 'appareil' }) => parRelais(h, n, await inviteThroughRelay(h, RELAIS, options));

/** L'appareil retrouvé, avec son propre groupe ou sans. `casse` : il est refait à neuf, au lieu d'être approuvé tel qu'il est. */
async function retrouve(sonGroupe: boolean, casse = false) {
  const [ancien, b, n] = [await ouvrir(A), await ouvrir(B), await vierge('nnnnnnnnnnnn')];
  await entrer(b, n, perdu);
  ecrire(b, 'écrit chez b');
  ecrire(ancien, 'écrit chez a');
  let tiers: LedgerStore | undefined;
  if (sonGroupe) {
    tiers = await vierge('tttttttttttt');
    await parTexte(ancien, tiers, {}, 'Tablette');
    await paquets(ancien, tiers);
    ecrire(tiers, 'écrit chez le tiers');
  }
  const a = casse ? await vierge('aaaaaaaaaaaa') : ancien;
  const recu = await entrer(b, a);
  if (!casse) expect(recu).toMatchObject({ accepted: true, effect: 'key', toApproveAgain: sonGroupe ? ['Tablette'] : [] });
  if (tiers) expect(await entrer(b, tiers)).toMatchObject({ accepted: true, effect: 'key' });
  const tous = [b, n, a, ...(tiers ? [tiers] : [])];
  await auCalme(...tous);
  expect(noms(b)).toEqual(['a gardé', 'b gardé', 'commune', 'écrit chez a', 'écrit chez b', ...(tiers ? ['écrit chez le tiers'] : [])].sort());
  for (const s of tous) expect(lignes(s)).toEqual(lignes(b));
  expect(memberList(b)!.members).toHaveLength(tous.length);
}

describe('[niveau 0] #965 · I8 · un jeu d’avant dont l’autre appareil est perdu commence son groupe, et l’appareil retrouvé y revient sans perte', () => {
  it('6, 7 · par le relais : l’ancien salon ne change pas ; toutes les données y sont, l’invité a tout, et se radie', async () => {
    const b = await ouvrir(B);
    const [avant, anciens] = [noms(b), JSON.stringify([...relais.salons])];
    expect(avant).toContain('b gardé');
    const n = await vierge('nnnnnnnnnnnn');
    expect(await entrer(b, n, perdu)).toMatchObject({ accepted: true, effect: 'join' });
    await auCalme(b, n);
    expect([noms(b), noms(n), needsNewInvitation(b), pendingKeyNotices(b), relayAddress(b)]).toEqual([avant, avant, false, [], RELAIS]);
    expect(JSON.stringify([...relais.salons].filter(([c]) => c in SALONS))).toBe(anciens);
    expect(relais.requetes.filter((r) => r.methode !== 'GET' && r.chemin.split('?')[0]! in SALONS)).toEqual([]);
    ecrire(n, 'écrit chez n');
    await auCalme(b, n);
    expect(noms(b)).toContain('écrit chez n');
    removeMembers(b, [memberList(b)!.members.find((m) => m.site === n.siteId)!.id]);
    ecrire(b, 'après');
    await auCalme(b, n);
    expect([noms(n).includes('après'), groupStanding(n)?.status]).toEqual([false, 'removed']);
  });
  it('8 · l’appareil retrouvé, sa clé seulement changée, garde ce qu’il avait écrit, et tout converge', () => retrouve(false));
  it('8 · l’appareil retrouvé, son propre groupe commencé : de même, et ceux de son groupe se nomment', () => retrouve(true));
  it.fails('témoin rouge · un appareil retrouvé que l’on refait à neuf', () => retrouve(false, true));
});
