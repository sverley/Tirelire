/**
 * Tests du codeur de #932 : l'identité, la liste des membres et l'enveloppe signée. Données et clés inventées (D84).
 */
import { createHash, createPublicKey, hkdfSync, verify, webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addMember, changeDatasetKey, createAnswer, depositsDue, ecrireBudgetJson, enterGroup, exportBundle, instanceApresRemplacement, instanceIdentity, LedgerStore, makeBundleFile, memberList, mergeMemberLists, openMessage, readAnswer,
  receiveBundleFile, relaySync, setDeviceName, startGroup, type Envelope, type Member, type MemberList,
} from '../src/index.js';
import { chiffrer, dechiffrer, deriver, enc, fromBase64Url, toBase64Url } from '../src/chiffrement.js';
import { keyFingerprint, sealMessage, sealWithKey } from '../src/enveloppe.js';
import { ownerOf, readMemberList } from '../src/membres.js';
import { CLE, JEU } from './jeu-d-essai.js';
import { direct, ecrire, entrer, groupe, instance, lignes, noms, restaurer, SalonFerme, SQL, tout } from './membres-932-essai.js';
import { cheminInstance } from '../bin/commandes.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { terminal } from './synchroniser-562-essai.js';

const PAS_DE_CONFIANCE = /n’est pas de confiance/;
const pasDeConfiance = { reason: 'inconnu', message: expect.stringMatching(PAS_DE_CONFIANCE) };
const kid = keyFingerprint(CLE);
const fichier = async (s: LedgerStore, pour?: string) => (await makeBundleFile(s, pour)).text;
const deflater = async (o: Uint8Array, C: typeof CompressionStream | typeof DecompressionStream) => new Uint8Array(await new Response(new Blob([o as BlobPart]).stream().pipeThrough(new C('deflate-raw') as never)).arrayBuffer());
const aad = (v: number) => enc.encode(`tirelire-enveloppe\n${v}\n${kid}`);
const cleAes = deriver(fromBase64Url(CLE)!, 'tirelire/chiffrement/v1', 32);
/** Ce que porte une enveloppe, pour qui tient la clé. */
const contenu = async (e: Envelope) => JSON.parse(new TextDecoder().decode(await deflater((await dechiffrer(cleAes, aad(e.v), { iv: fromBase64Url(e.iv)!, blob: fromBase64Url(e.blob)! }))!, DecompressionStream))) as { by: string; sig: string; message: string };
/** Une enveloppe refaite par qui tient la clé. */
const refaite = async (c: unknown, v: 1 | 2 = 2): Promise<Envelope> => {
  const { iv, blob } = await chiffrer(cleAes, aad(v), await deflater(enc.encode(JSON.stringify(c)), CompressionStream));
  return { format: 'tirelire-enveloppe', v, kid, iv: toBase64Url(iv), blob: toBase64Url(blob) };
};
/** Une ligne de la liste, pour une identité neuve. */
let n = 0;
const identites: Array<{ sign: string; seal: string; id: string }> = [];
async function membre(champs: Partial<Member> & Record<string, unknown> = {}, qui = n++): Promise<Member> {
  while (identites.length <= qui) identites.push(instanceIdentity(await instance(`m${identites.length}`)));
  return { ...identites[qui]!, site: `s${qui}`, name: `M${qui}`, kind: 'appareil', at: 1000, by: identites[0]!.id, updated: 1000, ...champs };
}
const liste = (...members: Member[]): MemberList => readMemberList({ members, removed: [] });

afterEach(() => void vi.unstubAllGlobals());

describe('[niveau 4] #932 · l’ancien et le nouveau protocole', () => {
  it('1. une instance qui tient une liste échange en v 2 par le fichier, le relais, le direct et la réponse ; sans liste, en v 1, et demande sa mise à jour devant v 2', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const vieux = await instance('v');
    ecrire(a, 'un');
    expect(JSON.parse(await fichier(vieux))).toMatchObject({ v: 1 });
    expect(await openMessage(vieux, await sealMessage(vieux, { type: 'x' }))).toEqual({ type: 'x' });
    const paquet = await fichier(a);
    expect(JSON.parse(paquet)).toMatchObject({ v: 2, kid });
    const avant = tout(vieux);
    await expect(receiveBundleFile(vieux, paquet)).rejects.toMatchObject({ reason: 'recent', message: expect.stringMatching(/version plus récente/) });
    expect(tout(vieux)).toBe(avant);
    const reponse = await createAnswer(b, 'offre', 'réponse');
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(reponse.slice('#reponse='.length))))).toMatchObject({ v: 2 });
    expect(await readAnswer(a, 'offre', reponse)).toBe('réponse');
    const inconnue = await instance('x');
    startGroup(inconnue);
    await expect(createAnswer(inconnue, 'offre', 'r').then((r) => readAnswer(a, 'offre', r))).rejects.toMatchObject(pasDeConfiance);
    await expect(createAnswer(vieux, 'offre', 'r').then((r) => readAnswer(a, 'offre', r))).rejects.toMatchObject({ reason: 'ancien', message: expect.stringMatching(/faites-le approuver/) });
    const salon = new SalonFerme();
    await salon.synchroniser(a);
    expect(new Set(salon.depots.map((d) => d.envelope.v))).toEqual(new Set([2]));
    expect(await salon.synchroniser(vieux)).toMatchObject({ tooRecent: true, applied: 0 });
  });

  it('2. un message v 1 fermé avec la clé du jeu : refusé en direct et par fichier avant toute écriture ; au relais, passé comme illisible', async () => {
    const [a] = (await groupe('a')) as [LedgerStore];
    const vieux = await instance('v');
    ecrire(vieux, 'intrus');
    const avant = tout(a);
    await expect(receiveBundleFile(a, await fichier(vieux))).rejects.toMatchObject({ reason: 'ancien', message: expect.stringMatching(/Mettez à jour.*ou faites-le approuver/) });
    expect(tout(a)).toBe(avant);
    const [x, y] = await direct(a, vieux);
    expect([x.status, y.status]).toEqual(['rejected', 'rejected']);
    expect([noms(a), noms(vieux)]).toEqual([[], ['intrus']]);
    const salon = new SalonFerme();
    await salon.deposer(vieux);
    const lu = await salon.lire(a);
    expect(lu).toMatchObject({ skipped: salon.latest, applied: 0 });
    expect(lu.unknownAuthors).toBeUndefined();
    expect(noms(a)).toEqual([]);
  });
});

describe('[niveau 4] #932 · l’identité', () => {
  it('3. gardée d’une ouverture à l’autre ; une par instance et par jeu ; oubliée avec le jeu ; 21. absente d’un fichier ouvert ailleurs', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const id = instanceIdentity(a);
    expect(instanceIdentity(b).id).not.toBe(id.id);
    const rouverte = await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), instance: JSON.parse(JSON.stringify(a.instanceState())) });
    expect(instanceIdentity(rouverte)).toEqual(id);
    expect(memberList(rouverte)).toEqual(memberList(a));
    const ailleurs = await LedgerStore.create({ sqlJs: SQL, bytes: a.export() });
    expect(memberList(ailleurs)).toBeUndefined();
    expect(instanceIdentity(ailleurs).id).not.toBe(id.id);
    // 22. Tout effacer, ou un autre jeu à la place : l'état ne nomme plus ce jeu.
    const efface = await LedgerStore.create({ sqlJs: SQL, instance: instanceApresRemplacement(a.instanceState()) });
    expect([memberList(efface), efface.getLocal('identity_secret'), efface.getLocal('unknown_authors')]).toEqual([undefined, undefined, undefined]);
    const vierge = await instance('z');
    startGroup(vierge);
    vierge.joinDataset('11111111-7a4d-4e6b-9c05-1d2e3f4a5b6c', CLE);
    expect([memberList(vierge), vierge.getLocal('identity_secret')]).toEqual([undefined, undefined]);
  });

  it('4. le secret ne paraît ni dans le fichier, ni dans une copie, un budget JSON, un message ouvert ou fermé, une erreur', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    ecrire(a, 'un');
    const secret = fromBase64Url(a.getLocal('identity_secret'))!;
    const tires = [secret, ...['signature', 'reception'].map((e) => deriver(secret, `tirelire/${e}/v1`, 32))];
    const ecritures = tires.flatMap((o) => [toBase64Url(o), Buffer.from(o).toString('base64'), Buffer.from(o).toString('hex'), Buffer.from(o).toString('latin1'), JSON.stringify([...o]).slice(1, -1)]);
    const e = JSON.parse(await fichier(a)) as Envelope;
    const erreur = await receiveBundleFile(await instance('v'), JSON.stringify(e)).catch((x: Error) => x.message + x.stack);
    const sorties = [Buffer.from(a.export()).toString('latin1'), JSON.stringify(e), JSON.stringify(await contenu(e)), JSON.stringify(await openMessage(b, e)), JSON.stringify(exportBundle(a)), String(erreur), JSON.stringify(ecrireBudgetJson(a.load())), JSON.stringify(instanceIdentity(a)), JSON.stringify(memberList(a))];
    for (const s of sorties) for (const x of ecritures) expect(s.includes(x)).toBe(false);
    expect(JSON.stringify(a.instanceState())).toContain(ecritures[0]);
  });

  it('4. aucune commande ne le rend, sur sa sortie ou en erreur', async () => {
    const t = terminal();
    const a = await instance('a');
    ecrire(a, 'un');
    startGroup(a, 'Terminal');
    writeFileSync(t.fichier, a.export());
    expect((await t.jouer('inviter', 'budget.sqlite')).code).toBe(0);
    const gardee = JSON.parse(readFileSync(cheminInstance(t.fichier), 'utf8')) as { instance: unknown };
    writeFileSync(cheminInstance(t.fichier), JSON.stringify({ ...gardee, instance: a.instanceState() }));
    const secret = a.getLocal('identity_secret')!;
    for (const args of [['faire-paquet'], ['synchroniser', '--relais', 'http://127.0.0.1:9'], ['inviter'], ['changer-cle']]) {
      const [commande, ...plus] = args as [string, ...string[]];
      const p = await t.jouer(commande, 'budget.sqlite', ...plus);
      expect(p.code, p.erreur).toBe(0);
      const proposition = p.json()['proposal'] as string | undefined;
      const r = proposition ? await t.jouer(commande, 'budget.sqlite', ...plus, '--valider', proposition) : p;
      for (const x of [p, r]) expect(x.sortie + x.erreur).not.toContain(secret);
      expect(t.instance().local['identity_secret']).toBe(secret);
    }
  });

  it('5. l’exemple de docs/synchronisation.md se retrouve avec une autre bibliothèque, et sans les courbes du navigateur', async () => {
    const doc = readFileSync(join(import.meta.dirname, '../../../docs/synchronisation.md'), 'utf8');
    const secret = Uint8Array.from({ length: 32 }, (_, i) => 0x20 + i);
    const s = await instance('0123456789ab');
    s.setLocal('identity_secret', toBase64Url(secret));
    startGroup(s);
    const { id, sign, seal } = instanceIdentity(s);
    // Avec le chiffrement de Node seul.
    const der = (tete: string, etiquette: string) => Buffer.concat([Buffer.from(tete, 'hex'), Buffer.from(hkdfSync('sha256', secret, '', `tirelire/${etiquette}/v1`, 32))]);
    const publique = (d: Buffer) => createPublicKey({ key: d, format: 'der', type: 'pkcs8' } as never).export({ format: 'jwk' }).x!;
    const [signNode, sealNode] = [publique(der('302e020100300506032b657004220420', 'signature')), publique(der('302e020100300506032b656e04220420', 'reception'))];
    expect([sign, seal]).toEqual([signNode, sealNode]);
    expect(id).toBe(createHash('sha256').update(Buffer.from(signNode, 'base64url')).update(Buffer.from(sealNode, 'base64url')).digest().subarray(0, 16).toString('base64url'));
    const message = '{"type":"bye"}';
    const c = await contenu(await sealWithKey(s, CLE, JSON.parse(message)));
    expect(c).toMatchObject({ by: id, message });
    expect(verify(null, Buffer.from(`tirelire-enveloppe\n2\n${kid}\n${id}\n${message}`), createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: sign }, format: 'jwk' }), Buffer.from(c.sig, 'base64url'))).toBe(true);
    for (const v of [toBase64Url(secret), sign, seal, id, c.sig]) expect(doc, v).toContain(v);
    // Un navigateur sans Ed25519 ni X25519 : les mêmes octets.
    const sans = (nom: 'importKey' | 'generateKey' | 'sign' | 'verify') => (...args: unknown[]) => {
      if (/25519/.test(JSON.stringify(args))) throw new Error('NotSupportedError');
      return (webcrypto.subtle[nom] as (...a: unknown[]) => unknown).apply(webcrypto.subtle, args);
    };
    vi.stubGlobal('crypto', {
      getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
      subtle: { encrypt: webcrypto.subtle.encrypt.bind(webcrypto.subtle), decrypt: webcrypto.subtle.decrypt.bind(webcrypto.subtle), importKey: sans('importKey'), generateKey: sans('generateKey'), sign: sans('sign'), verify: sans('verify') },
    });
    expect(instanceIdentity(s)).toEqual({ id, sign, seal });
    expect((await contenu(await sealWithKey(s, CLE, JSON.parse(message)))).sig).toBe(c.sig);
  });
});

describe('[niveau 4] #932 · l’enveloppe', () => {
  it('6. un message, un auteur, une signature ou un en-tête changés, même par qui tient la clé : abîmé, rien d’écrit ni d’appris', async () => {
    const [a, b, c] = (await groupe('a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(a, 'un');
    const e = JSON.parse(await fichier(a)) as Envelope;
    const bon = await contenu(e);
    const autre = await contenu(JSON.parse(await fichier(c)) as Envelope);
    const autreCle = await sealWithKey(a, 'A'.repeat(42) + 'E', JSON.parse(bon.message));
    const retourne = (s: string) => (s[5] === 'A' ? s.slice(0, 5) + 'B' : s.slice(0, 5) + 'A') + s.slice(6);
    const sousAutreCle = await (async () => {
      const cle = deriver(fromBase64Url('A'.repeat(42) + 'E')!, 'tirelire/chiffrement/v1', 32);
      const k = keyFingerprint('A'.repeat(42) + 'E');
      return JSON.parse(new TextDecoder().decode(await deflater((await dechiffrer(cle, enc.encode(`tirelire-enveloppe\n2\n${k}`), { iv: fromBase64Url(autreCle.iv)!, blob: fromBase64Url(autreCle.blob)! }))!, DecompressionStream))) as { sig: string };
    })();
    const cas: Record<string, unknown> = {
      message: await refaite({ ...bon, message: bon.message.replace('"un"', '"deux"') }),
      espace: await refaite({ ...bon, message: `${bon.message} ` }),
      auteur: await refaite({ ...bon, by: instanceIdentity(c).id }),
      signature: await refaite({ ...bon, sig: retourne(bon.sig) }),
      'signature d’un autre message': await refaite({ ...bon, sig: autre.sig }),
      'signature sous une autre clé': await refaite({ ...bon, sig: sousAutreCle.sig }),
      'sans signature': await refaite({ by: bon.by, message: bon.message }),
      'message en objet': await refaite({ ...bon, message: JSON.parse(bon.message) }),
      'version 1': { ...e, v: 1 }, 'version 3': { ...e, v: 3 }, kid: { ...e, kid: retourne(e.kid) }, format: { ...e, format: 'autre' }, iv: { ...e, iv: retourne(e.iv) }, blob: { ...e, blob: retourne(e.blob) },
    };
    expect(cas['message']).not.toEqual(e);
    for (const [nom, x] of Object.entries(cas)) {
      const avant = tout(b);
      await expect(receiveBundleFile(b, JSON.stringify(x)), nom).rejects.toMatchObject({ reason: 'abime' });
      expect(tout(b), nom).toBe(avant);
      const salon = new SalonFerme(`https://relais.exemple.fr/r/${encodeURIComponent(nom)}`);
      salon.poser('a', x as Envelope);
      expect(await salon.lire(b), nom).toMatchObject({ skipped: 1, applied: 0 });
      expect(noms(b)).toEqual([]);
    }
    expect((await receiveBundleFile(b, JSON.stringify(e))).applied).toBe(1);
  });

  it('7. un `site` qui n’est pas à l’auteur : inconnu ; `bye` et `cle_remplacee` se vérifient comme le reste', async () => {
    const [a, b, c] = (await groupe('a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(a, 'un');
    const usurpe = await sealMessage(a, { ...exportBundle(a), site: 'c' });
    const avant = tout(b);
    await expect(receiveBundleFile(b, JSON.stringify(usurpe))).rejects.toMatchObject(pasDeConfiance);
    expect(tout(b)).toBe(avant);
    // L'annonce d'un inconnu ne ferme rien ; celle d'un membre, si.
    const intrus = await instance('x');
    startGroup(intrus);
    const annonce = (s: LedgerStore) => sealMessage(s, { ...exportBundle(s), type: 'cle_remplacee' });
    const salon = new SalonFerme();
    salon.poser('x', await annonce(intrus));
    expect(await salon.lire(b)).toMatchObject({ keyReplaced: false, unknownAuthors: 1 });
    salon.poser('c', await annonce(c));
    expect(await salon.lire(b)).toMatchObject({ keyReplaced: true });
    expect(await salon.deposer(b)).toEqual([]);
  });
});

describe('[niveau 4] #932 · la liste', () => {
  it('8. commencer : seule, un appareil entré par elle-même ; ajouter ; une identité radiée ne s’ajoute pas ; un assistant n’ajoute personne', async () => {
    const a = await LedgerStore.create({ sqlJs: SQL, siteId: 'a', now: () => 5000 });
    expect(() => startGroup(a)).toThrow(/pas de clé/);
    a.joinDataset(JEU, CLE);
    setDeviceName(a, 'Téléphone');
    const moi = instanceIdentity(a);
    expect(startGroup(a)).toEqual({ members: [{ ...moi, site: 'a', name: 'Téléphone', kind: 'appareil', at: 5000, by: moi.id, updated: 5000 }], removed: [] });
    expect(startGroup(a)).toEqual(memberList(a));
    const b = await instance('b');
    expect(() => entrer(b, a)).toThrow(/Seul un appareil de confiance/);
    expect(memberList(b)).toBeUndefined();
    entrer(a, b, 'assistant');
    expect(() => entrer(b, a)).toThrow(/Seul un appareil de confiance/);
    expect(memberList(a)!.members.find((m) => m.site === 'b')).toMatchObject({ kind: 'assistant', by: moi.id, name: 'b' });
    expect(() => addMember(a, { ...instanceIdentity(b), seal: moi.seal.slice(1), site: 'b', name: '', kind: 'appareil' })).toThrow(/incomplet ou abîmé/);
    const c = await instance('c');
    const radie = instanceIdentity(c);
    enterGroup(a, { ...memberList(a), removed: [{ id: radie.id, at: 1, by: moi.id }] });
    expect(() => entrer(a, c)).toThrow(/radiée/);
    expect(memberList(a)!.members).toHaveLength(2);
  });

  it('9. le membre récrit sa ligne, `updated` toujours plus grand, même si l’heure recule', async () => {
    let heure = 10_000;
    const a = await instance('a', () => heure);
    startGroup(a, 'Un');
    heure = 500;
    for (const nom of ['Deux', 'Trois']) {
      setDeviceName(a, nom);
      exportBundle(a);
    }
    expect(memberList(a)!.members[0]).toMatchObject({ name: 'Trois', updated: 10_002, at: 10_000 });
  });

  it('10. fondre : la même liste quels que soient l’ordre, les regroupements et les répétitions', async () => {
    const [m0, m1, m2] = [await membre(), await membre(), await membre()];
    let graine = 7;
    const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
    const un = <T>(xs: readonly T[]) => xs[alea(xs.length)]!;
    const auHasard = (): MemberList => {
      const members = [m0, m1, m2].flatMap((m) =>
        alea(4) ? [{ ...m, site: un([m.site!, 'x', 'y']), name: un(['A', 'B']), kind: un(['appareil', 'assistant', 'futur']), at: alea(3), by: un(['p', 'q']), updated: alea(3), left: un([[], ['x'], ['z', 'w']]), ...(alea(2) ? { couleur: un(['bleu', { b: 1, a: 2 }]) } : {}) }] : [],
      );
      if (!alea(3)) members.push({ ...m1, kind: 'passkey', at: alea(3), updated: alea(5), site: undefined } as never);
      return readMemberList({ members, removed: alea(5) ? [] : [{ id: un([m0, m1]).id, at: alea(3), by: un(['p', 'q']), ...(alea(2) ? { note: alea(2) } : {}) }], ...(alea(3) ? {} : { plus: alea(3) }) });
    };
    for (let i = 0; i < 3000; i++) {
      const [a, b, c] = [auHasard(), auHasard(), auHasard()];
      const [ab, abc] = [mergeMemberLists(a, b), mergeMemberLists(mergeMemberLists(a, b), c)].map((l) => JSON.stringify(l));
      expect(JSON.stringify(mergeMemberLists(b, a))).toBe(ab);
      expect(JSON.stringify(mergeMemberLists(a, mergeMemberLists(b, c)))).toBe(abc);
      expect(JSON.stringify(mergeMemberLists(JSON.parse(abc!), b))).toBe(abc);
      expect(JSON.stringify(readMemberList(JSON.parse(abc!)))).toBe(abc);
    }
    const seul = (a: Partial<Member>, b: Partial<Member>) => mergeMemberLists(liste({ ...m1, ...a }), liste({ ...m1, ...b })).members[0];
    expect(seul({ site: 'n', name: 'Neuf', updated: 9, at: 5 }, { site: 'v', name: 'Vieux', updated: 3, at: 4, by: 'p', kind: 'assistant' })).toMatchObject({ site: 'n', name: 'Neuf', updated: 9, left: ['v'], at: 4, by: 'p', kind: 'assistant' });
    expect(mergeMemberLists(liste(m0, m1), { members: [], removed: [{ id: m1.id, at: 1, by: 'p' }] })).toEqual({ members: [m0], removed: [{ id: m1.id, at: 1, by: 'p' }] });
    const deux = mergeMemberLists(liste({ ...m0, site: 'x', at: 3 }), liste({ ...m1, site: 'x', at: 2 }));
    expect(ownerOf(deux, 'x')!.id).toBe(m1.id);
  });

  it('11. une entrée illisible, ou dont l’`id` ne vient pas de ses clés, s’écarte ; une nature et un champ inconnus repartent tels quels', async () => {
    const [m0, m1, m2] = [await membre(), await membre(), await membre({ kind: 'montre', couleur: { b: [1], a: 'bleu' } })];
    const abimees = [null, 3, [], {}, { ...m1, id: m0.id }, { ...m1, sign: m0.sign }, { ...m1, name: 4 }, { ...m1, updated: '3' }, { ...m1, site: undefined }, { ...m1, left: 'x' }];
    expect(readMemberList({ members: [...abimees, m0, m2], removed: [{ id: 'court', at: 1, by: 'x' }, null] })).toEqual({ members: [m0, m2].sort((x, y) => (x.id < y.id ? -1 : 1)), removed: [] });
    expect(readMemberList('rien')).toEqual({ members: [], removed: [] });
    const [a, b, c] = (await groupe('a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    enterGroup(a, { ...memberList(a), members: [...memberList(a)!.members, m2] });
    await receiveBundleFile(b, await fichier(a));
    await receiveBundleFile(c, await fichier(b));
    expect(memberList(c)!.members.find((m) => m.id === m2.id)).toEqual(m2);
  });

  it('12-13. une passkey et une nature inconnue n’écrivent pas ; la liste d’un assistant ne se lit pas', async () => {
    for (const kind of ['passkey', 'montre']) {
      const [a, b] = [await instance('a'), await instance('b')];
      startGroup(a);
      entrer(a, b, kind);
      ecrire(b, 'non');
      const avant = tout(a);
      await expect(receiveBundleFile(a, await fichier(b))).rejects.toMatchObject(pasDeConfiance);
      expect(tout(a)).toBe(avant);
    }
    const [a, b] = [await instance('a'), await instance('b')];
    startGroup(a);
    entrer(a, b, 'assistant');
    const m = await membre();
    enterGroup(b, { ...memberList(b), members: [...memberList(b)!.members, m] });
    ecrire(b, 'oui');
    const avant = memberList(a);
    expect((await receiveBundleFile(a, await fichier(b))).applied).toBe(1);
    expect(memberList(a)).toEqual(avant);
  });

  it('14. un `appareil` annonce son `site` neuf dans le même message ; la liste se lit même si les lignes attendent', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    ecrire(a, 'un');
    const a2 = await restaurer(a, a.export(), 'a2');
    ecrire(a2, 'deux');
    const incomplet = JSON.stringify(await sealMessage(a2, exportBundle(a2, { a: lignes(a2)[0]!.hlc.replace(/a2$/, 'a') })));
    await expect(receiveBundleFile(b, incomplet)).rejects.toMatchObject({ reason: 'incomplet' });
    expect([noms(b), memberList(b)]).toEqual([[], memberList(a2)]);
    expect((await receiveBundleFile(b, await fichier(a2))).applied).toBe(2);
    expect(memberList(b)!.members.find((m) => m.id === instanceIdentity(a2).id)).toMatchObject({ site: 'a2', left: ['a'] });
  });
});

describe('[niveau 4] #932 · au relais', () => {
  it('15. un changement de la liste se dépose et s’annonce, sans ligne ; à jour, plus rien ne se dépose ; un salon vidé ou neuf la reçoit', async () => {
    const [a, b, c] = (await groupe('a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(a, 'un');
    const salon = new SalonFerme();
    expect(depositsDue(a, salon.room)).toEqual({ rows: 1, request: false, members: true });
    await salon.calmer(a, b, c);
    for (const s of [a, b, c, a]) {
      expect(depositsDue(s, salon.room)).toEqual({ rows: 0, request: false });
      expect((await salon.synchroniser(s)).deposes).toEqual([]);
    }
    setDeviceName(b, 'Tablette');
    expect(depositsDue(b, salon.room)).toEqual({ rows: 0, request: false, members: true });
    expect((await salon.synchroniser(b)).deposes).toMatchObject([{ type: 'lignes', rows: [] }]);
    for (const s of [a, c, b]) expect((await salon.synchroniser(s)).deposes).toEqual([]);
    expect(memberList(a)).toEqual(memberList(b));
    expect(memberList(c)!.members.find((m) => m.site === 'b')!.name).toBe('Tablette');
    salon.vider();
    expect((await salon.synchroniser(a)).deposes).toMatchObject([{ base: {}, rows: [{}], appareils: memberList(a) }]);
    expect((await new SalonFerme('https://ailleurs.exemple.fr/r/essai').synchroniser(b)).deposes).toMatchObject([{ base: {}, rows: [{}], appareils: memberList(b) }]);
  });

  for (const avant of [true, false])
    it(`16. la liste que porte un dépôt fait lire celui d’un nouveau venu, déposé ${avant ? 'avant' : 'après'} elle`, async () => {
      const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
      const salon = new SalonFerme();
      await salon.calmer(a, b);
      const c = await instance('c');
      entrer(b, c);
      ecrire(c, 'de c');
      for (const s of avant ? [c, b] : [b, c]) await salon.deposer(s);
      const lu = await salon.synchroniser(a);
      expect(lu).toMatchObject({ applied: 1, skipped: 0 });
      expect(lu.unknownAuthors).toBeUndefined();
      expect(noms(a)).toEqual(['de c']);
    });

  it('17. un auteur inconnu se passe, à part ; ce qu’il portait arrive une fois qu’il est connu, dépôt expiré, un autre ayant répondu sans le connaître', async () => {
    const [a, b, d] = (await groupe('a', 'b', 'd')) as [LedgerStore, LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    await salon.calmer(a, b, d);
    const c = await instance('c');
    entrer(b, c); // b ne se synchronise pas encore
    ecrire(c, 'de c');
    await salon.deposer(c);
    ecrire(d, 'de d');
    await salon.deposer(d);
    const avant = a.getKnowledge();
    const lu = await salon.lire(a);
    expect(lu).toMatchObject({ unknownAuthors: 1, skipped: 0, applied: 1, asking: [] });
    expect([noms(a), a.getKnowledge()['c'], avant['c']]).toEqual([['de d'], undefined, undefined]);
    expect((await salon.deposer(a)).map((m) => m.type)).toEqual(['lignes', 'demande']);
    await salon.synchroniser(d);
    await salon.synchroniser(a);
    await salon.synchroniser(d);
    salon.expirer();
    await salon.calmer(b);
    await salon.synchroniser(a);
    await salon.synchroniser(d);
    expect(memberList(a)).toEqual(memberList(b));
    await salon.synchroniser(c);
    await salon.calmer(a, b, c, d);
    expect(noms(a)).toEqual(['de c', 'de d']);
    for (const s of [b, c, d]) expect(lignes(s)).toEqual(lignes(a));
  });

  it('17. un auteur que personne ne fait entrer ne fait pas déposer sans fin', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const x = await instance('x');
    startGroup(x);
    enterGroup(x, { ...memberList(a), members: [...memberList(a)!.members, ...memberList(x)!.members] });
    for (const s of [a, b, x]) ecrire(s, `de ${s.siteId}`);
    const salon = new SalonFerme();
    await salon.calmer(a, b, x);
    expect([noms(a), noms(b)]).toEqual([['de a', 'de b'], ['de a', 'de b']]);
    ecrire(x, 'encore');
    await salon.synchroniser(x);
    const lu = await salon.synchroniser(a);
    expect(lu).toMatchObject({ unknownAuthors: 1, deposes: [] });
    await salon.calmer(a, b, x);
  });

  it('18. un auteur radié se passe, sans rien écrire, apprendre ni demander ; dans une même lecture aussi', async () => {
    const [a, b, c] = (await groupe('a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    await salon.calmer(a, b, c);
    const m = await membre();
    enterGroup(c, { ...memberList(c), members: [...memberList(c)!.members, m] });
    ecrire(c, 'de c');
    await salon.deposer(c);
    const c1 = instanceIdentity(c).id;
    enterGroup(b, { ...memberList(b), removed: [{ id: c1, at: 1, by: instanceIdentity(b).id }] });
    await salon.deposer(b);
    const lu = await salon.synchroniser(a);
    expect(lu).toMatchObject({ applied: 0, skipped: 0, deposes: [], heard: [{ site: 'b' }] });
    expect(lu.unknownAuthors).toBeUndefined();
    expect(memberList(a)).toEqual(memberList(b));
    expect(memberList(a)!.members.some((x) => x.id === m.id)).toBe(false);
    ecrire(c, 'encore');
    await salon.deposer(c);
    expect(await salon.synchroniser(a)).toMatchObject({ applied: 0, deposes: [], heard: [] });
    // 19. Par fichier et en direct, un radié se refuse, et les deux le disent.
    const avant = tout(a);
    await expect(receiveBundleFile(a, await fichier(c))).rejects.toMatchObject(pasDeConfiance);
    expect(tout(a)).toBe(avant);
    for (const r of await direct(a, c)) expect(r).toMatchObject({ status: 'rejected', reason: { message: expect.stringMatching(PAS_DE_CONFIANCE) } });
  });
});

describe('[niveau 4] #932 · en direct, dans le temps, et l’échange entier', () => {
  it('19. un inconnu en direct : refusé, aucune ligne ne part vers lui, rien n’est appris, les deux le disent ; connu de l’un seulement aussi', async () => {
    const [a] = (await groupe('a')) as [LedgerStore];
    const x = await instance('x');
    startGroup(x);
    ecrire(a, 'de a');
    ecrire(x, 'de x');
    for (const connu of [false, true]) {
      if (connu) enterGroup(x, { ...memberList(a), members: [...memberList(a)!.members, ...memberList(x)!.members] });
      const avant = tout(a);
      const [ra, rx] = await direct(a, x);
      for (const r of [ra, rx]) expect(r).toMatchObject({ status: 'rejected', reason: { message: expect.stringMatching(PAS_DE_CONFIANCE) } });
      expect(tout(a)).toBe(avant);
      expect(noms(x)).toEqual(['de x']);
    }
  });

  it('20. restaurer garde l’identité, la liste et la clé ; les autres lisent l’ancien `site` et le neuf, un entré d’après aussi ; un assistant se fait approuver de nouveau', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const salon = new SalonFerme();
    await salon.calmer(a, b);
    const copie = a.export();
    ecrire(a, 'après la copie');
    await salon.deposer(a);
    const a2 = await restaurer(a, copie, 'a2');
    expect([instanceIdentity(a2), a2.getLocal('dataset_key')]).toEqual([instanceIdentity(a), CLE]);
    ecrire(a2, 'restauré');
    await salon.synchroniser(a2);
    expect(noms(a2)).toEqual(['après la copie', 'restauré']);
    const c = await instance('c');
    entrer(b, c);
    expect(await salon.lire(c)).toMatchObject({ skipped: 0 });
    expect(noms(c)).toEqual(['après la copie', 'restauré']);
    await salon.calmer(a2, b, c);
    expect(memberList(b)).toEqual(memberList(a2));
    expect(memberList(c)).toEqual(memberList(a2));

    const l = await instance('l');
    entrer(b, l, 'assistant');
    await salon.calmer(a2, b, c, l);
    const l2 = await restaurer(l, l.export(), 'l2');
    ecrire(l2, 'de l’assistant');
    await expect(receiveBundleFile(b, await fichier(l2))).rejects.toMatchObject(pasDeConfiance);
    await salon.synchroniser(l2);
    expect((await salon.synchroniser(b)).unknownAuthors).toBeGreaterThan(0);
    entrer(b, l2, 'assistant', 'l');
    await salon.calmer(b, l2, a2, c);
    for (const s of [a2, b, c, l2]) {
      expect(noms(s)).toEqual(['après la copie', 'de l’assistant', 'restauré']);
      expect(memberList(s)).toEqual(memberList(b));
    }
  });

  const voies: Record<string, (tous: LedgerStore[]) => Promise<void>> = {
    direct: async ([a, b, c]) => {
      for (const [x, y] of [[b!, c!], [a!, b!], [a!, c!], [b!, c!]] as const) for (const r of await direct(x, y)) expect(r).toMatchObject({ status: 'fulfilled' });
    },
    relais: async (tous) => {
      const relais = await new RelaisDEssai().demarrer();
      try {
        for (let i = 0; i < 4; i++) for (const s of tous) await relaySync(s, { url: relais.adresse });
        const avant = relais.requetes.length;
        for (const s of tous) await relaySync(s, { url: relais.adresse });
        expect(relais.requetes.slice(avant).filter((r) => r.methode !== 'GET')).toEqual([]);
        expect(relais.requetes.filter((r) => r.corps).every((r) => r.corps!.envelope['v'] === 2)).toBe(true);
      } finally {
        await relais.arreter();
      }
    },
    fichier: async ([a, b, c]) => {
      for (const [de, vers] of [[b!, a!], [c!, a!], [a!, b!], [b!, c!], [c!, a!]] as const) await receiveBundleFile(vers, await fichier(de));
    },
  };
  for (const [nom, echanger] of Object.entries(voies))
    it(`23. trois instances, dont un assistant que la première ne connaissait pas, convergent par ${nom}`, async () => {
      const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
      const c = await instance('c');
      entrer(b, c, 'assistant');
      for (const s of [a, b, c]) ecrire(s, `de ${s.siteId}`);
      await echanger([a, b, c]);
      for (const s of [a, b, c]) {
        expect(noms(s)).toEqual(['de a', 'de b', 'de c']);
        expect(lignes(s)).toEqual(lignes(a));
        expect(memberList(s)).toEqual(memberList(a));
      }
    });

  it('la clé changée : l’annonce est signée, le nouveau salon reçoit la liste avec tout l’état', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const relais = await new RelaisDEssai().demarrer();
    try {
      for (const s of [a, b, a]) await relaySync(s, { url: relais.adresse });
      changeDatasetKey(a);
      await relaySync(a, { url: relais.adresse });
      expect((await relaySync(b, { url: relais.adresse })).keyReplaced).toBe(true);
      expect(relais.requetes.filter((r) => r.corps).every((r) => r.corps!.envelope['v'] === 2)).toBe(true);
    } finally {
      await relais.arreter();
    }
  });

  it('au hasard : entrées, écritures, restaurations, expirations, salon vidé, deux relais, directs et fichiers ; tout converge et se calme', async () => {
    for (let g = 1; g <= 15; g++) {
      let graine = g * 7919;
      const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
      const un = <T>(xs: readonly T[]) => xs[alea(xs.length)]!;
      const salons = [new SalonFerme(), new SalonFerme('https://ailleurs.exemple.fr/r/essai')];
      const tous = await groupe('a', 'b');
      const attendu = new Set<string>();
      let k = 0;
      for (let i = 0; i < 40; i++) {
        const j = alea(tous.length);
        const s = tous[j]!;
        const assistant = memberList(s)!.members.find((m) => m.id === instanceIdentity(s).id)!.kind === 'assistant';
        const geste = alea(14);
        if (geste < 4) {
          attendu.add(`l${k}`);
          ecrire(s, `l${k++}`);
        } else if (geste < 9) await salons[alea(4) ? 0 : 1]!.synchroniser(s);
        else if (geste === 9 && tous.length < 5 && !assistant) {
          const neuf = await instance(`n${k++}`);
          entrer(s, neuf, un(['appareil', 'assistant']));
          tous.push(neuf);
        } else if (geste === 10) await direct(s, un(tous.filter((x) => x !== s)));
        else if (geste === 11) await receiveBundleFile(un(tous.filter((x) => x !== s)), await fichier(s)).catch((e: { reason?: string }) => expect(e.reason).toBe('inconnu'));
        else if (geste === 12 && !assistant) tous[j] = await restaurer(s, s.export(), `r${k++}`);
        else if (geste === 13) (alea(3) ? un(salons).expirer(un(salons).latest) : un(salons).vider());
      }
      await salons[0]!.calmer(...tous);
      for (const s of tous) {
        expect(noms(s), `graine ${g}`).toEqual([...attendu].sort());
        expect(lignes(s), `graine ${g}`).toEqual(lignes(tous[0]!));
        expect(memberList(s), `graine ${g}`).toEqual(memberList(tous[0]!));
      }
      await salons[0]!.calmer(...tous);
    }
  }, 120_000);
});
