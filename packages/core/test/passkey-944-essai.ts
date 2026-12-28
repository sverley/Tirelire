/**
 * Ce que partagent les tests du codeur de #944 : un relais d'essai, un groupe relié, une passkey et des appareils neufs qui entrent par elle. Secrets, clés et données
 * inventés (D84).
 */
import { afterEach, beforeEach, expect } from 'vitest';
import { addPasskey, enterByPasskey, findByPasskey, keyringStatus, LedgerStore, memberList, relaySync, updateKeyring, type FoundDataset, type HeldDataset, type PasskeyEntry } from '../src/index.js';
import { passkeyIdentity } from '../src/identite.js';
import { keyringRoom } from '../src/trousseau.js';
import { SQL } from './membres-932-essai.js';
import { Cercle } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

export const secret = (n: number) => new Uint8Array(32).map((_, i) => (i * 7 + n * 31) % 256);
export const SECRET = secret(1);
export const JOUR = 86_400_000;

/** Un appareil qui n'a encore rien. */
export const neuf = (siteId: string, now?: () => number) => LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) });
export const idPasskey = (s: LedgerStore, secr = SECRET) => passkeyIdentity(secr, s.datasetId).id;
export const kinds = (s: LedgerStore) => Object.fromEntries(memberList(s)!.members.map((m) => [m.name, m.kind]));

export class Essai extends Cercle {
  /** Le salon du trousseau à ce rang, tel que le relais le tient. */
  rang = (n: number, secr = SECRET) => this.relais.salons.get(`/r/${keyringRoom(secr, n)}`);
  /** Fait entrer la passkey dans le groupe, tient son trousseau à jour, et l'apprend aux autres. */
  async passkey(s: LedgerStore, ...autres: LedgerStore[]) {
    addPasskey(s, SECRET, 'iCloud');
    expect(await updateKeyring(s, SECRET)).toMatchObject({ member: true, upToDate: true });
    if (autres.length) await this.calmer(s, ...autres);
  }
  trouver = (tenus: HeldDataset[] = [], secr = SECRET) => findByPasskey(secr, this.relais.adresse, tenus);
  async unSeul(tenus: HeldDataset[] = []): Promise<FoundDataset> {
    const r = await this.trouver(tenus);
    expect(r, r.text).toMatchObject({ status: 'found' });
    expect(r.datasets).toHaveLength(1);
    return r.datasets[0]!;
  }
  /** `s` retrouve le jeu et y entre. */
  async entrer(s: LedgerStore, name = s.siteId): Promise<PasskeyEntry> {
    return enterByPasskey(s, SECRET, await this.unSeul([s]), { name });
  }
  statut = (s: LedgerStore) => keyringStatus(s, SECRET);
  syncer = (s: LedgerStore, name?: string) => relaySync(s, { url: this.relais.adresse }, name);
}

/** Un relais neuf pour chaque test. */
export function essai(): () => Essai {
  let e: Essai;
  beforeEach(async () => void (e = new Essai(await new RelaisDEssai().demarrer())));
  afterEach(() => e.relais.arreter());
  return () => e;
}
