/**
 * Le groupe d'un jeu tel qu'on le montre et qu'on s'en sert (#941) : la liste des membres et ce qui y attend (`groupView`), ce qu'une
 * synchronisation enverrait, et où (`groupSendings`), l'échange qui fait d'un seul appel tout ce qui attend (`syncGroup`), et ce que chaque
 * geste dit avant et après. Les règles sont dans `membres.ts`, `entree.ts`, `relais-entree.ts` et `radier.ts` ; rien ne s'en décide ici.
 */
import { todayISO } from './dates.js';
import { pendingKeyNotices } from './avant-groupe.js';
import { waitingField, type WaitingAssistant } from './assistants.js';
import { depositsDue } from './depots.js';
import { currentEntryRequest, currentInvitation, repliesToHandOver, type EntryAsking, type EntryRequestView, type InvitationEffect, type InvitationView } from './entree.js';
import { datasetKey, needsNewInvitation, relayRoomAt } from './enveloppe.js';
import { hasIdentity, instanceIdentity } from './identite.js';
import { entre, holdsMemberList, isTrustedDevice, KIND_ASSISTANT, KIND_DEVICE, KIND_PASSKEY, lastSeen, memberList, memberName, type Member, type RemovedMember } from './membres.js';
import { LLM_AS_DEVICE_WARNING, LLM_ASKING_TEXT, llmRemovalText } from './llm.js';
import type { ISODate } from './model.js';
import { datasetKeys, groupStanding, handovers, pendingCuts, type GroupStanding, type PendingCut } from './radier.js';
import { pursueEntryThroughRelay, serveEntryThroughRelay, type EntryProgress, type EntryRelayOptions, type EntryRelayView } from './relais-entree.js';
import { relaySync, type RelayResult } from './relais.js';
import type { LedgerStore } from './store.js';
import type { DataMessage } from './sync.js';

/** Ce que la première invitation d'un jeu d'avant entraîne, à dire avant elle. */
export const FIRST_INVITATION_WARNING = 'Vos autres appareils ne se synchroniseront plus avec ces données tant que vous ne les aurez pas approuvés, un par un, même si personne ne répond à cette invitation. Ils gardent tout, et ce qu’ils ont écrit viendra avec eux.';

/** Ce que commencer sans l'appareil perdu fait, et ce qu'il ne rend pas, à dire avant (#965). */
export const DEVICE_LOST_WARNINGS: readonly string[] = [
  'À ne faire que si plus aucun appareil qui a la nouvelle clé ne peut inviter. Si l’un d’eux marche encore, c’est à lui de vous inviter.',
  'Le groupe commence d’ici, avec ce que cet appareil tient. Ce que l’autre avait seul n’y est pas.',
  'S’il revient, il se fait inviter d’ici, et ce qu’il avait écrit vient avec lui.',
  'Vos autres appareils se font inviter d’ici aussi, un par un.',
];

// ── La liste ──────────────────────────────────────────────────────────────────────────────────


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
  /** D'une passkey : les membres d'aujourd'hui qu'elle a fait entrer (#944). */
  letIn?: Array<{ id: string; name: string }>;
}

/** Une réponse donnée à qui demandait à entrer, et pas encore remise ; `relay` : elle part par lui, à la prochaine synchronisation. */
export interface ReplyDue {
  id: string;
  name: string;
  /** Ce que l'invitation faisait de lui : `appareil`, ou `assistant`. */
  kind: string;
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
  /** Les LLM dont des écritures attendent ici des données qui manquent (#924). */
  waiting?: WaitingAssistant[];
  /** Ce qui tient l'instance hors du groupe, et ce qu'elle attend. */
  standing?: GroupStanding;
  /** Un membre a été radié et la clé a changé : l'annonce peut se donner à qui ne passe pas par le relais (`keyAnnouncementText`). */
  announceable: boolean;
}

function vueDUnMembre(store: LedgerStore, tous: readonly Member[], m: Member, nom: (id: string) => string | undefined, ici: string): MemberView {
  const vu = m.id === ici ? undefined : lastSeen(store, m.id);
  const par = nom(m.by);
  return {
    id: m.id, name: memberName(m.name, m.kind), kind: m.kind, here: m.id === ici, enteredOn: todayISO(new Date(m.at)), started: m.by === m.id,
    ...(m.by === m.id ? {} : { enteredBy: { id: m.by, ...(par ? { name: par } : {}) } }),
    ...(vu !== undefined ? { lastSeen: vu } : {}),
    ...(m.kind === KIND_PASSKEY ? { letIn: tous.filter((x) => x.by === m.id && x.id !== m.id).map((x) => ({ id: x.id, name: memberName(x.name, x.kind) })) } : {}),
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
    ...(list ? { members: [...list.members].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map((m, _, tous) => vueDUnMembre(store, tous, m, nom, ici)) } : {}),
    ...(invitation ? { invitation } : {}),
    ...(request ? { request } : {}),
    replies: pendingReplies(store),
    cuts: pendingCuts(store),
    ...(list ? waitingField(store) : {}),
    ...(standing ? { standing } : {}),
    announceable: !!list && !standing && list.removed.length > 0 && isTrustedDevice(store) && datasetKeys(store).length > 1,
  };
}

/** Les réponses qui restent à remettre, chacune avec sa voie. */
export const pendingReplies = (store: LedgerStore): ReplyDue[] => repliesToHandOver(store).map(({ to, name, kind = KIND_DEVICE, accepted, relay }) => ({ id: to, name: memberName(name, kind), kind, accepted, ...(relay ? { relay } : {}) }));

// ── Ce que chaque geste dit ───────────────────────────────────────────────────────────────────

/** Ce que vaut l'invitation d'un groupe, à dire avec elle. */
export const INVITATION_HARMLESS_TEXT = 'Ce texte ne donne accès à rien par lui-même : qui l’a peut seulement demander à entrer, et rien ne lui est donné sans votre approbation. Il vaut pour une seule entrée, et dix minutes. Il remplace l’invitation d’avant.';

/** Le nombre à comparer, en deux groupes de quatre chiffres. */
export const numberInGroups = (number: string): string => number.replace(/^(\d{4})(\d{4})$/, '$1\u00a0$2');

/** Ce qui se dit d'une demande avant d'y répondre. */
export function entryAskingText({ name, number, member, removed }: EntryAsking, kind: string = KIND_DEVICE): string {
  const qui = `« ${memberName(name, kind)} »`;
  if (removed) return `${qui} demande à entrer, mais il a été radié de ce groupe : il ne peut qu’être refusé. Il pourra ensuite demander de nouveau, avec une identité neuve.`;
  const deja = member ? ` Il est déjà membre${member === KIND_ASSISTANT ? ', comme LLM, et le reste' : ''}.` : '';
  if (kind === KIND_ASSISTANT) return `${qui} demande à entrer comme LLM. ${LLM_ASKING_TEXT}${deja} N’approuvez que s’il donne le même nombre : ${number}. Sinon, refusez : rien ne lui est donné.`;
  return `${qui} demande à entrer comme appareil : il lira et modifiera toutes les données, et pourra faire entrer et radier d’autres membres.${deja} N’approuvez que si l’autre appareil montre le même nombre : ${number}. Sinon, refusez : rien ne lui est donné. ${member === KIND_ASSISTANT ? '' : LLM_AS_DEVICE_WARNING}`.trim();
}

/** Ce que demander à entrer fait et ne fait pas, avant de le faire. `held` : l'instance tient déjà ce jeu. */
export function entryRequestWarning({ host, relay, held }: { host?: string | undefined; relay?: string | undefined; held: boolean }): string {
  const hote = host ? `« ${host} »` : 'l’appareil qui invite';
  return [
    `Cet appareil demandera à entrer dans le groupe ${host ? `de ${hote}` : 'de l’appareil qui invite'}. Il devra être approuvé là-bas : d’ici là, rien ne change ici, ni les données, ni la clé, ni le relais.`,
    held ? 'Il tient déjà ces données : approuvé, il en gardera tout, et les deux appareils échangeront leurs changements. Un LLM, lui, y serait refusé : il entre par un chemin neuf, où il n’y a pas encore de fichier.' : 'Il n’a encore aucune donnée : approuvé, il recevra toutes celles du groupe.',
    relay ? `Rien ne part encore : la demande partira par le relais ${relay}, à la synchronisation que vous validerez.` : `Rien ne part : la demande s’écrira dans un fichier, à donner à ${hote}.`,
  ].join(' ');
}

/**
 * Ce que « Rejoindre » fera, dans l'application, avant de le faire (#925) : qui invite, qu'il faudra être approuvé, et ce que deviennent les données.
 * `heldName` : le nom, sur cet appareil, de l'autre jeu tenu, ou qui attend d'y entrer ; `memberHere` : l'instance est déjà de ce groupe, et en direct il n'y a rien à approuver.
 */
export function joinEntryText(effect: InvitationEffect, { host, heldName, memberHere = false }: { host?: string | undefined; heldName?: string | undefined; memberHere?: boolean }): string {
  const qui = host ? `« ${host} »` : 'L’autre appareil';
  if (memberHere && effect === 'key') return `${qui} invite cet appareil, qui est déjà de son groupe : ils échangeront leurs changements. Vos données ne sont pas remplacées.`;
  const suite = {
    key: 'Cet appareil tient déjà ces données : une fois approuvé, les deux échangeront leurs changements, et rien de ce que vous avez saisi ici n’est remplacé.',
    join: 'Cet appareil n’a encore aucune donnée : une fois approuvé, il recevra toutes celles de l’autre.',
    other: `C’est un autre jeu de données que celui qui est ouvert, et cet appareil le tient déjà${heldName ? ` : « ${heldName} »` : ''}. Il s’ouvrira, et une fois approuvé échangera ses changements avec l’autre appareil. Le jeu ouvert maintenant ne change pas.`,
    waiting: `${heldName ? `Votre jeu « ${heldName} »` : 'Un de vos jeux'} attend déjà d’avoir ces données : il s’ouvrira, et la demande s’y fera avec cette invitation. Une fois approuvé, il recevra toutes les données de l’autre appareil. Le jeu ouvert maintenant ne change pas.`,
    beside: 'C’est un autre jeu de données : il s’ouvrira à côté de celui-ci, qui ne change pas. Une fois approuvé, il recevra toutes les données de l’autre appareil. Refusé ou annulé, il s’en ira.',
    refused: '',
  }[effect];
  return `${qui} invite cet appareil. Les deux écrans montreront un nombre : s’il est le même, on vous approuvera là-bas. D’ici là, rien ne change ici. ${suite}`;
}

/** Ce que radier fait et ne reprend pas, en mots courants, pour l'écran (#925) : une phrase par ligne. */
export function removalTexts({ name, kind }: { name: string; kind: string }): string[] {
  const nom = `« ${memberName(name, kind)} »`;
  if (kind === KIND_PASSKEY)
    return [
      `${nom} ne fera plus entrer personne dans ces données. Radiée, elle n’y revient jamais.`,
      'Elle ouvre toujours les appareils et les fichiers qu’elle ouvrait.',
      'Les appareils qu’elle a fait entrer restent dans le groupe, sauf ceux que vous radiez avec elle.',
      'Elle reste chez le gestionnaire de mots de passe qui la garde : Tirelire ne peut pas l’en effacer.',
      'Vos autres appareils continuent : il n’y a rien à y refaire.',
    ];
  return [
    `${nom} ne recevra plus rien, et plus rien n’en sera reçu, par aucune voie. S’il se synchronise encore, il apprendra qu’il est radié.`,
    'Vos autres appareils continuent : il n’y a rien à y refaire.',
    `Radier ne reprend pas ce qu’il a déjà : les données qu’il a reçues, les fichiers et les copies qui s’y trouvent. Ce qu’il a écrit et qui est déjà dans vos données y reste ; ce qu’il n’avait pas encore envoyé n’y entrera plus.`,
    ...(kind === KIND_ASSISTANT ? [llmRemovalText([nom])] : []),
  ];
}

interface Nomme {
  id?: string;
  name: string;
  kind: string;
}
const liste = (noms: readonly string[]) => noms.map((n) => `« ${n} »`).join(', ');

/**
 * Ce que radier ces membres fait et ne reprend pas (#921), avant de le faire. `through` : ceux qu'ils ont fait entrer, et que l'on n'a pas choisis. `passkeys` : celles du
 * groupe ; par une qui reste, un appareil radié peut rentrer (#944).
 */
export function removalWarning(removed: ReadonlyArray<Nomme>, through: ReadonlyArray<Nomme>, passkeys: ReadonlyArray<Nomme & { id: string }> = []): string {
  const noms = (l: ReadonlyArray<Nomme>) => liste(l.map((m) => memberName(m.name, m.kind)));
  const llm = removed.filter((m) => m.kind === KIND_ASSISTANT);
  const restent = passkeys.filter((p) => !removed.some((m) => m.id === p.id));
  if (removed.length && removed.every((m) => m.kind === KIND_PASSKEY)) {
    const s = removed.length > 1;
    return [
      `Radier ${noms(removed)} : plus aucun appareil n’entrera par ${s ? 'elles' : 'elle'}. La clé change, et ceux qui restent reçoivent la nouvelle sans rien faire. Radiée, une passkey ne revient jamais dans ce groupe.`,
      through.length
        ? `${s ? 'Elles ont' : 'Elle a'} fait entrer ${noms(through)}, qui ${through.length > 1 ? 'restent' : 'reste'} dans le groupe : ${through.length > 1 ? 'ils ne sont' : 'il n’est'} pas radié${through.length > 1 ? 's' : ''} avec ${s ? 'elles' : 'elle'}, sauf si vous le demandez aussi.`
        : `${s ? 'Elles n’ont' : 'Elle n’a'} fait entrer personne qui soit encore dans le groupe, à ce que sait cet appareil.`,
      'Un appareil entré par elle et que celui-ci ne connaît pas encore se dira à approuver.',
    ].join(' ');
  }
  return [
    `Radier ${noms(removed)} : plus rien n’en sera reçu, et plus rien ne lui sera envoyé, par aucune voie. La clé change, et ceux qui restent reçoivent la nouvelle sans rien faire. Ce qu’il a déposé au relais est lu, puis effacé ; ce qu’il n’avait pas envoyé n’entre plus. S’il se synchronise encore, il apprend qu’il est radié, et par qui.`,
    'Radier ne reprend pas les données qu’il a déjà reçues, ni les fichiers et les copies qu’il a ; ce qu’il a écrit et qui est entré dans les données y reste.',
    ...(llm.length ? [llmRemovalText(llm.map((m) => `« ${memberName(m.name, m.kind)} »`))] : []),
    through.length ? `Il a fait entrer ${noms(through)}, qui ${through.length > 1 ? 'restent' : 'reste'} dans le groupe : ${through.length > 1 ? 'ils ne sont' : 'il n’est'} pas radié${through.length > 1 ? 's' : ''} avec lui, sauf si vous le demandez aussi.` : 'Il n’a fait entrer personne d’autre qui soit encore dans le groupe.',
    ...(restent.length && removed.some((m) => m.kind === KIND_DEVICE) ? [`S’il porte une passkey du groupe, il peut rentrer par elle : ${noms(restent)}. Pour l’en empêcher, radiez-la aussi.`] : []),
    ...(removed.some((m) => m.kind === KIND_PASSKEY) ? ['Par une passkey radiée, plus aucun appareil n’entrera.'] : []),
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
      ...(copies ? ['ce que des LLM ont remplacé'] : []),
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
  /** Les membres entrés après cette instance dont elle vient de lire un premier message ; `enteredBy` : la passkey par laquelle il est entré, sans que personne l'approuve (#944). */
  arrived: Array<{ id: string; name: string; kind: string; enteredBy?: { id: string; name: string } }>;
  /** La première étape qui a manqué ; les autres ont été faites, et le prochain appel la reprend. */
  failure?: { err: unknown };
}

/**
 * Fait d'un seul appel tout ce qui attend (#941) : poursuit la demande d'entrer et, accueillie, reçoit les données aussitôt ; lit, dépose, coupe et suit
 * au relais des données ; remet les réponses, la liste d'abord ; lit qui demande. `relay` : le relais des données, s'il y en a un. Ce qui manque n'empêche pas le
 * reste. Un relais que l'instance a quitté ne lui revient pas pour une réponse qui y attendait.
 */
export async function syncGroup(store: LedgerStore, relay: string | undefined, { deposited, ...options }: GroupSyncOptions = {}): Promise<GroupSyncResult> {
  const avant = memberList(store);
  const dejaVus = new Set((avant?.members ?? []).filter((m) => lastSeen(store, m.id) !== undefined).map((m) => m.id));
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
    const passkeyDe = (m: Member) => [entre(list, m.by)].find((p) => p?.kind === KIND_PASSKEY);
    // Entré par une passkey, il a daté lui-même son entrée : ne pas l'avoir connu avant cet échange suffit.
    const neufIci = (m: Member) => !!passkeyDe(m) && !!avant && !!moi && !!entre(avant, moi.id) && !entre(avant, m.id);
    rendu.arrived = list.members
      .filter((m) => moi && m.id !== moi.id && (m.at > moi.at || neufIci(m)) && !dejaVus.has(m.id) && lastSeen(store, m.id) !== undefined)
      .map((m) => {
        const p = passkeyDe(m);
        return { id: m.id, name: memberName(m.name, m.kind), kind: m.kind, ...(p ? { enteredBy: { id: p.id, name: memberName(p.name, p.kind) } } : {}) };
      });
  }
  return rendu;
}
