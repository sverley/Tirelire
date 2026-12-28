/** #942 — ce que le cœur n'offre plus (point 3), et le paquet qu'écrit la prochaine référence de format (#821). Tests du codeur ; le harnais est `avant-groupe-942-harnais.test.ts`. */
import { expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import { recevoirLePaquet } from './formats-publies/paquet.js';
// @ts-expect-error — un script, sans types.
import { CLE, ecrireLeProjet } from './formats-publies/projet-invente.mjs';
import { SQL } from './membres-932-essai.js';

it('[niveau 4] #942 · 3. le cœur n’offre plus rien de l’ancien échange', () => {
  for (const nom of ['createInvitation', 'readInvitation', 'invitationEffect', 'invitationEffectText', 'holdsInvitation', 'replacesKey', 'joinWithInvitation', 'joinThroughRelay', 'joinWithoutRelay', 'createAnswer', 'readAnswer', 'KEY_CHANGE_WARNING', 'KEY_REPLACEMENT_WARNING', 'KEY_REPLACED_NOTICE', 'ENVELOPE_VERSION', 'openFormerDeposits', 'sealFormer', 'openFormer'])
    expect(coeur).not.toHaveProperty(nom);
});

it('[niveau 4] #942 · 4. le paquet de groupe qu’écrit le projet inventé se relit par la voie des références', async () => {
  const p = await ecrireLeProjet(coeur, SQL);
  const s = await coeur.LedgerStore.create({ sqlJs: SQL, bytes: p.octets });
  const vierge = await coeur.LedgerStore.create({ sqlJs: SQL });
  expect(JSON.parse(p.paquet)).toMatchObject({ v: 2 });
  await recevoirLePaquet(vierge, s.datasetId, CLE, p.paquet);
  const lignes = (x: typeof s) => x.rowsNewerThan({}).sort((a, b) => (a.t + a.id < b.t + b.id ? -1 : 1));
  expect(lignes(vierge)).toEqual(lignes(s));
});
