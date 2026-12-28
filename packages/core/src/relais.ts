/**
 * Client du relais, le même pour l'application et la ligne de commande (#562, D89) : tire ce que les autres
 * instances y ont déposé, puis y dépose, sous enveloppe, ce que `depots.ts` dit de déposer (#741). Il n'emploie
 * que ce que Node et les navigateurs ont en commun. Le salon vient de la clé du jeu (#740) :
 * l'utilisateur ne donne que l'adresse, et le relais ne voit ni la clé, ni le contenu, ni l'identité de
 * l'instance. Le contrat du relais est dans `docs/synchronisation.md` (#673) : une réponse qui ne le tient pas
 * arrête l'échange avant que rien n'en soit écrit.
 */
import { waitingField } from './assistants.js';
import { pendingKeyNotices, requireGroup } from './avant-groupe.js';
import { nextDeposit, openDeposits, openQuittedDeposits, receiveDeposits, receiveQuittedDeposits, type DepositsResult, type QuittedResult } from './depots.js';
import { hasDatasetKey, keyFingerprint, keyId, needsNewInvitation, openSigned, relayRoomAt, roomAt, sealMessage, type Envelope, type RelayRoom } from './enveloppe.js';
import { relayAddressProblem, setRelayAddress } from './relais-choisi.js';
import { memberList } from './membres.js';
import { followAnnouncement, groupStanding, handoverMade, handovers, judgeAnnouncement, keyWith, noteStanding, pendingCuts, quittedRooms, roomCut, sealAnnouncement, type Announcement, type PendingCut, type QuittedRoom } from './radier.js';
import { newSiteId } from './sauvegarde.js';
import { noteDeposit, roomCursor, roomRestarted, type RoomReading } from './salons.js';
import { FormatRefused, type LedgerStore } from './store.js';
import { showingConflicts, type DataMessage, type ShowConflicts } from './sync.js';
import { keepKeyringsAlive } from './trousseau.js';

export interface RelayConfig {
  url: string;
  /** Ce que devient une redirection ; sans lui, elle se suit. `manual` : rien ne part à une autre adresse, le relais n'a pas accepté la demande. */
  redirect?: 'manual' | undefined;
  /** Attendu avant chaque requête qui dépose, efface ou ferme (#941) : qui tient l'instance dans un fichier la garde d'abord, pour que rien ne parte sous une clé que lui seul tiendrait en mémoire. */
  beforeSending?: (() => Promise<void>) | undefined;
  /** Un échange de passage (#941) : ce relais n'est pas retenu pour celui des données, même s'il répond jusqu'au bout. */
  passing?: boolean | undefined;
}

/** Ce qu'a donné l'échange ; d'une lecture interrompue, `recu` a déjà rendu le détail. */
export interface RelayResult extends Omit<DepositsResult, 'bundles'> {
  /** Lignes déposées, nos réponses aux demandes des autres comprises. */
  pushed: number;
  pulledBundles: number;
  /** Les coupures qui ne sont pas finies (#923). */
  cuts?: PendingCut[];
  /** Ceux qu'un radié avait fait entrer sans que cette instance les connaisse, par leurs noms : ils sont à approuver de nouveau (#923). */
  toApproveAgain?: string[];
}

const PAS_UN_RELAIS = 'Relais : cette adresse ne répond pas comme un relais Tirelire à jour. Vérifiez-la, ou mettez le relais à jour.';

/** Ce qui se dit quand le relais refuse un dépôt faute de place (#913). */
export const RELAY_FULL_TEXT =
  'Le relais est plein : il n’a pas pris ce dépôt. Les données de cet appareil sont intactes. Pour faire de la place, arrêtez le relais en effaçant ce qu’il garde, puis activez-le de nouveau ; ou changez de relais.';

/** Le relais a fermé ce salon : la clé dont il vient a été remplacée, et plus rien ne s'y dépose, pour toujours (#913). */
export class RelayRoomClosed extends Error {
  constructor() {
    super('Le salon de ces données au relais est fermé : leur clé a été remplacée. Demandez une nouvelle invitation. Vos données sont toujours là ; ce qui n’a pas pu être déposé le sera avec elle.');
  }
}

/** Au-delà, un relais qui se tait n'est plus attendu, en millisecondes. */
export const SILENCE = 10_000;
/**
 * Le temps laissé à un dépôt de `taille` octets, en millisecondes. Le navigateur ne dit pas où en est l'envoi :
 * la limite croît avec lui, pour ne pas couper une connexion lente, à 4 Ko par seconde, qui avance.
 */
export const delaiDuDepot = (taille: number) => 30_000 + taille / 4;

/** Le relais s'est tu trop longtemps. */
class SansReponse extends Error {}

/**
 * L'adresse que l'on appelle. Les règles d'une page (D106) ne savent pas nommer `[::1]` : le navigateur y joint la
 * machine même par `localhost`, qui le comprend. L'adresse retenue, et le salon qui en dépend, ne changent pas.
 */
const adresseAppelee = (url: string) => (typeof document === 'undefined' ? url : url.replace(/^http:\/\/\[::1\](?=[:/]|$)/i, 'http://localhost'));

/** Ce que toutes les requêtes d'un échange ont en commun, avec ce qui précède chacune de celles qui envoient. */
export type Reglage = RequestInit & Pick<RelayConfig, 'beforeSending'>;

/** La réponse à une requête et son texte. `delai` : le temps laissé au relais pour commencer à répondre. */
async function appeler(url: string, init: Reglage, delai: number): Promise<{ res: Response; texte: string }> {
  const coupe = new AbortController();
  const arreter = () => coupe.abort(init.signal!.reason);
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  /** Attend `p`, `ms` au plus. */
  const attendre = <T>(p: Promise<T>, ms: number): Promise<T> => {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => coupe.abort(new SansReponse()), ms);
    return Promise.race([p, coupure]);
  };
  const coupure = new Promise<never>((_, non) => coupe.signal.addEventListener('abort', () => non(coupe.signal.reason)));
  coupure.catch(() => undefined);
  const { beforeSending, ...requete } = init;
  if (requete.method) await beforeSending?.();
  init.signal?.addEventListener('abort', arreter);
  if (init.signal?.aborted) arreter();
  try {
    const res = await attendre(fetch(adresseAppelee(url), { ...requete, signal: coupe.signal }), delai);
    if (!res.ok || !res.body) return { res, texte: '' };
    // Une longue réponse sur une connexion lente se lit jusqu'au bout : seul un silence l'arrête.
    const lecteur = res.body.getReader();
    const decodeur = new TextDecoder();
    let texte = '';
    for (;;) {
      const { done, value } = await attendre(lecteur.read(), SILENCE);
      if (done) return { res, texte: texte + decodeur.decode() };
      texte += decodeur.decode(value, { stream: true });
    }
  } finally {
    clearTimeout(minuteur);
    init.signal?.removeEventListener('abort', arreter);
  }
}

/** Une réponse JSON du relais ; un refus, une page web ou un silence se disent. `suite` : ce qui vaut alors. */
async function demander(url: string, init: Reglage, suite: string, delai = SILENCE): Promise<Record<string, unknown>> {
  let res: Response;
  let texte: string;
  try {
    ({ res, texte } = await appeler(url, init, delai));
  } catch (err) {
    if (init.signal?.aborted) throw err;
    if (err instanceof SansReponse) throw new Error(`Le relais n’a pas répondu à temps : vérifiez son adresse et la connexion, ou réessayez plus tard. ${suite}`);
    throw new Error(`Relais injoignable : vérifiez son adresse et la connexion (${err instanceof Error ? err.message : String(err)}). ${suite}`);
  }
  if (res.status === 409) throw new RelayRoomClosed();
  if (res.status === 507) throw new Error(`${RELAY_FULL_TEXT} ${suite}`);
  if (!res.ok) throw new Error(`Relais : ${res.status}. Il n’a pas accepté la demande : vérifiez son adresse, ou réessayez plus tard. ${suite}`);
  let lu: unknown;
  try {
    lu = JSON.parse(texte);
  } catch {
    // Une page web, par exemple : dit ci-dessous.
  }
  if (!lu || typeof lu !== 'object') throw new Error(`${PAS_UN_RELAIS} ${suite}`);
  return lu as Record<string, unknown>;
}

const estUnNumero = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const estUneGeneration = (v: unknown): v is string => typeof v === 'string' && v !== '';

type Lecture = RoomReading & { records: Array<{ id: number; envelope: unknown }> };

/** Les dépôts des autres au-delà de `after`. Une réponse qui ne tient pas le contrat se refuse en entier. */
export async function lire({ url, site }: RelayRoom, after: number, init: Reglage): Promise<Lecture> {
  const suite = 'Rien n’a été écrit ni déposé.';
  const { generation, oldest, latest, records } = await demander(`${url}?site=${encodeURIComponent(site)}&after=${after}`, init, suite);
  const vide = latest === 0 && generation === undefined && oldest === undefined;
  const garni = estUnNumero(latest) && estUneGeneration(generation) && (oldest === undefined || (estUnNumero(oldest) && oldest <= latest));
  let avant = Math.max(after, (oldest as number | undefined ?? Infinity) - 1);
  const suivis =
    Array.isArray(records) &&
    records.every((r: { id?: unknown; envelope?: unknown } | null) => {
      const suit = estUnNumero(r?.id) && r.id > avant && r.id <= (latest as number) && typeof r.envelope === 'object' && r.envelope !== null;
      if (suit) avant = r!.id as number;
      return suit;
    });
  if (!(vide || garni) || !suivis) throw new Error(`${PAS_UN_RELAIS} ${suite}`);
  return { room: url, latest: latest as number, records: records as Lecture['records'], ...(garni ? { generation: generation as string } : {}), ...(oldest !== undefined ? { oldest: oldest as number } : {}) };
}

/** Ce que porte la requête qui dépose une enveloppe. */
const corpsDuDepot = ({ site }: RelayRoom, envelope: Envelope) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site, envelope }) });

/** Dépose une enveloppe ; rend le numéro et la génération qu'elle a reçus. */
export async function deposer(room: RelayRoom, envelope: Envelope, init: Reglage): Promise<{ id: number; generation: string }> {
  const suite = 'Ce qui restait à déposer partira à la prochaine synchronisation.';
  const corps = corpsDuDepot(room, envelope);
  const { id, generation } = await demander(room.url, { ...init, ...corps, method: 'POST' }, suite, delaiDuDepot(corps.body.length));
  if (!estUnNumero(id) || !estUneGeneration(generation)) throw new Error(`${PAS_UN_RELAIS} ${suite}`);
  return { id, generation };
}

/**
 * Demande l'effacement d'un salon (#913), avec ou sans corps. Rend la réponse ; `ferme`, si le salon l'est déjà ; rien,
 * si le relais répond, mais ne sait pas le faire. Lève s'il ne répond pas, ou remet à plus tard. `poursuivre` lève
 * s'il ne faut plus rien demander à ce relais, la première demande partie (#851).
 */
async function supprimer(room: RelayRoom, init: Reglage, corps: RequestInit = {}, poursuivre?: () => void): Promise<Record<string, unknown> | 'ferme' | undefined> {
  let appel: Awaited<ReturnType<typeof appeler>>;
  try {
    appel = await appeler(room.url, { ...init, ...corps, method: 'DELETE' }, SILENCE);
  } catch (err) {
    if (init.signal?.aborted || err instanceof SansReponse) throw err;
    // Un relais d'avant, à une autre adresse que la page : le navigateur retient la demande, sans dire pourquoi. S'il se lit, il répond.
    poursuivre?.();
    await lire(room, Number.MAX_SAFE_INTEGER, init);
    return undefined;
  }
  const { res, texte } = appel;
  if (res.status === 409) return 'ferme';
  if (!res.ok) {
    // 408 et 429 : pas maintenant.
    if ((res.status >= 400 && res.status < 500 && ![408, 429].includes(res.status)) || res.status === 501) return undefined;
    throw new Error(`Relais : ${res.status}.`);
  }
  try {
    const lu: unknown = JSON.parse(texte);
    return lu && typeof lu === 'object' ? (lu as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** Fait effacer tous les dépôts d'un salon. Rend faux si le relais répond, mais ne l'a pas fait. */
async function effacer(room: RelayRoom, init: Reglage): Promise<boolean> {
  const r = await supprimer(room, init);
  if (!r || r === 'ferme') return false;
  return r['generation'] === undefined ? r['latest'] === 0 : estUneGeneration(r['generation']) && estUnNumero(r['latest']);
}

/**
 * Ferme un salon : tout s'y efface, `envelope` y reste seule, et plus rien ne s'y dépose. Rend `deja` s'il l'était
 * déjà ; faux si le relais répond, mais ne sait pas le faire, ou a effacé sans ranger l'enveloppe.
 */
async function fermer(room: RelayRoom, envelope: Envelope, init: Reglage, poursuivre: () => void): Promise<boolean | 'deja'> {
  const r = await supprimer(room, init, corpsDuDepot(room, envelope), poursuivre);
  return r === 'ferme' ? 'deja' : r !== undefined && estUnNumero(r['id']) && estUneGeneration(r['generation']);
}

/**
 * Laisse cette enveloppe pour dernier dépôt d'un salon : il se ferme avec elle ; un relais qui ne sait pas fermer la reçoit
 * comme un dépôt. Rend `deja`, sans rien y laisser, si le salon était déjà fermé. Lève, en le disant, si le relais ne répond pas (#933).
 */
export async function fermerAvec(room: RelayRoom, envelope: Envelope, init: Reglage, suite: string): Promise<'fait' | 'deja'> {
  const poursuivre = () => init.signal?.throwIfAborted();
  try {
    const r = await fermer(room, envelope, init, poursuivre);
    poursuivre();
    if (r) return r === 'deja' ? r : 'fait';
    await deposer(room, envelope, init);
    return 'fait';
  } catch (err) {
    if (err instanceof RelayRoomClosed) return 'deja';
    if (init.signal?.aborted) throw err;
    const plein = err instanceof Error && err.message.startsWith(RELAY_FULL_TEXT);
    throw new Error(`${plein ? RELAY_FULL_TEXT : 'Le relais n’a pas répondu comme il faut : vérifiez son adresse et la connexion, ou réessayez plus tard.'} ${suite}`);
  }
}

/** Ce que toutes les requêtes d'un échange ont en commun. */
export const reglage = (signal: AbortSignal | undefined, redirect: RelayConfig['redirect'], beforeSending?: RelayConfig['beforeSending']): Reglage => ({ signal: signal ?? null, ...(redirect ? { redirect } : {}), ...(beforeSending ? { beforeSending } : {}) });

/**
 * Ferme les anciens salons qui restent à prévenir que la clé a été remplacée (#742, #913) : tout s'y efface, l'annonce
 * y reste seule. Un relais qui ne sait pas fermer la reçoit comme un dépôt ; un salon déjà fermé n'est plus à
 * prévenir ; un relais qui ne répond pas n'est pas une erreur : tout se refait à une synchronisation suivante. Rend
 * faux s'il en reste. `cesser` : plus aucune requête ne part ensuite ; celle qui est déjà partie compte si le relais
 * l'accepte (#851).
 */
export async function announceKeyChange(store: LedgerStore, deviceName?: string, arret?: AbortSignal, redirect?: RelayConfig['redirect'], cesser?: AbortSignal): Promise<boolean> {
  let toutes = true;
  const poursuivre = () => {
    arret?.throwIfAborted();
    cesser?.throwIfAborted();
  };
  for (const { room, seal, accepted } of pendingKeyNotices(store, deviceName)) {
    try {
      const enveloppe = await seal();
      poursuivre();
      if (!(await fermer(room, enveloppe, reglage(AbortSignal.timeout(SILENCE), redirect), poursuivre))) {
        poursuivre();
        await deposer(room, enveloppe, reglage(AbortSignal.timeout(SILENCE), redirect)).catch((err) => {
          if (!(err instanceof RelayRoomClosed)) throw err;
        });
      }
      arret?.throwIfAborted();
      accepted();
    } catch {
      toutes = false;
    }
  }
  return toutes;
}

/**
 * Fait effacer tout ce que le relais garde de ce jeu, avant de cesser de s'en servir (#913) : les anciens salons
 * qui restent à prévenir, puis le sien. Rend faux, sans rien lever, s'il ne répond pas, ne sait pas effacer, ou si
 * l'instance n'a pas la clé en service. Ce que l'instance retient du salon ne change pas : elle, comme les autres,
 * y reprendrait comme après des dépôts expirés.
 */
export async function eraseRelayDeposits(store: LedgerStore, { url, redirect, beforeSending }: RelayConfig, deviceName?: string, arret?: AbortSignal): Promise<boolean> {
  if (!hasDatasetKey(store) || needsNewInvitation(store)) return false;
  await announceKeyChange(store, deviceName, arret, redirect);
  // Couper lit et dépose d'abord (#923).
  if (quittedRooms(store).length || handovers(store).length) await relaySync(store, { url, redirect, beforeSending }, deviceName, arret).catch(() => undefined);
  if (needsNewInvitation(store)) return false;
  try {
    return (await effacer(relayRoomAt(store, url), reglage(arret, redirect, beforeSending))) && ![...pendingKeyNotices(store), ...quittedRooms(store)].some((n) => n.relay === url);
  } catch {
    return false;
  }
}

/** Ouvre des dépôts, sans rien écrire, et rend de quoi écrire ce qu'ils apportent. */
type Ouvrir = (store: LedgerStore, records: Lecture['records']) => Promise<(reading: RoomReading & { restart: boolean }) => DepositsResult>;
const ouvrirDuGroupe: Ouvrir = async (store, records) => {
  const deposits = await openDeposits(store, records);
  return (reading) => receiveDeposits(store, deposits, reading);
};

/**
 * Lit ce que les autres ont déposé dans un salon du jeu, depuis le début si `change`, et écrit ce qu'il apporte. `continuer` lève s'il ne faut plus rien écrire.
 * `ouvrir` : comment s'ouvrent ses dépôts ; l'ancien salon d'un jeu d'avant le groupe a sa façon (`avant-groupe.ts`).
 */
export async function tirerDuSalon(store: LedgerStore, salon: RelayRoom, change: boolean, init: Reglage, recevoir: ReturnType<typeof showingConflicts>, continuer: () => void, ouvrir = ouvrirDuGroupe): Promise<DepositsResult> {
  const curseur = change ? 0 : roomCursor(store, salon.url);
  let lu = await lire(salon, curseur, init);
  continuer();
  const restart = change || roomRestarted(store, lu);
  if (restart && curseur > 0) lu = await lire(salon, 0, init);
  const ecrire = await ouvrir(store, lu.records);
  return recevoir(() => {
    continuer();
    return ecrire({ ...lu, restart });
  });
}

/** Au-delà, un salon qui change à chaque échange n'est pas un relais sur qui compter. */
const TOURS = 3;

/**
 * Un aller-retour complet : tirer et appliquer les dépôts des autres, puis déposer nos nouveautés, notre
 * demande s'il nous manque quelque chose, et nos réponses aux leurs. `arret` l'interrompt : plus rien ne se
 * reçoit ni ne se dépose, et un prochain échange le reprend. Hors d'un groupe, rien ne part ; si la clé a été
 * remplacée, plus rien ne se lit ni ne se dépose dans son salon (#742).
 *
 * Un salon vidé, ou remis à une copie plus ancienne, se relit depuis le début, et tout notre état s'y redépose, même s'il
 * change entre la lecture et le dépôt (#673). `recu` reçoit ce que chaque lecture a donné, avant tout dépôt :
 * c'est écrit, même si le dépôt échoue ensuite (I10). `annoncer` : dire d'abord aux anciens salons que la clé a
 * été remplacée ; faux quand on relit souvent, pour qu'un ancien relais muet ne retarde rien (#31). `depose` reçoit
 * chaque message que le relais a accepté dans ce salon. `montrer` montre les conflits avant que rien de ce qui est
 * reçu ne s'écrive, ni que rien d'autre ne se dépose (#224) ; sans lui, ils se rendent avec ce qui est écrit.
 *
 * Avec `annoncer`, l'instance coupe aussi (#923) les salons qu'elle a quittés, chacun dans cet ordre : lire ce qui y attend, déposer tout son état dans le
 * salon neuf, fermer. Une annonce, où qu'elle se trouve, se suit dans le même échange, qui reprend sous la clé neuve. Ce qui reste à couper, et ce qui tient l'instance hors du
 * groupe, se rendent. Elle y garde aussi vivant, sans la passkey, le trousseau qu'elle tient (#944).
 */
export async function relaySync(store: LedgerStore, cfg: RelayConfig, deviceName?: string, arret?: AbortSignal, recu?: (lecture: DepositsResult) => void, annoncer = true, depose?: (message: DataMessage) => void, montrer?: ShowConflicts): Promise<RelayResult> {
  const refus = relayAddressProblem(cfg.url);
  if (refus) throw new Error(refus);
  requireGroup(store);
  const init = reglage(arret, cfg.redirect, cfg.beforeSending);
  if (annoncer) await announceKeyChange(store, deviceName, arret, cfg.redirect);
  const total: RelayResult = { pushed: 0, pulledBundles: 0, applied: 0, conflicts: [], heard: [], asking: [], keyReplaced: true, skipped: 0, tooRecent: false };
  const recevoir = showingConflicts(store, montrer, arret);
  const noter = (r: DepositsResult) => {
    total.pulledBundles += r.bundles;
    total.applied += r.applied;
    total.conflicts.push(...r.conflicts);
    total.heard.push(...r.heard);
    total.asking.push(...r.asking);
    total.skipped += r.skipped;
    if (r.setAside) total.setAside = (total.setAside ?? 0) + r.setAside;
    for (const a of r.assistants ?? []) {
      const deja = (total.assistants ??= []).find((x) => x.id === a.id);
      if (!deja) total.assistants.push({ ...a });
      else for (const k of ['added', 'modified', 'deleted'] as const) deja[k] += a[k];
    }
    if (r.unknownAuthors) total.unknownAuthors = (total.unknownAuthors ?? 0) + r.unknownAuthors;
    total.keyReplaced = r.keyReplaced;
    total.tooRecent = r.tooRecent;
    recu?.(r);
  };
  const rendre = (): RelayResult => {
    const [standing, cuts] = [groupStanding(store), pendingCuts(store)];
    return { ...total, ...waitingField(store), ...(standing ? { standing } : {}), ...(cuts.length ? { cuts } : {}) };
  };

  /** Ce relais a répondu jusqu'au bout. */
  let joint = false;
  /** Un échange sous la clé d'à présent ; rend faux si une annonce en a donné une autre : il est à refaire. */
  const echanger = async (): Promise<boolean> => {
    const salon = relayRoomAt(store, cfg.url);
    const kid = keyId(store);
    const memeCle = () => keyId(store) === kid;
    /** Ce qui vient de ce salon, ou y part, ne vaut que pour sa clé : elle a pu changer pendant une attente. */
    const continuer = () => {
      arret?.throwIfAborted();
      if (!memeCle()) throw new Error('La clé a changé pendant l’échange : synchronisez de nouveau.');
    };
    continuer();
    if (needsNewInvitation(store) || groupStanding(store)?.status === 'removed') {
      total.keyReplaced = true;
      return groupStanding(store)?.status !== 'waiting' || !(await lireLaRemise(store, cfg.url, init, continuer));
    }
    const lus = annoncer ? await lireLesSalonsQuittes(continuer) : [];
    if (!memeCle() || needsNewInvitation(store)) return false;

    /** Lit le salon, et écrit ce qu'il apporte. */
    const tirer = async (change: boolean, ou = salon) => noter(await tirerDuSalon(store, ou, change, init, recevoir, continuer));
    /** Dépose tout ce qui reste à déposer. Rend faux si le salon n'est plus celui qui vient d'être lu. */
    const pousser = async (): Promise<boolean> => {
      for (let depot = nextDeposit(store, deviceName); depot; depot = nextDeposit(store, deviceName)) {
        const { message, accepted } = depot;
        const enveloppe = await sealMessage(store, message);
        continuer();
        const range = await deposer(salon, enveloppe, init);
        continuer();
        const suivi = store.toutOuRien(() => noteDeposit(store, range) && (accepted(range.id), true));
        if (!suivi) return false;
        if (message.type === 'lignes') total.pushed += message.rows.length;
        depose?.(message);
      }
      return true;
    };
    /** Le même. Le salon fermé se relit depuis le début : l'annonce y dit que la clé a été remplacée ; expirée, c'est le refus qui le dit (#913). */
    const pousserOuRelire = async (): Promise<boolean> => {
      try {
        return await pousser();
      } catch (err) {
        if (!(err instanceof RelayRoomClosed)) throw err;
        // L'annonce peut être celle de l'instance même, que le relais ne lui rendrait pas sous son nom.
        await tirer(true, { url: salon.url, site: newSiteId() });
        if (total.keyReplaced || !memeCle()) return true;
        noteStanding(store, { status: 'closed' });
        return (total.keyReplaced = true);
      }
    };
    const toutDeposer = async () => {
      for (let tour = 1; !(await pousserOuRelire()); tour++) {
        if (tour === TOURS) throw new Error('Le relais ne garde pas ce qu’il reçoit : ses dépôts disparaissent pendant l’échange. Vos données ne changent pas ; synchronisez de nouveau, ou changez de relais.');
        await tirer(true);
        if (!memeCle()) return;
      }
    };
    await tirer(false);
    if (!memeCle()) return false;
    /** Un relais plein n'empêche pas de couper, ce qui y fait de la place. */
    let plein = false;
    try {
      await toutDeposer();
    } catch (err) {
      if (!lus.length || !(err instanceof Error) || !err.message.startsWith(RELAY_FULL_TEXT)) throw err;
      plein = true;
    }
    if (!memeCle()) return false;
    if (needsNewInvitation(store)) return groupStanding(store)?.status !== 'waiting';
    joint = true;
    if (annoncer) {
      if (!plein) await remettreLaCle(store, init, continuer);
      for (const q of lus) {
        await couper(store, q, init, continuer, recevoir);
        if (!memeCle()) return false;
      }
    }
    if (plein) await toutDeposer();
    return memeCle();
  };

  /** Lit ce qui attend dans les salons quittés. Rend ceux qui restent à couper ; un relais qui ne répond pas les laisse pour une autre fois. */
  const lireLesSalonsQuittes = async (continuer: () => void): Promise<QuittedRoom[]> => {
    const lus: QuittedRoom[] = [];
    for (const q of quittedRooms(store)) {
      const lu = await lireUnSalonQuitte(q, init).catch((err: unknown) => {
        continuer();
        if (err instanceof Error) return undefined;
        throw err;
      });
      if (!lu) continue;
      const r: QuittedResult = await recevoir(() => {
        continuer();
        return receiveQuittedDeposits(store, q, lu.deposits, lu.oldest);
      });
      noter(r);
      if (r.toApproveAgain.length) total.toApproveAgain = [...new Set([...(total.toApproveAgain ?? []), ...r.toApproveAgain])];
      if (r.outcome === 'followed' || r.outcome === 'out') return [];
      if (!r.outcome) lus.push(q);
    }
    return lus;
  };

  while (!(await echanger()));
  if (joint && !cfg.passing) setRelayAddress(store, cfg.url);
  if (joint && annoncer) await keepKeyringsAlive(store, cfg.url, init);
  return rendre();
}

// ── Couper (#923) ─────────────────────────────────────────────────────────────

/** Les dépôts d'un salon quitté que l'instance n'avait pas lus. Lus sous un nom tiré au sort : les siens y sont, dont une annonce dont la réponse s'est perdue. */
async function lireUnSalonQuitte(q: QuittedRoom, init: Reglage): Promise<{ deposits: Awaited<ReturnType<typeof openQuittedDeposits>>; oldest: number }> {
  const salon = { url: roomAt(q.relay, q.key, '').url, site: newSiteId() };
  let lu = await lire(salon, q.after, init);
  if (q.after > 0 && (lu.latest < q.after || lu.generation !== q.generation)) lu = await lire(salon, 0, init);
  return { deposits: await openQuittedDeposits(q.key, lu.records), oldest: lu.oldest ?? lu.latest + 1 };
}

/**
 * Ferme un salon quitté avec l'annonce. Un relais qui ne sait pas fermer la reçoit comme un dépôt. S'il était déjà fermé, ou si une autre annonce y est la première, c'est
 * elle qui compte : elle se suit. Un relais qui ne répond pas n'est pas une erreur : la coupure reste à finir.
 */
async function couper(store: LedgerStore, q: QuittedRoom, init: Reglage, continuer: () => void, recevoir: ReturnType<typeof showingConflicts>): Promise<void> {
  let deposits: Awaited<ReturnType<typeof openQuittedDeposits>> | undefined;
  try {
    const salon = roomAt(q.relay, q.key, store.siteId);
    const enveloppe = await sealAnnouncement(store, q.key);
    continuer();
    const ferme = await fermer(salon, enveloppe, init, () => init.signal?.throwIfAborted());
    if (ferme !== true) {
      if (!ferme)
        await deposer(salon, enveloppe, init).catch((err: unknown) => {
          if (!(err instanceof RelayRoomClosed)) throw err;
        });
      ({ deposits } = await lireUnSalonQuitte({ ...q, after: 0 }, init));
    }
  } catch {
    return continuer();
  }
  const reste = deposits;
  const lue = reste && (await recevoir(() => (continuer(), receiveQuittedDeposits(store, q, reste, 0))));
  // Fermé sans annonce valable, il l'est quand même, pour tous.
  if (!lue?.outcome) roomCut(store, q.key);
}

/** Remet la clé à ceux que l'instance avait fait entrer et qu'une annonce ignorait, ou leur dit qu'ils sont radiés, chacun au salon qu'ils ont à eux deux : la liste qui les porte est déjà au salon du jeu. */
async function remettreLaCle(store: LedgerStore, init: Reglage, continuer: () => void): Promise<void> {
  for (const r of handovers(store))
    try {
      const cle = keyWith(store, r.to);
      if (cle) {
        const enveloppe = await sealAnnouncement(store, cle);
        continuer();
        await deposer(roomAt(r.relay, cle, store.siteId), enveloppe, init);
      }
      handoverMade(store, r);
    } catch {
      continuer();
    }
}

/** Lit la clé que lui aurait remise celui qui l'avait fait entrer. Rend vrai si l'instance l'a prise. */
async function lireLaRemise(store: LedgerStore, relais: string, init: Reglage, continuer: () => void): Promise<boolean> {
  const { by } = groupStanding(store) ?? {};
  const cle = by === undefined ? undefined : keyWith(store, by);
  if (!cle) return false;
  const { records } = await lire({ url: roomAt(relais, cle, '').url, site: newSiteId() }, 0, init);
  let derniere: Announcement | undefined;
  for (const { envelope } of records)
    try {
      const a = judgeAnnouncement(memberList(store)!, store.datasetId, keyFingerprint(cle), await openSigned(cle, envelope));
      if (typeof a === 'object') derniere = a;
    } catch (err) {
      if (!(err instanceof FormatRefused)) throw err;
    }
  continuer();
  return derniere !== undefined && followAnnouncement(store, derniere, undefined, relais) === 'followed';
}
