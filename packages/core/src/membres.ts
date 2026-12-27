/**
 * La liste des membres du groupe d'un jeu de données (#932, conception #921) : les entrés, les radiés, et ce que
 * l'instance croit d'un message d'après elle. Elle se tient à côté du fichier (D58), jamais dedans, et voyage dans le
 * champ `appareils` de `demande` et de `lignes`. Une instance qui en tient une échange en `v: 2` (`enveloppe.ts`),
 * et seulement ainsi ; sans liste, rien ne change. L'application et la ligne de commande n'en commencent aucune
 * avant #925.
 *
 * Fondre deux listes donne la même dans n'importe quel ordre : chaque partie d'une ligne est un maximum, un minimum
 * ou une réunion. Rien ne s'y perd pour autant : un `site` que deux membres diraient leur reste écrit chez les deux,
 * et c'est la lecture qui dit duquel il est (`ownerOf`). Les règles sont dans `docs/synchronisation.md`.
 */
import { datasetKey, noKey } from './enveloppe.js';
import { deviceName } from './echange.js';
import { estUnId, idOfKeys, instanceIdentity, signatureTient } from './identite.js';
import { CLE_AUTEURS_INCONNUS, CLE_MEMBRES, CLE_RELAIS_MEMBRES } from './sauvegarde.js';
import type { LedgerStore } from './store.js';
import { askAgain } from './sync.js';

/** Un entré. Une nature et un champ inconnus de cette version se gardent et repartent tels quels (D100). */
export interface Member {
  /** L'empreinte de ses deux clés publiques. */
  id: string;
  /** L'instance dont l'horloge date ce qu'il écrit ; une passkey n'en a pas. */
  site?: string;
  /** Sa clé publique de signature, et celle pour recevoir. */
  sign: string;
  seal: string;
  name: string;
  /** `appareil`, `assistant` ou `passkey` ; ou ce qu'une version plus récente y a mis. */
  kind: string;
  /** Quand il est entré, en millisecondes, et l'`id` de qui l'a fait entrer. */
  at: number;
  by: string;
  /** Quand il a écrit cette ligne, en millisecondes : plus que la fois d'avant, même si l'heure de l'appareil recule. */
  updated: number;
  /** Les `site` qu'il a quittés, dans l'ordre alphabétique. */
  left?: string[];
}

/** Un radié : il l'emporte toujours sur un entré. */
export interface RemovedMember {
  id: string;
  at: number;
  by: string;
}

/** La liste, telle qu'elle se garde et voyage ; dans l'ordre des `id`. */
export interface MemberList {
  members: Member[];
  removed: RemovedMember[];
}

export const KIND_DEVICE = 'appareil';
export const KIND_ASSISTANT = 'assistant';
export const KIND_PASSKEY = 'passkey';

/** Les natures qui écrivent. Toute autre se tient dans la liste, et ce qu'elle signe ne se lit pas. */
const ECRIVENT = [KIND_DEVICE, KIND_ASSISTANT];

// ── Lire une liste ────────────────────────────────────────────────────────────────────────────

type Objet = Record<string, unknown>;
const estUnObjet = (v: unknown): v is Objet => !!v && typeof v === 'object' && !Array.isArray(v);
const estUnTexte = (v: unknown): v is string => typeof v === 'string' && v !== '';
const estUneHeure = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
/** Le premier écart non nul de plusieurs comparaisons, de la plus importante à la moindre. */
const dans = (...ecarts: number[]) => ecarts.find((e) => e !== 0) ?? 0;

/** La même valeur, les champs de chaque objet dans l'ordre alphabétique : deux valeurs égales s'écrivent de même. */
function rangee(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(rangee);
  if (!estUnObjet(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, rangee(v[k])]));
}

const CHAMPS_ENTRE = ['id', 'site', 'sign', 'seal', 'name', 'kind', 'at', 'by', 'updated', 'left'];
const CHAMPS_RADIE = ['id', 'at', 'by'];
const CHAMPS_LISTE = ['members', 'removed'];

/** Ce que porte un objet au-delà des champs que cette version connaît. */
const inconnus = (v: object, connus: readonly string[]): Objet => rangee(Object.fromEntries(Object.entries(v).filter(([k]) => !connus.includes(k)))) as Objet;

/** Départage deux lignes sur leurs champs inconnus : celle qui en porte le plus, puis l'ordre de leur écriture. */
function parLInconnu(a: object, b: object, connus: readonly string[]): number {
  const [x, y] = [inconnus(a, connus), inconnus(b, connus)];
  return dans(Object.keys(x).length - Object.keys(y).length, compare(JSON.stringify(x), JSON.stringify(y)));
}

function lireEntre(v: unknown): Member | undefined {
  if (!estUnObjet(v)) return undefined;
  const { id, site, sign, seal, name, kind, at, by, updated, left = [] } = v;
  const lisible =
    estUnId(id) && idOfKeys(sign, seal) === id && typeof name === 'string' && estUnTexte(kind) && estUneHeure(at) && estUneHeure(updated) && estUnTexte(by) &&
    (site === undefined ? !ECRIVENT.includes(kind) : estUnTexte(site)) && Array.isArray(left) && left.every(estUnTexte);
  if (!lisible) return undefined;
  const quittes = [...new Set(left as string[])].filter((s) => s !== site).sort();
  return {
    id, ...(site !== undefined ? { site: site as string } : {}), sign: sign as string, seal: seal as string, name, kind, at, by, updated, ...(quittes.length ? { left: quittes } : {}),
    ...inconnus(v, CHAMPS_ENTRE),
  };
}

function lireRadie(v: unknown): RemovedMember | undefined {
  if (!estUnObjet(v)) return undefined;
  const { id, at, by } = v;
  return estUnId(id) && estUneHeure(at) && estUnTexte(by) ? { id, at, by, ...inconnus(v, CHAMPS_RADIE) } : undefined;
}

/** La liste que porte cette valeur. Une entrée illisible, ou dont l'`id` ne vient pas de ses clés, s'écarte ; le reste se lit. */
export function readMemberList(v: unknown): MemberList {
  if (!estUnObjet(v)) return { members: [], removed: [] };
  const lire = <T>(liste: unknown, un: (e: unknown) => T | undefined) => (Array.isArray(liste) ? liste.flatMap((e) => un(e) ?? []) : []);
  return fondre(lire(v['members'], lireEntre), lire(v['removed'], lireRadie), [inconnus(v, CHAMPS_LISTE)]);
}

// ── Fondre ────────────────────────────────────────────────────────────────────────────────────

/** Des deux lignes d'un même membre, celle qui donne le `site`, le nom et ce qui est inconnu : la dernière écrite ; à égalité, un ordre fixe. */
function derniere(a: Member, b: Member): Member {
  const ecart = dans(
    Number(a.site !== undefined) - Number(b.site !== undefined), a.updated - b.updated,
    compare(a.site ?? '', b.site ?? ''), compare(a.name, b.name), parLInconnu(a, b, CHAMPS_ENTRE),
  );
  return ecart < 0 ? b : a;
}

function fondreEntres(a: Member, b: Member): Member {
  const ligne = derniere(a, b);
  const entree = dans(a.at - b.at, compare(a.by, b.by), compare(a.kind, b.kind)) <= 0 ? a : b;
  const kind = [a.kind, b.kind].includes(KIND_ASSISTANT) ? KIND_ASSISTANT : entree.kind;
  const { left: _left, ...reste } = ligne;
  return lireEntre({ ...reste, kind, at: entree.at, by: entree.by, left: sitesDe(a).concat(sitesDe(b)) })!;
}

/** Du même radié, la radiation la plus ancienne. */
const fondreRadies = (a: RemovedMember, b: RemovedMember) => (dans(a.at - b.at, compare(a.by, b.by), parLInconnu(b, a, CHAMPS_RADIE)) <= 0 ? a : b);

function fondre(entres: Member[], radies: RemovedMember[], autres: Objet[]): MemberList {
  const removed = new Map<string, RemovedMember>();
  for (const r of radies) removed.set(r.id, removed.has(r.id) ? fondreRadies(removed.get(r.id)!, r) : r);
  const members = new Map<string, Member>();
  for (const m of entres) if (!removed.has(m.id)) members.set(m.id, members.has(m.id) ? fondreEntres(members.get(m.id)!, m) : m);
  const parId = (a: { id: string }, b: { id: string }) => compare(a.id, b.id);
  const inconnu: Objet = {};
  for (const [k, v] of autres.flatMap((o) => Object.entries(o))) if (!Object.hasOwn(inconnu, k) || compare(JSON.stringify(inconnu[k]), JSON.stringify(v)) < 0) inconnu[k] = v;
  return { members: [...members.values()].sort(parId), removed: [...removed.values()].sort(parId), ...(rangee(inconnu) as Objet) };
}

/** Deux listes n'en font qu'une, la même quels que soient l'ordre, les regroupements et les répétitions. */
export function mergeMemberLists(a: MemberList, b: MemberList): MemberList {
  return fondre([...a.members, ...b.members], [...a.removed, ...b.removed], [inconnus(a, CHAMPS_LISTE), inconnus(b, CHAMPS_LISTE)]);
}

/** Tous les `site` d'un membre, quittés compris. */
const sitesDe = (m: Member): string[] => [...(m.site !== undefined ? [m.site] : []), ...(m.left ?? [])];

/** Le membre à qui est ce `site` : de ceux qui le disent leur, le plus ancien entré, puis le plus petit `id`. */
export function ownerOf(list: MemberList, site: string): Member | undefined {
  return list.members.filter((m) => sitesDe(m).includes(site)).sort((a, b) => dans(a.at - b.at, compare(a.id, b.id)))[0];
}

/** Cet `id` est-il radié ? */
export const estRadie = (list: MemberList, id: string) => list.removed.some((r) => r.id === id);
/** L'entré qui a cet `id`, s'il y en a un. */
export const entre = (list: MemberList, id: string) => list.members.find((m) => m.id === id);
/** Ce membre écrit-il dans le jeu ? */
export const ecrivain = (list: MemberList, id: string): Member | undefined => {
  const m = entre(list, id);
  return m && ECRIVENT.includes(m.kind) ? m : undefined;
};

// ── La liste que tient l'instance ─────────────────────────────────────────────────────────────

/** La liste que l'instance tient pour son jeu ; rien si elle n'en a pas. Gardée mais illisible, elle est vide : personne n'est connu. */
export function memberList(store: LedgerStore): MemberList | undefined {
  const garde = store.getLocal(CLE_MEMBRES);
  return garde === undefined ? undefined : lireTexte(garde);
}

function lireTexte(texte: string | undefined): MemberList {
  try {
    return readMemberList(JSON.parse(texte ?? ''));
  } catch {
    return readMemberList(undefined);
  }
}

/** L'instance tient-elle une liste ? Elle échange alors en `v: 2`, et seulement ainsi. */
export const holdsMemberList = (store: LedgerStore): boolean => store.getLocal(CLE_MEMBRES) !== undefined;

/** Retient cette liste. Si un auteur dont un dépôt avait été passé est maintenant connu, ce qu'il portait se demande de nouveau. */
function garder(store: LedgerStore, list: MemberList): void {
  store.setLocal(CLE_MEMBRES, JSON.stringify(list));
  const passes = passedAuthors(store);
  const connus = passes.filter((p) => estConnu(list, p));
  const restent = passes.filter((p) => !connus.includes(p) && !estRadie(list, p.by));
  if (restent.length < passes.length) store.setLocal(CLE_AUTEURS_INCONNUS, restent.length ? JSON.stringify(restent) : undefined);
  if (connus.length) askAgain(store);
}

/** Fond dans la liste de l'instance celle qu'un `appareil` lui a envoyée. */
export function learnMembers(store: LedgerStore, list: MemberList): void {
  garder(store, mergeMemberLists(memberList(store) ?? readMemberList(undefined), list));
}

/**
 * La liste telle que l'instance l'annonce : si son `site` ou son nom a changé, sa ligne est récrite. Seul un `appareil`
 * récrit la sienne : personne ne lirait celle d'un autre, et les listes ne seraient plus les mêmes.
 */
function aAnnoncer(store: LedgerStore, name: string | undefined): MemberList | undefined {
  const list = memberList(store);
  const moi = list && entre(list, instanceIdentity(store).id);
  if (!list || moi?.kind !== KIND_DEVICE) return list;
  const nom = deviceName(store) ?? (name?.trim() || moi.name);
  if (moi.site === store.siteId && moi.name === nom) return list;
  return mergeMemberLists(list, { members: [{ ...moi, site: store.siteId, name: nom, left: sitesDe(moi), updated: Math.max(store.now(), moi.updated + 1) }].flatMap((m) => lireEntre(m) ?? []), removed: [] });
}

/** Ce que `demande` et `lignes` portent de la liste : rien sans liste. La ligne de l'instance y est à jour, et retenue. */
export function membersField(store: LedgerStore, name: string | undefined): { appareils?: MemberList } {
  const list = aAnnoncer(store, name);
  if (!list) return {};
  garder(store, list);
  return { appareils: list };
}

// ── Commencer un groupe, y entrer ─────────────────────────────────────────────────────────────

/** Commence le groupe du jeu, sous la clé qu'il a : l'instance y est seule, un `appareil` entré par lui-même. Sans effet si elle tient déjà une liste. */
export function startGroup(store: LedgerStore, name?: string): MemberList {
  if (!datasetKey(store)) throw noKey();
  const tenue = memberList(store);
  if (tenue) return tenue;
  return store.toutOuRien(() => {
    const moi = instanceIdentity(store);
    const now = store.now();
    const list = readMemberList({ members: [{ ...moi, site: store.siteId, name: deviceName(store) ?? name?.trim() ?? '', kind: KIND_DEVICE, at: now, by: moi.id, updated: now }] });
    garder(store, list);
    return list;
  });
}

/** Qui entre : ses clés publiques, son `site`, son nom et sa nature, que choisit qui le fait entrer. */
export interface NewMember {
  sign: string;
  seal: string;
  /** Une passkey n'en a pas. */
  site?: string;
  name: string;
  kind: string;
}

/** L'instance tient désormais cette liste, à la place de la sienne (#933). */
export function replaceMembers(store: LedgerStore, list: MemberList): void {
  garder(store, list);
}

/** L'instance est-elle un `appareil` du groupe qu'elle tient ? Lui seul invite, approuve et refuse. */
export function isTrustedDevice(store: LedgerStore): boolean {
  const list = memberList(store);
  return !!list && entre(list, instanceIdentity(store).id)?.kind === KIND_DEVICE;
}

/**
 * Fait entrer un membre dans le groupe que tient l'instance, qui doit en être un `appareil` ; rend la liste. Déjà
 * entré, il garde son entrée, et prend le `site` et le nom donnés : c'est ainsi qu'un assistant restauré se fait approuver
 * de nouveau. Une identité radiée ne revient pas.
 */
export function addMember(store: LedgerStore, { sign, seal, site, name, kind }: NewMember): MemberList {
  const list = memberList(store);
  const moi = list && instanceIdentity(store).id;
  if (!moi || entre(list, moi)?.kind !== KIND_DEVICE) throw new Error('Seul un appareil de confiance de ce groupe peut y faire entrer un autre appareil. Rien n’a changé.');
  const id = idOfKeys(sign, seal);
  if (id !== undefined && estRadie(list, id)) throw new Error('Cette identité a été radiée du groupe : elle n’y revient pas. L’autre appareil doit en prendre une neuve. Rien n’a changé.');
  const deja = id === undefined ? undefined : entre(list, id);
  if (deja && deja.site === site && deja.name === name && deja.kind === kind) return list;
  const now = store.now();
  const nouveau = lireEntre({ id, ...(site !== undefined ? { site } : {}), sign, seal, name, kind, at: now, by: moi, updated: Math.max(now, (deja?.updated ?? -1) + 1), ...(deja ? inconnus(deja, CHAMPS_ENTRE) : {}) });
  if (!nouveau) throw new Error('Ce que l’autre appareil dit de lui est incomplet ou abîmé. Rien n’a changé.');
  return store.toutOuRien(() => {
    learnMembers(store, { members: [nouveau], removed: [] });
    return memberList(store)!;
  });
}

/** Entre dans un groupe avec la liste que donne qui a approuvé cette instance ; refuse une liste où elle n'est pas. */
export function enterGroup(store: LedgerStore, received: unknown): MemberList {
  if (!datasetKey(store)) throw noKey();
  const moi = instanceIdentity(store).id;
  const list = readMemberList(received);
  if (!entre(list, moi)) throw new Error('Cet appareil n’est pas dans le groupe : faites-le approuver par un appareil de confiance. Rien n’a changé.');
  return store.toutOuRien(() => {
    learnMembers(store, list);
    return memberList(store)!;
  });
}

// ── Ce qu'un message signé vaut ───────────────────────────────────────────────────────────────

/** Le contenu d'une enveloppe `v: 2`, ouverte mais dont l'auteur n'est pas encore jugé. */
export interface SignedMessage {
  /** L'`id` de son auteur, tel qu'il le dit. */
  by: string;
  sig: string;
  /** Le message en JSON : ses octets exacts, en UTF-8, sont ce qui est signé. */
  message: string;
  /** Ce que couvre la signature : l'enveloppe, le `kid`, l'auteur et le message. */
  signed: Uint8Array;
  /** Signature déjà vérifiée : l'`id` dit la clé qui l'a faite, elle ne peut pas changer. */
  checked?: boolean;
}

/**
 * Ce que l'instance croit d'un message : `known`, son auteur est un membre qui écrit, et `members` est la liste
 * qu'il porte, si elle se lit ; `unknown` ; `removed` ; ou `damaged`, il n'est plus tel que son auteur l'a fait.
 */
export type Trust = { status: 'known'; message: unknown; members?: MemberList } | { status: 'unknown'; site?: string } | { status: 'removed' } | { status: 'damaged' };

export function trust(list: MemberList, s: SignedMessage): Trust {
  if (estRadie(list, s.by)) return { status: 'removed' };
  const auteur = ecrivain(list, s.by);
  if (!auteur) return { status: 'unknown' };
  if (!(s.checked ??= signatureTient(auteur.sign, s.sig, s.signed))) return { status: 'damaged' };
  let message: unknown;
  try {
    message = JSON.parse(s.message);
  } catch {
    return { status: 'damaged' };
  }
  const { site, type, appareils } = estUnObjet(message) ? message : ({} as Objet);
  // La liste d'un assistant ne se lit pas ; celle d'un appareil se lit d'abord : elle peut annoncer son `site` neuf.
  const members = auteur.kind === KIND_DEVICE && (type === 'demande' || type === 'lignes') && appareils !== undefined ? readMemberList(appareils) : undefined;
  const lue = members ? mergeMemberLists(list, members) : list;
  if (estRadie(lue, s.by)) return { status: 'removed' };
  // Une réponse de mise en relation ne dit pas de `site`.
  if (typeof site === 'string' && ownerOf(lue, site)?.id !== s.by) return { status: 'unknown', site };
  return { status: 'known', message, ...(members ? { members } : {}) };
}

// ── Au relais ─────────────────────────────────────────────────────────────────────────────────

/** L'auteur inconnu d'un dépôt passé ; `site`, si l'auteur est entré, mais que ce `site` n'est pas à lui. */
export interface PassedAuthor {
  by: string;
  site?: string;
}

const estConnu = (list: MemberList, { by, site }: PassedAuthor) => ecrivain(list, by) !== undefined && (site === undefined || ownerOf(list, site)?.id === by);

/** Les auteurs inconnus dont un dépôt a été passé, tant qu'ils le restent. */
function passedAuthors(store: LedgerStore): PassedAuthor[] {
  try {
    const v: unknown = JSON.parse(store.getLocal(CLE_AUTEURS_INCONNUS) ?? '');
    return Array.isArray(v) ? v.filter((p): p is PassedAuthor => estUnObjet(p) && estUnTexte(p['by'])) : [];
  } catch {
    return [];
  }
}

/** Retient les auteurs de dépôts passés ; rend vrai si l'un d'eux ne l'était pas encore. */
export function notePassedAuthors(store: LedgerStore, authors: PassedAuthor[]): boolean {
  const tous = new Map(passedAuthors(store).map((p) => [JSON.stringify([p.by, p.site]), p]));
  const avant = tous.size;
  for (const { by, site } of authors) tous.set(JSON.stringify([by, site]), { by, ...(site !== undefined ? { site } : {}) });
  if (tous.size === avant) return false;
  store.setLocal(CLE_AUTEURS_INCONNUS, JSON.stringify([...tous.values()]));
  return true;
}

/** Retient qu'un salon porte ces listes : elles y ont été lues d'un `appareil`, ou déposées. */
export function noteRoomMembers(store: LedgerStore, lists: MemberList[]): void {
  if (!lists.length) return;
  store.setLocal(CLE_RELAIS_MEMBRES, JSON.stringify(lists.reduce(mergeMemberLists, lireTexte(store.getLocal(CLE_RELAIS_MEMBRES)))));
}

/**
 * L'instance a-t-elle à dire à un salon un changement de la liste ? `inRoom` : ce qu'elle retient qu'il en porte. Seul un
 * `appareil` le dit : la liste d'un autre ne se lirait pas.
 */
export function membersDue(store: LedgerStore, inRoom: string | undefined, name?: string): boolean {
  const list = aAnnoncer(store, name);
  if (!list || entre(list, instanceIdentity(store).id)?.kind !== KIND_DEVICE) return false;
  const la = lireTexte(inRoom);
  return JSON.stringify(mergeMemberLists(la, list)) !== JSON.stringify(la);
}
