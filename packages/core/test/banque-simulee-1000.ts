/**
 * La banque simulée (#1000) : un service inventé qui répond comme la référence d'Enable Banking, à la place de `fetch`.
 * Tout y est inventé (D84) ; aucun test n'appelle le vrai service.
 */
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';

export const APP = '01234567-89ab-4def-8123-456789abcdef';
const paire = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const PEM = paire.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
export const PEM_PKCS1 = paire.privateKey.export({ type: 'pkcs1', format: 'pem' }) as string;
export const PUBLIQUE = createPublicKey(paire.privateKey);
export const RETOUR = 'https://retour.invalid/tirelire';
export const CODE = '5f0c7a1e-90ab-4c1d-9e55-0123456789ab';

/** Le jeton est-il signé de la clé de l'application ? Rend ce qu'il porte. */
export function lireJeton(jeton: string) {
  const [tete, corps, signature] = jeton.split('.') as [string, string, string];
  const signe = verify('sha256', Buffer.from(`${tete}.${corps}`), PUBLIQUE, Buffer.from(signature, 'base64url'));
  const lire = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString()) as Record<string, unknown>;
  return { signe, tete: lire(tete), corps: lire(corps) };
}

/** Une opération comptabilisée. */
export const op = (date: string, amount: string, libelle: string | string[], plus: Record<string, unknown> = {}) => ({
  entry_reference: `ref-${date}-${amount}`,
  status: 'BOOK',
  booking_date: date,
  transaction_date: date,
  credit_debit_indicator: amount.startsWith('-') ? 'DBIT' : 'CRDT',
  transaction_amount: { currency: 'EUR', amount: amount.replace('-', '') },
  remittance_information: typeof libelle === 'string' ? [libelle] : libelle,
  ...plus,
});

export interface CompteSimule {
  hash: string;
  iban?: string;
  name?: string;
  currency?: string;
  operations: unknown[];
}
export interface Appel {
  method: string;
  url: string;
  chemin: string;
  query: Record<string, string>;
  body: any;
  jeton: string;
}

export class BanqueSimulee {
  appels: Appel[] = [];
  banques = [
    { name: 'Banque inventée', country: 'FR', psu_types: ['personal', 'business'], maximum_consent_validity: 180 * 86_400 },
    { name: 'Autre banque', country: 'FR', psu_types: ['personal'], maximum_consent_validity: 90 * 86_400 },
    { name: 'Banque des entreprises', country: 'FR', psu_types: ['business'], maximum_consent_validity: 90 * 86_400 },
  ];
  comptes: CompteSimule[] = [];
  /** Remplace la réponse à un appel. */
  interception?: (a: Appel) => Response | 'coupe' | undefined;
  taillePage = 100;
  /** Le premier jour que la banque garde. */
  plusLoin?: string;
  sessions = new Map<string, { vivante: boolean; uids: Map<string, CompteSimule> }>();
  private demande?: { state: string; aspsp: { name: string; country: string }; access: Record<string, unknown> };
  private n = 0;

  static json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  static erreur = (error: string, status = 422, message = 'refus inventé') => BanqueSimulee.json({ code: status, error, message }, status);

  /** L'adresse où le navigateur revient, l'accord donné. */
  retour = (plus = `code=${CODE}`) => `${RETOUR}?state=${this.demande!.state}&${plus}`;

  fetch = (async (entree: string | URL | Request, init: RequestInit = {}) => {
    const u = new URL(String(entree));
    const jeton = (init.headers as Record<string, string>)['authorization']!.replace('Bearer ', '');
    const a: Appel = { method: init.method ?? 'GET', url: u.href, chemin: u.pathname, query: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body as string) : undefined, jeton };
    this.appels.push(a);
    if (init.redirect !== 'manual') throw new Error('une redirection se suivrait');
    if (!lireJeton(jeton).signe) return BanqueSimulee.erreur('UNAUTHORIZED_ACCESS', 401);
    const r = this.interception?.(a);
    if (r === 'coupe') throw new TypeError('fetch failed');
    return r ?? this.repondre(a);
  }) as typeof fetch;

  private repondre(a: Appel): Response {
    const [, quoi, id, suite] = a.chemin.split('/');
    if (quoi === 'aspsps') return BanqueSimulee.json({ aspsps: this.banques });
    if (quoi === 'auth') {
      this.demande = a.body;
      return BanqueSimulee.json({ url: 'https://banque.invalid/accord?id=1', authorization_id: 'a1' });
    }
    if (quoi === 'sessions' && a.method === 'POST') {
      if (a.body.code !== CODE) return BanqueSimulee.erreur('WRONG_AUTHORIZATION_CODE');
      const session = `aaaaaaaa-0000-4000-8000-${String(++this.n).padStart(12, '0')}`;
      const uids = new Map(this.comptes.map((c, i) => [`uid-${this.n}-${i}`, c]));
      this.sessions.set(session, { vivante: true, uids });
      const accounts = [...uids].map(([uid, c]) => ({ uid, identification_hash: c.hash, name: c.name ?? 'M. Inventé', currency: c.currency ?? 'EUR', account_id: { iban: c.iban } }));
      return BanqueSimulee.json({ session_id: session, accounts, aspsp: this.demande!.aspsp, psu_type: 'personal', access: this.demande!.access });
    }
    if (quoi === 'sessions') {
      this.sessions.get(id!)!.vivante = false;
      return BanqueSimulee.json({ message: 'OK' });
    }
    if (quoi === 'accounts' && suite === 'transactions') {
      const s = [...this.sessions.values()].find((x) => x.uids.has(id!));
      if (!s?.vivante) return BanqueSimulee.erreur('EXPIRED_SESSION', 401);
      const { date_from, strategy, continuation_key } = a.query;
      if (this.plusLoin && strategy !== 'longest' && (!date_from || date_from < this.plusLoin)) return BanqueSimulee.erreur('WRONG_TRANSACTIONS_PERIOD');
      const toutes = s.uids.get(id!)!.operations.filter((o: any) => !date_from || (o.booking_date ?? '9') >= date_from).filter((o: any) => !this.plusLoin || (o.booking_date ?? '9') >= this.plusLoin);
      const debut = Number(continuation_key ?? 0);
      const fin = debut + this.taillePage;
      return BanqueSimulee.json({ transactions: toutes.slice(debut, fin), continuation_key: fin < toutes.length ? String(fin) : null });
    }
    return BanqueSimulee.erreur('NOT_FOUND', 404);
  }
}
