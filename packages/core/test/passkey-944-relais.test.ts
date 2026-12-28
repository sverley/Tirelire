/**
 * Entrer par une passkey, par un relais (#944) : ce que chacun apprend, ce qui se refuse, et ce que devient le trousseau. Chaque test dit la phrase du « Fait quand » qu'il
 * vérifie. Données et clés inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { addPasskey, beginGroup, changeDatasetKey, datasetFileKeys, datasetOpeningKeys, depositsDue, enterByPasskey, groupStanding, groupView, instanceIdentity, memberList, openSealedFile, relayRoomAt, removeMembers, sealFile, setRelayAddress, syncGroup, updateKeyring } from '../src/index.js';
import { roomOfKey } from '../src/enveloppe.js';
import { handovers } from '../src/radier.js';
import { awaitingRest } from '../src/depots.js';
import { accordes, cle, ecrire, entres, id, noms, radier } from './radier-923-essai.js';
import { restaurer, tout } from './membres-932-essai.js';
import { essai, idPasskey, JOUR, kinds, neuf, secret, SECRET } from './passkey-944-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { keyringRoom } from '../src/trousseau.js';

const e = essai();

describe('[niveau 4] #944 · entrer par une passkey, par un relais', () => {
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
    const { beginGroup } = await import('../src/index.js');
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

  it('8, 16, 17. le relais ne voit du trousseau qu’un salon et une enveloppe ; aucun secret ne se garde ni ne part', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const n = await neuf('n');
    await e().entrer(n);
    const depot = e().rang(0)!.depots[0]!;
    expect(Object.keys(depot.envelope as object).sort()).toEqual(['blob', 'format', 'iv', 'v']);
    expect([a!.siteId, b!.siteId, n.siteId]).not.toContain(depot.site);
    const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64url');
    const { deriver, TAILLE_CLE } = await import('../src/chiffrement.js');
    const secrets = [SECRET, deriver(SECRET, 'tirelire/trousseau/chiffrement/v1', TAILLE_CLE), deriver(SECRET, `tirelire/trousseau/identite/v1\n${a!.datasetId}`, TAILLE_CLE)].flatMap((s) => [b64(s), Buffer.from(s).toString('hex'), Buffer.from(s).toString('base64')]);
    const vus = [a!, b!, n].map((s) => JSON.stringify(s.instanceState())).join() + JSON.stringify(e().relais.requetes);
    for (const s of secrets) expect(vus.includes(s)).toBe(false);
  });

  it('9. sans le secret, un appareil redépose le trousseau disparu, ou de plus de 30 jours, et rien avant', async () => {
    let t = Date.now();
    const [a] = await e().groupe('a');
    await e().passkey(a!);
    Object.defineProperty(a!, 'now', { value: () => t });
    await e().syncer(a!);
    expect(e().rang(0)!.latest).toBe(1);
    const [premier] = e().rang(0)!.depots;
    t += 31 * JOUR;
    await e().syncer(a!);
    expect(e().rang(0)!.depots.map((d) => d.envelope)).toEqual([premier!.envelope, premier!.envelope]);
    e().rang(0)!.depots = [];
    await e().syncer(a!);
    expect(e().rang(0)!.depots.map((d) => d.envelope)).toEqual([premier!.envelope]);
    e().relais.salons.delete([...e().relais.salons].find(([, s]) => s === e().rang(0))![0]);
    await e().syncer(a!);
    expect((await e().unSeul()).effect).toBe('join');
  });

  it('10. la clé changée sans la passkey, un nouveau suit les annonces ; expirées, il le dit et n’entre pas', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const cles = [cle(a!)];
    for (const s of [a!, b!]) {
      changeDatasetKey(s);
      await e().calmer(a!, b!);
      cles.push(cle(a!));
    }
    const n = await neuf('n');
    expect(await e().entrer(n)).toMatchObject({ entered: true, complete: true });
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
      const { findByPasskey } = await import('../src/index.js');
      expect((await findByPasskey(SECRET, autre.adresse, [])).datasets).toMatchObject([{ effect: 'join', empty: true }]);
    } finally {
      await autre.arreter();
    }
  });

  it('12. un appareil radié, le trousseau change de rang ; ce que le radié fait de l’ancien ne fausse rien', async () => {
    const [a, b] = await e().groupe('a', 'b');
    await e().passkey(a!, b!);
    const vieux = structuredClone(e().rang(0)!.depots[0]!.envelope);
    radier(a!, b!);
    await e().syncer(a!);
    await updateKeyring(a!, SECRET);
    expect(e().rang(0)!.ferme).toBe(true);
    expect(e().rang(1)!.depots).toHaveLength(1);
    expect((await e().unSeul()).effect).toBe('join');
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
});
