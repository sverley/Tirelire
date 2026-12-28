/**
 * Entrer dans les groupes d'un profil par sa passkey (#944, conception #921) : sans autre appareil ouvert, et sans approbation. Le trousseau (`trousseau.ts`) donne, pour chaque
 * jeu, une clé et une liste qui ont pu vieillir : le nouveau suit les annonces du relais jusqu'à celles d'aujourd'hui, avec l'identité de la passkey, puis entre sous
 * la sienne, que la passkey signe. Les autres le reconnaissent à son premier message (`membres.ts`).
 *
 * `findByPasskey` montre d'abord, sans rien écrire ni déposer ; `enterByPasskey` entre dans un jeu, d'un trait ou pas du tout. Le secret de la passkey ne se garde pas.
 */
import { todayISO } from './dates.js';
import { awaitingRest } from './depots.js';
import { deviceName } from './echange.js';
import { identiteNeuve, listAfterEntry, takeGroup } from './entree.js';
import { datasetKey, isKeyReplaced, keyFingerprint, openSigned, roomAt, sealSigned } from './enveloppe.js';
import { askingIdentity, drawAskingIdentity, hasIdentity, instanceIdentity, passkeyIdentity, takeAskingIdentity, type PasskeyIdentity } from './identite.js';
import { entre, entryByPasskey, estRadie, KIND_DEVICE, KIND_PASSKEY, memberList, mergeMemberLists, trust, type MemberList, type SignedMessage } from './membres.js';
import type { ISODate } from './model.js';
import { groupStanding, judgeAnnouncement, outdatedKeys, readAnnouncement, type Announcement } from './radier.js';
import { relayAddressProblem } from './relais-choisi.js';
import { deposer, lire, reglage, relaySync, RelayRoomClosed, type Reglage, type RelayConfig, type RelayResult } from './relais.js';
import { CLE_ENTREE_PASSKEY, CLE_SECRET_ENTREE_PASSKEY, newSiteId } from './sauvegarde.js';
import { FormatRefused, OtherDatasetRefused, type LedgerStore } from './store.js';
import { header, readRequest, type ShowConflicts } from './sync.js';
import type { DepositsResult } from './depots.js';
import { keyringStatus, notePasskey, readKeyring, requirePasskeySecret, updateKeyring, type KeyringEntry, type KeyringOptions } from './trousseau.js';

// ── Suivre un jeu jusqu'à aujourd'hui ─────────────────────────────────────────────────────────

/** Ce que l'on sait d'un jeu : sa clé, sa liste et ses clés d'avant. */
type EtatDuJeu = Omit<KeyringEntry, 'at'>;

/** `removed` : la passkey y est radiée ; `closed` : une annonce qu'il fallait suivre a expiré, ou rien n'y vaut. */
export type PasskeyRefusal = 'removed' | 'closed';

type Suivi = { refused: PasskeyRefusal } | { etat: EtatDuJeu; /** L'heure du dernier dépôt d'un autre, et s'il en reste. */ dernier?: number; vide: boolean };

const heureDe = (message: unknown): number | undefined => {
  const t = Date.parse(String((message as { sentAt?: unknown } | undefined)?.sentAt));
  return Number.isNaN(t) ? undefined : t;
};

/** Les messages d'un salon qui s'ouvrent avec cette clé, du plus ancien au plus récent. */
async function messagesDe(relay: string, key: string, init: Reglage): Promise<SignedMessage[]> {
  const { records } = await lire({ url: roomAt(relay, key, '').url, site: newSiteId() }, 0, init);
  const lus: SignedMessage[] = [];
  for (const { envelope } of records)
    try {
      lus.push(await openSigned(key, envelope));
    } catch (err) {
      if (!(err instanceof FormatRefused)) throw err;
    }
  return lus;
}

function annonceDe(list: MemberList, dataset: string, key: string, s: SignedMessage): Announcement | undefined {
  try {
    const a = judgeAnnouncement(list, dataset, keyFingerprint(key), s);
    return typeof a === 'object' ? a : undefined;
  } catch (err) {
    if (err instanceof FormatRefused) return undefined;
    throw err;
  }
}

/** Part de ce que dit le trousseau, et suit les annonces au relais jusqu'à la clé d'aujourd'hui. `siens` : les identités de l'instance qui entre, dont les dépôts ne sont pas d'un autre. */
async function suivre(passkey: PasskeyIdentity, relay: string, depart: EtatDuJeu, siens: ReadonlySet<string>, init: Reglage): Promise<Suivi> {
  let etat = depart;
  const vues = new Set<string>();
  let dernier: number | undefined;
  const entendre = (message: unknown) => {
    const t = heureDe(message);
    if (t !== undefined) dernier = Math.max(dernier ?? 0, t);
  };
  for (;;) {
    vues.add(etat.key);
    const messages = await messagesDe(relay, etat.key, init);
    let list = etat.list;
    let annonce: Announcement | undefined;
    let entendus = 0;
    // La liste que porte l'un peut faire connaître l'auteur d'un autre.
    for (let connus = -1, reste = messages; reste.length !== connus; ) {
      connus = reste.length;
      reste = reste.filter((s) => {
        const a = annonceDe(list, etat.dataset, etat.key, s);
        if (a) {
          annonce ??= a;
          return false;
        }
        const t = trust(list, s);
        if (t.status !== 'known' || (t.message as { dataset?: unknown }).dataset !== etat.dataset) return true;
        if (t.members) list = mergeMemberLists(list, t.members);
        if (!siens.has(s.by)) {
          entendus++;
          entendre(t.message);
        }
        return false;
      });
    }
    if (!annonce) {
      if (estRadie(list, passkey.id)) return { refused: 'removed' };
      if (entre(list, passkey.id)?.kind !== KIND_PASSKEY) return { refused: 'closed' };
      return { etat: { ...etat, list }, ...(dernier !== undefined ? { dernier } : {}), vide: entendus === 0 };
    }
    entendre(annonce.message);
    let lu = readAnnouncement(passkey, list, annonce);
    if ('ignored' in lu) {
      // Son auteur ne connaissait pas encore la passkey : qui l'avait fait entrer lui remet la clé, à eux deux.
      const par = entre(list, entre(list, passkey.id)?.by ?? '');
      const paire = par && !lu.ignored.some((r) => r.id === par.id) ? passkey.pairKey(par) : undefined;
      for (const s of paire ? await messagesDe(relay, paire, init) : []) {
        const a = annonceDe(list, etat.dataset, paire!, s);
        if (a) lu = readAnnouncement(passkey, list, a);
      }
    }
    if ('removed' in lu) return { refused: 'removed' };
    if (!('carried' in lu) || vues.has(lu.carried.key)) return { refused: 'closed' };
    const { key, list: neuve, keys, replaced } = lu.carried;
    const kid = keyFingerprint(key);
    etat = {
      dataset: etat.dataset, key,
      // Sous la clé neuve, la liste est celle de l'annonce ; un radié le reste.
      list: mergeMemberLists(neuve, { members: [], removed: list.removed }),
      keys: [...new Set([...etat.keys, etat.key, ...keys])].filter((k) => k !== key),
      replaced: [...new Set([...etat.replaced, keyFingerprint(etat.key), ...replaced])].filter((k) => k !== kid),
    };
  }
}

// ── Montrer ───────────────────────────────────────────────────────────────────────────────────

/**
 * Ce que devient un jeu trouvé : `join`, l'instance ne le tient pas, et une instance vierge y entre ; `member`, elle en est déjà, et rien ne change ; `return`, elle le tient hors du groupe,
 * et y entre avec ses données ; `refused`, on n'y entre pas.
 */
export type PasskeyEffect = 'join' | 'member' | 'return' | 'refused';

/** Un jeu que le trousseau fait retrouver. Ne porte ni sa clé, ni sa liste. */
export interface FoundDataset {
  dataset: string;
  relay: string;
  effect: PasskeyEffect;
  reason?: PasskeyRefusal;
  /** Le jour du dernier dépôt d'un autre appareil que ce relais garde encore : ancien, le jeu a pu passer à un autre relais. */
  lastDeposit?: ISODate;
  /** Le relais n'en garde plus aucune donnée lisible. */
  empty?: true;
  text: string;
}

/** Ce qu'une passkey trouve à un relais. */
export interface PasskeyFinding {
  /** Comme `KeyringReading`, et `unreachable` : le relais ne répond pas, ou pas comme il faut. */
  status: 'found' | 'none' | 'gone' | 'recent' | 'unreachable';
  datasets: FoundDataset[];
  text: string;
}

const APPROUVER = 'Pour y entrer, faites approuver cet appareil par un autre, qui l’invite.';
const REFUS: Record<PasskeyRefusal, string> = {
  removed: `Cette passkey a été radiée de ces données : elle n’y fait plus entrer. Rien n’a changé. ${APPROUVER}`,
  closed: `La clé de ces données a changé, et le relais ne garde plus de quoi la suivre. Rien n’a changé. ${APPROUVER}`,
};
const TROUVE: Record<Exclude<PasskeyEffect, 'refused'>, string> = {
  join: 'Cet appareil ne tient pas ces données : il les recevra toutes.',
  member: 'Cet appareil est déjà dans le groupe de ces données : rien ne change.',
  return: 'Cet appareil tient ces données, hors du groupe : il y entre, et ce qu’il a écrit y vient avec lui.',
};
const OUVRIR_UN_AUTRE = 'Le relais n’a plus toutes ces données : ouvrez Tirelire sur un autre appareil, pour que le reste arrive.';
const RIEN_TROUVE: Record<'none' | 'gone' | 'recent', string> = {
  none: 'Cette passkey n’a jamais rien déposé à cette adresse. Vérifiez l’adresse du relais et la passkey, ou faites approuver cet appareil par un autre.',
  gone: 'Ce que cette passkey avait déposé à cette adresse a expiré, ou a été effacé ou fermé. Ouvrez avec elle un appareil qui a vos données : il le redéposera ; ou faites approuver celui-ci par un autre.',
  recent: 'Ce que cette passkey a déposé à cette adresse vient d’une version plus récente de Tirelire : mettez à jour cet appareil, puis recommencez.',
};

/** Un jeu que tient l'application : son dépôt ouvert, ou l'identité d'un jeu fermé et l'état gardé de son instance. */
export type HeldDataset = Pick<LedgerStore, 'getLocal' | 'datasetId'>;

/** Les identités de cette instance pour ce jeu : la sienne, et celle d'une entrée interrompue. */
function identitesDe(store: HeldDataset, dataset: string): Set<string> {
  const siens = new Set<string>();
  // Seule la lecture sert ici : un état sans identité n'en tire pas une.
  const lu = store as LedgerStore;
  if (store.datasetId === dataset && hasIdentity(lu)) siens.add(instanceIdentity(lu).id);
  if (entreeCommencee(lu)?.dataset === dataset && lu.getLocal(CLE_SECRET_ENTREE_PASSKEY)) siens.add(askingIdentity(lu, true, CLE_SECRET_ENTREE_PASSKEY).id);
  return siens;
}

/** Ce que devient, dans cette instance, le jeu ainsi suivi. */
function effetIci(tenu: HeldDataset | undefined, passkey: string, { key, list, keys, replaced }: EtatDuJeu): PasskeyEffect | PasskeyRefusal {
  if (!tenu) return 'join';
  const store = tenu as LedgerStore;
  const mienne = memberList(store);
  if (mienne && estRadie(mienne, passkey)) return 'removed';
  const cle = datasetKey(store);
  if (!mienne || !cle || !hasIdentity(store) || groupStanding(store)) return isKeyReplaced(store, key) ? 'closed' : 'return';
  const { id } = instanceIdentity(store);
  if (!entre(mienne, id) || estRadie(list, id)) return 'return';
  // Sous une clé que ce groupe a quittée, et qu'il ne compte plus : l'annonce l'ignorait.
  const quittee = cle !== key && !outdatedKeys(store).includes(keyFingerprint(key)) && (keys.includes(cle) || replaced.includes(keyFingerprint(cle)));
  return quittee && !entre(list, id) ? 'return' : 'member';
}

/** L'état d'un jeu trouvé : il n'est que dans cette page, et ne paraît pas dans ce qui se montre. */
const etats = new WeakMap<FoundDataset, KeyringEntry>();

const jourDe = (now: number, dernier: number | undefined) => (dernier === undefined ? {} : { lastDeposit: todayISO(new Date(Math.min(dernier, now))) });
const dansLaPhrase = (now: number, dernier: number | undefined) => (dernier === undefined ? '' : ` Dernier envoi d’un autre appareil : le ${new Date(Math.min(dernier, now)).toLocaleDateString('fr-FR')}.`);

/**
 * Ce que cette passkey fait retrouver à ce relais, et ce que chaque jeu devient, sans rien écrire ni déposer. `held` : les jeux que l'application tient, ouverts ou
 * fermés. Refuse une adresse qui ne peut pas être celle d'un relais.
 */
export async function findByPasskey(secret: Uint8Array, relay: string, held: readonly HeldDataset[] = [], { redirect, signal, now = Date.now() }: Omit<KeyringOptions, 'beforeSending'> & { now?: number } = {}): Promise<PasskeyFinding> {
  requirePasskeySecret(secret);
  const refus = relayAddressProblem(relay);
  if (refus) throw new Error(refus);
  const init = reglage(signal, redirect);
  try {
    const { status, entries } = await readKeyring(secret, relay, init);
    if (status !== 'found') return { status, datasets: [], text: RIEN_TROUVE[status] };
    const datasets: FoundDataset[] = [];
    for (const entry of entries) {
      const { dataset } = entry;
      const passkey = passkeyIdentity(secret, dataset);
      const siens = new Set(held.flatMap((h) => [...identitesDe(h, dataset)]));
      const suivi = await suivre(passkey, relay, entry, siens, init);
      const effet = 'refused' in suivi ? suivi.refused : effetIci(held.find((h) => h.datasetId === dataset), passkey.id, suivi.etat);
      let trouve: FoundDataset;
      if (effet === 'removed' || effet === 'closed') trouve = { dataset, relay, effect: 'refused', reason: effet, text: REFUS[effet] };
      else {
        const { dernier, vide } = suivi as Extract<Suivi, { etat: unknown }>;
        trouve = { dataset, relay, effect: effet, ...jourDe(now, dernier), ...(vide ? { empty: true } : {}), text: `${TROUVE[effet as keyof typeof TROUVE]}${dansLaPhrase(now, dernier)}${vide && effet !== 'member' ? ` ${OUVRIR_UN_AUTRE} Si leur clé a changé depuis longtemps, l’entrée sera refusée, sans que rien ne change.` : ''}` };
      }
      etats.set(trouve, entry);
      datasets.push(trouve);
    }
    return { status, datasets, text: datasets.length > 1 ? `${datasets.length} jeux de données sont retrouvés.` : 'Un jeu de données est retrouvé.' };
  } catch (err) {
    signal?.throwIfAborted();
    return { status: 'unreachable', datasets: [], text: err instanceof Error ? err.message : String(err) };
  }
}

// ── Entrer ────────────────────────────────────────────────────────────────────────────────────

/** Une entrée commencée, à côté du fichier : interrompue, elle reprend sous la même identité, et personne n'entre deux fois. */
interface Commencee {
  dataset: string;
  passkey: string;
  /** L'identité est neuve, et attend de devenir celle de l'instance. */
  fresh: boolean;
  site: string;
  at: number;
}

function entreeCommencee(store: Pick<LedgerStore, 'getLocal'>): Commencee | undefined {
  try {
    return (JSON.parse(store.getLocal(CLE_ENTREE_PASSKEY) ?? '') as Commencee | null) ?? undefined;
  } catch {
    return undefined;
  }
}
const oublierLEntree = (store: LedgerStore) => {
  store.setLocal(CLE_ENTREE_PASSKEY, undefined);
  store.setLocal(CLE_SECRET_ENTREE_PASSKEY, undefined);
};

export interface EnterOptions extends KeyringOptions {
  /** Le nom de cet appareil, s'il n'en a pas encore. */
  name?: string | undefined;
  /** Montre les conflits avant de les écrire (#224). */
  show?: ShowConflicts | undefined;
  /** Ce que chaque lecture a donné. */
  received?: ((lecture: DepositsResult) => void) | undefined;
}

/** Ce qu'a donné l'entrée dans un jeu. */
export interface PasskeyEntry {
  /** L'instance vient d'entrer dans le groupe. */
  entered: boolean;
  effect: PasskeyEffect;
  reason?: PasskeyRefusal;
  /** Tout est là. Sinon, ce qui manque est demandé, et un autre appareil doit s'ouvrir pour l'envoyer. */
  complete: boolean;
  lastDeposit?: ISODate;
  /** Ceux que l'instance tenait et que le groupe ne connaît pas, par leurs noms : ils sont à approuver de nouveau. */
  toApproveAgain: string[];
  /** L'échange des données ; s'il a manqué, l'instance est entrée, et la synchronisation suivante le reprend. */
  sync?: RelayResult;
  failure?: { err: unknown };
  text: string;
}

/**
 * Entre dans un jeu que `findByPasskey` a trouvé, puis en échange les données. `store` : l'instance qui tient ce jeu, ou une instance vierge. L'entrée est d'un trait ou pas du tout : le relais a d'abord
 * accepté son premier message, qui porte son entrée signée par la passkey, et un salon fermé ne change rien ici. `beforeSending` garde l'instance avant chaque envoi : tuée ensuite, elle
 * reprend sous la même identité. Lève, sans rien changer, si le relais ne répond pas.
 */
export async function enterByPasskey(store: LedgerStore, secret: Uint8Array, found: FoundDataset, { redirect, beforeSending, signal, name, show, received }: EnterOptions = {}): Promise<PasskeyEntry> {
  requirePasskeySecret(secret);
  const depart = etats.get(found);
  if (!depart) throw new Error('Cherchez d’abord ce que la passkey fait retrouver. Rien n’a changé.');
  const { dataset, relay } = found;
  if (dataset !== store.datasetId && !store.isBlank()) throw new OtherDatasetRefused();
  const init = reglage(signal, redirect, beforeSending);
  const passkey = passkeyIdentity(secret, dataset);
  const refuser = (reason: PasskeyRefusal): PasskeyEntry => ({ entered: false, effect: 'refused', reason, complete: false, toApproveAgain: [], text: REFUS[reason] });

  /** La passkey vient d'être donnée : cet appareil tient à son tour le trousseau. Un échec n'enlève rien à l'entrée, `keyringStatus` le dit, et cela se refait quand elle est donnée de nouveau. */
  const tenirLeTrousseau = () => updateKeyring(store, secret, { redirect, beforeSending, signal }).catch(() => undefined);

  /** Échange les données, une fois entré ; ce qui manque alors est demandé. */
  const echanger = async (effect: PasskeyEffect, entered: boolean, dernier: number | undefined, toApproveAgain: string[]): Promise<PasskeyEntry> => {
    const cfg: RelayConfig = { url: relay, redirect, beforeSending };
    let sync: RelayResult | undefined;
    let failure: { err: unknown } | undefined;
    try {
      sync = await relaySync(store, cfg, name, signal, received, true, undefined, show);
    } catch (err) {
      failure = { err };
    }
    if (!failure) await tenirLeTrousseau();
    const complete = !!sync && !sync.keyReplaced && !sync.tooRecent && !awaitingRest(store);
    const suite = failure ? 'Les données n’ont pas pu toutes s’échanger : synchronisez de nouveau.' : complete ? 'Toutes ses données sont là.' : (sync?.standing?.text ?? OUVRIR_UN_AUTRE);
    return { entered, effect, complete, ...jourDe(store.now(), dernier), toApproveAgain, ...(sync ? { sync } : {}), ...(failure ? { failure } : {}), text: `Cet appareil est entré dans le groupe.${dansLaPhrase(store.now(), dernier)} ${suite}` };
  };

  for (;;) {
    const suivi = await suivre(passkey, relay, depart, identitesDe(store, dataset), init);
    signal?.throwIfAborted();
    if ('refused' in suivi) return refuser(suivi.refused);
    const { etat, dernier } = suivi;
    const effet = effetIci(dataset === store.datasetId ? store : undefined, passkey.id, etat);
    if (effet === 'removed' || effet === 'closed') return refuser(effet);
    if (effet === 'member') {
      // Entré, et interrompu avant d'avoir tout reçu : l'échange reprend.
      if (readRequest(store).arrival) return echanger('member', false, dernier, []);
      if (!keyringStatus(store, secret).upToDate) await tenirLeTrousseau();
      return { entered: false, effect: 'member', complete: !awaitingRest(store), ...jourDe(store.now(), dernier), toApproveAgain: [], text: TROUVE.member };
    }

    const garde = entreeCommencee(store);
    const reprise = garde?.dataset === dataset && garde.passkey === passkey.id && !estRadie(etat.list, identiteDe(store, garde).id) ? garde : undefined;
    const commencee = reprise ?? commencer(store, dataset, passkey.id, etat.list);
    const moi = identiteDe(store, commencee);
    const entree = entryByPasskey(passkey, dataset, moi, { site: commencee.site, name: deviceName(store) ?? name?.trim() ?? '', at: commencee.at });
    const list = mergeMemberLists(etat.list, { members: [entree], removed: [] });
    // Sa demande part d'abord : un salon fermé la refuse, et l'instance est comme avant.
    const demande = { ...header(store, name), dataset, site: commencee.site, type: 'demande', knowledge: store.getKnowledge(), appareils: list };
    try {
      await deposer(roomAt(relay, etat.key, commencee.site), await sealSigned(etat.key, { by: moi.id, sign: moi.signer }, JSON.stringify(demande)), init);
    } catch (err) {
      if (!(err instanceof RelayRoomClosed)) throw err;
      signal?.throwIfAborted();
      // La clé a pu changer entre la lecture et ce dépôt : l'annonce est alors là, et se suit.
      const apres = await suivre(passkey, relay, depart, identitesDe(store, dataset), init);
      if ('etat' in apres && apres.etat.key !== etat.key) continue;
      store.toutOuRien(() => oublierLEntree(store));
      return refuser('refused' in apres ? apres.refused : 'closed');
    }
    signal?.throwIfAborted();
    const toApproveAgain = store.toutOuRien(() => {
      const { tous } = listAfterEntry(store, dataset, etat.key, list);
      if (dataset !== store.datasetId && !store.isBlank()) throw new OtherDatasetRefused();
      if (estRadie(tous, passkey.id) || estRadie(tous, moi.id)) throw new Error('Ces données ont changé pendant l’échange : recommencez.');
      const take = commencee.fresh ? takeAskingIdentity(store, CLE_SECRET_ENTREE_PASSKEY) : undefined;
      const noms = takeGroup(store, { ...etat, list, by: passkey.id, site: commencee.site, relay, take });
      oublierLEntree(store);
      notePasskey(store, passkey.id);
      return noms;
    });
    return echanger(effet, true, dernier, toApproveAgain);
  }
}

const identiteDe = (store: LedgerStore, { fresh }: Commencee) => askingIdentity(store, fresh, CLE_SECRET_ENTREE_PASSKEY);

/** Commence d'entrer : l'instance garde son identité si elle en a une qui vaut encore ; sinon elle en tire une neuve, avec un `site` neuf, comme qui demande à entrer (#933). */
function commencer(store: LedgerStore, dataset: string, passkey: string, list: MemberList): Commencee {
  return store.toutOuRien(() => {
    const tenue = identiteNeuve(store, dataset) ? undefined : instanceIdentity(store).id;
    const la = tenue === undefined ? undefined : entre(list, tenue);
    const fresh = tenue === undefined || estRadie(list, tenue) || (la !== undefined && la.kind !== KIND_DEVICE) || !!list.former?.some((m) => m.id === tenue);
    if (fresh) drawAskingIdentity(store, CLE_SECRET_ENTREE_PASSKEY);
    const c: Commencee = { dataset, passkey, fresh, site: fresh ? newSiteId() : store.siteId, at: store.now() };
    store.setLocal(CLE_ENTREE_PASSKEY, JSON.stringify(c));
    return c;
  });
}
