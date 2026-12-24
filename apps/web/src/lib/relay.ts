/**
 * Client du relais : tire ce que les autres instances y ont déposé, puis y dépose, sous enveloppe, ce que le
 * cœur dit de déposer (`receiveDeposits`, `nextDeposit`, #741). Le salon vient de la clé du jeu (#740) :
 * l'utilisateur ne donne que l'adresse, et le relais ne voit ni la clé ni le contenu.
 */
import {
  ENVELOPE_FORMAT, ENVELOPE_VERSION, keyId, lastDepositRead, nextDeposit, openMessage, receiveDeposits, relayRoom, sealMessage, setRelayAddress,
  type Conflict, type Deposit, type DepositsResult, type LedgerStore,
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
}

/**
 * Un aller-retour complet : tirer et appliquer les dépôts des autres, puis déposer nos nouveautés, notre
 * demande s'il nous manque quelque chose, et nos réponses aux leurs. `arret` l'interrompt : plus rien ne se
 * reçoit ni ne se dépose, et un prochain échange le reprend. Sans la clé du jeu, rien ne part.
 */
export async function relaySync(store: LedgerStore, cfg: RelayConfig, deviceName?: string, arret?: AbortSignal): Promise<RelayResult> {
  const base = cfg.url.replace(/\/+$/, '') + '/r/' + relayRoom(store);

  // Tout lire avant de rien appliquer : un dépôt d'un autre format, ou d'un autre jeu de données (D100),
  // arrête l'échange, et rien n'est reçu ni déposé.
  const res = await fetch(`${base}?site=${encodeURIComponent(store.siteId)}&after=${lastDepositRead(store)}`, { signal: arret ?? null });
  if (!res.ok) throw new Error(`Relais : ${res.status}`);
  const { records } = (await res.json()) as { records: Array<{ id: number; site: string; iv: string; blob: string }> };
  const deposits: Deposit[] = [];
  for (const r of records) {
    // Le relais ne garde que l'`iv` et le `blob` (#673) : le reste se sait, puisque le salon vient de la même clé.
    deposits.push({ id: r.id, message: await openMessage(store, { format: ENVELOPE_FORMAT, v: ENVELOPE_VERSION, kid: keyId(store), iv: r.iv, blob: r.blob }) });
  }
  arret?.throwIfAborted();
  const { bundles, applied, conflicts, heard } = receiveDeposits(store, deposits);

  let pushed = 0;
  for (let depot = nextDeposit(store, deviceName); depot; depot = nextDeposit(store, deviceName)) {
    const { message, accepted } = depot;
    const { iv, blob } = await sealMessage(store, message);
    arret?.throwIfAborted();
    const res2 = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: store.siteId, iv, blob }), signal: arret ?? null });
    if (!res2.ok) throw new Error(`Relais : ${res2.status}`);
    const { id } = (await res2.json()) as { id?: unknown };
    accepted(Number(id));
    if (message.type === 'lignes') pushed += message.rows.length;
  }
  setRelayAddress(store, cfg.url);
  return { pushed, pulledBundles: bundles, applied, conflicts, heard };
}
