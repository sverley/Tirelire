/**
 * La passkey, membre du groupe, et l'appareil qu'elle y fait entrer (#944) : la liste, les preuves, l'échange par fichier et en direct. Chaque test dit la phrase du
 * « Fait quand » qu'il vérifie. Données et clés inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { addMember, addPasskey, changeDatasetKey, createEntryAnswer, enterDirect, groupStanding, inviteToGroup, keyAnnouncementText, keyringStatus, makeBundleFile, memberList, memoryTransportPair, readEntryAnswer, readEntryInvitation, readKeyAnnouncement, receiveBundleFile, removeMembers, requestEntry, welcomeDirect, type LedgerStore } from '../src/index.js';
import { sealSigned } from '../src/enveloppe.js';
import { instanceIdentity, passkeyIdentity, signer } from '../src/identite.js';
import { entryByPasskey, mergeMemberLists, replaceMembers, trustedSignKey, type Member } from '../src/membres.js';
import { header } from '../src/sync.js';
import { direct, ecrire, entrer, groupe, instance, noms, tout } from './membres-932-essai.js';
import { accordes, cle, entres, id, radier } from './radier-923-essai.js';
import { idPasskey, kinds, secret, SECRET } from './passkey-944-essai.js';
import { JEU } from './jeu-d-essai.js';

const passkey = (s: LedgerStore, n = 1) => passkeyIdentity(secret(n), s.datasetId);
/** `n` tient la liste de `a` et son entrée signée par la passkey, comme s'il venait d'entrer par elle. */
async function entre(a: LedgerStore, nom = 'n', change: (m: Member) => Member = (m) => m): Promise<LedgerStore> {
  const n = await instance(nom);
  const e = change(entryByPasskey(passkey(a), n.datasetId, instanceIdentity(n), { site: n.siteId, name: nom, at: n.now() }));
  n.toutOuRien(() => replaceMembers(n, mergeMemberLists(memberList(a)!, { members: [e], removed: [] })));
  ecrire(n, `de ${nom}`);
  return n;
}
const paquet = async (de: LedgerStore, vers: LedgerStore) => receiveBundleFile(vers, (await makeBundleFile(de)).text);

describe('[niveau 4] #944 · la passkey, membre du groupe', () => {
  it('1. le même secret donne le même membre depuis tout appareil, un autre dans un autre jeu, et le refaire ne change rien', async () => {
    const [a, b] = await groupe('a', 'b');
    addPasskey(a!, SECRET, 'iCloud');
    addPasskey(b!, SECRET, 'Trousseau');
    expect(idPasskey(a!)).toBe(idPasskey(b!));
    expect(idPasskey(a!)).not.toBe(passkeyIdentity(SECRET, '7f0c8f3e-2d41-4a6b-9c7d-1e2f3a4b5c6d').id);
    const avant = tout(a!);
    addPasskey(a!, SECRET, 'autre nom');
    expect(tout(a!)).toBe(avant);
    for (let i = 0; i < 2; i++) (await direct(a!, b!), await direct(b!, a!));
    expect(memberList(a!)).toEqual(memberList(b!));
    expect(Object.values(kinds(a!)).sort()).toEqual(['appareil', 'appareil', 'passkey']);
  });

  it('1. radiée, elle se refuse et ne revient pas ; un assistant et une instance hors du groupe ne la font pas entrer', async () => {
    const [a, b] = await groupe('a', 'b');
    addPasskey(a!, SECRET, 'iCloud');
    removeMembers(a!, [idPasskey(a!)]);
    const avant = tout(a!);
    expect(() => addPasskey(a!, SECRET, 'x')).toThrow(/radiée/);
    expect(tout(a!)).toBe(avant);
    const llm = await instance('llm');
    entrer(a!, llm, 'assistant');
    expect(() => addPasskey(llm, secret(2), 'x')).toThrow(/appareil de confiance/);
    radier(a!, b!);
    await readKeyAnnouncement(b!, await keyAnnouncementText(a!));
    expect(groupStanding(b!)?.status).toBe('removed');
    expect(() => addPasskey(b!, secret(2), 'x')).toThrow(/Rien n’a changé/);
  });

  it('3. elle ne fait entrer ni assistant, ni autre passkey, ni par une suite d’entrées', async () => {
    const [a] = await groupe('a');
    addPasskey(a!, SECRET, 'iCloud');
    const p = passkey(a!);
    const n = await instance('n');
    const moi = instanceIdentity(n);
    const list = memberList(a!)!;
    const at = 1_790_000_000_000;
    const signe = (kind: string) => ({ sign: moi.sign, seal: moi.seal, kind, at, by: p.id, admission: p.signer(new TextEncoder().encode(`tirelire-admission\n1\n${JEU}\n${moi.id}\n${kind}\n${at}`)) });
    expect(trustedSignKey(list, JEU, moi.id, [signe('appareil')])).toBe(moi.sign);
    for (const kind of ['assistant', 'passkey']) expect(trustedSignKey(list, JEU, moi.id, [signe(kind)]), kind).toBeUndefined();
    // Une passkey qui en a fait entrer une autre ne mène à personne.
    const p2 = passkey(a!, 2);
    const par = { sign: p2.sign, seal: p2.seal, kind: 'passkey', at, by: p.id, admission: p.signer(new TextEncoder().encode(`tirelire-admission\n1\n${JEU}\n${p2.id}\npasskey\n${at}`)) };
    const dernier = { ...signe('appareil'), by: p2.id, admission: p2.signer(new TextEncoder().encode(`tirelire-admission\n1\n${JEU}\n${moi.id}\nappareil\n${at}`)) };
    expect(trustedSignKey(list, JEU, moi.id, [dernier, par])).toBeUndefined();
  });

  it('4. par fichier et en direct, le nouveau est reconnu sans geste par qui a la passkey', async () => {
    const [a, b, c] = await groupe('a', 'b', 'c');
    addPasskey(a!, SECRET, 'iCloud');
    for (const s of [b!, c!]) await paquet(a!, s);
    const n = await entre(a!);
    await paquet(n, b!);
    expect(noms(b!)).toContain('de n');
    expect(entres(b!)).toContain('n');
    await direct(c!, n);
    expect(noms(c!)).toContain('de n');
    expect(entres(c!)).toEqual(entres(n));
  });

  it('4. qui n’a pas la passkey refuse le paquet en auteur inconnu, sans rien changer, puis le prend quand il l’a', async () => {
    const [a, b] = await groupe('a', 'b');
    addPasskey(a!, SECRET, 'iCloud');
    const n = await entre(a!);
    const avant = tout(b!);
    await expect(paquet(n, b!)).rejects.toMatchObject({ reason: 'inconnu' });
    expect(tout(b!)).toBe(avant);
    await paquet(a!, b!);
    await paquet(n, b!);
    expect(noms(b!)).toContain('de n');
  });

  it('4. une preuve fausse, d’un autre jeu, d’un assistant, d’une passkey radiée ou de qui n’a que la clé ne fait entrer personne', async () => {
    const [a, b] = await groupe('a', 'b');
    addPasskey(a!, SECRET, 'iCloud');
    await paquet(a!, b!);
    const llm = await instance('llm');
    entrer(a!, llm, 'assistant');
    await paquet(a!, b!);
    const autre = passkeyIdentity(SECRET, '7f0c8f3e-2d41-4a6b-9c7d-1e2f3a4b5c6d');
    const refaite = (n: number, par: { id: string; signer(o: Uint8Array): string }, jeu = JEU) => (m: Member): Member => ({ ...m, by: par.id, admission: par.signer(new TextEncoder().encode(`tirelire-admission\n1\n${jeu}\n${m.id}\n${m.kind}\n${m.at + n}`)) });
    const p = passkey(a!);
    const cas: Record<string, (m: Member) => Member> = {
      'une autre heure': refaite(1, p),
      'un autre jeu': refaite(0, p, '7f0c8f3e-2d41-4a6b-9c7d-1e2f3a4b5c6d'),
      'la passkey de l’autre jeu': refaite(0, autre),
      'signée par une autre passkey': (m) => ({ ...refaite(0, passkey(a!, 2))(m), by: p.id }),
      'un assistant': refaite(0, { id: id(llm), signer: (o) => signer(llm, o) }),
      'sans preuve': ({ admission: _, ...m }) => m as Member,
      abîmée: (m) => ({ ...m, admission: `${m.admission!.slice(0, -4)}AAAA` }),
      'nature changée': (m) => ({ ...m, kind: 'assistant' }),
    };
    for (const [nom, change] of Object.entries(cas)) {
      const n = await instance('n');
      const e = change(entryByPasskey(p, JEU, instanceIdentity(n), { site: 'n', name: 'n', at: n.now() }));
      const message = { ...header(n, 'n'), type: 'lignes', base: {}, rows: [], appareils: { members: [...memberList(a!)!.members, e], removed: [] } };
      const texte = JSON.stringify(await sealSigned(cle(a!), { by: id(n), sign: (o) => signer(n, o) }, JSON.stringify(message)));
      const avant = tout(b!);
      await expect(receiveBundleFile(b!, texte), nom).rejects.toMatchObject({ reason: 'inconnu' });
      expect(tout(b!), nom).toBe(avant);
    }
    const tard = await entre(a!, 'tard');
    b!.toutOuRien(() => replaceMembers(b!, mergeMemberLists(memberList(b!)!, { members: [], removed: [{ id: p.id, at: 1, by: id(a!) }] })));
    await expect(paquet(tard, b!)).rejects.toMatchObject({ reason: 'inconnu' });
  });

  it('4. en direct, par une invitation, le nouveau et un membre se reconnaissent sans nombre, dans les deux sens', async () => {
    for (const hoteNeuf of [false, true]) {
      const [a, b] = await groupe('a', 'b');
      addPasskey(a!, SECRET, 'iCloud');
      await paquet(a!, b!);
      const n = await entre(a!);
      const [h, v] = hoteNeuf ? [n, b!] : [b!, n];
      requestEntry(v, readEntryInvitation(inviteToGroup(h, { kind: 'appareil', offer: 'une offre' })));
      await readEntryAnswer(h, await createEntryAnswer(v, 'une réponse'));
      const [x, y] = memoryTransportPair();
      const jamais = async () => { throw new Error('demandé'); };
      const r = await Promise.all([welcomeDirect(h, x, { decide: jamais, timeoutMs: 3000 }), enterDirect(v, y, { timeoutMs: 3000, asked: () => undefined })]);
      expect(r[1].sync, String(hoteNeuf)).toBeDefined();
      accordes(b!, n);
      expect(entres(b!)).toEqual(['a', 'b', 'iCloud', 'n']);
    }
  });

  it('5, 6. la clé changée par un nouveau se suit d’après l’annonce, par texte, sans l’avoir jamais lu', async () => {
    const [a, b] = await groupe('a', 'b');
    addPasskey(a!, SECRET, 'iCloud');
    const n = await entre(a!);
    changeDatasetKey(n);
    await readKeyAnnouncement(b!, await keyAnnouncementText(n));
    expect(cle(b!)).toBe(cle(n));
    expect(entres(b!)).toEqual(['a', 'b', 'iCloud', 'n']);
  });

  it('7, 11. sans passkey ou sans relais, l’état le dit, et rien n’est à jour', async () => {
    const [a] = await groupe('a');
    expect(keyringStatus(a!)).toMatchObject({ member: false, upToDate: false });
    addPasskey(a!, SECRET, 'iCloud');
    expect(keyringStatus(a!)).toMatchObject({ passkey: idPasskey(a!), member: true, upToDate: false, waiting: [] });
    expect(keyringStatus(a!, secret(2))).toMatchObject({ member: false });
    // Une passkey n'est pas celle d'un appareil ajouté à la main.
    addMember(a!, { ...passkey(a!, 3), name: 'deux', kind: 'passkey' });
    expect(keyringStatus(a!, secret(3))).toMatchObject({ member: true });
  });
});
