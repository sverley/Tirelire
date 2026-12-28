// Harnais d'audit de #944 : niveau 0, cité en entier par le registre (I7 et I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, au niveau 2 : `passkey-944-regles-harnais.test.ts` ; le document : `passkey-944-document-harnais.test.ts`.
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche. Un vrai relais local ; secrets, données et clés inventés (D84).
import { describe, expect, it, vi } from 'vitest';
import { addPasskey, beginGroup, changeDatasetKey, createEntryAnswer, enterByPasskey, enterDirect, findByPasskey, groupStanding, inviteToGroup, keyAnnouncementText, keyringStatus, makeBundleFile, memberList, memoryTransportPair, readEntryAnswer, readEntryInvitation, readKeyAnnouncement, receiveBundleFile, removeMembers, requestEntry, setRelayAddress, syncGroup, updateKeyring, welcomeDirect, type LedgerStore } from '../src/index.js';
import { chiffrer, compresser, deriver, TAILLE_CLE } from '../src/chiffrement.js';
import { roomOfKey, sealSigned } from '../src/enveloppe.js';
import { instanceIdentity, passkeyIdentity, signer } from '../src/identite.js';
import { entryByPasskey, mergeMemberLists, replaceMembers, trustedSignKey, type Member } from '../src/membres.js';
import { header } from '../src/sync.js';
import { keyringRoom } from '../src/trousseau.js';
import { JEU } from './jeu-d-essai.js';
import { direct, groupe, instance, restaurer, tout } from './membres-932-essai.js';
import { essai, idPasskey, JOUR, kinds, neuf, secret, SECRET } from './passkey-944-essai.js';
import { accordes, cle, ecrire, entrer, entres, id, noms, radier } from './radier-923-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';

// Plusieurs appareils, chaque dépôt signé et chiffré : sur une machine chargée, cinq secondes n'y suffisent pas.
vi.setConfig({ testTimeout: 60_000 });

const e = essai();
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64url');
const CHIFFREMENT = 'tirelire/trousseau/chiffrement/v1';

// ── Les corps qu'un témoin rouge casse ────────────────────────────────────────────────────────

async function rienNeSort(casse = false) {
  const [a, b] = await e().groupe('a', 'b');
  await e().passkey(a!, b!);
  const n = await neuf('n');
  await e().entrer(n);
  radier(a!, b!);
  await e().calmer(a!, n);
  if (casse) a!.setLocal('x', b64(SECRET));
  // Rien ne relie ce salon à celui d'un jeu : ni clé, ni `kid`, ni pseudonyme commun.
  const { envelope } = e().rang(0)!.depots[0]!;
  expect(Object.keys(envelope as object).sort()).toEqual(['blob', 'format', 'iv', 'v']);
  const sites = (trousseau: boolean) => new Set(e().relais.requetes.filter((r) => (r.chemin.includes(keyringRoom(SECRET, 0)) || r.chemin.includes(keyringRoom(SECRET, 1))) === trousseau).map((r) => r.corps?.site ?? new URL(r.chemin, 'http://x').searchParams.get('site')));
  expect([...sites(true)].filter((s) => sites(false).has(s))).toEqual([]);
  // Le secret et tout ce qui en dérive de privé, dans chaque écriture.
  const jeu = deriver(SECRET, `tirelire/trousseau/identite/v1\n${a!.datasetId}`, TAILLE_CLE);
  const secrets = [SECRET, deriver(SECRET, CHIFFREMENT, TAILLE_CLE), jeu, deriver(jeu, 'tirelire/signature/v1', TAILLE_CLE), deriver(jeu, 'tirelire/reception/v1', TAILLE_CLE)].flatMap((s) => (['base64url', 'hex', 'base64'] as const).map((f) => Buffer.from(s).toString(f)));
  const erreurs = await Promise.all([() => addPasskey(b!, SECRET.slice(1), 'x'), () => updateKeyring(a!, SECRET.slice(1)), () => findByPasskey(SECRET, 'http://ailleurs.example'), () => enterByPasskey(n, SECRET, {} as never)].map(async (f) => f()).map((p) => p.then(() => expect.unreachable(), (x: Error) => `${x.message}${x.stack}`)));
  const vus = [...[a!, b!, n].flatMap((s) => [JSON.stringify(s.instanceState()), JSON.stringify(e().statut(s)), Buffer.from(s.export()).toString('latin1')]), JSON.stringify(e().relais.requetes), JSON.stringify(await e().trouver()), (await makeBundleFile(a!)).text, ...erreurs].join('\n');
  for (const s of secrets) expect(vus.includes(s)).toBe(false);
  // Ce que l'appareil garde ne nomme pas le rang suivant.
  expect(JSON.stringify(a!.instanceState())).not.toContain(keyringRoom(SECRET, 1));
}

async function clesSuivies(casse = false) {
  const [a, b] = await e().groupe('a', 'b');
  await e().passkey(a!, b!);
  const cles = [cle(a!)];
  for (const s of [a!, b!]) {
    changeDatasetKey(s);
    await e().calmer(a!, b!);
    cles.push(cle(a!));
  }
  if (casse) e().salon(cles[0]!)!.depots = [];
  const n = await neuf('n');
  // Le relais lui refuse le trousseau : sinon, il y mettrait la clé d'aujourd'hui, et `m` n'aurait plus d'annonce à suivre.
  e().relais.avant = (r) => (r.methode === 'POST' && r.chemin.includes(keyringRoom(SECRET, 0)) ? { code: 503 } : undefined);
  expect(await e().entrer(n)).toMatchObject({ entered: true, complete: true });
  delete e().relais.avant;
  expect(e().statut(n)).toMatchObject({ member: true, upToDate: false, waiting: ['never'] });
  expect(cle(n)).toBe(cles[2]);
  await e().calmer(a!, b!, n);
  accordes(a!, b!, n);
  expect(e().statut(a!)).toMatchObject({ upToDate: false, waiting: ['key'], until: expect.any(String) });
  e().salon(cles[0]!)!.depots = [];
  const m = await neuf('m');
  const avant = tout(m);
  expect(await e().entrer(m)).toMatchObject({ entered: false, effect: 'refused', reason: 'closed', text: expect.stringContaining('approuver') });
  expect(tout(m)).toBe(avant);
  await updateKeyring(a!, SECRET);
  expect(e().statut(a!)).toMatchObject({ upToDate: true, waiting: [] });
  expect((await e().unSeul()).effect).toBe('join');
}

async function gardeVivant(casse = false) {
  let t = Date.now();
  const [a] = await e().groupe('a');
  await e().passkey(a!);
  Object.defineProperty(a!, 'now', { value: () => t });
  await e().syncer(a!);
  expect(e().rang(0)!.latest).toBe(1);
  const [premier] = e().rang(0)!.depots;
  t += 29 * JOUR;
  await e().syncer(a!);
  expect(e().rang(0)!.latest).toBe(1);
  t += 2 * JOUR;
  if (casse) a!.setLocal('passkey_keyrings', undefined);
  await e().syncer(a!);
  expect(e().rang(0)!.depots.map((d) => d.envelope)).toEqual([premier!.envelope, premier!.envelope]);
  e().rang(0)!.depots = [];
  await e().syncer(a!);
  expect(e().rang(0)!.depots.map((d) => d.envelope)).toEqual([premier!.envelope]);
  e().relais.salons.delete([...e().relais.salons].find(([, s]) => s === e().rang(0))![0]);
  await e().syncer(a!);
  expect((await e().unSeul()).effect).toBe('join');
}

// ── La passkey, sans relais ───────────────────────────────────────────────────────────────────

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

describe('[niveau 0] #944 · I8 · entré par la passkey, un appareil a tout, et tous le reconnaissent', () => {
  it('3, 4, 13. un appareil neuf entre comme « appareil » par la passkey, et les autres le reconnaissent sans geste', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const n = await neuf('n');
    const trouve = await e().unSeul([n]);
    expect(trouve).toMatchObject({ effect: 'join', dataset: a!.datasetId, lastDeposit: expect.stringMatching(/^\d{4}-/) });
    const r = await enterByPasskey(n, SECRET, trouve, { name: 'neuf' });
    expect(r).toMatchObject({ entered: true, effect: 'join', complete: true, toApproveAgain: [] });
    expect(noms(n)).toEqual(['de a', 'de b']);
    ecrire(n, 'de n');
    await e().syncer(n);
    const lu = await syncGroup(b!, e().relais.adresse);
    expect(lu.arrived).toEqual([{ id: id(n), name: 'neuf', kind: 'appareil', enteredBy: { id: idPasskey(a!), name: 'iCloud' } }]);
    await e().calmer(a!, b!, n);
    accordes(a!, b!, n);
    expect(kinds(a!)).toEqual({ a: 'appareil', b: 'appareil', iCloud: 'passkey', neuf: 'appareil' });
    expect(noms(a!)).toEqual(['de a', 'de b', 'de n']);
  });

  it('4. qui ne connaît pas encore la passkey le passe comme un auteur inconnu, puis retrouve tout', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!);
    const salon = e().salon(cle(a!))!;
    const { latest } = salon;
    const n = await neuf('n');
    await e().entrer(n);
    ecrire(n, 'de n');
    // La liste de `a` n'est jamais arrivée à `b` : ses dépôts et celui du nouveau en portent une.
    salon.depots = salon.depots.filter((d) => d.id > latest);
    let inconnus = 0;
    await syncGroup(b!, e().relais.adresse, { received: (l) => void (inconnus += l.unknownAuthors ?? 0) });
    expect(inconnus).toBeGreaterThan(0);
    expect(entres(b!)).toEqual(['a', 'b']);
    await e().calmer(a!, b!, n);
    accordes(a!, b!, n);
    expect(entres(b!)).toEqual(['a', 'b', 'iCloud', 'n']);
  });

  it('5. l’appareil entré vaut les autres : il radie, change la clé, et ceux qui restent le suivent', async () => {
    const [a, b, c] = await e().groupe('a', 'b', 'c');
    await e().passkey(a!, b!, c!);
    const n = await neuf('n');
    await e().entrer(n);
    radier(n, c!);
    await e().calmer(n, a!, b!);
    changeDatasetKey(n);
    await e().calmer(n, a!, b!);
    accordes(a!, b!, n);
    expect(entres(a!)).toEqual(['a', 'b', 'iCloud', 'n']);
    await e().syncer(c!);
    expect(groupStanding(c!)?.status).toBe('removed');
  });

  it('5. un absent de plusieurs changements de clé, faits par des entrants qu’il n’a jamais lus, suit', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const [n, m] = [await neuf('n'), await neuf('m')];
    await e().entrer(n);
    changeDatasetKey(n);
    await e().calmer(n, a!);
    await e().entrer(m);
    changeDatasetKey(m);
    await e().calmer(m, n, a!);
    await e().calmer(b!, a!, n, m);
    accordes(a!, b!, n, m);
  });

  it('6. une passkey radiée laisse dans le groupe ceux qu’elle y a fait entrer, et n’en fait plus entrer', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const n = await neuf('n');
    await e().entrer(n);
    await e().calmer(a!, b!, n);
    const trouve = await e().unSeul();
    removeMembers(a!, [idPasskey(a!)]);
    await e().calmer(a!, b!, n);
    accordes(a!, b!, n);
    expect(entres(n)).toEqual(['a', 'b', 'n']);
    expect(await e().trouver()).toMatchObject({ status: 'found', datasets: [{ effect: 'refused', reason: 'removed' }] });
    const m = await neuf('m');
    const avant = tout(m);
    expect(await enterByPasskey(m, SECRET, trouve)).toMatchObject({ entered: false, effect: 'refused', reason: 'removed' });
    expect(tout(m)).toBe(avant);
    expect(() => addPasskey(a!, SECRET, 'encore')).toThrow(/radiée/);
  });

  it('6. un appareil entré au moment où la passkey se radie se rend par son nom à approuver, et n’a pas la clé qui suit', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    removeMembers(a!, [idPasskey(a!)]);
    const n = await neuf('n');
    await e().entrer(n, 'le nouveau');
    const lu = await e().syncer(a!);
    expect(lu.toApproveAgain).toEqual(['le nouveau']);
    expect(entres(a!)).toEqual(['a', 'b']);
    await e().syncer(n);
    expect(cle(n)).not.toBe(cle(a!));
    expect(groupStanding(n)?.status).toBe('approve');
  });

  it('10. la clé changée sans la passkey, un nouveau suit les annonces ; expirées, il le dit et n’entre pas', () => clesSuivies());
  it.fails('témoin rouge · une annonce effacée avant que le nouveau la suive', () => clesSuivies(true));

  it('7, 10. le nouveau, entré en suivant l’annonce, met la clé d’aujourd’hui au trousseau : l’annonce expirée, un autre entre encore', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const avant = cle(a!);
    changeDatasetKey(a!);
    await e().syncer(a!);
    await e().entrer(await neuf('n'));
    e().salon(avant)!.depots = [];
    const m = await neuf('m');
    expect(await e().entrer(m)).toMatchObject({ entered: true, complete: true });
    expect(cle(m)).toBe(cle(a!));
  });

  it('10. une annonce qui ignore la passkey : qui l’avait fait entrer lui remet la clé, et le nouveau la lit là', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!);
    // `b` change la clé et coupe sans avoir lu la passkey, que nul message n'a encore portée.
    changeDatasetKey(b!);
    await e().syncer(b!);
    expect(kinds(b!)).not.toHaveProperty('iCloud');
    await e().syncer(a!);
    const n = await neuf('n');
    expect(await e().entrer(n)).toMatchObject({ entered: true, complete: true });
    await e().calmer(a!, b!, n);
    accordes(a!, b!, n);
    expect(entres(b!)).toEqual(['a', 'b', 'iCloud', 'n']);
  });

  it('6, 10. entré pendant que la clé change, avant que l’ancien salon soit coupé, il a la clé qui suit, et rien ne se perd', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    changeDatasetKey(a!);
    const n = await neuf('n');
    await e().entrer(n);
    ecrire(n, 'de n');
    await e().syncer(n);
    expect((await e().syncer(a!)).toApproveAgain ?? []).toEqual([]);
    await e().calmer(b!, n, a!);
    accordes(a!, b!, n);
    expect(noms(b!)).toContain('de n');
  });

  it('10. le jeu passé à un autre relais, la passkey y fait entrer dès que son secret est redonné', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const autre = await new RelaisDEssai().demarrer();
    try {
      setRelayAddress(a!, autre.adresse);
      expect(e().statut(a!)).toMatchObject({ upToDate: false, waiting: ['relay'] });
      await updateKeyring(a!, SECRET);
      expect(e().statut(a!)).toMatchObject({ upToDate: true });
      expect((await findByPasskey(SECRET, autre.adresse, [])).datasets).toMatchObject([{ effect: 'join', empty: true }]);
    } finally {
      await autre.arreter();
    }
  });

  it('13. la clé change entre chercher et entrer : le nouveau suit ; une réponse perdue se reprend sans doublon', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const n = await neuf('n');
    const trouve = await e().unSeul([n]);
    let fait = false;
    e().relais.avant = async (r) => {
      if (fait || r.methode !== 'POST') return;
      fait = true;
      // La clé change, et l'ancien salon se ferme, juste avant le premier dépôt du nouveau.
      changeDatasetKey(a!);
      await e().syncer(a!);
    };
    expect(await enterByPasskey(n, SECRET, trouve, { name: 'n' })).toMatchObject({ entered: true, complete: true });
    expect(cle(n)).toBe(cle(a!));
    const m = await neuf('m');
    let perdue = false;
    e().relais.avant = async (r) => {
      if (perdue || r.methode !== 'POST') return;
      perdue = true;
      await fetch(e().relais.adresse + r.chemin, { method: 'POST', body: JSON.stringify(r.corps) });
      return { code: 503 };
    };
    await expect(e().entrer(m)).rejects.toThrow();
    expect(memberList(m)).toBeUndefined();
    delete e().relais.avant;
    expect(await e().entrer(m)).toMatchObject({ entered: true, complete: true });
    await e().calmer(a!, n, m);
    accordes(a!, n, m);
    expect(entres(a!)).toEqual(['a', 'iCloud', 'm', 'n']);
  });

  it('13. un radié qui porte la passkey rentre sous une identité neuve, avec ce qu’il a écrit', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const avant = id(b!);
    radier(a!, b!);
    await e().syncer(a!);
    await e().syncer(b!);
    ecrire(b!, 'après');
    expect((await e().unSeul([b!])).effect).toBe('return');
    expect(await e().entrer(b!)).toMatchObject({ entered: true, effect: 'return', complete: true });
    expect(id(b!)).not.toBe(avant);
    await e().calmer(a!, b!);
    accordes(a!, b!);
    expect(noms(a!)).toContain('après');
  });

  it('13. le relais n’a plus tout : il entre, demande le reste, et dit qu’un autre appareil doit s’ouvrir', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    e().salon(cle(a!))!.depots = [];
    const n = await neuf('n');
    expect(await e().unSeul([n])).toMatchObject({ effect: 'join', empty: true });
    expect(await e().entrer(n)).toMatchObject({ entered: true, complete: false, text: expect.stringContaining('un autre appareil') });
    await e().calmer(a!, n);
    accordes(a!, n);
  });

  it('13. interrompue à chaque requête, l’entrée se reprend sans doublon ; un salon fermé ne change rien', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const n = await neuf('n');
    for (let coupe = 1; ; coupe++) {
      const trouve = await e().unSeul([n]);
      let k = 0;
      e().relais.avant = () => (++k >= coupe ? { code: 503 } : undefined);
      const r = await enterByPasskey(n, SECRET, trouve, { name: 'n' }).catch(() => undefined);
      delete e().relais.avant;
      if (r?.complete) break;
      expect(coupe).toBeLessThan(30);
    }
    await e().calmer(a!, n);
    accordes(a!, n);
    expect(entres(a!)).toEqual(['a', 'iCloud', 'n']);

    const m = await neuf('m');
    const trouve = await e().unSeul([m]);
    const avant = tout(m);
    e().salon(cle(a!))!.ferme = true;
    expect(await enterByPasskey(m, SECRET, trouve)).toMatchObject({ entered: false, effect: 'refused', reason: 'closed' });
    expect(tout(m)).toBe(avant);
  });

  it('13. des données restaurées, tenues hors du groupe, y rentrent avec ce qu’elles portent', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const copie = await neuf('c');
    const r = await restaurer(copie, a!.export(), 'c');
    ecrire(r, 'de la copie');
    expect((await e().unSeul([r])).effect).toBe('return');
    expect(await e().entrer(r)).toMatchObject({ entered: true, effect: 'return' });
    await e().calmer(a!, r);
    accordes(a!, r);
    expect(noms(a!)).toContain('de la copie');
    expect(instanceIdentity(r).id).not.toBe(id(a!));
    expect(e().relais.salons.has(`/r/${roomOfKey(cle(a!))}`)).toBe(true);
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
});

describe('[niveau 0] #944 · I7 · le trousseau ne se lit ni ne se fait sans le secret, et aucun secret ne sort', () => {
  it('8, 16, 17. le relais ne voit du trousseau qu’un salon et une enveloppe ; aucun secret ne se garde, ne part ni ne se dit', () => rienNeSort());
  it.fails('témoin rouge · le secret de la passkey gardé à côté du fichier', () => rienNeSort(true));

  it('8. sans le secret, aucun trousseau ne se fait ni ne se change : ce qu’on en dépose est écarté', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const vrai = e().rang(0)!.depots[0]!.envelope as { format: string; v: number; iv: string; blob: string };
    // Tout ce qu'a un appareil, ou une autre passkey, ne ferme pas ce trousseau.
    const enc = new TextEncoder();
    const faux = async (k: Uint8Array, autour: string) => {
      const { iv, blob } = await chiffrer(k, enc.encode(autour), await compresser(enc.encode(JSON.stringify({ jeux: [{ dataset: a!.datasetId, key: Buffer.alloc(32, 7).toString('base64url'), appareils: memberList(a!), keys: [], replaced: [], at: Date.now() + JOUR }] }))));
      return { format: 'tirelire-trousseau', v: 1, iv: b64(iv), blob: b64(blob) };
    };
    const poser = (envelope: unknown) => e().rang(0)!.depots.push({ id: ++e().rang(0)!.latest, site: 'x', envelope });
    poser(await faux(Buffer.from(cle(a!), 'base64url'), 'tirelire-trousseau\n1\n0'));
    poser(await faux(deriver(secret(2), CHIFFREMENT, TAILLE_CLE), 'tirelire-trousseau\n1\n0'));
    // Fermé par la bonne clé, mais pour un autre rang : un trousseau ne se déplace pas.
    poser(await faux(deriver(SECRET, CHIFFREMENT, TAILLE_CLE), 'tirelire-trousseau\n1\n1'));
    poser({ ...vrai, blob: `${vrai.blob.slice(0, -4)}AAAA` });
    const n = await neuf('n');
    expect(await e().entrer(n)).toMatchObject({ entered: true, complete: true });
    expect(cle(n)).toBe(cle(a!));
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
});

describe('[niveau 0] #944 · I8 · le trousseau reste vivant sans le secret, et un radié ne le fausse ni ne l’arrête', () => {
  it('9. sans le secret, un appareil redépose le trousseau disparu, ou de plus de 30 jours, et rien avant', () => gardeVivant());
  it.fails('témoin rouge · un appareil qui oublie le trousseau', () => gardeVivant(true));

  it('7, 9, 11. le nouveau tient à son tour le trousseau de la passkey qu’on vient de lui donner : seul ensuite, il le garde vivant', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const n = await neuf('n');
    await e().entrer(n);
    expect(keyringStatus(n)).toMatchObject({ passkey: idPasskey(a!), member: true, upToDate: true, waiting: [] });
    // L'autre appareil est perdu ; ce qu'il avait déposé expire.
    e().rang(0)!.depots = [];
    await e().syncer(n);
    expect((await e().unSeul()).effect).toBe('join');
  });

  it('9, 11, 12. le relais a tout perdu alors que le trousseau a changé de rang : l’appareil dit que la passkey est attendue, et la donner le rend lisible', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    radier(a!, b!);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    e().relais.salons.clear();
    await e().syncer(a!);
    // Le rang 0 n'a plus rien : la lecture s'arrête avant le rang 1, où l'appareil vient de redéposer.
    expect((await e().trouver()).status).toBe('none');
    expect.soft(e().statut(a!)).toMatchObject({ upToDate: false, waiting: ['room'] });
    await updateKeyring(a!, SECRET);
    expect((await e().unSeul()).effect).toBe('join');
    expect(e().statut(a!)).toMatchObject({ upToDate: true, waiting: [] });
  });

  it('12. deux appareils qui changent de rang en même temps n’en font qu’un, et rien ne s’y perd', async () => {
    const [a, b, c] = await e().groupe('a', 'b', 'c');
    await e().passkey(a!, b!, c!);
    await updateKeyring(c!, SECRET);
    radier(a!, b!);
    await e().calmer(a!, c!);
    await Promise.all([updateKeyring(a!, SECRET), updateKeyring(c!, SECRET)]);
    expect([e().rang(0)!.ferme, e().rang(2)]).toEqual([true, undefined]);
    for (const s of [a!, c!]) expect(await updateKeyring(s, SECRET)).toMatchObject({ upToDate: true });
    expect((await e().unSeul()).effect).toBe('join');
  });

  it('12. un appareil radié, le trousseau change de rang ; ce que le radié fait de l’ancien ne fausse rien', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    await updateKeyring(b!, SECRET);
    expect(b!.getLocal('passkey_keyrings')).toContain(keyringRoom(SECRET, 0));
    const vieux = structuredClone(e().rang(0)!.depots[0]!.envelope);
    radier(a!, b!);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    expect(e().rang(0)!.ferme).toBe(true);
    expect(e().rang(1)!.depots).toHaveLength(1);
    expect((await e().unSeul()).effect).toBe('join');
    // Ce que tient le radié ne nomme pas le nouveau rang.
    await e().syncer(b!);
    expect(JSON.stringify(b!.instanceState())).not.toContain(keyringRoom(SECRET, 1));
    // Le radié efface, remplit et redépose un ancien, à un relais qui le laisserait faire.
    const salon = e().rang(0)!;
    salon.ferme = false;
    salon.depots = [{ id: ++salon.latest, site: 'b', envelope: vieux }, { id: ++salon.latest, site: 'b', envelope: { x: 1 } }];
    expect((await e().unSeul()).effect).toBe('join');
    const n = await neuf('n');
    expect(await e().entrer(n)).toMatchObject({ entered: true, complete: true });
    expect(cle(n)).toBe(cle(a!));
    await updateKeyring(a!, SECRET);
    expect(e().rang(2)).toBeUndefined();
  });

  it('12. le radié ferme le salon : l’appareil le dit, et le secret redonné passe au rang suivant', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const salon = e().rang(0)!;
    salon.depots = [];
    salon.ferme = true;
    expect(await e().trouver()).toMatchObject({ status: 'gone' });
    await e().syncer(a!);
    expect(e().statut(a!).waiting).toContain('room');
    await updateKeyring(a!, SECRET);
    expect(e().statut(a!)).toMatchObject({ upToDate: true });
    expect((await e().unSeul()).effect).toBe('join');
  });

  it('12. interrompu à chaque requête, un changement de rang laisse un trousseau qui s’ouvre, et se reprend', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    radier(a!, b!);
    await e().syncer(a!);
    for (let coupe = 1; ; coupe++) {
      let n = 0;
      e().relais.avant = () => (++n >= coupe ? { code: 503 } : undefined);
      const fini = await updateKeyring(a!, SECRET).then(() => true, () => false);
      delete e().relais.avant;
      expect((await e().unSeul()).effect, `coupé à la requête ${coupe}`).toBe('join');
      if (fini) break;
      expect(coupe).toBeLessThan(30);
    }
    expect(e().rang(0)!.ferme).toBe(true);
  });

  it('12. la passkey radiée, son trousseau ne dit plus ce jeu', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    removeMembers(a!, [idPasskey(a!)]);
    expect(e().statut(a!)).toMatchObject({ member: false, upToDate: false, waiting: ['passkey'] });
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    expect(e().statut(a!)).toMatchObject({ member: false, waiting: [] });
    expect(await e().trouver()).toMatchObject({ status: 'gone' });
  });

  it('10, 12. à un relais neuf, un trousseau du rang 1 se lit, les rangs d’avant fermés ; plein, le dernier rang se quitte', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    radier(a!, b!);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    e().relais.salons.clear();
    await updateKeyring(a!, SECRET);
    expect([e().rang(0)!.ferme, e().rang(1)!.depots.length]).toEqual([true, 1]);
    expect((await e().unSeul()).effect).toBe('join');
    changeDatasetKey(a!);
    await e().syncer(a!);
    const plein = `/r/${keyringRoom(SECRET, 1)}`;
    e().relais.avant = (r) => (r.methode === 'POST' && r.chemin === plein ? { code: 507 } : undefined);
    expect(await updateKeyring(a!, SECRET)).toMatchObject({ upToDate: true });
    delete e().relais.avant;
    expect([e().rang(1)!.ferme, e().rang(2)!.depots.length]).toEqual([true, 1]);
    expect((await e().unSeul()).effect).toBe('join');
  });

  it('6, 12. radiée d’un jeu, la passkey fait encore entrer dans l’autre', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const x = await neuf('x');
    beginGroup(x, { name: 'x' });
    setRelayAddress(x, e().relais.adresse);
    addPasskey(x, SECRET, 'iCloud');
    await e().syncer(x);
    await updateKeyring(x, SECRET);
    removeMembers(a!, [idPasskey(a!)]);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    expect((await e().trouver()).datasets).toMatchObject([{ dataset: x.datasetId, effect: 'join' }]);
    await e().syncer(x);
    await updateKeyring(x, SECRET);
    expect(e().statut(x)).toMatchObject({ upToDate: true });
    expect((await e().trouver()).datasets).toMatchObject([{ dataset: x.datasetId, effect: 'join' }]);
  });
});
