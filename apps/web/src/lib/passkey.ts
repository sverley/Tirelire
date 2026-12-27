/**
 * La passkey de Tirelire (D107, #909) : la créer, ou la demander, et le secret qu'elle rend (l'extension PRF de WebAuthn).
 *
 * Elle ne prouve rien à personne : aucun serveur ne la vérifie, et rien n'en part. Son secret, 32 octets, sert au cœur
 * (`cle-profil.ts`) ; il ne se garde pas. Le système la demande sans qu'on dise laquelle : rien de ce que l'appareil garde ne
 * la désigne, et c'est `VALEUR_PRF`, la même pour toutes, qui le permet.
 *
 * Aucune passkey n'en remplace une autre : chacune naît sous un identifiant tiré au sort.
 */
import { isNative } from './platform';
import { nomDeLAppareil } from './nomDeLAppareil';
import { veille } from './veille.svelte';

/** Ce que chaque passkey de Tirelire reçoit pour en tirer son secret. La changer fermerait tout ce qui existe. */
export const VALEUR_PRF = 'tirelire/passkey/prf/v1';

/** Ce que la fenêtre du système a donné. `annulee` : fermée, expirée, ou en échec ; `creee` : la passkey est née, il reste à la demander. */
export type Reponse = { secret: Uint8Array } | { refus: 'sans-secret' } | { refus: 'annulee'; creee?: Uint8Array | undefined };

/** Le temps laissé à la fenêtre du système. */
const DELAI = 180_000;

const auHasard = () => crypto.getRandomValues(new Uint8Array(32));
const prf = () => ({ prf: { eval: { first: new TextEncoder().encode(VALEUR_PRF) } } }) as AuthenticationExtensionsClientInputs;

/** Cette page peut-elle demander une passkey ? L'application Android ne le peut pas encore (`docs/cibles.md`). */
export const passkeyPossible = (): boolean => !isNative && typeof PublicKeyCredential !== 'undefined' && !!navigator.credentials?.create && !!navigator.credentials.get;

function secretDe(rendue: PublicKeyCredential): { active: boolean; secret?: Uint8Array } {
  const { prf: r } = rendue.getClientExtensionResults() as { prf?: { enabled?: boolean; results?: { first?: BufferSource } } };
  const lu = r?.results?.first;
  if (!lu) return { active: !!r?.enabled };
  const octets = ArrayBuffer.isView(lu) ? new Uint8Array(lu.buffer, lu.byteOffset, lu.byteLength) : new Uint8Array(lu);
  return octets.length === 32 ? { active: true, secret: octets.slice() } : { active: false };
}

/** Demande une passkey de Tirelire, n'importe laquelle, ou `laquelle` si elle vient de naître ici. */
export function demanderLaPasskey(laquelle?: Uint8Array): Promise<Reponse> {
  return veille.pendantLaFenetre(() => demander(laquelle));
}

async function demander(laquelle?: Uint8Array): Promise<Reponse> {
  let rendue: PublicKeyCredential | null;
  try {
    rendue = (await navigator.credentials.get({
      publicKey: {
        challenge: auHasard(),
        timeout: DELAI,
        userVerification: 'required',
        extensions: prf(),
        ...(laquelle ? { allowCredentials: [{ type: 'public-key' as const, id: laquelle as BufferSource }] } : {}),
      },
    })) as PublicKeyCredential | null;
  } catch {
    rendue = null;
  }
  if (!rendue) return { refus: 'annulee', creee: laquelle };
  const { secret } = secretDe(rendue);
  return secret ? { secret } : { refus: 'sans-secret' };
}

/** Crée une passkey sous ce nom. Si le système ne rend pas son secret en la créant, il la redemande aussitôt. */
export function creerLaPasskey(nom: string): Promise<Reponse> {
  return veille.pendantLaFenetre(() => creer(nom));
}

async function creer(nom: string): Promise<Reponse> {
  let rendue: PublicKeyCredential | null;
  try {
    rendue = (await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Tirelire' },
        user: { id: auHasard(), name: nom, displayName: nom },
        challenge: auHasard(),
        pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: 'public-key' as const, alg })),
        timeout: DELAI,
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        attestation: 'none',
        extensions: prf(),
      },
    })) as PublicKeyCredential | null;
  } catch {
    rendue = null;
  }
  if (!rendue) return { refus: 'annulee' };
  const { active, secret } = secretDe(rendue);
  if (secret) return { secret };
  return active ? demander(new Uint8Array(rendue.rawId)) : { refus: 'sans-secret' };
}

/**
 * Le nom sous lequel une protection se retrouve, dans la fenêtre du système et chez le gestionnaire de mots de passe : Tirelire,
 * le jour et l'heure, une marque tirée au sort — deux protections n'ont jamais le même —, et l'appareil, en dernier : un nom long se coupe.
 */
export function nomDeProtection(): string {
  const d = new Date();
  const deux = (n: number) => String(n).padStart(2, '0');
  const marque = [...crypto.getRandomValues(new Uint8Array(4))].map((o) => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[o % 31]).join('');
  const appareil = nomDeLAppareil();
  return `Tirelire · ${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()} ${deux(d.getHours())}:${deux(d.getMinutes())} · ${marque}${appareil ? ` · ${appareil}` : ''}`;
}

/** Propose au gestionnaire du navigateur de garder ce code, là où il sait le faire sur demande ; ailleurs, le formulaire de l'écran y suffit. */
export function proposerAuGestionnaire(identifiant: string, code: string): void {
  try {
    const { PasswordCredential } = window as unknown as { PasswordCredential?: new (d: { id: string; password: string; name: string }) => Credential };
    if (PasswordCredential) navigator.credentials.store(new PasswordCredential({ id: identifiant, password: code, name: 'Tirelire' })).catch(() => undefined);
  } catch {
    /* le code est affiché, et se copie */
  }
}
