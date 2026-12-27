/**
 * Tests du codeur de #933 : inviter sans donner la clé, demander, approuver, refuser, par texte et en direct. Chaque nom porte le
 * point du « Fait quand » qu'il vérifie. Données et clés inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  approveEntry, beginGroup, cancelEntryRequest, cancelInvitation, createEntryAnswer, createInvitation, currentEntryRequest, currentInvitation, enterDirect, entryNumber, entryReplyText, entryRequestText, instanceIdentity,
  INVITATION_LIFE_MS, inviteToGroup, joinWithInvitation, makeBundleFile, memberList, pendingEntryReplies, readEntryAnswer, readEntryInvitation, readEntryReply, readEntryRequest, readInvitation, receiveBundleFile, refuseEntry, relayAddress, requestEntry, setRelayAddress, welcomeDirect,
  type LedgerStore, type MemberList,
} from '../src/index.js';
import { sealSigned } from '../src/enveloppe.js';
import { signer } from '../src/identite.js';
import { approuver, canal, parTexte, paquets, restaurer, rouvrir, vierge } from './entree-933-essai.js';
import { CLE, JEU } from './jeu-d-essai.js';
import { ecrire, groupe, instance, lignes, noms, tout } from './membres-932-essai.js';

const lireCode = (texte: string) => JSON.parse(Buffer.from(texte.slice(texte.indexOf('=') + 1), 'base64url').toString()) as Record<string, unknown>;
const enCode = (etiquette: string, v: unknown) => etiquette + Buffer.from(JSON.stringify(v)).toString('base64url');
const inviter = (h: LedgerStore, kind: 'appareil' | 'assistant' = 'appareil') => inviteToGroup(h, { kind });
const cle = (s: LedgerStore) => s.getLocal('dataset_key');
const sites = (l: MemberList | undefined) => l!.members.map((m) => m.site).sort();
async function demander(h: LedgerStore, n: LedgerStore, invitation = inviter(h)) {
  requestEntry(n, readEntryInvitation(invitation));
  return readEntryRequest(h, await entryRequestText(n));
}
const reponse = async (h: LedgerStore) => (await entryReplyText(h))!.text;

describe('[niveau 4] #933 · l’invitation', () => {
  it('1, 2. l’application d’aujourd’hui demande sa mise à jour devant v 2 ; le nouveau parcours, celle de l’autre devant v 1, et la sienne au-delà', async () => {
    const h = await instance('h');
    const v1 = createInvitation(h);
    const v2 = inviter(h);
    expect(() => readInvitation(v2)).toThrow(/plus récente.*mettez à jour Tirelire sur cet appareil/);
    expect(() => readEntryInvitation(v1)).toThrow(/mettez à jour Tirelire sur l’appareil qui invite/);
    expect(() => readEntryInvitation(enCode('#rejoindre=', { ...lireCode(v2), v: 3 }))).toThrow(/mettez à jour Tirelire sur cet appareil/);
    const avant = tout(h);
    expect(() => createInvitation(h)).toThrow(/approuvant/);
    expect(() => joinWithInvitation(h, { dataset: JEU, key: CLE })).toThrow(/approuvant/);
    expect(tout(h)).toBe(avant);
  });

  it('3. elle ne porte ni la clé, ni son empreinte, ni la nature ; elle se lit dans une adresse, avec des retours à la ligne', async () => {
    const h = await instance('h');
    const texte = inviteToGroup(h, { kind: 'assistant', name: 'Hôte', appAddress: 'https://exemple.fr/#x', offer: 'offre' });
    expect(Object.keys(lireCode(texte)).sort()).toEqual(['by', 'dataset', 'name', 'offer', 'secret', 'v']);
    const lue = readEntryInvitation(texte.replace(/(.{40})/g, '$1\n '));
    expect(lue).toMatchObject({ dataset: JEU, name: 'Hôte', by: instanceIdentity(h).id, offer: 'offre' });
    expect(lireCode(inviter(h))['secret']).not.toBe(lue.secret);
    for (const mauvais of [texte.slice(0, -5), '#rejoindre=abc', 'bonjour', enCode('#rejoindre=', { ...lireCode(texte), by: 'x' })]) expect(() => readEntryInvitation(mauvais)).toThrow(/Rien n’a changé/);
    expect(readEntryInvitation(enCode('#rejoindre=', { ...lireCode(texte), relay: 'http://exemple.fr' }))).toMatchObject({ relayRefused: expect.stringContaining('https') });
  });

  it('4. seul un appareil invite ; pas un assistant, ni qui sait sa clé remplacée', async () => {
    const h = await instance('h');
    const assistant = await vierge('l');
    await parTexte(h, assistant, { kind: 'assistant' });
    expect(() => inviter(assistant)).toThrow(/appareil de confiance/);
    h.setLocal('replaced_keys', JSON.stringify([lireKid(await makeBundleFile(h))]));
    expect(() => inviter(h)).toThrow(/clé/);
  });

  it('5, 6. dix minutes, une entrée, une seule en cours ; son secret s’oublie', async () => {
    let t = 1_000_000;
    const h = await instance('h', () => t);
    const n = await vierge('n');
    const premiere = inviter(h);
    const vue = await demander(h, n, premiere);
    t += INVITATION_LIFE_MS;
    expect(() => approveEntry(h, vue.asking!)).toThrow(/périmée/);
    expect(currentInvitation(h)).toMatchObject({ status: 'expired' });
    expect(JSON.stringify(h.instanceState())).not.toContain(lireCode(premiere)['secret']);
    const deux = inviter(h);
    const trois = inviter(h);
    await expect(demander(h, n, deux)).rejects.toThrow(/autre invitation/);
    cancelInvitation(h);
    await expect(demander(h, n, trois)).rejects.toThrow(/annulée/);
    const quatre = inviter(h);
    const { asking } = await demander(h, n, quatre);
    approveEntry(h, asking!);
    expect(() => approveEntry(h, asking!)).toThrow(/déjà servi/);
    await expect(entryRequestText(n).then((x) => readEntryRequest(h, x))).rejects.toThrow(/déjà servi/);
    // Donné, l'accueil part encore après les dix minutes ; remis, le secret s'oublie.
    t += 10 * INVITATION_LIFE_MS;
    const r = (await entryReplyText(h))!;
    expect(await readEntryReply(n, r.text)).toMatchObject({ accepted: true });
    r.delivered();
    expect(JSON.stringify(h.instanceState())).not.toContain(lireCode(quatre)['secret']);
    // Restaurer l'oublie aussi.
    const cinq = inviter(h);
    const restaure = await restaurer(h, h.export());
    expect(JSON.stringify(restaure.instanceState())).not.toContain(lireCode(cinq)['secret']);
    expect(currentInvitation(restaure)).toBeUndefined();
  });
});
const lireKid = (f: { text: string }) => (JSON.parse(f.text) as { kid: string }).kid;

describe('[niveau 4] #933 · demander, approuver', () => {
  it('7, 8, 13. la demande reprend après une fermeture, avec le même nombre ; changée ou mal signée, elle s’écarte', async () => {
    const h = await instance('h');
    let n = await vierge('n');
    const invitation = inviter(h);
    const { number } = requestEntry(n, readEntryInvitation(invitation), { name: 'Téléphone' });
    expect(number).toMatch(/^\d{8}$/);
    n = await rouvrir(n);
    expect(currentEntryRequest(n)?.number).toBe(number);
    const texte = await entryRequestText(n);
    const rouvert = await rouvrir(h);
    expect((await readEntryRequest(rouvert, texte)).asking).toMatchObject({ name: 'Téléphone', number, removed: false });
    const secret = lireCode(invitation)['secret'] as string;
    const autre = await instance('x');
    const { sign, seal } = instanceIdentity(autre);
    const faux = await sealSigned(secret, { by: instanceIdentity(autre).id, sign: (o) => signer(h, o) }, JSON.stringify({ type: 'entree', sign, seal, site: 'x', name: '' }));
    const avant = tout(h);
    await expect(readEntryRequest(h, enCode('#entree=', faux))).rejects.toThrow(/abîmé/);
    await expect(readEntryRequest(h, texte.slice(0, -8))).rejects.toThrow(/abîmé/);
    expect(tout(h)).toBe(avant);
    expect(currentInvitation(h)?.status).toBe('waiting');
  });

  it('8, 9. dix minutes sans réponse se disent ; annulé ou refusé, rien n’a changé ; refusé, il le sait', async () => {
    let t = 1_000_000;
    const h = await instance('h');
    const n = await instance('n', () => t);
    ecrire(n, 'à moi');
    const avant = tout(n);
    const vue = await demander(h, n);
    expect(n.siteId).toBe('n');
    expect(cle(n)).toBe(CLE);
    expect(memberList(n)).toBeUndefined();
    t += INVITATION_LIFE_MS;
    expect(currentEntryRequest(n)).toMatchObject({ expired: true, text: expect.stringContaining('nouvelle invitation') });
    refuseEntry(h, vue.asking!);
    const non = await reponse(h);
    expect(await readEntryReply(n, non)).toMatchObject({ accepted: false, reason: 'refuse' });
    expect(tout(n)).toBe(avant);
    await demander(h, n);
    approuver(h);
    const oui = await reponse(h);
    cancelEntryRequest(n);
    expect(tout(n)).toBe(avant);
    await expect(readEntryReply(n, oui)).rejects.toThrow(/Aucune demande/);
    expect(tout(n)).toBe(avant);
  });

  it('10. un autre jeu refuse avant tout ; une instance qui n’est plus vierge refuse l’accueil', async () => {
    const h = await instance('h');
    const autre = await vierge('a');
    ecrire(autre, 'ailleurs');
    const invitation = inviter(h);
    const avant = tout(autre);
    expect(() => requestEntry(autre, readEntryInvitation(invitation))).toThrow();
    expect(tout(autre)).toBe(avant);
    const n = await vierge('n');
    await demander(h, n, invitation);
    approuver(h);
    ecrire(n, 'entre-temps');
    const plein = tout(n);
    await expect(reponse(h).then((r) => readEntryReply(n, r))).rejects.toThrow();
    expect(tout(n)).toBe(plein);
  });

  it('11. une identité radiée ne peut qu’être refusée ; elle redemande avec une neuve, et entre', async () => {
    const h = await instance('h');
    const n = await instance('n');
    ecrire(n, 'de n');
    await parTexte(h, n);
    const vieux = instanceIdentity(n).id;
    h.setLocal('members', JSON.stringify({ ...memberList(h), removed: [{ id: vieux, at: 5, by: instanceIdentity(h).id }] }));
    const vue = await demander(h, n);
    expect(vue.asking).toMatchObject({ id: vieux, removed: true });
    expect(() => approveEntry(h, vue.asking!)).toThrow(/radié/);
    refuseEntry(h, vue.asking!);
    expect(await readEntryReply(n, await reponse(h))).toMatchObject({ accepted: false, reason: 'radie' });
    expect(instanceIdentity(n).id).toBe(vieux);
    await parTexte(h, n);
    expect(instanceIdentity(n).id).not.toBe(vieux);
    await paquets(h, n);
    expect(noms(h)).toEqual(['de n']);
    // L'inverse : qui sait l'hôte radié ne lui demande rien.
    const invitation = inviter(h);
    n.setLocal('members', JSON.stringify({ ...memberList(n), removed: [{ id: instanceIdentity(h).id, at: 5, by: vieux }] }));
    const avant = tout(n);
    expect(() => requestEntry(n, readEntryInvitation(invitation))).toThrow(/radié/);
    expect(tout(n)).toBe(avant);
  });

  it('12. approuvé une première fois, annulé, puis approuvé par un autre qui l’ignore : tous le lisent', async () => {
    const [h, m] = (await groupe('h', 'm')) as [LedgerStore, LedgerStore];
    const n = await instance('n');
    ecrire(n, 'de n');
    await demander(h, n);
    approuver(h);
    cancelEntryRequest(n);
    await parTexte(m, n);
    const lui = instanceIdentity(n).id;
    await paquets(h, m);
    await paquets(m, n);
    await paquets(h, n);
    expect(noms(h)).toEqual(['de n']);
    expect(memberList(h)!.members.filter((x) => x.site === n.siteId).map((x) => x.id)).toEqual([lui]);
    expect(lignes(h)).toEqual(lignes(n));
  });

  it('14. l’exemple du document', () => {
    expect(entryNumber(CLE, 'DbKpaddf1aCXJIm7sq6AAxnH3lSqvYeLaWPi5mKWFwA', '7mbJImM5phedNdcmT1s6xpTNLUp0DQ7aGJUIPL4FdDw')).toBe('40929727');
  });

  it('15, 16. un second demandeur, après que l’on a vu le premier : rien ne s’approuve ; le même relu n’en fait pas deux', async () => {
    const h = await instance('h');
    const [n, x] = [await vierge('n'), await vierge('x')];
    const invitation = inviter(h);
    const vue = await demander(h, n, invitation);
    expect(await demander(h, n, invitation)).toEqual(vue);
    expect(() => approveEntry(h, { ...vue.asking!, id: instanceIdentity(x).id })).toThrow(/la même demande/);
    expect(await demander(h, x, invitation)).toMatchObject({ status: 'several' });
    expect((await demander(h, n, invitation)).status).toBe('several');
    expect(() => approveEntry(h, vue.asking!)).toThrow(/Deux appareils/);
    expect(sites(memberList(h))).toEqual(['h']);
  });

  it('17. la nature est celle qu’a choisie l’hôte ; un assistant réapprouvé en appareil le reste, et garde son entrée', async () => {
    const h = await instance('h');
    const n = await vierge('n');
    await parTexte(h, n, { kind: 'assistant' });
    const entree = memberList(h)!.members.find((m) => m.site === n.siteId)!;
    expect(entree.kind).toBe('assistant');
    await parTexte(h, n);
    expect(memberList(h)!.members.find((m) => m.id === entree.id)).toMatchObject({ kind: 'assistant', at: entree.at, by: entree.by });
  });

  it('18, 19, 20. l’accueil ne livre rien à qui a l’invitation ; il ne vaut que pour sa demande, une fois', async () => {
    const h = await instance('h');
    ecrire(h, 'de h');
    const n = await vierge('n');
    const invitation = inviter(h);
    await demander(h, n, invitation);
    approuver(h);
    const texte = await reponse(h);
    const { openSigned } = await import('../src/enveloppe.js');
    const vu = JSON.parse((await openSigned(lireCode(invitation)['secret'] as string, lireCode(texte))).message) as object;
    expect(Object.keys(vu).sort()).toEqual(['blob', 'epk', 'iv', 'request', 'seal', 'sign', 'to', 'type']);
    // Un autre demandeur, même muni de l'invitation, n'en tire rien.
    const x = await vierge('x');
    requestEntry(x, readEntryInvitation(invitation));
    const avant = tout(x);
    await expect(readEntryReply(x, texte)).rejects.toThrow(/autre demande/);
    expect(tout(x)).toBe(avant);
    expect(await readEntryReply(n, texte)).toMatchObject({ accepted: true, effect: 'join', toApproveAgain: [] });
    expect([n.datasetId, cle(n), sites(memberList(n))]).toEqual([JEU, cle(h), ['h', n.siteId].sort()]);
    expect(noms(n)).toEqual([]);
    await expect(readEntryReply(n, texte)).rejects.toThrow(/Aucune demande/);
    await paquets(h, n);
    expect(noms(n)).toEqual(['de h']);
  });

  it('19. une réponse signée par un autre que l’hôte s’écarte', async () => {
    const h = await instance('h');
    const n = await vierge('n');
    const x = await instance('x');
    const invitation = inviter(h);
    const { asking } = await demander(h, n, invitation);
    const { id, sign, seal } = instanceIdentity(x);
    const faux = await sealSigned(lireCode(invitation)['secret'] as string, { by: id, sign: (o) => signer(x, o) }, JSON.stringify({ type: 'refus', sign, seal, to: asking!.id, request: asking!.request, reason: 'radie' }));
    const avant = tout(n);
    await expect(readEntryReply(n, enCode('#accueil=', faux))).rejects.toThrow(/ne vient pas de l’appareil/);
    expect(tout(n)).toBe(avant);
  });

  it('21. radié entre l’approbation et la remise : il reçoit un refus, et pas la clé', async () => {
    const h = await instance('h');
    const n = await vierge('n');
    const { asking } = await demander(h, n);
    approuver(h);
    const rouvert = await rouvrir(h);
    expect(memberList(rouvert)!.members.map((m) => m.id)).toContain(asking!.id);
    rouvert.setLocal('members', JSON.stringify({ ...memberList(rouvert), removed: [{ id: asking!.id, at: 5, by: 'x' }] }));
    expect(await readEntryReply(n, await reponse(rouvert))).toMatchObject({ accepted: false, reason: 'radie' });
  });

  it('28. un texte pris pour un autre se refuse en disant lequel coller', async () => {
    const h = await instance('h');
    const n = await vierge('n');
    const invitation = inviter(h);
    requestEntry(n, readEntryInvitation(invitation));
    const demande = await entryRequestText(n);
    const avant = [tout(h), tout(n)];
    await expect(readEntryRequest(h, invitation)).rejects.toThrow(/est une invitation\. Collez ici, en entier, la demande/);
    await expect(readEntryReply(n, demande)).rejects.toThrow(/est une demande d’entrer\. Collez ici, en entier, la réponse/);
    expect(() => readEntryInvitation(demande)).toThrow(/Collez ici, en entier, l’invitation/);
    await expect(readEntryReply(n, (await makeBundleFile(h)).text)).rejects.toThrow(/est un paquet/);
    expect([tout(h), tout(n)]).toEqual(avant);
  });
});

describe('[niveau 4] #933 · commencer, et deux listes', () => {
  it('20. un geste défait rend aussi l’identité d’instance et son horloge', async () => {
    const s = await instance('s');
    ecrire(s, 'un');
    const avant = tout(s);
    expect(() => s.toutOuRien(() => (s.takeSite('neuf'), ecrire(s, 'deux'), expect.fail('défait')))).toThrow('défait');
    expect(tout(s)).toBe(avant);
    s.takeSite('neuf');
    ecrire(s, 'un', 'après');
    const [ligne] = lignes(s);
    expect(ligne!.v['name']).toBe('après');
    expect(s.getKnowledge()['neuf']! > s.getKnowledge()['s']!).toBe(true);
  });

  it('29, 32. la première tire une clé neuve, garde les données ; sans le relais, l’ancien salon reste à prévenir ; la suite garde tout', async () => {
    const h = await instance('h');
    ecrire(h, 'de h');
    setRelayAddress(h, 'https://relais.exemple.fr');
    const avant = lignes(h);
    expect(() => inviter(h)).toThrow(/relais/);
    expect(memberList(h)).toBeUndefined();
    inviteToGroup(h, { kind: 'appareil', withoutRelay: true });
    expect(cle(h)).not.toBe(CLE);
    expect([lignes(h), h.datasetId, relayAddress(h)]).toEqual([avant, JEU, 'https://relais.exemple.fr']);
    expect(JSON.parse(h.getLocal('rooms_to_notify')!)).toEqual([{ key: CLE, relay: 'https://relais.exemple.fr' }]);
    const [k, l] = [cle(h), memberList(h)];
    inviter(h);
    expect([cle(h), memberList(h)]).toEqual([k, l]);
    const neuf = await vierge('v');
    beginGroup(neuf);
    expect([!!cle(neuf), sites(memberList(neuf))]).toEqual([true, ['v']]);
  });

  it('34. la liste de l’hôte remplace celle du nouveau ; les siens lui sont rendus, ses radiés restent, et tous convergent', async () => {
    const tous = await Promise.all(['a', 'b', 'c', 'd'].map((x) => instance(x)));
    const [a, b, c, d] = tous as [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
    for (const s of tous) ecrire(s, `de ${s.siteId}`);
    await parTexte(a, c);
    await parTexte(b, d, {}, 'Tablette');
    b.setLocal('members', JSON.stringify({ ...memberList(b), removed: [{ id: instanceIdentity(await vierge('z')).id, at: 5, by: 'x' }] }));
    const r = await parTexte(a, b);
    expect(r).toMatchObject({ accepted: true, toApproveAgain: ['Tablette'] });
    expect(memberList(b)!.removed).toHaveLength(1);
    expect(cle(b)).toBe(cle(a));
    await expect(paquets(b, d)).rejects.toThrow();
    await parTexte(b, d);
    for (let i = 0; i < 3; i++) for (const x of tous) for (const y of tous) if (x !== y) await receiveBundleFile(y, (await makeBundleFile(x)).text).catch(() => undefined);
    for (const s of tous) expect(noms(s)).toEqual(['de a', 'de b', 'de c', 'de d']);
    for (const s of tous) expect(lignes(s)).toEqual(lignes(a));
  });

  it('26 et 34. sous la même clé, les listes se fondent : ceux que le nouveau avait fait entrer le restent', async () => {
    const [a, b] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const c = await vierge('c');
    await parTexte(b, c);
    expect(await parTexte(a, b)).toMatchObject({ toApproveAgain: [] });
    expect(sites(memberList(b))).toEqual(['a', 'b', c.siteId].sort());
  });
});

describe('[niveau 4] #933 · en direct', () => {
  async function relier(h: LedgerStore, n: LedgerStore) {
    const invitation = inviteToGroup(h, { kind: 'appareil', offer: 'offre' });
    const vue = requestEntry(n, readEntryInvitation(invitation));
    expect(await readEntryAnswer(h, await createEntryAnswer(n, 'reponse sdp'))).toBe('reponse sdp');
    return vue;
  }

  it('25. la demande attend l’approbation, puis l’échange se fait', async () => {
    const [h, n] = [await instance('h'), await instance('n')];
    ecrire(h, 'de h');
    ecrire(n, 'de n');
    const { number } = await relier(h, n);
    const { a, b } = canal();
    const [x, y] = await Promise.all([
      welcomeDirect(h, a, {
        decide: async (vue) => {
          expect(vue.asking!.number).toBe(number);
          await new Promise((oui) => setTimeout(oui, 20));
          approveEntry(h, vue.asking!);
        },
      }),
      enterDirect(n, b),
    ]);
    expect([x.entry, y.entry?.accepted]).toEqual(['approved', true]);
    expect([noms(h), noms(n)]).toEqual([['de h', 'de n'], ['de h', 'de n']]);
    expect(h.getLocal('entry_replies')).toBeUndefined();
  });

  it('25. refusé, ou coupé avant l’accueil : rien n’est parti, et chacun est comme avant', async () => {
    const [h, n] = [await instance('h'), await instance('n')];
    ecrire(h, 'de h');
    ecrire(n, 'de n');
    const avant = tout(n);
    await relier(h, n);
    const un = canal();
    const [x, y] = await Promise.all([welcomeDirect(h, un.a, { decide: async (v) => refuseEntry(h, v.asking!) }), enterDirect(n, un.b)]);
    expect([x, y.entry?.accepted, y.sync]).toEqual([{ entry: 'refused' }, false, undefined]);
    expect(un.passes).toHaveLength(2);
    expect(tout(n)).toBe(avant);
    await relier(h, n);
    const deux = canal();
    const fini = await Promise.allSettled([welcomeDirect(h, deux.a, { decide: async () => (deux.couper(), new Promise(() => undefined)) }), enterDirect(n, deux.b)]);
    expect(fini.map((f) => f.status)).toEqual(['rejected', 'rejected']);
    expect(deux.passes).toHaveLength(1);
    expect([noms(h), noms(n)]).toEqual([['de h'], ['de n']]);
  });

  it('26. deux membres se relient sans nombre ; si l’hôte ne connaît plus le nouveau, il se fait approuver', async () => {
    const [h, n] = (await groupe('h', 'n')) as [LedgerStore, LedgerStore];
    ecrire(n, 'de n');
    expect((await relier(h, n)).number).toBeUndefined();
    h.setLocal('entry_replies', JSON.stringify([{ secret: CLE, until: 0, to: instanceIdentity(n).id, seal: '', name: 'n', request: '', accepted: true }]));
    let c = canal();
    const jamais = async () => expect.unreachable();
    const [x, y] = await Promise.all([welcomeDirect(h, c.a, { decide: jamais }), enterDirect(n, c.b, { asked: jamais })]);
    expect([x.entry, y.entry]).toEqual([undefined, undefined]);
    expect(noms(h)).toEqual(['de n']);
    expect(pendingEntryReplies(h)).toEqual([]);
    expect(currentEntryRequest(n)).toBeUndefined();
    // La clé a changé sur l'hôte, sans que le nouveau le sache.
    const { changeDatasetKey } = await import('../src/index.js');
    changeDatasetKey(h);
    ecrire(h, 'de h');
    await relier(h, n);
    c = canal();
    let montre: string | undefined;
    const [z] = await Promise.all([welcomeDirect(h, c.a, { decide: async (v) => (expect(v.asking!.number).toBe(montre), approuver(h)) }), enterDirect(n, c.b, { asked: (v) => void (montre = v.number) })]);
    expect(z.entry).toBe('approved');
    expect(montre).toMatch(/^\d{8}$/);
    expect(noms(n)).toEqual(['de h', 'de n']);
  });
});

