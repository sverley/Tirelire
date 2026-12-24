/**
 * Client du relais : dépose chiffré ce que le relais n'a pas encore reçu de nous, tire et applique
 * ce que les autres y ont déposé (delta d'état, D58). Chiffrement AES-GCM avec une clé dérivée
 * (PBKDF2) de la phrase du foyer ; le relais ne voit jamais la phrase ni le contenu. Les curseurs
 * sont propres à l'instance : ils ne sont pas dans le fichier.
 */
import { checkBundle, checkSameDataset, CLE_RELAIS_DEPOSE, CLE_RELAIS_RETIRE, exportBundle, importBundle, type ClockAhead, type Conflict, type Knowledge, type LedgerStore, type StateBundle } from '@tirelire/core';

export interface RelayConfig {
  url: string;
  room: string;
  passphrase: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

async function deriveKey(passphrase: string, room: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('tirelire:' + room), iterations: 200_000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function b64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function encrypt(key: CryptoKey, text: string): Promise<{ iv: string; blob: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return { iv: b64(iv), blob: b64(new Uint8Array(ct)) };
}

async function decrypt(key: CryptoKey, iv: string, blob: string): Promise<string> {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) as BufferSource }, key, unb64(blob) as BufferSource);
  return dec.decode(pt);
}

export function newRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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
 * l'interrompt : plus rien ne se reçoit ni ne se dépose, et un prochain échange le reprend.
 */
export async function relaySync(store: LedgerStore, cfg: RelayConfig, deviceName?: string, arret?: AbortSignal): Promise<RelayResult> {
  const base = cfg.url.replace(/\/+$/, '') + '/r/' + encodeURIComponent(cfg.room);
  const key = await deriveKey(cfg.passphrase, cfg.room);

  // Tirer d'abord, tout vérifier avant de rien appliquer : un dépôt d'un autre format arrête
  // l'échange, et rien n'est reçu ni déposé ; un dépôt d'un autre jeu de données aussi (D100).
  const after = Number(store.getLocal(CLE_RELAIS_RETIRE) ?? 0);
  const res = await fetch(`${base}?site=${encodeURIComponent(store.siteId)}&after=${after}`, { signal: arret ?? null });
  if (!res.ok) throw new Error(`Relais : ${res.status}`);
  const { records } = (await res.json()) as { records: Array<{ id: number; site: string; iv: string; blob: string }> };
  const bundles: StateBundle[] = [];
  let last = after;
  for (const r of records) {
    let text: string;
    try {
      text = await decrypt(key, r.iv, r.blob);
    } catch {
      throw new Error('Phrase de chiffrement incorrecte (ou paquet corrompu).');
    }
    let b: unknown;
    try {
      b = JSON.parse(text);
    } catch {
      throw new Error('Paquet du relais illisible. Rien n’a été reçu.');
    }
    checkBundle(b);
    bundles.push(b);
    last = Math.max(last, r.id);
  }
  arret?.throwIfAborted();
  checkSameDataset(store, bundles);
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
    const { iv, blob } = await encrypt(key, JSON.stringify(bundle));
    arret?.throwIfAborted();
    const res2 = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ site: store.siteId, iv, blob }), signal: arret ?? null });
    if (!res2.ok) throw new Error(`Relais : ${res2.status}`);
    store.setLocal(CLE_RELAIS_DEPOSE, JSON.stringify(bundle.knowledge));
  }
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
