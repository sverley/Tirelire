/**
 * Le groupe d'un jeu tel qu'on le montre et qu'on s'en sert (#941) : la liste des membres et ce qui y attend (`groupView`), ce qu'une
 * synchronisation enverrait, et où (`groupSendings`), l'échange qui fait d'un seul appel tout ce qui attend (`syncGroup`), et ce que chaque
 * geste dit avant et après. Les règles sont dans `membres.ts`, `entree.ts`, `relais-entree.ts` et `radier.ts` ; rien ne s'en décide ici.
 */
import { todayISO } from './dates.js';
import { pendingKeyNotices } from './changer-cle.js';
import { depositsDue } from './depots.js';
import { currentEntryRequest, currentInvitation, repliesToHandOver, type EntryAsking, type EntryRequestView, type InvitationView } from './entree.js';
import { datasetKey, needsNewInvitation, relayRoomAt } from './enveloppe.js';
import { hasIdentity, instanceIdentity } from './identite.js';
import { entre, holdsMemberList, isTrustedDevice, KIND_ASSISTANT, KIND_DEVICE, lastSeen, memberList, type Member, type RemovedMember } from './membres.js';
import type { ISODate } from './model.js';
import { groupStanding, handovers, pendingCuts, type GroupStanding, type PendingCut } from './radier.js';
import { pursueEntryThroughRelay, serveEntryThroughRelay, type EntryProgress, type EntryRelayOptions, type EntryRelayView } from './relais-entree.js';
import { relaySync, type RelayResult } from './relais.js';
import type { LedgerStore } from './store.js';
import type { DataMessage } from './sync.js';
import { decoder, INVITATION_HASH, quelTexte } from './texte-code.js';

// ── La liste ──────────────────────────────────────────────────────────────────────────────────

/** Le nom d'un membre ou d'un demandeur, ou ce qui en tient lieu. */
export const memberName = (name: string | undefined, kind: string = KIND_DEVICE): string => name || (kind === KIND_ASSISTANT ? 'un assistant sans nom' : 'un appareil sans nom');

/** Un membre du groupe, tel que la liste le montre. */
export interface MemberView {
  id: string;
  name: string;
  /** `appareil`, `assistant`, `passkey` ou une nature que cette version ne connaît pas. */
  kind: string;
  /** Est-il cette instance ? */
  here: boolean;
  /** Le jour de son entrée, à l'heure d'ici. */
  enteredOn: ISODate;
  /** A-t-il commencé le groupe ? Sinon, qui l'a fait entrer : son `id`, et son nom s'il est connu. */
  started: boolean;
  enteredBy?: { id: string; name?: string };
  /** L'heure d'envoi du dernier message de lui que cette instance a lu, en millisecondes ; absente si elle n'en a jamais lu, et pour elle-même. */
  lastSeen?: number;
}

/** Une réponse donnée à qui demandait à entrer, et pas encore remise ; `relay` : elle part par lui, à la prochaine synchronisation. */
export interface ReplyDue {
  id: string;
  name: string;
  accepted: boolean;
  relay?: string;
}

/** Tout ce que l'instance sait de son groupe et de ce qui y attend. */
export interface GroupView {
  /** Les membres, le plus ancien entré d'abord ; absent si l'instance ne tient pas de liste. */
  members?: MemberView[];
  invitation?: InvitationView;
  /** La demande d'entrer que fait l'instance. */
  request?: EntryRequestView;
  replies: ReplyDue[];
  cuts: PendingCut[];
  /** Ce qui tient l'instance hors du groupe, et ce qu'elle attend. */
  standing?: GroupStanding;
}

function vueDUnMembre(store: LedgerStore, m: Member, nom: (id: string) => string | undefined, ici: string): MemberView {
  const vu = m.id === ici ? undefined : lastSeen(store, m.id);
  const par = nom(m.by);
  return {
    id: m.id, name: memberName(m.name, m.kind), kind: m.kind, here: m.id === ici, enteredOn: todayISO(new Date(m.at)), started: m.by === m.id,
    ...(m.by === m.id ? {} : { enteredBy: { id: m.by, ...(par ? { name: par } : {}) } }),
    ...(vu !== undefined ? { lastSeen: vu } : {}),
  };
}

/** Le groupe tel qu'il est ici. N'envoie rien ; seul s'oublie, dans l'instance ouverte, ce qui est périmé. */
export function groupView(store: LedgerStore): GroupView {
  const list = memberList(store);
  const ici = list && hasIdentity(store) ? instanceIdentity(store).id : '';
  const passe = (r: RemovedMember | undefined) => r?.was?.name || undefined;
  const nom = (id: string) => (list && (entre(list, id)?.name || passe(list.removed.find((r) => r.id === id)))) || undefined;
  const [invitation, request, standing] = [currentInvitation(store), currentEntryRequest(store), groupStanding(store)];
  return {
    ...(list ? { members: [...list.members].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map((m) => vueDUnMembre(store, m, nom, ici)) } : {}),
    ...(invitation ? { invitation } : {}),
    ...(request ? { request } : {}),
    replies: pendingReplies(store),
    cuts: pendingCuts(store),
    ...(standing ? { standing } : {}),
  };
}

/** Les réponses qui restent à remettre, chacune avec sa voie. */
export const pendingReplies = (store: LedgerStore): ReplyDue[] => repliesToHandOver(store).map(({ to, name, accepted, relay }) => ({ id: to, name: memberName(name), accepted, ...(relay ? { relay } : {}) }));

// ── Ce que chaque geste dit ───────────────────────────────────────────────────────────────────

/** Ce que vaut l'invitation d'un groupe, à dire avec elle. */
export const INVITATION_HARMLESS_TEXT = 'Ce texte ne donne accès à rien par lui-même : qui l’a peut seulement demander à entrer, et rien ne lui est donné sans votre approbation. Il vaut pour une seule entrée, et dix minutes. Il remplace l’invitation d’avant.';

/** Ce qui se dit d'une demande avant d'y répondre. */
export function entryAskingText({ name, number, member, removed }: EntryAsking, kind: string = KIND_DEVICE): string {
  const qui = `« ${memberName(name, kind)} »`;
  if (removed) return `${qui} demande à entrer, mais il a été radié de ce groupe : il ne peut qu’être refusé. Il pourra ensuite demander de nouveau, avec une identité neuve.`;
  return `${qui} demande à entrer ${kind === KIND_ASSISTANT ? 'comme assistant' : 'comme appareil : il lira et modifiera toutes les données, et pourra faire entrer et radier d’autres membres'}${member ? `. Il est déjà membre (${member})` : ''}. N’approuvez que si l’autre appareil montre le même nombre : ${number}. Sinon, refusez : rien ne lui est donné.`;
}

/** Ce que demander à entrer fait et ne fait pas, avant de le faire. `held` : l'instance tient déjà ce jeu. */
export function entryRequestWarning({ host, relay, held }: { host?: string | undefined; relay?: string | undefined; held: boolean }): string {
  const hote = host ? `« ${host} »` : 'l’appareil qui invite';
  return [
    `Cet appareil demandera à entrer dans le groupe ${host ? `de ${hote}` : 'de l’appareil qui invite'}. Il devra être approuvé là-bas : d’ici là, rien ne change ici, ni les données, ni la clé, ni le relais.`,
    held ? 'Il tient déjà ces données : approuvé, il en gardera tout, et les deux appareils échangeront leurs changements.' : 'Il n’a encore aucune donnée : approuvé, il recevra toutes celles du groupe.',
    relay ? `Rien ne part encore : la demande partira par le relais ${relay}, à la synchronisation que vous validerez.` : `Rien ne part : la demande s’écrira dans un fichier, à donner à ${hote}.`,
  ].join(' ');
}

const liste = (noms: readonly string[]) => noms.map((n) => `« ${n} »`).join(', ');

/** Ce que radier ces membres fait et ne reprend pas (#921), avant de le faire. `through` : ceux qu'ils ont fait entrer, et que l'on n'a pas choisis. */
export function removalWarning(removed: ReadonlyArray<{ name: string; kind: string }>, through: ReadonlyArray<{ name: string; kind: string }>): string {
  const noms = (l: ReadonlyArray<{ name: string; kind: string }>) => liste(l.map((m) => memberName(m.name, m.kind)));
  return [
    `Radier ${noms(removed)} : plus rien n’en sera reçu, et plus rien ne lui sera envoyé, par aucune voie. La clé change, et ceux qui restent reçoivent la nouvelle sans rien faire. Ce qu’il a déposé au relais est lu, puis effacé ; ce qu’il n’avait pas envoyé n’entre plus. S’il se synchronise encore, il apprend qu’il est radié, et par qui.`,
    'Radier ne reprend pas les données qu’il a déjà reçues, ni les fichiers et les copies qu’il a, ni ce qu’un assistant, son fournisseur ou la conversation en ont gardé ; ce qu’il a écrit et qui est entré dans les données y reste.',
    through.length ? `Il a fait entrer ${noms(through)}, qui ${through.length > 1 ? 'restent' : 'reste'} dans le groupe : ${through.length > 1 ? 'ils ne sont' : 'il n’est'} pas radié${through.length > 1 ? 's' : ''} avec lui, sauf si vous le demandez aussi.` : 'Il n’a fait entrer personne d’autre qui soit encore dans le groupe.',
  ].join(' ');
}

/** Ce que changer la clé d'un groupe entraîne. */
export const GROUP_KEY_CHANGE_TEXT = 'La clé change sans radier personne. Ceux qui restent n’ont rien à refaire : aucune invitation, aucune approbation ; chacun reçoit la nouvelle clé à sa prochaine synchronisation. Vos données ne changent pas.';

/** Ce qui se fait après une radiation ou un changement de clé : la coupure au relais, ou l'annonce à donner. */
export function cutNextText(store: LedgerStore): string {
  return pendingCuts(store).length
    ? 'Rien n’est encore parti : la prochaine synchronisation prévient les autres, et ferme l’ancien salon au relais.'
    : 'Rien n’est parti. Sans relais, chacun apprend la nouvelle clé à son prochain échange avec un appareil qui la sait, ou par l’annonce que donne celui-ci.';
}

/** Ce texte demande-t-il à passer par l'approbation : une invitation sans clé, ou un autre texte de Tirelire, donné pour elle ? Une invitation qui porte la clé, ou ce qui ne se reconnaît pas, non. */
export function isEntryText(texte: string): boolean {
  const code = decoder(INVITATION_HASH, texte);
  if (!code) return quelTexte(texte) !== undefined;
  return (code.lu as { v?: unknown } | null | undefined)?.v === 2;
}

// ── Synchroniser ──────────────────────────────────────────────────────────────────────────────

/** Ce qui partirait à un relais, et ce qui s'en dit. */
export interface GroupSending {
  relay: string;
  text: string;
}

/** Une demande d'entrer par un relais est-elle à poursuivre, ou une réponse ou une invitation à servir par un relais ? */
export const entryPending = (store: LedgerStore): boolean => !!currentEntryRequest(store)?.relay || pendingReplies(store).some((r) => r.relay) || !!currentInvitation(store)?.relay;

/** L'annonce due à chaque ancien salon d'avant le groupe. */
const keyNoticeSendings = (store: LedgerStore, name?: string): GroupSending[] =>
  pendingKeyNotices(store, name).map(({ relay }) => ({ relay, text: 'L’annonce, chiffrée, que la clé a été remplacée : l’ancien salon s’efface et se ferme avec elle.' }));

/** Ce que l'échange des données avec ce relais enverrait, à chaque adresse : tout ce que fait partir une invitation (`inviteThroughRelay`), et une part de ce qu'une synchronisation envoie. */
export function dataSendings(store: LedgerStore, relay: string, name?: string): GroupSending[] {
  const envois: GroupSending[] = [];
  if (datasetKey(store) && !needsNewInvitation(store)) {
    const { rows, request, members, copies } = depositsDue(store, relayRoomAt(store, relay).url, name);
    const quoi = [
      rows ? `${rows} ligne${rows > 1 ? 's' : ''}` : 'aucune ligne',
      ...(request ? ['une demande aux autres appareils'] : []),
      ...(members ? ['la liste des membres'] : []),
      ...(copies ? ['ce que des assistants ont remplacé'] : []),
    ];
    envois.push({ relay, text: `À déposer aujourd’hui, chiffré : ${quoi.join(', ')}. Des réponses aux demandes des autres appareils, et ce qui aura été reçu d’eux, peuvent s’y ajouter.` });
  } else if (groupStanding(store)?.status === 'waiting') envois.push({ relay, text: `Rien n’y est déposé : la nouvelle clé s’y cherche. ${groupStanding(store)!.text}` });
  envois.push(...keyNoticeSendings(store, name));
  for (const c of pendingCuts(store)) envois.push({ relay: c.relay, text: `L’annonce, chiffrée, de la nouvelle clé : l’ancien salon est lu une dernière fois, s’efface et se ferme avec elle.${c.removed.length ? ` ${liste(c.removed)} n’y lira et n’y déposera plus rien.` : ''}` });
  for (const ou of new Set(handovers(store).map((r) => r.relay))) envois.push({ relay: ou, text: 'La nouvelle clé, chiffrée pour ceux que cet appareil avait fait entrer et qui ne l’ont pas reçue.' });
  return envois;
}

/** Tout ce qu'une synchronisation enverrait aujourd'hui, à chaque adresse, sans rien envoyer ni changer. `relay` : celui des données, s'il y en a un. */
export function groupSendings(store: LedgerStore, relay: string | undefined, name?: string): GroupSending[] {
  const envois: GroupSending[] = [];
  const demande = currentEntryRequest(store);
  if (demande?.relay)
    envois.push({
      relay: demande.relay,
      text: `La demande d’entrer de cet appareil, chiffrée, si elle n’y est pas déjà : elle ne porte aucune de vos données. Si l’on a déjà répondu, la réponse se lit ; approuvé, cet appareil y échange ses données dans le même appel, ce qu’il a écrit de son côté compris.`,
    });
  if (relay) envois.push(...dataSendings(store, relay, name));
  else envois.push(...keyNoticeSendings(store, name));
  for (const r of pendingReplies(store))
    if (r.relay) envois.push({ relay: r.relay, text: `La réponse, chiffrée, à « ${r.name} » : ${r.accepted ? 'approuvé, il reçoit la clé, fermée pour lui seul ; la liste et toutes les données partent d’abord' : 'refusé, rien ne lui est donné'}.` });
  const invitation = currentInvitation(store);
  if (invitation?.relay) envois.push({ relay: invitation.relay, text: 'Rien de plus n’y est déposé : qui demande à entrer s’y lit.' });
  return envois;
}

export interface GroupSyncOptions extends EntryRelayOptions {
  /** Reçoit chaque message que le relais des données a accepté. */
  deposited?: ((message: DataMessage) => void) | undefined;
}

/** Ce qu'a donné une synchronisation dans un groupe. */
export interface GroupSyncResult {
  /** Où en est la demande d'entrer de l'instance, si elle en avait une par un relais. */
  entry?: EntryProgress;
  /** Le relais des données, si l'échange y a eu lieu, et ce qu'il a donné. */
  relay?: string;
  sync?: RelayResult;
  /** Ce que l'hôte a trouvé : qui demande, et à qui la réponse n'a pas pu être remise. */
  host?: EntryRelayView;
  /** Les membres entrés après cette instance dont elle vient de lire un premier message. */
  arrived: Array<{ id: string; name: string; kind: string }>;
  /** La première étape qui a manqué ; les autres ont été faites, et le prochain appel la reprend. */
  failure?: { err: unknown };
}

/**
 * Fait d'un seul appel tout ce qui attend (#941) : poursuit la demande d'entrer et, accueillie, reçoit les données aussitôt ; lit, dépose, coupe et suit
 * au relais des données ; remet les réponses, la liste d'abord ; lit qui demande. `relay` : le relais des données, s'il y en a un. Ce qui manque n'empêche pas le
 * reste. Un relais que l'instance a quitté ne lui revient pas pour une réponse qui y attendait.
 */
export async function syncGroup(store: LedgerStore, relay: string | undefined, { deposited, ...options }: GroupSyncOptions = {}): Promise<GroupSyncResult> {
  const dejaVus = new Set((memberList(store)?.members ?? []).filter((m) => lastSeen(store, m.id) !== undefined).map((m) => m.id));
  const rendu: GroupSyncResult = { arrived: [] };
  const essayer = async (etape: () => Promise<void>) => {
    try {
      await etape();
    } catch (err) {
      options.signal?.throwIfAborted();
      rendu.failure ??= { err };
    }
  };
  let ici = relay;
  const demande = currentEntryRequest(store);
  if (demande?.relay)
    await essayer(async () => {
      rendu.entry = await pursueEntryThroughRelay(store, options);
      if (rendu.entry.reply?.accepted) ici = demande.relay;
    });
  if (ici && datasetKey(store)) {
    const url = ici;
    rendu.relay = url;
    await essayer(async () => {
      rendu.sync = await relaySync(store, { url, redirect: options.redirect, beforeSending: options.beforeSending }, options.name, options.signal, options.received, true, deposited, options.show);
    });
  }
  if (isTrustedDevice(store) && !groupStanding(store))
    await essayer(async () => {
      rendu.host = await serveEntryThroughRelay(store, options);
    });
  if (holdsMemberList(store)) {
    const list = memberList(store)!;
    const moi = entre(list, instanceIdentity(store).id);
    // Qui vient d'entrer lit tous les autres pour la première fois : ce sont eux qui étaient là.
    rendu.arrived = list.members.filter((m) => moi && m.at > moi.at && !dejaVus.has(m.id) && lastSeen(store, m.id) !== undefined).map((m) => ({ id: m.id, name: memberName(m.name, m.kind), kind: m.kind }));
  }
  return rendu;
}
