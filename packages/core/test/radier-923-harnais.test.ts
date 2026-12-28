// Harnais d'audit de #923 : niveau 0, cité en entier par le registre (I7 et I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `radier-923-regles-harnais.test.ts` ; le document : `radier-923-document-harnais.test.ts`.
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche. Un vrai relais local ; données et clés inventées (D84).
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addMember, changeDatasetKey, createEntryAnswer, currentInvitation, datasetKeys, depositsDue, ecrireBudgetJson, enterDirect, enteredThroughMembers, eraseRelayDeposits, groupStanding, instanceIdentity, inviteThroughRelay, inviteToGroup, keyAnnouncementText, LedgerStore, makeBundleFile, memberList, needsNewInvitation, pendingCuts, pursueEntryThroughRelay, readEntryAnswer, readEntryInvitation, readKeyAnnouncement, receiveBundleFile, relayRoomAt, relaySync, removeMembers, requestEntry, serveEntryThroughRelay, setRelayAddress, welcomeDirect,
} from '../src/index.js';
import { keyFingerprint, newDatasetKey, openMessage, openSigned, roomAt, sealMessage, sealSigned } from '../src/enveloppe.js';
import { signer } from '../src/identite.js';
import { keyReplacedMessage } from '../src/sync.js';
import { approuver, canal, enCode, lireCode, paquets, parRelais, parTexte, restaurer, vierge } from './entree-933-essai.js';
import { Cercle, accordes, cle, ecrire, entrer, entres, gardees, groupe, id, instance, lignes, noms, radier, radies, rouvrir } from './radier-923-essai.js';
import { direct } from './membres-932-essai.js';
import { cheminInstance } from '../bin/commandes.js';
import { RelaisDEssai, type Requete } from './relais-d-essai.js';
import { terminal } from './synchroniser-562-essai.js';

// Plusieurs appareils, chaque dépôt signé et chiffré : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

let relais: RelaisDEssai;
let c: Cercle;
beforeEach(async () => (c = new Cercle((relais = await new RelaisDEssai().demarrer()))));
afterEach(() => relais.arreter());

const muet = () => (relais.avant = () => ({ code: 503 }));
const parle = () => delete relais.avant;
/** Ce qu'une annonce, à ce salon, dit en clair à qui tient sa clé. */
async function annonceDe(k: string) {
  const { message, by } = await openSigned(k, c.salon(k)!.depots[0]!.envelope);
  return { by, texte: message, lu: JSON.parse(message) as { type: string; removed: Array<{ id: string; by: string }>; boxes: Record<string, unknown> } };
}

/** Commence un groupe avec cette instance seule. */
function addSeul(s: LedgerStore) {
  const { sign, seal, id: moi } = instanceIdentity(s);
  s.setLocal('members', JSON.stringify({ members: [{ id: moi, sign, seal, site: s.siteId, name: s.siteId, kind: 'appareil', at: 1, by: moi, updated: 1 }], removed: [] }));
}

/** La réponse à la première requête que voici se perd ; `faite` : le relais l'a pourtant exécutée. */
function perdre(quand: (r: Requete, rang: number) => boolean, faite = true) {
  const etat = { fait: false };
  let [rang, relayee] = [0, false];
  relais.avant = async (r) => {
    if (relayee || etat.fait || !quand(r, ++rang)) return;
    etat.fait = relayee = true;
    if (faite) await fetch(relais.adresse + r.chemin, { method: r.methode, ...(r.corps ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(r.corps) } : {}) }).then((x) => x.text());
    relayee = false;
    return { code: 503 };
  };
  return etat;
}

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

// ── Les corps qu'un témoin rouge casse ────────────────────────────────────────────────────────

async function clesGardees(casse = false) {
  const [a, x] = (await c.groupe('a', 'x')) as [LedgerStore, LedgerStore];
  const copie = a.export();
  const k = cle(a);
  if (casse) ecrire(a, 'x', k);
  radier(a, x);
  const restaure = await restaurer(a, copie);
  expect([gardees(restaure), pendingCuts(restaure)]).toEqual([[k], [expect.objectContaining({ removed: ['x'] })]]);
  expect((await c.sync(restaure)).cuts).toBeUndefined();
  for (const t of [Buffer.from(a.export()).toString('latin1'), (await makeBundleFile(a)).text, JSON.stringify(ecrireBudgetJson(a.load()))]) expect(t).not.toContain(k);
  await expect(receiveBundleFile(a, JSON.stringify(await sealMessage(x, {})))).rejects.toMatchObject({ reason: 'autre-cle', message: expect.stringMatching(/Donnez d’abord à l’autre appareil l’annonce/) });
  const erreurs = await Promise.all([receiveBundleFile(a, JSON.stringify(await sealMessage(x, {}))), readKeyAnnouncement(a, enCode('#cle=', { v: 1, envelope: {}, keys: [{ kid: keyFingerprint(k), iv: 'x', blob: 'x' }] }))].map((p) => p.then(() => expect.unreachable(), (e: Error) => e.message + e.stack)));
  for (const e of erreurs) expect(e).not.toContain(k);
  const autre = await LedgerStore.create({ sqlJs: (await import('./membres-932-essai.js')).SQL, instance: a.instanceState() });
  expect(autre.getLocal('former_keys')).toBeUndefined();
}

async function absent(casse = false) {
  const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
  ecrire(b, 'de l’absent');
  const n = await instance('n');
  entrer(a, n);
  const m = await instance('m');
  entrer(n, m);
  for (const s of [n, m]) ecrire(s, `de ${s.siteId}`);
  await c.calmer(a, n, m);
  // N est radié depuis : l'entrée de M se prouve encore par la sienne.
  radier(m, n, x);
  await c.calmer(m, a);
  changeDatasetKey(a);
  await c.calmer(a, m);
  changeDatasetKey(m);
  await c.calmer(m, a);
  if (casse) c.salon(cle(b))!.depots = [];
  const r = await c.sync(b);
  expect([r.standing, cle(b), gardees(b)]).toEqual([undefined, cle(m), gardees(m).sort((p, q) => gardees(b).indexOf(p) - gardees(b).indexOf(q))]);
  await c.calmer(a, m, b);
  accordes(a, b, m);
  expect(noms(a)).toContain('de l’absent');
  // X, lui aussi absent, reconnaît l'auteur de même, et apprend qu'il est radié par un appareil qu'il ne connaissait pas.
  expect((await c.sync(x)).standing).toMatchObject({ status: 'removed', by: id(m), name: 'm' });
}

// ── Ce qu'un radié, un assistant et le relais ne peuvent pas lire ─────────────────────────────

describe('[niveau 0] #923 · I7 · ce que lisent le radié, l’assistant et le relais', () => {
  for (const voie of ['en direct', 'par fichier', 'par le relais'])
    it(`4. sous la même clé, une liste qui apprend une radiation ${voie} fait changer la clé dans le même trait`, async () => {
      const [a, b, x] = await cercle('a', 'b', 'x');
      radier(b, x);
      // Une liste qui dit la radiation, sous la clé qu'X a encore : d'un programme qui n'a pas suivi la règle.
      const k = cle(a);
      b.setLocal('dataset_key', k);
      b.setLocal('former_keys', undefined);
      b.setLocal('replaced_keys', undefined);
      if (voie === 'en direct') await direct(a, b);
      else if (voie === 'par fichier') await receiveBundleFile(a, (await makeBundleFile(b)).text);
      else for (const s of [b, a]) await c.sync(s);
      expect([radies(a), cle(a) === k, gardees(a)]).toEqual([[id(x)], false, [k]]);
    });

  it('11, 12. l’annonce porte la clé en service quand elle part ; le radié y lit qu’il l’est et par qui, et rien d’autre', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const k = cle(a);
    muet();
    radier(a, x);
    const k2 = cle(a);
    const tard = await vierge('tard');
    const { sign, seal } = instanceIdentity(tard);
    addMember(a, { sign, seal, site: 'tard', name: 'Entré plus tard', kind: 'appareil' });
    changeDatasetKey(a);
    const k3 = cle(a);
    parle();
    relais.requetes = [];
    await c.sync(a);
    const { by, texte, lu } = await annonceDe(k);
    expect([by, lu.type, lu.removed]).toEqual([id(a), 'cle_remplacee', [expect.objectContaining({ id: id(x), by: id(a) })]]);
    for (const secret of [k, k2, k3, 'Entré plus tard', 'de a']) expect(texte).not.toContain(secret);
    const { standing } = await c.sync(x);
    expect(standing).toMatchObject({ status: 'removed', name: 'a' });
    for (const secret of [k2, k3, 'Entré plus tard']) expect(JSON.stringify(x.instanceState())).not.toContain(secret);
    await c.sync(b);
    expect([cle(b), gardees(b).sort()]).toEqual([k3, [k, k2].sort()]);
    // Le relais ne voit que des enveloppes : ni un `id`, ni un nom, ni une clé, ni le nom d'un salon dans un autre.
    const vu = JSON.stringify([...relais.salons.values()]) + JSON.stringify(relais.requetes.map((r) => r.corps));
    for (const s of [id(a), id(x), a.datasetId, k, k3, 'Entré plus tard', 'cle_remplacee', ...relais.salons.keys()]) expect(vu).not.toContain(s.replace('/r/', ''));
  });

  it('13. une annonce d’un assistant, ou de qui tient seulement la clé, ne ferme rien ; salon fermé ainsi : dit, rien de perdu, réparé (28)', async () => {
    const [a, b, z] = (await c.groupe('a', 'b', 'z*')) as [LedgerStore, LedgerStore, LedgerStore];
    const k = cle(a);
    const intrus = await instance('i');
    addSeul(intrus);
    const s = c.salon(k)!;
    // L'assistant se dit appareil, avec l'admission qu'il a.
    const forge = async (qui: LedgerStore) => {
      const liste = memberList(qui)!;
      qui.setLocal('members', JSON.stringify({ ...liste, members: liste.members.map((m) => (m.id === id(qui) ? { ...m, kind: 'appareil' } : m)) }));
      const { sealAnnouncement } = await import('../src/radier.js');
      const e = await sealAnnouncement(qui, k);
      qui.setLocal('members', JSON.stringify(liste));
      return e;
    };
    for (const qui of [z, intrus]) s.depots.push({ id: ++s.latest, site: 'z', envelope: await forge(qui) });
    ecrire(a, 'encore');
    await c.sync(a);
    expect((await c.sync(b)).keyReplaced).toBe(false);
    expect([cle(b), noms(b).includes('encore')]).toEqual([k, true]);
    [s.ferme, s.depots] = [true, [{ id: ++s.latest, site: 'z', envelope: await forge(z) }]];
    ecrire(b, 'gardé');
    const dit = await c.sync(b);
    expect(dit).toMatchObject({ keyReplaced: true, standing: { status: 'closed', text: expect.stringContaining('Demandez une invitation') } });
    // B invite lui-même : il change d'abord la clé ; A garde son identité et son entrée.
    const [moi, entree] = [id(a), memberList(b)!.members.find((m) => m.id === id(a))!.at];
    ecrire(a, 'gardé aussi');
    expect((await c.sync(a)).standing).toMatchObject({ status: 'closed' });
    await parRelais(b, a, await inviteThroughRelay(b, relais.adresse, { kind: 'appareil' }));
    expect([id(a), memberList(a)!.members.find((m) => m.id === moi)!.at]).toEqual([moi, entree]);
    await c.calmer(a, b);
    accordes(a, b);
    expect(noms(a)).toEqual(expect.arrayContaining(['gardé', 'gardé aussi']));
  });

  for (const voie of ['le relais', 'un texte', 'une nouvelle entrée'])
    it(`17. un inconnu que le radié a fait entrer, dans la liste sous laquelle qui radie arrive par ${voie} : la clé qu’il tire ne lui parvient pas`, async () => {
      const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
      const n = await instance('n');
      entrer(x, n, 'appareil', 'Inconnu');
      ecrire(n, 'de n');
      await c.sync(x);
      await c.sync(b);
      expect([entres(b).includes('Inconnu'), entres(a).includes('Inconnu')]).toEqual([true, false]);
      // B change la clé de son côté, et coupe le premier : son annonce porte X, et celui qu'X a fait entrer.
      changeDatasetKey(b);
      if (voie === 'un texte') {
        radier(a, x);
        await readKeyAnnouncement(a, await keyAnnouncementText(b));
      } else {
        await c.sync(b);
        radier(a, x);
        if (voie === 'une nouvelle entrée') await parTexte(b, a, {}, 'a');
        else await c.sync(a);
      }
      expect([radies(a), entres(a)]).toEqual([[id(x)], ['a', 'b']]);
      await c.calmer(a, b, n);
      accordes(a, b);
      expect([cle(n), ...gardees(n)]).not.toContain(cle(a));
    });

  it('13. une annonce d’un assistant, son type écrit autrement en JSON : elle ne vaut pas plus', async () => {
    const [a, b, z] = (await c.groupe('a', 'b', 'z*')) as [LedgerStore, LedgerStore, LedgerStore];
    const [k, s] = [cle(a), c.salon(cle(a))!];
    const texte = JSON.stringify(keyReplacedMessage(z)).replace('cle_remplacee', 'cle\\u005fremplacee');
    s.depots.push({ id: ++s.latest, site: 'z', envelope: await sealSigned(k, { by: id(z), sign: (o) => signer(z, o) }, texte) });
    ecrire(a, 'encore');
    await c.sync(a);
    const r = await c.sync(b);
    expect([r.keyReplaced, needsNewInvitation(b), noms(b).includes('encore')]).toEqual([false, false, true]);
  });

  it('17. un inconnu que le radié a fait entrer, rapporté par un tiers sous la clé neuve : jamais', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const n = await instance('n');
    entrer(x, n);
    await c.sync(x);
    radier(a, x);
    await c.sync(a);
    ecrire(b, 'b');
    await c.sync(b);
    await c.calmer(a, b, n);
    for (const s of [a, b]) expect(entres(s)).toEqual(['a', 'b']);
    expect(groupStanding(n)?.status).toBe('approve');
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

  it('20. un radié que la première annonce ignorait l’apprend de qui l’avait fait entrer', async () => {
    const [a, b] = (await c.groupe('a', 'b')) as [LedgerStore, LedgerStore];
    const n = await instance('n');
    entrer(b, n);
    setRelayAddress(n, relais.adresse);
    radier(b, n);
    // A, qui ne sait rien de N, coupe le premier.
    changeDatasetKey(a);
    await c.sync(a);
    expect((await c.sync(n)).standing).toMatchObject({ status: 'waiting', name: 'b' });
    await c.sync(b);
    expect((await c.sync(n)).standing).toMatchObject({ status: 'removed', by: id(b), name: 'b' });
    expect(datasetKeys(n).map((k) => k.key)).not.toContain(cle(b));
    expect(entres(b)).toEqual(['a', 'b']);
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

  it('29. les clés d’avant survivent à une restauration, s’oublient avec le jeu, et ne sont ni dans le fichier ni dans un paquet', () => clesGardees());
  it.fails('témoin rouge · une clé d’avant écrite dans le fichier', () => clesGardees(true));

  it('29. aucune commande ne rend une clé d’avant, sur sa sortie ou en erreur', async () => {
    const t = terminal();
    const [a, x] = (await c.groupe('a', 'x')) as [LedgerStore, LedgerStore];
    const k = cle(a);
    radier(a, x);
    writeFileSync(t.fichier, a.export());
    expect((await t.jouer('inviter', 'budget.sqlite')).code).toBe(0);
    const gardee = JSON.parse(readFileSync(cheminInstance(t.fichier), 'utf8')) as { instance: unknown };
    writeFileSync(cheminInstance(t.fichier), JSON.stringify({ ...gardee, instance: a.instanceState() }));
    for (const [commande, ...plus] of [['faire-paquet'], ['synchroniser', '--relais', relais.adresse], ['inviter'], ['changer-cle']] as Array<[string, ...string[]]>) {
      const p = await t.jouer(commande, 'budget.sqlite', ...plus);
      const proposition = p.code === 0 ? (p.json()['proposal'] as string | undefined) : undefined;
      const r = proposition ? await t.jouer(commande, 'budget.sqlite', ...plus, '--valider', proposition) : p;
      for (const y of [p, r]) expect(y.sortie + y.erreur).not.toContain(k);
    }
    expect(t.instance().local['former_keys']).toContain(k);
  });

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
});

// ── Ceux qui restent ──────────────────────────────────────────────────────────────────────────

describe('[niveau 0] #923 · I8 · ceux qui restent convergent, sans geste ni perte', () => {
  it('6, 14, 19, 20, 21. ceux qui restent continuent sans geste, l’assistant compris ; le radié l’apprend, et n’a plus rien', async () => {
    const [a, b, d, x, z] = (await c.groupe('a', 'b', 'd', 'x', 'z*')) as LedgerStore[] as [LedgerStore, LedgerStore, LedgerStore, LedgerStore, LedgerStore];
    const k = cle(a);
    for (const s of [a, b, d, x, z]) ecrire(s, `pas encore envoyé de ${s.siteId}`);
    await c.sync(x);
    radier(a, x);
    relais.requetes = [];
    const r = await c.sync(a);
    expect([r.cuts, r.keyReplaced, noms(a).includes('pas encore envoyé de x')]).toEqual([undefined, false, true]);
    // Lire l'ancien, déposer dans le neuf, fermer l'ancien.
    const [vieux, neuf] = [k, cle(a)].map((x1) => new URL(relayRoomAt(a, relais.adresse).url).pathname.replace(/[^/]+$/, '') + new URL(roomAt(relais.adresse, x1, '').url).pathname.split('/').at(-1));
    expect(relais.requetes.map((q) => [q.methode, q.chemin.split('?')[0]])).toEqual([['GET', vieux], ['GET', neuf], ['POST', neuf], ['DELETE', vieux]]);
    for (const s of [z, b, d]) {
      const suivi = await c.sync(s);
      expect([suivi.keyReplaced, suivi.standing, needsNewInvitation(s)]).toEqual([false, undefined, false]);
    }
    await c.calmer(a, b, d, z);
    accordes(a, b, d, z);
    expect(noms(a)).toHaveLength(10);
    expect([gardees(b), gardees(z)]).toEqual([[k], []]);
    expect(JSON.stringify(z.instanceState())).not.toContain(k);

    ecrire(x, 'après la coupure');
    const sien = await c.sync(x);
    expect(sien).toMatchObject({ pushed: 0, keyReplaced: true, standing: { status: 'removed', by: id(a), name: 'a' } });
    relais.requetes = [];
    expect((await c.sync(await rouvrir(x))).standing!.text).toContain('radié du groupe par « a »');
    expect(relais.requetes).toEqual([]);
    await expect(makeBundleFile(x)).rejects.toMatchObject({ reason: 'radie' });
    await expect(inviteThroughRelay(x, relais.adresse, { kind: 'appareil' })).rejects.toMatchObject({ reason: 'radie' });
    expect(noms(x)).toContain('après la coupure');
    // Approuvé de nouveau, sous une identité neuve : ce qu'il avait écrit entre alors.
    const avant = id(x);
    expect(await parRelais(b, x, await inviteThroughRelay(b, relais.adresse, { kind: 'appareil' }))).toMatchObject({ accepted: true });
    expect([id(x) === avant, groupStanding(x)]).toEqual([false, undefined]);
    await c.calmer(x, a, b, d, z);
    accordes(a, b, d, x, z);
    expect(noms(a)).toContain('après la coupure');
  });

  it('6, 14. coupé à n’importe quelle requête, exécutée ou non, et rouvert : chacun reprend, sans perte', async () => {
    for (const faite of [false, true]) {
      let rang = 1;
      for (let encore = true; encore; rang++) {
        relais.salons.clear();
        parle();
        let [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
        const n = await instance('n');
        entrer(b, n);
        for (const s of [a, b, n]) ecrire(s, `gardé ${s.siteId}`);
        ecrire(x, 'déposé par x');
        await c.sync(x);
        radier(a, x);
        const etat = perdre((_r, i) => i === rang, faite);
        const essayer = async (s: LedgerStore) => {
          await c.sync(s).catch((err: unknown) => {
            if (!etat.fait) throw err;
          });
          return rouvrir(s);
        };
        for (let i = 0; i < 2; i++) [a, b] = [await essayer(a), await essayer(b)];
        encore = etat.fait;
        let nn = n;
        for (let i = 0; i < 4; i++) [nn, b, a] = [await essayer(nn), await essayer(b), await essayer(a)];
        accordes(a, b, nn);
        expect(noms(a), `rang ${rang}`).toEqual(['de a', 'de b', 'de x', 'déposé par x', 'gardé a', 'gardé b', 'gardé n']);
        expect(pendingCuts(a)).toEqual([]);
        expect((await c.sync(x)).standing?.status).toBe('removed');
      }
      expect(rang).toBeGreaterThan(10);
    }
  }, 120_000);

  it('7. ce que le radié avait déposé entre, un conflit montré d’abord ; la liste qu’il porte, non, et qui il avait fait entrer se nomme (17)', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const n = await instance('n');
    entrer(x, n, 'appareil', 'Inconnu');
    ecrire(n, 'de n');
    ecrire(x, 'commun', 'x');
    await c.sync(x);
    await c.sync(n);
    ecrire(a, 'commun', 'a');
    // Un tiers le rapporte, dans un dépôt que A n'a pas lu.
    ecrire(b, 'b encore');
    await c.sync(b);
    expect(entres(b)).toContain('Inconnu');
    radier(a, x);
    const vus: number[] = [];
    await expect(c.sync(a, undefined, undefined, undefined, true, undefined, () => Promise.reject(new Error('quitté')))).rejects.toThrow('quitté');
    expect(pendingCuts(a)).toMatchObject([{ relay: relais.adresse, removed: ['x'] }]);
    expect(c.salon(gardees(a)[0]!)!.ferme).toBeUndefined();
    const r = await c.sync(a, undefined, undefined, undefined, true, undefined, async (v: { conflicts: unknown[] }) => void vus.push(v.conflicts.length));
    expect([vus, r.toApproveAgain, pendingCuts(a)]).toEqual([[1], ['Inconnu'], []]);
    expect(noms(a)).toContain('b encore');
    expect(entres(a)).toEqual(['a', 'b']);
    await c.sync(b);
    expect(entres(b)).toEqual(['a', 'b']);
    // Lui n'a pas la clé : personne ne la lui remettra, il est à approuver.
    expect((await c.sync(n)).standing).toMatchObject({ status: 'approve' });
    expect(cle(n)).not.toBe(cle(a));
    await parRelais(b, n, await inviteThroughRelay(b, relais.adresse, { kind: 'appareil' }));
    await c.calmer(n, a, b);
    accordes(a, b, n);
  });

  it('8. un dépôt illisible, trop récent, d’un inconnu, ou un relais plein n’empêchent pas de couper', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const k = cle(a);
    const s = c.salon(k)!;
    const inconnu = await instance('q');
    entrer(await instance('p').then((p) => (addSeul(p), p)), inconnu);
    const ranger = (envelope: unknown) => s.depots.push({ id: ++s.latest, site: 'z', envelope });
    ranger({ n: 'importe quoi' });
    ranger({ ...(await sealMessage(x, {})), v: 9 });
    ranger(await sealMessage(x, { type: 'lignes', format: 'tirelire-etat', version: 999, min: 999 }));
    ranger(await sealMessage(inconnu, { type: 'demande' }));
    ecrire(b, 'de b après');
    await c.sync(b).catch(() => undefined);
    ecrire(x, 'de x après');
    await c.sync(x).catch(() => undefined);
    radier(a, x);
    const neuf = new URL(relayRoomAt(a, relais.adresse).url).pathname;
    relais.avant = (r) => (r.methode === 'POST' && r.chemin === neuf ? { code: 507 } : undefined);
    await expect(c.sync(a)).rejects.toThrow(/plein/);
    expect([c.salon(k)!.ferme, pendingCuts(a), noms(a).includes('de x après')]).toEqual([true, [], true]);
    parle();
    await c.calmer(b, a);
    accordes(a, b);
    expect(noms(a)).toContain('de b après');
  });

  it('9. relais muet : la radiation vaut, la coupure se dit incomplète, se compte, et se reprend à la même adresse', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const k = cle(a);
    muet();
    const r = radier(a, x);
    expect(r.cuts).toMatchObject([{ relay: relais.adresse, removed: ['x'] }]);
    expect(r.text).toMatch(/« x » peut encore lire/);
    expect(depositsDue(a, relayRoomAt(a, relais.adresse).url).cuts).toBe(1);
    await expect(c.sync(a)).rejects.toThrow();
    ecrire(x, 'pendant ce temps');
    parle();
    await c.sync(x);
    const rouvert = await rouvrir(a);
    expect(pendingCuts(rouvert)).toHaveLength(1);
    const ailleurs = await new RelaisDEssai().demarrer();
    try {
      // L'instance a changé de relais ; l'ancien ne répond pas : l'échange se fait, la coupure reste.
      muet();
      expect((await relaySync(rouvert, { url: ailleurs.adresse })).cuts).toMatchObject([{ relay: relais.adresse }]);
      parle();
      expect((await relaySync(rouvert, { url: ailleurs.adresse })).cuts).toBeUndefined();
      expect([c.salon(k)!.ferme, noms(rouvert).includes('pendant ce temps')]).toEqual([true, true]);
      expect((await c.sync(b)).standing).toBeUndefined();
      expect(cle(b)).toBe(cle(rouvert));
    } finally {
      await ailleurs.arreter();
    }
    // Sans relais, il se dit que chacun l'apprendra.
    const [p, q] = [await instance('p'), await instance('q')];
    addSeul(p);
    entrer(p, q);
    expect(radier(p, q)).toMatchObject({ cuts: [], text: expect.stringContaining('à son prochain échange') });
  });

  for (const efface of [false, true])
    it(`10. un relais qui ${efface ? 'efface sans fermer' : 'refuse de fermer'} : l’annonce est un dépôt, la première l’emporte`, async () => {
      relais.sachantFermer = false;
      const [a, b, d, x, y] = (await c.groupe('a', 'b', 'd', 'x', 'y')) as LedgerStore[] as [LedgerStore, LedgerStore, LedgerStore, LedgerStore, LedgerStore];
      const ancien = new URL(relayRoomAt(a, relais.adresse).url).pathname;
      radier(a, x);
      radier(b, y);
      // B a déjà lu l'ancien salon, et demandé sa fermeture, quand A y laisse son annonce.
      let fait = false;
      relais.avant = async (r) => {
        if (r.methode === 'DELETE' && !efface) return { code: 405 };
        if (fait || r.methode !== 'POST' || r.chemin !== ancien) return;
        fait = true;
        await c.sync(a);
        return;
      };
      await c.sync(b);
      expect(fait).toBe(true);
      await c.calmer(d, a, b);
      accordes(a, b, d);
      expect(radies(a)).toEqual([id(x), id(y)].sort());
      expect((await c.sync(x)).standing).toMatchObject({ status: 'removed' });
    });

  it('13, 15. absent pendant trois changements, par des auteurs différents dont deux inconnus : il retrouve tout d’une traite', () => absent());
  it.fails('témoin rouge · une annonce effacée avant que l’absent la lise', () => absent(true));

  it('15, 28. passé 90 jours, l’annonce n’y est plus : il le dit, garde tout, et se fait approuver', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    const k = cle(a);
    radier(a, x);
    await c.sync(a);
    c.salon(k)!.depots = [];
    const moi = id(b);
    expect((await c.sync(b)).standing).toMatchObject({ status: 'closed' });
    ecrire(b, 'écrit ensuite');
    await parRelais(a, b, await inviteThroughRelay(a, relais.adresse, { kind: 'appareil' }));
    await c.calmer(b, a);
    accordes(a, b);
    expect([id(b), noms(a).includes('écrit ensuite'), gardees(b)]).toEqual([moi, true, [k]]);
  });

  for (const ordre of ['l’entré d’abord', 'qui l’a fait entrer d’abord'])
    it(`16. un entré que l’annonce ne connaît pas reçoit la clé sans geste, et celui qu’il a fait entrer aussi (${ordre})`, async () => {
      const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
      const n = await instance('n');
      entrer(b, n);
      const m = await instance('m');
      entrer(n, m, 'assistant');
      for (const s of [n, m]) ecrire(s, `de ${s.siteId}`);
      radier(a, x);
      await c.sync(a);
      if (ordre === 'l’entré d’abord') {
        const r = await c.sync(n);
        expect(r).toMatchObject({ keyReplaced: true, standing: { status: 'waiting', by: id(b), name: 'b', text: expect.stringContaining('« b »') } });
        expect(noms(n)).toContain('de n');
      }
      await c.sync(b);
      expect((await c.sync(await rouvrir(n))).standing).toBeUndefined();
      await c.sync(n);
      await c.sync(m);
      await c.calmer(a, b, n, m);
      accordes(a, b, m, n);
      expect(entres(a)).toEqual(['a', 'b', 'm', 'n']);
      expect([gardees(m), noms(a).includes('de m')]).toEqual([[], true]);
    });

  it('18. une invitation montrée, une demande et un accueil valent encore après un changement de clé, chez qui radie comme chez qui l’apprend', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    for (const hote of [a, b]) {
      const n = await vierge(`n${hote.siteId}`);
      requestEntry(n, readEntryInvitation(await inviteThroughRelay(hote, relais.adresse, { kind: 'appareil' })), { relay: true });
      await pursueEntryThroughRelay(n);
      await serveEntryThroughRelay(hote);
      expect(currentInvitation(hote)!.status).toBe('asked');
      if (hote === a) radier(a, x);
      else {
        changeDatasetKey(a);
        await c.sync(a);
      }
      approuver(hote);
      if (hote === a) changeDatasetKey(a);
      await serveEntryThroughRelay(hote);
      expect((await pursueEntryThroughRelay(n)).reply).toMatchObject({ accepted: true });
      expect([cle(n), gardees(n).length]).toEqual([cle(a), gardees(a).length]);
      await c.calmer(n, a, b);
      accordes(a, b, n);
    }
    // Radié entre l'accord et sa remise, le demandeur reçoit le refus.
    const n = await vierge('r');
    requestEntry(n, readEntryInvitation(await inviteThroughRelay(a, relais.adresse, { kind: 'appareil' })), { relay: true });
    await pursueEntryThroughRelay(n);
    await serveEntryThroughRelay(a);
    const lui = currentInvitation(a)!.asking!.id;
    approuver(a);
    removeMembers(a, [lui]);
    await serveEntryThroughRelay(a);
    expect((await pursueEntryThroughRelay(n)).reply).toMatchObject({ accepted: false, reason: 'radie' });
  });

  for (const premier of ['a', 'b'])
    it(`22. deux radiations croisées, ${premier} coupe d’abord : les deux valent, tous finissent d’accord, et les changements s’arrêtent`, async () => {
      const [a, b, d, z, x, y] = (await c.groupe('a', 'b', 'd', 'x', 'y', 'z*').then(([a1, b1, d1, x1, y1, z1]) => [a1, b1, d1, z1, x1, y1])) as LedgerStore[] as [LedgerStore, LedgerStore, LedgerStore, LedgerStore, LedgerStore, LedgerStore];
      for (const s of [a, b, d, z]) ecrire(s, `écart ${s.siteId}`);
      radier(a, x);
      radier(b, y);
      const abandonnees = [cle(a), cle(b)];
      const [p, q] = premier === 'a' ? [a, b] : [b, a];
      await c.sync(p);
      await c.sync(q);
      const tiree = cle(q);
      expect(abandonnees).not.toContain(tiree);
      await c.calmer(d, z, a, b);
      accordes(a, b, d, z);
      expect([cle(a), radies(a)]).toEqual([tiree, [id(x), id(y)].sort()]);
      expect(noms(a).filter((n) => n.startsWith('écart'))).toHaveLength(4);
      // Le salon de la clé abandonnée est coupé aussi.
      expect([c.salon(abandonnees[0]!)!.ferme, c.salon(abandonnees[1]!)!.ferme]).toEqual([true, true]);
      for (const s of [x, y]) expect((await c.sync(s)).standing?.status).toBe('removed');
    });

  it('16, 22. la clé qu’avait tirée une instance que l’annonce ignorait est coupée aussi : celui qu’elle y a fait entrer continue', async () => {
    const [a, b] = (await c.groupe('a', 'b', 'd')) as [LedgerStore, LedgerStore];
    const [n, m] = [await instance('n'), await vierge('m')];
    entrer(a, n);
    setRelayAddress(n, relais.adresse);
    // N change la clé et fait entrer M sous elle, pendant que B, qui ne connaît pas N, change la clé et coupe le premier.
    changeDatasetKey(n);
    await parTexte(n, m, { withoutRelay: false });
    setRelayAddress(m, relais.adresse);
    ecrire(m, 'de m');
    changeDatasetKey(b);
    await c.sync(b);
    expect((await c.sync(n)).standing).toMatchObject({ status: 'waiting', name: 'a' });
    await c.calmer(a, b, n, m);
    accordes(a, b, n, m);
    expect(noms(a)).toContain('de m');
  });

  for (const parLeRelais of [true, false])
    it(`22, 26, 27. deux annonces échangées par texte en même temps, ${parLeRelais ? 'puis le relais' : 'sans relais'} : personne ne reste dehors`, async () => {
      const [a, b] = parLeRelais ? ((await c.groupe('a', 'b')) as [LedgerStore, LedgerStore]) : await cercle('a', 'b');
      changeDatasetKey(a);
      changeDatasetKey(b);
      const [deA, deB] = [await keyAnnouncementText(a), await keyAnnouncementText(b)];
      await readKeyAnnouncement(a, deB);
      await readKeyAnnouncement(b, deA);
      for (const s of [a, b]) ecrire(s, `écart ${s.siteId}`);
      if (parLeRelais) await c.calmer(a, b);
      else {
        // Ce que dit le refus d'un paquet : donner l'annonce à l'autre.
        await readKeyAnnouncement(a, await keyAnnouncementText(b));
        await readKeyAnnouncement(b, await keyAnnouncementText(a));
        await paquets(a, b);
      }
      accordes(a, b);
    });

  it('22. la même radiation des deux côtés, ou un simple changement : une seule clé de plus', async () => {
    const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
    radier(a, x);
    radier(b, x);
    await c.sync(a);
    await c.sync(b);
    expect(cle(b)).toBe(cle(a));
    changeDatasetKey(b);
    changeDatasetKey(a);
    await c.sync(b);
    await c.sync(a);
    expect(cle(b)).toBe(cle(a));
    await c.calmer(a, b);
    accordes(a, b);
  });

  it('23. ils se radient l’un l’autre : le premier à couper l’emporte ; approuvé de nouveau, les radiations du second valent', async () => {
    const [a, b, d, y] = (await c.groupe('a', 'b', 'd', 'y')) as [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
    radier(a, b);
    radier(b, a, y);
    await c.sync(a);
    expect((await c.sync(b)).standing).toMatchObject({ status: 'removed', by: id(a), name: 'a' });
    expect(pendingCuts(b)).toEqual([]);
    await c.calmer(d, y, a);
    accordes(a, d, y);
    const k = cle(a);
    await parRelais(d, b, await inviteThroughRelay(d, relais.adresse, { kind: 'appareil' }));
    // A et Y avaient reçu la clé que B vient de prendre : elle a changé dans le même trait.
    expect([cle(b) === k, radies(b).includes(id(a)), radies(b).includes(id(y))]).toEqual([false, true, true]);
    await c.calmer(b, d);
    accordes(b, d);
    for (const s of [a, y]) expect((await c.sync(s)).standing).toMatchObject({ status: 'removed', by: expect.any(String) });
  });

  it('24. une coupure dont la réponse s’est perdue se reconnaît : rien ne se refait', async () => {
    for (const sait of [true, false]) {
      relais.sachantFermer = sait;
      relais.salons.clear();
      const [a, b, x] = (await c.groupe('a', 'b', 'x')) as [LedgerStore, LedgerStore, LedgerStore];
      radier(a, x);
      const [k, k2] = [gardees(a)[0]!, cle(a)];
      perdre((r) => r.methode === (sait ? 'DELETE' : 'POST') && r.chemin === new URL(roomAt(relais.adresse, k, '').url).pathname);
      expect((await c.sync(a)).cuts).toHaveLength(1);
      parle();
      const r = await c.sync(await rouvrir(a));
      expect([r.cuts, cle(a)]).toEqual([undefined, k2]);
      expect(c.salon(k)!.depots.filter((q) => q.id === c.salon(k)!.latest)).toHaveLength(1);
      await c.sync(b);
      expect(cle(b)).toBe(k2);
    }
  });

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
