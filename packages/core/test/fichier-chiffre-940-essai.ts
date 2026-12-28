/** Ce que partagent les harnais de #940 : des clés inventées (D84), de quoi changer un fichier fermé, et un second programme, écrit d'après le document. */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import { fileKeyFromSecret, newRescueCode, openSealedFile, sealFile, SealedFileRefused, type FileKey } from '../src/index.js';

/** Celui de docs/format-fichier-chiffre.md. */
export const EXEMPLAIRE = '{"format":"tirelire-fichier","v":1,"serrures":[{"par":"code","iv":"9XYK3E7gWF6yAELu","cle":"wCe7oCKoYAP6SNTSTqrUJMzGwf1ET_BVAfXfoEWulQzPRVkX404Q7Q_T62mSWsnX"},{"par":"passkey","iv":"QKpeKvNUbSf0QdHt","cle":"ylySYpwMa247B0JLsDpJ5t3I4i6yLegnKjTBz39zEEyMK95lABXZnWBvuaFk3clp"},{"par":"jeu","kid":"yXg5hrdg2NB4lGBIC9Yq6w","iv":"QfnZKg3LDREFxy9T","cle":"vPzJuxWAYF7j1HLnSlOPnLA3G2hMMKei-eahzw74PyNQI3tjatW-Yo5HloFe5JNh"}],"iv":"tA8AQWXq0HRm4oWL","blob":"Cizk_Z9bQA8pDcOo_h7T_4FwfLQx5xkDdnh5Snqu_3ecZzBmcxig4m8Fj761LRQnWfYaXwfpuuIERN4"}';
export const CODE = 'ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456';
export const PASSKEY = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
export const JEU = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
export const KID = 'yXg5hrdg2NB4lGBIC9Yq6w'; // l'exemple de docs/synchronisation.md
export const AUTRE_JEU = 'Zm9ybWF0cy1wdWJsaWVzLWNsZS1pbnZlbnRlZS04MjE';
export const code: FileKey = { code: fileKeyFromSecret({ code: CODE }) };
export const passkey: FileKey = { passkey: fileKeyFromSecret({ passkey: PASSKEY }) };
export const jeu: FileKey = { jeu: JEU };
export const TOUTES = { code, passkey, jeu };
export const autreCode = (): FileKey => ({ code: fileKeyFromSecret({ code: newRescueCode() }) });

export interface Scelle {
  format: string;
  v: number;
  serrures: Array<Record<string, unknown>>;
  iv: string;
  blob: string;
}
export const lire = (t: string) => JSON.parse(t) as Scelle;
export const octets = (t: string) => new TextEncoder().encode(t);
export const enClair = (o: Uint8Array) => new TextDecoder().decode(o);
export const CLAIR = '{"format":"tirelire-budget","version":11}';
export const raison = async (contenu: string | Uint8Array, cles: FileKey[]) =>
  openSealedFile(contenu, cles).then(
    () => 'ouvert',
    (e: unknown) => {
      expect(e).toBeInstanceOf(SealedFileRefused);
      return (e as SealedFileRefused).reason;
    },
  );
export const change = async (f: (s: Scelle) => unknown, cles: FileKey[] = Object.values(TOUTES)) => {
  const s = lire(await sealFile(octets(CLAIR), cles));
  return JSON.stringify(f(s) ?? s);
};
/** Le même base64url, un bit changé à cet octet. */
export const gate = (t: unknown, i = 0) => {
  const o = Buffer.from(t as string, 'base64url');
  o[i]! ^= 1;
  return o.toString('base64url');
};

// Écrit d'après docs/format-fichier-chiffre.md seul, sans rien du cœur.
export const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
export const derive = (secret: Uint8Array, etiquette: string, n: number) => Buffer.from(hkdfSync('sha256', secret, new Uint8Array(), etiquette, n));
export const SECRETS = { code: Buffer.from('ABCDEFGHJKMNPQRSTUVWXYZ23456'), passkey: PASSKEY, jeu: Buffer.from(JEU, 'base64url') };
export const dechiffre = (cle: Uint8Array, aad: string, iv: unknown, blob: unknown) => {
  const b = Buffer.from(blob as string, 'base64url');
  const d = createDecipheriv('aes-256-gcm', cle, Buffer.from(iv as string, 'base64url')).setAAD(Buffer.from(aad));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(0, -16)), d.final()]);
};
export const chiffre = (cle: Uint8Array, aad: string, clair: Uint8Array) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', cle, iv).setAAD(Buffer.from(aad));
  return { iv: b64(iv), blob: b64(Buffer.concat([c.update(clair), c.final(), c.getAuthTag()])) };
};
export const aadDe = (par: string, kid?: string) => `tirelire-fichier\n1\n${par}${kid ? `\n${kid}` : ''}`;
