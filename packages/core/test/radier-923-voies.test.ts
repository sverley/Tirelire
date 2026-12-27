/**
 * Tests du codeur de #923, sans relais : en direct, par texte et par fichier, et ce que chacun garde. Le nom de chaque test commence par les points du « Fait quand »
 * qu'il vérifie. Données et clés inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { changeDatasetKey, createEntryAnswer, datasetKeys, enteredThroughMembers, enterDirect, groupStanding, inviteToGroup, keyAnnouncementText, LedgerStore, makeBundleFile, memberList, needsNewInvitation, pendingCuts, readEntryAnswer, readEntryInvitation, readKeyAnnouncement, receiveBundleFile, removeMembers, requestEntry, welcomeDirect } from '../src/index.js';
import { keyFingerprint, newDatasetKey, openMessage, sealMessage } from '../src/enveloppe.js';
import { canal, enCode, lireCode, paquets, parTexte, vierge } from './entree-933-essai.js';
import { accordes, cle, ecrire, entrer, entres, gardees, groupe, id, instance, lignes, noms, radier, radies, rouvrir } from './radier-923-essai.js';
import { direct } from './membres-932-essai.js';

type Quatre = [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
/** Un groupe sans relais, dont chacun a une ligne à lui, que tous ont. */
async function cercle(...sites: string[]): Promise<Quatre> {
  const tous = await groupe(...sites);
  for (const s of tous) ecrire(s, `de ${s.siteId}`);
  for (let i = 0; i < 2; i++) for (const s of tous.slice(1)) await paquets(tous[0]!, s);
  return tous as Quatre;
}
const jamais = async () => expect.unreachable('rien à approuver');
/** `n` se relie en direct à `h`, qui l'invite ; rend ce que chacun a eu, et ce qui est passé. */
async function relier(h: LedgerStore, n: LedgerStore, decide = jamais) {
  requestEntry(n, readEntryInvitation(inviteToGroup(h, { kind: 'appareil', offer: 'offre' })));
  await readEntryAnswer(h, await createEntryAnswer(n, 'sdp'));
  const { a, b, passes, couper } = canal();
  const finir = <T>(p: Promise<T>) => p.catch((err: unknown) => (setTimeout(couper, 5), Promise.reject(err)));
  const [hote, nouveau] = await Promise.allSettled([finir(welcomeDirect(h, a, { decide })), finir(enterDirect(n, b, { asked: () => void jamais() }))]);
  return { hote, nouveau, passes };
}
const etat = (s: LedgerStore) => JSON.stringify([lignes(s), s.instanceState()]);
const dit = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? String((r.reason as Error).message) : 'abouti');

describe('[niveau 4] #923 · radier, en direct', () => {
  for (const invite of ['celui qui a la clé neuve', 'celui à qui elle manque'])
    it(`25. l’un a la clé neuve, ${invite} invite : l’autre la reçoit sans nombre, puis l’échange se fait`, async () => {
      const [a, b, x] = await cercle('a', 'b', 'x');
      const k = cle(a);
      radier(a, x);
      changeDatasetKey(a);
      for (const s of [a, b]) ecrire(s, `écart ${s.siteId}`);
      const [h, n] = invite === 'celui qui a la clé neuve' ? [a, b] : [b, a];
      const { hote, nouveau } = await relier(h, n);
      expect([dit(hote), dit(nouveau)]).toEqual(['abouti', 'abouti']);
      accordes(a, b);
      expect(gardees(b)).toContain(k);
      expect([radies(b), noms(b).filter((q) => q.startsWith('écart'))]).toEqual([[id(x)], ['écart a', 'écart b']]);
    });

  it('25, 17. la clé changée des deux côtés : les radiations se réunissent sous une clé neuve ; les approuvés restent, sauf ceux qu’un radié a fait entrer', async () => {
    const [a, b, x, y] = await cercle('a', 'b', 'x', 'y');
    const [na, nb, nx] = [await instance('na'), await instance('nb'), await instance('nx')];
    entrer(a, na);
    entrer(b, nb, 'assistant');
    // B connaît celui qu'X a fait entrer ; A, qui radie X, ne le connaît pas.
    entrer(x, nx);
    await paquets(x, b);
    expect(entres(b)).toContain('nx');
    radier(a, x);
    radier(b, y);
    for (const s of [a, b]) ecrire(s, `écart ${s.siteId}`);
    const avant = [cle(a), cle(b)];
    const { hote, nouveau } = await relier(a, b);
    expect([dit(hote), dit(nouveau)]).toEqual(['abouti', 'abouti']);
    accordes(a, b);
    expect(avant).not.toContain(cle(a));
    expect([entres(a), radies(a)]).toEqual([['a', 'b', 'na', 'nb'], [id(x), id(y)].sort()]);
    for (const s of [a, b]) for (const k of avant) expect(datasetKeys(s).map((q) => q.key)).toContain(k);
    // Ceux que chacun avait fait entrer la reçoivent de même.
    for (const s of [na, nb]) expect(dit((await relier(a, s)).nouveau)).toBe('abouti');
    accordes(a, na, nb);
    expect(gardees(nb)).toEqual([]);
  });

  for (const invite of ['le radié', 'qui l’a radié'])
    it(`20, 25. l’un a radié l’autre, ${invite} invite : aucune donnée ne part, et les deux le disent`, async () => {
      const [a, , x] = await cercle('a', 'b', 'x');
      radier(a, x);
      for (const s of [a, x]) ecrire(s, `secret ${s.siteId}`);
      const avant = lignes(a);
      const [h, n] = invite === 'le radié' ? [x, a] : [a, x];
      const { hote, nouveau, passes } = await relier(h, n);
      const [deA, deX] = invite === 'le radié' ? [nouveau, hote] : [hote, nouveau];
      expect(dit(deA)).toMatch(/radié/);
      expect(dit(deX)).toMatch(/radié du groupe par « a »/);
      expect(groupStanding(x)).toMatchObject({ status: 'removed', by: id(a) });
      expect(noms(a)).not.toContain('secret x');
      expect(noms(x)).not.toContain('secret a');
      expect(passes.length).toBeLessThan(6);
      expect(lignes(a)).toEqual(avant);
      expect(cle(x)).not.toBe(cle(a));
    });

  it('25. ils se sont radiés l’un l’autre : rien ne part, et les deux le disent', async () => {
    const [a, b] = await cercle('a', 'b', 'x');
    radier(a, b);
    radier(b, a);
    for (const s of [a, b]) ecrire(s, `secret ${s.siteId}`);
    const { hote, nouveau } = await relier(a, b);
    for (const r of [hote, nouveau]) expect(dit(r)).toMatch(/radié/);
    expect([noms(a).includes('secret b'), noms(b).includes('secret a')]).toEqual([false, false]);
  });

  it('19, 25. un assistant à qui la clé neuve manque la reçoit, sans les anciennes ; il ne la donne pas', async () => {
    const [a, b, x] = await cercle('a', 'b', 'x');
    const z = await instance('z');
    entrer(a, z, 'assistant');
    await paquets(a, b);
    const k = cle(a);
    radier(a, x);
    expect(dit((await relier(a, z)).nouveau)).toBe('abouti');
    accordes(a, z);
    expect([gardees(z), JSON.stringify(z.instanceState()).includes(k), datasetKeys(z).length]).toEqual([[], false, 1]);
    const { hote, nouveau } = await relier(b, z);
    for (const r of [hote, nouveau]) expect(dit(r)).toMatch(/assistant a la nouvelle clé/);
    expect([cle(b), needsNewInvitation(b)]).toEqual([k, false]);
  });

  it('4. sous la même clé, une liste qui apprend une radiation fait changer la clé dans le même trait', async () => {
    const [a, b, x] = await cercle('a', 'b', 'x');
    radier(b, x);
    // Une liste qui dit la radiation, sous la clé qu'X a encore : d'un programme qui n'a pas suivi la règle.
    const k = cle(a);
    b.setLocal('dataset_key', k);
    b.setLocal('former_keys', undefined);
    await direct(a, b);
    expect([radies(a), cle(a) === k, gardees(a)]).toEqual([[id(x)], false, [k]]);
  });
});

describe('[niveau 4] #923 · radier, par texte et par fichier', () => {
  it('9, 26, 27. un seul texte pour tous, quelle que soit l’ancienne clé qu’ils tiennent ; relu, il ne change plus rien ; les paquets s’échangent ensuite', async () => {
    const [a, b, x, d] = await cercle('a', 'b', 'x', 'd');
    const z = await instance('z');
    entrer(a, z, 'assistant');
    await paquets(a, b);
    await paquets(a, d);
    const k = cle(a);
    await expect(keyAnnouncementText(a)).rejects.toThrow(/n’a pas changé/);
    const premier = changeDatasetKey(a)!;
    expect(premier.text).toMatch(/pas de relais.*prochain échange/);
    const premierTexte = await keyAnnouncementText(a);
    expect((await readKeyAnnouncement(d, premierTexte)).outcome).toBe('followed');
    const milieu = cle(a);
    radier(a, x);
    const texte = await keyAnnouncementText(a);
    expect(texte).toMatch(/^#cle=[\w-]+$/);
    // Il ne dit ni une clé, ni un nom, ni une donnée à qui n'en tient aucune.
    for (const secret of [k, milieu, cle(a), id(a), a.datasetId]) expect(JSON.stringify(lireCode(texte))).not.toContain(secret);

    for (const f of [() => makeBundleFile(b), () => sealMessage(b, {}).then((e) => ({ text: JSON.stringify(e) }))]) await expect(receiveBundleFile(a, (await f()).text)).rejects.toThrow(/l’annonce/);
    for (const s of [b, d, z]) {
      ecrire(s, `écart ${s.siteId}`);
      expect(await readKeyAnnouncement(s, `${texte.slice(0, 60)}\n${texte.slice(60)}`)).toEqual({ outcome: 'followed' });
      const avant = etat(s);
      // Redonnée, ou une plus ancienne arrivée en retard.
      for (const t of [texte, premierTexte]) expect(await readKeyAnnouncement(s, t)).toEqual({ outcome: 'known' });
      expect(etat(s)).toBe(avant);
      expect([cle(s), radies(s)]).toEqual([cle(a), [id(x)]]);
    }
    expect([gardees(b).sort(), gardees(d).sort(), gardees(z)]).toEqual([[k, milieu].sort(), [k, milieu].sort(), []]);
    expect(await readKeyAnnouncement(a, texte)).toEqual({ outcome: 'known' });
    for (let i = 0; i < 2; i++) for (const s of [b, d, z]) await paquets(a, s);
    accordes(a, b, d, z);

    expect(await readKeyAnnouncement(x, texte)).toMatchObject({ outcome: 'removed', standing: { status: 'removed', name: 'a' } });
    await expect(readKeyAnnouncement(x, texte)).rejects.toMatchObject({ reason: 'radie' });
    await expect(makeBundleFile(x)).rejects.toMatchObject({ reason: 'radie' });
    expect(noms(x)).toContain('de x');
  });

  it('26. qui n’en est pas, ou un texte changé, tronqué, plus récent, d’un assistant ou pris pour un autre : refusé, sans rien changer', async () => {
    const [a, b, x] = await cercle('a', 'b', 'x');
    const [z, tard] = [await instance('z'), await instance('tard')];
    entrer(a, z, 'assistant');
    entrer(b, tard);
    const etranger = await vierge('e');
    const sansListe = await instance('s');
    radier(a, x);
    const texte = await keyAnnouncementText(a);
    const lu = lireCode(texte) as { v: number; envelope: Record<string, string>; keys: Array<Record<string, string>> };
    const casse = (f: (t: typeof lu) => void) => {
      const t = structuredClone(lu);
      f(t);
      return enCode('#cle=', t);
    };
    const autre = (s: string) => (s.startsWith('A') ? 'B' : 'A') + s.slice(1);
    const mauvais: Array<[LedgerStore, string]> = [
      [etranger, texte],
      [sansListe, texte],
      // Entré par B, sans que A le sache : l'annonce l'ignore.
      [tard, texte],
      [b, texte.slice(0, -8)],
      [b, casse((t) => (t.v = 2))],
      [b, casse((t) => (t.envelope['blob'] = autre(t.envelope['blob']!)))],
      [b, casse((t) => t.keys.forEach((k) => (k['blob'] = autre(k['blob']!))))],
      [b, casse((t) => (t.keys = []))],
      [b, inviteToGroup(b, { kind: 'appareil' })],
      [b, 'bonjour'],
    ];
    for (const [s, t] of mauvais) {
      const avant = etat(s);
      await expect(readKeyAnnouncement(s, t)).rejects.toThrow(/Rien n’a changé/);
      expect(etat(s)).toBe(avant);
    }
    // Un assistant ne la donne pas ; faite par un programme qui n'en tient pas compte, elle ne vaut pas.
    await expect(keyAnnouncementText(z)).rejects.toThrow(/appareil de confiance/);
    const liste = memberList(z)!;
    z.setLocal('members', JSON.stringify({ ...liste, members: liste.members.map((m) => (m.id === id(z) ? { ...m, kind: 'appareil' } : m)) }));
    changeDatasetKey(z);
    const forge = await keyAnnouncementText(z);
    const avant = etat(b);
    await expect(readKeyAnnouncement(b, forge)).rejects.toThrow(/Rien n’a changé/);
    expect(etat(b)).toBe(avant);
  });

  it('22, 26. deux radiations croisées, par texte : les deux valent, et les changements s’arrêtent', async () => {
    const [a, b, x, y] = await cercle('a', 'b', 'x', 'y');
    radier(a, x);
    radier(b, y);
    await readKeyAnnouncement(b, await keyAnnouncementText(a));
    expect(radies(b)).toEqual([id(x), id(y)].sort());
    expect(cle(b)).not.toBe(cle(a));
    expect(await readKeyAnnouncement(a, await keyAnnouncementText(b))).toEqual({ outcome: 'followed' });
    expect(await readKeyAnnouncement(b, await keyAnnouncementText(a))).toEqual({ outcome: 'known' });
    await paquets(a, b);
    accordes(a, b);
  });
});

describe('[niveau 4] #923 · ce que chacun garde', () => {
  it('29, 30, 31. entré hier, un appareil a toutes les clés d’avant et ouvre ce qu’elles ferment ; un assistant, celle d’aujourd’hui seule', async () => {
    const a = await instance('a');
    ecrire(a, 'de a');
    const k0 = cle(a);
    const vieux = JSON.parse((await makeBundleFile(a)).text) as unknown;
    const [b, z] = [await vierge('b'), await vierge('z')];
    await parTexte(a, b);
    changeDatasetKey(a);
    changeDatasetKey(a);
    expect(gardees(a)).toHaveLength(3);
    const n = await vierge('n');
    await parTexte(a, n);
    await parTexte(a, z, { kind: 'assistant' });
    expect(datasetKeys(n)).toEqual(datasetKeys(a));
    expect(datasetKeys(n)[0]).toEqual({ kid: keyFingerprint(cle(a)), key: cle(a) });
    expect(datasetKeys(z)).toEqual([datasetKeys(a)[0]]);
    for (const k of gardees(a)) expect(JSON.stringify(z.instanceState())).not.toContain(k);
    const { kid } = vieux as { kid: string };
    const { key } = datasetKeys(await rouvrir(n)).find((q) => q.kid === kid)!;
    expect(key).toBe(k0);
    const lecteur = await vierge('l');
    lecteur.joinDataset(a.datasetId, key);
    expect(await openMessage(lecteur, vieux)).toMatchObject({ type: 'lignes' });
    // Elles n'ouvrent pour autant aucun échange de données.
    await expect(receiveBundleFile(n, JSON.stringify(vieux))).rejects.toThrow(/Rien n’a été écrit/);
    // Et s'oublient avec le jeu.
    n.joinDataset('autre-jeu', newDatasetKey());
    expect([gardees(n), datasetKeys(n).length, pendingCuts(n)]).toEqual([[], 1, []]);
  });

  it('1. sans liste, changer la clé reste ce qu’il était : rien n’est rendu, et l’annonce est en v 1', async () => {
    const a = await instance('a');
    a.setLocal('relay_address', 'https://relais.exemple');
    expect(changeDatasetKey(a)).toBeUndefined();
    const [reste] = JSON.parse(a.getLocal('rooms_to_notify')!) as Array<Record<string, unknown>>;
    expect(reste).not.toHaveProperty('signed');
    expect([a.getLocal('former_keys'), datasetKeys(a).length, groupStanding(a), enteredThroughMembers(a, ['x'])]).toEqual([undefined, 1, undefined, []]);
    expect(() => removeMembers(a, ['x'])).toThrow(/Rien n’a changé/);
    await expect(keyAnnouncementText(a)).rejects.toThrow(/Rien n’a changé/);
  });
});
