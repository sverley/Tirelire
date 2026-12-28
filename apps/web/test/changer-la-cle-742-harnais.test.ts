// Harnais d'audit de #742 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Il est ici, et non au cœur, parce que son relais d'essai y est (`salonDEssai.ts`). Hors registre :
// `changer-la-cle-742-ecran-harnais.test.ts`, et `changer-cle-cli-742-harnais.test.ts` dans packages/core/test.
/**
 * Après un changement de clé, dans un groupe (#942) : qui l'apprend, qui retrouve tout, et qui n'a plus rien (#742, points 1 à 6). La clé neuve y est remise par
 * l'annonce : ceux qui restent n'ont pas à être réinvités (#923). Tests du codeur retenus et complétés.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  changeDatasetKey, exportBundle, groupStanding, instanceIdentity, inviteToGroup, keyId, LedgerStore, makeBundleFile, memoryTransportPair, needsNewInvitation, openDeposits, openMessage, pendingCuts,
  receiveBundleFile, receiveDeposits, relayRoom, relayRoomAt, removeMembers, runSync, sealMessage,
} from '@tirelire/core';
import { commencer, copie, deposer, deposes, ecrire, enGroupe, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';

const cle = (s: LedgerStore) => s.getLocal('dataset_key')!;
const radier = (par: LedgerStore, qui: LedgerStore) => removeMembers(par, [instanceIdentity(qui).id]);
const PAS_LA_MEME = /pas la même clé/;
const RADIE = /a été radié du groupe/;

describe('[niveau 0] I8 · #742 · 1 et 2. changer la clé, et le dire à l’ancien salon', () => {
  it('une clé neuve, les mêmes données, la même identité ; l’annonce ne porte ni la nouvelle clé ni rien qui y mène', async () => {
    const [a, b] = (await enGroupe('b')) as [LedgerStore, LedgerStore];
    const [octets, jeu, kid, salon] = [Buffer.from(a.export()), a.datasetId, keyId(a), relayRoom(a)];
    changeDatasetKey(a);
    expect(Buffer.from(a.export()).equals(octets)).toBe(true);
    expect([a.datasetId, keyId(a) === kid, relayRoom(a) === salon]).toEqual([jeu, false, false]);
    expect((await sync(a)).cuts).toBeUndefined();
    expect(deposes(salon)).toHaveLength(1); // il ne reste que l'annonce (#913)
    const { envelope } = deposes(salon).at(-1)!;
    expect(envelope['kid']).toBe(kid);
    // Ce qu'y lit qui tient l'ancienne clé : à chaque membre la sienne, scellée pour lui seul.
    const message = (await openMessage(b, envelope)) as Record<string, unknown>;
    expect(message).toMatchObject({ type: 'cle_remplacee', dataset: a.datasetId });
    for (const secret of [cle(a), relayRoom(a)]) expect(JSON.stringify([message, deposes(salon)])).not.toContain(secret);
  });

  it('[niveau 1] sans relais enregistré, rien ne part ; un relais muet n’empêche rien, et l’annonce part plus tard, même après une fermeture', async () => {
    const seul = commencer(await neuf('s'));
    changeDatasetKey(seul);
    expect([pendingCuts(seul), relais.requetes]).toEqual([[], []]);

    let [a, b] = (await enGroupe('b')) as [LedgerStore, LedgerStore];
    const salon = relayRoom(a);
    relais.muet = true;
    changeDatasetKey(a);
    await expect(sync(a)).rejects.toThrow('réseau coupé');
    expect(pendingCuts(a)).toHaveLength(1);
    relais.muet = false;
    a = await copie(a);
    await sync(a);
    expect(deposes(salon)).toHaveLength(1); // il ne reste que l'annonce (#913)
    await sync(b);
    expect(keyId(b)).toBe(keyId(a));
    await sync(a);
    expect(deposes(salon)).toHaveLength(1); // il ne reste que l'annonce (#913)
  });

  it('un échange en cours quand la clé change ne dépose ni ne retient rien de l’ancien salon', async () => {
    const [a] = await enGroupe('b');
    const [vrai, avant] = [globalThis.fetch, deposes(relayRoom(a!)).length];
    const salon = relayRoom(a!);
    ecrire(a!, 'pas-encore');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const r = await vrai(url, init);
      if (!init?.method) changeDatasetKey(a!);
      return r;
    });
    await expect(sync(a!)).rejects.toThrow('La clé a changé pendant l’échange');
    expect([deposes(salon).length, a!.getLocal('relay_pulled_after')]).toEqual([avant, undefined]);
  });
});

/** Point 3. `muette` : A change la clé sans que l'ancien salon l'apprenne. */
async function labsenteLApprend(muette = false) {
  const [a, , c, z] = (await enGroupe('b', 'c', 'z')) as [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
  const salon = relayRoom(a);
  ecrire(a, 'avant');
  await sync(a);
  ecrire(c, 'de-c');
  radier(a, z);
  if (muette) a.setLocal('rooms_to_notify', undefined);
  relais.efface = false; // un relais d'avant, qui garde ce qui précède l'annonce (#913)
  await sync(a);
  ecrire(z, 'apres');
  deposer(salon, await sealMessage(z, exportBundle(z)));
  deposer(salon, { iv: 'x', blob: 'x' });
  // Le cœur s'arrête de lui-même à l'annonce, quel que soit l'ordre où il reçoit les dépôts.
  const annonce = deposes(salon).at(-3)!.envelope;
  const seule = await copie(c);
  const ouverts = await openDeposits(seule, [{ id: 102, envelope: await sealMessage(z, exportBundle(z)) }, { id: 101, envelope: annonce }]);
  expect(receiveDeposits(seule, ouverts, { room: relayRoomAt(seule, RELAIS.url).url, latest: 102 })).toMatchObject({ bundles: 0, applied: 0 });
  expect(keyId(seule)).toBe(keyId(a)); // l'annonce lui a remis la clé neuve
  const combien = deposes(salon).length;
  // Z, écartée, lit ce qui précède et l'apprend, ne dépose rien, et n'invite plus.
  expect(await sync(z)).toMatchObject({ applied: 1, pushed: 0, keyReplaced: true, standing: { status: 'removed' } });
  expect(lignes(z).map((r) => r.id).sort()).toEqual(['apres', 'avant', 'un']);
  relais.requetes = [];
  for (let i = 0; i < 2; i++) expect(await sync(await copie(z))).toMatchObject({ applied: 0, keyReplaced: true });
  expect([relais.requetes, deposes(salon).length]).toEqual([[], combien]);
  expect(() => inviteToGroup(z, { kind: 'appareil' })).toThrow(/radié/);
  // C applique ce qui précède, rien de ce qui suit, et prend la clé neuve sans geste.
  expect(await sync(c)).toMatchObject({ keyReplaced: false });
  const ids = lignes(c).map((r) => r.id);
  expect(ids).toEqual(expect.arrayContaining(['avant', 'de-c']));
  expect(ids).not.toContain('apres');
  expect([keyId(c), groupStanding(c), deposes(salon).length]).toEqual([keyId(a), undefined, combien]);
  // Par fichier et en direct : le refus de #740.
  const paquet = (await makeBundleFile(a)).text;
  await expect(receiveBundleFile(z, paquet)).rejects.toThrow(RADIE);
  const [x, y] = memoryTransportPair();
  const directs = await Promise.allSettled([runSync(a, x, { timeoutMs: 500 }), runSync(z, y, { timeoutMs: 500 })]);
  expect(directs.map((d) => d.status)).toEqual(['rejected', 'rejected']);
}

describe('[niveau 0] I8 · #742 · 3 à 6. absente, restée, exclue', () => {
  it('3. C applique ce qui précède, rien de ce qui suit, même illisible ; Z ne dépose rien, et le redit sans plus toucher au salon', () => labsenteLApprend());

  it('4. B et C retrouvent tout et gardent ce qu’elles n’avaient pas envoyé ; les conflits se montrent', async () => {
    const [a, b, c] = (await enGroupe('b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(b, 'de-b');
    ecrire(b, 'un', 'vu par B');
    ecrire(c, 'de-c');
    changeDatasetKey(a);
    ecrire(a, 'un', 'vu par A');
    await sync(a);
    const conflits = [];
    for (const s of [b, a, b, a]) conflits.push(...(await sync(s)).conflicts);
    expect(lignes(b)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toContain('de-b');
    expect(new Set(conflits.map((x) => x.rowId))).toEqual(new Set(['un']));
    ecrire(a, 'plus-tard');
    await sync(a);
    for (let i = 0; i < 2; i++) for (const s of [c, a, b]) await sync(s);
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toContain('de-c');
    for (const s of [a, b, c]) expect([needsNewInvitation(s), (await sync(s)).pushed]).toEqual([false, 0]);
  });

  it('5. Z n’ouvre rien de ce qui s’échange ensuite, et rien de ce qu’il dépose ne parvient', async () => {
    const [a, b, z] = (await enGroupe('b', 'z')) as [LedgerStore, LedgerStore, LedgerStore];
    const ancien = relayRoom(z);
    radier(a, z);
    ecrire(a, 'secret');
    for (const s of [a, b, a]) await sync(s);
    ecrire(z, 'de-z');
    await sync(z);
    expect(needsNewInvitation(z)).toBe(true);
    for (const { envelope } of deposes(relayRoom(a))) await expect(openMessage(z, envelope)).rejects.toThrow(PAS_LA_MEME);
    deposer(ancien, await sealMessage(z, exportBundle(z)));
    for (const s of [a, b]) {
      await sync(s);
      expect(lignes(s).map((r) => r.id)).not.toContain('de-z');
    }
    await expect(receiveBundleFile(z, (await makeBundleFile(a)).text)).rejects.toThrow(RADIE);
    await expect(makeBundleFile(z)).rejects.toThrow(RADIE);
    await expect(receiveBundleFile(a, JSON.stringify(await sealMessage(z, exportBundle(z))))).rejects.toThrow(/fermé avec une clé remplacée/);
  });

  it('6. deux changements à la fois : chacune garde ses données, et la synchronisation les remet ensemble', async () => {
    const [a, b] = (await enGroupe('b')) as [LedgerStore, LedgerStore];
    ecrire(a, 'de-a');
    ecrire(b, 'de-b');
    changeDatasetKey(a);
    changeDatasetKey(b);
    for (let i = 0; i < 2; i++) for (const s of [a, b]) expect((await sync(s)).keyReplaced).toBe(false);
    for (const s of [b, a]) await sync(s);
    expect([lignes(b), keyId(b)]).toEqual([lignes(a), keyId(a)]);
    expect(lignes(a).map((r) => r.id)).toEqual(expect.arrayContaining(['de-a', 'de-b']));
  });

  it.fails('témoin rouge · une clé changée sans que l’ancien salon l’apprenne', () => labsenteLApprend(true));
});
