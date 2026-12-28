// Harnais d'audit de #933 : niveaux 0 et 1, cité en entier par le registre (I7, I8 et C8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `entree-933-regles-harnais.test.ts`, à côté.
// Le nom de chaque test commence par le point du « Fait quand » qu'il tranche. Données et clés inventées (D84).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approveEntry, beginGroup, beginGroupThroughRelay, cancelEntryRequest, cancelInvitation, createEntryAnswer, createInvitation, currentEntryRequest, currentInvitation, ecrireBudgetJson, enterDirect, entryNumber, entryReplyText, entryRequestText, instanceIdentity, INVITATION_LIFE_MS, inviteThroughRelay, inviteToGroup, joinWithInvitation,  makeBundleFile, memberList, needsNewInvitation, pendingEntryReplies, pursueEntryThroughRelay, readEntryAnswer, readEntryInvitation, readEntryReply, readEntryRequest, readInvitation, receiveBundleFile, refused, refuseEntry, relayAddress, relayRoom, relaySync, requestEntry, serveEntryThroughRelay, setRelayAddress, welcomeDirect,
  type LedgerStore, type MemberList,
} from '../src/index.js';
import { openSigned, roomOfKey, sealSigned } from '../src/enveloppe.js';
import { signer } from '../src/identite.js';
import { approuver, calmer, canal, changeDatasetKey, dAvant, demander, enCode, inviter, lireCode, parRelais, parTexte, paquets, reponse, restaurer, rouvrir, vierge } from './entree-933-essai.js';
import { CLE, JEU } from './jeu-d-essai.js';
import { ecrire, groupe, instance, lignes, noms, tout } from './membres-932-essai.js';
import { RelaisDEssai, type Requete } from './relais-d-essai.js';

const cle = (s: LedgerStore) => s.getLocal('dataset_key')!;
const sites = (l: MemberList | undefined) => l!.members.map((m) => m.site).sort();
const lireKid = (f: { text: string }) => (JSON.parse(f.text) as { kid: string }).kid;
const salonDe = (secret: string) => `/r/${roomOfKey(secret)}`;
const secretDe = (invitation: string) => readEntryInvitation(invitation).secret;

// Plusieurs appareils, chaque dépôt signé et chiffré : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

let relais: RelaisDEssai;
beforeEach(async () => (relais = await new RelaisDEssai().demarrer()));
afterEach(() => relais.arreter());
const auRelais = (h: LedgerStore) => inviteThroughRelay(h, relais.adresse, { kind: 'appareil' });

/** La requête de ce rang échoue, une fois : `faite`, le relais l'a pourtant exécutée, et seule sa réponse s'est perdue. */
function couper(quand: (r: Requete, rang: number) => boolean, faite: boolean) {
  const etat = { rang: 0, coupee: false };
  let relayee = false;
  relais.avant = async (r) => {
    if (relayee || etat.coupee || !quand(r, ++etat.rang)) return;
    etat.coupee = true;
    relayee = true;
    if (faite) await fetch(relais.adresse + r.chemin, { method: r.methode, ...(r.corps ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(r.corps) } : {}) }).then((x) => x.text());
    relayee = false;
    return { code: 503 };
  };
  return etat;
}

/** Relie `n` à l'invitation directe de `h`, jusqu'au canal. */
async function relier(h: LedgerStore, n: LedgerStore) {
  const vue = requestEntry(n, readEntryInvitation(inviteToGroup(h, { kind: 'appareil', offer: 'offre' })));
  expect(await readEntryAnswer(h, await createEntryAnswer(n, 'reponse sdp'))).toBe('reponse sdp');
  return vue;
}

// ── Les corps qu'un témoin rouge casse ────────────────────────────────────────────────────────

async function secretGarde(casse = false) {
  const [h, n] = [await instance('h'), await vierge('n')];
  ecrire(h, 'de h');
  const invitation = inviter(h);
  const secret = secretDe(invitation);
  if (casse) ecrire(h, 'x', secret);
  await demander(h, n, invitation);
  const copie = Buffer.from(h.export()).toString('latin1');
  const erreurs = [];
  for (const mauvais of [invitation, await entryRequestText(n).then((x) => x.slice(0, -9)), enCode('#entree=', { format: 'tirelire-enveloppe', v: 2, kid: 'x' })])
    erreurs.push(await readEntryRequest(h, mauvais).then(() => expect.unreachable(), (e: Error) => e.message + e.stack));
  approuver(h);
  const paquet = (await makeBundleFile(h)).text;
  const octets = Buffer.from(secret, 'base64url');
  for (const s of [copie, paquet, JSON.stringify(ecrireBudgetJson(h.load())), ...erreurs])
    for (const x of [secret, octets.toString('hex'), octets.toString('latin1')]) expect(s.includes(x)).toBe(false);
  // Il se garde à côté du fichier, le temps de remettre l'accueil.
  expect(JSON.stringify((await rouvrir(h)).instanceState())).toContain(secret);
}

/** Une entrée par le relais où la requête `rang` échoue, de l'invitation à la synchronisation ; l'hôte se ferme et se rouvre à l'échec. Rend faux si aucune n'avait ce rang. */
async function entreeCoupeeA(rang: number, faite: boolean, casse: boolean): Promise<boolean> {
  relais.salons.clear();
  delete relais.avant;
  let [h, n] = (await dAvant(relais, 'h', 'n')) as [LedgerStore, LedgerStore];
  ecrire(h, 'h gardé');
  ecrire(n, 'n gardé');
  // Lire et ne pas recevoir, c'est n'avoir pas lu : seules les écritures comptent quand la requête est faite.
  let ecrites = 0;
  const coupure = couper((r, i) => (faite ? r.methode !== 'GET' && ++ecrites : i) === rang, faite);
  /** Refait l'étape après une coupure, avec des instances rouvertes. */
  const etape = async <T>(f: () => Promise<T>): Promise<T> => {
    try {
      return await f();
    } catch (err) {
      if (!coupure.coupee) throw err;
      if (casse) h.setLocal('entry_replies', undefined);
      [h, n] = [await rouvrir(h), await rouvrir(n)];
      if (cle(n) !== CLE) expect(memberList(h)!.members.map((m) => m.id)).toContain(instanceIdentity(n).id);
      return f();
    }
  };
  const invitation = await etape(() => auRelais(h));
  requestEntry(n, readEntryInvitation(invitation), { relay: true });
  await etape(() => pursueEntryThroughRelay(n));
  await etape(() => serveEntryThroughRelay(h));
  approuver(h);
  // Donné, l'accueil part même après la fin de l'invitation.
  h = await rouvrir(h, () => Date.now() + 3_600_000);
  expect(await etape(() => serveEntryThroughRelay(h))).toMatchObject({ closed: [] });
  expect([rang, faite, (await etape(() => pursueEntryThroughRelay(n))).reply?.accepted]).toEqual([rang, faite, true]);
  for (const s of ['n', 'h', 'n']) await etape(() => relaySync(s === 'n' ? n : h, { url: relais.adresse }));
  expect(noms(n)).toEqual(['de h', 'de n', 'h gardé', 'n gardé']);
  expect(lignes(h)).toEqual(lignes(n));
  expect([sites(memberList(h)), cle(n)]).toEqual([['h', n.siteId].sort(), cle(h)]);
  return coupure.coupee;
}
async function entreeCoupee() {
  for (const faite of [false, true]) {
    let rang = 1;
    while (await entreeCoupeeA(rang, faite, false)) rang++;
    expect(rang).toBeGreaterThan(faite ? 6 : 15);
  }
}

async function sansLeRelais(casse = false) {
  const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
  relais.requetes = [];
  inviteToGroup(a, { kind: 'appareil', withoutRelay: true });
  expect(relais.requetes).toEqual([]);
  if (casse) a.setLocal('rooms_to_notify', JSON.stringify([{ ...(JSON.parse(a.getLocal('rooms_to_notify')!) as object[])[0], signed: true }]));
  await relaySync(a, { url: relais.adresse });
  expect(relais.salons.get(salonDe(CLE))!.depots.map((d) => (d.envelope as { v: number }).v)).toEqual([1]);
  expect((await relaySync(b, { url: relais.adresse })).keyReplaced).toBe(true);
  expect(relayRoom(a)).toBe(roomOfKey(cle(a)));
}

// ── Ce que l'invitation et l'entrée laissent lire ─────────────────────────────────────────────

describe('[niveau 0] #933 · I7 · ce que l’invitation et l’entrée laissent lire', () => {
  it('3. elle ne porte ni la clé, ni son empreinte, ni la nature ; elle se lit dans une adresse, avec des retours à la ligne', async () => {
    const h = await instance('h');
    const texte = inviteToGroup(h, { kind: 'assistant', name: 'Hôte', appAddress: 'https://exemple.fr/#x', offer: 'offre' });
    expect(Object.keys(lireCode(texte)).sort()).toEqual(['by', 'dataset', 'name', 'offer', 'secret', 'v']);
    for (const x of [cle(h), roomOfKey(cle(h)), lireKid(await makeBundleFile(h)), 'assistant']) expect(JSON.stringify(lireCode(texte))).not.toContain(x);
    const lue = readEntryInvitation(texte.replace(/(.{40})/g, '$1\n '));
    expect(lue).toMatchObject({ dataset: JEU, name: 'Hôte', by: instanceIdentity(h).id, offer: 'offre' });
    expect(lireCode(inviter(h))['secret']).not.toBe(lue.secret);
    for (const mauvais of [texte.slice(0, -5), '#rejoindre=abc', 'bonjour', enCode('#rejoindre=', { ...lireCode(texte), by: 'x' })]) expect(() => readEntryInvitation(mauvais)).toThrow(/Rien n’a changé/);
    expect(readEntryInvitation(enCode('#rejoindre=', { ...lireCode(texte), relay: 'http://exemple.fr' }))).toMatchObject({ relayRefused: expect.stringContaining('https') });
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

  it('5, 6. le secret de l’invitation n’est ni dans le fichier, ni dans une copie, un budget JSON, un paquet, une erreur', () => secretGarde());

  it('7, 8, 13. la demande reprend après une fermeture, avec le même nombre ; changée ou mal signée, elle s’écarte', async () => {
    const h = await instance('h');
    let n = await vierge('n');
    const invitation = inviter(h);
    const { number } = requestEntry(n, readEntryInvitation(invitation), { name: 'Téléphone' });
    expect(number).toMatch(/^\d{8}$/);
    n = await rouvrir(n);
    expect(currentEntryRequest(n)?.number).toBe(number);
    // Un autre pour une autre identité, ou une autre invitation.
    expect(requestEntry(await vierge('y'), readEntryInvitation(invitation)).number).not.toBe(number);
    const membre = await instance('m');
    instanceIdentity(membre);
    const deux = [invitation, enCode('#rejoindre=', { ...lireCode(invitation), secret: CLE })].map((x) => requestEntry(membre, readEntryInvitation(x)).number);
    expect(deux[0]).not.toBe(deux[1]);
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

  it('9, 11, 16. refusé par le relais ; deux demandeurs au salon, puis par texte', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const avant = tout(n);
    requestEntry(n, readEntryInvitation(await auRelais(h)), { relay: true });
    await pursueEntryThroughRelay(n);
    refuseEntry(h, (await serveEntryThroughRelay(h)).invitation!.asking!);
    await serveEntryThroughRelay(h);
    expect((await pursueEntryThroughRelay(n)).reply).toMatchObject({ accepted: false, reason: 'refuse' });
    expect(tout(n)).toBe(avant);
    const invitation = await auRelais(h);
    const x = await vierge('x');
    for (const s of [n, x]) {
      requestEntry(s, readEntryInvitation(invitation), { relay: true });
      await pursueEntryThroughRelay(s);
    }
    expect((await serveEntryThroughRelay(h)).invitation?.status).toBe('several');
    cancelInvitation(h);
    expect((await serveEntryThroughRelay(h)).invitation?.status).toBe('cancelled');
  });

  it('18, 19, 20. l’accueil ne livre rien à qui a l’invitation ; il ne vaut que pour sa demande, une fois', async () => {
    const h = await instance('h');
    ecrire(h, 'de h');
    const n = await vierge('n');
    const invitation = inviter(h);
    await demander(h, n, invitation);
    approuver(h);
    const texte = await reponse(h);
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

  it('19. un refus, ou un accueil et sa clé, signé par un autre que l’hôte s’écarte', async () => {
    const [h, n, x] = [await instance('h'), await vierge('n'), await instance('x')];
    const invitation = inviter(h);
    const { asking } = await demander(h, n, invitation);
    const { id, sign, seal } = instanceIdentity(x);
    const signe = (message: object) => sealSigned(secretDe(invitation), { by: id, sign: (o) => signer(x, o) }, JSON.stringify({ sign, seal, to: asking!.id, request: asking!.request, ...message }));
    // Un autre qui tient l'invitation approuve lui-même la demande, dans un groupe à lui, avec sa clé.
    inviter(x);
    x.setLocal('entry_invitation', h.getLocal('entry_invitation'));
    await readEntryRequest(x, await entryRequestText(n));
    approuver(x);
    const avant = tout(n);
    for (const faux of [enCode('#accueil=', await signe({ type: 'refus', reason: 'radie' })), await reponse(x)]) await expect(readEntryReply(n, faux)).rejects.toThrow(/ne vient pas de l’appareil/);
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

  it('24. le relais ne voit ni le jeu, ni un nom, ni un id, ni rien qui lie les deux salons', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    relais.requetes = [];
    await parRelais(h, n, await auRelais(h));
    await relaySync(n, { url: relais.adresse });
    const vu = JSON.stringify(relais.requetes);
    for (const secret of [JEU, cle(h), instanceIdentity(h).id, instanceIdentity(n).id, n.siteId]) expect(vu).not.toContain(secret);
    const parSalon = new Map<string, Set<string>>();
    for (const r of relais.requetes) {
      const u = new URL(r.chemin, relais.adresse);
      const s = parSalon.get(u.pathname) ?? new Set();
      parSalon.set(u.pathname, s);
      for (const x of [u.searchParams.get('site'), r.corps?.site, r.corps?.envelope['kid'] as string | undefined]) if (x) s.add(x);
    }
    const [neuf, rencontre] = [parSalon.get(salonDe(cle(h)))!, [...parSalon].find(([p]) => p !== salonDe(cle(h)) && p !== salonDe(CLE))![1]];
    expect([...neuf].filter((x) => rencontre.has(x))).toEqual([]);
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

  it.fails('témoin rouge · un secret d’invitation écrit dans le fichier', () => secretGarde(true));
});

// ── Entrer, se mettre à jour, et deux listes ──────────────────────────────────────────────────

describe('[niveau 0] #933 · I8 · entrer par chaque voie, sans perte', () => {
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
    // La clé a changé sur l'hôte, qui ne connaît plus le nouveau ; connu, il la recevrait sans nombre (#923).
    changeDatasetKey(h);
    h.setLocal('members', JSON.stringify({ ...memberList(h), members: memberList(h)!.members.filter((x) => x.id === instanceIdentity(h).id) }));
    ecrire(h, 'de h');
    await relier(h, n);
    c = canal();
    let montre: string | undefined;
    const [z] = await Promise.all([welcomeDirect(h, c.a, { decide: async (v) => (expect(v.asking!.number).toBe(montre), approuver(h)) }), enterDirect(n, c.b, { asked: (v) => void (montre = v.number) })]);
    expect(z.entry).toBe('approved');
    expect(montre).toMatch(/^\d{8}$/);
    expect(noms(n)).toEqual(['de h', 'de n']);
  });

  it('27. par texte pour une invitation qui porte un relais : le nouveau n’en prend pas le relais', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    requestEntry(n, readEntryInvitation(await auRelais(h)));
    relais.requetes = [];
    await readEntryRequest(h, await entryRequestText(n));
    approuver(h);
    await readEntryReply(n, (await entryReplyText(h))!.text);
    ecrire(n, 'de n');
    await paquets(h, n);
    expect([noms(h), noms(n)]).toEqual([['de h', 'de n'], ['de h', 'de n']]);
    expect([relais.requetes, relayAddress(n)]).toEqual([[], undefined]);
  });

  it('22, 23. l’hôte fermé après la réponse, le nouveau a tout ; le salon de rencontre ne garde que la réponse, fermé', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    const n = await vierge('n');
    const invitation = await auRelais(h);
    expect(relais.salons.get(salonDe(cle(h)))!.depots.length).toBeGreaterThan(0);
    relais.requetes = [];
    expect(await parRelais(h, n, invitation)).toMatchObject({ accepted: true, effect: 'join' });
    // La demande, puis la liste au salon du jeu, et l'accueil seulement ensuite.
    const ecrites = relais.requetes.filter((r) => r.methode !== 'GET').map((r) => [r.methode, new URL(r.chemin, relais.adresse).pathname]);
    expect(ecrites).toEqual([['POST', salonDe(secretDe(invitation))], ['POST', salonDe(cle(h))], ['DELETE', salonDe(secretDe(invitation))]]);
    const rencontre = relais.salons.get(salonDe(secretDe(invitation)))!;
    expect([rencontre.ferme, rencontre.depots.length]).toEqual([true, 1]);
    expect(relayAddress(n)).toBe(relais.adresse);
    await relaySync(n, { url: relais.adresse });
    expect(noms(n)).toEqual(['de h']);
    expect((await relaySync(h, { url: relais.adresse })).asking.map((x) => x.site)).toEqual([n.siteId]);
    expect(currentInvitation(h)).toMatchObject({ status: 'served' });
  });

  it('22. ce que l’hôte avait déposé a expiré : il redépose tout avant d’inviter', async () => {
    const [h] = (await dAvant(relais, 'h')) as [LedgerStore];
    await auRelais(h);
    ecrire(h, 'plus tard');
    await relaySync(h, { url: relais.adresse });
    relais.salons.get(salonDe(cle(h)))!.depots.shift();
    const n = await vierge('n');
    await parRelais(h, n, await auRelais(h));
    await relaySync(n, { url: relais.adresse });
    expect(noms(n)).toEqual(['de h', 'plus tard']);
  });

  it('21, 22, 24. coupée à chaque requête, faite ou non, l’entrée se reprend ; jamais la clé sans être dans la liste de l’hôte', () => entreeCoupee(), 60_000);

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

  it('30, 33. trois instances d’avant, modifiées chacune de son côté, convergent sans perte ; l’annonce est en v 1', async () => {
    const [a, b, c] = (await dAvant(relais, 'a', 'b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(b, 'b déposé');
    await relaySync(b, { url: relais.adresse });
    ecrire(b, 'b gardé');
    ecrire(c, 'c gardé');
    ecrire(a, 'a gardé');
    const invitation = await auRelais(a);
    expect(noms(a)).toContain('b déposé');
    const ancien = relais.salons.get(salonDe(CLE))!;
    expect([ancien.ferme, ancien.depots.map((d) => (d.envelope as { v: number }).v)]).toEqual([true, [1]]);
    for (const s of [b, c]) {
      expect((await relaySync(s, { url: relais.adresse })).keyReplaced).toBe(true);
      expect(needsNewInvitation(s)).toBe(true);
    }
    expect(await parRelais(a, b, invitation)).toMatchObject({ effect: 'key' });
    expect((await parTexte(b, c)).accepted).toBe(true); // approuvé par un autre, sans relais
    await calmer(relais, a, b, c);
    expect(noms(a)).toEqual(['a gardé', 'b déposé', 'b gardé', 'c gardé', 'de a', 'de b', 'de c']);
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
  });

  it('31. le relais muet, ou la clé remplacée ailleurs : rien ne commence ; la réponse perdue, on réessaie', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    const etat = () => [cle(a), memberList(a), currentInvitation(a), a.getLocal('rooms_to_notify')];
    const avant = etat();
    relais.avant = (r) => (r.methode === 'DELETE' ? { code: 503 } : undefined);
    await expect(auRelais(a)).rejects.toThrow(/Rien n’a commencé/);
    expect(etat()).toEqual(avant);
    couper((r) => r.methode === 'DELETE', true);
    await expect(auRelais(a)).rejects.toThrow(/Rien n’a commencé/);
    expect(etat()).toEqual(avant);
    delete relais.avant;
    const rouvert = await rouvrir(a);
    await auRelais(rouvert);
    expect(memberList(rouvert)!.members).toHaveLength(1);
    // B arrive second.
    await expect(auRelais(b)).rejects.toThrow(/clé/);
    expect([cle(b), memberList(b), needsNewInvitation(b)]).toEqual([CLE, undefined, true]);
  });

  it('30, 31. un dépôt trop récent, ou un conflit pas encore vu : rien ne commence ; ce qui a été lu reste acquis', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    ecrire(b, 'commun', 'b');
    await relaySync(b, { url: relais.adresse });
    ecrire(a, 'commun', 'a');
    let vus = 0;
    await expect(inviteThroughRelay(a, relais.adresse, { kind: 'appareil', show: async (x) => ((vus += x.conflicts.length), Promise.reject(new Error('quitté'))) })).rejects.toThrow('quitté');
    expect([vus, cle(a), memberList(a), relais.salons.get(salonDe(CLE))!.ferme]).toEqual([1, CLE, undefined, undefined]);
    const s = relais.salons.get(salonDe(CLE))!;
    s.depots.push({ id: ++s.latest, site: 'z', envelope: { ...(s.depots[0]!.envelope as object), v: 9, iv: 'AAAAAAAAAAAAAAAA' } });
    ecrire(b, 'avant lui');
    await expect(auRelais(a)).rejects.toThrow(/plus récente.*Rien n’a commencé/);
    expect([cle(a), memberList(a), s.ferme]).toEqual([CLE, undefined, undefined]);
    expect(noms(a)).toContain('de b');
  });

  it('31. deux appareils commencent en même temps : le premier à fermer l’emporte', async () => {
    const [a, b] = (await dAvant(relais, 'a', 'b')) as [LedgerStore, LedgerStore];
    let fait = false;
    relais.avant = async (r) => {
      if (fait || r.methode !== 'DELETE') return;
      fait = true;
      await beginGroupThroughRelay(b);
    };
    await expect(auRelais(a)).rejects.toThrow(/clé/);
    expect([memberList(a), needsNewInvitation(a), !!memberList(b)]).toEqual([undefined, true, true]);
    delete relais.avant;
    ecrire(a, 'à a');
    await parRelais(b, a, await auRelais(b));
    await calmer(relais, a, b);
    expect(noms(b)).toEqual(['de a', 'de b', 'à a'].sort());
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

  it.fails('témoin rouge · un accueil oublié quand l’hôte se ferme avant de l’avoir remis', async () => {
    for (let rang = 1; await entreeCoupeeA(rang, false, true); rang++);
  }, 60_000);
});

// ── Les deux versions ─────────────────────────────────────────────────────────────────────────

describe('[niveau 1] #933 · C8 · les deux versions de l’invitation, et l’annonce que lit un appareil d’avant', () => {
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

  it('[niveau 0] 30, 32, 33. commencé sans le relais : rien ne part ; l’ancien salon se ferme à la synchronisation suivante, en v 1, et l’appareil d’avant le lit', () => sansLeRelais());
  it.fails('[niveau 0] témoin rouge · une annonce signée, qu’un appareil d’avant ne lit pas', () => sansLeRelais(true));
});
