/**
 * Le journal des échanges avec Enable Banking (#1092) : ce que le service a rendu, sans rien de privé, pour expliquer un
 * refus ou une réponse inattendue. Seule la forme d'une réponse s'y écrit : la réponse elle-même ne se garde pas, et ce qui
 * n'est pas reconnu comme montrable se dit par sa nature (I7). Il se garde à côté du fichier (D58), avec le reste de la banque.
 */
import { longDate } from './dates.js';
import { valeurSansSecrets } from './secret-masque.js';
import type { LedgerStore } from './store.js';

/** Clé, dans l'état de l'instance, du journal. */
export const CLE_JOURNAL = 'banque-journal';

/** La demande que le service a reçue, telle qu'elle se dit. */
export const DEMANDES = {
  banks: 'la liste des banques',
  access: 'la demande d’accord',
  session: 'la fin de l’accord',
  reading: 'la lecture des opérations',
  removal: 'le retrait',
} as const;
export type Demande = keyof typeof DEMANDES;

/** Combien d'échanges se gardent, le plus ancien partant le premier. */
const ECHANGES_GARDES = 20;
/** Combien de lignes une réponse prend au plus. */
const LIGNES_GARDEES = 600;
/** Combien de niveaux, et d'éléments d'une liste ordinaire, se décrivent. */
const PROFONDEUR = 6;
const ELEMENTS = 10;

/** Un échange, tel qu'il se garde : déjà réduit à ce qui se montre. */
interface Echange {
  at: number;
  asked: Demande;
  /** Les paramètres envoyés. */
  sent: string;
  /** Ce que le service a répondu : le code HTTP, ou pourquoi il n'y en a pas ; puis la durée. */
  answer: string;
  /** La forme de la réponse, ligne par ligne. */
  shape: string[];
}

function lire(store: LedgerStore): Echange[] {
  try {
    const lu: unknown = JSON.parse(store.getLocal(CLE_JOURNAL) ?? '[]');
    return Array.isArray(lu) ? (lu as Echange[]).filter((e) => e && Object.hasOwn(DEMANDES, e.asked) && typeof e.at === 'number' && Array.isArray(e.shape)) : [];
  } catch {
    return [];
  }
}

// ── La forme d'une réponse ────────────────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const NOMBRE = /^[+-]?\d+(?:[.,]\d+)?$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/i;
/** Un code court, comme ceux d'ISO 20022 : rien qui ait la forme d'un nom propre écrit couramment. */
const CODE = /^[A-Z][A-Z_]{1,19}$/;

/** Les seuls champs dont la valeur se montre, et la forme qu'elle doit avoir. */
const EN_CLAIR: Readonly<Record<string, RegExp>> = {
  currency: /^[A-Za-z]{3}$/,
  cash_account_type: CODE,
  usage: CODE,
  psu_type: /^(?:personal|business)$/i,
  status: CODE,
  credit_debit_indicator: CODE,
  valid_until: DATE,
  maximum_consent_validity: NOMBRE,
  error: /^[A-Za-z]+(?:_[A-Za-z]+)*$/,
  country: /^[A-Z]{2}$/,
};
const LE_PLUS_LONG_EN_CLAIR = 60;

/** Un nom de champ de l'interface du service : tout autre pourrait être une donnée dont on aurait fait une clé. */
const NOM = /^[a-z][A-Za-z_]{0,38}\d?$/;

const pluriel = (n: number, un: string, plusieurs = `${un}s`): string => `${n} ${n > 1 ? plusieurs : un}`;
const estObjet = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** La nature d'une valeur, sans rien de son contenu. */
function nature(v: unknown): string {
  if (v === null || v === undefined) return 'nul';
  if (typeof v === 'boolean') return 'booléen';
  if (typeof v === 'number') return 'nombre';
  if (Array.isArray(v)) return v.length ? `liste de ${v.length}` : 'liste vide';
  if (typeof v === 'object') return Object.keys(v).length ? 'objet' : 'objet vide';
  const s = String(v);
  const serre = s.trim();
  if (!serre) return s ? `vide, ${pluriel(s.length, 'blanc')}` : 'vide';
  const quoi = DATE.test(serre) ? 'date' : NOMBRE.test(serre) ? 'nombre en texte' : IBAN.test(serre.replace(/\s/g, '')) ? 'IBAN' : 'texte';
  return `${quoi}, ${pluriel(s.length, 'caractère')}`;
}

/** Ce qu'une banque donne d'ordinaire d'un compte : ce qui y manque se dit. */
const DU_COMPTE = ['uid', 'identification_hash', 'account_id', 'name', 'details', 'product', 'usage', 'cash_account_type', 'currency'];
/** Ce dont les valeurs se décomptent sur les opérations d'une page, même quand aucune ne le porte. */
const DES_OPERATIONS = ['status', 'credit_debit_indicator', 'transaction_amount.currency'];

/** Décrit une réponse. `secrets` : ce que cet échange et l'instance ont de secret, qui ne se montre pas même sous un champ qui se montre. */
class Forme {
  readonly #secrets: string[];
  readonly #vus = new Map<string, boolean>();

  constructor(secrets: Iterable<string>) {
    this.#secrets = [...secrets];
  }

  #sansSecret(s: string): boolean {
    let bien = this.#vus.get(s);
    if (bien === undefined) this.#vus.set(s, (bien = valeurSansSecrets(s, this.#secrets) === s));
    return bien;
  }

  #nom(k: string): string {
    return NOM.test(k) && this.#sansSecret(k) ? k : `(nom inattendu, ${pluriel(k.length, 'caractère')})`;
  }

  /** La valeur de ce champ si elle se montre, sinon sa nature. */
  valeur(champ: string, v: unknown): string {
    const forme = Object.hasOwn(EN_CLAIR, champ) ? EN_CLAIR[champ] : undefined;
    if (forme && (typeof v === 'string' || (typeof v === 'number' && forme === NOMBRE))) {
      const s = String(v);
      if (s.length <= LE_PLUS_LONG_EN_CLAIR && forme.test(s) && this.#sansSecret(s)) return s;
    }
    return nature(v);
  }

  /** Un champ, et ce qu'il contient, décalé de `retrait`. */
  champ(k: string, v: unknown, retrait = '', niveau = 0): string[] {
    const nom = this.#nom(k);
    if (k === 'transactions') return this.operations(k, v, retrait);
    if (k === 'aspsps' && Array.isArray(v)) return [`${retrait}${nom} : ${pluriel(v.length, 'banque')}`];
    const suite = `${retrait}  `;
    if (k === 'accounts' && Array.isArray(v))
      return [
        `${retrait}${nom} : ${v.length ? pluriel(v.length, 'compte') : 'liste vide'}`,
        ...v.flatMap((c, i) => {
          if (!estObjet(c)) return [`${suite}compte ${i + 1} : ${nature(c)}`];
          const absents = DU_COMPTE.filter((x) => !Object.hasOwn(c, x));
          return [`${suite}compte ${i + 1} :`, ...this.contenu(c, `${suite}  `, niveau + 2), ...(absents.length ? [`${suite}  absents : ${absents.join(', ')}`] : [])];
        }),
      ];
    return [`${retrait}${nom} : ${this.valeur(k, v)}`, ...this.contenu(v, suite, niveau + 1)];
  }

  /** Les champs d'un objet, ou les éléments d'une liste. */
  contenu(v: unknown, retrait: string, niveau: number): string[] {
    if (niveau > PROFONDEUR || v === null || typeof v !== 'object') return [];
    if (!Array.isArray(v)) return Object.entries(v).flatMap(([k, x]) => this.champ(k, x, retrait, niveau));
    return [
      ...v.slice(0, ELEMENTS).flatMap((x, i) => [`${retrait}n° ${i + 1} : ${nature(x)}`, ...this.contenu(x, `${retrait}  `, niveau + 1)]),
      ...(v.length > ELEMENTS ? [`${retrait}et ${v.length - ELEMENTS} de plus`] : []),
    ];
  }

  /** Ce que rend une lecture, ou la liste des banques : aucune ligne par élément, où qu'une liste se trouve. */
  enNombre(k: string, v: unknown, asked: Demande, retrait = '', niveau = 0): string[] {
    const nom = this.#nom(k);
    if (Array.isArray(v)) return asked === 'banks' ? [`${retrait}${nom} : ${pluriel(v.length, 'banque')}`] : this.operations(k, v, retrait);
    return [
      `${retrait}${nom} : ${nature(v)}`,
      ...(estObjet(v) && niveau < PROFONDEUR ? Object.entries(v).filter(([, x]) => x && typeof x === 'object').flatMap(([c, x]) => this.enNombre(c, x, asked, `${retrait}  `, niveau + 1)) : []),
    ];
  }

  /** Les opérations d'une page : leur nombre, celles où chaque champ est présent, et le décompte des codes. */
  operations(nomDuChamp: string, v: unknown, retrait: string): string[] {
    const nom = this.#nom(nomDuChamp);
    if (!Array.isArray(v)) return estObjet(v) ? this.enNombre(nomDuChamp, v, 'reading', retrait, 1) : [`${retrait}${nom} : ${nature(v)}`];
    const champs = new Map<string, { present: number; nul: number; vide: number }>();
    const codes = new Map<string, Map<string, number>>(DES_OPERATIONS.map((c) => [c, new Map()]));
    const voir = (o: Record<string, unknown>, avant: string, niveau: number, vus: Set<string>): void => {
      for (const [k, x] of Object.entries(o)) {
        const chemin = avant + this.#nom(k);
        if (!vus.has(chemin)) {
          vus.add(chemin);
          const c = champs.get(chemin) ?? { present: 0, nul: 0, vide: 0 };
          champs.set(chemin, c);
          if (x === null) c.nul++;
          else {
            c.present++;
            if ((typeof x === 'string' && !x.trim()) || (typeof x === 'object' && !Object.keys(x).length)) c.vide++;
          }
          if (k === 'status' || k === 'credit_debit_indicator' || k === 'currency') {
            const d = codes.get(chemin) ?? new Map<string, number>();
            codes.set(chemin, d);
            const dit = this.valeur(k, x);
            d.set(dit, (d.get(dit) ?? 0) + 1);
          }
        }
        if (estObjet(x) && niveau < PROFONDEUR) voir(x, `${chemin}.`, niveau + 1, vus);
      }
    };
    const objets = v.filter(estObjet);
    for (const o of objets) voir(o, '', 0, new Set());
    const suite = `${retrait}  `;
    return [
      `${retrait}${nom} : ${v.length ? pluriel(v.length, 'opération') : 'aucune opération'}`,
      ...(objets.length < v.length ? [`${suite}qui ne sont pas des objets : ${v.length - objets.length}`] : []),
      ...[...champs].map(([c, n]) => `${suite}${c} : présent sur ${n.present}${n.vide ? ` (vide sur ${n.vide})` : ''}${n.nul ? ` ; nul sur ${n.nul}` : ''}`),
      ...(objets.length
        ? [...codes].map(([c, d]) => {
            const absents = objets.length - [...d.values()].reduce((a, b) => a + b, 0);
            return `${suite}valeurs de ${c} : ${[...[...d].map(([x, n]) => `${x} × ${n}`), ...(absents ? [`absent × ${absents}`] : [])].join(' ; ')}`;
          })
        : []),
    ];
  }
}

/** La forme du corps d'une réponse, ligne par ligne. */
function formeDe(brut: string, asked: Demande, ok: boolean, secrets: Iterable<string>): string[] {
  const forme = new Forme(secrets);
  let lu: unknown;
  try {
    lu = JSON.parse(brut);
  } catch {
    return [`réponse qui n’est pas du JSON : ${nature(brut)}`];
  }
  const enNombre = ok && (asked === 'reading' || asked === 'banks');
  const champ = (k: string, v: unknown) => (enNombre ? forme.enNombre(k, v, asked) : forme.champ(k, v));
  const lignes = estObjet(lu) && Object.keys(lu).length ? Object.entries(lu).flatMap(([k, v]) => champ(k, v)) : champ('corps', lu);
  return lignes.length > LIGNES_GARDEES ? [...lignes.slice(0, LIGNES_GARDEES), `… ${pluriel(lignes.length - LIGNES_GARDEES, 'ligne')} de plus`] : lignes;
}

// ── Ce qui part ───────────────────────────────────────────────────────────────────────────────

/** Les paramètres dont la valeur se dit, et sa forme ; des autres, seul le nom. */
const DITS: Readonly<Record<string, RegExp>> = { date_from: DATE, valid_until: DATE, strategy: /^[a-z]{1,20}$/, psu_type: EN_CLAIR['psu_type']! };

const parametres = (o: Record<string, unknown>): string =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => (estObjet(v) ? `${k} (${parametres(v)})` : typeof v === 'string' && DITS[k]?.test(v) ? `${k} = ${v}` : k))
    .join(', ');

// ── Le garder, le lire, le vider ──────────────────────────────────────────────────────────────

/** Ce qui vient d'être échangé, tel que `banque.ts` le donne. Rien n'en est gardé que ce que ce journal montre. */
export interface EchangeFait {
  asked: Demande;
  query: Record<string, string | undefined>;
  body: unknown;
  at: number;
  /** La durée, en millisecondes. */
  ms: number;
  /** Le code HTTP ; absent si le service n'a pas répondu. */
  status?: number;
  redirected?: boolean;
  /** Le corps de la réponse ; absent s'il n'a pas été lu. */
  brut?: string;
  /** Les paramètres envoyés que nomme un refus (#1081). */
  named?: string[];
  secrets: Iterable<string>;
}

/** Ajoute un échange au journal, et en laisse partir le plus ancien. */
export function noterLEchange(store: LedgerStore, e: EchangeFait): void {
  const ok = e.status !== undefined && e.status >= 200 && e.status < 300;
  const corps = estObjet(e.body) ? e.body : {};
  // Ce que le service peut redire de ce qu'il a reçu, et qui ne se montre pas : même sous un champ qui se montre.
  const recus = [e.query['continuation_key'], corps['state'], corps['code'], corps['redirect_url']].filter((x): x is string => typeof x === 'string' && !!x);
  const suite = e.redirected ? ', redirection non suivie' : e.status === undefined ? '' : e.brut === undefined ? ', puis la réponse s’est coupée' : '';
  const note: Echange = {
    at: e.at,
    asked: e.asked,
    sent: parametres({ ...e.query, ...corps }) || 'aucun paramètre',
    answer: `${e.status ? `code ${e.status}` : e.redirected ? 'sans code' : 'pas de réponse'}${suite}, en ${Math.max(0, Math.round(e.ms))} ms`,
    shape: [...(e.brut === undefined ? [] : formeDe(e.brut, e.asked, ok, [...e.secrets, ...recus])), ...(e.named?.length ? [`paramètres que le refus nomme : ${e.named.join(', ')}`] : [])],
  };
  store.setLocal(CLE_JOURNAL, JSON.stringify([note, ...lire(store)].slice(0, ECHANGES_GARDES)));
}

const pad = (n: number) => String(n).padStart(2, '0');
function quand(ms: number): string {
  const d = new Date(ms);
  return `${longDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)} à ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Le journal des échanges avec Enable Banking, en texte : vingt au plus, du plus récent au plus ancien ; vide s'il n'y en a aucun. */
export function bankLogText(store: LedgerStore): string {
  return lire(store)
    .map((e) => [`${quand(e.at)} · ${DEMANDES[e.asked]}`, `Envoyé : ${e.sent}`, `Réponse : ${e.answer}`, ...e.shape.map((l) => `  ${l}`)].join('\n'))
    .join('\n\n');
}

/** Ce qui se dit du journal, à côté de lui. */
export const BANK_LOG_ABOUT =
  'Ce journal dit la forme de ce qu’Enable Banking a répondu, pour comprendre un refus ou une réponse inattendue. Il ne porte aucun nom, numéro de compte, montant, libellé, clé ni code. Il reste sur cet appareil, et rien ne l’envoie.';
export const BANK_LOG_EMPTY = 'Aucun échange pour l’instant : il se remplit à la prochaine demande à Enable Banking.';

/** Vide le journal. */
export const clearBankLog = (store: LedgerStore): void => store.setLocal(CLE_JOURNAL, undefined);
