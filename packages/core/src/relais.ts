/**
 * Client du relais, le même pour l'application et la ligne de commande (#562, D89) : tire ce que les autres
 * instances y ont déposé, puis y dépose, sous enveloppe, ce que `depots.ts` dit de déposer (#741). Il n'emploie
 * que ce que Node et les navigateurs ont en commun. Le salon vient de la clé du jeu (#740) :
 * l'utilisateur ne donne que l'adresse, et le relais ne voit ni la clé, ni le contenu, ni l'identité de
 * l'instance. Le contrat du relais est dans `docs/synchronisation.md` (#673) : une réponse qui ne le tient pas
 * arrête l'échange avant que rien n'en soit écrit.
 */
import { pendingKeyNotices } from './changer-cle.js';
import { nextDeposit, openDeposits, receiveDeposits, type DepositsResult } from './depots.js';
import { hasDatasetKey, keyId, needsNewInvitation, relayRoomAt, sealMessage, type Envelope, type RelayRoom } from './enveloppe.js';
import { relayAddressProblem, setRelayAddress } from './invitation.js';
import { noteDeposit, roomCursor, roomRestarted, type RoomReading } from './salons.js';
import type { LedgerStore } from './store.js';
import { showingConflicts, type DataMessage, type ShowConflicts } from './sync.js';

export interface RelayConfig {
  url: string;
  /** Ce que devient une redirection ; sans lui, elle se suit. `manual` : rien ne part à une autre adresse, le relais n'a pas accepté la demande. */
  redirect?: 'manual' | undefined;
}

/** Ce qu'a donné l'échange ; d'une lecture interrompue, `recu` a déjà rendu le détail. */
export interface RelayResult extends Omit<DepositsResult, 'bundles'> {
  /** Lignes déposées, nos réponses aux demandes des autres comprises. */
  pushed: number;
  pulledBundles: number;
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

/** La réponse à une requête et son texte. `delai` : le temps laissé au relais pour commencer à répondre. */
async function appeler(url: string, init: RequestInit, delai: number): Promise<{ res: Response; texte: string }> {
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
  init.signal?.addEventListener('abort', arreter);
  if (init.signal?.aborted) arreter();
  try {
    const res = await attendre(fetch(adresseAppelee(url), { ...init, signal: coupe.signal }), delai);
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
async function demander(url: string, init: RequestInit, suite: string, delai = SILENCE): Promise<Record<string, unknown>> {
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
export async function lire({ url, site }: RelayRoom, after: number, init: RequestInit): Promise<Lecture> {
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
export async function deposer(room: RelayRoom, envelope: Envelope, init: RequestInit): Promise<{ id: number; generation: string }> {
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
async function supprimer(room: RelayRoom, init: RequestInit, corps: RequestInit = {}, poursuivre?: () => void): Promise<Record<string, unknown> | 'ferme' | undefined> {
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
async function effacer(room: RelayRoom, init: RequestInit): Promise<boolean> {
  const r = await supprimer(room, init);
  if (!r || r === 'ferme') return false;
  return r['generation'] === undefined ? r['latest'] === 0 : estUneGeneration(r['generation']) && estUnNumero(r['latest']);
}

/**
 * Ferme un salon : tout s'y efface, `envelope` y reste seule, et plus rien ne s'y dépose. Rend `deja` s'il l'était
 * déjà ; faux si le relais répond, mais ne sait pas le faire, ou a effacé sans ranger l'enveloppe.
 */
async function fermer(room: RelayRoom, envelope: Envelope, init: RequestInit, poursuivre: () => void): Promise<boolean | 'deja'> {
  const r = await supprimer(room, init, corpsDuDepot(room, envelope), poursuivre);
  return r === 'ferme' ? 'deja' : r !== undefined && estUnNumero(r['id']) && estUneGeneration(r['generation']);
}

/**
 * Laisse cette enveloppe pour dernier dépôt d'un salon : il se ferme avec elle ; un relais qui ne sait pas fermer la reçoit
 * comme un dépôt. Rend `deja`, sans rien y laisser, si le salon était déjà fermé. Lève, en le disant, si le relais ne répond pas (#933).
 */
export async function fermerAvec(room: RelayRoom, envelope: Envelope, init: RequestInit, suite: string): Promise<'fait' | 'deja'> {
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
export const reglage = (signal: AbortSignal | undefined, redirect: RelayConfig['redirect']): RequestInit => ({ signal: signal ?? null, ...(redirect ? { redirect } : {}) });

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
export async function eraseRelayDeposits(store: LedgerStore, { url, redirect }: RelayConfig, deviceName?: string, arret?: AbortSignal): Promise<boolean> {
  if (!hasDatasetKey(store) || needsNewInvitation(store)) return false;
  await announceKeyChange(store, deviceName, arret, redirect);
  try {
    return (await effacer(relayRoomAt(store, url), reglage(arret, redirect))) && !pendingKeyNotices(store).some((n) => n.relay === url);
  } catch {
    return false;
  }
}

/** Lit ce que les autres ont déposé dans un salon du jeu, depuis le début si `change`, et écrit ce qu'il apporte. `continuer` lève s'il ne faut plus rien écrire. */
export async function tirerDuSalon(store: LedgerStore, salon: RelayRoom, change: boolean, init: RequestInit, recevoir: ReturnType<typeof showingConflicts>, continuer: () => void): Promise<DepositsResult> {
  const curseur = change ? 0 : roomCursor(store, salon.url);
  let lu = await lire(salon, curseur, init);
  continuer();
  const restart = change || roomRestarted(store, lu);
  if (restart && curseur > 0) lu = await lire(salon, 0, init);
  const deposits = await openDeposits(store, lu.records);
  return recevoir(() => {
    continuer();
    return receiveDeposits(store, deposits, { ...lu, restart });
  });
}

/** Au-delà, un salon qui change à chaque échange n'est pas un relais sur qui compter. */
const TOURS = 3;

/**
 * Un aller-retour complet : tirer et appliquer les dépôts des autres, puis déposer nos nouveautés, notre
 * demande s'il nous manque quelque chose, et nos réponses aux leurs. `arret` l'interrompt : plus rien ne se
 * reçoit ni ne se dépose, et un prochain échange le reprend. Sans la clé du jeu, rien ne part ; si elle a été
 * remplacée, plus rien ne se lit ni ne se dépose dans son salon (#742).
 *
 * Un salon vidé, ou remis à une copie plus ancienne, se relit depuis le début, et tout notre état s'y redépose, même s'il
 * change entre la lecture et le dépôt (#673). `recu` reçoit ce que chaque lecture a donné, avant tout dépôt :
 * c'est écrit, même si le dépôt échoue ensuite (I10). `annoncer` : dire d'abord aux anciens salons que la clé a
 * été remplacée ; faux quand on relit souvent, pour qu'un ancien relais muet ne retarde rien (#31). `depose` reçoit
 * chaque message que le relais a accepté dans ce salon. `montrer` montre les conflits avant que rien de ce qui est
 * reçu ne s'écrive, ni que rien d'autre ne se dépose (#224) ; sans lui, ils se rendent avec ce qui est écrit.
 */
export async function relaySync(store: LedgerStore, cfg: RelayConfig, deviceName?: string, arret?: AbortSignal, recu?: (lecture: DepositsResult) => void, annoncer = true, depose?: (message: DataMessage) => void, montrer?: ShowConflicts): Promise<RelayResult> {
  const refus = relayAddressProblem(cfg.url);
  if (refus) throw new Error(refus);
  const salon = relayRoomAt(store, cfg.url);
  const kid = keyId(store);
  const init = reglage(arret, cfg.redirect);
  if (annoncer) await announceKeyChange(store, deviceName, arret, cfg.redirect);
  /** Ce qui vient de ce salon, ou y part, ne vaut que pour sa clé : elle a pu changer pendant une attente. */
  const continuer = () => {
    arret?.throwIfAborted();
    if (keyId(store) !== kid) throw new Error('La clé a changé pendant l’échange : synchronisez de nouveau.');
  };
  continuer();
  const total: RelayResult = { pushed: 0, pulledBundles: 0, applied: 0, conflicts: [], heard: [], asking: [], keyReplaced: true, skipped: 0, tooRecent: false };
  if (needsNewInvitation(store)) return total;

  const recevoir = showingConflicts(store, montrer, arret);
  /** Lit le salon, et écrit ce qu'il apporte. */
  const tirer = async (change: boolean) => {
    const r = await tirerDuSalon(store, salon, change, init, recevoir, continuer);
    total.pulledBundles += r.bundles;
    total.applied += r.applied;
    total.conflicts.push(...r.conflicts);
    total.heard.push(...r.heard);
    total.asking.push(...r.asking);
    total.skipped += r.skipped;
    if (r.unknownAuthors) total.unknownAuthors = (total.unknownAuthors ?? 0) + r.unknownAuthors;
    total.keyReplaced = r.keyReplaced;
    total.tooRecent = r.tooRecent;
    recu?.(r);
  };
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
      await tirer(true);
      if (total.keyReplaced) return true;
      throw err;
    }
  };
  await tirer(false);
  for (let tour = 1; !(await pousserOuRelire()); tour++) {
    if (tour === TOURS) throw new Error('Le relais ne garde pas ce qu’il reçoit : ses dépôts disparaissent pendant l’échange. Vos données ne changent pas ; synchronisez de nouveau, ou changez de relais.');
    await tirer(true);
  }
  setRelayAddress(store, cfg.url);
  return total;
}
