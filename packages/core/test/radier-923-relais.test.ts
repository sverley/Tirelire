/**
 * Tests du codeur de #923, par un vrai relais local. Le nom de chaque test commence par les points du « Fait quand » qu'il vérifie. Données et clés inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addMember, changeDatasetKey, currentInvitation, depositsDue, enteredThroughMembers, eraseRelayDeposits, groupStanding, instanceIdentity, inviteThroughRelay, LedgerStore, makeBundleFile, memberList, needsNewInvitation, pendingCuts, pursueEntryThroughRelay, readEntryInvitation, receiveBundleFile, relayRoomAt, relaySync, removeMembers, requestEntry, serveEntryThroughRelay } from '../src/index.js';
import { openSigned, roomAt, sealMessage } from '../src/enveloppe.js';
import { approuver, parRelais, restaurer, vierge } from './entree-933-essai.js';
import { accordes, Cercle, cle, ecrire, entrer, entres, gardees, id, instance, lignes, noms, radier, radies, rouvrir } from './radier-923-essai.js';
import { RelaisDEssai, type Requete } from './relais-d-essai.js';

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

describe('[niveau 4] #923 · radier et couper, au relais', () => {
  it('2, 3, 5. qui radie, qui se radie, et ceux qu’il avait fait entrer', async () => {
    const [a, b, x, z] = (await c.groupe('a', 'b', 'x', 'z*')) as [LedgerStore, LedgerStore, LedgerStore, LedgerStore];
    const y = await instance('y');
    entrer(x, y);
    const w = await instance('w');
    entrer(y, w, 'assistant');
    ecrire(y, 'de y');
    await c.calmer(y, x, a);
    expect(enteredThroughMembers(a, [id(x)]).map((m) => m.name).sort()).toEqual(['w', 'y']);
    const avant = JSON.stringify(a.instanceState());
    for (const mauvais of [[id(a)], [id(await instance('q'))], [id(x), 'rien']]) expect(() => removeMembers(a, mauvais)).toThrow(/Rien n’a changé/);
    expect(JSON.stringify(a.instanceState())).toBe(avant);
    expect(() => removeMembers(z, [id(b)])).toThrow(/appareil de confiance/);
    expect(() => changeDatasetKey(z)).toThrow(/appareil de confiance/);
    const donnees = [a.datasetId, id(a), a.siteId, JSON.stringify(lignes(a))];
    const k = cle(a);
    const r = removeMembers(a, [id(x), id(y), id(x)]);
    expect(r.removed.map((m) => m.name)).toEqual(['x', 'y']);
    expect([a.datasetId, id(a), a.siteId, JSON.stringify(lignes(a))]).toEqual(donnees);
    expect(gardees(a)).toEqual([k]);
    // De proche en proche, à travers un radié ; et radier un radié est sans effet.
    expect(enteredThroughMembers(a, [id(x)]).map((m) => m.name)).toEqual(['w']);
    const neuve = cle(a);
    expect(removeMembers(a, [id(x)]).removed).toEqual([]);
    expect(cle(a)).toBe(neuve);
    expect(changeDatasetKey(a)!.removed).toEqual([]);
    expect(gardees(a)).toEqual([k, neuve]);
  });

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
    expect([c.salon(k)!.ferme, pendingCuts(a)]).toEqual([true, []]);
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

  it('13, 15. absent pendant trois changements, par des auteurs différents dont deux inconnus : il retrouve tout d’une traite', async () => {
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
    const r = await c.sync(b);
    expect([r.standing, cle(b), gardees(b)]).toEqual([undefined, cle(m), gardees(m).sort((p, q) => gardees(b).indexOf(p) - gardees(b).indexOf(q))]);
    await c.calmer(a, m, b);
    accordes(a, b, m);
    expect(noms(a)).toContain('de l’absent');
    // X, lui aussi absent, reconnaît l'auteur de même, et apprend qu'il est radié par un appareil qu'il ne connaissait pas.
    expect((await c.sync(x)).standing).toMatchObject({ status: 'removed', by: id(m), name: 'm' });
  });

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

  it('29. les clés d’avant survivent à une restauration, s’oublient avec le jeu, et ne sont ni dans le fichier ni dans un paquet', async () => {
    const [a, x] = (await c.groupe('a', 'x')) as [LedgerStore, LedgerStore];
    const copie = a.export();
    const k = cle(a);
    radier(a, x);
    const restaure = await restaurer(a, copie);
    expect([gardees(restaure), pendingCuts(restaure)]).toEqual([[k], [expect.objectContaining({ removed: ['x'] })]]);
    expect((await c.sync(restaure)).cuts).toBeUndefined();
    for (const t of [Buffer.from(a.export()).toString('latin1'), (await makeBundleFile(a)).text]) expect(t).not.toContain(k);
    await expect(receiveBundleFile(a, JSON.stringify(await sealMessage(x, {})))).rejects.toMatchObject({ reason: 'autre-cle', message: expect.stringMatching(/Donnez d’abord à l’autre appareil l’annonce/) });
    const autre = await LedgerStore.create({ sqlJs: (await import('./membres-932-essai.js')).SQL, instance: a.instanceState() });
    expect(autre.getLocal('former_keys')).toBeUndefined();
  });

  it('6. cesser de se servir du relais coupe d’abord', async () => {
    const [a, x] = (await c.groupe('a', 'x')) as [LedgerStore, LedgerStore];
    const k = cle(a);
    radier(a, x);
    expect(await eraseRelayDeposits(a, { url: relais.adresse })).toBe(true);
    expect([c.salon(k)!.ferme, c.salon(cle(a))!.depots]).toEqual([true, []]);
  });

  it('au hasard : écritures, entrées, radiations, changements, relais muet ; ceux qui restent finissent d’accord, et tout se calme', async () => {
    for (let g = 1; g <= 20; g++) {
      let graine = g * 7919;
      const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
      relais.salons.clear();
      parle();
      const tous = await c.groupe('a', 'b', 'd', 'e');
      const dehors = new Set<string>();
      let k = 0;
      const actif = (s: LedgerStore) => groupStanding(s)?.status !== 'removed';
      for (let i = 0; i < 30; i++) {
        const vivants = tous.filter(actif);
        const s = vivants[alea(vivants.length)]!;
        const appareil = memberList(s)!.members.find((m) => m.id === id(s))?.kind === 'appareil' && !['waiting', 'approve'].includes(groupStanding(s)?.status ?? '');
        const geste = alea(16);
        if (geste < 3) ecrire(s, `l${k++}`);
        else if (geste < 11) await c.sync(s).catch(() => undefined);
        else if (geste === 11 && tous.length < 8 && appareil && !needsNewInvitation(s)) {
          const neuf = await instance(`n${k++}`);
          entrer(s, neuf, alea(3) ? 'appareil' : 'assistant');
          neuf.joinDataset(s.datasetId, cle(s));
          neuf.setLocal('relay_address', relais.adresse);
          ecrire(neuf, `de ${neuf.siteId}`);
          tous.push(neuf);
        } else if (geste === 12 && appareil) changeDatasetKey(s);
        else if (geste === 13 && appareil && alea(2)) {
          const cible = memberList(s)!.members.filter((m) => m.id !== id(s))[alea(3)];
          if (cible) (removeMembers(s, [cible.id]), dehors.add(cible.id));
        } else if (geste === 14) (alea(2) ? muet() : parle());
        else if (geste === 15) tous[tous.indexOf(s)] = await rouvrir(s);
      }
      parle();
      for (let i = 0; i < 6; i++) for (const s of tous) await c.sync(s).catch((e: unknown) => expect.fail(`graine ${g} : ${String(e)}`));
      // Seul peut rester à part, sans le savoir, celui qu'un radié avait fait entrer sous une clé à lui, que personne d'autre n'a connue.
      const restent = tous.filter((s) => !groupStanding(s) && !seul(s, tous));
      const contexte = `graine ${g} : ${tous.map((s) => `${s.siteId}=${groupStanding(s)?.status ?? 'ok'}`).join(' ')}`;
      expect(restent.length, contexte).toBeGreaterThan(0);
      for (const s of restent) {
        expect([contexte, cle(s)]).toEqual([contexte, cle(restent[0]!)]);
        expect(lignes(s), contexte).toEqual(lignes(restent[0]!));
        expect(memberList(s), contexte).toEqual(memberList(restent[0]!));
        for (const m of memberList(s)!.members) expect(radies(s), contexte).not.toContain(m.id);
      }
      // Plus rien ne bouge.
      const avant = cle(restent[0]!);
      relais.requetes = [];
      for (const s of restent) await c.sync(s);
      expect([contexte, cle(restent[0]!), relais.requetes.filter((r) => r.methode !== 'GET').length]).toEqual([contexte, avant, 0]);
      // Qui n'est pas radié, et l'ignore encore, dit ce qu'il attend.
      for (const s of tous) if (groupStanding(s)) expect(groupStanding(s)!.text, contexte).toMatch(/radié|invitation/);
    }
  }, 240_000);
});

/** Aucun de ceux qui ont une autre clé ne connaît cette instance, entrée de proche en proche par un membre qu'ils ont radié. */
function seul(s: LedgerStore, tous: LedgerStore[]): boolean {
  const autres = tous.filter((t) => !groupStanding(t) && cle(t) !== cle(s));
  const parUnRadie = (t: LedgerStore) => {
    const vus = new Set<string>();
    for (let i = id(s); !vus.has(i); i = memberList(s)!.members.find((m) => m.id === i)?.by ?? i) vus.add(i);
    return radies(t).some((r) => vus.has(r));
  };
  return autres.length > 0 && autres.every((t) => !memberList(t)!.members.some((m) => m.id === id(s)) && parUnRadie(t));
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
