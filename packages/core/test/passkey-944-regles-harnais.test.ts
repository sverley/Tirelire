// Harnais d'audit de #944, hors registre, au niveau 2 : les règles de la passkey, ce que chercher montre, et la ligne de commande. Le reste est dans `passkey-944-harnais.test.ts`.
// Tests du codeur retenus par l'auditeur. Secrets, données et clés inventés (D84).
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche.
import { describe, expect, it } from 'vitest';
import { aide } from '../bin/commandes.js';
import { addMember, addPasskey, beginGroup, changeDatasetKey, datasetFileKeys, datasetOpeningKeys, depositsDue, enterByPasskey, groupStanding, groupView, keyAnnouncementText, keyringStatus, LedgerStore, memberList, openSealedFile, readKeyAnnouncement, relayRoomAt, removeMembers, sealFile, setRelayAddress, updateKeyring } from '../src/index.js';
import { awaitingRest } from '../src/depots.js';
import { passkeyIdentity } from '../src/identite.js';
import { handovers } from '../src/radier.js';
import { entrerParRelais, hote, nommer } from './groupe-941-essai.js';
import { direct, entrer, groupe, instance, tout } from './membres-932-essai.js';
import { essai, idPasskey, kinds, neuf, secret, SECRET } from './passkey-944-essai.js';
import { accordes, id, radier } from './radier-923-essai.js';

const e = essai();
const passkey = (s: LedgerStore, n = 1) => passkeyIdentity(secret(n), s.datasetId);

describe('[niveau 2] #944 · la passkey, membre du groupe, et ce que l’instance en dit', () => {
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

  it('2. la passkey n’a ni horloge ni passage, et rien ne reste en suspens à cause d’elle', async () => {
    const [a, b] = await e().groupe('a', 'b');
    const lignes = () => JSON.stringify([a!.rowsNewerThan({}), a!.getKnowledge()]);
    const avant = lignes();
    await e().passkey(a!, b!);
    expect(lignes()).toBe(avant);
    for (const s of [a!, b!]) {
      expect(groupView(s)).toMatchObject({ cuts: [], replies: [] });
      expect(groupView(s).members!.find((m) => m.kind === 'passkey')).not.toHaveProperty('lastSeen');
      expect(depositsDue(s, relayRoomAt(s, e().relais.adresse).url)).toEqual({ rows: 0, request: false });
    }
    // La clé change, tous la suivent, et la passkey n'attend rien.
    changeDatasetKey(b!);
    await e().calmer(b!, a!);
    accordes(a!, b!);
    for (const s of [a!, b!]) expect([groupView(s).cuts, handovers(s), awaitingRest(s)]).toEqual([[], [], false]);
  });

  it('7, 11. rien de changé, rien n’est déposé ; sans relais, rien ne part', async () => {
    const [a] = await e().groupe('a');
    setRelayAddress(a!, '');
    addPasskey(a!, SECRET, 'iCloud');
    const n = e().relais.requetes.length;
    expect(await updateKeyring(a!, SECRET)).toMatchObject({ member: true, upToDate: false });
    expect(e().relais.requetes.length).toBe(n);
    setRelayAddress(a!, e().relais.adresse);
    await updateKeyring(a!, SECRET);
    await updateKeyring(a!, SECRET);
    expect(e().rang(0)!.latest).toBe(1);
  });

  it('7. deux dépôts simultanés se réunissent', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const salon = e().rang(0)!;
    salon.depots = [];
    salon.latest = 0;
    e().relais.salons.clear();
    // Un autre jeu, tenu par un autre appareil, y met son entrée sans avoir lu celle de `a`.
    const autre = await neuf('x');
    autre.setLocal('relay_url', e().relais.adresse);
    beginGroup(autre, { name: 'x' });
    setRelayAddress(autre, e().relais.adresse);
    addPasskey(autre, SECRET, 'iCloud');
    addPasskey(a!, SECRET, 'iCloud');
    await Promise.all([updateKeyring(a!, SECRET), updateKeyring(autre, SECRET)]);
    expect((await e().trouver()).datasets.map((d) => d.dataset).sort()).toEqual([a!.datasetId, autre.datasetId].sort());
    // Les deux restent, au dépôt suivant, dans une même enveloppe.
    changeDatasetKey(a!);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    e().rang(0)!.depots = e().rang(0)!.depots.slice(-1);
    expect((await e().trouver()).datasets).toHaveLength(2);
  });

  it('13. chercher ne dépose rien et ne change rien, et dit de chaque jeu ce qu’il devient', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const n = await neuf('n');
    const [ici, chezN] = [tout(a!), tout(n)];
    const depart = e().relais.requetes.length;
    expect((await e().unSeul([n, a!]))).toMatchObject({ effect: 'member' });
    expect((await e().unSeul([n]))).toMatchObject({ effect: 'join' });
    expect(e().relais.requetes.slice(depart).every((r) => r.methode === 'GET')).toBe(true);
    expect([tout(a!), tout(n)]).toEqual([ici, chezN]);
    expect(await enterByPasskey(a!, SECRET, await e().unSeul([a!]))).toMatchObject({ entered: false, effect: 'member' });
    expect(tout(a!)).toBe(ici);
  });

  it('14. aucun trousseau : jamais déposé, disparu, trop récent ou relais muet ne se confondent pas', async () => {
    const [a] = await e().groupe('a');
    expect((await e().trouver()).status).toBe('none');
    await e().passkey(a!);
    expect((await e().trouver([], secret(2))).status).toBe('none');
    const depot = e().rang(0)!.depots[0]!;
    const { envelope } = depot;
    depot.envelope = { ...(envelope as object), v: 2 };
    expect((await e().trouver())).toMatchObject({ status: 'recent', text: expect.stringContaining('mettez à jour') });
    e().rang(0)!.depots = [];
    expect((await e().trouver()).status).toBe('gone');
    e().relais.avant = () => ({ code: 500 });
    expect((await e().trouver())).toMatchObject({ status: 'unreachable', datasets: [] });
  });

  it('15. le nouveau ouvre un fichier `.tirelire` fermé avec une clé d’avant, et connaît les radiés', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const octets = new TextEncoder().encode('un fichier d’avant');
    const ferme = await sealFile(octets, datasetFileKeys(a!));
    radier(a!, b!);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    const n = await neuf('n');
    await e().entrer(n);
    expect((await openSealedFile(ferme, datasetOpeningKeys(n))).bytes).toEqual(octets);
    expect(memberList(n)!.removed.map((r) => r.id)).toEqual([id(b!)]);
  });

  it('18. la vue du groupe dit qui a fait entrer la passkey, et ceux qu’elle a fait entrer', async () => {
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    const n = await neuf('n');
    await e().entrer(n);
    await e().calmer(a!, n);
    const vue = groupView(a!).members!;
    expect(vue.find((m) => m.kind === 'passkey')).toMatchObject({ name: 'iCloud', enteredBy: { id: id(a!), name: 'a' }, letIn: [{ id: id(n), name: 'n' }] });
    expect(vue.find((m) => m.name === 'n')).toMatchObject({ enteredBy: { id: idPasskey(a!), name: 'iCloud' } });
  });
});

describe('[niveau 2] #944 · la ligne de commande et les passkeys', () => {
  it('18, 19. « groupe » montre la passkey et ceux qu’elle a fait entrer ; « synchroniser » nomme le nouveau et elle', async () => {
    const h = await hote('Ordi', e().relais.adresse);
    const n = await nommer('Tablette');
    await entrerParRelais(h, n);
    await h.parLeCoeur((s) => addPasskey(s, SECRET, 'iCloud'));
    const s = await h.ouvrir();
    await updateKeyring(s, SECRET);
    h.poser(s);
    s.close();
    await h.synchro();
    const tel: LedgerStore = await neuf('tel');
    expect(await e().entrer(tel, 'Téléphone')).toMatchObject({ entered: true, complete: true });

    const { arrived } = await h.synchro();
    expect(arrived).toEqual([{ id: expect.any(String), name: 'Téléphone', kind: 'appareil', enteredBy: { id: h.id('iCloud'), name: 'iCloud' } }]);
    const { members } = await h.bien('groupe');
    const passkey = members.find((m: any) => m.kind === 'passkey');
    expect(passkey).toMatchObject({ name: 'iCloud', enteredBy: { name: 'Ordi' }, lastSeen: null, letIn: [{ id: h.id('Téléphone'), name: 'Téléphone' }] });
    expect(passkey.lastSeenText).toMatch(/ne se synchronise pas/);
    expect(members.find((m: any) => m.name === 'Téléphone')).toMatchObject({ enteredBy: { name: 'iCloud' } });
    expect(members.find((m: any) => m.name === 'Téléphone')).not.toHaveProperty('letIn');

    // Radier un appareil : il pourrait rentrer par elle.
    const parAppareil = await h.bien('radier', '--membres', h.id('Tablette'));
    expect(parAppareil).toMatchObject({ passkeys: [{ id: h.id('iCloud'), name: 'iCloud' }], text: expect.stringMatching(/S’il porte une passkey du groupe, il peut rentrer par elle : « iCloud »/) });
    const lesDeux = await h.bien('radier', '--membres', `${h.id('Tablette')},${h.id('iCloud')}`);
    expect(lesDeux).not.toHaveProperty('passkeys');
    expect(lesDeux['text']).not.toMatch(/peut rentrer/);
    // Radier la passkey : ce qui ne la concerne pas ne se dit pas.
    const id = h.id('iCloud');
    const parPasskey = await h.bien('radier', '--membres', id);
    expect(parPasskey).toMatchObject({ removes: [{ name: 'iCloud', kind: 'passkey' }], enteredThrough: [{ name: 'Téléphone' }] });
    expect(parPasskey['text']).toMatch(/La clé change.*Téléphone/);
    expect(parPasskey['text']).not.toMatch(/déposé au relais|données qu’il a déjà reçues|se synchronise encore/);
    expect((await h.fait('radier', '--membres', id))['text']).toMatch(/« iCloud » : radiée\. La clé a changé/);
    await h.synchro();
    await n.synchro();
    expect(n.cle()).toBe(h.cle());
    expect((await n.bien('groupe'))['members'].map((m: any) => m.name).sort()).toEqual(['Ordi', 'Tablette', 'Téléphone']);
  }, 30_000);

  it('17, 19. aucune commande ne demande une passkey, ni ne nomme le trousseau', () => {
    expect(aide()).not.toMatch(/--passkey|--secret|trousseau/i);
  });
});
