/**
 * Client du relais : dépose sous enveloppe ce que le relais n'a pas encore reçu de nous, tire et applique
 * ce que les autres y ont déposé (delta d'état, D58). Le salon vient de la clé du jeu (#740) : l'utilisateur
 * ne donne que l'adresse, et le relais ne voit ni la clé ni le contenu. Les curseurs sont propres à
 * l'instance : ils ne sont pas dans le fichier.
 */
import { checkBundle, CLE_RELAIS_DEPOSE, CLE_RELAIS_RETIRE, ENVELOPE_FORMAT, ENVELOPE_VERSION, exportBundle, importBundle, keyId, openMessage, relayRoom, sealMessage, setRelayAddress, type ClockAhead, type Conflict, type Knowledge, type LedgerStore, type StateBundle } from '@tirelire/core';

export interface RelayConfig {
  url: string;
}

export interface RelayResult {
  pushed: number;
  pulledBundles: number;
  applied: number;
  /** Lignes modifiées des deux côtés : la version retenue et l'écartée. */
  conflicts: Conflict[];
  /** Les instances dont un paquet a été reçu, dans l'ordre, chacune avec son heure si elle était très en avance. */
  heard: Array<{ site: string; clockAhead?: ClockAhead }>;
}

/**
 * Un aller-retour complet : déposer nos nouveautés, tirer et appliquer celles des autres. `arret`
 * l'interrompt : plus rien ne se reçoit ni ne se dépose, et un prochain échange le reprend. Sans la clé du
 * jeu, rien ne part.
 */
export async function relaySync(store: LedgerStore, cfg: RelayConfig, deviceName?: string, arret?: AbortSignal): Promise<RelayResult> {
  const base = cfg.url.replace(/\/+$/, '') + '/r/' + relayRoom(store);

  // Tirer d'abord, tout vérifier avant de rien appliquer : un dépôt d'un autre format arrête
  // l'échange, et rien n'est reçu ni déposé ; un dépôt d'un autre jeu de données aussi (D100).
  const after = Number(store.getLocal(CLE_RELAIS_RETIRE) ?? 0);
  const res = await fetch(`${base}?site=${encodeURIComponent(store.siteId)}&after=${after}`, { signal: arret ?? null });
  if (!res.ok) throw new Error(`Relais : ${res.status}`);
  const { records } = (await res.json()) as { records: Array<{ id: number; site: string; iv: string; blob: string }> };
  const bundles: StateBundle[] = [];
  let last = after;
  for (const r of records) {
    // Le relais ne garde que l'`iv` et le `blob` (#673) : le reste se sait, puisque le salon vient de la même clé.
    const b = await openMessage(store, { format: ENVELOPE_FORMAT, v: ENVELOPE_VERSION, kid: keyId(store), iv: r.iv, blob: r.blob });
    checkBundle(b);
    bundles.push(b);
    last = Math.max(last, r.id);
  }
  arret?.throwIfAborted();
  let applied = 0;
  const conflicts: Conflict[] = [];
  const heard: RelayResult['heard'] = [];
  // Tous les paquets, ou aucun : une ligne illisible dans l'un ne laisse rien des autres, ni leur jeu.
  store.toutOuRien(() => {
    for (const b of bundles) {
      const r = importBundle(store, b);
      applied += r.applied;
      conflicts.push(...r.conflicts);
      heard.push({ site: b.site, ...(r.clockAhead ? { clockAhead: r.clockAhead } : {}) });
    }
    store.setLocal(CLE_RELAIS_RETIRE, String(last));
  });

  // Déposer ce que le relais n'a pas encore reçu de nous.
  const pushed = readKnowledge(store.getLocal(CLE_RELAIS_DEPOSE));
  const bundle = exportBundle(store, pushed, deviceName);
  if (bundle.rows.length) {
    const { iv, blob } = await sealMessage(store, bundle);
    arret?.throwIfAborted();
    const res2 = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: store.siteId, iv, blob }), signal: arret ?? null });
    if (!res2.ok) throw new Error(`Relais : ${res2.status}`);
    store.setLocal(CLE_RELAIS_DEPOSE, JSON.stringify(bundle.knowledge));
  }
  setRelayAddress(store, cfg.url);
  return { pushed: bundle.rows.length, pulledBundles: records.length, applied, conflicts, heard };
}

function readKnowledge(json: string | undefined): Knowledge {
  try {
    const k = JSON.parse(json ?? '{}') as Knowledge;
    return k && typeof k === 'object' ? k : {};
  } catch {
    return {};
  }
}
