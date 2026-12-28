/**
 * Un appareil qui a des passkeys, pour les tests sans navigateur (#909) : ce que `navigator.credentials` rendrait. Chacune
 * a son secret, qui ne dépend que d'elle et de la valeur demandée, comme l'extension PRF le veut. Données inventées (D84).
 */
import { createHash, randomBytes } from 'node:crypto';

interface Passkey {
  id: Uint8Array;
  nom: string;
}
export const passkeys: Passkey[] = [];
export const demandes: Array<{ quoi: 'create' | 'get'; options: Record<string, any> }> = [];
/** Ce que fait la fenêtre du système. `apresCoup` : créer ne rend pas le secret, le demander ensuite le rend. */
export const fenetre = { creer: 'secret' as 'secret' | 'apresCoup' | 'sansSecret' | 'annule', donner: 'secret' as 'secret' | 'sansSecret' | 'annule', laquelle: 0 };

export const secretDe = (p: Passkey, valeur: Uint8Array) => new Uint8Array(createHash('sha256').update(p.id).update(valeur).digest());
function rendre(p: Passkey, options: Record<string, any>, prf: 'secret' | 'active' | 'rien') {
  const valeur = options['extensions'].prf.eval.first as Uint8Array;
  return {
    rawId: p.id.slice().buffer,
    getClientExtensionResults: () => (prf === 'rien' ? {} : { prf: { ...(options['user'] ? { enabled: true } : {}), ...(prf === 'secret' ? { results: { first: secretDe(p, valeur).buffer } } : {}) } }),
  };
}
const annulee = () => Promise.reject(new DOMException('refusé', 'NotAllowedError'));

export function installerLesPasskeys(): void {
  passkeys.length = demandes.length = 0;
  Object.assign(fenetre, { creer: 'secret', donner: 'secret', laquelle: 0 });
  (globalThis as any).PublicKeyCredential = class {};
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      create: async ({ publicKey }: { publicKey: Record<string, any> }) => {
        demandes.push({ quoi: 'create', options: publicKey });
        if (fenetre.creer === 'annule') return annulee();
        const p = { id: new Uint8Array(randomBytes(16)), nom: publicKey['user'].name as string };
        passkeys.push(p);
        return rendre(p, publicKey, ({ secret: 'secret', apresCoup: 'active', sansSecret: 'rien' } as const)[fenetre.creer]);
      },
      get: async ({ publicKey }: { publicKey: Record<string, any> }) => {
        demandes.push({ quoi: 'get', options: publicKey });
        const permises = publicKey['allowCredentials'] as Array<{ id: Uint8Array }> | undefined;
        const p = permises ? passkeys.find((x) => Buffer.from(x.id).equals(Buffer.from(permises[0]!.id))) : passkeys[fenetre.laquelle];
        if (fenetre.donner === 'annule' || !p) return annulee();
        return rendre(p, publicKey, fenetre.donner === 'secret' ? 'secret' : 'rien');
      },
    },
  });
}
export function retirerLesPasskeys(): void {
  delete (globalThis as any).PublicKeyCredential;
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: undefined });
}
