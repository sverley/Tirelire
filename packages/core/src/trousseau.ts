/**
 * Le trousseau d'une passkey (#944, conception #921) : de quoi retrouver, sur un appareil neuf, chaque jeu qui passe par un relais, déposé à ce relais et fermé par la
 * passkey seule. Ce n'est pas une sauvegarde (C5) : il porte la clé d'un jeu et la liste de ses membres, jamais ses données.
 *
 * **Le secret** est les 32 octets que rend la passkey (#909). Il se donne à chaque appel qui en a besoin, et rien d'ici ne le garde, ni ce qui en dérive, hors le nom du
 * salon où le trousseau se redépose. Un appareil le garde donc vivant sans pouvoir le lire ni le faire (`keepKeyringsAlive`), et n'y change rien sans la passkey (`updateKeyring`).
 *
 * **Le rang** : un radié connaît le salon du trousseau, et peut l'effacer, le remplir ou le fermer. Après une radiation, le trousseau passe au salon du rang suivant, dont seule la
 * passkey donne le nom. L'écriture exacte est dans `docs/synchronisation.md` (« Entrer par une passkey ») ; entrer est dans `entree-passkey.ts`.
 */
import { requireGroup } from './avant-groupe.js';
import { chiffrer, compresser, dechiffrer, decompresser, deriver, enc, fromBase64Url, TAILLE_CLE, toBase64Url } from './chiffrement.js';
import { todayISO } from './dates.js';
import { datasetKey, isDatasetKey, keyFingerprint, type RelayRoom } from './enveloppe.js';
import { estIdentiteDeJeu } from './ids.js';
import { passkeyIdentity } from './identite.js';
import { addPasskeyMember, entre, estRadie, isTrustedDevice, KIND_ASSISTANT, KIND_PASSKEY, memberList, membersField, mergeMemberLists, rangee, readMemberList, type MemberList } from './membres.js';
import type { ISODate } from './model.js';
import { datasetKeys, groupStanding, outdatedKeys, quittedRooms } from './radier.js';
import { relayAddress, relayAddressProblem, RELAY_RETENTION_DAYS } from './relais-choisi.js';
import { deposer, fermerAvec, lire, reglage, RELAY_FULL_TEXT, RelayRoomClosed, type Reglage, type RelayConfig } from './relais.js';
import { CLE_TROUSSEAU, newSiteId } from './sauvegarde.js';
import type { LedgerStore } from './store.js';
import { JOUR_MS } from './sync.js';

const FORMAT = 'tirelire-trousseau';
const VERSION = 1;
const ETIQUETTES = { salon: 'tirelire/trousseau/salon/v1', chiffrement: 'tirelire/trousseau/chiffrement/v1' } as const;

/** Un dépôt plus vieux que cela se refait : le trousseau survit ainsi tant qu'un appareil se synchronise tous les 60 jours. */
const REDEPOSER_MS = 30 * JOUR_MS;
/** Au-delà, ce n'est plus un relais qui répond. */
const RANGS = 1000;
const TOURS = 3;

type Objet = Record<string, unknown>;
const estUnObjet = (v: unknown): v is Objet => !!v && typeof v === 'object' && !Array.isArray(v);
const estUnNombre = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const ecrit = (v: unknown) => JSON.stringify(rangee(v));

/** Ce qu'est le secret d'une passkey ; ce qui n'en est pas un se refuse sans être redit. */
export function requirePasskeySecret(secret: Uint8Array): void {
  if (!(secret instanceof Uint8Array) || secret.length !== TAILLE_CLE) throw new Error('Ce que la passkey a rendu n’est pas de 32 octets. Rien n’a changé.');
}

// ── Le contenu ────────────────────────────────────────────────────────────────────────────────

/** L'entrée d'un jeu telle qu'elle est écrite ; ce qu'une version plus récente y ajoute se garde. */
type Ecrite = Objet & { dataset: string; at: number };
interface Contenu extends Objet {
  jeux: Ecrite[];
}

/** L'entrée d'un jeu, lue. */
export interface KeyringEntry {
  dataset: string;
  key: string;
  list: MemberList;
  /** Les clés d'avant, et les empreintes de celles qui ne servent plus. */
  keys: string[];
  replaced: string[];
  at: number;
}

const textes = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function lireEntree(e: Ecrite | undefined): KeyringEntry | undefined {
  if (!e || !estIdentiteDeJeu(e.dataset) || !isDatasetKey(e['key'])) return undefined;
  return { dataset: e.dataset, key: e['key'], list: readMemberList(e['appareils']), keys: textes(e['keys']).filter(isDatasetKey), replaced: textes(e['replaced']), at: e.at };
}

function lireContenu(v: unknown): Contenu | undefined {
  if (!estUnObjet(v) || !Array.isArray(v['jeux'])) return undefined;
  return { ...v, jeux: v['jeux'].filter((e): e is Ecrite => estUnObjet(e) && typeof e['dataset'] === 'string' && e['dataset'] !== '' && estUnNombre(e['at'])) };
}

/** Plusieurs trousseaux n'en font qu'un, le même quel que soit leur ordre : de chaque jeu, l'entrée la plus récente. */
function fondre(contenus: readonly Contenu[]): Contenu {
  const jeux = new Map<string, Ecrite>();
  const reste: Objet = {};
  const plusGrand = (a: unknown, b: unknown) => ecrit(a) > ecrit(b);
  for (const { jeux: entrees, ...inconnu } of contenus) {
    for (const [k, v] of Object.entries(inconnu)) if (!Object.hasOwn(reste, k) || plusGrand(v, reste[k])) reste[k] = v;
    for (const e of entrees) {
      const la = jeux.get(e.dataset);
      if (!la || e.at > la.at || (e.at === la.at && plusGrand(e, la))) jeux.set(e.dataset, e);
    }
  }
  return { ...reste, jeux: [...jeux.values()].sort((a, b) => (a.dataset < b.dataset ? -1 : 1)) };
}

const entreeDe = (c: Contenu, dataset: string) => c.jeux.find((e) => e.dataset === dataset);
const sansEntree = (c: Contenu, dataset: string): Contenu => ({ ...c, jeux: c.jeux.filter((e) => e.dataset !== dataset) });

// ── L'enveloppe et les salons ─────────────────────────────────────────────────────────────────

/** Ce qui ferme un trousseau. */
interface Ferme {
  format: typeof FORMAT;
  v: typeof VERSION;
  iv: string;
  blob: string;
}

const authentifie = (rang: number) => enc.encode(`${FORMAT}\n${VERSION}\n${rang}`);
const cleDe = (secret: Uint8Array) => deriver(secret, ETIQUETTES.chiffrement, TAILLE_CLE);

/** Le nom du salon de ce rang. */
export const keyringRoom = (secret: Uint8Array, rank: number): string => toBase64Url(deriver(secret, `${ETIQUETTES.salon}\n${rank}`, TAILLE_CLE));

async function fermerLe(secret: Uint8Array, rang: number, contenu: Contenu): Promise<Ferme> {
  const { iv, blob } = await chiffrer(cleDe(secret), authentifie(rang), await compresser(enc.encode(JSON.stringify(contenu))));
  return { format: FORMAT, v: VERSION, iv: toBase64Url(iv), blob: toBase64Url(blob) };
}

/** Le contenu d'un dépôt de ce rang ; `recent`, s'il se dit d'une version plus grande ; rien s'il ne s'ouvre pas. */
async function ouvrirLe(secret: Uint8Array, rang: number, v: unknown): Promise<Contenu | 'recent' | undefined> {
  if (!estUnObjet(v) || v['format'] !== FORMAT) return undefined;
  if (typeof v['v'] === 'number' && v['v'] > VERSION) return 'recent';
  const [iv, blob] = [fromBase64Url(v['iv']), fromBase64Url(v['blob'])];
  const clair = v['v'] === VERSION && iv && blob && (await dechiffrer(cleDe(secret), authentifie(rang), { iv, blob }));
  if (!clair) return undefined;
  try {
    return lireContenu(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await decompresser(clair))));
  } catch {
    return undefined;
  }
}

const sansFin = (relais: string) => (URL.canParse(relais) ? new URL(relais).href : relais).replace(/\/+$/, '');
/** Un salon du trousseau, sous un pseudonyme tiré au sort : rien n'y relie deux dépôts, ni ce salon à un autre, et l'instance y relit les siens. */
const salonDe = (relais: string, nom: string): RelayRoom => ({ url: `${sansFin(relais)}/r/${nom}`, site: newSiteId() });

/** Un salon du trousseau, tel qu'il a été lu. */
interface Rang {
  latest: number;
  generation?: string;
  /** Ce qui s'y ouvre, dans l'ordre des dépôts. */
  ouverts: Array<{ id: number; envelope: unknown; contenu: Contenu }>;
  /** Combien de dépôts n'y sont pas du trousseau. */
  autres: number;
  recent: boolean;
}

async function lireLeRang(secret: Uint8Array, relais: string, rang: number, init: Reglage, apres = 0): Promise<Rang> {
  const { latest, generation, records } = await lire(salonDe(relais, keyringRoom(secret, rang)), apres, init);
  const r: Rang = { latest, ...(generation !== undefined ? { generation } : {}), ouverts: [], autres: 0, recent: false };
  for (const { id, envelope } of records) {
    const contenu = await ouvrirLe(secret, rang, envelope);
    if (contenu === 'recent') r.recent = true;
    if (typeof contenu === 'object') r.ouverts.push({ id, envelope, contenu });
    else r.autres++;
  }
  return r;
}

/** Tous les rangs, jusqu'au premier salon où rien n'a jamais été déposé ; et, au-delà, jusqu'à `connu`, le rang où l'instance sait être allée. */
async function lireLesRangs(secret: Uint8Array, relais: string, init: Reglage, connu = 0): Promise<Rang[]> {
  const rangs: Rang[] = [];
  for (let n = 0; n < RANGS; n++) {
    const r = await lireLeRang(secret, relais, n, init);
    if (!r.latest && n > connu) return rangs;
    rangs.push(r);
    if (!r.latest && n === connu) return rangs;
  }
  throw new Error('Ce relais ne répond pas comme il faut : vérifiez son adresse. Rien n’a changé.');
}

const contenusDe = (rangs: readonly Rang[]) => rangs.flatMap((r) => r.ouverts.map((o) => o.contenu));

/** Ce qu'un relais garde du trousseau d'une passkey. */
export interface KeyringReading {
  /** `none` : elle n'a jamais rien déposé là ; `gone` : ce qu'elle y avait a expiré, a été effacé ou fermé ; `recent` : une version plus récente l'a écrit. */
  status: 'found' | 'none' | 'gone' | 'recent';
  entries: KeyringEntry[];
}

/** Lit le trousseau de cette passkey à ce relais. Ne dépose et ne garde rien ; lève si le relais ne répond pas. */
export async function readKeyring(secret: Uint8Array, relay: string, init: Reglage): Promise<KeyringReading> {
  requirePasskeySecret(secret);
  const rangs = await lireLesRangs(secret, relay, init);
  const entries = fondre(contenusDe(rangs)).jeux.flatMap((e) => lireEntree(e) ?? []);
  const status = entries.length ? 'found' : rangs.some((r) => r.recent) ? 'recent' : rangs.some((r) => r.latest) ? 'gone' : 'none';
  return { status, entries };
}

// ── Ce que l'appareil en garde ────────────────────────────────────────────────────────────────

/** Le trousseau d'une passkey, tel que l'instance le garde, à côté du fichier (D58) ; du dernier rang où elle est allée. */
interface Garde {
  /** L'`id` de la passkey dans ce jeu. */
  passkey: string;
  relay?: string;
  rank?: number;
  /** Le nom du salon, et la dernière enveloppe, telle quelle. */
  room?: string;
  envelope?: unknown;
  /** Son dépôt : son numéro, la génération du salon, et quand, au plus tard. */
  id?: number;
  generation?: string;
  at?: number;
  /** L'empreinte de la clé que ce trousseau donne de ce jeu ; et depuis quand elle est remplacée. */
  kid?: string;
  outdated?: number;
  /** Le salon ne prend plus rien. */
  closed?: true;
  /** Les rangs au-dessous de celui-ci sont fermés. */
  below?: number;
  /** Le relais a tout perdu : ce qui fermait les rangs d'avant n'y est plus, et la lecture s'arrête avant celui-ci. */
  lost?: true;
}

function gardes(store: Pick<LedgerStore, 'getLocal'>): Garde[] {
  try {
    const v: unknown = JSON.parse(store.getLocal(CLE_TROUSSEAU) ?? '');
    return Array.isArray(v) ? v.filter((g): g is Garde => estUnObjet(g) && typeof g['passkey'] === 'string') : [];
  } catch {
    return [];
  }
}
const garder = (store: LedgerStore, l: readonly Garde[]) => store.setLocal(CLE_TROUSSEAU, l.length ? JSON.stringify(l) : undefined);
/** Le trousseau gardé de cette passkey devient celui-ci, et le dernier dont l'instance s'est servie. */
const noter = (store: LedgerStore, g: Garde) => garder(store, [...gardes(store).filter((x) => x.passkey !== g.passkey), g]);
/** L'instance a reçu cette passkey, dont elle ne garde encore aucun trousseau, ou garde celui qu'elle a. */
export const notePasskey = (store: LedgerStore, passkey: string): void => noter(store, gardes(store).find((g) => g.passkey === passkey) ?? { passkey });

/** La clé de ce jeu change : un trousseau qui a l'ancienne fait encore entrer tant que le relais garde l'annonce, faite à cette heure au plus tôt. */
export function noteKeyringOutdated(store: LedgerStore, old: string, at: number): void {
  const tous = gardes(store);
  const kid = tous.length ? keyFingerprint(old) : undefined;
  if (tous.some((g) => g.kid === kid && g.outdated === undefined)) garder(store, tous.map((g) => (g.kid === kid && g.outdated === undefined ? { ...g, outdated: at } : g)));
}

/** Ce trousseau vaut-il encore d'être gardé vivant : la passkey est de ce groupe, et l'instance aussi ? */
const aGarderVivant = (store: LedgerStore, g: Garde) => {
  const list = memberList(store);
  return !!list && entre(list, g.passkey)?.kind === KIND_PASSKEY && isTrustedDevice(store) && !groupStanding(store);
};

/**
 * Sans la passkey, à une synchronisation (C6) : redépose tel quel le trousseau que l'instance garde, s'il a disparu de ce relais ou si son dépôt a 30 jours. Un relais qui ne répond pas, ou
 * qui le refuse, n'empêche rien : cela se refait à la synchronisation suivante. À un relais qui a tout perdu, un trousseau d'un rang au-dessus de 0 ne se lit pas pour autant : les rangs d'avant,
 * que seule la passkey nomme, n'y sont plus. L'instance retient alors que la passkey est attendue.
 */
export async function keepKeyringsAlive(store: LedgerStore, relay: string, init: Reglage): Promise<void> {
  const jeu = store.datasetId;
  for (const g of gardes(store)) {
    const { room, envelope, id, generation, at } = g;
    if (!room || !g.relay || g.closed || sansFin(g.relay) !== sansFin(relay) || !aGarderVivant(store, g)) continue;
    const salon = salonDe(relay, room);
    let change: Partial<Garde> | undefined;
    let perdu: Pick<Garde, 'lost'> = {};
    try {
      const lu = await lire(salon, Number.MAX_SAFE_INTEGER, init);
      const la = id !== undefined && lu.generation === generation && lu.latest >= id && lu.oldest !== undefined && lu.oldest <= id;
      if (la && at !== undefined && Math.abs(store.now() - at) < REDEPOSER_MS) continue;
      if (g.rank && lu.generation !== generation) perdu = { lost: true };
      change = { ...(await deposer(salon, envelope as never, init)), at: store.now(), ...perdu };
    } catch (err) {
      init.signal?.throwIfAborted();
      if (err instanceof RelayRoomClosed) change = { closed: true };
      else if (perdu.lost) change = perdu;
      else continue;
    }
    // Le temps de la requête, le jeu ou ce trousseau a pu changer.
    if (store.datasetId === jeu) garder(store, gardes(store).map((x) => (x.passkey === g.passkey && x.room === room && x.id === id ? { ...x, ...change } : x)));
  }
}

// ── La passkey, membre du groupe ──────────────────────────────────────────────────────────────

/**
 * Fait entrer la passkey dans le groupe de ce jeu, sous ce nom, sans rien envoyer : elle y fera entrer des appareils. Déjà entrée, rien ne change. Refuse, sans rien
 * changer, une passkey radiée, un assistant, et une instance hors du groupe.
 */
export function addPasskey(store: LedgerStore, secret: Uint8Array, name: string): void {
  requirePasskeySecret(secret);
  requireGroup(store);
  const sort = groupStanding(store);
  if (sort) throw new Error(`${sort.text} D’ici là, aucune passkey n’y entre. Rien n’a changé.`);
  const passkey = passkeyIdentity(secret, store.datasetId);
  store.toutOuRien(() => {
    addPasskeyMember(store, passkey, name);
    notePasskey(store, passkey.id);
  });
}

// ── Mettre le trousseau à jour, la passkey donnée ─────────────────────────────────────────────

/**
 * L'entrée de ce jeu, telle que l'instance l'écrirait. La même si rien n'a changé, ou si celle qui y est vient d'un appareil qui en sait plus. Sous la même clé, les deux se
 * réunissent. Une clé que l'autre ne connaît pas ne prend la place de la sienne qu'une fois l'ancien salon coupé : d'ici là, une autre a pu l'emporter.
 */
function monEntree(store: LedgerStore, avant: Ecrite | undefined): Ecrite {
  const la = lireEntree(avant);
  const key = datasetKey(store)!;
  const kid = keyFingerprint(key);
  const perimees = outdatedKeys(store);
  if (avant && la && la.key !== key) {
    if (la.replaced.includes(kid) || la.keys.includes(key)) return avant;
    if (!perimees.includes(keyFingerprint(la.key)) && quittedRooms(store).length) return avant;
  }
  const tenue = membersField(store, undefined).appareils;
  const appareils = la?.key === key ? mergeMemberLists(tenue, la.list) : tenue;
  const autres = (l: readonly string[], sauf: string) => [...new Set(l)].filter((x) => x !== sauf).sort();
  const neuve = {
    ...avant, dataset: store.datasetId, key, appareils,
    keys: autres([...datasetKeys(store).map((k) => k.key), ...(la ? [la.key, ...la.keys] : [])], key),
    replaced: autres([...perimees, ...(la?.replaced ?? []), ...(la && la.key !== key ? [keyFingerprint(la.key)] : [])], kid),
  };
  if (avant && ecrit({ ...neuve, at: 0 }) === ecrit({ ...avant, at: 0 })) return avant;
  return { ...neuve, at: Math.max(store.now(), (avant?.at ?? -1) + 1) };
}

/** Un `appareil` radié ici que cette liste ne sait pas radié : il connaît le salon du trousseau. */
const radieNonDit = (list: MemberList, dite: MemberList | undefined) => list.removed.some((r) => ![KIND_ASSISTANT, KIND_PASSKEY].includes(r.was?.kind ?? '') && !(dite && estRadie(dite, r.id)));

export type KeyringOptions = Pick<RelayConfig, 'redirect' | 'beforeSending'> & { signal?: AbortSignal | undefined };

/**
 * La passkey donnée, met à jour le trousseau au relais de ce jeu : lit ce qui y est, y met l'entrée de ce jeu si elle a changé, et dépose le tout ; après une radiation, au rang suivant, puis
 * ferme le précédent. Rien de changé, rien ne se dépose. Ne dépose rien d'un jeu sans relais, ni hors du groupe, ni pour une passkey qui n'en est pas. Rend ce que rend `keyringStatus`.
 */
export async function updateKeyring(store: LedgerStore, secret: Uint8Array, { redirect, beforeSending, signal }: KeyringOptions = {}): Promise<KeyringStatus> {
  requirePasskeySecret(secret);
  const init = reglage(signal, redirect, beforeSending);
  for (let tour = 1; ; tour++)
    try {
      return await unPassage(store, secret, init);
    } catch (err) {
      // Un autre appareil a changé de rang entre la lecture et le dépôt : tout se relit.
      if (!(err instanceof RelayRoomClosed)) throw err;
      if (tour === TOURS) throw new Error('Le relais refuse ce que la passkey y dépose. Vos données ne changent pas ; recommencez, ou changez de relais.');
    }
}

async function unPassage(store: LedgerStore, secret: Uint8Array, init: Reglage): Promise<KeyringStatus> {
  const jeu = store.datasetId;
  const { id: passkey } = passkeyIdentity(secret, jeu);
  const relais = relayAddress(store);
  const dire = () => keyringStatus(store, secret);
  const list = memberList(store);
  const radiee = !!list && estRadie(list, passkey);
  if (!relais || !list || !isTrustedDevice(store) || groupStanding(store) || !(radiee || entre(list, passkey))) return dire();
  const refus = relayAddressProblem(relais);
  if (refus) throw new Error(refus);
  const garde = gardes(store).find((g) => g.passkey === passkey);
  const continuer = () => {
    init.signal?.throwIfAborted();
    if (store.datasetId !== jeu || relayAddress(store) !== relais || !memberList(store)) throw new Error('Ces données ont changé pendant l’échange : recommencez.');
  };

  const rangs = await lireLesRangs(secret, relais, init, garde?.rank);
  const gardee = garde?.rank === undefined ? undefined : await ouvrirLe(secret, garde.rank, garde.envelope);
  const contenuGarde = typeof gardee === 'object' ? gardee : undefined;
  continuer();
  const ici = !!garde?.relay && sansFin(garde.relay) === sansFin(relais);
  /** Ce que l'instance savait des rangs d'avant ne vaut plus : le relais a tout perdu depuis. */
  const perdu = ici && garde.rank !== undefined && (garde.lost === true || rangs[garde.rank]!.generation !== garde.generation || rangs.slice(0, garde.below ?? 0).some((r) => !r.latest));
  const fermesAvant = ici && !perdu ? (garde.below ?? 0) : 0;
  const dernier = Math.max(garde?.rank ?? 0, ...rangs.map((r, n) => (r.latest > 0 ? n : 0)));
  // Du dernier rang, ou si le dernier a tout perdu : plus vieux, il ramènerait un jeu que le changement de rang a retiré.
  const compte = contenuGarde && ici && (garde.rank === dernier || !rangs[dernier]!.ouverts.length);
  const lus = fondre([...contenusDe(rangs), ...(compte ? [contenuGarde] : [])]);
  /** Ce que ce trousseau, ici ou au relais d'avant, dit de ce jeu : le radié qu'il ignore en connaît le salon. */
  const dit = entreeDe(lus, jeu) ?? (contenuGarde && entreeDe(contenuGarde, jeu));
  if (radiee && !dit) {
    garder(store, gardes(store).filter((g) => g.passkey !== passkey));
    return dire();
  }

  /** Le trousseau que l'on dépose, une fois réuni tout ce qui a été lu. */
  const composer = (c: Contenu): Contenu => (radiee ? sansEntree(c, jeu) : fondre([sansEntree(c, jeu), { jeux: [monEntree(store, entreeDe(c, jeu))] }]));
  let voulu = composer(lus);
  const depassee = !radiee && dit !== undefined && entreeDe(voulu, jeu) === entreeDe(lus, jeu) && entreeDe(voulu, jeu)?.['key'] !== datasetKey(store);
  const auDernier = rangs[dernier]!;
  const rienDeLisible = auDernier.latest > 0 && !auDernier.recent && !lus.jeux.length;
  const changer = radiee || (!depassee && (dit ? radieNonDit(memberList(store)!, lireEntree(dit)?.list) : rienDeLisible && radieNonDit(memberList(store)!, undefined))) || (ici && garde.closed === true && garde.rank === dernier);

  /** Ferme un salon avec un trousseau sans jeu : tout s'y efface, et plus rien ne s'y dépose. */
  const fermer = async (rang: number) => {
    continuer();
    await fermerAvec(salonDe(relais, keyringRoom(secret, rang)), (await fermerLe(secret, rang, { jeux: [] })) as never, init, 'L’ancien salon du trousseau se fermera la prochaine fois que la passkey sera donnée.');
  };
  const estFerme = (r: Rang) => r.autres === 0 && r.ouverts.length > 0 && r.ouverts.every((o) => !o.contenu.jeux.length);

  if (radiee && !voulu.jeux.length) {
    if (!estFerme(auDernier)) await fermer(dernier);
    continuer();
    garder(store, gardes(store).filter((g) => g.passkey !== passkey));
    return dire();
  }

  const kidDit = () => {
    const e = lireEntree(entreeDe(voulu, jeu));
    return e && keyFingerprint(e.key);
  };
  /** Un salon où rien n'a jamais été déposé arrêterait la lecture avant ce rang : ceux d'avant se ferment. */
  const fermerLesVides = async (rang: number) => {
    for (let k = 0; k < rang; k++)
      if (!rangs[k]?.latest) {
        await fermer(k);
        rangs[k] = { latest: 1, ouverts: [{ id: 1, envelope: undefined, contenu: { jeux: [] } }], autres: 0, recent: false };
      }
  };
  const deposerAu = async (rang: number): Promise<void> => {
    await fermerLesVides(rang);
    const nom = keyringRoom(secret, rang);
    const envelope = await fermerLe(secret, rang, voulu);
    continuer();
    const { id, generation } = await deposer(salonDe(relais, nom), envelope as never, init);
    continuer();
    retenir(rang, envelope, id, generation, store.now());
  };
  const retenir = (rang: number, envelope: unknown, id: number, generation: string | undefined, at: number) => {
    const kid = kidDit();
    const meme = garde && ici && garde.kid === kid && garde.outdated !== undefined ? { outdated: garde.outdated } : {};
    noter(store, { passkey, relay: relais, rank: rang, room: keyringRoom(secret, rang), envelope, id, ...(generation !== undefined ? { generation } : {}), at, ...(kid ? { kid } : {}), ...meme, below: fermesAvant });
  };

  let rang = dernier + (changer ? 1 : 0);
  const entier = rang === dernier ? auDernier.ouverts.filter((o) => ecrit(o.contenu) === ecrit(voulu)).at(-1) : undefined;
  if (entier) {
    // Un appareil l'a redéposé sans la passkey, à un relais qui avait tout perdu.
    await fermerLesVides(rang);
    continuer();
    // D'un autre appareil, son dépôt a au plus l'âge de sa dernière entrée.
    const memeDepot = ici && garde.id === entier.id && garde.generation === auDernier.generation && garde.rank === rang;
    if (!memeDepot || garde.kid !== kidDit()) retenir(rang, entier.envelope, entier.id, auDernier.generation, memeDepot ? garde.at! : Math.min(store.now(), Math.max(...voulu.jeux.map((e) => e.at))));
  } else
    try {
      await deposerAu(rang);
    } catch (err) {
      const ferme = err instanceof RelayRoomClosed;
      if (rang !== dernier || !(ferme || (err instanceof Error && err.message.startsWith(RELAY_FULL_TEXT)))) throw err;
      await deposerAu(++rang);
    }

  // Les rangs d'avant : ce qui y est arrivé depuis la lecture se reprend, puis ils se ferment.
  for (let k = fermesAvant; k < rang; k++) {
    if (estFerme(rangs[k]!)) continue;
    const tard = await lireLeRang(secret, relais, k, init, rangs[k]!.latest);
    continuer();
    const avec = composer(fondre([voulu, ...tard.ouverts.map((o) => o.contenu)]));
    if (ecrit(avec) !== ecrit(voulu)) {
      voulu = avec;
      await deposerAu(rang);
    }
    await fermer(k);
  }
  continuer();
  if (rang > fermesAvant || perdu) garder(store, gardes(store).map(({ lost, ...g }) => (g.passkey === passkey ? { ...g, below: rang } : { ...g, ...(lost ? { lost } : {}) })));
  return dire();
}

// ── Où il en est ──────────────────────────────────────────────────────────────────────────────

/**
 * Ce qui attend que la passkey soit donnée : `never`, l'instance n'a pas encore mis ce jeu dans son trousseau, ou vérifié qu'il y est ; `key`, la clé a changé ; `relay`, le relais a changé ; `room`, son salon a été fermé, ou le relais a tout perdu ; `passkey`, elle est radiée
 * ici, et y est encore. `sync` : le trousseau en sait plus que cette instance, qui doit d'abord se synchroniser.
 */
export type KeyringWaiting = 'never' | 'key' | 'relay' | 'room' | 'passkey' | 'sync';

/** Où en sont, dans ce jeu, une passkey et son trousseau. */
export interface KeyringStatus {
  /** L'`id` de la passkey dont cela est dit ; absent si l'instance n'en a jamais reçu. */
  passkey?: string;
  /** Est-elle membre du groupe ? */
  member: boolean;
  /** Son trousseau dit-il ce jeu tel qu'il est ici ? */
  upToDate: boolean;
  waiting: KeyringWaiting[];
  /** Le dernier jour où elle fait encore entrer sans être donnée de nouveau, si quelque chose attend et que l'instance le sait. */
  until?: ISODate;
  text: string;
}

const ATTEND: Record<Exclude<KeyringWaiting, 'passkey'>, string> = {
  never: 'cet appareil n’a pas encore vérifié que le relais garde de quoi retrouver ces données',
  key: 'la clé de ces données a changé',
  relay: 'ces données passent par un autre relais',
  room: 'ce que le relais en gardait a été fermé ou perdu',
  sync: 'un autre appareil en sait plus que celui-ci : synchronisez-le d’abord',
};

/** Où en est, dans ce jeu, la passkey qui a donné ce secret, celle de cet `id`, ou la dernière que l'instance a reçue. Ne lit et ne change que ce qui est ici. */
export function keyringStatus(store: LedgerStore, which?: Uint8Array | string): KeyringStatus {
  const passkey = typeof which === 'string' ? which : which ? passkeyIdentity(which, store.datasetId).id : gardes(store).at(-1)?.passkey;
  const list = memberList(store);
  const sort = groupStanding(store);
  const non = (text: string, member = false, waiting: KeyringWaiting[] = []): KeyringStatus => ({ ...(passkey ? { passkey } : {}), member, upToDate: false, waiting, text });
  if (!list || !passkey) return non(list ? 'Aucune passkey donnée sur cet appareil ne fait entrer dans ces données.' : 'Ces données n’ont pas de groupe : aucune passkey n’y fait entrer.');
  const g = gardes(store).find((x) => x.passkey === passkey);
  if (estRadie(list, passkey)) return non('Cette passkey a été radiée du groupe : elle n’y fait plus entrer personne.', false, g?.kid !== undefined ? ['passkey'] : []);
  if (entre(list, passkey)?.kind !== KIND_PASSKEY) return non('Cette passkey n’est pas dans le groupe : elle n’y fait entrer personne.');
  if (sort) return non(sort.text, true);
  const relais = relayAddress(store);
  if (!relais) return non('Ces données ne passent par aucun relais : la passkey n’y fait entrer aucun appareil.', true);
  const kid = keyFingerprint(datasetKey(store)!);
  const attente: KeyringWaiting[] = [];
  if (g?.kid === undefined || g.relay === undefined) attente.push('never');
  else {
    if (g.kid !== kid) attente.push(outdatedKeys(store).includes(g.kid) ? 'key' : 'sync');
    if (sansFin(g.relay) !== sansFin(relais)) attente.push('relay');
    if (g.closed || g.lost) attente.push('room');
  }
  if (!attente.length) return { passkey, member: true, upToDate: true, waiting: [], text: 'Avec cette passkey, un appareil neuf retrouve ces données par le relais. Ce n’est pas une sauvegarde.' };
  const garde = RELAY_RETENTION_DAYS * JOUR_MS;
  // Le salon fermé, ce qu'il gardait est effacé ; la clé changée, il reste l'annonce ; le relais quitté, ce qui y a été déposé.
  const bornes = [...(attente.includes('key') ? [g?.outdated] : []), ...(attente.includes('relay') ? [g?.at] : [])];
  const sait = bornes.length > 0 && !attente.some((a) => a === 'never' || a === 'room' || a === 'sync') && bornes.every((b) => b !== undefined);
  const until = sait ? todayISO(new Date(Math.min(...(bornes as number[])) + garde)) : undefined;
  const jour = until?.split('-').reverse().join('/');
  return {
    passkey, member: true, upToDate: false, waiting: attente, ...(until ? { until } : {}),
    text: `La passkey est à donner de nouveau sur cet appareil : ${attente.map((a) => ATTEND[a as keyof typeof ATTEND]).join(' ; ')}.${jour ? ` D’ici là, elle fait encore entrer un appareil neuf, au plus tard le ${jour}.` : ''}`,
  };
}
