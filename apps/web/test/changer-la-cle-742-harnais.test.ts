// Harnais d'audit de #742 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Il est ici, et non au cœur, parce que le client du relais y est. Hors registre :
// `changer-la-cle-742-ecran-harnais.test.ts`, et `changer-cle-cli-742-harnais.test.ts` dans packages/core/test.
/** Après un changement de clé : qui l'apprend, qui retrouve tout, et qui n'a plus rien (#742, points 1 à 6). Tests du codeur retenus et complétés. */
import { describe, expect, it, vi } from 'vitest';
import {
  changeDatasetKey, createInvitation, exportBundle, keyId, LedgerStore, makeBundleFile, memoryTransportPair, needsNewInvitation, openMessage, pendingKeyNotices, readInvitation,
  receiveBundleFile, receiveDeposits, relayRoom, runSync, sealMessage,
} from '@tirelire/core';
import { announceKeyChange } from '../src/lib/relay';
import { copie, deposes, ecrire, groupe, invite, lignes, neuf, relais, sync } from './salonDEssai';

const REMPLACEE = 'La clé de ce jeu a été remplacée. Demandez une nouvelle invitation. Vos données sont toujours là.';

describe('[niveau 0] I8 · #742 · 1 et 2. changer la clé, et le dire à l’ancien salon', () => {
  it('une clé neuve, les mêmes données, la même identité ; l’annonce ne porte ni la nouvelle clé ni rien qui y mène', async () => {
    const [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    const [octets, jeu, kid, salon] = [Buffer.from(a.export()), a.datasetId, keyId(a), relayRoom(a)];
    const avant = deposes(salon).length;
    changeDatasetKey(a);
    expect(Buffer.from(a.export()).equals(octets)).toBe(true);
    expect([a.datasetId, keyId(a) === kid, relayRoom(a) === salon]).toEqual([jeu, false, false]);
    expect(await announceKeyChange(a, 'Téléphone')).toBe(true);
    expect(deposes(salon)).toHaveLength(avant + 1);
    const { iv, blob } = deposes(salon).at(-1)!;
    const message = (await openMessage(b, { format: 'tirelire-enveloppe', v: 1, kid, iv, blob })) as Record<string, unknown>;
    expect(Object.keys(message).sort()).toEqual(['dataset', 'format', 'min', 'name', 'sentAt', 'site', 'type', 'version']);
    const nouvelle = readInvitation(createInvitation(a)).key;
    for (const secret of [nouvelle, keyId(a), relayRoom(a)]) expect(JSON.stringify(message)).not.toContain(secret);
    // Une fois l'annonce partie, l'ancienne clé s'oublie.
    expect(JSON.stringify(a.instanceState())).not.toContain(readInvitation(createInvitation(b)).key);
  });

  it('[niveau 1] sans relais enregistré, rien ne part ; un relais muet n’empêche rien, et l’annonce part plus tard, même après une fermeture', async () => {
    const seul = await neuf('s');
    createInvitation(seul);
    changeDatasetKey(seul);
    expect([await announceKeyChange(seul), relais.requetes]).toEqual([true, []]);

    let [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    const salon = relayRoom(a);
    relais.muet = true;
    changeDatasetKey(a);
    expect(await announceKeyChange(a)).toBe(false);
    await expect(sync(a)).rejects.toThrow('réseau coupé');
    relais.muet = false;
    a = await copie(a);
    const avant = deposes(salon).length;
    await sync(a);
    expect(deposes(salon)).toHaveLength(avant + 1);
    expect((await sync(b)).keyReplaced).toBe(true);
    await sync(a);
    expect(deposes(salon)).toHaveLength(avant + 1);
  });

  it('un échange en cours quand la clé change ne dépose ni ne retient rien de l’ancien salon', async () => {
    const [a] = await groupe('b');
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const r = await vrai(url, init);
      if (!init?.method) changeDatasetKey(a!);
      return r;
    });
    await expect(sync(a!)).rejects.toThrow('La clé a changé pendant l’échange');
    expect(a!.getLocal('relay_pulled_after')).toBeUndefined();
  });
});

/** Point 3. `muette` : A change la clé sans que l'ancien salon l'apprenne. */
async function labsenteLApprend(muette = false) {
  const [a, , c] = (await groupe('b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
  const z = await copie(c, 'z');
  const salon = relayRoom(a);
  ecrire(a, 'avant');
  await sync(a);
  ecrire(c, 'de-c');
  changeDatasetKey(a);
  if (muette) for (const annonce of pendingKeyNotices(a)) annonce.accepted();
  await announceKeyChange(a);
  ecrire(z, 'apres');
  const { iv, blob } = await sealMessage(z, exportBundle(z));
  deposes(salon).push({ id: deposes(salon).length + 1, site: 'z', iv, blob }, { id: deposes(salon).length + 2, site: 'z', iv: 'x', blob: 'x' });
  // Le cœur s'arrête de lui-même à l'annonce, quel que soit l'ordre où il reçoit les dépôts.
  const annonce = await openMessage(c, { format: 'tirelire-enveloppe', v: 1, kid: keyId(c), ...deposes(salon).at(-3)! });
  const seule = await copie(c);
  expect(receiveDeposits(seule, [{ id: 102, message: exportBundle(z) }, { id: 101, message: annonce }])).toMatchObject({ bundles: 0, applied: 0, keyReplaced: true });
  const combien = deposes(salon).length;
  expect(await sync(c)).toMatchObject({ applied: 1, pushed: 0, keyReplaced: true });
  const ids = lignes(c).map((r) => r.id);
  expect(ids).toEqual(expect.arrayContaining(['avant', 'de-c']));
  expect(ids).not.toContain('apres');
  relais.requetes = [];
  for (let i = 0; i < 2; i++) expect(await sync(await copie(c))).toMatchObject({ applied: 0, keyReplaced: true });
  expect([relais.requetes, deposes(salon).length]).toEqual([[], combien]);
  // Elle n'invite plus avec cette clé, et une ancienne invitation ne la remet pas dans ce salon.
  expect(() => createInvitation(c)).toThrow(REMPLACEE);
  expect(() => invite(z, c)).toThrow(/clé qui a été remplacée/);
  // Par fichier et en direct : le refus de #740.
  const paquet = (await makeBundleFile(a)).text;
  await expect(receiveBundleFile(c, paquet)).rejects.toThrow(/pas la même clé/);
  const [x, y] = memoryTransportPair();
  const directs = await Promise.allSettled([runSync(a, x, { timeoutMs: 500 }), runSync(c, y, { timeoutMs: 500 })]);
  expect(directs.map((d) => (d.status === 'rejected' ? String(d.reason) : ''))).toEqual([expect.stringMatching(/pas la même clé/), expect.stringMatching(/pas la même clé/)]);
}

describe('[niveau 0] I8 · #742 · 3 à 6. absente, réinvitée, exclue', () => {
  it('3. C applique ce qui précède, rien de ce qui suit, même illisible ; ne dépose rien ; le redit sans plus toucher au salon', () => labsenteLApprend());

  it('4. réinvitées, B et C retrouvent tout et gardent ce qu’elles n’avaient pas envoyé ; les conflits se montrent', async () => {
    const [a, b, c] = (await groupe('b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(b, 'de-b');
    ecrire(b, 'un', 'vu par B');
    ecrire(c, 'de-c');
    changeDatasetKey(a);
    ecrire(a, 'un', 'vu par A');
    await sync(a);
    invite(a, b);
    const conflits = [];
    for (const s of [b, a, b, a]) conflits.push(...(await sync(s)).conflicts);
    expect(lignes(b)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toContain('de-b');
    expect(new Set(conflits.map((x) => x.rowId))).toEqual(new Set(['un']));
    ecrire(a, 'plus-tard');
    await sync(a);
    expect((await sync(c)).keyReplaced).toBe(true);
    invite(b, c);
    for (let i = 0; i < 2; i++) for (const s of [c, a, b]) await sync(s);
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toContain('de-c');
    for (const s of [a, b, c]) expect([needsNewInvitation(s), (await sync(s)).pushed]).toEqual([false, 0]);
  });

  it('5. Z n’ouvre rien de ce qui s’échange ensuite, et rien de ce qu’il dépose ne parvient', async () => {
    const [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    const z = await copie(b, 'z');
    const ancien = relayRoom(z);
    changeDatasetKey(a);
    invite(a, b);
    ecrire(a, 'secret');
    for (const s of [a, b, a]) await sync(s);
    ecrire(z, 'de-z');
    await sync(z);
    expect(needsNewInvitation(z)).toBe(true);
    for (const { iv, blob } of deposes(relayRoom(a))) await expect(openMessage(z, { format: 'tirelire-enveloppe', v: 1, kid: keyId(a), iv, blob })).rejects.toThrow(/pas la même clé/);
    const { iv, blob } = await sealMessage(z, exportBundle(z));
    deposes(ancien).push({ id: 99, site: 'z', iv, blob });
    for (const s of [a, b]) {
      await sync(s);
      expect(lignes(s).map((r) => r.id)).not.toContain('de-z');
    }
    await expect(receiveBundleFile(z, (await makeBundleFile(a)).text)).rejects.toThrow(/pas la même clé/);
    await expect(receiveBundleFile(a, (await makeBundleFile(z)).text)).rejects.toThrow(/pas la même clé/);
  });

  it('6. deux changements à la fois : chacune garde ses données, et inviter l’une depuis l’autre les remet ensemble', async () => {
    const [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    ecrire(a, 'de-a');
    ecrire(b, 'de-b');
    changeDatasetKey(a);
    changeDatasetKey(b);
    for (const s of [a, b]) expect((await sync(s)).keyReplaced).toBe(false);
    invite(a, b);
    for (const s of [b, a, b, a]) await sync(s);
    expect(lignes(b)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toEqual(expect.arrayContaining(['de-a', 'de-b']));
  });

  it.fails('témoin rouge · une clé changée sans que l’ancien salon l’apprenne', () => labsenteLApprend(true));
});
