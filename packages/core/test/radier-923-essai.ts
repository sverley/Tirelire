/**
 * Ce que partagent les tests de #923 : un groupe relié par un relais d'essai, dont chacun a une ligne à lui, et de quoi interrompre une requête. Données et clés
 * inventées (D84).
 */
import { expect } from 'vitest';
import { instanceIdentity, memberList, removeMembers, relaySync, setRelayAddress, type LedgerStore } from '../src/index.js';
import { roomOfKey } from '../src/enveloppe.js';
import { rouvrir } from './entree-933-essai.js';
import { ecrire, entrer, groupe, instance, lignes, noms } from './membres-932-essai.js';
import type { RelaisDEssai } from './relais-d-essai.js';

export { ecrire, entrer, groupe, instance, lignes, noms, rouvrir };
export const cle = (s: LedgerStore) => s.getLocal('dataset_key')!;
export const id = (s: LedgerStore) => instanceIdentity(s).id;
export const radier = (qui: LedgerStore, ...membres: LedgerStore[]) => removeMembers(qui, membres.map(id));
export const gardees = (s: LedgerStore) => JSON.parse(s.getLocal('former_keys') ?? '[]') as string[];
export const entres = (s: LedgerStore) => memberList(s)!.members.map((m) => m.name).sort();
export const radies = (s: LedgerStore) => memberList(s)!.removed.map((r) => r.id).sort();

export class Cercle {
  constructor(readonly relais: RelaisDEssai) {}
  sync = (s: LedgerStore, ...reste: unknown[]) => relaySync(s, { url: this.relais.adresse }, ...(reste as []));
  salon = (k: string) => this.relais.salons.get(`/r/${roomOfKey(k)}`);
  /** Un groupe relié, à jour, dont chacun a écrit une ligne ; un nom qui finit par « * » est celui d'un assistant. */
  async groupe(...qui: string[]): Promise<LedgerStore[]> {
    const tous = await groupe(...qui.filter((n) => !n.endsWith('*')));
    for (const n of qui.filter((x) => x.endsWith('*'))) {
      const s = await instance(n.slice(0, -1));
      entrer(tous[0]!, s, 'assistant');
      tous.push(s);
    }
    for (const s of tous) {
      ecrire(s, `de ${s.siteId}`);
      setRelayAddress(s, this.relais.adresse);
    }
    await this.calmer(...tous);
    return tous;
  }
  async calmer(...tous: LedgerStore[]) {
    for (let i = 0; i < 4; i++) for (const s of tous) await this.sync(s);
  }
}

/** Tous sous la même clé, avec les mêmes lignes et la même liste. */
export function accordes(...tous: LedgerStore[]) {
  const [a] = tous as [LedgerStore];
  for (const s of tous) {
    expect(cle(s)).toBe(cle(a));
    expect(noms(s)).toEqual(noms(a));
    expect(lignes(s)).toEqual(lignes(a));
    expect(memberList(s)).toEqual(memberList(a));
  }
}
