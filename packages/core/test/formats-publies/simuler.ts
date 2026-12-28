/** Des versions simulées du code (#821, points 7 et 9) : une copie de ses modules, dont le format change avant qu'ils ne se chargent. */
import { vi } from 'vitest';
import type { Code } from './verifier.js';

type Schema = typeof import('../../src/schema.js');
type Formes = typeof import('../../src/formes.js');

export async function simuler({ numeros = {}, changer }: { numeros?: Partial<Pick<Schema, 'FORMAT_VERSION' | 'FORMAT_MIN' | 'OLDEST_READ'>>; changer?: (schema: Schema, formes: Formes) => void }): Promise<Code> {
  vi.resetModules();
  vi.doMock('../../src/schema.js', async (original) => ({ ...(await original<Schema>()), ...numeros }));
  try {
    const schema = await import('../../src/schema.js');
    const formes = await import('../../src/formes.js');
    changer?.(schema, formes);
    return { schema, formes, coeur: await import('../../src/index.js'), executer: (await import('../../bin/commandes.js')).executer, recevoirLePaquet: (await import('./paquet.js')).recevoirLePaquet };
  } finally {
    vi.doUnmock('../../src/schema.js');
    vi.resetModules();
  }
}
