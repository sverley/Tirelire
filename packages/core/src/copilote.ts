/**
 * Le copilote (D103, #614) : le LLM que l'utilisateur renseigne. Son réglage, son accord, et la seule façon
 * de parler à son service — le langage des API compatibles OpenAI (« chat completions »).
 *
 * Le réglage décrit l'instance (D58) : il se garde avec son état, à côté du fichier, jamais dedans. Rien ne
 * part sans accord pour l'adresse appelée (I7) : `sendToCopilot` le vérifie, et tout envoi passe par elle.
 */
import { addressProblem, isThisMachine } from './adresse.js';
import type { InstanceState, LedgerStore } from './store.js';

/** Clé, dans l'état de l'instance, du réglage du copilote. */
const CLE_COPILOTE = 'copilote';

export interface CopilotSettings {
  /** L'adresse telle que l'utilisateur l'a donnée, sans blancs autour ni « / » finaux. */
  address: string;
  model?: string;
  key?: string;
  /** L'adresse appelée que l'utilisateur a acceptée ; l'accord ne vaut que pour elle. */
  accepted?: string;
}

// ── Le réglage ────────────────────────────────────────────────────────────────────────────────

const nettoyer = (address: string) => address.trim().replace(/\/+$/, '');

/** L'adresse où partent les échanges, telle que le navigateur l'appelle ; rien si l'adresse ne peut pas servir. */
export function copilotCalledAddress(address: string): string | undefined {
  const a = nettoyer(address);
  if (copilotAddressProblem(a)) return undefined;
  const lue = nettoyer(new URL(a).href);
  return lue.endsWith('/chat/completions') ? lue : `${lue}/chat/completions`;
}

/** Pourquoi cette adresse ne peut pas être celle d'un copilote, et quoi corriger ; rien si elle le peut. */
export function copilotAddressProblem(address: string): string | undefined {
  const a = nettoyer(address);
  if (!a) return 'Il manque l’adresse du service : copiez celle que sa documentation dit « compatible OpenAI ».';
  const probleme = addressProblem(a);
  if (probleme === 'invalid') return 'Ce n’est pas l’adresse d’un service : elle commence par https://, ou par http:// pour un LLM qui tourne sur cet appareil. Copiez-la en entier, sans espace.';
  if (probleme === 'insecure') return 'Cette adresse commence par http:// : vos échanges y passeraient sans protection. Utilisez l’adresse en https:// de ce service ; http:// ne sert que pour un LLM qui tourne sur cet appareil même (localhost ou 127.0.0.1).';
  if (/[?#]/.test(a)) return 'Cette adresse porte un « ? » ou un « # » : retirez-le, avec ce qui le suit. Une clé se donne dans son propre champ.';
  const { username, password } = new URL(a);
  if (username || password) return 'Cette adresse porte un identifiant ou un mot de passe : retirez ce qui précède « @ ». Une clé se donne dans son propre champ.';
  return undefined;
}

const texteOuRien = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** Le copilote renseigné sur cette instance ; rien s'il n'y en a pas. */
export function readCopilot(store: LedgerStore): CopilotSettings | undefined {
  let lu: Record<string, unknown> | null;
  try {
    lu = JSON.parse(store.getLocal(CLE_COPILOTE) ?? 'null') as Record<string, unknown> | null;
  } catch {
    return undefined;
  }
  const address = texteOuRien(lu?.['address']);
  if (!lu || !address || copilotAddressProblem(address)) return undefined;
  const model = texteOuRien(lu['model']);
  const key = texteOuRien(lu['key']);
  const accepted = texteOuRien(lu['accepted']);
  return { address, ...(model ? { model } : {}), ...(key ? { key } : {}), ...(accepted ? { accepted } : {}) };
}

/** L'utilisateur a-t-il accepté que ses échanges partent à l'adresse appelée ? */
export function copilotAccepted(s: CopilotSettings): boolean {
  return !!s.accepted && s.accepted === copilotCalledAddress(s.address);
}

export type CopilotSaved =
  | { ok: false; field: 'address' | 'key'; message: string }
  /** `moved` : une autre adresse est appelée ; l'accord et la clé de la précédente sont oubliés. */
  | { ok: true; moved: boolean };

/**
 * Enregistre l'adresse, le modèle et la clé ensemble, ou rien. Une clé vide garde celle qui est enregistrée.
 * Une autre adresse appelée oublie l'accord et l'ancienne clé : la clé d'un service ne part pas chez un autre.
 */
export function saveCopilot(store: LedgerStore, asked: { address: string; model?: string; key?: string }): CopilotSaved {
  const message = copilotAddressProblem(asked.address);
  if (message) return { ok: false, field: 'address', message };
  const nouvelle = asked.key?.trim();
  // Un en-tête ne porte pas ces caractères : la requête ne partirait pas.
  if (nouvelle && !/^[\x21-\x7e]+$/.test(nouvelle)) return { ok: false, field: 'key', message: 'Cette clé porte une espace ou un caractère qu’une clé n’a pas : copiez-la de nouveau, en entier, sans rien autour.' };
  const address = nettoyer(asked.address);
  const avant = readCopilot(store);
  const meme = !!avant && copilotCalledAddress(avant.address) === copilotCalledAddress(address);
  const key = nouvelle || (meme ? avant.key : undefined);
  const model = asked.model?.trim();
  const accepted = meme ? avant.accepted : undefined;
  const reglage: CopilotSettings = { address, ...(model ? { model } : {}), ...(key ? { key } : {}), ...(accepted ? { accepted } : {}) };
  store.setLocal(CLE_COPILOTE, JSON.stringify(reglage));
  return { ok: true, moved: !!avant && !meme };
}

/** L'utilisateur accepte que ses échanges partent à l'adresse appelée, celle que l'avertissement nomme. */
export function acceptCopilot(store: LedgerStore): void {
  const s = readCopilot(store);
  if (s) store.setLocal(CLE_COPILOTE, JSON.stringify({ ...s, accepted: copilotCalledAddress(s.address) }));
}

/** Retire le copilote : l'adresse, le modèle, la clé et l'accord. */
export function removeCopilot(store: LedgerStore): void {
  store.setLocal(CLE_COPILOTE, undefined);
}

/** L'état d'une instance sans son copilote : « Tout effacer » le retire aussi (D103). */
export function instanceWithoutCopilot(instance: InstanceState): InstanceState {
  const { [CLE_COPILOTE]: _copilote, ...local } = instance.local ?? {};
  return { ...instance, local };
}

/** Le service, comme un bouton le nomme : son hôte. */
export function copilotService(s: CopilotSettings): string {
  return new URL(s.address).host;
}

/** Ce qui se dit avant l'accord (D103) : où cela part, ce qui part, qui le lit, quand, et ce qui ne part jamais. */
export function copilotWarning(s: CopilotSettings): string[] {
  return [
    `Vos échanges partiront à cette adresse : ${copilotCalledAddress(s.address)}`,
    `Ce qui partira quand vous lui parlerez : vos messages, et ce que l’application lit pour y répondre — soldes, montants, noms des comptes et leurs numéros, libellés d’opérations.${s.key ? ' Votre clé part avec, pour que le service vous reconnaisse.' : ''}`,
    isThisMachine(s.address)
      ? 'Ce LLM tourne sur cet appareil : l’application n’envoie rien hors de l’appareil. Ce que ce programme fait ensuite de ce qu’il reçoit ne dépend pas d’elle.'
      : 'Le service le lit en clair, et peut le garder selon ses propres règles.',
    'Rien ne part sans un message de vous ou un essai, et l’essai ne porte aucune de vos données.',
    'Ce qui ne part jamais : votre fichier, une sauvegarde, les clés de la synchronisation.',
  ];
}

// ── Parler au service ─────────────────────────────────────────────────────────────────────────

export interface CopilotSending {
  /** Interrompt l'envoi : l'utilisateur l'arrête, ou la page perd la main. */
  signal?: AbortSignal;
  /** Remplace `fetch`, pour un test. */
  fetch?: typeof fetch;
}

/**
 * Envoie `corps` au service, à l'adresse appelée et nulle part ailleurs : la seule façon de lui parler. Refuse
 * sans accord pour cette adresse. Aucun cookie ne part, et une redirection n'est pas suivie. `corps` ne nomme pas le modèle : le réglage le dit, s'il en a un.
 */
export async function sendToCopilot(s: CopilotSettings, corps: Record<string, unknown>, { signal, fetch: appeler = globalThis.fetch }: CopilotSending = {}): Promise<Response> {
  const adresse = copilotCalledAddress(s.address);
  if (!adresse || !copilotAccepted(s)) throw new Error('Le copilote n’a pas votre accord pour cette adresse : rien n’est parti.');
  signal?.throwIfAborted();
  return appeler(adresse, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(s.key ? { authorization: `Bearer ${s.key}` } : {}) },
    body: JSON.stringify({ ...(s.model ? { model: s.model } : {}), ...corps }),
    credentials: 'omit',
    redirect: 'manual',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  });
}

// ── L'essai ───────────────────────────────────────────────────────────────────────────────────

const COMMANDE_D_ESSAI = 'essai_du_copilote';

/** Ce que l'essai envoie, toujours le même : rien des données, de leur présence ni de l'instance (I7). */
const CORPS_DE_L_ESSAI = {
  messages: [{ role: 'user', content: `Ceci est un essai de connexion. Appelle la commande ${COMMANDE_D_ESSAI} avec le mot « bonjour », sans rien répondre d’autre.` }],
  tools: [
    {
      type: 'function',
      function: {
        name: COMMANDE_D_ESSAI,
        description: 'Une commande factice, qui montre seulement que les commandes peuvent être appelées.',
        parameters: { type: 'object', properties: { mot: { type: 'string', description: 'Le mot demandé.' } }, required: ['mot'] },
      },
    },
  ],
};

export type CopilotTrialOutcome =
  | 'ready' // il a appelé la commande factice
  | 'noCommands' // il répond sans l'appeler
  | 'keyRefused' // 401, 403
  | 'notFound' // 404
  | 'refused' // un autre refus
  | 'redirected' // il renvoie ailleurs : rien n'y est parti
  | 'otherLanguage' // la réponse n'est pas celle d'une API compatible OpenAI
  | 'permission' // le navigateur n'a pas la permission d'accéder à la machine
  | 'unreadable'; // aucune réponse lisible

export interface CopilotTrial {
  outcome: CopilotTrialOutcome;
  /** Le code du refus. */
  status?: number;
  /** Ce que le service dit de son refus : du texte seul, coupé, sans la clé. */
  message?: string;
}

const LONGUEUR_DU_MESSAGE = 300;

/** Le message d'un service, prêt à s'afficher : la clé masquée avant toute coupe, sans caractère invisible, coupé s'il est long. */
function direDuService(brut: string, key: string | undefined): string | undefined {
  let texte = brut;
  if (key) {
    const formes = new Set([key, encodeURIComponent(key), JSON.stringify(key).slice(1, -1), key.replaceAll('/', '\\/')]);
    for (const f of formes) texte = texte.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '•••');
  }
  texte = texte.replace(/[\p{C}\s]+/gu, ' ').trim();
  const caracteres = [...texte];
  return caracteres.length > LONGUEUR_DU_MESSAGE ? `${caracteres.slice(0, LONGUEUR_DU_MESSAGE).join('')}…` : texte || undefined;
}

const objet = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);

/** Ce que dit le corps d'un refus : son message, là où ces services le mettent ; un texte simple tel quel ; une page, rien. */
function messageDuRefus(texte: string, lu: unknown): string {
  const o = objet(lu);
  const e = o?.['error'];
  const dit = [objet(e)?.['message'], e, o?.['message'], o?.['detail']].find((v): v is string => typeof v === 'string');
  return dit ?? (lu === undefined && !texte.trimStart().startsWith('<') ? texte : '');
}

function lireJSON(texte: string): unknown {
  try {
    return JSON.parse(texte) as unknown;
  } catch {
    return undefined;
  }
}

/** La réponse du service, jugée : sait-il appeler une commande, et sinon que manque-t-il ? */
async function juger(res: Response, key: string | undefined): Promise<CopilotTrial> {
  if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) return { outcome: 'redirected' };
  const texte = await res.text();
  const lu = lireJSON(texte);
  const choix = objet(lu)?.['choices'];
  // Certains services répondent 200 avec une erreur dans le corps : c'est un refus.
  const refus = !res.ok || (choix === undefined && !!objet(lu)?.['error']);
  if (refus) {
    const message = direDuService(messageDuRefus(texte, lu), key);
    const outcome = res.status === 401 || res.status === 403 ? 'keyRefused' : res.status === 404 ? 'notFound' : 'refused';
    const code = objet(objet(lu)?.['error'])?.['code'];
    return { outcome, status: res.ok && typeof code === 'number' ? code : res.status, ...(message ? { message } : {}) };
  }
  const reponse = objet(Array.isArray(choix) ? objet(choix[0])?.['message'] : undefined);
  if (!reponse) return { outcome: 'otherLanguage' };
  const appels = Array.isArray(reponse['tool_calls']) ? reponse['tool_calls'] : [];
  return { outcome: appels.some((a) => objet(objet(a)?.['function'])?.['name'] === COMMANDE_D_ESSAI) ? 'ready' : 'noCommands' };
}

/**
 * Essaie le copilote : une seule requête, à l'adresse appelée. Rend ce qui s'est passé ; interrompu, lève la
 * raison de l'interruption, même si une réponse est arrivée entre-temps. `machineRefusee` dit, quand rien ne
 * répond, si le navigateur refuse à la page l'accès à la machine même.
 */
export async function tryCopilot(s: CopilotSettings, sending: CopilotSending & { machineRefusee?: () => Promise<boolean> } = {}): Promise<CopilotTrial> {
  if (!copilotAccepted(s)) throw new Error('Le copilote n’a pas votre accord pour cette adresse : rien n’est parti.');
  let essai: CopilotTrial;
  try {
    essai = await juger(await sendToCopilot(s, CORPS_DE_L_ESSAI, sending), s.key);
  } catch {
    sending.signal?.throwIfAborted();
    essai = { outcome: isThisMachine(s.address) && (await sending.machineRefusee?.()) ? 'permission' : 'unreadable' };
  }
  sending.signal?.throwIfAborted();
  return essai;
}

/** Ce que dit un essai : le constat, et ce qu'il y a à faire. */
export function copilotTrialText({ outcome, status }: CopilotTrial): { title: string; todo: string } {
  switch (outcome) {
    case 'ready':
      return { title: 'Le copilote est prêt.', todo: 'Le service répond et sait se servir des commandes de l’application.' };
    case 'noCommands':
      return { title: 'Le service répond, mais ce modèle ne sait pas se servir des commandes.', todo: 'Il ne pourra rien lire de vos comptes. Choisissez un autre modèle, qui sait appeler des outils.' };
    case 'keyRefused':
      return { title: `La clé manque ou est refusée par le service (code ${status}).`, todo: 'Copiez de nouveau la clé que le service vous donne, enregistrez-la, puis refaites l’essai.' };
    case 'notFound':
      return { title: `L’adresse ou le modèle n’existe pas chez ce service (code ${status}).`, todo: 'Vérifiez l’adresse « compatible OpenAI » et le nom exact du modèle dans la documentation du service.' };
    case 'refused':
      return { title: `Le service refuse (code ${status}).`, todo: 'Son message dit pourquoi, s’il en donne un. Corrigez le réglage, ou refaites l’essai plus tard.' };
    case 'redirected':
      return { title: 'Le service renvoie vers une autre adresse.', todo: 'La redirection n’a pas été suivie, et rien n’est parti ailleurs. Renseignez la bonne adresse, celle que donne la documentation du service.' };
    case 'otherLanguage':
      return { title: 'Cette adresse ne parle pas le langage attendu.', todo: 'La réponse n’est pas celle d’une API compatible OpenAI. Cherchez cette adresse-là dans la documentation du service.' };
    case 'permission':
      return { title: 'Votre navigateur refuse à Tirelire l’accès à cet appareil.', todo: 'Rendez-lui cette permission dans les réglages du site, que le navigateur ouvre depuis l’icône à gauche de l’adresse, puis refaites l’essai.' };
    case 'unreadable':
      return {
        title: 'Aucune réponse lisible.',
        todo: 'Plusieurs causes sont possibles : pas de réseau, un service arrêté, une adresse fausse, ou un service qui n’accepte pas les appels de cette application. Pour cette dernière, autorisez l’adresse de Tirelire dans les réglages du service.',
      };
  }
}
