/**
 * Lire la banque par Enable Banking (D109, #1000) : l'application déclarée, l'accord, les comptes et leurs liens, la
 * lecture des opérations et ce que chacune devient.
 *
 * Tout ce qui se garde ici décrit l'instance (D58) : à côté du fichier, jamais dedans. Rien ne part que par `joindre`,
 * à la seule adresse `BANK_SERVICE`, sur un geste que l'appelant a fait valider (I7). La clé privée signe ici, et ne
 * part jamais. Ce que la banque rend devient un relevé (`OfxLecture`), et suit le chemin de tout import.
 */
import { fromBase64Url, toBase64Url, webCrypto } from './chiffrement.js';
import { CLE_JOURNAL, clearBankLog, DEMANDES, noterLEchange } from './banque-journal.js';
import { CLE_OUVERTURE, couperLOuverture, memeBanque, oublierLaBanque, oublierLeCompte, oublierLeRefusDeLaCle } from './banque-ouverture-etat.js';
import { CLE_ATTENTE, remplacerLAttente } from './banque-attente.js';
import { listFigure, signedTotals, type ListFigure } from './chiffre-de-liste.js';
import { addDays, jourExistant, minDate, shortDate, todayISO } from './dates.js';
import { bankAccountId } from './ids.js';
import { newAccountRow } from './ecran-comptes.js';
import { RELEVE_ILLISIBLE, ReleveRefuse } from './ecran-import.js';
import { matchAccountByNumber, normalizeAccountNumber, type ParsedRow } from './importer.js';
import { alive, foldName, type Account, type Cents, type ISODate, type Id, type Ledger, type PendingOperation } from './model.js';
import type { OfxCompte, OfxLecture } from './ofx.js';
import { sansLaCle, valeurSansSecrets } from './secret-masque.js';
import type { InstanceState, LedgerStore } from './store.js';

/** La seule adresse où part ce qui concerne la banque ; aucun réglage ne la change. */
export const BANK_SERVICE = 'https://api.enablebanking.com';

/** Clé, dans l'état de l'instance, de ce qui concerne la banque. */
export const BANK_SETTINGS_KEY = 'banque';

/** Clé, dans l'état de l'instance, des empreintes des dernières adresses de retour servies (#1004) : jamais une adresse. */
const CLE_RETOUR_SERVI = 'banque-retour';

/** Combien d'empreintes se gardent, la plus ancienne partant la première. */
const RETOURS_GARDES = 20;

// ── Ce qui se garde ───────────────────────────────────────────────────────────────────────────

/** Une banque : son nom et son pays, tels qu'Enable Banking les donne. */
export interface BankName {
  name: string;
  country: string;
}

/** Un compte que l'accord ouvre. */
export interface BankAccount {
  /** `identification_hash` : le même d'un accord à l'autre. */
  key: string;
  /** L'identifiant du compte dans cette session seulement ; absent quand la banque ne le laisse pas lire. */
  uid?: string;
  name: string;
  /** L'IBAN, ou le numéro que la banque donne. */
  number?: string;
  currency: string;
  /** La banque le donne-t-elle comme une carte ? Absent d'un accord donné avant que cela se garde (#1086). */
  card?: boolean;
}

/** Une banque et son accord. */
export interface Bank extends BankName {
  sessionId: string;
  /** La fin de l'accord, horodatage ISO. */
  validUntil: string;
  /** Le service a dit l'accord fini avant sa date. */
  ended?: true;
  accounts: BankAccount[];
  /** De chaque compte de la banque, par sa clé, au compte de Tirelire ; vide : le lien a été ôté. */
  links: Record<string, Id>;
}

/** La demande d'accord en cours. */
export interface BankRequest extends BankName {
  state: string;
  validUntil: string;
}

export interface BankSettings {
  /** L'identifiant de l'application déclarée. */
  appId: string;
  /** La clé privée, PKCS#8, en base64url. */
  key: string;
  redirectUrl: string;
  /** L'utilisateur a accepté ce que dit `bankWarning`, pour le site de cette adresse de retour ; la ligne de commande, elle, fait valider chaque envoi. */
  accepted?: true;
  request?: BankRequest;
  banks: Bank[];
  /** L'utilisateur a dit qu'aucun compte de la banque n'était le compte principal : il ne s'en rattache plus d'office. */
  notMain?: true;
}

/** La devise d'un compte : l'euro quand la banque ne la précise pas, `XXX` compris, « aucune devise » (ISO 4217, #1086). */
const deviseDuCompte = (v: unknown): string => {
  const d = texte(v)?.toUpperCase();
  return d === undefined || d === 'XXX' ? 'EUR' : d;
};

/** Ce qui est renseigné sur cette instance, secrets compris ; rien s'il n'y a rien. Un accord gardé avec une devise non précisée se lit comme les autres. */
export function readBanking(store: LedgerStore): BankSettings | undefined {
  try {
    const lu = JSON.parse(store.getLocal(BANK_SETTINGS_KEY) ?? 'null') as BankSettings | null;
    if (!lu || typeof lu.appId !== 'string' || typeof lu.key !== 'string' || typeof lu.redirectUrl !== 'string' || !Array.isArray(lu.banks)) return undefined;
    return { ...lu, banks: lu.banks.map((b) => ({ ...b, accounts: b.accounts.map((c) => ({ ...c, currency: deviseDuCompte(c.currency) })) })) };
  } catch {
    return undefined;
  }
}

const garder = (store: LedgerStore, s: BankSettings): void => store.setLocal(BANK_SETTINGS_KEY, JSON.stringify(s));

/** L'état d'une instance sans rien de la banque : « Tout effacer » le retire aussi. */
export function instanceWithoutBanking(instance: InstanceState): InstanceState {
  const { [BANK_SETTINGS_KEY]: _banque, [CLE_RETOUR_SERVI]: _retour, [CLE_OUVERTURE]: _ouverture, [CLE_JOURNAL]: _journal, [CLE_ATTENTE]: _attente, ...local } = instance.local ?? {};
  return { ...instance, local };
}

/** L'accord de cette banque est-il fini, à cet instant ? */
export function bankAccessEnded(bank: Bank, now: number): boolean {
  return !!bank.ended || !(Date.parse(bank.validUntil) > now);
}

/** De combien de jours la fin d'un accord se prévient. */
const JOURS_DE_PREAVIS = 14;

/** L'accord de cette banque finit-il dans les quatorze jours ? Faux s'il est fini. */
export function bankAccessEndsSoon(bank: Bank, now: number): boolean {
  return !bankAccessEnded(bank, now) && Date.parse(bank.validUntil) - now <= JOURS_DE_PREAVIS * 86_400_000;
}

/** Ce qui se dit avant l'accord de l'utilisateur, une fois pour toutes les requêtes : où cela part, ce qui part, qui le lit, et ce qui ne part jamais (I7). */
export function bankWarning(s: Pick<BankSettings, 'redirectUrl'>): string[] {
  return [
    `Vos demandes partiront de cet appareil vers cette adresse, et vers elle seule : ${new URL(BANK_SERVICE).host}`,
    'Ce qui partira : un jeton qui identifie votre application, le choix de votre banque, votre accord et sa fin, et, pour un compte de la banque, la date depuis laquelle lire. Enable Banking et la banque le lisent.',
    'Ce qui reviendra : vos comptes et leurs opérations, que la banque donne à Enable Banking, et qu’Enable Banking donne à cet appareil. Aucune opération ne passe par un serveur de Tirelire.',
    `Le site de votre adresse de retour, ${new URL(s.redirectUrl).host}, verra passer le code de l’accord, et aucune opération. Rien n’ouvre ce code sans votre clé, qui ne quitte pas cet appareil.`,
    'Ce qui ne part jamais : votre clé, et ce que Tirelire contient — opérations, soldes, noms de vos comptes.',
    'Rien ne partira ensuite sans un geste de vous, sauf si vous choisissez que Tirelire lise la banque à son ouverture : il vous le demandera à part.',
  ];
}

/** L'utilisateur accepte ce que dit `bankWarning` : son accord se garde à côté du fichier, et s'efface avec la clé. */
export function acceptBank(store: LedgerStore): void {
  const s = readBanking(store);
  if (s) garder(store, { ...s, accepted: true });
}

// ── L'application déclarée ────────────────────────────────────────────────────────────────────

const IDENTIFIANT = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/** L'identifiant que porte le nom du fichier `.pem`, même renommé « … (1).pem » par un navigateur ; rien sinon. */
export function bankAppIdFromFileName(name: string): string | undefined {
  return IDENTIFIANT.exec(name)?.[0].toLowerCase();
}

/** L'en-tête DER d'un contenu de `n` octets. */
const der = (tag: number, contenu: number[] | Uint8Array): Uint8Array => {
  const n = contenu.length;
  const taille = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Uint8Array.from([tag, ...taille, ...contenu]);
};

/** Une clé « RSA PRIVATE KEY » (PKCS#1), dans l'enveloppe PKCS#8 que lit WebCrypto. */
function enPkcs8(pkcs1: Uint8Array): Uint8Array {
  const rsaEncryption = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  return der(0x30, [0x02, 0x01, 0x00, ...rsaEncryption, ...der(0x04, pkcs1)]);
}

const subtil = (): SubtleCrypto => webCrypto('La signature n’est pas disponible ici : ouvrez Tirelire par une adresse en https://. Rien n’est parti.');

const cleDeSignature = (pkcs8: Uint8Array): Promise<CryptoKey> => subtil().importKey('pkcs8', pkcs8 as BufferSource, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);

const CLE_ATTENDUE = 'Il faut la clé privée RSA de votre application, sans mot de passe : le fichier .pem qu’Enable Banking a déposé quand vous l’avez déclarée. Il s’ouvre sur « BEGIN PRIVATE KEY ».';

export type BankKeyRead = { ok: true; key: string } | { ok: false; message: string };

/** Lit le contenu d'un fichier `.pem` : la clé privée, prête à se garder, ou le refus, qui ne redit rien du contenu. */
export async function readBankKey(pem: string): Promise<BankKeyRead> {
  if (/BEGIN ENCRYPTED PRIVATE KEY|Proc-Type:\s*4,ENCRYPTED/.test(pem)) return { ok: false, message: `Cette clé est protégée par un mot de passe. ${CLE_ATTENDUE}` };
  const bloc = /-----BEGIN (RSA )?PRIVATE KEY-----([\sA-Za-z0-9+/=]+)-----END \1?PRIVATE KEY-----/.exec(pem);
  const refus: BankKeyRead = { ok: false, message: `Ce fichier n’est pas une clé privée RSA lisible. ${CLE_ATTENDUE}` };
  const s = subtil();
  const octets = bloc && fromBase64Url(bloc[2]!.replace(/[\s=]/g, '').replace(/\+/g, '-').replace(/\//g, '_'));
  if (!octets) return refus;
  const pkcs8 = bloc[1] ? enPkcs8(octets) : octets;
  try {
    await s.sign('RSASSA-PKCS1-v1_5', await cleDeSignature(pkcs8), new Uint8Array(1));
  } catch {
    return refus;
  }
  return { ok: true, key: toBase64Url(pkcs8) };
}

/** Pourquoi cette adresse ne peut pas être l'adresse de retour ; rien si elle le peut. */
export function bankRedirectProblem(address: string): string | undefined {
  let u: URL | undefined;
  try {
    u = new URL(address);
  } catch {
    /* dit ci-dessous */
  }
  if (!u || /\s/.test(address) || u.protocol !== 'https:' || u.username || u.password || u.hash)
    return 'L’adresse de retour commence par https:// : recopiez exactement celle que vous avez déclarée chez Enable Banking.';
  return undefined;
}

export type BankSaved = { ok: true } | { ok: false; field: 'appId' | 'redirectUrl'; message: string };

/** Garde l'application déclarée. L'acceptation ne vaut que pour le site de retour qu'elle a nommé : un autre la redemande. Une autre application ne remplace pas la première tant qu'une banque tient par elle : ses accords ne servent qu'à elle. */
export function saveBankApp(store: LedgerStore, asked: { appId: string; key: string; redirectUrl: string }): BankSaved {
  const appId = bankAppIdFromFileName(asked.appId);
  if (!appId || appId.length !== asked.appId.trim().length)
    return { ok: false, field: 'appId', message: 'L’identifiant de l’application est celui que montre le panneau d’Enable Banking, et que porte le nom du fichier .pem : 36 caractères, de la forme 01234567-89ab-cdef-0123-456789abcdef.' };
  const redirectUrl = asked.redirectUrl.trim();
  const message = bankRedirectProblem(redirectUrl);
  if (message) return { ok: false, field: 'redirectUrl', message };
  const avant = readBanking(store);
  const meme = avant?.appId === appId;
  if (avant?.banks.length && !meme) return { ok: false, field: 'appId', message: 'Une autre application est renseignée, et des banques ont donné leur accord par elle : retirez-les d’abord.' };
  const accepted = meme && !!avant.accepted && new URL(avant.redirectUrl).host === new URL(redirectUrl).host;
  // L'avertissement est à accepter de nouveau : la lecture à l'ouverture aussi (#1011).
  if (!accepted) couperLOuverture(store);
  oublierLeRefusDeLaCle(store);
  garder(store, { appId, key: asked.key, redirectUrl, ...(accepted ? { accepted: true as const } : {}), ...(meme && avant.request ? { request: avant.request } : {}), ...(meme && avant.notMain ? { notMain: true as const } : {}), banks: avant?.banks ?? [] });
  return { ok: true };
}

/** La durée du jeton, en secondes : dix minutes. */
const DUREE_DU_JETON = 600;

const enJson = (v: unknown): string => toBase64Url(new TextEncoder().encode(JSON.stringify(v)));

/** Un jeton neuf, signé ici : ce qui identifie l'application auprès d'Enable Banking, dix minutes au plus. */
export async function bankToken(s: Pick<BankSettings, 'appId' | 'key'>, now: number = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  const signe = `${enJson({ typ: 'JWT', alg: 'RS256', kid: s.appId })}.${enJson({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + DUREE_DU_JETON })}`;
  const signature = await subtil().sign('RSASSA-PKCS1-v1_5', await cleDeSignature(fromBase64Url(s.key)!), new TextEncoder().encode(signe));
  return `${signe}.${toBase64Url(new Uint8Array(signature))}`;
}

// ── Joindre le service ────────────────────────────────────────────────────────────────────────

export interface BankSending {
  signal?: AbortSignal;
  /** Remplace `fetch`, pour un test. */
  fetch?: typeof fetch;
  /** L'heure, pour un test. */
  now?: () => number;
}

export type BankFailureReason =
  | 'ended' // l'accord est fini
  | 'limit' // la banque ne se laisse plus lire pour l'instant
  | 'key' // la clé ou l'identifiant est refusé
  | 'code' // le code du retour est refusé ou périmé
  | 'noAccount' // aucun compte dans l'accord
  | 'unknownBank' // la banque n'est pas dans la liste
  | 'period' // la banque ne remonte pas aussi loin
  | 'unreachable'
  | 'redirected'
  | 'unreadable'
  | 'refused'; // un autre refus, dit avec son nom, la demande qui l'a reçu et les paramètres nommés

/** Les paramètres que Tirelire envoie : les seuls noms qu'un refus redit. */
const PARAMETRES = ['valid_until', 'redirect_url', 'aspsp', 'psu_type', 'state', 'access', 'country', 'code', 'date_from', 'strategy', 'continuation_key'] as const;

/** Ce qu'un refus inexpliqué a de plus : quelle demande l'a reçu, et les paramètres que la réponse nomme (#1081). */
export interface BankRefusal {
  asked: keyof typeof DEMANDES;
  params: string[];
}

/** Un échec du service, avec ce qu'il y a à en dire. */
export class BankFailure extends Error {
  constructor(
    readonly reason: BankFailureReason,
    /** Le nom de l'erreur, tel que le service le donne, ou le code HTTP. */
    readonly service?: string,
    /** Seulement pour `refused`. */
    readonly refusal?: BankRefusal,
  ) {
    super(bankFailureText(reason, service, refusal));
  }
}

/** Ce que dit un échec : le constat, et ce qu'il y a à faire. */
export function bankFailureText(reason: BankFailureReason, service?: string, refusal?: BankRefusal): string {
  const nom = service ? ` (${service})` : '';
  switch (reason) {
    case 'ended':
      return 'L’accord donné à cette banque est fini : elle ne se laisse plus lire. Donnez-lui un nouvel accord ; les comptes rattachés le restent.';
    case 'limit':
      return 'La banque limite le nombre de lectures, et cette limite est atteinte. Attendez quelques heures, puis recommencez.';
    case 'key':
      return `Enable Banking refuse la clé ou l’identifiant de votre application${nom}. Vérifiez dans son panneau que l’application est active, puis renseignez de nouveau son fichier .pem et son identifiant. Vérifiez aussi l’heure de cet appareil.`;
    case 'code':
      return 'Le code que porte l’adresse de retour est refusé : il a déjà servi, ou il est périmé. Refaites la demande d’accord.';
    case 'noAccount':
      return 'L’accord n’ouvre aucun compte. Les comptes se lient d’abord dans le panneau d’Enable Banking, à votre application ; refaites ensuite la demande d’accord.';
    case 'unknownBank':
      return 'Aucune banque de ce nom, pour des comptes de particulier, n’est dans la liste de ce pays. Recopiez le nom exact de la liste des banques.';
    case 'period':
      return 'La banque refuse de remonter aussi loin.';
    case 'unreachable':
      return 'Enable Banking ne répond pas : pas de réseau, une adresse que le réseau refuse, ou un service arrêté. Recommencez plus tard.';
    case 'redirected':
      return 'Enable Banking renvoie vers une autre adresse. La redirection n’a pas été suivie, et rien n’est parti ailleurs.';
    case 'unreadable':
      return 'La réponse d’Enable Banking ne se lit pas. Recommencez plus tard.';
    case 'refused':
      if (!refusal) return `Enable Banking ou la banque refuse${nom}.`;
      return `Enable Banking ou la banque refuse ${DEMANDES[refusal.asked]}${refusal.params.length ? ` (${[service, refusal.params.join(', ')].filter(Boolean).join(' : ')})` : nom}.`;
  }
}

/** Ce que veulent dire les erreurs que la référence nomme ; toute autre se dit avec son nom. */
const ERREURS: Readonly<Record<string, BankFailureReason>> = {
  EXPIRED_SESSION: 'ended',
  CLOSED_SESSION: 'ended',
  REVOKED_SESSION: 'ended',
  ASPSP_RATE_LIMIT_EXCEEDED: 'limit',
  WRONG_TRANSACTIONS_PERIOD: 'period',
  WRONG_AUTHORIZATION_CODE: 'code',
  EXPIRED_AUTHORIZATION_CODE: 'code',
  ALREADY_AUTHORIZED: 'code',
  NO_ACCOUNTS_ADDED: 'noAccount',
};

const objet = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const texte = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Le nom d'une erreur, s'il en a la forme : un message du service ne se redit pas. */
const nomDErreur = (v: unknown): string | undefined => (typeof v === 'string' && /^[A-Za-z][A-Za-z_]{2,60}$/.test(v) ? v : undefined);

/**
 * Les paramètres envoyés que le corps d'un refus nomme, où que ce soit : dans ses clés et ses textes. Aucune valeur ni
 * aucun texte n'en sort. Le champ `code` en tête de toute réponse d'erreur ne nomme rien, et `code` n'est un paramètre
 * que de la fin de l'accord.
 */
function parametresNommes(corps: unknown, asked: BankRefusal['asked']): string[] {
  const textes: string[] = [];
  const lire = (v: unknown, enTete: boolean): void => {
    if (typeof v === 'string') textes.push(v);
    else if (Array.isArray(v)) for (const x of v) lire(x, false);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (!(enTete && k === 'code')) textes.push(k);
        lire(x, false);
      }
  };
  lire(corps, true);
  return PARAMETRES.filter((p) => (p !== 'code' || asked === 'session') && textes.some((t) => new RegExp(`(?<![\\p{L}\\p{N}_])${p}(?![\\p{L}\\p{N}_])`, 'u').test(t)));
}

/** Quelle demande part sur ce chemin. */
const demandeDe = (chemin: readonly string[], method: string): BankRefusal['asked'] =>
  chemin[0] === 'aspsps' ? 'banks' : chemin[0] === 'auth' ? 'access' : chemin[0] === 'accounts' ? 'reading' : method === 'DELETE' ? 'removal' : 'session';

/** Ce qu'une requête attend au plus : une banque peut être longue à répondre. */
const ATTENTE = 120_000;

interface Requete {
  method?: 'GET' | 'POST' | 'DELETE';
  query?: Record<string, string | undefined>;
  body?: unknown;
}

/** Appelle un chemin du service ; rend son corps, tel quel. Lève `BankFailure`. */
type Joindre = (chemin: readonly string[], requete?: Requete) => Promise<Record<string, unknown>>;

/**
 * La seule façon de parler à Enable Banking : à son adresse, sans suivre de redirection, un jeton neuf à chaque requête.
 * `secrets` : ce qui ne doit paraître nulle part ; les jetons s'y ajoutent. Chaque échange va au journal (#1092), sauf un
 * échange interrompu, dont rien n'est revenu : ses données ont pu se fermer entre-temps.
 */
function client(store: LedgerStore, s: BankSettings, secrets: Set<string>, { signal, fetch: appeler = globalThis.fetch, now = Date.now }: BankSending): Joindre {
  return async (chemin, { method = 'GET', query = {}, body } = {}) => {
    signal?.throwIfAborted();
    const jeton = await bankToken(s, now());
    signal?.throwIfAborted(); // interrompu pendant la signature : rien ne part
    for (const x of [jeton, jeton.slice(jeton.lastIndexOf('.') + 1)]) secrets.add(x);
    const url = new URL(`/${chemin.map(encodeURIComponent).join('/')}`, BANK_SERVICE);
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, v);
    const arret = new AbortController();
    const arreter = () => arret.abort();
    signal?.addEventListener('abort', arreter);
    const minuterie = setTimeout(arreter, ATTENTE);
    let res: Response | undefined;
    let brut: string | undefined;
    const asked = demandeDe(chemin, method);
    const at = now();
    const debut = performance.now();
    const noter = (plus: { redirected?: boolean; named?: string[] } = {}) => {
      const ici = readBanking(store);
      // Retirée pendant l'attente, la banque ne laisse rien derrière elle.
      if (signal?.aborted || ici?.appId !== s.appId || ici.key !== s.key) return;
      try {
        noterLEchange(store, { asked, query, body, at, ms: performance.now() - debut, ...(res ? { status: res.status } : {}), ...(brut === undefined ? {} : { brut }), ...plus, secrets: [...secrets, ...chemin.slice(1, 2)] });
      } catch {
        /* le journal n'empêche jamais l'échange : un code qui a servi ne sert pas deux fois */
      }
    };
    try {
      res = await appeler(url.href, {
        method,
        headers: { authorization: `Bearer ${jeton}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        credentials: 'omit',
        redirect: 'manual',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: arret.signal,
      });
      if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
        noter({ redirected: true });
        throw new BankFailure('redirected');
      }
      brut = await res.text();
    } catch (err) {
      if (err instanceof BankFailure) throw err;
      signal?.throwIfAborted();
      noter();
      throw new BankFailure('unreachable');
    } finally {
      clearTimeout(minuterie);
      signal?.removeEventListener('abort', arreter);
    }
    let recu: unknown = brut;
    try {
      recu = JSON.parse(brut);
    } catch {
      /* illisible : dit ci-dessous */
    }
    const lu = objet(recu);
    const named = res.ok ? [] : parametresNommes(recu, asked);
    noter({ named });
    if (!res.ok) {
      const erreur = objet(valeurSansSecrets(lu ?? {}, secrets))!;
      const nom = nomDErreur(erreur['error']) ?? nomDErreur(erreur['code']);
      const connue = nom && Object.hasOwn(ERREURS, nom) ? ERREURS[nom] : undefined;
      const reason = connue ?? (res.status === 401 ? 'key' : res.status === 429 ? 'limit' : 'refused');
      throw new BankFailure(reason, nom ?? `code ${res.status}`, reason === 'refused' ? { asked, params: named } : undefined);
    }
    if (!lu) throw new BankFailure('unreadable');
    return lu;
  };
}

/** Ce que l'instance garde et qui ne doit paraître dans aucune sortie. */
const secretsDe = (s: BankSettings): Set<string> => new Set([s.key, ...s.banks.map((b) => b.sessionId)]);

function exiger(store: LedgerStore): BankSettings {
  const s = readBanking(store);
  if (!s) throw new Error('Aucune banque n’est renseignée : rien n’est parti.');
  return s;
}

/** Le refus de garder une réponse : pendant l'attente, un autre geste a retiré ce qu'elle concerne, ou l'a remplacé. */
const changePendantLAttente = (suite: string): Error => new Error(`Ce qui concerne cette banque a changé ici pendant l’échange : la réponse n’est pas gardée. ${suite}`);

// ── L'accord ──────────────────────────────────────────────────────────────────────────────────

/** Une banque de la liste, et la durée de l'accord le plus long qu'elle admet, en secondes. */
export interface ListedBank extends BankName {
  maximumValiditySeconds: number;
}

async function lister(joindre: Joindre, secrets: Set<string>, country: string): Promise<ListedBank[]> {
  const lu = valeurSansSecrets(await joindre(['aspsps'], { query: { country, psu_type: 'personal' } }), secrets) as Record<string, unknown>;
  if (!Array.isArray(lu['aspsps'])) throw new BankFailure('unreadable');
  return lu['aspsps'].flatMap((x) => {
    const b = objet(x);
    // Le nom repart tel que le service l'a rendu.
    const name = b?.['name'];
    const duree = b?.['maximum_consent_validity'];
    const types = b?.['psu_types'];
    if (typeof name !== 'string' || !name.trim() || typeof duree !== 'number' || !(duree > 0) || (Array.isArray(types) && !types.includes('personal'))) return [];
    return [{ name, country: texte(b!['country']) ?? country, maximumValiditySeconds: duree }];
  });
}

/** Les banques de ce pays (deux lettres) qu'Enable Banking sait joindre pour des comptes de particulier. */
export async function listBanks(store: LedgerStore, country: string, sending: BankSending = {}): Promise<ListedBank[]> {
  const s = exiger(store);
  const secrets = secretsDe(s);
  return lister(client(store, s, secrets, sending), secrets, country);
}

/** Les banques de cette liste dont le nom contient ce qui est tapé, sans tenir compte de la casse ni des accents. */
export function filterBanks(banks: readonly ListedBank[], typed: string): ListedBank[] {
  return banks.filter((b) => foldName(b.name).includes(foldName(typed)));
}

const UN_JOUR = 86_400;

/**
 * La durée demandée pour un accord, en secondes : un jour de moins que le maximum, ou sa moitié s'il est de deux jours
 * ou moins. Demandé en entier, il est refusé dès que l'horloge de l'appareil avance sur celle du service (#1081).
 */
const dureeDemandee = (maximum: number): number => (maximum > 2 * UN_JOUR ? maximum - UN_JOUR : maximum / 2);

/** Demande un accord à cette banque : rend l'adresse de la banque à ouvrir, et garde la demande, qui remplace celle d'avant. Les accords donnés restent. Si la banque, ou l'application déclarée, est retirée ou remplacée pendant l'attente, lève une erreur, sans rien garder. */
export async function requestBankAccess(store: LedgerStore, bank: BankName, sending: BankSending = {}): Promise<{ url: string; validUntil: string }> {
  const s = exiger(store);
  const secrets = secretsDe(s);
  const joindre = client(store, s, secrets, sending);
  const listee = (await lister(joindre, secrets, bank.country)).find((b) => memeBanque(b, bank));
  if (!listee) throw new BankFailure('unknownBank');
  const validUntil = new Date((sending.now ?? Date.now)() + dureeDemandee(listee.maximumValiditySeconds) * 1000).toISOString();
  const state = globalThis.crypto.randomUUID();
  const lu = await joindre(['auth'], {
    method: 'POST',
    body: { access: { valid_until: validUntil, balances: false, transactions: true }, aspsp: { name: bank.name, country: bank.country }, state, redirect_url: s.redirectUrl, psu_type: 'personal' },
  });
  const url = texte((valeurSansSecrets(lu, secrets) as Record<string, unknown>)['url']);
  if (!url || !/^https:\/\//i.test(url)) throw new BankFailure('unreadable');
  // Relu après l'attente : ce qu'un autre geste a écrit entre-temps reste.
  const ici = readBanking(store);
  const session = (x: BankSettings) => x.banks.find((b) => memeBanque(b, bank))?.sessionId;
  const demandeRetiree = !!s.request && memeBanque(s.request, bank) && !ici?.request;
  if (ici?.appId !== s.appId || session(ici) !== session(s) || demandeRetiree) throw changePendantLAttente('Refaites la demande d’accord.');
  garder(store, { ...ici, request: { name: bank.name, country: bank.country, state, validUntil } });
  return { url, validUntil };
}

export type BankReturn =
  | { ok: true; request: BankRequest; code: string }
  | { ok: false; reason: 'noRequest' | 'invalid' | 'state' | 'denied' | 'error' | 'noCode'; message: string };

/** Lit l'adresse de retour que l'utilisateur recopie, sans rien faire partir : son code, ou ce qui empêche l'accord. Aucun message ne la redit. */
export function readBankReturn(store: LedgerStore, address: string): BankReturn {
  const request = readBanking(store)?.request;
  if (!request) return { ok: false, reason: 'noRequest', message: 'Aucune demande d’accord n’est en cours : cette adresse ne correspond à rien. Faites d’abord une demande.' };
  let p: URLSearchParams;
  try {
    p = new URL(address.trim()).searchParams;
  } catch {
    return { ok: false, reason: 'invalid', message: 'Ce n’est pas une adresse : recopiez en entier celle que montre le navigateur après votre accord, depuis https://.' };
  }
  if (p.get('state') !== request.state)
    return { ok: false, reason: 'state', message: `Cette adresse n’est pas celle de la demande en cours, pour ${request.name}. Recopiez celle où cette demande vous a ramené, ou refaites la demande.` };
  const erreur = p.get('error');
  if (erreur === 'access_denied') return { ok: false, reason: 'denied', message: `L’accord n’a pas été donné : il a été refusé ou abandonné sur la page de ${request.name}. Refaites la demande pour recommencer.` };
  const code = p.get('code')?.trim();
  if (erreur !== null) {
    const nom = nomDErreur(erreur);
    const dit = nom && code ? nomDErreur(sansLaCle(nom, code)) : nom;
    return { ok: false, reason: 'error', message: `${request.name} n’a pas donné l’accord${dit ? ` (${dit})` : ''}. Refaites la demande.` };
  }
  if (!code) return { ok: false, reason: 'noCode', message: 'Cette adresse ne porte pas le code de l’accord : recopiez-la en entier.' };
  return { ok: true, request, code };
}

const empreinteDuRetour = async (address: string): Promise<string> => toBase64Url(new Uint8Array(await subtil().digest('SHA-256', new TextEncoder().encode(address.trim()))));

function retoursServis(store: LedgerStore): string[] {
  try {
    const lu: unknown = JSON.parse(store.getLocal(CLE_RETOUR_SERVI) ?? '[]');
    return Array.isArray(lu) ? lu.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Cette adresse de retour a-t-elle déjà servi (#1004) ? Android redonne le lien qui a ouvert l'application, même si d'autres l'ont suivi. */
export async function bankReturnServed(store: LedgerStore, address: string): Promise<boolean> {
  const empreinte = await empreinteDuRetour(address);
  return retoursServis(store).includes(empreinte);
}

/** Retient que cette adresse de retour a servi, par son empreinte seule. */
export async function markBankReturnServed(store: LedgerStore, address: string): Promise<void> {
  const empreinte = await empreinteDuRetour(address);
  store.setLocal(CLE_RETOUR_SERVI, JSON.stringify([...retoursServis(store).filter((x) => x !== empreinte), empreinte].slice(-RETOURS_GARDES)));
}

/** Un compte tel que la session le rend. Son nom dit ce que la banque en dit : le titulaire, puis le produit. */
function compteDe(x: unknown): BankAccount | undefined {
  const c = objet(x);
  if (!c) return undefined;
  const id = objet(c['account_id']);
  const uid = texte(c['uid']);
  const key = texte(c['identification_hash']) ?? uid;
  if (!key) return undefined;
  const number = texte(id?.['iban']) ?? texte(objet(id?.['other'])?.['identification']);
  const name = [...new Set([texte(c['name']), texte(c['details']) ?? texte(c['product'])])].filter(Boolean).join(' · ') || number || 'Compte sans nom';
  return { key, ...(uid ? { uid } : {}), name, ...(number ? { number } : {}), currency: deviseDuCompte(c['currency']), card: c['cash_account_type'] === 'CARD' };
}

/**
 * Finit la demande en cours avec l'adresse de retour : ouvre la session, garde l'accord et ses comptes à la place de
 * celui de cette banque, et lui seul. Chaque compte retrouve son lien ; un compte neuf en euros se rattache à celui de
 * Tirelire qui porte son numéro (D18), sauf une carte, que seul l'utilisateur rattache (#1086). Lève `BankFailure`, sans rien changer ; de même, une erreur, si la demande ou
 * l'accord de cette banque a été retiré ou remplacé pendant l'attente.
 */
export async function openBankSession(store: LedgerStore, ledger: Ledger, address: string, sending: BankSending = {}): Promise<{ bank: Bank; replaced?: Bank }> {
  const retour = readBankReturn(store, address);
  if (!retour.ok) throw new Error(retour.message);
  const { request, code } = retour;
  const s = exiger(store);
  const secrets = secretsDe(s).add(code);
  const lu = await client(store, s, secrets, sending)(['sessions'], { method: 'POST', body: { code } });
  const sessionId = texte(lu['session_id']);
  if (!sessionId || !Array.isArray(lu['accounts'])) throw new BankFailure('unreadable');
  const rendu = valeurSansSecrets({ accounts: lu['accounts'], access: lu['access'] }, secrets.add(sessionId)) as { accounts: unknown[]; access: unknown };
  const comptes = rendu.accounts.map(compteDe).filter((c): c is BankAccount => !!c);
  const accounts = comptes.filter((c, i) => comptes.findIndex((d) => d.key === c.key) === i);
  if (!accounts.length) throw new BankFailure('noAccount');
  const fin = texte(objet(rendu.access)?.['valid_until']);
  // Relu après l'attente : les liens et les accords qu'un autre geste a écrits entre-temps restent.
  const ici = readBanking(store);
  const deCetteBanque = (x: BankSettings) => x.banks.find((b) => memeBanque(b, request));
  // Sans demande, elle a été retirée ; une autre demande, faite depuis, reste.
  if (ici?.appId !== s.appId || !ici.request || deCetteBanque(ici)?.sessionId !== deCetteBanque(s)?.sessionId)
    throw changePendantLAttente('L’accord que vous venez de donner reste à retirer chez Enable Banking ou à la banque.');
  const replaced = deCetteBanque(ici);
  const links = { ...replaced?.links };
  for (const c of accounts) {
    if (c.currency !== 'EUR' || c.card || !c.number || Object.hasOwn(links, c.key)) continue;
    const pris = new Set(Object.values(links));
    const trouve = matchAccountByNumber(alive(ledger.accounts).filter((a) => !pris.has(a.id)), c.number);
    if (trouve) links[c.key] = trouve.id;
  }
  // Un lien neuf, ou refait, attend sa première lecture sur un geste (#1011).
  for (const c of accounts) if (links[c.key] !== replaced?.links[c.key]) oublierLeCompte(store, request, c.key);
  oublierLeRefusDeLaCle(store);
  const bank: Bank = { name: request.name, country: request.country, sessionId, validUntil: fin && !Number.isNaN(Date.parse(fin)) ? fin : request.validUntil, accounts, links };
  const { request: enCours, ...reste } = ici;
  garder(store, { ...reste, ...(enCours.state === request.state ? {} : { request: enCours }), banks: replaced ? ici.banks.map((b) => (b === replaced ? bank : b)) : [...ici.banks, bank] });
  return { bank, ...(replaced ? { replaced } : {}) };
}

// ── Les liens entre comptes ───────────────────────────────────────────────────────────────────

/**
 * Rattache un compte de la banque à un compte de Tirelire, ou l'en ôte (`accountId` vide). Rien ne s'écrit sur le compte.
 * Rend pourquoi cela ne se peut pas, sinon rien.
 */
export function linkBankAccount(store: LedgerStore, ledger: Ledger, bank: BankName, key: string, accountId: Id | ''): string | undefined {
  const s = readBanking(store);
  const b = s?.banks.find((x) => memeBanque(x, bank));
  const compte = b?.accounts.find((c) => c.key === key);
  if (!s || !b || !compte) return 'Ce compte n’est pas de ceux que l’accord de cette banque ouvre.';
  const links = { ...b.links, [key]: accountId };
  if (accountId) {
    if (compte.currency !== 'EUR') return `Ce compte est en ${compte.currency} : seuls les comptes en euros s’importent, et il ne se rattache à aucun compte.`;
    if (!alive(ledger.accounts).some((a) => a.id === accountId)) return 'Ce compte de Tirelire n’existe pas.';
    for (const [k, id] of Object.entries(b.links)) {
      if (k === key || id !== accountId) continue;
      const autre = b.accounts.find((c) => c.key === k);
      if (autre) return `« ${autre.name} » est déjà rattaché à ce compte de Tirelire : deux comptes de la banque ne se rattachent pas au même.`;
      // Un compte sorti de l'accord : son lien cède la place.
      delete links[k];
      oublierLeCompte(store, b, k);
    }
  }
  if (b.links[key] !== links[key]) oublierLeCompte(store, b, key);
  garder(store, { ...s, banks: s.banks.map((x) => (x === b ? { ...b, links } : x)) });
  return undefined;
}

/** Ce qui se dit d'une carte avant de la rattacher. */
export const BANK_CARD_WARNING =
  'C’est une carte : ses achats peuvent déjà être dans votre compte courant, ou y venir en un seul débit. Rattachée elle aussi, elle les ferait compter deux fois.';

/** Le numéro normalisé d'un compte de la banque, s'il est assez long pour le désigner (D18). */
const numeroSur = (account: Pick<BankAccount, 'number'>): string | undefined => {
  const n = normalizeAccountNumber(account.number ?? '');
  return n.length < 4 ? undefined : n;
};

/** Le compte de Tirelire d'un compte de la banque, s'il y en a un : celui qui porte déjà son numéro (D18), ou qui en a été créé. Il se propose, au lieu d'en créer un second. */
export function bankAccountNamesake(ledger: Ledger, account: Pick<BankAccount, 'number'>): Account | undefined {
  const numero = numeroSur(account);
  if (numero === undefined) return undefined;
  const vivants = alive(ledger.accounts);
  return matchAccountByNumber(vivants, numero) ?? vivants.find((a) => a.id === bankAccountId(numero));
}

/** Crée le compte et le rattache, à la suite des vérifications de l'appelant ; son identité vient de son numéro quand il en a un. */
function creerEtRattacher(store: LedgerStore, ledger: Ledger, bank: BankName, compte: BankAccount, id: Id): Account {
  const numero = numeroSur(compte);
  const account = newAccountRow(numero === undefined ? id : bankAccountId(numero), { name: compte.name, kind: 'courant', accountNumber: compte.number });
  store.upsert('accounts', account);
  const refus = linkBankAccount(store, { ...ledger, accounts: [...ledger.accounts.filter((a) => a.id !== account.id), account] }, bank, compte.key, account.id);
  if (refus !== undefined) throw new Error(refus);
  return account;
}

/**
 * Crée dans Tirelire le compte que la banque donne, avec son nom et son numéro, et l'y rattache : les deux, ou rien. Il
 * naît comme à l'écran Comptes sans solde saisi : son solde est inconnu (#535) ; jamais un compte principal (D40). Refuse un
 * compte déjà rattaché, et celui dont un compte de Tirelire porte déjà le numéro.
 */
export function createBankAccount(store: LedgerStore, ledger: Ledger, bank: BankName, key: string, id: Id): { ok: true; account: Account } | { ok: false; message: string } {
  const b = readBanking(store)?.banks.find((x) => memeBanque(x, bank));
  const compte = b?.accounts.find((c) => c.key === key);
  const lie = b && alive(ledger.accounts).find((a) => a.id === b.links[key]);
  if (lie) return { ok: false, message: `Ce compte est déjà rattaché à « ${lie.name} ».` };
  const la = compte && bankAccountNamesake(ledger, compte);
  if (la) return { ok: false, message: `« ${la.name} » porte déjà ce numéro : rattachez-lui ce compte, au lieu d’en créer un second.` };
  if (!compte) return { ok: false, message: 'Ce compte n’est pas de ceux que l’accord de cette banque ouvre.' };
  if (compte.currency !== 'EUR') return { ok: false, message: bankSkippedText('currency', compte) };
  return { ok: true, account: store.toutOuRien(() => creerEtRattacher(store, ledger, bank, compte, id)) };
}

// ── Les comptes qui se créent d'eux-mêmes (#1086) ─────────────────────────────────────────────

/** Un compte de la banque que rien ne rattache encore, et qui peut l'être d'office. */
interface ARanger {
  bank: BankName;
  account: BankAccount;
}

/** La forme d'un IBAN, que n'a pas le numéro d'une carte. */
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

/**
 * Les comptes de la banque à rattacher d'office : en euros, d'un numéro sûr, sans lien ni refus gardé, et dont le compte créé
 * n'a pas été supprimé. Jamais une carte ; quand l'accord n'a pas gardé le type, un IBAN seul dit que ce n'en est pas une.
 */
function comptesARanger(s: BankSettings, ledger: Ledger): ARanger[] {
  const supprimes = new Set(ledger.accounts.filter((a) => a.deletedAt).map((a) => a.id));
  return s.banks.flatMap((b) =>
    b.accounts
      .filter((c) => {
        const numero = numeroSur(c);
        if (c.currency !== 'EUR' || numero === undefined || Object.hasOwn(b.links, c.key)) return false;
        return (c.card === undefined ? IBAN.test(numero) : !c.card) && !supprimes.has(bankAccountId(numero));
      })
      .map((account) => ({ bank: { name: b.name, country: b.country }, account })),
  );
}

/** Ce qu'il faut demander avant de créer : lesquels des comptes de la banque sont des comptes de Tirelire sans numéro. */
export interface BankAccountsQuestion {
  text: string;
  /** Les comptes de Tirelire sans numéro, le principal d'abord. */
  accounts: Array<{ accountId: Id; name: string; main: boolean }>;
  /** Les comptes de la banque qui se créeront, sauf ceux qui en sont un. */
  candidates: Array<{ key: string; bank: BankName; name: string; number: string }>;
}

/** Les comptes à créer, une fois chaque numéro, et la question qui précède, s'il y en a une. `principal` : le compte principal, s'il prend d'office le seul compte à créer. */
function aCreer(s: BankSettings, ledger: Ledger): { neufs: ARanger[]; question?: BankAccountsQuestion; principal?: Account } {
  const numeros = new Set<string>();
  const neufs = comptesARanger(s, ledger).filter(({ account }) => {
    const numero = numeroSur(account)!;
    if (bankAccountNamesake(ledger, account) || numeros.has(numero)) return false;
    numeros.add(numero);
    return true;
  });
  if (!neufs.length) return { neufs };
  const rattaches = new Set(s.banks.flatMap((b) => b.accounts.map((c) => b.links[c.key])));
  const sansNumero = alive(ledger.accounts).filter((a) => !a.accountNumber?.trim() && !a.tracksSettlement && !rattaches.has(a.id));
  const principal = sansNumero.find((a) => a.kind === 'principal');
  const autres = sansNumero.filter((a) => a !== principal);
  if (!sansNumero.length) return { neufs };
  if (principal && !autres.length && neufs.length === 1 && !s.notMain) return { neufs, principal };
  return {
    neufs,
    question: {
      text: `${autres.length ? 'Ces comptes de Tirelire n’ont pas de numéro' : 'Votre compte principal n’a pas de numéro'} : dites si l’un des comptes de la banque ${autres.length ? 'est l’un d’eux' : 'est celui-là'}, pour ne pas en créer un second. Les autres se créeront.`,
      accounts: [...(principal ? [principal] : []), ...autres].map((a) => ({ accountId: a.id, name: a.name, main: a === principal })),
      candidates: neufs.map(({ bank, account }) => ({ key: account.key, bank, name: account.name, number: account.number! })),
    },
  };
}

/** La question qui attend une réponse avant que les comptes de la banque se créent ; rien s'il n'y a rien à demander. */
export function bankAccountsQuestion(store: LedgerStore, ledger: Ledger): BankAccountsQuestion | undefined {
  const s = readBanking(store);
  return s && aCreer(s, ledger).question;
}

/** Ce qui vient d'être fait d'office : les comptes créés, et ceux de Tirelire qui étaient là et que la banque a rejoints. */
export interface BankAccountsSettled {
  created: Account[];
  linked: Array<{ account: Account; bankAccount: string; numbered?: true }>;
}

/**
 * Rattache chaque compte de la banque à celui de Tirelire qui porte son numéro, et crée les autres, rattachés (#1086). Une
 * question d'abord, si des comptes de Tirelire n'ont pas de numéro : sans `answers`, rien ne se crée alors. `answers` : pour
 * chacun de ces comptes, la clé du compte de la banque qu'il est, ou vide. Tout se fait, ou rien ; rien ne part ni ne s'importe.
 */
export function settleBankAccounts(store: LedgerStore, ledger: Ledger, answers?: Readonly<Record<Id, string>>): { ok: true; settled: BankAccountsSettled } | { ok: false; message: string } {
  const settled: BankAccountsSettled = { created: [], linked: [] };
  const s = readBanking(store);
  if (!s) return { ok: true, settled };
  const { neufs, question, principal } = aCreer(s, ledger);
  const designes = new Map<string, Id>(principal ? [[neufs[0]!.account.key, principal.id]] : []);
  if (answers) {
    if (!question) return { ok: false, message: 'Aucune question n’attend de réponse : rien n’est créé.' };
    const inconnu = Object.keys(answers).find((id) => !question.accounts.some((a) => a.accountId === id));
    if (inconnu !== undefined) return { ok: false, message: `La question ne porte pas sur le compte « ${inconnu} ».` };
    for (const { accountId, name } of question.accounts) {
      const cle = answers[accountId];
      if (cle === undefined) return { ok: false, message: `Dites quel compte de la banque est « ${name} », ou aucun.` };
      if (!cle) continue;
      if (!question.candidates.some((c) => c.key === cle)) return { ok: false, message: 'Ce compte n’est pas de ceux que la banque donne et qui restent à rattacher.' };
      if (designes.has(cle)) return { ok: false, message: 'Un même compte de la banque ne peut pas être deux comptes de Tirelire.' };
      designes.set(cle, accountId);
    }
  }
  return store.toutOuRien(() => {
    let accounts = ledger.accounts;
    const ecrire = (a: Account) => void (accounts = [...accounts.filter((x) => x.id !== a.id), a]);
    for (const { bank, account } of question && !answers ? [] : neufs) {
      const choisi = accounts.find((a) => a.id === designes.get(account.key));
      if (!choisi) {
        const cree = creerEtRattacher(store, { ...ledger, accounts }, bank, account, '');
        ecrire(cree);
        settled.created.push(cree);
        continue;
      }
      const numerote = { ...choisi, accountNumber: account.number! };
      store.upsert('accounts', numerote);
      ecrire(numerote);
      linkBankAccount(store, { ...ledger, accounts }, bank, account.key, numerote.id);
      settled.linked.push({ account: numerote, bankAccount: account.name, numbered: true });
    }
    for (const { bank, account } of comptesARanger(readBanking(store)!, { ...ledger, accounts })) {
      const la = bankAccountNamesake({ ...ledger, accounts }, account);
      // Un autre compte de cette banque y est déjà : celui-ci reste à rattacher à la main.
      if (!la || linkBankAccount(store, { ...ledger, accounts }, bank, account.key, la.id) !== undefined) continue;
      settled.linked.push({ account: la, bankAccount: account.name });
    }
    const main = question?.accounts.find((a) => a.main);
    if (answers && main && !answers[main.accountId]) garder(store, { ...readBanking(store)!, notMain: true });
    return { ok: true as const, settled };
  });
}

/** Ce que l'écran dit de ce qui vient d'être créé et rattaché ; vide s'il n'y a rien. */
export function bankSettledText({ created, linked }: BankAccountsSettled): string {
  const noms = (as: Account[]) => as.map((a) => `« ${a.name} »`).join(', ');
  const un = created.length === 1;
  return [
    ...(created.length ? [`${un ? 'Créé dans Tirelire et rattaché' : 'Créés dans Tirelire et rattachés'} : ${noms(created)}. ${un ? 'Son solde est inconnu' : 'Leurs soldes sont inconnus'} tant que vous ne ${un ? 'l’avez' : 'les avez'} pas saisi${un ? '' : 's'}.`] : []),
    ...linked.map((l) => `« ${l.bankAccount} » est rattaché à « ${l.account.name} »${l.numbered ? ', qui prend son numéro' : ''}.`),
    ...(created.length || linked.length ? ['Chaque rattachement se change ci-dessous.'] : []),
  ].join(' ');
}

// ── Lire ──────────────────────────────────────────────────────────────────────────────────────

/** Les jours relus avant la dernière opération importée : une opération peut être comptabilisée après une plus récente. */
const JOURS_RELUS = 10;

/** Pourquoi un compte de la banque ne se lit pas. */
export type BankAccountSkipped = 'currency' | 'notLinked' | 'accountGone' | 'notReadable' | 'ended';

/** Un compte de la banque, et ce que la lecture en demandera. */
export interface BankAccountPlan {
  bank: BankName;
  account: BankAccount;
  /** Le compte de Tirelire rattaché, s'il est encore là. */
  accountId?: Id;
  skipped?: BankAccountSkipped;
  /** Le premier jour demandé ; absent : tout ce que la banque donne. */
  from?: ISODate;
  /** Pourquoi ce jour-là : la date du solde initial, dix jours avant la dernière opération importée, ou la date que l'utilisateur a donnée. */
  fromReason?: 'opening' | 'lastImported' | 'asked';
  /** Le jour de la dernière opération importée du compte. */
  lastImported?: ISODate;
}

/** Ce que dit un compte qui ne se lit pas. */
export function bankSkippedText(skipped: BankAccountSkipped, account: Pick<BankAccount, 'currency'>): string {
  switch (skipped) {
    case 'currency':
      return `Ce compte est en ${account.currency} : seuls les comptes en euros s’importent, et il ne se rattache à aucun compte.`;
    case 'notLinked':
      return 'Ce compte n’est rattaché à aucun compte de Tirelire : il n’est pas lu.';
    case 'accountGone':
      return 'Le compte de Tirelire auquel il était rattaché n’est plus là : il n’est pas lu.';
    case 'notReadable':
      return 'La banque ne laisse pas lire les opérations de ce compte.';
    case 'ended':
      return bankFailureText('ended');
  }
}

/**
 * Chaque compte de chaque banque, avec ce que la lecture en demandera : depuis dix jours avant la dernière opération
 * importée du compte, sinon depuis la date de son solde initial, sinon tout. `since` ne fait que remonter plus loin.
 * `only` : cette banque seule, ou ce seul compte d'elle.
 */
export function bankReadingPlan(store: LedgerStore, ledger: Ledger, today: ISODate, now: number, since?: ISODate, only?: { bank: BankName; key?: string | undefined }): BankAccountPlan[] {
  const derniere = new Map<Id, ISODate>();
  for (const o of alive(ledger.operations)) if (o.origin === 'imported' && o.date > (derniere.get(o.accountId) ?? '')) derniere.set(o.accountId, o.date);
  const comptes = new Map(alive(ledger.accounts).map((a) => [a.id, a]));
  return (readBanking(store)?.banks ?? []).filter((b) => !only || memeBanque(b, only.bank)).flatMap((b) =>
    b.accounts.filter((c) => only?.key === undefined || c.key === only.key).map((account): BankAccountPlan => {
      const plan = { bank: { name: b.name, country: b.country }, account };
      if (account.currency !== 'EUR') return { ...plan, skipped: 'currency' };
      const lien = b.links[account.key];
      if (!lien) return { ...plan, skipped: 'notLinked' };
      const compte = comptes.get(lien);
      if (!compte) return { ...plan, skipped: 'accountGone' };
      const accountId = compte.id;
      if (bankAccessEnded(b, now)) return { ...plan, accountId, skipped: 'ended' };
      if (!account.uid) return { ...plan, accountId, skipped: 'notReadable' };
      const lastImported = derniere.get(accountId);
      const depuis = lastImported ? addDays(lastImported, -JOURS_RELUS) : compte.openingDate;
      const auPlusTard = depuis && minDate(depuis, today);
      const from = auPlusTard && minDate(auPlusTard, since ?? today);
      const fromReason = from !== auPlusTard ? ('asked' as const) : lastImported ? ('lastImported' as const) : ('opening' as const);
      return { ...plan, accountId, ...(from ? { from, fromReason } : {}), ...(lastImported ? { lastImported } : {}) };
    }),
  );
}

/** Depuis quand un compte se lit, et pourquoi : « le 1er septembre 2026, la date de son solde initial ». */
export function bankFromText({ from, fromReason }: Pick<BankAccountPlan, 'from' | 'fromReason'>): string {
  if (!from) return 'aussi loin que la banque le donne';
  const pourquoi = { opening: 'la date de son solde initial', lastImported: `${JOURS_RELUS} jours avant sa dernière opération importée`, asked: 'la date que vous avez donnée' };
  return `depuis le ${shortDate(from)}, ${pourquoi[fromReason ?? 'opening']}`;
}

/** Ce que la règle lit d'une opération, tel que le service l'a rendu ; rien d'autre ne se garde. */
export interface BankTransaction {
  status?: unknown;
  transaction_date?: unknown;
  booking_date?: unknown;
  value_date?: unknown;
  credit_debit_indicator?: unknown;
  transaction_amount?: { amount?: unknown; currency?: unknown };
  remittance_information?: unknown;
  creditor?: { name?: unknown };
  debtor?: { name?: unknown };
  bank_transaction_code?: { description?: unknown };
}

const garderDe = (x: unknown): BankTransaction => {
  const t = objet(x) ?? {};
  const seul = (v: unknown, ...cles: string[]) => {
    const o = objet(v);
    const pris = Object.fromEntries(cles.filter((c) => o?.[c] !== undefined && o[c] !== null).map((c) => [c, o![c]]));
    return Object.keys(pris).length ? pris : undefined;
  };
  return Object.fromEntries(
    Object.entries({
      ...seul(t, 'status', 'transaction_date', 'booking_date', 'value_date', 'credit_debit_indicator', 'remittance_information'),
      transaction_amount: seul(t['transaction_amount'], 'amount', 'currency'),
      creditor: seul(t['creditor'], 'name'),
      debtor: seul(t['debtor'], 'name'),
      bank_transaction_code: seul(t['bank_transaction_code'], 'description'),
    }).filter(([, v]) => v !== undefined),
  );
};

/** Un compte lu en entier. */
export interface BankAccountReading {
  bank: BankName;
  key: string;
  name: string;
  number?: string;
  currency: string;
  /** Une carte : elle ne se range d'elle-même dans aucun compte. */
  card?: true;
  /** Le premier jour demandé ; absent : tout ce que la banque donne. */
  from?: ISODate;
  /** La banque a refusé de remonter jusqu'à `from`, et a donné ce qu'elle garde au plus loin. */
  shortened?: true;
  transactions: BankTransaction[];
}

/** Ce qu'une lecture a rendu : ce qui s'écrit dans un fichier, et que l'import prend. */
export interface BankReading {
  format: typeof BANK_READING_FORMAT;
  version: number;
  service: string;
  readAt: string;
  accounts: BankAccountReading[];
}

/** Ce qu'il est advenu d'un compte que la lecture demandait. */
export type BankAccountOutcome = { plan: BankAccountPlan } & ({ reading: BankAccountReading } | { failure: BankFailure });

export const BANK_READING_FORMAT = 'tirelire-lecture-banque';
const VERSION_DE_LECTURE = 1;

/** Toutes les pages d'un compte, ou une exception. */
async function toutesLesPages(joindre: Joindre, uid: string, from: ISODate | undefined, longest: boolean): Promise<unknown[]> {
  const out: unknown[] = [];
  const vues = new Set<string>();
  let suite: string | undefined;
  do {
    const lu = await joindre(['accounts', uid, 'transactions'], { query: { date_from: from, strategy: longest ? 'longest' : undefined, continuation_key: suite } });
    const page = lu['transactions'];
    const cle = lu['continuation_key'];
    if (!Array.isArray(page) || (cle !== undefined && cle !== null && typeof cle !== 'string')) throw new BankFailure('unreadable');
    for (const x of page) out.push(x);
    suite = cle || undefined;
    // Une suite déjà demandée : la lecture ne finirait pas, et rien ne dit qu'elle est entière.
    if (suite !== undefined && vues.has(suite)) throw new BankFailure('unreadable');
    if (suite !== undefined) vues.add(suite);
  } while (suite !== undefined);
  return out;
}

/** Le jour d'une lecture, sur cet appareil. */
export const bankReadingDay = ({ readAt }: Pick<BankReading, 'readAt'>): ISODate => todayISO(new Date(readAt));

/** Garde ce que chaque compte lu a en attente, à la place de ce que sa lecture d'avant avait rendu (#1099) ; rien d'un compte dont le lien a changé pendant l'attente. */
function garderLAttente(store: LedgerStore, outcomes: readonly BankAccountOutcome[], readOn: ISODate): void {
  const banks = readBanking(store)?.banks ?? [];
  const lues = outcomes.flatMap((o) => {
    if (!('reading' in o)) return [];
    const { bank, account: { key }, accountId } = o.plan;
    if (!accountId || banks.find((b) => memeBanque(b, bank))?.links[key] !== accountId) return [];
    return [{ bank, key, accountId, readOn, operations: bankStatement([o.reading], readOn).pending }];
  });
  if (lues.length) remplacerLAttente(store, lues);
}

/**
 * Lit, l'un après l'autre, les comptes que le plan ne passe pas. Un compte se lit en entier, ou son échec se dit et rien
 * de lui n'est rendu ; les autres le restent. Un accord que le service dit fini se retient, et sa banque ne se relit plus.
 * Ce qui est en attente se garde à côté du fichier (#1099) ; interrompue, la lecture n'en change rien.
 */
export async function readBankAccounts(store: LedgerStore, plans: readonly BankAccountPlan[], sending: BankSending = {}): Promise<{ reading: BankReading; outcomes: BankAccountOutcome[] }> {
  const s = exiger(store);
  const secrets = secretsDe(s);
  const joindre = client(store, s, secrets, sending);
  const outcomes: BankAccountOutcome[] = [];
  const finies: BankName[] = [];
  let arret: BankFailure | undefined;
  for (const plan of plans) {
    const { bank, account, from } = plan;
    if (plan.skipped) continue;
    if (!arret && finies.some((b) => memeBanque(b, bank))) {
      outcomes.push({ plan, failure: new BankFailure('ended') });
      continue;
    }
    if (arret) {
      outcomes.push({ plan, failure: arret });
      continue;
    }
    try {
      let shortened = false;
      const pages = await toutesLesPages(joindre, account.uid!, from, from === undefined).catch((err: unknown) => {
        if (!(err instanceof BankFailure) || err.reason !== 'period' || from === undefined) throw err;
        shortened = true;
        return toutesLesPages(joindre, account.uid!, from, true);
      });
      const { key, name, number, currency, card } = account;
      const transactions = (valeurSansSecrets(pages, secrets) as unknown[]).map(garderDe);
      outcomes.push({ plan, reading: { bank, key, name, ...(number ? { number } : {}), currency, ...(card ? { card: true as const } : {}), ...(from ? { from } : {}), ...(shortened ? { shortened: true as const } : {}), transactions } });
    } catch (err) {
      if (!(err instanceof BankFailure)) throw err;
      outcomes.push({ plan, failure: err });
      if (err.reason === 'ended') finies.push(bank);
      // Les autres comptes n'auraient pas d'autre réponse.
      if (err.reason === 'key' || err.reason === 'unreachable' || err.reason === 'redirected') arret = err;
    }
  }
  // Relu après l'attente : une banque retirée ne revient pas, et un accord donné entre-temps n'est pas fini.
  const ici = finies.length ? readBanking(store) : undefined;
  const sessionsFinies = new Set(s.banks.filter((b) => finies.some((f) => memeBanque(f, b))).map((b) => b.sessionId));
  if (ici?.banks.some((b) => sessionsFinies.has(b.sessionId))) garder(store, { ...ici, banks: ici.banks.map((b) => (sessionsFinies.has(b.sessionId) ? { ...b, ended: true as const } : b)) });
  const readAt = new Date((sending.now ?? Date.now)()).toISOString();
  sending.signal?.throwIfAborted();
  garderLAttente(store, outcomes, bankReadingDay({ readAt }));
  return { reading: { format: BANK_READING_FORMAT, version: VERSION_DE_LECTURE, service: 'Enable Banking', readAt, accounts: outcomes.flatMap((o) => ('reading' in o ? [o.reading] : [])) }, outcomes };
}

/** Ce qu'une lecture a rendu d'un compte : ses opérations, et jusqu'où elle remonte quand la banque a refusé d'aller plus loin. */
export interface BankAccountRead {
  statement: BankStatement;
  /** La banque a refusé de remonter jusqu'au jour demandé. */
  shortened?: {
    /** Le jour de la première opération rendue ; absent s'il n'y en a aucune. */
    firstDay?: ISODate;
    /** La dernière opération importée, quand des opérations peuvent manquer depuis. */
    gapSince?: ISODate;
  };
}

/** `readOn` : le jour de la lecture. */
export function bankAccountRead({ plan, reading }: { plan: BankAccountPlan; reading: BankAccountReading }, readOn?: ISODate): BankAccountRead {
  const statement = bankStatement([reading], readOn);
  if (!reading.shortened) return { statement };
  const firstDay = statement.lecture.rows.map((r) => r.date).sort()[0];
  const { lastImported } = plan;
  return { statement, shortened: { ...(firstDay ? { firstDay } : {}), ...(lastImported && (!firstDay || firstDay > lastImported) ? { gapSince: lastImported } : {}) } };
}

// ── La règle : ce qu'une opération devient ────────────────────────────────────────────────────
//
// Écrite dans `docs/formats-import.md`. Elle fait la date et le libellé, donc l'identité (D09) : une fois publiée, elle
// ne change plus, sans quoi une instance relirait en double ce qu'une autre a lu.

/** Le premier de ces champs qui est donné : ni absent, ni vide. */
const donne = (...vs: unknown[]): unknown => vs.find((v) => v !== undefined && v !== null && !(typeof v === 'string' && !v.trim()));

function jourLu(v: unknown): ISODate | undefined {
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  return m ? jourExistant({ y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }) : undefined;
}

/** La valeur absolue d'un montant, au centime. */
function centimesLus(v: unknown): Cents | undefined {
  const m = typeof v === 'string' || typeof v === 'number' ? /^[+-]?(\d{1,13})(?:\.(\d{1,2})0*)?$/.exec(String(v).trim()) : null;
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : undefined;
}

/** Une valeur illisible, comme elle se cite. */
const cite = (v: unknown): string => `« ${(typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).slice(0, 60)} »`;

/**
 * Ce qu'une opération de la banque devient (#1099). Comptabilisée : une ligne de relevé (`row`), ou une ligne illisible, avec sa
 * raison (`error`). Annoncée : une opération en attente (`pending`). Tout le reste est laissé de côté, avec sa raison (`leftAside`).
 */
export type BankRow = { row: ParsedRow } | { error: string } | { pending: PendingOperation } | { leftAside: string };

/** Les statuts d'une opération que la banque annonce sans l'avoir comptabilisée. */
const ANNONCEES: readonly unknown[] = ['PDNG', 'OTHR', 'HOLD', 'SCHD'];

/** Pourquoi une opération d'un autre statut est laissée de côté. */
function autreStatut(status: unknown): string {
  if (status === 'CNCL') return 'Annulée par la banque.';
  if (status === 'RJCT') return 'Refusée par la banque.';
  return donne(status) === undefined ? 'Statut absent.' : `Statut inconnu : ${cite(status)}`;
}

/** Ce que devient une opération ; `readOn`, le jour de la lecture, date celle qui est en attente sans date lisible. */
export function bankRow(t: BankTransaction, line: number, accountKey: string, readOn: ISODate = todayISO()): BankRow {
  if (t.status === 'BOOK') return ligneLue(t, line, accountKey);
  if (!ANNONCEES.includes(t.status)) return { leftAside: autreStatut(t.status) };
  const lu = ligneLue(t, line, accountKey, readOn);
  if ('error' in lu) return { leftAside: lu.error };
  const { date, valueDate, label, fullLabel, amount } = lu.row;
  return { pending: { date, ...(valueDate ? { postingDate: valueDate } : {}), label, ...(fullLabel ? { details: fullLabel } : {}), amount } };
}

/** La règle, sans le statut ; `sansDate` : le jour d'une opération dont la date ne se lit pas, sans quoi elle est illisible. */
function ligneLue(t: BankTransaction, line: number, accountKey: string, sansDate?: ISODate): { row: ParsedRow } | { error: string } {
  const retenue = donne(t.transaction_date, t.booking_date, t.value_date);
  const date = jourLu(retenue) ?? sansDate;
  if (!date) return { error: retenue === undefined ? 'Date absente.' : `Date illisible : ${cite(retenue)}` };
  const brut = t.transaction_amount?.amount;
  const cents = centimesLus(brut);
  if (cents === undefined) return { error: donne(brut) === undefined ? 'Montant absent.' : `Montant illisible : ${cite(brut)}` };
  const devise = donne(t.transaction_amount?.currency);
  if (deviseDuCompte(devise === undefined ? undefined : String(devise)) !== 'EUR') return { error: `Montant en ${cite(devise)} : seuls les euros s’importent.` };
  const sens = t.credit_debit_indicator;
  if (sens !== 'DBIT' && sens !== 'CRDT') return { error: donne(sens) === undefined ? 'Sens absent : ni débit, ni crédit.' : `Sens illisible : ${cite(sens)}` };
  const autre = texte((sens === 'DBIT' ? t.creditor : t.debtor)?.name);
  const lignes = Array.isArray(t.remittance_information) ? t.remittance_information : [t.remittance_information];
  const label = lignes.map(texte).filter(Boolean).join(' ') || autre || texte(t.bank_transaction_code?.description) || 'Opération sans libellé';
  const comptabilisee = jourLu(t.booking_date);
  return {
    row: {
      line,
      date,
      ...(comptabilisee && comptabilisee !== date ? { valueDate: comptabilisee } : {}),
      label,
      ...(autre && !foldName(label).includes(foldName(autre)) ? { fullLabel: `${label} ${autre}` } : {}),
      amount: sens === 'DBIT' && cents ? -cents : cents,
      accountKey,
    },
  };
}

// ── Du fichier d'une lecture à l'import ───────────────────────────────────────────────────────

/** Une lecture de la banque, lue comme un relevé : ses comptes sont désignés par leur clé (`numero`). */
export interface BankStatement {
  lecture: OfxLecture;
  accounts: BankAccountReading[];
  /** Les opérations que la banque annonce, et qu'elle n'a pas encore comptabilisées : elles ne s'importent pas. */
  pending: PendingOperation[];
  /** Pourquoi chaque opération laissée de côté l'est : ni importable, ni en attente. */
  leftAside: string[];
}

/** Une lecture en opérations : `line` est le rang de l'opération dans la lecture, à partir de 1. `readOn` : le jour de la lecture. */
export function bankStatement(accounts: BankAccountReading[], readOn?: ISODate): BankStatement {
  const lecture: OfxLecture = { comptes: [], rows: [], errors: [] };
  let line = 0;
  const pending: PendingOperation[] = [];
  const leftAside: string[] = [];
  for (const a of accounts) {
    const devise = deviseDuCompte(a.currency);
    const compte: OfxCompte = { numero: a.key, devise, euro: devise === 'EUR', carte: !!a.card, operations: 0 };
    if (!lecture.comptes.some((c) => c.numero === a.key)) lecture.comptes.push(compte);
    for (const t of a.transactions) {
      line++;
      const r = bankRow(t, line, a.key, readOn);
      if ('pending' in r) pending.push(r.pending);
      else if ('leftAside' in r) leftAside.push(r.leftAside);
      else if ('error' in r) lecture.errors.push({ line, message: r.error });
      else {
        compte.operations++;
        lecture.rows.push(r.row);
      }
    }
  }
  return { lecture, accounts, pending, leftAside };
}

const combien = (n: number, une: string, plusieurs: string): string => (n === 1 ? `Une opération ${une}` : `${n} opérations ${plusieurs}`);

/** Combien sont en attente, et ce qu'elles deviennent ; vide s'il n'y en a pas. */
export function bankPendingText(n: number): string {
  if (!n) return '';
  return `${combien(n, 'est en attente à la banque. Elle compte', 'sont en attente à la banque. Elles comptent')} dans le solde prévu, sauf si elle${n === 1 ? ' y est déjà prévue ou déjà là. Elle s’importera' : 's y sont déjà prévues ou déjà là. Elles s’importeront'} une fois comptabilisée${n === 1 ? '' : 's'}.`;
}

/** Le chiffre de leur liste (D110) : leur nombre, et un total par sens. */
export const bankPendingFigure = (pending: readonly PendingOperation[]): ListFigure => listFigure(pending.length, signedTotals(pending.map((o) => o.amount), 'income', 'expense'));

/** Combien sont laissées de côté, et pourquoi, chaque raison une fois ; vide s'il n'y en a pas. */
export function bankLeftAsideText(leftAside: readonly string[]): string {
  if (!leftAside.length) return '';
  const raisons = [...new Set(leftAside)].map((r) => {
    const n = leftAside.filter((x) => x === r).length;
    return `${r.replace(/\.$/, '')}${leftAside.length > 1 ? ` (${n})` : ''}`;
  });
  return `${combien(leftAside.length, 'est laissée', 'sont laissées')} de côté : ${raisons.join(' ; ')}.`;
}

/** Ce que dit un aperçu où il n'y a rien à importer. */
export function bankNothingToImportText({ pending, leftAside }: Pick<BankStatement, 'pending' | 'leftAside'>): string {
  if (!pending.length && !leftAside.length) return 'Rien de nouveau : tout ce que la banque a donné est déjà là. Rien n’est écrit.';
  const dits = [[pending.length, 'en attente'], [leftAside.length, 'de côté']] as const;
  return `Il n’y a rien à importer pour l’instant : de ce que la banque a donné, ${dits.flatMap(([n, ou]) => (n ? [`${n} ${n === 1 ? 'opération est' : 'opérations sont'} ${ou}`] : [])).join(' et ')}. Rien n’est écrit.`;
}

/** Lit le fichier d'une lecture de la banque ; `undefined` si c'en est un autre. Refuse (`ReleveRefuse`) celui qui ne se lit pas en entier. */
export function readBankFile(octets: Uint8Array): BankStatement | undefined {
  const debut = new TextDecoder().decode(octets.subarray(0, 200));
  if (!new RegExp(`^\\uFEFF?\\s*\\{\\s*"format"\\s*:\\s*"${BANK_READING_FORMAT}"`).test(debut)) return undefined;
  let lu: Partial<BankReading> | undefined;
  try {
    lu = objet(JSON.parse(new TextDecoder().decode(octets))) as Partial<BankReading> | undefined;
  } catch {
    throw new ReleveRefuse(RELEVE_ILLISIBLE);
  }
  if (typeof lu?.version === 'number' && lu.version > VERSION_DE_LECTURE) throw new ReleveRefuse('Cette lecture de la banque vient d’une version plus récente de Tirelire : mettez Tirelire à jour, ou relisez la banque.');
  const bien = lu?.version === VERSION_DE_LECTURE && Array.isArray(lu.accounts) && lu.accounts.every((a) => objet(a) && typeof a.key === 'string' && a.key && typeof a.name === 'string' && (a.currency === undefined || typeof a.currency === 'string') && Array.isArray(a.transactions) && a.transactions.every(objet));
  if (!bien) throw new ReleveRefuse(RELEVE_ILLISIBLE);
  const readOn = typeof lu!.readAt === 'string' && !Number.isNaN(Date.parse(lu!.readAt)) ? bankReadingDay({ readAt: lu!.readAt }) : undefined;
  return bankStatement(lu!.accounts!, readOn);
}

/** Le compte de Tirelire de chaque compte d'une lecture : son lien, sinon, hors une carte, celui qui porte son numéro (D18), sinon aucun. Rien ne se mémorise sur un compte. */
export function bankFileAccounts(store: LedgerStore, ledger: Ledger, accounts: readonly BankAccountReading[]): Record<string, Id> {
  const vivants = alive(ledger.accounts);
  const banks = readBanking(store)?.banks ?? [];
  const out: Record<string, Id> = {};
  for (const a of accounts) {
    if (deviseDuCompte(a.currency) !== 'EUR') continue;
    const lien = banks.find((b) => memeBanque(b, a.bank ?? { name: '', country: '' }) && Object.hasOwn(b.links, a.key))?.links[a.key];
    const pris = new Set(Object.values(out));
    const id = lien ?? (!a.card && a.number && normalizeAccountNumber(a.number) ? matchAccountByNumber(vivants.filter((v) => !pris.has(v.id)), a.number)?.id : undefined) ?? '';
    out[a.key] = vivants.some((v) => v.id === id) ? id : '';
  }
  return out;
}

// ── Retirer ───────────────────────────────────────────────────────────────────────────────────

/**
 * Retire une banque, ou tout, la clé et l'identifiant compris : demande au service la fin de chaque session, puis efface
 * d'ici ce qui la concerne, qu'il ait répondu ou non. `stillOpen` : les banques dont l'accord reste à retirer ailleurs.
 * Ce qu'un autre geste a renseigné, demandé ou accordé pendant l'attente reste, avec la clé dont il a besoin.
 */
export async function removeBank(store: LedgerStore, bank: BankName | 'all', sending: BankSending = {}): Promise<{ removed: BankName[]; stillOpen: Array<BankName & { failure: BankFailure }> }> {
  const s = exiger(store);
  const joindre = client(store, s, secretsDe(s), sending);
  const visees = bank === 'all' ? s.banks : s.banks.filter((b) => memeBanque(b, bank));
  const stillOpen: Array<BankName & { failure: BankFailure }> = [];
  for (const { name, country, sessionId } of visees) {
    try {
      await joindre(['sessions', sessionId], { method: 'DELETE' });
    } catch (err) {
      const failure = err instanceof BankFailure ? err : new BankFailure('unreachable');
      if (failure.reason !== 'ended') stillOpen.push({ name, country, failure });
    }
  }
  if (bank === 'all') {
    couperLOuverture(store);
    clearBankLog(store);
    store.setLocal(CLE_ATTENTE, undefined);
  }
  for (const b of visees) oublierLaBanque(store, b);
  const ici = readBanking(store);
  if (ici) {
    const finies = new Set(visees.map((b) => b.sessionId));
    const { request, ...reste } = ici;
    const banks = ici.banks.filter((b) => !finies.has(b.sessionId));
    const demandeVisee = !!request && request.state === s.request?.state && (bank === 'all' || memeBanque(request, bank));
    const memeApplication = ici.appId === s.appId && ici.key === s.key && ici.redirectUrl === s.redirectUrl;
    if (bank === 'all' && memeApplication && !banks.length && (!request || demandeVisee)) {
      store.setLocal(BANK_SETTINGS_KEY, undefined);
      store.setLocal(CLE_RETOUR_SERVI, undefined);
      store.setLocal(CLE_OUVERTURE, undefined);
    } else garder(store, { ...reste, ...(request && !demandeVisee ? { request } : {}), banks });
  }
  return { removed: visees.map(({ name, country }) => ({ name, country })), stillOpen };
}
