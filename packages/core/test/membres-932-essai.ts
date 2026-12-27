/**
 * Ce que partagent les tests de #932 : des instances d'un même groupe, et un salon en mémoire où les dépôts restent
 * sous enveloppe, avec ce que le relais en dit. Données et clés inventées (D84).
 */
import initSqlJs from 'sql.js';
import { addMember, enterGroup, instanceApresRemplacement, instanceIdentity, LedgerStore, memberList, memoryTransportPair, nextDeposit, openDeposits, receiveDeposits, roomCursor, roomRestarted, runSync, startGroup, type DataMessage, type DepositsResult, type Envelope, type MemberList } from '../src/index.js';
import { sealMessage } from '../src/enveloppe.js';
import { noteDeposit } from '../src/salons.js';
import { CLE, JEU } from './jeu-d-essai.js';

export const SQL = await initSqlJs();
export const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
export const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
export const noms = (s: LedgerStore) => s.load().categories.map((c) => c.name).sort();
/** Tout ce qu'un refus laisse tel quel. */
export const tout = (s: LedgerStore) => JSON.stringify([Buffer.from(s.export()).toString('base64'), s.instanceState()]);

export async function instance(siteId: string, now?: () => number): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) });
  s.joinDataset(JEU, CLE);
  s.setLocal('relay_request', undefined);
  return s;
}
/** `qui` fait entrer `s` : la liste que rendrait son accord arrive à `s` aussitôt. */
export function entrer(qui: LedgerStore, s: LedgerStore, kind = 'appareil', name = s.siteId): MemberList {
  const { sign, seal } = instanceIdentity(s);
  const list = addMember(qui, { sign, seal, site: s.siteId, name, kind });
  enterGroup(s, JSON.parse(JSON.stringify(list)));
  return list;
}
/** Des instances neuves d'un même groupe, que la première commence. */
export async function groupe(...sites: string[]): Promise<LedgerStore[]> {
  const tous = await Promise.all(sites.map((s) => instance(s)));
  startGroup(tous[0]!, sites[0]);
  for (const s of tous.slice(1)) entrer(tous[0]!, s);
  for (const s of tous) enterGroup(s, memberList(tous[0]!));
  return tous;
}
export const restaurer = (s: LedgerStore, octets: Uint8Array, siteId: string) => LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true, instance: instanceApresRemplacement(s.instanceState(), siteId) });

export class SalonFerme {
  constructor(readonly room = 'https://relais.exemple.fr/r/essai') {}
  depots: Array<{ id: number; site: string; envelope: Envelope }> = [];
  latest = 0;
  generation = 'g1';
  /** Range une enveloppe toute faite. */
  poser(site: string, envelope: Envelope): number {
    this.depots.push({ id: ++this.latest, site, envelope });
    return this.latest;
  }
  /** Le relais efface les dépôts jusqu'à ce numéro. */
  expirer(jusqua = this.latest) {
    this.depots = this.depots.filter((d) => d.id > jusqua);
  }
  vider() {
    this.depots = [];
    this.latest = 0;
    this.generation += 'x';
  }
  async lire(s: LedgerStore): Promise<DepositsResult> {
    const oldest = this.depots[0]?.id;
    const reading = { room: this.room, latest: this.latest, ...(this.latest ? { generation: this.generation } : {}), ...(oldest ? { oldest } : {}) };
    const restart = roomRestarted(s, reading);
    const depuis = restart ? 0 : roomCursor(s, this.room);
    return receiveDeposits(s, await openDeposits(s, this.depots.filter((d) => d.site !== s.siteId && d.id > depuis)), { ...reading, restart });
  }
  async deposer(s: LedgerStore): Promise<DataMessage[]> {
    const faits: DataMessage[] = [];
    for (let d = nextDeposit(s); d; d = nextDeposit(s)) {
      if (faits.push(d.message) > 20) throw new Error('les dépôts ne s’arrêtent pas');
      const id = this.poser(s.siteId, JSON.parse(JSON.stringify(await sealMessage(s, d.message))));
      noteDeposit(s, { id, generation: this.generation });
      d.accepted(id);
    }
    return faits;
  }
  async synchroniser(s: LedgerStore) {
    const lu = await this.lire(s);
    return { ...lu, deposes: await this.deposer(s) };
  }
  /** Chacun à son tour, jusqu'à ce que plus rien ne se dépose ; rend le nombre de tours. */
  async calmer(...tous: LedgerStore[]): Promise<number> {
    for (let tour = 1; tour <= 12; tour++) {
      let n = 0;
      for (const s of tous) n += (await this.synchroniser(s)).deposes.length;
      if (!n) return tour;
    }
    throw new Error('le salon ne se calme pas');
  }
}

export async function direct(a: LedgerStore, b: LedgerStore) {
  const [x, y] = memoryTransportPair();
  return Promise.allSettled([runSync(a, x, { timeoutMs: 2000 }), runSync(b, y, { timeoutMs: 2000 })]);
}
