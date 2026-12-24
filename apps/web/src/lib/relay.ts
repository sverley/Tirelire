/**
 * Client du relais : tire ce que les autres instances y ont déposé, puis y dépose, sous enveloppe, ce que le
 * cœur dit de déposer (`receiveDeposits`, `nextDeposit`, #741). Le salon vient de la clé du jeu (#740) :
 * l'utilisateur ne donne que l'adresse, et le relais ne voit ni la clé ni le contenu.
 */
import {
  ENVELOPE_FORMAT, ENVELOPE_VERSION, isKeyReplacedMessage, keyId, lastDepositRead, needsNewInvitation, nextDeposit, openMessage, pendingKeyNotices, receiveDeposits, relayRoom, sealMessage, setRelayAddress,
  type Conflict, type Deposit, type DepositsResult, type Envelope, type LedgerStore,
} from '@tirelire/core';

export interface RelayConfig {
  url: string;
}

export interface RelayResult {
  /** Lignes déposées, nos réponses aux demandes des autres comprises. */
  pushed: number;
  pulledBundles: number;
  applied: number;
  /** Lignes modifiées des deux côtés : la version retenue et l'écartée. */
  conflicts: Conflict[];
  /** Les instances dont un dépôt a été reçu, dans l'ordre, chacune avec son heure si elle était très en avance. */
  heard: DepositsResult['heard'];
  /** La clé de ce jeu a été remplacée : rien n'a été déposé, et il faut une nouvelle invitation (#742). */
  keyReplaced: boolean;
}

const salonDe = (relais: string, salon: string) => `${relais.replace(/\/+$/, '')}/r/${salon}`;

/** Le relais ne garde que l'`iv` et le `blob` d'une enveloppe (#673). Rend le numéro du dépôt. */
async function deposer(salon: string, site: string, { iv, blob }: Envelope, signal?: AbortSignal): Promise<number> {
  const res = await fetch(salon, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site, iv, blob }), signal: signal ?? null });
  if (!res.ok) throw new Error(`Relais : ${res.status}`);
  return Number(((await res.json()) as { id?: unknown }).id);
}

/** Au-delà, un ancien relais qui ne répond pas ne retient plus la synchronisation, en millisecondes. */
const ATTENTE_ANNONCE = 10_000;

/**
 * Dit aux anciens salons que la clé a été remplacée, s'il en reste à prévenir (#742). Un relais qui ne répond
 * pas n'est pas une erreur : son annonce part à une synchronisation suivante. Rend faux s'il en reste.
 */
export async function announceKeyChange(store: LedgerStore, deviceName?: string, arret?: AbortSignal): Promise<boolean> {
  let toutes = true;
  for (const { relay, room, seal, accepted } of pendingKeyNotices(store, deviceName)) {
    try {
      const enveloppe = await seal();
      arret?.throwIfAborted();
      await deposer(salonDe(relay, room), store.siteId, enveloppe, AbortSignal.timeout(ATTENTE_ANNONCE));
      arret?.throwIfAborted();
      accepted();
    } catch {
      toutes = false;
    }
  }
  return toutes;
}

/**
 * Un aller-retour complet : tirer et appliquer les dépôts des autres, puis déposer nos nouveautés, notre
 * demande s'il nous manque quelque chose, et nos réponses aux leurs. `arret` l'interrompt : plus rien ne se
 * reçoit ni ne se dépose, et un prochain échange le reprend. Sans la clé du jeu, rien ne part ; si elle a été
 * remplacée, plus rien ne se lit ni ne se dépose dans son salon (#742).
 */
export async function relaySync(store: LedgerStore, cfg: RelayConfig, deviceName?: string, arret?: AbortSignal): Promise<RelayResult> {
  const base = salonDe(cfg.url, relayRoom(store));
  const kid = keyId(store);
  await announceKeyChange(store, deviceName, arret);
  /** Ce qui vient de ce salon, ou y part, ne vaut que pour sa clé : elle a pu changer pendant une attente. */
  const continuer = () => {
    arret?.throwIfAborted();
    if (keyId(store) !== kid) throw new Error('La clé a changé pendant l’échange : synchronisez de nouveau.');
  };
  continuer();
  if (needsNewInvitation(store)) return { pushed: 0, pulledBundles: 0, applied: 0, conflicts: [], heard: [], keyReplaced: true };

  // Tout lire avant de rien appliquer : un dépôt d'un autre format, ou d'un autre jeu de données (D100),
  // arrête l'échange, et rien n'est reçu ni déposé.
  const res = await fetch(`${base}?site=${encodeURIComponent(store.siteId)}&after=${lastDepositRead(store)}`, { signal: arret ?? null });
  if (!res.ok) throw new Error(`Relais : ${res.status}`);
  const { records } = (await res.json()) as { records: Array<{ id: number; site: string; iv: string; blob: string }> };
  const deposits: Deposit[] = [];
  for (const r of records.sort((a, b) => a.id - b.id)) {
    // Le relais ne garde que l'`iv` et le `blob` (#673) : le reste se sait, puisque le salon vient de la même clé.
    const message = await openMessage(store, { format: ENVELOPE_FORMAT, v: ENVELOPE_VERSION, kid, iv: r.iv, blob: r.blob });
    deposits.push({ id: r.id, message });
    // Ce qui suit ne se lit pas, même illisible : personne ne peut empêcher de l'apprendre.
    if (isKeyReplacedMessage(message)) break;
  }
  continuer();
  const { bundles, applied, conflicts, heard, keyReplaced } = receiveDeposits(store, deposits);

  let pushed = 0;
  for (let depot = nextDeposit(store, deviceName); depot; depot = nextDeposit(store, deviceName)) {
    const { message, accepted } = depot;
    const enveloppe = await sealMessage(store, message);
    continuer();
    const id = await deposer(base, store.siteId, enveloppe, arret);
    continuer();
    accepted(id);
    if (message.type === 'lignes') pushed += message.rows.length;
  }
  setRelayAddress(store, cfg.url);
  return { pushed, pulledBundles: bundles, applied, conflicts, heard, keyReplaced };
}
