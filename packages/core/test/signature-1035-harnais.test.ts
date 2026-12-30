/**
 * Harnais d'audit de #1035 : sans WebCrypto, la signature de la banque et le chiffrement gardent chacun leur message
 * (point 1 du « Fait quand »), composé du test du codeur. Hors registre. Tout est inventé.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chiffrer } from '../src/chiffrement.js';
import { bankToken, readBankKey } from '../src/index.js';
import { PEM } from './banque-simulee-1000.js';

afterEach(() => vi.unstubAllGlobals());

describe('#1035 · sans WebCrypto', () => {
  it('[niveau 3] 1. la banque et le chiffrement gardent chacun son message', async () => {
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => a });
    const signature = 'La signature n’est pas disponible ici : ouvrez Tirelire par une adresse en https://. Rien n’est parti.';
    await expect(readBankKey(PEM)).rejects.toThrow(signature);
    await expect(bankToken({ appId: 'a', key: 'AAAA' })).rejects.toThrow(signature);
    await expect(chiffrer(new Uint8Array(32), new Uint8Array(0), new Uint8Array(1))).rejects.toThrow(
      'Le chiffrement n’est pas disponible ici : ouvrez Tirelire par une adresse en https://. Rien n’a été écrit ni envoyé.',
    );
  });
});
