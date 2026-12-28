/**
 * #927, dans le cœur : qui entre par une passkey s'annonce une fois sur chacun des autres (point 15), ce que dit une instance hors du groupe (point 12), et ce que
 * radier une passkey dit (point 17). Chaque titre dit le point du « Fait quand ». Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  addPasskey, dismissPasskeyArrivals, enterByPasskey, findByPasskey, groupStanding, keyringStatus, LedgerStore, passkeyArrivals, relaySync, removalTexts, removeMembers, updateKeyring,
} from '../src/index.js';
import { beginGroup, memberList, setRelayAddress } from '../src/index.js';
import { RelaisDEssai } from './relais-d-essai.js';

const sqlJs = await initSqlJs();
const SECRET = new Uint8Array(32).fill(9);
const neuf = (siteId: string) => LedgerStore.create({ sqlJs, siteId });

async function monde(faire: (relais: string) => Promise<void>) {
  const relais = await new RelaisDEssai().demarrer();
  try {
    await faire(relais.adresse);
  } finally {
    await relais.arreter();
  }
}
async function premier(url: string): Promise<LedgerStore> {
  const a = await neuf('a');
  a.upsert('categories', { id: 'c', name: 'Courses', nature: 'expense' });
  setRelayAddress(a, url);
  beginGroup(a, { name: 'Ordinateur' });
  passkeyArrivals(a);
  addPasskey(a, SECRET, 'Trousseau de clés');
  await relaySync(a, { url });
  await updateKeyring(a, SECRET);
  return a;
}
async function entrer(url: string, nom: string): Promise<LedgerStore> {
  const n = await neuf(nom);
  const { datasets } = await findByPasskey(SECRET, url, [n]);
  expect(await enterByPasskey(n, SECRET, datasets[0]!, { name: nom })).toMatchObject({ entered: true, complete: true });
  return n;
}

describe('[niveau 4] #927 · un appareil entré par une passkey s’annonce une fois', () => {
  it('15 · le nom, le jour, la passkey ; vu, plus rien ; celui qui vient d’entrer n’annonce pas ceux d’avant', () =>
    monde(async (url) => {
      const a = await premier(url);
      expect(passkeyArrivals(a)).toEqual([]);
      const b = await entrer(url, 'Téléphone');
      const c = await entrer(url, 'Tablette');
      expect([passkeyArrivals(b), passkeyArrivals(c)]).toEqual([[], []]);
      await relaySync(a, { url });
      await relaySync(b, { url });
      const arrivees = passkeyArrivals(a);
      expect(arrivees.map((x) => x.name).sort()).toEqual(['Tablette', 'Téléphone']);
      expect(arrivees[0]!.passkey.name).toBe('Trousseau de clés');
      expect(passkeyArrivals(b).map((x) => x.name)).toEqual(['Tablette']);
      dismissPasskeyArrivals(a, arrivees.map((x) => x.id));
      expect(passkeyArrivals(a)).toEqual([]);
    }));

  it('15 · la passkey radiée entre-temps, l’annonce la nomme encore', () =>
    monde(async (url) => {
      const a = await premier(url);
      await entrer(url, 'Téléphone');
      await relaySync(a, { url });
      const passkey = memberList(a)!.members.find((m) => m.kind === 'passkey')!;
      removeMembers(a, [passkey.id]);
      expect(passkeyArrivals(a)).toMatchObject([{ name: 'Téléphone', passkey: { id: passkey.id, name: 'Trousseau de clés' } }]);
    }));
});

describe('[niveau 4] #927 · ce que le cœur en dit', () => {
  it('12, 13 · hors du groupe, l’autre voie se dit à part, tant qu’une passkey y est ; l’état d’une passkey se lit par son `id`', () =>
    monde(async (url) => {
      const a = await premier(url);
      const b = await entrer(url, 'Téléphone');
      await relaySync(a, { url });
      const [passkey, telephone] = ['Trousseau de clés', 'Téléphone'].map((n) => memberList(a)!.members.find((m) => m.name === n)!.id);
      expect(keyringStatus(a, passkey)).toEqual(keyringStatus(a, SECRET));
      removeMembers(a, [telephone!]);
      await relaySync(a, { url });
      await relaySync(b, { url }).catch(() => undefined);
      expect(groupStanding(b)).toMatchObject({ status: 'removed', text: expect.not.stringContaining('passkey'), passkeyText: expect.stringContaining('passkey') });
    }));

  it('17 · radier une passkey : plus personne n’entre par elle, elle ouvre toujours, et elle reste chez le gestionnaire', () => {
    const dit = removalTexts({ name: 'P', kind: 'passkey' }).join(' ');
    for (const x of ['ne fera plus entrer personne', 'ouvre toujours les appareils et les fichiers', 'a fait entrer restent', 'reste chez le gestionnaire']) expect(dit).toContain(x);
  });
});
