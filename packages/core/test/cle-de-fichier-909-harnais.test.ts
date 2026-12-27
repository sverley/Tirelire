/** Harnais d'audit de #909, au cœur, hors registre : point 30, la clé de fichier qu'un secret donne. Composé des tests du codeur. Tout est inventé (D84). */
import { hkdfSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { closeProfileKey, fileKeyFromSecret, newProfileKey, openProfileKey, ProfileRefused } from '../src/index.js';

const PASSKEY = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
const CODE = 'ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456';
const hex = (o: Uint8Array) => Buffer.from(o).toString('hex');
const attendue = (secret: Uint8Array | string, etiquette: string) => Buffer.from(hkdfSync('sha256', secret, new Uint8Array(), etiquette, 32)).toString('hex');

describe('[niveau 0] #909 · 30 · la clé de fichier', () => {
  it('l’exemplaire figé : HKDF-SHA-256 du secret et de son étiquette seuls', () => {
    expect(hex(fileKeyFromSecret({ code: CODE }))).toBe('d61b55a5e5cb8ee1462a5d51c0b33d19b039eeb54bed3d2f3250f9f19c8bb96c');
    expect(hex(fileKeyFromSecret({ passkey: PASSKEY }))).toBe('ebdf589c62b5fe5d082910de2adf316dec2d622077c70fbf5b24155b3b736034');
    expect(hex(fileKeyFromSecret({ code: CODE }))).toBe(attendue(CODE.replaceAll('-', ''), 'tirelire/fichier/code/v1'));
    expect(hex(fileKeyFromSecret({ passkey: PASSKEY }))).toBe(attendue(PASSKEY, 'tirelire/fichier/passkey/v1'));
  });

  it('un code écrit autrement rend la même clé ; ce qui n’est pas un secret n’en rend aucune', () => {
    const cle = fileKeyFromSecret({ code: CODE });
    for (const ecrit of [CODE.toLowerCase(), CODE.replaceAll('-', ''), ` ${CODE.replaceAll('-', ' – ')}\n`]) expect(fileKeyFromSecret({ code: ecrit })).toEqual(cle);
    for (const non of [{ code: '' }, { code: CODE.slice(1) }, { passkey: PASSKEY.slice(1) }]) expect(() => fileKeyFromSecret(non)).toThrow(ProfileRefused);
  });

  it('elle n’ouvre pas le profil que son secret ouvre', async () => {
    const closed = await closeProfileKey(newProfileKey(), { passkey: PASSKEY, code: CODE });
    for (const secret of [{ code: CODE }, { passkey: PASSKEY }]) await expect(openProfileKey([{ profile: 1, closed }], { passkey: fileKeyFromSecret(secret) })).rejects.toThrow(ProfileRefused);
  });
});
