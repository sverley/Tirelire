/**
 * Un relais en mémoire pour les tests de #741 : le salon est une liste de messages, que les règles du cœur
 * (`receiveDeposits`, `nextDeposit`) lisent et remplissent sans réseau ni enveloppe, entre membres d'un groupe (#942) :
 * chaque message passe par son JSON, signé par qui le dépose. Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { expect } from 'vitest';
import { instanceApresRemplacement, instanceIdentity, keyId, lastDepositRead, LedgerStore, memoryTransportPair, nextDeposit, receiveDeposits, runSync, type DataMessage, type InstanceState } from '../src/index.js';
import { signer } from '../src/identite.js';
import type { SignedMessage } from '../src/membres.js';
import { dansSonJeu, rejoint } from './jeu-d-essai.js';

const SQL = await initSqlJs();
export const voyage = <T>(m: T) => JSON.parse(JSON.stringify(m)) as T;
export const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
export const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
export const nomDe = (s: LedgerStore, id: string) => s.load().categories.find((c) => c.id === id)?.name;
/** Tout ce qu'un refus ou une attente laisse tel quel dans le fichier et dans ce que l'instance sait. */
export const etat = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), savoir: s.getKnowledge(), horloge: s.instanceState().lastHlc });

/** Ce que `s` signerait en mettant ce message sous enveloppe : ce qu'on y lit en l'ouvrant. */
export function signe(s: LedgerStore, contenu: unknown): SignedMessage {
  const { id: by } = instanceIdentity(s);
  const message = JSON.stringify(contenu);
  const signed = new TextEncoder().encode(`tirelire-enveloppe\n2\n${keyId(s)}\n${by}\n${message}`);
  return { by, message, signed, sig: signer(s, signed) };
}

/** Une première instance, qui a commencé son groupe sans avoir à demander quoi que ce soit : elle invite. */
export async function hote(siteId: string, now?: () => number): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) });
  dansSonJeu(s);
  s.setLocal('relay_request', undefined);
  return s;
}
export const invite = async (h: LedgerStore, siteId: string, now?: () => number) => rejoint(h, await LedgerStore.create({ sqlJs: SQL, siteId, ...(now ? { now } : {}) }));
export const ouvrir = (bytes: Uint8Array, instance?: InstanceState, now?: () => number) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, ...(instance ? { instance } : {}), ...(now ? { now } : {}) });
/** Une sauvegarde remise à la place des données de `s`, sur le même appareil. */
export const restaurer = (s: LedgerStore, sauvegarde: Uint8Array, now?: () => number) => ouvrir(sauvegarde, instanceApresRemplacement(s.instanceState()), now);

export class Salon {
  depots: Array<{ id: number; site: string; par: LedgerStore; message: DataMessage }> = [];
  dernier = 0;
  /** Pour un témoin rouge : un paquet ne dit plus ce qu'il suppose connu, et s'écrit donc toujours. */
  sansBase = false;

  lire(s: LedgerStore) {
    return receiveDeposits(s, this.depots.filter((d) => d.site !== s.siteId && d.id > lastDepositRead(s)).map((d) => ({ id: d.id, signed: signe(d.par, this.sansBase && d.message.type === 'lignes' ? { ...d.message, base: {} } : d.message) })));
  }
  /** Rend les messages déposés ; `auPlus` : la synchronisation s'interrompt après autant de dépôts. */
  deposer(s: LedgerStore, auPlus = 50): DataMessage[] {
    const faits: DataMessage[] = [];
    while (faits.length < auPlus) {
      const d = nextDeposit(s);
      if (!d) return faits;
      faits.push(voyage(d.message));
      this.depots.push({ id: ++this.dernier, site: s.siteId, par: s, message: voyage(d.message) });
      d.accepted(this.dernier);
    }
    if (auPlus >= 50) throw new Error('les dépôts ne s’arrêtent pas');
    return faits;
  }
  synchroniser(s: LedgerStore) {
    const lu = this.lire(s);
    return { ...lu, deposes: this.deposer(s) };
  }
  /** Le dernier dépôt manque à qui ne l'a pas encore lu. */
  perdreLeDernier() {
    this.depots.pop();
  }
}
export const types = (ms: DataMessage[]) => ms.map((m) => m.type);

export async function direct(a: LedgerStore, b: LedgerStore) {
  const [x, y] = memoryTransportPair();
  return Promise.all([runSync(a, x), runSync(b, y)]);
}

/** A et B reliées et au calme ; puis A écrit `perdu`, dont le dépôt manque, et `suite`. */
export async function unTrou(suite = true, sansBase = false) {
  const salon = new Salon();
  salon.sansBase = sansBase;
  const a = await hote('a');
  ecrire(a, 'un');
  const b = await invite(a, 'b');
  for (const s of [a, b, a, b]) salon.synchroniser(s);
  expect(salon.synchroniser(a).deposes).toEqual([]);
  ecrire(a, 'perdu');
  salon.synchroniser(a);
  salon.perdreLeDernier();
  if (suite) {
    ecrire(a, 'suite');
    salon.synchroniser(a);
  }
  return { salon, a, b };
}
