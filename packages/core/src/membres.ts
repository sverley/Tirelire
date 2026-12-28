/**
 * La liste des membres du groupe d'un jeu de données (#932, conception #921) : les entrés, les radiés, et ce que
 * l'instance croit d'un message d'après elle. Elle se tient à côté du fichier (D58), jamais dedans, et voyage dans le
 * champ `appareils` de `demande` et de `lignes`. Rien ne s'échange sans elle (#925, #942).
 *
 * Fondre deux listes donne la même dans n'importe quel ordre : chaque partie d'une ligne est un maximum, un minimum
 * ou une réunion. Rien ne s'y perd pour autant : un `site` que deux membres diraient leur reste écrit chez les deux,
 * et c'est la lecture qui dit duquel il est (`ownerOf`). Les règles sont dans `docs/synchronisation.md`.
 */
import { datasetKey, noKey } from './enveloppe.js';
import { deviceName } from './echange.js';
import { estUnId, estUneSignature, idOfKeys, instanceIdentity, signatureTient, signer, type PasskeyIdentity, type PublicIdentity } from './identite.js';
import { enc } from './chiffrement.js';
import { CLE_AUTEURS_INCONNUS, CLE_MEMBRES, CLE_PASSAGES, CLE_RELAIS_MEMBRES } from './sauvegarde.js';
import { FormatRefused, type LedgerStore } from './store.js';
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
  /** La preuve que `by` l'a fait entrer, sous cette nature et à cette heure (#923) : sa signature. Qui commence le groupe n'en a pas. */
  admission?: string;
}

/** Ce qu'une liste garde d'une entrée pour la prouver : assez pour remonter de proche en proche à qui l'on connaît, et aucun nom (#923). */
export type Admission = Pick<Member, 'sign' | 'seal' | 'kind' | 'at' | 'by' | 'admission'>;

/** Un radié : il l'emporte toujours sur un entré. */
export interface RemovedMember {
  id: string;
  at: number;
  by: string;
  /** Son entrée d'avant : ceux qu'il a fait entrer se prouvent par elle, et c'est à lui que l'annonce dit qui l'a radié (#923). */
  was?: PastEntry;
}

/** L'entrée d'un radié : de quoi la prouver et, pour reconnaître encore ce qu'il a écrit (#924), son nom et ses `site`. L'annonce ne porte pas ces derniers. */
export type PastEntry = Admission & Partial<Pick<Member, 'site' | 'name' | 'updated' | 'left'>>;

/** La liste, telle qu'elle se garde et voyage ; dans l'ordre des `id`. */
export interface MemberList {
  members: Member[];
  removed: RemovedMember[];
  /**
   * Les assistants qui ne sont plus entrés sans avoir été radiés : une annonce ou un accueil ne les portait pas (#923). Ils ne sont plus du groupe ; ce qu'ils ont écrit
   * se reconnaît encore (#924). Absent s'il n'y en a pas.
   */
  former?: Member[];
}

export const KIND_DEVICE = 'appareil';
export const KIND_ASSISTANT = 'assistant';
export const KIND_PASSKEY = 'passkey';

/** Les natures qui écrivent. Toute autre se tient dans la liste, et ce qu'elle signe ne se lit pas. */
const ECRIVENT = [KIND_DEVICE, KIND_ASSISTANT];

/** Le nom d'un membre ou d'un demandeur, ou ce qui en tient lieu. */
export const memberName = (name: string | undefined, kind: string = KIND_DEVICE): string => name || (kind === KIND_ASSISTANT ? 'un LLM sans nom' : kind === KIND_PASSKEY ? 'une passkey sans nom' : 'un appareil sans nom');

// ── Lire une liste ────────────────────────────────────────────────────────────────────────────

type Objet = Record<string, unknown>;
const estUnObjet = (v: unknown): v is Objet => !!v && typeof v === 'object' && !Array.isArray(v);
const estUnTexte = (v: unknown): v is string => typeof v === 'string' && v !== '';
const estUneHeure = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
/** Le premier écart non nul de plusieurs comparaisons, de la plus importante à la moindre. */
const dans = (...ecarts: number[]) => ecarts.find((e) => e !== 0) ?? 0;

/** La même valeur, les champs de chaque objet dans l'ordre alphabétique : deux valeurs égales s'écrivent de même. */
export function rangee(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(rangee);
  if (!estUnObjet(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, rangee(v[k])]));
}

const CHAMPS_ENTRE = ['id', 'site', 'sign', 'seal', 'name', 'kind', 'at', 'by', 'updated', 'left', 'admission'];
const CHAMPS_RADIE = ['id', 'at', 'by', 'was'];
const CHAMPS_LISTE = ['members', 'removed', 'former'];

/** Ce que porte un objet au-delà des champs que cette version connaît. */
const inconnus = (v: object, connus: readonly string[]): Objet => rangee(Object.fromEntries(Object.entries(v).filter(([k]) => !connus.includes(k)))) as Objet;

/** Départage deux lignes sur leurs champs inconnus : celle qui en porte le plus, puis l'ordre de leur écriture. */
function parLInconnu(a: object, b: object, connus: readonly string[]): number {
  const [x, y] = [inconnus(a, connus), inconnus(b, connus)];
  return dans(Object.keys(x).length - Object.keys(y).length, compare(JSON.stringify(x), JSON.stringify(y)));
}

function lireEntre(v: unknown): Member | undefined {
  if (!estUnObjet(v)) return undefined;
  const { id, site, sign, seal, name, kind, at, by, updated, left = [], admission } = v;
  const lisible =
    estUnId(id) && idOfKeys(sign, seal) === id && typeof name === 'string' && estUnTexte(kind) && estUneHeure(at) && estUneHeure(updated) && estUnTexte(by) &&
    (site === undefined ? !ECRIVENT.includes(kind) : estUnTexte(site)) && Array.isArray(left) && left.every(estUnTexte);
  if (!lisible) return undefined;
  const quittes = [...new Set(left as string[])].filter((s) => s !== site).sort();
  return {
    id, ...(site !== undefined ? { site: site as string } : {}), sign: sign as string, seal: seal as string, name, kind, at, by, updated, ...(quittes.length ? { left: quittes } : {}), ...(estUneSignature(admission) ? { admission } : {}),
    ...inconnus(v, CHAMPS_ENTRE),
  };
}

/** Ce qu'une entrée porte de sa preuve. */
const admissionDe = ({ sign, seal, kind, at, by, admission }: Admission): Admission => ({ sign, seal, kind, at, by, ...(admission !== undefined ? { admission } : {}) });

function lireAdmission(v: unknown, id: string): Admission | undefined {
  if (!estUnObjet(v)) return undefined;
  const { sign, seal, kind, at, by, admission } = v;
  if (idOfKeys(sign, seal) !== id || !estUnTexte(kind) || !estUneHeure(at) || !estUnTexte(by)) return undefined;
  return admissionDe({ sign: sign as string, seal: seal as string, kind, at, by, ...(estUneSignature(admission) ? { admission } : {}) });
}

/** Ce qui reste d'un entré quand il est radié. */
const passe = ({ site, name, updated, left, ...m }: PastEntry): PastEntry => ({
  ...admissionDe(m),
  ...(site !== undefined ? { site } : {}), ...(name !== undefined ? { name } : {}), ...(updated !== undefined ? { updated } : {}), ...(left?.length ? { left } : {}),
});

function lirePasse(v: unknown, id: string): PastEntry | undefined {
  const admission = lireAdmission(v, id);
  if (!admission) return undefined;
  const { site, name, updated, left } = v as Objet;
  if (!estUneHeure(updated) || typeof name !== 'string') return admission;
  const quittes = Array.isArray(left) ? [...new Set(left.filter(estUnTexte))].filter((s) => s !== site).sort() : [];
  return passe({ ...admission, ...(estUnTexte(site) ? { site } : {}), name, updated, left: quittes });
}

function lireRadie(v: unknown): RemovedMember | undefined {
  if (!estUnObjet(v)) return undefined;
  const { id, at, by } = v;
  if (!estUnId(id) || !estUneHeure(at) || !estUnTexte(by)) return undefined;
  const was = lirePasse(v['was'], id);
  return { id, at, by, ...(was ? { was } : {}), ...inconnus(v, CHAMPS_RADIE) };
}

/** La liste que porte cette valeur. Une entrée illisible, ou dont l'`id` ne vient pas de ses clés, s'écarte ; le reste se lit. */
export function readMemberList(v: unknown): MemberList {
  if (!estUnObjet(v)) return { members: [], removed: [] };
  const lire = <T>(liste: unknown, un: (e: unknown) => T | undefined) => (Array.isArray(liste) ? liste.flatMap((e) => un(e) ?? []) : []);
  return fondre(lire(v['members'], lireEntre), lire(v['removed'], lireRadie), lire(v['former'], lireEntre), [inconnus(v, CHAMPS_LISTE)]);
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

/** De deux entrées du même membre, la plus ancienne ; un assistant si l'une des deux l'a dit assistant. À égalité, celle qui porte sa preuve, puis un ordre fixe. */
function fondreAdmissions(a: Admission, b: Admission): Admission {
  const entree = dans(a.at - b.at, compare(a.by, b.by), compare(a.kind, b.kind), -compare(a.admission ?? '', b.admission ?? '')) <= 0 ? a : b;
  return admissionDe({ ...entree, kind: [a.kind, b.kind].includes(KIND_ASSISTANT) ? KIND_ASSISTANT : entree.kind });
}

function fondreEntres(a: Member, b: Member): Member {
  const { left: _left, admission: _admission, ...ligne } = derniere(a, b);
  return lireEntre({ ...ligne, ...fondreAdmissions(a, b), left: sitesDe(a).concat(sitesDe(b)) })!;
}

/** De deux entrées passées du même membre, ce que donnerait `fondreEntres`. */
function fondrePasses(a: PastEntry, b: PastEntry): PastEntry {
  const ligne = (p: PastEntry) => ({ ...p, name: p.name ?? '', updated: p.updated ?? -1 }) as Member;
  const { site, name, updated } = derniere(ligne(a), ligne(b));
  const left = [...new Set([...sitesDe(a), ...sitesDe(b)])].filter((s) => s !== site).sort();
  return passe({ ...fondreAdmissions(a, b), ...(site !== undefined ? { site } : {}), ...(updated >= 0 ? { name, updated } : {}), left });
}

/** Du même radié, la radiation la plus ancienne ; et de ce que l'on sait de son entrée, ce que donnerait `fondreEntres`. */
function fondreRadies(a: RemovedMember, b: RemovedMember): RemovedMember {
  const radiation = dans(a.at - b.at, compare(a.by, b.by), parLInconnu(b, a, CHAMPS_RADIE)) <= 0 ? a : b;
  const was = a.was && b.was ? fondrePasses(a.was, b.was) : (a.was ?? b.was);
  return avecEntree(radiation, was);
}

/** Cette radiation, avec ce que l'on sait de l'entrée qu'elle défait. */
const avecEntree = (r: RemovedMember, was: PastEntry | undefined): RemovedMember => ({ id: r.id, at: r.at, by: r.by, ...(was ? { was } : {}), ...inconnus(r, CHAMPS_RADIE) });

function fondre(entres: Member[], radies: RemovedMember[], sortis: Member[], autres: Objet[]): MemberList {
  const removed = new Map<string, RemovedMember>();
  for (const r of radies) removed.set(r.id, removed.has(r.id) ? fondreRadies(removed.get(r.id)!, r) : r);
  const members = new Map<string, Member>();
  for (const m of entres) if (!removed.has(m.id)) members.set(m.id, members.has(m.id) ? fondreEntres(members.get(m.id)!, m) : m);
  // Ce que l'on sait d'un radié ou d'un entré vient de tout ce qu'en disent les deux listes (#924).
  for (const m of [...entres, ...sortis]) {
    const r = removed.get(m.id);
    if (r) removed.set(m.id, avecEntree(r, r.was ? fondrePasses(r.was, passe(m)) : passe(m)));
  }
  const former = new Map<string, Member>();
  for (const m of sortis) {
    if (removed.has(m.id) || m.kind !== KIND_ASSISTANT) continue;
    const ou = members.has(m.id) ? members : former;
    ou.set(m.id, ou.has(m.id) ? fondreEntres(ou.get(m.id)!, m) : m);
  }
  const parId = (a: { id: string }, b: { id: string }) => compare(a.id, b.id);
  const inconnu: Objet = {};
  for (const [k, v] of autres.flatMap((o) => Object.entries(o))) if (!Object.hasOwn(inconnu, k) || compare(JSON.stringify(inconnu[k]), JSON.stringify(v)) < 0) inconnu[k] = v;
  return { members: [...members.values()].sort(parId), removed: [...removed.values()].sort(parId), ...(former.size ? { former: [...former.values()].sort(parId) } : {}), ...(rangee(inconnu) as Objet) };
}

/** Deux listes n'en font qu'une, la même quels que soient l'ordre, les regroupements et les répétitions. */
export function mergeMemberLists(a: MemberList, b: MemberList): MemberList {
  return fondre([...a.members, ...b.members], [...a.removed, ...b.removed], [...(a.former ?? []), ...(b.former ?? [])], [inconnus(a, CHAMPS_LISTE), inconnus(b, CHAMPS_LISTE)]);
}

/** Tous les `site` d'un membre, quittés compris. */
const sitesDe = (m: Pick<Member, 'site' | 'left'>): string[] => [...(m.site !== undefined ? [m.site] : []), ...(m.left ?? [])];

/** Le membre à qui est ce `site` : de ceux qui le disent leur, le plus ancien entré, puis le plus petit `id`. */
export function ownerOf(list: MemberList, site: string): Member | undefined {
  return list.members.filter((m) => sitesDe(m).includes(site)).sort((a, b) => dans(a.at - b.at, compare(a.id, b.id)))[0];
}

/** À qui est une horloge (#924) : un membre, encore là, radié ou que la liste ne porte plus. */
export interface ClockOwner {
  id: string;
  name: string;
  kind: string;
  at: number;
  status: 'entered' | 'removed' | 'former';
}

/**
 * À qui est l'horloge de chaque `site`, radiés compris : au plus ancien entré de ceux qui le disent leur, puis au plus petit `id`. Rien pour une
 * instance que la liste ne connaît pas, d'avant le groupe par exemple.
 */
export function clockOwners(list: MemberList | undefined): (site: string) => ClockOwner | undefined {
  const a = new Map<string, ClockOwner>();
  const dire = (m: PastEntry & { id: string }, status: ClockOwner['status']) => {
    for (const s of sitesDe(m)) {
      const tenu = a.get(s);
      if (!tenu || dans(m.at - tenu.at, compare(m.id, tenu.id)) < 0) a.set(s, { id: m.id, name: m.name ?? '', kind: m.kind, at: m.at, status });
    }
  };
  for (const m of list?.members ?? []) dire(m, 'entered');
  for (const r of list?.removed ?? []) if (r.was) dire({ id: r.id, ...r.was }, 'removed');
  for (const m of list?.former ?? []) dire(m, 'former');
  return (site) => a.get(site);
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

/** L'instance tient-elle une liste ? Sans elle, elle n'échange rien. */
export const holdsMemberList = (store: LedgerStore): boolean => store.getLocal(CLE_MEMBRES) !== undefined;

/** Retient cette liste. Si un auteur dont un dépôt avait été passé est maintenant connu, ce qu'il portait se demande de nouveau. */
function garder(store: LedgerStore, list: MemberList): void {
  const avant = memberList(store);
  store.setLocal(CLE_MEMBRES, JSON.stringify(list));
  const passes = passedAuthors(store);
  const connus = passes.filter((p) => estConnu(list, p));
  const restent = passes.filter((p) => !connus.includes(p) && !estRadie(list, p.by));
  if (restent.length < passes.length) store.setLocal(CLE_AUTEURS_INCONNUS, restent.length ? JSON.stringify(restent) : undefined);
  // Une passkey que l'instance vient de connaître a pu faire entrer l'un des autres : qui en a gardé la preuve répondra (#944).
  const passkeyNeuve = restent.length > 0 && list.members.some((m) => m.kind === KIND_PASSKEY && !(avant && entre(avant, m.id)));
  if (connus.length || passkeyNeuve) askAgain(store);
}

/**
 * Fond dans la liste de l'instance celle qu'un `appareil` lui a envoyée. Rend vrai si un entré de l'une est radié dans l'autre : il tient
 * la clé du jeu, qui doit changer dans le même trait (#923, `radier.ts`).
 */
export function learnMembers(store: LedgerStore, list: MemberList): boolean {
  const avant = memberList(store) ?? readMemberList(undefined);
  garder(store, mergeMemberLists(avant, list));
  return removedAmong(avant, list) || removedAmong(list, avant);
}

/** Un entré de `list` est-il radié dans l'autre ? */
export const removedAmong = (list: MemberList, other: MemberList): boolean => list.members.some((m) => estRadie(other, m.id));

/**
 * La liste telle que l'instance l'annonce : si son `site` ou son nom a changé, sa ligne est récrite. Seul un `appareil`
 * récrit la sienne : personne ne lirait celle d'un autre, et les listes ne seraient plus les mêmes.
 */
function aAnnoncer(store: LedgerStore, name: string | undefined): MemberList {
  const list = memberList(store)!;
  const moi = entre(list, instanceIdentity(store).id);
  if (moi?.kind !== KIND_DEVICE) return list;
  const nom = deviceName(store) ?? (name?.trim() || moi.name);
  if (moi.site === store.siteId && moi.name === nom) return list;
  return mergeMemberLists(list, { members: [{ ...moi, site: store.siteId, name: nom, left: sitesDe(moi), updated: Math.max(store.now(), moi.updated + 1) }].flatMap((m) => lireEntre(m) ?? []), removed: [] });
}

/** Ce que `demande` et `lignes` portent de la liste : la ligne de l'instance y est à jour, et retenue. */
export function membersField(store: LedgerStore, name: string | undefined): { appareils: MemberList } {
  const list = aAnnoncer(store, name);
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

/** L'instance tient désormais cette liste, à la place de la sienne (#933). Un assistant de la sienne que celle-ci ignore n'est plus du groupe, mais se reconnaît encore (#924). */
export function replaceMembers(store: LedgerStore, list: MemberList): void {
  const avant = memberList(store);
  const assistants = [...(avant?.members ?? []), ...(avant?.former ?? [])].filter((m) => m.kind === KIND_ASSISTANT);
  garder(store, mergeMemberLists(list, { members: [], removed: [], former: assistants }));
}

/** L'instance est-elle un `appareil` du groupe qu'elle tient ? Lui seul invite, approuve et refuse. */
export function isTrustedDevice(store: LedgerStore): boolean {
  const list = memberList(store);
  return !!list && entre(list, instanceIdentity(store).id)?.kind === KIND_DEVICE;
}

/** Les `site` de l'instance si elle est, dans son groupe, un assistant ; rien pour un appareil, ou sans groupe (#924). */
export function assistantSites(store: LedgerStore): ReadonlySet<string> | undefined {
  const list = memberList(store);
  const moi = list && entre(list, instanceIdentity(store).id);
  return moi?.kind === KIND_ASSISTANT ? new Set([store.siteId, ...sitesDe(moi)]) : undefined;
}

/** L'instance est-elle le seul `appareil` de son groupe (#924) ? Seuls des assistants peuvent alors lui répondre. */
export function onlyDevice(store: LedgerStore): boolean {
  const list = memberList(store);
  return !!list && isTrustedDevice(store) && list.members.filter((m) => m.kind === KIND_DEVICE).length === 1;
}

/**
 * Un assistant entre vierge (#924) : ce qu'il aurait écrit avant, à une horloge qui n'est pas la sienne, ferait refuser pour toujours tout ce qu'il écrit ensuite.
 * Refuse, sans rien changer, sauf à qui garde une identité encore entrée, comme après une restauration.
 */
export function refuseAssistantWithData(store: LedgerStore, received: MemberList, id: string, sameKey: boolean): void {
  const la = entre(received, id);
  if (la?.kind !== KIND_ASSISTANT || store.isBlank()) return;
  const ici = entre(memberList(store) ?? readMemberList(undefined), id);
  if (ici && (sameKey || (ici.at === la.at && ici.by === la.by))) return;
  throw new FormatRefused('inconnu', 'Un LLM entre avec un fichier neuf, et celui-ci porte déjà des données : partez d’un fichier neuf, puis demandez une nouvelle invitation. Rien n’a changé.');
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
  const admission = id && signer(store, admissionSignee(store.datasetId, id, kind, now));
  const nouveau = lireEntre({ id, ...(site !== undefined ? { site } : {}), sign, seal, name, kind, at: now, by: moi, admission, updated: Math.max(now, (deja?.updated ?? -1) + 1), ...(deja ? inconnus(deja, CHAMPS_ENTRE) : {}) });
  if (!nouveau) throw new Error('Ce que l’autre appareil dit de lui est incomplet ou abîmé. Rien n’a changé.');
  return store.toutOuRien(() => {
    learnMembers(store, { members: [nouveau], removed: [] });
    return memberList(store)!;
  });
}

/**
 * Fait entrer cette passkey dans la liste de l'instance (#944). Déjà entrée, rien ne change ; radiée, elle ne revient pas. `name` : le nom sous lequel
 * la montrer.
 */
export function addPasskeyMember(store: LedgerStore, { id, sign, seal }: PublicIdentity, name: string): MemberList {
  const list = memberList(store);
  if (list && estRadie(list, id)) throw new Error('Cette passkey a été radiée du groupe : elle n’y revient pas. Une passkey neuve peut y entrer. Rien n’a changé.');
  if (!list || !isTrustedDevice(store)) throw new Error('Seul un appareil de confiance de ce groupe peut y faire entrer une passkey. Rien n’a changé.');
  return entre(list, id)?.kind === KIND_PASSKEY ? list : addMember(store, { sign, seal, name: name.trim(), kind: KIND_PASSKEY });
}

/** L'entrée d'un `appareil` que fait entrer une passkey, et qu'elle signe (#944). */
export function entryByPasskey(passkey: PasskeyIdentity, dataset: string, { id, sign, seal }: PublicIdentity, { site, name, at }: { site: string; name: string; at: number }): Member {
  return lireEntre({ id, site, sign, seal, name, kind: KIND_DEVICE, at, by: passkey.id, updated: at, admission: passkey.signer(admissionSignee(dataset, id, KIND_DEVICE, at)) })!;
}

/** Entre dans un groupe avec la liste que donne qui a approuvé cette instance ; refuse une liste où elle n'est pas. */
export function enterGroup(store: LedgerStore, received: unknown): MemberList {
  if (!datasetKey(store)) throw noKey();
  const moi = instanceIdentity(store).id;
  const list = readMemberList(received);
  if (!entre(list, moi)) throw new Error('Cet appareil n’est pas dans le groupe : faites-le approuver par un appareil de confiance. Rien n’a changé.');
  refuseAssistantWithData(store, list, moi, true);
  return store.toutOuRien(() => {
    learnMembers(store, list);
    return memberList(store)!;
  });
}

// ── Prouver une entrée (#923) ─────────────────────────────────────────────────────────────────

/** Ce que signe qui fait entrer un membre : le jeu, l'`id` du nouveau, sa nature et l'heure, un par ligne. */
const admissionSignee = (dataset: string, id: string, kind: string, at: number) => enc.encode(`tirelire-admission\n1\n${dataset}\n${id}\n${kind}\n${at}`);

/** L'entrée de ce membre, encore là ou radié. */
export const admissionOf = (list: MemberList, id: string): Admission | undefined => entre(list, id) ?? list.removed.find((r) => r.id === id)?.was;

/**
 * Cette entrée prouve-t-elle qu'une passkey de cette liste, encore entrée, a fait entrer cet `appareil` (#944) ? La rend, ou rien. `without` : des passkeys dont
 * on vient d'apprendre la radiation. Un assistant que la liste ne porte plus n'en devient pas un appareil.
 */
export function enteredByPasskey(list: MemberList, dataset: unknown, id: string, entry: unknown, without?: ReadonlySet<string>): Member | undefined {
  if (!list.members.some((m) => m.kind === KIND_PASSKEY) || typeof dataset !== 'string') return undefined;
  const m = lireEntre(entry);
  if (m?.id !== id || m.kind !== KIND_DEVICE || !m.admission || entre(list, id) || estRadie(list, id) || list.former?.some((f) => f.id === id) || without?.has(m.by)) return undefined;
  const par = entre(list, m.by);
  return par?.kind === KIND_PASSKEY && signatureTient(par.sign, m.admission, admissionSignee(dataset, id, m.kind, m.at)) ? m : undefined;
}

/** Les entrées qui mènent d'un membre à qui a commencé le groupe, lui d'abord : chacun a fait entrer le précédent. */
export function admissionChain(list: MemberList, id: string): Admission[] {
  const chaine: Admission[] = [];
  const vus = new Set<string>();
  for (let cur: string = id; !vus.has(cur); ) {
    vus.add(cur);
    const a = admissionOf(list, cur);
    if (!a) break;
    chaine.push(admissionDe(a));
    cur = a.by;
  }
  return chaine;
}

/**
 * La clé de signature de ce membre, s'il est un `appareil` d'après cette liste ; ou, s'il n'y est pas, si ces entrées prouvent qu'il a été admis
 * comme `appareil`, de proche en proche, par un `appareil` que la liste connaît. Une `passkey` peut y avoir fait entrer un `appareil`, et rien d'autre (#944). Rien s'il est
 * radié, si l'un de ceux qui l'ont fait entrer l'est, ou s'il est autre chose.
 */
export function trustedSignKey(list: MemberList, dataset: string, id: string, chain: unknown): string | undefined {
  const par = new Map<string, Admission>();
  for (const v of Array.isArray(chain) ? chain.slice(0, 1000) : []) {
    const lu = estUnObjet(v) && idOfKeys(v['sign'], v['seal']);
    const a = lu ? lireAdmission(v, lu) : undefined;
    if (lu && a) par.set(lu, a);
  }
  const suite: Array<{ id: string; a: Admission }> = [];
  let cur = id;
  let connu = entre(list, cur);
  while (!connu) {
    const a = par.get(cur);
    if (!a || estRadie(list, cur) || !a.admission || suite.some((x) => x.id === cur) || !(a.kind === KIND_DEVICE || (a.kind === KIND_PASSKEY && faitEntrerUnAppareil(suite)))) return undefined;
    suite.push({ id: cur, a });
    cur = a.by;
    connu = entre(list, cur);
  }
  if (!(connu.kind === KIND_DEVICE || (connu.kind === KIND_PASSKEY && faitEntrerUnAppareil(suite)))) return undefined;
  let sign = connu.sign;
  for (const { id: admis, a } of suite.reverse()) {
    if (!signatureTient(sign, a.admission!, admissionSignee(dataset, admis, a.kind, a.at))) return undefined;
    sign = a.sign;
  }
  return sign;
}

/** Le dernier de cette suite, que l'on remonte de l'auteur vers qui l'a fait entrer, est-il un `appareil` ? C'est tout ce qu'une passkey peut faire entrer. */
const faitEntrerUnAppareil = (suite: ReadonlyArray<{ a: Admission }>) => suite.at(-1)?.a.kind === KIND_DEVICE;

/**
 * Qui répond à une demande d'entrer peut-il faire entrer (#924) ? Sa propre liste le dit `appareil`, celle d'ici, s'il y en a une, ne le dit pas assistant, et
 * l'entrée qu'il se donne est celle qu'a signée qui l'a fait entrer : un assistant ne se dit pas appareil avec celle qu'il a reçue.
 */
export function mayAdmit(received: MemberList, mine: MemberList | undefined, dataset: string, id: string): boolean {
  const la = entre(received, id);
  if (la?.kind !== KIND_DEVICE) return false;
  if (mine && (admissionOf(mine, id)?.kind === KIND_ASSISTANT || mine.former?.some((m) => m.id === id))) return false;
  const par = la.by === id ? undefined : admissionOf(received, la.by);
  return !par || (la.admission !== undefined && signatureTient(par.sign, la.admission, admissionSignee(dataset, id, la.kind, la.at)));
}

/** Ce membre est-il entré, de proche en proche, par l'un de ceux-ci ? La remontée s'arrête à qui fait dire vrai `stop`. */
export function enteredThrough(list: MemberList, id: string, through: ReadonlySet<string>, stop: (id: string) => boolean = () => false): boolean {
  const vus = new Set([id]);
  for (let by = admissionOf(list, id)?.by; by !== undefined && !vus.has(by); by = admissionOf(list, by)?.by) {
    if (through.has(by)) return true;
    if (stop(by)) return false;
    vus.add(by);
  }
  return false;
}

/** La radiation de cet entré, par l'instance. */
export function removalOf(store: LedgerStore, m: Member): RemovedMember {
  return { id: m.id, at: store.now(), by: instanceIdentity(store).id, was: passe(m) };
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
 * qu'il porte, si elle se lit ; `through`, la passkey qui l'a fait entrer, si la liste ne le connaissait pas et que son message le prouve (#944) ; `unknown` ; `removed` ; ou `damaged`, il n'est plus tel que son auteur l'a fait.
 */
export type Trust = { status: 'known'; message: unknown; members?: MemberList; through?: string } | { status: 'unknown'; site?: string } | { status: 'removed' } | { status: 'damaged' };

/** `without` : des passkeys radiées, dont l'instance ne croit plus la preuve. */
export function trust(list: MemberList, s: SignedMessage, without?: ReadonlySet<string>): Trust {
  if (estRadie(list, s.by)) return { status: 'removed' };
  const connu = ecrivain(list, s.by);
  const auteur = connu ?? entreeQuIlPorte(list, s, without);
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
  return { status: 'known', message, ...(members ? { members } : {}), ...(connu ? {} : { through: auteur.by }) };
}

/** L'entrée que l'auteur d'un message y porte pour lui-même, si une passkey de cette liste l'a signée. */
function entreeQuIlPorte(list: MemberList, s: SignedMessage, without?: ReadonlySet<string>): Member | undefined {
  // Le message ne se lit que si une passkey peut avoir fait entrer son auteur.
  if (!list.members.some((m) => m.kind === KIND_PASSKEY && !without?.has(m.id) && (s.message.includes(m.id) || s.message.includes('\\u')))) return undefined;
  try {
    const m: unknown = JSON.parse(s.message);
    const membres = estUnObjet(m) && estUnObjet(m['appareils']) ? m['appareils']['members'] : undefined;
    const entree: unknown = Array.isArray(membres) ? membres.find((x) => estUnObjet(x) && x['id'] === s.by) : undefined;
    return estUnObjet(m) ? enteredByPasskey(list, m['dataset'], s.by, entree, without) : undefined;
  } catch {
    return undefined;
  }
}

// ── Le dernier passage connu (#941) ───────────────────────────────────────────────────────────

/** Le passage gardé d'un membre, en millisecondes ; `ahead` : l'heure de son message, quand elle dépassait celle d'ici. */
interface Seen {
  at: number;
  ahead?: number;
}

function passages(store: LedgerStore): Record<string, Seen> {
  try {
    const v: unknown = JSON.parse(store.getLocal(CLE_PASSAGES) ?? '');
    return estUnObjet(v) ? (Object.fromEntries(Object.entries(v).filter(([, p]) => estUnObjet(p) && estUneHeure(p['at']))) as unknown as Record<string, Seen>) : {};
  } catch {
    return {};
  }
}

/**
 * Retient l'heure d'envoi de ce message, lu de ce membre et dont la signature tient : son passage est la plus tardive, jamais après
 * l'heure d'ici. Une heure en avance vaut l'heure de sa lecture ; le même message, ou un d'avant lui, relu plus tard, ne l'avance pas.
 */
export function noteSeen(store: LedgerStore, id: string | undefined, message: unknown): void {
  const sentAt = estUnObjet(message) ? message['sentAt'] : undefined;
  const envoi = typeof sentAt === 'string' ? Date.parse(sentAt) : NaN;
  if (id === undefined || !estUneHeure(envoi) || new Date(envoi).toISOString() !== sentAt || !holdsMemberList(store) || id === instanceIdentity(store).id) return;
  const tous = passages(store);
  const connu = tous[id];
  const now = store.now();
  if (connu?.ahead !== undefined && (envoi === connu.ahead || (envoi > now && envoi < connu.ahead))) return;
  const at = Math.max(connu?.at ?? 0, Math.min(envoi, now));
  const ahead = Math.max(connu?.ahead ?? 0, envoi > now ? envoi : 0);
  store.setLocal(CLE_PASSAGES, JSON.stringify({ ...tous, [id]: { at, ...(ahead ? { ahead } : {}) } }));
}

/** Le dernier passage connu de ce membre, en millisecondes, jamais après l'heure d'ici ; rien si cette instance n'a jamais lu de message de lui. */
export function lastSeen(store: LedgerStore, id: string): number | undefined {
  const p = Object.hasOwn(passages(store), id) ? passages(store)[id] : undefined;
  return p && Math.min(p.at, store.now());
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
